/* Sticky Wings service worker: makes the app installable, loads fast, and shows the menu offline. */
const VERSION = 'sw-v14';
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;
const SHELL = ['/', '/manifest.webmanifest', '/icons/logo.svg', '/icons/icon-192.png', '/icons/apple-touch-icon.png'];

// Save the app for offline use: the page of the live design plus the script and styles that page loads.
// Each file is saved on its own, so one missing file can't stop the app from working offline.
async function precache() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.all(SHELL.map((url) => cache.add(url).catch(() => {})));
  const page = await cache.match('/');
  if (!page) return;
  const html = await page.text();
  const assets = [...html.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]);
  await Promise.all(assets.map((url) => cache.add(url).catch(() => {})));
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The store's order page and admin API always go straight to the network.
  if (url.pathname.startsWith('/admin') || url.pathname.startsWith('/api/admin')) return;

  // Menu + store info: fresh when online, last saved copy when offline.
  if (url.pathname === '/api/bootstrap') {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }
  // Order status and anything else under /api: network only.
  if (url.pathname.startsWith('/api/')) return;

  // Page loads: fresh when online, cached app shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(pageLoad(request));
    return;
  }

  // Scripts and styles: fresh when online (so they always match the page), saved copy when offline.
  if (/\.(?:js|css)$/.test(url.pathname)) {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  // Icons and photos: serve from cache, refresh in the background.
  event.respondWith(staleWhileRevalidate(request));
});

async function networkFirst(request, cacheName, fallbackUrl) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(fallbackUrl || request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(fallbackUrl || request);
    if (cached) return markOffline(cached);
    throw err;
  }
}

/** Tag a saved copy so the page can tell the customer they're offline. */
function markOffline(response) {
  const headers = new Headers(response.headers);
  headers.set('X-Offline', '1');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function pageLoad(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    // Offline: this exact page if we have it, otherwise any saved copy of the app.
    const cached = (await cache.match(request)) || (await cache.match('/', { ignoreSearch: true }));
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || network;
}

