// The big catalogue: search beyond the films that are there from the start, saved films from outside it, both picture
// settings (TMDB posters without ads, free pictures with ads), hostile text in the data, and files that can't be had.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && npm run e2e:catalogue
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const SH = path.join(__dirname, 'screenshots', 'catalogue'), BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
fs.mkdirSync(SH, { recursive: true });
const DATA = path.join(__dirname, '..', 'docs', 'data');
const load = (p) => JSON.parse(fs.readFileSync(path.join(DATA, p), 'utf8'));
const index = load('index.json');
const CORE = index.films.length;
const inTail = (id) => load(`more/${Math.floor((id - CORE) / index.more)}.json`)[(id - CORE) % index.more];
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };

(async () => {
  const browser = await chromium.launch();
  // A fresh visitor. `ads`: with an AdSense ID set. `live`: as on the real site, where a guest's page starts without a backend. `world`: what an earlier visit left in this browser.
  async function visitor({ ads = false, live = false, world = null, width = 1280, wiki = { type: 'standard', extract: 'Opening lines from Wikipedia.' }, block = null } = {}) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const hosts = new Set(), errors = [], asked = [];
    ctx.on('request', (r) => { const u = new URL(r.url()); hosts.add(u.host); asked.push(u.host + u.pathname); });
    // Nothing outside this machine is really asked: pictures are one pixel, Wikipedia answers what the test says.
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => {
      const u = new URL(r.request().url());
      if (u.host === 'en.wikipedia.org') return wiki ? r.fulfill({ json: wiki, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 500, body: '' });
      if (/image\.tmdb\.org|upload\.wikimedia\.org/.test(u.host)) return r.fulfill({ contentType: 'image/png', body: PIXEL });
      return r.abort();
    });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.MOVI_CONFIG={${live ? 'firebase:{apiKey:"test",projectId:"test"},' : ''}adsense:{client:"${ads ? 'ca-pub-1234567890123456' : ''}",slots:{}}};` }));
    if (ads) {
      // The film files as tools/site_mode.py makes them with ads: free pictures only.
      const art = load('art.json');
      await ctx.route('**/data/pics/*.json*', (r) => { const n = Number(/pics\/(\d+)/.exec(r.request().url())[1]); const rows = load(`pics/${n}.json`); return r.fulfill({ json: rows.map((x, k) => art[n * 500 + k] || 0) }); });
      await ctx.route('**/data/start.json*', (r) => { const start = load('start.json'); return r.fulfill({ json: { ...start, films: start.films.map((f) => [...f.slice(0, 6), art[f[0]] || 0]) } }); });
    }
    if (block) await ctx.route(block, (r) => r.abort());
    if (world) await ctx.addInitScript((w) => { for (const k in w) if (localStorage.getItem(k) === null) localStorage.setItem(k, w[k]); }, world);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()); });
    page.asked = asked;
    return { ctx, page, hosts, errors, asked };
  }
  const signUp = async (page) => {
    await page.goto(BASE);
    await page.waitForSelector('.welcome');
    await page.fill('[name=display_name]', 'Tail Test');
    await page.fill('[name=email]', 'tail@test.dev');
    await page.fill('[name=password]', 'secret123');
    await page.click('#auth-go');
    await page.waitForSelector('.ob h1');
  };
  const cards = (page) => page.$$eval('#results .card .hit', (e) => e.map((x) => [Number(x.dataset.film), x.querySelector('.meta .t').textContent]));
  const settled = (page) => page.waitForFunction(() => document.querySelector('#results') && !/searching/i.test(document.querySelector('#results').textContent));
  const search = async (page, q) => { await page.fill('#q', q); await page.waitForTimeout(350); await settled(page); return cards(page); };

  // ---- the data itself
  const shards = Math.ceil((index.total - CORE) / index.more);
  ok(CORE > 39259 && index.total > 400000, `the catalogue holds ${index.total} films, ${CORE} of them from the start`);
  ok(fs.readdirSync(path.join(DATA, 'more')).length === shards, 'every film outside the core has a file');
  ok(index.films[0][0] === 'Toy Story 3' && index.films[1][0] !== undefined, 'the first film is still the first film');

  // ---- the first screen, before the film data is there
  {
    // Opens an address with the film lists held back. `then` runs while it is; after it, the file is let through.
    const slow = async (hash, then, { world = null, width = 390 } = {}) => {
      const v = await visitor({ live: true, world, width });
      let open;
      const gate = new Promise((r) => { open = r; });
      await v.ctx.route(/data\/(index|start)\.json/, async (r) => { await gate; await r.continue(); });
      await v.page.addInitScript(() => { window.shift = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.shift += e.value; })).observe({ type: 'layout-shift', buffered: true }); });
      await v.page.goto(BASE + hash);
      await v.page.waitForFunction(() => document.body.dataset.route || document.querySelector('.reel'));
      await then(v.page);
      open();
      return v;
    };
    const place = (page) => page.evaluate(() => ['.w-h1', '.welcome .lead', '.w-ctas .btn', '.w-q', '.w-poster'].map((s) => { const r = document.querySelector(`#view ${s}`).getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.height)].join(); }).join(' '));
    for (const width of [390, 1280]) {
      let before;
      const v = await slow('', async (page) => {
        await page.waitForSelector('.auth [data-act=google]');
        before = await place(page);
        ok(await page.isVisible('.w-ctas .btn') && !(await page.isVisible('.reel')), `${width}: the welcome page is there without the film data`);
        ok(!page.asked.some((a) => /data\/(art|pics)/.test(a)), `${width}: and asks for no pictures yet`);
        ok(!await page.locator('#auth-form').count(), `${width}: accounts are made with Google, not with a form`);
        await page.click('#email-open');
        await page.fill('#auth-form [name=email]', 'typed@early.dev');
      }, { width });
      await v.page.waitForSelector('.w-film[data-wpick]');
      await v.page.waitForTimeout(400);
      ok(before === await place(v.page), `${width}: nothing moves when the films arrive`, `${before}\n${await place(v.page)}`);
      ok(await v.page.evaluate(() => window.shift) < 0.02, `${width}: no layout shift`, String(await v.page.evaluate(() => window.shift)));
      ok(await v.page.inputValue('#auth-form [name=email]') === 'typed@early.dev', `${width}: what was typed stays`);
      await v.page.click('.w-film[data-wpick="0"]');
      ok(/goes higher/.test(await v.page.textContent('#w-said')), `${width}: the pick works`);
      ok(!v.errors.length, `${width}: no errors`, v.errors.join('\n'));
      await v.ctx.close();
    }
    // a tap on either button of the first screen before the scripts are there leads to the way in once it is
    for (const [button, tab, says] of [['.btn', 'signup', 'Your list starts'], ['.linkish', 'signin', 'Welcome back']]) {
      const e = await visitor({ live: true });
      let open;
      const gate = new Promise((r) => { open = r; });
      await e.ctx.route('**/js/app.js*', async (r) => { await gate; await r.continue(); });
      await e.page.goto(BASE, { waitUntil: 'commit' });
      await e.page.click(`.boot .w-ctas ${button}`);
      open();
      await e.page.waitForSelector('.auth [data-act=google]');
      const there = await e.page.waitForFunction((t) => document.querySelector('#join-h').textContent.includes(t) && document.activeElement.dataset.act === 'google', says, { timeout: 5000 }).then(() => true, () => false);
      ok(there && !e.errors.length, `an early tap on "${tab}" leads to the Google button`, e.errors.join('\n'));
      await e.ctx.close();
    }
    let v = await slow('#/search', async (page) => { await page.fill('#q', 'inception'); await page.focus('#q'); });
    await v.page.waitForSelector('#results .card [data-film="12"], #results [data-film="12"]');
    ok(await v.page.evaluate(() => document.activeElement.id === 'q' && document.activeElement.value === 'inception' && document.querySelectorAll('#gchips .chip').length > 15), 'a search typed before the films are there is answered once they are, and the field keeps its focus');
    ok(!v.errors.length, 'search before the films: no errors', v.errors.join('\n'));
    await v.ctx.close();
    v = await slow('#/discover', async (page) => {
      ok(/Browse [\d,]+ films/.test(await page.textContent('.hero')) && await page.locator('.frame .poster').count() > 9, 'Discover shows its opening and plain cards');
      await page.click('.hero a[href="#/welcome"]');
      await page.waitForSelector('.auth [data-act=google]');
    });
    await v.page.waitForSelector('.w-film[data-wpick]');
    ok(await v.page.evaluate(() => document.body.dataset.route === 'welcome'), 'moving on to another screen before the films are there works');
    await v.ctx.close();
    v = await slow(`#/film/${CORE + 5}`, async (page) => { await page.waitForSelector('#sheet .loading'); });
    await v.page.waitForFunction((t) => document.querySelector('#sheet')?.textContent.includes(t), inTail(CORE + 5)[0]);
    await v.page.waitForSelector('#sheet .acts');
    await v.page.click('#sheet .close');
    await v.page.waitForSelector('#view .card .hit');
    ok(!v.errors.length, 'a link to a film shows the film, and Discover once it is closed', v.errors.join('\n'));
    await v.ctx.close();
    v = await slow('#/film/12', async (page) => { await page.click('#sheet .close'); });
    await v.page.waitForSelector('#view .card .hit');
    await v.page.waitForTimeout(600);      // (its closing animation)
    ok(await v.page.evaluate(() => document.querySelector('#sheet').hidden && location.hash === '#/discover'), 'a film closed before it was there stays closed, and Discover is the address');
    await v.ctx.close();
    for (const hash of ['#/leaderboard', '#/u/somebody']) {
      v = await slow(hash, async (page) => { ok(/Sign in to see this/.test(await page.textContent('#view')), `${hash} answers a visitor without waiting for films`); });
      await v.ctx.close();
    }
    // the small file is enough for the first screen, and for any one film
    v = await visitor({ live: true, block: '**/data/index.json*', width: 390 });
    await v.page.goto(BASE + '#/discover');
    await v.page.waitForSelector('#quick .card .poster img.in');
    ok(await v.page.locator('.rail .card').count() > 60, 'Discover is there without the list of all films');
    await v.page.goto(BASE + '#/search');
    await v.page.fill('#q', 'godfather');
    await v.page.waitForFunction(() => /The Godfather/.test(document.querySelector('#results .card')?.textContent));
    ok(true, 'and so is a search for a well-known film');
    await v.ctx.close();
    for (const id of [CORE - 7, CORE + 5]) {
      v = await visitor({ live: true, block: '**/data/index.json*', width: 390 });
      await v.page.goto(BASE + `#/film/${id}`);
      const title = id < CORE ? index.films[id][0] : inTail(id)[0];
      await v.page.waitForFunction((t) => document.querySelector('#sheet h2')?.textContent === t && !document.querySelector('#sheet .plot.skel'), title);
      const big = v.asked.filter((a) => /data\//.test(a));
      ok(big.length <= 6 && !v.errors.length, `a link to a ${id < CORE ? 'little-known film of the core' : 'film outside the core'} needs a few small files only`, big.join() + v.errors.join());
      await v.ctx.close();
    }
    // the pictures: only those about to be seen, and one size per film
    v = await visitor({ live: true, width: 390 });
    await v.page.goto(BASE + '#/discover');
    await v.page.waitForSelector('#quick .card .poster img.in');
    await v.page.waitForTimeout(800);
    let pics = v.asked.filter((a) => /image\.tmdb|wikimedia/.test(a));
    ok(pics.length > 1 && pics.length < 13, 'Discover asks for the pictures near the screen only', String(pics.length));
    await v.page.click('#quick .card .hit');
    await v.page.waitForSelector('#sheet .film .poster');
    await v.page.waitForTimeout(400);
    pics = v.asked.filter((a) => /image\.tmdb/.test(a)).map((a) => a.split('/').pop());
    ok(new Set(pics).size === pics.length, 'an open film uses the poster that is there already', pics.join());
    await v.page.evaluate(async () => { document.querySelector('#sheet .close').click(); for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); } });
    await v.page.waitForTimeout(400);
    ok(await v.page.evaluate(() => ![...document.querySelectorAll('.poster img')].some((i) => { const b = i.getBoundingClientRect(); return !i.classList.contains('in') && b.top < innerHeight && b.bottom > 0 && b.left < innerWidth && b.right > 0; })), 'and they are there when somebody scrolls to them');
    await v.ctx.close();
    v = await visitor({ world: { 'movi.hadSession': '1' }, block: '**/js/app.js' });
    await v.page.goto(BASE);
    ok(!(await v.page.isVisible('.welcome')) && await v.page.isVisible('.reel'), 'someone who was signed in never sees the welcome page flash by');
    await v.ctx.close();
    const plain = await browser.newContext({ javaScriptEnabled: false });
    const p = await plain.newPage();
    await p.goto(BASE);
    ok(await p.isVisible('.boot h1') && await p.isVisible('.boot-note') && !(await p.isVisible('.w-ctas')) && await p.isVisible('.intro'), 'without JavaScript: the text, a note, and no dead buttons');
    await plain.close();
  }

  // ---- searching: exact titles bring no look-alikes, long results grow at the end, a whole core search never stands still
  {
    const v = await visitor({ live: true, width: 390 });
    const { page } = v;
    await page.goto(BASE + '#/search');
    let r = await search(page, 'inception');
    ok(r[0][1] === 'Inception' && r.every(([, t]) => /incep/i.test(t)), 'a title typed right brings no unrelated look-alikes', JSON.stringify(r.slice(0, 8)));
    r = await search(page, 'avenjers');
    ok(/Avengers/.test(r[0]?.[1]), 'one typed wrong is still found', JSON.stringify(r.slice(0, 5)));
    await search(page, '');
    await page.evaluate(() => { window.first = document.querySelector('#results .card'); });
    for (let i = 0; i < 3; i++) await page.click('#results .more button');
    ok(await page.evaluate(() => document.querySelectorAll('#results .card').length === 240 && window.first === document.querySelector('#results .card')), '"Show more" adds to the end and leaves the rest alone');
    const twice = await page.evaluate(() => { const ids = [...document.querySelectorAll('#results .hit')].map((h) => h.dataset.film); return ids.length - new Set(ids).size; });
    ok(!twice, 'without showing a film twice');
    ok(!v.errors.length, 'searching: no errors', v.errors.join('\n'));
    await v.ctx.close();
  }

  // ---- search beyond the core
  let world;
  {
    const v = await visitor();
    const { page } = v;
    await page.goto(BASE + '#/search');
    await page.waitForSelector('#q');
    let r = await search(page, 'nosferatu');
    ok(r[0][0] < CORE && r.some(([id]) => id >= CORE), 'a search shows the best-known films first and lesser-known ones after', JSON.stringify(r));
    r = await search(page, 'もののけ姫');
    ok(r[0]?.[1] === 'Princess Mononoke', 'a film is found by its original title in another alphabet', JSON.stringify(r));
    r = await search(page, 'Ёжик в тумане');
    ok(r[0]?.[1] === 'Hedgehog in the Fog', 'also one whose original title came with the start-up file', JSON.stringify(r));
    r = await search(page, 'coração');
    ok(r.length > 5, 'accents are understood', JSON.stringify(r));
    r = await search(page, 'ditto 2000');
    ok(r[0]?.[0] >= CORE && r[0][1] === 'Ditto', 'title and year together find a lesser-known film', JSON.stringify(r));
    await page.fill('#q', 'qqqxzzyv');
    await page.waitForFunction(() => /No films found/.test(document.querySelector('#results').textContent));
    ok(true, 'nothing found is said only after everything was searched');
    const t = await page.evaluate(async () => {
      const m = await import('./js/tail.js');
      const t0 = performance.now();
      await m.searchTail({ q: 'midnight' });
      const t1 = performance.now();
      await m.searchTail({ q: 'midnight sun' });
      return [t1 - t0, performance.now() - t1].map(Math.round);
    });
    ok(t[0] < 1500 && t[1] < 300, `searching the rest takes ${t[0]} ms the first time and ${t[1]} ms after`);
    ok(!v.errors.length, 'no errors while searching', v.errors.join('\n'));
    await v.ctx.close();
  }

  // ---- a lesser-known film in every list, and all of it again on a cold start
  const TAIL = CORE + 12345, [title] = inTail(TAIL);
  const TAIL2 = CORE + 300001, [title2] = inTail(TAIL2);
  const LAST = index.total - 1, [lastTitle] = inTail(LAST);
  {
    const v = await visitor();
    const { page } = v;
    await signUp(page);
    await page.goto(BASE + `#/film/${TAIL}`);
    await page.waitForSelector('#sheet h1, #sheet h2');
    ok((await page.textContent('#sheet .film')).includes(title), 'the page of a lesser-known film opens from its address');
    await page.click('#sheet [data-act="rank"]');
    await page.click('.feel.loved');
    await page.waitForSelector('.big-score');
    await page.click('[data-act="flow-done"]');
    await page.goto(BASE + `#/film/${TAIL2}`);
    await page.waitForFunction((t) => document.querySelector('#sheet')?.textContent.includes(t), title2);
    await page.click('#sheet [data-act="watch"]');
    await page.waitForSelector('#sheet [data-act="unwatch"]');
    await page.goto(BASE + '#/lists/torank');
    await page.fill('#bulk-text', `${title} ${inTail(TAIL)[1]}`);
    await page.click('[data-act="bulk-match"]');
    await page.waitForSelector('.match-row');
    ok((await page.textContent('.match-row .mtitle')).includes(title), 'a pasted title is matched to a lesser-known film', await page.textContent('.match-row'));
    // Many titles at once, picked from all over the catalogue: each with its year must come back as that film or a namesake of the same year.
    const picks = Array.from({ length: 40 }, (_, i) => inTail(CORE + 500 + i * 1700)).filter((r) => r[1] && /^[\w' ]{4,40}$/.test(r[0]) && !/\d/.test(r[0]));
    const matched = await page.evaluate(async (lines) => {
      const { matchTitles } = await import('./js/matcher.js');
      const { film } = await import('./js/films.js');
      return (await matchTitles(lines.join('\n'), { useAi: false })).items.map((m) => [m.text, m.film == null ? null : [film(m.film).title, film(m.film).year]]);
    }, picks.map((r) => `${r[0]} ${r[1]}`));
    const off = matched.filter(([text, f], i) => !f || Math.abs(f[1] - picks[i][1]) > 1 || f[0].toLowerCase().replace(/^the /, '') !== picks[i][0].toLowerCase().replace(/^the /, ''));
    ok(picks.length > 15 && off.length === 0, `${picks.length} lesser-known titles with their years are all matched`, JSON.stringify(off));
    world = await page.evaluate(() => ({ ...localStorage }));
    ok(!v.errors.length, 'no errors while ranking and saving', v.errors.join('\n'));
    await v.ctx.close();
  }
  {
    // The same browser another day, with the last film of the catalogue on the To rank list too.
    const w = JSON.parse(world['movi.demo.world.v1']);
    const me = world['movi.demo.session'];
    w.backlog = { [me]: [{ film_id: LAST, created_at: new Date().toISOString() }] };
    const v = await visitor({ world: { ...world, 'movi.demo.world.v1': JSON.stringify(w) } });
    const { page } = v;
    await page.goto(BASE + '#/lists/been');
    await page.waitForSelector('.rowi');
    ok((await page.textContent('.rowi .t')) === title, 'cold start: the ranked film has its title', await page.textContent('.rowi'));
    await page.goto(BASE + '#/lists/want');
    await page.waitForSelector('#list-body .card');
    ok((await page.textContent('#list-body .card .t')) === title2, 'cold start: so has the one on the watchlist');
    await page.goto(BASE + '#/lists/torank');
    await page.waitForFunction((t) => [...document.querySelectorAll('.card .t')].some((x) => x.textContent === t), lastTitle).then(() => ok(true, 'cold start: and the very last film of the catalogue, on To rank'), () => ok(false, 'cold start: the last film on To rank'));
    for (const tab of ['', '/want', '/taste', '/activity']) {
      const name = await page.evaluate(() => document.querySelector('.me-link')?.getAttribute('href'));
      await page.goto(BASE + name + tab);
      await page.waitForSelector('.seg .on');
      await page.waitForTimeout(250);
      ok(!/Film not loaded|undefined|NaN|\bnull\b|0s\b(?<!\d0s)/.test(await page.textContent('#view')), `cold start: profile${tab || '/rankings'} shows nothing half-loaded`);
    }
    await page.goto(BASE + '#/feed');
    await page.waitForTimeout(500);
    ok(!/Film not loaded|undefined/.test(await page.textContent('#view')), 'cold start: feed');
    ok(!v.asked.some((a) => a.includes('/data/find/')), 'the search files are not fetched before a search');
    ok(!v.errors.length, 'no errors on a cold start', v.errors.join('\n'));
    await v.ctx.close();
  }

  // ---- files that can't be had
  {
    const v = await visitor({ world, block: /\/data\/(find|more)\// });
    const { page } = v;
    await page.goto(BASE + '#/lists/been');
    await page.waitForSelector('.rowi');
    ok(/Film not loaded/.test(await page.textContent('.rowi')), 'offline: a film that can\'t be had is named as such, and the list still works');
    await page.goto(BASE + '#/search');
    await page.waitForSelector('#q');
    await page.fill('#q', 'nosferatu');
    await page.waitForFunction(() => /can't be reached/.test(document.querySelector('#results').textContent));
    ok((await cards(page)).length > 1, 'offline: the search still gives the best-known films and says the rest is missing');
    await page.goto(BASE + `#/film/${TAIL}`);
    await page.waitForFunction(() => /Couldn't load this film/.test(document.querySelector('#sheet').textContent));
    ok(true, 'offline: a film page says it can\'t be loaded');
    await v.ctx.unroute(/\/data\/(find|more)\//);
    await page.click('#sheet .empty .btn');
    await page.waitForFunction((t) => document.querySelector('#sheet .film')?.textContent.includes(t), title);
    ok(true, 'back online: "Try again" opens it');
    await page.goto(BASE + '#/film/999999999');
    await page.waitForTimeout(600);
    await page.goto(BASE + '#/film/abc');
    await page.waitForTimeout(400);
    ok(!v.errors.length, 'addresses of films that don\'t exist do no harm', v.errors.join('\n'));
    await v.ctx.close();
  }
  {
    const v = await visitor({ wiki: null });
    const { page } = v;
    const id = index.films.findIndex((f, i) => i >= 39259);
    await page.goto(BASE + `#/film/${id}`);
    await page.waitForFunction(() => document.querySelector('#sheet .about') && !document.querySelector('#sheet .skel'));
    ok(/Wikipedia article/.test(await page.textContent('#sheet')), 'Wikipedia not answering leaves the link and no error');
    ok(!v.errors.length, 'no errors then', v.errors.join('\n'));
    await v.ctx.close();
  }

  // ---- pictures: TMDB without ads, only free ones with ads
  const withArt = Number(Object.keys(load('art.json')).find((i) => index.films[i][3] > 40));
  for (const ads of [false, true]) {
    const v = await visitor({ ads });
    const { page } = v;
    await signUp(page);
    for (const hash of ['#/discover', '#/search', '#/leaderboard', '#/feed', `#/film/${withArt}`, `#/film/${TAIL}`, '#/settings']) {
      await page.goto(BASE + hash);
      await page.waitForTimeout(700);
    }
    const foot = await page.textContent('#view');
    await page.goto(BASE + `#/film/${withArt}`);
    await page.waitForSelector('#sheet .about .cast, #sheet .about .plot');
    const sheet = await page.textContent('#sheet');
    if (ads) {
      ok(![...v.hosts].some((h) => /tmdb/.test(h)), 'with ads: nothing is asked of TMDB anywhere in the app', [...v.hosts].join());
      ok(!/TMDB/.test(foot), 'with ads: Settings doesn\'t credit TMDB');
      ok(/Picture: .+Wikimedia Commons/.test(sheet), 'with ads: a free picture has its author and licence next to it', sheet.slice(0, 600));
      ok(!v.hosts.has('pagead2.googlesyndication.com'), 'with ads: no ad code inside the app or on the sign-in screen');
    } else {
      ok(v.hosts.has('image.tmdb.org') && /TMDB/.test(foot), 'without ads: TMDB posters with their credit');
    }
    ok(!v.asked.some((a) => /wikimedia\.org\/wikipedia\/(?!commons\/)|thumb\.wikimedia/.test(a)), `${ads ? 'with' : 'without'} ads: no picture that Wikipedia itself hosts`);
    await page.waitForFunction(() => !document.querySelector('.poster > .wait'), null, { timeout: 5000 }).catch(() => {});
    const boxes = await page.evaluate(() => [...document.querySelectorAll('.poster')].map((p) => [p.querySelector('.tp, img, .wait') !== null, p.querySelector('.wait') !== null]));
    ok(boxes.length > 5 && boxes.every(([filled, waiting]) => filled && !waiting), `${ads ? 'with' : 'without'} ads: every poster frame is filled`);
    ok(!v.errors.length, `${ads ? 'with' : 'without'} ads: no errors`, v.errors.join('\n'));
    await v.ctx.close();
  }
  {
    // A poster that fails to load gives way to a drawn one.
    const v = await visitor({ block: /image\.tmdb\.org|upload\.wikimedia\.org/ });
    await v.page.goto(BASE + '#/discover');
    await v.page.waitForSelector('.card .poster .tp');
    ok(await v.page.evaluate(() => ![...document.querySelectorAll('.card .poster img')].some((i) => i.complete && !i.naturalWidth && i.getBoundingClientRect().top < innerHeight)), 'a poster that can\'t be had is replaced by a drawn one');
    await v.ctx.close();
  }

  // ---- text from outside is shown as text
  {
    const evil = '<img src=x onerror="window.pwned=1">"\'><script>window.pwned=1</script>';
    const wiki = { type: 'standard', extract: evil + ' and more text that is long enough to be shown instead of the stored description of the film.' };
    const v = await visitor({ wiki, ads: true });
    const { page, ctx } = v;
    const n = Math.floor((TAIL - CORE) / index.more);
    const rows = load(`more/${n}.json`);
    rows[(TAIL - CORE) % index.more] = [evil, 1999, [0], 5, [evil], `i3ab/${evil}.jpg`, [evil], evil, evil, [evil], [evil], 100, [evil, evil]];
    await ctx.route(`**/data/more/${n}.json*`, (r) => r.fulfill({ json: rows }));
    await ctx.route('**/data/find/index.json*', (r) => r.fulfill({ json: ['a'] }));
    await ctx.route('**/data/find/0.json*', (r) => r.fulfill({ json: [[TAIL, 'Zzevil ' + evil, 1999, [0], 5, [evil], `p3ab/${evil}.jpg`]] }));
    await signUp(page);
    await page.goto(BASE + '#/search');
    await page.waitForSelector('#q');
    ok((await search(page, 'zzevil')).length >= 1, 'hostile film data: the search shows it');
    await page.goto(BASE + `#/film/${TAIL}`);
    await page.waitForFunction(() => /and more text/.test(document.querySelector('#sheet')?.textContent));
    await page.click('#sheet [data-act="watch"]');
    await page.goto(BASE + '#/lists/want');
    await page.waitForSelector('#list-body .card');
    await page.click('[data-act="quick-add"]');
    await page.fill('#qa', 'zzevil');
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.goto(BASE + '#/lists/torank');
    await page.fill('#bulk-text', 'zzevil');
    await page.click('[data-act="bulk-match"]');
    await page.waitForSelector('.match-row');
    await page.waitForTimeout(400);
    ok(await page.evaluate(() => !window.pwned && !document.querySelector('img[src="x"]') && ![...document.querySelectorAll('#view script, #sheet script')].length), 'hostile film data and Wikipedia text run nothing and add no elements');
    ok(!v.errors.length, 'and cause no errors', v.errors.join('\n'));
    await ctx.close();
  }

  // ---- layout
  for (const width of [360, 768, 1280]) {
    const v = await visitor({ ads: true, world, width });
    const { page } = v;
    for (const hash of ['#/discover', '#/search', '#/lists/been', '#/settings', `#/film/${withArt}`]) {
      await page.goto(BASE + hash);
      await page.waitForTimeout(500);
      const over = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('#sheet .panel')?.scrollWidth || 0) - innerWidth);
      ok(over <= 0, `${width}px ${hash}: nothing sticks out sideways`, `${over}px`);
    }
    await page.screenshot({ path: `${SH}/film-${width}.png` });
    await v.ctx.close();
  }

  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
