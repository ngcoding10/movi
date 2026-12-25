// "My top 10" and "My 2026 in film": a picture for a story or a chat (#/card), and the page behind the link that goes
// with it (#/top/…), which anyone can open without an account.
import { $, esc, ICON, toast } from "../util.js";
import { film, ensureFilms, genreNames, isFilmId } from "../films.js";
import { S, myRows, rankedIds, scoreOf, isWatch } from "../state.js";
import { posterHTML, toFilm, scoreHTML, yearText, titleYear, emptyHTML, problemHTML } from "../ui.js";
import { packFilms, unpackFilms, packName, unpackName, playName, yearToShow, sameOrder } from "../play.js";
import { linkTo, myName, send, nameFieldHTML, bindNameField } from "../share.js";

const watchedIn = (r) => new Date(r.watched_on ? `${r.watched_on}T12:00` : r.created_at).getFullYear();

/** What a card of theirs would hold: {title, ids, facts, kind}, or null with fewer than three films. */
function cardOf(tab) {
  const all = myRows();
  if (tab === "top") return all.length < 3 ? null : { title: `My top ${Math.min(10, all.length)}`, ids: all.slice(0, 10).map((r) => r.film_id), facts: [], kind: "top" };
  const rows = all.filter((r) => watchedIn(r) === Number(tab));
  if (rows.length < 3) return null;
  const count = new Map();
  rows.forEach((r) => genreNames(film(r.film_id)).forEach((g) => count.set(g, (count.get(g) || 0) + 1)));
  const genre = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const avg = rows.reduce((t, r) => t + r.score, 0) / rows.length;
  return { title: `My ${tab} in film`, ids: rows.slice(0, 7).map((r) => r.film_id), kind: `${tab}.${rows.length}`, facts: [[String(rows.length), "films"], ...(genre ? [[genre, "top genre"]] : []), [avg.toFixed(1), "average score"]] };
}

let picture = null;      // {key, url, file}: the card that was drawn last
export async function renderCard(view, args = []) {
  const year = String(yearToShow());
  const tabs = [["top", "Top 10"], [year, `${year} in film`]];
  const tab = args[0] === year ? year : "top";
  await ensureFilms(rankedIds());
  if (!view.isConnected) return;
  const card = cardOf(tab);
  const seg = `<div class="seg big" role="tablist">${tabs.map(([k, label]) => `<a role="tab" class="${tab === k ? "on" : ""}" href="#/card/${k}">${label}</a>`).join("")}</div>`;
  if (!card) {
    const n = tab === "top" ? rankedIds().length : myRows().filter((r) => watchedIn(r) === Number(year)).length;
    view.innerHTML = `<div class="play"><div class="play-head"><h1>Share your films</h1></div>${seg}${emptyHTML({ title: n ? `${3 - n} more to go` : tab === "top" ? "Rank three films first" : `Nothing ranked in ${year} yet`, text: "Three films are enough for a card.", action: `<button class="btn primary" data-act="quick-add">${ICON.plus} Rank a film</button>` })}</div>`;
    return;
  }
  view.innerHTML = `<div class="play">
    <div class="play-head"><h1>Share your films</h1></div>${seg}
    <div class="cardpic" id="c-pic" aria-busy="true"><div class="reel"></div></div>
    ${S.me || playName() ? "" : nameFieldHTML()}
    <div class="play-bar"><button class="btn" id="c-link">${ICON.link} Send a link</button><button class="btn primary" id="c-share" disabled>${ICON.share} Share picture</button></div>
    <p class="muted small center-t">Your friends can open the link without an account.</p>
  </div>`;
  const link = () => linkTo("top", `${packFilms(card.ids)}/${card.kind}/${packName(myName())}`);
  let turn = 0;
  const draw = async () => {
    const mine = ++turn, key = JSON.stringify([card, myName()]);
    if (picture?.key !== key) {
      const { drawCard } = await import("../card.js");
      const blob = await drawCard({ ...card, name: myName() });
      if (mine !== turn) return;
      if (picture) URL.revokeObjectURL(picture.url);
      picture = { key, url: URL.createObjectURL(blob), file: new File([blob], `movi-${tab === "top" ? "top-10" : tab}.jpg`, { type: "image/jpeg" }) };
    }
    const box = $("#c-pic");
    if (!box) return;
    // An ordinary picture, so that holding a finger on it saves it.
    box.innerHTML = `<img src="${picture.url}" alt="${esc(card.title)}: ${esc(card.ids.map((id) => film(id).title).join(", "))}">`;
    box.removeAttribute("aria-busy");
    $("#c-share").disabled = false;
  };
  const failed = () => { const box = $("#c-pic"); if (box) box.innerHTML = `<p class="muted center-t">The picture couldn't be made. The link still works.</p>`; };
  draw().catch(failed);
  let later;
  bindNameField(() => { clearTimeout(later); later = setTimeout(() => draw().catch(failed), 500); });
  $("#c-link").addEventListener("click", () => send({ text: tab === "top" ? `${card.title} on Movi. What's yours?` : `${card.title}: ${card.facts[0][0]} films. Here are the best.`, url: link() }));
  $("#c-share").addEventListener("click", async () => {
    // (Straight from the tap: phones only open the share sheet then.)
    if (navigator.canShare?.({ files: [picture.file] })) {
      try { await navigator.share({ files: [picture.file] }); return; } catch (e) { if (e.name === "AbortError") return; }
    }
    Object.assign(document.createElement("a"), { href: picture.url, download: picture.file.name }).click();
    toast("Picture saved");
  });
}

/** Somebody's list, from a link. */
export async function renderTop(view, args = []) {
  const ids = unpackFilms(args[0]).filter(isFilmId).slice(0, 10);
  const name = unpackName(args[2]);
  const year = /^(20\d\d)\.(\d{1,5})$/.exec(args[1] || "");
  if (!ids.length) { view.innerHTML = emptyHTML({ page: true, title: "This link isn't complete", text: "Ask your friend to send it again.", action: `<a class="btn primary" href="#/discover">Find films</a>` }); return; }
  await ensureFilms(ids, 12);
  if (!view.isConnected) return;
  if (ids.every((id) => film(id).missing)) { view.innerHTML = problemHTML({ code: "unavailable" }, { title: "These films couldn't be loaded" }); return; }
  const ranked = ids.filter((id) => scoreOf(id));
  const { pairs, same } = sameOrder(ids, rankedIds());
  const whose = name ? `${name}'s` : "A";
  const title = year ? `${whose} ${year[1]} in film` : `${whose} top ${ids.length}`;
  const row = (id, i) => {
    const f = film(id), s = scoreOf(id);
    return `<li class="${i ? "" : "first"}"><span class="n">${i + 1}</span><a class="tfilm" ${toFilm(id)}>${posterHTML(f, i ? "s" : "m")}<span><b>${esc(f.title)}</b><small>${yearText(f)}</small></span></a>${s ? scoreHTML(s.score) : isWatch(id) ? `<span class="muted small">Saved</span>` : `<span class="tacts"><button class="btn sm" data-act="rank" data-id="${id}" aria-label="Rank ${esc(titleYear(f))}">Rank</button><button class="btn sm icon" data-act="watch" data-id="${id}" aria-label="Save ${esc(titleYear(f))}">${ICON.bookmark}</button></span>`}</li>`;
  };
  view.innerHTML = `<div class="play">
    <div class="play-head"><h1>${esc(title)}</h1><p>${year ? `The best of ${year[2]} film${year[2] === "1" ? "" : "s"}. ` : ""}${ranked.length ? `You've ranked ${ranked.length} of these.${pairs ? ` Your order matches ${Math.round((same / pairs) * 100)}%.` : ""}` : "Seen any? Rank them, or save them for later."}</p></div>
    <ol class="toplist">${ids.map(row).join("")}</ol>
    <a class="btn primary lg block" href="${rankedIds().length >= 3 ? "#/card" : "#/discover"}">${rankedIds().length >= 3 ? `${ICON.share} Send yours back` : "Make your own top 10"}</a>
  </div>`;
}
