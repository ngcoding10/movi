// For a computer: arrows that move the rows of films with a mouse, and keys for searching. Phones don't fetch this.
import { $ } from "./util.js";
import { reduceMotion } from "./ui.js";

// ---------- Rows ----------
// An arrow shows while the mouse is over a row, on each side where there is more (styles.css).
function sides(box) {
  const row = box.firstElementChild, left = row.scrollWidth - row.clientWidth - row.scrollLeft;
  box.classList.toggle("more-back", row.scrollLeft > 4);
  box.classList.toggle("more-on", left > 4);
}
document.addEventListener("pointerover", (e) => { const box = e.target.closest?.(".rail-box"); if (box && !box.contains(e.relatedTarget)) sides(box); });
document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("rail") && e.target.parentElement.matches(".rail-box")) sides(e.target.parentElement); }, { capture: true, passive: true });
document.addEventListener("mousedown", (e) => { if (e.target.closest(".rail-go")) e.preventDefault(); });      // (the keyboard's place stays where it is)
document.addEventListener("click", (e) => {
  const b = e.target.closest(".rail-go");
  if (!b) return;
  const row = b.parentElement.firstElementChild;
  const step = row.firstElementChild.offsetWidth + 14;
  // As many films as fit, less the one at the edge, so that nothing is passed over.
  const by = Math.max(1, Math.floor(row.clientWidth / step) - 1) * step;
  row.scrollBy({ left: b.classList.contains("back") ? -by : by, behavior: reduceMotion() ? "auto" : "smooth" });
});

// ---------- Keys ----------
// "/" goes to the search field from anywhere; from there, Enter or the down arrow goes to the first result.
const typing = (el) => el?.matches?.("input:not([type=checkbox]):not([type=range]), textarea, select, [contenteditable]");
const toResults = () => $("#results .hit, #results .urow-main")?.focus();
document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || !$("#modal").hidden || !$("#flow").hidden) return;
  if (e.target.id === "q") {
    if (e.key === "ArrowDown") { e.preventDefault(); toResults(); }
    if (e.key === "Enter") setTimeout(toResults, 200);      // (what was typed last is looked up first)
  } else if (e.key === "/" && !typing(e.target)) {
    e.preventDefault();
    if ($("#q") && $("#sheet").hidden) { scrollTo(0, 0); $("#q").focus(); $("#q").select(); } else location.hash = "#/search";
  }
});
