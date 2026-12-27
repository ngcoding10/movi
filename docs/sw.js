// Lets Movi open at once on a second visit, and without a connection.
//
// The app's own files (index.html and everything it needs) are kept as one set. A visit gets the set that is here,
// while this script asks the site for all of them in the background. When any has changed, a whole new set is stored
// and the page is told: it starts again by itself if nobody has touched it yet, and offers to otherwise. Files of two
// versions are never mixed, and nothing has to be listed or numbered by hand when the site changes: the files to keep
// are read from index.html and from the scripts themselves.
//
// Only the app is handled here. The list pages, the guides and all other pages load as if this file didn't exist.
// To switch all of this off, replace this file with:
//   self.addEventListener("install", () => self.skipWaiting());
//   self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.map((n) => caches.delete(n)))).then(() => self.registration.unregister())));
const ROOT = new URL("./", self.location).href;
const PAGE = ROOT;                     // the address index.html is kept under
const NOTE = `${ROOT}current-set`;     // in the cache "movi-meta": the name of the set in use
const ASKED = `${ROOT}last-check`;      // and when the site was last asked for changes
const EVERY = 10 * 60000;              // (as long as browsers keep the site's files anyway)
const FILMS = "movi-films";            // film data; its addresses change with its content
const KEEP_FILMS = /^data\/(start\.json|index\.json|daily\.json|similar\.json|pics\/)/;

self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(update("default").catch(() => {})); });
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const current = async () => { const r = await (await caches.open("movi-meta")).match(NOTE); return r ? r.text() : null; };
const sets = new Map();                // page -> the set it was opened with

self.addEventListener("fetch", (e) => {
  const { request } = e;
  if (request.method !== "GET" || !request.url.startsWith(ROOT)) return;
  const path = request.url.slice(ROOT.length).split(/[?#]/)[0];
  if (request.mode === "navigate") {
    if (path === "" || path === "index.html") e.respondWith(openPage(e));
    return;
  }
  if (request.cache === "reload" || path === "sw.js") return;
  if (path.startsWith("data/")) {
    if (KEEP_FILMS.test(path)) e.respondWith(films(request));
    return;
  }
  const from = request.referrer.startsWith(ROOT) ? request.referrer.slice(ROOT.length).split(/[?#]/)[0] : "";
  if (/\//.test(path) && !/^(js|fonts)\//.test(path)) return;
  if (/^(lists|guides)\//.test(from) || (/\.html$/.test(from) && from !== "index.html")) return;
  e.respondWith(file(e));
});

async function openPage(e) {
  const set = await current();
  const page = set && (await caches.has(set)) && (await (await caches.open(set)).match(PAGE));
  const asked = await (await caches.open("movi-meta")).match(ASKED);
  if (!page || !asked || Date.now() - Number(await asked.text()) > EVERY) e.waitUntil(update().catch(() => {}));
  if (!page) return fetch(e.request);
  if (e.resultingClientId) sets.set(e.resultingClientId, set);
  return page;
}

async function file(e) {
  const set = sets.get(e.clientId) || (await current());
  const kept = set && (await caches.has(set)) && (await (await caches.open(set)).match(e.request.url.split("?")[0]));
  return kept || fetch(e.request);
}

async function films(request) {
  const cache = await caches.open(FILMS);
  const kept = await cache.match(request.url);
  if (kept) return kept;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    const path = request.url.split("?")[0];
    // (Its older versions go.)
    cache.keys().then((all) => Promise.all(all.filter((r) => r.url.split("?")[0] === path).map((r) => cache.delete(r)))).then(() => cache.put(request.url, copy)).catch(() => {});
  }
  return res;
}

// ---------- Keeping the set up to date ----------
let updating = null;
const update = (cache = "no-cache") => (updating ||= readSet(cache).finally(() => { updating = null; }));

async function get(url, cache) {
  const res = await fetch(url, { cache });
  if (!res.ok || res.redirected) throw new Error(`${url} ${res.status}`);
  return res;
}
/** The files a file names: scripts and styles in the page, imports in a script, fonts in a style sheet. */
function named(url, text) {
  const found = url === PAGE ? [...text.matchAll(/<(?:link|script)\b[^>]*\s(?:href|src)="([^"]+)"[^>]*>/g)].filter((m) => /rel="(modulepreload|stylesheet|icon|manifest|preload)"|^<script/.test(m[0])).map((m) => m[1])
    : /\.js$/.test(url) ? [...text.matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+\.js)["']/g)].map((m) => m[1])
    : /\.css$/.test(url) ? [...text.matchAll(/url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/g)].map((m) => m[1]) : [];
  return found.map((f) => new URL(f, url).href.split(/[?#]/)[0]).filter((f) => f.startsWith(ROOT) && !f.startsWith(`${ROOT}data/`));
}
async function readSet(cache) {
  const files = new Map();
  const add = async (url) => {
    if (files.has(url)) return;
    files.set(url, null);
    const res = await get(url, cache);
    files.set(url, res);
    if (url === PAGE || /\.(js|css)$/.test(url)) await Promise.all(named(url, await res.clone().text()).map(add));
  };
  await add(PAGE);
  await (await caches.open("movi-meta")).put(ASKED, new Response(String(Date.now())));
  const was = await current();
  const old = was && (await caches.has(was)) ? await caches.open(was) : null;
  const same = async ([url, res]) => {
    const kept = old && (await old.match(url));
    if (!kept) return false;
    const [a, b] = await Promise.all([kept.arrayBuffer(), res.clone().arrayBuffer()].map(async (x) => new Uint8Array(await x)));
    return a.length === b.length && a.every((n, i) => n === b[i]);
  };
  if (old && (await Promise.all([...files].map(same))).every(Boolean)) return;
  const name = `movi-set-${Date.now()}`;
  const next = await caches.open(name);
  await Promise.all([...files].map(([url, res]) => next.put(url, res)));
  await (await caches.open("movi-meta")).put(NOTE, new Response(name));
  // The set before this one stays while pages opened with it may still need a file of it.
  const names = (await caches.keys()).filter((n) => n.startsWith("movi-set-") && n !== name && n !== was);
  await Promise.all(names.map((n) => caches.delete(n)));
  if (was) for (const page of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) if ([PAGE, `${ROOT}index.html`].includes(page.url.split(/[?#]/)[0])) page.postMessage("movi:new-version");
}
