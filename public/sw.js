const CACHE_NAME = "busnet-shell-v3";
const SHELL_ASSETS = [
  "/",
  "/offline.html",
  "/manifest.webmanifest",
  "/busnet-loader.css",
  "/icons/busnet-180.png",
  "/icons/busnet-192.png",
  "/icons/busnet-512.png",
  "/icons/busnet-maskable-512.png",
  "/icons/busnet-favicon.png",
  "/marketing-consent.css",
  "/marketing-consent.js",
];
const STATIC_ASSET_PREFIXES = ["/assets/", "/icons/", "/images/"];
const STATIC_ASSET_PATHS = new Set(["/busnet-loader.css", "/marketing-consent.css", "/marketing-consent.js"]);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith("busnet-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const offlinePage = await cache.match("/offline.html");
        return offlinePage ?? new Response("BUSNET is offline. Reconnect and try again.", {
          status: 503,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }),
    );
    return;
  }

  const isStaticDestination = ["script", "style", "image", "font"].includes(request.destination);
  const isStaticPath = STATIC_ASSET_PATHS.has(url.pathname) ||
    STATIC_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
  if (!isStaticDestination || !isStaticPath) return;

  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request);
    } catch {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match(request) ?? Response.error();
    }

    if (response.ok && response.type === "basic") {
      try {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(request, response.clone());
      } catch (error) {
        console.warn("Could not cache a BUSNET static asset", error);
      }
    }
    return response;
  })());
});
