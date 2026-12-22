#!/usr/bin/env python3
"""Look up the licence, author and size of every Wikimedia Commons image that Wikidata lists for a film, and of the
Commons posters named in tools/commons_posters.json.

Usage: python3 tools/fetch_commons_credits.py CACHE_DIR [--minutes=60]      (after tools/fetch_wikidata_films.py)

Writes CACHE_DIR/commons.json: {"File name.jpg": [licence, author, width, height]}. The licence is a short name
("CC BY-SA 4.0", "Public domain") or "" when the file has no clearly free licence, and then Movi never uses it.
Two sources: Commons' structured data through the public QLever copy (fast), then the Commons API for files whose
structured data says nothing. The API allows few requests, so that part is slow on purpose; what it does not reach
within --minutes (or before Commons stops answering for a while) is picked up by the next run. Pictures
that the site shows already are not asked about again, so an empty CACHE_DIR/commons.json is fine too.
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_catalogue import LOGO, file_path, pictures_on_site  # noqa: E402
from wikidata_cache_reader import read_films  # noqa: E402

AGENT = "movi-data-build/1.0"
FILE_PATH = "http://commons.wikimedia.org/wiki/Special:FilePath/"
QLEVER = "https://qlever.dev/api/wikimedia-commons"
API = "https://commons.wikimedia.org/w/api.php"
WD = "http://www.wikidata.org/entity/"
# Licences by Wikidata item, for the structured data. Only ones that allow any use, commercial too, with credit.
LICENCES = {
    "Q6938433": "CC0", "Q98592850": "Public domain", "Q19652": "Public domain", "Q7257361": "Public domain",
    "Q18810333": "CC BY 2.5", "Q19125117": "CC BY 2.0", "Q14947546": "CC BY 3.0", "Q20007257": "CC BY 4.0", "Q30942811": "CC BY 1.0",
    "Q19113751": "CC BY-SA 2.5", "Q19068220": "CC BY-SA 2.0", "Q14946043": "CC BY-SA 3.0", "Q18199165": "CC BY-SA 4.0", "Q47001652": "CC BY-SA 1.0",
}
FREE = re.compile(r"^(CC0|CC[ -]BY(-SA)?[ -]\d(\.\d)?|public domain|no restrictions)", re.I)


def clean(s, limit=80):
    s = html.unescape(re.sub(r"<[^>]+>", " ", s or ""))
    s = re.sub(r"\s+", " ", s).strip(" .,;")
    return s if len(s) <= limit else s[:limit - 1].rstrip() + "…"


def fetch(url, data=None, accept="application/json", tries=6):
    for n in range(tries):
        req = urllib.request.Request(url, data, {"User-Agent": AGENT, "Accept": accept})
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get("Retry-After") or 0) or 20 * (n + 1)
        except Exception:
            wait = 10 * (n + 1)
        time.sleep(min(wait, 330) + 1)
    return None


def structured(names):
    """{name: [licence or None, author, w, h]} from Commons' structured data."""
    iri = {FILE_PATH + urllib.parse.quote(n, safe="!$&'()*+,;=:@/~-._"): n for n in names}
    text = fetch(QLEVER, urllib.parse.urlencode({"query": """PREFIX schema: <http://schema.org/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
      PREFIX p: <http://www.wikidata.org/prop/> PREFIX pq: <http://www.wikidata.org/prop/qualifier/>
      SELECT ?u ?w ?h ?l ?s ?a ?c WHERE { VALUES ?u { %s } ?f schema:url ?u . OPTIONAL { ?f schema:width ?w } OPTIONAL { ?f schema:height ?h }
      OPTIONAL { ?f wdt:P275 ?l } OPTIONAL { ?f wdt:P6216 ?s } OPTIONAL { ?f p:P170/pq:P2093 ?a } OPTIONAL { ?f wdt:P170 ?c } }"""
                                                          % " ".join(f"<{u}>" for u in iri)}).encode(), "application/sparql-results+json")
    out = {}
    if not text:
        return out
    for b in json.loads(text)["results"]["bindings"]:
        v = {k: x["value"] for k, x in b.items()}
        n = iri.get(v["u"])
        row = out.setdefault(n, {"w": int(float(v.get("w", 0))), "h": int(float(v.get("h", 0))), "l": set(), "a": "", "c": ""})
        for k in ("l", "s"):
            if v.get(k, "").startswith(WD):
                row["l"].add(v[k][len(WD):])
        row["a"] = row["a"] or v.get("a", "")
        if v.get("c", "").startswith(WD):
            row["c"] = v["c"][len(WD):]
    return out


def main():
    cache = sys.argv[1]
    minutes = next((float(a.split("=")[1]) for a in sys.argv if a.startswith("--minutes=")), 60)
    path = os.path.join(cache, "commons.json")
    known = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else {}
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "commons_posters.json"), encoding="utf-8") as f:
        names = list(json.load(f).values())
    for f in sorted(read_films(cache).values(), key=lambda f: -int(f.get("links") or 0)):   # the best-known films first
        for p in ("P3383", "P18"):
            names += [n for n in f.get(p, [])[:1] if (p == "P3383" or not LOGO.search(n)) and n.lower().rsplit(".", 1)[-1] in ("jpg", "jpeg", "png", "gif")]
    names = list(dict.fromkeys(names))
    shown = pictures_on_site()
    total, names = len(names), [n for n in names if n in known or file_path(n) not in shown]
    print(f"{total} images, {total - len(names) + sum(n in known for n in names)} known", flush=True)

    def save():
        with open(path + ".part", "w", encoding="utf-8") as f:
            json.dump(known, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(path + ".part", path)

    done_q = known.setdefault("_structured", {})
    todo = [n for n in names if n not in known and n not in done_q]
    for i in range(0, len(todo), 250):
        part = todo[i:i + 250]
        got = structured(part)
        for n in part:
            row = got.get(n)
            done_q[n] = 1
            if not row:
                continue
            lic = next((LICENCES[q] for q in LICENCES if q in row["l"]), "")
            who = clean(row["a"])
            if lic and (who or lic in ("CC0", "Public domain")):   # a CC BY file without its author's name goes to the API
                known[n] = [lic, who, row["w"], row["h"]]
        save()
        print(f"  structured data {min(i + 250, len(todo))}/{len(todo)}", flush=True)
        time.sleep(1.5)

    todo = [n for n in names if n not in known]
    print(f"{len(todo)} to ask the Commons API about", flush=True)
    end = time.time() + minutes * 60
    for i in range(0, len(todo), 50):
        if time.time() > end:
            print("time is up; run it again for the rest", flush=True)
            break
        part = todo[i:i + 50]
        text = fetch(API, urllib.parse.urlencode({
            "action": "query", "format": "json", "formatversion": 2, "prop": "imageinfo", "iiprop": "extmetadata|size", "iiextmetadatalanguage": "en",
            "iiextmetadatafilter": "LicenseShortName|Artist|Attribution|NonFree|Restrictions", "titles": "|".join("File:" + n for n in part)}).encode())
        if not text:
            print("  no answer; run it again later", flush=True)
            break
        q = json.loads(text).get("query", {})
        asked = {x["to"]: x["from"] for x in q.get("normalized", [])}
        for pg in q.get("pages", []):
            n = asked.get(pg["title"], pg["title"])[5:]
            info = (pg.get("imageinfo") or [{}])[0]
            m = {k: v.get("value", "") for k, v in (info.get("extmetadata") or {}).items()}
            lic = clean(m.get("LicenseShortName", ""), 40)
            ok = FREE.match(lic) and not m.get("NonFree")
            known[n] = [re.sub(r"^public domain.*|^no restrictions$", "Public domain", lic.replace("CC-BY", "CC BY"), flags=re.I) if ok else "",
                        clean(m.get("Attribution") or m.get("Artist")), info.get("width", 0), info.get("height", 0)]
        for n in part:
            known.setdefault(n, ["", "", 0, 0])
        save()
        if i % 500 == 0:
            print(f"  Commons API {i + len(part)}/{len(todo)}", flush=True)
        time.sleep(6)
    save()
    rows = [v for k, v in known.items() if k != "_structured"]
    print(f"{sum(bool(r[0]) for r in rows)} freely licensed, {sum(not r[0] for r in rows)} not or not clearly")


if __name__ == "__main__":
    main()
