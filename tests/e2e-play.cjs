// The Daily Five, movie night by link, and the share cards: played through as two or three people on phones, each in a
// browser of their own, who know each other's picks only from the links they send.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && npm run e2e:play
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
const { defaultBrowserType, ...phone } = devices['iPhone 13'];
const index = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'data', 'index.json'), 'utf8'));
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };

(async () => {
  const browser = await chromium.launch();
  // `live`: as on the real site, without an account. `at`: what the calendar says. `block`: files that can't be had.
  async function person({ live = true, at = '2026-12-28T15:00:00', device = phone, block = null } = {}) {
    const ctx = await browser.newContext(device);
    const errors = [], asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => (/tmdb|wikimedia/.test(r.request().url()) ? r.fulfill({ contentType: 'image/png', body: PIXEL, headers: { 'access-control-allow-origin': '*' } }) : r.abort()));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.MOVI_CONFIG={${live ? 'firebase:{apiKey:"test",projectId:"test"},' : ''}adsense:{client:"",slots:{}}};` }));
    if (block) await ctx.route(block, (r) => r.abort());
    // What would be handed to the phone's share sheet is kept here instead.
    await ctx.addInitScript(() => {
      window.shared = [];
      navigator.share = async (d) => { window.shared.push({ text: d.text, url: d.url, files: (d.files || []).map((f) => [f.name, f.type, f.size]) }); };
      navigator.canShare = () => true;
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()); });
    await page.clock.setFixedTime(new Date(at));
    const last = () => page.evaluate(() => window.shared.at(-1));
    const text = (sel) => page.textContent(sel);
    return { ctx, page, errors, asked, last, text };
  }
  const answer = async (page, picks) => {
    for (const p of picks) {
      const left = await page.locator('.d-dots .now ~ i').count();
      await page.click(`#view [data-pick="${p}"]`);
      await page.waitForFunction((n) => document.querySelector('.dlist') || document.querySelectorAll('.d-dots .now ~ i').length < n, left);
    }
  };
  const vote = async (page, yes) => {
    for (const [i, y] of yes.entries()) {
      await page.waitForFunction((n) => document.querySelector('#n-count')?.textContent === n, `Film ${i + 1} of ${yes.length}`);
      await page.click(`[data-vote="${y ? 1 : 0}"]`);
    }
    await page.waitForSelector('#n-send');
  };
  const inView = (page, sel) => page.evaluate((s) => { const bar = document.querySelector('#tabbar').getBoundingClientRect(); return [...document.querySelectorAll(s)].every((e) => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= bar.top + 1 && b.height >= 44; }); }, sel);

  // ---- Daily Five
  {
    const sam = await person();
    await sam.page.goto(BASE + '#/discover');
    await sam.page.click('.ptile.open');
    await sam.page.waitForSelector('.dpick');
    ok(/Blockbusters/.test(await sam.text('.play-head')), 'Monday has its theme', await sam.text('.play-head'));
    ok(await inView(sam.page, '.dpick, .d-acts .btn[data-pick]'), 'both films and the button are on the screen, above the tab bar');
    const films = await sam.page.$$eval('.dpick', (b) => b.map((x) => x.getAttribute('aria-label')));
    await answer(sam.page, '01');
    // Looking at something else in between loses nothing, and a tap by mistake can be taken back.
    await sam.page.goto(BASE + '#/search');
    await sam.page.waitForSelector('#q');
    await sam.page.goto(BASE + '#/daily');
    await sam.page.waitForSelector('.d-dots .now');
    ok(await sam.page.locator('.d-dots .done').count() === 2, 'going away and coming back goes on where they were');
    await answer(sam.page, '1');
    await sam.page.click('#d-undo');
    ok(await sam.page.locator('.d-dots .done').count() === 2, 'a pick can be taken back');
    await answer(sam.page, '021');
    ok(await sam.page.locator('.dlist li').count() === 5 && /Day one/.test(await sam.text('.streak')), 'five picks, and the streak begins');
    await sam.page.fill('#play-name', 'Sam J. <b>');
    await sam.page.click('#d-send');
    const link = (await sam.last()).url;
    ok(/daily\.html#4\/01021\/Sam/.test(link) && !/[.<>]$/.test(link), 'the link carries the day, the picks and the name', link);

    const kim = await person();
    await kim.page.goto(link);
    await kim.page.waitForSelector('.dpick');
    ok(/#\/daily\/4\//.test(kim.page.url()) && /Sam J\. <b> has picked/.test(await kim.text('.banner')), 'the friend plays first, and sees no picks yet', await kim.text('#view'));
    ok(await inView(kim.page, '.dpick, .d-acts .btn[data-pick]'), 'all of it on the screen for the friend too');
    ok(JSON.stringify(await kim.page.$$eval('.dpick', (b) => b.map((x) => x.getAttribute('aria-label')))) === JSON.stringify(films), 'the same films for both');
    const big = kim.asked.filter((u) => /data\/index\.json/.test(u));
    ok(!big.length, 'without the list of 43,000 films');
    ok(!kim.asked.some((u) => /data\/film\//.test(u)), 'and without a file for each film');
    await answer(kim.page, '01101');
    ok(/agree on 3 of 4/.test(await kim.text('h1')), 'then where they agree; a pair one of them hasn\'t seen doesn\'t count', await kim.text('h1'));
    ok(await kim.page.locator('.them .same').count() === 3, 'pair by pair');
    await kim.page.fill('#play-name', 'Kim');
    await kim.page.click('#d-send');
    await sam.page.goto((await kim.last()).url);
    await sam.page.waitForSelector('.them');
    ok(/You and Kim agree on 3 of 4/.test(await sam.text('h1')), 'sent back, the first one sees it too', await sam.text('h1'));

    // The next days: a streak, a day missed, and one played afterwards.
    for (const [day, picks] of [['29', '00000'], ['30', '11111']]) {
      await sam.page.clock.setFixedTime(new Date(`2026-12-${day}T09:00:00`));
      await sam.page.goto('about:blank');
      await sam.page.goto(BASE + '#/daily');
      await sam.page.waitForSelector('.dpick');
      await answer(sam.page, picks);
    }
    ok(/3 days in a row/.test(await sam.text('.streak')), 'three days make a streak of three', await sam.text('.streak'));
    await sam.page.clock.setFixedTime(new Date('2027-01-01T09:00:00'));
    await sam.page.goto('about:blank');
    await sam.page.goto(BASE + '#/daily/8');
    await sam.page.waitForSelector('.dpick');
    await answer(sam.page, '01010');
    ok(/1 day|Day one/.test(await sam.text('.streak')), 'a missed day ends it');
    await sam.page.click('.week-days a:nth-child(6)');
    await sam.page.waitForSelector('.dpick');
    await answer(sam.page, '01010');
    ok(/5 days in a row/.test(await sam.text('.streak')), 'and can still be played', await sam.text('.streak'));
    await sam.page.goto(BASE + '#/discover');
    await sam.page.waitForSelector('.ptile');
    ok(/5 days in a row/.test(await sam.text('.ptile.done')), 'Discover shows it', await sam.text('#play-strip'));
    for (const bad of ['99999/01010/X', '-3', 'x/y/z', '4/01/%E0%A4%A', '4/33333/Eve']) {
      await kim.page.goto('about:blank');
      await kim.page.goto(BASE + '#/daily/' + bad);
      await kim.page.waitForSelector('.dpick, .dlist');
    }
    ok(true, 'broken links still lead to a game');
    ok(![...sam.errors, ...kim.errors].length, 'Daily Five: no errors', [...sam.errors, ...kim.errors].join('\n'));
    await sam.ctx.close(); await kim.ctx.close();

    const lost = await person({ block: '**/data/daily.json*' });
    await lost.page.goto(BASE + '#/daily');
    await lost.page.waitForSelector('[data-act="retry"]');
    await lost.ctx.unroute('**/data/daily.json*');
    await lost.page.click('#view [data-act="retry"]');
    await lost.page.waitForSelector('.dpick');
    ok(true, 'without a connection it says so, and "Try again" works');
    await lost.ctx.close();
    const half = await person({ block: '**/js/views/daily.js' });
    await half.page.goto(BASE + '#/daily');
    await half.page.waitForSelector('[data-act="retry"]');
    await half.ctx.unroute('**/js/views/daily.js');
    await half.page.click('#view [data-act="retry"]');
    await half.page.waitForSelector('.dpick');
    ok(true, 'the same when the screen itself can\'t be had');
    await half.ctx.close();
  }

  // ---- Movie night
  {
    const ana = await person({ device: { ...phone, viewport: { width: 375, height: 553 } } });
    await ana.page.goto(BASE + '#/night');
    await ana.page.waitForSelector('.ten button');
    ok(await ana.page.locator('.ten button').count() === 10 && await ana.page.locator('[data-mood="want"]').count() === 0, 'ten films to begin with, and no watchlist to choose from');
    await ana.page.click('[data-mood="Horror"]');
    let ids = await ana.page.$$eval('.ten button', (b) => b.map((x) => Number(x.dataset.swap)));
    const horror = index.genres.indexOf('Horror');
    ok(ids.length === 10 && ids.every((i) => index.films[i][2].includes(horror)), 'a mood gives ten films of its kind');
    await ana.page.click('.ten button:nth-child(4)');
    const now = await ana.page.$$eval('.ten button', (b) => b.map((x) => Number(x.dataset.swap)));
    ok(now.filter((x, i) => x !== ids[i]).length === 1 && now[3] !== ids[3] && new Set(now).size === 10, 'a tap swaps one film');
    ok(await inView(ana.page, '#n-start'), 'the start button is on the screen');
    ids = now;
    await ana.page.click('#n-start');
    await ana.page.waitForSelector('.vcard.top');
    ok(await inView(ana.page, '.vote-acts .btn'), 'on a small phone the film and both buttons are on the screen');
    // The first by swiping, with a real finger's events.
    const cdp = await ana.ctx.newCDPSession(ana.page);
    const box = await ana.page.locator('.vcard.top').boundingBox();
    const swipe = async (dx, steps = 8) => {
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / steps, y }] }); await ana.page.waitForTimeout(16); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const at = (i) => ana.page.waitForFunction((t) => document.querySelector('#n-count')?.textContent === t, `Film ${i} of 10`);
    await swipe(150); await at(2);
    await swipe(-150); await at(3);
    await swipe(18, 10); await ana.page.waitForTimeout(300);
    ok(/Film 3 of/.test(await ana.text('#n-count')) && await ana.page.isHidden('#sheet'), 'swiping votes; a short nudge doesn\'t, and opens nothing');
    await ana.page.tap('.vcard.top button');
    await ana.page.waitForSelector('#sheet .film');
    await ana.page.click('#sheet .close');
    await ana.page.waitForSelector('#sheet', { state: 'hidden' });
    ok(/Film 3 of/.test(await ana.text('#n-count')), 'a tap tells about the film, and the vote goes on after it');
    await ana.page.click('#n-undo'); await at(2);
    await ana.page.click('[data-vote="1"]'); await at(3);
    // Two answers in the same moment, while the first card is still leaving, and back again.
    await ana.page.evaluate(() => { document.querySelector('[data-vote="1"]').click(); document.querySelector('[data-vote="1"]').click(); });
    await at(5);
    await ana.page.waitForTimeout(400);
    ok(await ana.page.locator('.vcard').count() === 2 && await ana.page.locator('.vcard.top').count() === 1, 'quick answers all count, and the cards leave');
    await ana.page.click('#n-undo'); await at(4);
    await ana.page.click('#n-undo'); await at(3);
    for (let i = 3; i <= 10; i++) { await at(i); await ana.page.click(`[data-vote="${i <= 5 ? 1 : 0}"]`); }
    await ana.page.waitForSelector('#n-send');
    ok(/yes to 5/.test(await ana.text('h1')), 'five yeses', await ana.text('h1'));
    await ana.page.fill('#play-name', 'Ana');
    await ana.page.click('#n-send');
    const link = (await ana.last()).url;

    const ben = await person(), cleo = await person();
    await ben.page.goto(link);
    await ben.page.waitForSelector('.vcard.top');
    ok(/Ana wants/.test(await ben.text('h1')), 'the friend sees who asks', await ben.text('h1'));
    ok(!ben.asked.some((u) => /data\/index\.json/.test(u)), 'and doesn\'t wait for all films');
    await vote(ben.page, [0, 1, 1, 0, 0, 1, 0, 0, 0, 0]);
    ok(/all want 2/.test(await ben.text('h1')) && await ben.page.locator('.picks button').count() === 2, 'what both want comes first', await ben.text('h1'));
    ok(await ben.page.locator('.nrow').count() === 4, 'then what one of them wants');
    await ben.page.fill('#play-name', 'Ben');
    await ben.page.click('#n-send');
    const second = (await ben.last()).url;
    await ben.page.click('#n-draw');
    await ben.page.waitForFunction(() => /^\s*Tonight: /.test(document.querySelector('#n-draw').textContent));
    ok(await ben.page.locator('.picks .lit').count() === 1, '"Pick one for us" ends on one film');

    await cleo.page.goto(second);
    await cleo.page.waitForSelector('.vcard.top');
    ok(/Ana and Ben want/.test(await cleo.text('h1')), 'the link that is sent on carries both votes', await cleo.text('h1'));
    await vote(cleo.page, [0, 0, 1, 0, 0, 0, 0, 0, 0, 1]);
    ok(/all want this one/.test(await cleo.text('h1')), 'three people, one film', await cleo.text('h1'));
    await cleo.page.click('#n-send');
    await ana.page.goto((await cleo.last()).url);
    await ana.page.waitForSelector('.picks');
    ok(/You, Ben and A friend voted/.test(await ana.text('.play-head')) && await ana.page.locator('.picks button').count() === 1, 'back at the first one: everybody\'s votes, their own counted once', await ana.text('.play-head'));
    await ana.page.goto(BASE + '#/night');
    await ana.page.waitForSelector('.nights a');
    ok(/You, Ben and A friend/.test(await ana.text('.nights')), 'the evening is found again under Movie night');
    for (const bad of ['zzzzz-zzzzy', '1-1-1', '<b>', '1-2-3/abcd.zzzz.%E0%A4%A/x/abcd']) {
      await cleo.page.goto('about:blank');
      await cleo.page.goto(BASE + '#/night/' + bad);
      await cleo.page.waitForSelector('.ten button, .vcard.top');
    }
    ok(true, 'broken links lead to a new movie night or a vote');
    const errors = [...ana.errors, ...ben.errors, ...cleo.errors];
    ok(!errors.length, 'Movie night: no errors', errors.join('\n'));
    for (const p of [ana, ben, cleo]) await p.ctx.close();
  }

  // ---- Share cards
  {
    const eva = await person({ live: false });
    const { page } = eva;
    await page.goto(BASE);
    await page.fill('[name=display_name]', 'Eva Smith');
    await page.fill('[name=email]', 'eva@test.dev');
    await page.fill('[name=password]', 'secret123');
    await page.click('#auth-go');
    await page.waitForSelector('.ob h1');
    await page.goto(BASE + '#/card');
    await page.waitForSelector('.empty');
    ok(/Rank three films first/.test(await eva.text('.empty')), 'without films it says what is missing');
    const rank = (ids) => page.evaluate((list) => {
      const key = 'movi.demo.world.v1', id = localStorage.getItem('movi.demo.session'), world = JSON.parse(localStorage.getItem(key));
      world.rankings[id] = list.map(([film, year], i) => ({ user_id: id, film_id: film, bucket: 'loved', pos: i, score: 8, note: '', watched_on: `${year}-05-0${1 + (i % 9)}`, watched_where: '', watched_with: '', rewatch: false, created_at: '2026-12-20T10:00:00.000Z' }));
      world.users[id].profile.ranked_count = list.length;
      localStorage.setItem(key, JSON.stringify(world));
    }, ids);
    // Eleven films, four of them watched in 2026; one from outside the core.
    const mine = [[12, 2026], [0, 2019], [5, 2026], [9, 2020], [20, 2026], [33, 2018], [41, 2017], [index.films.length + 5, 2026], [60, 2016], [72, 2015], [80, 2014]];
    await rank(mine);
    const card = async (hash) => {
      await page.goto('about:blank');
      await page.goto(BASE + hash);
      await page.waitForSelector('#c-pic img');
      return page.evaluate(async () => { const img = document.querySelector('#c-pic img'); await img.decode(); return { w: img.naturalWidth, h: img.naturalHeight, alt: img.alt }; });
    };
    const top = await card('#/card');
    ok(top.w === 1080 && top.h === 1920 && /My top 10: /.test(top.alt) && top.alt.includes(index.films[12][0]), 'the top 10 as a picture for a story', JSON.stringify(top));
    ok(await inView(page, '#c-share, #c-link'), 'with its buttons on the screen');
    await page.click('#c-share');
    const file = (await eva.last()).files[0];
    ok(file[0] === 'movi-top-10.jpg' && file[1] === 'image/jpeg' && file[2] > 20000 && file[2] < 1500000, 'shared as a picture', JSON.stringify(file));
    await page.click('#c-link');
    const link = (await eva.last()).url;
    ok(link.endsWith(`top.html#${mine.slice(0, 10).map(([i]) => i.toString(36)).join('-')}/top/Eva%20Smith`), 'the link holds the ten films in order', link);
    const year = await card('#/card/2026');
    ok(/My 2026 in film: /.test(year.alt) && year.alt.split(', ').length === 4 && !year.alt.includes(index.films[0][0]), 'the year has only what was watched in it', year.alt);
    await page.click('#c-link');
    const yearLink = await eva.last();
    ok(/4 films/.test(yearLink.text) && /\/2026\.4\/Eva/.test(yearLink.url), 'and says how many', JSON.stringify(yearLink));

    // The friend: no account, and the site as it is live.
    const max = await person();
    await max.page.goto(link);
    await max.page.waitForSelector('.toplist li');
    ok(/Eva Smith's top 10/.test(await max.text('h1')) && await max.page.locator('.toplist li').count() === 10, 'a friend opens the list without an account');
    ok(!max.asked.some((u) => /data\/index\.json/.test(u)), 'and without waiting for all films');
    await max.page.click('.toplist li:nth-child(2) [data-act="watch"]');
    await max.page.waitForFunction(() => /Saved/.test(document.querySelector('.toplist li:nth-child(2)').textContent));
    ok(true, 'and saves a film from it');
    await max.page.goto(yearLink.url);
    await max.page.waitForFunction(() => /2026 in film/.test(document.querySelector('h1')?.textContent));
    ok(/best of 4 films/.test(await max.text('.play-head')), 'the same with the year', await max.text('.play-head'));
    await max.page.goto(BASE + '#/top/');
    await max.page.waitForSelector('.empty');
    ok(![...eva.errors, ...max.errors].length, 'Share cards: no errors', [...eva.errors, ...max.errors].join('\n'));

    // Posters that can't be had are drawn instead.
    const off = await person({ live: false, block: /image\.tmdb\.org/ });
    await off.page.goto(BASE);
    ok(await off.page.evaluate(async () => {
      const [{ drawCard }, films] = await Promise.all([import(new URL('js/card.js', location.href).href), import(new URL('js/films.js', location.href).href)]);
      await films.loadFilms();
      const blob = await drawCard({ title: 'My top 3', ids: [12, 0, 5] });
      return blob.size > 20000;
    }), 'without the poster service the card is drawn with Movi\'s own posters');
    for (const p of [eva, max, off]) await p.ctx.close();
  }

  // ---- What a chat app reads
  for (const page of ['daily', 'night', 'top']) {
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', `${page}.html`), 'utf8');
    const image = /og:image" content="[^"]*\/([^"/]+)"/.exec(html)[1];
    ok(/og:title/.test(html) && fs.statSync(path.join(__dirname, '..', 'docs', image)).size < 200000, `${page}.html has a title and a small picture for the chat`);
  }
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
