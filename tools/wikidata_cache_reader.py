"""Reads the text files that tools/fetch_wikidata_films.py leaves in its cache folder."""
import datetime
import glob
import os
import re
import urllib.parse

ENTITY = "http://www.wikidata.org/entity/"
_ESC = re.compile(r'\\(.)')
_LIT = re.compile(r'^"(.*)"(?:@[\w-]+|\^\^<[^>]+>)?$', re.S)


def _text(cell):
    m = _LIT.match(cell)
    s = m[1] if m else cell
    return _ESC.sub(lambda e: {"t": "\t", "n": "\n", "r": ""}.get(e[1], e[1]), s) if "\\" in s else s


def _qid(cell):
    return cell[len(ENTITY) + 1:-1] if cell.startswith("<" + ENTITY) else ""


def _rows(path):
    with open(path, encoding="utf-8") as f:
        next(f, None)
        for line in f:
            yield line.rstrip("\n").split("\t")


def _files(cache, sub):
    return sorted(glob.glob(os.path.join(cache, sub, "*.tsv")), key=lambda p: int(os.path.basename(p)[:-4]))


def read_labels(cache):
    """{qid: name}, English first, then the name Wikidata uses in every language."""
    out = {}
    for path in _files(cache, "labels"):
        for q, en, mul in _rows(path):
            name = _text(en) or _text(mul)
            if name:
                out[_qid(q)] = name
    return out


def read_films(cache):
    """{qid: {title, desc, links, article, <property id>: [values]}}"""
    films = {}
    for path in _files(cache, "core"):
        for q, en, mul, desc, links, article in _rows(path):
            films[_qid(q)] = {"title": _text(en) or _text(mul), "desc": _text(desc), "links": int(_text(links) or 0), "article": _text(article)}
    for path in _files(cache, "props"):
        for q, p, v in _rows(path):
            f = films.get(_qid(q))
            if f is None or v.startswith("_:") or "/.well-known/genid/" in v:
                continue
            pid = p.rsplit("/", 1)[-1].rstrip(">")
            if v.startswith("<" + ENTITY):
                val = _qid(v)
            elif v.startswith("<"):
                val = urllib.parse.unquote(v[1:-1].rsplit("/", 1)[-1])
            elif pid == "P1476":
                m = re.search(r'"@([\w-]+)$', v)
                val = (_text(v), m[1] if m else "")
            else:
                val = _text(v)
            f.setdefault(pid, [])
            if val not in f[pid]:
                f[pid].append(val)
    return films


def years_of(film):
    out = []
    for d in film.get("P577", []):
        m = re.match(r"(\d{4})-", d)
        if m and 1870 <= int(m[1]) <= datetime.date.today().year + 6:
            out.append(int(m[1]))
    return sorted(out)


def read_names(cache):
    """{qid: [names in other languages]} for the films that have no English one."""
    out = {}
    for path in _files(cache, "names"):
        for q, name in _rows(path):
            out.setdefault(_qid(q), []).append(_text(name))
    return out
