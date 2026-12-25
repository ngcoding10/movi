// A link that holds somebody's whole list (#/keep/…), for people without an account: browsers may delete what a site
// keeps (Safari does after a week of use without a visit to it), and the link brings it back. Nothing is on a server.
// No films and no page in here, so that it can be tested by itself.
//
// 1.<loved>.<fine>.<disliked>.<watchlist>.<to rank>.<days>.<details>.<number of films>
//   lists     film ids in base 36 with "-" between them, best or newest first; "X" when there are none
//   days      when each film was ranked, three signs each; just three signs when it was one day for all
//   details   notes and the like as JSON, in base64 for links; "X" when there are none
//   number    of films in all, so that a link that was cut off on its way is noticed
import { BUCKET_ORDER } from "./ops.js";

const START = Date.UTC(2015, 0, 1), DAY = 864e5;
const MOST = 5000;          // films in one list, as in an account
const pack = (ids) => ids.map((id) => id.toString(36)).join("-") || "X";
const unpack = (text) => (text === "X" ? [] : text.split("-").map((t) => (/^[0-9a-z]{1,5}$/.test(t) ? parseInt(t, 36) : NaN)));
const packDay = (ms) => Math.max(0, Math.min(46655, Math.floor((ms - START) / DAY) || 0)).toString(36).padStart(3, "0");
// (Noon, so that it is the same day on every clock but the last few.)
const unpackDay = (text) => START + parseInt(text, 36) * DAY + DAY / 2;

const toBase64 = (text) => {
  let bytes = "";
  for (const b of new TextEncoder().encode(text)) bytes += String.fromCharCode(b);
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromBase64 = (text) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

/** `entries`: film → {created_at, note, watched_on, watched_where, watched_with, rewatch}. `watch`, `backlog`: ids. */
export function packList({ lists, entries, watch, backlog }) {
  const ranked = BUCKET_ORDER.flatMap((b) => lists[b]);
  const days = ranked.map((id) => packDay(Date.parse(entries.get(id)?.created_at)));
  const details = ranked.flatMap((id, i) => {
    const e = entries.get(id) || {};
    const row = [i, e.note || "", e.watched_on || "", e.watched_where || "", e.watched_with || "", e.rewatch ? 1 : 0];
    return row.slice(1).some(Boolean) ? [row] : [];
  });
  return [1, ...BUCKET_ORDER.map((b) => pack(lists[b])), pack(watch), pack(backlog),
    new Set(days).size === 1 ? days[0] : days.join("") || "X",
    details.length ? toBase64(JSON.stringify(details)) : "X",
    (ranked.length + watch.length + backlog.length).toString(36)].join(".");
}

const text = (v, most) => (typeof v === "string" ? v.slice(0, most) : "");
/** The same again out of a link, or null when it isn't whole. Whatever a link says, nothing odd gets into a list. */
export function unpackList(link) {
  try {
    const parts = String(link || "").split(".");
    if (parts.length !== 9 || parts[0] !== "1") return null;
    const [loved, fine, disliked, watch, backlog] = parts.slice(1, 6).map(unpack);
    const ranked = [...loved, ...fine, ...disliked];
    const all = [...ranked, ...watch, ...backlog];
    if (!all.length || all.some(Number.isNaN) || all.length !== parseInt(parts[8], 36)) return null;
    if (new Set(ranked).size !== ranked.length || [ranked, watch, backlog].some((l) => l.length > MOST)) return null;
    const days = parts[6];
    if (ranked.length && !(/^[0-9a-z]+$/.test(days) && [3, ranked.length * 3].includes(days.length))) return null;
    const entries = new Map(ranked.map((id, i) => [id, { at: unpackDay(days.length === 3 ? days : days.slice(i * 3, i * 3 + 3)), details: null }]));
    if (parts[7] !== "X") {
      for (const [i, note, on, where, who, again] of JSON.parse(fromBase64(parts[7]))) {
        const e = entries.get(ranked[i]);
        if (e) e.details = { note: text(note, 2000), watched_on: /^\d{4}-\d\d-\d\d$/.test(on) ? on : null, watched_where: text(where, 40), watched_with: text(who, 120), rewatch: !!again };
      }
    }
    const rest = (l) => [...new Set(l)].filter((id) => !entries.has(id));
    return { lists: { loved, fine, disliked }, entries, watch: rest(watch), backlog: rest(backlog) };
  } catch { return null; }
}
