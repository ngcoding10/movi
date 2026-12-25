// #/keep: a link that holds everything a visitor saved, for when their browser loses it, and what that link opens.
import { $, esc, ICON, toast, copyText, plural, linkIn } from "../util.js";
import { film, ensureFilms, isFilmId } from "../films.js";
import { S, everything, linkThings, addLinkThings, rankedIds, guestHas } from "../state.js";
import { posterHTML, emptyHTML, thisDevice } from "../ui.js";
import { packList, unpackList } from "../listlink.js";
import { send } from "../share.js";

const LONG = 3000;         // signs; past this, some chat apps cut a link off
const count = (...n) => ["ranked", "on the watchlist", "to rank"].flatMap((what, i) => (n[i] ? [`${n[i].toLocaleString()} ${what}`] : [])).join(", ");
const films = (n) => plural(n, "film");
const picturesHTML = (ids) => `<div class="k-films" aria-hidden="true">${ids.slice(0, 5).map((id) => posterHTML(film(id), "s")).join("")}</div>`;
const headHTML = (title, text) => `<div class="play-head"><h1>${title}</h1><p>${text}</p></div>`;

export async function renderKeep(view, args = []) {
  if (args[0]) return renderBack(view, args[0]);
  if (S.me) { view.innerHTML = emptyHTML({ title: "Your lists are in your account", text: "Sign in on any phone or computer and they're there.", action: `<a class="btn primary" href="#/lists">My lists</a>` }); return; }
  const n = guestHas();
  if (!n) {
    view.innerHTML = `<div class="play">${headHTML("Bring your films back", "Paste the link you kept.")}
      <form id="k-form"><label class="play-name">Your link<input id="k-link" inputmode="url" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go"></label>
      <button class="btn primary lg block">Open it</button></form></div>`;
    $("#k-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const link = linkIn($("#k-link").value);
      if (link) location.hash = `#/keep/${link}`; else toast("That isn't a link to a list on Movi");
    });
    return;
  }
  const all = everything();
  const ids = [...rankedIds(), ...all.watch, ...all.backlog];
  await ensureFilms(ids.slice(0, 5), 5);
  if (!view.isConnected) return;
  const link = `${location.href.split(/[?#]/)[0]}#/keep/${packList(all)}`;
  view.innerHTML = `<div class="play">
    ${headHTML("Keep your films safe", `${n === 1 ? "Your film is" : `Your ${films(n)} are`} only in this browser, which may clear them after a week without a visit. This link brings them back, here or on another phone or computer.`)}
    ${picturesHTML(ids)}
    <div class="play-bar"><button class="btn" id="k-copy">${ICON.link} Copy link</button><button class="btn primary" id="k-send">${ICON.share} Send it to myself</button></div>
    <p class="muted small center-t">It holds your films as they are now (${count(rankedIds().length, all.watch.length, all.backlog.length)}), so get a new one when you've added more.${link.length > LONG ? " It's a long link: put it in a note or an email, as some chat apps cut it off." : ""} Whoever has the link can see your films and notes.</p>
    <p class="muted small center-t">Or <a href="#/welcome">create a free account</a> to have them everywhere.</p>
  </div>`;
  $("#k-copy").addEventListener("click", async () => toast(await copyText(link) ? "Copied. Put it somewhere safe." : "Couldn't copy. Try again."));
  $("#k-send").addEventListener("click", () => send({ title: "My films on Movi", text: "My films on Movi. This link brings them back:", url: link }));
}

/** What a link holds, and the button that adds it. Nothing changes before that. */
async function renderBack(view, text) {
  const list = unpackList(text);
  const ids = list ? [...list.lists.loved, ...list.lists.fine, ...list.lists.disliked, ...list.watch, ...list.backlog] : [];
  if (!list || !ids.every(isFilmId)) {
    view.innerHTML = emptyHTML({ title: "This link isn't complete", text: "A part of it got lost on the way. Go back to where you kept it, copy all of it and paste it into the address bar.", action: `<a class="btn primary" href="#/discover">Find films</a>` });
    return;
  }
  await ensureFilms(ids.slice(0, 5), 5);
  if (!view.isConnected) return;
  const g = linkThings(list);
  const fresh = g ? g.ranked.length + g.watch.length + g.backlog.length : 0;
  const here = ids.length - fresh;
  view.innerHTML = `<div class="play">
    ${g ? headHTML(`${films(fresh)} to bring back`, `${count(g.ranked.length, g.watch.length, g.backlog.length)}.${here ? ` ${here === 1 ? "One that is here already stays as it is." : `${here} that are here already stay as they are.`}` : ""}`)
      : headHTML("It's all here", `Every film in this link is ${S.me ? "in your lists" : `on this ${thisDevice()}`} already.`)}
    ${picturesHTML(g ? [...g.ranked, ...g.watch.map((w) => w.film_id), ...g.backlog.map((b) => b.film_id)].filter((id) => !film(id).missing) : ids)}
    ${g ? `<button class="btn primary lg block" id="k-back">${S.me ? "Add to my lists" : "Bring them back"}</button>` : `<a class="btn primary lg block" href="#/lists">${S.me ? "My lists" : "My films"}</a>`}
  </div>`;
  $("#k-back")?.addEventListener("click", async (e) => {
    e.currentTarget.disabled = true;
    // (All of them: their titles are needed the moment they are on the screen.)
    await ensureFilms(ids).catch(() => {});
    const now = linkThings(list);
    if (now) addLinkThings(now);
    toast(`${films(fresh)} ${fresh === 1 ? "is" : "are"} back`);
    location.hash = `#/lists/${rankedIds().length ? "been" : S.watch.length ? "want" : "torank"}`;
  });
}
