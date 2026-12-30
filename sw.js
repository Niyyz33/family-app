// Opens the app with no signal (last copy), and shows notifications.
const CACHE = 'family-2026.12.30.1008'; // stamped by release.sh
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'core.js', 'world.js', 'drive.js', 'config.js', 'fonts/familjen.woff2', 'fonts/figtree.woff2', 'vendor/confetti.js', 'art/day-base.webp', 'art/day-kitchen.webp', 'art/day-bins.webp', 'art/day-binsg.webp', 'art/day-lancer.webp', 'art/day-corolla.webp', 'art/day-mini.webp', 'art/dusk-base.webp', 'art/dusk-kitchen.webp', 'art/dusk-bins.webp', 'art/dusk-binsg.webp', 'art/dusk-lancer.webp', 'art/dusk-corolla.webp', 'art/dusk-mini.webp', 'art/night-base.webp', 'art/night-kitchen.webp', 'art/night-bins.webp', 'art/night-binsg.webp', 'art/night-lancer.webp', 'art/night-corolla.webp', 'art/night-mini.webp', 'art/car-lancer.webp', 'art/car-corolla.webp', 'art/car-mini.webp', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('family-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => { // newest first, saved copy if the signal is bad
    const c = await caches.open(CACHE), saved = () => c.match(e.request, { ignoreSearch: true });
    if (/\/(art|fonts|vendor)\//.test(u.pathname)) { const s = await saved(); if (s) return s; } // pictures only change with a new version
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(u.origin + u.pathname, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(r => setTimeout(r, 2500)).then(saved);
    return Promise.race([net.catch(saved), slow.then(r => r || net)]).then(r => r || Response.error());
  })());
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'Family HQ' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Family HQ', { body: d.body || '', icon: 'icons/icon-192.png', tag: d.tag, renotify: !!d.tag, data: { go: d.go || 'today' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const go = (e.notification.data || {}).go || 'today';
  e.waitUntil((async () => {
    try { await (await caches.open('fam-tap')).put('tap', new Response(JSON.stringify({ go, at: Date.now() }))); } catch { /* the message below still goes */ }
    const cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of cs) if (c.url.startsWith(self.registration.scope)) { c.postMessage({ go }); return c.focus(); }
    return self.clients.openWindow('./?go=' + encodeURIComponent(go));
  })());
});
