// Saving, end to end: nothing that someone ranks or saves may get lost, whatever happens to the connection, the
// database, the page or a second phone. Runs the live-mode code against the Firebase emulators.
//
//   1. in the backend repo: npx firebase emulators:start --project demo-apps      (needs Java 21)
//   2. python3 -m http.server 8765     (in docs/)
//   3. cd tests && npm install && node e2e-saves.cjs       (MOVI_SIZE=computer for a computer's screen instead of a phone's)
const { chromium, devices } = require('playwright');
const BASE = process.env.MOVI_URL || 'http://localhost:8765/';
const T = Date.now().toString(36);
const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
const computer = process.env.MOVI_SIZE === 'computer';
const DEVICE = computer ? { viewport: { width: 1280, height: 900 } } : { ...iphone, deviceScaleFactor: 1 };
const ADD = computer ? '.topbar [data-act=quick-add]' : '.tab-add', LISTS = computer ? '#topnav [data-nav=lists]' : '.tabbar [data-nav=lists]';
const DB = /(127\.0\.0\.1|localhost):8080/;
const bad = [];
const ok = (yes, what, more = '') => { console.log(`${yes ? 'ok  ' : 'BAD '} ${what} ${yes ? '' : more}`); if (!yes) bad.push(what); };

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const phone = async () => {
    const ctx = await browser.newContext(DEVICE);
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MOVI_CONFIG={firebase:null,appCheckSiteKey:null};' }));
    // Nothing outside this computer is needed.
    await ctx.route(/image\.tmdb\.org|wikimedia\.org|wikipedia\.org|googletagmanager/, (r) => r.abort());
    return ctx;
  };
  const open = async (ctx, hash = '') => {
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}?emulator${hash}`);
    return page;
  };
  const mine = (page) => page.evaluate(async () => {
    const { S, scoreOf, rankedIds } = await import('./js/state.js');
    const { film } = await import('./js/films.js');
    return { ranked: rankedIds().map((id) => film(id).title), scores: rankedIds().map((id) => scoreOf(id).score), watch: S.watch.map((w) => film(w.film_id).title), notes: Object.fromEntries([...S.entries.values()].filter((e) => e.note).map((e) => [film(e.film_id).title, e.note])) };
  });
  // What the database holds, asked by a browser that knows nothing yet.
  const account = async (email, how = signIn) => {
    const ctx = await phone();
    const page = await open(ctx);
    await how(page, email);
    const got = await mine(page);
    await ctx.close();
    return got;
  };
  const signIn = async (page, email) => {
    await page.click('.welcome:not(.boot) #email-open');
    await page.fill('#auth-form [name=email]', email);
    await page.fill('#auth-form [name=password]', 'secret123');
    await page.click('#auth-go');
    await page.waitForFunction(() => document.querySelector('.tab-add'));
    await member(page);
  };
  // An account with a password, from when Movi had a form to make one. It must go on working.
  const oldAccount = async (page, name) => {
    await page.waitForSelector('.welcome:not(.boot) [data-act=google]');
    await page.evaluate(async (n) => (await import('./js/api/index.js')).api.signUp({ email: `${n}@test.dev`, password: 'secret123', username: n, displayName: n }), name);
    await page.reload();
    await member(page);
  };
  // "Continue with Google", without Google's window.
  const withGoogle = async (page, email) => {
    await page.waitForSelector('.welcome:not(.boot) [data-act=google]');
    await page.evaluate((e) => window.__emuSignIn(e, e.split('@')[0]), email);
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#join-go, .tab-add'));
    if (await page.locator('#join-go').count()) await page.click('#join-go');
    await member(page);
  };
  /** Ranks a film as "loved", always as the best one, through the screen a person uses. */
  const rank = async (page, title, { note = '', done = true } = {}) => {
    await page.evaluate(() => { if (document.body.dataset.route === 'onboarding') location.hash = '#/discover'; });
    await page.waitForSelector(ADD);
    await page.click(ADD);
    await page.fill('#qa', title);
    await page.waitForFunction((t) => document.querySelector('.qa-row b')?.textContent === t, title);
    await page.click('.qa-row');
    await page.click('.feel.loved');
    while (!(await page.waitForSelector('.big-score, #pick-new:not(.chosen):not(.lost)').then((el) => el.evaluate((e) => e.classList.contains('big-score'))))) { await page.click('#pick-new'); await page.waitForTimeout(300); }
    if (note) await page.fill('#flow .note', note);
    if (done) await page.click('[data-act=flow-done]');
  };
  const film = async (page, title) => {
    await page.evaluate(() => { location.hash = '#/search'; });
    await page.fill('#q', title);
    await page.waitForFunction((t) => document.querySelector('#results .card .t')?.textContent === t, title);
    await page.click('#results .card .hit');
    await page.waitForSelector('.panel .acts');
  };
  // (Asked again and again from here: waitForFunction takes the promise of an async function for a yes.)
  const until = async (page, fn, ms = 25000) => { for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(60)) if (await page.evaluate(fn)) return true; return false; };
  const sent = (page) => until(page, async () => (await import('./js/saves.js')).saveStatus().waiting === 0);
  const member = (page) => until(page, async () => !!(await import('./js/state.js')).S.me);
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

  // ---- two phones, one account
  const ann = `ann${T}`, mail = `${ann}@test.dev`;
  const one = await phone(), two = await phone();
  let p1 = await open(one);
  await oldAccount(p1, ann);
  await rank(p1, 'Inception');
  await rank(p1, 'Toy Story', { note: 'first note' });
  await sent(p1);
  let p2 = await open(two);
  await signIn(p2, mail);
  ok(same((await mine(p2)).ranked, ['Inception', 'Toy Story']), 'a second phone shows the same list');
  await rank(p1, 'Gladiator');
  await sent(p1);
  await rank(p2, 'Titanic');
  await sent(p2);
  ok(same((await mine(p2)).ranked, ['Inception', 'Toy Story', 'Gladiator', 'Titanic']), 'the second phone picks up what the first one ranked in the meantime', JSON.stringify(await mine(p2)));
  // the first phone changes a note, the second one (which still shows the old note) sets something else
  await film(p1, 'Toy Story');
  await p1.fill('#sheet .note', 'newer note');
  await p1.click('#sheet .close');
  await sent(p1);
  await film(p2, 'Toy Story');
  await p2.fill('#sheet [name=watched_with]', 'Sam');
  await p2.click('#sheet .close');
  await sent(p2);
  // the first removes a film while the second saves another
  await film(p1, 'Inception');
  await p1.click('#sheet [data-act=remove]');
  await p1.click('#dlg-ok');
  await film(p2, 'Casablanca');
  await p2.click('#sheet [data-act=watch]');
  await Promise.all([sent(p1), sent(p2)]);
  let db = await account(mail);
  ok(same(db.ranked, ['Toy Story', 'Gladiator', 'Titanic']), 'the account has the films of both phones, and the removed one is gone', JSON.stringify(db));
  ok(db.notes['Toy Story'] === 'newer note', 'an older page does not blank a newer note', JSON.stringify(db.notes));
  ok(same(db.watch, ['Casablanca']), 'the watchlist has what the second phone saved', JSON.stringify(db.watch));
  await two.close();

  // ---- no signal
  await one.setOffline(true);
  await film(p1, 'Fight Club');
  await p1.click('#sheet [data-act=watch]');
  ok(/saved/i.test(await p1.textContent('#sheet [data-act=unwatch]')), 'offline: Save works at once');
  await p1.click('#sheet .close');
  await rank(p1, 'Jaws', { note: 'typed offline', done: false });
  ok(await p1.isVisible('.big-score'), 'offline: ranking works to the end');
  await p1.waitForSelector('#sync:not([hidden])');
  ok(/offline.*kept on this (phone|computer)/i.test(await p1.textContent('#sync')), 'and a line says that it waits on this phone', await p1.textContent('#sync'));
  // the page is closed on the result screen, without "Done"
  await p1.close();
  await one.setOffline(false);
  p1 = await open(one);
  await p1.waitForSelector(ADD);
  ok(same((await mine(p1)).ranked, ['Toy Story', 'Gladiator', 'Titanic', 'Jaws']), 'closed and opened again: everything is still there');
  ok(await sent(p1), 'back online, it is sent by itself');
  db = await account(mail);
  ok(db.ranked.includes('Jaws') && db.watch.includes('Fight Club') && db.notes.Jaws === 'typed offline', 'the account has the film, the save and the note', JSON.stringify(db));
  ok((await p1.evaluate(async () => { const { api } = await import('./js/api/index.js'); return (await api.getFeed({ userIds: [api.uid], limit: 30 })).map((a) => a.film_id); })).length === new Set(await p1.evaluate(async () => { const { api } = await import('./js/api/index.js'); return (await api.getFeed({ userIds: [api.uid], limit: 30 })).map((a) => `${a.kind}${a.film_id}`); })).size, 'no post in the feed is there twice');

  // ---- the database is down
  await one.route(DB, (r) => r.abort());
  await p1.close();
  p1 = await open(one);
  const t0 = Date.now();
  await p1.waitForSelector(ADD);
  const opened = Date.now() - t0;
  ok(opened < 4000 && (await mine(p1)).ranked.length === 4, `database down: the site opens with their lists (${opened} ms)`);
  await p1.click(LISTS);
  await p1.waitForSelector('.rowi');
  await film(p1, 'Alien');
  await p1.click('#sheet [data-act=watch]');
  await p1.click('#sheet .close');
  await p1.waitForSelector('#sync:not([hidden])', { timeout: 45000 });
  ok(/can't be reached/i.test(await p1.textContent('#sync')), 'and says that the database can\'t be reached', await p1.textContent('#sync'));
  await p1.evaluate(() => { location.hash = '#/leaderboard'; });
  await p1.waitForSelector('#view .empty', { timeout: 45000 });
  ok(/Nothing you saved is lost/.test(await p1.textContent('#view .empty')) && await p1.isVisible('#view [data-act=retry]'), 'a page that needs the database says so in plain words', await p1.textContent('#view .empty'));
  await one.unroute(DB);
  await p1.click('#view [data-act=retry]');
  ok(await sent(p1), 'once the database answers, the save is sent');
  ok((await account(mail)).watch.includes('Alien'), 'and the account has it');

  // ---- signed in, but this browser has no copy yet and the database is down: never "create an account"
  await one.route(DB, (r) => r.abort());
  // (From a page without the app, which would write its copy again.)
  await p1.close();
  const plain = await one.newPage();
  await plain.goto(BASE + 'about.html');
  await plain.evaluate(() => localStorage.removeItem('movi.copy'));
  await plain.close();
  p1 = await open(one);
  await p1.waitForSelector('#view .empty', { timeout: 45000 });
  const text = await p1.textContent('#view');
  ok(/Nothing is lost/.test(text) && !/Create/.test(text), 'without a copy: a plain notice, not the sign-up page', text.slice(0, 200));
  await one.unroute(DB);
  await p1.click('#view [data-act=retry]');
  await p1.waitForSelector(ADD);
  ok((await mine(p1)).ranked.length === 4, '"Try again" brings the lists back');

  // ---- two tabs
  const tab = await open(one, '#/lists');
  await tab.waitForSelector('.rowi');
  await rank(p1, 'Rocky');
  await tab.waitForFunction(() => [...document.querySelectorAll('.rowi')].some((r) => r.textContent.includes('Rocky')));
  ok(true, 'a second tab shows it too');
  await tab.close();

  // ---- signing out
  await sent(p1);
  await p1.evaluate(() => { location.hash = '#/settings'; });
  await p1.click('[data-act=sign-out]');
  await p1.waitForSelector('.welcome:not(.boot)');
  ok(await p1.evaluate(() => !localStorage.getItem('movi.copy') && !Object.keys(localStorage).some((k) => k.startsWith('movi.outbox'))), 'signing out takes the copy out of the browser');
  ok(!(await mine(p1)).ranked.length, 'and their films off the screen');

  // ---- a visitor without an account, who then signs in to an account that has films already
  await film(p1, 'Vertigo');
  await p1.click('#sheet [data-act=watch]');
  await p1.click('#sheet .close');
  await p1.evaluate(() => { location.hash = '#/discover'; });
  await film(p1, 'Titanic');
  await p1.click('#sheet [data-act=rank]');
  await p1.click('.feel.disliked');
  await p1.click('[data-act=flow-done]');
  await p1.close();
  p1 = await open(one);
  await p1.waitForSelector(LISTS);
  let g = await mine(p1);
  ok(g.ranked[0] === 'Titanic' && g.watch[0] === 'Vertigo', 'a visitor finds their films again after closing the site', JSON.stringify(g));
  await p1.evaluate(() => { location.hash = '#/welcome'; });
  await p1.click('.welcome:not(.boot) #email-open');
  await p1.fill('#auth-form [name=email]', mail);
  await p1.fill('#auth-form [name=password]', 'secret123');
  await p1.click('#auth-go');
  await p1.waitForSelector('#dlg-ok');
  const before = await account(mail);
  await p1.click('#dlg-ok');
  await p1.waitForTimeout(300);
  await sent(p1);
  db = await account(mail);
  ok(db.watch.includes('Vertigo') && JSON.stringify(db.ranked) === JSON.stringify(before.ranked) && JSON.stringify(db.scores) === JSON.stringify(before.scores), 'signing in adds what is new, and leaves the films the account had exactly where they were', JSON.stringify([before, db]));

  // ---- a new visitor who makes an account
  const three = await phone();
  const p3 = await open(three, '#/discover');
  await film(p3, 'Psycho');
  await p3.click('#sheet [data-act=watch]');
  await p3.click('#sheet .statline a');
  ok(!await p3.locator('#view [name=username]').count(), 'there is no form to make an account with an email address');
  await withGoogle(p3, `bo${T}@test.dev`);
  await p3.waitForSelector('#sheet .acts');
  ok(/Psycho/.test(await p3.textContent('#sheet h2')), 'signing up from a film leads back to that film');
  await sent(p3);
  ok((await account(`bo${T}@test.dev`, withGoogle)).watch.includes('Psycho'), 'and what they saved before is in the new account');

  ok(!errors.length, 'no errors on any page', errors.join('\n'));
  await browser.close();
  console.log(bad.length ? `FAILED: ${bad.join('; ')}` : 'all passed');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
