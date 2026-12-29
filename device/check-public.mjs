import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// Check generated bundles and files copied verbatim from public/. Never print a match.
const credential = /AIza[\w-]{35}|AQ\.[\w.-]{25,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/;
const serverOnly =
    /AI_API_KEY|GEMINI_API_KEY|GOOGLE_API_KEY|x-goog-api-key|generativelanguage\.googleapis\.com/i;
const secretFile = /^(?:\.env|\.dev\.vars)(?:\.|$)/;

export function checkPublic(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isSymbolicLink() || secretFile.test(entry.name) || credential.test(entry.name))
            throw new Error('Unsafe file in public assets');
        if (entry.isDirectory()) {
            checkPublic(path);
            continue;
        }
        const data = readFileSync(path, 'latin1');
        if (credential.test(data) || serverOnly.test(data))
            throw new Error('Possible credential or server-only API reference in public assets');
    }
}
