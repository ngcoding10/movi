// Movie night by link: ten films, everyone says yes or no on their own phone, and the link they send on carries all
// votes so far. Whoever opens it sees which films everybody wants. No accounts, nothing on a server: see play.js.
import { $, esc, ICON, clamp, speedOf } from "../util.js";
import { film, ensureFilms, allFilms, topByGenre, genreNames, isFilmId, artwork, details } from "../films.js";
import { posterHTML, toFilm, yearText, titleYear, problemHTML, largeSize, whenShown } from "../ui.js";
import { S, rankedIds } from "../state.js";
import { sample, byPopularity, beginPage } from "../variety.js";
import { NIGHT, packFilms, unpackFilms, packVotes, unpackVotes, playKey, playName, saveNight, nights, tally } from "../play.js";
import { linkTo, myName, send, nameFieldHTML, bindNameField } from "../share.js";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const names = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

export async function renderNight(view, args = []) {
  const ids = unpackFilms(args[0]).filter(isFilmId);
  if (ids.length < 2) return setUp(view);
  const sent = unpackVotes(args.slice(1), ids.length);
  await ensureFilms(ids, 12);
  if (!view.isConnected) return;
  if (ids.some((id) => film(id).missing)) { view.innerHTML = problemHTML({ code: "unavailable" }, { title: "These films couldn't be loaded" }); return; }
  // Votes that this phone knows from other links count too. Their own vote is the one made here.
  const votes = saveNight(ids, sent.filter((v) => v.key !== playKey()));
  if (votes.some((v) => v.key === playKey())) showResult(view, ids, votes); else vote(view, ids, votes);
}

// ---------- Choosing ten films ----------
const MOODS = [["", "Anything"], ["want", "My watchlist"], ["Comedy", "Comedy"], ["Action", "Action"], ["Horror", "Horror"], ["Thriller", "Thriller"], ["Romance", "Romance"], ["Animated", "Animation"], ["Science Fiction", "Sci-fi"], ["Fantasy", "Fantasy"], ["Crime", "Crime"], ["Drama", "Drama"]];
let mood = "", ten = [];

function candidates(not = new Set()) {
  const out = new Set([...rankedIds(), ...S.skip, ...not]);
  const known = (list) => byPopularity(list.filter((f) => !out.has(f.id)).slice(0, 160), 1.4);
  if (mood === "want") {
    const mine = S.watch.map((w) => film(w.film_id)).filter((f) => !f.missing && !out.has(f.id));
    // (A short watchlist is filled up with others.)
    return [...mine.map((f) => [1e9, f]), ...known(allFilms()).filter(([, f]) => !mine.includes(f))];
  }
  return known(mood ? topByGenre(mood, 200) : allFilms());
}
function fill() { beginPage(); ten = sample(candidates(), NIGHT).map((f) => f.id); }

function setUp(view) {
  if (mood === "want" && !S.watch.length) mood = "";
  if (!ten.length) fill();
  const moods = MOODS.filter(([k]) => k !== "want" || S.watch.length);
  const before = nights().filter((x) => x.votes.length);
  view.innerHTML = `<div class="play">
    <div class="play-head"><h1>Movie night</h1><p>Everyone says yes or no to ten films on their own phone. Movi shows what you all want to watch.</p></div>
    <div class="chips" id="n-moods">${moods.map(([k, label]) => `<button class="chip ${mood === k ? "on" : ""}" data-mood="${esc(k)}">${label}</button>`).join("")}</div>
    <div class="ten" id="n-ten"></div>
    <p class="muted small center-t">Pick a film to swap it for another.</p>
    <div class="play-bar"><button class="btn" id="n-shuffle">${ICON.repeat} Shuffle</button><button class="btn primary" id="n-start">Start with your votes</button></div>
    ${before.length ? `<section class="section"><div class="section-head"><h2>Your movie nights</h2></div><div class="nights">${before.map((x) => {
      const ids = unpackFilms(x.films), people = x.votes.map((v) => (v.key === playKey() ? "You" : v.name || "A friend"));
      return `<a href="#/night/${x.films}"><b>${esc(names(people))}</b><small>${ids.length} films · ${new Date(x.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</small>${ICON.chevron}</a>`;
    }).join("")}</div></section>` : ""}
  </div>`;
  const draw = () => { $("#n-ten").innerHTML = ten.map((id) => `<button data-swap="${id}" aria-label="Swap ${esc(titleYear(film(id)))}">${posterHTML(film(id), "s")}<span>${esc(film(id).title)}</span></button>`).join(""); };
  draw();
  view.firstElementChild.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-mood]"), swap = e.target.closest("[data-swap]");
    if (chip) {
      mood = chip.dataset.mood;
      view.querySelectorAll("[data-mood]").forEach((c) => c.classList.toggle("on", c === chip));
      fill();
      draw();
    } else if (swap) {
      const id = Number(swap.dataset.swap);
      const [other] = sample(candidates(new Set(ten)), 1);
      if (other) { ten = ten.map((x) => (x === id ? other.id : x)); draw(); }
    } else if (e.target.closest("#n-shuffle")) { fill(); draw(); }
    else if (e.target.closest("#n-start")) { const films = packFilms(ten); ten = []; location.hash = `#/night/${films}`; }
  });
}

// ---------- Voting ----------
const begun = {};        // films -> votes so far, for whoever looks at something else in between
function vote(view, ids, votes) {
  const id = packFilms(ids);
  let yes = begun[id] || [];
  const people = votes.map((v) => v.name || "A friend");
  view.innerHTML = `<div class="play voting ${people.length ? "invited" : ""}">
    <div class="play-head"><h1>${people.length ? `${esc(names(people))} want${people.length === 1 ? "s" : ""} to watch a film with you` : "Would you watch this?"}</h1><p id="n-count"></p></div>
    <div class="stack" id="n-stack"></div>
    <div class="vote-acts"><button class="btn no" data-vote="0" aria-label="No">${ICON.close}<span>No</span></button><button class="btn icon ghost" id="n-undo" aria-label="Back">${ICON.undo}</button><button class="btn yes" data-vote="1" aria-label="Yes">${ICON.heart}<span>Yes</span></button></div>
    <p class="muted small center-t"><span class="with-touch">Swipe right for yes, left for no. Tap the poster to read about the film.</span><span class="with-keys">Or press → for yes, ← for no. Click the poster to read about the film.</span></p>
  </div>`;
  const root = view.firstElementChild, stack = $("#n-stack");
  const card = (fid, cls) => { const f = film(fid); return `<article class="vcard ${cls}" data-id="${fid}"><button data-film="${fid}" aria-label="About ${esc(titleYear(f))}">${posterHTML(f, largeSize())}</button><div><b>${esc(f.title)}</b><small>${[yearText(f), ...genreNames(f).slice(0, 2)].filter(Boolean).map(esc).join(" · ")}</small></div><span class="stamp yes">Yes</span><span class="stamp no">No</span></article>`; };
  const draw = () => {
    const i = yes.length;
    // (The next card lies under this one, so its poster is there when this one leaves.)
    const next = ids[i + 1] != null ? stack.querySelector(`[data-id="${ids[i + 1]}"]`) : null;
    const now = stack.querySelector(`.vcard:not(.leaving)[data-id="${ids[i]}"]`);
    stack.querySelectorAll(".vcard:not(.leaving)").forEach((c) => { if (c !== now && c !== next) c.remove(); });
    if (!now) (stack.querySelector(".leaving") || stack).insertAdjacentHTML(stack.querySelector(".leaving") ? "beforebegin" : "beforeend", card(ids[i], "top"));
    else if (now.classList.contains("next")) {
      now.className = "vcard top";
      if (!reduced()) now.animate([{ transform: "scale(.94)", opacity: .55 }, { transform: "none", opacity: 1 }], { duration: 200, easing: "cubic-bezier(.2, .8, .2, 1)" });
    } else { now.className = "vcard top"; now.removeAttribute("style"); }
    if (ids[i + 1] != null && !next) stack.insertAdjacentHTML("afterbegin", card(ids[i + 1], "next"));
    else if (next) next.className = "vcard next";
    stack.querySelectorAll(".vcard button").forEach((b) => { b.tabIndex = b.closest(".top") ? 0 : -1; });
    $("#n-count").innerHTML = `<span role="status">Film ${i + 1} of ${ids.length}</span>`;
    $("#n-undo").disabled = !i;
    const later = ids[i + 2] != null && artwork(film(ids[i + 2]), largeSize())?.url;
    if (later) whenShown(stack).then(() => Object.assign(new Image(), { referrerPolicy: "no-referrer", src: later }));
    details(ids[i]).catch(() => {});       // (in case they want to read about it)
  };
  // The card flies on at the speed the finger gave it. The next film can be answered at once, so quick answers all count.
  const choose = async (choice, { from = 0, speed = 0 } = {}) => {
    if (yes.length >= ids.length) return;
    const top = stack.querySelector(".top");
    top.className = `vcard leaving ${choice ? "is-yes" : "is-no"}`;
    yes = begun[id] = [...yes, choice];
    const more = yes.length < ids.length;
    if (more) draw();
    if (reduced()) top.remove();
    else {
      const far = stack.clientWidth + 160, x = choice ? far : -far;
      const duration = clamp((1.8 * (far - Math.abs(from))) / Math.max(speed, 1.6), 140, 260);
      const gone = top.animate([{ transform: `translateX(${from}px) rotate(${from / 18}deg)` }, { transform: `translateX(${x}px) rotate(${x / 24}deg)`, opacity: .4 }], { duration, easing: "cubic-bezier(.25, .46, .45, .94)", fill: "forwards" }).finished;
      gone.catch(() => {}).then(() => top.remove());
      if (!more) await gone.catch(() => {});
    }
    if (more) return;
    delete begun[id];
    const all = saveNight(ids, [...votes, { key: playKey(), yes, name: myName() }]);
    if (!root.isConnected) return;
    showResult(view, ids, all);
    scrollTo(0, 0);
  };
  // The card follows the finger; far or fast enough and it goes.
  let drag = null;
  stack.addEventListener("pointerdown", (e) => {
    const top = e.target.closest(".top");
    if (!top || e.button || (drag?.moved && drag.top.isConnected)) return;
    drag = { top, x: e.clientX, dx: 0, track: [], moved: false, id: e.pointerId };
  });
  stack.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x) < 8) return;
      // (Caught while it was still on its way back: it goes on from where it is.)
      drag.x = e.clientX - new DOMMatrixReadOnly(getComputedStyle(drag.top).transform).m41;
      drag.top.getAnimations().forEach((a) => a.cancel());
      drag.moved = true;
      try { stack.setPointerCapture(drag.id); } catch {}
    }
    drag.dx = e.clientX - drag.x;
    drag.track.push([e.timeStamp, e.clientX]);
    if (drag.track.length > 20) drag.track.shift();
    drag.top.style.transform = `translateX(${drag.dx}px) rotate(${drag.dx / 18}deg)`;
    drag.top.classList.toggle("is-yes", drag.dx > 40);
    drag.top.classList.toggle("is-no", drag.dx < -40);
  });
  let dragged = 0;
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { top, dx, track, moved } = drag;
    drag = null;
    if (!moved) return;
    dragged = performance.now();
    // (The speed at the end counts: a card that was being pulled back stays.)
    const speed = speedOf(track, e.timeStamp) * Math.sign(dx);
    if (e.type === "pointerup" && ((Math.abs(dx) > 90 && speed > -0.1) || (Math.abs(dx) > 24 && speed > 0.45))) return void choose(dx > 0, { from: dx, speed });
    top.classList.remove("is-yes", "is-no");
    if (!reduced()) top.animate([{ transform: top.style.transform }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2, .8, .2, 1)" });
    top.style.transform = "";
  };
  stack.addEventListener("pointerup", release);
  stack.addEventListener("pointercancel", release);
  // (Letting go of a card is no tap on its poster.)
  stack.addEventListener("click", (e) => { if (performance.now() - dragged < 300) { e.preventDefault(); e.stopPropagation(); } }, true);
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-vote]");
    if (b) return void choose(b.dataset.vote === "1");
    if (e.target.closest("#n-undo") && yes.length) { yes = begun[id] = yes.slice(0, -1); stack.innerHTML = ""; draw(); }
  });
  const key = (e) => {
    if (!root.isConnected) return document.removeEventListener("keydown", key);
    if (!$("#sheet").hidden || !$("#modal").hidden || !$("#flow").hidden) return;
    if (e.key === "ArrowLeft") choose(false);
    if (e.key === "ArrowRight") choose(true);
  };
  document.addEventListener("keydown", key);
  draw();
}

// ---------- What everybody wants ----------
function showResult(view, ids, votes) {
  const all = tally(ids, votes), n = votes.length;
  const together = all.filter((x) => x.yes.length === n);
  const others = all.filter((x) => x.yes.length && x.yes.length < n);
  const who = (v) => (v.key === playKey() ? "You" : v.name || "A friend");
  const people = [...votes].sort((a, b) => (b.key === playKey()) - (a.key === playKey())).map(who);
  const alone = n === 1;
  const text = alone ? "Movie night! Say yes or no to these films, then we see what we both want:" : "Movie night: I've voted. Yours?";
  const row = ({ id, yes }) => { const f = film(id); return `<a class="nrow" ${toFilm(id)}>${posterHTML(f, "s")}<span><b>${esc(f.title)}</b><small>${yearText(f)}</small><small>${yes.length} of ${n}: ${esc(names(yes.map(who)))}</small></span></a>`; };
  view.innerHTML = `<div class="play">
    <div class="play-head"><h1>${alone ? (together.length ? `You said yes to ${together.length}` : "You said no to all of them") : together.length ? (together.length === 1 ? "You all want this one" : `You all want ${together.length} of these`) : "Nothing you all want yet"}</h1>
      <p>${alone ? "Now send it to whoever is watching. Once they've voted, their link shows what you all want." : `${esc(names(people))} voted${together.length ? "" : ". The closest are below"}.`}</p></div>
    <button class="btn primary lg block" id="n-send">${ICON.send} ${alone ? "Send it to your friends" : "Send the votes back"}</button>
    ${S.me || playName() ? "" : nameFieldHTML()}
    ${!alone && together.length > 1 ? `<button class="btn block" id="n-draw">${ICON.sparkle} Pick one for us</button>` : ""}
    ${together.length ? `<div class="picks" id="n-picks">${together.map(({ id }) => `<a ${toFilm(id)} aria-label="${esc(titleYear(film(id)))}">${posterHTML(film(id))}<b>${esc(film(id).title)}</b><small>${yearText(film(id))}</small></a>`).join("")}</div>` : ""}
    ${others.length ? `<section class="section"><div class="section-head"><h2>Some of you do</h2></div>${others.map(row).join("")}</section>` : ""}
    <div class="row-c"><button class="btn" id="n-again">${ICON.undo} Vote again</button><a class="btn" href="#/night">${ICON.plus} New movie night</a></div>
  </div>`;
  bindNameField();
  $("#n-send").addEventListener("click", () => {
    const mine = votes.map((v) => (v.key === playKey() ? { ...v, name: myName() } : v));
    send({ text, url: linkTo("night", `${packFilms(ids)}/${packVotes(mine)}`) });
  });
  $("#n-again").addEventListener("click", () => { vote(view, ids, votes.filter((v) => v.key !== playKey())); scrollTo(0, 0); });
  $("#n-draw")?.addEventListener("click", async (e) => {
    const cards = [...$("#n-picks").children];
    const win = Math.floor(Math.random() * cards.length);
    e.currentTarget.disabled = true;
    // The mark runs over the films, slower and slower, and stops on one.
    const steps = reduced() ? 0 : cards.length * 2 + win;
    for (let i = 0; i <= steps; i++) {
      const at = steps ? cards[i % cards.length] : cards[win];
      cards.forEach((c) => c.classList.toggle("lit", c === at));
      if (steps && i < steps) await new Promise((r) => setTimeout(r, 70 + 260 * (i / steps) ** 3));
    }
    if (!$("#n-draw")) return;
    $("#n-draw").disabled = false;
    $("#n-draw").innerHTML = `${ICON.repeat} Tonight: ${esc(film(together[win].id).title)}. Pick again`;
    cards[win].scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
  });
}

