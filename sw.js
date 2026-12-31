// The one service worker for the whole Toybox (every page registers it through common/toybox.js).
// It pre-caches the launcher AND every app's files, so one visit to the launcher makes every app
// available offline. The apps' own sw.js files are retired stubs (they remove the per-app workers
// that older versions installed); don't add a worker to an app.
// Strategy:
// - Pages, scripts, styles and manifests: network first, so an app opened online is always the newest
//   version. If the network doesn't answer within NET_WAIT_MS (slow plane wifi) or fails (offline),
//   the cached copy is served at once; a late answer still refreshes the cache for next time.
// - Everything else (icons, the font): stale-while-revalidate.
// Install downloads every CORE file fresh (bypassing the browser's HTTP cache).
// Adding a page or file: add it to CORE (tools/check-site.js, run by the deploy, fails if one is missing).
// Don't edit CACHE: the deploy (.github/workflows/pages.yml) stamps "toybox-v<number>" here, a number that goes
// up with every commit that changes a published file. "toybox-v0" is what a local server serves.
const CACHE = "toybox-v0";
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-180.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",

  // The shared layer every page loads (timer, components)
  "./common/toybox.css",
  "./common/toybox.js",

  // Spin Shop
  "./spin-shop/",
  "./spin-shop/index.html",
  "./spin-shop/manifest.webmanifest",
  "./spin-shop/icons/icon-180.png",
  "./spin-shop/icons/icon-192.png",
  "./spin-shop/icons/icon-512.png",
  "./spin-shop/icons/icon-maskable-512.png",

  // Kaleidoscope
  "./kaleidoscope/",
  "./kaleidoscope/index.html",
  "./kaleidoscope/manifest.webmanifest",
  "./kaleidoscope/icons/icon-180.png",
  "./kaleidoscope/icons/icon-192.png",
  "./kaleidoscope/icons/icon-512.png",
  "./kaleidoscope/icons/icon-maskable-512.png",

  // Peg Drop
  "./peg-drop/",
  "./peg-drop/index.html",
  "./peg-drop/index.js",
  "./peg-drop/manifest.webmanifest",
  "./peg-drop/icons/icon-180.png",
  "./peg-drop/icons/icon-192.png",
  "./peg-drop/icons/icon-512.png",
  "./peg-drop/icons/icon-maskable-512.png",

  // Rocket Builder
  "./rocket-builder/",
  "./rocket-builder/index.html",
  "./rocket-builder/index.js",
  "./rocket-builder/manifest.webmanifest",
  "./rocket-builder/icons/icon-180.png",
  "./rocket-builder/icons/icon-192.png",
  "./rocket-builder/icons/icon-512.png",
  "./rocket-builder/icons/icon-maskable-512.png",

  // Workshop
  "./workshop/",
  "./workshop/index.html",
  "./workshop/tool-wall.html",
  "./workshop/drill-press.html",
  "./workshop/saw-bench.html",
  "./workshop/hammer-screws.html",
  "./workshop/lathe.html",
  "./workshop/router-table.html",
  "./workshop/wrenches.html",
  "./workshop/measuring.html",
  "./workshop/measuring.js",
  "./workshop/shadow-board.html",
  "./workshop/sanding.html",
  "./workshop/project.html",
  "./workshop/projects.js",
  "./workshop/index.js",
  "./workshop/saw-bench.js",
  "./workshop/hammer-screws.js",
  "./workshop/drill-press.js",
  "./workshop/manifest.webmanifest",
  "./workshop/icons/icon-180.png",
  "./workshop/icons/icon-192.png",
  "./workshop/icons/icon-512.png",
  "./workshop/icons/icon-maskable-512.png",

  // Gear Box
  "./gear-box/",
  "./gear-box/index.html",
  "./gear-box/manifest.webmanifest",
  "./gear-box/icons/icon-180.png",
  "./gear-box/icons/icon-192.png",
  "./gear-box/icons/icon-512.png",
  "./gear-box/icons/icon-maskable-512.png",

  // Marble Run
  "./marble-run/",
  "./marble-run/index.html",
  "./marble-run/index.js",
  "./marble-run/manifest.webmanifest",
  "./marble-run/icons/icon-180.png",
  "./marble-run/icons/icon-192.png",
  "./marble-run/icons/icon-512.png",
  "./marble-run/icons/icon-maskable-512.png",

  // Car Builder
  "./car-builder/",
  "./car-builder/index.html",
  "./car-builder/index.js",
  "./car-builder/manifest.webmanifest",
  "./car-builder/icons/icon-180.png",
  "./car-builder/icons/icon-192.png",
  "./car-builder/icons/icon-512.png",
  "./car-builder/icons/icon-maskable-512.png",

  // Math Grid
  "./math-grid/",
  "./math-grid/index.html",
  "./math-grid/manifest.webmanifest",
  "./math-grid/icons/icon-180.png",
  "./math-grid/icons/icon-192.png",
  "./math-grid/icons/icon-512.png",
  "./math-grid/icons/icon-maskable-512.png",

  // 3D Printer
  "./3d-printer/",
  "./3d-printer/index.html",
  "./3d-printer/index.js",
  "./3d-printer/manifest.webmanifest",
  "./3d-printer/icons/icon-180.png",
  "./3d-printer/icons/icon-192.png",
  "./3d-printer/icons/icon-512.png",
  "./3d-printer/icons/icon-maskable-512.png",

  // Water Table
  "./water-works/",
  "./water-works/index.html",
  "./water-works/index.js",
  "./water-works/manifest.webmanifest",
  "./water-works/icons/icon-180.png",
  "./water-works/icons/icon-192.png",
  "./water-works/icons/icon-512.png",
  "./water-works/icons/icon-maskable-512.png",

  // Construction Site
  "./construction-site/",
  "./construction-site/index.html",
  "./construction-site/excavator.html",
  "./construction-site/concrete.html",
  "./construction-site/wrecking-ball.html",
  "./construction-site/tower-crane.html",
  "./construction-site/forklift.html",
  "./construction-site/forklift.js",
  "./construction-site/manifest.webmanifest",
  "./construction-site/icons/icon-180.png",
  "./construction-site/icons/icon-192.png",
  "./construction-site/icons/icon-512.png",
  "./construction-site/icons/icon-maskable-512.png",

  // Train Builder
  "./train-builder/",
  "./train-builder/index.html",
  "./train-builder/index.js",
  "./train-builder/manifest.webmanifest",
  "./train-builder/icons/icon-180.png",
  "./train-builder/icons/icon-192.png",
  "./train-builder/icons/icon-512.png",
  "./train-builder/icons/icon-maskable-512.png",

  // Bubbles
  "./bubble-machine/",
  "./bubble-machine/index.html",
  "./bubble-machine/index.js",
  "./bubble-machine/manifest.webmanifest",
  "./bubble-machine/icons/icon-180.png",
  "./bubble-machine/icons/icon-192.png",
  "./bubble-machine/icons/icon-512.png",
  "./bubble-machine/icons/icon-maskable-512.png",

  // Hamster
  "./hamster/",
  "./hamster/index.html",
  "./hamster/index.js",
  "./hamster/manifest.webmanifest",
  "./hamster/icons/icon-180.png",
  "./hamster/icons/icon-192.png",
  "./hamster/icons/icon-512.png",
  "./hamster/icons/icon-maskable-512.png",

  // Garden
  "./garden/",
  "./garden/index.html",
  "./garden/manifest.webmanifest",
  "./garden/icons/icon-180.png",
  "./garden/icons/icon-192.png",
  "./garden/icons/icon-512.png",
  "./garden/icons/icon-maskable-512.png",

  // Spinning Tops
  "./spinning-tops/",
  "./spinning-tops/index.html",
  "./spinning-tops/manifest.webmanifest",
  "./spinning-tops/icons/icon-180.png",
  "./spinning-tops/icons/icon-192.png",
  "./spinning-tops/icons/icon-512.png",
  "./spinning-tops/icons/icon-maskable-512.png",

  // Kitchen
  "./kitchen/",
  "./kitchen/index.html",
  "./kitchen/blender.html",
  "./kitchen/cutting-board.html",
  "./kitchen/stand-mixer.html",
  "./kitchen/stove.html",
  "./kitchen/stove.js",
  "./kitchen/manifest.webmanifest",
  "./kitchen/icons/icon-180.png",
  "./kitchen/icons/icon-192.png",
  "./kitchen/icons/icon-512.png",
  "./kitchen/icons/icon-maskable-512.png",

  // Spirograph
  "./spirograph/",
  "./spirograph/index.html",
  "./spirograph/manifest.webmanifest",
  "./spirograph/icons/icon-180.png",
  "./spirograph/icons/icon-192.png",
  "./spirograph/icons/icon-512.png",
  "./spirograph/icons/icon-maskable-512.png",

  // Jigsaw
  "./jigsaw/",
  "./jigsaw/index.html",
  "./jigsaw/index.js",
  "./jigsaw/manifest.webmanifest",
  "./jigsaw/icons/icon-180.png",
  "./jigsaw/icons/icon-192.png",
  "./jigsaw/icons/icon-512.png",
  "./jigsaw/icons/icon-maskable-512.png",

  // Sand Table
  "./sand-table/",
  "./sand-table/index.html",
  "./sand-table/manifest.webmanifest",
  "./sand-table/icons/icon-180.png",
  "./sand-table/icons/icon-192.png",
  "./sand-table/icons/icon-512.png",
  "./sand-table/icons/icon-maskable-512.png",

  // Espresso Machine
  "./espresso-machine/",
  "./espresso-machine/index.html",
  "./espresso-machine/index.js",
  "./espresso-machine/manifest.webmanifest",
  "./espresso-machine/icons/icon-180.png",
  "./espresso-machine/icons/icon-192.png",
  "./espresso-machine/icons/icon-512.png",
  "./espresso-machine/icons/icon-maskable-512.png",

  // Farm
  "./farm/",
  "./farm/index.html",
  "./farm/field.html",
  "./farm/spuds.html",
  "./farm/combine.html",
  "./farm/bales.html",
  "./farm/silage.html",
  "./farm/carrots.html",
  "./farm/muck.html",
  "./farm/woods.html",
  "./farm/woods.js",
  "./farm/berries.html",
  "./farm/cows.html",
  "./farm/sheep.html",
  "./farm/tracks.html",
  "./farm/hens.html",
  "./farm/ewe.html",
  "./farm/ewe.js",
  "./farm/mushrooms.html",
  "./farm/mushrooms.js",
  "./farm/farm.js",
  "./farm/bales.js",
  "./farm/combine.js",
  "./farm/manifest.webmanifest",
  "./farm/icons/icon-180.png",
  "./farm/icons/icon-192.png",
  "./farm/icons/icon-512.png",
  "./farm/icons/icon-maskable-512.png",

  // Sewing Machine
  "./sewing-machine/",
  "./sewing-machine/index.html",
  "./sewing-machine/index.js",
  "./sewing-machine/manifest.webmanifest",
  "./sewing-machine/icons/icon-180.png",
  "./sewing-machine/icons/icon-192.png",
  "./sewing-machine/icons/icon-512.png",
  "./sewing-machine/icons/icon-maskable-512.png",

  // Garbage Truck
  "./garbage-truck/",
  "./garbage-truck/index.html",
  "./garbage-truck/index.js",
  "./garbage-truck/manifest.webmanifest",
  "./garbage-truck/icons/icon-180.png",
  "./garbage-truck/icons/icon-192.png",
  "./garbage-truck/icons/icon-512.png",
  "./garbage-truck/icons/icon-maskable-512.png",

  // Glow Board
  "./glow-board/",
  "./glow-board/index.html",
  "./glow-board/index.js",
  "./glow-board/manifest.webmanifest",
  "./glow-board/icons/icon-180.png",
  "./glow-board/icons/icon-192.png",
  "./glow-board/icons/icon-512.png",
  "./glow-board/icons/icon-maskable-512.png",

  // Circuits
  "./circuits/",
  "./circuits/index.html",
  "./circuits/index.js",
  "./circuits/manifest.webmanifest",
  "./circuits/icons/icon-180.png",
  "./circuits/icons/icon-192.png",
  "./circuits/icons/icon-512.png",
  "./circuits/icons/icon-maskable-512.png",

  // Forge
  "./forge/",
  "./forge/index.html",
  "./forge/index.js",
  "./forge/manifest.webmanifest",
  "./forge/icons/icon-180.png",
  "./forge/icons/icon-192.png",
  "./forge/icons/icon-512.png",
  "./forge/icons/icon-maskable-512.png",

  // Sweet Shop
  "./sweet-shop/",
  "./sweet-shop/index.html",
  "./sweet-shop/index.js",
  "./sweet-shop/manifest.webmanifest",
  "./sweet-shop/icons/icon-180.png",
  "./sweet-shop/icons/icon-192.png",
  "./sweet-shop/icons/icon-512.png",
  "./sweet-shop/icons/icon-maskable-512.png",

  // Drawing
  "./drawing/",
  "./drawing/index.html",
  "./drawing/pages.js",
  "./drawing/glyphs.js",
  "./drawing/words.js",
  "./drawing/index.js",
  "./drawing/manifest.webmanifest",
  "./drawing/icons/icon-180.png",
  "./drawing/icons/icon-192.png",
  "./drawing/icons/icon-512.png",
  "./drawing/icons/icon-maskable-512.png",

  // Ice Cream Shop
  "./ice-cream/",
  "./ice-cream/index.html",
  "./ice-cream/index.js",
  "./ice-cream/manifest.webmanifest",
  "./ice-cream/icons/icon-180.png",
  "./ice-cream/icons/icon-192.png",
  "./ice-cream/icons/icon-512.png",
  "./ice-cream/icons/icon-maskable-512.png",

  // Christmas
  "./christmas/",
  "./christmas/index.html",
  "./christmas/index.js",
  "./christmas/tree.html",
  "./christmas/tree.js",
  "./christmas/snowman.html",
  "./christmas/snowman.js",
  "./christmas/presents.html",
  "./christmas/presents.js",
  "./christmas/snowflakes.html",
  "./christmas/snowflakes.js",
  "./christmas/cookies.html",
  "./christmas/cookies.js",
  "./christmas/manifest.webmanifest",
  "./christmas/icons/icon-180.png",
  "./christmas/icons/icon-192.png",
  "./christmas/icons/icon-512.png",
  "./christmas/icons/icon-maskable-512.png",

  // Laundry
  "./laundry/",
  "./laundry/index.html",
  "./laundry/index.js",
  "./laundry/manifest.webmanifest",
  "./laundry/icons/icon-180.png",
  "./laundry/icons/icon-192.png",
  "./laundry/icons/icon-512.png",
  "./laundry/icons/icon-maskable-512.png",

  // trampoline
  "./trampoline/",
  "./trampoline/index.html",
  "./trampoline/index.js",
  "./trampoline/manifest.webmanifest",
  "./trampoline/icons/icon-180.png",
  "./trampoline/icons/icon-192.png",
  "./trampoline/icons/icon-512.png",
  "./trampoline/icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("toybox-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const NET_WAIT_MS = 3000;
const FRESH_TYPES = ["document", "script", "style", "manifest"];

function isFresh(req, url) {
  if (FRESH_TYPES.indexOf(req.destination) >= 0) return true;
  return /(\/|\.html|\.js|\.css|\.webmanifest)$/.test(url.pathname);
}

// Cache entries are stored without the query string (pages are matched with ignoreSearch), so
// "?tool=..." links don't pile up copies of the same page.
function cacheKey(url) { return url.origin + url.pathname; }

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  // The pages' font comes from Google Fonts; cache it too so the look is the same offline.
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !isFont) return;

  if (sameOrigin && isFresh(req, url)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      // "no-cache" asks the server every time (a cheap "not modified" when nothing changed).
      const network = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then((res) => {
        // A redirect (e.g. a folder without its trailing slash) can't answer a page load from here;
        // let the browser follow it itself.
        if (res.redirected) return fetch(req);
        // waitUntil keeps the worker alive until the copy is saved, also after the page got its answer.
        if (res.ok && res.type === "basic") event.waitUntil(cache.put(cacheKey(url), res.clone()));
        return res;
      });
      const cached = await cache.match(req, { ignoreSearch: true });
      if (!cached) return network;
      // Keep the late answer alive so it still refreshes the cache.
      event.waitUntil(network.catch(() => {}));
      return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(cached), NET_WAIT_MS);
        network.then((res) => { clearTimeout(timer); resolve(res.ok ? res : cached); },
          () => { clearTimeout(timer); resolve(cached); });
      });
    })());
    return;
  }

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: sameOrigin });
      const network = fetch(req)
        .then((res) => {
          // Opaque responses (cross-origin, no-cors) can't be inspected but are safe to cache.
          if (res && (res.ok || res.type === "opaque")) event.waitUntil(cache.put(sameOrigin ? cacheKey(url) : req, res.clone()));
          return res;
        })
        .catch(() => cached);
      if (cached) event.waitUntil(network);
      return cached || network;
    })
  );
});

// The Grown-ups sheet asks which of CORE is saved on this device ("toybox-offline-check"), or asks to
// fetch whatever is missing first ("toybox-offline-fill"). The answer goes back on the message port.
self.addEventListener("message", (event) => {
  const type = event.data && event.data.type;
  const port = event.ports && event.ports[0];
  if (!port || (type !== "toybox-offline-check" && type !== "toybox-offline-fill")) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    if (type === "toybox-offline-fill") {
      await Promise.all(CORE.map(async (u) => {
        if (!(await cache.match(u))) { try { await cache.add(u); } catch (e) { /* still offline: stays missing */ } }
      }));
    }
    const missing = [];
    for (const u of CORE) if (!(await cache.match(u))) missing.push(u);
    port.postMessage({ cache: CACHE, total: CORE.length, missing: missing });
  })());
});
