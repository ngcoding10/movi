// What somebody means who doesn't type a title: "lotr", "diehard", "alien 2". For the search box (films.js) and for
// lists that are typed or pasted (matcher.js). Works on the films that are here; nothing is asked of anyone.
import { allFilms, namesOf, genreNames } from "./films.js";

const ROMAN = ["", "i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
/** 3 for "3", "iii", "three" and "third"; 0 for anything else. */
export function numberOf(word) {
  if (/^\d{1,2}$/.test(word)) return Number(word);
  return WORDS[word] || Math.max(0, ROMAN.indexOf(word));
}
const bare = (n) => n.replace(/^the /, "");
/** Well enough known to be what a short word or a number stands for. */
const KNOWN = 40;
const story = (f) => !genreNames(f).some((g) => g === "Documentary" || g === "Short");

// ---------- "lotr", "tdk", "nwh" ----------
const SHORT = { hp: "harry potter", sw: "star wars", mi: "mission impossible", jp: "jurassic park", jw: "john wick", ff: "fast and furious", lor: "lord of the rings", et: "e t the extra" };
let initials = null, counted = 0;
/** First letters of the well-known titles: of all of one, and of what follows its colon; with and without "The". */
function firstLetters() {
  if (initials && counted === allFilms().length) return initials;
  counted = allFilms().length;
  initials = new Map();
  for (const f of allFilms()) {
    if (f.pop < KNOWN) break;       // (the best known come first)
    const parts = [f.title, ...f.title.split(/[:–—]/).slice(1)];
    const keys = new Set(parts.flatMap((t) => {
      const l = (t.toLowerCase().normalize("NFD").match(/[a-z0-9]+(?:['’][a-z]+)?/g) || []).map((w) => (/^\d+$/.test(w) ? w : w[0])).join("");
      return l[0] === "t" && /^the\b/i.test(t.trim()) ? [l, l.slice(1)] : [l];
    }));
    for (const k of keys) if (k.length > 2) (initials.get(k) || initials.set(k, []).get(k)).push(f);
  }
  return initials;
}
/** Films a short name stands for, best known first: [] when it stands for none. */
export function byInitials(word) {
  if (SHORT[word]) return allFilms().filter((f) => f.pop >= KNOWN && story(f) && namesOf(f).some((n) => bare(n).startsWith(SHORT[word])));
  if (!/^[a-z0-9]{3,8}$/.test(word)) return [];
  const map = firstLetters(), out = new Set(map.get(word) || []);
  // The start of a longer one ("lotr": all three of them) only counts from four letters on.
  if (word.length > 3) for (const [k, films] of map) if (k.length > word.length && k.startsWith(word)) films.forEach((f) => out.add(f));
  return [...out].sort((a, b) => b.pop - a.pop);
}

// ---------- "diehard", "wolf of wallstreet", "spiderverse" ----------
/** Tells whether a name has these words in a row when spaces don't count. `ends`: the last one has to be complete. */
export function joinedIn(words, ends = false) {
  const letters = words.join("");
  if (letters.length < 4) return () => false;
  const re = new RegExp(`(?:^| )${[...letters].join(" ?")}${ends ? "(?: |$)" : ""}`);
  return (name) => re.test(name);
}

// ---------- "alien 2", "harry potter 4" ----------
const PART = "(?:part|episode|ep|chapter|volume|vol)";
/** The film that is number N of a series, for "name N"; null when these words don't say that, or no series fits. */
export function sequel(words) {
  const n = words.length > 1 ? numberOf(words.at(-1)) : 0;
  if (!n) return null;
  const base = bare(words.slice(0, PART.includes(words.at(-2)) && words.length > 2 ? -2 : -1).join(" "));
  if (base.length < 3) return null;
  const family = [];
  let named = null;
  const says = new RegExp(`^${base}(?: ${PART})? (\\w+)(?: |$)`);
  for (const f of allFilms()) {
    if (f.pop < 25) break;
    let whole = false, in_ = false;
    for (const name of namesOf(f)) {
      const t = bare(name);
      if (!t.startsWith(base) || !/^(s?( |$))/.test(t.slice(base.length))) continue;
      in_ = true;
      whole ||= t === base;
      // It says so itself: "The Godfather Part III", "Star Wars: Episode VI".
      if (numberOf(says.exec(t)?.[1] || "") === n && (!named || f.pop > named.pop)) named = f;
    }
    if (in_ && story(f)) family.push({ f, whole });
  }
  if (named) return named;
  if (family.length < 2) return null;
  // By year, from the film the series is named after; an older one of that name that few know isn't it ("The Hobbit" of 1977).
  const most = family[0].f.pop, first = family.find((x) => x.whole && x.f.pop >= most * 0.6)?.f;
  const row = family.filter((x) => (first ? x.f === first || (x.f.year > first.year && !x.whole) : !x.whole) && x.f.pop >= KNOWN * 0.75).map((x) => x.f).sort((a, b) => a.year - b.year);
  return row[n - 1] || null;
}
