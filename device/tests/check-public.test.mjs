import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPublic } from '../check-public.mjs';

test('public assets reject credentials without printing them', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'lensclip-assets-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const nested = join(dir, 'assets');
    mkdirSync(nested);
    const file = join(nested, 'app.js');
    for (const value of ['AIza' + 'x'.repeat(35), 'AQ.' + 'x'.repeat(50), 'x-goog-api-key', 'AI_API_KEY']) {
        writeFileSync(file, JSON.stringify({ value }));
        assert.throws(
            () => checkPublic(dir),
            (e) => e.message.startsWith('Possible credential') && !e.message.includes(value),
        );
    }
    writeFileSync(file, 'fetch("/api/analyze")');
    checkPublic(dir);
    writeFileSync(join(dir, '.dev.vars.local'), '');
    assert.throws(() => checkPublic(dir), /Unsafe file/);
});
