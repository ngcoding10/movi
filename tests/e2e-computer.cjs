// Movi on a computer: searches that stay in the address, films in tabs of their own, what each tab is called, keys, and
// rows moved with a mouse.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && npm run e2e:computer
const { chromium } = require('playwright');
const BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function person({ member = false } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => (/tmdb|wikimedia/.test(r.request().url()) ? r.fulfill({ contentType: 'image/png', body: PIXEL, headers: { 'access-control-allow-origin': '*' } }) : r.abort()));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.MOVI_CONFIG={${member ? '' : 'firebase:{apiKey:"test",projectId:"test"},'}adsense:{client:"",slots:{}}};` }));
    if (member) await ctx.addInitScript(() => { if (location.protocol !== 'about:' && !localStorage.getItem('movi.demo.session')) localStorage.setItem('movi.demo.session', 'demo-1'); });
    const watch = (page) => {
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()); });
    };
    ctx.on('page', watch);
    return { ctx, page: await ctx.newPage() };
  }
  const at = (page) => decodeURIComponent(page.url().split('#')[1] || '');
  const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const until = async (page, what, arg) => page.waitForFunction(what, arg, { timeout: 8000 }).then(() => true, () => false);
  const first = (page) => page.$eval('#results .hit', (e) => e.getAttribute('aria-label'));
  const titled = (page, t) => until(page, (x) => document.title === x, t);
  const focused = (page) => page.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.tagName);

  // ---- A visitor searches
  const { ctx, page } = await person();
  await page.goto(BASE + '#/discover');
  await page.waitForSelector('#quick .hit');
  ok(await titled(page, 'Discover · Movi'), 'the tab says which page it is', await page.title());
  await until(page, () => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/mouse.js')));
  await page.keyboard.press('/');
  ok(await until(page, () => document.activeElement?.id === 'q'), '"/" goes to the search field', await focused(page));
  await page.keyboard.type('godfather');
  ok(await until(page, () => /godfather/i.test(document.querySelector('#results .hit')?.getAttribute('aria-label') || '')), 'a search finds films');
  ok(at(page) === '/search?q=godfather' && await titled(page, 'godfather: search · Movi'), 'and stands in the address and the title', `${at(page)} ${await page.title()}`);
  const found = await first(page);
  await page.reload();
  await page.waitForSelector('#results .hit');
  ok(await page.inputValue('#q') === 'godfather' && await until(page, (x) => document.querySelector('#results .hit')?.getAttribute('aria-label') === x, found), 'a reload keeps the search', await first(page));
  await until(page, () => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/js/mouse.js')));
  await page.focus('#q');
  await page.keyboard.press('ArrowDown');
  ok(await page.evaluate(() => document.activeElement === document.querySelector('#results .hit')), 'the down arrow goes to the first result', await focused(page));
  await page.keyboard.press('Enter');
  await page.waitForSelector('#sheet .film');
  ok(await titled(page, `${found} · Movi`), 'an open film gives the tab its name', await page.title());
  await page.keyboard.press('Escape');
  ok(await until(page, () => document.querySelector('#sheet').hidden && location.hash === '#/search?q=godfather') && await titled(page, 'godfather: search · Movi'), 'closed, the search is there again, and its name', `${at(page)} ${await page.title()}`);

  await page.click('#gchips [data-g="Crime"]');
  await page.selectOption('#decade', '1970');
  await page.selectOption('#sort', 'old');
  ok(at(page) === '/search?q=godfather&genre=Crime&decade=1970&sort=old', 'the filters stand in it too', at(page));
  const link = page.url(), filtered = await first(page);
  const friend = await person();
  await friend.page.goto(link);
  await friend.page.waitForSelector('#results .hit');
  const theirs = await friend.page.evaluate(() => [document.querySelector('#q').value, document.querySelector('#gchips .on').dataset.g, document.querySelector('#decade').value, document.querySelector('#sort').value].join());
  ok(theirs === 'godfather,Crime,1970,old' && await until(friend.page, (x) => document.querySelector('#results .hit')?.getAttribute('aria-label') === x, filtered), 'somebody else sees the same with the link', theirs);
  await friend.page.goto(BASE + '#/search?q=%22%3E%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E&genre=%3Cb%3E&decade=1899&sort=constructor&tab=%3Cb%3E');
  await friend.page.waitForSelector('#results .empty');
  ok(await friend.page.evaluate(() => !document.querySelector('#view img, #view b') && document.querySelector('#sort').value === 'pop' && !document.querySelector('#decade').value), 'an address with odd things in it is only text');

  await go(page, '#/search?genre=Horror');
  ok(await until(page, () => document.querySelector('#q')?.value === '' && document.querySelector('#gchips .on')?.dataset.g === 'Horror' && !document.querySelector('#decade').value), '"See all" of a genre starts from nothing else');
  await page.goBack();
  ok(await until(page, () => document.querySelector('#q')?.value === 'godfather' && document.querySelector('#gchips .on')?.dataset.g === 'Crime'), 'Back is the search before it', `${at(page)} ${await page.inputValue('#q')}`);
  await page.click('#topnav a[href="#/search"]');
  ok(at(page).startsWith('/search?q=godfather') && await page.evaluate(() => { const q = document.querySelector('#q'); return document.activeElement === q && q.selectionEnd - q.selectionStart === 9; }), '"Search" once more selects the text, to type over it', at(page));
  await page.click('[data-stab="people"]');
  ok(await until(page, () => location.hash === '#/search?tab=people&q=godfather'), 'so do people', at(page));

  // ---- Films are links
  await go(page, '#/search?q=toy+story');
  await until(page, () => /toy story/i.test(document.querySelector('#results .hit')?.getAttribute('aria-label') || ''));
  for (const [how, opts] of [['Cmd or Ctrl', { modifiers: ['ControlOrMeta'] }], ['the middle button', { button: 'middle' }]]) {
    const [tab] = await Promise.all([ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null), page.click('#results .hit', opts)]);
    const name = await first(page);
    ok(tab && await tab.waitForSelector('#sheet .film').then(() => titled(tab, `${name} · Movi`), () => false) && await page.evaluate(() => document.querySelector('#sheet').hidden), `${how} opens a film in a tab of its own`, tab ? await tab.title() : 'no tab');
    await tab?.close();
  }

  // ---- Keys stay in what is open
  await page.click('#results .hit');
  await page.waitForSelector('#sheet .film-more .hit');
  let out = 0;
  for (let i = 0; i < 40; i++) { await page.keyboard.press(i < 32 ? 'Tab' : 'Shift+Tab'); if (!await page.evaluate(() => document.querySelector('#sheet').contains(document.activeElement))) out++; }
  ok(!out, 'Tab stays in an open film', `left it ${out} times`);
  const more = await page.$$eval('#sheet .film-more .t', (e) => e.map((x) => x.textContent));
  ok(more.some((t) => /^Toy Story/.test(t)), '"More like this" has films of the same series', more.join(', '));
  await page.keyboard.press('Escape');

  // ---- Rows
  await go(page, '#/discover');
  const row = page.locator('.rail-box').first();
  await row.waitFor();
  await row.scrollIntoViewIfNeeded();
  await page.mouse.move(5, 5);
  ok(!await row.locator('.rail-go.on').isVisible(), 'a row has no arrows while the mouse is elsewhere');
  await row.hover();
  ok(await row.locator('.rail-go.on').isVisible() && !await row.locator('.rail-go.back').isVisible(), 'with the mouse on it, one to where there is more');
  await row.locator('.rail-go.on').click();
  ok(await until(page, () => document.querySelector('.rail').scrollLeft > 500), 'it moves the row on');
  await row.locator('.rail-go.back').click();
  ok(await until(page, () => document.querySelector('.rail').scrollLeft < 5), 'and back');
  await page.setViewportSize({ width: 800, height: 700 });
  await go(page, '#/search');
  await page.waitForSelector('#gchips .chip');
  ok(await page.evaluate(() => [...document.querySelectorAll('#gchips .chip')].every((c) => c.getBoundingClientRect().right <= innerWidth)) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'every genre can be reached with a mouse');

  // ---- A member's pages
  const maya = await person({ member: true });
  await maya.page.goto(BASE + '#/feed');
  const names = { '#/feed': 'Feed', '#/lists': 'My lists', '#/leaderboard': 'Leaderboard', '#/settings': 'Settings', '#/u/maya.watches': 'Maya Ortiz', '#/u/nobody.here': 'No one by that name', '#/top/x': null, '#/night': 'Movie night' };
  for (const [hash, name] of Object.entries(names)) {
    await go(maya.page, hash);
    ok((!name || await titled(maya.page, `${name} · Movi`)) && await until(maya.page, () => document.querySelectorAll('#view h1').length === 1), `${hash} has a name and one heading`, await maya.page.title());
  }
  ok(await maya.page.textContent('#said') === 'Movie night', 'and a screen reader hears it', await maya.page.textContent('#said'));
  await go(maya.page, '#/people');
  await maya.page.waitForSelector('#pbox .urow');
  ok(!/\b1 films/.test(await maya.page.textContent('#pbox')), 'one film is "1 film"');

  ok(!errors.length, 'no errors', errors.join(' | '));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message.split('\n').slice(0, 4).join(' ')); process.exit(1); });
