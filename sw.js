/* Laboratory Ledgers service worker: lets the app open without internet. */
const V = 'lab-ledgers-v2';
/* Paths are relative to this file, so the app also works at innovista-shule.vercel.app/lab/ */
const SHELL = ['./', './index.html', './app.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/favicon.png', './assets/Laboratory-ledgers-upload-template.xlsx'];
const LIBS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('lab-ledgers-') && k !== V).map(k => caches.delete(k))))  /* only this app's old caches: other apps share the Hub's address */.then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.hostname.endsWith('supabase.co')) return; // live data is never cached here
  if (LIBS.includes(u.hostname)) { // libraries: cache first
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(e.request, c)); return res; })));
    return;
  }
  if (u.origin === location.origin && u.pathname.startsWith(new URL(self.registration.scope).pathname)) { // app files: network first so updates arrive, cache when offline
    e.respondWith(fetch(e.request).then(res => { const c = res.clone(); caches.open(V).then(x => x.put(e.request, c)); return res; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
  }
});
