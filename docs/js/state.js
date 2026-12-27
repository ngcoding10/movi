// What the signed-in person (or a visitor without an account) has ranked and saved, cached in memory, plus the actions
// that change it. Every change shows at once and is kept in this browser until the account has it (saves.js).
import { api, markSession } from "./api/index.js";
import { ORDER, scoreFor, listsFromRows, tasteMatch } from "./model.js";
import { applyListOps, placeAt } from "./ops.js";
import { openOutbox, closeOutbox, forgetOutbox, keep, waitingOps, opId, readCopy, writeCopy, dropCopy, guestOps, keepGuest, forgetGuest } from "./saves.js";
import { ensureFilms, loadSimilar } from "./films.js";
import { toast } from "./util.js";

const blankLists = () => ({ loved: [], fine: [], disliked: [] });
const NO_DETAILS = { note: "", watched_on: null, watched_where: "", watched_with: "", rewatch: false };
const blank = () => ({
  me: null, join: null, trouble: false, stale: false, lists: blankLists(), entries: new Map(), watch: [], backlog: [],
  following: new Set(), friendRows: null, matches: new Map(), unread: 0, skip: new Set(),
});

export const S = {
  // me: the member's profile, or null for a visitor (whose lists and watchlist then live in this browser only).
  // join: signed in, but not a Movi member yet (see renderJoin in views/account.js). Nothing else loads until they join.
  // trouble: someone is signed in, but their account couldn't be read and this browser has no copy of it either.
  // stale: what is shown is this browser's copy; the account couldn't be read since.
  ...blank(),
};

const iso = (ms) => new Date(ms).toISOString();
const later = (promise, ms) => new Promise((yes, no) => {
  const t = setTimeout(() => no(Object.assign(new Error("Movi's database can't be reached right now"), { code: "unavailable" })), ms);
  promise.then(yes, no).finally(() => clearTimeout(t));
});
const say = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

const skipKey = () => `movi.skip.${S.me?.id ?? "guest"}`;
const readSkip = () => { try { return new Set(JSON.parse(localStorage.getItem(skipKey()) || "[]")); } catch { return new Set(); } };

// ---------- Loading ----------
/** Applies steps (ops.js) to a set of lists, entries, watchlist and To rank list. */
function applySteps(d, ops) {
  d.lists = applyListOps(d.lists, ops);
  for (const op of ops) {
    if (op.t === "rank" && !d.entries.has(op.film)) d.entries.set(op.film, { ...NO_DETAILS, film_id: op.film, created_at: iso(op.at) });
    else if (op.t === "unrank") d.entries.delete(op.film);
    else if (op.t === "entry" && d.entries.has(op.film)) d.entries.set(op.film, { ...d.entries.get(op.film), ...(op.clear ? NO_DETAILS : op.patch) });
    else if (op.t === "watch" && !d.watch.some((w) => w.film_id === op.film)) d.watch = [{ film_id: op.film, from_user: op.from ?? null, created_at: iso(op.at) }, ...d.watch];
    else if (op.t === "unwatch") d.watch = d.watch.filter((w) => w.film_id !== op.film);
    else if (op.t === "backlog") d.backlog = [...op.films.filter((id) => !d.backlog.some((b) => b.film_id === id)).map((film_id, i) => ({ film_id, created_at: iso(op.at - i) })), ...d.backlog];
    else if (op.t === "unbacklog") d.backlog = d.backlog.filter((b) => b.film_id !== op.film);
  }
  return d;
}
const filmsIn = (d) => [...ORDER.flatMap((b) => d.lists[b]), ...d.watch.map((w) => w.film_id), ...d.backlog.map((b) => b.film_id)];

// The browser's copy of someone's own lists. A row is [film, bucket, first ranked, details or nothing].
function copyOf() {
  const extra = (e) => { const d = Object.fromEntries(Object.keys(NO_DETAILS).filter((k) => e[k]).map((k) => [k, e[k]])); return Object.keys(d).length ? [d] : []; };
  return {
    uid: S.me.id, me: S.me,
    rows: ORDER.flatMap((b, n) => S.lists[b].map((id) => { const e = S.entries.get(id) || {}; return [id, n, Date.parse(e.created_at) || 0, ...extra(e)]; })),
    watch: S.watch.map((w) => [w.film_id, Date.parse(w.created_at) || 0, ...(w.from_user ? [w.from_user] : [])]),
    backlog: S.backlog.map((b) => [b.film_id, Date.parse(b.created_at) || 0]),
    following: [...S.following],
  };
}
function fromCopy(c) {
  const lists = blankLists();
  const entries = new Map();
  for (const [id, n, at, details] of c.rows) { lists[ORDER[n]].push(id); entries.set(id, { ...NO_DETAILS, ...details, film_id: id, created_at: iso(at) }); }
  return {
    me: c.me, lists, entries,
    watch: c.watch.map(([film_id, at, from]) => ({ film_id, from_user: from ?? null, created_at: iso(at) })),
    backlog: c.backlog.map(([film_id, at]) => ({ film_id, created_at: iso(at) })),
    following: new Set(c.following),
  };
}
const fromAccount = (m) => ({
  me: m.me, lists: listsFromRows(m.rows), entries: new Map(m.rows.map((r) => [r.film_id, r])), watch: m.watch, backlog: m.backlog,
  following: m.following ? new Set(m.following) : S.following,
});
let copyTimer = null;
const saveCopy = () => { clearTimeout(copyTimer); copyTimer = setTimeout(writeCopyNow, 250); };
function writeCopyNow() { clearTimeout(copyTimer); copyTimer = null; if (S.me) writeCopy(copyOf()); }
addEventListener("pagehide", () => { if (copyTimer) writeCopyNow(); });

/** Shows these lists, with whatever the account doesn't have yet on top. Resolves to whether anything looks different. */
async function show(d) {
  applySteps(d, waitingOps(d.me.id));
  if (d.lists.loved.length) loadSimilar();        // (Discover will suggest films; it is here before the catalogue is)
  await ensureFilms(filmsIn(d));
  const before = S.me ? JSON.stringify(copyOf()) : "";
  const first = S.me?.id !== d.me.id;
  if (first) Object.assign(S, blank());
  Object.assign(S, d, { join: null, trouble: false });
  S.me.ranked_count = rankedCount();
  if (first) S.skip = readSkip();
  recomputeMatches();
  saveCopy();
  return JSON.stringify(copyOf()) !== before;
}

let sent = 0;       // counts what has reached the account, to notice a save that overtook a read
let ranked = 0;     // the same for the ranking alone
function onSent({ rows }) {
  sent++;
  if (!rows || !S.me) return;
  const n = ++ranked;
  // The ranking as the account has it now, films ranked on another device included.
  const known = new Map(S.entries);
  const news = rows.filter((r) => !known.has(r.film_id)).map((r) => r.film_id);
  const apply = () => {
    if (!S.me || n !== ranked) return;
    const lists = applyListOps(listsFromRows(rows), waitingOps());
    const was = JSON.stringify(S.lists);
    for (const r of rows) if (!S.entries.has(r.film_id)) S.entries.set(r.film_id, { ...NO_DETAILS, ...r });
    S.lists = lists;
    S.me.ranked_count = rankedCount();
    recomputeMatches();
    saveCopy();
    if (JSON.stringify(S.lists) !== was) say("movi:session");
  };
  if (news.length) ensureFilms(news).then(apply); else apply();
}

// (The account is named with every send, so nothing can end up in somebody else's.)
const sender = (uid) => (ops) => api.send(ops, uid);

/**
 * Loads whoever is signed in. With a copy of their lists in this browser that takes no time: those show at once, and
 * the account's own version follows ("movi:session" says when something changed).
 */
export async function loadSession() {
  if (api.down) {
    // Someone was signed in here, but not even the sign-in service can be reached.
    clearSession();
    S.trouble = true;
    retrySoon();
    return null;
  }
  if (api.mode === "firebase") markSession(!!api.uid);
  if (!api.uid) return clearSession({ gone: true });
  const copy = S.me ? null : readCopy();
  if (copy?.uid === api.uid) {
    await show(fromCopy(copy));
    openOutbox(api.uid, sender(api.uid), onSent);
    refreshSession();
    return S.me;
  }
  return refreshSession();
}

let refreshing = null, refreshedAt = 0;
/** Reads the account again. Never rejects: S.trouble or S.stale say that it couldn't be read. */
export function refreshSession() {
  return (refreshing ||= readAccount().catch((e) => {
    console.warn("Movi: couldn't read the account:", e.message);
    if (S.me) S.stale = true; else S.trouble = true;
    retrySoon();
    say("movi:saves");
    return S.me;
  }).finally(() => { refreshing = null; }));
}
async function readAccount() {
  const uid = api.uid;
  if (!uid) return S.me;
  let mine;
  for (let i = 0; i < 3; i++) {
    const n = sent;
    mine = await later(api.getMine(), 16000);
    if (n === sent) break;       // otherwise something was saved in between, and this answer may be from before it
  }
  if (api.uid !== uid) return S.me;
  if (!mine.me) {
    // Live mode: signing in never makes a Movi profile by itself; they are asked first.
    forgetOutbox(uid);
    clearSession({ gone: true });
    if (api.joinInfo) S.join = await api.joinInfo(); else await api.signOut();
    say("movi:session", { left: true });
    return null;
  }
  // Only what Firebase kept from an earlier visit: this page's own copy is newer than that.
  if (mine.stale && S.me) throw new Error("no answer");
  const had = !!S.me;
  if (mine.following && !mine.stale) followsAt = Date.now();
  const changed = await show(fromAccount(mine));
  S.stale = mine.stale;
  tries = 0;
  if (mine.stale) retrySoon(); else refreshedAt = Date.now();
  if (!had) openOutbox(uid, sender(uid), onSent);
  refreshUnread();
  say("movi:saves");
  if (had && changed) say("movi:session");
  return S.me;
}
let retryTimer = null, tries = 0;
function retrySoon() { clearTimeout(retryTimer); retryTimer = setTimeout(retry, [8000, 20000, 60000, 180000][Math.min(tries++, 3)]); }
const retry = () => {
  if (S.trouble && api?.down) api.retry().catch(retrySoon);      // (app.js goes on from there: "movi:backend")
  else if ((S.stale || S.trouble) && api?.uid) refreshSession();
};
addEventListener("online", retry);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !S.me) return;
  // Back after a while: another device may have added something.
  if (S.stale || Date.now() - refreshedAt > 15 * 60000) refreshSession();
});
// Another tab of this browser ranked or saved something, or signed out.
addEventListener("storage", async (e) => {
  if (e.key !== "movi.copy" || !S.me) return;
  // (No copy can also mean that the browser has no room for one. Only someone who is really signed out leaves.)
  if (e.newValue === null) return void setTimeout(() => { if (S.me && !api.uid) say("movi:signedout"); }, 1500);
  const copy = readCopy();
  if (copy?.uid !== S.me.id) return;
  const changed = await show(fromCopy(copy));
  clearTimeout(copyTimer); copyTimer = null;        // (it is that tab's copy already)
  if (changed) say("movi:session");
});

/** Back to a visitor, with what they keep in this browser. `gone`: nobody is signed in, so the copy goes too. */
export function clearSession({ gone = false } = {}) {
  if (gone) { clearTimeout(copyTimer); copyTimer = null; dropCopy(); }
  closeOutbox();
  followsAt = 0;
  clearTimeout(retryTimer);
  Object.assign(S, blank());
  S.skip = readSkip();
  applySteps(S, guestOps());
  const ids = filmsIn(S);
  if (S.lists.loved.length) loadSimilar();
  if (ids.length) ensureFilms(ids).then(() => { if (!S.me) say("movi:films"); });
  return null;
}
/** Something can be ranked and saved now: by a member, or by a visitor in this browser. */
export const canKeep = () => !!S.me || !(S.trouble || S.join);
export const guestHas = () => (S.me ? 0 : rankedCount() + S.watch.length + S.backlog.length);

// ---------- Lists from elsewhere, added to the ones here ----------
/** What of these lists isn't in the ones on the screen: {d, ranked, watch, backlog}, or null when it is all there. */
function newIn(d) {
  const ranked = ORDER.flatMap((b) => d.lists[b]).filter((id) => !scoreOf(id));
  const watch = d.watch.filter((w) => !isWatch(w.film_id) && !scoreOf(w.film_id));
  const backlog = d.backlog.filter((b) => !inBacklog(b.film_id) && !scoreOf(b.film_id));
  return ranked.length || watch.length || backlog.length ? { d, ranked, watch, backlog } : null;
}
/**
 * The steps that add them, like any other save. What is here already stays exactly as it is: films that are ranked
 * keep their place, and the others are spread between them.
 */
function stepsToAdd(g) {
  const now = Date.now();
  const ops = [];
  for (const b of ORDER) {
    const list = [...S.lists[b]];
    const mine = g.d.lists[b].filter((id) => g.ranked.includes(id));
    const space = list.length;
    let last = -1;
    mine.forEach((film, i) => {
      const at = Math.min(list.length, Math.max(last + 1, Math.round((i / mine.length) * space) + i));
      ops.push({ t: "rank", film, bucket: b, ...placeAt(list, at), at: Date.parse(g.d.entries.get(film)?.created_at) || now });
      list.splice(at, 0, film);
      last = at;
      const patch = Object.fromEntries(Object.keys(NO_DETAILS).filter((k) => g.d.entries.get(film)?.[k]).map((k) => [k, g.d.entries.get(film)[k]]));
      if (Object.keys(patch).length) ops.push({ t: "entry", film, patch });
      if (isWatch(film)) ops.push({ t: "unwatch", film });
      if (inBacklog(film)) ops.push({ t: "unbacklog", film });
    });
  }
  for (const w of [...g.watch].reverse()) ops.push({ t: "watch", film: w.film_id, from: null, at: Date.parse(w.created_at) || now });
  if (g.backlog.length) ops.push({ t: "backlog", films: g.backlog.map((b) => b.film_id), at: now });
  return ops;
}
/** What a visitor kept in this browser and their account doesn't have, or null. */
export const guestThings = () => newIn(applySteps(blank(), guestOps()));
/** Moves it into the signed-in person's account. */
export function moveGuestThings() {
  const g = guestThings();
  const ops = g && stepsToAdd(g);
  forgetGuest();      // (first, in the same instant: it makes room where the browser's storage is nearly full)
  if (ops) record(ops);
  return g;
}
/** What of a list out of a link (listlink.js) isn't here yet, or null. */
export function linkThings({ lists, entries, watch, backlog }) {
  const at = Date.now();
  const row = (film_id, i) => ({ film_id, created_at: iso(at - i) });
  return newIn({
    ...blank(), lists, watch: watch.map(row), backlog: backlog.map(row),
    entries: new Map([...entries].map(([film_id, e]) => [film_id, { ...NO_DETAILS, ...e.details, film_id, created_at: iso(e.at) }])),
  });
}
/** Adds it, to the account or to what this browser keeps. */
export const addLinkThings = (g) => record(stepsToAdd(g));
/** Everything they keep, for a link (listlink.js). */
export const everything = () => ({ lists: S.lists, entries: S.entries, watch: S.watch.map((w) => w.film_id), backlog: S.backlog.map((b) => b.film_id) });

export const signedIn = () => !!S.me;

// Where to take someone after they sign in, when a link sent them to the sign-in page.
const RETURN_KEY = "movi.returnTo";
export function rememberReturn(hash) { try { sessionStorage.setItem(RETURN_KEY, hash); } catch {} }
export function takeReturn() {
  try {
    const h = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return h && h.startsWith("#/") ? h : null;
  } catch { return null; }
}
export const rankedIds = () => ORDER.flatMap((b) => S.lists[b]);
export const rankedCount = () => rankedIds().length;
export const isWatch = (id) => S.watch.some((w) => w.film_id === id);
export const followingIds = () => [...S.following];

// Where every film stands, worked out once for each version of the lists (they are replaced on a change, never edited).
let places = new Map(), placesOf = null;
export function scoreOf(id) {
  if (placesOf !== S.lists) {
    placesOf = S.lists;
    places = new Map();
    let offset = 0;
    for (const b of ORDER) {
      const list = S.lists[b];
      list.forEach((film, i) => places.set(film, { b, i, n: list.length, score: scoreFor(b, i, list.length), overall: offset + i + 1 }));
      offset += list.length;
    }
  }
  return places.get(id) || null;
}
/** Everything they ranked, best first, with details, score and place. */
export const myRows = () => rankedIds().map((id) => {
  const p = scoreOf(id);
  return { ...NO_DETAILS, ...S.entries.get(id), film_id: id, bucket: p.b, pos: p.i, score: p.score, overall: p.overall };
});

export const avgScore = () => {
  const ids = rankedIds();
  return ids.length ? ids.reduce((t, id) => t + scoreOf(id).score, 0) / ids.length : 0;
};

// ---------- Saving ----------
/** Shows a change and keeps it: for the account, or in this browser for a visitor. `wait` ms before it is sent. */
function record(ops, wait = 0) {
  applySteps(S, ops);
  if (!S.me) {
    if (!keepGuest(ops)) toast("This browser doesn't let Movi keep anything, so this is gone when you close the page.");
    return;
  }
  keep(ops, wait);
  S.me.ranked_count = rankedCount();
  recomputeMatches();
  saveCopy();
}

/** `list`: the group as it was while choosing, without this film; `index`: where the film goes in it. */
export function commitRanking({ filmId, bucket, list, index }) {
  const ops = [{ t: "rank", film: filmId, bucket, ...placeAt(list, index), at: Date.now() }];
  if (isWatch(filmId)) ops.push({ t: "unwatch", film: filmId });
  if (inBacklog(filmId)) ops.push({ t: "unbacklog", film: filmId });
  record(ops);
  if (S.skip.delete(filmId)) saveSkip();
}

export function removeRanking(id) {
  record([{ t: "unrank", film: id }, { t: "entry", film: id, clear: true }]);
}

/** Notes and watch details: only what differs from before is saved, so an old page never blanks a newer note. */
export function updateDetails(id, details) {
  const e = S.entries.get(id);
  if (!e) return;
  const patch = Object.fromEntries(Object.entries(details).filter(([k, v]) => k in NO_DETAILS && (v || NO_DETAILS[k]) !== (e[k] || NO_DETAILS[k])));
  if (Object.keys(patch).length) record([{ t: "entry", film: id, patch }], 1200);
}

/** A post in the feed. Visitors have no feed. */
export function post(kind, film, more = {}) {
  if (S.me) keep([{ t: "post", id: opId(), kind, film, ...more }]);
}

export function addWatch(id, fromUser = null) {
  if (isWatch(id)) return;
  record([{ t: "watch", film: id, from: fromUser, at: Date.now() }]);
  post("want", id);
}
/** Many at once, from another site: nothing about them in the feed. The first one ends up on top. */
export function addWatchlist(ids) {
  const have = new Set(S.watch.map((w) => w.film_id)), at = Date.now();
  const fresh = [...new Set(ids)].filter((id) => !have.has(id)).slice(0, Math.max(0, LIST_MAX - have.size));
  if (fresh.length) record(fresh.map((film, i) => ({ t: "watch", film, from: null, at: at - i })).reverse());
  return fresh.length;
}
export function removeWatch(id) {
  if (isWatch(id)) record([{ t: "unwatch", film: id }]);
}

export function skipFilm(id) { S.skip.add(id); saveSkip(); }
function saveSkip() { try { localStorage.setItem(skipKey(), JSON.stringify([...S.skip])); } catch {} }

export async function follow(id) {
  await api.follow(id);
  S.following.add(id);
  S.friendRows = null;
  saveCopy();
}
export async function unfollow(id) {
  await api.unfollow(id);
  S.following.delete(id);
  S.friendRows = null;
  saveCopy();
}
export async function removeFollower(id) {
  await api.removeFollower(id);
}
let followsAt = 0;
/** Reads again whom you follow, unless that was done in the last few minutes. */
export async function reloadFollows() {
  if (Date.now() - followsAt < 5 * 60000) return;
  const ids = await api.followingIds(S.me.id);
  followsAt = Date.now();
  S.following = new Set(ids);
}

const FRIENDS_MAX = 200;       // a list each to read; whoever follows more people gets rec scores from this many of them
let friendsAt = 0;
export async function loadFriendRows() {
  if (S.friendRows && Date.now() - friendsAt < 15 * 60000) return S.friendRows;
  const rows = await api.rankingsOfUsers(followingIds().slice(0, FRIENDS_MAX));
  friendsAt = Date.now();
  S.friendRows = rows;
  recomputeMatches();
  return S.friendRows;
}
function recomputeMatches() {
  if (!S.friendRows) return;
  const mine = myRows();
  const byUser = new Map();
  for (const r of S.friendRows) (byUser.get(r.user_id) || byUser.set(r.user_id, []).get(r.user_id)).push(r);
  S.matches = new Map([...byUser].map(([u, rows]) => [u, tasteMatch(mine, rows).pct]));
}
export const friendRowsFor = (filmId) => (S.friendRows || []).filter((r) => r.film_id === filmId);

export async function refreshUnread() {
  if (!S.me) return 0;
  try { S.unread = await api.unreadCount(); } catch {}
  document.dispatchEvent(new CustomEvent("movi:unread"));
  return S.unread;
}

export async function updateMe(patch) {
  S.me = await api.updateProfile(patch);
  S.me.ranked_count = rankedCount();
  saveCopy();
  return S.me;
}

export const inBacklog = (id) => S.backlog.some((b) => b.film_id === id);

export const LIST_MAX = 5000;       // what the database takes in one list
export function addBacklog(ids) {
  const have = new Set(S.backlog.map((b) => b.film_id));
  const fresh = [...new Set(ids)].filter((id) => !have.has(id) && !scoreOf(id)).slice(0, Math.max(0, LIST_MAX - have.size));
  if (fresh.length) record([{ t: "backlog", films: fresh, at: Date.now() }]);
  return fresh.length;
}

export function removeBacklog(id) {
  if (inBacklog(id)) record([{ t: "unbacklog", film: id }]);
}
