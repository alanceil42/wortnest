# How Wortnest works

For someone who codes and wants to understand the project: the game, the puzzles, what is kept
and how the page stays offline. The files named are the place to read on.

## A puzzle

A puzzle (one day of a batch in puzzles/) is 16 letters on a 4 x 4 grid, numbered 0-15 row by
row, and the lines (edges) between neighbouring letters, diagonals included. It lists:

    targets    the hidden words: each with every path it can be traced along, its frequency
               (z, the Zipf value from wordfreq) and its family (the first letters it shares
               with related words)
    bonus      every other word the lines allow (a real word, but not hidden)
    theme      a small group of related words placed first (shown nowhere, found by playing)
    headline   the longest target; on an easy day a long compound whose two parts are targets
    id         a hash of the letters and lines, so a board is the same board wherever it shows

Every line is used by some target: the generator drops the others.

## The game (src/core/game.js)

Pure functions on one object; the page passes the time and the random numbers, so a recorded
game replays exactly (tests/game.test.js replays one).

- **Tracing**: a path grows along visible lines; back onto the letter before takes the last one
  back. Tapping works the same, and tapping the last letter again sends the word.
- **A word in pieces**: a drag or a tap from the last letter so far, or from a letter joined to it,
  goes on with what came before, drawn or tapped, until it reaches a letter of it
  (src/core/touch.js). Whichever way to read the pieces is a word is sent (choose): the whole
  first, but after a found word, or one tapped letter (a stray tap), what follows it first. A
  failed try gone on with doesn't count.
- **Sending**: shorter than four letters, a repeat, a target, a bonus word, or nothing. A bonus
  word takes 10 s off the clock. The clock shown may go under 0; found times and the solve's
  time stop at 0.
- **Vanishing**: what is visible is the union of the first path (the one hints follow) of every
  target not yet found, so the board tells exactly which paths are left; a line only a second
  path uses is not there. When a target is found, its letters and lines go unless an open
  target still needs them.
- **Hints**: three per puzzle. A hint picks an open target whose find frees about as many lines
  as the hint's number (the first about one, the second about two: some of the board, rarely its
  biggest part; on a Kopfnuss two more, the first about three, give or take one, and of those the
  word whose first letter leaves the fewest ways to go), from a family nobody has started where it
  can (none frees a line: any open target), and shows its next letter; the next hint goes on with the same word. A word spelt out
  to its end and still open is picked again only when no other target is open. On each new day an
  unsolved game has its three hints back; the ones used before still count.
- **Time**: a new board stays covered until tapped; the tap starts the clock, so there is no
  looking before it runs. Active time runs while the page is in front and not paused. The clock
  shown is active time minus the bonus words. Every event is logged with its active time.

## Expected time (src/core/timing.js)

A formula gives each target a cost: opening a family costs e^(0.75 + 0.68 x the mean number of
lines at its path's cells) - 1 s (7 s at 2 lines, 31 s at 4: a busy path hides a word, its
frequency and length told nothing); a word whose family is already found costs 1.5 s + 0.3 s per
letter, unless it goes more than 3 letters past the found word (a compound: opening a family
again). The expected time is the sum, times your factor: the geometric mean of active time /
formula over your last ten first solves, taken anew from each solve's active time and board, so a
new formula starts from the same solves. Active time, not the clock: a bonus word takes 10 s off
the clock but no search, so the end screen compares active times too ("Spielzeit") and puts each
word found, bonus words too, on a line of it (src/core/recap.js), from the game's event log. So it learns your pace without a server.

## Days (src/core/days.js)

The day turns at midnight in Berlin; an open page then shows the new day's board. A game being
played goes on, over a short look at another app too; the new day opens once the player was away
for half an hour (the game waits in the archive). The batches in puzzles/index.json follow each other; a
later batch replaces an earlier one's days from its start. The archive holds the days reached.
Thirty days before the last day of the last batch, a quiet line says new puzzles are coming;
after it, the page says so instead of a board, and the archive still plays.

Every day carries a **Kopfnuss** ("kn" in its batch entry; src/core/kopfnuss.js): a hard extra
board with one rare word, the same for everyone. It opens once its day is solved: the card on the
day's end screen, and a row under the day in the archive. An unsolved one resumes there.

## What is kept (src/core/records.js, src/ui/store.js)

One object in localStorage, under keys that start with "wortnest.":

    solves     the first solve of each puzzle (a replay never replaces it): time, active time,
               words, when each was found (clock and active time), hints, the two ratios; onTime
               (the streak) when its game was started on its day (Berlin), however late it was
               solved; a Kopfnuss's has its day's date and "kopfnuss", so it counts for
               "Gelöst" but never for the streak or the factor
    started    when each puzzle was first started ("Gespielt")
    factor0    the clock's factor from before 1.0, {f, n}: kept and backed up, no longer used
    current    a snapshot of each unsolved game, so a reload resumes it (paused); read back,
               it keeps only what fits its board, and one that can't go on is dropped
    games      the last 120 games' event logs, for the debug report
    settings   hide the time, the backup file's name

Every tab holds the whole object and writes all of it. So a page reads it anew when it comes to the
front or when another tab saved (the storage event), before it writes; one that lies behind another
tab's newer state writes nothing, and two saves at the same moment are joined. Data deleted in one
tab: the others start anew too.

factor0 is the factor of the days before 1.0's fresh start (2026-12-12), by the clock; the factor
by active time (2.8) leaves it out, files still carry it.

"Alle Daten löschen" (Einstellungen) removes every key that starts with "wortnest." and reloads.
A copy goes to sessionStorage first (this tab only); the toast's Undo writes it back, and it is
dropped when that toast ends.

The **backup file** holds solves, starts, factor0 and settings; stats and the factor follow from them.
Only backup files of version 2 (1.0) and later, kind "wortnest-backup" (2.0 on), are read.
Reading one treats it as a file anyone could have edited: only known fields of the right type,
words of A-Z and ÄÖÜ, ids and dates of the expected shape, times only as the page writes them
(toISOString), at most 4 MB and 5000 solves (a year of daily play is about 0.4 MB). The maps keyed
by puzzle id have no prototype. An import merges: per puzzle the earlier solve wins, starts keep
the earlier, the file's settings replace these. A game being played whose board the file solves
goes on as a replay. Undo in the toast puts the state from before back; if the browser's storage
refuses the merged state, the import is undone at once.

The **debug report** (from xxl-scorer) is a file the player saves: the page's state,
the recent games, the device's facts and the error log. Nothing is ever sent.

## Offline and updates (sw.js, src/ui/update.js)

The service worker's scope is the site's folder. `git archive` writes the commit into sw.js, so
every release is a new worker with its own cache, wortnest-<commit>. Installing fetches every
file and every batch with its explanations into it, all or none; the page is then served from
that cache (as the folder or index.html only: a deeper address goes to the server). It asks with no-cache, so what the browser has from the same deploy is a 304 (on a
first visit the worker registers only after the page's own loads), and a puzzle file whose
sha256 in index.json matches the old release's copy is copied from there. The site's build
writes every file's sha256 into the published sw.js (tools/site-sums.py): a file that isn't
this release's fails the install, so a CDN serving two releases mid-deploy never mixes them. A
new release waits until no game is running (nor a sheet open or an Undo on offer): then it takes
over at once and the page reloads, back on the board or end screen shown. One that waited while the
app was closed takes over at the next start, before anything shows. Then
the old caches go, and the page says "Neue Version geladen." "Neue Version laden" in
Einstellungen looks at once (15 s at most) and takes a new release over even during a game,
which goes on after the reload. The page looks
at every start and when it comes back to the screen, and reads the commit in the server's sw.js
itself: Safari may compare an old copy and see nothing new. When the server has a newer release
and the browser installs nothing within 5 s, the page registers the worker as sw.js?r=<commit>,
a URL with no old copy, and that installs it; later starts register the URL the worker has.
The site's own settings (local/config.json) can change without a release: the worker answers
them from its cache and fetches them anew behind it, so a change shows from the next start. A
checkout that wasn't archived is "dev": network first.

The page loads nothing from anywhere else (Content-Security-Policy in index.html, checked by
tests/static.test.js). Links out (the original game, the source, an explanation's Wiktionary
entry or Wikipedia article and licence) are plain links.

## The generator (gen/)

The lexicon (gen/lexicon.py) is a Scrabble-style word list (every inflected form, no names),
each word with its wordfreq frequency and, from the igerman98 Hunspell dictionary, its stem and
whether it is a base form, an inflection, a compound or a name; wordfreq and Hunspell fill the
list's gaps (attested compounds, some verbs). A word may be a **target** when it is common
enough (Zipf 3.0; a simple noun down to 2.0), not English more than German, and a base form: no
verb forms, imperatives, participles, zu-infinitives or plurals (Wiktionary's nouns tell a plural
from a singular that looks like one, and its names keep the list's stray names out). names.txt
and the private never-list keep words out entirely; bonusonly.txt keeps a word a bonus word only;
known.txt makes hidden words of loan and everyday words the rules leave out.

A board starts from a theme group and a seed word, then places more words where they reuse
letters, until all 16 cells are full, never over 17 lines or 4 at one letter. Then every word the lines allow is traced; targets and
bonus words are what the lexicon says. Of the first six boards that keep the
rules the best wins (about 14 targets, several families, a word found inside several other targets, a long headline, a few
bonus words); a normal day picks from its first DAY_NPICK, each target of the DAY_RECENT days before costing DAY_REPEAT,
so the short common words come back less (`--redo` takes such days one by one in date order); a board with an expected time over 1.5 x the year's median is never kept. A target that
can be traced along several paths lists first the one that, with the other targets' first paths,
shows the fewest lines (then shares the most), so a found word frees lines no open word needs;
`gen.py --repath` orders a batch's boards so, check.py checks it. notondays.txt holds short rare words that a day only
takes as bonus words; a Kopfnuss hides them. The search is gen/day.rs, in Rust (compiled when
needed, board.rs shared with the Kopfnuss search): a year takes seconds. gen.py traces and scores every
board again and stops when the two disagree. A seed always gives the same board. No headline and no pair of theme words comes twice across all batches. check.py proves
a batch against the lists as they are today; words.py lists every word of a batch for reading.

Special days (gen/specials.txt: holidays, the Advent Sundays and a few fun days, from SPECIAL_FROM)
get a board of their own, its entry a `special` with the name the page shows: SPECIAL_T of the
day's words (own words, which say the day alone, and words that fit beside them; a family counts
once), at least SPECIAL_OWN own ones and the longest target one of them, no more lines than any other
day and an expected time within SPECIAL_TIME, around the other days' median. The day's words are targets that day only. Their
theme pairs are kept apart among special days within SPECIAL_PAIRS days. Their Kopfnuss takes the
day's rare word where one gives a board, with KN_SPECIAL of the day's words on it.

gloss.py writes each batch's explanations (puzzles/gloss-<start>.json, named in index.json with
the sha256 of both files; `gloss.py --sha256` sets only the sums) from the German Wiktionary's
dump as wiktextract reads it: a word's own entry, the base forms it is listed under when it has none, and a
noun it is a form of in any case; no names, no vulgar meanings, a derogatory one only as an entry's first or when nothing else is
left. gloss-fix.txt sets a word's entries and their order by hand, gloss-typos.txt mends the dictionary's texts.
A rare word or a word of known.txt that Wiktionary lacks gets the lead sentence of German Wikipedia's article, read offline
from a Kiwix file (redirects followed, disambiguation pages out), the source named under it. gloss-more.txt has the rest, read
by hand: another entry, a text shortened from Wiktionary, Wikipedia or OpenThesaurus, or one of our own. A word nothing explains
is no word (nowords.txt): check.py fails when a board from rules-from.txt's date on has one without an explanation.
gen.py reruns it for a new or changed batch, and check.py fails when the two drift apart.

`gen.py --kopfnuss` gives every day of a batch its Kopfnuss: the rare words (kopfnuss-words.txt,
picked by hand: worth knowing, with a meaning, no mere specialist terms) go round in an order from the seed, each back after KN_GAP days at the soonest
(the gap shrinks only when no word is free). A Kopfnuss is hard by its lines (21 or 22, expected
time over KN_CAP, at most KN_TOP, fewer than KN_PATHS 4-letter paths, at least KN_OPENERS targets that free a line when found first) and by its words: no target inside the rare word, at most one common target, no
big family, and of 480,000 tries the board whose targets' mean Zipf is nearest to KN_AIM (within
KN_BAND), so it is hard by known but rarer words, not by many unknown ones. Each target of a
Kopfnuss of the KN_RECENT days around counts against a board, KN_REPEAT the day after and less each day further off, so their
words come back less, and rarely soon;
`--kopfnuss-redo DATE..` remakes them in date order. That search is gen/kn.rs; a
full board gets more rare words until it has its lines. gen.py checks every board it finds. Boards repeat from their seeds (a Kopfnuss from its seed and
the Kopfnüsse around it as they stood when it was made).
