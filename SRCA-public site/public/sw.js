// Cache only this fixed offline destination. Field photos, forms and team pages
// always go to the server, so withdrawal and access changes take effect.
const cacheName = "srca-public-offline-v1";
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open(cacheName).then((cache) => cache.add("/offline.html")),
  ),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (k) => k.startsWith("srca-public-offline-") && k !== cacheName,
            )
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (event) => {
  if (
    event.request.mode === "navigate" &&
    event.request.method === "GET" &&
    !/^\/(admin|field)(\/|$)/.test(new URL(event.request.url).pathname)
  )
    event.respondWith(
      fetch(event.request).catch(() => caches.match("/offline.html")),
    );
});
