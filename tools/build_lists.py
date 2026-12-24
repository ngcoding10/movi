#!/usr/bin/env python3
"""Builds Movi's static list pages (docs/lists/*.html) from the app's own film data.

    python3 tools/build_lists.py                    # order by prominence in Movi's film database
    python3 tools/build_lists.py --stats top.json   # also use Movi members' real average scores

The pages are plain HTML, so search engines can read them without running the app. Every film
links into the app (`#/film/<id>`) to be ranked.

The words on the pages are Movi's own:
- tools/list_words.py holds the introduction of every list and the films to start with;
- tools/film_notes.txt holds a line or two about every film. A film without one gets the opening of its Wikipedia
  article, with the credit, and its name is printed so that a note can be written;
- tools/list_edits.py moves films whose genre is wrong in the film data.

How a list is ordered, honestly:
- Without --stats: by each film's prominence score in docs/data/index.json (built from how much
  Wikipedia coverage a film has, plus a bonus for widely acclaimed classics). It is not a rating.
- Only films with a description are listed, and none with fewer facts than that: a page has to be worth reading.
- With --stats: a JSON array of {"filmId", "avg", "n"} (the `movi_stats/top` document's `films`
  array, exported by someone signed in). Films with at least MIN_RANKINGS rankings come first,
  ordered by members' average score, and the page shows that average and count. Nothing is invented:
  films without enough rankings show no score.

Pictures follow the ads setting in docs/config.js (see tools/site_mode.py): TMDB posters while there are no ads,
free pictures from Wikimedia Commons and posters drawn by Movi with ads.

Re-run after the film data changes; the output is deterministic. A page keeps its date in the sitemap for as long as
its content stays the same.
"""
import argparse
import html
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = DOCS / "lists"
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from set_site_url import SITE_URL as SITE  # one place for the public address
from site_mode import ads_client  # noqa: E402
from list_edits import IN as MOVED_IN, MINUTES, OUT as MOVED_OUT  # noqa: E402
from list_words import WORDS  # noqa: E402
MIN_FILMS = 8        # fewer than this with posters: no page
MAX_FILMS = 25
MIN_RANKINGS = 3     # member scores are shown only from this many rankings
AD_AFTER = 6         # the in-list ad slot sits after this many films

# Genre name in the data -> (plural used in titles, slug). Horror and slasher are left out:
# Movi is for all ages.
GENRES = {
    "Thriller": ("thrillers", "thrillers"),
    "Comedy": ("comedies", "comedies"),
    "Action": ("action movies", "action"),
    "Science Fiction": ("sci-fi movies", "sci-fi"),
    "Animated": ("animated movies", "animated"),
    "Drama": ("dramas", "dramas"),
    "Family": ("family movies", "family"),
    "Adventure": ("adventure movies", "adventure"),
    "Fantasy": ("fantasy movies", "fantasy"),
    "Crime": ("crime movies", "crime"),
    "Mystery": ("mysteries", "mysteries"),
    "Romance": ("romance movies", "romance"),
    "Superhero": ("superhero movies", "superhero"),
    "Documentary": ("documentaries", "documentaries"),
    "Musical": ("musicals", "musicals"),
}
YEARS = [2026, 2025, 2024]
DECADES = [2010, 2000, 1990, 1980, 1970, 1960, 1950, 1940, 1930, 1920]
# Country in the data -> adjective. Only films made in that country alone count: "Top French movies" with a
# Hollywood co-production at number one would be a poor list.
COUNTRIES = {"France": "French", "Japan": "Japanese", "South Korea": "South Korean", "Italy": "Italian", "India": "Indian", "Germany": "German",
             "Spain": "Spanish", "Mexico": "Mexican", "Sweden": "Swedish", "Denmark": "Danish", "Brazil": "Brazilian", "Australia": "Australian", "Soviet Union": "Soviet", "United Kingdom": "British"}
# Films tagged with these never appear on a list page (all-ages site), nor films Wikidata calls pornographic or erotic
# (they have no prominence at all in the data).
EXCLUDE = {"Horror", "Slasher"}
MIN_PLOT = 90        # letters of description a film needs to be listed
ADS = bool(ads_client())
TMDB = {"s": "w185", "m": "w342"}
COMMONS = "https://upload.wikimedia.org/wikipedia/commons/"

NOTES = {}
for line in (ROOT / "tools" / "film_notes.txt").read_text(encoding="utf-8").splitlines():
    if line and not line.startswith("#"):
        name, _, note = line.partition(" | ")
        NOTES[name] = note
unwritten = set()

e = html.escape


def load():
    data = lambda *p: json.loads((DOCS / "data").joinpath(*p).read_text(encoding="utf-8"))
    idx = data("index.json")
    art = data("art.json")
    posters = [] if ADS else json.loads((ROOT / "tools" / "posters.json").read_text(encoding="utf-8"))
    films = []
    for n in range(0, len(idx["films"]), idx["shard"]):
        for k, d in enumerate(data("details", f"{n // idx['shard']}.json")):
            i = n + k
            title, year, g, pop = idx["films"][i][:4]
            cast, plot, href, directors, countries, minutes, credit = (d + [None] * 7)[:7]
            films.append({"id": i, "title": title, "year": year, "genres": [idx["genres"][x] for x in g], "pop": pop, "poster": posters[i] if i < len(posters) else "",
                          "art": art.get(str(i), ""), "cast": cast or [], "plot": plot or "", "href": href or "", "directors": directors or [],
                          "countries": countries or [], "minutes": MINUTES.get((title, year), minutes or 0), "credit": credit})
    return idx, films


def commons_url(art, size):
    """The same as commonsUrl in docs/js/films.js."""
    folder, name = art[2:4], quote(art[5:], safe="~()*!'")
    width = {"2": {"s": 250, "m": 330}, "3": {"s": 250, "m": 330}}.get(art[1], {}).get(size)
    return f"{COMMONS}thumb/{folder[0]}/{folder}/{name}/{width}px-{name}" if width else f"{COMMONS}{folder[0]}/{folder}/{name}"


def picture(f, size="m"):
    """(address, is it a poster) of the film's artwork; ("", False) for a poster drawn by Movi."""
    p = f["poster"]
    if p:
        return f"https://image.tmdb.org/t/p/{TMDB[size]}{p}", True
    return (commons_url(f["art"], size), f["art"][0] == "p") if f["art"] else ("", False)


def poster_html(f, size, load, alt=True):
    """The film's poster. lists.js draws Movi's own poster where there is no artwork (or it can't be had), from the data-* here."""
    url, poster = picture(f, size)
    facts = f'data-id="{f["id"]}" data-title="{e(f["title"])}" data-year="{f["year"]}" data-genres="{e("|".join(f["genres"]))}"'
    w, h = (342, 513) if size == "m" else (185, 278)
    if url and poster:
        return f'<img class="pst" src="{e(url)}" alt="{e(("Poster for " if f["poster"] else "Artwork for ") + f["title"]) if alt else ""}" width="{w}" height="{h}" {load} decoding="async" referrerpolicy="no-referrer" {facts}>'
    return f'<span class="pst drawn" {facts}{f" data-picture={chr(34)}{e(url)}{chr(34)}" if url else ""}>{e(f["title"]) if alt else ""}</span>'


def short_plot(text, limit=240):
    text = re.sub(r"\s+", " ", re.sub(r"\[\d+\]", "", text)).strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    # The last full stop that ends a sentence (not an initial like "Michael B.").
    ends = [m.start() for m in re.finditer(r"(?<![A-Z])(?<!\b[A-Z][a-z])\. ", cut)]
    end = ends[-1] if ends else -1
    return cut[: end + 1] if end > 80 else cut.rsplit(" ", 1)[0] + "…"


def build_lists(films, stats):
    lists = []

    def ordered(pool, slug="", year=None):
        named = lambda f, names: f["title"] in names or (f["title"], f["year"]) in names
        out, more = MOVED_OUT.get(slug, ()), MOVED_IN.get(slug, ())
        pool = [f for f in pool if not named(f, out)]
        if more:
            have = {f["id"] for f in pool}
            pool += [f for f in films if f["year"] == year and named(f, more) and f["id"] not in have]
        pool = [f for f in pool if len(f["plot"]) >= MIN_PLOT and f["pop"] > 0 and not EXCLUDE & set(f["genres"])]
        def key(f):
            s = stats.get(f["id"])
            rated = s and s["n"] >= MIN_RANKINGS
            return (0 if rated else 1, -(s["avg"] if rated else 0), -f["pop"], f["id"])
        return sorted(pool, key=key)[:MAX_FILMS]

    for y in YEARS:
        pool = [f for f in films if f["year"] == y]
        top = ordered(pool)
        if len(top) >= MIN_FILMS:
            lists.append({"slug": f"movies-{y}", "title": f"Top movies of {y}", "short": f"All of {y}", "year": y, "genre": None, "films": top})
        for g, (plural, slug) in GENRES.items():
            top = ordered([f for f in pool if g in f["genres"]], f"{slug}-{y}", y)
            if len(top) >= MIN_FILMS:
                lists.append({"slug": f"{slug}-{y}", "title": f"Top {plural} of {y}", "short": plural.capitalize(), "year": y, "genre": g, "films": top})
    for g, (plural, slug) in GENRES.items():
        top = ordered([f for f in films if g in f["genres"]], f"{slug}-all-time")
        if len(top) >= MIN_FILMS:
            lists.append({"slug": f"{slug}-all-time", "title": f"Top {plural} of all time", "short": plural.capitalize(), "year": None, "genre": g, "films": top})
    for d in DECADES:
        top = ordered([f for f in films if d <= f["year"] < d + 10])
        if len(top) >= MAX_FILMS:
            lists.append({"slug": f"movies-{d}s", "title": f"Top movies of the {d}s", "short": f"The {d}s", "year": None, "genre": None, "decade": d, "films": top})
    for c, adjective in COUNTRIES.items():
        top = ordered([f for f in films if f["countries"] == [c]], f"{adjective.lower().replace(' ', '-')}-movies")
        if len(top) >= MAX_FILMS:
            lists.append({"slug": f"{adjective.lower().replace(' ', '-')}-movies", "title": f"Top {adjective} movies", "short": adjective, "year": None, "genre": None, "country": c, "films": top})
    return lists


HEAD = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="object-src 'none'; base-uri 'self'; form-action 'self'">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{title}</title>
  <meta name="description" content="{desc}">
  <link rel="canonical" href="{canonical}">
  <meta name="theme-color" content="#121214">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Movi">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{desc}">
  <meta property="og:url" content="{canonical}">
  <meta property="og:image" content="{site}og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../icon.svg" type="image/svg+xml">
  <link rel="preconnect" href="{host}">
  <link rel="preload" href="../fonts/poppins-400-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../fonts/fonts.css">
  <link rel="stylesheet" href="{here}lists.css">
  <link rel="stylesheet" href="../title-poster.css">
  <script src="../config.js" defer></script>
  <script src="../analytics.js" defer></script>
  <script src="{here}lists.js" type="module"></script>
{data}</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="lh">
    <a class="logo" href="../">movi</a>
    <nav aria-label="Site">{nav}</nav>
    <a class="btn primary" href="../#/welcome">Start ranking</a>
  </header>
"""

FOOT = """  <footer class="lf">
    <nav aria-label="Footer"><a href="../">Movi</a><a href="../lists/">Movie lists</a><a href="../guides/">Guides</a><a href="../about.html">About</a><a href="../contact.html">Contact</a><a href="../privacy.html">Privacy</a><a href="../terms.html">Terms</a></nav>
    <p>The introductions, notes and guides are written for Movi. Film facts are from Wikidata, with some genres and casts from Wikipedia (<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noopener">CC BY-SA 4.0</a>). {pictures}</p>
  </footer>
</body>
</html>
"""

AD = '    <aside class="ad-slot" aria-label="Advertisement"><span>Advertisement</span></aside>\n'


MENU = [("Movie lists", "../lists/"), ("Guides", "../guides/"), ("About", "../about.html"), ("Contact", "../contact.html")]


def head(title, desc, canonical, data, section="Movie lists"):
    # "<" can't close the script early, whatever a film is called
    ld = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    nav = "".join(f'<a href="{href}"{" class=" + chr(34) + "on" + chr(34) if name == section else ""}>{name}</a>' for name, href in MENU)
    return HEAD.format(nav=nav, here="" if section == "Movie lists" else "../lists/", title=e(title), desc=e(desc), canonical=canonical, site=SITE, host="https://upload.wikimedia.org" if ADS else "https://image.tmdb.org",
                       data=f'  <script type="application/ld+json">{ld}</script>\n')


def crumbs(*steps):
    return {"@type": "BreadcrumbList", "itemListElement": [{"@type": "ListItem", "position": n, "name": name, "item": url} for n, (name, url) in enumerate(steps, 1)]}


FOOT = FOOT.replace("{pictures}", "Pictures are free files from Wikimedia Commons, credited next to them. All other posters are drawn by Movi and are not the films' official posters." if ADS
                    else "Posters are from TMDB, free files from Wikimedia Commons (credited next to them) or drawn by Movi. This product uses the TMDB API but is not endorsed or certified by TMDB.")


MOVED = " Genres come from the film data too, and films that plainly didn't belong on a list were moved by hand."


def how_text(lst, stats):
    rated = sum(1 for f in lst["films"] if stats.get(f["id"], {}).get("n", 0) >= MIN_RANKINGS)
    if rated:
        return (f"Films that at least {MIN_RANKINGS} Movi members have ranked come first, ordered by their average Movi score. "
                "The rest follow in order of how prominent they are in Movi's film database. Rank them yourself and your picks count." + MOVED)
    return ("Movi members haven't ranked enough of these yet to order them by score, so this list follows how prominent each film is "
            "in Movi's film database (how widely it's covered). It's not a rating. Rank the ones you've seen and the list gets better." + MOVED)


def runtime(m):
    return f"{m} min" if m < 60 else f"{m // 60} h {m % 60} min" if m % 60 else f"{m // 60} h"


def long_runtime(m):
    h, rest = divmod(round(m), 60)
    return f"{h} hours {rest} minutes" if h and rest else f"{h} hours" if h else f"{rest} minutes"


def glance(lst):
    """A few facts about the list as a whole, worked out from the film data."""
    films = lst["films"]
    link = lambda f: f'<a href="#f{f["id"]}">{e(f["title"])}</a>'
    timed = [f for f in films if f["minutes"]]
    facts = []
    if len(timed) >= len(films) * .8:
        short, long = min(timed, key=lambda f: f["minutes"]), max(timed, key=lambda f: f["minutes"])
        facts += [("Shortest", f"{link(short)}, {runtime(short['minutes'])}"), ("Longest", f"{link(long)}, {runtime(long['minutes'])}")]
        total = sum(f["minutes"] for f in timed)
        facts.append(("To watch them all", f"about {round(total / 60)} hours" + (f" (running time unknown for {len(films) - len(timed)})" if len(timed) < len(films) else "")))
    if not lst["year"]:
        old, new = min(films, key=lambda f: f["year"]), max(films, key=lambda f: f["year"])
        facts += [("Oldest", f"{link(old)}, {old['year']}"), ("Newest", f"{link(new)}, {new['year']}")]
    by = {}
    for f in films:
        for d in f["directors"]:
            by.setdefault(d, []).append(f)
    twice = sorted(((d, fs) for d, fs in by.items() if len(fs) > 1), key=lambda x: (-len(x[1]), x[0]))[:4]
    if twice:
        facts.append(("Directors here more than once", ", ".join(f"{e(d)} ({len(fs)})" for d, fs in twice)))
    if not lst.get("country"):
        abroad = sum(1 for f in films if f["countries"] and "United States" not in f["countries"])
        if abroad:
            facts.append(("Made outside the United States", f"{abroad} of {len(films)}"))
    return "".join(f"<div><dt>{k}</dt><dd>{v}</dd></div>" for k, v in facts)


def words(lst):
    """The introduction and "Where to start" of a list. Stops the build when they are missing or name a film that isn't here."""
    if lst["slug"] not in WORDS:
        sys.exit(f"tools/list_words.py has no introduction for {lst['slug']}")
    paras, picks = WORDS[lst["slug"]]
    here = {f["title"]: f for f in lst["films"]}
    gone = [t for t, _ in picks if t not in here]
    if gone:
        sys.exit(f"tools/list_words.py: {', '.join(gone)} is not on {lst['slug']} any more")
    text = "".join(f"<p>{e(x)}</p>" for x in paras)
    start = "".join(f'<li><a href="#f{here[t]["id"]}">{e(t)}</a> <span>{e(why)}</span></li>' for t, why in picks)
    return f"""    <div class="intro">{text}</div>
    <div class="twin">
      <section><h2>Where to start</h2><ul class="start">{start}</ul></section>
      <section><h2>At a glance</h2><dl class="facts">{glance(lst)}</dl></section>
    </div>
"""


def film_item(f, n, stats, eager):
    s = stats.get(f["id"])
    score = f'<p class="score"><b>{s["avg"]:.1f}</b> Movi average from {s["n"]} rankings</p>' if s and s["n"] >= MIN_RANKINGS else ""
    load = 'fetchpriority="high"' if n == 1 else ('loading="eager"' if eager else 'loading="lazy"')
    note = NOTES.get(f"{f['title']} ({f['year']})")
    if not note:
        unwritten.add(f"{f['title']} ({f['year']})")
    text = e(note or short_plot(f["plot"]) + " (Text from Wikipedia, CC BY-SA 4.0.)")
    wiki = f' <a class="src" href="https://en.wikipedia.org/wiki/{e(quote(f["href"], safe="_(),!:"))}" rel="noopener">Wikipedia</a>' if f["href"] else ""
    facts = [*f["genres"][:3], *f["countries"][:2], *([runtime(f["minutes"])] if f["minutes"] else [])]
    people = "".join(f"<p class=\"who\"><b>{label}</b> {e(', '.join(names))}</p>" for label, names in
                     (("Directors" if len(f["directors"]) > 1 else "Director", f["directors"]), ("With", f["cast"][:4])) if names)
    credit = ""
    if f["art"] and "/commons/" in picture(f)[0] and f["credit"]:
        page_url = "https://commons.wikimedia.org/wiki/File:" + quote(f["art"][5:], safe="_(),!")
        credit = f'<p class="pic">Picture: <a href="{e(page_url)}" rel="noopener">{e(", ".join(x for x in (f["credit"][1], f["credit"][0]) if x))}</a></p>'
    return f"""      <li class="film" id="f{f['id']}">
        {poster_html(f, "m", load)}
        <div class="fb">
          <h2><a href="../#/film/{f['id']}">{e(f['title'])}</a> <span class="y">{f['year']}</span></h2>
          <p class="g">{e(' · '.join(facts))}</p>
          {score}
          <p class="plot">{text}{wiki}</p>
          {people}{credit}
          <a class="rank" href="../#/film/{f['id']}" aria-label="Rank it on Movi: {e(f['title'])}">Rank it on Movi <span aria-hidden="true">→</span></a>
        </div>
      </li>
"""


def page(lst, lists, stats):
    films = lst["films"]
    what = {"Science Fiction": "science fiction", "Animated": "animated"}.get(lst["genre"], (lst["genre"] or "").lower())
    if lst.get("country"):
        first, last = min(f["year"] for f in films), max(f["year"] for f in films)
        lead = f"{len(films)} films made in {'the ' if lst['country'] in ('Soviet Union', 'United Kingdom') else ''}{lst['country']} alone (no co-productions), from {first} to {last}, each one ready to rank on Movi."
    else:
        span = f"released in {lst['year']}" if lst["year"] else f"released from {lst['decade']} to {lst['decade'] + 9}" if lst.get("decade") else "from every decade"
        lead = f"{len(films)} {what + ' ' if what else ''}films {span}, each one ready to rank on Movi."
    desc = f"{lst['title']}: {', '.join(f['title'] for f in films[:4])} and more. Pick which you liked more and Movi builds your own 0–10 scores."
    related = [l for l in lists if l is not lst and ((lst["year"] and l["year"] == lst["year"]) or (lst["genre"] and l["genre"] == lst["genre"])
                                              or (lst.get("decade") and l.get("decade")) or (lst.get("country") and l.get("country")))][:12]
    url = f"{SITE}lists/{lst['slug']}.html"
    out = [head(f"{lst['title']} · Movi", desc, url, {"@context": "https://schema.org", "@graph": [
        crumbs(("Movi", SITE), ("Movie lists", f"{SITE}lists/"), (lst["title"], url)),
        {"@type": "ItemList", "name": lst["title"], "numberOfItems": len(films), "itemListOrder": "https://schema.org/ItemListOrderAscending", "itemListElement": [
            {"@type": "ListItem", "position": n, "item": {"@type": "Movie", "name": f["title"], "datePublished": str(f["year"]), "genre": f["genres"][:3],
                                                          **({"director": [{"@type": "Person", "name": d} for d in f["directors"]]} if f["directors"] else {}),
                                                          **({"sameAs": "https://en.wikipedia.org/wiki/" + quote(f["href"], safe="_(),!:")} if f["href"] else {})}}
            for n, f in enumerate(films, 1)]}]})]
    out.append(f"""  <main id="main" class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><a href="./">Lists</a><span aria-hidden="true">/</span><span aria-current="page">{e(lst['title'])}</span></nav>
    <h1>{e(lst['title'])}</h1>
    <p class="lead">{e(lead)}</p>
{words(lst)}    <details class="how"><summary>How this list is ordered</summary><p>{e(how_text(lst, stats))} <a href="../guides/how-movi-ranks.html">How Movi turns picks into scores</a></p></details>
    <ol class="films">
""")
    for n, f in enumerate(films, 1):
        out.append(film_item(f, n, stats, n <= 3))
        if n == AD_AFTER and len(films) > AD_AFTER:
            out.append("    </ol>\n" + AD + f'    <ol class="films" start="{n + 1}" style="counter-reset: film {n}">\n')
    out.append("    </ol>\n")
    out.append("""    <section class="cta">
      <h2>Don't score movies. Rank them.</h2>
      <p>On Movi you never pick a number. You pick which of two films you liked more, about five times per film, and Movi works out a 0–10 score for everything you've seen.</p>
      <a class="btn primary" href="../#/welcome">Start ranking free</a>
    </section>
""")
    if related:
        related = sorted(related, key=lambda l: abs((l.get("decade") or 0) - (lst.get("decade") or 0))) if lst.get("decade") else related
        out.append('    <section class="related"><h2>More lists</h2><ul>' + "".join(f'<li><a href="{l["slug"]}.html">{e(l["title"])}</a></li>' for l in related) + "</ul></section>\n")
    out.append(AD)
    out.append("  </main>\n")
    out.append(FOOT)
    return "".join(out)


def index_page(lists):
    out = [head("Movie lists by year, genre, decade and country · Movi", "Top movies of 2026, 2025 and 2024 by genre, plus the best-known films of every decade, genre and a dozen countries, with a short note on each one.", f"{SITE}lists/",
                {"@context": "https://schema.org", "@graph": [crumbs(("Movi", SITE), ("Movie lists", f"{SITE}lists/"))]})]
    out.append("""  <main id="main" class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><span aria-current="page">Lists</span></nav>
    <h1>Movie lists</h1>
    <p class="lead">{n} lists of the best-known films by year, genre, decade and country. Every film has a short note on what it is and who it suits.</p>
    <div class="intro"><p>New here? If you want something recent, start with the year. If you know the mood but not the title, start with a genre under All time. The decade and country lists are the ones to open when you feel you've seen everything.</p><p>The order follows how well known each film is, not how good it is. That part is up to you: open a film, say whether you liked it, and Movi works out <a href="../guides/how-movi-ranks.html">your own scores</a> from there. If a list gives you too many ideas at once, <a href="../guides/movie-for-a-group.html">this guide to choosing with a group</a> helps.</p></div>
""".replace("{n}", str(len(lists))))
    groups = [(str(y), [l for l in lists if l["year"] == y]) for y in YEARS] + [("All time", [l for l in lists if l["genre"] and not l["year"]]), ("By decade", [l for l in lists if l.get("decade")]), ("By country", [l for l in lists if l.get("country")])]
    for gi, (name, ls) in enumerate(groups):
        if not ls:
            continue
        out.append(f'    <section class="group"><h2>{e(name)}</h2><ul class="cards">\n')
        for l in ls:
            imgs = "".join(poster_html(f, "s", 'loading="lazy"', alt=False) for f in l["films"][:3])
            out.append(f'      <li><a class="lcard" href="{l["slug"]}.html"><span class="fan" aria-hidden="true">{imgs}</span><span class="lt">{e(l["short"])}</span><span class="ln">{len(l["films"])} films</span></a></li>\n')
        out.append("    </ul></section>\n")
        if gi == 0:
            out.append(AD)
    out.append("  </main>\n")
    out.append(FOOT)
    return "".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stats", help="JSON array of {filmId, avg, n} with Movi members' average scores")
    args = ap.parse_args()
    stats = {}
    if args.stats:
        raw = json.loads(Path(args.stats).read_text())
        raw = raw.get("films", raw) if isinstance(raw, dict) else raw
        stats = {int(r["filmId"]): {"avg": float(r["avg"]), "n": int(r["n"])} for r in raw}
    idx, films = load()
    lists = build_lists(films, stats)
    OUT.mkdir(exist_ok=True)
    pages = {f"{l['slug']}.html": page(l, lists, stats) for l in lists}
    pages["index.html"] = index_page(lists)
    # An honest date for search engines: the day the page last changed, which is today only if it changes now. Turning
    # posters over to free pictures (or back) is no change to what a page says.
    says = lambda text: re.sub(r"<head>.*?</head>|<footer.*?</footer>|<img class=\"pst.*?>|<span class=\"pst.*?</span>|<p class=\"pic\">.*?</p>", "", text, flags=re.S)
    old_map = (OUT / "sitemap.xml").read_text(encoding="utf-8") if (OUT / "sitemap.xml").exists() else ""
    dates = {u.rsplit("/", 1)[1] or "index.html": d for u, d in re.findall(r"<loc>([^<]*)</loc><lastmod>([^<]*)</lastmod>", old_map)}
    today = date.today().isoformat()
    for old in OUT.glob("*.html"):
        if old.name not in pages:
            old.unlink()
            print("removed", old.name)
    for name, text in pages.items():
        path = OUT / name
        if not path.exists() or says(path.read_text(encoding="utf-8")) != says(text):
            dates[name] = today
        path.write_text(text, encoding="utf-8")
    urls = [(f"{SITE}lists/" + ("" if name == "index.html" else name), dates.get(name, today)) for name in ["index.html", *(f"{l['slug']}.html" for l in lists)]]
    (OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                     + "".join(f"  <url><loc>{u}</loc><lastmod>{d}</lastmod></url>\n" for u, d in urls) + "</urlset>\n", encoding="utf-8")
    print(f"{len(lists)} lists written to {OUT.relative_to(ROOT)}")
    if unwritten:
        print("no note in tools/film_notes.txt yet for: " + ", ".join(sorted(unwritten)))


if __name__ == "__main__":
    main()
