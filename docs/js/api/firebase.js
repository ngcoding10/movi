// Live backend: Firebase (Auth + Firestore + Cloud Functions), through the shared core.js.
// Every method mirrors api/demo.js; see api/index.js for the contract. Firestore documents use
// camelCase (see DATA-MODEL.md in the backend repo); this file maps them to the snake_case rows
// the views expect, so nothing outside this file knows which backend is in use.
import { createCore, loadSdkFromCdn } from "../core.js";
import { scoreFor, ORDER } from "../model.js";
import { applyListOps, sameLists } from "../ops.js";
import { rankPeople } from "../people-match.js";

const IN_MAX = 30; // Firestore allows at most 30 values in an "in" filter
const MINUTE = 60000;
const PROFILE_TTL = 5 * MINUTE;
const FOLLOWS_MAX = 300; // the lists of followers and following show at most this many people
// The film page shows this many people it follows and this many others; it asks for a few more, to have enough without yourself.
const FILM_FRIENDS = 12, FILM_OTHERS = 8, FILM_ASK = 16;

const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };
const uniq = (arr) => [...new Set(arr.filter(Boolean))];
// Ids become part of a document path, so they must be plain names.
const okId = (id) => typeof id === "string" && id.length > 0 && id.length < 200 && !id.includes("/");
const isFilm = (v) => Number.isInteger(v) && v >= 0 && v < 10000000;
const hue = () => Math.floor(Math.random() * 360);

export async function createFirebaseApi({ config = null, appCheckSiteKey = null, emulator = false } = {}) {
  const core = createCore({ appName: "movi", sdk: await loadSdkFromCdn(), config, appCheckSiteKey, emulator });
  const F = core.F, db = core.db;
  await core.ready;

  const col = (name) => F.collection(db, name);
  const ref = (name, id) => F.doc(db, name, String(id));
  const now = () => F.serverTimestamp();
  const me = () => core.user?.uid ?? null;
  const requireUser = () => { const id = me(); if (!id) throw new Error("Please sign in first"); return id; };
  const data = (snap) => snap.data({ serverTimestamps: "estimate" });
  const iso = (t) => (t?.toDate ? t.toDate() : t != null ? new Date(t) : new Date()).toISOString();
  // Errors in words that are fine to show. `code` stays, and is "unavailable" for everything that is worth trying again
  // later: no connection, no answer, or a database that is down or over its daily limit.
  const LATER = new Set(["unavailable", "deadline-exceeded", "resource-exhausted", "internal", "unknown", "cancelled", "aborted"]);
  const problem = (message, code) => Object.assign(new Error(message), { code });
  const friendly = (e) => {
    const code = String(e?.code ?? "").replace(/^firestore\//, "");
    if (code === "permission-denied" || code === "unauthenticated") return problem("That isn't allowed. Try signing out and back in.", "permission-denied");
    if (LATER.has(code)) return problem(navigator.onLine === false ? "You're offline" : "Movi's database can't be reached right now", "unavailable");
    return e instanceof Error ? e : new Error(String(e));
  };
  const run = async (fn) => { try { return await fn(); } catch (e) { throw friendly(e); } };

  // ───────── asking less: every document read counts towards the database's daily allowance ─────────
  // Without a connection Firestore answers from what this browser kept, and that can be nothing at all. "Nothing" then
  // isn't the answer: it means that the database can't be reached. (`offlineAnswers` keeps such answers out of `kept`.)
  // `whole`: part of the answer won't do either, as in a list with places.
  let offlineAnswers = 0;
  const list = async (q, { whole = false } = {}) => {
    const snap = await F.getDocs(q);
    if (snap.metadata.fromCache) { offlineAnswers++; if (snap.empty || whole) throw problem("No answer", "unavailable"); }
    return snap;
  };
  const one = async (r) => {
    const snap = await F.getDoc(r);
    if (snap.metadata.fromCache) offlineAnswers++;
    return snap;
  };
  const kept = new Map(); // what was asked -> { at, p: Promise<answer> }
  /** The answer to `ask`, for `ms` at a time: a second screen, or the same one again, doesn't ask again. */
  function keep(key, ms, ask) {
    const hit = kept.get(key);
    if (hit && Date.now() - hit.at < ms) return hit.p;
    const before = offlineAnswers;
    const e = { at: Date.now(), p: ask() };
    kept.delete(key);
    kept.set(key, e);
    if (kept.size > 400) kept.delete(kept.keys().next().value);
    const gone = () => { if (kept.get(key) === e) kept.delete(key); };
    e.p.then(() => { if (offlineAnswers !== before) gone(); }, gone);
    return e.p;
  }
  const drop = (...starts) => { for (const k of [...kept.keys()]) if (starts.some((s) => k.startsWith(s))) kept.delete(k); };
  // Deleting a document that is already gone is refused by the rules; treat that as done.
  const remove = async (r) => {
    try { await F.deleteDoc(r); } catch (e) {
      const snap = await F.getDoc(r).catch(() => null);
      if (!snap || snap.exists()) throw friendly(e);
    }
  };
  // Creating a document that already exists (a second like or follow) is also refused; same idea.
  const createOnce = async (r, value) => {
    try { await F.setDoc(r, value); } catch (e) {
      const snap = await F.getDoc(r).catch(() => null);
      if (!snap?.exists()) throw friendly(e);
    }
  };

  // ───────── profiles ─────────
  const toProfile = (id, d) => ({
    id, username: d.username, display_name: d.displayName, bio: d.bio ?? "", avatar_hue: d.avatarHue ?? 40,
    yearly_goal: d.yearlyGoal ?? 52, ranked_count: d.rankedCount ?? 0, created_at: iso(d.createdAt),
  });
  const profileCache = new Map(); // uid -> { at, p }
  const remember = (p) => {
    if (!p) return p;
    const before = profileCache.get(p.id)?.p.username;
    if (before && before !== p.username) drop(`name:${before}`);       // (they have another username now)
    profileCache.set(p.id, { at: Date.now(), p });
    return p;
  };
  async function profileOf(id, fresh = false) {
    if (!okId(id) || !me()) return null;
    const hit = profileCache.get(id);
    if (!fresh && hit && Date.now() - hit.at < PROFILE_TTL) return hit.p;
    const snap = await one(ref("movi_profiles", id));
    if (!snap.exists()) { profileCache.delete(id); return null; }
    return remember(toProfile(id, data(snap)));
  }
  async function profilesOf(ids, { whole = false } = {}) {
    const list = uniq(ids);
    const asked = await Promise.allSettled(list.map((id) => profileOf(id)));
    // One profile that can't be read leaves a gap; none at all means that the database isn't answering.
    const failed = asked.filter((a) => a.status === "rejected");
    if (failed.length && (whole || failed.length === list.length)) throw failed[0].reason;
    return new Map(list.map((id, i) => [id, asked[i].value ?? null]));
  }
  const withProfiles = async (rows, key = "user_id") => {
    const map = await profilesOf(rows.map((r) => r[key]));
    return rows.map((r) => ({ ...r, profile: map.get(r[key]) || null }));
  };

  /**
   * Creates the signed-in person's Movi profile. Only ever called because they asked to join:
   * Movi's own sign-up form, or the "Join Movi" button. Signing in alone never creates one, so
   * using another of the owner's apps does not make someone a Movi member.
   * Someone who already has a username from another app keeps it; otherwise the name they chose
   * is claimed. Account, username and profile are written all-or-nothing.
   */
  async function createProfile({ username = null, displayName = null } = {}) {
    const uid = me();
    if (!uid) return null;
    const existing = await profileOf(uid, true);
    if (existing) return existing;
    const [account, listsSnap] = await Promise.all([core.account.get(uid), F.getDoc(ref("movi_lists", uid))]);
    const l = listsSnap.exists() ? listsSnap.data() : null;
    const rankedCount = l ? ORDER.reduce((n, b) => n + (Array.isArray(l[b]) ? l[b].length : 0), 0) : 0;
    const profile = (name, shown) => {
      const dn = String(shown || name).trim().slice(0, 40) || name;
      return { username: name, displayName: dn, nameLower: dn.toLowerCase(), bio: "", avatarHue: hue(), yearlyGoal: 52, rankedCount, createdAt: now() };
    };
    if (account?.username) {
      await F.setDoc(ref("movi_profiles", uid), profile(account.username, displayName || account.displayName || core.user.name));
    } else {
      const shown = String(displayName || core.user.name || "").trim().slice(0, 40);
      const claim = (name) => core.account.claim(name, {
        displayName: shown || name,
        extra: (batch) => { batch.set(ref("movi_profiles", uid), profile(name, shown)); },
      });
      const typed = username ? core.account.normalize(username) : null;
      if (typed && core.account.valid(typed) && (await core.account.isFree(typed))) await claim(typed);
      else if (typed) { const e = new Error(`@${typed} is taken, so try another`); e.code = "username-taken"; throw e; }
      else throw new Error("Pick a username first");
    }
    return profileOf(uid, true);
  }

  const forget = () => { profileCache.clear(); stamps.clear(); kept.clear(); myLikes.clear(); board = null; };
  const stamps = new Map(); // ISO time shown to the views -> exact Firestore timestamp (feed paging)
  const stamp = (t) => {
    const s = iso(t);
    if (t?.toDate) { if (stamps.size > 3000) stamps.clear(); stamps.set(s, t); }
    return s;
  };

  const ENTRY_DEFAULT = { note: "", watchedOn: null, watchedWhere: "", watchedWith: "", rewatch: false };
  const entryFields = (d = {}) => ({
    note: String(d.note ?? "").slice(0, 2000),
    watchedOn: /^\d{4}-\d{2}-\d{2}$/.test(d.watchedOn || "") ? d.watchedOn : null,
    watchedWhere: String(d.watchedWhere ?? "").slice(0, 40),
    watchedWith: String(d.watchedWith ?? "").slice(0, 120),
    rewatch: !!d.rewatch,
  });
  const entryEmpty = (e) => !e.note && !e.watchedOn && !e.watchedWhere && !e.watchedWith && !e.rewatch;

  async function loadLists(userId) {
    const [listsSnap, entriesSnap] = await Promise.all([
      F.getDoc(ref("movi_lists", userId)),
      F.getDocs(F.query(col("movi_entries"), F.where("uid", "==", userId))),
    ]);
    const lists = listsSnap.exists() ? data(listsSnap) : {};
    const entries = new Map(entriesSnap.docs.map((d) => [d.get("filmId"), data(d)]));
    return { lists, entries, stale: listsSnap.metadata.fromCache || entriesSnap.metadata.fromCache };
  }
  /** One movi_lists document as rows: bucket, position, score (worked out from position). */
  function listRows(userId, lists, entries = null) {
    const at = lists.at || {};
    const updated = iso(lists.updatedAt);
    const rows = [];
    const seen = new Set();
    for (const bucket of ORDER) {
      const ids = (Array.isArray(lists[bucket]) ? lists[bucket] : []).filter((id) => isFilm(id) && !seen.has(id) && seen.add(id));
      ids.forEach((film_id, pos) => {
        const created = at[film_id] != null ? iso(Number(at[film_id])) : updated;
        const row = { user_id: userId, film_id, bucket, pos, score: scoreFor(bucket, pos, ids.length), created_at: created };
        if (entries) {
          const e = entries.get(film_id);
          Object.assign(row, {
            note: e?.note ?? "", watched_on: e?.watchedOn ?? null, watched_where: e?.watchedWhere ?? "", watched_with: e?.watchedWith ?? "",
            rewatch: !!e?.rewatch, updated_at: e?.updatedAt ? iso(e.updatedAt) : updated,
          });
        }
        rows.push(row);
      });
    }
    return rows;
  }
  const watchRows = (snap) => Object.entries(snap.exists() ? snap.get("items") || {} : {})
    .map(([id, v]) => ({ film_id: Number(id), from_user: v?.from ?? null, created_at: iso(Number(v?.at) || 0) }))
    .filter((r) => isFilm(r.film_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const backlogRows = (snap) => Object.entries(snap.exists() ? snap.get("items") || {} : {})
    .map(([id, at]) => ({ film_id: Number(id), created_at: iso(Number(at) || 0) }))
    .filter((r) => isFilm(r.film_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  // ───────── saving: the steps from ops.js, applied to what the account holds now ─────────
  // Each document is read and written in one transaction, so a save from an older page or a second device adds to the
  // newer list instead of replacing it, and the same step arriving twice changes nothing.
  const GIVE_UP = 20000;
  function transaction(fn) {
    let dead = false, timer;
    const work = F.runTransaction(db, (tx) => { if (dead) throw problem("Too late", "cancelled"); return fn(tx); }, { maxAttempts: 4 });
    work.catch(() => {});
    const limit = new Promise((_, no) => { timer = setTimeout(() => { dead = true; no(problem("No answer", "unavailable")); }, GIVE_UP); });
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
  }
  const ENTRY_KEYS = { note: "note", watched_on: "watchedOn", watched_where: "watchedWhere", watched_with: "watchedWith", rewatch: "rewatch" };

  async function sendLists(uid, ops) {
    const saved = await transaction(async (tx) => {
      const snap = await tx.get(ref("movi_lists", uid));
      const cur = snap.exists() ? snap.data() : {};
      const seen = new Set();
      const base = Object.fromEntries(ORDER.map((b) => [b, (Array.isArray(cur[b]) ? cur[b] : []).filter((id) => isFilm(id) && !seen.has(id) && seen.add(id))]));
      const next = applyListOps(base, ops.filter((o) => isFilm(o.film)));
      const ranked = new Map(ops.filter((o) => o.t === "rank").map((o) => [o.film, o.at]));
      const old = cur.updatedAt?.toMillis?.() ?? Date.now();
      const at = {};
      for (const id of ORDER.flatMap((b) => next[b])) at[id] = cur.at?.[id] ?? ranked.get(id) ?? old;
      const total = Object.keys(at).length;
      if (!sameLists(base, next)) {
        tx.set(ref("movi_lists", uid), { ...next, at, updatedAt: now() });
        tx.update(ref("movi_profiles", uid), { rankedCount: total });
      }
      return { lists: { ...next, at, updatedAt: old }, total };
    });
    const cached = profileCache.get(uid);
    if (cached) cached.p = { ...cached.p, ranked_count: saved.total };
    return listRows(uid, saved.lists);
  }
  /** Watch details of one film. Only what was changed is changed; a film without any has no document. */
  const sendEntry = (uid, filmId, ops) => transaction(async (tx) => {
    const r = ref("movi_entries", `${uid}_${filmId}`);
    const snap = await tx.get(r);
    const cur = entryFields(snap.exists() ? snap.data() : ENTRY_DEFAULT);
    let next = cur;
    for (const op of ops) next = op.clear ? entryFields() : entryFields({ ...next, ...Object.fromEntries(Object.entries(op.patch || {}).filter(([k]) => ENTRY_KEYS[k]).map(([k, v]) => [ENTRY_KEYS[k], v])) });
    if (entryEmpty(next)) { if (snap.exists()) tx.delete(r); return; }
    if (!snap.exists() || Object.keys(ENTRY_DEFAULT).some((k) => next[k] !== cur[k])) tx.set(r, { uid, filmId, ...next, updatedAt: now() });
  });
  /** The watchlist and the To rank list: one map of films each. `changes`: [film id as text, what to store, or null to take it out]. */
  const sendItems = (coll, uid, changes) => transaction(async (tx) => {
    const snap = await tx.get(ref(coll, uid));
    const have = snap.exists() ? snap.get("items") || {} : {};
    const items = {};
    for (const [id, v] of changes) {
      if (v === null) { if (id in have) items[id] = F.deleteField(); else delete items[id]; } else if (!(id in have) || id in items) items[id] = v;
    }
    if (Object.keys(items).length) tx.set(ref(coll, uid), { items, updatedAt: now() }, { merge: true });
  });
  const sendPost = (uid, op) => transaction(async (tx) => {
    const r = ref("movi_activities", op.id);
    if ((await tx.get(r)).exists()) return;
    tx.set(r, { uid, kind: op.kind, filmId: op.film, bucket: op.bucket ?? null, score: op.score ?? null, note: String(op.note || "").slice(0, 2000), createdAt: now(), likeCount: 0, commentCount: 0 });
  });

  // ───────── the members with the most films ─────────
  // Several screens show the start of this list, so the longest one asked for lately answers the shorter ones too.
  let board = null; // { at, n, p: Promise<profiles> }
  async function topMembers(n) {
    let b = board;
    // A shorter list will do as well when it held everybody.
    if (!b || Date.now() - b.at > 5 * MINUTE || (b.n < n && (await b.p.catch(() => [])).length >= b.n)) {
      b = board = { at: Date.now(), n, p: list(F.query(col("movi_profiles"), F.orderBy("rankedCount", "desc"), F.limit(n)), { whole: true }).then((s) => s.docs.map((d) => remember(toProfile(d.id, data(d))))) };
      const before = offlineAnswers;
      b.p.then(() => { if (offlineAnswers !== before && board === b) board = null; }, () => { if (board === b) board = null; });
    }
    // Your own number moves with every film you rank.
    const mine = profileCache.get(me())?.p;
    return (await b.p).map((p) => (p.id === mine?.id ? mine : p)).sort((a, b) => b.ranked_count - a.ranked_count).slice(0, n);
  }

  // ───────── feed helpers ─────────
  const myLikes = new Map(); // post id -> do I like it
  const toActivity = (d) => {
    const a = data(d);
    return {
      id: d.id, user_id: a.uid, kind: a.kind, film_id: a.filmId, bucket: a.bucket ?? null, score: a.score == null ? null : Number(a.score),
      note: a.note || "", created_at: stamp(a.createdAt), likes: a.likeCount || 0, comments: a.commentCount || 0,
    };
  };
  async function enrichActivities(rows) {
    const uid = me();
    const [withP, liked] = await Promise.all([
      withProfiles(rows),
      // (nobody likes a post without likes, so that needs no asking)
      Promise.all(rows.map((r) => {
        if (!uid) return false;
        if (myLikes.has(r.id) || !r.likes) return myLikes.get(r.id) || false;
        return F.getDoc(ref("movi_likes", `${r.id}_${uid}`)).then((s) => { myLikes.set(r.id, s.exists()); return s.exists(); }, () => false);
      })),
    ]);
    return withP.map((r, i) => ({ ...r, liked: liked[i] }));
  }

  // ───────── site-wide averages (rebuilt hourly by a Cloud Function; read once per session) ─────────
  const statChunks = new Map(); // chunk id -> Promise<{ filmId: [avg, n] }>
  const statChunk = (key) => {
    if (!statChunks.has(key)) {
      const p = F.getDoc(ref("movi_film_stats", key)).then((s) => (s.exists() ? s.get("films") || {} : {}));
      p.catch(() => statChunks.delete(key));
      statChunks.set(key, p);
    }
    return statChunks.get(key);
  };
  let topCache = null;


  const api = {
    mode: "firebase",
    /** Profiles, rankings and the leaderboard are visible to signed-in members only. */
    membersOnly: true,
    onChange: null,
    matchError: null,
    get uid() { return me(); },

    // ───────── auth ─────────
    supportsGoogle: true,
    /**
     * Opens Google's sign-in window. NOT async on purpose: it must be called straight from the
     * click handler with nothing awaited first, or browsers block the window.
     * Resolves with the user, or null if they closed the window.
     */
    signInWithGoogle() {
      return core.signInWithGoogle().then(async (user) => {
        if (!user) return null;
        forget();
        return user;
      });
    },
    async signUp({ email, password, username, displayName }) {
      // Check the name before any sign-in exists...
      if ((await api.usernameAvailable(username)) === false) { const e = new Error(`@${core.account.normalize(username)} is taken, so try another`); e.code = "username-taken"; throw e; }
      await core.signUpWithEmail(email.trim(), password, displayName);
      forget();
      try {
        // Signing up on Movi's own form is choosing to join, so the profile is made straight away.
        await createProfile({ username, displayName });
      } catch (e) {
        // ...and if someone else took it in that instant, undo the sign-in so they can try again.
        await core.A.deleteUser(core.auth.currentUser).catch(() => core.signOut().catch(() => {}));
        throw e.code === "username-taken" ? e : friendly(e);
      }
      return { needsConfirm: false };
    },
    async signIn({ email, password }) {
      await core.signInWithEmail(email.trim(), password);
      forget();
    },
    /**
     * For someone who is signed in but is not a Movi member yet (they use another of the owner's
     * apps, or just signed in with Google for the first time): what the join screen needs.
     * `username` is their existing account username (kept as it is), or null with a `suggested` one.
     */
    async joinInfo() {
      const uid = me();
      if (!uid) return null;
      const account = await run(() => core.account.get(uid));
      const displayName = String(account?.displayName || core.user.name || "").trim().slice(0, 40);
      if (account?.username) return { username: account.username, suggested: null, displayName, email: core.user.email };
      return { username: null, suggested: await core.account.suggest(core.user.name || core.user.email || "movi").catch(() => ""), displayName, email: core.user.email };
    },
    /** The "Join Movi" button: creates the profile. */
    async join({ username = null, displayName = null } = {}) {
      requireUser();
      try { return await createProfile({ username, displayName }); } catch (e) { throw e.code === "username-taken" ? e : friendly(e); }
    },
    async userMeta() { const u = core.user; return u ? { name: u.name, email: u.email, providers: u.providers } : null; },
    async signOut() { await core.signOut(); forget(); },
    /** Firebase emails a link to its own page, where the new password is chosen. */
    async resetPassword(email) { await core.resetPassword(email.trim()); },
    get canChangePassword() { return !!core.user?.providers.includes("password"); },
    async updatePassword(password) { await core.updatePassword(password); },
    /** true / false, or null when it can't be checked right now (offline). Works before signing in. */
    async usernameAvailable(name) {
      const n = core.account.normalize(name);
      if (!core.account.valid(n)) return false;
      try { return await core.account.isFree(n); } catch { return null; }
    },
    /**
     * Deletes this person's Movi data. The sign-in itself goes too (and core signs them out) only
     * when they use none of the owner's other apps; otherwise they stay signed in, with no Movi
     * profile, and see the join screen. Nothing is recreated unless they press "Join Movi".
     */
    async deleteAccount() {
      requireUser();
      const res = await core.deleteMyData("movi");
      forget();
      return res;
    },

    // ───────── profiles ─────────
    async getProfile(id) { return run(() => profileOf(id, id === me())); },
    async getProfileByUsername(username) {
      const name = core.account.normalize(username);
      if (!me() || !core.account.valid(name)) return null;
      return run(() => keep(`name:${name}`, 2 * MINUTE, async () => {
        const snap = await list(F.query(col("movi_profiles"), F.where("username", "==", name), F.limit(1)));
        return snap.empty ? null : remember(toProfile(snap.docs[0].id, data(snap.docs[0])));
      }));
    },
    async updateProfile(patch) {
      const uid = requireUser();
      const cur = await profileOf(uid, true);
      if (!cur) throw new Error("Your profile could not be found. Sign out and back in.");
      const displayName = String(patch.display_name ?? cur.display_name).trim().slice(0, 40) || cur.username;
      const fields = {
        displayName, nameLower: displayName.toLowerCase(),
        bio: String(patch.bio ?? cur.bio).slice(0, 160),
        avatarHue: Math.max(0, Math.min(359, Math.trunc(Number(patch.avatar_hue ?? cur.avatar_hue)) || 0)),
        yearlyGoal: Math.max(1, Math.min(1000, Math.trunc(Number(patch.yearly_goal ?? cur.yearly_goal)) || 52)),
      };
      const username = patch.username != null ? core.account.normalize(patch.username) : cur.username;
      drop("name:");
      if (username !== cur.username || displayName !== cur.display_name) {
        // The shared account holds the username and display name; core moves the Movi profile along in the same batch.
        await core.account.claim(username, { displayName, extra: (batch) => { batch.update(ref("movi_profiles", uid), fields); } });
      } else {
        await run(() => F.updateDoc(ref("movi_profiles", uid), fields));
      }
      return profileOf(uid, true);
    },
    /**
     * Firestore can only match the start of a username or display name. So: first what was typed;
     * if that finds no one, everyone whose name starts with its first 3 letters (then 2), ranked
     * here by how close they are, so "nicoo" or "ncio" still finds nico. A typo in the first two
     * letters cannot be found this way.
     */
    async searchUsers(q, limit = 20) {
      const s = String(q || "").trim().replace(/^@+/, "").toLowerCase();
      if (!s || !me()) return [];
      const prefix = (field) => list(F.query(col("movi_profiles"), F.where(field, ">=", s), F.where(field, "<", s + ""), F.limit(limit)));
      return run(async () => {
        const [a, b] = await Promise.all([prefix("username"), prefix("nameLower")]);
        const out = new Map();
        for (const d of [...a.docs, ...b.docs]) out.set(d.id, remember(toProfile(d.id, data(d))));
        if (out.size) return [...out.values()].sort((x, y) => y.ranked_count - x.ranked_count).slice(0, limit);
        for (const len of [3, 2]) {
          if (s.length <= len) break;
          const head = s.slice(0, len);
          const wide = (field) => list(F.query(col("movi_profiles"), F.where(field, ">=", head), F.where(field, "<", head + "\uf8ff"), F.limit(60)));
          const [u, n] = await Promise.all([wide("username"), wide("nameLower")]);
          const pool = new Map();
          for (const d of [...u.docs, ...n.docs]) pool.set(d.id, remember(toProfile(d.id, data(d))));
          const near = rankPeople(s, [...pool.values()], limit);
          if (near.length) return near;
        }
        return [];
      });
    },
    async listProfiles({ ids = null, limit = 50 } = {}) {
      if (!me()) return [];
      return run(async () => {
        if (ids) {
          const map = await profilesOf(ids.filter(okId), { whole: true });
          return [...map.values()].filter(Boolean).sort((a, b) => b.ranked_count - a.ranked_count).slice(0, limit);
        }
        return topMembers(Math.min(limit, 200));
      });
    },
    /** Where a member stands by films ranked (1 = most), without downloading everyone. */
    async placeOf(profile) {
      if (!me() || !profile) return 0;
      const n = profile.ranked_count || 0;
      return keep(`place:${n}`, 5 * MINUTE, async () => (await F.getCountFromServer(F.query(col("movi_profiles"), F.where("rankedCount", ">", n)))).data().count + 1);
    },

    // ───────── rankings ─────────
    async getRankings(userId) {
      if (!okId(userId) || !me()) return [];
      return run(() => keep(`rankings:${userId}`, userId === me() ? 0 : 2 * MINUTE, async () => {
        const { lists, entries, stale } = await loadLists(userId);
        if (stale) offlineAnswers++;
        return listRows(userId, lists, entries);
      }));
    },
    async rankingsOfUsers(ids) {
      const who = uniq(ids).filter(okId);
      if (!who.length || !me()) return [];
      const snaps = await Promise.all(who.map((id) => keep(`list:${id}`, 5 * MINUTE, () => one(ref("movi_lists", id))).catch(() => null)));
      return snaps.flatMap((s, i) => (s?.exists() ? listRows(who[i], data(s)) : []));
    },
    /**
     * Who ranked a film, with name and note: up to 12 of the people you follow, and up to 8 others. `friends`: what the
     * people you follow gave it (rows of rankingsOfUsers, or a promise of them), so that they needn't be looked for here.
     */
    async rankingsForFilm(filmId, friends = []) {
      if (!isFilm(filmId) || !me()) return [];
      return run(() => keep(`film:${filmId}`, 5 * MINUTE, async () => {
        const [known, ...snaps] = await Promise.all([
          Promise.resolve(friends).catch(() => []),
          ...ORDER.map((b) => list(F.query(col("movi_lists"), F.where(b, "array-contains", filmId), F.limit(FILM_ASK)))),
        ]);
        const rows = [];
        const seen = new Set();
        snaps.forEach((snap, k) => snap.docs.forEach((d) => {
          if (seen.has(d.id)) return;
          seen.add(d.id);
          const lists = data(d), bucket = ORDER[k];
          const ids = lists[bucket], pos = ids.indexOf(filmId);
          rows.push({
            user_id: d.id, film_id: filmId, bucket, pos, score: scoreFor(bucket, pos, ids.length), note: "",
            created_at: lists.at?.[filmId] != null ? iso(Number(lists.at[filmId])) : iso(lists.updatedAt), updated_at: iso(lists.updatedAt),
          });
        }));
        const mine = me(), friend = new Set(known.map((r) => r.user_id));
        const best = (a) => a.sort((x, y) => y.score - x.score);
        const shown = [
          ...best([...rows.filter((r) => friend.has(r.user_id)), ...known.filter((r) => !seen.has(r.user_id)).map((r) => ({ ...r, note: "" }))]).slice(0, FILM_FRIENDS),
          ...best(rows.filter((r) => !friend.has(r.user_id) && r.user_id !== mine)).slice(0, FILM_OTHERS),
        ];
        const [withP, notes] = await Promise.all([
          withProfiles(shown),
          Promise.all(shown.map((r) => F.getDoc(ref("movi_entries", `${r.user_id}_${filmId}`)).then((s) => (s.exists() ? s.get("note") || "" : ""), () => ""))),
        ]);
        return withP.map((r, i) => ({ ...r, note: notes[i] || "" }));
      }));
    },
    /**
     * Everything that belongs to the signed-in person, in one go. `me` is null when they aren't a Movi member;
     * `following` holds the ids of the people they follow, or is null when those can't be read.
     * `stale`: the database didn't answer, and this is what Firebase kept in this browser from an earlier visit.
     */
    async getMine() {
      const uid = requireUser();
      return run(async () => {
        const [p, mine, watch, backlog, following] = await Promise.all([
          F.getDoc(ref("movi_profiles", uid)), loadLists(uid), F.getDoc(ref("movi_watchlists", uid)), F.getDoc(ref("movi_backlogs", uid)),
          api.followingIds(uid).catch(() => null),
        ]);
        const stale = mine.stale || [p, watch, backlog].some((s) => s.metadata.fromCache);
        // "Not found" only counts when the database itself says so.
        if (!p.exists() && p.metadata.fromCache) throw problem("No answer", "unavailable");
        return {
          me: p.exists() ? remember(toProfile(uid, data(p))) : null, rows: listRows(uid, mine.lists, mine.entries),
          watch: watchRows(watch), backlog: backlogRows(backlog), following, stale,
        };
      });
    },
    /**
     * Saves these steps (ops.js) in the account. Never throws for a step that fails:
     * {done: ids of the steps the account now has, error: what stopped the others or null,
     *  offline: true when trying again later will do, rows: the ranking as it is now, when that was part of it}
     */
    async send(ops, account) {
      const uid = requireUser();
      if (account !== uid) throw problem("Someone else is signed in now", "unavailable");
      const jobs = [];
      const add = (group, job) => { if (group.length) jobs.push([group, job]); };
      const kinds = (...t) => ops.filter((o) => t.includes(o.t));
      let rows = null;
      add(kinds("rank", "unrank"), async (g) => { rows = await sendLists(uid, g); });
      const byFilm = new Map();
      for (const o of kinds("entry")) if (isFilm(o.film)) (byFilm.get(o.film) || byFilm.set(o.film, []).get(o.film)).push(o);
      for (const [filmId, group] of byFilm) add(group, (g) => sendEntry(uid, filmId, g));
      add(kinds("watch", "unwatch"), (g) => sendItems("movi_watchlists", uid, g.filter((o) => isFilm(o.film)).map((o) => [String(o.film), o.t === "watch" ? { at: o.at, from: okId(o.from) ? o.from : null } : null])));
      add(kinds("backlog", "unbacklog"), (g) => sendItems("movi_backlogs", uid, g.flatMap((o) => (o.t === "backlog" ? o.films.filter(isFilm).map((id, i) => [String(id), o.at - i]) : [[String(o.film), null]]))));
      for (const o of kinds("post")) add([o], () => sendPost(uid, o));
      // Steps no part of this site makes any more can't be sent; they don't hold up the others.
      const done = ops.filter((o) => !jobs.some(([g]) => g.includes(o))).map((o) => o.k);
      let error = null;
      for (let i = 0; i < jobs.length && !(error?.code === "unavailable"); i += 6) {
        await Promise.all(jobs.slice(i, i + 6).map(([group, job]) => job(group).then(
          () => done.push(...group.map((o) => o.k)),
          (e) => { const f = friendly(e); if (!error || f.code === "unavailable") error = f; },
        )));
      }
      return { done, error, offline: error?.code === "unavailable", rows };
    },

    // ───────── watchlist ─────────
    async getWatchlist(userId) {
      if (!okId(userId) || !me()) return [];
      return run(() => keep(`watch:${userId}`, userId === me() ? 0 : 2 * MINUTE, async () => watchRows(await one(ref("movi_watchlists", userId)))));
    },

    // ───────── follows (always immediate: every account is visible to members) ─────────
    async follow(id) {
      const uid = requireUser();
      if (id === uid) throw new Error("You can't follow yourself");
      if (!okId(id)) throw new Error("That member could not be found");
      await createOnce(ref("movi_follows", `${uid}_${id}`), { follower: uid, followee: id, createdAt: now() });
      drop("follow", "film:");
      return "accepted";
    },
    async unfollow(id) { const uid = requireUser(); if (okId(id)) await remove(ref("movi_follows", `${uid}_${id}`)); drop("follow", "film:"); },
    async removeFollower(id) { const uid = requireUser(); if (okId(id)) await remove(ref("movi_follows", `${id}_${uid}`)); drop("follow"); },
    /** The ids of everyone someone follows. No names: those cost a read each. */
    async followingIds(userId) {
      if (!okId(userId) || !me()) return [];
      return run(async () => (await F.getDocs(F.query(col("movi_follows"), F.where("follower", "==", userId)))).docs.map((d) => d.get("followee")));
    },
    /** {followers, following: how many (null when that can't be told), mine: whether you follow them (null: can't tell)} */
    async followCounts(userId) {
      const uid = me();
      if (!okId(userId) || !uid) return { followers: 0, following: 0, mine: false };
      return keep(`followcounts:${userId}`, 2 * MINUTE, async () => {
        const count = (field) => F.getCountFromServer(F.query(col("movi_follows"), F.where(field, "==", userId))).then((s) => s.data().count, () => { offlineAnswers++; return null; });
        const [followers, following, mine] = await Promise.all([
          count("followee"), count("follower"), userId === uid ? false : one(ref("movi_follows", `${uid}_${userId}`)).then((s) => s.exists(), () => null),
        ]);
        return { followers, following, mine };
      });
    },
    /** The people themselves, at most 300 each way; `kinds` when only one of the two is needed. */
    async getFollows(userId, kinds = ["following", "followers"]) {
      if (!okId(userId) || !me()) return { following: [], followers: [] };
      return run(async () => {
        const people = async (kind, by, key) => {
          if (!kinds.includes(kind)) return [];
          const rows = await keep(`follows:${kind}:${userId}`, 2 * MINUTE, async () =>
            (await list(F.query(col("movi_follows"), F.where(by, "==", userId), F.limit(FOLLOWS_MAX)))).docs.map((d) => ({ id: d.get(key), created_at: iso(data(d).createdAt) })));
          return (await withProfiles(rows, "id")).filter((r) => r.profile);
        };
        const [following, followers] = await Promise.all([people("following", "follower", "followee"), people("followers", "followee", "follower")]);
        return { following, followers };
      });
    },

    // ───────── feed ─────────
    async getFeed({ userIds = null, before = null, limit = 20 } = {}) {
      if (!me()) return [];
      const older = before ? [F.where("createdAt", "<", stamps.get(before) ?? F.Timestamp.fromDate(new Date(before)))] : [];
      const page = (...filters) => list(F.query(col("movi_activities"), ...filters, ...older, F.orderBy("createdAt", "desc"), F.limit(limit)));
      return run(async () => {
        let docs;
        if (userIds) {
          const ids = uniq(userIds).filter(okId);
          if (!ids.length) return [];
          const snaps = await Promise.all(chunk(ids, IN_MAX).map((part) => page(F.where("uid", "in", part))));
          docs = snaps.flatMap((s) => s.docs);
        } else {
          docs = (await page()).docs;
        }
        const rows = docs.map(toActivity).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
        return enrichActivities(rows);
      });
    },
    async deleteActivity(id) { requireUser(); if (okId(id)) await remove(ref("movi_activities", id)); },
    async like(id) {
      const uid = requireUser();
      if (!okId(id)) return;
      await createOnce(ref("movi_likes", `${id}_${uid}`), { activityId: id, uid, createdAt: now() });
      myLikes.set(id, true);
    },
    async unlike(id) { const uid = requireUser(); if (!okId(id)) return; await remove(ref("movi_likes", `${id}_${uid}`)); myLikes.set(id, false); },
    async getComments(activityId) {
      if (!okId(activityId) || !me()) return [];
      return run(async () => {
        const snap = await list(F.query(col("movi_comments"), F.where("activityId", "==", activityId), F.orderBy("createdAt")));
        return withProfiles(snap.docs.map((d) => ({ id: d.id, activity_id: activityId, user_id: d.get("uid"), body: d.get("body"), created_at: iso(data(d).createdAt) })));
      });
    },
    async addComment(activityId, body) {
      const uid = requireUser();
      const text = String(body).trim().slice(0, 500);
      if (!okId(activityId) || !text) throw new Error("Write something first");
      let r;
      try { r = await F.addDoc(col("movi_comments"), { activityId, uid, body: text, createdAt: now() }); } catch (e) {
        throw e?.code === "permission-denied" ? new Error("That post is no longer available") : friendly(e);
      }
      return { id: r.id, activity_id: activityId, user_id: uid, body: text, created_at: new Date().toISOString(), profile: await profileOf(uid) };
    },
    async deleteComment(id) { requireUser(); if (okId(id)) await remove(ref("movi_comments", id)); },

    // ───────── inbox (notifications are written by Cloud Functions, never from here) ─────────
    async getNotifications(limit = 50) {
      const uid = requireUser();
      return run(async () => {
        const snap = await list(F.query(col("movi_notifications"), F.where("uid", "==", uid), F.orderBy("createdAt", "desc"), F.limit(limit)));
        const rows = snap.docs.map((d) => {
          const n = data(d);
          return { id: d.id, user_id: n.uid, actor_id: n.actor, kind: n.kind, activity_id: n.activityId ?? null, film_id: n.filmId ?? null, body: n.body || "", read: !!n.read, created_at: iso(n.createdAt) };
        });
        return (await withProfiles(rows, "actor_id")).map(({ profile, ...n }) => ({ ...n, actor: profile }));
      });
    },
    async unreadCount() {
      const uid = me();
      if (!uid) return 0;
      const snap = await F.getCountFromServer(F.query(col("movi_notifications"), F.where("uid", "==", uid), F.where("read", "==", false)));
      return snap.data().count;
    },
    async markNotificationsRead() {
      const uid = requireUser();
      const snap = await F.getDocs(F.query(col("movi_notifications"), F.where("uid", "==", uid), F.where("read", "==", false)));
      for (const part of chunk(snap.docs, 400)) {
        const batch = F.writeBatch(db);
        part.forEach((d) => batch.update(d.ref, { read: true }));
        await batch.commit();
      }
    },

    async sendRec(toId, filmId, message) {
      const uid = requireUser();
      if (!okId(toId) || !isFilm(filmId)) throw new Error("That recommendation can't be sent");
      await run(() => F.addDoc(col("movi_recs"), { from: uid, to: toId, filmId, message: String(message || "").slice(0, 280), createdAt: now() }));
    },
    async getRecsForMe() {
      const uid = requireUser();
      return run(async () => {
        const snap = await list(F.query(col("movi_recs"), F.where("to", "==", uid), F.orderBy("createdAt", "desc"), F.limit(100)));
        return withProfiles(snap.docs.map((d) => ({ id: d.id, from_user: d.get("from"), to_user: uid, film_id: d.get("filmId"), message: d.get("message") || "", created_at: iso(data(d).createdAt) })), "from_user");
      });
    },
    async deleteRec(id) { requireUser(); if (okId(id)) await remove(ref("movi_recs", id)); },

    // ───────── stats (up to an hour old) ─────────
    async filmStats(ids) {
      const list = uniq(ids.filter(isFilm).map(String)).map(Number);
      if (!list.length || !me()) return new Map();
      const keys = uniq(list.map((id) => String(Math.floor(id / 2000))));
      const chunks = new Map(await Promise.all(keys.map(async (k) => [k, await statChunk(k)])));
      const out = new Map();
      for (const id of list) {
        const v = chunks.get(String(Math.floor(id / 2000)))?.[id];
        if (Array.isArray(v) && v[1] > 0) out.set(id, { film_id: id, avg_score: Number(v[0]), n: Number(v[1]) });
      }
      return out;
    },
    async topFilms(minCount = 2, limit = 30) {
      if (!me()) return [];
      if (!topCache) {
        topCache = F.getDoc(ref("movi_stats", "top")).then((s) => (s.exists() ? s.get("films") || [] : []));
        topCache.catch(() => { topCache = null; });
      }
      return (await topCache).filter((f) => f.n >= minCount).slice(0, limit).map((f) => ({ film_id: f.filmId, avg_score: Number(f.avg), n: Number(f.n) }));
    },

    /**
     * AI title matching (Cloud Function moviMatchFilms). Returns null on any failure so the
     * built-in matcher's answers are used; `matchError` then says why, when it's worth telling.
     */
    async matchTitles(lines) {
      api.matchError = null;
      if (!me() || !lines?.length) return null;
      try {
        const res = await core.call("moviMatchFilms", { lines });
        return Array.isArray(res?.results) ? res.results : null;
      } catch (e) {
        if (e.code === "resource-exhausted") api.matchError = e.message;
        return null;
      }
    },
  };

  // Local testing only (localhost + ?emulator): sign in as a made-up Google account.
  if (emulator && typeof window !== "undefined") {
    window.__emuSignIn = async (email, name) => {
      const user = await core.emulatorSignIn(email, name);
      forget();
      return user;
    };
  }
  return api;
}
