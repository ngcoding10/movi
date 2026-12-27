// Turns a typed list of watched movies ("karate kid, star wars 1, harry potter") into films.
// A local matcher always runs; in live mode the moviMatchFilms Cloud Function asks Claude to resolve
// nicknames, numbering and franchises, and its answers are mapped back onto the local database.
// If the function is unavailable (or the daily limit is reached) the local answers are used as they are.
import { film, allFilms, namesOf, genreNames, fuzzyFilms } from "./films.js";
import { numberOf, byInitials, joinedIn, sequel } from "./meant.js";
import { tailByTitle } from "./tail.js";
import { foldText, wordScore } from "./fuzzy.js";
import { api } from "./api/index.js";
import { norm } from "./util.js";
import { sameSeries } from "./model.js";

const AI_CHUNK = 60;

let titleIndex = null;
function exactTitles() {
  if (!titleIndex) {
    titleIndex = new Map();
    for (const f of allFilms()) for (const n of namesOf(f)) (titleIndex.get(n) || titleIndex.set(n, []).get(n)).push(f);
  }
  return titleIndex;
}

const titleNumbers = (n) => n.split(" ").map(numberOf).filter(Boolean);

export function splitInput(text) {
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    line = line.replace(/^\s*(?:[-*•·]|\d{1,3}[.)])\s+/, "").trim();
    if (!line) continue;
    if (exactTitles().has(norm(line))) { out.push(line); continue; }
    // Split on commas, but rejoin neighbors that together form a known title ("Crouching Tiger, Hidden Dragon").
    const parts = line.split(/\s*[,;|]\s*|\s+\/\s+/).filter((p) => p.trim());
    for (let i = 0; i < parts.length; ) {
      let take = 1;
      for (let j = Math.min(parts.length, i + 4); j > i + 1; j--) {
        if (exactTitles().has(norm(parts.slice(i, j).join(", ")))) { take = j - i; break; }
      }
      out.push(parts.slice(i, i + take).join(", ").trim());
      i += take;
    }
  }
  const seen = new Set();
  return out.filter((t) => !seen.has(norm(t)) && seen.add(norm(t)));
}

function parse(raw) {
  let n = norm(raw);
  let year = null;
  const ym = n.match(/\b(19[0-9]{2}|20[0-4][0-9])\b/);
  if (ym && n !== ym[1]) {
    year = Number(ym[1]);
    n = n.replace(ym[0], " ").replace(/\s+/g, " ").trim();
  }
  let part = 0;
  const pm = n.match(/\b(?:part|episode|ep|chapter|vol|volume)\s+(\w+)\b/);
  if (pm && numberOf(pm[1])) {
    part = numberOf(pm[1]);
    n = n.replace(pm[0], " ").replace(/\s+/g, " ").trim();
  } else {
    const words = n.split(" ");
    const last = words[words.length - 1];
    if (words.length > 1 && numberOf(last) && !exactTitles().has(n)) {
      part = numberOf(last);
      n = words.slice(0, -1).join(" ");
    }
  }
  return { raw, full: norm(raw), base: n.replace(/^the /, ""), year, part };
}

function scoreFilm(f, q, words, name = f.n) {
  const t = name.replace(/^the /, "");
  let s = f.pop / 5;
  // ("diehard" is Die Hard all the same, and "The Batman" isn't Batman.)
  if (t === q.base || t.replace(/ /g, "") === q.base.replace(/ /g, "")) s += 100 + (name === q.full ? 12 : 0);
  else if (t.startsWith(q.base)) s += 30;
  else if (` ${t} `.includes(` ${q.base} `)) s += 22;
  s -= Math.max(0, t.split(" ").length - words.length) * 3;
  const nums = titleNumbers(t);
  if (q.part) {
    if (nums.includes(q.part)) s += 150;
    else if (q.part === 1 && !nums.length) s += 40;
    else s -= nums.length ? 40 : 30;
  } else if (nums.length && t !== q.base) s -= 15;
  if (q.year) {
    // A number like 2049 may be part of the title ("Blade Runner 2049") rather than a release year.
    if (` ${t} `.includes(` ${q.year} `)) s += 150;
    else s += f.year === q.year ? 80 : Math.abs(f.year - q.year) === 1 ? 40 : -20;
  }
  return s;
}

function localMatch(raw) {
  const q = parse(raw);
  const words = q.base.split(" ").filter(Boolean);
  if (!words.length) return { text: raw, film: null, alts: [], series: [], hints: [] };
  // What people call a film or a series rather than its title: "alien 2", "lotr".
  const known = (n) => (exactTitles().get(n) || []).some((f) => f.pop >= 40);
  const next = known(q.full) ? null : sequel(q.full.split(" "));
  const letters = words.every((w) => w.length === 1) ? words.join("") : q.base;       // ("E.T.")
  const short = !q.part && !q.year && !letters.includes(" ") && !known(q.base) ? byInitials(letters).sort((a, b) => a.year - b.year) : [];
  if (next || short.length) {
    const [best, ...rest] = next ? [next] : short;
    return { text: raw, film: best.id, sure: true, alts: rest.slice(0, 6).map((f) => f.id), series: rest.slice(0, 11).map((f) => f.id), hints: [best, ...rest].slice(0, 8) };
  }
  const joined = joinedIn(words, true);
  const cands = [];
  for (const f of allFilms()) {
    // A film can be found by its title or any of its other names ("se7en"); the best-scoring name counts.
    let best = null;
    for (const n of namesOf(f)) {
      const padded = ` ${n} `;
      // "spiderman" should find "Spider-Man": also compare with spaces removed.
      if (words.every((w) => padded.includes(` ${w}`)) || joined(n)) {
        const s = scoreFilm(f, q, words, n);
        if (best === null || s > best) best = s;
      }
    }
    if (best !== null) cands.push([best, f]);
  }
  cands.sort((a, b) => b[0] - a[0]);
  // Nothing, or nothing convincing: the line is probably misspelled ("avenjers", "shawshenk redemtion").
  // Near matches join the candidates and go through the same number / year scoring.
  const guesses = []; // too far off to offer, but still useful to the AI as hints
  if (!cands.length || cands[0][0] < 40) {
    const have = new Set(cands.map((c) => c[1].id));
    const typed = foldText(q.base).split(" ").filter(Boolean);
    for (const f of fuzzyFilms(q.base, { limit: 12, filter: (x) => !have.has(x.id) })) {
      // how closely the typed words match this film's best name, 0–1
      let close = 0;
      for (const n of namesOf(f)) {
        const ws = n.split(" ");
        ws.push(n.replace(/ /g, ""));
        const s = typed.reduce((t, w) => t + Math.max(...ws.map((x) => wordScore(w, x))), 0) / typed.length;
        if (s > close) close = s;
      }
      // Half the typed words wrong is a different film, not a typo ("not a real movie qqq").
      if (close >= 0.5) cands.push([scoreFilm(f, q, words) + close * 70, f, "guess"]);
      else guesses.push(f);
    }
    cands.sort((a, b) => b[0] - a[0]);
  }
  const top = cands.slice(0, 8).map((c) => c[1]);
  // Only part of a title, but no other well-known film has it: "infinity war", "totoro", "no country".
  const has = cands.filter(([, f, guess]) => !guess && f.pop >= 40 && namesOf(f).some((n) => ` ${n} `.includes(` ${q.base} `)));
  const only = q.base.length > 4 && has.length && !q.part && !q.year && (has.length === 1 || has[0][1].pop >= has[1][1].pop + 25) ? has[0][1] : null;
  let best = cands.length && (cands[0][0] >= 40 || cands.length === 1) && !(only && cands[0][2]) ? cands[0][1] : only;
  // "django": a film of that very name that few know, and one everybody knows that begins with it.
  if (best && !q.part && !q.year && best.pop < 40) best = cands.find(([, f, guess]) => !guess && f.pop >= best.pop + 45 && f.n.replace(/^the /, "").startsWith(`${q.base} `))?.[1] || best;
  let series = [];
  if (!q.part && !q.year) {
    // A franchise name on its own ("harry potter"): suggest the first film and offer the rest.
    const family = cands.filter(([, f]) => (f.n.replace(/^the /, "").startsWith(q.base) || (words.length === 1 && q.base.length > 4 && namesOf(f).some((n) => n.replace(/ /g, "").startsWith(q.base)))) && f.pop >= 15 && !genreNames(f).some((g) => g === "Documentary" || g === "Short")).map((c) => c[1]);
    const exact = family.find((f) => f.n.replace(/^the /, "") === q.base);
    if (family.length >= 3 || (family.length >= 2 && !exact)) {
      const ordered = [...family].sort((a, b) => a.year - b.year);
      if (!best || !exact) best = ordered[0];
      series = ordered.filter((f) => f.id !== best.id);
    }
  }
  let guess = cands.some((c) => c[1] === best && c[2] === "guess");
  // "narnia": every film that has the word is of one series.
  if ((!best || guess) && has.length > 1 && q.base.length > 4 && !q.part && !q.year && has.every(([, f]) => sameSeries(has[0][1].title, f.title))) {
    [best, ...series] = has.map((c) => c[1]).sort((a, b) => a.year - b.year);
    guess = false;
  }
  return { text: raw, film: best?.id ?? null, guess, alts: top.filter((f) => f.id !== best?.id).slice(0, 6).map((f) => f.id), series: series.slice(0, 11).map((f) => f.id), hints: top.concat(guesses).slice(0, 8) };
}

// A few at a time, so a long list doesn't ask for dozens of files at once.
async function inTurn(items, work, width = 6) {
  let k = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (k < items.length) await work(items[k++]); }));
}

const exactly = (text, f) => { const n = parse(text); return namesOf(f).some((x) => x.replace(/^the /, "") === n.base || x === norm(text)) && (!n.year || Math.abs(f.year - n.year) <= 1); };

/** The core film with exactly this title from about this year, or null. */
function exactIn(title, year) {
  const n = norm(title);
  const same = (exactTitles().get(n) || []).filter((f) => Math.abs(f.year - year) <= 1).sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year));
  return same[0]?.id ?? null;
}

function lookup(title, year) {
  const n = norm(title);
  const exact = (exactTitles().get(n) || []).concat(n.startsWith("the ") ? [] : exactTitles().get("the " + n) || []);
  const byYear = exact.filter((f) => Math.abs(f.year - year) <= 1).sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year));
  if (byYear.length) return byYear[0].id;
  if (exact.length === 1) return exact[0].id;
  const m = localMatch(`${title} ${year}`);
  return m.film;
}

// ---------- Lists from another site: title and year as somebody else writes them ----------
let years = null;
const ofYear = (y) => (years ||= allFilms().reduce((m, f) => { (m.get(f.year) || m.set(f.year, []).get(f.year)).push(f); return m; }, new Map())).get(y) || [];
const plain = (title) => norm(title).replace(/^the /, "").split(" ").map((w) => (w === "vol" ? "volume" : w === "pt" ? "part" : numberOf(w) || w)).join(" ");
// "Birdman" and "Birdman or (The Unexpected Virtue of Ignorance)": one is the other up to a mark or an "or".
// "Evangelion: The End of Evangelion" and "The End of Evangelion" likewise.
const goesOn = (long, short) => {
  const a = long.toLowerCase(), b = short.toLowerCase();
  return a.length > b.length && ((a.startsWith(b) && /^\s*([:(–—,-]|or\b)/.test(a.slice(b.length))) || (b.length > 5 && a.endsWith(b) && /[:–—]\s*$/.test(a.slice(0, -b.length))));
};

/** The core film from about that year under a slightly different name, or null. */
function underAnotherName(title, year) {
  const n = plain(title), squashed = n.replace(/ /g, ""), words = new Set(n.split(" "));
  const numbers = (s) => s.split(" ").filter((w) => /^\d+$/.test(w)).join();
  let best = null, most = 0;
  for (const y of [year, year - 1, year + 1]) for (const f of ofYear(y)) {
    let like = goesOn(f.title, title) || goesOn(title, f.title) ? 0.95 : 0;
    for (const name of like ? [] : namesOf(f)) {
      const m = plain(name);
      if (m === n || m.replace(/ /g, "") === squashed) like = 1;
      else if (numbers(m) === numbers(n)) {
        const w = m.split(" "), both = w.filter((x) => words.has(x)).length;
        if (both > 2) like = Math.max(like, both / (w.length + words.size - both));
      }
    }
    if (like >= 0.7 && like + f.pop / 1000 > most) { best = f; most = like + f.pop / 1000; }
  }
  return best;
}

/**
 * The film a list from another site means: its id, or null when Movi doesn't have it. Exact names only, never a guess.
 * Throws when the lesser-known films can't be reached.
 */
export async function findTitle({ title, other = "", year = 0 }) {
  const off = (f) => (year ? Math.abs(f.year - year) : 0);
  const nearest = (films) => films.filter((f) => off(f) <= 1).sort((a, b) => off(a) - off(b) || b.pop - a.pop)[0];
  let near = null;
  for (const name of [title, other]) {
    if (!name) continue;
    const core = nearest(exactTitles().get(norm(name)) || []);
    if (core && !off(core)) return core.id;
    near ||= core;
  }
  if (year && !near) near = underAnotherName(title, year);
  if (near && !off(near)) return near.id;
  for (const name of [title, other]) {
    const found = name && nearest(await tailByTitle(name, year, true));
    if (found && !off(found)) return found.id;
    near ||= found;
  }
  return near?.id ?? null;
}

/** Nothing for the AI to add: a whole title that means one film. */
function certain(m) {
  if (m.sure) return true;
  if (m.film == null || m.guess) return false;
  const f = film(m.film), q = parse(m.text), joined = q.base.replace(/ /g, "");
  if (!exactly(m.text, f) && !namesOf(f).some((n) => n.replace(/^the /, "").replace(/ /g, "") === joined)) return false;
  if (q.year) return Math.abs(f.year - q.year) <= 1;
  return !(exactTitles().get(q.full) || []).concat(exactTitles().get(q.base) || []).some((x) => x.id !== f.id && x.pop > f.pop - 20);
}

export async function matchTitles(text, { useAi = true } = {}) {
  const lines = splitInput(text);
  const local = lines.map(localMatch);
  let usedAi = false;
  // The local matcher knows the best-known films; a line it isn't sure of is also looked up by its exact title
  // in the rest of the catalogue.
  await inTurn(local.filter((m) => m.film == null || !exactly(m.text, film(m.film))), async (m) => {
    const q = parse(m.text);
    const found = (await tailByTitle(q.year ? m.text.replace(new RegExp(`[([]?${q.year}[)\\]]?`), " ") : m.text, q.year || 0)).filter((f) => f.id !== m.film);
    if (!found.length) return;
    const off = (f) => Math.abs((f?.year || 0) - q.year);
    if (q.year) found.sort((a, b) => off(a) - off(b));
    const ids = found.slice(0, 4).map((f) => f.id);
    // "Kingmaker 2022": the film of exactly that name and year beats a guess at a typo, or a better known film whose year fits less well.
    if (m.film != null && q.year && (m.guess || off(film(m.film)) > off(found[0]))) { m.alts = [m.film, ...m.alts]; m.film = null; }
    if (m.film == null) { m.film = ids[0]; m.series = []; m.alts = [...ids.slice(1), ...m.alts].slice(0, 6); }
    else m.alts = [...ids, ...m.alts].slice(0, 6);
    m.hints = [...found.slice(0, 2), ...m.hints].slice(0, 8);
  });
  // (It costs money and has a daily limit, and a list of plain titles is there at once without it.)
  const open = useAi ? local.filter((m) => !certain(m)) : [];
  if (open.length) {
    const results = [];
    for (let i = 0; i < open.length; i += AI_CHUNK) {
      const chunk = open.slice(i, i + AI_CHUNK).map((m) => ({ text: m.text, hints: m.hints.map((f) => ({ title: f.title, year: f.year })) }));
      let res = null;
      try { res = await api.matchTitles(chunk); } catch { res = null; }
      if (!res) break;
      res.forEach((r) => results.push({ ...r, line: r.line + i }));
    }
    if (results.length) {
      usedAi = true;
      const named = results.flatMap((r) => [...(r.films || []), ...(r.series || [])]);
      const known = new Map();    // "title|year" -> id, or null when no film of ours fits
      await inTurn(named, async (f) => {
        const k = `${f.title}|${f.year}`;
        if (known.has(k)) return;
        known.set(k, null);
        const sure = exactIn(f.title, f.year);
        known.set(k, sure ?? (await tailByTitle(f.title, f.year))[0]?.id ?? lookup(f.title, f.year));
      });
      const idOf = (f) => known.get(`${f.title}|${f.year}`);
      for (const r of results) {
        const m = open[r.line];
        if (!m) continue;
        const ids = (r.films || []).map(idOf).filter((id) => id != null);
        if (ids.length) {
          m.film = ids[0];
          m.extra = ids.slice(1);
          m.alts = m.alts.filter((id) => !ids.includes(id));
        }
        const series = (r.series || []).map(idOf).filter((id) => id != null && !ids.includes(id));
        if (series.length) m.series = series;
        else if (ids.length) m.series = m.series.filter((id) => !ids.includes(id));
      }
    }
  }
  const items = [];
  for (const m of local) {
    items.push({ text: m.text, film: m.film, alts: m.alts, series: m.series, include: m.film != null, addSeries: false });
    for (const id of m.extra || []) items.push({ text: m.text, film: id, alts: [], series: [], include: true, addSeries: false });
  }
  return { items, usedAi, asked: open.length > 0 };
}
