// Keeps what someone saves until their account has it. A save is written to this browser first, in the same instant,
// and then sent. Without a connection, or while the database can't be reached, it waits here and is sent as soon as
// that works again, even if the page was closed in between. Nothing is dropped without saying so.
//
// Three things are stored in this browser (see also privacy.html):
//   movi.outbox.<account>  the steps (ops.js) the account doesn't have yet
//   movi.copy              the signed-in person's own lists as last seen, so that the site opens with them at once
//   movi.guest             what a visitor without an account ranked and saved, as steps; it moves into their account
//                          when they make one
import { addOp } from "./ops.js";

const BOX = (uid) => `movi.outbox.${uid}`;
const COPY = "movi.copy";
const GUEST = "movi.guest";
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch {} },
};
const newId = () => {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return [...crypto.getRandomValues(new Uint8Array(20))].map((n) => abc[n % abc.length]).join("");
};
export const opId = newId;

// Used in place of the browser's storage when it is full or switched off. It lasts as long as the page.
const memory = new Map();
function read(key) {
  const kept = memory.get(key) ?? store.get(key);
  return Array.isArray(kept) ? kept : [];
}
/** False when only this page remembers it. */
function write(key, ops) {
  if (!ops.length) { memory.delete(key); store.remove(key); return true; }
  if (store.set(key, ops)) { memory.delete(key); return true; }
  memory.set(key, ops);
  return false;
}

// ---------- Waiting for the account ----------
let send = null;            // (ops) => what api.send answers; set by state.js
let onSent = () => {};
let uid = null;
const status = { waiting: 0, failing: false, refused: false, why: "" };
/** {waiting: how many steps aren't in the account yet, failing: true once sending them has failed, refused, why} */
export const saveStatus = () => ({ ...status });
function tell(change) {
  const before = JSON.stringify(status);
  Object.assign(status, { waiting: uid ? read(BOX(uid)).length : 0 }, change);
  if (!status.waiting) Object.assign(status, { failing: false, refused: false, why: "" });
  if (JSON.stringify(status) !== before) document.dispatchEvent(new CustomEvent("movi:saves"));
}

/** Whose saves these are, and how to send them. Whatever is still waiting from an earlier visit goes first. */
export function openOutbox(account, sender, sent) {
  uid = account;
  send = sender;
  onSent = sent;
  tries = 0;
  tell({});
  if (uid && status.waiting) flushSoon(0);
}
export function closeOutbox() { clearTimeout(timer); uid = null; send = null; tell({}); }
export const waitingOps = (account = uid) => (account ? read(BOX(account)) : []);

let timer = null, tries = 0;
const RETRY = [4000, 15000, 45000, 120000, 300000];
function flushSoon(ms) { clearTimeout(timer); timer = setTimeout(flush, ms); }

/** Keeps these steps and sends them a moment later (`wait` ms: longer while someone is typing). */
export function keep(ops, wait = 0) {
  if (!uid) return;
  let box = read(BOX(uid));
  for (const op of ops) box = addOp(box, { k: newId(), ...op });
  const safe = write(BOX(uid), box);
  tell(safe ? {} : { why: "storage" });
  // While the last try failed, the next one is already planned; a new save is still a good reason to try now.
  flushSoon(wait);
}
/** Only for an account that was deleted: its waiting steps have nowhere to go. */
export function forgetOutbox(account) { write(BOX(account), []); tell({}); }

let running = null, more = false;
/** Sends everything that waits. Resolves when that has worked or failed; never rejects. */
export function flush() {
  clearTimeout(timer);
  if (running) { more = true; return running; }
  // One tab at a time, so that two open pages don't send the same steps side by side.
  const alone = navigator.locks ? (fn) => navigator.locks.request("movi.outbox", fn) : (fn) => fn();
  running = alone(sendAll).catch(() => {}).finally(() => { running = null; if (more) { more = false; flushSoon(0); } });
  return running;
}
async function sendAll() {
  const account = uid;
  for (let round = 0; round < 50; round++) {
    const ops = account && account === uid ? read(BOX(account)) : [];
    if (!ops.length || !send) return tell({});
    let res;
    if (navigator.onLine === false) res = { done: [], error: new Error("You're offline"), offline: true };
    else try { res = await send(ops); } catch (error) { res = { done: [], error, offline: error?.code === "unavailable" }; }
    const done = new Set(res.done);
    // Read again: something may have been saved, here or in another tab, while this was on its way.
    if (done.size) write(BOX(account), read(BOX(account)).filter((op) => !done.has(op.k)));
    if (account !== uid) return;
    if (done.size) onSent(res);
    if (res.error) {
      tell({ failing: true, refused: !res.offline, why: status.why === "storage" ? "storage" : res.offline ? "offline" : "refused" });
      return flushSoon(RETRY[Math.min(tries++, RETRY.length - 1)]);
    }
    tries = 0;
    tell({ failing: false, refused: false, why: "" });
  }
}
if (typeof addEventListener === "function") {
  const again = () => { if (uid && read(BOX(uid)).length) flushSoon(0); };
  addEventListener("online", again);
  document.addEventListener("visibilitychange", again);   // coming back, and also just before the phone puts the page away
  addEventListener("storage", (e) => { if (uid && e.key === BOX(uid)) tell({}); });
  // Only where the browser can't store anything: closing the page now would lose the save.
  addEventListener("beforeunload", (e) => { if (memory.size) { flush(); e.preventDefault(); } });
}

// ---------- The person's own lists, as last seen ----------
export const readCopy = () => { const c = store.get(COPY); return c?.v === 1 && c.uid ? c : null; };
export const writeCopy = (copy) => { if (!store.set(COPY, { v: 1, ...copy })) store.remove(COPY); };
export const dropCopy = () => store.remove(COPY);

// ---------- Without an account ----------
export const guestOps = () => read(GUEST);
/** False when only this page remembers it. */
export function keepGuest(ops) {
  let box = read(GUEST);
  for (const op of ops) box = addOp(box, { k: newId(), ...op });
  // A later step about the same film makes the earlier ones pointless.
  const last = new Map();
  box.forEach((op, i) => { if (op.film != null && ["rank", "unrank", "watch", "unwatch", "unbacklog"].includes(op.t)) last.set(`${op.t.replace("un", "")}${op.film}`, i); });
  box = box.filter((op, i) => op.film == null || !["rank", "unrank", "watch", "unwatch"].includes(op.t) || last.get(`${op.t.replace("un", "")}${op.film}`) === i);
  return write(GUEST, box);
}
export const forgetGuest = () => { write(GUEST, []); };
