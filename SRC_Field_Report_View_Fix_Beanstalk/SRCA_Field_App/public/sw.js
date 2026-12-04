// Cache the field app shell for offline use, but keep API requests network-only. Preserve IndexedDB
// across cache upgrades.
// Change the shell version when client assets change. The IndexedDB database
// is separate from Cache Storage and is never deleted by this service worker.
const CACHE = 'src-field-v21:' + self.registration.scope;
const assets = [
    '/', '/index.html', '/app.js', '/report-fields.js', '/photo-consent.js', '/report-editor.js',
    '/style.css', '/logo.svg', '/full.svg', '/manifest.json', '/icon-192.png', '/icon-512.png'
];
// Cache the complete field form, shared validators and bundled privacy policy.
self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(assets.map(url => new Request(new URL('.' + url, self.registration.scope), { cache: 'reload' })))).then(() => self.skipWaiting()));
});
// Remove older app-shell caches only; do not clear saved records or other sites.
self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(key => key.startsWith('src-field-') &&
            key !== CACHE &&
            (!key.includes(':') ||
                key.endsWith(':' + self.registration.scope)))
        .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
// API calls and all non-GET requests must reach the network, never the shell cache.
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (event.request.method !== 'GET' ||
        url.origin !== location.origin ||
        !url.href.startsWith(self.registration.scope) ||
        url.href.startsWith(new URL('api/', self.registration.scope).href))
        return;
    event.respondWith(caches.open(CACHE).then(async (cache) => {
        return await cache.match(event.request) || fetch(event.request);
    }));
});
