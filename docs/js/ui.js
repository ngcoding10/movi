import { $, esc, ICON } from "./util.js";
import { film, artwork, genreNames } from "./films.js";
import { titlePosterHTML, posterGround } from "./title-poster.js";
import { bucketForScore } from "./model.js";
import { S, scoreOf, isWatch } from "./state.js";

// Posters fade in the first time they load. Ones already seen this visit are drawn straight away,
// so redrawing a list never makes its posters blink.
const seenPosters = new Set();
const brokenPosters = new Set();
window.moviPoster = (img) => { seenPosters.add(img.getAttribute("src")); img.classList.add("in"); };
// An image that can't be had gives way to Movi's own poster.
window.moviPosterFailed = (img) => {
  brokenPosters.add(img.getAttribute("src"));
  const box = img.closest(".poster,.w-poster");
  const f = box?.dataset.poster ? film(Number(box.dataset.poster)) : null;
  if (f) box.innerHTML = titlePosterHTML(posterFacts(f));
  else img.remove();
};
const posterImg = (url) => `<img src="${esc(url)}"${seenPosters.has(url) ? ' class="in"' : ""} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onload="moviPoster(this)" onerror="moviPosterFailed(this)">`;
const posterFacts = (f) => ({ id: f.id, title: f.title, year: f.year, genres: genreNames(f) });

/** What goes inside a poster frame: the film's artwork, or the poster Movi draws for it. */
export function posterInner(f, size = "m") {
  const art = artwork(f, size);
  // Not known yet: a plain card, filled in by fillMissingPosters.
  if (art === undefined) return `<i class="wait" data-size="${size}" style="background:${posterGround(posterFacts(f))}"></i>`;
  if (!art || brokenPosters.has(art.url)) return titlePosterHTML(posterFacts(f));
  return art.kind === "poster" ? posterImg(art.url) : titlePosterHTML(posterFacts(f), { picture: posterImg(art.url) });
}
export const posterHTML = (f, size = "m") => `<div class="poster" data-poster="${f.id}">${posterInner(f, size)}</div>`;

/** "1999", or "" for the films whose year nobody has recorded; and "Title (1999)". */
export const yearText = (f) => (f.year ? String(f.year) : "");
export const titleYear = (f) => (f.year ? `${f.title} (${f.year})` : f.title);

export function scoreHTML(score, cls = "") {
  if (score == null) return "";
  return `<span class="score ${bucketForScore(score)} ${cls}">${Number(score).toFixed(1)}</span>`;
}

export function cardHTML(f, { acts = "", label = "" } = {}) {
  const s = scoreOf(f.id);
  const badge = s ? `<span class="badge ${s.b}">${s.score.toFixed(1)}</span>` : "";
  const rib = !s && isWatch(f.id) ? `<span class="ribbon" title="On your watchlist">${ICON.bookmark}</span>` : "";
  return `<article class="card">${badge}${rib}<button class="hit" data-film="${f.id}" aria-label="${esc(titleYear(f))}">${posterHTML(f)}<div class="meta"><div class="t">${esc(f.title)}</div><div class="y">${label || yearText(f) || "Year unknown"}</div></div></button>${acts}</article>`;
}

export const railHTML = (films, opts) => `<div class="rail">${films.map((f) => cardHTML(f, opts?.(f))).join("")}</div>`;

export const sectionHTML = (title, sub, body, link = "") =>
  `<section class="section"><div class="section-head"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${link}</div>${body}</section>`;

export const emptyHTML = ({ title, text = "", action = "" }) => `<div class="empty"><h2>${title}</h2>${text ? `<p>${text}</p>` : ""}${action}</div>`;

export const thisDevice = () => (matchMedia("(pointer: coarse)").matches ? "phone" : "computer");

/** A page that couldn't be shown, in words for whoever is reading it. "Try again" is handled in app.js. */
export function problemHTML(e, { title = "", text = "", extra = "" } = {}) {
  const off = navigator.onLine === false;
  const later = e?.code === "unavailable" || off;
  return emptyHTML({
    title: title || (off ? "You're offline" : later ? "This can't be reached right now" : "Something went wrong"),
    text: esc(text || (off ? `This page needs a connection. Your own lists still open, and anything you save is kept on this ${thisDevice()} until you're back.`
      : later ? "Movi's database isn't answering. Nothing you saved is lost. Try again in a minute."
      : e?.message || "Try again in a minute.")),
    action: `<div class="row-c"><button class="btn primary" data-act="retry">Try again</button>${extra}</div>`,
  });
}

export function avatarHTML(p, size = 40) {
  if (!p) return `<span class="avatar" style="--s:${size}px"></span>`;
  const h = p.avatar_hue ?? 40;
  const ch = (p.display_name || p.username || "?").trim()[0]?.toUpperCase() || "?";
  return `<span class="avatar" style="--s:${size}px;background:linear-gradient(135deg,hsl(${h} 80% 72%),hsl(${(h + 30) % 360} 70% 45%))" aria-hidden="true">${esc(ch)}</span>`;
}

export const userHref = (p) => `#/u/${encodeURIComponent(p.username)}`;
export const nameHTML = (p) => `<a class="uname" href="${userHref(p)}">${esc(p.display_name || p.username)}</a>`;
export const demoTag = (p) => (p?.demo ? `<span class="tag demo" title="Sample member in demo mode">Demo</span>` : "");

export function userRowHTML(p, right = "", sub = "") {
  return `<div class="urow"><a class="urow-main" href="${userHref(p)}">${avatarHTML(p, 44)}<span><span class="un"><b>${esc(p.display_name || p.username)}</b>${demoTag(p)}</span><small>@${esc(p.username)}${sub ? " · " + sub : ""}</small></span></a>${right}</div>`;
}

// ---------- Layers: film sheet (#sheet), dialog (#modal), ranking flow (#flow) ----------
function lock() { document.body.classList.add("locked"); }
export { reduceMotion };
// Runs a DOM update as a View Transition where supported: tab switches cross-fade with the
// highlight sliding across, and with { cards: true } list items glide into place as others leave.
export function withTransition(update, { cards = false } = {}) {
  if (!document.startViewTransition || reduceMotion()) return Promise.resolve(update());
  const root = document.documentElement;
  if (cards) root.classList.add("vt-cards");
  const t = document.startViewTransition(update);
  // A second one started before this one ended: the page is right, only the animation is cut short.
  t.ready.catch(() => {});
  t.finished.catch(() => {}).finally(() => root.classList.remove("vt-cards"));
  return t.updateCallbackDone;
}
export function unlockIfClear() {
  unwatchBack();
  if ($("#sheet").hidden && $("#modal").hidden && $("#flow").hidden) document.body.classList.remove("locked");
}

// Focus goes back to whatever opened a layer once it closes, so keyboard users keep their place.
const returnFocus = new Map();
function rememberFocus(id) {
  if (!returnFocus.has(id) && document.activeElement && document.activeElement !== document.body) returnFocus.set(id, document.activeElement);
}
function restoreFocus(id) {
  const el = returnFocus.get(id);
  returnFocus.delete(id);
  if (el && el.isConnected) el.focus({ preventScroll: true });
}

// Layers slide out briefly before they hide; reopening during that moment cancels it.
const closing = new Map();
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
function hideLayer(el, after) {
  const finish = () => {
    closing.delete(el.id);
    el.classList.remove("closing");
    el.hidden = true;
    el.innerHTML = "";
    after?.();
  };
  if (reduceMotion()) return finish();
  el.classList.add("closing");
  closing.set(el.id, setTimeout(finish, 180));
}
function cancelHide(el) {
  clearTimeout(closing.get(el.id));
  closing.delete(el.id);
  el.classList.remove("closing");
}

let modalClose = null;
export function openModal(html, { onClose = null, wide = false } = {}) {
  rememberFocus("#modal");
  const el = $("#modal");
  cancelHide(el);
  el.hidden = false;
  el.innerHTML = `<div class="scrim" data-act="modal-close"></div><div class="dialog ${wide ? "wide" : ""}" role="dialog" aria-modal="true"><button class="close" data-act="modal-close" aria-label="Close">${ICON.close}</button>${html}</div>`;
  modalClose = onClose;
  lock();
  watchBack();
  setTimeout(() => el.querySelector("input:not([type=hidden]),textarea")?.focus(), 30);
  return el.querySelector(".dialog");
}
export function closeModal() {
  const el = $("#modal");
  if (el.hidden || closing.has(el.id)) return;
  const fn = modalClose;
  modalClose = null;
  hideLayer(el, unlockIfClear);
  restoreFocus("#modal");
  fn?.();
}
export const modalOpen = () => !$("#modal").hidden && !closing.has("modal");

// Where the browser can tell a page about the phone's Back button (Android), it closes what is open on top instead of
// leaving the page.
let backPressed = null, watcher = null;
export const onBackPress = (fn) => { backPressed = fn; };
function watchBack() {
  if (typeof CloseWatcher !== "function" || watcher || !($("#modal").hidden === false || $("#flow").hidden === false)) return;
  watcher = new CloseWatcher();
  watcher.onclose = () => { watcher = null; backPressed?.(); setTimeout(watchBack, 250); };
}
function unwatchBack() { if (watcher && $("#modal").hidden && $("#flow").hidden) { watcher.onclose = null; watcher.destroy(); watcher = null; } }

export function openLayer(id, html) {
  rememberFocus(id);
  const el = $(id);
  cancelHide(el);
  el.hidden = false;
  el.innerHTML = html;
  lock();
  watchBack();
  setTimeout(() => el.querySelector(".close, button")?.focus({ preventScroll: true }), 30);
  return el;
}
export function closeLayer(id) {
  const el = $(id);
  if (el.hidden || closing.has(el.id)) return;
  hideLayer(el, unlockIfClear);
  restoreFocus(id);
}

export function spinnerHTML(text = "") {
  return `<div class="loading"><div class="reel"></div>${text ? `<p>${esc(text)}</p>` : ""}</div>`;
}

export function confirmDialog({ title, text, ok = "Confirm", cancel = "Cancel", danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    openModal(
      `<h2 class="dlg-title">${esc(title)}</h2><p class="muted">${esc(text)}</p>
       <div class="dlg-acts"><button class="btn" data-act="modal-close">${esc(cancel)}</button><button class="btn ${danger ? "danger-fill" : "primary"}" id="dlg-ok">${esc(ok)}</button></div>`,
      { onClose: () => { if (!answered) resolve(false); } },
    );
    $("#dlg-ok").addEventListener("click", () => { answered = true; closeModal(); resolve(true); });
  });
}

// Fills in posters that weren't known yet when a card was drawn (see films.js loadPosters).
export function fillMissingPosters() {
  document.querySelectorAll("[data-poster] > .wait").forEach((el) => {
    const f = film(Number(el.parentElement.dataset.poster));
    if (f && artwork(f) !== undefined) el.parentElement.innerHTML = posterInner(f, el.dataset.size);
  });
}
