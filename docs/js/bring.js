// Films out of the file another site hands out: Letterboxd's export (a ZIP, or the CSV files in it) and IMDb's CSV.
// Read in the browser; the file goes nowhere. Loaded only when somebody brings one (views/torank.js).
//
// What comes out is {from, seen: [{title, other, year, rating}], want: [{title, other, year}], skipped}: films watched,
// films they want to see, and how many series, episodes and games were left out.

/** Rows of a CSV file, by the rules spreadsheets write them: "quoted, with a comma", "" for a quote, line breaks inside. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = []; cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

const COLUMNS = {
  title: ["name", "title", "film", "movie"], other: ["original title"], year: ["year", "release year"],
  rating: ["rating", "your rating", "my rating"], kind: ["title type", "type"], link: ["letterboxd uri", "url"], watched: ["watched date", "date rated"],
};
/** Which column holds what, going by the first line; null when it isn't the first line of such a file. */
function columnsOf(head) {
  const names = head.map((h) => h.replace(/^\uFEFF/, "").trim().toLowerCase());
  const at = {};
  for (const [k, words] of Object.entries(COLUMNS)) { const i = words.map((w) => names.indexOf(w)).find((n) => n >= 0); if (i !== undefined) at[k] = i; }
  return at.title !== undefined && (at.year !== undefined || at.link !== undefined) ? at : null;
}
/** Whether this text is such a file rather than a list somebody typed. */
export const isExport = (text) => { const line = text.slice(0, 600).split(/\r?\n/).find((l) => l.trim()) || ""; return line.includes(",") && !!columnsOf(parseCsv(line)[0] || []); };

const NOT_FILMS = /series|episode|game|podcast|music/i;
const readYear = (x) => { const n = Number(/\b(1[89]\d\d|20\d\d)\b/.exec(x || "")?.[1]); return n || 0; };

/** One CSV file. `name` tells a list of wishes from a list of films seen. */
export function readTable(text, name = "") {
  const rows = parseCsv(text);
  const at = columnsOf(rows[0] || []);
  if (!at) return null;
  const from = /letterboxd uri/i.test(rows[0].join(",")) ? "Letterboxd" : /^\W*(position,)?const,/i.test(rows[0].join(",")) ? "IMDb" : "";
  const films = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const title = (r[at.title] || "").trim();
    if (!title) continue;
    if (at.kind !== undefined && NOT_FILMS.test(r[at.kind] || "")) { skipped++; continue; }
    films.push({ title: title.slice(0, 200), other: (r[at.other] || "").trim().slice(0, 200), year: readYear(r[at.year]), rating: Number(r[at.rating]) || 0 });
  }
  return { from, want: /watch[\s_-]*list|to[\s_-]*watch/i.test(name), films, skipped };
}

// ---------- ZIP ----------
const TOO_BIG = 40e6;
/** As text: UTF-8, or what older exports were written in. */
function decode(bytes) { try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { return new TextDecoder("windows-1252").decode(bytes); } }
/** The files in a ZIP that `wanted(name)` picks: [{name, text}]. */
export async function unzip(buffer, wanted) {
  const v = new DataView(buffer);
  // The table of contents is announced at the end, before a comment of up to 64 KB.
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That isn't a ZIP file.");
  const out = [];
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0 && v.getUint32(p, true) === 0x02014b50; n--) {
    const how = v.getUint16(p + 10, true), packed = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true), len = v.getUint16(p + 28, true), start = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, p + 46, len));
    p += 46 + len + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!wanted(name) || size > TOO_BIG) continue;
    const data = new Uint8Array(buffer, start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true), packed);
    const bytes = how === 0 ? data : how === 8 ? new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))) : null;
    if (bytes) out.push({ name, text: decode(how === 0 ? bytes : await bytes.arrayBuffer()) });
  }
  return out;
}

// Of Letterboxd's export: not what was deleted, nor lists of films somebody may never have seen.
const LETTERBOXD = /^(watched|ratings|diary|reviews|watchlist)\.csv$/i;
const inTop = (path) => { const parts = path.split("/").filter(Boolean); return parts.length < 3 && LETTERBOXD.test(parts.at(-1)) && !/^(deleted|orphaned|likes|lists)$/i.test(parts.at(-2) || ""); };

/** The files in folders that were dropped: Safari unpacks a ZIP as it arrives. */
export async function filesIn(entries) {
  const out = [];
  for (const e of entries) {
    const inside = e.isDirectory ? await new Promise((ok) => e.createReader().readEntries(ok, () => ok([]))) : [e];
    for (const f of inside) if (f.isFile && (!e.isDirectory || LETTERBOXD.test(f.name))) out.push(await new Promise((ok, no) => f.file(ok, no)));
  }
  return out;
}

/** Everything in these files, each film once: {from, seen, want, skipped}. Throws with words for the reader when nothing in them is a list of films. */
export async function readFiles(files) {
  const tables = [];
  for (const file of files) {
    if (file.size > TOO_BIG) throw new Error(`${file.name} is too big to be a list of films.`);
    const buffer = await file.arrayBuffer();
    const zip = buffer.byteLength > 22 && new DataView(buffer).getUint32(0, true) === 0x04034b50;
    for (const f of zip ? await unzip(buffer, inTop) : [{ name: file.name, text: decode(buffer) }]) { const t = readTable(f.text, f.name); if (t) tables.push(t); }
  }
  if (!tables.length) throw new Error("No list of films in there. Movi reads the ZIP or CSV files that Letterboxd and IMDb export.");
  return together(tables);
}
/** The same, from the text of one file. */
export const readText = (text) => together([readTable(text)].filter(Boolean));

function together(tables) {
  const seen = new Map(), want = new Map();
  for (const t of tables) for (const f of t.films) {
    const key = `${f.title.toLowerCase()}|${f.year}`, into = t.want ? want : seen;
    const have = into.get(key);
    if (have) have.rating ||= f.rating; else into.set(key, { ...f });
  }
  for (const key of seen.keys()) want.delete(key);
  return { from: tables.find((t) => t.from)?.from || "", seen: [...seen.values()], want: [...want.values()], skipped: tables.reduce((n, t) => n + t.skipped, 0) };
}
