import { norm } from "./util.js";
import { DATA_VERSION, SIZE } from "./data-version.js";
import { createFuzzyIndex } from "./fuzzy.js";
import { byInitials, joinedIn, sequel } from "./meant.js";

// Versioned URLs: the browser may reuse its copy without asking the server, until the data changes.
const dataUrl = (path) => fetch(`data/${path}${path.includes("?") ? "&" : "?"}v=${DATA_VERSION}`, { cache: "force-cache" });
/** A data file, tried twice. Rejects when it can't be had (offline, or not there). */
export async function dataFile(path) {
  for (let left = 1; ; left--) {
    try {
      const res = await dataUrl(path);
      if (!res.ok) throw Object.assign(new Error(`${path} ${res.status}`), { status: res.status });
      return await res.json();
    } catch (e) {
      if (!left || e.status === 404) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

// The catalogue comes in parts (see tools/build_catalogue.py and tools/site_mode.py):
//   the start   the 1,000 best-known films with their pictures, one small file: the first screen needs no more
//   the core    43,000 films, for searching and everything that looks at many films. Fetched when somebody needs it, or
//               once the first screen stands
//   the others  390,000 films in small files, fetched for a search (tail.js), a saved list or a link to a film
// A film's id is its position in the catalogue. It never changes (rankings are saved by id), and tells which part a
// film is in.
let DB = null;               // {genres, films (by id), byPop, genreFreq}
let whole = false;           // all of the core is here
let starting = null, loading = null;
const tail = new Map();      // id -> film, for every film outside the core met so far

/** The start, or more: enough for Discover, the welcome page and any one film. */
export function loadStart() {
  if (DB) return Promise.resolve();
  return (starting ||= readStart().catch(() => loadFilms()).finally(() => { starting = null; }));
}
/** The whole core. */
export function loadFilms() {
  return (loading ||= readCore().catch((e) => { loading = null; throw e; }));
}

// A film of the core. Its title is normalised for searching when that is first needed, which prepareSearch spreads out:
// doing all of them at once would hold up a slow phone just as the first screen appears.
// `alt`: a film's other names ("Se7en" for "Seven"), so search and list matching find it either way.
// `pic`: its picture as in data/pics, 0 when it has none, undefined while that isn't known.
class CoreFilm {
  #n = null;
  #alt = null;
  constructor(id, [title, year, g, pop, alt], pic) { Object.assign(this, { id, title, year, g, pop, pic }); this.#alt = alt || []; }
  get n() { return (this.#n ??= norm(this.title)); }
  get alt() { return Array.isArray(this.#alt) ? (this.#alt = { names: this.#alt.map(norm).filter(Boolean) }).names : this.#alt.names; }
  /** The free picture (not a TMDB poster), when it has one. */
  get art() { return this.pic && this.pic[0] !== "/" ? this.pic : 0; }
}
const byFame = (a, b) => b.pop - a.pop || a.id - b.id;
// New films are added at the end of the catalogue, so anything that wants "most popular first" uses byPop, not the ids.
function database(genres, films, byPop) {
  const counts = new Array(genres.length).fill(0);
  const known = byPop.slice(0, 3000);
  known.forEach((f) => f.g.forEach((g) => counts[g]++));
  return { genres, films, byPop, genreFreq: counts.map((c) => Math.max(c, 1) / known.length) };
}
const pause = () => new Promise((r) => setTimeout(r));

async function readStart() {
  // The address stands in index.html, where the browser sees it first.
  const res = await fetch(document.getElementById("start-films").href, { cache: "force-cache" });
  if (!res.ok) throw new Error(`start ${res.status}`);
  const { genres, films } = await res.json();
  if (DB) return;
  const all = [];
  for (const [id, title, year, g, pop, alt, pic] of films) all[id] = new CoreFilm(id, [title, year, g, pop, alt], pic);
  DB = database(genres, all, all.filter(Boolean).sort(byFame));
}

async function readCore() {
  const raw = await dataFile("index.json");
  const films = [];
  // In portions, so that the page keeps answering to a finger meanwhile.
  for (let i = 0; i < raw.films.length; i++) {
    if (i && i % 6000 === 0) await pause();
    films.push(new CoreFilm(i, raw.films[i], DB?.films[i]?.pic));
  }
  await pause();
  const db = database(raw.genres, films, [...films].sort(byFame));
  DB?.films.forEach((f, id) => { if (f.pic !== undefined) films[id].pic = f.pic; });     // (learnt since)
  DB = db;
  whole = true;
  setTimeout(prepareSearch, 400);
}

export const genreFreq = (name) => DB.genreFreq[DB.genres.indexOf(name)] ?? 0.05;

/** False until the first films have arrived; some screens can be drawn before they do. */
export const filmsLoaded = () => DB !== null;
/** Whether all of the core is here: before that, only the best-known films can be found. */
export const allFilmsHere = () => whole;
/** How many films there are in all, and how many of them are in the core. */
export const filmCount = () => SIZE.total;
export const coreCount = () => SIZE.core;
/** Every core film that is here, most popular first. */
export const allFilms = () => DB.byPop;
/** A film's title and other names, normalised for matching. */
export const namesOf = (f) => (f.alt.length ? [f.n, ...f.alt] : [f.n]);
export const genres = () => DB?.genres ?? [];
export const genreNames = (f) => f.g.map((i) => DB.genres[i]);
export const genreIndex = (name) => DB.genres.indexOf(name);
/** True for every id the catalogue has, whether or not that film is here yet. */
export const isFilmId = (id) => Number.isInteger(id) && id >= 0 && id < SIZE.total;

// Stands in for a film whose file hasn't arrived (or can't: offline). It becomes the real one in place.
const blank = (id) => ({ id, title: "Film not loaded", year: 0, g: [], pop: 0, pic: 0, art: 0, n: "", alt: [], missing: true });

/**
 * The film with this id. Always an object, so one unreachable file never breaks a list: a film that isn't here
 * yet has `missing: true`. Call `ensureFilms` first wherever ids come from outside the core.
 */
export function film(id) {
  if (DB.films[id]) return DB.films[id];
  if (!Number.isInteger(id) || id < 0) return undefined;
  if (!tail.has(id)) tail.set(id, blank(id));
  return tail.get(id);
}

/** Takes in what a search file or a film file says about a film outside the core. */
export function placeTail(id, [title, year, g, links, alt, art]) {
  const f = film(id);
  if (f.missing) {
    Object.assign(f, { title, year, g: g || [], pop: Math.min(links, 14), pic: art || 0, art: art || 0, n: norm(title), alt: (alt || []).map(norm).filter(Boolean) });
    delete f.missing;
  }
  return f;
}

// Files read lately: a visit that opens hundreds of films doesn't keep them all.
const READ = 24;
const files = new Map();
export function keepFile(map, key, read, most = READ) {
  const have = map.get(key);
  if (have) { map.delete(key); map.set(key, have); return have; }       // (used again: now the last to go)
  const file = read().catch((e) => { map.delete(key); throw e; });
  map.set(key, file);
  if (map.size > most) map.delete(map.keys().next().value);
  return file;
}
const moreFile = (n) => keepFile(files, `more/${n}`, () => dataFile(`more/${n}.json`).then((rows) => {
  rows.forEach((row, k) => placeTail(SIZE.core + n * SIZE.more + k, row));
  return rows;
}));
// 50 core films with all that is known of them. Each row ends with what index.json says about the film.
const coreFile = (n) => keepFile(files, `film/${n}`, () => dataFile(`film/${n}.json`).then((rows) => {
  if (!whole) rows.forEach((row, k) => { DB.films[n * SIZE.shard + k] ||= new CoreFilm(n * SIZE.shard + k, row.slice(7)); });
  return rows;
}));
const fileOf = (id) => (id < SIZE.core ? coreFile(Math.floor(id / SIZE.shard)) : moreFile(Math.floor((id - SIZE.core) / SIZE.more)));

/**
 * Makes sure these films are here (up to `few` of them without fetching all of the core). Never fails and never waits long: whatever can't be had stays `missing`,
 * and a "movi:films" event says when it turns up after all.
 */
export async function ensureFilms(ids, few = 2) {
  try { await loadStart(); } catch { return; }
  const missing = () => ids.filter((id) => isFilmId(id) && film(id).missing);
  let wanted = missing();
  // A film has a small file of its own; for a whole list the core is quicker.
  if (!whole && wanted.filter((id) => id < SIZE.core).length > few) { await loadFilms().catch(() => {}); wanted = missing(); }
  if (!wanted.length) return;
  let late = false;
  const one = new Map(wanted.map((id) => [id < SIZE.core ? `c${Math.floor(id / SIZE.shard)}` : `m${Math.floor((id - SIZE.core) / SIZE.more)}`, id]));
  const all = Promise.all([...one.values()].map((id) => fileOf(id).then(() => true, () => false)));
  all.then((ok) => { if (late && ok.some(Boolean)) document.dispatchEvent(new CustomEvent("movi:films")); });
  await Promise.race([all, new Promise((r) => setTimeout(() => { late = true; r(); }, 6000))]);
}
addEventListener("online", async () => {
  for (const [n, rows] of picFiles) if (rows?.failed) picFiles.delete(n);
  if (!DB) return;
  const lost = [...tail.values()].filter((f) => f.missing).map((f) => f.id);
  if (!lost.length) return;
  await ensureFilms(lost);
  if (lost.some((id) => !film(id).missing)) document.dispatchEvent(new CustomEvent("movi:films"));
});
/** Forgets films outside the core that nothing needs any more, once a long visit has gathered many of them. */
export function trimFilms(needed) {
  if (tail.size < 3000) return;
  const keep = needed();
  for (const id of tail.keys()) if (!keep.has(id)) tail.delete(id);
  files.clear();      // (reading a file is what brings its films back)
}

// ---------- Posters ----------
// Two sources of artwork, and one rule: posters from TMDB may only be shown while the site carries no ads, so a
// publisher ID in docs/config.js switches the whole site to artwork under a free licence from Wikimedia Commons.
// A film with neither gets a poster drawn by Movi (title-poster.js). Posters that Wikipedia itself hosts are "fair
// use" there and not free to use, so Movi never shows those. Which film has what is read when a poster is needed.
export const freeArtOnly = /^ca-pub-\d+$/.test(window.MOVI_CONFIG?.adsense?.client || "");
const PIC_SHARD = 500;            // the same as in tools/site_mode.py
const picFiles = new Map();       // n -> the pictures of 500 core films, or null while they are on their way
let picTimer;
const picsArrived = () => { clearTimeout(picTimer); picTimer = setTimeout(() => document.dispatchEvent(new CustomEvent("movi:posters")), 30); };
// (With ads the same file holds other pictures, so it gets another address: a browser may keep the old one for long.)
const picPath = (n) => `pics/${n}.json${freeArtOnly ? "?free" : ""}`;
function loadPics(n) {
  if (picFiles.has(n)) return;
  picFiles.set(n, null);
  dataFile(picPath(n)).catch(() => Object.assign([], { failed: true })).then((rows) => { picFiles.set(n, rows); picsArrived(); });
}

const TMDB_SIZES = { s: "w185", m: "w342", l: "w500" };
const COMMONS = "https://upload.wikimedia.org/wikipedia/commons/";
// An image is "<kind><size><Commons path>" (see build_catalogue.py). Commons serves fixed widths, never wider than the file.
const COMMONS_WIDTH = { 1: null, 2: { s: 250, m: 330, l: 330 }, 3: { s: 250, m: 330, l: 500 } };
function commonsUrl(art, size) {
  const [dir, name] = [art.slice(2, 4), encodeURIComponent(art.slice(5))];
  const width = COMMONS_WIDTH[art[1]]?.[size];
  const path = `${dir[0]}/${dir}/${name}`;
  return width ? `${COMMONS}thumb/${path}/${width}px-${name}` : `${COMMONS}${path}`;
}

/** The film's artwork: {url, kind}, kind "poster" or "picture" (another image of the film); null when it has none; undefined while that isn't known yet. */
export function artwork(f, size = "m") {
  if (f.id < SIZE.core && f.pic === undefined) {
    const rows = picFiles.get(Math.floor(f.id / PIC_SHARD));
    if (!rows) { loadPics(Math.floor(f.id / PIC_SHARD)); return undefined; }
    if (rows.failed) return null;
    f.pic = rows[f.id % PIC_SHARD] || 0;
  }
  if (f.pic?.[0] === "/") return freeArtOnly ? null : { kind: "poster", url: `https://image.tmdb.org/t/p/${TMDB_SIZES[size] || "w342"}${f.pic}` };
  return f.art ? { kind: f.art[0] === "p" ? "poster" : "picture", url: commonsUrl(f.art, size) } : null;
}

// ---------- Films that go together ----------
// For the best-known films, worked out beforehand from who made them, where, and what they are about (tools/build_similar.py).
let goes = null, asking = null;
/** Resolves when it is here or can't be had; never rejects. */
export function loadSimilar() {
  return (asking ||= dataFile("similar.json").then((d) => { goes = { ...d, at: new Map(d.ids.map((id, i) => [id, i])) }; }, () => { asking = null; }));
}
const digit = (c) => { const n = c.charCodeAt(0); return n === 32 ? 92 : n - 33 - (n > 34) - (n > 92); };       // (ALPHABET there)
/** Ids of the films that go with this one, closest first; null when that isn't known. */
export function similar(id) {
  const at = goes?.at.get(id);
  if (at === undefined) return null;
  const from = at * goes.each * 2;
  return Array.from({ length: goes.each }, (_, i) => goes.ids[digit(goes.go[from + 2 * i]) * 93 + digit(goes.go[from + 2 * i + 1])]);
}

// ---------- Details ----------
/** For a link to a film: asks for its files before anything else is ready. */
export function fetchAhead(id) {
  if (!isFilmId(id)) return;
  dataUrl(id < SIZE.core ? `film/${Math.floor(id / SIZE.shard)}.json` : `more/${Math.floor((id - SIZE.core) / SIZE.more)}.json`).catch(() => {});
  if (id < SIZE.core) loadPics(Math.floor(id / PIC_SHARD));
}

const ARTICLE = { 1: (f) => f.title, 2: (f) => `${f.title} (film)`, 3: (f) => `${f.title} (${f.year} film)` };

/** {cast, plot, href, directors, countries, minutes, credit, about, failed} */
export async function details(id) {
  const shape = (cast, plot, href, directors, countries, minutes, credit, about = "") =>
    ({ cast: cast || [], plot: plot || "", href: (href || "").replace(/ /g, "_"), directors: directors || [], countries: countries || [], minutes: minutes || 0, credit: credit || null, about: about || "" });
  try {
    if (id >= SIZE.core) {
      const [, , , , , , cast, about, article, directors, countries, minutes, credit] = (await fileOf(id))[(id - SIZE.core) % SIZE.more] || [];
      return shape(cast, "", ARTICLE[article]?.(film(id)) ?? article, directors, countries, minutes, credit, about);
    }
    return shape(...((await fileOf(id))[id % SIZE.shard] || []).slice(0, 7));
  } catch {
    return { ...shape(), failed: true };
  }
}

// Whole sentences, up to about 700 letters: the same length as the descriptions Movi holds.
function shorten(text, limit = 700) {
  if (text.length <= limit) return text;
  const end = text.lastIndexOf(". ", limit);
  return end > 200 ? text.slice(0, end + 1) : `${text.slice(0, limit).trimEnd()}…`;
}

// The opening lines of a film's Wikipedia article, asked for when the film is opened. Resolves to "" when there is
// nothing to show, for whatever reason: the film page works without it.
const summaries = new Map();
export function wikipediaSummary(href) {
  if (!href) return Promise.resolve("");
  if (!summaries.has(href)) {
    summaries.set(href, (async () => {
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), 8000);
      try {
        const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(href)}`, { signal: stop.signal, referrerPolicy: "no-referrer", credentials: "omit" });
        if (!res.ok) throw new Error(String(res.status));
        const d = await res.json();
        return d.type === "standard" && typeof d.extract === "string" ? shorten(d.extract.trim()) : "";
      } catch {
        summaries.delete(href);
        return "";
      } finally { clearTimeout(timer); }
    })());
  }
  return summaries.get(href);
}

export const YEAR = /^(18[89]|19\d|20\d)\d$/;

// Typo-tolerant index over every title and other name, in portions of 2,000 films: building one takes a few hundredths
// of a second on a slow phone, so they are made one by one while nothing else goes on, and a search that comes before
// that makes the rest itself.
const PORTION = 2000;
let fuzzy = [];
function fuzzyIndex(upTo = Infinity) {
  while (fuzzy.length < upTo && fuzzy.length * PORTION < DB.films.length) {
    const from = fuzzy.length * PORTION;
    fuzzy.push(createFuzzyIndex(DB.films.slice(from, from + PORTION), (f) => [f.title, ...f.alt], { weight: (f) => f.pop }));
    fuzzy[fuzzy.length - 1].size;       // (asking for its size builds it)
  }
  return fuzzy;
}
const typosBuilt = () => whole && fuzzy.length * PORTION >= DB.films.length;
/** Builds what is left of it without holding up the page. Null when it is all there. */
export const typosReady = () => (typosBuilt() ? null : (async () => {
  await loadFilms();
  while (!typosBuilt()) { fuzzyIndex(fuzzy.length + 1); await pause(); }
})());
const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 4000 }) : (fn) => setTimeout(fn, 60);
/** Gets search ready bit by bit once the core is here: first the titles for the ordinary search, then the index for typos. */
function prepareSearch(from = 0) {
  if (from < DB.films.length) {
    const end = Math.min(DB.films.length, from + 1500);
    for (let i = from; i < end; i++) { DB.films[i].n; DB.films[i].alt; }
    return idle(() => prepareSearch(end));
  }
  if (!typosBuilt()) idle(() => { fuzzyIndex(fuzzy.length + 1); prepareSearch(from); });
}
// Below this many ordinary matches, misspelled ones are added after them.
export const FEW = 8;

/** How well a name fits the words typed: 3 the whole name, 2 its beginning, 1 a word in it starts that way, 0 somewhere inside, -1 not at all. */
export function relevance(names, words) {
  const phrase = words.join(" ");
  let best = -1;
  for (const n of names) {
    if (!words.every((w) => n.includes(w))) continue;
    best = Math.max(best, n === phrase ? 3 : n.startsWith(phrase) ? 2 : ` ${n}`.includes(` ${words[0]}`) ? 1 : 0);
  }
  return best;
}

/**
 * Films whose names nearly match what was typed ("avenjers", "avgenrs"), best first.
 * Year words are left out of the comparison; films from a typed year come first.
 */
export function fuzzyFilms(q, { limit = 20, filter = null } = {}) {
  const tokens = norm(q).split(" ").filter(Boolean);
  const years = tokens.filter((t) => YEAR.test(t)).map(Number);
  const text = tokens.filter((t) => !YEAR.test(t)).join(" ");
  if (!text) return [];
  if (!whole) return [];
  const most = years.length ? limit * 3 : limit;
  // (Ordered as fuzzy.js orders them: in broad bands of likeness, best known first within one.)
  const band = (x) => (x >= 0.999 ? 6 : Math.round(x * 5));
  const hits = fuzzyIndex().flatMap((part) => part.search(text, { limit: most, filter }))
    .sort((a, b) => band(b.score) - band(a.score) || b.item.pop - a.item.pop || b.score - a.score);
  const films = hits.slice(0, most).map((h) => h.item);
  // (2049 may be in the title rather than the year it came out.)
  const fits = (f) => years.includes(f.year) || years.some((y) => ` ${f.n} `.includes(` ${y} `));
  if (years.length) films.sort((a, b) => fits(b) - fits(a));
  return films.slice(0, limit);
}

// How much each kind of fit weighs against how well known a film is (0 to 100): somebody who types "django" means Django
// Unchained rather than the Django of 1966, but "z" is Z, not everything that begins with that letter.
const WEIGHT = [0, 8, 20, 80], BEGINS_IN_WHOLE_WORDS = 45;

/**
 * The core films that match, best first. tail.js adds the matches from the rest of the catalogue.
 * `typos`: also look for misspelled titles when little is found.
 */
export function searchFilms({ q = "", genre = "", decade = "", sort = "pop", exclude = null, typos = true } = {}) {
  const tokens = norm(q).split(" ").filter(Boolean);
  const years = tokens.filter((t) => YEAR.test(t)).map(Number);
  const words = tokens.filter((t) => !YEAR.test(t));
  const phrase = words.join(" ");
  const g = genre ? DB.genres.indexOf(genre) : -1;
  const dec = decade ? Number(decade) : null;
  const out = [];
  let clear = false;      // a well-known film's name begins with what was typed
  const allowed = (f) => !(exclude && exclude.has(f.id)) && (g < 0 || f.g.includes(g)) && (dec === null || (f.year >= dec && f.year < dec + 10));
  // Typed in another alphabet: the core only knows Latin names, tail.js finds the film by its original title.
  if (q.trim() && !tokens.length) return out;
  for (const f of DB.byPop) {
    if (!allowed(f)) continue;
    let rel = 0, fit = f.pop;
    if (years.length) {
      const titleHasYear = years.every((y) => ` ${f.n} `.includes(` ${y} `));
      if (!years.includes(f.year) && !titleHasYear) continue;
      if (titleHasYear) { rel += 2; fit += 80; }
    }
    if (words.length) {
      const best = relevance(namesOf(f), words);
      if (best < 0) continue;
      rel += best;
      fit += best === 2 && namesOf(f).some((n) => n.startsWith(`${phrase} `)) ? BEGINS_IN_WHOLE_WORDS : WEIGHT[best];
      if (best > 1 && f.pop >= 40) clear = true;
    }
    out.push([rel, f, fit]);
  }
  // Not a title but what people call it goes first: "alien 2", "lotr", "diehard".
  if (words.length) {
    const next = out.some(([, f]) => f.pop >= 40 && namesOf(f).includes(phrase)) ? null : sequel(words);
    let meant = next ? [next] : !clear && words.length === 1 ? byInitials(phrase) : [];
    let how = () => 0;
    if (!clear && !meant.length && out.length < FEW) {
      const has = joinedIn(words), letters = words.join("");
      meant = DB.byPop.filter((f) => namesOf(f).some(has));
      how = (f) => Math.max(...namesOf(f).map((n) => { const x = n.replace(/ /g, ""); return x === letters ? 2 : x.startsWith(letters) ? 1 : 0; }));
    }
    meant = new Set(meant.filter((f) => allowed(f) && (!years.length || years.includes(f.year))));
    if (meant.size) {
      const others = out.filter(([, f]) => !meant.has(f));
      out.length = 0;
      out.push(...[...meant].map((f) => [9 + how(f), f, 1000 * (1 + how(f)) + f.pop]), ...others);
    }
  }
  const sorters = {
    pop: (a, b) => b[2] - a[2] || a[1].id - b[1].id,
    new: (a, b) => b[0] - a[0] || b[1].year - a[1].year || b[1].pop - a[1].pop || a[1].id - b[1].id,
    old: (a, b) => b[0] - a[0] || a[1].year - b[1].year || b[1].pop - a[1].pop || a[1].id - b[1].id,
    az: (a, b) => a[1].n.localeCompare(b[1].n),
  };
  const found = out.sort(sorters[sort] || sorters.pop).map((x) => x[1]);
  if (!typos || !words.length || found.length >= FEW) return found;
  // What was typed is a title, or the beginning of one: nothing is misspelled, and look-alikes would only be in the way.
  if (words.join("").length > 3 && found.some((f) => relevance(namesOf(f), words) >= 2)) return found;
  // Few or no matches: the title is probably misspelled. Near matches follow the ordinary ones.
  const have = new Set(found.map((f) => f.id));
  const near = fuzzyFilms(q, {
    limit: 30,
    filter: (f) => !have.has(f.id) && allowed(f),
  });
  return found.concat(near);
}

export function topByGenre(name, limit = 20, exclude = null) {
  const g = DB.genres.indexOf(name);
  const out = [];
  for (const f of DB.byPop) {
    if (f.g.includes(g) && !(exclude && exclude.has(f.id))) out.push(f);
    if (out.length >= limit) break;
  }
  return out;
}
