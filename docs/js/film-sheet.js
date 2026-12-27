import { $, esc, ICON, toast, copyText, today } from "./util.js";
import { film, isFilmId, ensureFilms, details, wikipediaSummary, genreNames, genres, artwork, allFilms, similar, loadSimilar } from "./films.js";
import { posterGround } from "./title-poster.js";
import { BUCKETS, recScore, genreWeights, likeness, suited } from "./model.js";
import { api } from "./api/index.js";
import { sample, softmax } from "./variety.js";
import { S, scoreOf, isWatch, rankedCount, followingIds, loadFriendRows, friendRowsFor, myRows, updateDetails, rankedIds } from "./state.js";
import { posterHTML, railHTML, avatarHTML, userHref, scoreHTML, openLayer, closeLayer, openModal, closeModal, demoTag, largeSize, titleYear, yearText } from "./ui.js";

export const PLACES = ["Theater", "Streaming", "Home", "TV", "Plane", "Other"];

let current = null;

export function similarFilms(seed, limit = 14, { vary = false } = {}) {
  const taken = new Set([seed.id, ...rankedIds(), ...S.skip]);
  // First the ones known to go with it, then by genre.
  const out = (similar(seed.id) || []).filter((id) => !taken.has(id) && isHere(id)).map((id, i) => [16 - i / 4, film(id)]);
  out.forEach(([, f]) => taken.add(f.id));
  const films = allFilms().slice(0, 6000), weights = genreWeights(films, genres()), rest = [];
  for (const f of films) {
    if (taken.has(f.id)) continue;
    const like = likeness(seed, f, weights);
    if (like != null) rest.push([out.length ? like * 0.7 : like, f]);
  }
  out.push(...rest.sort((a, b) => b[0] - a[0]).slice(0, limit * 4));
  if (vary) return sample(softmax(out, 1), limit);
  return out.slice(0, limit).map((x) => x[1]);
}
const isHere = (id) => !film(id)?.missing;

export function recommendFor(limit = 18) {
  const taken = new Set([...rankedIds(), ...S.skip, ...S.watch.map((w) => w.film_id), ...S.backlog.map((b) => b.film_id)]);
  const films = allFilms().slice(0, 4500).filter((f) => !taken.has(f.id));
  return sample(softmax(suited(myRows(), films, genres(), similar).slice(0, limit * 8), 1.2), limit);
}

/** The film page's frame, for a link to a film that is opened before the films are here. */
export const openWaiting = () => { openLayer("#sheet", waitingHTML()); };

export async function openFilm(id) {
  if (!isFilmId(id)) return;
  const token = (current = { id, det: null, stats: null, others: null });
  if (film(id).missing) {
    openLayer("#sheet", waitingHTML());
    await ensureFilms([id]);
    if (current !== token) return;
    if (film(id).missing) { $("#sheet").innerHTML = waitingHTML(true); $("#sheet .close").focus(); return; }
  }
  openLayer("#sheet", sheetHTML(film(id)));
  $("#sheet .panel").scrollTop = 0;
  bindDetails(id);
  // "More like this" waits a moment for what goes with what; nothing else on the page waits for it.
  Promise.race([loadSimilar(), new Promise((r) => setTimeout(r, 2500))]).then(() => {
    if (current !== token) return;
    token.near = true;
    const box = $("#sheet .more-like");
    if (box) box.innerHTML = moreHTML(film(id), token);
  });
  const friends = S.me ? loadFriendRows().then(() => friendRowsFor(id)).catch(() => []) : [];
  const [det, stats, others] = await Promise.all([
    details(id),
    api.filmStats([id]).catch(() => null),
    api.rankingsForFilm(id, friends).catch(() => null),
    friends,
  ]);
  if (current !== token) return;
  Object.assign(current, { det, stats: stats?.get(id) || null, others: others || [], unknown: !stats && !others });
  // Where Movi holds no proper description, the opening of the film's Wikipedia article follows.
  const short = det.href && det.plot.length < 120;
  current.text = short ? "wait" : "";
  rerender();
  if (!short) return;
  const text = await wikipediaSummary(det.href);
  if (current !== token) return;
  current.text = text.length > det.plot.length ? text : "";
  const box = $("#sheet .about");
  if (box) box.outerHTML = aboutHTML(film(id), current);
}

// A film from outside the core that hasn't arrived yet (or can't).
const waitingHTML = (failed = false) => `<div class="scrim" data-act="close-film"></div>
  <div class="panel" role="dialog" aria-modal="true" aria-label="Film"><button class="close" data-act="close-film" aria-label="Close">${ICON.close}</button>
    ${failed ? `<div class="empty"><h2>Couldn't load this film</h2><p>Check your connection and try again.</p><button class="btn" data-film="${current.id}">Try again</button></div>` : `<div class="loading" role="status"><div class="reel"></div><p>Loading film…</p></div>`}</div>`;

const runtime = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`);
const wikiUrl = (href) => `https://en.wikipedia.org/wiki/${encodeURIComponent(href)}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function moreHTML(f, data) {
  const more = data?.near ? (data.more ||= similarFilms(f, 14, { vary: true })) : [];
  return more.length ? `<div class="film-more"><div class="section-head"><h2>More like this</h2></div>${railHTML(more)}</div>` : "";
}

/** Description, people and sources. Everything here comes from outside and is escaped. */
function aboutHTML(f, { det, text = "" }) {
  if (!det) return `<div class="about"><p class="plot skel" role="status" aria-label="Loading details"><i></i><i></i><i></i></p></div>`;
  const live = text && text !== "wait" ? text : "";
  const plot = live || det.plot;
  const fromWiki = plot && det.href;
  const about = !plot && det.about ? capital(det.about) + (/[.!?]$/.test(det.about) ? "" : ".") : "";
  const line = (label, names) => (names.length ? `<p class="cast"><b>${label}</b> ${esc(names.join(", "))}</p>` : "");
  const pic = f.art && artwork(f)?.url.includes("/commons/") && det.credit;
  const file = pic && `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f.art.slice(5))}`;
  return `<div class="about">
    ${plot || about ? `<p class="plot" dir="auto">${esc(plot || about)}</p>` : text === "wait" ? `<p class="plot skel" role="status" aria-label="Loading description"><i></i><i></i><i></i></p>` : `<p class="plot muted">${det.failed ? "Couldn't load the details. Check your connection." : "No description yet."}</p>`}
    ${line(det.directors.length > 1 ? "Directors" : "Director", det.directors)}${line("Starring", det.cast.slice(0, 8))}
    <p class="src">${det.href ? `<a class="wiki" href="${wikiUrl(det.href)}" target="_blank" rel="noopener">${fromWiki ? "Read more on Wikipedia" : "Wikipedia article"}</a>` : ""}
      ${fromWiki ? `<small>Description from Wikipedia, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener license">CC BY-SA 4.0</a></small>` : ""}
      ${pic ? `<small>Picture: <a href="${file}" target="_blank" rel="noopener">${esc([det.credit[1], det.credit[0]].filter(Boolean).join(", "))}</a>, Wikimedia Commons</small>` : ""}</p></div>`;
}

export function refreshFilm() {
  if (current && !$("#sheet").hidden) rerender();
}
// Background posters arrived: redraw the open film page only if its poster was missing.
export function refreshFilmPoster() {
  if (current && !$("#sheet").hidden && $("#sheet .film .poster > .wait")) rerender();
}
export const sheetFilmId = () => (!$("#sheet").hidden && current ? current.id : null);

function rerender() {
  const panel = $("#sheet .panel");
  const top = panel ? panel.scrollTop : 0;
  // Redrawing replaces every element; put keyboard focus back on the equivalent one.
  const active = document.activeElement;
  const hadFocus = $("#sheet").contains(active);
  const focusKey = hadFocus ? (active.id ? `#${active.id}` : active.dataset.act ? `[data-act="${active.dataset.act}"]` : active.name ? `[name="${active.name}"]` : null) : null;
  // Anything typed into the watch details while the page was still loading is carried over to the redraw.
  const form = $("#sheet #details");
  if (form) updateDetails(current.id, readDetails(form));
  $("#sheet").innerHTML = sheetHTML(film(current.id), current, false);
  // A redraw of the open page keeps its artwork steady instead of fading it in again.
  $("#sheet").querySelectorAll(".backdrop img").forEach((i) => i.classList.add("in"));
  $("#sheet .panel").scrollTop = top;
  bindDetails(current.id);
  if (hadFocus) ((focusKey && $(`#sheet .panel ${focusKey}`)) || $("#sheet .close"))?.focus({ preventScroll: true });
}

export function closeFilm() {
  // What was typed a moment ago is kept too.
  const form = current && $("#sheet #details");
  if (form) updateDetails(current.id, readDetails(form));
  current = null;
  closeLayer("#sheet");
}

function sheetHTML(f, data = null, animate = true) {
  const s = scoreOf(f.id);
  const art = artwork(f, largeSize());      // (the same file as the poster next to it)
  const anim = animate ? "" : ' style="animation:none"';
  const entry = S.entries.get(f.id);

  let yours = "";
  if (s) {
    yours = `<div class="yourscore">${scoreHTML(s.score, "lg")}
      <div><b>#${s.overall} of ${rankedCount()}</b> in your list<small>${BUCKETS[s.b].short} · #${s.i + 1} of ${s.n} in that group</small></div></div>
      ${detailsFormHTML(entry)}`;
  } else if (data && S.me) {
    const fr = friendRowsFor(f.id);
    const rec = recScore(fr, S.matches, data.stats);
    if (rec) {
      yours = `<div class="yourscore rec">${scoreHTML(rec.score, "lg")}<div><b>Rec score</b><small>${
        rec.basis === "friends" ? `Predicted from ${rec.n} friend${rec.n === 1 ? "" : "s"}` : `Average of ${rec.n} member${rec.n === 1 ? "" : "s"}. Follow people to personalize it.`
      }</small></div></div>`;
    }
  }

  const share = `<button class="btn icon" data-act="share-film" data-id="${f.id}" aria-label="Share">${ICON.share}</button>`;
  const recommend = S.me ? `<button class="btn" data-act="recommend" data-id="${f.id}">${ICON.send} Recommend</button>` : "";
  const acts = s
    ? `<button class="btn primary" data-act="rank" data-id="${f.id}">${ICON.rank} Re-rank</button>
         ${recommend}${share}
         <button class="btn ghost danger end" data-act="remove" data-id="${f.id}">Remove</button>`
    : `<button class="btn primary" data-act="rank" data-id="${f.id}">${ICON.rank} Rank this film</button>
         <button class="btn" data-act="${isWatch(f.id) ? "unwatch" : "watch"}" data-id="${f.id}">${isWatch(f.id) ? ICON.check + " Saved" : ICON.bookmark + " Save"}</button>
         ${recommend}${share}`;

  // Averages and members' rankings are for members only, so a visitor is told that rather than "no one".
  const global = data?.stats
    ? `<div class="statline"><span>${ICON.globe}</span><b>${Number(data.stats.avg_score).toFixed(1)}</b> average from ${data.stats.n} member${data.stats.n == 1 ? "" : "s"}</div>`
    : !data ? ""
    : !S.me && api.membersOnly ? `<div class="statline muted"><span>${ICON.globe}</span><span><a href="#/welcome" data-act="join-from" data-id="${f.id}">Sign in</a> to see what members gave it</span></div>`
    : data.unknown ? `<div class="statline muted"><span>${ICON.globe}</span>Members' scores can't be loaded right now</div>`
    : `<div class="statline muted"><span>${ICON.globe}</span>No one has ranked this yet</div>`;

  let people = "";
  if (data?.others?.length) {
    const fset = new Set(S.me ? followingIds() : []);
    const others = data.others.filter((r) => r.profile && r.user_id !== S.me?.id);
    const friends = others.filter((r) => fset.has(r.user_id));
    const rest = others.filter((r) => !fset.has(r.user_id));
    const row = (r) => `<a class="who" href="${userHref(r.profile)}">${avatarHTML(r.profile, 36)}<span><span class="un"><b>${esc(r.profile.display_name || r.profile.username)}</b>${demoTag(r.profile)}</span>${r.note ? `<small>“${esc(r.note.slice(0, 90))}${r.note.length > 90 ? "…" : ""}”</small>` : `<small>@${esc(r.profile.username)}</small>`}</span>${scoreHTML(r.score)}</a>`;
    if (friends.length) people += `<div class="film-more"><div class="section-head"><h2>Friends who ranked it</h2></div><div class="whos">${friends.slice(0, 12).map(row).join("")}</div></div>`;
    if (rest.length) people += `<div class="film-more"><div class="section-head"><h2>${friends.length ? "Others on Movi" : "On Movi"}</h2></div><div class="whos">${rest.slice(0, 8).map(row).join("")}</div></div>`;
  }

  return `<div class="scrim" data-act="close-film"${anim}></div>
    <div class="panel" role="dialog" aria-modal="true" aria-label="${esc(f.title)}"${anim}>
      <div class="backdrop" style="--ground:${posterGround({ id: f.id, title: f.title, year: f.year, genres: genreNames(f) })}">${art ? `<img src="${esc(art.url)}" alt="" referrerpolicy="no-referrer" onload="this.classList.add('in')" onerror="this.remove()">` : ""}</div>
      <button class="close" data-act="close-film" aria-label="Close">${ICON.close}</button>
      <div class="film">${posterHTML(f, largeSize())}
        <div class="fhead"><h2>${esc(f.title)}</h2>
          <div class="facts"><span class="tag">${yearText(f) || "Year unknown"}</span>${data?.det?.minutes ? `<span class="tag">${runtime(data.det.minutes)}</span>` : ""}${(data?.det?.countries || []).map((c) => `<span class="tag">${esc(c)}</span>`).join("")}${genreNames(f).map((g) => `<span class="tag">${esc(g)}</span>`).join("")}</div></div>
        <div class="body">${yours}<div class="acts">${acts}</div>${global}${aboutHTML(f, data || {})}</div></div>
      ${people}
      <div class="more-like">${moreHTML(f, data)}</div>
    </div>`;
}

export function detailsFormHTML(e, { compact = false } = {}) {
  e = e || {};
  return `<form class="details ${compact ? "compact" : ""}" id="details" autocomplete="off">
    <div class="drow"><label>Watched<input type="date" name="watched_on" value="${esc(e.watched_on || "")}" max="${today()}"></label>
      <label class="check"><input type="checkbox" name="rewatch" ${e.rewatch ? "checked" : ""}> ${ICON.repeat} Rewatch</label></div>
    <div class="chips wrap" role="group" aria-label="Where did you watch it?">${PLACES.map((p) => `<button type="button" class="chip ${e.watched_where === p ? "on" : ""}" data-where="${p}">${p}</button>`).join("")}</div>
    <input type="text" name="watched_with" maxlength="120" aria-label="Who did you watch it with?" placeholder="Who did you watch it with?" value="${esc(e.watched_with || "")}">
    <textarea class="note" name="note" maxlength="2000" aria-label="Note" placeholder="Add a note">${esc(e.note || "")}</textarea>
  </form>`;
}

export function readDetails(form) {
  const fd = new FormData(form);
  return {
    watched_on: fd.get("watched_on") || null,
    rewatch: fd.get("rewatch") === "on",
    watched_where: form.querySelector("[data-where].on")?.dataset.where || "",
    watched_with: String(fd.get("watched_with") || "").trim(),
    note: String(fd.get("note") || "").trim(),
  };
}

export function bindWhereChips(form, onChange) {
  form.querySelectorAll("[data-where]").forEach((b) =>
    b.addEventListener("click", () => {
      const on = !b.classList.contains("on");
      form.querySelectorAll("[data-where]").forEach((x) => x.classList.remove("on"));
      if (on) b.classList.add("on");
      onChange?.();
    }),
  );
}

function bindDetails(id) {
  const form = $("#sheet #details");
  if (!form) return;
  // Kept in this browser with every letter; sent to the account once they stop typing (state.js).
  const save = () => updateDetails(id, readDetails(form));
  form.addEventListener("input", save);
  form.addEventListener("change", save);
  form.addEventListener("submit", (e) => e.preventDefault());
  bindWhereChips(form, save);
}

export async function recommendDialog(filmId) {
  const f = film(filmId);
  const { following, followers } = await api.getFollows(S.me.id);
  const seen = new Set();
  const people = [...following, ...followers].filter((x) => x.profile && !seen.has(x.id) && seen.add(x.id));
  if (!people.length) {
    openModal(`<h2 class="dlg-title">Recommend ${esc(f.title)}</h2><p class="muted">Follow people to send them films.</p><div class="dlg-acts"><a class="btn primary" href="#/people" data-act="modal-close-nav">Find people</a></div>`);
    return;
  }
  const dlg = openModal(`<h2 class="dlg-title">Recommend ${esc(f.title)}</h2>
    <p class="muted">It shows up in their Recs.</p>
    <div class="pick-people">${people.map((x) => `<label class="pp">${avatarHTML(x.profile, 36)}<span>${esc(x.profile.display_name || x.profile.username)}<small>@${esc(x.profile.username)}</small></span><input type="checkbox" value="${esc(x.id)}"></label>`).join("")}</div>
    <textarea class="note" id="rec-msg" maxlength="280" aria-label="Message" placeholder="Add a message (optional)"></textarea>
    <div class="dlg-acts"><button class="btn" data-act="modal-close">Cancel</button><button class="btn primary" id="rec-send">${ICON.send} Send</button></div>`);
  dlg.querySelector("#rec-send").addEventListener("click", async () => {
    const ids = [...dlg.querySelectorAll("input[type=checkbox]:checked")].map((c) => c.value);
    if (!ids.length) return toast("Pick at least one person");
    const msg = dlg.querySelector("#rec-msg").value.trim();
    try {
      await Promise.all(ids.map((id) => api.sendRec(id, filmId, msg)));
      closeModal();
      toast(`Sent to ${ids.length} ${ids.length === 1 ? "person" : "people"}`);
    } catch (e) {
      toast("Couldn't send: " + e.message);
    }
  });
}

export async function shareFilm(filmId) {
  const f = film(filmId);
  const s = scoreOf(filmId);
  const url = `${location.origin}${location.pathname}#/film/${filmId}`;
  const text = s ? `I gave ${titleYear(f)} a ${s.score.toFixed(1)} on Movi` : `${titleYear(f)} on Movi`;
  try {
    if (navigator.share) return await navigator.share({ title: f.title, text, url });
  } catch (e) {
    if (e.name === "AbortError") return;
  }
  toast((await copyText(`${text} ${url}`)) ? "Link copied" : url);
}
