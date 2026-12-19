/* Only versioned application assets and public app icons are cached. Ledger,
 * auth, API and RSC responses always use the network, including when the app
 * is installed. */
const CACHE_PREFIX = "luy-";
const ASSET_CACHE = "luy-v2-assets";
const ICON_CACHE = "luy-v1-icons";
const MAX_ASSETS = 96;
const MAX_ICONS = 64;

const OFFLINE_PAGE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">
  <title>Offline | Luy Manager</title>
  <style>
    :root { color-scheme: light dark; --surface: #f4f7f5; --ink: #142c32; --brand: #087f78; --on-brand: #fff; }
    @media (prefers-color-scheme: dark) {
      :root { --surface: #0f1213; --ink: #f2f5f4; }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; min-height: 100dvh; display: grid;
      place-items: center; padding: 1.5rem; text-align: center;
      font-family: system-ui, -apple-system, sans-serif;
      background: var(--surface); color: var(--ink);
    }
    h1 { font-size: 1.5rem; margin: 0 0 .75rem; }
    p { font-size: 1rem; line-height: 1.6; margin: 0 0 1.5rem; max-width: 23rem; }
    a {
      display: inline-flex; align-items: center; min-height: 3rem;
      padding: 0 1.5rem; border-radius: 1rem; text-decoration: none;
      background: var(--brand); color: var(--on-brand); font-size: 1rem; font-weight: 600;
    }
  </style>
</head>
<body>
  <main>
    <h1>Ready when you reconnect</h1>
    <p>Connect to the internet to load your latest balances and save entries.</p>
    <a href="/">Try again</a>
  </main>
</body>
</html>`;

self.addEventListener("install", (event) => {
  // No eager downloads compete with the app's first paint. New workers take
  // control without reloading pages, so an update never discards an entry draft.
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  const enablePreload = self.registration?.navigationPreload
    ? self.registration.navigationPreload.enable().catch(() => undefined)
    : Promise.resolve();

  event.waitUntil(
    Promise.all([
      caches.keys()
        .then((keys) => Promise.all(keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== ASSET_CACHE && key !== ICON_CACHE)
          .map((key) => caches.delete(key))))
        .catch(() => undefined),
      enablePreload,
    ]).then(() => self.clients.claim()),
  );
});

async function putCapped(cache, request, response, maxEntries) {
  await cache.put(request, response);
  const keys = await cache.keys();
  const excess = Math.max(0, keys.length - maxEntries);
  if (excess > 0) {
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  }
}

async function cachedAsset(request, event) {
  let cache;
  try {
    cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
  } catch {
    // Safari can refuse persistent storage. Asset delivery must still work.
  }

  const response = await fetch(request);
  const contentType = response.headers.get("Content-Type") ?? "";
  if (cache && response.ok && !response.redirected && !contentType.includes("text/html")) {
    const copy = response.clone();
    // Keep cache writes alive through worker suspension, and cap storage across
    // releases because old build hashes otherwise accumulate on installed PWAs.
    event.waitUntil(putCapped(cache, request, copy, MAX_ASSETS).catch(() => undefined));
  }
  return response;
}

/* Icons are unhashed, so answer from cache at once and refresh behind it. They
 * have their own cache: sharing the capped asset cache would evict script chunks. */
async function cachedIcon(request, event) {
  let cache;
  let cached;
  try {
    cache = await caches.open(ICON_CACHE);
    cached = await cache.match(request);
  } catch {
    // Same Safari storage refusal as above. Fall through to the network.
  }
  const refreshed = fetch(request).then((response) => {
    const contentType = response.headers.get("Content-Type") ?? "";
    if (cache && response.ok && !response.redirected && !contentType.includes("text/html")) {
      event.waitUntil(putCapped(cache, request, response.clone(), MAX_ICONS).catch(() => undefined));
    }
    return response;
  });
  if (!cached) return refreshed;
  event.waitUntil(refreshed.catch(() => undefined));
  return cached;
}

function offlineResponse() {
  return new Response(OFFLINE_PAGE, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cachedAsset(request, event));
    return;
  }

  if (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/icon.svg" ||
    url.pathname === "/favicon.ico"
  ) {
    event.respondWith(cachedIcon(request, event));
    return;
  }

  // Pass auth and API requests directly through, including their navigations.
  if (/^\/(auth|login|api)(\/|$)/.test(url.pathname)) return;
  if (request.mode === "navigate") {
    // Navigation Preload starts the SSR request in parallel with worker boot
    // instead of serialising them on cold PWA launches.
    event.respondWith(
      Promise.resolve(event.preloadResponse)
        .then((preloaded) => preloaded || fetch(request))
        .catch(offlineResponse),
    );
  }
});
