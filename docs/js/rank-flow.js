import { $, esc, ICON, toast, debounce, today } from "./util.js";
import { film, ensureFilms, filmCount } from "./films.js";
import { searchAll } from "./tail.js";
import { BUCKETS, ORDER } from "./model.js";
import { S, scoreOf, rankedCount, commitRanking, updateDetails, post, canKeep, rememberReturn } from "./state.js";
import { posterHTML, openLayer, closeLayer, openModal, closeModal, scoreHTML, reduceMotion, thisDevice, yearText } from "./ui.js";
import { detailsFormHTML, readDetails, bindWhereChips, recommendFor } from "./film-sheet.js";

let F = null;
// "Rank all, one by one": films still waiting after the current one, and how many the run started with.
let queue = [];
let queueTotal = 0;

export function startQueue(ids) {
  if (!ids.length) return;
  queue = ids.slice(1);
  queueTotal = ids.length;
  startRank(ids[0]);
}

let onDone = null;

export const flowActive = () => !!F;
export function setFlowDoneHandler(fn) { onDone = fn; }

export async function startRank(id) {
  if (film(id).missing) {
    await ensureFilms([id]);
    if (film(id).missing) {
      toast("Couldn't load that film. Check your connection and try again.");
      if (queue.length) return startRank(queue.shift());
      queueTotal = 0;
      return closeLayer("#flow");
    }
  }
  const place = scoreOf(id);
  // `list`: the chosen group without this film. Nothing changes in the lists themselves before the end.
  F = { id, wasRanked: !!place, prevBucket: place?.b ?? null, step: "feel", bucket: null, list: [], lo: 0, hi: 0, history: [], comps: 0, max: 0, busy: false, against: [] };
  openLayer("#flow", "");
  render();
}

export function cancelRank() {
  if (!F) return;
  queue = [];
  queueTotal = 0;
  // Ranked already (Back was pressed on the result): it counts, and so does what was typed below it.
  if (F.step === "done") return complete();
  F = null;
  closeLayer("#flow");
}

// Leaves this film for later and moves on to the next one in the queue.
function skipInQueue() {
  if (!F) return;
  F = null;
  if (queue.length) return startRank(queue.shift());
  queueTotal = 0;
  closeLayer("#flow");
}

function chooseBucket(b) {
  F.bucket = b;
  F.lo = 0;
  F.list = S.lists[b].filter((id) => id !== F.id);
  F.hi = F.list.length;
  F.max = Math.ceil(Math.log2(F.hi + 1));
  F.step = "duel";
  if (F.lo >= F.hi) return finish();
  render();
}

function pick(newIsBetter, tie = false) {
  if (!F || F.busy || F.step !== "duel") return;
  const mid = (F.lo + F.hi) >> 1;
  F.history.push([F.lo, F.hi]);
  F.against.push(F.list[mid]);
  F.comps++;
  if (tie) F.lo = F.hi = mid + 1;
  else if (newIsBetter) F.hi = mid;
  else F.lo = mid + 1;
  const next = () => (F.lo >= F.hi ? finish() : render());
  if (tie) return next();
  const flow = F;
  F.busy = true;
  navigator.vibrate?.(8);
  $(newIsBetter ? "#pick-new" : "#pick-old")?.classList.add("chosen");
  $(newIsBetter ? "#pick-old" : "#pick-new")?.classList.add("lost");
  // Only continue if this is still the same ranking (it may have been closed in the meantime).
  setTimeout(() => { if (F === flow) { F.busy = false; next(); } }, 260);
}

function undo() {
  if (!F.history.length) {
    F.step = "feel";
    return render();
  }
  [F.lo, F.hi] = F.history.pop();
  F.against.pop();
  F.comps--;
  render();
}

function finish() {
  commitRanking({ filmId: F.id, bucket: F.bucket, list: F.list, index: F.lo });
  F.step = "done";
  if (!F.wasRanked && !S.entries.get(F.id).watched_on) updateDetails(F.id, { watched_on: today() });
  render();
  navigator.vibrate?.([12, 40, 18]);
}

const saveForm = () => { const form = $("#flow #details"); if (F?.step === "done" && form) updateDetails(F.id, readDetails(form)); };
// The post in the feed waits for the note; one that was never finished goes out when the page is left.
function announce(f) {
  if (f.wasRanked && f.prevBucket === f.bucket) return;
  const s = scoreOf(f.id);
  if (s) post("ranked", f.id, { bucket: s.b, score: s.score, note: S.entries.get(f.id)?.note || "" });
}
addEventListener("pagehide", () => {
  if (F?.step !== "done" || F.told) return;
  saveForm();
  F.told = true;
  announce(F);
});

function complete(next = null) {
  if (!F) return;
  saveForm();
  const f = F;
  // In "Rank all, one by one" the ranking screen stays open and moves straight to the next film.
  const continuing = next !== "another" && queue.length > 0;
  F = null;
  if (!continuing) closeLayer("#flow");
  if (!f.told) announce(f);
  onDone?.(f.id);
  if (next === "another") { queue = []; queueTotal = 0; quickAdd(); }
  else if (continuing) startRank(queue.shift());
  else queueTotal = 0;
}

function render() {
  const el = $("#flow");
  if (!F) return;
  const f = film(F.id);
  const stepLabel = (queueTotal ? `Film ${queueTotal - queue.length} of ${queueTotal} · ` : "") + { feel: "Step 1 of 2", duel: "Step 2 of 2", done: "Ranked" }[F.step];
  const top = `<div class="flow-top"><span class="step">${stepLabel}</span>
    <button class="close" style="position:static" data-act="${F.step === "done" ? "flow-done" : "flow-cancel"}" aria-label="Close">${ICON.close}</button></div>`;
  let body = "";
  if (F.step === "feel") {
    body = `<div class="feel-poster">${posterHTML(f)}</div><h2>How was ${esc(f.title)}?</h2>
      <p class="sub">${F.wasRanked ? "Re-ranking from scratch. " : ""}Go with your gut.</p>
      <div class="center"><div class="feels">${ORDER.map((b, i) => `<button class="feel ${b}" data-act="feel" data-b="${b}"><i>${BUCKETS[b].icon}</i>${BUCKETS[b].label}<small>${BUCKETS[b].hint}</small><kbd>${i + 1}</kbd></button>`).join("")}</div></div>
      ${queueTotal ? `<div class="flow-foot"><button class="btn ghost sm" data-act="queue-skip">Skip for now</button></div>` : ""}`;
  } else if (F.step === "duel") {
    const mid = (F.lo + F.hi) >> 1;
    const opp = film(F.list[mid]);
    const dots = Array.from({ length: F.max }, (_, i) => `<i class="${i < F.comps ? "on" : ""}"></i>`).join("");
    body = `<h2>Which did you like more?</h2><p class="sub keys">Or press ← →</p>
      <div class="center"><div class="duel">
        <button class="pick" id="pick-new" data-act="pick-new">${posterHTML(f, "l")}<div class="t">${esc(f.title)}</div><div class="y">${yearText(f)}</div><span class="new">New</span></button>
        <div class="vs">VS</div>
        <button class="pick" id="pick-old" data-act="pick-old">${posterHTML(opp, "l")}<div class="t">${esc(opp.title)}</div><div class="y">${opp.year ? `${opp.year} · ` : ""}your ${scoreOf(opp.id).score.toFixed(1)}</div></button>
      </div><div class="dots" role="img" aria-label="Comparison ${F.comps + 1} of about ${F.max}">${dots}</div></div>
      <div class="flow-foot"><button class="btn ghost sm" data-act="undo">${ICON.undo} Back</button><button class="btn sm" data-act="tie">Too close to call</button></div>`;
  } else {
    const s = scoreOf(F.id);
    const beat = F.against.filter((id) => scoreOf(id).overall > s.overall).map((id) => film(id).title);
    body = `<div class="reveal">
      <div class="big-score ${s.b}" id="big-score">${s.score.toFixed(1)}</div>
      <h2 class="mt-0">${esc(f.title)}</h2>
      <p class="rank"><b>#${s.overall}</b> of ${rankedCount()} in your list · ${BUCKETS[s.b].short}${F.comps ? ` · ${F.comps} pick${F.comps === 1 ? "" : "s"}` : ""}</p>
      ${beat.length ? `<p class="beat">Ranked above ${beat.slice(0, 2).map(esc).join(" and ")}${beat.length > 2 ? ` and ${beat.length - 2} more` : ""}</p>` : ""}
      ${S.me ? "" : `<p class="kept">Kept on this ${thisDevice()}. <a href="#/welcome" data-act="flow-join">Create an account</a> to have it everywhere.</p>`}
      <div class="reveal-details">${detailsFormHTML(S.entries.get(F.id))}</div>
      <div class="flow-foot"><button class="btn" data-act="flow-another">${ICON.plus} Rank another</button><button class="btn primary" data-act="flow-done">${queue.length ? `Next film ${ICON.chevron}` : "Done"}</button></div></div>`;
  }
  el.innerHTML = `<div class="flow-in">${top}${body}</div>`;
  el.scrollTop = 0;
  // Each step replaces the screen; put keyboard focus on its first choice.
  el.querySelector(".feel, #pick-new, .flow-foot .btn.primary")?.focus({ preventScroll: true });
  if (F.step === "done") {
    const form = $("#flow #details");
    bindWhereChips(form, saveForm);
    // Kept as it is typed, so nothing depends on "Done" being pressed.
    form.addEventListener("input", saveForm);
    form.addEventListener("submit", (e) => e.preventDefault());
    countUp($("#big-score"), scoreOf(F.id).score);
  }
}

// The score counts up to its value as the result appears. The final text is already in place,
// so nothing depends on the animation finishing.
function countUp(el, to) {
  if (!el || reduceMotion()) return;
  const from = Math.max(0, to - 2.5);
  const t0 = performance.now();
  const tick = (now) => {
    if (!el.isConnected) return;
    const p = Math.min(1, (now - t0) / 650);
    el.textContent = (from + (to - from) * (1 - Math.pow(1 - p, 3))).toFixed(1);
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function flowAction(name, el) {
  switch (name) {
    case "feel": return chooseBucket(el.dataset.b);
    case "pick-new": return pick(true);
    case "pick-old": return pick(false);
    case "tie": return pick(false, true);
    case "undo": return undo();
    case "flow-cancel": return cancelRank();
    case "flow-done": return complete();
    case "flow-join": { const id = F.id; complete(); rememberReturn(`#/film/${id}`); location.hash = "#/welcome"; return; }
    case "flow-another": return complete("another");
    case "queue-skip": return skipInQueue();
  }
}

export function flowKey(e) {
  if (!F) return false;
  if (e.key === "Escape") { F.step === "done" ? complete() : cancelRank(); return true; }
  if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return true;
  if (F.step === "feel" && ["1", "2", "3"].includes(e.key)) chooseBucket(ORDER[Number(e.key) - 1]);
  else if (F.step === "duel" && e.key === "ArrowLeft") pick(true);
  else if (F.step === "duel" && e.key === "ArrowRight") pick(false);
  return true;
}

// ---------- Quick add: search any film and rank it ----------
export function quickAdd() {
  const dlg = openModal(`<h2 class="dlg-title">Rank a film</h2>
    <div class="searchbar">${ICON.search}<input id="qa" type="search" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Search films to rank" placeholder="Search ${filmCount().toLocaleString()} films" autocomplete="off"></div>
    <div class="qa-results" id="qa-results"></div>
    <a class="qa-bulk" href="#/lists/torank" data-act="modal-close-nav">${ICON.list}<span><b>Add a list</b><small>Paste it, or bring it from Letterboxd or IMDb</small></span>${ICON.chevron}</a>`, { wide: true });
  const input = dlg.querySelector("#qa");
  const out = dlg.querySelector("#qa-results");
  // Before typing: a fresh, personalized set every time the box opens (and on Shuffle).
  let suggestions = recommendFor(12);
  let stop = null;
  const draw = () => {
    stop?.();
    const q = input.value.trim();
    if (!q) return show(suggestions, "done", "");
    stop = searchAll({ q }, (films, state) => { if (out.isConnected) show(films.slice(0, 30), state, q); });
  };
  const show = (films, state, q) => {
    const held = out.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    out.innerHTML = (q ? "" : `<div class="qa-head"><p class="muted qa-hint">Suggested</p><button type="button" class="btn sm ghost" id="qa-shuffle">${ICON.repeat} Shuffle</button></div>`) + (films.length
      ? films.map((f) => {
          const s = scoreOf(f.id);
          return `<button class="qa-row" data-act="qa-pick" data-id="${f.id}">${posterHTML(f, "s")}<span><b>${esc(f.title)}</b><small>${[yearText(f), s ? "in your list" : ""].filter(Boolean).join(" · ")}</small></span>${s ? scoreHTML(s.score) : `<span class="qa-go">${ICON.rank}</span>`}</button>`;
        }).join("")
      : `<p class="muted qa-hint">${state === "more" ? "Searching…" : state === "partial" ? "No match among the best-known films, and the full catalogue can't be reached right now." : `No films match “${esc(q)}”.`}</p>`);
    if (held) out.querySelector(`[data-id="${held}"]`)?.focus();
  };
  input.addEventListener("input", debounce(draw, 120));
  out.addEventListener("click", (e) => {
    if (!e.target.closest("#qa-shuffle")) return;
    suggestions = recommendFor(12);
    draw();
  });
  draw();
}

export function quickPick(id) {
  closeModal();
  startRank(id);
}

/** For what needs an account (following, comments, recommending). */
export function requireMe() {
  if (S.me) return true;
  if (S.trouble) toast("Your account can't be reached right now. Try again in a minute.");
  else { toast("That needs an account"); rememberReturn(location.hash); location.hash = "#/welcome"; }
  return false;
}
/** For ranking and saving, which a visitor can do too: it stays in this browser until they have an account. */
export function requireKeep() {
  if (canKeep()) return true;
  if (S.join) { toast("Join Movi first"); return false; }
  return requireMe();
}
