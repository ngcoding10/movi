// The way in to the Daily Five, movie night and the share cards, at the top of Discover and the feed.
import { ICON } from "./util.js";
import { S, rankedCount } from "./state.js";
import { todayNumber, themeOf, dailyDays, dailyStreak, yearToShow } from "./play.js";

const tile = (href, icon, title, sub, cls = "") => `<a class="ptile ${cls}" href="${href}">${icon}<span><b>${title}</b><small>${sub}</small></span></a>`;

export function dailyTileHTML() {
  const today = todayNumber(), days = dailyDays(), streak = dailyStreak(days, today);
  const inRow = streak > 1 ? `${streak} days in a row` : "";
  return days[today]
    ? tile("#/daily", ICON.flame, "Daily Five", inRow || "Done for today", "done")
    : tile("#/daily", ICON.flame, "Daily Five", streak ? `Keep your ${streak}-day streak` : themeOf(today), "open");
}
export function playStripHTML() {
  // Around New Year people look back on the year.
  const month = new Date().getMonth(), year = yearToShow();
  const looking = month === 11 || month === 0;
  const own = rankedCount() >= 3 || S.me;
  return `<nav class="pstrip ${own ? "three" : ""}" id="play-strip" aria-label="Play and share">${dailyTileHTML()}${tile("#/night", ICON.popcorn, "Movie night", "What do we watch?")}${own ? tile(looking ? `#/card/${year}` : "#/card", ICON.share, looking ? `Your ${year}<span class="long-text"> in film</span>` : "Share your top 10", "A picture for your story") : ""}</nav>`;
}
/** Brings it up to date when Discover is shown again as it was left. */
export function refreshStrip() {
  const el = document.querySelector("#play-strip");
  if (el) el.outerHTML = playStripHTML();
}
