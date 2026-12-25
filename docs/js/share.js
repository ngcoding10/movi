// Sending a link, and the name that goes with it.
import { $, esc, toast, copyText } from "./util.js";
import { S } from "./state.js";
import { playName, setPlayName } from "./play.js";

/** The address of a link page, see play.js. */
export const linkTo = (page, path) => `${new URL(`${page}.html`, location.href.split(/[?#]/)[0])}#${path}`;
export const myName = () => playName() || S.me?.display_name || S.me?.username || "";

/** The phone's own share sheet, or the clipboard where there is none. True when it was sent or copied. */
export async function send({ text, url, title = "Movi" }) {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return true; } catch (e) { if (e.name === "AbortError") return false; }
  }
  const ok = await copyText(`${text}\n${url}`);
  toast(ok ? "Copied. Paste it in a chat." : "Couldn't copy. Try again.");
  return ok;
}

/** A field for the name friends will see, for somebody whose name Movi doesn't know. */
export const nameFieldHTML = () => `<label class="play-name">Your name, so friends know who it's from<input id="play-name" maxlength="24" autocomplete="given-name" enterkeyhint="done" placeholder="Your name" value="${esc(myName())}"></label>`;
/** Every letter counts, as the next tap may be on the button that sends. `changed`: what else to do then. */
export function bindNameField(changed = () => {}) {
  $("#play-name")?.addEventListener("input", (e) => { setPlayName(e.target.value); changed(); });
}
