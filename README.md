# Movi

Beli for movies. Rank every film you've seen by picking which one you liked more. Follow friends, see what they're watching, and find what to watch next.

The app lives in [`docs/`](docs/). It's plain HTML, CSS and JavaScript modules with no build step, plus a database of **about 433,000 films**: every one we could find on Wikidata. It runs in two modes:

- **Demo mode** (the default). Everything is saved in your browser, alongside a small made-up community of sample members so the social features have something to show. No server needed.
- **Live mode.** Real accounts and real friends, backed by Google Firebase. You turn it on by pasting two public values into `docs/config.js`; see [Backend](#backend).

## Features

**Ranking**
- **Gut check, then head-to-heads.** You say whether you loved a film, thought it was fine, or didn't like it, then pick between it and films you've already ranked. Placing a film takes about log₂(n) picks, around 5 for a 30-film list. There's a "Too close to call" button and a Back button.
- **Scores build themselves** from a film's position in your list. Loved films score 6.8–10, fine ones 3.4–6.7, and films you didn't like 0–3.3.
- **Watch details on every film:** date watched, where (Theater, Streaming, Home, TV, Plane), who you watched it with, a rewatch flag and notes.
- **Re-rank or remove** any film. A quick-add search lets you rank from anywhere (the red **+**).
- **To rank:** paste every movie you've watched in rough form ("karate kid, star wars 1, harry potter"). Movi matches each line to a film, offers to add a whole series, and saves them to rank later, one at a time or all in a row. In live mode, Claude handles nicknames and numbering like "star wars 5" → *The Empire Strikes Back*.

**Lists**
- **Been**, your ranked list. Filter by Loved / Fine / Didn't like, genre, decade and year watched. Sort by rank, recently ranked, recently watched, release year or title, or search within the list.
- **To rank**, films you've watched and listed but not ranked yet.
- **Want to watch**, your watchlist.
- **Recs for you**, films friends sent you with a message.
- **Share your top 10, or your year in film,** as a picture for a story or a chat. The link with it opens without an account.

**Play** (no account needed)
- **Daily Five:** five pairs of films a day, the same for everyone, with a theme for each weekday and a streak. Send a friend the link and see where you agree.
- **Movie night:** ten films, swipe yes or no, and send the link on. It carries everyone's votes and shows what you all want to watch.

**Social**
- **Feed** of what the people you follow rank and save, with likes, comments, and one-tap save to your watchlist. Following and Everyone tabs.
- **Follow people.** Follows are immediate; every account is visible to signed-in members.
- **Notifications** for new followers, likes, comments and recommendations.
- **Recommend** a film to friends.
- **Leaderboard** of who has ranked the most films, among friends or across everyone.
- **Find people**, ranked by how many films you have in common, plus an invite link.

**Taste**
- **Rec score:** a predicted score for any film you haven't ranked. It comes from friends' scores, weighted by how closely their taste matches yours.
- **Friends' scores and the Movi-wide average** on every film page.
- **Taste match %** with anyone, and a **Compare** tab showing where you agree, where you clash, and films they loved that you haven't ranked.
- **Taste profile:** a movie personality type, genre and decade breakdowns, where you watch, your top 4, weekly streaks, a yearly goal, and 17 badges.
- **Watch together:** pick friends and Movi suggests films nobody in the group has seen that everyone is likely to enjoy.

**Discover**
- **Quick picks:** popular films with "Seen it / Save / Skip" buttons, the fastest way to build your list.
- **Recommended for you, Trending with friends, Top rated on Movi, Because you loved…**, and rows by genre.
- **Search** every film by title, original title or year, with genre and decade filters, and search people. The 43,000 best-known films answer at once and forgive typos; matches from the rest follow a moment later.

**Account**
- **Continue with Google** makes an account or signs in (live mode); an account that already has a password signs in with the small email link. Demo mode has a form instead. Then onboarding: rank 3 films (or paste a list), then follow people.
- Settings for name, username, bio, avatar color and yearly goal. Change your password, export your data, or delete your Movi data.

## Run it locally

```bash
cd docs
python3 -m http.server 8000
# open http://localhost:8000
```

It opens in demo mode. Create an account and start ranking.

## Backend

Live mode runs on a Firebase project that Movi shares with the owner's other apps. Everything on the server side lives in **[github.com/ngcoding10/backend-combination](https://github.com/ngcoding10/backend-combination)**: the Firestore security rules and indexes, the Cloud Functions (notifications, like and comment counts, hourly film averages, AI title matching, deleting your data), their tests, and the data model (`docs/DATA-MODEL.md`). This repo is only the website and its public config.

To go live, paste two public values from the Firebase console into [`docs/config.js`](docs/config.js):

```js
window.MOVI_CONFIG = {
  firebase: { apiKey: "...", authDomain: "...", projectId: "...", appId: "..." }, // Project settings → Your apps → Web app
  appCheckSiteKey: "...",                                                      // App Check → reCAPTCHA Enterprise site key
};
```

Both are safe to publish: the security rules protect the data, not these values. Leave `firebase` as `null` and the site stays in demo mode. Sign-in methods (Google, email + password), the allowed website addresses and the AI key are set up in the backend repo and the Firebase console, not here.

How live mode behaves:

- **One account across the owner's apps, but joining is a choice.** Sign-in and username are shared. Someone signed in through another app is not a Movi member until they press **Join Movi** on the join screen (which keeps their username); nothing is created before that. "Delete my Movi data" removes only Movi's data, and the sign-in itself only if no other app is in use; otherwise they stay signed in and see the join screen again.
- **Every account is visible to signed-in members.** There are no private accounts or follow requests; guests can browse films but not profiles.
- **Scores are never stored.** A person's whole ranking is one document of film ids, best first; scores come from position (`scoreFor` in `js/model.js`, the same formula the backend uses).
- **Site-wide averages and "Top rated on Movi" are rebuilt hourly**, so they can be up to an hour behind.
- **People search matches the start** of a username or name.
- **AI title matching** for To rank has a daily limit per person; past it, the built-in matching is used.

`docs/js/core.js` is the shared Firebase module, copied unchanged from `web/core.js` in the backend repo. Don't edit it here: change it there and copy it again.

## Publish with GitHub Pages

In the repo, go to **Settings → Pages**. Under Source, pick **Deploy from a branch**, then choose the branch and the **/docs** folder. The site appears at `https://<user>.github.io/<repo>/`. On phones you can add it to the home screen and it opens full-screen like an app, with a back arrow on sub-pages.

Speed: the first visit downloads about 0.8 MB in all (most of it film data, compressed), and repeat visits reuse the browser's copy until the data changes. Everything about lesser-known films comes in small files when it is needed. Link previews (Open Graph), app icons, `robots.txt`, `sitemap.xml` and a `404.html` that redirects into the app are included.

## How the code is organized

```
docs/
  index.html, styles.css
  config.js           the public settings: Firebase (null = demo mode) and AdSense
  data/               film database (see below)
  title-poster.css    the look of the posters Movi draws
  js/app.js           router, header and tab bar, button handling
  js/state.js         the person's own data (a member's, or a visitor's) and the actions that change it
  js/ops.js           every change as a small step, so that two devices never undo each other's work
  js/saves.js         keeps those steps in the browser until the account has them; also the copy the site opens with
  js/model.js         scoring, taste match, rec score, streaks, goals, badges
  js/films.js         film database loading, instant search, pictures
  js/tail.js          search in the lesser-known films
  sw.js               keeps the app's files on the phone: it opens at once on the next visit, and without a connection
  js/offline.js       starts sw.js, and says when a new version of the site is there
  js/title-poster.js  draws a poster for a film without artwork
  js/rank-flow.js     the ranking flow, "rank all" queue and quick-add search
  js/matcher.js       turns typed movie lists into films (local matching; in live mode the AI gets the lines that are unclear)
  js/meant.js         what people call a film: "lotr", "alien 2", "diehard"
  js/bring.js         reads the file somebody exported from Letterboxd or IMDb, in the browser; it isn't sent anywhere
  js/listlink.js      the link that holds a visitor's whole list (#/keep), for when their browser deletes it
  js/play.js          Daily Five, movie night, share cards: what their links look like and what the browser remembers
  js/share.js         sends a link; js/card.js draws a share card; js/play-strip.js leads to all three
  js/mouse.js         arrows on the rows and search keys (computers only); js/swipe-close.js pulls a film page down (phones only)
  js/variety.js       keeps suggestion rows fresh between visits
  js/film-sheet.js    film page, watch details, recommend, share
  js/views/           feed, discover/search, lists, profile, social, account; daily, night and top (fetched when opened)
  js/core.js          shared Firebase module (sign-in, shared username, Firestore, functions); copied unchanged from the backend repo
  js/api/index.js     picks the data layer and documents the contract both follow
  js/api/demo.js      demo data layer (browser storage + sample community)
  js/api/firebase.js  live data layer (same functions, backed by Firebase)
tests/                browser tests (demo mode, and live mode against the Firebase emulators)
tools/                builds the film database, the list pages and the guides; go_live.py for domain, ads and Search Console
```

The views only ever talk to `js/api/`; nothing else knows which backend is in use. Rules, indexes and Cloud Functions are in the [backend repo](https://github.com/ngcoding10/backend-combination).

## Tests

```bash
cd docs && python3 -m http.server 8765        # in one terminal
cd tests && npm install
npm run e2e:demo                              # full demo-mode walkthrough in a browser
npm run e2e:torank                            # To rank: paste a list, review, add a series, rank the queue
npm run e2e:computer                          # on a computer: searches in the address, films in their own tab, titles, keys, rows with a mouse
npm run e2e:bring                             # a list from Letterboxd or IMDb, films by what people call them, suggestions, New Year's Day
npm run e2e:catalogue                         # the big catalogue: search, saved films, pictures with and without ads, hostile data, missing files
npm run e2e:load                              # opening at once on a second visit, without a connection, after a change to the site; long lists; thumbs
npm run e2e:phone                             # the Back button, coming back to where you were, films that can't be loaded
npm run e2e:keep                              # the link that brings a list back: after everything is gone, onto other films, by a member, cut in half
npm run e2e:play                              # Daily Five, movie night and share cards: played by several people who only have each other's links
npm run site                                  # links, sitemaps, structured data, film files, ads on and off again (no browser)
npm run unit                                  # the merging and keeping of saves (no browser)
npm run e2e:live                              # two people using live mode against the Firebase emulators
npm run e2e:saves                             # nothing saved gets lost: two phones, no signal, database down, no account yet
npm run e2e:reads                             # how many documents each screen reads from the database, and what it says when there's no answer
```

`e2e:live`, `e2e:saves` and `e2e:reads` need the emulators from the backend repo running (Auth 9099, Firestore 8080, Functions 5001). It opens the site as `http://localhost:8765/?emulator`, which is what points it at the emulators; that switch only works on localhost. Nothing in these tests touches a real project.

## The words on the list pages and guides

The list pages (`docs/lists`) and guides (`docs/guides`) are built; edit the texts and run `python3 tools/site_mode.py`:

- `tools/list_words.py`: the introduction of every list and the three films to start with
- `tools/film_notes.txt`: a line or two about every film on a list. The build names films that have none yet
- `tools/list_edits.py`: films whose genre is wrong in the film data, and wrong running times
- `tools/guides/*.html`: the guides. Numbers in them were counted in December 2026; count again before changing the date

## The Daily Five and the pages behind links

- `tools/build_daily.py`: the films of the Daily Five, a year of days (`docs/data/daily.json`). Links that friends sent name a day, so building it again changes what an old link shows
- `tools/build_links.py` and `tests/link_pictures.cjs`: `daily.html`, `night.html` and `top.html`, which give a link its title and picture in a chat, and those pictures

## Films that go together

- `tools/build_similar.py`: which films go with each of the 4,500 best-known ones (`docs/data/similar.json`), from director, cast, country, description and genre. "More like this", "Because you loved" and "Recommended for you" use it; for other films they go by genre. Needs numpy. Run it after `build_catalogue.py`

## The film database

About 433,000 films. A film's id is its position in the catalogue, and rankings are saved by that id, so **ids never change and films are only ever added at the end**. `tools/film_ids.txt` keeps the Wikidata item of every id. The first 43,000 (the "core") are in `docs/data/index.json`. The site opens with the 1,000 best known of them and those of the Daily Five (`docs/data/start.json`, 50 KB) and downloads the core once the first screen stands; the others are in small files that are fetched when a search, a list or a link needs them. [`tools/build_catalogue.py`](tools/build_catalogue.py) explains every file.

To add the films that Wikidata has gained since the last time (once or twice a year is plenty):

```bash
python3 tools/fetch_wikidata_films.py /tmp/wd      # about an hour, can be stopped and continued
python3 tools/fetch_commons_credits.py /tmp/wd     # authors and licences of the pictures; slow, run it again to go on
python3 tools/build_catalogue.py /tmp/wd
python3 tools/site_mode.py                         # the pages, the poster files and the lists
python3 tests/site_check.py
```

`tools/film_text.py` takes page code out of titles and descriptions; the build uses it, and `python3 tools/film_text.py` cleans the files that are there.

Where it comes from:

- **[Wikidata](https://www.wikidata.org/)** (CC0): which films exist, titles, years, directors, countries, running times, and genres and cast where the older data had none. Left out: adverts, music videos, newsreels, TV episodes, adult films, and entries that are nothing but a title.
- **Wikipedia** (CC BY-SA 4.0): the first 39,259 films came from the [wikipedia-movie-data](https://github.com/prust/wikipedia-movie-data) collection, with descriptions, cast and genres. For other films the page asks Wikipedia for the opening lines of the article when it is opened.
- **Pictures**: freely licensed files from Wikimedia Commons, each with its author and licence, and posters Movi draws itself. Which file belongs to a film comes from Wikidata, or from `tools/commons_posters.json` where Wikidata names none. Files that Wikipedia itself hosts are "fair use" there, not free, and are never used; `tests/site_check.py` fails if one comes back. While the site has no ads, it also shows posters from TMDB (`tools/posters.json`, kept up with `tools/fetch_tmdb_posters.py`). TMDB allows that only for a non-commercial site, so an AdSense ID in `docs/config.js` switches all of it off; see [`tools/site_mode.py`](tools/site_mode.py). This product uses the TMDB API but is not endorsed or certified by TMDB.
