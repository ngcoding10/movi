// What someone did, written down as small steps ("put film 12 between 7 and 30") instead of as the whole list.
// A step can be applied to whatever the list looks like by the time it arrives, so ranking on a phone and on a
// computer never undo each other. Nothing here touches the page or the network: saves.js keeps the steps until the
// account has them, api/firebase.js and api/demo.js apply them to the account, state.js to what is on the screen.
//
// The steps, as {k: its own id, t: kind, ...}:
//   rank      film, bucket, above, below, frac (see placeAt), at (ms)
//   unrank    film
//   entry     film, patch: only the watch details that changed; or clear: true (the film left the list)
//   watch     film, from (who recommended it, or null), at     unwatch    film
//   backlog   films, at                                        unbacklog  film
//   post      id, kind, film, bucket, score, note              a post in the feed
export const BUCKET_ORDER = ["loved", "fine", "disliked"];
const NEAR = 5;

/** Where a film goes in a list it isn't in yet, told by its neighbours, nearest first. */
export function placeAt(list, index) {
  return {
    above: list.slice(Math.max(0, index - NEAR), index).reverse(),
    below: list.slice(index, index + NEAR),
    frac: list.length ? index / list.length : 0,
  };
}

/** The index that placeAt described, in a list that may have changed since. */
export function indexFor(list, { above = [], below = [], frac = 0 }) {
  for (let i = 0; i < NEAR; i++) {
    const a = above[i] == null ? -1 : list.indexOf(above[i]);
    if (a >= 0) return a + 1;
    const b = below[i] == null ? -1 : list.indexOf(below[i]);
    if (b >= 0) return b;
  }
  return Math.max(0, Math.min(list.length, Math.round(frac * list.length)));
}

/** The three ranked lists after these steps. The lists given are left as they are. */
export function applyListOps(lists, ops) {
  const out = Object.fromEntries(BUCKET_ORDER.map((b) => [b, [...(lists[b] || [])]]));
  for (const op of ops) {
    if (op.t !== "rank" && op.t !== "unrank") continue;
    for (const b of BUCKET_ORDER) if (out[b].includes(op.film)) out[b] = out[b].filter((id) => id !== op.film);
    if (op.t === "rank" && out[op.bucket]) out[op.bucket].splice(indexFor(out[op.bucket], op), 0, op.film);
  }
  return out;
}

export const sameLists = (a, b) => BUCKET_ORDER.every((k) => (a[k] || []).length === (b[k] || []).length && (a[k] || []).every((id, i) => id === b[k][i]));

/**
 * A new step added to those still waiting. Typing a note makes one step, not one per letter, and taking something
 * back before it was sent leaves nothing to send. A step that is changed gets a new id: another tab may be sending
 * the old one this moment.
 */
export function addOp(waiting, op) {
  const same = (o) => o.film === op.film;
  if (op.t === "entry" && op.patch) {
    const last = waiting.findLast?.((o) => o.t === "entry" && same(o)) ?? [...waiting].reverse().find((o) => o.t === "entry" && same(o));
    if (last?.patch) return [...waiting.filter((o) => o !== last), { ...op, patch: { ...last.patch, ...op.patch } }];
  }
  if (op.t === "unwatch") return [...waiting.filter((o) => !((o.t === "watch" || (o.t === "post" && o.kind === "want")) && same(o))), op];
  return [...waiting, op];
}
