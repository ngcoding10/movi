#!/usr/bin/env python3
"""Writes the pages behind shared links: docs/daily.html, docs/night.html and docs/top.html.

    python3 tools/build_links.py

A chat app that shows a link reads the page's title, text and picture, and never what stands after the "#". So each kind
of link has a small page with those, which opens the app at the right place (docs/js/play.js describes the links). The
pictures are docs/link-*.jpg, made by tests/link_pictures.cjs from posters that Movi draws itself.
"""
import html
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"
SITE = "https://ngcoding10.github.io/movi/"
PAGES = {
    "daily": ("Movi Daily Five: do we agree?", "Five pairs of films, the same for everyone today. Pick yours and see where you two agree. No account needed.", "Daily Five", "Five pairs of films a day: which do you like more?"),
    "night": ("Movie night: what do we watch?", "Say yes or no to ten films. Movi shows which ones you all want. No account needed.", "Movie night", "Ten films, yes or no, and Movi shows what you all want to watch."),
    "top": ("A friend's best films on Movi", "See the list, then make your own. No account needed.", "A friend's list", "A list of somebody's best films."),
}

for name, (title, text, heading, plain) in PAGES.items():
    e = lambda s: html.escape(s, quote=True)
    (DOCS / f"{name}.html").write_text(f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#161616">
  <title>{e(title)}</title>
  <meta name="description" content="{e(text)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Movi">
  <meta property="og:title" content="{e(title)}">
  <meta property="og:description" content="{e(text)}">
  <meta property="og:url" content="{SITE}{name}.html">
  <meta property="og:image" content="{SITE}link-{name}.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="{e(heading)} on Movi">
  <meta name="twitter:card" content="summary_large_image">
  <script>location.replace("./#/{name}" + (location.hash.length > 1 ? "/" + location.hash.slice(1) : ""));</script>
  <link rel="icon" href="icon.svg" type="image/svg+xml">
  <style>body {{ margin: 0; min-height: 100vh; display: grid; place-content: center; text-align: center; padding: 24px; background: #161616; color: #f2f0ee; font: 16px/1.5 system-ui, sans-serif; }} a {{ color: #ff8589; }}</style>
</head>
<body>
  <main>
    <h1>{e(heading)}</h1>
    <p>{e(plain)}</p>
    <p><a href="./#/{name}">Open Movi</a></p>
  </main>
</body>
</html>
""", encoding="utf-8")
