// The Daily Five: five head-to-heads a day, the same for everyone. Picks stay in this browser; a link takes them to a
// friend, who plays the same five first and then sees where the two of them agree. See play.js for the links.
import { $, esc, ICON } from "../util.js";
import { film, ensureFilms, artwork } from "../films.js";
import { posterHTML, titleYear, yearText, problemHTML, whenShown } from "../ui.js";
import { PAIRS, todayNumber, themeOf, dateOfDay, pairsOf, validPicks, agreement, dailyStreak, dailyDays, saveDaily, dailyFriends, saveFriend, unpackName, packName, playName } from "../play.js";
import { linkTo, myName, send, nameFieldHTML, bindNameField } from "../share.js";
import { S } from "../state.js";

let table = null;
/** The pairs of every day, asked for as early as possible. */
export const loadDaily = () => (table ||= fetch(document.getElementById("start-films").dataset.daily, { cache: "force-cache" })
  .then((res) => { if (!res.ok) throw new Error(`daily.json ${res.status}`); return res.json(); })
  .catch((e) => { table = null; throw Object.assign(e, { code: "unavailable" }); }));
const begun = {};        // day -> picks so far, for whoever looks at something else in between

const dateText = (n, options = { weekday: "long", day: "numeric", month: "long" }) => dateOfDay(n).toLocaleDateString(undefined, { ...options, timeZone: "UTC" });
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export async function renderDaily(view, args = []) {
  const today = todayNumber();
  const asked = Number(args[0]);
  // (A friend further east may be a day ahead.)
  const n = Number.isInteger(asked) && asked >= 1 && asked <= today + 1 ? asked : today;
  const theirs = asked === n ? validPicks(args[1]) : null;
  if (theirs) {
    const name = unpackName(args[2]) || "A friend";
    if (!(name === myName() && dailyDays()[n] === theirs)) saveFriend(n, name, theirs);
  }
  const pairs = pairsOf(n, await loadDaily());
  await ensureFilms(pairs.flat(), 10);
  if (!view.isConnected) return;
  if (pairs.flat().some((id) => film(id).missing)) { view.innerHTML = problemHTML({ code: "unavailable" }, { title: "Today's films couldn't be loaded" }); return; }
  if (dailyDays()[n]) showResult(view, n, pairs); else play(view, n, pairs);
}

// ---------- Playing ----------
function play(view, n, pairs) {
  let picks = begun[n] || "";
  const friends = dailyFriends(n);
  view.innerHTML = `<div class="play ${friends.length ? "invited" : ""}">
    <div class="play-head"><h1>Daily Five</h1><p>${esc(themeOf(n))} · ${esc(dateText(n))}</p></div>
    ${friends.length ? `<div class="banner accent">${ICON.users}<span><b>${esc(friends.at(-1).name)}</b> has picked. Your turn.</span></div>` : ""}
    <div class="d-dots" id="d-dots"></div>
    <h2 class="ask" id="d-ask">Which do you like more?</h2>
    <div class="d-pair" id="d-duel"></div>
    <div class="d-acts"><button class="btn icon ghost" id="d-undo" aria-label="Back to the last pair">${ICON.undo}</button><button class="btn" data-pick="2">Haven't seen them</button></div>
  </div>`;
  const root = view.firstElementChild;
  const duel = $("#d-duel");
  const draw = () => {
    const pair = pairs[picks.length].map(film);
    $("#d-dots").innerHTML = pairs.map((_, i) => `<i class="${i < picks.length ? "done" : i === picks.length ? "now" : ""}"></i>`).join("") + `<span class="sr-only" role="status">Pair ${picks.length + 1} of ${PAIRS}</span>`;
    $("#d-undo").style.visibility = picks.length ? "" : "hidden";
    duel.innerHTML = pair.map((f, i) => `<button class="dpick" data-pick="${i}" aria-label="${esc(titleYear(f))}">${posterHTML(f)}<b>${esc(f.title)} <small>${yearText(f)}</small></b></button>`).join('<span class="d-or">or</span>');
    fetchNext();
  };
  // The next pictures come once these two are on the screen.
  const fetchNext = async () => {
    await whenShown(duel);
    for (const id of pairs[picks.length + 1] || []) {
      const url = artwork(film(id))?.url;
      if (url) Object.assign(new Image(), { referrerPolicy: "no-referrer", src: url });
    }
  };
  const pick = async (choice) => {
    if (root.classList.contains("busy")) return;
    root.classList.add("busy");
    if (!reduced()) {
      if (choice !== "2") duel.querySelectorAll(".dpick").forEach((b) => b.classList.add(b.dataset.pick === choice ? "won" : "lost"));
      else duel.classList.add("skipped");
      await new Promise((r) => setTimeout(r, 300));
    }
    duel.classList.remove("skipped");
    root.classList.remove("busy");
    picks = begun[n] = picks + choice;
    if (picks.length < PAIRS) return draw();
    delete begun[n];
    saveDaily(n, picks);
    if (!root.isConnected) return;
    showResult(view, n, pairs);
    scrollTo(0, 0);
  };
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (b) return void pick(b.dataset.pick);
    if (e.target.closest("#d-undo") && picks) { picks = begun[n] = picks.slice(0, -1); draw(); }
  });
  const key = (e) => {
    if (!root.isConnected) return document.removeEventListener("keydown", key);
    if (!$("#sheet").hidden || !$("#modal").hidden || !$("#flow").hidden) return;
    const choice = { ArrowLeft: "0", ArrowRight: "1" }[e.key];
    if (choice) pick(choice);
  };
  document.addEventListener("keydown", key);
  const pics = () => (root.isConnected ? fetchNext() : document.removeEventListener("movi:posters", pics));
  document.addEventListener("movi:posters", pics);
  draw();
}

// ---------- Afterwards ----------
function untilTomorrow() {
  const now = new Date();
  const left = Math.max(1, Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 60000));
  return left >= 60 ? `${Math.floor(left / 60)} h ${left % 60} min` : `${left} min`;
}
const titleOf = ([a, b], pick) => film(pick === "0" ? a : b).title;

function showResult(view, n, pairs) {
  const days = dailyDays(), mine = days[n], today = todayNumber();
  const friends = dailyFriends(n).map((f) => ({ ...f, ...agreement(mine, f.picks) })).reverse();
  const first = friends[0];
  const streak = dailyStreak(days, today);
  const row = (pair, i) => {
    const p = mine[i];
    const thumb = (id, k) => `<button class="dthumb ${p === "2" ? "" : p === String(k) ? "won" : "lost"}" data-film="${id}" aria-label="${esc(titleYear(film(id)))}">${posterHTML(film(id), "s")}</button>`;
    const them = friends.map((f) => {
      const t = f.picks[i], same = p !== "2" && t === p;
      return `<span class="tag ${same ? "same" : ""}">${esc(f.name)}: ${t === "2" ? "hasn't seen them" : same ? "same" : esc(titleOf(pair, t))}</span>`;
    }).join("");
    return `<li>${thumb(pair[0], 0)}${thumb(pair[1], 1)}<div><b>${p === "2" ? "Haven't seen them" : esc(titleOf(pair, p))}</b><small>${p === "2" ? `${esc(film(pair[0]).title)}, ${esc(film(pair[1]).title)}` : `over ${esc(titleOf(pair, p === "0" ? "1" : "0"))}`}</small>${them ? `<div class="them">${them}</div>` : ""}</div></li>`;
  };
  // The last seven days: a missed one can still be played.
  const week = Array.from({ length: 7 }, (_, i) => today - 6 + i).filter((d) => d >= 1);
  const day = (d) => `<a href="#/daily/${d}" class="${days[d] ? "done" : ""} ${d === n ? "now" : ""}" aria-label="${esc(dateText(d))}, ${days[d] ? "played" : "not played"}"><small>${esc(dateText(d, { weekday: "short" }))}</small>${days[d] ? ICON.check : `<i>${dateOfDay(d).getUTCDate()}</i>`}</a>`;
  view.innerHTML = `<div class="play">
    <div class="play-head"><h1>${first ? (first.both ? `You and ${esc(first.name)} agree on ${first.same} of ${first.both}` : `You and ${esc(first.name)} have no pair in common`) : n === today ? "That's your five" : `Your five of ${esc(dateText(n, { weekday: "long" }))}`}</h1><p>${esc(themeOf(n))} · ${esc(dateText(n))}</p></div>
    <button class="btn primary lg block" id="d-send">${ICON.send} ${first ? `Send ${esc(first.name === "A friend" ? "yours" : `${first.name} yours`)}` : "See if a friend agrees"}</button>
    ${S.me || playName() ? "" : nameFieldHTML()}
    ${friends.length > 1 ? `<p class="muted center-t">${friends.slice(1).map((f) => `${esc(f.name)}: ${f.same} of ${f.both}`).join(" · ")}</p>` : ""}
    <ol class="dlist">${pairs.map(row).join("")}</ol>
    <p class="muted small center-t">Tap a film to rank it or save it.</p>
    <div class="panel-card streak"><span class="flame ${streak ? "on" : ""}">${ICON.flame}</span><div><b>${streak === 1 ? "Day one of your streak" : streak ? `${streak} days in a row` : "No streak yet"}</b><small>${days[today] ? `Tomorrow: ${esc(themeOf(today + 1))}, in <span id="d-left">${untilTomorrow()}</span>` : `Today's five are waiting: ${esc(themeOf(today))}`}</small></div>
      ${days[today] ? "" : `<a class="btn sm primary" href="#/daily">Play</a>`}
      ${week.length > 1 ? `<nav class="week-days" aria-label="The last days">${week.map(day).join("")}</nav>` : ""}</div>
    <div class="row-c"><a class="btn" href="#/night">${ICON.popcorn} Plan a movie night</a><a class="btn" href="#/discover">${ICON.compass} Find films</a></div>
  </div>`;
  $("#d-send").addEventListener("click", () => {
    const text = first ? `Movi Daily Five: we agree on ${first.same} of ${first.both}. My picks:` : `Movi Daily Five, ${themeOf(n).toLowerCase()}: I've picked mine. Do we agree?`;
    send({ text, url: linkTo("daily", `${n}/${mine}/${packName(myName())}`) });
  });
  bindNameField();
  const tick = setInterval(() => { const el = $("#d-left"); if (el) el.textContent = untilTomorrow(); else clearInterval(tick); }, 30000);
}
