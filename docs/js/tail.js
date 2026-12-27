// Search in the part of the catalogue that isn't downloaded at the start: some 390,000 lesser-known films.
// tools/build_catalogue.py lists them under every word of their titles, in alphabetical files of about 25 KB
// (data/find/N.json); a search reads the one or few files that cover its most telling word.
import { dataFile, keepFile, film, filmCount, coreCount, allFilmsHere, loadFilms, typosReady, FEW, placeTail, namesOf, relevance, searchFilms, genreIndex, YEAR } from "./films.js";
import { norm } from "./util.js";

// Lower case without accents, words of any alphabet. The same as `fold` in tools/build_catalogue.py: change both or neither.
const LETTERS = { ł: "l", ø: "o", đ: "d", ß: "ss", æ: "ae", œ: "oe", þ: "th", ð: "d", ı: "i", ħ: "h" };
export const fold = (s) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[łøđßæœþðıħ]/g, (c) => LETTERS[c])
    .replace(/['’ʻʼ`]/g, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim();
const STOP = new Set("the a an of and in to on at de la le el il der die das les los un une und et y di da do den det en i o as os".split(" "));
const MAX_FILES = 4;     // read at most this many files for one search

let starts = null;       // first word of each file
const files = new Map();
const findIndex = async () => (starts ||= await dataFile("find/index.json"));
const findFile = (n) => keepFile(files, n, () => dataFile(`find/${n}.json`), 16);

// Files that may hold words beginning with w: those that start inside the range, and the one before it.
const lower = (w) => { let a = 0, b = starts.length; while (a < b) { const m = (a + b) >> 1; if (starts[m] < w) a = m + 1; else b = m; } return a; };
const span = (from, to) => {
  const at = lower(from);
  const out = [];
  for (let n = starts[at] === from ? at : Math.max(0, at - 1); n < starts.length && (starts[n] < to || !out.length); n++) out.push(n);
  return out;
};

function filesFor(words, ending) {
  let best = null;
  for (const w of words) {
    const key = [...w].slice(0, 24).join("");
    const exact = span(key, key + "\u0000");
    const prefix = span(key, key + "\uffff");
    // The last word may still be being typed; the others are complete, unless nothing starts that way.
    let pick = w === ending ? prefix : exact;
    if (pick.length > MAX_FILES) pick = exact;
    if (!best || pick.length < best.length) best = pick;
  }
  return best.slice(0, MAX_FILES);   // a very common word: its first files hold the best-known films
}

/**
 * Films outside the core that match, best first (and core films found by their original title).
 * Throws when the search files can't be reached.
 */
export async function searchTail({ q = "", genre = "", decade = "", exclude = null } = {}) {
  const tokens = fold(q).split(" ").filter(Boolean);
  if (!tokens.length || filmCount() <= coreCount()) return [];
  const years = tokens.filter((t) => YEAR.test(t)).map(Number);
  let words = tokens.filter((t) => !YEAR.test(t));
  if (!words.length) words = tokens;            // "1984" is a title too
  const telling = words.filter((w) => !STOP.has(w));
  await findIndex();
  const rows = await Promise.all(filesFor(telling.length ? telling : words, words[words.length - 1]).map(findFile));
  const g = genre ? genreIndex(genre) : -1;
  const dec = decade ? Number(decade) : null;
  const seen = new Set();
  const out = [];
  for (const row of rows.flat()) {
    const id = row[0];
    if (seen.has(id)) continue;
    seen.add(id);
    const core = Array.isArray(row[1]);          // [id, [original titles]]
    const names = (core ? row[1] : [row[1], ...(row[5] || [])]).map(fold);
    const rel = relevance(names, words);
    // Inside a word ("rum" in "drum") is noise at this size: every word has to begin one.
    if (rel < 0 || !names.some((n) => words.every((w) => ` ${n}`.includes(` ${w}`)))) continue;
    if (exclude?.has(id)) continue;
    const f = core ? film(id) : placeTail(id, row.slice(1));
    if (words !== tokens && years.length && !years.includes(f.year) && !years.every((y) => names.some((n) => ` ${n} `.includes(` ${y} `)))) continue;
    if (g >= 0 && !f.g.includes(g)) continue;
    if (dec !== null && (f.year < dec || f.year >= dec + 10)) continue;
    out.push([rel, f, core ? 100 : row[4]]);
  }
  return out.sort((a, b) => b[0] - a[0] || b[2] - a[2] || b[1].year - a[1].year || a[1].id - b[1].id).map((x) => x[1]);
}

const BONUS = [0, 8, 20, 40];   // by relevance

/**
 * One list out of the core matches (kept in their order) and the tail's. A tail film goes above a core film only when
 * it fits clearly better than that film is known: "Ditto" the Korean film above films that merely contain the word.
 */
export function mergeResults(core, more, { q = "", sort = "pop" } = {}) {
  const have = new Set(core.map((f) => f.id));
  more = more.filter((f) => !have.has(f.id));
  if (!more.length) return core;
  if (!core.length) return arrange(more, sort);
  if (sort !== "pop") return arrange(core.concat(more), sort);
  const words = norm(q).split(" ").filter((t) => t && !YEAR.test(t));
  const score = (f) => { const r = words.length ? relevance(namesOf(f), words) : 0; return (r < 0 ? -20 : BONUS[r]) + f.pop; };
  const out = [];
  let k = 0;
  for (const c of core) {
    const s = score(c);
    while (k < more.length && score(more[k]) > s) out.push(more[k++]);
    out.push(c);
  }
  return out.concat(more.slice(k));
}
const arrange = (films, sort) => {
  const unknownLast = (a, b) => !a.year - !b.year;
  if (sort === "new") return [...films].sort((a, b) => unknownLast(a, b) || b.year - a.year || b.pop - a.pop);
  if (sort === "old") return [...films].sort((a, b) => unknownLast(a, b) || a.year - b.year || b.pop - a.pop);
  if (sort === "az") return [...films].sort((a, b) => a.title.localeCompare(b.title));
  return films;
};

/**
 * Search everything: calls `show(films, state)` at once with the core matches, then again with the rest of the
 * catalogue merged in. `state` is "more" (still looking), "done" or "partial" (the rest couldn't be reached).
 * Returns a function that cancels the second call.
 */
export function searchAll(opts, show) {
  let live = true;
  const search = async () => {
    if (!live) return;
    if (!opts.q?.trim()) return show(searchFilms(opts), "done");
    // On a slow phone the index for misspelled titles may still be in the making: what was found so far is shown first.
    const making = typosReady();
    let core = searchFilms({ ...opts, typos: !making });
    show(core, "more");
    const rest = searchTail(opts).catch(() => null);
    if (making && core.length < FEW) {
      await making;
      if (!live) return;
      core = searchFilms(opts);
      show(core, "more");
    }
    const more = await rest;
    if (live) show(more ? mergeResults(core, more, opts) : core, more ? "done" : "partial");
  };
  if (allFilmsHere()) search();
  else {
    // The 1,000 best-known films are here already: what they answer comes at once.
    show(searchFilms(opts), "more");
    loadFilms().then(search, () => { if (live) show(searchFilms(opts), "partial"); });
  }
  return () => { live = false; };
}

/** Films in the tail with exactly this title (and year, give or take one), best known first. [] when unreachable, unless that has to be known (`strict`). */
export async function tailByTitle(title, year = 0, strict = false) {
  const n = fold(title);
  try {
    const found = (await searchTail({ q: title })).filter((f) => fold(f.title) === n || namesOf(f).includes(norm(title)));
    return year ? found.filter((f) => f.year && Math.abs(f.year - year) <= 1) : found;
  } catch (e) { if (strict) throw e; return []; }
}
