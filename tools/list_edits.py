"""Hand corrections to the film lists (used by build_lists.py).

The genres in the film data come from Wikidata and Wikipedia, which tag generously: Home Alone 2 counts as a mystery there
and Finding Nemo as a drama. OUT takes a film off a list where it doesn't belong; IN puts one on that was tagged too
narrowly. Each entry is a title, or (title, year) where one title belongs to several films.
"""
OUT = {
    "comedies-2026": ["Spider-Man: Brand New Day", "Moana"],
    "action-2026": ["Hoppers", "Moana", "Project Hail Mary"],
    "sci-fi-2026": ["Street Fighter"],
    "animated-2026": ["Niu Lai"],
    "dramas-2026": ["Avatar Aang: The Last Airbender"],
    "adventure-2026": ["Goat"],
    "fantasy-2026": ["Spider-Man: Brand New Day", "Coyote vs. Acme"],
    "thrillers-2025": ["Die My Love", "The Phoenician Scheme"],
    "comedies-2025": ["Sentimental Value", "One Battle After Another"],
    "sci-fi-2025": ["Sirāt"],
    "animated-2025": ["Gabby's Dollhouse: The Movie"],
    "dramas-2025": ["Jurassic World Rebirth", "Snow White", "Lilo & Stitch", "Ne Zha 2", "Mickey 17", "Den of Thieves 2: Pantera", "The Electric State", "Havoc", "Pillion"],
    "fantasy-2025": ["Superman", "Lilo & Stitch", "Plankton: The Movie"],
    "crime-2025": ["After the Hunt"],
    "thrillers-2024": ["Venom: The Last Dance", "Godzilla x Kong: The New Empire"],
    "comedies-2024": ["Emilia Pérez", "Challengers"],
    "sci-fi-2024": ["Kraven the Hunter"],
    "animated-2024": ["Sonic the Hedgehog 3", "Paddington in Peru", "Harold and the Purple Crayon"],
    "dramas-2024": ["Inside Out 2", "Mufasa: The Lion King", "The Wild Robot", "The Fall Guy", "Road House", "Carry-On"],
    "fantasy-2024": ["Argylle"],
    "musicals-2024": ["IF"],
    "thrillers-all-time": ["Interstellar", "Arrival", "Requiem for a Dream", "Oppenheimer"],
    "comedies-all-time": ["Spider-Man: Across the Spider-Verse", "Inglourious Basterds", "Django Unchained", "American Beauty", "Eternal Sunshine of the Spotless Mind", "Indiana Jones and the Last Crusade"],
    "action-all-time": ["Pulp Fiction", "Inglourious Basterds"],
    "dramas-all-time": ["Toy Story 3", "Ratatouille", "The Lion King", "Inside Out", "Finding Nemo", "Star Wars", "Spider-Man 2", "Logan", "The Dark Knight", "The Dark Knight Rises",
                        "Inglourious Basterds", "Django Unchained", "Interstellar", "Batman Begins", "Kill Bill: Volume 2", "Blade Runner"],
    "fantasy-all-time": ["Toy Story", "Toy Story 2", "Up", "Inside Out", "The Prestige", "The Truman Show", "The Hunger Games", "The Green Mile", "The Empire Strikes Back", "Return of the Jedi"],
    "crime-all-time": ["Guardians of the Galaxy", "Blade Runner"],
    "mysteries-all-time": ["2001: A Space Odyssey", "Requiem for a Dream", "Arrival", "Home Alone 2: Lost in New York", "Ocean's Twelve", "The Maze Runner", "The Bourne Ultimatum", "Dogville", "The Italian Job", "Cloud Atlas", "Eyes Wide Shut", "Blue Velvet"],
    "romance-all-time": ["Top Gun", "Mean Girls", "Bridesmaids"],
    "documentaries-all-time": ["Victory Through Air Power", "Caesar Must Die", "Zeitgeist: The Movie", "Earthlings", "Leaving Neverland"],
    "musicals-all-time": ["Whiplash", "Barbie", "Amadeus", "CODA", "Tár", "Elvis", "Bambi", "Rock Dog"],
    "spanish-movies": ["Room in Rome"],
    "british-movies": ["Shame"],
}
IN = {
    "sci-fi-2026": ["The Mandalorian and Grogu", "Masters of the Universe", "Supergirl"],
    "crime-2025": ["Wake Up Dead Man", "The Naked Gun", "The Accountant 2"],
}

# Running times that are wrong in the data; 0 shows none.
MINUTES = {("Beverly Hills Cop: Axel F", 2024): 0}
