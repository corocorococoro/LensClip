import type { DailyBudget } from './index';
import { cleanJpeg, MAX_JPEG, consentVersion, speechName } from '../shared.ts';
import { AnalysisFailure, identify, type Keys } from './provider.ts';
import { pronounce, speechModel } from './speech.ts';

export interface Env extends Keys {
    AI_ENABLED?: string;
    AI_ALLOWED_MODELS?: string;
    DAILY_LIMIT?: string;
    REQUESTS: RateLimit;
    BUDGET: DurableObjectNamespace<DailyBudget>;
}

function enabled(env: Env, speech = false) {
    const allowed = env.AI_ALLOWED_MODELS?.split(',').map((m) => m.trim());
    return Boolean(
        env.AI_ENABLED === 'true' &&
        env.AI_API_KEY?.trim() &&
        /^[a-zA-Z0-9._-]{1,100}$/.test(env.AI_MODEL ?? '') &&
        allowed?.includes(env.AI_MODEL) &&
        (!speech || allowed.includes(speechModel)) &&
        /^[1-9]\d{0,5}$/.test(env.DAILY_LIMIT ?? '') &&
        env.REQUESTS &&
        env.BUDGET,
    );
}

function json(data: unknown, status = 200) {
    const headers = new Headers({
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
    });
    if (status === 429) headers.set('Retry-After', '60');
    return Response.json(data, { status, headers });
}

export default {
    async fetch(req: Request, env: Env) {
        const url = new URL(req.url);
        // Cached clients with the old consent wording must not start a sender.
        const compatible = req.headers.get('X-LensClip-Consent') === String(consentVersion);
        if (url.pathname === '/api/status' && req.method === 'GET')
            return json({ enabled: compatible && enabled(env) });
        const speech = url.pathname === '/api/speech';
        if (!speech && url.pathname !== '/api/analyze') return json({ code: 'not_found' }, 404);
        if (req.method !== 'POST') return json({ code: 'method' }, 405);
        if (req.headers.get('Origin') !== url.origin) return json({ code: 'origin' }, 403);
        if (!enabled(env, speech) || !compatible) return json({ code: 'offline' }, 503);
        if (speech && req.headers.get('X-LensClip-Speech') !== '1') return json({ code: 'consent' }, 403);
        const correcting = req.headers.get('X-LensClip-Correction') === '1';
        const focus = req.headers.get('X-LensClip-Focus');
        if (focus !== null && !/^(?:[0-9]{1,3}|1000),(?:[0-9]{1,3}|1000)$/.test(focus))
            return json({ code: 'image' }, 422);
        if (correcting && (speech || focus !== null)) return json({ code: 'image' }, 422);
        const length = Number(req.headers.get('Content-Length'));
        if (
            req.headers.get('Content-Type') !==
                (speech ? 'text/plain' : correcting ? 'application/octet-stream' : 'image/jpeg') ||
            !Number.isInteger(length) ||
            length <= 0 ||
            length > (speech ? 400 : MAX_JPEG + (correcting ? 241 : 0)) ||
            req.headers.has('Content-Encoding')
        )
            return json({ code: speech ? 'speech' : 'image' }, 422);
        let stage = 'rate';
        try {
            const ip = req.headers.get('CF-Connecting-IP');
            if (!ip) return json({ code: 'origin' }, 403);
            if (!(await env.REQUESTS.limit({ key: ip })).success) return json({ code: 'busy' }, 429);
            let input: string | Uint8Array;
            let correction: string | undefined;
            try {
                const bytes = new Uint8Array(await req.arrayBuffer());
                if (bytes.length !== length) throw new Error();
                if (speech) {
                    input = speechName(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
                    if (!input || focus !== null) return json({ code: 'speech' }, 422);
                } else if (correcting) {
                    const length = bytes[0];
                    correction = new TextDecoder('utf-8', { fatal: true })
                        .decode(bytes.subarray(1, 1 + length))
                        .trim();
                    if (!correction || correction.length > 80 || /[\x00-\x1f\x7f]/.test(correction))
                        throw new Error();
                    input = cleanJpeg(bytes.subarray(1 + length), 1024);
                } else input = cleanJpeg(bytes, 1024);
            } catch {
                return json({ code: speech ? 'speech' : 'image' }, 422);
            }
            stage = 'budget';
            const budget = env.BUDGET.get(env.BUDGET.idFromName('global'));
            if (!(await budget.reserve(Number(env.DAILY_LIMIT)))) return json({ code: 'limit' }, 429);
            stage = 'connection';
            if (typeof input === 'string') return await pronounce(input, env.AI_API_KEY);
            const result = await identify(input, env, AbortSignal.timeout(45_000), focus, correction);
            // Keep older offline clients compatible with the original strict response.
            if (typeof result !== 'string') {
                const cards = req.headers.get('X-LensClip-Cards');
                if (cards !== '2') {
                    delete result.confidence;
                    for (const card of result.alternatives ?? []) delete card.confidence;
                    if (!correcting && cards !== '1') {
                        delete result.alternatives;
                        delete result.lookFor;
                        delete result.caution;
                    }
                }
            }
            return typeof result === 'string' ? json({ code: result }, 422) : json(result);
        } catch (e) {
            const reason = e instanceof AnalysisFailure ? e.reason : stage;
            // Never retry a provider response as a local, pre-send "busy" rejection.
            if (reason === 'quota' || reason === 'capacity') return json({ code: 'limit', reason }, 429);
            if (['rate', 'budget', 'model', 'request', 'access', 'region', 'billing'].includes(reason))
                return json({ code: 'offline', reason }, 503);
            return json({ code: 'unconfirmed', reason }, 502);
        }
    },
} satisfies ExportedHandler<Env>;
