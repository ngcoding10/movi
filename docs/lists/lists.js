// Movi's own posters on the list pages: for films without artwork, for pictures that need a title next to them, and
// in place of a poster that can't be had. The facts stand in the data-* attributes that tools/build_lists.py writes.
import { titlePosterHTML } from "../js/title-poster.js";

const facts = (el) => ({ id: Number(el.dataset.id), title: el.dataset.title, year: Number(el.dataset.year), genres: el.dataset.genres.split("|").filter(Boolean) });

function draw(el, picture = "") {
  const box = document.createElement("span");
  box.className = "pst drawn";
  Object.assign(box.dataset, el.dataset);
  // titlePosterHTML escapes the title; the picture's address is escaped here.
  const src = picture && `<img src="${picture.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  box.innerHTML = titlePosterHTML(facts(el), { picture: src });
  box.querySelector(".tp > img")?.addEventListener("error", (e) => e.target.remove());   // the drawing is underneath
  el.replaceWith(box);
  return box;
}

// Wikimedia turns some requests away when a page asks for many pictures at once (HTTP 429). Movi's own poster steps in
// for a poster that fails, and gives way again if the poster can be had a little later.
function failed(img) {
  const box = draw(img);
  setTimeout(() => {
    const again = img.cloneNode();
    again.loading = "eager";
    again.onload = () => box.replaceWith(again);
    again.src = img.src;
  }, 1500 + Math.random() * 2500);
}

document.querySelectorAll("span.pst").forEach((el) => draw(el, el.dataset.picture));
document.querySelectorAll("img.pst").forEach((img) => {
  img.addEventListener("error", () => { if (img.getAttribute("src")) failed(img); });
  if (img.complete && !img.naturalWidth && img.currentSrc) failed(img);   // it failed before this file ran
});
