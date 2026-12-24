#!/usr/bin/env python3
"""Builds Movi's guides (docs/guides/*.html) from the texts in tools/guides.

    python3 tools/build_guides.py

A text starts with "name: value" lines (title, desc, card, date, films, lead) and goes on after a line "---" as plain
HTML. `films` are three film ids whose posters stand on the guide's card. A comment like <!-- bars 1920s=70 1930s=77 -->
becomes a bar chart. The page around the text, the menu and the footer are the ones of the list pages
(tools/build_lists.py), and pictures follow the same ads setting. tools/site_mode.py runs this too.
"""
import re
import sys

from build_lists import DOCS, ROOT, SITE, FOOT, crumbs, e, head, load, poster_html

TEXTS = ROOT / "tools" / "guides"
PAGES = DOCS / "guides"
ORDER = ["how-movi-ranks", "stars-or-ranking", "comparing-films", "remember-every-film", "movie-for-a-group", "taste-match", "are-films-getting-longer", "what-433000-films-look-like"]
MONTHS = "January February March April May June July August September October November December".split()


def read(path):
    top, body = path.read_text(encoding="utf-8").split("\n---\n", 1)
    return {"slug": path.stem, "body": body.strip(), **dict(line.split(": ", 1) for line in top.splitlines())}


def bars(m):
    values = [(k, float(v)) for k, v in (x.split("=") for x in m[1].split())]
    most = max(v for _, v in values)
    show = lambda v: f"{v:g}" if all(v == int(v) for _, v in values) else f"{v:.1f}"
    return "\n".join(f'<div><span>{k}</span><i style="width: {v / most * 100:.1f}%"></i><b>{show(v)}</b></div>' for k, v in values)


def day(iso):
    y, m, d = map(int, iso.split("-"))
    return f"{MONTHS[m - 1]} {d}, {y}"


def minutes(text):
    return max(2, round(len(re.sub(r"<[^>]+>", " ", text).split()) / 220))


CTA = """    <section class="cta">
      <h2>Try it on your own films</h2>
      <p>Pick which of two films you liked more, and Movi works out a 0–10 score for everything you've seen.</p>
      <a class="btn primary" href="../#/welcome">Start ranking free</a>
    </section>
"""


def page(g, guides):
    url = f"{SITE}guides/{g['slug']}.html"
    movi = {"@type": "Organization", "name": "Movi", "url": SITE}
    others = "".join(f'<li><a href="{o["slug"]}.html">{e(o["title"])}</a></li>' for o in guides if o is not g)
    return head(f"{g['title']} · Movi", g["desc"], url, {"@context": "https://schema.org", "@graph": [
        crumbs(("Movi", SITE), ("Guides", f"{SITE}guides/"), (g["title"], url)),
        {"@type": "Article", "headline": g["title"], "description": g["desc"], "datePublished": g["date"], "dateModified": g.get("changed", g["date"]),
         "image": f"{SITE}og-image.jpg", "author": movi, "publisher": movi, "mainEntityOfPage": url}]}, "Guides") + f"""  <main id="main" class="wrap guide">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><a href="./">Guides</a><span aria-hidden="true">/</span><span aria-current="page">{e(g['title'])}</span></nav>
    <h1>{e(g['title'])}</h1>
    <p class="lead">{e(g['lead'])}</p>
    <p class="by">Written for Movi · <time datetime="{g.get('changed', g['date'])}">{day(g.get('changed', g['date']))}</time> · {minutes(g['body'])} minute read</p>
    <article class="prose">
{re.sub(r"<!-- bars (.*?) -->", bars, g["body"])}
    </article>
{CTA}    <section class="related"><h2>More guides</h2><ul>{others}</ul></section>
  </main>
""" + FOOT


def index_page(guides, films):
    url = f"{SITE}guides/"
    out = head("Guides to ranking, remembering and choosing films · Movi", "How Movi's scores work, how to remember every film you've seen, how to choose with a group, and what 433,000 films look like when you count them.", url,
               {"@context": "https://schema.org", "@graph": [crumbs(("Movi", SITE), ("Guides", url))]}, "Guides") + """  <main id="main" class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><a href="../">Movi</a><span aria-hidden="true">/</span><span aria-current="page">Guides</span></nav>
    <h1>Guides</h1>
    <p class="lead">Short reads on ranking films, choosing what to watch, and what we found when we counted Movi's own catalogue.</p>
    <ul class="gcards">
"""
    for g in guides:
        imgs = "".join(poster_html(films[int(i)], "s", 'loading="lazy"', alt=False) for i in g["films"].split(","))
        out += f'      <li><a class="lcard" href="{g["slug"]}.html"><span class="fan" aria-hidden="true">{imgs}</span><span class="lt">{e(g["title"])}</span><span class="ls">{e(g["card"])}</span><span class="ln">{minutes(g["body"])} minute read</span></a></li>\n'
    return out + "    </ul>\n  </main>\n" + FOOT


def main():
    guides = [read(TEXTS / f"{slug}.html") for slug in ORDER]
    if left := {p.stem for p in TEXTS.glob("*.html")} ^ set(ORDER):
        sys.exit(f"not in ORDER, or without a text: {left}")
    PAGES.mkdir(exist_ok=True)
    pages = {"index.html": index_page(guides, load()[1]), **{f"{g['slug']}.html": page(g, guides) for g in guides}}
    for old in PAGES.glob("*.html"):
        if old.name not in pages:
            old.unlink()
    for name, text in pages.items():
        (PAGES / name).write_text(text, encoding="utf-8")
    newest = max(g.get("changed", g["date"]) for g in guides)
    urls = [("", newest), *((f"{g['slug']}.html", g.get("changed", g["date"])) for g in guides)]
    (PAGES / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                       + "".join(f"  <url><loc>{SITE}guides/{u}</loc><lastmod>{d}</lastmod></url>\n" for u, d in urls) + "</urlset>\n", encoding="utf-8")
    print(f"{len(guides)} guides written to {PAGES.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
