// What the screens cost: every document read counts towards the database's daily allowance (50,000 at no charge), so this
// counts them, screen by screen, with 60 made-up members. It also checks that answers which are kept for a few minutes
// never show something that isn't so any more, and what the screens say when the database doesn't answer.
//
//   1. in the backend repo: npx firebase emulators:start --only auth,firestore --project demo-apps      (needs Java 21)
//   2. python3 -m http.server 8765     (in docs/)
//   3. cd tests && npm install && node e2e-reads.cjs
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.MOVI_URL || 'http://localhost:8765/';
const PROJECT = 'demo-apps', DOCS = `projects/${PROJECT}/databases/(default)/documents`;
const T = Date.now().toString(36), HOT = 60 + (Date.now() % 900);     // (a film of this run's own)
const bad = [];
const ok = (yes, what, more = '') => { console.log(`${yes ? 'ok  ' : 'BAD '} ${what} ${more}`); if (!yes) bad.push(what); };

// The site's own code, with a counter around the calls that read.
const LINE = 'const F = core.F, db = core.db;';
const source = fs.readFileSync(path.join(__dirname, '../docs/js/api/firebase.js'), 'utf8');
if (!source.includes(LINE)) { console.error(`docs/js/api/firebase.js no longer has "${LINE}": the counter needs it`); process.exit(2); }
const counted = source.replace(LINE, `const F0 = core.F, db = core.db; window.__reads = {};
  const add = (what, n) => { __reads[what] = (__reads[what] || 0) + n; };
  const name = (r) => (r.path?.split?.("/") || r._query?.path?.segments || ["other"])[0].replace("movi_", "");
  const F = { ...F0,
    getDoc: (r) => { add(name(r), 1); return F0.getDoc(r); },
    getDocs: async (q) => { const s = await F0.getDocs(q); add(name(q), Math.max(1, s.size)); return s; },
    getCountFromServer: (q) => { add("counts", 1); return F0.getCountFromServer(q); } };`);

const value = (v) => (v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : v instanceof Date ? { timestampValue: v.toISOString() }
  : Array.isArray(v) ? { arrayValue: { values: v.map(value) } } : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, value(x)])) } } : { stringValue: v });
const written = [];
async function write(docs, away = false) {
  if (!away) written.push(...docs);
  for (let i = 0; i < docs.length; i += 400) {
    const r = await fetch(`http://127.0.0.1:8080/v1/${DOCS}:commit`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes: docs.slice(i, i + 400).map(([name, d]) => (away ? { delete: `${DOCS}/${name}` } : { update: { name: `${DOCS}/${name}`, fields: value(d).mapValue.fields } })) }) });
    if (!r.ok) throw new Error(await r.text());
  }
}
const who = (i) => `m${i}_${T}`, user = (i) => `m${i}.${T}`;

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: !!proxy });
  await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'application/javascript', body: 'window.MOVI_CONFIG={firebase:null,appCheckSiteKey:null};' }));
  await ctx.route('**/js/api/firebase.js', (r) => r.fulfill({ contentType: 'application/javascript', body: counted }));
  await ctx.route(/image\.tmdb\.org|wikimedia\.org|wikipedia\.org|googletagmanager/, (r) => r.abort());
  const page = await ctx.newPage();
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}?emulator`);
  await page.waitForSelector('.welcome:not(.boot)', { timeout: 60000 });
  const me = await page.evaluate(async (mail) => { await window.__emuSignIn(mail, 'Reader'); return (await import('./js/api/index.js')).api.uid; }, `reader.${T}@test.dev`);

  // Everyone ranked the same popular film. I follow members 1 to 12; members 5 to 34 follow me. Member 40 has no one's follow.
  const now = Date.now(), docs = [];
  const member = (id, name, i, films, notes) => {
    const third = Math.ceil(films.length / 3), profile = { username: name, displayName: id === me ? 'Reader' : `Member ${i}`, nameLower: id === me ? 'reader' : `member ${i}` };
    docs.push([`accounts/${id}`, { username: name, displayName: profile.displayName }], [`usernames/${name}`, { uid: id }],
      [`movi_profiles/${id}`, { ...profile, bio: '', avatarHue: i, yearlyGoal: 52, rankedCount: films.length, createdAt: new Date(now) }],
      [`movi_lists/${id}`, { loved: films.slice(0, third), fine: films.slice(third, 2 * third), disliked: films.slice(2 * third), at: Object.fromEntries(films.map((f) => [f, now - i * 1000])), updatedAt: new Date(now) }],
      [`movi_watchlists/${id}`, { items: { [String(2000 + i)]: { at: now, from: null } }, updatedAt: new Date(now) }],
      ...films.slice(0, notes).map((filmId) => [`movi_entries/${id}_${filmId}`, { uid: id, filmId, note: `Note ${i}`, watchedOn: null, watchedWhere: '', watchedWith: '', rewatch: false, updatedAt: new Date(now) }]));
  };
  const films = (i, n) => Array.from({ length: n }, (_, k) => 1000 + ((i * 7 + k * 3) % 900));
  member(me, `reader.${T}`, 0, films(0, 24), 10);
  for (let i = 1; i <= 60; i++) member(who(i), user(i), i, [HOT, ...films(i, 200 + i)], 5);       // (more films than leftovers from other tests have)
  const follow = (a, b) => docs.push([`movi_follows/${a}_${b}`, { follower: a, followee: b, createdAt: new Date(now) }]);
  for (let i = 1; i <= 12; i++) follow(me, who(i));
  for (let i = 5; i <= 34; i++) follow(who(i), me);
  for (let k = 0; k < 30; k++) docs.push([`movi_activities/a${k}_${T}`, { uid: who(1 + (k % 12)), kind: 'ranked', filmId: 1000 + k, bucket: 'loved', score: 9, note: '', createdAt: new Date(now - k * 60000), likeCount: k % 5 ? 0 : 2, commentCount: 0 }]);
  await write(docs);

  const settle = async () => { for (let last = -1, n; ; last = n) { n = await page.evaluate(() => Object.values(window.__reads || {}).reduce((a, b) => a + b, 0)); if (n === last) return; await page.waitForTimeout(400); } };
  /** Does something, and looks at what that read. */
  const costs = async (what, most, act, shown) => {
    await page.evaluate(() => { for (const k in window.__reads || {}) delete window.__reads[k]; });
    await act();
    await page.waitForSelector(shown);
    await page.waitForTimeout(150);
    await settle();
    const by = await page.evaluate(() => ({ ...window.__reads })), n = Object.values(by).reduce((a, b) => a + b, 0);
    ok(n <= most, `${what}: ${most} reads at most`, `(${n}: ${Object.entries(by).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'})`);
    return by;
  };
  const to = (hash) => () => page.evaluate((h) => { location.hash = h; }, hash);
  const closeFilm = async () => { await page.keyboard.press('Escape'); await page.waitForSelector('#sheet[hidden]', { state: 'attached' }); };
  const people = (title) => page.$$eval('#sheet .film-more', (all, t) => all.filter((x) => x.querySelector('h2').textContent === t).flatMap((x) => [...x.querySelectorAll('.who')].map((w) => w.textContent.replace(/\s+/g, ' ').trim())), title);
  const number = (word) => page.$$eval('.pstats > *', (all, w) => all.map((x) => x.textContent.trim()).find((t) => t.endsWith(w))?.split(' ')[0], word);

  // ---- a visit
  // 5 of my own (profile, lists, watchlist, To rank, unread count), 10 notes, 12 follows, 15 posts, 3 likes, 12 names, 18 for "People to follow".
  const start = await costs('opening Movi', 80, () => page.goto(`${BASE}?x=1#/feed`).then(() => page.waitForSelector('.post')), '#suggest .urow');
  ok(start.profiles <= 32, 'the profiles of 30 followers are not among them', `(${start.profiles})`);
  await costs('Discover, with what 12 friends ranked', 14, to('#/discover'), '#friends-trending .card');
  await costs('back to the feed', 16, to('#/feed'), '.post');

  // ---- a film that all 60 ranked
  await costs('a film that everyone ranked', 100, to(`#/film/${HOT}`), '#sheet .whos');
  let friends = await people('Friends who ranked it'), others = await people('Others on Movi');
  ok(friends.length === 12 && friends.every((t) => /Member ([1-9]|1[0-2])“Note/.test(t)), 'shows all 12 friends, with their notes', JSON.stringify(friends.slice(0, 2)));
  ok(others.length === 8 && others.every((t) => /“Note/.test(t)) && !others.some((t) => friends.includes(t)), 'and 8 others', `(${others.length})`);
  await closeFilm();
  await costs('the same film again', 0, to(`#/film/${HOT}`), '#sheet .whos');
  await closeFilm();

  // ---- a profile, and its tabs
  await costs('a profile', 14, to(`#/u/${user(40)}`), '.phead');
  ok(await number('followers') === '0' && await number('following') === '0' && await number('ranked') === '241', 'with its numbers');
  for (const tab of ['want', 'taste', 'compare', 'rankings']) await costs(`its tab "${tab}"`, 0, to(`#/u/${user(40)}/${tab}`), `.seg a.on[href$="/${tab}"]`);

  // ---- what is kept may not be out of date after something you did yourself
  await page.click('.phead [data-act=follow]');
  await page.waitForSelector('.phead [data-act=unfollow]');
  await page.waitForFunction(() => /1\s*followers/.test(document.querySelector('.pstats')?.textContent || ''));
  ok(true, 'after following them their profile counts one more follower');
  await to(`#/film/${HOT}`)();
  await page.waitForSelector('#sheet .whos');
  friends = await people('Friends who ranked it');
  ok(friends.length === 12 && (await page.evaluate(async (id) => (await import('./js/state.js')).friendRowsFor(id).length, HOT)) === 13, 'and the film counts them as a friend');
  await closeFilm();
  await page.click('.phead [data-act=unfollow]');
  await page.click('#modal [data-act=dlg-ok], #modal .btn.primary, #modal .btn.danger');
  await page.waitForFunction(() => /0\s*followers/.test(document.querySelector('.pstats')?.textContent || ''));
  ok(true, 'after unfollowing them, one fewer');

  await to(`#/u/reader.${T}`)();
  await page.waitForFunction(() => /30\s*followers/.test(document.querySelector('.pstats')?.textContent || ''));
  ok(await number('following') === '12', 'my own profile: 30 followers, 12 following');
  await page.click('[data-kind=followers]');
  await page.waitForSelector('#modal .urow');
  ok((await page.$$('#modal .urow')).length === 30, 'the list of followers names all 30');
  await page.keyboard.press('Escape');

  await to('#/feed')();
  const post = `[data-post="a5_${T}"]`;
  await page.waitForSelector(`${post} .like:not(.on)`);
  await page.click(`${post} .like`);
  await page.waitForTimeout(800);
  await to('#/discover')(); await page.waitForSelector('.card');
  await to('#/feed')();
  ok(await page.waitForSelector(`${post} .like.on`).catch(() => null), 'a post I liked is still liked when I come back');
  await page.reload();
  ok(await page.waitForSelector(`${post} .like.on`).catch(() => null), 'and after a reload');

  await to('#/leaderboard')(); await page.waitForSelector('.board .me');
  const place = () => page.$eval('.board .me .count-big', (e) => parseInt(e.textContent, 10));
  const was = await place();
  await page.evaluate(async () => { const { S, commitRanking } = await import('./js/state.js'); commitRanking({ filmId: 2500, bucket: 'loved', list: S.lists.loved, index: 0 }); });
  await page.waitForTimeout(1500);
  await to('#/feed')(); await page.waitForSelector('.post');
  await to('#/leaderboard')(); await page.waitForSelector('.board .me');
  ok((await place()) === was + 1, 'a film I ranked counts on the leaderboard at once', `(${was}, then ${await place()})`);

  // ---- the database doesn't answer: no screen may say that there is nothing
  await page.goto(`${BASE}?x=2#/discover`); await page.waitForSelector('.card'); await settle();
  await ctx.route(/(127\.0\.0\.1|localhost):8080/, (r) => r.abort());
  for (const [hash, box] of [['#/feed', '#posts'], [`#/u/${user(41)}`, '#view'], ['#/leaderboard', '#view'], ['#/people', '#view'], ['#/notifications', '#view'], ['#/lists/recs', '#view']]) {
    await to(hash)();
    const said = await page.waitForFunction((b) => { const t = document.querySelector(b)?.innerText.replace(/\s+/g, ' ') || ''; return /can't be (reached|loaded) right now|No one by that name|quiet|No (notifications|recs) yet|Follow people to compete|You're following everyone/.exec(t)?.[0]; }, box, { timeout: 40000 }).then((h) => h.jsonValue(), () => 'nothing');
    ok(/can't be/.test(said), `database down, ${hash.replace(`.${T}`, '')}: says so`, `(${said})`);
  }
  await to(`#/film/${HOT + 1}`)();
  await page.waitForSelector('#sheet .statline', { timeout: 40000 });
  ok(/can't be loaded right now/.test(await page.textContent('#sheet .statline')), 'and a film says that members\' scores can\'t be loaded', await page.textContent('#sheet .statline'));

  ok(!errors.length, 'no script errors', errors.join(' | '));
  await browser.close();
  await write(written, true);       // (other tests look at lists of members)
  console.log(bad.length ? `${bad.length} FAILED` : 'all passed');
  process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
