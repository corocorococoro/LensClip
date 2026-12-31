import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import api from '../worker/api.ts';
import { cleanJpeg } from '../shared.ts';

const jpeg = readFileSync(new URL('./photo.jpg', import.meta.url));
const origin = 'https://lensclip.example';
const env = {
    AI_ENABLED: 'true',
    AI_MODEL: 'chosen-test-model',
    AI_ALLOWED_MODELS: 'chosen-test-model, gemini-3.8-flash-tts',
    AI_API_KEY: 'fixture',
    DAILY_LIMIT: '2',
    REQUESTS: { limit: async () => ({ success: true }) },
    BUDGET: { idFromName: (key) => key, get: () => ({ reserve: async () => true }) },
};
const result = {
    box_2d: [200, 20, 900, 950],
    name: 'テントウムシ',
    category: 'insect',
    english: 'ladybug',
    description: '模様があります。',
    facts: [],
    questions: [],
    tags: [],
};
function post(options = {}, body = jpeg, source = origin, headers = {}) {
    return api.fetch(
        new Request(origin + '/api/analyze', {
            method: 'POST',
            body,
            headers: {
                'Content-Length': String(body.length),
                'Content-Type': 'image/jpeg',
                'CF-Connecting-IP': '192.0.2.5',
                Origin: source,
                'X-LensClip-Consent': '2',
                ...headers,
            },
        }),
        { ...env, ...options },
    );
}

test('normalization removes metadata and rejects truncated or oversized images', () => {
    assert.ok(jpeg.includes('Exif'));
    const clean = Buffer.from(cleanJpeg(jpeg));
    assert.equal(clean.includes('Exif'), false);
    assert.throws(() => cleanJpeg(jpeg.subarray(0, -1)));
    assert.throws(() => cleanJpeg(jpeg, 4));
});

test('unconfigured keys, model mismatch and cross-origin requests fail closed', async () => {
    assert.equal((await post({ AI_API_KEY: '' })).status, 503);
    assert.equal((await post({ AI_MODEL: 'unexpected' })).status, 503);
    assert.equal((await post({}, jpeg, 'https://other.example')).status, 403);
    assert.equal((await post({}, Buffer.from('not a JPEG'))).status, 422);
});

test('rate limits and global quota reject before providers', async () => {
    assert.deepEqual(await (await post({ REQUESTS: { limit: async () => ({ success: false }) } })).json(), {
        code: 'busy',
    });
    const budget = { ...env.BUDGET, get: () => ({ reserve: async (n) => n > 2 }) };
    assert.deepEqual(await (await post({ BUDGET: budget })).json(), { code: 'limit' });
});

test('only current clients with a valid focus can start an analysis', async (t) => {
    const mock = t.mock.method(globalThis, 'fetch', async () => {
        throw Error('unexpected request');
    });
    const status = async (v) =>
        (
            await api.fetch(
                new Request(origin + '/api/status', { headers: { 'X-LensClip-Consent': v } }),
                env,
            )
        ).json();
    assert.deepEqual(await status('1'), { enabled: false });
    assert.deepEqual(await status('2'), { enabled: true });
    assert.equal((await post({}, jpeg, origin, { 'X-LensClip-Consent': '1' })).status, 503);
    for (const invalid of ['x,100', '1001,2', '-1,5', '2,3,4'])
        assert.equal((await post({}, jpeg, origin, { 'X-LensClip-Focus': invalid })).status, 422);
    assert.equal(mock.mock.callCount(), 0);
});

test('Gemini refusals never expose generated text or lead to another provider', async (t) => {
    const replies = [
        { promptFeedback: { blockReason: 'SAFETY' } },
        { candidates: [{ finishReason: 'PROHIBITED_CONTENT' }] },
        { candidates: [{ finishReason: 'STOP', safetyRatings: [{ blocked: true }] }] },
    ];
    const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()));
    for (let i = 0; i < 3; i++) assert.deepEqual(await (await post()).json(), { code: 'unsafe' });
    assert.equal(mock.mock.callCount(), 3);
});

function reply(data) {
    return Response.json({
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(data) }] } }],
    });
}
test('missing, empty, inverted and out-of-bounds boxes fail without disclosing the response', async (t) => {
    let box;
    t.mock.method(globalThis, 'fetch', async () => reply([{ ...result, box_2d: box }]));
    for (box of [undefined, [1, 2], [0, 0, 0, 9], [70, 3, 1, 5], [-2, 0, 9, 9], [0, 0, 1001, 50]])
        assert.deepEqual(await (await post()).json(), { code: 'unconfirmed', reason: 'output' });
});
test('one Gemini request with a single secret returns the subject and its position', async (t) => {
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.headers['x-goog-api-key'], 'fixture');
        assert.equal(options.redirect, 'manual');
        assert.equal(
            url,
            'https://generativelanguage.googleapis.com/v1beta/models/chosen-test-model:generateContent',
        );
        const { contents, generationConfig } = JSON.parse(options.body);
        const [prompt, image] = contents[0].parts;
        const schema = generationConfig.responseSchema;
        assert.equal(schema.type, 'ARRAY');
        assert.equal(schema.maxItems, 1);
        assert.deepEqual(
            schema.items.required.sort(),
            [...Object.keys(result), 'lookFor', 'caution', 'alternatives', 'confidence'].sort(),
        );
        assert.equal(schema.items.properties.box_2d.minItems, 4);
        assert.equal(schema.items.properties.box_2d.maxItems, 4);
        assert.ok(schema.items.properties.category.enum.includes(result.category));
        assert.ok(!options.body.includes(env.AI_API_KEY));
        assert.match(prompt.text, /box_2d/);
        assert.match(prompt.text, /123,450/);
        assert.deepEqual(Buffer.from(image.inlineData.data, 'base64'), Buffer.from(cleanJpeg(jpeg)));
        return reply([result]);
    });
    assert.deepEqual(await (await post({}, jpeg, origin, { 'X-LensClip-Focus': '123,450' })).json(), result);
    assert.equal(mock.mock.callCount(), 1);
});

test('whole photos and selected regions both return a read-aloud entry without extra calls', async (t) => {
    const entry = {
        ...result,
        description: 'てんとうむしのせなかに、まるいもようがあるね。',
        facts: ['てんとうむしには、もようがないなかまもいるよ。'],
        questions: ['このもよう、なにに見える？'],
    };
    const mock = t.mock.method(globalThis, 'fetch', async (_url, options) => {
        const prompt = JSON.parse(options.body).contents[0].parts[0].text;
        assert.match(prompt, /親が3〜6歳の子どもにそのまま読み聞かせ/);
        assert.match(prompt, /description は50文字以内.*ひらがな/);
        assert.match(prompt, /facts は親にも発見/);
        assert.match(prompt, /questions は親がそのまま話しかけ/);
        assert.match(prompt, /知識を試す問題、正解への誘導/);
        assert.match(prompt, /危険.*近づくように促さず/);
        return reply([entry]);
    });
    for (const headers of [{}, { 'X-LensClip-Focus': '123,450' }]) {
        assert.deepEqual(await (await post({}, jpeg, origin, headers)).json(), entry);
    }
    assert.equal(mock.mock.callCount(), 2);
});

test('abstention, multiple subjects and unexpected fields are never saved as one subject', async (t) => {
    const responses = [[], [result, result], [{ ...result, extra: 'private' }], result];
    t.mock.method(globalThis, 'fetch', async () => reply(responses.shift()));
    assert.deepEqual(await (await post()).json(), { code: 'unidentified' });
    while (responses.length)
        assert.deepEqual(await (await post()).json(), { code: 'unconfirmed', reason: 'output' });
});

test('joins split structured text without including private thought parts', async (t) => {
    const parts = [{ thought: true, text: 'private' }, { text: '[' }, { text: JSON.stringify(result) + ']' }];
    t.mock.method(globalThis, 'fetch', async () =>
        Response.json({ candidates: [{ finishReason: 'STOP', content: { parts } }] }),
    );
    assert.deepEqual(await (await post()).json(), result);
});

test('provider errors are not reflected', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => {
        throw new Error('private detail');
    });
    assert.deepEqual(await (await post()).json(), { code: 'unconfirmed', reason: 'connection' });
});

test('returns fixed error categories without leaking any provider data or retrying', async (t) => {
    const cases = [
        [401, 'access', 'offline'],
        [402, 'billing', 'offline'],
        [403, 'access', 'offline'],
        [404, 'model', 'offline'],
        [400, 'request', 'offline'],
        [400, 'access', 'offline', 'bad', 'API_KEY_INVALID'],
        [400, 'region', 'offline', 'User location is not supported'],
        [429, 'quota', 'limit'],
        [429, 'capacity', 'limit', 'limit: 0, model: private'],
        [503, 'overload', 'unconfirmed'],
        [504, 'timeout', 'unconfirmed'],
        [500, 'upstream', 'unconfirmed'],
    ];
    let response;
    const mock = t.mock.method(globalThis, 'fetch', async () => response);
    for (const [status, reason, code, message, detail] of cases) {
        response = Response.json(
            { error: { message: 'private ' + message, details: [{ reason: detail ?? 'private' }] } },
            { status },
        );
        const res = await post();
        assert.deepEqual(await res.json(), { code, reason });
    }
    assert.equal(mock.mock.callCount(), cases.length);
});
test('failure before a budget reservation cannot trigger Gemini', async (t) => {
    const mock = t.mock.method(globalThis, 'fetch', async () => {
        throw Error('unexpected call');
    });
    const budget = {
        ...env.BUDGET,
        get: () => ({
            reserve: async () => {
                throw Error('private');
            },
        }),
    };
    assert.deepEqual(await (await post({ BUDGET: budget })).json(), { code: 'offline', reason: 'budget' });
    assert.equal(mock.mock.callCount(), 0);
});

test('does not follow redirects with an image or provider credentials', async (t) => {
    const mock = t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.redirect, 'manual');
        return Response.redirect('https://other.example/', 307);
    });
    const response = await post();
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { code: 'unconfirmed', reason: 'redirect' });
    assert.equal(mock.mock.callCount(), 1);
});

function speech(name = 'Wall clock', overrides = {}, headers = {}) {
    return api.fetch(
        new Request(origin + '/api/speech', {
            method: 'POST',
            body: name,
            headers: {
                'Content-Length': String(Buffer.byteLength(name)),
                'Content-Type': 'text/plain',
                'CF-Connecting-IP': '192.0.2.5',
                Origin: origin,
                'X-LensClip-Consent': '2',
                'X-LensClip-Speech': '1',
                ...headers,
            },
        }),
        { ...env, ...overrides },
    );
}

test('speech uses the same key and global budget as photos, and only sends the English name', async (t) => {
    const wav = Buffer.alloc(180);
    wav.write('RIFF');
    wav.write('WAVE', 8);
    const calls = [];
    const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
        Response.json({
            status: 'completed',
            steps: [
                {
                    type: 'model_output',
                    content: [{ type: 'audio', mime_type: 'audio/wav', data: wav.toString('base64') }],
                },
            ],
        }),
    );
    const res = await speech('  Wall  clock ', {
        BUDGET: {
            idFromName: (key) => key,
            get: (id) => ({
                reserve: async (n) => {
                    calls.push([id, n]);
                    return true;
                },
            }),
        },
    });
    assert.deepEqual(calls, [['global', 2]]);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Content-Type'), 'audio/wav');
    assert.match(res.headers.get('Cache-Control'), /no-store/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), wav);
    assert.equal(fetchMock.mock.callCount(), 1);
    const [url, init] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers['x-goog-api-key'], env.AI_API_KEY);
    const data = JSON.parse(init.body);
    assert.equal(data.store, false);
    assert.equal(data.model, 'gemini-3.8-flash-tts');
    assert.equal(data.input[0].content[0].text, 'Wall clock');
    assert.ok(!init.body.includes(env.AI_API_KEY));
});

test('invalid speech requests, missing consent, rate limits and exhausted photo budget never call Gemini', async (t) => {
    const mock = t.mock.method(globalThis, 'fetch', async () => {
        throw Error('unexpected');
    });
    for (const name of [
        ' ',
        'A'.repeat(101),
        'one\ntwo',
        '<sigh>',
        '123',
        'https://example.com',
        'name@mail.example',
    ])
        assert.equal((await speech(name)).status, 422);
    assert.equal((await speech('Cat', {}, { 'X-LensClip-Speech': '' })).status, 403);
    assert.equal((await speech('Cat', {}, { Origin: 'https://other.example' })).status, 403);
    assert.equal((await speech('Cat', { AI_API_KEY: '' })).status, 503);
    assert.equal((await speech('Cat', { AI_ALLOWED_MODELS: env.AI_MODEL })).status, 503);
    assert.equal(
        (await speech('Cat', { REQUESTS: { limit: async () => ({ success: false }) } })).status,
        429,
    );
    assert.equal(
        (await speech('Cat', { BUDGET: { ...env.BUDGET, get: () => ({ reserve: async () => false }) } }))
            .status,
        429,
    );
    assert.equal(mock.mock.callCount(), 0);
});

test('failed or malformed speech never leaks provider content and never retries', async (t) => {
    const replies = [
        new Response('private', { status: 403 }),
        new Response('private', { status: 307, headers: { Location: 'https://example.com' } }),
        Response.json({ status: 'failed', error: 'private' }),
        Response.json({
            status: 'completed',
            steps: [{ type: 'model_output', content: [{ type: 'audio', data: btoa('private') }] }],
        }),
    ];
    const mock = t.mock.method(globalThis, 'fetch', async () => replies.shift());
    for (const status of [503, 502, 502, 502]) {
        const res = await speech();
        assert.equal(res.status, status);
        assert.doesNotMatch(await res.text(), /private|example.com|fixture/);
    }
    assert.equal(mock.mock.callCount(), 4);
});

test('alternative names describe one subject and are served to compatible clients only', async (t) => {
    const { box_2d, ...other } = result;
    const full = {
        ...result,
        lookFor: ['丸い形'],
        caution: '注意',
        alternatives: [{ ...other, name: '別の候補' }],
    };
    t.mock.method(globalThis, 'fetch', async () => reply([full]));
    assert.deepEqual(await (await post()).json(), result);
    assert.deepEqual(await (await post({}, jpeg, origin, { 'X-LensClip-Cards': '1' })).json(), full);
    full.alternatives.push(other, other);
    assert.equal((await post()).status, 502);
});
test('rank up to three cards by confidence without changing the target or leaking scores to cached clients', async (t) => {
    const { box_2d, ...card } = result;
    const best = { ...card, name: 'ナナホシテントウ', confidence: 0.82, description: '七つのほし' };
    const last = { ...card, name: 'ナミテントウ', confidence: 0.08 };
    const full = { ...result, confidence: 0.1, alternatives: [last, best] };
    const mock = t.mock.method(globalThis, 'fetch', async (_, opts) => {
        const { contents, generationConfig } = JSON.parse(opts.body);
        const schema = generationConfig.responseSchema.items.properties;
        assert.match(contents[0].parts[0].text, /最大3つ、確信度の高い順/);
        assert.equal(schema.alternatives.maxItems, 2);
        assert.ok(schema.alternatives.items.required.includes('confidence'));
        assert.deepEqual(schema.confidence, { type: 'NUMBER', minimum: 0, maximum: 1 });
        return reply([full]);
    });
    const read = async (v) => (await post({}, jpeg, origin, { 'X-LensClip-Cards': v })).json();
    assert.deepEqual(await read('2'), {
        ...best,
        box_2d,
        alternatives: [{ ...card, confidence: 0.1 }, last],
    });
    assert.equal(mock.mock.callCount(), 1);
    const old = await read('1');
    assert.equal(old.alternatives.length, 2);
    assert.ok(!JSON.stringify(old).includes('confidence'));
    const oldest = await read('');
    assert.equal(oldest.name, best.name);
    assert.ok(!('confidence' in oldest || 'alternatives' in oldest));
    full.alternatives = [{ ...best, name: result.name }, last];
    assert.deepEqual((await read('2')).alternatives, [last]);
    for (const confidence of [-0.1, 1.01, '90%', null]) {
        full.alternatives = [{ ...last, confidence }];
        assert.deepEqual(await read('2'), { code: 'unconfirmed', reason: 'output' });
    }
});
test('a correction reserves one call, keeps the supplied name and rejects invalid frames', async (t) => {
    const name = Buffer.from('すみれ');
    const headers = { 'X-LensClip-Correction': '1', 'Content-Type': 'application/octet-stream' };
    const body = Buffer.concat([Buffer.from([name.length]), name, jpeg]);
    const fetchMock = t.mock.method(globalThis, 'fetch', async (_, opts) => {
        const [prompt, image] = JSON.parse(opts.body).contents[0].parts;
        assert.ok(prompt.text.includes('すみれ'));
        const shape = JSON.parse(opts.body).generationConfig.responseSchema.items.properties;
        assert.ok(!('confidence' in shape || 'alternatives' in shape));
        assert.deepEqual(Buffer.from(image.inlineData.data, 'base64'), Buffer.from(cleanJpeg(jpeg)));
        return reply([{ ...result, confidence: 0.9 }]);
    });
    assert.equal((await post({}, Buffer.from([0]), origin, headers)).status, 422);
    assert.equal((await post({}, body, origin, { ...headers, 'X-LensClip-Focus': '0,0' })).status, 422);
    const corrected = await (await post({}, body, origin, { ...headers, 'X-LensClip-Cards': '2' })).json();
    assert.equal(corrected.name, 'すみれ');
    assert.ok(!('confidence' in corrected));
    assert.equal(fetchMock.mock.callCount(), 1);
});
test('cost metrics exclude identifiers, content and unsupported estimates', async (t) => {
    const { estimate, recordUsage } = await import('../worker/cost.ts');
    const day = '2026-12-31';
    assert.equal(estimate('gemini-3.5-flash-lite', 100, 100, day), 280);
    assert.equal(estimate('gemini-3.8-flash-tts', 100, 100, day), 950);
    assert.equal(estimate('gemini-3.8-flash-tts', 100, 100, '2027-01-01'), 1900);
    const warn = t.mock.method(console, 'warn', () => {});
    recordUsage('secret-model', 'private input', 12);
    assert.equal(warn.mock.calls[0].arguments[0].estimatedMicroUSD, null);
    assert.doesNotMatch(JSON.stringify(warn.mock.calls[0].arguments), /private|secret/);
});
