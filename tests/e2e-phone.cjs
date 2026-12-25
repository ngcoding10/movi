// Moving about on a phone: the Back button, films on top of pages, coming back to where you were, and what people see
// when something can't be loaded. Demo mode, no other service needed.
//   python3 -m http.server 8765 (in docs/), then: cd tests && node e2e-phone.cjs
const { chromium, devices } = require('playwright');
const BASE = process.env.MOVI_URL || 'http://localhost:8765/';
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
const bad = [];
const ok = (yes, what, more = '') => { console.log(`${yes ? 'ok  ' : 'BAD '} ${what} ${yes ? '' : more}`); if (!yes) bad.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const visitor = async (hash = '', { block = null, session = false } = {}) => {
    const ctx = await browser.newContext({ ...iphone, deviceScaleFactor: 1 });
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MOVI_CONFIG={firebase:null};' }));
    await ctx.route(/image\.tmdb\.org|wikimedia\.org|wikipedia\.org|googletagmanager/, (r) => r.abort());
    if (block) await ctx.route(block, (r) => r.abort());
    const page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE + hash);
    return { ctx, page };
  };
  const at = (page) => page.evaluate(() => ({ hash: location.hash, route: document.body.dataset.route, sheet: !document.querySelector('#sheet').hidden, y: Math.round(scrollY) }));
  const idle = (page, ms = 350) => page.waitForTimeout(ms);

  // ---- Ranking: the two films stand side by side, both whole and with the buttons under them, on any phone
  {
    const { ctx, page } = await visitor('#/discover');
    await page.waitForSelector('#quick [data-act="rank"]');
    for (let n = 0; n < 2; n++) {
      await page.locator('#quick [data-act="rank"]').first().click();
      await page.click('.feel.loved');
      await page.waitForSelector('.pick, .big-score');
      if (await page.locator('.pick').count()) break;
      await page.click('.flow .close');
      await page.waitForSelector('#flow', { state: 'hidden' });
    }
    for (const [width, height] of [[390, 664], [375, 548], [320, 454]]) {
      await page.setViewportSize({ width, height });
      await idle(page, 450);
      const [a, b, foot] = await page.evaluate(() => ['#pick-new', '#pick-old', '.flow-foot'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; }));
      ok(a.r <= b.l && a.l >= 0 && b.r <= width && Math.abs(a.w - b.w) < 2 && Math.max(a.t, b.t) < Math.min(a.b, b.b) && Math.max(a.b, b.b) <= height, `ranking shows both films side by side at ${width} px`, JSON.stringify({ a, b }));
      ok(foot.b <= height, `with "Back" and "Too close to call" on the screen at ${width} px`, JSON.stringify(foot));
    }
    await ctx.close();
  }

  // ---- A finger pulls the film page and the dialogs down to close them
  {
    const { ctx, page } = await visitor('#/discover');
    await page.waitForSelector('#quick .card .hit');
    await page.waitForLoadState('networkidle');
    const cdp = await ctx.newCDPSession(page);
    const touch = (type, y, x = 190) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const pull = async (from, to, { steps = 10, hold = 0 } = {}) => {
      await touch('touchStart', from);
      for (let i = 1; i <= steps; i++) await touch('touchMove', from + ((to - from) * i) / steps);
      if (hold) await idle(page, hold);
    };
    const look = () => page.evaluate(() => { const p = document.querySelector('.panel, .dialog'), r = p?.getBoundingClientRect(); return { open: !!p, top: Math.round(r?.top), scroll: Math.round(p?.scrollTop), hash: location.hash }; });
    await page.locator('#quick .card .hit').first().tap();
    await page.waitForSelector('.panel .acts');
    await idle(page, 600);
    const rest = await look();
    ok(rest.top >= 0, 'the top of the film page, with its close button, is on the screen', JSON.stringify(rest));
    await pull(150, 260, { hold: 200 });
    const held = await look();
    ok(held.top - rest.top > 70 && held.top - rest.top <= 110, 'the film page stays under the finger', JSON.stringify(held));
    await touch('touchEnd');
    await idle(page, 400);
    ok((await look()).top === rest.top, 'a short pull and it goes back up', JSON.stringify(await look()));
    await page.evaluate(() => { document.querySelector('.panel').scrollTop = 200; });
    await pull(200, 330);
    await touch('touchEnd');
    await idle(page, 500);
    const scrolled = await look();
    ok(scrolled.open && scrolled.scroll < 200 && scrolled.top === rest.top, 'further down on the page the same pull only scrolls', JSON.stringify(scrolled));
    await page.evaluate(() => { document.querySelector('.panel').scrollTop = 0; });
    await idle(page);
    await pull(150, 470, { hold: 150 });
    await touch('touchEnd');
    await idle(page, 450);
    const s = await look();
    ok(!s.open && s.hash === '#/discover', 'a long pull closes it, address included', JSON.stringify(s));
    await page.locator('#quick .card .hit').first().tap();
    await page.waitForSelector('.panel .acts');
    await idle(page, 600);
    ok((await look()).top === rest.top, 'and it opens again as before', JSON.stringify(await look()));
    ok(await page.evaluate(() => [...document.styleSheets].flatMap((x) => [...x.cssRules]).every((r) => !r.selectorText?.includes(':hover'))), 'no style waits for a mouse outside of (hover: hover), where a tap would leave it on');
    await ctx.close();
  }

  // ---- Very long, very short and unusual names on the smallest phone
  {
    const { ctx, page } = await visitor('#/discover');
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForSelector('#quick .card');
    await page.waitForFunction(() => localStorage.getItem('movi.demo.world.v1'));
    const sizes = async (what, where) => {
      await page.waitForSelector(where);
      await idle(page, 500);
      const bad = await page.evaluate(() => {
        const cut = (e) => { for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).overflowX !== 'visible') return true; return false; };
        const out = [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && r.right > 321 && !cut(e); });
        const oval = [...document.querySelectorAll('.avatar')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && Math.abs(r.width - r.height) > 1; });
        return [...out, ...oval].slice(0, 4).map((e) => `${e.tagName}.${e.className} ${e.textContent.slice(0, 40)}`);
      });
      ok(!bad.length, `${what} fits on a 320 px screen`, bad.join(' | '));
    };
    await sizes('Discover', '#quick .acts');
    await page.evaluate(() => {
      const w = JSON.parse(localStorage.getItem('movi.demo.world.v1')), people = Object.values(w.users).map((u) => u.profile);
      [['aleksandra.wisniewsk', 'Aleksandra Wiśniewska-Kowalczyk', 'Three films a week. https://example.com/people/aleksandra-wisniewska-kowalczyk/film-diary?year=2026&view=grid'], ['jo_', 'J', ''],
        ['christopher.montgome', 'Christopher Alexander Montgomery III', 'Reviews.'], ['ngochan', 'Đặng Thị Ngọc Hân', ''], ['nour.h', 'نور الهدى عبد الرحمن', 'أفلام'], ['fox', '🦊 Fox', '']]
        .forEach(([username, display_name, bio], i) => Object.assign(people[i], { username, display_name, bio }));
      localStorage.setItem('movi.demo.world.v1', JSON.stringify(w));
      localStorage.setItem('movi.demo.session', people[0].id);
    });
    await page.goto('about:blank');
    for (const [what, hash, where] of [['the feed', '#/feed', '.post'], ['the leaderboard', '#/leaderboard', '.board li'], ['a profile', '#/u/aleksandra.wisniewsk', '.pstats'], ['finding people', '#/people', '.urow'],
      ['my lists', '#/lists', '.rowi'], ['movie night', '#/night', '.ten button'], ['the share card', '#/card', '#c-share']]) {
      await page.goto(BASE + hash);
      await sizes(what, where);
    }
    await page.goto(BASE + '#/leaderboard');
    await page.waitForSelector('.board .avatar');
    ok((await page.locator('.board .avatar').allTextContents()).includes('🦊'), 'someone whose name begins with a picture has it whole');
    await ctx.close();
  }

  // ---- Back, with a film open
  {
    const { ctx, page } = await visitor('#/discover');
    await page.waitForSelector('#quick .card .hit');
    const showing = () => page.evaluate(() => Math.round(document.querySelector('#tabbar').getBoundingClientRect().top - document.querySelector('#quick .card').getBoundingClientRect().top));
    const seen = await showing();
    ok(seen >= 60, 'a new visitor sees films on the first screen of Discover', `${seen} px of them`);
    const rows = () => page.evaluate(() => [...document.querySelectorAll('#view [data-film]')].map((e) => e.dataset.film).join());
    await page.evaluate(() => scrollTo(0, 900));
    await idle(page);
    const before = await rows();
    await page.evaluate(() => [...document.querySelectorAll('#view .card .hit')].find((e) => e.getBoundingClientRect().top > 80).click());
    await page.waitForSelector('.panel .acts');
    ok(/^#\/film\/\d+$/.test((await at(page)).hash), 'an open film has an address of its own, to share');
    await page.goBack();
    await idle(page);
    let s = await at(page);
    ok(!s.sheet && s.route === 'discover' && s.hash === '#/discover', 'Back closes the film', JSON.stringify(s));
    ok(await rows() === before && Math.abs(s.y - 900) < 3, 'and the page is where it was, with the same films', JSON.stringify(s));
    // a film, another film from it, then the close button
    await page.click('#quick .card .hit');
    await page.waitForSelector('.panel .acts');
    const next = page.locator('.panel .card .hit').first();
    if (await next.count()) { await next.click(); await idle(page); }
    await page.click('#sheet .close');
    await idle(page);
    s = await at(page);
    ok(!s.sheet && s.hash === '#/discover', 'the close button closes all films at once, address included', JSON.stringify(s));
    // closed and another one opened in the same moment
    await page.evaluate(() => { document.querySelector('#quick .card .hit').click(); });
    await page.waitForSelector('.panel .acts');
    await page.evaluate(() => { document.querySelector('#sheet .close').click(); location.hash = '#/film/40'; });
    await idle(page, 600);
    s = await at(page);
    ok(s.sheet && s.hash === '#/film/40', 'a film opened right after closing one stays open', JSON.stringify(s));
    await page.goBack();
    await idle(page);
    // another page and back
    await page.evaluate(() => scrollTo(0, 700));
    await idle(page);
    const list = await rows();
    await page.click('.tabbar [data-nav=search]');
    await page.waitForSelector('#q');
    ok((await at(page)).y === 0, 'a new page starts at its top');
    await page.fill('#q', 'alien');
    await page.waitForSelector('#results .card .hit');
    await page.click('#results .card .hit');
    await page.waitForSelector('.panel .acts');
    await page.goBack();
    await idle(page);
    ok(await page.inputValue('#q') === 'alien' && await page.locator('#results .card').count() > 0, 'Back from a film leaves the search as it was');
    await page.goBack();
    await page.waitForSelector('#quick .card');
    await idle(page);
    s = await at(page);
    ok(await rows() === list && Math.abs(s.y - 700) < 3, 'Back to Discover: the same films, at the same place', JSON.stringify(s));
    await page.goForward();
    await idle(page);
    ok(await page.inputValue('#q') === 'alien', 'and forward to the search again');
    await ctx.close();
  }
  // ---- a link to a film
  {
    const { ctx, page } = await visitor('#/film/12');
    await page.waitForSelector('.panel .acts');
    await page.click('#sheet .close');
    await idle(page, 500);
    let s = await at(page);
    ok(!s.sheet && s.hash === '#/discover' && s.route === 'discover', 'a shared film, closed, leads to Discover', JSON.stringify(s));
    await page.goto(BASE + '#/lists');
    await page.reload();
    await idle(page, 600);
    await page.evaluate(() => { location.hash = '#/settings'; });
    await page.waitForSelector('.welcome:not(.boot)');
    s = await at(page);
    ok(s.hash === '#/welcome', 'a page for members leads a visitor to the sign-in page');
    await page.goBack();
    await idle(page);
    ok((await at(page)).hash === '#/lists', 'and Back is not a trap', JSON.stringify(await at(page)));
    await ctx.close();
  }
  // ---- nothing but plain words when the films can't be loaded
  {
    const { ctx, page } = await visitor('#/discover', { block: '**/data/**' });
    await page.waitForSelector('#view .empty');
    const text = await page.textContent('#view');
    ok(/Try again/.test(text) && !/python|http\.server|undefined|TypeError|fetch/i.test(text), 'films that can\'t be loaded: said in plain words, with a button', text.slice(0, 200));
    await ctx.unroute('**/data/**');
    await page.click('#view [data-act=retry]');
    await page.waitForSelector('#quick .card');
    ok(true, 'and the button works');
    await ctx.close();
  }
  ok(!errors.length, 'no errors on any page', errors.join('\n'));
  await browser.close();
  console.log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all passed');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
