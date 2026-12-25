# Faults and weak spots, worst first

Found on 24 December 2026 by using the site as a new visitor (iPhone and computer sizes) and by running the live-mode
code against the Firebase emulators. Speeds are for a mid-range phone (processor slowed 4x) on slow 4G (1.6 Mbit/s,
150 ms), first visit. Fixed in this order.

| # | Fault | What was seen | State |
|---|---|---|---|
| 1 | **A second phone or tab erases rankings.** Every ranking wrote the whole list as that page remembered it. | 4 films ranked on two phones, 3 left | fixed: each change is sent as a small step and merged with what the account holds |
| 2 | **Database down or no signal: a signed-in person looks signed out** and is offered "Create account". | Front page after 9 s, lists gone from view | fixed: the site opens with this browser's copy of the lists, or says plainly that the account can't be reached |
| 3 | **A save without signal says nothing and may be lost.** The Save button does nothing, ranking hangs on "Saving…", a note typed just before closing is dropped, an old page can blank a newer note. | No message after 3 s | fixed: a save is kept on the phone first and sent when it can be; a line says so while it waits |
| 4 | **A new visitor can't keep anything.** No Save on a film without an account, the film page tells guests "No one has ranked this yet" (not true, they just can't see it), and signing up from a film doesn't lead back to it. | | fixed: ranking and saving work without an account and move into one later |
| 5 | **A shared film link is slow.** It loads the list of 43,000 films and a whole Discover page behind the film. | 11.2 s, 1.3 MB + 470 KB of pictures | fixed: 1.9 s. The film comes first, from two small files; the page behind it is drawn when the film is closed |
| 6 | **Nothing to look at until 43,000 films have arrived.** | First poster after 7.2 s | fixed: first posters after 2.1 s. A file of 44 KB holds the 1,000 best-known films; the rest follows |
| 7 | **The phone's Back button leaves the page** when a film is open, instead of closing the film. | | fixed |
| 8 | **Without signal the site doesn't open at all,** and when only the film data fails, visitors read instructions for programmers ("python3 -m http.server"). | | fixed: the app opens without a connection, with the saved lists, and at once on a second visit (sw.js) |
| 9 | **The first search freezes the phone,** and an exact hit is followed by unrelated look-alikes. | 0.77 s frozen | fixed: 0.18 s, no freeze; no look-alikes after an exact hit |
| 10 | **Long lists are slow.** All rows are drawn at once, and "Show more" draws everything again. | 1,500 films: 1.6 s, 12,300 elements; 20th "Show more": 0.72 s | fixed: 1,500 films in 0.09 s, 800 elements; 20th "Show more": 0.07 s |
| 11 | **Pictures come too early or too big.** 21 fetched for 3 on the screen; 12 blurred ones behind the welcome page that phones hardly show; opening a film downloads its poster a second time in another size; 173 KB of picture data for the first film without a poster. | | fixed: only pictures near the screen, one size per film, 15 KB of picture data |
| 12 | **Memory only grows:** every search file and film file read is kept until the page closes. | | fixed: only the files used last are kept |
| 13 | **What people share hits a wall.** "Share top 10" is plain text, and its link asks the friend to sign in. | | fixed: a picture for a story or a chat, and a link that opens without an account |
| 14 | **Thumbs:** "See all" is 21 px high, and iPhones zoom in on fields with small text. | | fixed |
| 15 | **Repeated requests:** the unread count every 40 s, everyone you follow again on every visit to Leaderboard and Notifications. | | fixed: every 3 minutes, and at most every 5 |
| 16 | **Failures that look like loading:** "People to follow" pulses for ever, errors are shown in raw words. | | fixed |
| 17 | **Going back to Discover** shuffles every row and jumps to the top, so the film you saw is gone. | | fixed |
| 18 | **Creating an account with email can't work.** Email accounts are switched off in the Firebase project; only Google works. | "Firebase: Error (auth/operation-not-allowed)" after filling in the whole form | fixed: accounts are made with Google, the form to make one with an email address is gone. A small link still opens the sign-in form for an account that has a password; while email is off in Firebase it says to use Google |
| 19 | **No film on the first screen of Discover** on a phone: the banner for visitors fills it. | First film at 697 px, 596 px visible | fixed: at 517 px, and at 408 px for whoever has saved something |
| 20 | **A long list could stop at 60 films** when it was flicked down right after opening on a busy phone. Came in with the change for 10. | 5 of 5 tries at 6x slower | fixed: the newest scroll signal counts |
| 21 | **Ranking on a phone showed the second film under the first, off the screen.** The Daily Five's styles had the same names as the ranking window's. Came in with the Daily Five. | second film at 477 px, the screen ends at 664 | fixed: side by side at 390, 375 and 320 px, with a test |
| 22 | **Page code in the film data.** A Naked Gun film was called "Naked Gun .mw-parser-output .frac{...", The Outsiders was described with "{{Infobox film", eight others with "For the 1989 film see ...". | 24 films | fixed (`tools/film_text.py`), and the build and the tests look for it |
| 23 | **Feels like a website on a phone:** buttons stay lit after a tap, a grey flash, most links and tiles don't react to a press, sheets as high as Safari without its bars (so their top can be cut off), and a sheet that comes up from below can't be pulled down. | 28 hover styles on touch screens | fixed; a finger pulls the film page and the dialogs down (`js/swipe-close.js`) |
| 24 | **Movie night drops quick answers.** Yes or No tapped while a card is still leaving did nothing, and a flick was judged by its average speed. | 0.24 s after each vote | fixed: the next film can be answered at once, and a card goes on at the finger's speed |
| 25 | **Long names and 320 px:** the two buttons of Movie night and the share card stuck out, long names ran into the numbers on the leaderboard, and a name that starts with an emoji showed "�". | | fixed, with tests that use such names |
| 26 | **Safari deletes what a visitor kept.** After seven days of using Safari without a visit to Movi ([WebKit](https://webkit.org/tracking-prevention/)), the list of somebody without an account is gone. | | fixed as far as a site can: a link that holds the whole list, ranking, watchlist, notes and dates (`#/keep`, `js/listlink.js`). Nothing is on a server; opening it shows what it holds, and one tap adds what is missing |
| 27 | **My films opened Discover** after a reload, or when coming back to it, for visitors without an account. | 4 of 4 tries on the live site | fixed, with a test |
| 28 | **Compare showed a film under both "You agree on" and "You disagree on".** The first list was the 8 closest films, however far apart: with 8 or fewer in common, that is all of them. | 6 of the 9 demo profiles | fixed: 1.5 points apart or more is a disagreement, anything closer an agreement, with a test of every pair of scores |
| 29 | **A visit used up the database's daily allowance.** Every document read counts, and 50,000 a day come at no charge (shared with the other apps on this Firebase project). A film that many ranked read all of their lists again each time it was opened, each tab of a profile read the whole profile again, "People to follow" read 40 profiles to show 5, and the start read the profile of every follower. | A signed-in visit over 17 screens, 150 members, 40 followed: 1,608 reads, so 31 such visits a day | fixed: 536 reads for the same visit and the same things on the screen. Screens ask for what they show, and answers about other people are kept for 2 to 5 minutes. `tests/e2e-reads.cjs` holds a limit for each screen |
| 30 | **With the database down, screens said that there was nothing.** "The people you follow haven't ranked anything yet", "No notifications yet", "No recs yet", "No one has ranked this yet". | Database cut off, signed in | fixed: they say that it can't be reached and that nothing is lost, with a button to try again |

## What was added to bring people back, and to be shared

None of the three needs an account or the database, so they work while it is paused.

| Feature | Why |
|---|---|
| **Daily Five** (`#/daily`): five pairs of films, the same for everyone that day, with a streak | a reason to open Movi every day, and a friend who gets the link plays the same five before seeing the picks |
| **Movie night** (`#/night`): ten films, swipe yes or no, send the link on, see what everybody wants | "what do we watch?" is a question for two or more, so it only works by sending it to somebody |
| **Share cards** (`#/card`): "My top 10" and "My 2026 in film" as a picture, with a link to the list | a list is the thing people here are proud of; the link opens without an account and asks for theirs |
