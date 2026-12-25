// Makes the pictures that chat apps show for shared links: docs/link-daily.jpg, link-night.jpg and link-top.jpg.
// Only posters that Movi draws itself, so they can stay whatever pictures the site uses.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && node link_pictures.cjs
const { chromium } = require('playwright');
const path = require('path');
const BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
const F = {
  alien: { id: 11, title: 'Alien', year: 1979, genres: ['Science Fiction'] }, thing: { id: 5, title: 'The Thing', year: 1982, genres: ['Horror'] },
  jaws: { id: 21, title: 'Jaws', year: 1975, genres: ['Thriller'] }, heat: { id: 33, title: 'Heat', year: 1995, genres: ['Crime'] },
  up: { id: 12, title: 'Up', year: 2009, genres: ['Adventure'] }, grease: { id: 9, title: 'Grease', year: 1978, genres: ['Musical'] }, big: { id: 14, title: 'Big', year: 1988, genres: ['Comedy'] },
};
const PICTURES = {
  daily: { h: 'Do we<br>agree?', p: 'Movi Daily Five. Five pairs of films, the same for everyone.', films: [['thing', 660, 120, 235, -5], ['alien', 925, 120, 235, 5]], extra: '<i class="or">or</i>' },
  night: { h: 'What do we<br>watch tonight?', p: 'Say yes or no to ten films. See what you all want.', films: [['heat', 690, 150, 215, -12], ['grease', 905, 150, 215, 11], ['jaws', 790, 105, 235, 0]], extra: '<i class="yes">Yes</i>' },
  top: { h: "A friend's<br>best films", p: 'See the list. Then make your own.', films: [['big', 665, 215, 165, 0], ['up', 1005, 215, 165, 0], ['alien', 815, 130, 205, 0]], extra: '<i class="n" style="left:806px;top:118px;background:#d63a3f">1</i><i class="n" style="left:656px;top:203px">2</i><i class="n" style="left:996px;top:203px">3</i>' },
};
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  await page.goto(BASE + 'about.html');
  for (const [name, { h, p, films, extra }] of Object.entries(PICTURES)) {
    await page.evaluate(async ({ h, p, films, extra, F }) => {
      const { titlePosterHTML } = await import(new URL('js/title-poster.js', location.href).href);
      document.head.innerHTML = `<link rel="stylesheet" href="fonts/fonts.css"><link rel="stylesheet" href="title-poster.css"><style>
        body { margin: 0; width: 1200px; height: 630px; overflow: hidden; position: relative; background: radial-gradient(760px 620px at 82% 30%, rgba(214,58,63,.38), transparent), #161616; color: #f2f0ee; font-family: Poppins; }
        .l { position: absolute; left: 70px; top: 96px; width: 560px; } .l b { font: 400 66px Righteous; background: linear-gradient(90deg, #ff8589, #e5484d); -webkit-background-clip: text; color: transparent; }
        h1 { font-size: 72px; line-height: 1.06; margin: 34px 0 22px; letter-spacing: -.02em; } p { font-size: 27px; line-height: 1.4; color: #b4b1ae; margin: 0; max-width: 480px; }
        .poster { position: absolute; aspect-ratio: 2/3; border-radius: 16px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.55); } i { position: absolute; font-style: normal; font-weight: 700; display: grid; place-items: center; }
        .or { left: 870px; top: 268px; width: 78px; height: 78px; border-radius: 50%; background: #161616; color: #d8d5d2; font-size: 26px; } .yes { left: 850px; top: 400px; padding: 8px 28px; border-radius: 99px; background: #6fdcb0; color: #1b1b1b; font-size: 34px; rotate: -8deg; }
        .n { width: 52px; height: 52px; border-radius: 50%; background: #353535; font-size: 26px; }</style>`;
      document.body.innerHTML = `<div class="l"><b>movi</b><h1>${h}</h1><p>${p}</p></div>${films.map(([f, x, y, w, r]) => `<div class="poster" style="left:${x}px;top:${y}px;width:${w}px;rotate:${r}deg">${titlePosterHTML(F[f])}</div>`).join('')}${extra}`;
      await new Promise((r) => setTimeout(r, 500));
      await document.fonts.ready;
    }, { h, p, films, extra, F });
    await page.screenshot({ path: path.join(__dirname, '..', 'docs', `link-${name}.jpg`), type: 'jpeg', quality: 82 });
  }
  await browser.close();
})();
