// On phones the film page and the dialogs come up from the bottom edge, so a finger can also pull them back down.
// The sheet stays under the finger; far or fast enough and it closes, otherwise it goes back up.
import { $, clamp, speedOf } from "./util.js";
import { closeModal, reduceMotion } from "./ui.js";

const SHEETS = matchMedia("(max-width: 760px)");
const EASE = "cubic-bezier(.2, .8, .2, 1)";
const yOf = (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;

/** A long pull closes, unless the finger was already on its way back; so does a short flick. */
export const closes = (pulled, height, speed) => (pulled > height * 0.25 && speed > -0.1) || (pulled > 20 && speed > 0.4);

function follow(layer, close) {
  let drag = null;
  layer.addEventListener("touchstart", (e) => {
    if (drag?.on) return;          // (a second finger changes nothing)
    drag = null;
    const el = layer.querySelector(".panel, .dialog");
    if (e.touches.length > 1 || !SHEETS.matches || !el?.contains(e.target) || layer.classList.contains("closing")) return;
    if (e.target.closest("input, textarea, select")) return;
    for (let x = e.target; x; x = x === el ? null : x.parentElement) if (x.scrollTop > 0) return;       // first back to the top
    const t = e.touches[0];
    drag = { el, scrim: layer.querySelector(".scrim"), id: t.identifier, x: t.clientX, y: t.clientY, from: 0, by: 0, on: false, track: [] };
  }, { passive: true });
  layer.addEventListener("touchmove", (e) => {
    const t = drag && [...e.touches].find((x) => x.identifier === drag.id);
    if (!t) return;
    const dy = t.clientY - drag.y;
    if (!drag.on) {
      const dx = Math.abs(t.clientX - drag.x);
      if (dx < 5 && Math.abs(dy) < 5) return;
      if (dy <= dx || !e.cancelable) { drag = null; return; }      // sideways or up: that's scrolling
      if (layer.contains(document.activeElement)) document.activeElement.blur();        // (the keyboard goes)
      Object.assign(drag, { on: true, from: yOf(drag.el), y: t.clientY });
      drag.el.style.animation = drag.scrim.style.animation = "none";
      drag.el.style.transition = drag.scrim.style.transition = "none";
      return void e.preventDefault();
    }
    e.preventDefault();
    drag.by = Math.max(0, drag.from + dy);
    drag.el.style.transform = `translateY(${drag.by}px)`;
    drag.scrim.style.opacity = 1 - 0.8 * Math.min(1, drag.by / drag.el.offsetHeight);
    drag.track.push([e.timeStamp, t.clientY]);
    if (drag.track.length > 20) drag.track.shift();
  }, { passive: false });
  const end = (e) => {
    if (!drag || ![...e.changedTouches].some((t) => t.identifier === drag.id)) return;
    const { el, scrim, by, on, track } = drag;
    drag = null;
    if (!on) return;
    const height = el.offsetHeight, speed = speedOf(track, e.timeStamp);
    const go = e.type === "touchend" && closes(by, height, speed);
    const ms = reduceMotion() ? 0 : go ? Math.round(clamp((height - by) / Math.max(speed, 1.5), 90, 170)) : 220;
    el.style.transition = `transform ${ms}ms ${EASE}`;
    scrim.style.transition = `opacity ${ms}ms ${EASE}`;
    el.style.transform = go ? `translateY(${height}px)` : "translateY(0)";
    scrim.style.opacity = go ? 0 : 1;
    if (go) { layer.classList.add("swiped"); close(); }
  };
  layer.addEventListener("touchend", end);
  layer.addEventListener("touchcancel", end);
}

export function watchSwipes({ closeFilm }) {
  follow($("#sheet"), closeFilm);
  follow($("#modal"), closeModal);
  // Safari shows a pressed button as pressed only on pages that listen for touches.
  document.addEventListener("touchstart", () => {}, { passive: true });
}
