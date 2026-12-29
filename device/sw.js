// Only application files are cached. Never cache API responses, maps or user photos.
const version = 'lensclip-shell-__VERSION__';
const paths = __ASSETS__;
self.addEventListener('install', (event) => {
    event.waitUntil(caches.open(version).then((cache) => cache.addAll(paths)));
});
self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            for (const name of await caches.keys()) {
                if (name.startsWith('lensclip-shell-') && name !== version) await caches.delete(name);
            }
            await self.clients.claim();
        })(),
    );
});
self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' || url.origin !== location.origin || !paths.includes(url.pathname)) return;
    event.respondWith(
        caches.open(version).then(async (cache) => (await cache.match(url.pathname)) ?? fetch(event.request)),
    );
});
