"""Takes page code that came along from Wikipedia and Wikidata out of the film data: a title such as
"Naked Gun .mw-parser-output .frac{white-space:nowrap}...33+1⁄3" becomes "Naked Gun 33⅓", a "description" that only
points to another article ("For the 1989 film see ...") goes, and the site shows the article's opening instead.

    python3 tools/film_text.py          cleans the files in docs/data
    python3 tools/film_text.py --check  only says what it would change (0 when nothing)

build_catalogue.py cleans everything it writes with the same function. No film is added, removed or given another number.
"""
import html
import json
import pathlib
import re
import sys

DATA = pathlib.Path(__file__).resolve().parent.parent / "docs" / "data"
STYLES = re.compile(r"\s*\.mw-parser-output [^{}]*\{[^{}]*\}")
TAG = re.compile(r"<br ?/?>|</?(?:i|b|em|strong|small|sup|sub|span|nowiki)(?: [^<>]*)?/?>", re.I)
# Titles that end in something in square brackets that isn't part of the title.
BRACKETS = {"Dachau [3]", "Teddy Bears At Play [1959]", "Australia Now [1965]"}
NO_PLOT = re.compile(r"^\(?For (?:the|other)\b.{0,140}?\b(?:please )?see\b|^\{\{|\]\]$", re.S)


def name(s):
    """A title or a person's name."""
    if s in BRACKETS:
        s = s[:s.rindex(" [")]
    if STYLES.search(s):
        s = STYLES.sub(" ", s).replace("33+1⁄3", "33⅓")
    s = TAG.sub(" ", s) if TAG.search(s) else s
    s = html.unescape(s) if re.search(r"&(?:#\d+|[a-z]+);", s) else s
    s = s.replace("[[", "").replace("]]", "")
    return re.sub(r" {2,}", " ", s).strip()


def plot(s):
    """A film's description, or nothing when it is about another article."""
    if not s or NO_PLOT.search(s):
        return ""
    return re.sub(r" \(\)(?= )", "", s)


def names(value):
    return [name(x) for x in value] if isinstance(value, list) else value


def index_row(row):
    """[title, year, genres, fame, other titles?, ...] in index.json and at the end of a film file's row."""
    row[0] = name(row[0])
    if len(row) > 4:
        row[4] = names(row[4])
    return row


def film_row(row):
    """[cast, plot, article, directors, countries, minutes, credit, ...index_row]"""
    row[0], row[1], row[3] = names(row[0]), plot(row[1]), names(row[3])
    return row[:7] + index_row(row[7:])


def find_row(row):
    """[id, title, year, genres, fame, other titles?, ...], or [id, names] for a film of the core"""
    return [row[0], names(row[1])] if isinstance(row[1], list) else row[:1] + index_row(row[1:])


def more_row(row):
    """[title, year, genres, fame, other titles, article, cast, ...]"""
    index_row(row)
    if len(row) > 6:
        row[6] = names(row[6])
    return row


def start_row(row):
    """[id, title, year, genres, fame, other titles?, ...]"""
    return find_row(row)


def clean(path, data):
    """The same data without page code; `path` is relative to docs/data."""
    if path == "index.json":
        return {**data, "films": [index_row(r) for r in data["films"]]}
    if path == "start.json":
        return {**data, "films": [start_row(r) for r in data["films"]]}
    kind = path.split("/")[0]
    row = {"film": film_row, "find": find_row, "more": more_row}.get(kind)
    return [row(r) for r in data] if row and path != "find/index.json" else data


def main():
    check, n = "--check" in sys.argv, 0
    for f in [DATA / "index.json", DATA / "start.json", *sorted(DATA.glob("film/*.json")), *sorted(DATA.glob("more/*.json")), *sorted(DATA.glob("find/*.json"))]:
        old = f.read_text(encoding="utf-8")
        path = f.relative_to(DATA).as_posix()
        new = json.dumps(clean(path, json.loads(old)), ensure_ascii=False, separators=(",", ":"))
        if new == old:
            continue
        n += 1
        print("cleaned" if not check else "not clean", path)
        if not check:
            f.write_text(new, encoding="utf-8")
    if check and n:
        raise SystemExit(f"{n} files hold page code: run python3 tools/film_text.py")


if __name__ == "__main__":
    main()
