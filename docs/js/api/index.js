// Picks the backend: Firebase when docs/config.js has the project's settings (or on localhost
// with ?emulator, for local testing against the Firebase emulators); otherwise demo mode.
//
// Firebase (its SDK, App Check and reCAPTCHA) is large and sets third-party cookies, so it is only
// started at page load for someone who has been signed in on this site before. Everyone else gets a
// stand-in that answers like signed-out Firebase does (every read is empty) and starts the real
// backend on their first tap or key press, or as soon as they use anything that needs it.
// Someone who is signed in gets a stand-in too when this browser has a copy of their lists: the page
// opens with those, and every call waits for the real backend, which starts at the same time.
//
// Contract shared by api/demo.js and api/firebase.js (all methods async unless noted):
//   auth:     uid, mode, membersOnly, signUp, signIn, signInWithGoogle (NOT async: call it straight from the click),
//             supportsGoogle, userMeta, signOut, resetPassword, canChangePassword, updatePassword,
//             usernameAvailable (true / false / null = can't tell right now), deleteAccount,
//             joinInfo + join (live only: someone signed in who is not a Movi member yet; see views/account.js)
//   profiles: getProfile, getProfileByUsername, updateProfile, searchUsers (start of a name, then near matches), listProfiles, placeOf
//   mine:     getMine (everything of the signed-in person at once), send (saves steps, see ops.js; every ranking,
//             note, watchlist and To rank change and every post goes through it)
//   rankings: getRankings, rankingsOfUsers, rankingsForFilm
//   watch:    getWatchlist
//   social:   follow (always immediate), unfollow, removeFollower, followingIds, followCounts, getFollows (with profiles)
//   feed:     deleteActivity, getFeed, like, unlike, getComments, addComment, deleteComment
//   inbox:    getNotifications, unreadCount, markNotificationsRead, sendRec, getRecsForMe, deleteRec
//   stats:    filmStats, topFilms
//   to rank:  matchTitles (AI; null when unavailable), matchError
// Errors have words that are fine to show; `code` "unavailable" means it is worth trying again later.
// Every document read counts towards the database's daily allowance, so a screen asks for what it shows and no more, and
// api/firebase.js keeps most answers about other people for a few minutes (tests/e2e-reads.cjs counts the reads).
// Rows use snake_case (user_id, film_id, display_name, created_at as ISO text, ...). Ids of posts,
// comments, recommendations and notifications are opaque: pass them back exactly as given.
import { wantsEmulator } from "../core.js";
import { ensureFilms } from "../films.js";
import { readCopy } from "../saves.js";

export let api = null;

const SESSION_KEY = "movi.hadSession";
/** Remembers whether someone is signed in, so the next visit starts Firebase straight away. */
export function markSession(on) {
  try { if (on) localStorage.setItem(SESSION_KEY, "1"); else localStorage.removeItem(SESSION_KEY); } catch {}
}

/**
 * Who may be signed in on this site: {maybe, uid}. From our own flag, or (for sessions from before the flag
 * existed, or from the owner's other apps on the same site) a saved Firebase sign-in, which also tells the uid.
 * The Firebase database is only opened when the browser lists it, so nothing is ever created.
 */
async function savedSession() {
  let maybe = false;
  try { maybe = !!localStorage.getItem(SESSION_KEY); } catch {}
  try {
    if (!indexedDB.databases) return { maybe, uid: null };
    const dbs = await indexedDB.databases();
    if (!dbs.some((d) => d.name === "firebaseLocalStorageDb")) return { maybe, uid: null };
    return await new Promise((resolve) => {
      const req = indexedDB.open("firebaseLocalStorageDb");
      req.onerror = () => resolve({ maybe: true, uid: null });
      req.onsuccess = () => {
        const db = req.result;
        try {
          const rows = db.transaction("firebaseLocalStorage", "readonly").objectStore("firebaseLocalStorage").getAll();
          rows.onsuccess = () => {
            db.close();
            const row = rows.result.find((r) => String(r?.fbase_key).startsWith("firebase:authUser:"));
            resolve({ maybe: maybe || !!row, uid: row?.value?.uid || null });
          };
          rows.onerror = () => { db.close(); resolve({ maybe: true, uid: null }); };
        } catch { db.close(); resolve({ maybe: true, uid: null }); }
      };
    });
  } catch { return { maybe, uid: null }; }
}

// Calls whose rows name films. Their answer waits until those films are here (most are from the start; the rest
// come in small files, see films.js), so every screen can draw what it gets.
const NAMES_FILMS = ["getRankings", "getWatchlist", "getFeed", "getNotifications", "getRecsForMe", "topFilms"];
function withFilms(real) {
  for (const name of NAMES_FILMS) {
    const ask = real[name];
    if (typeof ask !== "function") continue;
    real[name] = async (...a) => {
      const rows = await ask.apply(real, a);
      if (Array.isArray(rows)) await ensureFilms(rows.map((r) => r?.film_id).filter(Number.isInteger));
      return rows;
    };
  }
  return real;
}

/** `films`: loads the film database. Demo mode builds its sample community from it, so it waits for that. */
export async function initApi({ films = async () => {} } = {}) {
  const cfg = window.MOVI_CONFIG || {};
  const emulator = wantsEmulator("movi");
  if (!cfg.firebase && !emulator) {
    const [{ createDemoApi }] = await Promise.all([import("./demo.js"), films()]);
    api = withFilms(await createDemoApi());
    return api;
  }
  let live = null;
  const loadLive = () => (live ||= (async () => {
    const { createFirebaseApi } = await import("./firebase.js");
    const real = withFilms(await createFirebaseApi({ config: cfg.firebase || null, appCheckSiteKey: cfg.appCheckSiteKey || null, emulator }));
    const signOut = real.signOut;
    real.signOut = async (...a) => { await signOut(...a); markSession(false); };
    const prev = api;
    if (prev && prev !== real) real.onChange = prev.onChange;
    api = real;
    markSession(!!real.uid);
    // Signed in after all (for example through another of the owner's apps), or no longer the person whose copy is on
    // the screen: let the app catch up.
    if (prev && prev !== real && (real.uid !== prev.uid || prev.down)) document.dispatchEvent(new CustomEvent("movi:backend"));
    return real;
  })().catch((e) => { live = null; throw e; }));

  const who = await savedSession();
  if (who.uid && readCopy()?.uid === who.uid) {
    api = createStandIn(loadLive, who.uid);
    loadLive().catch(() => {});       // (whatever needs it asks again)
    return api;
  }
  if (emulator || who.maybe) {
    try { return await inTime(loadLive(), 20000); } catch (e) {
      // Films can still be searched and browsed; app.js says that the account can't be reached.
      console.warn("Movi: the account service didn't load:", e.message);
      api = createStandIn(loadLive);
      api.down = true;
      return api;
    }
  }
  api = createStandIn(loadLive);
  const wake = () => {
    for (const t of WAKE_EVENTS) removeEventListener(t, wake, true);
    loadLive().catch(() => {});
  };
  for (const t of WAKE_EVENTS) addEventListener(t, wake, { capture: true, passive: true });
  return api;
}

// Real input only: the app moves focus itself (opening a film, for one), which must not count.
const WAKE_EVENTS = ["pointerdown", "keydown", "touchstart"];

// What signed-out Firebase answers anyway (see api/firebase.js), so a guest needs no backend for them.
const EMPTY = {
  getProfile: () => null, getProfileByUsername: () => null, searchUsers: () => [], listProfiles: () => [], placeOf: () => 0,
  getRankings: () => [], rankingsOfUsers: () => [], rankingsForFilm: () => [], getWatchlist: () => [],
  followingIds: () => [], followCounts: () => ({ followers: 0, following: 0, mine: false }), getFollows: () => ({ following: [], followers: [] }), getFeed: () => [], getComments: () => [], unreadCount: () => 0,
  filmStats: () => new Map(), topFilms: () => [], matchTitles: () => null, userMeta: () => null, joinInfo: () => null,
};

const inTime = (promise, ms) => new Promise((yes, no) => {
  const t = setTimeout(() => no(unreachable()), ms);
  promise.then(yes, (e) => no(Object.assign(unreachable(), { cause: e }))).finally(() => clearTimeout(t));
});
const unreachable = () => Object.assign(new Error(navigator.onLine === false ? "You're offline" : "Movi's server can't be reached right now"), { code: "unavailable" });

/**
 * Stands in for the Firebase backend until it is here; then every call goes to the real one. Without a `uid` it is
 * nobody's, and reads are answered with nothing; with one, everything waits for the real backend.
 */
function createStandIn(loadLive, uid = null) {
  const guest = {
    mode: "firebase",
    membersOnly: true,
    supportsGoogle: true,
    canChangePassword: false,
    matchError: null,
    onChange: null,
    down: false,
    uid,
    /** Tries again to start the real backend. */
    retry: () => inTime(loadLive(), 20000),
    // Still answers the click straight away. If Firebase had to be fetched first, the browser may
    // no longer count it as part of the click and block the window; then a second tap works.
    signInWithGoogle() {
      return loadLive().then((real) => real.signInWithGoogle().catch((e) => {
        if (e?.code === "auth/popup-blocked") { const err = new Error("Sign-in is ready now. Tap Continue with Google again."); err.code = e.code; throw err; }
        throw e;
      }));
    },
  };
  return new Proxy(guest, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== "string" || k === "then") return undefined;
      if (k in EMPTY && !uid) return async () => EMPTY[k]();
      return async (...a) => (await inTime(loadLive(), 20000))[k](...a);
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
