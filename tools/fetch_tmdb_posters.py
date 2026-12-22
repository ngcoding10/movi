#!/usr/bin/env python3
"""Look up TMDB posters for the best-known films that have none yet. Only for a site without ads (see site_mode.py).

    TMDB_API_KEY=... python3 tools/fetch_tmdb_posters.py

Posters are the only thing Movi takes from TMDB. They are kept in tools/posters.json: one entry for every film id of the
core, "~/name.jpg" for a TMDB poster, a path or address for one from Wikimedia, "" for none. With ads on, the site
doesn't use the file at all. The key is free (themoviedb.org, Settings > API) and never goes into the website.
"""
import concurrent.futures as cf
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import site_mode

INDEX = site_mode.DOCS / "data" / "index.json"
KEY = os.environ.get("TMDB_API_KEY")

ctx = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE") or None)


def get(params):
    url = "https://api.themoviedb.org/3/search/movie?" + urllib.parse.urlencode({"api_key": KEY, "include_adult": "false", **params})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(url, timeout=20, context=ctx) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 500:
                time.sleep(2 + attempt * 2)
                continue
            raise
        except (urllib.error.URLError, TimeoutError):
            time.sleep(1 + attempt)
    return {"results": []}


def norm(s):
    return "".join(c for c in s.lower() if c.isalnum())


def find(title, year):
    def pick(results, strict):
        ok = [r for r in results if (int((r.get("release_date") or "0")[:4] or 0) == year if strict
                                     else abs(int((r.get("release_date") or "0")[:4] or 0) - year) <= 1)]
        for r in ok:
            if norm(title) in (norm(r.get("title", "")), norm(r.get("original_title", ""))):
                return r
        # Same title search and exact year: TMDB's top hit is almost always the film.
        return ok[0] if strict and ok else None

    hit = pick(get({"query": title, "primary_release_year": year}).get("results", []), True)
    return hit or pick(get({"query": title}).get("results", []), False)


def main():
    if site_mode.ads_client():
        sys.exit("The site has ads (docs/config.js), so it may not use TMDB posters.")
    if not KEY:
        sys.exit("Set TMDB_API_KEY")
    films = json.loads(INDEX.read_text(encoding="utf-8"))["films"]
    posters = json.loads(site_mode.POSTERS.read_text(encoding="utf-8"))
    posters += [""] * (len(films) - len(posters))
    todo = [i for i, f in enumerate(films) if not posters[i] and f[1]]
    print(f"{len(films)} films, {len(todo)} without a poster", flush=True)

    def save():
        site_mode.POSTERS.write_text(json.dumps(posters, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    found = 0
    with cf.ThreadPoolExecutor(max_workers=16) as pool:
        futures = {pool.submit(find, films[i][0], films[i][1]): i for i in todo}
        for n, fut in enumerate(cf.as_completed(futures), 1):
            i = futures[fut]
            try:
                path = (fut.result() or {}).get("poster_path")
            except Exception as e:  # keep going; a re-run retries anything missing
                print("error", films[i][:2], e, flush=True)
                continue
            if path:
                posters[i] = "~" + path
                found += 1
            if n % 1000 == 0:
                save()
                print(f"{n}/{len(todo)}", flush=True)
    save()
    print(f"{found} posters found")
    site_mode.apply()


if __name__ == "__main__":
    main()
