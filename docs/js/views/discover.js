import { $, esc, ICON, debounce } from "../util.js";
import { film, ensureFilms, filmCount, coreCount, filmsLoaded, genres, searchFilms, topByGenre } from "../films.js";
import { searchAll } from "../tail.js";
import { api } from "../api/index.js";
import { S, rankedIds, rankedCount, avgScore, loadFriendRows, myRows, guestHas } from "../state.js";
import { cardHTML, railHTML, sectionHTML, emptyHTML, problemHTML, userRowHTML, spinnerHTML, withTransition, thisDevice } from "../ui.js";
import { recommendFor, similarFilms } from "../film-sheet.js";
import { beginPage, sample, byPopularity } from "../variety.js";
import { genreAffinity } from "../model.js";
import { followBtnHTML } from "./feed.js";
import { playStripHTML } from "../play-strip.js";

const GENRE_RAILS = [
  ["Science Fiction", "Sci-fi"], ["Animated", "Animation"], ["Horror", "Horror"], ["Comedy", "Comedies"],
  ["Crime", "Crime"], ["Romance", "Romance"], ["Superhero", "Superheroes"], ["Western", "Westerns"],
  ["Thriller", "Thrillers"], ["Drama", "Dramas"], ["Action", "Action"], ["Adventure", "Adventures"], ["Fantasy", "Fantasy"],
  ["Mystery", "Mysteries"], ["Musical", "Musicals"], ["War", "War films"], ["Noir", "Film noir"], ["Biography", "True stories"],
  ["Family", "Family"], ["Sports", "Sports films"],
];
const RAILS_PER_VISIT = 6;

// A different set of genre rows each visit, leaning toward genres the user scores highly.
function pickGenreRails() {
  const aff = rankedCount() ? genreAffinity(myRows(), genres().length) : [];
  const weighted = GENRE_RAILS.map((r) => [Math.exp(Math.max(-2, Math.min(3, (aff[genres().indexOf(r[0])] || 0) / 2))) * (0.5 + Math.random()), r]);
  return weighted.sort((a, b) => b[0] - a[0]).slice(0, RAILS_PER_VISIT).map((x) => x[1]);
}

const SEARCH_LINK = `<a class="searchbar fake" href="#/search">${ICON.search}<span>Search films or people</span><kbd class="with-keys" aria-hidden="true">/</kbd></a>`;
const guestHero = () => `<div class="hero"><h1>Stop rating movies.<br>Start <em>ranking</em> them.</h1>
        <p><span class="long-text">Pick the film you liked more and Movi builds your 0–10 scores. Compare with friends and find what to watch next.</span><span class="short-text">You pick, Movi works out the scores.</span></p>
        <div class="row"><a class="btn primary" href="#/welcome">Create account</a><a class="btn not-phone" href="#/search">Browse ${filmCount().toLocaleString()} films</a><a class="btn ghost not-phone" href="lists/">Movie lists</a></div></div>`;

/** What a visitor sees until the films are here: the same page, with plain cards where the films will be. */
export function renderDiscoverFrame(view) {
  const card = `<div class="card"><div class="poster"></div><div class="meta"><div class="t">&nbsp;<br>&nbsp;</div><div class="y">&nbsp;</div></div></div>`;
  const row = `<div class="frame" aria-hidden="true">${sectionHTML("&nbsp;", "", `<div class="rail">${card.repeat(10)}</div>`)}</div>`;
  view.innerHTML = `${guestHero()}${SEARCH_LINK}${playStripHTML()}<p class="sr-only" role="status">Loading films…</p>${row.repeat(3)}`;
}

export async function renderDiscover(view) {
  const me = S.me;
  const n = rankedCount();
  const own = !!me || guestHas() > 0;
  const hero = !own
    ? guestHero()
    : !me
      ? `<div class="hero compact visitor"><div><h1>Discover</h1><p>${[n && `${n} ranked`, S.watch.length && `${S.watch.length} saved`, S.backlog.length && `${S.backlog.length} to rank`].filter(Boolean).join(" · ")} on this ${thisDevice()}</p></div>
          <div class="row"><a class="btn not-phone" href="#/lists">${ICON.bookmark} My films</a><a class="btn primary" href="#/welcome">Create account</a></div></div>`
    : n === 0
      ? `<div class="hero"><h1>Let's build your list, <em>${esc(me.display_name || me.username)}</em>.</h1>
          <p>Start with films you know well. Each takes a few seconds.</p>
          <div class="row"><button class="btn primary" data-act="quick-add">${ICON.plus} Rank a film</button><a class="btn" href="#/lists/torank">${ICON.list} Add a list</a></div></div>`
      : `<div class="hero compact"><div><h1>Discover</h1><p>${rankedCount()} ranked · ${avgScore().toFixed(1)} average</p></div>
          <div class="row"><button class="btn primary desktop-only" data-act="quick-add">${ICON.plus} Rank a film</button>${S.backlog.length ? `<a class="btn" href="#/lists/torank">${ICON.list} ${S.backlog.length} to rank</a>` : `<a class="btn" href="#/lists/torank">${ICON.list} Add a list</a>`}<a class="btn" href="#/together">${ICON.users} Watch together</a></div></div>`;

  beginPage();
  pickQuick();
  const favorites = S.lists.loved.slice(0, 6);
  const topLoved = favorites.length ? film(favorites[Math.floor(Math.random() * favorites.length)]) : null;
  const exclude = notNewIds();
  view.innerHTML = `${hero}
    ${SEARCH_LINK}
    ${playStripHTML()}
    <section class="section quick" id="quick"></section>
    ${n >= 3 ? sectionHTML("Recommended for you", "Based on what you ranked highest", railHTML(recommendFor(18))) : ""}
    <div id="friends-trending"></div>
    <div id="top-movi"></div>
    ${topLoved ? sectionHTML(`Because you loved ${esc(topLoved.title)}`, "", railHTML(similarFilms(topLoved, 16, { vary: true }))) : ""}
    ${pickGenreRails().map(([g, t]) => sectionHTML(t, "", railHTML(sample(byPopularity(topByGenre(g, 160, exclude), 1.3), 20)), `<a class="link" href="#/search?genre=${encodeURIComponent(g)}">See all</a>`)).join("")}`;
  drawQuick();
  loadTrending();
}

// Films the user has ranked or said they're not interested in never appear as suggestions.
const notNewIds = () => new Set([...rankedIds(), ...S.skip]);

let quickIds = [];
const QUICK_COUNT = 12;
const quickTaken = () => new Set([...rankedIds(), ...S.watch.map((w) => w.film_id), ...S.skip]);
const quickPool = (taken) => byPopularity(searchFilms({}).filter((f) => !taken.has(f.id)).slice(0, 450));

function pickQuick() {
  quickIds = sample(quickPool(quickTaken()), QUICK_COUNT).map((f) => f.id);
}

function drawQuick() {
  const el = $("#quick");
  if (!el) return;
  const acts = (f) => ({ acts: `<div class="acts"><button data-act="rank" data-id="${f.id}">Rank</button><button data-act="watch" data-id="${f.id}">Save</button><button data-act="skip" data-id="${f.id}" title="Not interested">Skip</button></div>` });
  el.innerHTML = `<div class="section-head"><div><h2>Seen any of these?</h2><p>Rank what you've seen, save <span class="long-text">what you haven't</span><span class="short-text">the rest</span>.</p></div>
      <button class="btn sm ghost" data-act="shuffle-quick">${ICON.repeat} Shuffle</button></div>
    <div class="grid">${quickIds.map((id) => cardHTML(film(id), acts(film(id)))).join("")}</div>`;
}

export function shuffleQuick() {
  pickQuick();
  drawQuick();
}

// After Save / Skip / ranking: swap out only the cards that no longer belong, keeping the rest in place.
export function refreshQuick() {
  const taken = quickTaken();
  const keep = new Set(quickIds.filter((id) => !taken.has(id)));
  const fresh = sample(quickPool(new Set([...taken, ...keep])), QUICK_COUNT - keep.size).map((f) => f.id);
  quickIds = quickIds.map((id) => (keep.has(id) ? id : fresh.shift())).filter((id) => id != null);
  drawQuick();
}

async function loadTrending() {
  const [top, friendRows] = await Promise.all([
    api.topFilms(2, 100).catch(() => []),
    S.me ? loadFriendRows().catch(() => []) : [],
  ]);
  const hide = notNewIds();
  const topNew = top.filter((t) => !hide.has(t.film_id) && film(t.film_id) && !film(t.film_id).missing);
  const tbox = $("#top-movi");
  if (tbox && topNew.length) {
    tbox.innerHTML = sectionHTML("Top rated on Movi", "", railHTML(sample(topNew.map((t) => [Math.exp((Number(t.avg_score) - Number(topNew[0].avg_score)) / 1.2) * Math.log2(1 + Number(t.n)), film(t.film_id)]), 18), (f) => {
      const t = top.find((x) => x.film_id === f.id);
      return { label: `${Number(t.avg_score).toFixed(1)} avg · ${t.n} members` };
    }));
  }
  const fbox = $("#friends-trending");
  if (!fbox || !friendRows.length) return;
  const since = Date.now() - 45 * 86400000;
  const agg = new Map();
  for (const r of friendRows) {
    if (new Date(r.created_at).getTime() < since || hide.has(r.film_id)) continue;
    const e = agg.get(r.film_id) || { id: r.film_id, n: 0, sum: 0 };
    e.n++; e.sum += Number(r.score);
    agg.set(r.film_id, e);
  }
  const list = [...agg.values()].sort((a, b) => b.n - a.n || b.sum / b.n - a.sum / a.n).slice(0, 120);
  // Friends' rankings can name films from outside the core; the ones that can't be had are left out.
  await ensureFilms(list.map((e) => e.id));
  const shown = list.filter((e) => !film(e.id).missing);
  if (shown.length && fbox.isConnected) {
    fbox.innerHTML = sectionHTML("Trending with friends", "Ranked lately by people you follow", railHTML(sample(shown.map((e) => [Math.pow(e.n, 1.3) * (e.sum / e.n / 10 + 0.3), film(e.id)]), 16), (f) => {
      const e = agg.get(f.id);
      return { label: `${e.n} friend${e.n === 1 ? "" : "s"} · ${(e.sum / e.n).toFixed(1)} avg` };
    }));
  }
}

// ---------- Search ----------
const SQ = { q: "", genre: "", decade: "", sort: "pop", page: 1, tab: "films" };
const SORTS = { pop: "Most popular", new: "Newest", old: "Oldest", az: "A–Z" };

// What is searched for stands in the address, so that a search can be reloaded, bookmarked and sent to somebody. An
// address without any of it leaves the last search as it was.
function readAddress(p) {
  if (![...p.keys()].length) return;
  const decade = p.get("decade") || "", sort = p.get("sort");
  Object.assign(SQ, {
    q: (p.get("q") || "").slice(0, 100), genre: p.get("genre") || "", decade: /^(19|20)\d0$/.test(decade) ? decade : "",
    sort: Object.hasOwn(SORTS, sort) ? sort : "pop", tab: p.get("tab") === "people" ? "people" : "films", page: 1,
  });
}
function writeAddress() {
  const films = SQ.tab === "films";
  const p = new URLSearchParams(Object.entries({ tab: films ? "" : "people", q: SQ.q.trim(), genre: films && SQ.genre, decade: films && SQ.decade, sort: films && SQ.sort !== "pop" && SQ.sort }).filter((x) => x[1]));
  document.dispatchEvent(new CustomEvent("movi:address", { detail: `#/search${`${p}` && `?${p}`}` }));
}

const genreChipsHTML = () => `<button class="chip ${SQ.genre ? "" : "on"}" data-g="">All genres</button>${genres().filter((g) => g !== "Short").map((g) => `<button class="chip ${SQ.genre === g ? "on" : ""}" data-g="${esc(g)}">${esc(g)}</button>`).join("")}`;
const showChosenGenre = () => $("#gchips .chip.on")?.scrollIntoView({ inline: "center", block: "nearest" });

/** The films have arrived in a search screen that was drawn before them. The field keeps its text and focus. */
export function fillSearch() {
  const chips = $("#gchips");
  if (chips) { chips.innerHTML = genreChipsHTML(); showChosenGenre(); }
  drawResults();
}

// Can be drawn before the films are here; fillSearch does the rest then.
export function renderSearch(view, params) {
  readAddress(params);
  const decades = [];
  for (let d = 2020; d >= 1900; d -= 10) decades.push(d);
  view.innerHTML = `
    <h1 class="sr-only">Search</h1><div class="searchbar">${ICON.search}<input id="q" type="search" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="${SQ.tab === "films" ? "Search films" : "Search people"}" placeholder="${SQ.tab === "films" ? "Search films by title or year" : "Search by name or username"}" autocomplete="off" value="${esc(SQ.q)}"></div>
    <div class="seg mt-3" role="tablist">${["films", "people"].map((t) => `<button role="tab" class="${SQ.tab === t ? "on" : ""}" data-stab="${t}">${t === "films" ? "Films" : "People"}</button>`).join("")}</div>
    ${SQ.tab === "films" ? `<div class="filters">
      <select id="decade" aria-label="Decade"><option value="">Any decade</option>${decades.map((d) => `<option value="${d}" ${SQ.decade == d ? "selected" : ""}>${d}s</option>`).join("")}</select>
      <select id="sort" aria-label="Sort">${Object.entries(SORTS).map(([k, label]) => `<option value="${k}">${label}</option>`).join("")}</select>
    </div>
    <div class="chips" id="gchips">${genreChipsHTML()}</div>` : ""}
    <div id="results"></div>`;
  const q = $("#q");
  const changed = () => { SQ.page = 1; writeAddress(); drawResults(); };
  q.addEventListener("input", debounce(() => { SQ.q = q.value; if (q.isConnected) changed(); }, 140));
  view.querySelectorAll("[data-stab]").forEach((b) => b.addEventListener("click", () => { SQ.tab = b.dataset.stab; withTransition(() => renderSearch(view, new URLSearchParams())); }));
  if (SQ.tab === "films") {
    $("#sort").value = SQ.sort;
    $("#decade").addEventListener("change", (e) => { SQ.decade = e.target.value; changed(); });
    $("#sort").addEventListener("change", (e) => { SQ.sort = e.target.value; changed(); });
    $("#gchips").addEventListener("click", (e) => {
      const b = e.target.closest("[data-g]");
      if (!b) return;
      SQ.genre = b.dataset.g;
      $("#gchips").querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b));
      changed();
    });
    showChosenGenre();
  }
  writeAddress();
  drawResults();
  searchAgain();
}
/** To the search field, on a computer: typing then takes the place of the last search. */
export function searchAgain() {
  const q = $("#q");
  if (q && matchMedia("(hover: hover)").matches) { q.focus(); q.select(); }
}

let peopleSeq = 0;
export async function drawResults() {
  const el = $("#results");
  if (!el) return;
  if (SQ.tab === "people") {
    const seq = ++peopleSeq;
    el.innerHTML = spinnerHTML();
    let list;
    try { list = SQ.q.trim() ? await api.searchUsers(SQ.q.trim().toLowerCase(), 30) : await api.listProfiles({ limit: 30 }); } catch (e) {
      if (seq === peopleSeq) el.innerHTML = problemHTML(e);
      return;
    }
    if (seq !== peopleSeq) return;
    if (!S.me && api.membersOnly) {
      el.innerHTML = emptyHTML({ title: "Sign in to find people", text: "Members are visible to signed-in members.", action: `<a class="btn primary" href="#/welcome">Sign in</a>` });
      return;
    }
    el.innerHTML = list.length
      ? `<div class="count">${SQ.q.trim() ? `${list.length} match${list.length === 1 ? "" : "es"}` : "Most active members"}</div><div class="ulist">${list.map((p) => userRowHTML(p, followBtnHTML(p), `${p.ranked_count} ranked`)).join("")}</div>`
      : emptyHTML({ title: "No one found", text: "Try a different name or username." });
    return;
  }
  if (!filmsLoaded()) {
    el.innerHTML = (SQ.q.trim() || SQ.genre || SQ.decade ? "" : `<div class="count">${coreCount().toLocaleString()} films${bestKnown()}</div>`) + spinnerHTML("Loading films…");
    return;
  }
  stopSearch?.();
  stopSearch = searchAll(SQ, (all, state) => { if (el.isConnected && SQ.tab === "films") showFilms(el, all, state); });
}

// Drawn twice for one search: at once with the best-known films, then with matches from the whole catalogue. What is
// the same the second time stays as it is, and "Show more" adds to the end.
let stopSearch = null;
let found = [];
const PAGE = 60;
const bestKnown = () => ` best known of ${filmCount().toLocaleString()}. Type a title to search them all.`;
const moreHTML = () => (found.length > SQ.page * PAGE ? `<div class="more"><button class="btn" data-act="more">Show more</button></div>` : "");
function showFilms(el, all, state) {
  const before = found.slice(0, SQ.page * PAGE).map((f) => f.id).join();
  found = all;
  const shown = all.slice(0, SQ.page * PAGE);
  const typed = SQ.q.trim(), filtered = SQ.genre || SQ.decade;
  // Without a title to go by, the grid holds the core only: say so rather than look like that is all there is.
  const total = !typed && !filtered ? coreCount() : all.length;
  const count = !typed && filtered && state === "more" ? "" : `${total.toLocaleString()} film${total === 1 ? "" : "s"}`;
  const note = !typed && !filtered ? bestKnown() : state === "more" ? (count ? " · searching all films…" : "Searching all films…") : state === "partial" ? " among the best known. The full catalogue can't be reached right now." : "";
  const grid = el.querySelector(".grid");
  if (grid && all.length && shown.map((f) => f.id).join() === before) {
    el.querySelector(".count").textContent = count + note;
    el.querySelector(".more")?.remove();
    grid.insertAdjacentHTML("afterend", moreHTML());
    return;
  }
  const held = el.contains(document.activeElement) ? document.activeElement.dataset.film : null;
  el.innerHTML = all.length
    ? `<div class="count" role="status">${count}${note}</div><div class="grid">${shown.map((f) => cardHTML(f)).join("")}</div>${moreHTML()}`
    : state === "more" ? spinnerHTML(`Searching ${filmCount().toLocaleString()} films…`)
    : state === "partial" ? emptyHTML({ title: "Nothing among the best-known films", text: "The full catalogue can't be reached right now. Check your connection and try again." })
    : emptyHTML({ title: "No films found", text: "Try a shorter title or clear the filters." });
  if (held) el.querySelector(`[data-film="${held}"]`)?.focus({ preventScroll: true });
}
export function moreResults() {
  const grid = $("#results .grid");
  if (!grid) return;
  const next = found.slice(SQ.page * PAGE, ++SQ.page * PAGE);
  grid.insertAdjacentHTML("beforeend", next.map((f) => cardHTML(f)).join(""));
  // Focus moves on to the first of them, as the button may be gone.
  const button = $("#results .more");
  const held = button?.contains(document.activeElement);
  button?.remove();
  grid.insertAdjacentHTML("afterend", moreHTML());
  if (held) grid.querySelector(`[data-film="${next[0]?.id}"]`)?.focus({ preventScroll: true });
}
