// Draws a share card: a picture as large as a phone's screen (1080 x 1920) with somebody's top films on it.
import { film, artwork, genreNames } from "./films.js";
import { posterParts } from "./title-poster.js";

const W = 1080, H = 1920;
const FONT = "Poppins, system-ui, sans-serif";

async function picture(url, options = {}) {
  const res = await fetch(url, { mode: "cors", referrerPolicy: "no-referrer", ...options });
  if (!res.ok) throw new Error(String(res.status));
  return createImageBitmap(await res.blob());
}
// Which artwork a film has may still have to be read.
async function artOf(f, size) {
  for (let i = 0; i < 40; i++) {
    const art = artwork(f, size);
    if (art !== undefined) return art;
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}
/** A film's poster, or null when Movi has to draw one: a free picture asks for its author's name, which a card has no room for. */
async function poster(f, size) {
  const art = await artOf(f, size);
  if (art?.kind !== "poster" || !art.url.includes("image.tmdb.org")) return null;
  // (A copy that the page itself loaded may not be allowed on a canvas, so the second try skips the browser's store.)
  return picture(art.url).catch(() => picture(art.url, { cache: "reload" })).catch(() => null);
}
const svgImage = (svg) => new Promise((yes) => {
  const img = new Image();
  img.onload = () => yes(img);
  img.onerror = () => yes(null);
  img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
});

function lines(c, text, width, most) {
  const out = [""];
  for (const word of String(text).split(/\s+/)) {
    const next = out.at(-1) ? `${out.at(-1)} ${word}` : word;
    if (c.measureText(next).width <= width || !out.at(-1)) out[out.length - 1] = next;
    else out.push(word);
  }
  if (out.length <= most) return out;
  const kept = out.slice(0, most);
  while (kept[most - 1].length > 1 && c.measureText(`${kept[most - 1]}…`).width > width) kept[most - 1] = kept[most - 1].slice(0, -1).trimEnd();
  kept[most - 1] += "…";
  return kept;
}

async function drawPoster(c, id, place, x, y, w) {
  const f = film(id), h = w * 1.5, r = Math.max(10, w * 0.05);
  const img = await poster(f, w > 260 ? "l" : "m");
  c.save();
  c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 36; c.shadowOffsetY = 14;
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = "#2b2b2b"; c.fill();
  c.restore();
  c.save();
  c.beginPath(); c.roundRect(x, y, w, h, r); c.clip();
  if (img) {
    const k = Math.max(w / img.width, h / img.height);
    c.drawImage(img, x + (w - img.width * k) / 2, y + (h - img.height * k) / 2, img.width * k, img.height * k);
  } else {
    const { ground, ink, svg } = posterParts({ id: f.id, title: f.title, year: f.year, genres: genreNames(f) });
    c.fillStyle = ground; c.fillRect(x, y, w, h);
    const art = await svgImage(svg);
    if (art) c.drawImage(art, x, y, w, h * 0.634);
    c.fillStyle = ink; c.textAlign = "left"; c.textBaseline = "alphabetic";
    let size = w * 0.145, text;
    do { c.font = `700 ${size}px ${FONT}`; text = lines(c, f.title, w * 0.86, 3); size *= 0.92; } while (size > w * 0.07 && (text.at(-1).endsWith("…") || text.some((t) => c.measureText(t).width > w * 0.86)));
    text.forEach((t, i) => c.fillText(t, x + w * 0.07, y + h * 0.634 + (size / 0.92) * (1 + i * 1.08)));
  }
  c.restore();
  // Its place, on the corner.
  const R = Math.max(26, w * 0.105);
  c.beginPath(); c.arc(x + R * 0.75, y + R * 0.75, R, 0, 7); c.fillStyle = place === 1 ? "#d63a3f" : "#161616"; c.fill();
  c.lineWidth = 4; c.strokeStyle = place === 1 ? "#ff8589" : "rgba(255,255,255,.28)"; c.stroke();
  c.fillStyle = "#fff"; c.font = `700 ${R * 1.05}px ${FONT}`; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(String(place), x + R * 0.75, y + R * 0.8);
  return !!img;
}

/** Where the posters stand: the first three as a podium, the rest in rows of four. [{x, y, w}] in order of place. */
export function layout(n, top, bottom) {
  const spots = [], gap = 28;
  const rest = Math.max(0, n - 3), rows = Math.ceil(rest / 4);
  const small = 226, rowH = small * 1.5 + 34;
  const room = bottom - top - rows * rowH;
  const first = Math.min(n === 1 ? 620 : 366, (room - 40) / 1.5), side = first * 0.78;
  const y = top + Math.max(0, (room - first * 1.5 - (rows ? 44 : 0)) / 2);
  const mid = (W - first) / 2;
  if (n === 2) { const w = Math.min(460, first * 1.15); spots.push({ x: W / 2 - w - gap / 2, y, w }, { x: W / 2 + gap / 2, y, w }); } else {
    spots.push({ x: mid, y, w: first });
    if (n > 1) spots.push({ x: mid - gap - side, y: y + (first - side) * 1.5, w: side }, { x: mid + first + gap, y: y + (first - side) * 1.5, w: side });
  }
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(4, rest - r * 4);
    const width = inRow * small + (inRow - 1) * gap;
    for (let k = 0; k < inRow; k++) spots.push({ x: (W - width) / 2 + k * (small + gap), y: y + first * 1.5 + 44 + r * rowH, w: small });
  }
  return spots;
}

/** `facts`: up to three [number, words] in a row under the title. Resolves to a JPEG. */
export async function drawCard({ title, name = "", facts = [], ids }) {
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const c = canvas.getContext("2d");
  await Promise.all([`700 80px Poppins`, `600 40px Poppins`, `400 40px Poppins`, `80px Righteous`].map((f) => document.fonts.load(f, "movi 0Aa").catch(() => {})));
  c.fillStyle = "#161616"; c.fillRect(0, 0, W, H);
  const glow = c.createRadialGradient(W * 0.85, 120, 0, W * 0.85, 120, 1150);
  glow.addColorStop(0, "rgba(214,58,63,.42)"); glow.addColorStop(1, "rgba(214,58,63,0)");
  c.fillStyle = glow; c.fillRect(0, 0, W, H);

  c.textBaseline = "alphabetic"; c.textAlign = "center";
  const red = c.createLinearGradient(W / 2 - 80, 0, W / 2 + 80, 0);
  red.addColorStop(0, "#ff8589"); red.addColorStop(1, "#e5484d");
  c.fillStyle = red; c.font = "76px Righteous, Poppins"; c.fillText("movi", W / 2, 180);
  c.fillStyle = "#f2f0ee";
  let size = 84;
  do { c.font = `700 ${size}px ${FONT}`; size -= 4; } while (c.measureText(title).width > W - 120 && size > 40);
  c.fillText(title, W / 2, 312);
  let top = 372;
  if (name) { c.font = `400 40px ${FONT}`; c.fillStyle = "#a8a5a2"; c.fillText(name, W / 2, 372); top = 432; }
  if (facts.length) {
    const w = (W - 120) / facts.length;
    facts.forEach(([big, small], i) => {
      const x = 60 + w * (i + 0.5);
      let s = 60;
      do { c.font = `700 ${s}px ${FONT}`; s -= 4; } while (c.measureText(big).width > w - 24 && s > 26);
      c.fillStyle = "#ff8589"; c.fillText(big, x, top + 58);
      c.font = `400 30px ${FONT}`; c.fillStyle = "#a8a5a2"; c.fillText(small, x, top + 104);
    });
    top += 156;
  }
  const spots = layout(ids.length, top + 10, H - 170);
  const borrowed = await Promise.all(ids.map((id, i) => drawPoster(c, id, i + 1, spots[i].x, spots[i].y, spots[i].w)));
  c.textAlign = "center"; c.textBaseline = "alphabetic"; c.fillStyle = "#a8a5a2"; c.font = `600 34px ${FONT}`;
  c.fillText(location.host.replace(/^www\./, "") + location.pathname.replace(/\/(index\.html)?$/, ""), W / 2, H - 92);
  if (borrowed.some(Boolean)) { c.font = `400 22px ${FONT}`; c.fillStyle = "#8d8a87"; c.fillText("Posters: TMDB", W / 2, H - 52); }
  return new Promise((yes, no) => canvas.toBlob((b) => (b ? yes(b) : no(new Error("no picture"))), "image/jpeg", 0.9));
}
