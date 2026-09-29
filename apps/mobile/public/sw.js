/* global self, caches */
/*
 * Siena web: works offline once opened (installable PWA, spec §173).
 *
 * - Pages: network first, so an update is picked up as soon as there is
 *   connection; offline (or a Wi‑Fi that does not answer within a few
 *   seconds), the last saved app shell is served. A new page is saved only
 *   once its code is saved too, so an offline open never gets a page whose
 *   scripts it cannot load (a blank screen).
 * - /_expo and /assets: content-hashed, never change → cache first.
 * - /api/*: never touched (the server's answers must be live).
 *
 * Financial data is not here: it lives in the browser's own storage (SQLite
 * on OPFS). This cache only holds the app's code, fonts and icons.
 */
const CACHE = 'siena-shell-v4';
const SHELL = ['/manifest.webmanifest', '/icons/icon-180.png', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL);
      // The bundles the current page needs, so the first offline open already works.
      const page = await fetch('/', { cache: 'no-store' });
      if (!page.ok || page.redirected) return self.skipWaiting(); // signed out: cache on the next visit
      await cache.put('/', page.clone());
      const html = await page.text();
      const assets = [...html.matchAll(/(?:src|href)="(\/_expo\/[^"]+)"/g)].map((m) => m[1]);
      // The SQLite engine too (served only with a session, like the page).
      await cache.addAll([...assets, '/boot.js', '/sqljs/sql-wasm-browser.js', '/sqljs/sql-wasm-browser.wasm']);
      await self.skipWaiting();
    })(),
  );
});

/** How long a page may take before the saved one is shown instead. */
const NAVIGATION_TIMEOUT_MS = 4000;

/** Saves a fresh page as the app shell once every script and style it uses is saved; otherwise keeps the old one. */
async function saveShell(page) {
  const cache = await caches.open(CACHE);
  const html = await page.clone().text();
  const assets = [...html.matchAll(/(?:src|href)="(\/_expo\/[^"]+)"/g)].map((m) => m[1]);
  for (const asset of assets) {
    if (await cache.match(asset)) continue;
    const res = await fetch(asset);
    if (!res.ok) return;
    await cache.put(asset, res);
  }
  await cache.put('/', page);
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/login/') || url.pathname === '/healthz' || url.pathname.startsWith('/diag.')) return;

  if (request.mode === 'navigate') {
    const network = fetch(request);
    // Only the real app shell is kept (never the login page a signed-out visit redirects to), after its code.
    event.waitUntil(network.then((fresh) => (fresh.ok && !fresh.redirected ? saveShell(fresh.clone()) : undefined)).catch(() => undefined));
    event.respondWith(
      (async () => {
        const saved = await caches.match('/');
        if (!saved) return network;
        // A connection that does not answer: open with what is saved.
        const slow = new Promise((resolve) => setTimeout(() => resolve(saved), NAVIGATION_TIMEOUT_MS));
        return Promise.race([network.catch(() => saved), slow]);
      })(),
    );
    return;
  }

  // The app asking for its own page (to check for a new version): always the network, never saved.
  if (url.pathname === '/') return;

  // The SQLite engine (sql.js) changes only with an app update, which bumps CACHE.
  if (url.pathname.startsWith('/_expo/') || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/sqljs/')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh.ok) (await caches.open(CACHE)).put(request, fresh.clone());
        return fresh;
      })(),
    );
    return;
  }

  // Icons, manifest, favicon: serve what we have, refresh in the background.
  event.respondWith(
    (async () => {
      const cached = await caches.match(request);
      const refresh = fetch(request)
        .then(async (fresh) => {
          if (fresh.ok) await (await caches.open(CACHE)).put(request, fresh.clone());
          return fresh;
        })
        .catch(() => undefined);
      return cached ?? (await refresh) ?? Response.error();
    })(),
  );
});
