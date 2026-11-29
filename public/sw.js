const CACHE_NAME = "poly-fighter-v24-gamedev-polish";
const APP_SHELL = [
  "/",
  "/manifest.webmanifest",
  "/icon.svg",
  "/reference/female-turnaround.jpeg",
  "/models/sera-blender-runtime.glb",
  "/models/sera-blender-runtime.metrics.json",
  "/models/sera-v10.glb",
  "/models/sera-v10.metrics.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("poly-fighter-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/") || event.request.headers.has("range")) return;
  const network = fetch(event.request);
  const cachedNetwork = network.then((response) => {
    // Never persist error pages, redirects, or partial asset responses.
    if (response.status === 200 && !response.redirected) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => undefined));
    }
    return response;
  });
  event.respondWith(cachedNetwork.catch(async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    if (event.request.mode === "navigate") {
      return (await cache.match("/")) ?? Response.error();
    }
    // A GLB or JS request must never receive HTML masquerading as the asset.
    return Response.error();
  }));
});
