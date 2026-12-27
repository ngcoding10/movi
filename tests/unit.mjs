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

// ---------- The link that holds a whole list ----------
const { packList, unpackList } = await import("../docs/js/listlink.js");
const { linkIn } = await import("../docs/js/util.js");
const day = (d) => new Date(`${d}T09:30:00Z`).toISOString();
const somebody = () => ({
  lists: { loved: [12, 0, 432999], fine: [7], disliked: [35, 36] }, watch: [900, 5], backlog: [41],
  entries: new Map([
    [12, { created_at: day("2026-12-25"), note: "Weiß ich nicht mehr… 🎬 \"quoted\"\nsecond line", watched_on: "2026-12-24", watched_where: "Theater", watched_with: "Zoë & Łukasz", rewatch: true }],
    [0, { created_at: day("2026-11-02") }], [432999, { created_at: day("2025-01-31"), note: "", watched_with: "Jo" }],
    [7, { created_at: day("2026-12-25") }], [35, { created_at: day("2026-12-25") }], [36, { created_at: day("2026-12-25") }],
  ]),
});
test("a list goes into a link and comes out the same", () => {
  const s = somebody(), link = packList(s), back = unpackList(link);
  assert.match(link, /^[\w.-]+$/, "nothing in it that a chat app would change");
  assert.match(link, /[0-9a-z]$/, "and nothing at the end that it would leave out");
  assert.deepEqual([back.lists, back.watch, back.backlog], [s.lists, s.watch, s.backlog]);
  assert.deepEqual(back.entries.get(12).details, { note: s.entries.get(12).note, watched_on: "2026-12-24", watched_where: "Theater", watched_with: "Zoë & Łukasz", rewatch: true });
  assert.deepEqual([back.entries.get(0).details, back.entries.get(432999).details.watched_with], [null, "Jo"]);
  for (const [id, e] of s.entries) assert.equal(new Date(back.entries.get(id).at).toISOString().slice(0, 10), e.created_at.slice(0, 10));
});
test("only a watchlist, or one film, is a list too", () => {
  const none = { loved: [], fine: [], disliked: [] };
  assert.deepEqual(unpackList(packList({ lists: none, entries: new Map(), watch: [3], backlog: [] })).watch, [3]);
  assert.deepEqual(unpackList(packList({ lists: { ...none, fine: [35] }, entries: new Map(), watch: [], backlog: [] })).lists.fine, [35]);
});
test("a link that was cut off anywhere is noticed", () => {
  const link = packList(somebody());
  for (let n = 0; n < link.length; n++) assert.equal(unpackList(link.slice(0, n)), null, `${n} signs`);
  const many = { lists: { loved: Array.from({ length: 40 }, (_, i) => i), fine: [], disliked: [] }, entries: new Map(), watch: [], backlog: [] };
  assert.equal(unpackList(packList(many).slice(0, -1)), null, "the last sign too");
});
test("a link can't put anything odd into a list", () => {
  const link = packList(somebody()), swap = (n, v) => link.split(".").map((p, i) => (i === n ? v : p)).join(".");
  for (const bad of ["", "x", null, "2" + link.slice(1), swap(1, "c-c-9a3r"), swap(1, "<b>"), swap(1, "zzzzzz-0-1"), swap(6, "zz"), swap(7, "!!"), swap(8, "a")]) assert.equal(unpackList(bad), null, String(bad));
  const rows = btoa(JSON.stringify([[0, "n".repeat(9000), "tomorrow", { a: 1 }, 5, "yes"], [99, "no such film"]]));
  assert.deepEqual(unpackList(swap(7, rows)).entries.get(12).details, { note: "n".repeat(2000), watched_on: null, watched_where: "", watched_with: "", rewatch: true });
  assert.deepEqual(unpackList("1.c.X.X.c-5.c.4b0.X.4").watch, [5], "a ranked film isn't on the watchlist as well");
});
test("the link in what somebody pasted", () => {
  assert.equal(linkIn("My films on Movi. This link brings them back:\nhttps://ngcoding10.github.io/movi/#/keep/1.c.X.X.X.X.4b0.X.1 \nSent from my phone"), "1.c.X.X.X.X.4b0.X.1");
  assert.deepEqual([linkIn("heat, alien"), linkIn(""), linkIn(null)], [null, null, null]);
});

// ---------- Two people's scores side by side ----------
globalThis.window ??= globalThis;
const { agreeOrNot } = await import("../docs/js/model.js");
test("a film both ranked is something they agree on or not, never both", () => {
  const pair = (id, them, me) => ({ id, them, me });
  const { agree, clash } = agreeOrNot([pair(1, 9.2, 3.1), pair(2, 8, 8), pair(3, 6.5, 8), pair(4, 7.9, 6.5), pair(5, 0, 10), pair(6, 6.4, 7.9)]);
  assert.deepEqual([agree.map((c) => c.id), clash.map((c) => c.id)], [[2, 4], [5, 1, 3, 6]], "closest first, furthest first");
  for (let me = 0; me <= 100; me++) for (let them = 0; them <= 100; them++) {
    const r = agreeOrNot([pair(7, them / 10, me / 10)]);
    assert.equal(r.agree.length + r.clash.length, 1, `${them / 10} and ${me / 10}`);
    assert.equal(r.clash.length, Math.abs(them - me) >= 15 ? 1 : 0, `${them / 10} and ${me / 10}`);
  }
  assert.deepEqual(agreeOrNot([]), { agree: [], clash: [] });
});

// ---------- "More like this" ----------
const { sameSeries, likeness, genreWeights } = await import("../docs/js/model.js");
test("films of one series are known by their titles", () => {
  for (const [a, b] of [["Alien", "Aliens"], ["Toy Story", "Toy Story 2"], ["The Godfather", "The Godfather Part II"], ["Jaws", "Jaws 2"], ["It", "It Chapter Two"], ["Dune", "Dune"], ["Rocky", "Rocky Balboa"],
    ["Harry Potter and the Goblet of Fire", "Harry Potter and the Half-Blood Prince"], ["Ice Age", "Ice Age: The Meltdown"], ["Amélie", "Amelie"]]) assert.ok(sameSeries(a, b) && sameSeries(b, a), `${a}, ${b}`);
  for (const [a, b] of [["Up", "Up in the Air"], ["Her", "Hero"], ["It", "It's a Wonderful Life"], ["The Notebook", "The Nun"], ["Good Will Hunting", "Good Bye, Lenin!"], ["Once", "Once Upon a Time in America"], ["The Thing", "The Theory of Everything"], ["!!!", "???"]]) assert.ok(!sameSeries(a, b) && !sameSeries(b, a), `${a}, ${b}`);
});
test("a genre few films have counts for more than one that most have", () => {
  const names = ["Drama", "Teen", "Animated", "Action", "Independent"];
  const f = (title, g, pop = 50, year = 2007) => ({ title, g, pop, year });
  const films = [...Array(600).fill(f("a", [0])), ...Array(300).fill(f("b", [3])), ...Array(70).fill(f("c", [2])), ...Array(25).fill(f("d", [1])), ...Array(5).fill(f("e", [4]))];
  const w = genreWeights(films, names);
  assert.ok(w[1] > w[3] && w[3] > w[0] && w[4] < w[0], w.join());
  const seed = f("Superbad", [1, 0]);
  const by = (a, b) => likeness(seed, a, w) > likeness(seed, b, w);
  assert.ok(by(f("Mean Girls", [1, 3]), f("Big Hit", [0, 3], 100)), "teen films before a famous drama");
  assert.ok(by(f("Plain", [0]), f("Cartoon", [0, 2], 100)), "a drama before a cartoon with drama in it");
  assert.equal(likeness(seed, f("Nothing", [3]), w), null);
  assert.ok(Number.isFinite(likeness(f("No year", [0], 5, 0), seed, w)));
});

// ---------- The year a film counts for ----------
const { yearWatched, goalProgress } = await import("../docs/js/model.js");
test("a film watched on New Year's Day counts for the new year, wherever they are", () => {
  const was = process.env.TZ;
  for (const zone of ["America/Los_Angeles", "UTC", "Asia/Tokyo", "Pacific/Auckland"]) {
    process.env.TZ = zone;
    assert.equal(yearWatched({ watched_on: "2027-01-01", created_at: "2026-05-05T10:00:00Z" }), 2027, zone);
    assert.equal(yearWatched({ watched_on: "2026-12-31", created_at: "2027-01-02T10:00:00Z" }), 2026, zone);
    const first = `${new Date().getFullYear()}-01-01`;
    assert.equal(goalProgress([{ watched_on: first, created_at: `${first}T12:00:00Z` }], 10).done, 1, zone);
  }
  process.env.TZ = "America/New_York";
  assert.equal(yearWatched({ watched_on: null, created_at: "2027-01-01T02:00:00Z" }), 2026, "without a date: by their clock when it was ranked");
  if (was === undefined) delete process.env.TZ; else process.env.TZ = was;
});

// ---------- A file from Letterboxd or IMDb ----------
const { parseCsv, isExport, readTable, readText, readFiles } = await import("../docs/js/bring.js");
const { deflateRawSync } = await import("node:zlib");
/** A ZIP as Letterboxd makes it: [[name, text], ...]. */
function zip(files, how = 8) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = how ? deflateRawSync(raw) : raw;
    const head = Buffer.alloc(30), row = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(how, 8); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(how, 10); row.writeUInt32LE(data.length, 20); row.writeUInt32LE(raw.length, 24); row.writeUInt16LE(n.length, 28); row.writeUInt32LE(at, 42);
    parts.push(head, n, data); list.push(row, n);
    at += 30 + n.length + data.length;
  }
  const end = Buffer.alloc(22), toc = Buffer.concat(list);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(toc.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, toc, end]);
}
const H = "Date,Name,Year,Letterboxd URI";
test("CSV as spreadsheets write it", () => {
  assert.deepEqual(parseCsv('a,"b, ""c""",\r\n"two\nlines",2,3\n\n'), [["a", 'b, "c"', ""], ["two\nlines", "2", "3"]]);
  assert.deepEqual(parseCsv(""), []);
});
test("such a file is told from a list somebody typed", () => {
  assert.ok(isExport(`${H}\n2021-03-01,Parasite,2019,https://boxd.it/hTha`));
  assert.ok(isExport("\uFEFFConst,Your Rating,Date Rated,Title,Original Title,URL,Title Type,Year\n"));
  for (const t of ["karate kid, star wars 1, harry potter", "The Good, the Bad and the Ugly", "Date Movie, Name of the Rose", "Parasite\nHeat", ""]) assert.ok(!isExport(t), t);
});
test("IMDb's file: films only, with the rating and the original title", () => {
  const t = readTable('Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,Year\ntt1,9,2020-01-01,Amélie,Le fabuleux destin,u,Movie,2001\ntt2,10,2020-01-01,Breaking Bad,Breaking Bad,u,TV Series,2008\n', "ratings.csv");
  assert.deepEqual(t, { from: "IMDb", want: false, films: [{ title: "Amélie", other: "Le fabuleux destin", year: 2001, rating: 9 }], skipped: 1 });
  assert.equal(readTable("a,b\n1,2"), null);
});
test("Letterboxd's ZIP: seen and to see, each film once, nothing deleted", async () => {
  const files = [["watched.csv", `${H}\n2021-03-01,Parasite,2019,x\n2021-03-02,"Crouching Tiger, Hidden Dragon",2000,x\n`], ["ratings.csv", `${H},Rating\n2021-03-01,Parasite,2019,x,4.5\n`],
    ["watchlist.csv", `${H}\n2021-03-01,Heat,1995,x\n2021-03-01,Parasite,2019,x\n`], ["deleted/diary.csv", `${H}\n2021-03-01,Cats,2019,x\n`], ["lists/worst.csv", `${H}\n2021-03-01,Cats,2019,x\n`], ["profile.csv", "a,b\n1,2"]];
  for (const how of [8, 0]) {
    const got = await readFiles([new File([zip(files, how)], "letterboxd.zip")]);
    assert.equal(got.from, "Letterboxd");
    assert.deepEqual(got.seen.map((f) => [f.title, f.year, f.rating]), [["Parasite", 2019, 4.5], ["Crouching Tiger, Hidden Dragon", 2000, 0]]);
    assert.deepEqual(got.want.map((f) => f.title), ["Heat"], "what they have seen by now is no wish any more");
  }
  assert.equal(readText(`${H}\n2021-03-01,Heat,1995,x`).seen.length, 1);
  await assert.rejects(readFiles([new File(["a,b\n1,2"], "notes.csv")]), /No list of films/);
  await assert.rejects(readFiles([new File([Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(60)])], "broken.zip")]), /ZIP/);
});
