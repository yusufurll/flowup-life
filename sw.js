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

// Uçtan uca şifreli bildirim metnini çözer: anahtar, uygulamanın IndexedDB'sinde "dışa aktarılamaz" CryptoKey olarak durur.
// Sunucu yalnızca genel metni ("Bugün tahsilat günün var") bilir; ayrıntı (müşteri, tutar) burada, cihazda açılır.
function idbKey() {
  return new Promise((resolve) => {
    try {
      const r = indexedDB.open('flowup-life', 1);
      r.onupgradeneeded = () => { try { r.result.createObjectStore('kv'); } catch (e) { /* var */ } };
      r.onerror = () => resolve(null);
      r.onsuccess = () => {
        try {
          const g = r.result.transaction('kv', 'readonly').objectStore('kv').get('sync-key');
          g.onsuccess = () => resolve(g.result && g.result.key ? g.result.key : null);
          g.onerror = () => resolve(null);
        } catch (e) { resolve(null); }
      };
    } catch (e) { resolve(null); }
  });
}
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function openReminder(d) {
  if (!d.iv || !d.ct || !d.tag) return null;
  const key = await idbKey();
  if (!key) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv), additionalData: new TextEncoder().encode('reminder:' + d.tag) }, key, unb64(d.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch (e) { return null; }
}

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'FLOWUP', body: event.data ? event.data.text() : '' }; }
  event.waitUntil((async () => {
    const full = await openReminder(d);
    await self.registration.showNotification((full && full.t) || d.title || 'FLOWUP', {
      body: (full && full.b) || d.body || '',
      icon: 'icons/icon-192.png',
      badge: 'icons/badge-72.png',
      tag: d.tag || undefined,
      data: { route: d.route || '/' }
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = (event.notification.data && event.notification.data.route) || '/';
  // Masaüstü yollarını mobil ekranlara çevir (uygulama kapalıyken doğrudan ilgili ekran açılsın)
  const route = raw.startsWith('/lessons') ? '/calendar' + (raw.includes('ags') ? '?tab=ags' : '?tab=uni') : raw.startsWith('/collections') ? '/clients?f=month' : raw.startsWith('/bills') ? '/finance?tab=bills' : raw.startsWith('/subscriptions') ? '/finance?tab=subs' : raw;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      c.postMessage({ type: 'nav', route });
      if ('focus' in c) return c.focus();
    }
    return self.clients.openWindow('./#' + route);
  })());
});
