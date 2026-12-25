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
| 5 | **A shared film link is slow.** It loads the list of 43,000 films and a whole Discover page behind the film. | 11.2 s, 1.3 MB + 470 KB of pictures | open |
| 6 | **Nothing to look at until 43,000 films have arrived.** | First poster after 7.2 s | open |
| 7 | **The phone's Back button leaves the page** when a film is open, instead of closing the film. | | fixed |
| 8 | **Without signal the site doesn't open at all,** and when only the film data fails, visitors read instructions for programmers ("python3 -m http.server"). | | open |
| 9 | **The first search freezes the phone,** and an exact hit is followed by unrelated look-alikes. | 0.77 s frozen | open |
| 10 | **Long lists are slow.** All rows are drawn at once, and "Show more" draws everything again. | 1,500 films: 1.6 s, 12,300 elements; 20th "Show more": 0.72 s | open |
| 11 | **Pictures come too early or too big.** 21 fetched for 3 on the screen; 12 blurred ones behind the welcome page that phones hardly show; opening a film downloads its poster a second time in another size; 173 KB of picture data for the first film without a poster. | | open |
| 12 | **Memory only grows:** every search file and film file read is kept until the page closes. | | open |
| 13 | **What people share hits a wall.** "Share top 10" is plain text, and its link asks the friend to sign in. | | open |
| 14 | **Thumbs:** "See all" is 21 px high, and iPhones zoom in on fields with small text. | | open |
| 15 | **Repeated requests:** the unread count every 40 s, everyone you follow again on every visit to Leaderboard and Notifications. | | open |
| 16 | **Failures that look like loading:** "People to follow" pulses for ever, errors are shown in raw words. | | fixed |
| 17 | **Going back to Discover** shuffles every row and jumps to the top, so the film you saw is gone. | | fixed |
