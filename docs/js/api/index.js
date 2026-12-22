// Picks the backend: Firebase when docs/config.js has the project's settings (or on localhost
// with ?emulator, for local testing against the Firebase emulators); otherwise demo mode.
//
// Firebase (its SDK, App Check and reCAPTCHA) is large and sets third-party cookies, so it is only
// started at page load for someone who has been signed in on this site before. Everyone else gets a
// stand-in that answers like signed-out Firebase does (every read is empty) and starts the real
// backend on their first tap or key press, or as soon as they use anything that needs it.
//
// Contract shared by api/demo.js and api/firebase.js (all methods async unless noted):
//   auth:     uid, mode, membersOnly, signUp, signIn, signInWithGoogle (NOT async: call it straight from the click),
//             supportsGoogle, userMeta, signOut, resetPassword, canChangePassword, updatePassword,
//             usernameAvailable (true / false / null = can't tell right now), deleteAccount,
//             joinInfo + join (live only: someone signed in who is not a Movi member yet; see views/account.js)
//   profiles: getProfile, getProfileByUsername, updateProfile, searchUsers (start of a name, then near matches), listProfiles, placeOf
//   rankings: getRankings, rankingsOfUsers, rankingsForFilm, saveLists, updateEntry
//   watch:    getWatchlist, addWatch, removeWatch
//   social:   follow (always immediate), unfollow, removeFollower, getFollows
//   feed:     postActivity, deleteActivity, getFeed, like, unlike, getComments, addComment, deleteComment
//   inbox:    getNotifications, unreadCount, markNotificationsRead, sendRec, getRecsForMe, deleteRec
//   stats:    filmStats, topFilms
//   to rank:  getBacklog, addBacklog, removeBacklog, matchTitles (AI; null when unavailable), matchError
// Rows use snake_case (user_id, film_id, display_name, created_at as ISO text, ...). Ids of posts,
// comments, recommendations and notifications are opaque: pass them back exactly as given.
import { wantsEmulator } from "../core.js";
import { ensureFilms } from "../films.js";

export let api = null;

const SESSION_KEY = "movi.hadSession";
/** Remembers whether someone is signed in, so the next visit starts Firebase straight away. */
export function markSession(on) {
  try { if (on) localStorage.setItem(SESSION_KEY, "1"); else localStorage.removeItem(SESSION_KEY); } catch {}
}

/**
 * True when someone may be signed in on this site: our own flag, or (for sessions from before the
 * flag existed, or from the owner's other apps on the same site) a saved Firebase sign-in.
 * The Firebase database is only opened when the browser lists it, so nothing is ever created.
 */
async function mayHaveSession() {
  try { if (localStorage.getItem(SESSION_KEY)) return true; } catch {}
  try {
    if (!indexedDB.databases) return false;
    const dbs = await indexedDB.databases();
    if (!dbs.some((d) => d.name === "firebaseLocalStorageDb")) return false;
    return await new Promise((resolve) => {
      const req = indexedDB.open("firebaseLocalStorageDb");
      req.onerror = () => resolve(true);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const keys = db.transaction("firebaseLocalStorage", "readonly").objectStore("firebaseLocalStorage").getAllKeys();
          keys.onsuccess = () => { db.close(); resolve(keys.result.some((k) => String(k).startsWith("firebase:authUser:"))); };
          keys.onerror = () => { db.close(); resolve(true); };
        } catch { db.close(); resolve(true); }
      };
    });
  } catch { return false; }
}

// Calls whose rows name films. Their answer waits until those films are here (most are from the start; the rest
// come in small files, see films.js), so every screen can draw what it gets.
const NAMES_FILMS = ["getRankings", "getWatchlist", "getFeed", "getNotifications", "getRecsForMe", "getBacklog", "topFilms"];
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

/** `filmsReady`: demo mode builds its sample community from the film database, so it waits for it. */
export async function initApi({ filmsReady = Promise.resolve() } = {}) {
  const cfg = window.MOVI_CONFIG || {};
  const emulator = wantsEmulator("movi");
  if (!cfg.firebase && !emulator) {
    const [{ createDemoApi }] = await Promise.all([import("./demo.js"), filmsReady]);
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
    // Signed in after all (for example through another of the owner's apps): let the app catch up.
    if (prev && prev !== real && real.uid) document.dispatchEvent(new CustomEvent("movi:backend"));
    return real;
  })().catch((e) => { live = null; throw e; }));

  if (emulator || (await mayHaveSession())) return loadLive();
  api = createGuestApi(loadLive);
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
  getFollows: () => ({ following: [], followers: [] }), getFeed: () => [], getComments: () => [], unreadCount: () => 0,
  filmStats: () => new Map(), topFilms: () => [], matchTitles: () => null, userMeta: () => null, joinInfo: () => null,
};

/** Stands in for the Firebase backend until it is needed; then every call goes to the real one. */
function createGuestApi(loadLive) {
  const guest = {
    mode: "firebase",
    membersOnly: true,
    supportsGoogle: true,
    canChangePassword: false,
    matchError: null,
    onChange: null,
    uid: null,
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
      if (k in EMPTY) return async () => EMPTY[k]();
      return async (...a) => (await loadLive())[k](...a);
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}
