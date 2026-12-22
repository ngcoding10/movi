import { norm } from "./util.js";
import { DATA_VERSION, SIZE } from "./data-version.js";
import { createFuzzyIndex } from "./fuzzy.js";

// Versioned URLs: the browser may reuse its copy without asking the server, until the data changes.
const dataUrl = (path) => fetch(`data/${path}?v=${DATA_VERSION}`, { cache: "force-cache" });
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

// The catalogue has two parts (see tools/build_catalogue.py). The best-known films, the "core", arrive when the
// site opens; browsing, suggestions and the instant search use those. All others are fetched in small files when
// something needs them: a search (tail.js), a saved list, a link to a film. A film's id says which part it is in.
let DB = null;
let ready = null;
const tail = new Map();      // id -> film, for every film outside the core met so far
const shardCache = new Map();

export function loadFilms() {
  return (ready ||= load().catch((e) => { ready = null; throw e; }));
}

// A film of the core. Its title is normalised for searching when that is first needed, which prepareTitles spreads out:
// doing all of them at once would hold up a slow phone just as the first screen appears.
class CoreFilm {
  #n = null;
  constructor(id, [title, year, g, pop, alt]) {
    Object.assign(this, { id, title, year, g, pop, art: 0 });
    // `alt`: a film's other names ("Se7en" for "Seven"), so search and list matching find it either way.
    this.alt = (alt || []).map(norm).filter(Boolean);
  }
  get n() { return (this.#n ??= norm(this.title)); }
}
function prepareTitles(films, from = 0) {
  const end = Math.min(films.length, from + 3000);
  for (let i = from; i < end; i++) films[i].n;
  if (end < films.length) setTimeout(prepareTitles, 30, films, end);
}

async function load() {
  const raw = await dataFile("index.json");
  const db = {
    genres: raw.genres,
    shard: raw.shard,
    more: raw.more,
    total: raw.total,
    films: raw.films.map((row, id) => new CoreFilm(id, row)),
  };
  // A film's id is its position in the catalogue and never changes (rankings are saved by id), so new films
  // are added at the end. Anything that wants "most popular first" uses this order, not the ids.
  db.byPop = [...db.films].sort((a, b) => b.pop - a.pop || a.id - b.id);
  const counts = new Array(db.genres.length).fill(0);
  db.byPop.slice(0, 3000).forEach((f) => f.g.forEach((g) => counts[g]++));
  db.genreFreq = counts.map((c) => Math.max(c, 1) / 3000);
  DB = db;
  setTimeout(prepareTitles, 300, db.films);
  return DB;
}

export const genreFreq = (name) => DB.genreFreq[DB.genres.indexOf(name)] ?? 0.05;

/** False until the film database has arrived; the welcome page can be drawn before it does. */
export const filmsLoaded = () => DB !== null;
/** How many films there are in all (known before the database arrives), and how many of them are here from the start. */
export const filmCount = () => DB?.total ?? SIZE.total;
export const coreCount = () => DB?.films.length ?? SIZE.core;
/** Every core film, most popular first. */
export const allFilms = () => DB.byPop;
/** A film's title and other names, normalised for matching. */
export const namesOf = (f) => (f.alt.length ? [f.n, ...f.alt] : [f.n]);
export const genres = () => DB?.genres ?? [];
export const genreNames = (f) => f.g.map((i) => DB.genres[i]);
export const genreIndex = (name) => DB.genres.indexOf(name);
/** True for every id the catalogue has, whether or not that film is here yet. */
export const isFilmId = (id) => Number.isInteger(id) && id >= 0 && id < DB.total;

// Stands in for a film whose file hasn't arrived (or can't: offline). It becomes the real one in place.
const blank = (id) => ({ id, title: "Film not loaded", year: 0, g: [], pop: 0, art: 0, n: "", alt: [], missing: true });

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
    Object.assign(f, { title, year, g: g || [], pop: Math.min(links, 14), art: art || 0, n: norm(title), alt: (alt || []).map(norm).filter(Boolean) });
    delete f.missing;
  }
  return f;
}

const moreFile = (n) => {
  if (!shardCache.has(n)) {
    shardCache.set(n, dataFile(`more/${n}.json`).then((rows) => {
      const from = DB.films.length + n * DB.more;
      rows.forEach((row, k) => placeTail(from + k, row));
      return rows;
    }).catch((e) => { shardCache.delete(n); throw e; }));
  }
  return shardCache.get(n);
};
const moreShardOf = (id) => Math.floor((id - DB.films.length) / DB.more);

/**
 * Makes sure these films are here. Never fails and never waits long: whatever can't be had stays `missing`,
 * and a "movi:films" event says when it turns up after all.
 */
export async function ensureFilms(ids) {
  try { await loadFilms(); } catch { return; }
  const wanted = new Set(ids.filter((id) => isFilmId(id) && film(id).missing).map(moreShardOf));
  if (!wanted.size) return;
  let late = false;
  const all = Promise.all([...wanted].map((n) => moreFile(n).then(() => true, () => false)));
  all.then((ok) => { if (late && ok.some(Boolean)) document.dispatchEvent(new CustomEvent("movi:films")); });
  await Promise.race([all, new Promise((r) => setTimeout(() => { late = true; r(); }, 6000))]);
}
addEventListener("online", async () => {
  const lost = [...tail.values()].filter((f) => f.missing).map((f) => f.id);
  if (!lost.length) return;
  await ensureFilms(lost);
  if (lost.some((id) => !film(id).missing)) document.dispatchEvent(new CustomEvent("movi:films"));
});

// ---------- Posters ----------
// Two sources of artwork, and one rule: posters from TMDB may only be shown while the site carries no ads, so a
// publisher ID in docs/config.js switches the whole site to artwork under a free licence from Wikimedia Commons.
// A film with neither gets a poster drawn by Movi (title-poster.js). Posters that Wikipedia itself hosts are "fair
// use" there and not free to use, so Movi never shows those. Which film has what is read when a poster is needed.
export const freeArtOnly = /^ca-pub-\d+$/.test(window.MOVI_CONFIG?.adsense?.client || "");
const POSTER_SHARD = 1000;
const posterShards = new Map();   // n -> array of posters, or null while it is on its way
let posterTimer;
const postersArrived = () => { clearTimeout(posterTimer); posterTimer = setTimeout(() => document.dispatchEvent(new CustomEvent("movi:posters")), 30); };
function loadPosters(n) {
  if (posterShards.has(n)) return;
  posterShards.set(n, null);
  dataFile(`posters/${n}.json`).catch(() => []).then((rows) => { posterShards.set(n, rows); postersArrived(); });
}
let artHere = false, artAsked = false;     // art.json: the free pictures of the core films
function loadArt() {
  if (artAsked) return;
  artAsked = true;
  dataFile("art.json").catch(() => ({})).then((art) => {
    for (const id in art) if (DB.films[id]) DB.films[id].art = art[id];
    artHere = true;
    postersArrived();
  });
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
  const core = f.id < DB.films.length;
  if (core && !freeArtOnly) {
    const n = Math.floor(f.id / POSTER_SHARD);
    const rows = posterShards.get(n);
    if (!rows) { loadPosters(n); return undefined; }
    const p = rows[f.id % POSTER_SHARD];
    if (p) return { kind: "poster", url: `https://image.tmdb.org/t/p/${TMDB_SIZES[size] || "w342"}${p}` };
  }
  if (core && !artHere) { loadArt(); return undefined; }
  return f.art ? { kind: f.art[0] === "p" ? "poster" : "picture", url: commonsUrl(f.art, size) } : null;
}

// ---------- Details ----------
/** For a link to a film: asks for its file at the same time as the film list, so that both are here together. */
export function fetchAhead(id) {
  const path = id < SIZE.core ? `details/${Math.floor(id / SIZE.shard)}.json` : `more/${Math.floor((id - SIZE.core) / SIZE.more)}.json`;
  if (Number.isInteger(id) && id >= 0 && id < SIZE.total) dataUrl(path).catch(() => {});
}

const ARTICLE = { 1: (f) => f.title, 2: (f) => `${f.title} (film)`, 3: (f) => `${f.title} (${f.year} film)` };

/** {cast, plot, href, directors, countries, minutes, credit, about, failed} */
export async function details(id) {
  const shape = (cast, plot, href, directors, countries, minutes, credit, about = "") =>
    ({ cast: cast || [], plot: plot || "", href: (href || "").replace(/ /g, "_"), directors: directors || [], countries: countries || [], minutes: minutes || 0, credit: credit || null, about: about || "" });
  try {
    if (id >= DB.films.length) {
      const rows = await moreFile(moreShardOf(id));
      const [, , , , , , cast, about, article, directors, countries, minutes, credit] = rows[(id - DB.films.length) % DB.more] || [];
      return shape(cast, "", ARTICLE[article]?.(film(id)) ?? article, directors, countries, minutes, credit, about);
    }
    const n = Math.floor(id / DB.shard);
    const key = `d${n}`;
    if (!shardCache.has(key)) shardCache.set(key, dataFile(`details/${n}.json`).catch((e) => { shardCache.delete(key); throw e; }));
    return shape(...((await shardCache.get(key))[id % DB.shard] || []));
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

// Typo-tolerant index over every title and other name. Built the first time a search needs it
// (a one-off cost), never at startup.
let fuzzy = null;
const fuzzyIndex = () => (fuzzy ||= createFuzzyIndex(DB.films, (f) => [f.title, ...f.alt], { weight: (f) => f.pop }));
// Below this many ordinary matches, misspelled ones are added after them.
const FEW = 8;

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
  const hits = fuzzyIndex().search(text, { limit: years.length ? limit * 3 : limit, filter });
  const films = hits.map((h) => h.item);
  if (years.length) films.sort((a, b) => years.includes(b.year) - years.includes(a.year));
  return films.slice(0, limit);
}

/** The core films that match, best first. tail.js adds the matches from the rest of the catalogue. */
export function searchFilms({ q = "", genre = "", decade = "", sort = "pop", exclude = null } = {}) {
  const tokens = norm(q).split(" ").filter(Boolean);
  const years = tokens.filter((t) => YEAR.test(t)).map(Number);
  const words = tokens.filter((t) => !YEAR.test(t));
  const g = genre ? DB.genres.indexOf(genre) : -1;
  const dec = decade ? Number(decade) : null;
  const out = [];
  // Typed in another alphabet: the core only knows Latin names, tail.js finds the film by its original title.
  if (q.trim() && !tokens.length) return out;
  for (const f of DB.byPop) {
    if (exclude && exclude.has(f.id)) continue;
    if (g >= 0 && !f.g.includes(g)) continue;
    if (dec !== null && (f.year < dec || f.year >= dec + 10)) continue;
    let rel = 0;
    if (years.length) {
      const titleHasYear = years.every((y) => ` ${f.n} `.includes(` ${y} `));
      if (!years.includes(f.year) && !titleHasYear) continue;
      if (titleHasYear) rel += 2;
    }
    if (words.length) {
      const best = relevance(namesOf(f), words);
      if (best < 0) continue;
      rel += best;
    }
    out.push([rel, f]);
  }
  const sorters = {
    pop: (a, b) => b[0] - a[0] || b[1].pop - a[1].pop || a[1].id - b[1].id,
    new: (a, b) => b[0] - a[0] || b[1].year - a[1].year || b[1].pop - a[1].pop || a[1].id - b[1].id,
    old: (a, b) => b[0] - a[0] || a[1].year - b[1].year || b[1].pop - a[1].pop || a[1].id - b[1].id,
    az: (a, b) => a[1].n.localeCompare(b[1].n),
  };
  const found = out.sort(sorters[sort] || sorters.pop).map((x) => x[1]);
  if (!words.length || found.length >= FEW) return found;
  // Few or no matches: the title is probably misspelled. Near matches follow the ordinary ones.
  const have = new Set(found.map((f) => f.id));
  const near = fuzzyFilms(q, {
    limit: 30,
    filter: (f) => !have.has(f.id) && !(exclude && exclude.has(f.id)) && (g < 0 || f.g.includes(g)) && (dec === null || (f.year >= dec && f.year < dec + 10)),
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
