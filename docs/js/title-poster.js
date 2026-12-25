// Movi's own posters. Most films have no artwork that a site may freely use, so Movi draws one: the title and
// year set large on a flat colour, with a simple picture made of shapes. The film's genre picks the picture and
// the colours, its decade can change the lettering, and its id varies the details, so a film always gets the
// same poster and neighbours rarely look alike. Nothing here claims to be the film's real artwork.
//
// It is plain HTML with an inline SVG, sized in container units (title-poster.css), so one poster works from a
// 40-pixel thumbnail to the film page. Used by the app (ui.js) and by the list pages (lists/lists.js).

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Small repeatable random numbers from the film's id.
function random(seed) {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// [ground, shape, second shape, small accent, lettering]. Lettering on ground is always at least 5:1.
const INK = "#fbf4e6", NIGHT = "#171519";
const COLOURS = {
  horror: [["#190f14", "#b3262e", "#4a141b", "#efe2c6", INK], ["#101418", "#e6dcc0", "#2a3a3a", "#b3262e", INK], ["#3a0d12", "#e2483d", "#170609", "#f3d9b1", INK]],
  scifi: [["#141a3c", "#ef6f5e", "#2f3c86", "#f6d9a0", INK], ["#0d2b36", "#5fd0c5", "#17505d", "#ffd98a", INK], ["#241640", "#f2a65a", "#523087", "#8fe3e0", INK]],
  romance: [["#7c1f3a", "#f39a8b", "#c33d55", "#fbd9b8", INK], ["#f3c9b6", "#c8344c", "#e9857a", "#7c1f3a", "#4d1024"], ["#3c2247", "#e98aa0", "#8b4b86", "#f8d7a5", INK]],
  comedy: [["#f2b632", "#d8432e", "#1f4e5f", "#fdf3dc", "#2a1a08"], ["#e8573f", "#fcd34d", "#7e1f28", "#fdf3dc", "#2b0a08"], ["#17606b", "#f7b733", "#f0654a", "#fdf3dc", INK]],
  western: [["#c9632c", "#f5c66b", "#7a2f18", "#3b170f", "#2a0f08"], ["#7a2f1d", "#e9913d", "#46180f", "#f6d08a", INK], ["#24474d", "#eb9a4a", "#142c31", "#f6dda8", INK]],
  noir: [["#17181c", "#d9d2c0", "#34373f", "#b3262e", INK], ["#d8d0bd", "#1b1c21", "#8c8677", "#a3262b", "#1b1c21"], ["#1c2430", "#e7b84e", "#33415a", "#f2ead6", INK]],
  crime: [["#1a2233", "#e9b44c", "#2f3f60", "#d8432e", INK], ["#5a1420", "#f0dfc2", "#2a090f", "#e9b44c", INK], ["#123437", "#e4572e", "#1f5a5c", "#f3e3bd", INK]],
  thriller: [["#10181f", "#e4572e", "#22343f", "#f3e3bd", INK], ["#e4572e", "#1b1418", "#a93a1c", "#f7e7c6", "#1b0d0a"], ["#232129", "#c9d65b", "#3f3c4a", "#f4f0e0", INK]],
  mystery: [["#10333a", "#e2b04a", "#1f5b62", "#f4e7c8", INK], ["#2b2145", "#9ac6b8", "#4a3a73", "#f2d08a", INK], ["#1e2a26", "#d8c48a", "#3b5148", "#c94f3d", INK]],
  war: [["#4a4b2c", "#d9b45b", "#2b2c18", "#b8402c", INK], ["#2e2f2b", "#c4502f", "#55574c", "#e8dcbc", INK], ["#d9c08a", "#4d4a2a", "#a3703a", "#a3301f", "#26230f"]],
  music: [["#5b1f6e", "#f7a53b", "#a12f7e", "#7ad3c8", INK], ["#122c4e", "#f2545b", "#22528a", "#fbd15b", INK], ["#f0594a", "#fbd98a", "#8b1e3f", "#1d2b4f", "#260710"]],
  play: [["#1c6e8c", "#f9c74f", "#f3722c", "#fdf3dc", INK], ["#f9c74f", "#e63946", "#1d7874", "#fdf3dc", "#2b1c04"], ["#3d348b", "#f7b801", "#f35b04", "#9ee0d8", INK], ["#17755f", "#f6bd60", "#f28482", "#fdf3dc", INK]],
  documentary: [["#1f2a30", "#e8e2d2", "#3f525c", "#e4572e", INK], ["#e8e2d2", "#23343c", "#a8b0a8", "#d8432e", "#1b2529"], ["#2b4c4a", "#f0e6cf", "#47736e", "#f2a541", INK]],
  adventure: [["#1f5b63", "#f4b860", "#123a40", "#f3e3bd", INK], ["#b9492f", "#f9d08b", "#6d2219", "#3a0f0c", INK], ["#28395f", "#f28f5b", "#16223f", "#f9dfae", INK]],
  fantasy: [["#2d1f56", "#f0c04c", "#5b3f9b", "#e6f0d8", INK], ["#123f3c", "#e8c768", "#1f6a5f", "#f5ecd2", INK], ["#4a1942", "#f4a259", "#80306f", "#f6e2b8", INK]],
  history: [["#5a3a22", "#e6c893", "#3a2314", "#b8402c", INK], ["#dcc79d", "#6b3b24", "#b08a57", "#8f2d1f", "#2e1a0d"], ["#23382f", "#d9b36c", "#3d5b4b", "#eee0bd", INK]],
  portrait: [["#2c3a4f", "#e7b18a", "#45597a", "#f3e3bd", INK], ["#b5533c", "#f4d9b0", "#7a2c22", "#2b1512", INK], ["#30463a", "#e9c69a", "#4f6d5a", "#d8573c", INK]],
  sport: [["#1d6b46", "#f4efdf", "#124a30", "#f2b632", INK], ["#1b3a6b", "#f2b632", "#2c5aa0", "#f4efdf", INK], ["#c2452d", "#f4e2c0", "#8c2a1b", "#1d2b38", INK]],
  action: [["#c8321f", "#f9b233", "#7c1610", "#fdf0d0", INK], ["#17212f", "#f25c27", "#2c4563", "#fbd15b", INK], ["#f2a922", "#1f1a1a", "#d1521d", "#fdf0d0", "#241505"]],
  drama: [["#27374d", "#dda15e", "#526d82", "#f2e8cf", INK], ["#6b2737", "#e8b89a", "#481722", "#f5e6c8", INK], ["#344e41", "#dad7cd", "#588157", "#e9c46a", INK], ["#40304d", "#d8a48f", "#654d78", "#efe6d2", INK], ["#d9c5a0", "#7f4f24", "#b08968", "#a33a28", "#2f1c0c"], ["#1f3b4d", "#e76f51", "#34607a", "#f4e3c1", INK]],
  silent: [["#1b1713", "#d9c7a0", "#3a3128", "#8f2d1f", "#efe2c4"], ["#d9c7a0", "#2b221a", "#a89069", "#8f2d1f", "#241b13"], ["#22262b", "#cfd2cc", "#3d444c", "#a3262b", "#eceade"]],
};

const f1 = (n) => Math.round(n * 10) / 10;
const circle = (x, y, r, c, more = "") => `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${c}"${more}/>`;
const rect = (x, y, w, h, c, more = "") => `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" fill="${c}"${more}/>`;
const poly = (pts, c) => `<path d="M${pts.map((p) => p.map(f1).join(" ")).join("L")}Z" fill="${c}"/>`;
const path = (d, c, more = "") => `<path d="${d}" fill="${c}"${more}/>`;
const line = (d, c, w, more = "") => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${f1(w)}"${more}/>`;

const dark = (hex, k = 0.5) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");

// Every picture fills a box 200 wide and 190 high; the title has the rest of the 200 x 300 poster to itself.
const PICTURES = {
  // A moon behind thorns.
  horror([bg, a, b], r) {
    const x = 60 + r() * 80, spikes = [];
    for (let i = 0; i < 9; i++) {
      const cx = i * 25 + r() * 10 - 5, h = 45 + r() * 105, lean = (r() - 0.5) * 34;
      spikes.push(poly([[cx - 11, 190], [cx + lean, 190 - h], [cx + 11, 190]], i % 3 === 1 ? b : bg));
    }
    return circle(x, 82, 56, a) + rect(0, 176, 200, 14, bg) + spikes.join("");
  },
  // A ringed planet and its moon.
  scifi([, a, b, c], r) {
    const x = 78 + r() * 44, y = 100, tilt = -28 + r() * 56, R = 40 + r() * 14;
    let s = circle(x, y, R + 38, b, ' opacity=".55"');
    for (let i = 0; i < 9; i++) s += circle(r() * 200, r() * 185, 0.9 + r() * 1.5, c);
    s += circle(x, y, R, a);
    const ring = (sweep) => line(`M${f1(x - R * 1.75)} ${y}A${f1(R * 1.75)} ${f1(R * 0.42)} 0 0 ${sweep} ${f1(x + R * 1.75)} ${y}`, c, 5);
    s = s.replace(circle(x, y, R, a), `<g transform="rotate(${f1(tilt)} ${f1(x)} ${y})">${ring(1)}</g>${circle(x, y, R, a)}<g transform="rotate(${f1(tilt)} ${f1(x)} ${y})">${ring(0)}</g>`);
    return s + circle(x + (r() < 0.5 ? -1 : 1) * 62, 34, 9, c);
  },
  // Orbits seen from above.
  orbits([, a, b, c], r) {
    const x = r() < 0.5 ? 30 : 170, y = 176; let s = "";
    for (let i = 5; i > 0; i--) {
      const R = 34 + i * 30, t = (x < 100 ? -1.45 + r() * 1.3 : -1.7 - r() * 1.3), px = x + R * Math.cos(t), py = y + R * Math.sin(t);
      s += `<circle cx="${x}" cy="${y}" r="${R}" fill="none" stroke="${b}" stroke-width="3"/>` + circle(px, py, i === 3 ? 15 : 4 + r() * 6, i % 2 ? c : a);
    }
    return s + circle(x, y, 40, a);
  },
  // Something fast, going up.
  launch([bg, a, b, c], r) {
    const x = 70 + r() * 60; let s = "";
    for (let i = 0; i < 12; i++) s += circle(r() * 200, r() * 170, 0.9 + r() * 1.6, c);
    s += poly([[x - 11, 100], [x - 62, 190], [x + 62, 190], [x + 11, 100]], b) + poly([[x - 7, 100], [x - 30, 190], [x + 30, 190], [x + 7, 100]], a);
    return s + path(`M${f1(x)} 14C${f1(x + 26)} 38 ${f1(x + 24)} 78 ${f1(x + 14)} 104H${f1(x - 14)}C${f1(x - 24)} 78 ${f1(x - 26)} 38 ${f1(x)} 14Z`, c) + circle(x, 58, 8, bg)
      + poly([[x - 18, 78], [x - 34, 112], [x - 13, 102]], a) + poly([[x + 18, 78], [x + 34, 112], [x + 13, 102]], a);
  },
  // Moonlight on water.
  moonlight([bg, a, b, c], r) {
    const x = 66 + r() * 68; let s = circle(x, 70, 42, c) + rect(0, 104, 200, 86, b);
    for (let i = 0; i < 6; i++) { const w = 74 - i * 9 + r() * 14; s += rect(x - w / 2 + (r() - 0.5) * 16, 112 + i * 13, w, 5, i % 2 ? a : c, ' rx="2.5"'); }
    return s + circle(x + 15, 60, 35, bg, ' opacity=".12"');
  },
  // Balloons.
  balloons([, a, b, c], r) {
    let s = ""; const cs = [a, b, c, a, b];
    for (let i = 0; i < 5; i++) {
      const x = 28 + i * 36 + (r() - 0.5) * 14, y = 40 + r() * 62, R = 21 + r() * 9;
      s = line(`M${f1(x)} ${f1(y + R + 6)}Q${f1(x + (r() - 0.5) * 40)} ${f1((y + 190) / 2)} 100 196`, c, 1.6) + s + path(`M${f1(x - 4.5)} ${f1(y + R * 1.2 + 6)}h9l-4.5 -9Z`, cs[i]) + `<ellipse cx="${f1(x)}" cy="${f1(y)}" rx="${f1(R)}" ry="${f1(R * 1.2)}" fill="${cs[i]}"/>` + circle(x - R * 0.35, y - R * 0.45, R * 0.16, "#fff", ' opacity=".45"');
    }
    return s;
  },
  // Rolling hills and a big sun.
  hills([, a, b, c], r) {
    const x = 40 + r() * 120, k = r() * 40; let s = circle(x, 78, 40, a);
    for (let i = 0; i < 12; i++) { const p = (i / 12) * Math.PI * 2; s += line(`M${f1(x + 50 * Math.cos(p))} ${f1(78 + 50 * Math.sin(p))}L${f1(x + 62 * Math.cos(p))} ${f1(78 + 62 * Math.sin(p))}`, a, 5, ' stroke-linecap="round"'); }
    return s + path(`M0 ${f1(130 - k / 3)}Q50 ${f1(88 + k)} 110 132T200 ${f1(118 + k / 2)}V190H0Z`, b) + path(`M0 160Q60 ${f1(120 + k / 2)} 120 158T200 150V190H0Z`, c);
  },
  // Speed.
  speed([, a, b, c], r) {
    const up = r() < 0.5; let s = "", y = -6;
    while (y < 230) { const h = 7 + r() * 17, x = r() * 130; s += rect(x - 60, y, 220 + r() * 60, h, [a, b, a, c][Math.floor(r() * 4)], ` rx="${f1(h / 2)}"`); y += h + 7 + r() * 7; }
    return `<g transform="rotate(${up ? -24 : 24} 100 95)">${s}</g>`;
  },
  // A fingerprint.
  print([, a, , c], r) {
    let s = ""; const x = 100 + (r() - 0.5) * 26, turn = (r() - 0.5) * 40;
    for (let i = 0; i < 8; i++) { const R = 7 + i * 9.6, L = 2 * Math.PI * R, gap = i ? 8 + r() * 22 : 0; s += `<ellipse cx="${f1(x)}" cy="98" rx="${f1(R * 0.8)}" ry="${f1(R)}" fill="none" stroke="${i === 4 ? c : a}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${f1(L * (0.3 + r() * 0.3) - gap)} ${f1(gap + 6)}" transform="rotate(${f1(r() * 360)} ${f1(x)} 98)"/>`; }
    return `<g transform="rotate(${f1(turn)} ${f1(x)} 98)">${s}</g>`;
  },
  // Confetti.
  confetti([, a, b, c], r) {
    let s = ""; const cs = [a, b, c];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 6; i++) {
      const x = 18 + i * 33 + (r() - 0.5) * 12, y = 16 + j * 37 + (r() - 0.5) * 12, k = Math.floor(r() * 4), col = cs[Math.floor(r() * 3)], t = f1(r() * 360);
      s += k === 0 ? circle(x, y, 8 + r() * 4, col) : k === 1 ? `<g transform="rotate(${t} ${f1(x)} ${f1(y)})">${rect(x - 4, y - 13, 8, 26, col, ' rx="4"')}</g>`
        : k === 2 ? `<g transform="rotate(${t} ${f1(x)} ${f1(y)})">${path(`M${f1(x - 13)} ${f1(y)}a13 13 0 0 1 26 0Z`, col)}</g>` : line(`M${f1(x - 13)} ${f1(y)}q6.5 -13 13 0t13 0`, col, 5, ' stroke-linecap="round"');
    }
    return s;
  },
  // A lit window in a dark house.
  house([bg, a, b, c], r) {
    const x = 84 + r() * 32, w = Math.floor(r() * 4); let s = circle(x > 100 ? 40 : 160, 44, 22, c);
    s += poly([[x - 66, 100], [x, 40], [x + 66, 100]], b) + rect(x - 52, 98, 104, 92, b) + rect(x + 22, 46, 15, 36, b);
    for (let i = 0; i < 4; i++) { const wx = x - 36 + (i % 2) * 48, wy = 108 + Math.floor(i / 2) * 40, on = i === w; s += rect(wx, wy, 24, 26, on ? a : bg) + (on ? rect(wx + 10.5, wy, 3, 26, b) + rect(wx, wy + 11.5, 24, 3, b) : ""); }
    return s;
  },
  // Two circles sharing their middle.
  romance([, a, b, c], r) {
    const R = 50, d = 24 + r() * 10, y = 98, tilt = -24 + r() * 48, h = Math.sqrt(R * R - d * d);
    return `<g transform="rotate(${f1(tilt)} 100 ${y})">${circle(100 - d, y, R, a)}${circle(100 + d, y, R, b)}${path(`M100 ${f1(y - h)}A${R} ${R} 0 0 1 100 ${f1(y + h)}A${R} ${R} 0 0 1 100 ${f1(y - h)}Z`, c)}</g>`;
  },
  // Quarter-circle tiles.
  comedy([, a, b, c], r) {
    let s = "";
    const n = 4, u = 50, cs = [a, b, a, c];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = i * u, y = j * u - 10, k = Math.floor(r() * 5), col = cs[Math.floor(r() * cs.length)];
      if (k === 4) { s += circle(x + u / 2, y + u / 2, u / 2, col); continue; }
      const [px, py] = [[x, y], [x + u, y], [x + u, y + u], [x, y + u]][k];
      const sx = k === 0 || k === 3 ? u : -u, sy = k < 2 ? u : -u;
      s += path(`M${px} ${py}h${sx}A${u} ${u} 0 0 ${k % 2 ? 0 : 1} ${px} ${py + sy}Z`, col);
    }
    return s;
  },
  // A low sun and table mountains.
  western([bg, a, b, c], r) {
    const x = 50 + r() * 100, m = r() * 50;
    return circle(x, 104, 52, a) + [0, 1, 2].map((i) => rect(0, 100 + i * 13, 200, 2.5 + i * 2, bg)).join("")
      + poly([[-10, 160], [6 + m, 158], [16 + m, 112], [62 + m, 112], [74 + m, 160]], b)
      + poly([[120 + m / 2, 160], [130 + m / 2, 130], [170 + m / 2, 130], [180 + m / 2, 160]], b) + rect(0, 156, 200, 34, b)
      + path(`M${f1(160 - m)} 190v-46m0 30h-12v-16m12 22h12v-20`, "none", ` stroke="${c}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"`);
  },
  // Light through blinds.
  noir([bg, a, b, c], r) {
    const lean = 18 + r() * 26, dir = r() < 0.5 ? 1 : -1;
    let s = rect(0, 0, 200, 190, b);
    for (let i = 0; i < 9; i++) { const y = 6 + i * 21; s += poly([[0, y + dir * lean], [200, y - dir * lean], [200, y - dir * lean + 9], [0, y + dir * lean + 9]], a); }
    const x = 70 + r() * 60;   // a hat and coat, cut out of the light
    return s + path(`M${f1(x - 64)} 190C${f1(x - 58)} 142 ${f1(x - 30)} 138 ${f1(x - 15)} 132V112H${f1(x + 15)}V132C${f1(x + 30)} 138 ${f1(x + 58)} 142 ${f1(x + 64)} 190Z`, bg)
      + circle(x, 96, 23, bg) + path(`M${f1(x - 44)} 90Q${f1(x)} 76 ${f1(x + 44)} 90Q${f1(x)} 100 ${f1(x - 44)} 90ZM${f1(x - 24)} 86L${f1(x - 19)} 54Q${f1(x)} 46 ${f1(x + 19)} 54L${f1(x + 24)} 86Z`, bg) + rect(x - 23, 76, 46, 5, c);
  },
  // A searchlight over rooftops.
  crime([bg, a, b, c], r) {
    const left = r() < 0.5, x0 = left ? 0 : 200, x1 = left ? 130 + r() * 30 : 70 - r() * 30;
    let s = poly([[x0, 190], [x1 - 34, 62], [x1 + 34, 62]], b) + circle(x1, 58, 35, a), x = 0;
    while (x < 200) { const w = 18 + r() * 24, h = 22 + r() * 62; s += rect(x, 190 - h, w + 0.6, h, dark(bg)); if (r() < 0.75) s += rect(x + w / 2 - 2.5, 190 - h + 9, 5, 7, r() < 0.4 ? c : a); x += w; }
    return s;
  },
  // Rooms within rooms, turning.
  thriller([bg, a, b, c], r) {
    let s = ""; const turn = (r() < 0.5 ? -1 : 1) * (5 + r() * 6), n = 8;
    for (let i = 0; i < n; i++) { const w = 190 - i * 24; s += `<g transform="rotate(${f1(i * turn)} 100 95)">${rect(100 - w / 2, 95 - w / 2, w, w, i % 2 ? bg : i % 4 ? b : a)}</g>`; }
    return s + circle(100, 95, 7, c);
  },
  // An eye at a keyhole.
  mystery([bg, a, b, c], r) {
    const y = 74, x = 100;
    let s = ""; for (let i = 5; i > 0; i--) s += circle(x, y + 6, 22 + i * 18, i % 2 ? b : bg);
    return s + path(`M${x - 13} ${y + 14}L${x - 28} 172H${x + 28}L${x + 13} ${y + 14}Z`, a) + circle(x, y, 32, a) + circle(x + (r() - 0.5) * 18, y, 11, bg) + circle(x + (r() - 0.5) * 6, y - 2, 3.5, c);
  },
  // Ranks of chevrons.
  war([, a, b, c], r) {
    let s = circle(40 + r() * 120, 56, 34, c); const n = 5, up = 34 + r() * 26;
    for (let i = 0; i < n; i++) { const y = 92 + i * 25; s += poly([[-4, y + up], [100, y], [204, y + up], [204, y + up + 14], [100, y + 14], [-4, y + up + 14]], i % 2 ? b : a); }
    return `<g clip-path="inset(0 0 -40 0)">${s}</g>`;
  },
  // A record.
  music([bg, a, b, c], r) {
    const x = r() < 0.5 ? 46 : 154, y = 96, R = 104; let s = circle(x, y, R, b);
    for (let i = 0; i < 4; i++) s += line(`M${x - R + 12 + i * 15} ${y}a${R - 12 - i * 15} ${R - 12 - i * 15} 0 1 0 ${2 * (R - 12 - i * 15)} 0a${R - 12 - i * 15} ${R - 12 - i * 15} 0 1 0 ${-2 * (R - 12 - i * 15)} 0`, bg, 2.5);
    return s + circle(x, y, 38, a) + circle(x, y, 7, bg) + circle(x > 100 ? 26 : 174, 34, 13, c);
  },
  // Building blocks.
  play([, a, b, c], r) {
    const kinds = [(x, y, k) => circle(x + 32, y + 32, 32, k), (x, y, k) => rect(x, y, 64, 64, k, ' rx="10"'), (x, y, k) => poly([[x, y + 64], [x + 32, y], [x + 64, y + 64]], k),
      (x, y, k) => path(`M${x} ${y + 64}V${y + 32}a32 32 0 0 1 64 0v32h-20V${y + 34}a12 12 0 0 0-24 0v30Z`, k), (x, y, k) => path(`M${x} ${y + 64}a32 32 0 0 1 64 0Z`, k) + circle(x + 32, y + 18, 11, k)];
    let s = "", last = -1; const cs = [a, b, c, a, c, b];
    for (let row = 0; row < 3; row++) for (let i = 0; i < 3; i++) {
      if (row === 0 && r() < 0.45) continue;
      let k; do k = Math.floor(r() * kinds.length); while (k === last); last = k;
      s += kinds[k](1 + i * 67, -4 + row * 65, cs[Math.floor(r() * cs.length)]);
    }
    return s;
  },
  // A lens.
  documentary([bg, a, b, c], r) {
    const x = 84 + r() * 32, y = 96; let s = circle(x, y, 74, b) + circle(x, y, 60, a) + circle(x, y, 44, bg) + circle(x, y, 27, b) + circle(x + 13, y - 14, 8, a) + circle(168, 26, 6, c);
    for (const [cx, cy, dx, dy] of [[14, 16, 1, 1], [186, 176, -1, -1], [14, 176, 1, -1]]) s += line(`M${cx} ${cy + dy * 18}V${cy}H${cx + dx * 18}`, a, 3);
    return s;
  },
  // Peaks at sunrise.
  adventure([bg, a, b, c], r) {
    const p = 50 + r() * 100, q = p > 100 ? p - 62 : p + 62;
    return circle(q, 62, 34, a) + poly([[p - 100, 190], [p, 34], [p + 104, 190]], b) + poly([[p, 34], [p + 104, 190], [p + 18, 190], [p - 6, 112]], bg) + poly([[p, 34], [p - 17, 61], [p - 6, 72], [p + 3, 60], [p + 12, 72], [p + 19, 62]], c)
      + poly([[q - 90, 190], [q, 112], [q + 88, 190]], b) + poly([[q, 112], [q + 88, 190], [q + 12, 190]], a) + line(`M${f1(q - 60)} 190Q${f1(q)} 160 ${f1(p)} 190`, c, 0);
  },
  // A tower gate under a crescent.
  fantasy([bg, a, b, c], r) {
    const x = r() < 0.5 ? 62 : 138, m = 200 - x; let s = circle(m, 48, 27, a) + circle(m + 11, 42, 23, bg);
    for (let i = 0; i < 8; i++) { const sx = r() * 200, sy = r() * 110, k = 2 + r() * 3; s += poly([[sx, sy - k], [sx + k * 0.3, sy - k * 0.3], [sx + k, sy], [sx + k * 0.3, sy + k * 0.3], [sx, sy + k], [sx - k * 0.3, sy + k * 0.3], [sx - k, sy], [sx - k * 0.3, sy - k * 0.3]], c); }
    const tower = (tx, w, h, k) => rect(tx - w / 2, 190 - h, w, h, k) + poly([[tx - w / 2 - 5, 190 - h], [tx, 190 - h - w * 1.25], [tx + w / 2 + 5, 190 - h]], a) + rect(tx - 3, 190 - h + 14, 6, 13, a, ' rx="3"');
    return s + tower(x - 34, 26, 74, b) + tower(x + 34, 26, 62, b) + tower(x, 36, 108, b) + path(`M${x - 12} 190v-30a12 12 0 0 1 24 0v30Z`, bg);
  },
  // An arcade.
  history([bg, a, b, c], r) {
    const w = [100, 66.7, 50][Math.floor(r() * 3)], n = Math.round(200 / w); let s = rect(0, 18, 200, 172, a) + rect(0, 8, 200, 7, b);
    for (let i = 0; i < n; i++) { const x = i * w + w * 0.14, W = w * 0.72; s += path(`M${f1(x)} 190V${f1(48 + W / 2)}a${f1(W / 2)} ${f1(W / 2)} 0 0 1 ${f1(W)} 0V190Z`, i % 2 ? b : bg); }
    return s + circle(Math.floor(r() * n) * w + w / 2, 132, w * 0.17, c);
  },
  // Head and shoulders.
  portrait([bg, a, b, c], r) {
    const side = r() < 0.5 ? 1 : -1;
    return rect(22, 12, 156, 178, b) + circle(100 + side * 34, 62, 30, c, ' opacity=".9"') + path("M36 190C38 146 66 138 86 134V112H114V134C134 138 162 146 164 190Z", a) + `<ellipse cx="100" cy="88" rx="29" ry="36" fill="${a}"/>`
      + path(`M100 52${side > 0 ? "A29 36 0 0 0 100 124V136C70 142 40 150 36 190H100Z" : "A29 36 0 0 1 100 124V136C130 142 160 150 164 190H100Z"}`, bg, ' opacity=".34"');
  },
  // Lanes round a bend.
  sport([, a, b, c], r) {
    const flip = r() < 0.5; let s = "";
    for (let i = 0; i < 6; i++) { const R = 178 - i * 27; s += line(`M${200 - R} 192a${R} ${R} 0 0 1 ${R} ${-R}`, i % 2 ? b : a, i % 2 ? 19 : 5); }
    s += circle(64 + r() * 40, 62 + r() * 26, 17, c);
    return flip ? `<g transform="matrix(-1 0 0 1 200 0)">${s}</g>` : s;
  },
  // A burst.
  action([, a, b, c], r) {
    const x = 60 + r() * 80, y = 88, n = 14; let s = "", t = r();
    for (let i = 0; i < n; i++) { const p = ((i + t) / n) * Math.PI * 2, q = p + Math.PI / n; s += poly([[x, y], [x + 260 * Math.cos(p), y + 260 * Math.sin(p)], [x + 260 * Math.cos(q), y + 260 * Math.sin(q)]], i % 2 ? b : a); }
    const star = []; for (let i = 0; i < 18; i++) { const R = i % 2 ? 24 : 46 + r() * 10, p = (i / 18) * Math.PI * 2; star.push([x + R * Math.cos(p), y + R * Math.sin(p)]); }
    return s + poly(star, c);
  },
  // Quiet rooms and horizons, five ways.
  drama([bg, a, b, c], r) {
    const k = Math.floor(r() * 5), t = r();
    if (k === 0) return rect(0, 112, 200, 78, b) + circle(60 + t * 80, 112, 46, a) + rect(0, 112, 200, 78, b) + [0, 1, 2, 3].map((i) => rect(60 + t * 80 - 34 + i * 7, 122 + i * 15, 68 - i * 14, 6, a)).join("");
    if (k === 1) { const x = 46 + t * 60; return rect(x, 20, 58, 120, a) + poly([[x, 140], [x + 58, 140], [x + 112, 190], [x + 22, 190]], b) + rect(x + 27, 20, 4, 120, bg) + rect(x, 76, 58, 4, bg) + rect(0, 138, x, 3, b) + rect(x + 58, 138, 200, 3, b) + circle(x + 84, 156, 6, c); }
    if (k === 2) { let s = circle(48 + t * 30, 50, 24, c); for (let i = 0; i < 6; i++) s += rect(i * 33.4, 158 - i * 25, 200, 200, i % 2 ? b : a); return `<g>${s}</g>`; }
    if (k === 3) { const flip = t < 0.5; let s = ""; for (let i = 0; i < 5; i++) s += circle(flip ? 0 : 200, 190, 176 - i * 33, [a, bg, b, bg, c][i]); return s; }
    const x = 100 + (t - 0.5) * 60;   // a door left open
    return rect(x - 35, 24, 70, 166, b) + poly([[x - 35, 24], [x + 8, 40], [x + 8, 190], [x - 35, 190]], a) + poly([[x + 8, 190], [x + 35, 190], [x + 35, 24], [x - 35, 24], [x + 8, 40]], c) + circle(x - 1, 112, 3.4, bg);
  },
  // An iris closing.
  silent([bg, a, b, c], r) {
    const x = 74 + r() * 52, y = 82 + r() * 26; let s = rect(0, 0, 200, 190, bg) + circle(x, y, 70, b) + circle(x, y, 56, a);
    const k = Math.floor(r() * 3);
    if (k === 0) s += path(`M${f1(x - 26)} ${f1(y + 12)}q26 -44 52 0q-26 20 -52 0Z`, bg) + circle(x, y + 2, 9, a) + circle(x, y + 2, 4, c);
    else if (k === 1) s += circle(x, y - 12, 14, bg) + path(`M${f1(x - 26)} ${f1(y + 38)}c0 -48 52 -48 52 0Z`, bg);
    else s += poly([[x - 22, y - 20], [x + 26, y], [x - 22, y + 20]], bg);
    return s;
  },
};

// Which picture a genre gets. The first match in this order wins, so the most telling genre decides.
const BY_GENRE = [
  ["Silent", "silent"], ["Horror", "horror"], ["Slasher", "horror"], ["Western", "western"], ["Noir", "noir"], ["War", "war"], ["Documentary", "documentary"],
  ["Animated", "play"], ["Superhero", "action"], ["Science Fiction", "scifi"], ["Sports", "sport"], ["Musical", "music"], ["Fantasy", "fantasy"], ["Supernatural", "mystery"],
  ["Martial Arts", "action"], ["Spy", "mystery"], ["Mystery", "mystery"], ["Crime", "crime"], ["Thriller", "thriller"], ["Disaster", "action"], ["Action", "action"],
  ["Adventure", "adventure"], ["Biography", "portrait"], ["Historical", "history"], ["Family", "play"], ["Romance", "romance"], ["Comedy", "comedy"], ["Satire", "comedy"], ["Teen", "comedy"], ["Drama", "drama"],
];
// Pictures that say the same thing in another way, so that a page of one genre has some variety.
const ALSO = { scifi: ["scifi", "orbits", "launch"], romance: ["romance", "moonlight"], play: ["play", "balloons", "hills", "play"], action: ["action", "speed"], crime: ["crime", "print"], comedy: ["comedy", "confetti"], horror: ["horror", "house"], adventure: ["adventure", "hills"], thriller: ["thriller", "print", "house"] };
const ANY = ["drama", "drama", "adventure", "portrait", "music", "documentary", "romance", "play"];

export function posterStyle({ id = 0, year = 0, genres = [] }) {
  const r = random(id + 7);
  let kind = BY_GENRE.find(([g]) => genres.includes(g))?.[1] || (year && year < 1928 ? "silent" : ANY[Math.floor(r() * ANY.length)]);
  // Two genres that share a picture too often: let a second genre speak now and then.
  if (genres.length > 1 && ["crime", "action", "comedy", "thriller"].includes(kind) && r() < 0.35) {
    const other = BY_GENRE.filter(([g]) => genres.includes(g)).map((x) => x[1]).find((k) => k !== kind);
    if (other) kind = other;
  }
  const set = COLOURS[kind];
  const colours = set[Math.floor(r() * set.length)];
  const same = ALSO[kind];
  return { kind, picture: same ? same[Math.floor(r() * same.length)] : kind, colours, r };
}

// Roughly how wide a word is in Poppins Bold, in ems.
const wide = (w) => { let n = 0; for (const c of w) n += /[iljI.,:;'’!|]/.test(c) ? 0.31 : /[ftr()\-]/.test(c) ? 0.42 : /[mwMW@%—]/.test(c) ? 0.94 : /[A-Z0-9&]/.test(c) ? 0.71 : /[\u0300-\u036f]/.test(c) ? 0 : c.codePointAt(0) > 0x2e80 ? 1.02 : 0.61; return n; };
// The largest lettering (in 200ths of the poster's width) at which the title fits its space.
const SIZES = [40, 36, 32.5, 29, 26, 23.5, 21, 19, 17, 15, 13.5];
function fit(title, width, height) {
  const whole = title.split(/\s+/);
  for (const size of SIZES) {
    const per = width / size;
    // "Spider-Man" is only broken at its hyphen when it doesn't fit on a line whole.
    const words = whole.flatMap((w) => (wide(w) > per ? w.split(/(?<=-)/) : [w])).map(wide);
    let lines = 1, n = 0, ok = true;
    for (const w of words) {
      if (w > per) { ok = false; break; }
      if (n && n + 0.26 + w > per) { lines++; n = w; } else n += (n ? 0.26 : 0) + w;
    }
    if (ok && lines * size * 1.08 <= height) return size;
  }
  return SIZES[SIZES.length - 1];
}

const initials = (t) => {
  const words = t.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const big = words.filter((w) => !/^(the|a|an|of|and|in|to|la|le|el|der|die|das)$/i.test(w));
  const use = big.length ? big : words;
  if (/^\d+$/.test(use[0] || "")) return use[0].slice(0, 3);
  return use.slice(0, 2).map((w) => [...w][0]).join("").toUpperCase() || "·";
};

/**
 * The poster as HTML. It is decoration: the title and year always stand next to it as text too.
 * `picture` is an image element to show in place of the drawing (a free photo or still of the film).
 */
export function titlePosterHTML(film, { picture = "" } = {}) {
  const { kind, picture: drawing, colours, r } = posterStyle(film);
  const title = String(film.title ?? "");
  const retro = film.year >= 1964 && film.year < 1984 && ["comedy", "music", "play", "scifi", "romance", "action"].includes(kind) && /^[\x20-\x7e]+$/.test(title);
  const card = kind === "silent";
  const size = fit(title, card ? 146 : 170, 66) * (retro ? 0.94 : 1);
  const art = PICTURES[drawing](colours, r);
  const lettering = title.split(/(\s+)/).map((w) => (/\S-\S/.test(w) && wide(w) * size < (card ? 146 : 170) ? `<span>${esc(w)}</span>` : esc(w))).join("");
  return `<div class="tp${retro ? " tp-retro" : ""}${card ? " tp-card" : ""}" style="background:${colours[0]};color:${colours[4]};--tp:${f1(size)}" aria-hidden="true">`
    + `<svg viewBox="0 0 200 190" preserveAspectRatio="none">${art}</svg>${picture}`
    + `<div><b dir="auto">${lettering}</b><small>${Number(film.year) || ""}</small></div><u>${esc(initials(title))}</u></div>`;
}

/** The same poster in parts, for a canvas (card.js): the ground, the colour of the lettering, and the drawing. */
export function posterParts(film) {
  const { picture, colours, r } = posterStyle(film);
  return { ground: colours[0], ink: colours[4], svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 190" width="800" height="760" preserveAspectRatio="none">${PICTURES[picture](colours, r)}</svg>` };
}

/** The ground colour alone, for the moment before it is known whether the film has artwork. */
export const posterGround = (film) => posterStyle(film).colours[0];
