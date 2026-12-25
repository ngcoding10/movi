// Quick checks of the parts that need no browser: how saved steps are merged, and the outbox that keeps them.
//   node tests/unit.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

// The little of a browser that saves.js uses.
const kept = new Map();
let full = false;
globalThis.localStorage = {
  getItem: (k) => kept.get(k) ?? null,
  setItem: (k, v) => { if (full) throw new Error("QuotaExceededError"); kept.set(k, String(v)); },
  removeItem: (k) => kept.delete(k),
};
const heard = {};
globalThis.document = { dispatchEvent: () => true, addEventListener: () => {}, visibilityState: "visible" };
globalThis.addEventListener = (name, fn) => { heard[name] = fn; };
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });

const { applyListOps, placeAt, indexFor, addOp, sameLists } = await import("../docs/js/ops.js");
const saves = await import("../docs/js/saves.js");
const { firstLetter, speedOf } = await import("../docs/js/util.js");
const lists = (loved = [], fine = [], disliked = []) => ({ loved, fine, disliked });
const rank = (film, bucket, list, index, at = 1) => ({ t: "rank", film, bucket, ...placeAt(list, index), at });

test("a film goes where it was put", () => {
  assert.deepEqual(applyListOps(lists([1, 2, 3]), [rank(9, "loved", [1, 2, 3], 1)]).loved, [1, 9, 2, 3]);
  assert.deepEqual(applyListOps(lists([1, 2, 3]), [rank(9, "loved", [1, 2, 3], 0)]).loved, [9, 1, 2, 3]);
  assert.deepEqual(applyListOps(lists([1, 2, 3]), [rank(9, "loved", [1, 2, 3], 3)]).loved, [1, 2, 3, 9]);
  assert.deepEqual(applyListOps(lists(), [rank(9, "fine", [], 0)]).fine, [9]);
});
test("ranking on two devices keeps every film", () => {
  // Phone 1 ranked 50 in the meantime; phone 2 still shows [1, 2].
  const account = applyListOps(lists([1, 2]), [rank(50, "loved", [1, 2], 1)]);
  assert.deepEqual(applyListOps(account, [rank(60, "loved", [1, 2], 2)]).loved, [1, 50, 2, 60]);
});
test("the same step arriving twice changes nothing", () => {
  const op = rank(9, "loved", [1, 2, 3], 2);
  const once = applyListOps(lists([1, 2, 3]), [op]);
  assert.ok(sameLists(once, applyListOps(once, [op])));
});
test("re-ranking moves a film between groups and never doubles it", () => {
  const out = applyListOps(lists([1, 9], [5, 6]), [rank(9, "fine", [5, 6], 1)]);
  assert.deepEqual(out, lists([1], [5, 9, 6]));
});
test("neighbours that are gone: the place in the list decides", () => {
  assert.equal(indexFor([10, 11, 12, 13], { above: [1], below: [2], frac: 0.5 }), 2);
  assert.equal(indexFor([], { above: [1], below: [2], frac: 0.9 }), 0);
  assert.equal(indexFor([7, 2, 8], { above: [1, 7], below: [2], frac: 0 }), 1);
});
test("the lists given are left alone", () => {
  const before = lists([1, 2]);
  applyListOps(before, [{ t: "unrank", film: 1 }]);
  assert.deepEqual(before.loved, [1, 2]);
});
test("typing a note is one step, and a save taken back leaves nothing to send", () => {
  let box = addOp([], { k: "a", t: "entry", film: 1, patch: { note: "g" } });
  box = addOp(box, { k: "b", t: "entry", film: 1, patch: { note: "go" } });
  box = addOp(box, { k: "c", t: "entry", film: 1, patch: { rewatch: true } });
  assert.deepEqual(box, [{ k: "c", t: "entry", film: 1, patch: { note: "go", rewatch: true } }]);
  box = addOp(addOp(addOp([], { k: "d", t: "watch", film: 2 }), { k: "e", t: "post", kind: "want", film: 2 }), { k: "f", t: "unwatch", film: 2 });
  assert.deepEqual(box.map((o) => o.t), ["unwatch"]);
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
test("a save is in the browser before it is sent, and leaves once the account has it", async () => {
  const sent = [];
  let answer = () => Promise.reject(Object.assign(new Error("down"), { code: "unavailable" }));
  saves.openOutbox("ann", (ops) => { sent.push(ops.map((o) => o.t)); return answer(ops); }, () => {});
  saves.keep([{ t: "watch", film: 3, at: 1 }]);
  assert.equal(JSON.parse(kept.get("movi.outbox.ann")).length, 1, "stored in the same instant");
  await wait(20);
  assert.deepEqual(saves.saveStatus(), { waiting: 1, failing: true, refused: false, why: "offline" });
  // The page is closed and opened again: it still waits, and goes out once the database answers.
  saves.closeOutbox();
  answer = async (ops) => ({ done: ops.map((o) => o.k), error: null });
  saves.openOutbox("ann", (ops) => { sent.push(ops.map((o) => o.t)); return answer(ops); }, () => {});
  await wait(20);
  assert.equal(kept.has("movi.outbox.ann"), false);
  assert.equal(saves.saveStatus().waiting, 0);
  assert.deepEqual(sent, [["watch"], ["watch"]]);
});
test("one refused step doesn't take the others down, and isn't dropped", async () => {
  saves.openOutbox("bo", async (ops) => ({ done: ops.filter((o) => o.film !== 7).map((o) => o.k), error: ops.some((o) => o.film === 7) ? new Error("no") : null }), () => {});
  saves.keep([{ t: "watch", film: 6 }, { t: "watch", film: 7 }]);
  await wait(20);
  assert.deepEqual(JSON.parse(kept.get("movi.outbox.bo")).map((o) => o.film), [7]);
  assert.equal(saves.saveStatus().why, "refused");
  saves.closeOutbox();
});
test("something saved while sending is not lost", async () => {
  let release;
  const seen = [];
  saves.openOutbox("cy", async (ops) => { seen.push(ops.map((o) => o.film)); if (seen.length === 1) await new Promise((r) => { release = r; }); return { done: ops.map((o) => o.k), error: null }; }, () => {});
  saves.keep([{ t: "watch", film: 1 }]);
  await wait(10);
  saves.keep([{ t: "watch", film: 2 }]);
  release();
  await wait(30);
  assert.deepEqual(seen, [[1], [2]]);
  assert.equal(kept.has("movi.outbox.cy"), false);
  saves.closeOutbox();
});
test("a browser without room says so instead of pretending", async () => {
  saves.openOutbox("di", () => new Promise(() => {}), () => {});
  full = true;
  saves.keep([{ t: "watch", film: 1 }]);
  assert.equal(saves.saveStatus().why, "storage");
  assert.equal(saves.waitingOps().length, 1, "still known to this page");
  full = false;
  saves.closeOutbox();
});
test("a visitor's things: the last word about a film counts", () => {
  saves.keepGuest([{ t: "watch", film: 1, at: 1 }, { t: "watch", film: 2, at: 2 }]);
  saves.keepGuest([{ t: "unwatch", film: 1 }]);
  saves.keepGuest([{ t: "rank", film: 5, bucket: "loved", at: 3 }]);
  saves.keepGuest([{ t: "rank", film: 5, bucket: "fine", at: 4 }]);
  const ops = saves.guestOps();
  assert.deepEqual(ops.filter((o) => o.t === "rank").map((o) => o.bucket), ["fine"]);
  assert.deepEqual(ops.filter((o) => o.t === "watch").map((o) => o.film), [2]);
  saves.forgetGuest();
  assert.equal(kept.has("movi.guest"), false);
});

// ---------- The Daily Five, movie night, share cards (play.js) ----------
const play = await import("../docs/js/play.js");
const { readFileSync } = await import("node:fs");
const daily = JSON.parse(readFileSync(new URL("../docs/data/daily.json", import.meta.url), "utf8"));

test("films survive the trip through a link, and nonsense doesn't", () => {
  const ids = [0, 35, 36, 42999, 433449];
  assert.deepEqual(play.unpackFilms(play.packFilms(ids)), ids);
  assert.deepEqual(play.unpackFilms("5-5-A-<b>-zzzzzz--6"), [5, 6]);
  assert.deepEqual(play.unpackFilms(undefined), []);
  assert.equal(play.unpackFilms(Array.from({ length: 50 }, (_, i) => i.toString(36)).join("-")).length, 12);
});
test("names survive too, whatever is in them, and a link never ends in a full stop", () => {
  for (const name of ["Sam J.", "Zoë (2)", "a/b#c?d", "李雷", "100%"]) {
    const packed = play.packName(name);
    assert.equal(play.unpackName(packed), name);
    assert.match(packed, /^[\w%-]*$/);
  }
  assert.equal(play.unpackName("%E0%A4%A"), "");
  assert.equal(play.cleanName("  a\n\u0000 b  " + "x".repeat(99)).length, 24);
});
test("a day is the day on the wall, and the same films for everyone", () => {
  assert.equal(play.dayNumber(new Date(2026, 11, 25, 0, 1)), 1);
  assert.equal(play.dayNumber(new Date(2026, 11, 25, 23, 59)), 1);
  assert.equal(play.dayNumber(new Date(2027, 11, 25, 12)), 366);
  assert.equal(play.themeOf(1), "Christmas films");
  assert.equal(play.themeOf(366), "Christmas films");
  assert.equal(play.themeOf(8), play.THEMES[0]);
  // Two years on, every day has five pairs of ten different films.
  for (let n = 1; n < 800; n++) assert.equal(new Set(play.pairsOf(n, daily).flat()).size, 10, `day ${n}`);
});
test("the streak counts up to today, or to yesterday while today is still open", () => {
  const days = { 3: "00000", 5: "00000", 6: "00000", 7: "00000" };
  assert.equal(play.dailyStreak(days, 7), 3);
  assert.equal(play.dailyStreak(days, 8), 3);
  assert.equal(play.dailyStreak(days, 9), 0);
  assert.equal(play.dailyStreak({}, 1), 0);
});
test("agreeing counts only pairs that both have seen", () => {
  assert.deepEqual(play.agreement("01012", "01102"), { both: 4, same: 2 });
  assert.deepEqual(play.agreement("22222", "00000"), { both: 0, same: 0 });
  assert.equal(play.validPicks("01012"), "01012");
  for (const bad of ["0101", "01013", "", undefined]) assert.equal(play.validPicks(bad), null);
});
test("votes survive the trip, and each person votes once", () => {
  const votes = [{ key: "abc123", yes: [true, false, true, false, false, false, false, false, false, true], name: "Ana" }, { key: "zzz999", yes: Array(10).fill(false), name: "" }];
  const parts = play.packVotes(votes).split("/");
  assert.deepEqual(play.unpackVotes(parts, 10), votes);
  assert.equal(play.unpackVotes([...parts, parts[0], "x", "ABC.1.x", undefined], 10).length, 2);
  const ids = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
  assert.deepEqual(play.saveNight(ids, votes).map((v) => v.key), ["abc123", "zzz999"]);
  const again = play.saveNight(ids, [{ ...votes[0], yes: Array(10).fill(true) }]);
  assert.equal(again.length, 2);
  assert.deepEqual(play.tally(ids, again)[0].yes.map((v) => v.key), ["abc123"]);
  assert.equal(play.nights().length, 1);
});
test("in January people look back on the year before", () => {
  assert.equal(play.yearToShow(new Date(2026, 11, 25)), 2026);
  assert.equal(play.yearToShow(new Date(2027, 0, 15)), 2026);
  assert.equal(play.yearToShow(new Date(2027, 1, 1)), 2027);
});
test("how alike two lists are ordered", () => {
  assert.deepEqual(play.sameOrder([1, 2, 3, 4], [3, 9, 1, 2]), { pairs: 3, same: 1 });
  assert.deepEqual(play.sameOrder([1, 2], [1]), { pairs: 0, same: 0 });
});
test("a full or broken browser store never stops a game", () => {
  play.saveDaily(4, "01010");
  play.saveFriend(4, "Kim", "11111");
  play.saveFriend(4, "Kim", "00000");
  assert.deepEqual(play.dailyFriends(4), [{ name: "Kim", picks: "00000" }]);
  full = true;
  play.saveDaily(5, "01010");
  full = false;
  assert.deepEqual(play.dailyDays(), { 4: "01010" });
  kept.set("movi.play", "{broken");
  assert.deepEqual(play.dailyDays(), {});
  play.saveDaily(6, "22222");
  assert.deepEqual(play.dailyDays(), { 6: "22222" });
});
test("the letter in someone's picture is a whole one", () => {
  assert.deepEqual(["  maya ortiz", "🦊 Fox", "👩🏽‍💻 Priya", "Ólafur", "王秀英", "J", "", null].map(firstLetter), ["M", "🦊", "👩🏽‍💻", "Ó", "王", "J", "", ""]);
});
test("how fast a finger was when it let go", () => {
  const at = (...ys) => ys.map((y, i) => [i * 16, y]);
  assert.equal(speedOf(at(0, 16, 32, 48), 50), 1);
  assert.equal(speedOf(at(0, 100, 200, 184, 168, 152, 136, 120, 104), 130) < 0, true, "on its way back at the end");
  assert.equal(speedOf(at(0, 50, 100), 400), 0, "held still before letting go");
  assert.equal(speedOf([[0, 0], [90, 90]], 150), 1, "a slow phone tells little");
  assert.equal(speedOf([[0, 0]], 5), 0);
});
