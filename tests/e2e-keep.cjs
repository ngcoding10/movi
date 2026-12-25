// The link that brings a list back (#/keep): made by a visitor without an account, opened after their browser lost
// everything, on a phone that has other films, by a member, and cut in half.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && npm run e2e:keep
const { chromium, devices } = require('playwright');
const BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
const { defaultBrowserType, ...phone } = devices['iPhone 13'];
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const browser = await chromium.launch();
  async function person({ steps = null, member = false, device = phone } = {}) {
    const ctx = await browser.newContext(device);
    const errors = [], asked = [];
    ctx.on('request', (r) => asked.push(r.url()));
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => (/tmdb|wikimedia/.test(r.request().url()) ? r.fulfill({ contentType: 'image/png', body: PIXEL, headers: { 'access-control-allow-origin': '*' } }) : r.abort()));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.MOVI_CONFIG={${member ? '' : 'firebase:{apiKey:"test",projectId:"test"},'}adsense:{client:"",slots:{}}};` }));
    await ctx.addInitScript(({ steps, member }) => {
      window.shared = [];
      navigator.share = async (d) => { window.shared.push(d); };
      if (steps && !localStorage.getItem('movi.guest')) localStorage.setItem('movi.guest', JSON.stringify(steps));
      if (member && !localStorage.getItem('movi.demo.session')) localStorage.setItem('movi.demo.session', 'demo-1');
    }, { steps, member });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()); });
    return { ctx, page, errors, asked };
  }
  // What the app holds, read by the app itself from what the browser kept.
  const lists = (page) => page.evaluate(async () => {
    const s = await import(new URL('js/state.js', document.baseURI).href);
    return { ...s.S.lists, watch: s.S.watch.map((w) => w.film_id), backlog: s.S.backlog.map((b) => b.film_id), entries: [...s.S.entries.values()].map((e) => [e.film_id, e.note, e.watched_on, e.watched_where, e.watched_with, e.rewatch, e.created_at.slice(0, 10)]).sort((a, b) => a[0] - b[0]) };
  });
  const kept = (page) => page.evaluate(() => localStorage.getItem('movi.guest'));
  const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const at = Date.UTC(2026, 10, 3, 12);
  const rank = (film, bucket, frac = 1) => ({ k: `t${film}`, t: 'rank', film, bucket, above: [], below: [], frac, at });
  const FAR = 200123;       // a film outside the core, which has a file of its own
  const steps = [rank(3, 'loved'), rank(9, 'loved'), rank(FAR, 'loved', 0), rank(21, 'fine'), rank(30, 'disliked'),
    { k: 'n', t: 'entry', film: 9, patch: { note: 'Again with Zoë 🎬', watched_on: '2026-10-31', watched_where: 'Theater', watched_with: 'Zoë', rewatch: true } },
    { k: 'w1', t: 'watch', film: 40, from: null, at }, { k: 'w2', t: 'watch', film: 41, from: null, at }, { k: 'b', t: 'backlog', films: [50, 51], at }];

  // ---- Made on My films
  const sam = await person({ steps });
  await sam.page.goto(BASE + '#/lists');
  await sam.page.waitForSelector('#rows .rowi');
  const before = await lists(sam.page);
  ok(before.loved.length === 3 && before.watch.length === 2 && before.backlog.length === 2, 'a visitor has films', JSON.stringify(before));
  await sam.page.click('.guest-note a[href="#/keep"]');
  await sam.page.waitForSelector('#k-send');
  ok(/Your 9 films/.test(await sam.page.textContent('.play-head')), 'the page counts them', await sam.page.textContent('.play-head'));
  ok(await fits(sam.page), 'and fits the screen');
  const seen = sam.asked.length;
  await sam.page.click('#k-send');
  const { url } = await sam.page.evaluate(() => window.shared.at(-1));
  ok(url.startsWith(BASE + '#/keep/1.'), 'the phone gets the link', url);
  ok(!sam.asked.slice(seen).length, 'nothing is sent anywhere for it');

  // ---- Everything is gone
  const later = await person();
  await later.page.goto(url);
  await later.page.waitForSelector('#k-back');
  ok(/9 films to bring back/.test(await later.page.textContent('h1')) && /5 ranked, 2 on the watchlist, 2 to rank/.test(await later.page.textContent('.play-head p')), 'the link says what it holds', await later.page.textContent('.play-head'));
  ok(await later.page.locator('.k-films .poster').count() === 5 && await fits(later.page), 'with their posters');
  ok(await kept(later.page) === null, 'and changes nothing before the button is tapped', await kept(later.page));
  await later.page.click('#k-back');
  await later.page.waitForSelector('#rows .rowi');
  ok(same(await lists(later.page), before), 'every film, place, note and date is back', JSON.stringify([before, await lists(later.page)]));
  ok(!(await later.page.textContent('#rows')).includes('undefined') && await later.page.locator('#rows .rowi').count() === 5, 'and on the screen');
  await later.page.reload();
  await later.page.waitForSelector('#rows .rowi');
  ok(same(await lists(later.page), before), 'also after closing Movi and coming back');
  await later.page.goto('about:blank');
  await later.page.goto(url);
  await later.page.waitForSelector('.play-head');
  await later.page.waitForFunction(() => /all here/.test(document.querySelector('h1')?.textContent));
  ok(!await later.page.locator('#k-back').count(), 'a second time there is nothing left to do');

  // ---- On a phone with other films
  const mine = [rank(100, 'loved'), rank(9, 'loved'), rank(101, 'loved'), rank(40, 'fine'), { k: 'n', t: 'entry', film: 9, patch: { note: 'My own note' } }, { k: 'w3', t: 'watch', film: 21, from: null, at }, { k: 'w4', t: 'watch', film: 77, from: null, at }];
  const other = await person({ steps: mine });
  await other.page.goto(url);
  await other.page.waitForSelector('#k-back');
  ok(/7 films to bring back/.test(await other.page.textContent('h1')) && /2 that are here already stay/.test(await other.page.textContent('.play-head p')), 'only what is new is counted', await other.page.textContent('.play-head'));
  await other.page.click('#k-back');
  await other.page.waitForSelector('#rows .rowi');
  const both = await lists(other.page);
  ok(same(both.loved.filter((id) => [100, 9, 101].includes(id)), [100, 9, 101]) && both.loved.length === 5, 'the films that were there keep their order', JSON.stringify(both.loved));
  ok(both.loved.indexOf(FAR) < both.loved.indexOf(3), 'so do those from the link');
  ok(both.entries.find((e) => e[0] === 9)[1] === 'My own note', 'a note that was there stays');
  ok(both.fine.includes(40) && !both.watch.includes(40) && both.fine.includes(21) && !both.watch.includes(21) && both.watch.includes(77), 'a film is ranked or on the watchlist, not both', JSON.stringify(both));

  // ---- A member
  const maya = await person({ member: true });
  await maya.page.goto(BASE + '#/lists');
  await maya.page.waitForSelector('#rows .rowi');
  const hers = await lists(maya.page);
  ok(!await maya.page.locator('.guest-note').count(), 'a member is not told to keep a link');
  await maya.page.goto(BASE + '#/keep');
  await maya.page.waitForFunction(() => /in your account/.test(document.querySelector('#view h2')?.textContent));
  await maya.page.goto(url);
  await maya.page.waitForFunction(() => document.querySelector('#k-back') || /all here/.test(document.querySelector('#view h1')?.textContent));
  if (await maya.page.locator('#k-back').count()) {
    ok(/Add to my lists/.test(await maya.page.textContent('#k-back')), 'a member is asked before anything is added');
    ok(same(await lists(maya.page), hers), 'until then the account stays as it is');
    await maya.page.click('#k-back');
    await maya.page.waitForSelector('#rows .rowi');
  }
  const now = await lists(maya.page);
  ok(['loved', 'fine', 'disliked'].every((b) => same(now[b].filter((id) => hers[b].includes(id)), hers[b])), 'what the account held keeps its order');
  ok(hers.entries.every((e) => same(e, now.entries.find((x) => x[0] === e[0]))), 'and its notes');
  ok([3, 9, FAR, 21, 30].every((id) => now.entries.some((e) => e[0] === id)), 'the films of the link are there too');

  // ---- Links that don't work, and pasting
  const cut = await person({ device: { ...phone, viewport: { width: 320, height: 568 } } });
  for (const part of [url.slice(0, -1), url.slice(0, 60), url.slice(0, -1) + 'z', BASE + '#/keep/1.zzzzz.X.X.X.X.4b0.X.1']) {
    await cut.page.goto('about:blank');
    await cut.page.goto(part);
    ok(await cut.page.waitForFunction(() => /isn't complete/.test(document.querySelector('#view h2')?.textContent), null, { timeout: 8000 }).then(() => true, () => false), `a broken link says so (…${part.slice(-8)})`);
  }
  await cut.page.goto(BASE + '#/lists');
  await cut.page.click('.guest-note a[href="#/keep"]');
  await cut.page.fill('#k-link', 'heat, alien');
  await cut.page.press('#k-link', 'Enter');
  ok(await cut.page.waitForSelector('text=That isn\'t a link to a list on Movi').then(() => true, () => false), 'some other text is not a link');
  await cut.page.fill('#k-link', `My films on Movi. This link brings them back:\n${url}`);
  await cut.page.press('#k-link', 'Enter');
  await cut.page.waitForSelector('#k-back');
  ok(await fits(cut.page), 'the pasted link opens, on a small phone too');
  await cut.page.goto(BASE + '#/lists/torank');
  await cut.page.fill('#bulk-text', url);
  await cut.page.click('[data-act="bulk-match"]');
  ok(await cut.page.waitForSelector('#k-back').then(() => true, () => false), 'and so does one pasted into To rank');
  const none = await cut.page.evaluate(() => localStorage.getItem('movi.guest'));
  ok(none === null || none === '[]', 'looking at links kept nothing', none);

  const errors = [sam, later, other, maya, cut].flatMap((p) => p.errors);
  ok(!errors.length, 'no errors', errors.join(' | '));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message.split('\n').slice(0, 4).join(' ')); process.exit(1); });
