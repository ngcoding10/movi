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
