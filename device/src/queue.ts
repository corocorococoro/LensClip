import { liveQuery } from 'dexie';
import { locatedAnalysis } from '../shared';
import { consentVersion, db, prefs, waiting, type Photo } from './db';
import { encode } from './images';
import { localPoint, selection, toPhotoBox } from './subject';

const delays = [5_000, 30_000, 120_000];
const lease = 90_000;

// IndexedDB serializes overlapping read/write transactions across tabs.
// Never keep the transaction open while waiting for a remote service.
async function claim() {
    return db.transaction('rw', db.photos, db.settings, async () => {
        const now = Date.now();
        const active = await db.photos.where('phase').equals('processing').first();
        if (active) {
            if (active.due > now && active.due <= now + lease) return;
            await db.photos.update(active.id, { phase: 'unknown', attemptId: undefined });
        }
        if ((await prefs()).consentVersion !== consentVersion || !navigator.onLine || document.hidden) return;
        const next = await db.photos
            .where('phase')
            .anyOf(['pending', 'retry_wait'])
            .filter((item) => item.due <= now)
            .sortBy('created');
        if (!next.length) return;
        const job: Photo = {
            ...next[0],
            phase: 'processing',
            due: now + lease,
            attemptId: crypto.randomUUID(),
        };
        await db.photos.put(job);
        return job;
    });
}

async function finish(job: Photo, patch: Partial<Photo>) {
    await db.transaction('rw', db.photos, async () => {
        const current = await db.photos.get(job.id);
        if (current?.phase !== 'processing' || current.attemptId !== job.attemptId) return;
        await db.photos.update(job.id, { ...patch, attemptId: undefined });
    });
}

async function processPhoto(job: Photo) {
    let sent = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
        const source = await db.images.get(job.id);
        if (!source) return await finish(job, { phase: 'failed' });
        const jpeg = (
            await encode(
                new Blob([source.bytes], { type: 'image/jpeg' }),
                1024,
                false,
                job.focus && selection(job.focus),
            )
        ).image;
        if ((await db.photos.get(job.id))?.attemptId !== job.attemptId) return;
        if (!navigator.onLine) return await finish(job, { phase: 'pending', due: 0 });
        // One byte gives the length of the explicitly approved name (max 80 UTF-16 units).
        const name = job.correcting ? new TextEncoder().encode(job.title) : null;
        if (name && (!name.length || name.length > 240)) return await finish(job, { phase: 'failed' });
        sent = true;
        const response = await fetch('/api/analyze', {
            method: 'POST',
            headers: {
                'Content-Type': name ? 'application/octet-stream' : 'image/jpeg',
                'X-LensClip-Cards': '2',
                ...(name ? { 'X-LensClip-Correction': '1' } : {}),
                'X-LensClip-Consent': String(consentVersion),
                ...(job.focus ? { 'X-LensClip-Focus': localPoint(job.focus) } : {}),
            },
            body: name ? new Blob([new Uint8Array([name.length]), name, jpeg]) : jpeg,
            signal: controller.signal,
            credentials: 'omit',
            redirect: 'error',
            cache: 'no-store',
        });
        const body = await response.json();
        if (response.ok) {
            const result = locatedAnalysis.parse(body);
            if (job.correcting) {
                result.name = job.title;
                delete result.alternatives;
                delete result.confidence;
            }
            if (job.focus) result.box_2d = toPhotoBox(result.box_2d, job.focus);
            return await finish(job, {
                phase: 'completed',
                correcting: undefined,
                focus: undefined,
                ...(job.result ? { originalResult: job.result } : {}),
                result,
                title: result.name,
                category: result.category,
                tags: result.tags,
            });
        }
        // Only this explicit pre-provider rejection is safe to resend automatically.
        if (response.status === 429 && body.code === 'busy') {
            if (job.attempts >= delays.length) return await finish(job, { phase: 'failed' });
            const seconds = Number(response.headers.get('Retry-After'));
            const delay = Math.max(delays[job.attempts], Number.isFinite(seconds) ? seconds * 1000 : 0);
            return await finish(job, {
                phase: 'retry_wait',
                due: Date.now() + delay,
                attempts: job.attempts + 1,
            });
        }
        if (body.code === 'unsafe')
            return await finish(job, { phase: 'blocked', blocked: true, focus: undefined });
        if (body.code === 'unidentified')
            return await finish(job, { phase: job.correcting ? 'failed' : 'unidentified' });
        if (body.code === 'offline' || body.code === 'limit')
            return await finish(job, { phase: 'unavailable' });
        return await finish(job, { phase: response.status >= 500 ? 'unknown' : 'failed' });
    } catch {
        await finish(job, { phase: sent ? 'unknown' : 'failed' });
    } finally {
        clearTimeout(timer);
    }
}

export function startQueue(onError: () => void) {
    let running = false;
    let timer: number | undefined;
    let stopped = false;
    const wake = async () => {
        if (running || stopped || document.hidden) return;
        running = true;
        try {
            let job;
            while (!stopped && (job = await claim())) await processPhoto(job);
        } catch {
            onError();
        } finally {
            running = false;
        }
    };
    const sub = liveQuery(() => db.photos.where('phase').anyOf(waiting).toArray()).subscribe({
        next: (rows) => {
            clearTimeout(timer);
            if (stopped || !rows.length) return;
            const active = rows.find((photo) => photo.phase === 'processing');
            const when = active?.due ?? Math.min(...rows.map((photo) => photo.due));
            timer = window.setTimeout(wake, Math.max(0, Math.min(lease, when - Date.now())));
        },
        error: onError,
    });

    window.addEventListener('pageshow', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
        stopped = true;
        clearTimeout(timer);
        sub.unsubscribe();

        window.removeEventListener('pageshow', wake);
        document.removeEventListener('visibilitychange', wake);
    };
}
