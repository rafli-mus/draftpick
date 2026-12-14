const V = "dph-v5";
const SHELL = ["./", "index.html", "style.css", "app.js", "update.js", "manifest.webmanifest", "icon.svg", "data/base.json", "data/detail.json"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const local = new URL(req.url).origin === location.origin;
  // file lokal: ambil dari jaringan dulu (supaya data baru terpakai), fallback ke cache saat offline
  // gambar hero/item: cache dulu
  e.respondWith(local
    ? fetch(req).then((r) => { const c = r.clone(); caches.open(V).then((ca) => ca.put(req, c)); return r; }).catch(() => caches.match(req))
    : caches.match(req).then((m) => m || fetch(req).then((r) => { const c = r.clone(); caches.open(V).then((ca) => ca.put(req, c)); return r; })));
});
