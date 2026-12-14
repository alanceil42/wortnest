# Working on Wortnest (for Claude sessions)

Read the private decision log first (the maintainer's setup says where); it wins over this file.
docs/HOW-IT-WORKS.md has the core (the game, expected times, what is kept, offline, the
generator), written for someone who codes.

- Changes: one task, one branch `claude/<topic>` from an up-to-date main, one pull request;
  never push to main, never force-push: a branch behind main gets main merged in, and pushed
  history is never rewritten (no rebase, amend or squash after a push). Merging: as the
  maintainer's setup says; without it, the pull request stays open for the maintainer.
  User-visible changes get a line under "## Unreleased" in CHANGELOG.md, in the same pull
  request. No `Claude-Session:` line and no session links in commits.
- Before each commit: `bash tools/public-check.sh` (and on a pull request's text before it goes
  up: `bash tools/public-check.sh FILE`, and once it is up, or a release is out:
  `bash tools/public-check.sh --github`, as tools may add to a text); a hit: rewrite, never push
  past it. An edited text keeps its old version in GitHub's edit history, where --github reads it
  too: delete that revision on the website.
- Before pushing: `npm test`, `bash tools/vendor.sh --check`, and `node tools/ui-check.mjs` for
  anything the page shows. The maintainer's own tests run outside this repository; say in the
  pull request when a change touches the game core, the backup file or the service worker.
- Releases: the version stands in package.json, VERSION in src/build.js and CHANGELOG.md
  (tests/version.test.js keeps them in step); `tools/release-notes.sh <version>` prints the
  notes.
- No decision records in this repository. Code comments give the reason where it matters,
  without decision numbers or names. docs/HOW-IT-WORKS.md changes only when the core changes,
  and stays at about 100 lines.
- The game stays German: every text a player sees, one word for one thing everywhere. The docs
  are English. No alert(), confirm() or prompt(); an Undo in the toast instead of asking first.
- Puzzles: new batches are made on the maintainer's computer with the word data, which is not
  in this repository, and come in a pull request; never generate boards in CI. Players read
  this repository: don't quote the words of days not yet played in commits or pull request
  texts. A slip in a batch is fixed by a word list and `gen/gen.py --redo DAY,...`; a list
  change that only adds bonus words by `gen/gen.py --rebonus` (`gen/check.py --bonus` checks).
  CI checks only the puzzle files' shape (tests/puzzles.test.js: fields, lengths, no links in
  the explanations); the words themselves only `gen/check.py` with the word data can check. A
  pull request that touches puzzles/, anyone's, is merged only after it passed on that branch
  on the maintainer's computer (`tools/test.sh` runs it where the word data is); GitHub folds
  those diffs, so read them locally.
- The page loads nothing from other sites. Every GitHub Pages project of alanceil42 shares one
  origin (alanceil42.github.io) and with it the browser's storage: storage keys and caches stay
  under the prefix "wortnest", the service worker's scope stays /wortnest/, and the page refuses
  to run inside another site's frame. There is never a repository named alanceil42.github.io:
  its site would sit at / and its service worker could take over every project's pages.
- A change to what is kept or to the backup file must still read every older backup file: those
  of version 2 (1.0) and later in full, those of the game's earlier name (kind "wortnetz-backup",
  before 2.0) too; version 1 files open without an error and keep the days from the fresh start
  (2026-12-12) on, as version 1 storage does.
- Docs: tables padded for reading in vi. Bash: indent with tabs.
- Plain JavaScript modules, no build step, no dependencies at run time.
