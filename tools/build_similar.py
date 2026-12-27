#!/usr/bin/env python3
"""Writes docs/data/similar.json: for each of the best-known films, the films that go with it, closest first.

    python3 tools/build_similar.py            (needs numpy; about a minute)

{"ids": [film ids, best known first], "each": 12, "go": "..."}: "go" holds, film after film in the order of "ids", the 12
films that go with it. Each is two characters: its place in "ids", in base 93 (ALPHABET below, `similar` in docs/js/films.js).

"More like this", "Because you loved" and "Recommended for you" use it (docs/js/film-sheet.js). The browser only knows a
film's genres, and by those Spirited Away is the same as Ice Age. Here the director, the cast, the countries and the
description count as well. Run it again after build_catalogue.py; nothing anyone has saved depends on it.
Browsers keep the old file until DATA_VERSION (docs/js/data-version.js) changes, which build_catalogue.py sees to.
"""
import json
import math
import re
from collections import Counter
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
FILMS = 4500          # the best-known ones; for others film-sheet.js goes by genres
EACH = 12             # so many go with each
SHARD = 50
ALPHABET = [chr(c) for c in range(33, 127) if chr(c) not in '"\\'] + [" "]

# How much a film has in common with another, by what: at most this much each.
GENRE, WORDS, DIRECTOR, CAST, COUNTRY, SERIES = 1.0, 1.5, 0.35, 0.3, 0.3, 0.35
# A film with one of these feels different from one without it, whatever else they share: taken off for each.
TONE, TONES = 0.2, ("Comedy", "Horror", "Animated", "Documentary")
RAREST = 2.2          # no genre says more than this ("Teen" alone doesn't make Superbad go with Moonlight)

STOP = set("""a about after all also an and are as at be been before being between both but by can could did do does film films for from
get had has have he her him his how if in into is it its itself just made make makes making more most movie new not now of on one only or other our
out over own she so some such than that the their them then there these they this those through to two under up was were what when where which
while who whom will with would years year first second third fourth released release directed director written screenplay stars star starring
produced production producer cast based story plot theatrically theaters pictures studios distributed box office million budget critics critical reviews
received positive negative mixed grossed worldwide gross against awards award nominated nominations won winning best academy golden globe screenwriter
american british united states kingdom english language feature premiered festival international known including include roles role played play supporting
lead character characters follows tells title titled original version same name serves installment sequel prequel franchise series part written-directed co
january february march april may june july august september october november december warner bros universal paramount columbia century fox disney walt
sony metro goldwyn mayer composed music score cinematography edited editor filming principal photography commercial success acclaim praise praised commercially""".split())


def words(text, names):
    """The telling words of a description: no names of the people in it, no numbers, no talk of the trade."""
    out = []
    for w in re.findall(r"[a-zà-ÿ]+(?:-[a-zà-ÿ]+)*", text.lower()):
        w = re.sub(r"(ies)$", "y", w) if len(w) > 4 else w
        w = re.sub(r"(?<=[a-z]{3})s$", "", w) if not w.endswith("ss") else w
        if len(w) > 2 and w not in STOP and w not in names:
            out.append(w)
    return out


def bare(title):
    return [w for w in re.sub(r"[^a-z0-9]+", " ", re.sub(r"^(the|an?) ", "", title.lower())).split()]


def same_series(a, b):
    """Like sameSeries in docs/js/model.js."""
    n = 0
    while n < min(len(a), len(b)) and a[n].rstrip("s") == b[n].rstrip("s"):
        n += 1
    shared = [w for w in a[:n] if w not in ("of", "in", "to", "for", "on", "with", "and", "the", "a", "part", "chapter", "episode")]
    if not shared:
        return False
    if len(shared) > 1:
        return True
    rest = (a[n:] or b[n:] or [""])[0]
    return n == min(len(a), len(b)) and (not rest or len(shared[0]) > 4 or bool(re.fullmatch(r"\d+|[ivx]+|part|chapter", rest)))


def unit(m):
    n = np.linalg.norm(m, axis=1, keepdims=True)
    return m / np.where(n == 0, 1, n)


def table(lists, weight):
    """One row per film, one column per thing, each weighing by how rare it is; rows of length 1."""
    seen = Counter(x for row in lists for x in set(row))
    column = {x: i for i, x in enumerate(sorted(x for x, n in seen.items() if n > 1))}
    m = np.zeros((len(lists), len(column)), dtype=np.float32)
    for i, row in enumerate(lists):
        for x, n in Counter(row).items():
            if x in column:
                m[i, column[x]] = weight(x, n, seen[x])
    return unit(m)


def load():
    index = json.loads((DATA / "index.json").read_text())
    films, genres = index["films"], index["genres"]
    ids = sorted(range(len(films)), key=lambda i: (-films[i][3], i))[:FILMS]
    shards, out = {}, []
    for i in ids:
        s = i // SHARD
        if s not in shards:
            shards[s] = json.loads((DATA / "film" / f"{s}.json").read_text())
        cast, plot, _, directors, countries = (shards[s][i % SHARD] + [0] * 5)[:5]
        title, year, g, pop = films[i][:4]
        out.append(dict(id=i, title=title, year=year, genres=[genres[x] for x in g], pop=pop, cast=cast or [], plot=plot or "", directors=directors or [], countries=countries or []))
    return out


def closeness(films):
    n = len(films)
    idf = lambda seen: math.log(n / seen)
    genre = table([f["genres"] for f in films], lambda g, _, seen: 0.3 if g == "Independent" else min(RAREST, max(0.3, 0.5 + idf(seen))) * (1.5 if g == "Animated" else 1))
    said = []
    for f in films:
        names = {w for p in f["cast"] + f["directors"] for w in re.findall(r"[a-zà-ÿ]+", p.lower())} | set(bare(f["title"]))
        said.append(words(f["plot"], names))
    text = table(said, lambda _, k, seen: (1 + math.log(k)) * idf(seen) if seen < n / 8 else 0)
    like = GENRE * genre @ genre.T + WORDS * text @ text.T
    # Two films by one director, or with the same people in front of the camera.
    director = table([f["directors"] for f in films], lambda *_: 1.0)
    like += DIRECTOR * np.minimum(1, director @ director.T)
    cast = np.zeros_like(like)
    who = {}
    for i, f in enumerate(films):
        for p in f["cast"][:6]:
            who.setdefault(p, []).append(i)
    for at in who.values():
        cast[np.ix_(at, at)] += 1
    like += CAST * np.minimum(1, cast / 3)
    # From the same country, if that isn't where most come from.
    country = table([f["countries"][:2] for f in films], lambda _, __, seen: idf(seen))
    abroad = np.array([0.0 if "United States" in f["countries"] or not f["countries"] else 1.0 for f in films], dtype=np.float32)
    like += COUNTRY * (country @ country.T) * np.outer(abroad, abroad)
    like -= COUNTRY * 0.4 * np.abs(abroad[:, None] - abroad[None, :])
    for t in TONES:
        has = np.array([1.0 if t in f["genres"] else 0.0 for f in films], dtype=np.float32)
        like -= TONE * np.abs(has[:, None] - has[None, :])
    years = np.array([f["year"] or 1990 for f in films], dtype=np.float32)
    like -= np.minimum(0.35, np.abs(years[:, None] - years[None, :]) / 120)
    like += np.array([f["pop"] for f in films], dtype=np.float32)[None, :] / 220
    titles = [bare(f["title"]) for f in films]
    first = {}
    for i, t in enumerate(titles):
        if t:
            first.setdefault(t[0].rstrip("s"), []).append(i)
    for at in first.values():
        for i in at:
            for k in at:
                if i != k and same_series(titles[i], titles[k]) and set(films[i]["genres"]) & set(films[k]["genres"]):
                    like[i, k] += SERIES
    np.fill_diagonal(like, -9)
    return like


def main():
    films = load()
    like = closeness(films)
    best = np.argsort(-like, axis=1, kind="stable")[:, :EACH]
    size = len(ALPHABET)
    go = "".join(ALPHABET[k // size] + ALPHABET[k % size] for row in best.tolist() for k in row)
    out = DATA / "similar.json"
    out.write_text(json.dumps({"ids": [f["id"] for f in films], "each": EACH, "go": go}, separators=(",", ":")) + "\n")
    print(f"{out.name}: {len(films)} films, {out.stat().st_size / 1000:.0f} KB")


if __name__ == "__main__":
    main()
