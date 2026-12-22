// Posters come from TMDB and Wikimedia, and Wikimedia turns some requests away when a page asks for many at
// once (HTTP 429). A poster that fails is asked for once more a little later; if that fails too, the film's
// title is shown in its place instead of the browser's broken-image icon.
(function () {
  function giveUp(img) {
    var name = (img.alt || "").replace(/^Poster for /, "");
    var box = document.createElement("span");
    box.className = "pst nopst";
    box.textContent = name; // text, never HTML
    if (name) { box.setAttribute("role", "img"); box.setAttribute("aria-label", "No poster for " + name); }
    if (img.parentNode && img.parentNode.className === "fan") img.style.visibility = "hidden"; // small decorative stack
    else img.replaceWith(box);
  }
  function failed(img) {
    if (img.dataset.retried) return giveUp(img);
    img.dataset.retried = "1";
    var src = img.src;
    setTimeout(function () { img.loading = "eager"; img.src = ""; img.src = src; }, 1500 + Math.random() * 2500);
  }
  document.querySelectorAll(".film .pst, .fan img").forEach(function (img) {
    img.addEventListener("error", function () { if (img.getAttribute("src")) failed(img); });
    if (img.complete && !img.naturalWidth && img.currentSrc) failed(img); // it failed before this file ran
  });
})();
