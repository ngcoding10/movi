#!/usr/bin/env python3
"""Download every film Wikidata knows (CC0) into a cache folder, for tools/build_catalogue.py.

Usage: python3 tools/fetch_wikidata_films.py CACHE_DIR [--refresh]

A film is an item whose "instance of" (P31) is film (Q11424) or one of its subclasses: feature, short, silent,
animated, television, documentary film and so on. Everything comes from the public query service
(https://query.wikidata.org), in small batches with pauses, as its usage policy asks. The answers are kept as
text files, so a run that was cut off carries on where it stopped; --refresh starts again. A full run takes
about an hour. The cache is a few hundred MB: keep it outside the repository.

Files written: classes.tsv, ids.txt, core/N.tsv (label, description, number of Wikipedia articles, English
article), props/N.tsv (dates, titles, genres, people, countries, length, images), labels/N.tsv (names of the
people, genres and countries mentioned), names/N.tsv (names in other languages, for films without an English one).
Afterwards: python3 tools/fetch_commons_credits.py CACHE_DIR, then python3 tools/build_catalogue.py CACHE_DIR
"""
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ENDPOINT = "https://query.wikidata.org/sparql"
AGENT = "movi-data-build/1.0"
BATCH = 800          # films per query
LABEL_BATCH = 2500   # names per query
WORKERS = 3          # the service allows five at a time
PROPS = {
    "P577": "date", "P1476": "original title", "P136": "genre", "P57": "director", "P161": "cast", "P495": "country",
    "P2047": "minutes", "P3383": "poster", "P18": "image", "P154": "logo", "P364": "language", "P31": "class",
}
LINKED = ("P136", "P57", "P161", "P495", "P364")   # their values are items, whose names are fetched last

_gate = threading.Lock()
_wait_until = 0.0


def query(sparql, tries=8):
    """The answer as TSV text. Waits when the service asks for it, and gives up only after several tries."""
    global _wait_until
    data = urllib.parse.urlencode({"query": sparql}).encode()
    for n in range(tries):
        with _gate:
            pause = _wait_until - time.time()
        if pause > 0:
            time.sleep(pause)
        req = urllib.request.Request(ENDPOINT, data, {"User-Agent": AGENT, "Accept": "text/tab-separated-values"})
        try:
            with urllib.request.urlopen(req, timeout=75) as r:
                text = r.read().decode("utf-8")
            if "java.util.concurrent.TimeoutException" in text or not text.startswith("?"):
                raise RuntimeError("the answer was cut off by the service's time limit")
            return text
        except urllib.error.HTTPError as e:
            delay = int(e.headers.get("Retry-After") or 0) or 10 * (n + 1)
            why = f"HTTP {e.code}"
        except Exception as e:  # network trouble or a cut-off answer
            delay, why = 6 * (n + 1), str(e)[:80]
        print(f"  waiting {delay} s ({why})", flush=True)
        with _gate:
            _wait_until = max(_wait_until, time.time() + delay)
    raise SystemExit("The query service keeps refusing; run the script again later, it carries on from here.")


def save(path, text):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".part", path)


def run_all(jobs, what):
    """jobs: [(path, sparql)]; runs those whose file is missing."""
    todo = [j for j in jobs if not os.path.exists(j[0])]
    print(f"{what}: {len(jobs)} queries, {len(todo)} to run", flush=True)
    done = [0]

    def one(job):
        save(job[0], query(job[1]))
        done[0] += 1
        if done[0] % 25 == 0:
            print(f"  {what} {done[0]}/{len(todo)}", flush=True)
        time.sleep(0.3)

    with ThreadPoolExecutor(WORKERS) as ex:
        list(ex.map(one, todo))


def values(ids):
    return " ".join("wd:" + q for q in ids)


def main():
    if len(sys.argv) < 2 or sys.argv[1].startswith("-"):
        raise SystemExit(__doc__)
    cache = sys.argv[1]
    refresh = "--refresh" in sys.argv
    p = lambda *a: os.path.join(cache, *a)
    if refresh:
        for sub in ("core", "props", "labels", "names"):
            for f in os.listdir(p(sub)) if os.path.isdir(p(sub)) else []:
                os.remove(p(sub, f))
        for f in ("classes.tsv", "ids.txt"):
            if os.path.exists(p(f)):
                os.remove(p(f))

    if not os.path.exists(p("classes.tsv")):
        save(p("classes.tsv"), query("SELECT ?t (COUNT(?f) AS ?c) WHERE { ?t wdt:P279* wd:Q11424 . ?f wdt:P31 ?t } GROUP BY ?t ORDER BY DESC(?c)"))
    classes = re.findall(r"entity/(Q\d+)>", open(p("classes.tsv"), encoding="utf-8").read())
    if not os.path.exists(p("ids.txt")):
        ids = set()
        for i in range(0, len(classes), 20):
            text = query("SELECT ?f WHERE { VALUES ?t { %s } ?f wdt:P31 ?t }" % values(classes[i:i + 20])) if i else ""
            if not i:   # the big classes one by one
                for q in classes[:20]:
                    text += query("SELECT ?f WHERE { ?f wdt:P31 wd:%s }" % q)
            ids.update(re.findall(r"entity/(Q\d+)>", text))
        save(p("ids.txt"), "\n".join(sorted(ids, key=lambda q: int(q[1:]))))
    ids = open(p("ids.txt")).read().split()
    print(f"{len(ids)} films in {len(classes)} classes", flush=True)

    batches = [ids[i:i + BATCH] for i in range(0, len(ids), BATCH)]
    run_all([(p("core", f"{i}.tsv"), """SELECT ?f ?l ?m ?d ?n ?en WHERE { VALUES ?f { %s } ?f wikibase:sitelinks ?n .
      OPTIONAL { ?f rdfs:label ?l FILTER(LANG(?l) = "en") } OPTIONAL { ?f rdfs:label ?m FILTER(LANG(?m) = "mul") }
      OPTIONAL { ?f schema:description ?d FILTER(LANG(?d) = "en") }
      OPTIONAL { ?a schema:about ?f ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?en } }""" % values(b))
             for i, b in enumerate(batches)], "core")
    run_all([(p("props", f"{i}.tsv"), "SELECT ?f ?p ?v WHERE { VALUES ?f { %s } VALUES ?p { %s } ?f ?p ?v }"
              % (values(b), " ".join("wdt:" + x for x in PROPS))) for i, b in enumerate(batches)], "props")

    # films with neither an English name nor an original title: every other name they have
    named = set()
    for i in range(len(batches)):
        for line in open(p("core", f"{i}.tsv"), encoding="utf-8"):
            cells = line.split("\t")
            if len(cells) > 2 and (cells[1] or cells[2]):
                named.add(cells[0])
        for line in open(p("props", f"{i}.tsv"), encoding="utf-8"):
            if "/direct/P1476>" in line:
                named.add(line.split("\t")[0])
    rest = [q for q in ids if f"<http://www.wikidata.org/entity/{q}>" not in named]
    run_all([(p("names", f"{i}.tsv"), "SELECT ?f ?l WHERE { VALUES ?f { %s } ?f rdfs:label ?l }" % values(rest[k:k + BATCH]))
             for i, k in enumerate(range(0, len(rest), BATCH))], "names")

    linked = set()
    for i in range(len(batches)):
        for line in open(p("props", f"{i}.tsv"), encoding="utf-8"):
            m = re.match(r"<[^>]+/Q\d+>\t<[^>]+/direct/(P\d+)>\t<[^>]+/entity/(Q\d+)>", line)
            if m and m[1] in LINKED:
                linked.add(m[2])
    linked = sorted(linked, key=lambda q: int(q[1:]))
    print(f"{len(linked)} people, genres and countries", flush=True)
    run_all([(p("labels", f"{i}.tsv"), """SELECT ?q ?l ?m WHERE { VALUES ?q { %s }
      OPTIONAL { ?q rdfs:label ?l FILTER(LANG(?l) = "en") } OPTIONAL { ?q rdfs:label ?m FILTER(LANG(?m) = "mul") } }"""
              % values(linked[k:k + LABEL_BATCH])) for i, k in enumerate(range(0, len(linked), LABEL_BATCH))], "labels")
    print("done", flush=True)


if __name__ == "__main__":
    main()
