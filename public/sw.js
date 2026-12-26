const CACHE_NAME = 'mexi-live-v102';

function extractEntryScript(html) {
  if (!html) return '';
  const match = html.match(/\/assets\/([A-Za-z0-9._-]+\.js)(?:[?#"' ]|$)/);
  return match && match[1] ? match[1] : '';
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.includes('/assets/aistudio/')) return;
  if (url.pathname.endsWith('/sw.js') || url.pathname.endsWith('/manifest.webmanifest')) return;
  if (url.searchParams.has('__upd') || url.searchParams.has('__v')) return;

  // Content-hashed Vite JS/CSS bundles: Cache-First for instant startup, never cache HTML error pages
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        const contentType = fresh.headers.get('content-type') || '';
        if (fresh && fresh.ok && !fresh.redirected && !contentType.includes('text/html')) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })
    );
    return;
  }

  // hub-apps.json: Fast network race (800ms) with cache fallback
  if (url.pathname.endsWith('/hub-apps.json')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req, { cache: 'no-store' })
          .then((res) => {
            if (res && res.ok) {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (!cached) {
          const net = await networkPromise;
          return net || new Response('{"version":1,"apps":[]}', {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }

        const timeoutPromise = new Promise((resolve) => {
          setTimeout(() => resolve(null), 800);
        });
        const winner = await Promise.race([networkPromise, timeoutPromise]);
        if (!winner) {
          event.waitUntil(networkPromise);
          return cached;
        }
        return winner;
      })
    );
    return;
  }

  // HTML / app shell: Network-First (with 3000ms timeout) so pushed updates appear automatically on open
  const isNavigation =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html');
  const networkTimeoutMs = isNavigation ? 3000 : 1500;

  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(req);
      let cachedEntry = '';
      if (isNavigation && cached) {
        try {
          cachedEntry = extractEntryScript(await cached.clone().text());
        } catch {
          cachedEntry = '';
        }
      }

      const networkPromise = fetch(req, { cache: 'no-store' })
        .then(async (fresh) => {
          if (fresh && fresh.ok && !fresh.redirected) {
            const contentType = fresh.headers.get('content-type') || '';
            if (!isNavigation || contentType.includes('text/html')) {
              await cache.put(req, fresh.clone());
              if (isNavigation && cachedEntry) {
                try {
                  const freshEntry = extractEntryScript(await fresh.clone().text());
                  if (freshEntry && freshEntry !== cachedEntry) {
                    const clients = await self.clients.matchAll({ type: 'window' });
                    clients.forEach((client) => {
                      client.postMessage({ type: 'MEXI_HTML_UPDATED', entryFile: freshEntry });
                    });
                  }
                } catch {
                  // Ignore entry diff failure
                }
              }
            }
          }
          return fresh;
        })
        .catch(() => null);

      if (!cached) {
        const fresh = await networkPromise;
        return fresh || new Response('Offline', { status: 503 });
      }

      const timeoutPromise = new Promise((resolve) => {
        setTimeout(() => resolve(null), networkTimeoutMs);
      });
      const winner = await Promise.race([networkPromise, timeoutPromise]);
      if (winner) {
        return winner;
      }

      event.waitUntil(networkPromise);
      return cached;
    })
  );
});
