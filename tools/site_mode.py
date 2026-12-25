#!/usr/bin/env python3
"""Make the pages match the one ads setting in docs/config.js.

    python3 tools/site_mode.py            # bring every page and file in line with the setting
    python3 tools/site_mode.py --check    # only say whether they are (exit code 1 when not)

TMDB lets a site show its posters free of charge only while the site is non-commercial. So while `adsense.client` in
docs/config.js is empty, Movi shows TMDB posters with the credit TMDB asks for; as soon as a publisher ID is set,
nothing may be loaded from TMDB, linked to it or credited to it, and the posters are free pictures from Wikimedia
Commons or drawn by Movi. The app reads the setting itself (docs/js/films.js). The rest is done here: the marked parts
of the HTML pages, the picture files (data/pics) and the start file (data/start.json), the TMDB logo, the list pages and the guides. tools/go_live.py runs this for you.
"""
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
CONFIG = DOCS / "config.js"
POSTERS = ROOT / "tools" / "posters.json"
LOGO = ROOT / "tools" / "tmdb-logo.svg"
PIC_SHARD = 500          # the same as in docs/js/films.js
DAILY = DOCS / "data" / "daily.json"     # the films of the Daily Five (tools/build_daily.py)
START_FILMS, START_GENRE = 450, 40       # data/start.json: the best-known films, and at least this many of every genre

# name -> (while there are no ads, with ads). A part looks like this in a page: <!-- mode:name -->...<!-- /mode -->
PARTS = {
    "connect": (
        '<link rel="preconnect" href="https://image.tmdb.org">',
        '<link rel="preconnect" href="https://upload.wikimedia.org">',
    ),
    "foot": (
        "Film data is from Wikidata and descriptions on film pages are from Wikipedia. Posters are from TMDB, Wikimedia Commons or drawn by Movi.",
        "Film data is from Wikidata and descriptions on film pages are from Wikipedia. Pictures are from Wikimedia Commons, and posters are drawn by Movi.",
    ),
    "credit": (
        """<div class="credit">
    <a href="https://www.themoviedb.org/" target="_blank" rel="noopener"><img src="tmdb-logo.svg" width="120" height="16" alt="TMDB (The Movie Database)"></a>
    <p>This product uses the TMDB API but is not endorsed or certified by TMDB. Most movie posters come from <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">The Movie Database (TMDB)</a>. Nothing else in Movi does.</p>
  </div>""",
        "",
    ),
    "pictures": (
        "<b>Other pictures:</b> where TMDB has no poster, Movi shows a freely licensed or public-domain picture from <a href=\"https://commons.wikimedia.org/\" target=\"_blank\" rel=\"noopener\">Wikimedia Commons</a>, with its author and licence on the film's page, or a poster drawn by Movi itself.",
        "<b>Pictures:</b> film pictures are freely licensed or public-domain files from <a href=\"https://commons.wikimedia.org/\" target=\"_blank\" rel=\"noopener\">Wikimedia Commons</a>, with the author and licence on each film's page. All other posters are drawn by Movi itself from the film's title, year and genre. They are not the films' official posters.",
    ),
    "terms": (
        "and posters from TMDB and Wikimedia Commons (see <a href=\"about.html\">About</a> for full credits). This product uses the TMDB API but is not endorsed or certified by TMDB.",
        "and pictures from Wikimedia Commons (see <a href=\"about.html\">About</a> for full credits). Many posters are drawn by Movi and are not the films' official posters.",
    ),
    "privacy": (
        "<b>TMDB</b> and <b>Wikimedia Commons</b> serve the movie posters. Your browser loads them directly from them, so they receive your IP address and browser type, as any site you load a picture from does.",
        "<b>Wikimedia Commons</b> serves the film pictures. Your browser loads them directly from there, so Wikimedia receives your IP address and browser type, as any site you load a picture from does.",
    ),
    "adlead": (
        "Movi shows no ads at the moment. We plan to add Google ads to the reading pages later, and this page explains the cookies that come with them.",
        "Movi is paid for by advertising, so this page also explains the cookies that Google and its partners use to show and measure ads.",
    ),
    "ads": (
        """<p><b>Today:</b> Movi shows no ads and sets no advertising cookies.</p>
  <p><b>Later:</b> Movi is free, and we plan to pay for it with ads from <b>Google AdSense</b> on pages you read, such as the movie lists. We will change this page on the day they start. This is what will apply then:</p>
  <ul>
    <li>Third-party vendors, including Google, use cookies to serve ads based on your earlier visits to this website or other websites.</li>
    <li>Google's use of advertising cookies enables it and its partners to serve ads to you based on your visits to Movi and other sites on the internet.</li>
    <li>You can opt out of personalized advertising in Google's <a href="https://www.google.com/settings/ads">Ads Settings</a>, or opt out of some third-party vendors' use of cookies at <a href="https://www.aboutads.info/choices/">aboutads.info</a>.</li>
    <li>You can read <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites or apps that use its services</a>.</li>
    <li>We don't give Google your name, email address, rankings or notes for advertising.</li>
  </ul>""",
        """<p>Movi shows ads served by <b>Google AdSense</b> on its movie list pages. We don't give Google your name, email address, rankings or notes for advertising. Third-party vendors, including Google, use cookies to serve ads based on your previous visits to this website and other websites. Google's use of advertising cookies, including the DoubleClick cookie, enables it and its partners to serve ads to you based on your visits to Movi and other sites on the internet.</p>
  <ul>
    <li>You can opt out of personalized advertising in Google's <a href="https://www.google.com/settings/ads">Ads Settings</a>, or opt out of some third-party vendors' use of cookies at <a href="https://www.aboutads.info/choices/">aboutads.info</a>.</li>
    <li>Learn <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites or apps that use its services</a>.</li>
  </ul>""",
    ),
    "eea": (
        "If you visit from the European Economic Area, the United Kingdom or Switzerland, analytics cookies stay off for you, and there are no advertising cookies. If we add ads, advertising cookies will stay off for you too until you agree to them in a consent message. We rely on running the service you asked for (our contract with you) for your account data.",
        "If you visit from the European Economic Area, the United Kingdom or Switzerland, advertising and analytics cookies stay off until you agree to them in the consent message shown on the site, and you can change your choice at any time from that message. Without consent, Google may still show non-personalized ads, which use cookies only for things like frequency capping, fraud prevention and aggregated reporting. We rely on your consent for advertising and analytics cookies, and on running the service you asked for (our contract with you) for your account data.",
    ),
}
PART = re.compile(r"<!-- mode:(\w+) -->(.*?)<!-- /mode -->", re.S)


def ads_client():
    """The AdSense publisher ID in docs/config.js, or "" while there is none (the same test as in js/films.js)."""
    m = re.search(r"""adsense:\s*\{[^}]*?client:\s*["']([^"']*)["']""", CONFIG.read_text(encoding="utf-8"))
    return m[1] if m and re.fullmatch(r"ca-pub-\d+", m[1]) else ""


def pages():
    return sorted(DOCS.glob("*.html"))


FILMS = re.compile(r"<!-- films -->.*?<!-- /films -->", re.S)


def with_parts(text, ads):
    if START.search(text):
        text = START.sub(lambda m: start_link(ads), text)
    if FILMS.search(text):     # the size of the catalogue, rounded down
        total = json.loads((DOCS / "data" / "index.json").read_text(encoding="utf-8"))["total"]
        text = FILMS.sub(f"<!-- films -->{total // 1000 * 1000:,}<!-- /films -->", text)
    return PART.sub(lambda m: f"<!-- mode:{m[1]} -->{PARTS[m[1]][ads]}<!-- /mode -->", text)


def problems():
    """What doesn't match the setting, as a list of sentences."""
    ads = bool(ads_client())
    bad = [f"{p.name} is written for the other setting, or for a catalogue of another size" for p in pages() if with_parts(p.read_text(encoding="utf-8"), ads) != p.read_text(encoding="utf-8")]
    if (DOCS / "tmdb-logo.svg").exists() == ads:
        bad.append("tmdb-logo.svg is there" if ads else "tmdb-logo.svg is missing")
    have = {p.name: p.read_text(encoding="utf-8") for p in (DOCS / "data" / "pics").glob("*.json")}
    if have != picture_files(ads):
        bad.append("data/pics is made for the other setting, or for other films")
    start = DOCS / "data" / "start.json"
    if not start.exists() or start.read_text(encoding="utf-8") != start_file(ads):
        bad.append("data/start.json is made for the other setting, or for other films")
    if ads:
        for p in [*pages(), *sorted((DOCS / "lists").glob("*.html")), *sorted((DOCS / "guides").glob("*.html"))]:
            if re.search(r"tmdb|themoviedb|wikipedia/en/", p.read_text(encoding="utf-8"), re.I):
                bad.append(f"{p.relative_to(DOCS)} still mentions TMDB or uses a non-free picture")
    elif "image.tmdb.org" not in (DOCS / "lists" / "index.html").read_text(encoding="utf-8"):
        bad.append("the list pages are built for ads")
    return bad


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def pictures(ads):
    """The picture of every core film: a TMDB poster ("/abc.jpg", never with ads), else a free one (see build_catalogue.py), else 0."""
    art = json.loads((DOCS / "data" / "art.json").read_text(encoding="utf-8"))
    core = len(json.loads((DOCS / "data" / "index.json").read_text(encoding="utf-8"))["films"])
    posters = [] if ads else json.loads(POSTERS.read_text(encoding="utf-8"))
    return [(posters[i] if i < len(posters) else 0) or art.get(str(i), 0) for i in range(core)]


def picture_files(ads):
    pics = pictures(ads)
    return {f"{n // PIC_SHARD}.json": compact(pics[n:n + PIC_SHARD]) for n in range(0, len(pics), PIC_SHARD)}


def start_file(ads):
    """The first screen's films, so that it doesn't wait for all 43,000: [id, title, year, genres, popularity, other names, picture]."""
    index = json.loads((DOCS / "data" / "index.json").read_text(encoding="utf-8"))
    films, pics = index["films"], pictures(ads)
    order = sorted(range(len(films)), key=lambda i: (-films[i][3], i))
    chosen = set(order[:START_FILMS])
    for g in range(len(index["genres"])):
        chosen.update([i for i in order if g in films[i][2]][:START_GENRE])
    # The Daily Five has to open at once too.
    daily = json.loads(DAILY.read_text(encoding="utf-8"))
    chosen.update(i for ten in [*daily["days"], *daily["special"].values()] for i in ten)
    return compact({"genres": index["genres"], "films": [[i, *films[i][:4], films[i][4] if len(films[i]) > 4 else 0, pics[i]] for i in sorted(chosen)]})


START = re.compile(r"<!-- start -->.*?<!-- /start -->", re.S)


def start_link(ads):
    """Asks for the start file as soon as the page is read. Its address changes with its content, and so does that of the Daily Five."""
    mark = lambda text: hashlib.sha1(text.encode()).hexdigest()[:12]
    return f'<!-- start --><link rel="preload" as="fetch" crossorigin id="start-films" href="data/start.json?v={mark(start_file(ads))}" data-daily="data/daily.json?v={mark(DAILY.read_text(encoding="utf-8"))}"><!-- /start -->'


def write_pictures(ads):
    folder = DOCS / "data" / "pics"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    for name, text in picture_files(ads).items():
        (folder / name).write_text(text, encoding="utf-8")
    (DOCS / "data" / "start.json").write_text(start_file(ads), encoding="utf-8")


def apply():
    ads = bool(ads_client())
    for p in pages():
        text = p.read_text(encoding="utf-8")
        new = with_parts(text, ads)
        if new != text:
            p.write_text(new, encoding="utf-8")
            print("updated", p.relative_to(ROOT))
    if ads:
        (DOCS / "tmdb-logo.svg").unlink(missing_ok=True)
    else:
        shutil.copyfile(LOGO, DOCS / "tmdb-logo.svg")
    write_pictures(ads)
    for script in ("build_lists.py", "build_guides.py"):
        subprocess.run([sys.executable, str(ROOT / "tools" / script)], check=True)
    left = problems()
    if left:
        sys.exit("still wrong:\n  " + "\n  ".join(left))
    print("Every page is in line with the setting: " + ("ads are on, free pictures only." if ads else "no ads, TMDB posters with credit."))


if __name__ == "__main__":
    if sys.argv[1:] == ["--check"]:
        found = problems()
        print("\n".join(found) or "Every page matches the setting in docs/config.js.")
        sys.exit(bool(found))
    if sys.argv[1:]:
        sys.exit(__doc__)
    apply()
