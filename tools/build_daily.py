#!/usr/bin/env python3
"""Writes docs/data/daily.json: the five head-to-heads of the Daily Five for every day of a year.

    python3 tools/build_daily.py

{"days": [[ten film ids], ...364], "special": {"12-25": [ten film ids], ...}}

Day 1 is Friday 25 December 2026 (docs/js/play.js counts the days and names the themes); after 364 days it starts
again, so a weekday always has the same theme. The ids stand two by two: the first against the second, and so on.
They are written down rather than worked out in the browser, because two friends must get the same films whatever
version of the film data each of them has. So don't run this again without a reason: links that people have already
sent would show other films. To go on after a year, add days at the end.
"""
import json
import random
import re
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "docs" / "data"
WEEKS = 52

# Films nearly everybody has heard of. A year in brackets where several films have the name; otherwise the best-known one.
THEMES = [
    ("Horror", """The Shining; Alien; The Exorcist; Halloween (1978); A Nightmare on Elm Street (1984); Scream (1996); Get Out; Hereditary;
        Midsommar; It (2017); The Conjuring; Insidious; Saw; The Ring; The Blair Witch Project; Psycho (1960); Jaws; The Sixth Sense; The Others;
        A Quiet Place; Us; The Babadook; It Follows; The Witch; Paranormal Activity; Final Destination; The Silence of the Lambs; Carrie (1976);
        Poltergeist (1982); The Thing (1982); The Fly (1986); Friday the 13th (1980); Child's Play (1988); Candyman (1992); Annabelle; The Nun; Smile;
        Barbarian; Nope; M3GAN; 28 Days Later; Dawn of the Dead (2004); Shaun of the Dead; Zombieland; The Cabin in the Woods; The Birds; Rosemary's Baby;
        The Omen (1976); The Texas Chain Saw Massacre; I Know What You Did Last Summer (1997); Sinister; Split; Drag Me to Hell; Evil Dead II; Pet Sematary (1989);
        The Descent; The Mist; World War Z; I Am Legend; Black Swan; The Black Phone; Talk to Me; Train to Busan; Sleepy Hollow; The Invisible Man (2020)"""),
    ("Sci-fi and fantasy", """The Matrix; Inception; Interstellar; Blade Runner; Blade Runner 2049; Star Wars; The Empire Strikes Back; Return of the Jedi;
        Star Wars: The Force Awakens; Rogue One; Back to the Future; Back to the Future Part II; E.T. the Extra-Terrestrial; Jurassic Park; Avatar; Avatar: The Way of Water;
        Dune (2021); Dune: Part Two; Arrival; The Martian; Gravity; Edge of Tomorrow; District 9; Ex Machina; Her; The Terminator; Terminator 2: Judgment Day;
        Aliens; Predator; Total Recall (1990); RoboCop (1987); Minority Report; War of the Worlds (2005); Independence Day; Men in Black; The Fifth Element; Star Trek (2009);
        2001: A Space Odyssey; Close Encounters of the Third Kind; Planet of the Apes (1968); Dawn of the Planet of the Apes; Donnie Darko; Everything Everywhere All at Once; Tenet;
        The Lord of the Rings: The Fellowship of the Ring; The Lord of the Rings: The Two Towers; The Lord of the Rings: The Return of the King; The Hobbit: An Unexpected Journey;
        Harry Potter and the Philosopher's Stone; Harry Potter and the Chamber of Secrets; Harry Potter and the Prisoner of Azkaban; Harry Potter and the Goblet of Fire;
        Harry Potter and the Deathly Hallows – Part 2; The Hunger Games; The Hunger Games: Catching Fire; The Princess Bride; Pan's Labyrinth; Edward Scissorhands; The Truman Show;
        Eternal Sunshine of the Spotless Mind; A.I. Artificial Intelligence; Wall-E; Mad Max: Fury Road; Twilight; Labyrinth (1986)"""),
    ("Classics", """The Godfather; The Godfather Part II; Casablanca; Citizen Kane; Gone with the Wind; The Wizard of Oz; Singin' in the Rain; Vertigo; Rear Window;
        North by Northwest; 12 Angry Men; Some Like It Hot; The Apartment; Sunset Boulevard; Breakfast at Tiffany's; Roman Holiday; Lawrence of Arabia; Dr. Strangelove;
        The Good, the Bad and the Ugly; Once Upon a Time in the West; Butch Cassidy and the Sundance Kid; The Graduate; The Sound of Music; Mary Poppins; West Side Story (1961);
        Taxi Driver; One Flew Over the Cuckoo's Nest; Chinatown; Apocalypse Now; Rocky; Jaws; Star Wars; Annie Hall; Grease; Saturday Night Fever; The Sting;
        A Clockwork Orange; Raging Bull; The Shining; Scarface; Raiders of the Lost Ark; Gandhi; Amadeus; Platoon; Full Metal Jacket; Die Hard; Dirty Dancing; Top Gun;
        The Breakfast Club; Ferris Bueller's Day Off; Ghostbusters; Back to the Future; E.T. the Extra-Terrestrial; Stand by Me; When Harry Met Sally...; Dead Poets Society;
        Rain Man; The Karate Kid; Indiana Jones and the Last Crusade; Footloose; Seven Samurai; To Kill a Mockingbird; It's a Wonderful Life; Psycho (1960); Goldfinger"""),
    ("Blockbusters", """Titanic; Avatar; The Avengers (2012); Avengers: Infinity War; Avengers: Endgame; Iron Man; Black Panther; Guardians of the Galaxy; Thor: Ragnarok; Spider-Man (2002);
        Spider-Man 2; Spider-Man: No Way Home; Spider-Man: Homecoming; The Dark Knight; Batman Begins; The Dark Knight Rises; The Batman; Joker; Wonder Woman; Man of Steel; Deadpool;
        Deadpool & Wolverine; Logan; X-Men; X2; Jurassic Park; Jurassic World; Top Gun: Maverick; Mission: Impossible; Mission: Impossible – Fallout; Casino Royale (2006); Skyfall;
        The Bourne Identity; John Wick; Mad Max: Fury Road; Gladiator; Pirates of the Caribbean: The Curse of the Black Pearl; Pirates of the Caribbean: Dead Man's Chest; King Kong (2005); Godzilla (2014);
        Transformers; The Fast and the Furious; Fast Five; Furious 7; Die Hard with a Vengeance; Speed; The Rock; Armageddon; Independence Day; Twister; The Day After Tomorrow; 300;
        Troy; The Last Samurai; The Mummy (1999); National Treasure; Sherlock Holmes (2009); Ocean's Eleven; Barbie; Oppenheimer; Dune: Part Two; Dunkirk; Kill Bill: Volume 1; Suicide Squad; Aquaman"""),
    ("Animation", """Toy Story; Toy Story 2; Toy Story 3; Finding Nemo; Finding Dory; Up; Wall-E; Ratatouille; The Incredibles; Incredibles 2; Monsters, Inc.; Monsters University; Inside Out;
        Inside Out 2; Coco; Soul; Cars; Brave; A Bug's Life; Turning Red; Luca; Shrek; Shrek 2; Puss in Boots: The Last Wish; Kung Fu Panda; Kung Fu Panda 2; How to Train Your Dragon; Madagascar;
        Megamind; Despicable Me; Minions; Ice Age; Rio; Frozen; Frozen II; Moana; Encanto; Zootopia; Big Hero 6; Tangled; Wreck-It Ralph; The Lion King (1994); Aladdin (1992); Beauty and the Beast (1991);
        The Little Mermaid (1989); Mulan (1998); Pocahontas; Tarzan (1999); Hercules (1997); Lilo & Stitch; Snow White and the Seven Dwarfs; Pinocchio (1940); Bambi; Dumbo; The Jungle Book (1967);
        One Hundred and One Dalmatians; Spirited Away; My Neighbor Totoro; Howl's Moving Castle; Princess Mononoke; Spider-Man: Into the Spider-Verse; Spider-Man: Across the Spider-Verse;
        The Lego Movie; Coraline; The Nightmare Before Christmas; Chicken Run; The Iron Giant; The Super Mario Bros. Movie; The Simpsons Movie; Fantastic Mr. Fox"""),
    ("Crime and thrillers", """Pulp Fiction; Reservoir Dogs; Goodfellas; The Godfather; Casino; Heat; The Departed; Scarface; The Silence of the Lambs; Seven; Zodiac; Gone Girl; Fight Club; Prisoners;
        Memento; The Prestige; Shutter Island; The Usual Suspects; L.A. Confidential; Fargo; No Country for Old Men; The Big Lebowski; Catch Me If You Can; The Wolf of Wall Street; American Psycho;
        American Gangster; Training Day; Taken; Drive; Baby Driver; Nightcrawler; Knives Out; Glass Onion: A Knives Out Mystery; Murder on the Orient Express (2017); Ocean's Eleven; Snatch;
        Lock, Stock and Two Smoking Barrels; Trainspotting; Léon: The Professional; City of God; Parasite; Oldboy (2003); The Fugitive; Basic Instinct; Fatal Attraction; Misery; Primal Fear;
        The Girl with the Dragon Tattoo (2011); Now You See Me; Inside Man; Sicario; The Town; Mystic River; Jackie Brown; Donnie Brasco; The Untouchables; Inglourious Basterds; Django Unchained;
        Once Upon a Time in Hollywood; Joker; Uncut Gems; Panic Room; Collateral; Enemy of the State; The Truman Show; The Game"""),
    ("Comedies", """Superbad; The Hangover; Bridesmaids; Step Brothers; Anchorman: The Legend of Ron Burgundy; Mean Girls; Clueless; Legally Blonde; Bring It On; The Devil Wears Prada; Crazy, Stupid, Love;
        10 Things I Hate About You; Notting Hill; Love Actually; Four Weddings and a Funeral; Pretty Woman; Sleepless in Seattle; You've Got Mail; My Big Fat Greek Wedding; Bridget Jones's Diary; La La Land;
        Barbie; Crazy Rich Asians; Groundhog Day; Home Alone; Mrs. Doubtfire; Dumb and Dumber; Ace Ventura: Pet Detective; The Mask; Liar Liar; Bruce Almighty; Elf; Zoolander; Meet the Parents;
        Wedding Crashers; Dodgeball: A True Underdog Story; Tropic Thunder; Hot Fuzz; Shaun of the Dead; Borat; Ted; 21 Jump Street; We're the Millers; Horrible Bosses; Game Night; The 40-Year-Old Virgin; Knocked Up;
        Forgetting Sarah Marshall; Pineapple Express; School of Rock; Napoleon Dynamite; Little Miss Sunshine; Juno; Lady Bird; The Grand Budapest Hotel; Airplane!; Ghostbusters; Big; Ferris Bueller's Day Off;
        The Big Lebowski; Austin Powers: International Man of Mystery; American Pie; White Chicks; Scary Movie; Jumanji: Welcome to the Jungle; Night at the Museum; Free Guy; Happy Gilmore; Rush Hour; Paddington 2"""),
]
SPECIAL = {
    "12-24": [("The Polar Express", 2004), ("Arthur Christmas", 2011), ("Elf", 2003), ("The Santa Clause", 1994), ("Gremlins", 1984), ("Bad Santa", 2003), ("The Muppet Christmas Carol", 1992), ("A Christmas Carol", 2009), ("Love Actually", 2003), ("The Holiday", 2006)],
    "12-25": [("Home Alone", 1990), ("Elf", 2003), ("Die Hard", 1988), ("Gremlins", 1984), ("The Nightmare Before Christmas", 1993), ("The Polar Express", 2004), ("It's a Wonderful Life", 1946), ("Miracle on 34th Street", 1947), ("Home Alone 2: Lost in New York", 1992), ("The Santa Clause", 1994)],
}


def main():
    raw = json.loads((DATA / "index.json").read_text(encoding="utf-8"))
    genres, films = raw["genres"], raw["films"]
    draw = random.Random(20261225)

    named = {}
    for i, (title, year, _g, pop, *_r) in enumerate(films):
        for t in {title, *(_r[0] if _r and _r[0] else [])}:
            named.setdefault(t.lower(), []).append((title != t, -pop, i, year))

    def pool(text):
        ids, lost = [], []
        for name in (n.strip() for n in " ".join(text.split()).split(";")):
            m = re.fullmatch(r"(.+) \((\d{4})\)", name)
            hits = sorted(h for h in named.get((m[1] if m else name).lower(), []) if not m or abs(h[3] - int(m[2])) <= 1)
            (ids if hits and hits[0][1] <= -20 else lost).append(hits[0][2] if hits and hits[0][1] <= -20 else name)
        if lost:
            print("  not found:", "; ".join(lost))
        return sorted(set(ids))

    weeks = []
    for name, rule in THEMES:
        ids = pool(rule)
        assert len(ids) >= 60, (name, len(ids))
        used, days, deck = set(), [], []
        while len(days) < WEEKS:
            # The deck goes round, so a film comes back only after all the others of its theme.
            while len(deck) < 10:
                more = [i for i in ids if i not in deck]
                draw.shuffle(more)
                deck += more
            ten = sorted(deck[:10], key=lambda i: -films[i][3] + draw.gauss(0, 9))        # (about equally well known against each other)
            pairs = [ten[k:k + 2] for k in range(0, 10, 2)]
            if any(frozenset(p) in used for p in pairs):
                draw.shuffle(deck)
                continue
            deck = deck[10:]
            used |= {frozenset(p) for p in pairs}
            draw.shuffle(pairs)
            days.append([i for p in pairs for i in draw.sample(p, 2)])
        weeks.append(days)
        print(f"{name}: {len(ids)} films")
    days = [weeks[d % 7][d // 7] for d in range(WEEKS * 7)]

    by_name = {(t, y): i for i, (t, y, *_r) in reversed(list(enumerate(films)))}
    special = {day: [by_name[f] for f in ten] for day, ten in SPECIAL.items()}
    (DATA / "daily.json").write_text(json.dumps({"days": days, "special": special}, separators=(",", ":")), encoding="utf-8")
    for d in range(7):
        print(THEMES[d][0], " | ".join(f"{films[days[d][k]][0]} / {films[days[d][k + 1]][0]}" for k in range(0, 10, 2)))


main()
