// What the Daily Five, movie night and the share cards have in common: links that carry everything a friend needs (no
// account, nothing on a server), and what this browser remembers of them. No films and no page in here, so that it can
// be tested by itself.
//
// Links:  daily.html#<day>/<picks>/<name>            picks: one digit per pair, 0 the first film, 1 the second, 2 neither
//         night.html#<films>/<voter>/<voter>…        voter: <key>.<yes as bits, base 36>.<name>
//         top.html#<films>/<kind>/<name>             kind: "top", or "2026.63" for 63 films ranked in 2026
// daily.html, night.html and top.html only exist to give a link its title and picture in a chat; they lead to
// #/daily/…, #/night/… and #/top/… in the app. Films are written as their ids in base 36 with "-" between them.

// ---------- Links ----------
export const packFilms = (ids) => ids.map((id) => id.toString(36)).join("-");
export function unpackFilms(text, most = 12) {
  const ids = String(text || "").split("-").filter((t) => /^[0-9a-z]{1,5}$/.test(t)).map((t) => parseInt(t, 36));
  return [...new Set(ids)].slice(0, most);
}
/** A name as it goes on a screen: one line, not too long. */
export const cleanName = (text) => [...String(text ?? "").replace(/[\p{C}\s]+/gu, " ").trim()].slice(0, 24).join("").trim();
// (Also those signs that chat apps take for the end of a link.)
export const packName = (name) => encodeURIComponent(cleanName(name)).replace(/[.!~*'()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export function unpackName(text) {
  try { return cleanName(decodeURIComponent(text || "")); } catch { return ""; }
}

// ---------- The Daily Five ----------
export const PAIRS = 5;
// By weekday, from day 1 on. The films are in data/daily.json, see tools/build_daily.py.
export const THEMES = ["Horror", "Sci-fi and fantasy", "Classics", "Blockbusters", "Animation", "Crime and thrillers", "Comedies"];
export const SPECIAL_THEMES = { "12-24": "Christmas films", "12-25": "Christmas films" };
const DAY_ONE = Date.UTC(2026, 11, 25);
/** The number of a day, by the calendar on the wall where they are. 25 December 2026 is number 1. */
export const dayNumber = (date = new Date()) => Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - DAY_ONE) / 864e5) + 1;
export const todayNumber = () => Math.max(1, dayNumber());
export const dateOfDay = (n) => new Date(DAY_ONE + (n - 1) * 864e5);      // (read it with timeZone "UTC")
const monthDay = (n) => dateOfDay(n).toISOString().slice(5, 10);
export const themeOf = (n) => SPECIAL_THEMES[monthDay(n)] || THEMES[(n - 1) % THEMES.length];
export const pairsOf = (n, { days, special }) => {
  const ten = special[monthDay(n)] || days[(n - 1) % days.length];
  return Array.from({ length: PAIRS }, (_, k) => [ten[2 * k], ten[2 * k + 1]]);
};
export const validPicks = (text) => (/^[012]{5}$/.test(text || "") ? text : null);
/** How many pairs both answered, and in how many of them they chose the same film. */
export function agreement(a, b) {
  let both = 0, same = 0;
  for (let i = 0; i < PAIRS; i++) if (a[i] !== "2" && b[i] !== "2") { both++; if (a[i] === b[i]) same++; }
  return { both, same };
}
/** Days in a row, up to today, or up to yesterday while today's is still open. `days`: {number: picks}. */
export function dailyStreak(days, today) {
  let n = days[today] ? today : today - 1, count = 0;
  while (days[n]) { count++; n--; }
  return count;
}

// ---------- Movie night ----------
export const NIGHT = 10;
export const packVotes = (votes) => votes.map((v) => `${v.key}.${v.yes.reduce((t, y, i) => t + (y ? 2 ** i : 0), 0).toString(36)}.${packName(v.name)}`).join("/");
export function unpackVotes(parts, films) {
  const votes = [];
  for (const part of parts.slice(0, 12)) {
    const m = /^([0-9a-z]{4,8})\.([0-9a-z]{1,4})\.(.*)$/.exec(part);
    if (!m || votes.some((v) => v.key === m[1])) continue;
    const bits = parseInt(m[2], 36);
    votes.push({ key: m[1], yes: Array.from({ length: films }, (_, i) => Math.floor(bits / 2 ** i) % 2 === 1), name: unpackName(m[3]) });
  }
  return votes;
}
/** Films by the number of yeses, first those everybody wants: [{id, yes: [voters]}]. */
export const tally = (films, votes) => films.map((id, i) => ({ id, yes: votes.filter((v) => v.yes[i]) })).sort((a, b) => b.yes.length - a.yes.length);

// ---------- Share cards ----------
/** The year people look back on: this one, and in January still the last. */
export const yearToShow = (date = new Date()) => date.getFullYear() - (date.getMonth() ? 0 : 1);
/** Of the films in both lists: how many pairs there are, and how many stand in the same order. */
export function sameOrder(theirs, mine) {
  const place = new Map(mine.map((id, i) => [id, i]));
  const both = theirs.filter((id) => place.has(id));
  let pairs = 0, same = 0;
  for (let i = 0; i < both.length; i++) for (let k = i + 1; k < both.length; k++) { pairs++; if (place.get(both[i]) < place.get(both[k])) same++; }
  return { pairs, same };
}

// ---------- Kept in this browser ----------
const KEY = "movi.play";
const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
function change(fn) {
  const all = read();
  fn(all);
  try { localStorage.setItem(KEY, JSON.stringify(all)); } catch {}
}
export const playName = () => read().name || "";
export const setPlayName = (name) => change((all) => { all.name = cleanName(name); });
/** Marks this browser's votes, so that somebody who votes again replaces their first vote. */
export function playKey() {
  let { key } = read();
  if (!key) { key = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join(""); change((all) => { all.key = key; }); }
  return key;
}
const newest = (o, most) => Object.fromEntries(Object.entries(o || {}).sort((a, b) => b[0] - a[0]).slice(0, most));
export const dailyDays = () => read().daily || {};
export const saveDaily = (n, picks) => change((all) => { all.daily = newest({ ...all.daily, [n]: picks }, 800); });
export const dailyFriends = (n) => (read().friends || {})[n] || [];
/** A friend's picks, from a link. Their latest link counts. */
export const saveFriend = (n, name, picks) => change((all) => {
  const them = ((all.friends ||= {})[n] || []).filter((f) => f.name !== name);
  all.friends[n] = [...them, { name, picks }].slice(-8);
  all.friends = newest(all.friends, 40);
});
export const nights = () => read().nights || [];
/** Adds votes to a movie night; it moves to the front. Resolves to all votes known for these films. */
export function saveNight(films, votes) {
  const id = packFilms(films);
  const was = nights().find((x) => x.films === id);
  const all = [...(was?.votes || []).filter((v) => !votes.some((x) => x.key === v.key)), ...votes];
  change((a) => { a.nights = [{ films: id, votes: all, at: Date.now() }, ...(a.nights || []).filter((x) => x.films !== id)].slice(0, 8); });
  return all;
}
