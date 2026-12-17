// DuoPlanner service worker: the app opens offline.
//
// Strategy: network-first for the app's own files (always fresh when online, cached copy when
// offline) and stale-while-revalidate for the pinned Firebase SDK on gstatic (immutable URLs).
// Realtime Database traffic is never touched: the SDK has its own offline queue.

const CACHE = "duoplanner-v2";

/** Files needed to start the app offline. tests/pwa.test.js checks this list against the repo. */
const APP_SHELL = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/config.js",
  "js/model.js",
  "js/store.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
];

const sw = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

sw.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)).then(() => sw.skipWaiting()),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => sw.clients.claim()),
  );
});

sw.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === sw.location.origin) {
    event.respondWith(networkFirst(request));
  } else if (url.hostname === "www.gstatic.com" && url.pathname.startsWith("/firebasejs/")) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

/** @param {Request} request */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached =
      (await cache.match(request, { ignoreSearch: true })) ??
      (request.mode === "navigate" ? await cache.match("index.html") : undefined);
    if (cached) return cached;
    throw err;
  }
}

/** @param {Request} request */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fresh = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    fresh.catch(() => {}); // offline: the cached copy is fine
    return cached;
  }
  return fresh;
}
