// FLOWUP LIFE servis çalışanı: çevrimdışı açılış (uygulama kabuğu önbelleği) + Web Push bildirimleri.
// Veriler IndexedDB'de durur; burada yalnızca uygulama dosyaları önbelleğe alınır.
const PREFIX = 'flowup-shell-';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const res = await fetch('precache.json', { cache: 'no-store' });
    const { version, files } = await res.json();
    const cache = await caches.open(PREFIX + version);
    await cache.addAll(['./', 'index.html', ...files]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const res = await fetch('precache.json', { cache: 'no-store' }).catch(() => null);
    const version = res ? (await res.json()).version : null;
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && version && k !== PREFIX + version) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase vb. doğrudan ağa
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try { return await fetch(req); }
      catch { return (await caches.match('index.html')) || (await caches.match('./')) || Response.error(); }
    })());
    return;
  }
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && url.pathname.includes('/assets/')) {
      const keys = await caches.keys();
      const name = keys.find((k) => k.startsWith(PREFIX));
      if (name) (await caches.open(name)).put(req, res.clone());
    }
    return res;
  })());
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'FLOWUP', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(d.title || 'FLOWUP', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-72.png',
    tag: d.tag || undefined,
    data: { route: d.route || '/' }
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const route = (event.notification.data && event.notification.data.route) || '/';
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      c.postMessage({ type: 'nav', route });
      if ('focus' in c) return c.focus();
    }
    return self.clients.openWindow('./#' + route);
  })());
});
