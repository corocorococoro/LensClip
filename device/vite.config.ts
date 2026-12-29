import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkPublic } from './check-public.mjs';

export default defineConfig({
    root: 'device',
    envDir: false,
    resolve: { alias: { '@': resolve('resources/js') } },
    plugins: [
        react(),
        {
            name: 'check-public-assets',
            writeBundle({ dir }) {
                if (!dir) throw new Error('Missing public assets directory');
                checkPublic(dir);
            },
        },
        {
            name: 'offline-shell',
            enforce: 'post',
            generateBundle(_, bundle) {
                const paths = [
                    '/',
                    '/mark.svg',
                    '/icon-192.png',
                    '/icon-512.png',
                    '/manifest.webmanifest',
                    ...Object.keys(bundle)
                        .filter((name) => name.startsWith('assets/'))
                        .map((name) => '/' + name),
                ];
                const template = readFileSync('device/sw.js', 'utf8');
                const hash = createHash('sha256').update(JSON.stringify(paths)).update(template);
                for (const file of paths.slice(1, 5)) hash.update(readFileSync('device/public' + file));
                hash.update(readFileSync('device/index.html'));
                this.emitFile({
                    type: 'asset',
                    fileName: 'sw.js',
                    source: template
                        .replace('__VERSION__', hash.digest('hex').slice(0, 16))
                        .replace('__ASSETS__', JSON.stringify(paths)),
                });
            },
        },
    ],
});
