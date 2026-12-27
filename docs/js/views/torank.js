// "To rank": paste every movie you've watched, confirm the matches, then rank them whenever you like.
import { $, esc, ICON, toast, timeAgo, debounce, linkIn } from "../util.js";
import { film } from "../films.js";
import { searchAll } from "../tail.js";
import { api } from "../api/index.js";
import { S, addBacklog, addWatchlist, inBacklog, isWatch, scoreOf, LIST_MAX } from "../state.js";
import { posterHTML, cardHTML, emptyHTML, spinnerHTML, drawInParts, yearText, titleYear } from "../ui.js";
import { matchTitles, findTitle } from "../matcher.js";

const EXAMPLE = "karate kid, star wars 1, star wars 2, harry potter";
let draft = "";
let review = null;
let usedAi = false;
let aiNote = "";
let owner = null;
let brought = null;      // what a file from another site held: {from, seen, want: ids, rated, have, lost: titles, later, skipped, addSeen, addWant}

// What reads a file from another site: here by the time somebody has found theirs.
let reader = null;
const loadReader = () => (reader ||= import("../bring.js").catch((e) => { reader = null; throw e; }));

export function renderToRank(body) {
  loadReader().catch(() => {});
  // A typed list belongs to whoever typed it; start clean after a sign-out or account switch.
  if (owner !== S.me?.id) {
    owner = S.me?.id;
    clearReview();
  }
  const live = api.mode !== "demo";
  body.innerHTML = `
    <section class="panel-card bulk">
      <h2>Add films you've seen</h2>
      <p class="muted">One per line or separated by commas. Rough titles are fine.${live ? " Movi's AI works out which films you mean." : ""}</p>
      <textarea id="bulk-text" class="note bulk-text" rows="5" autocorrect="off" spellcheck="false" aria-label="Films you've seen" placeholder="${esc(EXAMPLE)}">${esc(draft)}</textarea>
      <div class="bulk-acts"><button class="btn ${S.backlog.length ? "" : "primary"}" data-act="bulk-match">${ICON.sparkle} Find films</button><span class="muted small" id="bulk-count"></span></div>
      <div class="bring"><span><b>Coming from Letterboxd or IMDb?</b><small>Drop the file you exported there, or choose it. Letterboxd: Settings, Data, Export your data. IMDb: Your ratings, Export.</small></span>
        <button class="btn" type="button" id="bring-pick">${ICON.plus} Choose file</button><input type="file" id="bring-file" accept=".zip,.csv,text/csv,application/zip" multiple hidden></div>
      <div id="bulk-review"></div>
    </section>
    ${S.backlog.length ? `<div class="list-head mt-5"><div><h2 class="h2m flush">To rank · ${S.backlog.length}</h2></div>
      <button class="btn primary" data-act="rank-queue">${ICON.rank} Rank all</button></div>
      <div class="grid quick mt-4" id="to-rank"></div>`
    : `<div class="mt-5">${emptyHTML({ title: "Nothing to rank", text: "Films you add above wait here." })}</div>`}
`;
  const ta = $("#bulk-text");
  const count = () => { const n = ta.value.split(/[\n,;]+/).filter((x) => x.trim()).length; $("#bulk-count").textContent = n ? `${n} title${n === 1 ? "" : "s"}` : ""; };
  ta.addEventListener("input", () => { draft = ta.value; count(); });
  count();
  if (S.backlog.length) drawInParts($("#to-rank"), S.backlog, (b) => cardHTML(film(b.film_id), {
    label: `Added ${timeAgo(b.created_at)}`,
    acts: `<div class="acts"><button data-act="rank" data-id="${b.film_id}">Rank</button><button data-act="unbacklog" data-id="${b.film_id}">Remove</button></div>`,
  }), { height: 100 });
  const chosen = $("#bring-file");
  $("#bring-pick").addEventListener("click", () => chosen.click());
  chosen.addEventListener("change", () => { const files = [...chosen.files]; chosen.value = ""; if (files.length) bring((m) => m.readFiles(files)); });
  if (brought) drawBrought(); else if (review) drawReview();
}

// ---------- A file from Letterboxd or IMDb ----------
// Dropped anywhere on the page: a near miss would otherwise make the browser leave Movi and show the file.
for (const name of ["dragenter", "dragover", "dragleave", "drop"]) document.addEventListener(name, (e) => {
  const box = document.querySelector(".bulk");
  if (!box || !e.dataTransfer?.types.includes("Files")) return;
  e.preventDefault();
  if (name !== "dragleave" || !e.relatedTarget) box.classList.toggle("dropping", name === "dragenter" || name === "dragover");
  if (name !== "drop") return;
  // (What was dropped can only be taken hold of right now.)
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean), files = [...e.dataTransfer.files];
  bring(async (m) => m.readFiles(entries.some((x) => x.isDirectory) ? await m.filesIn(entries) : files));
});

let bringing = 0;
/** `read` gets bring.js and gives what the file holds. Titles there are exact and have a year, so the AI isn't asked. */
async function bring(read) {
  const turn = ++bringing, still = () => turn === bringing && $("#bulk-review");
  const say = (html) => { if (still()) $("#bulk-review").innerHTML = html; };
  review = brought = null;
  say(spinnerHTML("Reading the file…"));
  let got;
  try { got = await read(await loadReader()); } catch (e) { return say(`<p class="banner mt-4" role="alert">${esc(e?.message || "That file can't be read.")}</p>`); }
  const total = got.seen.length + got.want.length;
  if (!total) return say(`<p class="banner mt-4" role="alert">That file has no films in it.</p>`);
  const out = { from: got.from, seen: [], want: [], rated: got.seen.some((f) => f.rating), have: 0, lost: [], later: 0, skipped: got.skipped, addSeen: true, addWant: true };
  const taken = new Set();
  let n = 0, told = performance.now();
  const look = async (rows, into) => {
    const ids = [];
    let k = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (k < rows.length && still()) {
        const at = k++;
        try { ids[at] = await findTitle(rows[at]); if (ids[at] == null) out.lost.push(titleYear(rows[at])); } catch { out.later++; }
        n++;
        if (performance.now() - told > 120) { say(spinnerHTML(`Finding films… ${n.toLocaleString()} of ${total.toLocaleString()}`)); await new Promise((r) => setTimeout(r)); told = performance.now(); }
      }
    }));
    ids.forEach((id, at) => {
      if (id == null || taken.has(id)) return;
      taken.add(id);
      if (scoreOf(id) || inBacklog(id) || (into === out.want && isWatch(id))) out.have++;
      else into.push([id, rows[at].rating || 0]);
    });
  };
  await look(got.seen, out.seen);
  await look(got.want, out.want);
  if (!still()) return;
  // Best rated first, and the better known of two: those are the ones to rank first.
  out.seen = out.seen.sort((a, b) => b[1] - a[1] || film(b[0]).pop - film(a[0]).pop).map((x) => x[0]);
  out.want = out.want.map((x) => x[0]);
  brought = out;
  drawBrought();
  $(".brought").scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

const films = (n) => `${n.toLocaleString()} film${n === 1 ? "" : "s"}`;
function drawBrought() {
  const box = $("#bulk-review"), b = brought;
  if (!box || !b) return;
  const n = (b.addSeen ? b.seen.length : 0) + (b.addWant ? b.want.length : 0);
  const line = (key, count, what) => (count ? `<label class="mseries"><input type="checkbox" data-bring="${key}" ${b[key] ? "checked" : ""}><span>${what}</span></label>` : "");
  const show = [...b.seen, ...b.want].slice(0, 12);
  const left = [b.have && `${films(b.have)} already in your lists`, b.skipped && (b.skipped === 1 ? "1 series, episode or game left out" : `${b.skipped.toLocaleString()} series, episodes and games left out`), b.later && `${films(b.later)} couldn't be looked up right now: bring the file again later`].filter(Boolean);
  box.innerHTML = `<div class="brought"><h3>${n || show.length ? `Found ${films(b.seen.length + b.want.length)}` : "Nothing new"}${b.from ? ` from ${b.from}` : ""}</h3>
    ${show.length ? `<div class="brought-pics">${show.map((id) => `<button class="mposter" data-film="${id}" aria-label="${esc(film(id).title)}">${posterHTML(film(id), "s")}</button>`).join("")}</div>` : ""}
    ${line("addSeen", b.seen.length, `<b>${films(b.seen.length)}</b> you've seen, to To rank${b.rated && b.seen.length > 1 ? ", best rated first" : ""}`)}
    ${line("addWant", b.want.length, `<b>${films(b.want.length)}</b> you want to see, to your Watchlist`)}
    ${left.length ? `<p class="muted small">${left.join(" · ")}</p>` : ""}
    ${b.lost.length ? `<details><summary>${films(b.lost.length)} not on Movi</summary><p class="muted small">${b.lost.map(esc).join(" · ")}</p></details>` : ""}
    <div class="bulk-acts">${show.length ? `<button class="btn primary" data-act="bulk-add" ${n ? "" : "disabled"}>${ICON.plus} Add ${films(n)}</button>` : ""}<button class="btn ghost" data-act="bulk-clear">Start over</button></div></div>`;
  box.querySelectorAll("[data-bring]").forEach((c) => c.addEventListener("change", () => { b[c.dataset.bring] = c.checked; drawBrought(); box.querySelector(`[data-bring="${c.dataset.bring}"]`)?.focus(); }));
}

export async function runMatch() {
  const ta = $("#bulk-text");
  const text = ta?.value.trim();
  if (!text) { toast("Type at least one film"); ta?.focus(); return; }
  // The link that holds a whole list (views/keep.js) fits in here too.
  const link = linkIn(text);
  if (link) { location.hash = `#/keep/${link}`; return; }
  draft = text;
  // The inside of such a file, copied and pasted.
  const m = await loadReader().catch(() => null);
  if (m?.isExport(text)) return bring((x) => x.readText(text));
  bringing++;
  brought = null;
  const box = $("#bulk-review");
  box.innerHTML = spinnerHTML("Finding films…");
  const res = await matchTitles(text, { useAi: api.mode !== "demo" });
  review = res.items;
  usedAi = res.usedAi;
  // The AI step has a daily limit; when it's reached the built-in matching still does the job.
  aiNote = res.asked && !usedAi && api.matchError ? api.matchError : "";
  drawReview();
}

function drawReview() {
  const box = $("#bulk-review");
  if (!box || !review) return;
  const chosen = new Set();
  const rows = review.map((it, i) => {
    const f = it.film != null ? film(it.film) : null;
    const dup = f && chosen.has(f.id);
    if (f && it.include) chosen.add(f.id);
    const s = f ? scoreOf(f.id) : null;
    const queued = f && S.backlog.some((b) => b.film_id === f.id);
    const status = s ? `<span class="tag">Already ranked ${s.score.toFixed(1)}</span>` : queued ? `<span class="tag">In To rank</span>` : dup ? `<span class="tag">Duplicate</span>` : "";
    const alts = it.alts.map((id) => film(id)).filter(Boolean);
    const series = it.series.map((id) => film(id)).filter(Boolean);
    return `<div class="match-row ${!f || (it.include && !s && !queued && !dup) ? "" : "off"}" data-i="${i}">
      ${f ? `<button class="mposter" data-film="${f.id}" aria-label="${esc(f.title)}">${posterHTML(f, "s")}</button>` : `<span class="mposter none">?</span>`}
      <div class="minfo">
        <div class="mtitle">${f ? `<b>${esc(f.title)}</b> <span class="muted">${yearText(f)}</span> ${status}` : `<b>No match</b> <span class="muted">Search below or skip it</span>`}</div>
        <small>You typed “${esc(it.text)}”${f ? ` · <button type="button" class="linkish" data-change="${i}" aria-expanded="${!!it.open}">${it.open ? "Done" : "Change"}</button>` : ""}</small>
        ${!f || it.open ? `<div class="mfix">
          ${alts.length ? `<select class="malt" data-i="${i}" aria-label="Pick a different film"><option value="">${f ? "Pick another…" : "Did you mean…"}</option>${alts.map((a) => `<option value="${a.id}">${esc(titleYear(a))}</option>`).join("")}</select>` : ""}
          <div class="msearch"><input type="search" class="msq" enterkeyhint="search" autocorrect="off" data-i="${i}" aria-label="Search films" placeholder="Search films" autocomplete="off"><div class="msr" data-i="${i}"></div></div>
        </div>` : ""}
        ${series.length ? `<label class="mseries"><input type="checkbox" data-series="${i}" ${it.addSeries ? "checked" : ""}><span>Also add the other ${series.length} in the series <span class="muted">· ${esc(series.slice(0, 3).map((x) => x.title).join(", "))}${series.length > 3 ? "…" : ""}</span></span></label>` : ""}
      </div>
      ${f ? `<label class="mtoggle" title="Include"><input type="checkbox" data-include="${i}" ${it.include && !s && !queued && !dup ? "checked" : ""} ${s || queued || dup ? "disabled" : ""}></label>` : ""}
    </div>`;
  });
  const ids = collectIds();
  box.innerHTML = `<div class="review-head"><b>${review.filter((it) => it.film != null).length} of ${review.length} matched</b>${usedAi ? `<span class="tag ai">${ICON.sparkle} Matched with AI</span>` : ""}</div>
    ${aiNote ? `<p class="muted small">${esc(aiNote)} Matched without AI this time.</p>` : ""}
    <div class="match-list">${rows.join("")}</div>
    <div class="bulk-acts"><button class="btn primary" data-act="bulk-add" ${ids.length ? "" : "disabled"}>${ICON.plus} Add ${ids.length} to To rank</button><button class="btn ghost" data-act="bulk-clear">Start over</button></div>`;
  box.querySelectorAll("[data-change]").forEach((b) => b.addEventListener("click", () => {
    const it = review[b.dataset.change];
    it.open = !it.open;
    drawReview();
    if (it.open) box.querySelector(`.msq[data-i="${b.dataset.change}"]`)?.focus();
  }));
  box.querySelectorAll("[data-include]").forEach((c) => c.addEventListener("change", () => { review[c.dataset.include].include = c.checked; drawReview(); }));
  box.querySelectorAll("[data-series]").forEach((c) => c.addEventListener("change", () => { review[c.dataset.series].addSeries = c.checked; drawReview(); }));
  box.querySelectorAll(".malt").forEach((sel) => sel.addEventListener("change", () => {
    if (!sel.value) return;
    const it = review[sel.dataset.i];
    const prev = it.film;
    it.film = Number(sel.value);
    it.alts = it.alts.filter((id) => id !== it.film).concat(prev != null ? [prev] : []);
    it.include = true;
    it.open = false;
    drawReview();
  }));
  box.querySelectorAll(".msr").forEach((out) => out.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pick]");
    if (!b) return;
    const [i, id] = b.dataset.pick.split(":").map(Number);
    const it = review[i];
    if (it.film != null) it.alts = [it.film, ...it.alts.filter((x) => x !== id)];
    it.film = id;
    it.include = true;
    it.open = false;
    drawReview();
  }));
  box.querySelectorAll(".msq").forEach((inp) => {
    const out = box.querySelector(`.msr[data-i="${inp.dataset.i}"]`);
    let stop = null;
    inp.addEventListener("input", debounce(() => {
      stop?.();
      const q = inp.value.trim();
      if (!q) { out.innerHTML = ""; return; }
      stop = searchAll({ q }, (films, state) => {
        out.innerHTML = films.slice(0, 5).map((f) => `<button class="chip" data-pick="${inp.dataset.i}:${f.id}">${esc(titleYear(f))}</button>`).join("")
          || (state === "more" ? "" : `<span class="muted small">No films match.</span>`);
      });
    }, 140));
  });
}

function collectIds() {
  const out = [];
  const seen = new Set();
  const ok = (id) => id != null && !seen.has(id) && !scoreOf(id) && !S.backlog.some((b) => b.film_id === id);
  for (const it of review || []) {
    if (it.include && ok(it.film)) { seen.add(it.film); out.push(it.film); }
    if (it.addSeries) for (const id of it.series) if (ok(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

export async function addReviewed() {
  if (brought) {
    const seen = brought.addSeen ? addBacklog(brought.seen) : 0, want = brought.addWant ? addWatchlist(brought.want) : 0;
    const full = (brought.addSeen && seen < brought.seen.length) || (brought.addWant && want < brought.want.length);
    toast(full ? `Added ${films(seen + want)}. A list holds ${LIST_MAX.toLocaleString()}, so the rest didn't fit.` : `Added ${[seen && `${seen.toLocaleString()} to To rank`, want && `${want.toLocaleString()} to your Watchlist`].filter(Boolean).join(" and ")}`);
    clearReview();
    return;
  }
  const ids = collectIds();
  if (!ids.length) return;
  try {
    const n = await addBacklog(ids);
    toast(`Added ${n} film${n === 1 ? "" : "s"} to To rank`);
    review = null;
    draft = "";
  } catch (e) {
    toast("Couldn't save: " + e.message);
  }
}

export function clearReview() {
  review = brought = null;
  bringing++;
  aiNote = "";
  draft = "";
}
