#!/usr/bin/env python3
"""Move Movi to a new address (for example its own domain) in one step.

The public address appears in canonical links, Open Graph tags, robots.txt and sitemap.xml,
which must hold full URLs. SITE_URL below is the one place it is kept; this script swaps it
everywhere in docs/.

Usage: python3 tools/set_site_url.py https://movi.example/
Then change SITE_URL below to the new address, so the next move starts from it.
"""
import pathlib
import sys

SITE_URL = "https://ngcoding10.github.io/movi/"

DOCS = pathlib.Path(__file__).resolve().parent.parent / "docs"
FILES = ["*.html", "robots.txt", "sitemap.xml", "lists/*.html", "lists/sitemap.xml", "guides/*.html", "guides/sitemap.xml"]


def main():
    if len(sys.argv) != 2 or not sys.argv[1].startswith("https://"):
        sys.exit(__doc__)
    new = sys.argv[1].rstrip("/") + "/"
    changed = 0
    for pattern in FILES:
        for path in sorted(DOCS.glob(pattern)):
            text = path.read_text(encoding="utf-8")
            if SITE_URL in text:
                path.write_text(text.replace(SITE_URL, new), encoding="utf-8")
                changed += 1
                print("updated", path.relative_to(DOCS.parent))
    print(f"{changed} files now use {new}. Set SITE_URL in this script to it as well.")


if __name__ == "__main__":
    main()
