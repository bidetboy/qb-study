// Service worker: makes QB Study installable and lets the app shell open with no connection.
// `npm run stamp` rewrites VERSION and SHELL on every deploy, so each release gets a fresh cache
// and old caches are deleted once the new worker takes over.
const VERSION = 'cd920e85';
const SHELL = [
  'styles.css?v=cd920e85',
  'js/api.js?v=cd920e85',
  'js/app.js?v=cd920e85',
  'js/auth.js?v=cd920e85',
  'js/browse.js?v=cd920e85',
  'js/cloze.js?v=cd920e85',
  'js/config.js?v=cd920e85',
  'js/convert.js?v=cd920e85',
  'js/delimited.js?v=cd920e85',
  'js/filters.js?v=cd920e85',
  'js/importer.js?v=cd920e85',
  'js/judge.js?v=cd920e85',
  'js/multiplayer.js?v=cd920e85',
  'js/pwa.js?v=cd920e85',
  'js/qview.js?v=cd920e85',
  'js/reader.js?v=cd920e85',
  'js/sets.js?v=cd920e85',
  'js/srs.js?v=cd920e85',
  'js/store.js?v=cd920e85',
  'js/theme.js?v=cd920e85',
  'js/util.js?v=cd920e85',
  'manifest.webmanifest',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-192.png',
  'icons/icon-maskable-512.png',
  'icons/icon.svg',
];

const CACHE = `qbstudy-${VERSION}`;
const SUPABASE_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@';
// On the local dev server always go to the network, so edits show up without restamping.
const DEV = ['localhost', '127.0.0.1', '[::1]'].includes(self.location.hostname);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(['./', ...SHELL]))
      .catch(() => { /* a failed precache only costs offline support; never block the update */ })
      .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('qbstudy-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheKey = request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(cacheKey, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(cacheKey, { ignoreSearch: cacheKey === './' });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // The page itself: always try for the newest version, fall back to the cached copy offline.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, './'));
    return;
  }

  // The pinned Supabase client never changes, so serve it from the cache.
  if (url.href.startsWith(SUPABASE_LIB)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Everything else from another origin (QB Reader API, Supabase data) goes straight to the network.
  if (url.origin !== self.location.origin || url.pathname.endsWith('/api/db')) return;

  // Stamped files (?v=hash) never change under the same URL, so the cache is always right.
  if (!DEV && url.searchParams.has('v')) {
    event.respondWith(cacheFirst(request));
    return;
  }
  event.respondWith(networkFirst(request));
});
