/* Keeps the app's own files so it opens without internet. Your words are not kept here (they are in the
   browser's database), and requests to other servers are never touched. */
const CACHE = "__CACHE__";
const FILES = __FILES__;

self.addEventListener("install", (e) => {
  // a new version waits until the app is closed: the open page keeps its own files until then
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
});
// "Refresh" in the app: take over now
self.addEventListener("message", (e) => { if (e.data === "ws-take-over") self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("ws-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || u.pathname === "/sw.js") return;
  if (r.mode === "navigate") return e.respondWith(page(r));
  if (FILES.includes(u.pathname)) e.respondWith(caches.open(CACHE).then((c) => c.match(u.pathname)).then((hit) => hit || fetch(r)));
});

/** The newest page when the network answers in time, otherwise the kept one. */
async function page(r) {
  const kept = await caches.open(CACHE).then((c) => c.match("/"));
  const net = fetch(r);
  if (!kept) return net;
  net.catch(() => {});
  try {
    const got = await Promise.race([net, new Promise((_, no) => setTimeout(no, 2500))]);
    return got.status < 500 ? got : kept;
  } catch {
    return kept;
  }
}
