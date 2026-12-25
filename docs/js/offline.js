// Starts sw.js, which keeps the app's files in the browser: Movi then opens at once, and without a connection.
import { modalOpen } from "./ui.js";
import { flowActive } from "./rank-flow.js";

const local = ["localhost", "127.0.0.1"].includes(location.hostname);
let touched = false;
for (const t of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(t, () => { touched = true; }, { capture: true, passive: true, once: true });

/** `offer`: called when a new version is ready and the page is in use, so it can't just start again. */
export function keepOffline(offer) {
  if (!navigator.serviceWorker || (local && !new URLSearchParams(location.search).has("sw"))) return;
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data !== "movi:new-version") return;
    const last = Number(sessionStorage.getItem("movi.renewed") || 0);
    if (!touched && !modalOpen() && !flowActive() && performance.now() < 15000 && Date.now() - last > 60000) {
      sessionStorage.setItem("movi.renewed", String(Date.now()));
      location.reload();
    } else offer();
  });
  // After the first screen, so that it takes nothing away from it.
  setTimeout(() => navigator.serviceWorker.register("sw.js").catch(() => {}), navigator.serviceWorker.controller ? 0 : 6000);
}
