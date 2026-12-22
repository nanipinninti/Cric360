// Built by Vite with the exact version of the public shell. No API, photos or session data.
const cacheName = "cric360-shell-" + __VERSION__;
const assets = __ASSETS__;
self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll(
        ["/", ...assets].map((url) => new Request(url, { cache: "reload" })),
      );
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("cric360-shell-") && key !== cacheName)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== "GET")
    return;
  if (
    event.request.mode === "navigate" &&
    (url.pathname === "/" ||
      /^\/(quick|card)(\/[a-f0-9-]{36})?\/?$/.test(url.pathname))
  ) {
    event.respondWith(
      fetch(event.request).catch(async () =>
        (await caches.open(cacheName)).match("/"),
      ),
    );
  } else if (assets.includes(url.pathname)) {
    event.respondWith(
      (async () =>
        (await (await caches.open(cacheName)).match(url.pathname)) ||
        fetch(event.request))(),
    );
  }
});
