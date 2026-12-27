// Bringing a list from Letterboxd or IMDb, finding a film by what people call it, and what is suggested. At computer size.
// Run: cd docs && python3 -m http.server 8765   then   cd tests && npm run e2e:bring
const { chromium } = require('playwright');
const BASE = process.env.MOVI_URL || 'http://127.0.0.1:8765/';
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (c, name, more = '') => { if (!c) failed++; console.log(c ? 'ok  ' : 'FAIL', name, c ? '' : more); };
const H = 'Date,Name,Year,Letterboxd URI';
const file = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
const SEEN = ['Parasite,2019', '"Crouching Tiger, Hidden Dragon",2000', 'Birdman or (The Unexpected Virtue of Ignorance),2014', 'Se7en,1995', 'Kill Bill: Vol. 1,2003', 'Kill Bill: Vol. 2,2004', 'Halloween,1978', 'Halloween,2018', 'Alien³,1992', 'Chernobyl,2019'];

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  async function person({ member = false, at = null, timezoneId } = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId });
    await ctx.route((u) => !u.href.startsWith(BASE), (r) => (/tmdb|wikimedia/.test(r.request().url()) ? r.fulfill({ contentType: 'image/png', body: PIXEL }) : r.abort()));
    await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.MOVI_CONFIG={${member ? '' : 'firebase:{apiKey:"test",projectId:"test"},'}adsense:{client:"",slots:{}}};` }));
    if (member) await ctx.addInitScript(() => { if (location.protocol !== 'about:' && !localStorage.getItem('movi.demo.session')) localStorage.setItem('movi.demo.session', 'demo-1'); });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::/.test(m.text())) errors.push(m.text()); });
    if (at) { await page.clock.install({ time: new Date(at) }); await page.clock.resume(); }
    return page;
  }
  const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
  const until = async (page, what, arg) => page.waitForFunction(what, arg, { timeout: 9000 }).then(() => true, () => false);
  const box = (page) => page.innerText('#bulk-review');
  const says = (page, text) => until(page, (t) => document.querySelector('#bulk-review')?.innerText.includes(t), text);
  const tabs = (page) => page.$eval('.seg.big', (e) => e.innerText.replace(/\s+/g, ' '));

  // ---- A visitor brings a file
  const page = await person();
  await page.goto(BASE + '#/lists/torank');
  await page.waitForSelector('#bring-pick');
  await page.setInputFiles('#bring-file', file('notes.csv', 'a,b\n1,2\n'));
  ok(await says(page, 'No list of films in there'), 'a file with something else says so', await box(page));
  await page.setInputFiles('#bring-file', [
    file('watched.csv', `${H}\n${SEEN.map((x) => `2021-03-01,${x},https://boxd.it/x`).join('\n')}\n`),
    file('ratings.csv', `${H},Rating\n2021-03-01,Se7en,1995,x,5\n2021-03-01,Parasite,2019,x,3\n`),
    file('watchlist.csv', `${H}\n2021-03-01,Heat,1995,x\n2021-03-01,Parasite,2019,x\n`)]);
  ok(await says(page, 'Found 10 films from Letterboxd'), 'a Letterboxd export: every film in it is found', await box(page));
  ok(/9 films you've seen, to To rank, best rated first/.test(await box(page)) && /1 film you want to see, to your Watchlist/.test(await box(page)) && /1 film not on Movi/.test(await box(page)), 'seen, to see, and a series that Movi has not', await box(page));
  ok(await page.evaluate(() => { const b = document.querySelector('[data-act=bulk-add]').getBoundingClientRect(); return b.top > 0; }) && await until(page, () => document.querySelector('[data-act=bulk-add]').getBoundingClientRect().bottom <= innerHeight), 'the button to add them is in view');
  await page.uncheck('[data-bring=addWant]');
  ok(/Add 9 films/.test(await box(page)), 'the Watchlist can be left out', await box(page));
  await page.check('[data-bring=addWant]');
  await page.click('[data-act=bulk-add]');
  ok(await until(page, () => /To rank · 9/.test(document.querySelector('.seg.big')?.innerText)) && /Watchlist · 1/.test(await tabs(page)), 'they are in the lists', await tabs(page));
  const order = () => page.$$eval('#to-rank .card .t', (e) => e.map((x) => x.textContent));
  const first = await order();
  ok(first[0] === 'Seven' && first[1] === 'Parasite', 'the best rated ones on top', first.join(', '));
  ok(['Birdman', 'Kill Bill: Volume 1', 'Kill Bill: Volume 2', 'Alien 3', 'Crouching Tiger, Hidden Dragon'].every((t) => first.includes(t)) && first.filter((t) => t === 'Halloween').length === 2, 'the right films, also under other names and by year', first.join(', '));
  await page.reload();
  await page.waitForSelector('#to-rank .card');
  ok((await order()).join() === first.join(), 'and still there after a reload', (await order()).join(', '));
  await page.setInputFiles('#bring-file', file('watched.csv', `${H}\n2021-03-01,Se7en,1995,x\n`));
  ok(await says(page, 'Nothing new') && await says(page, '1 film already in your lists'), 'the same file again adds nothing', await box(page));
  await page.fill('#bulk-text', `${H}\n2021-03-01,Moonfall,2022,x\n2021-03-01,"Hail, Caesar!",2016,x`);
  await page.click('[data-act=bulk-match]');
  ok(await says(page, 'Found 2 films from Letterboxd'), 'its text pasted works too', await box(page));
  const dropped = await page.evaluateHandle(() => { const t = new DataTransfer(); t.items.add(new File(['Const,Your Rating,Date Rated,Title,Original Title,URL,Title Type,Year\ntt1,9,2020-01-01,Ronin,Ronin,u,Movie,1998\ntt2,9,2020-01-01,Lost,Lost,u,TV Series,2004\n'], 'ratings.csv')); return t; });
  await page.dispatchEvent('h1', 'dragenter', { dataTransfer: dropped });
  ok(await page.evaluate(() => document.querySelector('.bulk').classList.contains('dropping')), 'a file held over the page shows where it goes');
  await page.dispatchEvent('h1', 'drop', { dataTransfer: dropped });
  ok(await says(page, 'Found 1 film from IMDb') && await says(page, '1 series, episode or game left out'), 'and can be dropped anywhere on it', await box(page));

  // ---- What people call a film
  await go(page, '#/search');
  await page.waitForSelector('#results .hit');
  await until(page, async () => { const F = await import('/js/films.js'); return F.allFilmsHere() && !F.typosReady(); });
  for (const [q, want] of [['diehard', 'Die Hard'], ['wolf of wallstreet', 'The Wolf of Wall Street'], ['lotr', 'The Lord of the Rings'], ['tdk', 'The Dark Knight'], ['alien 2', 'Aliens'], ['harry potter 4', 'Harry Potter and the Goblet'],
    ['star wars 6', 'Return of the Jedi'], ['hobbit 2', 'The Hobbit: The Desolation'], ['django', 'Django Unchained'], ['toy story 3', 'Toy Story 3'], ['up', 'Up ('], ['her', 'Her ('], ['heat', 'Heat ('], ['halloween 2018', 'Halloween (2018'], ['avenjers', 'Avengers']]) {
    await page.fill('#q', q);
    const right = await until(page, (w) => document.querySelector('#results .hit')?.getAttribute('aria-label')?.includes(w) && document.querySelector('#results .hit').getAttribute('aria-label'), want);
    ok(right, `"${q}" finds ${want}`, await page.$eval('#results', (e) => e.innerText.slice(0, 80)));
  }

  // ---- A pasted list: only what is unclear is worth asking the AI about
  const list = await page.evaluate(async () => {
    const { api } = await import('/js/api/index.js'), M = await import('/js/matcher.js'), F = await import('/js/films.js');
    const asked = [];
    api.matchTitles = async (lines) => { asked.push(...lines.map((l) => l.text)); return lines.map((l, line) => ({ line, films: l.text === 'the one with the dinosaurs' ? [{ title: 'Jurassic Park', year: 1993 }] : [], series: [] })); };
    const name = (i) => (i.film == null ? '?' : F.film(i.film).title);
    const a = await M.matchTitles('Fight Club\nThe Godfather\nthe one with the dinosaurs\ndiehard\nalien 2\nGet Out (2017)\nironman');
    const b = await M.matchTitles('Pulp Fiction, Goodfellas');
    return { asked, a: a.items.map(name).join(), b: [b.asked, b.usedAi, b.items.map(name).join()].join() };
  });
  ok(list.asked.join() === 'the one with the dinosaurs', 'plain titles don\'t go to the AI', list.asked.join());
  ok(list.a === 'Fight Club,The Godfather,Jurassic Park,Die Hard,Aliens,Get Out,Iron Man', 'and its answer lands on the right line', list.a);
  ok(list.b === 'false,false,Pulp Fiction,Goodfellas', 'without anything unclear it isn\'t asked at all', list.b);

  // ---- What goes together
  const near = await page.evaluate(async () => {
    const F = await import('/js/films.js'), M = await import('/js/model.js');
    await F.loadSimilar();
    const by = (t, y) => F.allFilms().find((f) => f.title === t && (!y || f.year === y)).id;
    const names = (t, y) => F.similar(by(t, y)).map((id) => F.film(id).title);
    const rows = ['Spirited Away', 'My Neighbor Totoro', 'Princess Mononoke', "Howl's Moving Castle"].map((t, i) => ({ film_id: by(t), score: 9.5 - i / 10 }));
    const have = new Set(rows.map((r) => r.film_id)), pool = F.allFilms().slice(0, 4500).filter((f) => !have.has(f.id));
    return { fight: names('Fight Club'), ghibli: M.suited(rows, pool, F.genres(), F.similar).slice(0, 8).map((x) => x[1].title), none: F.similar(-1), odd: F.allFilms().slice(0, 4500).filter((f) => { const s = F.similar(f.id); return !s || s.length !== 12 || new Set(s).size !== 12 || s.includes(f.id) || s.some((id) => F.film(id).missing); }).length };
  });
  ok(near.fight.includes('Seven') && near.fight.includes('Gone Girl'), '"Fight Club" goes with other films by its director', near.fight.join(', '));
  ok(near.ghibli.filter((t) => /Kiki|Castle in the Sky|Porco|Nausica|Ponyo|Heron/.test(t)).length >= 4, 'who loves four of Miyazaki\'s films gets the others', near.ghibli.join(', '));
  ok(near.none === null && !near.odd, 'every well-known film has twelve others', String(near.odd));

  // The film page doesn't wait for that list, and does without it.
  for (const [how, answer] of [['slow', async (r) => { await new Promise((x) => setTimeout(x, 2000)); await r.continue().catch(() => {}); }], ['missing', (r) => r.fulfill({ status: 404, body: '' })]]) {
    const other = await person();
    await other.route('**/similar.json*', answer);
    await other.goto(`${BASE}#/film/${await page.evaluate(async () => (await import('/js/films.js')).allFilms()[0].id)}`);
    await other.waitForSelector('#sheet .film');
    const at = Date.now();
    await other.waitForSelector('#sheet .about .plot:not(.skel)');
    ok(Date.now() - at < 1200, `list ${how}: the description is there at once`, `${Date.now() - at} ms`);
    ok(await until(other, () => document.querySelectorAll('#sheet .more-like .hit').length >= 10), `list ${how}: "More like this" comes too`);
    await other.context().close();
  }

  // ---- New Year's Day in America
  const maya = await person({ member: true, at: '2027-01-01T20:30:00-08:00', timezoneId: 'America/Los_Angeles' });
  await maya.goto(BASE + '#/feed');
  await maya.waitForSelector('#view h1');
  const goal = () => maya.evaluate(() => /(\d+) of \d+\s*2027 goal/.exec(document.querySelector('#view').innerText)?.[1]);
  ok(await until(maya, () => /0 of \d+\s*2027 goal/.test(document.querySelector('#view').innerText)), 'a new year starts at nothing', await goal());
  await maya.evaluate(async () => { const s = await import('/js/state.js'); const id = 300; s.commitRanking({ filmId: id, bucket: 'loved', list: s.S.lists.loved, index: 0 }); s.updateDetails(id, { watched_on: '2027-01-01' }); });
  await go(maya, '#/lists');
  ok(await until(maya, () => [...document.querySelectorAll('[data-ctl=year] option')].some((o) => o.textContent === 'Watched in 2027')), 'a film watched that day is one of 2027');
  await go(maya, '#/feed');
  ok(await until(maya, () => /1 of \d+\s*2027 goal/.test(document.querySelector('#view').innerText)), 'and counts for its goal', await goal());

  ok(!errors.length, 'no errors', errors.join(' | '));
  await browser.close();
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.message.split('\n').slice(0, 4).join(' ')); process.exit(1); });
