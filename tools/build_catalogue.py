#!/usr/bin/env python3
"""Build Movi's film catalogue (docs/data) from Wikidata, adding new films without touching old ids.

    python3 tools/fetch_wikidata_films.py CACHE        # 1. every film on Wikidata (about an hour; resumable)
    python3 tools/fetch_commons_credits.py CACHE       # 2. licence and author of the free images (slow; run it again to go on)
    python3 tools/build_catalogue.py CACHE             # 3. this script (a few minutes, no network)
    python3 tools/build_lists.py                       # 4. the list pages

A film's id is its position in the catalogue, and members' rankings are saved by id, so ids never change:
tools/film_ids.txt holds the Wikidata item of every id, one per line ("-" when unknown), and a later run only adds
lines at the end. The first films (the "core", `core` in index.json) are downloaded when the site opens, so that
browsing and search work at once. All others are read in small pieces when somebody needs them:

  data/index.json      genres, sizes, and the core films: [title, year, genres, popularity, other names]
  data/film/N.json     50 core films a file: [cast, plot, Wikipedia article, directors, countries, minutes, image credit,
                       title, year, genres, popularity, other names], so that a link to a film needs this file only
  data/art.json        core films with a free image: {id: image}
  data/more/N.json     the other films, 250 a file: [title, year, genres, Wikipedia languages, other names, image,
                       cast, description, Wikipedia article, directors, countries, minutes, image credit]
  data/find/N.json     search index of the other films (and of core films' original titles), split alphabetically:
                       [id, title, year, genres, Wikipedia languages, other names, image] for every word of a title;
                       data/find/index.json has the first word of each file

An image is "<kind><size><Commons path>": kind p (a poster) or i (another picture of the film), size 1 to 3 for how
large it is. A Wikipedia article is the text, or 1, 2, 3 for "title", "title (film)", "title (year film)", or 0.
"""
import datetime
import hashlib
import json
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from urllib.parse import unquote

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film_text  # noqa: E402
from wikidata_cache_reader import read_films, read_labels, read_names, years_of  # noqa: E402

DATA = os.path.join(os.path.dirname(HERE), "docs", "data")
IDS = os.path.join(HERE, "film_ids.txt")
COMMONS_POSTERS = os.path.join(HERE, "commons_posters.json")   # {film id: poster file on Commons} for films whose Wikidata entry names none
CORE_SHARD, MORE_SHARD = 50, 250
CORE_LINKS = 15             # first build only: new films with this many Wikipedia languages joined the core
FIND_FILE = 1100            # films per search file, about 60 KB
MIN_MINUTES, MAX_MINUTES = 1, 900

# ------------------------------------------------------------------ what counts as a film
# Kinds of item that Wikidata files under "film" but nobody ranks as one. An item of one of these kinds is left out
# unless it is also filed as an ordinary film.
NOT_FILMS = set("""Q10590726 Q193977 Q18011172 Q113687694 Q735478 Q653916 Q1030329 Q854995 Q64100970 Q677466 Q78331840 Q138511811
Q1869909 Q110940888 Q11997526 Q20871935 Q2561317 Q135221488 Q622550 Q18156020 Q1464369 Q138337574 Q548206 Q3585697 Q20183934 Q26225677
Q29226975 Q423504 Q4579035 Q547760 Q26225765 Q108387267 Q1662452 Q106772852 Q18648407 Q87000729 Q140722343 Q89928742 Q140723394 Q636526
Q643873 Q8192124 Q245056 Q14875859 Q128696755 Q140722491 Q140723383 Q186563 Q1147986 Q63208582 Q104880835 Q138796945 Q131857061 Q142217527
Q110996780 Q133157742 Q140723179 Q1251417 Q3566966 Q240862 Q914242 Q66503284 Q104374079""".split())
TV_SPECIAL = {"Q1261214", "Q104775758", "Q123126551", "Q137659386"}   # only the ones Wikipedia has an article on
ADULT = re.compile(r"porn|hentai|\bsex film|erotica\b|sex tape|adult video|\bAV\b", re.I)
# Left in the catalogue (a film's id must keep its film) but with no popularity, so that nothing suggests them: adult
# films, and the propaganda films of Nazi Germany.
NAZI = re.compile(r"\bpropaganda\b|Leni Riefenstahl|antisemitic", re.I)
NEWSREEL = re.compile(r"newsreel|news cinema", re.I)

GENRE_RULES = [(re.compile(p, re.I), g) for p, g in [
    (r"superhero", ["Superhero"]), (r"animat|anime|cartoon|stop.motion|claymation|puppet", ["Animated"]), (r"horror|slasher|zombie|vampire|splatter|giallo|werewolf", ["Horror"]),
    (r"slasher", ["Slasher"]), (r"science fiction|sci-fi|cyberpunk|dystopian|post-apocalyptic|kaiju|mecha|space opera|time.travel", ["Science Fiction"]),
    (r"\bwestern\b", ["Western"]), (r"musical|dance film|opera film|concert film|music-themed|filmi|rock music film", ["Musical"]),
    (r"\bwar\b|\banti-war\b|partisan film|world war", ["War"]), (r"(?<!neo-)\bnoir\b", ["Noir"]), (r"neo-noir", ["Crime", "Thriller"]), (r"fantasy|fairy ?tale|sword and sorcery|wuxia", ["Fantasy"]),
    (r"sport|boxing|football film|baseball|basketball|racing|wrestling|hockey|surf", ["Sports"]), (r"(?<!pseudo-)documentary", ["Documentary"]),
    (r"docudrama|docufiction", ["Drama"]), (r"mockumentary", ["Comedy"]), (r"comedy|parody|slapstick|screwball|farce|comedia", ["Comedy"]), (r"satir", ["Satire"]),
    (r"drama|tragedy|melodrama|coming-of-age|bildungsroman", ["Drama"]), (r"romance|romantic|love story", ["Romance"]), (r"martial arts|kung fu|karate|samurai|jidaigeki|chanbara|wuxia|ninja", ["Martial Arts"]),
    (r"\baction\b|poliziottesco|girls with guns", ["Action"]), (r"thriller|suspense", ["Thriller"]), (r"crime|gangster|heist|yakuza|mafia|police|vigilante|prison|hood film", ["Crime"]),
    (r"mystery|detective|whodunit|giallo", ["Mystery"]), (r"\bspy\b|espionage", ["Spy"]), (r"adventure|swashbuckler|pirate film|treasure hunt|jungle", ["Adventure"]),
    (r"biograph|biopic", ["Biography"]), (r"histor|period|peplum|sword-and-sandal|medieval|costume|epic film|jidaigeki", ["Historical"]), (r"family film|children", ["Family"]),
    (r"supernatural|ghost|paranormal|satanic", ["Supernatural"]), (r"teen|coming-of-age|high school", ["Teen"]), (r"disaster", ["Disaster"]), (r"politic|propaganda", ["Political"]),
    (r"independent film", ["Independent"]), (r"\bsilent\b", ["Silent"]), (r"short film|short documentary", ["Short"]),
]]
# Genres that say the most about a film come first, since cards show only the first two.
DEFINING = ["Animated", "Superhero", "Documentary", "Horror", "Science Fiction", "Western", "Musical", "War", "Noir", "Fantasy", "Sports"]
ANIMATED_KINDS = {"Q202866", "Q17517379", "Q20650540", "Q220898", "Q117209498", "Q98807719", "Q123126551", "Q29168811", "Q123995798", "Q28968258", "Q18089587", "Q137927469", "Q17175676", "Q4765076", "Q104775758"}
SHORT_KINDS = {"Q24862", "Q17517379", "Q20667187", "Q117209498", "Q123995798", "Q121742706", "Q123995800"}
SILENT_KINDS = {"Q226730", "Q20667187"}
DOC_KINDS = {"Q93204", "Q121742706", "Q133731263", "Q4765076", "Q1760864", "Q2670855", "Q110593123"}

COUNTRY_RULES = [(re.compile(p), n) for p, n in [
    (r"^United States of America$", "United States"), (r"^(England|Scotland|Wales|Northern Ireland|Kingdom of Scotland|(United )?Kingdom of Great Britain.*|United Kingdom of .*)$", "United Kingdom"),
    (r"^(People's Republic of China|mainland China)$", "China"), (r"^Republic of China$", "Taiwan"), (r"^British Hong Kong$", "Hong Kong"),
    (r"^(Nazi Germany|Weimar Republic|German.*|West Germany|[Aa]llied-occupied Germany|Soviet occupation zone of Germany)$", "Germany"), (r"^Metropolitan France|French .* Republic$", "France"),
    (r"^(Kingdom of Italy|Italian .* Republic)$", "Italy"), (r"^Empire of Japan$", "Japan"), (r"^(Francoist Spain|Second Spanish Republic)$", "Spain"),
    (r"^(Republic of|Dominion of) India$|^British Raj$", "India"), (r"^(Republic of Ireland|Irish Free State)$", "Ireland"), (r"Iran$", "Iran"), (r"Egypt$|^United Arab Republic$", "Egypt"),
    (r"Brazil$", "Brazil"), (r"Austria$", "Austria"), (r"Bulgaria$", "Bulgaria"), (r"Romania", "Romania"), (r"Polish", "Poland"), (r"Hungar(y|ian)", "Hungary"), (r"Mongolian", "Mongolia"),
    (r"^Czechoslovak|Czech and Slovak|Czechoslovak Republic$", "Czechoslovakia"), (r"Bohemia and Moravia", "Czechoslovakia"), (r"Yugoslavia$|Serbs, Croats and Slovenes", "Yugoslavia"),
    (r"^Socialist Republic of (Slovenia|Macedonia|Croatia|Serbia|Montenegro|Bosnia and Herzegovina)$", "Yugoslavia"), (r"Soviet .*Republic$|Soviet Federative", "Soviet Union"), (r"^Russian (Empire|Republic)$", "Russia"),
    (r"^Kingdom of (the )?(Netherlands|Denmark|Norway|Sweden|Belgium|Greece|Serbia|Iraq)$", r"\2"), (r"^(People's Republic of Korea|First Republic of South Korea)$", "South Korea"),
    (r"Vietnam$", "Vietnam"), (r"^Ottoman Empire$", "Turkey"), (r"^Dutch East Indies$", "Indonesia"), (r"^Union of South Africa$", "South Africa"), (r"Albania$", "Albania"), (r"^Occupied Palestinian territory$", "Palestine"),
]]


def country_name(label):
    for rule, name in COUNTRY_RULES:
        m = rule.search(label)
        if m:
            return m.expand(name) if "\\" in name else name
    return label


# "2010 film", "1994 film directed by X": the site shows the year, country and director itself.
PLAIN_DESC = re.compile(r"^(?:\d{4} )?(?:\S+ ){0,6}?(?:film|movie|short|documentary|feature|program|programme|special)(?: \(?\d{4}\)?)?(?: (?:directed )?by .*| from \d{4}| of \d{4})?(?: \(\d{4}\))?\.?$", re.I)

SPECIAL_LETTERS = str.maketrans({"ł": "l", "ø": "o", "đ": "d", "ß": "ss", "æ": "ae", "œ": "oe", "þ": "th", "ð": "d", "ı": "i", "ħ": "h"})
STOP = set("the a an of and in to on at de la le el il der die das les los un une und et y di da do den det en i o as os".split())


def fold(s):
    """Lower case without accents, words of any alphabet. The same as `fold` in docs/js/tail.js: change both or neither."""
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not "\u0300" <= c <= "\u036f").lower().translate(SPECIAL_LETTERS)
    s = re.sub(r"['’ʻʼ`]", "", s).replace("&", " and ")
    return " ".join("".join(c if unicodedata.category(c)[0] in "LNM" else " " for c in s).split())


def words_to_index(names):
    out = []
    for n in names:
        ws = fold(n).split()
        keep = [w for w in ws if w not in STOP]
        out += keep or ws
    return list(dict.fromkeys(w[:24] for w in out))


def compact(s, limit=180):
    s = re.sub(r"\s+", " ", s or "").strip()
    return s if len(s) <= limit else s[:limit - 1].rstrip() + "…"


def key(title):
    return re.sub(r"[^a-z0-9]", "", title.lower().replace("&", "and")) or fold(title).replace(" ", "")


# Some items are filed under a kind of film, but their own description or title says that they are something else.
_WORDS = r"^(?:an? |the )?(?:(?!of\b|on\b|from\b|based\b|about\b|to\b|by\b|with\b|for\b)[\w'’./-]+,? ){0,5}"
EPISODE = re.compile(r"\bepisodes?\b|\bpilot of\b", re.I)
OTHER_THING = re.compile(_WORDS + r"(?:songs?|single|album|manga|video ?game|novel|music video|trailer|franchise|web series|"
                         r"(?:television|tv|anime|animated|drama|comedy|documentary)[ -]?series|sitcom|telenovela|film (?:series|franchise|trilogy))\b", re.I)
SAYS_FILM = re.compile(r"\b(?:film|movie|short|featurette|cartoon)s?\b(?! (?:series|franchise|trilogy|character|trailer))", re.I)
ABOUT_FILM = re.compile(r"^(?:soundtracks? (?:to|of|for|from)|production details)\b|\bMemory of the World inscription\b", re.I)
OTHER_TITLE = re.compile(r"^list of .*\bfilms\b|\bin popular culture$|\((?:franchise|novel|film series|soundtrack|video game|manga)\)$|\btrailer\]$|official trailer$", re.I)


def is_something_else(f, kinds):
    if ABOUT_FILM.search(f["desc"]) or OTHER_TITLE.search(f["title"]):
        return True
    episode = EPISODE.search(f["desc"])
    if SAYS_FILM.search(f["desc"]) or not (episode or OTHER_THING.search(f["desc"])):
        return False
    # One item can stand for a book and its film, or an album and its concert film: a director speaks for the film.
    return not (f.get("P57") and kinds & ({"Q11424", "Q24862", "Q202866"} if episode else {"Q11424", "Q24862", "Q202866", "Q506240"}))


def is_film(f, labels):
    kinds = set(f.get("P31", []))
    genres = [labels.get(g, "") for g in f.get("P136", [])]
    if any(ADULT.search(g) for g in genres) or kinds & {"Q3318957", "Q931552"}:
        return False
    if kinds and kinds <= NOT_FILMS:
        return False
    if kinds and kinds <= NOT_FILMS | TV_SPECIAL and not f["article"]:
        return False
    if not f["article"] and any(NEWSREEL.search(g) for g in genres):
        return False
    if is_something_else(f, kinds):
        return False
    return True


def genre_names(f, labels):
    kinds = set(f.get("P31", []))
    names = []
    for label in (labels.get(g, "") for g in f.get("P136", [])):
        for rule, gs in GENRE_RULES:
            if rule.search(label):
                names += [g for g in gs if g not in names]
    for ids, g in ((ANIMATED_KINDS, "Animated"), (DOC_KINDS, "Documentary"), (SILENT_KINDS, "Silent"), (SHORT_KINDS, "Short")):
        if kinds & ids and g not in names:
            names.append(g)
    return names


def order_genres(names, limit=4):
    names = [g for g in DEFINING if g in names] + [g for g in names if g not in DEFINING]
    tail = [g for g in names if g in ("Silent", "Short")]
    return ([g for g in names if g not in tail] + tail)[:limit]


def popularity(links):
    """Fame (how many Wikipedias cover the film) on the 0-100 scale the site sorts by. Hand-picked classics sit at 75-100."""
    for at, pop in ((100, 72), (80, 64), (65, 56), (50, 46), (40, 38), (30, 30), (22, 24), (18, 20)):
        if links >= at:
            return pop
    return 17


class People:
    """Cast lists on Wikidata have no order, so the best known actors go first: those in the most widely covered films."""

    def __init__(self, films, labels):
        self.labels, self.fame = labels, Counter()
        for f in films.values():
            for p in f.get("P161", []):
                self.fame[p] += f["links"] + 1

    def names(self, ids, limit, by_fame=False):
        if by_fame:
            ids = sorted(ids, key=lambda p: -self.fame[p])
        out = []
        for p in ids:
            n = self.labels.get(p)
            if n and n not in out:
                out.append(compact(n, 60))
            if len(out) == limit:
                break
        return out


def countries(f, labels):
    out = []
    for c in f.get("P495", []):
        n = country_name(labels.get(c, ""))
        if n and n not in out:
            out.append(n)
    return out[:3]


def minutes(f):
    vals = []
    for v in f.get("P2047", []):
        try:
            m = float(v)
        except ValueError:
            continue
        if MIN_MINUTES <= m <= MAX_MINUTES:
            vals.append(round(m))
    return vals[0] if vals else 0


def pictures_on_site():
    """{Commons file: (image, credit)} for every picture the site shows now, so that nothing has to be looked up twice."""
    load = lambda *p: json.load(open(os.path.join(DATA, *p), encoding="utf-8"))
    out, index, art = {}, load("index.json"), load("art.json")
    for n in range(0, len(index["films"]), index["shard"]):
        for k, row in enumerate(load("film", f"{n // index['shard']}.json")):
            if str(n + k) in art and len(row) > 6 and row[6]:
                out[art[str(n + k)][5:]] = (art[str(n + k)], row[6])
    if os.path.isdir(os.path.join(DATA, "more")):
        for name in os.listdir(os.path.join(DATA, "more")):
            out.update({row[5][5:]: (row[5], row[12]) for row in load("more", name) if len(row) > 12 and row[5] and row[12]})
    return out


# The title's lettering is no picture of a film: cut to the shape of a poster, only a few letters of it are left.
LOGO = re.compile(r"(?<!cata)(?<!dia)(?<!pro)(?<!mono)(?<!epi)(?<!deca)logo(?!n)|wordmark|schriftzug|lettering|letras|inter-?title|title[ _]?card|titel(?![a-z])|(?<!un)(?<!en)title", re.I)

# An upright picture is taken for the film's poster (and shown without a title) when its name says so; for old films
# also when nothing in the name says otherwise. All others, photographs mostly, get the title next to them.
POSTER = re.compile(r"poster|affiche|plakat|locandina|cartel|cartaz|plagát|plakát|juliste|lobby|handbill|program|ポスター|海报|海報|포스터|постер|плакат|афиш|pôster|\bads?\b|advert|herald", re.I)
PHOTO = re.compile(r"\b(in|at|on|during|costumes?|photo|still|set|premi\w+|cropped|scene|portrait|theat(er|re)|museum)\b", re.I)


def file_path(name):
    name = name.replace(" ", "_")
    return name[:1].upper() + name[1:]


def image(f, commons, shown, poster=None, year=0):
    """(image, credit) for the film's free picture, or (0, 0). `shown`: pictures_on_site(); `poster`: its file name in
    tools/commons_posters.json."""
    for prop, files in (("P3383", f.get("P3383", [])), ("", [poster] if poster else []), ("P18", f.get("P18", []))):
        for name in files[:1]:
            if prop != "P3383" and LOGO.search(name):
                continue
            if name not in commons and file_path(name) in shown:
                return shown[file_path(name)]
            lic, who, w, h = commons.get(name, ["", "", 0, 0])
            ext = name.lower().rsplit(".", 1)[-1]
            if not lic or not w or not h or w < 180 or ext not in ("jpg", "jpeg", "png", "gif") or len(name.encode()) > 150:
                continue
            if prop != "P3383" and w / h > (2 if ext in ("png", "gif") else 3):     # lettering again, mostly, or a thin strip
                continue
            path = file_path(name)
            md5 = hashlib.md5(path.encode()).hexdigest()
            words = path.replace("_", " ")
            kind = "p" if prop == "P3383" and h > w or 1.32 <= h / w <= 1.62 and (POSTER.search(words) or 0 < year < 1965 and not PHOTO.search(words)) else "i"
            size = 3 if w > 500 else 2 if w > 330 else 1
            return f"{kind}{size}{md5[:2]}/{path}", [lic, who]
    return 0, 0


def article_code(title, year, article):
    if not article:
        return 0
    for code, form in ((1, title), (2, f"{title} (film)"), (3, f"{title} ({year} film)")):
        if article == form:
            return code
    return article


# "(film)", "(1979 फ़िल्म)", "(film, 1972)", "(TV Movie 1970)": how Wikipedias in many languages tell a film from its namesakes
FILM_WORD = r"\bfilm|movie|filem|phim|ταινία|^(TV |Video )\d{4}|película|filmas|elokuva|emisija|фильм|фільм|філм|филм|ֆիլմ|ფილმი|فیلم|فيلم|فلم|映画|电影|電影|영화|फ़िल्म|फिल्म|सिनेमा|चित्रपट|संकिपा|సినిమా|திரைப்படம்|ചലച്ചിത്രം|চলচ্চিত্র|ภาพยนตร์|סרט"
SERIES = re.compile(r"\((TV series|TV drama|television series|music video|sinetron|телесериал|мультсериал|مجموعه تلویزیونی|سریال|סדרת טלוויזיה)[^()]*\)$", re.I)
SUFFIX = re.compile(r"\s*[(（]([^()（）]*)[)）]$")


def split_suffix(title):
    """(title without such a suffix, year named in it or 0)"""
    m = SUFFIX.search(title)
    if not m or not (re.search(FILM_WORD, m[1], re.I) or re.fullmatch(r"\d{4}", m[1])) or not title[:m.start()].strip():
        return title, 0
    y = re.search(r"\d{4}", m[1])      # any script's digits
    y = int(y[0]) if y else 0
    return title[:m.start()].strip(), y if 1880 <= y <= datetime.date.today().year + 6 else 0


def title_of(f, names):
    """English name, then the original title, then a name in another language (Latin letters first); and the year if it names one."""
    original = [t for t, _ in f.get("P1476", []) if re.search(r"\w", t)]
    for t in [f["title"], *original, *sorted(names, key=lambda n: not re.search(r"[A-Za-z]{2}", n))]:
        t = compact(t, 200)
        if re.search(r"\w", t):
            t, year = split_suffix(t)
            return t, year
    return "", 0


def other_names(title, f, limit=2):
    seen, out = {key(title)}, []
    for t, _ in f.get("P1476", []):
        t = split_suffix(compact(t, 80))[0]
        if key(t) and key(t) not in seen:
            seen.add(key(t))
            out.append(t)
    return out[:limit]


def year_of(f):
    ys = years_of(f)
    if ys:      # the first date, unless it is well off the year the description names and that year is on record too
        named = [int(y) for y in re.findall(r"\b(?:18[89]|19\d|20[0-2])\d\b", f["desc"])][:1]
        return named[0] if named and named[0] in ys and abs(named[0] - ys[0]) > 1 else ys[0]
    for text in (f["article"], f["desc"]):
        m = re.search(r"\b(18[89]\d|19\d\d|20[0-2]\d)\b", text)
        if m:
            return int(m[1])
    return 0


# Where Wikidata is plainly wrong. The better place to correct these is Wikidata itself; then the line can go.
CORRECTIONS = {
    "Q1167592": {"P495": ["Q30"]},                              # Jungle Book (1942), made in Hollywood, not India
    "Q842306": {"P136": ["Q157394", "Q842256", "Q25110269"]},   # Saludos Amigos, a cartoon revue, not a documentary
}


def match_core(core, details, films, labels):
    """[qid or None] for the core films: by Wikipedia article, then by title and year when the cast or director agrees."""
    by_article = {f["article"]: q for q, f in films.items() if f["article"]}
    out, used = [], set()
    for row, d in zip(core, details):
        q = by_article.get(unquote(d[2]).replace("_", " ")) if d[2] else None
        out.append(q if q not in used else None)
        used.add(q)
    pool = defaultdict(list)
    for q, f in films.items():
        if q not in used:
            for y in set(years_of(f)):
                pool[key(f["title"]), y].append(q)
    for i, q in enumerate(out):
        if q:
            continue
        title, year = core[i][0], core[i][1]
        near = [c for dy in (0, -1, 1) for c in pool.get((key(title), year + dy), []) if c not in used]
        near = list(dict.fromkeys(near))
        cast = {n.lower() for n in details[i][0]}
        same = [c for c in near if cast & {(labels.get(p) or "").lower() for p in films[c].get("P161", [])}]
        # no shared actor on record: take it only when it is the one film of that name and year and nothing contradicts it
        pick = same[0] if same else near[0] if len(near) == 1 and (not cast or not films[near[0]].get("P161")) else None
        if pick:
            out[i] = pick
            used.add(pick)
    return out


def film_row(details, core):
    """A row of data/film: seven details, then what index.json says about the film."""
    return [*details, *[0] * (7 - len(details)), *core]


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    cache = sys.argv[1]
    films, labels, names = read_films(cache), read_labels(cache), read_names(cache)
    for q, facts in CORRECTIONS.items():
        if q in films:
            films[q].update(facts)
    commons = json.load(open(os.path.join(cache, "commons.json"), encoding="utf-8"))
    shown = pictures_on_site()
    print(f"{len(films)} items on Wikidata", flush=True)
    load = lambda *p: json.load(open(os.path.join(DATA, *p), encoding="utf-8"))
    index = load("index.json")
    genres, core = index["genres"], index["films"]
    n_core = len(core)
    details = [row for n in range((n_core + CORE_SHARD - 1) // CORE_SHARD) for row in ([*r[:7]] for r in load("film", f"{n}.json"))]
    assert len(details) == n_core
    people = People(films, labels)

    # ---- which Wikidata item each id is
    ids = [None if x == "-" else x for x in open(IDS).read().split()] if os.path.exists(IDS) else []
    first = len(ids) <= n_core
    old_tail = {}
    if len(ids) > n_core:   # rows of the last build, for films that Wikidata has merged or deleted since
        for n in range((len(ids) - n_core + MORE_SHARD - 1) // MORE_SHARD):
            for k, row in enumerate(load("more", f"{n}.json")):
                old_tail[n_core + n * MORE_SHARD + k] = row
    if not ids:
        ids = match_core(core, details, films, labels)
        print(f"{sum(bool(q) for q in ids)} of {n_core} core films found on Wikidata", flush=True)
    have = {q for q in ids if q}

    # ---- new films
    lost = Counter()
    twins = defaultdict(list)      # (title, year) -> directors of the films already in
    for i, q in enumerate(ids[:n_core]):
        f = films.get(q) if q else None
        for dy in (0,) if f else (-1, 0, 1):
            twins[key(core[i][0]), core[i][1] + dy].append(set(f.get("P57", [])) if f else None)
    for i, row in old_tail.items():     # None (merged or deleted on Wikidata): whatever has that title and year is it
        f = films.get(ids[i])
        twins[key(row[0]), row[1]].append(set(f.get("P57", [])) if f else None)
    fresh = []
    for q, f in films.items():
        if q in have:
            continue
        if not is_film(f, labels):
            lost["not a film for ranking"] += 1
            continue
        title, named = title_of(f, names.get(q, []))
        year = year_of(f) or named
        if SERIES.search(title):
            lost["a series or music video by its name"] += 1
            continue
        if not title or re.fullmatch(r"Q\d+", title):
            lost["no title"] += 1
            continue
        if not year and not f.get("P57") and not f["article"] and not f["links"]:
            lost["nothing but a title"] += 1
            continue
        fresh.append((-f["links"] if year else 0, not f["article"], int(q[1:]), q, title, year))
    fresh.sort()
    added = 0
    for *_, q, title, year in fresh:
        who = set(films[q].get("P57", []))
        k = (key(title), year)
        if any(d is None or (who and d & who) for d in twins.get(k, [])):
            lost["already in the catalogue"] += 1
            continue
        if year or who:
            twins[k].append(who)
        ids.append(q)
        added += 1
    print(f"{added} films added; left out: {dict(lost)}", flush=True)
    total = len(ids)

    if first:   # the best known of the new films belong with the ones that browsing and suggestions draw from
        for q in ids[n_core:]:
            f = films[q]
            if f["links"] < CORE_LINKS:
                break
            title, named = title_of(f, names.get(q, []))
            year = year_of(f) or named
            core.append([title, year, [genres.index(g) for g in order_genres(genre_names(f, labels))], popularity(f["links"]), *([a] if (a := other_names(title, f)) else [])])
            details.append([[], "", f["article"].replace(" ", "_")])
        print(f"{len(core) - n_core} of them join the core", flush=True)
        n_core = len(core)

    # ---- core films: what Wikidata adds to them
    art = {}
    posters = json.load(open(COMMONS_POSTERS, encoding="utf-8"))
    for i in range(n_core):
        f = films.get(ids[i]) if ids[i] else None
        row = details[i][:3]
        pic, credit = image(f or {}, commons, shown, posters.get(str(i)), core[i][1])
        if pic:
            art[i] = pic
        if f:
            if f["article"]:    # articles get renamed; Wikidata keeps up
                row[2] = f["article"].replace(" ", "_")
            if not row[0]:
                row[0] = people.names(f.get("P161", []), 8, True)
            row += [people.names(f.get("P57", []), 3), countries(f, labels), minutes(f), credit]
            while not row[-1] and len(row) > 3:
                row.pop()
            made_in = row[4] if len(row) > 4 else countries(f, labels)
            if any(ADULT.search(labels.get(g, "")) for g in f.get("P136", [])) or (1933 <= core[i][1] <= 1945 and made_in == ["Germany"] and NAZI.search(row[1] + " " + f["desc"])):
                core[i][3] = 0
            if not core[i][2]:
                core[i][2] = [genres.index(g) for g in order_genres(genre_names(f, labels))]
        elif credit:
            row += [[], [], 0, credit]
        details[i] = row

    # ---- the other films
    tail, rows_in_search = [], []
    stats = Counter()
    for i in range(n_core, total):
        f = films.get(ids[i])
        if not f:
            tail.append(old_tail[i])
            row = old_tail[i]
        else:
            title, named = title_of(f, names.get(ids[i], []))
            year = year_of(f) or named
            pic, credit = image(f, commons, shown, None, year)
            desc = compact(f["desc"], 200)
            if not desc or PLAIN_DESC.match(desc) or key(desc) == key(title):
                desc = 0
            row = [title, year, [genres.index(g) for g in order_genres(genre_names(f, labels))], f["links"], other_names(title, f) or 0, pic,
                   people.names(f.get("P161", []), 8, True) or 0, desc, article_code(title, year, f["article"]), people.names(f.get("P57", []), 3) or 0,
                   countries(f, labels) or 0, minutes(f), credit]
            while len(row) > 6 and not row[-1]:
                row.pop()
            tail.append(row)
        stats["image"] += bool(row[5])
        stats["article"] += len(row) > 8 and bool(row[8])
        stats["genre"] += bool(row[2])
        stats["no year"] += not row[1]
        rows_in_search.append((i, row[:6]))

    # ---- search files
    postings = []
    for i, row in rows_in_search:
        for w in words_to_index([row[0], *(row[4] or [])]):
            postings.append((w, -row[3], i))
    core_names = {}
    for i in range(n_core):   # core films under their original title ("Sen to Chihiro no kamikakushi")
        f = films.get(ids[i]) if ids[i] else None
        if not f:
            continue
        # The site's own index of the core reads Latin letters only: a name in another alphabet is always listed here.
        known = {fold(a) for a in [core[i][0], *(core[i][4] if len(core[i]) > 4 else [])] if re.search(r"[A-Za-z]", a)}
        extra = [t for t in other_names(core[i][0], f) if fold(t) and fold(t) not in known]
        if extra:
            core_names[i] = extra
            for w in words_to_index(extra):
                postings.append((w, -f["links"] - 100, i))
    postings.sort()
    files, starts, cur, seen, k = [], [], [], set(), 0
    row_of = lambda i: [i, core_names[i]] if i < n_core else [i, *tail[i - n_core][:6]]

    def close():
        nonlocal cur, seen
        if cur:
            files.append(cur)
        cur, seen = [], set()
    while k < len(postings):
        w = postings[k][0]
        end = k
        while end < len(postings) and postings[end][0] == w:
            end += 1
        group = [p[2] for p in postings[k:end]]
        if cur and len(cur) + len(group) > FIND_FILE:
            close()
        for i in group:
            if len(cur) >= FIND_FILE:      # a very common word ("love") fills several files, best known films first
                close()
            if not cur:
                starts.append(w)
            if i not in seen:
                seen.add(i)
                cur.append(row_of(i))
        k = end
    close()
    assert len(starts) == len(files)
    for f in files:
        for row in f:
            while len(row) > 5 and not row[-1]:
                row.pop()

    # ---- write
    written = hashlib.sha1()

    def dump(path, data):
        text = json.dumps(film_text.clean(path, data), ensure_ascii=False, separators=(",", ":"))
        full = os.path.join(DATA, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8") as f:
            f.write(text)
        written.update(text.encode())

    for sub in ("more", "find", "film"):
        d = os.path.join(DATA, sub)
        for f in os.listdir(d) if os.path.isdir(d) else []:
            os.remove(os.path.join(d, f))
    dump("index.json", {"genres": genres, "shard": CORE_SHARD, "more": MORE_SHARD, "total": total, "films": core})
    dump("art.json", art)
    for n in range(0, n_core, CORE_SHARD):
        dump(f"film/{n // CORE_SHARD}.json", [film_row(d, c) for d, c in zip(details[n:n + CORE_SHARD], core[n:n + CORE_SHARD])])
    for n in range(0, len(tail), MORE_SHARD):
        dump(f"more/{n // MORE_SHARD}.json", tail[n:n + MORE_SHARD])
    for n, rows in enumerate(files):
        dump(f"find/{n}.json", rows)
    dump("find/index.json", starts)
    written.update(open(os.path.join(HERE, "posters.json"), "rb").read())     # (site_mode.py makes data/pics from it: a change must reach returning visitors too)
    with open(IDS, "w") as f:
        f.write("\n".join(q or "-" for q in ids) + "\n")
    # A content hash in the data URLs lets browsers keep the files until a rebuild changes them.
    with open(os.path.join(os.path.dirname(DATA), "js", "data-version.js"), "w", encoding="utf-8") as f:
        f.write(f'// Written by tools/build_catalogue.py. Changes whenever the film data changes.\nexport const DATA_VERSION = "{written.hexdigest()[:12]}";\nexport const SIZE = {{ total: {total}, core: {n_core}, shard: {CORE_SHARD}, more: {MORE_SHARD} }};\n')
    print(f"{total} films ({n_core} core, {len(tail)} more), {len(files)} search files; free images: {len(art)} core, {stats['image']} more; "
          f"of the others {stats['article']} have an English article, {stats['genre']} a genre, {stats['no year']} no year")


if __name__ == "__main__":
    main()
