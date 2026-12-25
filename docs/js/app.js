import { $, esc, ICON, toast } from "./util.js";
import { loadStart, loadFilms, filmsLoaded, allFilmsHere, trimFilms, fetchAhead, film, isFilmId } from "./films.js";
import { initApi, api } from "./api/index.js";
import { S, rankedIds, removeBacklog, rememberReturn, loadSession, refreshSession, clearSession, signedIn, guestHas, addWatch, removeWatch, skipFilm, removeRanking, follow, unfollow, removeFollower, refreshUnread } from "./state.js";
import { flush, saveStatus, forgetOutbox, forgetGuest } from "./saves.js";
import { fillMissingPosters, refreshMarks, tabInside, titleYear, avatarHTML, closeModal, modalOpen, confirmDialog, spinnerHTML, emptyHTML, problemHTML, withTransition, thisDevice, onBackPress, goal } from "./ui.js";
import { openFilm, openWaiting, closeFilm, refreshFilm, refreshFilmPoster, recommendDialog, shareFilm, sheetFilmId } from "./film-sheet.js";
import { startRank, startQueue, cancelRank, flowActive, flowAction, flowKey, quickAdd, quickPick, requireMe, requireKeep, setFlowDoneHandler } from "./rank-flow.js";
import { keepOffline } from "./offline.js";
import { refreshStrip } from "./play-strip.js";
import { runMatch, addReviewed, clearReview } from "./views/torank.js";
import { renderFeed, feedMore, toggleLike, toggleComments, deleteComment, followBtnHTML } from "./views/feed.js";
import { renderDiscover, renderDiscoverFrame, renderSearch, fillSearch, searchAgain, moreResults, refreshQuick, shuffleQuick } from "./views/discover.js";
import { renderLists } from "./views/lists.js";
import { renderProfile, showFollows, shareProfile } from "./views/profile.js";
import { renderLeaderboard, renderNotifications, renderPeople, renderTogether } from "./views/social.js";
import { signInWithGoogle, shuffleOnboarding, renderWelcome, fillWelcomeStage, renderJoin, renderOnboarding, onboardingNext, onboardingDone, renderSettings, exportData, deleteAccount, forgotPassword, needsOnboarding } from "./views/account.js";

const view = () => $("#view");

// ---------------- Router ----------------
// Screens that most visits don't need are fetched when they are opened. A visitor who follows a link to one sees its
// frame first; the films it shows come in their own small files.
let halfLoaded = false;        // a screen's script couldn't be fetched. Safari asks for it again only after a reload.
const later = (load, name, nav, frame) => ({
  nav, light: () => true,
  render: async (v, a) => { const m = await load().catch(() => { halfLoaded = true; throw Object.assign(new Error("This page couldn't be loaded"), { code: "unavailable" }); }); return m[name](v, a); },
  early: (v) => { v.innerHTML = `<div class="play"><div class="play-head"><h1>${frame}</h1><p>&nbsp;</p></div>${spinnerHTML()}</div>`; load().then((m) => m.loadDaily?.()).catch(() => {}); },
  films: () => draw(current, true),
});
// `early`: how a signed-out visitor's screen is drawn before the first films are here; `films`: what is left to do once
// they are. `light`: the best-known films will do; the other screens wait until all of the core is here (films.js).
const ROUTES = {
  feed: { auth: true, nav: "feed", render: (v) => renderFeed(v) },
  discover: { nav: "discover", light: () => !rankedIds().length, render: (v) => renderDiscover(v), early: (v) => renderDiscoverFrame(v), films: () => draw(current, true) },
  search: { nav: "search", light: () => true, render: (v, a, p) => renderSearch(v, p), early: (v, a, p) => renderSearch(v, p), films: () => fillSearch() },
  lists: {
    keep: true, nav: "lists", render: (v, a) => renderLists(v, a[0] || (S.me || rankedIds().length || !S.watch.length ? "been" : "want")),
    early: (v) => { v.innerHTML = `<div class="list-head"><div><h1>My films</h1></div></div>${spinnerHTML()}`; }, films: () => draw(current, true),
  },
  leaderboard: { nav: "leaderboard", render: (v) => renderLeaderboard(v), early: (v) => renderLeaderboard(v) },
  notifications: { auth: true, nav: "notifications", render: (v) => renderNotifications(v) },
  people: { auth: true, nav: "feed", render: (v) => renderPeople(v) },
  together: { auth: true, nav: "discover", render: (v) => renderTogether(v) },
  settings: { auth: true, nav: "profile", render: (v) => renderSettings(v) },
  onboarding: { auth: true, nav: "", render: (v) => renderOnboarding(v) },
  daily: later(() => import("./views/daily.js"), "renderDaily", "discover", "Daily Five"),
  night: later(() => import("./views/night.js"), "renderNight", "discover", "Movie night"),
  top: later(() => import("./views/top.js"), "renderTop", "discover", "A friend's list"),
  card: { ...later(() => import("./views/top.js"), "renderCard", "lists", "Share your films"), light: () => false },
  keep: { ...later(() => import("./views/keep.js"), "renderKeep", "lists", "Keep your films"), keep: true },
  welcome: { guest: true, nav: "", light: () => true, render: (v) => renderWelcome(v), early: (v) => renderWelcome(v), films: () => fillWelcomeStage() },
  join: { nav: "", light: () => true, render: (v) => renderJoin(v) },
  trouble: { nav: "", light: () => true, render: (v) => { v.innerHTML = problemHTML({ code: "unavailable" }, { page: true, title: "Your account can't be reached right now", text: "Nothing is lost: your lists are in your account. You can search and browse films in the meantime.", extra: `<a class="btn" href="#/discover">Browse films</a>` }); } },
  u: { nav: "profile", render: (v, a) => renderProfile(v, decodeURIComponent(a[0] || ""), a[1]), early: (v, a) => renderProfile(v, decodeURIComponent(a[0] || ""), a[1]) },
};

function parse(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, "");
  const [path, qs = ""] = raw.split("?");
  const parts = path.split("/").filter(Boolean);
  return { name: parts[0] || "", args: parts.slice(1), params: new URLSearchParams(qs), raw };
}

let current = null;
// ---------------- The tab's title ----------------
// Says which page or film is open, for whoever has several tabs, looks through their history or keeps a bookmark. A
// screen reader is told of a new page too: nothing else says that it changed.
const SITE = document.title;
function pageTitle() {
  if (current.name === "welcome") return "";
  if (current.name === "search") {
    const p = parse(pageHash || "").params, what = [p.get("q"), p.get("genre"), p.get("decade") && `${p.get("decade")}s`].filter(Boolean).join(", ");
    return what ? `${what}: search` : "Search";
  }
  const own = { discover: "Discover", night: "Movie night", daily: "Daily Five" }[current.name];      // (their headings change as one goes)
  if (own) return own;
  const h = view().querySelector("h1")?.cloneNode(true);
  h?.querySelectorAll(".tag").forEach((x) => x.remove());
  return h?.textContent.trim() || "";
}
function nameTab({ say = false } = {}) {
  if (!current && sheetFilmId() == null) return;
  const id = sheetFilmId(), page = id == null || film(id).missing;
  const what = page ? pageTitle() : titleYear(film(id));
  const title = what ? `${what} · Movi` : SITE;
  if (document.title === title) return;
  document.title = title;
  if (say && page) $("#said").textContent = what || "Movi";
}

// The address of the page that is drawn. An open film has an address of its own on top of it.
let pageHash = null;
// The search screen keeps its address in step with what is searched for (views/discover.js).
document.addEventListener("movi:address", (e) => {
  if (current?.name !== "search" || !/^#\/?search/.test(location.hash)) return;
  if (location.hash !== e.detail) try { history.replaceState(history.state, "", e.detail); } catch { return; }      // (browsers allow only so many a minute)
  pageHash = e.detail;
  if (early) early.raw = parse().raw;
  nameTab();
});
const filmIn = (hash) => { const m = /^#\/film\/(\d+)/.exec(hash); return m ? Number(m[1]) : null; };
async function route({ back = false } = {}) {
  const id = filmIn(location.hash);
  if (id == null || (S.join && !S.me)) return drawPage(location.hash, back);
  // A film opens on top of a page: the one that is there, or the one that lay under it when they go back to it.
  if (!current || current.name === "join") drawUnder(pageHash || (signedIn() ? "#/feed" : "#/discover"));
  if (!isFilmId(id) || filmIn(location.hash) !== id) return;
  const opened = openFilm(id).finally(nameTab);
  nameTab();
  // (A computer shows the page around the film.)
  if (waiting && matchMedia("(min-width: 861px)").matches) opened.then(uncover);
}
// Whoever follows a link to a film came for the film: what lies under it is drawn when they close it.
let waiting = false;
function drawUnder(hash) {
  const { name, args, params } = parse(hash);
  waiting = true;
  pageHash = hash;
  current = drawn = { name: ROUTES[name] ? name : "discover", args, params };
  document.body.dataset.route = current.name;
  renderShell(ROUTES[current.name].nav);
  if (current.name === "discover") { if (!early) renderDiscoverFrame(view()); } else view().innerHTML = spinnerHTML();
}
function uncover() {
  if (!waiting) return;
  waiting = false;
  drawPage(pageHash);
}
async function drawPage(hash, back = false) {
  let { name, args, params } = parse(hash);
  // Signed in but not a Movi member yet: the join screen, whatever the address.
  if (S.join && !S.me) {
    current = { name: "join", args: [], params };
    return draw(current);
  }
  if (["join", "trouble"].includes(name) || !ROUTES[name]) name = signedIn() || S.trouble ? "feed" : guestHas() ? "discover" : "welcome";
  const r = ROUTES[name];
  // A link that needs an account (a shared profile, an invite) is remembered, so signing in lands on it.
  if (!signedIn() && api.membersOnly && name === "u" && args[0]) rememberReturn(hash);
  if (S.trouble && (r.auth || r.guest || r.keep || name === "u")) { name = "trouble"; args = []; }
  else {
    // Another page instead: it takes this one's place in the history, so that Back doesn't lead here again.
    const instead = (to) => { history.replaceState({ n: at }, "", to); return drawPage(to); };
    if (r.auth && !signedIn()) return instead("#/welcome");
    if (r.guest && signedIn()) return instead("#/feed");
    if (name === "u" && !args[0] && signedIn()) args = [S.me.username];
    if (name === "u" && !args[0]) return instead("#/welcome");
  }
  const kept = back && takeKept(name);
  current = { name, args, params };
  pageHash = hash;
  if (kept) return showKept(kept);
  const y = (back && visited.get(at)?.y) || 0;
  await draw(current, false, y);
  if (y) scrollTo(0, y);
}

// Switching tabs within one screen (My lists tabs, a profile's tabs) swaps content in place.
let drawn = null;
const isTabSwitch = (a, b) => a && a.name === b.name && ["lists", "u"].includes(b.name) && (b.name !== "u" || a.args[0] === b.args[0]);

async function draw(c, keepScroll = false, backTo = 0) {
  const r = ROUTES[c.name];
  const y = scrollY;
  const tabSwitch = !keepScroll && isTabSwitch(drawn, c);
  goal.y = keepScroll ? y : backTo;
  drawn = c;
  document.body.dataset.route = c.name;
  renderShell(r.nav);
  const v = view();
  const render = async () => {
    try {
      if (!allFilmsHere() && !r.light?.()) await loadFilms();
      if (drawn !== c) return;
      await r.render(v, c.args, c.params);
    } catch (e) {
      if (e.code !== "unavailable") console.error(e);
      if (drawn === c) v.innerHTML = problemHTML(e, { page: true });
    }
    if (drawn === c) nameTab({ say: !keepScroll && booted });
  };
  if (tabSwitch) return withTransition(render);
  if (!keepScroll) v.innerHTML = spinnerHTML();
  await render();
  if (keepScroll) scrollTo(0, y);
  else {
    // A short fade-up when switching screens; soft refreshes keep content still.
    v.classList.remove("enter");
    void v.offsetWidth;
    v.classList.add("enter");
  }
}

const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const rerender = () => current && draw(current, true);

// ---------------- Going back ----------------
// Every address visited gets a number, so that it is known whether someone goes back to a page or opens a new one, and
// whether "back" stays in Movi. A page they go back to is where they left it: the rows of Discover (which are different
// on each visit), the results of a search and the posts of the feed are kept, up to three pages, and so is the place
// they had scrolled to.
history.scrollRestoration = "manual";
let at = history.state?.n ?? 1;
if (!history.state?.n) history.replaceState({ ...history.state, n: at }, "");
const visited = new Map();     // number -> {hash, y}: the page's address, and how far down they were
const KEEP = ["discover", "search", "feed"];
let keptPages = [];            // {name, n, me, drawn, nodes}
// Films that are on the screen, on a page to go back to, or somebody's own.
const filmsInUse = () => new Set([
  ...rankedIds(), ...S.watch.map((w) => w.film_id), ...S.backlog.map((b) => b.film_id),
  ...[document, ...keptPages.flatMap((k) => k.nodes).filter((x) => x.querySelectorAll)].flatMap((x) => [...x.querySelectorAll("[data-film]")].map((e) => Number(e.dataset.film))),
]);
function leavePage() {
  trimFilms(filmsInUse);
  visited.set(at, { hash: pageHash, y: scrollY });
  if (waiting) { waiting = false; return; }
  if (!drawn || !KEEP.includes(drawn.name)) return;
  keptPages = [...keptPages.filter((k) => k.name !== drawn.name), { name: drawn.name, n: at, me: S.me?.id, drawn, nodes: [...view().childNodes] }].slice(-3);
}
const takeKept = (name) => keptPages.find((k) => k.name === name && k.n === at && k.me === S.me?.id);
function showKept(k) {
  keptPages = keptPages.filter((x) => x !== k);
  drawn = current = k.drawn;
  document.body.dataset.route = k.name;
  renderShell(ROUTES[k.name].nav);
  view().classList.remove("enter");
  view().replaceChildren(...k.nodes);
  nameTab({ say: true });
  softRefresh();
  scrollTo(0, visited.get(at)?.y || 0);
}

// Navigation before startup finishes is picked up by boot()'s own route() call, once the session is known.
let booted = false;
// A film closed with its button: the address steps back to the page under it. When that page was itself opened by a link
// to a film, its address becomes the page's.
let closingAll = false, meanwhile = null;       // meanwhile: where someone went before that step back had happened
window.addEventListener("popstate", () => {
  if (!closingAll) return;
  if (!history.state) { meanwhile = location.hash; return; }
  const to = meanwhile;
  closingAll = false;
  meanwhile = null;
  if (filmIn(location.hash) != null) history.replaceState({ n: at }, "", pageHash || "#/");
  if (to) location.hash = to;
});
window.addEventListener("hashchange", () => {
  if (!booted) {
    if (early && !api.uid) drawEarly();     // to another screen before the films arrived
    return;
  }
  const film = filmIn(location.hash);
  if (flowActive()) cancelRank();
  closeModal();
  const n = history.state?.n;
  if (n === at) {
    // Still on the same page: another film on top of it, or back to the page itself, which is exactly as it was.
    if (film != null) return void route();
    if (sheetFilmId() != null) closeFilm();
    if (location.hash === pageHash) { nameTab(); return uncover(); }
  }
  if (sheetFilmId() != null) closeFilm();
  leavePage();
  if (n != null) {
    at = n;
    if (film != null) { current = null; pageHash = visited.get(n)?.hash || null; }
  } else {
    at++;
    for (const k of visited.keys()) if (k >= at) visited.delete(k);
    keptPages = keptPages.filter((k) => k.n < at);
    history.replaceState({ n: at }, "");
  }
  scrollTo(0, 0);
  route({ back: n != null }).catch(console.error);
});

/** Opens a film with an address of its own, so that it can be shared, and the phone's Back button closes it. */
function showFilm(id) {
  if (!isFilmId(id)) return;
  if (sheetFilmId() !== id) history.pushState({ n: at, film: id, depth: (history.state?.depth || 0) + 1 }, "", `#/film/${id}`);
  openFilm(id).finally(nameTab);
  nameTab();
}
function closeFilmView() {
  closeFilm();
  nameTab();
  uncover();
  const depth = history.state?.depth;
  if (depth) { closingAll = true; history.go(-depth); }
  else if (filmIn(location.hash) != null) history.replaceState({ n: at }, "", pageHash || "#/");
}
// Android's Back button also closes a ranking or a dialog (iPhones have no such button).
onBackPress(() => { if (modalOpen()) closeModal(); else if (flowActive()) flowKey(new KeyboardEvent("keydown", { key: "Escape" })); });

// ---------------- Shell ----------------
// Main tabs have their own button in the tab bar; every other page gets a back arrow on phones,
// which matters most for the home-screen app, where there is no browser back button.
function isSubPage() {
  if (!current) return false;
  if (["feed", "discover", "lists", "welcome", "onboarding", "trouble"].includes(current.name)) return false;
  if (current.name === "u" && S.me && current.args[0] === S.me.username) return false;
  return true;
}
function goBack() {
  if (at > 1) history.back();
  else location.hash = S.me ? "#/feed" : "#/discover";
}

function renderShell(active) {
  const me = S.me;
  const back = $("#backbtn");
  if (back) back.hidden = !isSubPage() || !!S.join;
  if (S.join && !me) {
    // Nothing but the join screen until they decide.
    $("#topnav").innerHTML = $("#topright").innerHTML = $("#tabbar").innerHTML = "";
    document.body.classList.add("guest");
    return;
  }
  const tab = (key, href, icon, label) => `<a href="${href}" class="${active === key ? "active" : ""}" data-nav="${key}" ${active === key ? 'aria-current="page"' : ""}>${icon}<span>${label}</span></a>`;
  const bell = `<a class="iconbtn bell ${active === "notifications" ? "active" : ""}" href="#/notifications" aria-label="Notifications">${ICON.bell}${S.unread ? `<b>${S.unread > 9 ? "9+" : S.unread}</b>` : ""}</a>`;
  // Pages outside the app that anyone can read, for a visitor who has nothing of their own here yet.
  const pages = `<a href="lists/">${ICON.list}<span>Movie lists</span></a><a href="guides/">${ICON.book}<span>Guides</span></a>`;
  // What a visitor ranked or saved in this browser, once there is something.
  const own = !me && guestHas() ? tab("lists", "#/lists", ICON.bookmark, "My films") : "";
  $("#topnav").innerHTML = me
    ? `${tab("feed", "#/feed", ICON.home, "Feed")}${tab("discover", "#/discover", ICON.compass, "Discover")}${tab("lists", "#/lists", ICON.list, "My lists")}${tab("leaderboard", "#/leaderboard", ICON.trophy, "Leaderboard")}`
    : `${tab("discover", "#/discover", ICON.compass, "Discover")}${tab("search", "#/search", ICON.search, "Search")}${own}${pages}`;
  $("#topright").innerHTML = me
    ? `<a class="iconbtn ${active === "search" ? "active" : ""}" href="#/search" aria-label="Search">${ICON.search}</a>
       <a class="iconbtn mobile-only ${active === "leaderboard" ? "active" : ""}" href="#/leaderboard" aria-label="Leaderboard">${ICON.trophy}</a>
       ${bell}
       <button class="btn sm primary desktop-only" data-act="quick-add">${ICON.plus} Rank</button>
       <a class="me-link desktop-only ${active === "profile" ? "active" : ""}" href="#/u/${encodeURIComponent(me.username)}" aria-label="Your profile">${avatarHTML(me, 34)}</a>`
    : S.trouble ? "" : `<a class="btn sm primary" href="#/welcome">Sign in</a>`;
  $("#tabbar").innerHTML = me
    ? `${tab("feed", "#/feed", ICON.home, "Feed")}${tab("discover", "#/discover", ICON.compass, "Discover")}
       <button class="tab-add" data-act="quick-add" aria-label="Rank a film">${ICON.plus}</button>
       ${tab("lists", "#/lists", ICON.list, "Lists")}${tab("profile", `#/u/${encodeURIComponent(me.username)}`, ICON.user, "Profile")}`
    : `${tab("discover", "#/discover", ICON.compass, "Discover")}${tab("search", "#/search", ICON.search, "Search")}${own}${pages}`;
  document.body.classList.toggle("guest", !me);
  drawSync();
}

// A line under the top bar, only while something is wrong: what isn't in the account yet, and that it is safe.
let newVersion = false;
function drawSync() {
  const el = $("#sync");
  const { waiting, failing, why } = saveStatus();
  const n = `${waiting} change${waiting === 1 ? "" : "s"}`;
  const off = navigator.onLine === false;
  const text = why === "storage" ? `This browser has no room left, so ${n} ${waiting === 1 ? "is" : "are"} only on this page. Keep it open until ${waiting === 1 ? "it's" : "they're"} saved.`
    : why === "refused" ? `${n} couldn't be saved to your account yet. ${waiting === 1 ? "It's" : "They're"} kept on this ${thisDevice()}.`
    : failing ? `${off ? "You're offline." : "Movi's database can't be reached."} ${n} kept on this ${thisDevice()} and sent as soon as that works again.`
    : S.stale ? `${off ? "You're offline." : "Your account can't be reached right now."} These are your lists as this ${thisDevice()} last saw them.`
    : S.trouble && current?.name !== "trouble" ? "Your account can't be reached right now."
    : newVersion ? "Movi has been updated." : "";
  if (el.hidden !== !text || el.dataset.text !== text) {
    el.hidden = !text;
    el.dataset.text = text;
    el.innerHTML = !text ? "" : `<span>${esc(text)}</span>${text === "Movi has been updated." ? `<button class="btn sm" data-act="reload">Refresh</button>` : `<button class="btn sm" data-act="retry">Try now</button>`}`;
  }
}
document.addEventListener("movi:saves", drawSync);
addEventListener("offline", drawSync);
addEventListener("online", drawSync);
document.addEventListener("movi:posters", () => { fillMissingPosters(); refreshFilmPoster(); });
// Films that couldn't be loaded before have arrived (the connection is back): show them properly.
document.addEventListener("movi:films", () => {
  if (!booted || !current || flowActive()) return;
  if (["feed", "lists", "u", "notifications"].includes(current.name)) rerender();
  if (sheetFilmId() != null && $("#sheet .empty")) openFilm(sheetFilmId());
});
document.addEventListener("movi:unread", () => current && renderShell(ROUTES[current.name]?.nav));
document.addEventListener("movi:auth", () => current && renderShell(ROUTES[current.name]?.nav));
document.addEventListener("movi:signedout", () => { clearSession({ gone: true }); keptPages = []; go("#/welcome"); });
document.addEventListener("movi:reroute", () => { if (booted) route(); });
// The real backend took over from its stand-in, and it knows someone else (or no one) as signed in.
document.addEventListener("movi:backend", async () => {
  if (!booted || (S.me && S.me.id === api.uid)) return;
  const was = S.me;
  if (was) clearSession({ gone: true });
  await loadSession();
  if (was && !S.me) toast("You've been signed out. Sign in again to see your lists.");
  if (was || S.me || S.join || current?.name === "trouble") route(); else renderShell(ROUTES[current?.name]?.nav);
});
// The account's own version of the lists arrived, or another device or tab added something.
document.addEventListener("movi:session", (e) => {
  if (!booted || !current) return;
  if (e.detail?.left || current.name === "trouble") return void route();
  renderShell(ROUTES[current.name]?.nav);
  if (!flowActive() && !view().contains(document.activeElement?.closest("input,textarea,select"))) softRefresh();
});

// ---------------- Refresh after changes ----------------
// Removed items shrink away while their neighbors slide into the gap.
const removeItem = (el) => el && withTransition(() => el.remove(), { cards: true });

function softRefresh() {
  const n = current?.name;
  if (!S.me) renderShell(ROUTES[n]?.nav);      // "My films" appears with a visitor's first save
  if (n === "discover") {
    refreshStrip();
    refreshQuick();
    const gone = new Set([...rankedIds(), ...S.skip]);
    refreshMarks(view());
    document.querySelectorAll("#view .rail .card .hit").forEach((b) => { if (gone.has(Number(b.dataset.film))) b.closest(".card").remove(); });
  } else if (n === "search") refreshMarks(view());
  else if (["lists", "onboarding", "together", "top", "card"].includes(n) || (n === "u" && current.args[0] === S.me?.username)) rerender();
  refreshFilm();
}
setFlowDoneHandler(() => {
  softRefresh();
  if (current?.name === "feed") rerender();
});

function swapFollowButtons(uid) {
  document.querySelectorAll(`[data-uid="${CSS.escape(uid)}"][data-act="follow"], [data-uid="${CSS.escape(uid)}"][data-act="unfollow"]`).forEach((b) => {
    const p = { id: uid };
    const size = b.classList.contains("sm") ? "sm" : "";
    b.outerHTML = followBtnHTML(p, size);
  });
}

// ---------------- Actions ----------------
// Nothing may be awaited on the way to case "google": browsers only open Google's sign-in
// window when it is requested directly by the click.
async function act(name, el) {
  // Film ids are numbers; ids of posts, comments and recs are text and are read where they're used.
  const id = el.dataset.id != null ? Number(el.dataset.id) : null;
  const uid = el.dataset.uid;
  switch (name) {
    case "rank": if (requireKeep()) startRank(id); return;
    case "quick-add": if (requireKeep()) quickAdd(); return;
    case "qa-pick": return quickPick(id);
    case "watch":
    case "watch-from":
      if (!requireKeep()) return;
      addWatch(id, el.dataset.from || null);
      toast(S.me ? "Saved to watchlist" : `Saved on this ${thisDevice()}. It's under My films.`);
      document.querySelectorAll(`.pbtn[data-id="${id}"][data-act="watch"]`).forEach((b) => { b.dataset.act = "unwatch"; b.classList.add("on"); b.querySelector("span").textContent = "Saved"; });
      return softRefresh();
    case "unwatch":
      removeWatch(id);
      toast("Removed from watchlist");
      document.querySelectorAll(`.pbtn[data-id="${id}"][data-act="unwatch"]`).forEach((b) => { b.dataset.act = "watch"; b.classList.remove("on"); b.querySelector("span").textContent = "Save"; });
      return softRefresh();
    case "skip": skipFilm(id); return softRefresh();
    case "remove": {
      const ok = await confirmDialog({ title: `Remove ${film(id).title}?`, text: "It leaves your list and the films below it move up.", ok: "Remove", danger: true });
      if (!ok) return;
      removeRanking(id);
      toast("Removed from your list");
      return softRefresh();
    }
    case "close-film": return closeFilmView();
    case "modal-close": return closeModal();
    // To the sign-in page, and back to this film afterwards.
    case "join-from": closeFilm(); rememberReturn(`#/film/${id}`); location.hash = "#/welcome"; return;
    case "retry": return tryAgain();
    case "reload": return location.reload();
    case "recommend": if (requireMe()) recommendDialog(id); return;
    case "share-film": return shareFilm(id);
    case "share-profile": return shareProfile(el.dataset.username);
    case "like": if (requireMe()) toggleLike(el); return;
    case "comments": return toggleComments(el);
    case "del-comment": return deleteComment(el);
    case "delete-post": {
      if (!(await confirmDialog({ title: "Delete this post?", text: "Its likes and comments go too. Your ranking stays.", ok: "Delete", danger: true }))) return;
      await api.deleteActivity(el.dataset.id);
      removeItem(el.closest(".post"));
      return;
    }
    case "skip-main": return $("#view").focus();
    case "back": return goBack();
    case "shuffle-quick": return shuffleQuick();
    case "bulk-match": {
      el.disabled = true;
      try { await runMatch(); } finally { el.disabled = false; }
      return;
    }
    case "bulk-add": await addReviewed(); return rerender();
    case "bulk-clear": clearReview(); return rerender();
    case "unbacklog":
      removeBacklog(id);
      toast("Removed from To rank");
      await removeItem(el.closest(".card"));
      return rerender();
    case "rank-queue": if (requireKeep()) startQueue(S.backlog.map((b) => b.film_id)); return;
    case "feed-more": return feedMore();
    case "more": return moreResults();
    case "follow": {
      if (!requireMe()) return;
      el.disabled = true;
      try {
        await follow(uid);
        toast("Following");
      } catch (e) { toast(e.message); }
      swapFollowButtons(uid);
      if (current?.name === "u") rerender();
      return;
    }
    case "unfollow": {
      if (S.following.has(uid) && !(await confirmDialog({ title: "Unfollow?", text: "Their activity leaves your feed and rec scores.", ok: "Unfollow" }))) return;
      try { await unfollow(uid); } catch (e) { toast(e.message); }
      swapFollowButtons(uid);
      if (current?.name === "u") rerender();
      return;
    }
    case "remove-follower":
      await removeFollower(uid);
      removeItem(el.closest(".urow"));
      toast("Follower removed");
      return;
    case "show-follows": return showFollows(uid, el.dataset.kind);
    case "dismiss-rec":
      await api.deleteRec(el.dataset.id);
      removeItem(el.closest(".rec"));
      return;
    case "ob-shuffle": return shuffleOnboarding();
    case "ob-next": return onboardingNext();
    case "ob-done": return onboardingDone();
    case "export": return exportData();
    case "forgot": return forgotPassword();
    case "google": return signInWithGoogle(el);
    case "sign-out": {
      if (saveStatus().waiting) {
        toast("Saving your last changes…");
        await Promise.race([flush(), new Promise((r) => setTimeout(r, 6000))]);
      }
      const { waiting } = saveStatus();
      if (waiting && !(await confirmDialog({ title: "Sign out now?", text: `${waiting} change${waiting === 1 ? " hasn't" : "s haven't"} reached your account yet. ${waiting === 1 ? "It stays" : "They stay"} on this ${thisDevice()} and ${waiting === 1 ? "is" : "are"} sent the next time you sign in here.`, ok: "Sign out" }))) return;
      await api.signOut();
      clearSession({ gone: true });
      keptPages = [];
      clearReview();
      toast("Signed out");
      return go("#/welcome");
    }
    case "delete-account": return deleteAccount();
    case "reset-demo":
      if (!(await confirmDialog({ title: "Reset demo data?", text: "Deletes every demo account and ranking in this browser.", ok: "Reset", danger: true }))) return;
      if (S.me) forgetOutbox(S.me.id);
      clearSession({ gone: true });
      forgetGuest();
      api.resetDemo();
      location.hash = "#/welcome";
      location.reload();
      return;
    default:
      return flowAction(name, el);
  }
}

/** "Try again", wherever it stands: sends what waits, reads the account again and redraws the page. */
async function tryAgain() {
  const loaded = await (booted && !allFilmsHere() ? loadFilms() : loadStart()).then(() => true, () => false);
  if (!loaded) return toast(navigator.onLine === false ? "Still no connection" : "Still can't be loaded. Try again in a minute.");
  if (!booted || halfLoaded) return location.reload();
  if (S.trouble && !api.uid) await api.retry?.().catch(() => {});
  if (S.me || api.uid) await Promise.all([flush(), refreshSession()]);
  if (S.stale || S.trouble || saveStatus().failing) toast(navigator.onLine === false ? "Still no connection" : "Still can't be reached. Movi keeps trying.");
  if (["trouble", "feed", "leaderboard", "notifications", "people", "together", "u"].includes(current?.name) || $("#view .empty")) route();
}

document.addEventListener("click", (e) => {
  // With Cmd, Ctrl or Shift held the browser opens a link in a tab or window of its own.
  if ((e.metaKey || e.ctrlKey || e.shiftKey) && e.target.closest("a[href]")) return;
  const a = e.target.closest("[data-act]");
  if (a && !a.disabled) {
    e.preventDefault();
    if (a.dataset.act === "modal-close-nav") { closeModal(); closeFilmView(); location.hash = a.getAttribute("href"); return; }
    act(a.dataset.act, a).catch((err) => toast(err.message));
    return;
  }
  const f = e.target.closest("[data-film]");
  if (f) {
    e.preventDefault();
    closeModal();
    showFilm(Number(f.dataset.film));
    return;
  }
  // "Search" on the search page itself: back up to the field, with the search as it is.
  if (current?.name === "search" && e.target.closest('a[href="#/search"]')) { e.preventDefault(); scrollTo(0, 0); searchAgain(); return; }
  const q = e.target.closest('a[href="#quick"]');
  if (q) { e.preventDefault(); $("#quick")?.scrollIntoView({ behavior: "smooth" }); }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Tab") return tabInside(e);
  if (flowKey(e)) return;
  if (e.key !== "Escape") return;
  if (modalOpen()) closeModal();
  else if (sheetFilmId() != null) closeFilmView();
});

// ---------------- Boot ----------------
// The film database is large, so it downloads while the backend starts, and a signed-out visitor sees their screen
// before it has arrived: complete where it needs no films, otherwise with plain cards in their place.
let early = null;      // {name, raw}: the screen drawn that way, and the address it was drawn for
async function drawEarly() {
  const { name: asked, args: given, params, raw } = parse();
  let name = asked === "film" ? "discover" : asked;
  const args = asked === "film" ? [] : given;      // (a film's number is no part of the Discover behind it)
  if (!ROUTES[name] || !ROUTES[name].early || (name === "u" && !args[0])) name = guestHas() ? "discover" : "welcome";
  closeFilm();
  if (name === "u") rememberReturn(location.hash);
  early = { name, raw };
  current = drawn = { name, args, params };
  pageHash = asked === "film" ? "#/discover" : location.hash;
  document.body.dataset.route = name;
  renderShell(ROUTES[name].nav);
  if (asked === "film") openWaiting();
  await ROUTES[name].early(view(), args, params);
  nameTab();
}
const filmsFailed = () => {
  view().innerHTML = problemHTML({ code: "unavailable" }, { page: true, title: navigator.onLine === false ? "You're offline" : "The films couldn't be loaded", text: "Check your connection and try again. Everything you ranked and saved is safe." });
};
async function boot() {
  const start = loadStart();
  start.catch(() => {});
  if (filmIn(location.hash) != null) fetchAhead(filmIn(location.hash));
  try {
    await initApi({ films: loadFilms });
  } catch (e) {
    console.error(e);
    return filmsFailed();
  }
  api.onChange = () => refreshUnread();
  // Someone's own data is fetched while the films are on their way, and their pages need all of the core.
  const session = loadSession();
  if (api.uid || guestHas()) loadFilms().catch(() => {});
  if (!api.uid && !S.trouble && !filmsLoaded()) drawEarly().catch(console.error);
  try {
    await start;
  } catch {
    return filmsFailed();
  }
  await session;
  // New members land on onboarding from the home page only; a link to a specific page is respected.
  const atHome = ["", "#", "#/", "#/feed"].includes(location.hash);
  const isNew = () => S.me && !S.stale && needsOnboarding() && S.me.ranked_count === 0 && !S.backlog.length;
  // (This browser's copy may be from before they ranked films on another device, so the account itself is asked.)
  if (atHome && isNew() && (await Promise.race([refreshSession(), new Promise((r) => setTimeout(r, 4000))])) && isNew()) history.replaceState({ n: at }, "", "#/onboarding");
  booted = true;
  // Still on the screen drawn early, still signed out: finish it, and leave the rest (and anything typed) as it is.
  if (early && early.raw === parse().raw && !signedIn() && !S.join && !(S.trouble && ROUTES[early.name].keep)) {
    pageHash = parse().name === "film" ? "#/discover" : location.hash;
    renderShell(ROUTES[early.name].nav);
    if (filmIn(location.hash) != null) { current = null; await route(); } else await ROUTES[early.name].films?.();
  } else await route();
  const coarse = matchMedia("(pointer: coarse)").matches;
  if (!coarse) import("./mouse.js").catch(() => {});
  // The rest of the core comes once the first screen stands, or with the first touch: searching needs it.
  const rest = () => {
    clearTimeout(soon);
    removeEventListener("pointerdown", rest, true);
    loadFilms().catch(() => {});
    if (coarse) import("./swipe-close.js").then((m) => m.watchSwipes({ closeFilm: closeFilmView })).catch(() => {});
  };
  const soon = setTimeout(rest, 3000);
  addEventListener("pointerdown", rest, true);
  keepOffline(() => { newVersion = true; drawSync(); });
  setInterval(() => { if (document.visibilityState === "visible") refreshUnread(); }, 180000);
}
boot();
