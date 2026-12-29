// Vite injects the build manifest into the production worker.
const CACHE_PREFIX = 'nimble-bible-';
const CACHE_NAME = CACHE_PREFIX + build.version;
const JSON_PATH = '/data/esv.json';
const assets = new Set([...build.paths, build.dataPath, JSON_PATH]);

async function cacheAsset(cache, path) {
    // Reuse content-addressed assets (especially the Bible) across releases.
    const immutable = path === build.dataPath || path.startsWith('/assets/');
    const previous = immutable && await caches.match(path);
    if (previous) return cache.put(path, previous);
    // Phonon selects one WASM variant at runtime, only after Play.
    if (path.endsWith('.wasm')) return;
    return cache.add(new Request(path, { cache: immutable ? 'force-cache' : 'no-cache' }));
}

async function install() {
    const cache = await caches.open(CACHE_NAME);
    const scripture = typeof DecompressionStream === 'function'
        ? cacheAsset(cache, build.dataPath).catch(() => cacheAsset(cache, JSON_PATH))
        : cacheAsset(cache, JSON_PATH);
    await Promise.all([scripture, ...build.paths.map(path => cacheAsset(cache, path))]);
    await self.skipWaiting();
}

self.addEventListener('install', event => event.waitUntil(install()));

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map(key => caches.delete(key)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== location.origin) return;

    // Home and install shortcuts (?testament=...) all use the same entry point.
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!assets.has(path)) return;
    event.respondWith(caches.match(path, { cacheName: CACHE_NAME })
        .then(async cached => {
            if (cached) return cached;
            const response = await fetch(request);
            if (path.endsWith('.wasm') && response.ok) {
                try {
                    const cache = await caches.open(CACHE_NAME);
                    await cache.put(path, response.clone());
                } catch {
                    // A full cache must not prevent online playback.
                }
            }
            return response;
        }));
});
