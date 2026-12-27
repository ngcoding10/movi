#!/usr/bin/env python3
"""Checks the published pages without a browser: links, sitemaps, canonical addresses, titles, structured data, the
film files, and that switching ads on and off with tools/go_live.py leaves the site as it was.

    python3 tests/site_check.py
"""
import filecmp
import html
import json
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
sys.path.insert(0, str(ROOT / "tools"))
import film_text  # noqa: E402
import site_mode  # noqa: E402
from set_site_url import SITE_URL  # noqa: E402

failed = 0


def ok(cond, name, more=""):
    global failed
    failed += not cond
    print("ok  " if cond else "FAIL", name, "" if cond else more)


class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links, self.ids, self.meta, self.canonical, self.title, self.h1, self.imgs, self.ld = [], set(), {}, "", "", 0, [], []
        self._in = None
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            if a["id"] in self.ids:
                self.links.append(("duplicate id", a["id"]))
            self.ids.add(a["id"])
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a["href"]
        elif tag in ("a", "link") and a.get("href"):
            self.links.append((tag, a["href"]))
        if tag in ("img", "script") and a.get("src"):
            self.links.append((tag, a["src"]))
        if tag == "img":
            self.imgs.append(a)
        if tag == "meta":
            self.meta[a.get("name") or a.get("property")] = a.get("content")
        self.h1 += tag == "h1"
        self._in = "title" if tag == "title" else "ld" if tag == "script" and a.get("type") == "application/ld+json" else None

    def handle_data(self, data):
        if self._in == "title":
            self.title += data
        elif self._in == "ld":
            self.ld.append(data)

    def handle_endtag(self, tag):
        self._in = None


def main():
    files = sorted([*DOCS.glob("*.html"), *(DOCS / "lists").glob("*.html"), *(DOCS / "guides").glob("*.html")])
    pages = {p: Page(p.read_text(encoding="utf-8")) for p in files}
    url_of = lambda p: SITE_URL + ("" if p == DOCS / "index.html" else f"{p.parent.name}/" if p in (DOCS / "lists" / "index.html", DOCS / "guides" / "index.html") else p.relative_to(DOCS).as_posix())

    # links
    bad = []
    for p, page in pages.items():
        base = "https://site/movi/" + p.relative_to(DOCS).as_posix()
        for tag, href in page.links:
            if tag == "duplicate id":
                bad.append(f"{p.name}: id {href} twice")
                continue
            u = urlparse(urljoin(base, href))
            if u.netloc != "site":
                if u.scheme not in ("https", "mailto"):
                    bad.append(f"{p.name}: {href}")
                continue
            f = DOCS / unquote(u.path).removeprefix("/movi/")
            if f.is_dir():
                f = f / "index.html"
            if not f.is_file():
                bad.append(f"{p.name}: {href}")
    ok(not bad, f"every link and file on {len(pages)} pages exists", "\n".join(bad[:20]))
    films = json.loads((DOCS / "data" / "index.json").read_text(encoding="utf-8"))
    linked = {int(x) for p in pages for x in re.findall(r"#/film/(\d+)", p.read_text(encoding="utf-8"))}
    ok(linked and max(linked) < films["total"], f"the {len(linked)} films linked to exist")

    # shared links: each opens the app at its place, and has a picture of its own for the chat
    links = {n: (DOCS / f"{n}.html").read_text(encoding="utf-8") for n in ("daily", "night", "top")}
    ok(all(f'location.replace("./#/{n}"' in t and f'content="{SITE_URL}link-{n}.jpg"' in t and (DOCS / f"link-{n}.jpg").is_file() for n, t in links.items()), "the pages behind shared links open the app and have a picture")
    daily = json.loads((DOCS / "data" / "daily.json").read_text(encoding="utf-8"))
    tens = [*daily["days"], *daily["special"].values()]
    ok(len(daily["days"]) % 7 == 0 and all(len(t) == 10 == len(set(t)) and all(0 <= i < len(films["films"]) for i in t) for t in tens), f"the Daily Five has ten different core films for each of its {len(daily['days'])} days")
    near = json.loads((DOCS / "data" / "similar.json").read_text(encoding="utf-8"))
    signs = {c: i for i, c in enumerate([chr(c) for c in range(33, 127) if chr(c) not in '"\\'] + [" "])}
    at = [signs[near["go"][i]] * 93 + signs[near["go"][i + 1]] for i in range(0, len(near["go"]), 2)]
    ok(len(at) == near["each"] * len(near["ids"]) and max(at) < len(near["ids"]) == len(set(near["ids"])) and all(0 <= i < len(films["films"]) for i in near["ids"]), f"similar.json: {len(near['ids'])} core films with {near['each']} others each")

    # what search engines read
    index = {p: g for p, g in pages.items() if g.meta.get("robots") != "noindex"}
    aside = ["404.html", "daily.html", "night.html", "top.html"]
    ok([p.name for p in pages if p not in index] == aside, "only the error page and the pages behind shared links are kept out of search engines")
    ok(all(g.canonical == url_of(p) for p, g in index.items()), "canonical addresses", str([(p.name, g.canonical) for p, g in index.items() if g.canonical != url_of(p)][:5]))
    ok(all(g.meta.get("og:url") == g.canonical for g in index.values()), "og:url is the same address")
    for what, get in (("title", lambda g: g.title), ("description", lambda g: g.meta.get("description") or "")):
        seen = {}
        for p, g in index.items():
            seen.setdefault(get(g), []).append(p.name)
        ok("" not in seen and all(len(v) == 1 for v in seen.values()), f"every page has its own {what}", str([v for k, v in seen.items() if len(v) > 1 or not k][:5]))
    ok(all(g.h1 == 1 for g in pages.values()), "one main heading a page", str([p.name for p, g in pages.items() if g.h1 != 1]))
    ok(all("alt" in i for g in pages.values() for i in g.imgs), "every picture has an alt text")
    robots = (DOCS / "robots.txt").read_text()
    maps = re.findall(r"^Sitemap: (\S+)$", robots, re.M)
    urls = []
    for m in maps:
        urls += re.findall(r"<loc>([^<]+)</loc>", (DOCS / m.removeprefix(SITE_URL)).read_text(encoding="utf-8"))
    ok(sorted(urls) == sorted(url_of(p) for p in index), "the sitemaps list exactly the pages meant for search engines", str(set(urls) ^ {url_of(p) for p in index}))
    ld = [json.loads(x) for g in pages.values() for x in g.ld]
    ok(len(ld) >= len(list((DOCS / "lists").glob("*.html"))), f"structured data reads as JSON ({len(ld)} pages)")
    text = {p: re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style).*?</\1>", "", p.read_text(encoding="utf-8"), flags=re.S)) for p in pages}
    thin = [p.name for p, t in text.items() if p.parent != DOCS and p.name != "index.html" and len(html.unescape(t).split()) < 500]
    ok(not thin, "no list page or guide has fewer than 500 words", str(thin))
    borrowed = [p.name for p, t in text.items() if "Text from Wikipedia" in t]
    ok(not borrowed, "every film on a list page has a note of Movi's own (tools/film_notes.txt)", str(borrowed))
    menu = lambda t: re.search(r'<nav[^>]*aria-label="Site"[^>]*>(.*?)</nav>', t, re.S)
    lost = [p.name for p in pages if p.name not in aside and p != DOCS / "index.html" and not ((m := menu(p.read_text(encoding="utf-8"))) and all(x in m[1] for x in ("lists/", "guides/", "about.html", "contact.html")))]
    ok(not lost, "every page has the menu", str(lost))

    # the film files
    ids = (ROOT / "tools" / "film_ids.txt").read_text().split()
    known = [i for i in ids if i != "-"]
    ok(len(ids) == films["total"], "one Wikidata item, or a dash, for every film id")
    ok(len(set(known)) == len(known), "no Wikidata item has two ids")
    n_core, more, shard = len(films["films"]), films["more"], films["shard"]
    n = sum(len(json.loads(p.read_text(encoding="utf-8"))) for p in (DOCS / "data" / "more").glob("*.json"))
    ok(n == films["total"] - n_core, "the files of lesser-known films hold every one of them")
    row = lambda n: json.loads((DOCS / "data" / "film" / f"{n}.json").read_text(encoding="utf-8"))
    ok([r[7:] for n in range(-(-n_core // shard)) for r in row(n)] == films["films"], "the film files hold every film of the core, the same as in index.json")
    start = json.loads((DOCS / "data" / "start.json").read_text(encoding="utf-8"))
    dirty = [f.name for f in [DOCS / "data" / "index.json", DOCS / "data" / "start.json", *(DOCS / "data" / "film").glob("*.json"), *(DOCS / "data" / "more").glob("*.json")]
             if json.dumps(film_text.clean(f.relative_to(DOCS / "data").as_posix(), json.loads(f.read_text(encoding="utf-8"))), ensure_ascii=False, separators=(",", ":")) != f.read_text(encoding="utf-8")]
    ok(not dirty, "no title or description holds leftover page code", ", ".join(dirty[:9]) + ": run python3 tools/film_text.py")
    ok(start["genres"] == films["genres"] and all(films["films"][i][:4] == rest[:4] for i, *rest in start["films"]), "the films of the first screen are the same as in index.json")
    ok((DOCS / "data" / "start.json").stat().st_size < 120_000, "and their file is small")
    ok(all(f[0].strip() and 0 <= f[1] < 2040 and all(0 <= g < len(films["genres"]) for g in f[2]) for f in films["films"]), "every core film has a title, a sensible year and known genres")

    size = re.search(r"SIZE = \{ total: (\d+), core: (\d+), shard: (\d+), more: (\d+) \}", (DOCS / "js" / "data-version.js").read_text())
    ok(size and [int(x) for x in size.groups()] == [films["total"], n_core, shard, more], "the sizes in data-version.js are those of the film files")

    # pictures: from Wikimedia only what is on Commons (the rest are "fair use" files that only Wikipedia may show), and never without a credit
    unfree = re.compile(r"wikipedia/en/|//(?:upload|thumb)\.wikimedia\.org/(?!wikipedia/commons/)")
    where = [*(p for p in DOCS.rglob("*") if p.suffix in (".html", ".js", ".json", ".css", ".xml", ".txt", ".webmanifest")), ROOT / "tools" / "posters.json"]
    bad = [f"{p.relative_to(ROOT)}: {m[0]}" for p in where if (m := unfree.search(p.read_text(encoding="utf-8")))]
    ok(not bad, "no picture that Wikipedia itself hosts, in any page, script or film file", str(bad[:8]))
    bad = [x for x in json.loads((ROOT / "tools" / "posters.json").read_text(encoding="utf-8")) if x and not re.fullmatch(r"/[\w-]+\.(jpg|png|svg)", x)]
    ok(not bad, "tools/posters.json names TMDB posters and nothing else", str(bad[:5]))
    art, uncredited = json.loads((DOCS / "data" / "art.json").read_text(encoding="utf-8")), []
    free = re.compile(r"CC0|CC BY(-SA)? \d(\.\d)?|Public domain", re.I)
    for n in range(0, n_core, shard):
        rows = json.loads((DOCS / "data" / "film" / f"{n // shard}.json").read_text(encoding="utf-8"))
        uncredited += [n + k for k, row in enumerate(rows) if str(n + k) in art and not (len(row) > 6 and row[6] and free.match(row[6][0]))]
    for p in (DOCS / "data" / "more").glob("*.json"):
        uncredited += [n_core + int(p.stem) * more + k for k, row in enumerate(json.loads(p.read_text(encoding="utf-8"))) if row[5:6] not in ([], [0]) and not (len(row) > 12 and row[12] and free.match(row[12][0]))]
    ok(art and not uncredited, "every free picture has its licence next to it", str(uncredited[:10]))

    # the start: every script the app begins with is announced in the page, so that they arrive together
    begun, queue = set(), [DOCS / "js" / "app.js"]
    while queue:
        p = queue.pop()
        if p in begun:
            continue
        begun.add(p)
        queue += [(p.parent / x).resolve() for x in re.findall(r"""^(?:import|export)\b[^;"']*from\s*["'](\.[^"']+)["']""", p.read_text(encoding="utf-8"), re.M)]
    told = set(re.findall(r'<link rel="modulepreload" href="([^"]+)">', (DOCS / "index.html").read_text(encoding="utf-8")))
    ok(told == {p.relative_to(DOCS).as_posix() for p in begun}, "index.html announces every script the app starts with", str(told ^ {p.relative_to(DOCS).as_posix() for p in begun}))

    # one setting for ads
    ok(not site_mode.problems(), "the pages match the ads setting in config.js", "\n".join(site_mode.problems()))
    with tempfile.TemporaryDirectory() as tmp:
        copy = Path(tmp) / "movi"
        skip = shutil.ignore_patterns("more", "find", "film_ids.txt", "__pycache__")
        shutil.copytree(DOCS, copy / "docs", ignore=skip)
        shutil.copytree(ROOT / "tools", copy / "tools", ignore=skip)
        go = lambda *a: subprocess.run([sys.executable, str(copy / "tools" / "go_live.py"), *a], capture_output=True, text=True)
        start = site_mode.ads_client()
        if not start:
            r = go("--adsense", "ca-pub-1234567890123456", "--slot", "default=1234567890")
            ok(r.returncode == 0, "go_live.py switches ads on", r.stdout + r.stderr)
            left = [p.relative_to(copy).as_posix() for p in (copy / "docs").rglob("*.html") if re.search(r"tmdb|wikipedia/en/", p.read_text(encoding="utf-8"), re.I)]
            tmdb = [p.name for p in [copy / "docs/data/start.json", *(copy / "docs/data/pics").glob("*.json")] if re.search(r'"/[\w-]+\.(jpg|png|svg)"', p.read_text(encoding="utf-8"))]
            ok(not left and not tmdb and (copy / "docs/ads.txt").exists(), "with ads on, no page mentions TMDB and no film file names one of its posters", str(left[:5] + tmdb[:5]))
            dates = lambda root: (root / "docs/lists/sitemap.xml").read_text()
            ok(dates(copy) == dates(ROOT), "changing pictures doesn't make the list pages look newly written")
            r = go("--adsense", "off")
            (copy / "docs/config.js").write_text((copy / "docs/config.js").read_text().replace('slots: { "default": "1234567890" }', "slots: {}"))
            cmp = lambda d: d.left_only + d.right_only + d.diff_files + [x for s in d.subdirs.values() for x in cmp(s)]
            diff = [x for x in cmp(filecmp.dircmp(DOCS, copy / "docs")) if x not in ("more", "find")]
            ok(r.returncode == 0 and not diff, "and off again: the site is exactly as before", str(diff[:10]) + r.stderr)
        code = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcd"
        for given in (code, f'<meta name="google-site-verification" content="{code}" />'):
            go("--google-verify", given)
            ok((copy / "docs/index.html").read_text(encoding="utf-8").count(f'<meta name="google-site-verification" content="{code}">') == 1, "the Search Console code goes on the home page once")
        ok(go("--google-verify", '"><script>').returncode != 0, "something that is no such code is refused")
        go("--domain", "movi.example")
        left = [p.relative_to(copy).as_posix() for p in (copy / "docs").rglob("*") if p.suffix in (".html", ".xml", ".txt") and SITE_URL in p.read_text(encoding="utf-8")]
        ok(not left and (copy / "docs/CNAME").read_text() == "movi.example\n", "go_live.py moves the site to its own domain", str(left[:5]))

    print(f"{failed} FAILED" if failed else "all passed")
    return bool(failed)


if __name__ == "__main__":
    sys.exit(main())
