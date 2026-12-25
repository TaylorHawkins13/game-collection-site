// Deliberately minimal — this is what makes the site installable
// ("Add to Home Screen"/"Add to Dock") plus a friendly offline fallback
// page, not a full offline-first rebuild of the app. Real collection
// data comes from Supabase on every page load; caching that here would
// risk showing stale or wrong data (someone else's edits, a price
// that's since changed) with no easy way for a user to tell it's stale.
// So:
// - Images/fonts get cache-first — purely cosmetic if stale, genuinely
//   safe to reuse, and speeds up repeat visits.
// - JS/CSS deliberately do NOT go through this cache (see the real
//   incident below) — they fall straight through to the browser's own
//   native HTTP cache, which already respects the long-lived immutable
//   Cache-Control headers Next.js sets on its hashed build output, so
//   this costs nothing in practice.
// - Page navigations are always network-first — try the real page, and
//   only fall back to the cached offline page if the network is
//   actually down.
// - Anything else (Supabase calls, API routes) isn't touched at all;
//   the fetch handler only intercepts same-origin GET requests.
//
// Real incident (Dec 2026): a Safari "Add to Dock" install got stuck on
// a fully blank page — not an offline-fallback, a genuinely empty
// shell — and neither reloading nor quitting/reopening fixed it, since
// both the install's Cache Storage and its service-worker registration
// live in that pinned app's own isolated storage container, independent
// of the window's lifecycle. Confirmed the live site itself (regular
// Safari, this same Mac) was completely healthy throughout — this was
// never a server/deploy issue. Root cause: JS/CSS were cache-first
// under this same CACHE_NAME, with no versioning and no fallback check
// — once something bad got cached under one of those URLs there was no
// path back to a working state short of the user manually deleting the
// installed app's container outright. Fixed two ways: narrowed
// cache-first to image/font only (above), and bumped CACHE_NAME below
// so the existing activate-handler cleanup (it already deletes any
// cache not matching the current name) sweeps out whatever bad v1
// entries exist on every install that updates, not just the one that
// hit this.
const CACHE_NAME = 'shelf-life-v2';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll([OFFLINE_URL])).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match(OFFLINE_URL))
    );
    return;
  }

  if (['image', 'font'].includes(request.destination)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        });
      })
    );
  }
});
