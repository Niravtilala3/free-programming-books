/* DevFreeBooks service worker: offline shell, cached catalog data and reading list. */
// These two constants are rewritten with hashed build output by astro.config.mjs.
const VERSION = '__BUILD_VERSION__';
const BUILD_ASSETS = [];

const PAGE_CACHE = `fpb-pages-${VERSION}`;
const ASSET_CACHE = `fpb-assets-${VERSION}`;
const DATA_CACHE = `fpb-data-${VERSION}`;
const CACHE_PREFIX = 'fpb-';

const CORE_PAGES = ['/', '/books/', '/courses/', '/casts/', '/more/', '/reading-list/', '/404.html'];
const CORE_STATIC = [
  '/site.webmanifest',
  '/favicon.ico',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/og-image.png',
  '/fonts/inter-latin.woff2',
  '/fonts/inter-latin-ext.woff2',
  '/fonts/jetbrains-mono-latin.woff2',
  '/fonts/jetbrains-mono-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const pages = await caches.open(PAGE_CACHE);
      const assets = await caches.open(ASSET_CACHE);
      const assetUrls = new Set([...CORE_STATIC, ...BUILD_ASSETS]);

      await Promise.allSettled(
        CORE_PAGES.map(async (path) => {
          try {
            const response = await fetch(path, { cache: 'no-cache' });
            if (!response.ok) return;
            await pages.put(new Request(path), response.clone());
          } catch {
            /* a failed precache entry must not block install */
          }
        })
      );

      await Promise.allSettled(
        [...assetUrls].map(async (url) => {
          try {
            const response = await fetch(url, { cache: 'no-cache' });
            if (response.ok) await assets.put(new Request(url), response);
          } catch {
            /* ignore */
          }
        })
      );
    })()
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && !key.endsWith(VERSION)).map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

function cacheNameFor(pathname) {
  if (pathname.startsWith('/data/')) return DATA_CACHE;
  if (pathname.startsWith('/_astro/')) return ASSET_CACHE;
  if (
    pathname.startsWith('/fonts/') ||
    pathname.startsWith('/icon-') ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon.svg' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === '/og-image.png' ||
    pathname === '/site.webmanifest'
  ) {
    return ASSET_CACHE;
  }
  return null;
}

async function matchPage(request) {
  const direct = await caches.match(request, { ignoreSearch: true, ignoreVary: true });
  if (direct) return direct;
  const url = new URL(request.url);
  const withoutSlash = url.pathname.replace(/\/+$/, '');
  for (const candidate of [`${withoutSlash}/`, withoutSlash || '/']) {
    const hit = await caches.match(candidate, { ignoreSearch: true, ignoreVary: true });
    if (hit) return hit;
  }
  return null;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  // Navigations: network-first so fresh content wins; cache keeps the site usable offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(PAGE_CACHE);
            const key = response.redirected ? response.url : request;
            cache.put(key, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          const cached = await matchPage(request);
          if (cached) return cached;
          const fallback =
            (await caches.match('/', { ignoreVary: true })) ||
            (await caches.match('/404.html', { ignoreVary: true }));
          if (fallback) return fallback;
          return new Response(
            '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="font-family:system-ui;background:#070b12;color:#f8fafc;padding:2rem"><h1>You are offline</h1><p>Reconnect and reload to browse DevFreeBooks.</p></body>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
          );
        }
      })()
    );
    return;
  }

  // Catalog data: fresh when online, cached copy when offline.
  if (url.pathname.startsWith('/data/')) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(DATA_CACHE);
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          const cached = await caches.match(request, { ignoreVary: true });
          if (cached) return cached;
          return new Response(JSON.stringify({ v: 1, s: {}, r: [] }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      })()
    );
    return;
  }

  // Static assets (hashed JS/CSS, fonts, icons): cache-first, fill cache on first hit.
  const cacheName = cacheNameFor(url.pathname);
  if (cacheName) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request, { ignoreVary: true });
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const cache = await caches.open(cacheName);
            cache.put(request, response.clone()).catch(() => {});
          }
          return response;
        } catch {
          return new Response('', { status: 504 });
        }
      })()
    );
  }
});
