#!/usr/bin/env python3
"""Builds Movi's static list pages (docs/lists/*.html) from the app's own film data.

    python3 tools/build_lists.py                    # order by prominence in Movi's film database
    python3 tools/build_lists.py --stats top.json   # also use Movi members' real average scores

The pages are plain HTML, so search engines can read them without running the app. Every film
links into the app (`#/film/<id>`) to be ranked.

How a list is ordered, honestly:
- Without --stats: by each film's prominence score in docs/data/index.json (built from how much
  Wikipedia coverage a film has, plus a bonus for widely acclaimed classics). It is not a rating.
- With --stats: a JSON array of {"filmId", "avg", "n"} (the `movi_stats/top` document's `films`
  array, exported by someone signed in). Films with at least MIN_RANKINGS rankings come first,
  ordered by members' average score, and the page shows that average and count. Nothing is invented:
  films without enough rankings show no score.

Re-run after the film data changes; the output is deterministic.
"""
import argparse
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
OUT = DOCS / "lists"
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from set_site_url import SITE_URL as SITE  # one place for the public address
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
# Films tagged with these never appear on a list page (all-ages site).
EXCLUDE = {"Horror", "Slasher"}
TMDB = {"s": "w185", "m": "w342"}

e = html.escape


def load():
    idx = json.loads((DOCS / "data" / "index.json").read_text())
    core = idx.get("corePosters", len(idx["films"]))
    rest = json.loads((DOCS / "data" / "posters.json").read_text())
    films = []
    for i, row in enumerate(idx["films"]):
        title, year, g, poster, pop = row[:5]
        if not poster and i >= core and i - core < len(rest):
            poster = rest[i - core]
        films.append({"id": i, "title": title, "year": year, "genres": [idx["genres"][x] for x in g], "poster": poster, "pop": pop})
    return idx, films


def poster_url(base, p, size="m"):
    if not p:
        return ""
    if p.startswith("~"):
        return f"https://image.tmdb.org/t/p/{TMDB[size]}{p[1:]}"
    return p if p.startswith("http") else base + p


_shards = {}


def details(fid, shard):
    n = fid // shard
    if n not in _shards:
        f = DOCS / "data" / "details" / f"{n}.json"
        _shards[n] = json.loads(f.read_text()) if f.exists() else []
    rows = _shards[n]
    row = rows[fid % shard] if fid % shard < len(rows) else None
    cast, plot, href = (row + [[], "", ""])[:3] if row else ([], "", "")
    return cast or [], plot or "", href or ""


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

    def ordered(pool):
        pool = [f for f in pool if f["poster"] and not EXCLUDE & set(f["genres"])]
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
            top = ordered([f for f in pool if g in f["genres"]])
            if len(top) >= MIN_FILMS:
                lists.append({"slug": f"{slug}-{y}", "title": f"Top {plural} of {y}", "short": plural.capitalize(), "year": y, "genre": g, "films": top})
    for g, (plural, slug) in GENRES.items():
        top = ordered([f for f in films if g in f["genres"]])
        if len(top) >= MIN_FILMS:
            lists.append({"slug": f"{slug}-all-time", "title": f"Top {plural} of all time", "short": plural.capitalize(), "year": None, "genre": g, "films": top})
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
  <link rel="icon" href="../icon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://image.tmdb.org">
  <link rel="preload" href="../fonts/poppins-400-latin.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="../fonts/fonts.css">
  <link rel="stylesheet" href="lists.css">
  <script src="../analytics.js" defer></script>
  <script src="lists.js" defer></script>
</head>
<body>
  <a class="skip" href="#main">Skip to content</a>
  <header class="lh">
    <a class="logo" href="../">movi</a>
    <nav aria-label="Site"><a href="./">All lists</a><a class="btn primary" href="../#/welcome">Start ranking</a></nav>
  </header>
"""

FOOT = """  <footer class="lf">
    <nav aria-label="Footer"><a href="../">Movi</a><a href="./">Movie lists</a><a href="../about.html">About</a><a href="../contact.html">Contact</a><a href="../privacy.html">Privacy</a><a href="../terms.html">Terms</a></nav>
    <p>Film descriptions are from Wikipedia (<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noopener">CC BY-SA 4.0</a>). Posters are from TMDB and Wikimedia. Movi is not endorsed or certified by TMDB.</p>
  </footer>
</body>
</html>
"""

AD = '    <aside class="ad-slot" aria-label="Advertisement"><span>Advertisement</span></aside>\n'


def how_text(lst, stats):
    rated = sum(1 for f in lst["films"] if stats.get(f["id"], {}).get("n", 0) >= MIN_RANKINGS)
    if rated:
        return (f"Films that at least {MIN_RANKINGS} Movi members have ranked come first, ordered by their average Movi score. "
                "The rest follow in order of how prominent they are in Movi's film database. Rank them yourself and your picks count.")
    return ("Movi members haven't ranked enough of these yet to order them by score, so this list follows how prominent each film is "
            "in Movi's film database (how widely it's covered). It's not a rating. Rank the ones you've seen and the list gets better.")


def film_item(f, n, base, shard, stats, eager):
    _, plot, href = details(f["id"], shard)
    s = stats.get(f["id"])
    score = f'<p class="score"><b>{s["avg"]:.1f}</b> Movi average from {s["n"]} rankings</p>' if s and s["n"] >= MIN_RANKINGS else ""
    alt = f'Poster for {f["title"]} ({f["year"]})'
    load = 'fetchpriority="high"' if n == 1 else ('loading="eager"' if eager else 'loading="lazy"')
    wiki = f' <a class="src" href="https://en.wikipedia.org/wiki/{e(href)}" rel="noopener">Wikipedia</a>' if href else ""
    return f"""      <li class="film">
        <img class="pst" src="{e(poster_url(base, f['poster']))}" alt="{e(alt)}" width="342" height="513" {load} decoding="async">
        <div class="fb">
          <h2><a href="../#/film/{f['id']}">{e(f['title'])}</a> <span class="y">{f['year']}</span></h2>
          <p class="g">{e(' · '.join(f['genres'][:4]))}</p>
          {score}
          <p class="plot">{e(short_plot(plot)) if plot else ''}{wiki}</p>
          <a class="rank" href="../#/film/{f['id']}" aria-label="Rank it on Movi: {e(f['title'])}">Rank it on Movi <span aria-hidden="true">→</span></a>
        </div>
      </li>
"""


def page(lst, lists, base, shard, stats):
    films = lst["films"]
    what = lst["genre"].lower() if lst["genre"] else ""
    span = f"released in {lst['year']}" if lst["year"] else "from every decade"
    lead = f"{len(films)} {what + ' ' if what else ''}films {span}, each one ready to rank on Movi."
    desc = f"{lst['title']}: {', '.join(f['title'] for f in films[:4])} and more. Pick which you liked more and Movi builds your own 0–10 scores."
    related = [l for l in lists if l is not lst and ((lst["year"] and l["year"] == lst["year"]) or (lst["genre"] and l["genre"] == lst["genre"]))][:10]
    out = [HEAD.format(title=e(f"{lst['title']} · Movi"), desc=e(desc), canonical=f"{SITE}lists/{lst['slug']}.html")]
    out.append(f"""  <main id="main" class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><a href="./">Lists</a><span aria-hidden="true">/</span><span aria-current="page">{e(lst['title'])}</span></nav>
    <h1>{e(lst['title'])}</h1>
    <p class="lead">{e(lead)}</p>
    <details class="how"><summary>How this list is ordered</summary><p>{e(how_text(lst, stats))}</p></details>
    <ol class="films">
""")
    for n, f in enumerate(films, 1):
        out.append(film_item(f, n, base, shard, stats, n <= 3))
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
        out.append('    <section class="related"><h2>More lists</h2><ul>' + "".join(f'<li><a href="{l["slug"]}.html">{e(l["title"])}</a></li>' for l in related) + "</ul></section>\n")
    out.append(AD)
    out.append("  </main>\n")
    out.append(FOOT)
    return "".join(out)


def index_page(lists, base):
    out = [HEAD.format(title="Movie lists · Movi", desc="Top movies of 2026, 2025 and 2024 by genre, plus all-time lists, each ready to rank on Movi.", canonical=f"{SITE}lists/")]
    out.append("""  <main id="main" class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><span aria-current="page">Lists</span></nav>
    <h1>Movie lists</h1>
    <p class="lead">The biggest films of each year and genre, built from Movi's film database. Open any film to rank it.</p>
""")
    groups = [(str(y), [l for l in lists if l["year"] == y]) for y in YEARS] + [("All time", [l for l in lists if not l["year"]])]
    for gi, (name, ls) in enumerate(groups):
        if not ls:
            continue
        out.append(f'    <section class="group"><h2>{e(name)}</h2><ul class="cards">\n')
        for l in ls:
            imgs = "".join(f'<img src="{e(poster_url(base, f["poster"], "s"))}" alt="" width="185" height="278" loading="lazy" decoding="async">' for f in l["films"][:3])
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
    for old in OUT.glob("*.html"):
        old.unlink()
    for l in lists:
        (OUT / f"{l['slug']}.html").write_text(page(l, lists, idx["posterBase"], idx["shard"], stats))
    (OUT / "index.html").write_text(index_page(lists, idx["posterBase"]))
    urls = [f"{SITE}lists/"] + [f"{SITE}lists/{l['slug']}.html" for l in lists]
    today = date.today().isoformat()
    (OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                     + "".join(f"  <url><loc>{u}</loc><lastmod>{today}</lastmod></url>\n" for u in urls) + "</urlset>\n")
    print(f"{len(lists)} lists written to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
