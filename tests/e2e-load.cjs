// Opening the app: at once on a second visit, without a connection, and after the site has changed (sw.js); long lists
// drawn as they are scrolled; and fields and buttons that fit a thumb.
// Brings its own web server, so that the site can change and go away. Run: cd tests && npm run e2e:load
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const DOCS = path.join(__dirname, '..', 'docs');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', jpg: 'image/jpeg', webmanifest: 'application/manifest+json' };
const { defaultBrowserType, ...phone } = devices['iPhone 13'];
let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) return null; await new Promise((r) => setTimeout(r, 150)); } };

(async () => {
  const changed = new Map();            // files that differ from those in docs/
  const asked = [];
  // Settings as on the real site, but of a project that doesn't exist.
  changed.set('config.js', 'window.MOVI_CONFIG={firebase:{apiKey:"test",projectId:"test"},adsense:{client:"",slots:{}}};');
  let hold = null;                       // while set, the site takes this long to answer
  const server = http.createServer(async (q, s) => {
    await hold;
    let p = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html';
    if (p.endsWith('/')) p += 'index.html';
    asked.push(p);
    const file = path.join(DOCS, path.normalize(p));
    const body = changed.get(p) ?? (file.startsWith(DOCS) && fs.existsSync(file) ? fs.readFileSync(file) : null);
    s.writeHead(body === null ? 404 : 200, { 'content-type': `${TYPES[p.split('.').pop()] || 'text/plain'}; charset=utf-8`, 'cache-control': 'no-cache' });
    s.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  // Nothing outside this machine can be reached. (Not with route(): that switches the browser's cache off, and with it
  // most of what is tested here.)
  const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'] });
  const visitor = async (world = {}) => {
    const ctx = await browser.newContext(phone);
    await ctx.addInitScript((w) => { for (const k in w) if (localStorage.getItem(k) === null) localStorage.setItem(k, w[k]); }, world);
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    return { ctx, page, errors };
  };

  // ---- kept by the phone: second visit, no signal, new version
  {
    const v = await visitor();
    const { ctx, page } = v;
    const sets = () => page.evaluate(async () => (await caches.keys()).filter((n) => n.startsWith('movi-set-')));
    const ready = () => page.waitForSelector('#quick .card .hit');
    await page.goto(BASE + '?sw#/discover');
    await ready();
    ok(!(await sets()).length, 'nothing is kept before the first screen stands');
    ok(await until(async () => (await sets()).length === 1 && page.evaluate(() => !!navigator.serviceWorker.controller)), 'then the app is kept for the next visit');
    const saved = await page.evaluate(() => document.querySelector('#quick .card [data-act="watch"]').dataset.id);
    await page.click(`#quick .card [data-act="watch"][data-id="${saved}"]`);
    await until(() => page.evaluate(() => caches.open('movi-films').then((c) => c.keys()).then((k) => k.some((r) => /start\.json/.test(r.url)) || null)), 3000);

    asked.length = 0;
    await page.goto('about:blank');
    await page.goto(BASE + '?sw#/discover');
    await ready();
    ok(!asked.some((p) => /\.(html|js|css|woff2)$/.test(p)), 'the second visit waits for nothing', asked.join());

    await ctx.setOffline(true);
    server.closeAllConnections();
    await page.goto('about:blank');
    await page.goto(BASE + '?sw#/discover');
    await ready();
    ok(true, 'without a connection it still opens, with films');
    await page.goto(BASE + '?sw#/lists/want');
    ok(await until(() => page.evaluate((id) => !!document.querySelector(`#list-body [data-film="${id}"]`), saved)), 'and with what was saved');
    await page.goto(BASE + '?sw#/search');
    await page.fill('#q', 'godfather');
    ok(await until(() => page.evaluate(() => /Godfather/.test(document.querySelector('#results .card')?.textContent))), 'and searches');
    await ctx.setOffline(false);

    // The site changes. A page nobody has touched starts again by itself; one in use offers it.
    const change = async (word) => {
      const css = fs.readFileSync(path.join(DOCS, 'styles.css'), 'utf8');
      changed.set('styles.css', `${css}\n:root { --test: ${word}; }`);
      await page.evaluate(() => caches.open('movi-meta').then((c) => c.delete(new URL('last-check', location.href.split(/[?#]/)[0]).href)));
    };
    const word = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--test').trim());
    await change('one');
    await page.goto('about:blank');
    await page.goto(BASE + '?sw#/discover');
    ok(await until(async () => (await word()) === 'one'), 'a changed site is there without a tap');
    await ready();
    await change('two');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('about:blank');
    let go;
    hold = new Promise((r) => { go = r; });
    await page.goto(BASE + '?sw#/discover');
    await ready();
    await page.keyboard.press('Shift');
    go();
    hold = null;
    await page.waitForSelector('[data-act="reload"]');
    ok((await word()) === 'one', 'nobody loses their place: the page in use says that there is a new version');
    await page.click('[data-act="reload"]');
    ok(await until(async () => (await word()) === 'two'), 'and one tap opens it');
    ok((await sets()).length <= 2, 'old versions are thrown away', String((await sets()).length));

    // The list pages and guides are not the app's business.
    asked.length = 0;
    const list = fs.readdirSync(path.join(DOCS, 'lists')).find((f) => f.endsWith('.html') && f !== 'index.html');
    await page.goto(`${BASE}lists/${list}`);
    ok(asked.includes(`lists/${list}`) && asked.some((p) => /\.css$/.test(p)), 'a list page comes from the site itself, not from what the app keeps', asked.join());
    ok(!v.errors.length, 'no errors', v.errors.join('\n'));
    await ctx.close();
  }

  // ---- 1,500 ranked films
  {
    const films = JSON.parse(fs.readFileSync(path.join(DOCS, 'data', 'index.json'), 'utf8')).films;
    changed.set('config.js', 'window.MOVI_CONFIG={adsense:{client:"",slots:{}}};');
    const v = await visitor();
    const { page } = v;
    await page.goto(BASE);
    await page.fill('[name=display_name]', 'Long List');
    await page.fill('[name=email]', 'long@test.dev');
    await page.fill('[name=password]', 'secret123');
    await page.click('#auth-go');
    await page.waitForSelector('.ob h1');
    await page.evaluate((n) => {
      const key = 'movi.demo.world.v1', id = localStorage.getItem('movi.demo.session');
      const world = JSON.parse(localStorage.getItem(key));
      world.rankings[id] = Array.from({ length: n }, (_, i) => ({ user_id: id, film_id: i, bucket: 'loved', pos: i, score: 8, note: '', watched_on: null, watched_where: '', watched_with: '', rewatch: false, created_at: new Date(Date.now() - i * 864e5).toISOString() }));
      world.users[id].profile.ranked_count = n;
      localStorage.setItem(key, JSON.stringify(world));
    }, 1500);
    await page.goto('about:blank');
    // (The copy this browser keeps still says that they have ranked nothing, as after ranking on another device.)
    await page.goto(BASE);
    await page.waitForSelector('.feed-head');
    ok(true, 'someone who ranked on another device isn\'t sent back to the welcome steps');
    await page.goto('about:blank');
    await page.goto(BASE + '#/lists/been');
    await page.waitForSelector('#rows .rowi');
    const count = () => page.locator('#rows .rowi').count();
    ok(/1,?500/.test(await page.textContent('#view')), 'a list of 1,500 films', (await page.textContent('#view')).slice(0, 200));
    ok((await count()) <= 120, 'is drawn a part at a time', String(await count()));
    for (let i = 0; i < 60 && (await count()) < 1500; i++) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(120); }
    const all = await page.$$eval('#rows .rowi', (r) => r.map((x) => Number(x.dataset.film)));
    ok(all.length === 1500 && new Set(all).size === 1500 && films[all[1499]], 'and scrolling brings every one of them, once', String(all.length));
    // A busy phone hands over several scroll signals together ("not near the end", "near the end"): the newest counts.
    // Otherwise a list that is flicked down as soon as it opens stays at its first 60 films.
    const busy = await page.context().newPage();
    await busy.goto(BASE + '#/discover');
    await busy.waitForSelector('#quick .card');
    const drawn = await busy.evaluate(async () => {
      const { drawInParts } = await import(new URL('js/ui.js', location.href).href);
      let tell;
      window.IntersectionObserver = class { constructor(fn) { tell = fn; } observe() {} unobserve() {} disconnect() {} };
      const box = document.createElement('div'), near = (...all) => { tell(all.map((isIntersecting) => ({ isIntersecting }))); return box.querySelectorAll('p').length; };
      drawInParts(box, Array.from({ length: 300 }, (_, i) => i), (i) => `<p>${i}</p>`);
      return [box.querySelectorAll('p').length, near(false, true), near(true, false)];
    });
    ok(drawn.join() === '60,120,120', 'also when it is flicked down at once on a busy phone', drawn.join());
    await busy.close();
    // Opening a film near the end and closing it leaves the list where it was.
    const y = await page.evaluate(() => { scrollTo(0, 60000); return scrollY; });
    await page.waitForTimeout(200);
    await page.evaluate(() => [...document.querySelectorAll('#rows .rowi')].find((r) => r.getBoundingClientRect().top > 200).click());
    await page.waitForSelector('#sheet .film');
    await page.click('#sheet .close');
    await page.waitForSelector('#sheet', { state: 'hidden' });
    ok(Math.abs(await page.evaluate(() => scrollY) - y) < 200, 'a film opened and closed far down leaves the list where it was', `${y} ${await page.evaluate(() => scrollY)}`);
    ok(!v.errors.length, 'no errors', v.errors.join('\n'));

    // ---- thumbs
    for (const hash of ['#/discover', '#/search', '#/lists/been', '#/settings', '#/leaderboard']) {
      await page.goto(BASE + hash);
      await page.waitForTimeout(900);
      const small = await page.evaluate(() => {
        const seen = (e) => { const b = e.getBoundingClientRect(); return b.width && b.height && getComputedStyle(e).visibility !== 'hidden'; };
        return {
          fields: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=file]), select, textarea')].filter((e) => seen(e) && parseFloat(getComputedStyle(e).fontSize) < 16).map((e) => e.name || e.id || e.className),
          buttons: [...document.querySelectorAll('.topbar a, .topbar button, nav a, nav button, .section-head .link, .btn, .chip, .seg a, .seg button, .acts button')].filter((e) => seen(e) && e.getBoundingClientRect().height < 40).map((e) => `${e.className}:${e.textContent.trim().slice(0, 20)}:${Math.round(e.getBoundingClientRect().height)}`),
        };
      });
      ok(!small.fields.length, `${hash}: no field makes an iPhone zoom in`, small.fields.join());
      ok(!small.buttons.length, `${hash}: buttons are high enough for a thumb`, small.buttons.slice(0, 8).join(' | '));
    }
    await v.ctx.close();
  }
  await browser.close();
  server.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
