const CACHE_NAME = "busnet-shell-v2";
const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icons/busnet-192.png",
  "/icons/busnet-512.png",
  "/icons/busnet-maskable-512.png",
  "/icons/busnet-favicon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/blog" || url.pathname.startsWith("/blog/") ||
      url.pathname === "/blog-media" || url.pathname.startsWith("/blog-media/") ||
      url.pathname === "/admin/blog" || url.pathname.startsWith("/admin/blog/") ||
      url.pathname === "/api/blog" || url.pathname.startsWith("/api/blog/") ||
      url.pathname === "/api/blog-media" || url.pathname.startsWith("/api/blog-media/") ||
      url.pathname === "/api/blog-preview" || url.pathname.startsWith("/api/blog-preview/") ||
      url.pathname === "/sitemap.xml" || url.pathname === "/rss.xml") return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && event.request.destination !== "document") {
          const copy = response.clone();
          void caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || caches.match("/");
      }),
  );
});
