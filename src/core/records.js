// What lasts on this device: first solves, games for the debug report, settings, what
// went into a backup file. Pure functions on one plain object; the page keeps it in
// localStorage (src/ui/store.js).
//
// A solve is the first solve of a puzzle: a replay ("Wiederholen") never replaces it and
// counts for neither the stats nor the factor of the expected times. Its two ratios (time / formula, and active
// time / formula) are kept with it, with the formula they were taken against. The factor is
// taken anew from each solve's active time and puzzle, so a new formula doesn't mix with the ratios of
// an old one; a backup needs nothing else to bring it back. Active time, not the clock: a bonus
// word takes 10 s off the clock but costs no search, so the clock's ratio swings with the bonus
// words found (and stops at 0:00), the active one doesn't. activeAt keeps when each word was found
// in active time, bonus words too (since 2.17), for the end screen's line of words.
//
// A Kopfnuss (the day's extra board) is a solve like a day's, with its day's date and
// "kopfnuss": true: it counts for Gelöst and Gespielt, never for the factor (its ratios are kept all
// the same) nor the streak.
//
// factor0 {f, n}: the factor of the days before 1.0's fresh start (2026-12-12), carried along in
// storage and backups, a factor by the clock: it no longer counts for the factor by active time,
// and is kept so that files still read and write the same. Every backup file of version 2 and
// later reads in full.

import { factorOf, ratios, FORMULA, FACTOR_N } from './timing.js';

export const STATE_VERSION = 2;
export const GAMES_MAX = 120;	// games kept for the debug report, the newest last
export const DEFAULT_FILE_NAME = 'wortnest-{date}';
// Limits for what a backup file (or storage) may bring: far above real play (a solve takes about
// 1 KB in the file, a year of daily play about 0.4 MB), far below the browser's storage, which
// every page of this site shares.
export const BACKUP_MAX_BYTES = 4 * 1024 * 1024;
export const ENTRIES_MAX = 5000;	// solves, starts, unfinished games, each
export const EVENTS_MAX = 5000;	// events of one game
// A time in a solve or a game: up to about 115 days. A day's game left open and unpaused for more
// than a day (an iPad with Auto-Lock off) is still a solve.
export const TIME_MAX = 1e10;

/**
 * A map from puzzle id to something, without a prototype: no key, however it is spelled, can
 * reach Object.prototype or change the map's own prototype.
 */
const idMap = () => Object.create(null);

export function emptyState() {
	return {
		v: STATE_VERSION,
		solves: idMap(),	// puzzle id -> solve
		started: idMap(),	// puzzle id -> first start (ISO): "Gespielt"
		games: [],	// every game's record, for the debug report
		current: idMap(),	// puzzle id -> unsolved game snapshot (resumes after a reload)
		factor0: null,	// {f, n}: the factor from before 1.0, in front of the solves
		settings: { hideTime: false, fileName: '' },
		intro: null,	// ISO: when the first run (welcome, example puzzle) was done or skipped
		inFile: idMap(),	// puzzle id -> true: its solve is in a backup file (exported or imported)
		lastExport: null,	// ISO
	};
}

const str = (v, max) => (typeof v === 'string' && v.length <= max ? v : undefined);
const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const WORD = /^[A-ZÄÖÜ]{1,16}$/;
// a board's id as the generator makes it ("b" and 10 hex digits), or the first run's example
const ID = /^(?:b[0-9a-f]{10}|example)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
/**
 * A moment as the page writes it (Date's toISOString: "2026-11-19T07:12:08.712Z") and nothing
 * else: browsers differ in what else Date.parse reads, and the strings must order as times.
 * The round trip turns away dates that don't exist ("2026-02-30...").
 */
export function isTime(v) {
	if (typeof v !== 'string' || !TIME.test(v)) return false;
	const t = Date.parse(v);
	return !Number.isNaN(t) && new Date(t).toISOString() === v;
}
const when = v => (isTime(v) ? v : undefined);
/** a before b, as times */
const earlier = (a, b) => Date.parse(a) < Date.parse(b);
/** the [key, value] pairs of a plain object whose key is a puzzle id */
const idEntries = o => Object.entries(o).filter(([k]) => ID.test(k));
/** a factor brought along: {f, n}, else null */
export function cleanFactor0(x) {
	if (!isObj(x)) return null;
	const f = num(x.f, 0.01, 100), n = num(x.n, 1, FACTOR_N);
	return f !== undefined && n !== undefined && Number.isInteger(n) ? { f, n } : null;
}
/**
 * The newest ENTRIES_MAX of [key, value] pairs, by the time timeOf gives (an ISO string). Past the
 * limit the oldest go: a device that plays for years, or a file merged in, never loses today's.
 */
function newest(pairs, timeOf) {
	if (pairs.length <= ENTRIES_MAX) return pairs;
	const t = v => { const x = timeOf(v); return isTime(x) ? Date.parse(x) : -Infinity; };
	return pairs.map(([k, v]) => [k, v, t(v)]).sort((a, b) => b[2] - a[2]).slice(0, ENTRIES_MAX).map(([k, v]) => [k, v]);
}
/** a game's events as stored: a list of objects, else none (the debug report reads them) */
const events = v => (Array.isArray(v) ? v.filter(isObj).slice(0, EVENTS_MAX) : []);

/**
 * settings as stored or read from a file: known fields of the right type only. Older files'
 * "vibration" and "details" (the switch and the end screen's fold were taken out) are dropped.
 */
export function cleanSettings(s) {
	const out = { hideTime: false, fileName: '' };
	if (isObj(s)) {
		if (typeof s.hideTime === 'boolean') out.hideTime = s.hideTime;
		const f = str(s.fileName, 100);
		if (f !== undefined) out.fileName = f;
	}
	return out;
}

/**
 * One solve, cleaned; null when it isn't one. A backup is a file anyone could have edited, so
 * only known fields of the expected types are taken.
 */
export function cleanSolve(x) {
	if (!isObj(x)) return null;
	const id = str(x.puzzle, 40), at = when(x.at), ms = num(x.ms, 0, TIME_MAX);
	if (!id || !ID.test(id) || !at || ms === undefined) return null;
	const out = { puzzle: id, at, ms };
	const date = str(x.date, 10);
	if (date && DATE.test(date)) out.date = date;
	{ const v = num(x.active, 0, TIME_MAX); if (v !== undefined) out.active = v; }
	for (const k of ['hints', 'tries']) { const v = num(x[k], 0, 864e5); if (v !== undefined) out[k] = v; }
	for (const k of ['ratio', 'ratioActive']) { const v = num(x[k], 0, 1000); if (v !== undefined) out[k] = v; }
	{ const v = num(x.formula, 1, 1000); if (v !== undefined && Number.isInteger(v)) out.formula = v; }
	out.found = Array.isArray(x.found) ? x.found.filter(w => typeof w === 'string' && WORD.test(w)).slice(0, 40) : [];
	out.bonus = Array.isArray(x.bonus) ? x.bonus.filter(w => typeof w === 'string' && WORD.test(w)).slice(0, 80) : [];
	out.foundAt = Object.create(null);	// keyed by found words only, which WORD keeps to capitals
	if (isObj(x.foundAt)) for (const w of out.found) { const v = num(x.foundAt[w], 0, TIME_MAX); if (v !== undefined) out.foundAt[w] = v; }
	// when each word was found in active time; solves from before 2.8 have none, the bonus words' came with 2.17
	if (isObj(x.activeAt)) {
		const a = Object.create(null);
		for (const w of [...out.found, ...out.bonus]) { const v = num(x.activeAt[w], 0, TIME_MAX); if (v !== undefined) a[w] = v; }
		if (Object.keys(a).length) out.activeAt = a;
	}
	if (isObj(x.factorBefore)) {
		const f = num(x.factorBefore.f, 0, 1000), n = num(x.factorBefore.n, 0, 1000);
		if (f !== undefined && n !== undefined) out.factorBefore = { f, n };
	}
	if (typeof x.onTime === 'boolean') out.onTime = x.onTime;
	if (x.kopfnuss === true && out.date) out.kopfnuss = true;
	return out;
}

/** a state read back from storage, whatever it holds */
export function cleanState(s) {
	const st = emptyState();
	if (!isObj(s)) return st;
	if (isObj(s.solves)) {
		const ok = idEntries(s.solves).map(([k, v]) => [k, cleanSolve(v)]).filter(([k, c]) => c && c.puzzle === k);
		for (const [k, c] of newest(ok, c => c.at)) st.solves[k] = c;
	}
	if (isObj(s.started)) for (const [k, v] of newest(idEntries(s.started).filter(([, v]) => when(v)), v => v)) st.started[k] = v;
	// the debug report's games, finished and unfinished: game.restore cleans a snapshot further
	// when its day opens
	if (Array.isArray(s.games)) st.games = s.games.filter(isObj).slice(-GAMES_MAX).map(x => ({ ...x, events: events(x.events) }));
	if (isObj(s.current)) {
		const ok = idEntries(s.current).filter(([, v]) => isObj(v)).map(([k, v]) => [k, { ...v, events: events(v.events) }]);
		for (const [k, v] of newest(ok, v => v.startedAt)) st.current[k] = v;
	}
	st.factor0 = cleanFactor0(s.factor0);
	st.settings = cleanSettings(s.settings);
	// a mark belongs to a solve kept here
	if (isObj(s.inFile)) for (const [k, v] of idEntries(s.inFile)) if (v === true && st.solves[k]) st.inFile[k] = true;
	if (when(s.lastExport)) st.lastExport = s.lastExport;
	if (when(s.intro)) st.intro = s.intro;
	return st;
}

/** The first run shows on fresh storage only: never done, and nothing played here yet. */
export function needsIntro(st) {
	return !st.intro && !Object.keys(st.solves).length && !Object.keys(st.started).length && !Object.keys(st.current).length;
}

/** solves, oldest first */
export const solvesInOrder = st => Object.values(st.solves).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

/**
 * A solve's two ratios by today's formula: from its puzzle when the page has it, else the kept
 * ones if they were taken against today's formula; none otherwise.
 * @param {(id: string) => object | undefined} [puzzleOf] puzzle id -> puzzle
 */
export function ratiosNow(s, puzzleOf) {
	const p = puzzleOf && puzzleOf(s.puzzle);
	if (p) return ratios(p, s.ms, s.active ?? s.ms);
	return s.formula === FORMULA ? { ratio: s.ratio, ratioActive: s.ratioActive } : {};
}

/**
 * The factor of the expected times: from the first solves' active-time ratios, the newest
 * FACTOR_N; with before (a time), from the solves kept before it only (the factor a stored solve
 * is compared with). key 'ratio' gives the clock's factor (the debug report), behind factor0's n
 * times f.
 */
export function factorNow(st, puzzleOf, before, key = 'ratioActive') {
	const b = before ? Date.parse(before) : Infinity;
	const prior = st.factor0 && key === 'ratio' ? Array(st.factor0.n).fill(st.factor0.f) : [];
	return factorOf([...prior, ...solvesInOrder(st).filter(s => !s.kopfnuss && Date.parse(s.at) < b).map(s => ratiosNow(s, puzzleOf)[key])]);
}

/**
 * A finished first solve recorded (a replay is not: returns false).
 * @param {object} st
 * @param {object} solve {puzzle, date, at, ms, active, hints, tries, found, foundAt, activeAt, bonus, ratio, ratioActive, formula, factorBefore, onTime}
 */
export function addSolve(st, solve) {
	if (st.solves[solve.puzzle]) return false;
	const c = cleanSolve(solve);
	if (!c) return false;
	st.solves[c.puzzle] = c;
	delete st.current[c.puzzle];
	return true;
}

/**
 * Two tabs saved at the same moment: the stored state, and on it what this page played since it
 * last looked. Per puzzle the earlier solve and start win; the game on this page's board and its
 * settings are the newest.
 * @param {object} st the stored state, changed in place
 * @param {object} mine this page's state
 * @param {string|null} puzzle the puzzle on this page's board
 */
export function joinState(st, mine, puzzle) {
	for (const [k, s] of Object.entries(mine.solves)) if (!st.solves[k] || earlier(s.at, st.solves[k].at)) st.solves[k] = s;
	for (const [k, v] of Object.entries(mine.started)) if (!st.started[k] || earlier(v, st.started[k])) st.started[k] = v;
	for (const k of Object.keys(st.current)) if (st.solves[k] && !st.current[k].replay) delete st.current[k];
	const game = puzzle && mine.current[puzzle];
	if (game && (game.replay || !st.solves[puzzle])) st.current[puzzle] = game;
	for (const g of mine.games) if (!st.games.some(x => x.id === g.id)) keepGame(st, g);
	st.settings = cleanSettings(mine.settings);
	if (!st.intro) st.intro = mine.intro;
	return st;
}

/** a game's record for the debug report (kept, the newest GAMES_MAX) */
export function keepGame(st, rec) {
	const i = st.games.findIndex(g => g.id === rec.id);
	if (i >= 0) st.games[i] = rec; else st.games.push(rec);
	if (st.games.length > GAMES_MAX) st.games = st.games.slice(-GAMES_MAX);
}

/** "Gespielt", "Gelöst", the streak's dates (days' solves only), the Kopfnüsse solved */
export function stats(st) {
	const all = Object.values(st.solves);
	const onTime = new Set(all.filter(s => s.onTime && s.date && !s.kopfnuss).map(s => s.date));
	return { played: new Set([...Object.keys(st.started), ...Object.keys(st.solves)]).size, solved: all.length, onTime, kopfnuss: all.filter(s => s.kopfnuss).length };
}

/** solves not in any backup file yet (the debug report) */
export const unsaved = st => Object.keys(st.solves).filter(k => !st.inFile[k]);

// ---------- the backup file ----------

export const BACKUP_KIND = 'wortnest-backup';
export const BACKUP_VERSION = 2;
export const BACKUP_TOO_BIG = 'Datei zu groß für ein Wortnest-Backup.';

/** the file's content: solves, starts, the factor brought along, settings; stats and the factor follow from them */
export function backupJson(st, now = new Date()) {
	return {
		app: 'wortnest', kind: BACKUP_KIND, v: BACKUP_VERSION, made: now.toISOString(),
		solves: solvesInOrder(st),
		started: st.started,
		...(st.factor0 ? { factor0: st.factor0 } : {}),
		settings: cleanSettings(st.settings),
	};
}

/** after an export: everything in the file is in a file */
export function markExported(st, now = new Date()) {
	for (const k of Object.keys(st.solves)) st.inFile[k] = true;
	st.lastExport = now.toISOString();
}

/**
 * A backup file's text read: {solves, started, factor0, settings} or an error in German for the
 * toast. Version 2 and later only.
 * @returns {{ok: true, solves: object[], started: object, factor0: object|null, settings: object} | {ok: false, error: string}}
 */
export function readBackup(text) {
	if (typeof text !== 'string' || text.length > BACKUP_MAX_BYTES) return { ok: false, error: BACKUP_TOO_BIG };
	let j;
	try { j = JSON.parse(text); } catch { return { ok: false, error: 'Keine JSON-Datei.' }; }
	if (!isObj(j) || j.kind !== BACKUP_KIND || !(j.v >= 2)) return { ok: false, error: 'Kein Wortnest-Backup.' };
	if (j.v > BACKUP_VERSION) return { ok: false, error: 'Backup einer neueren Version.' };
	if ((Array.isArray(j.solves) && j.solves.length > ENTRIES_MAX) || (isObj(j.started) && Object.keys(j.started).length > ENTRIES_MAX))
		return { ok: false, error: BACKUP_TOO_BIG };
	const solves = (Array.isArray(j.solves) ? j.solves : []).map(cleanSolve).filter(Boolean);
	const started = idMap();
	if (isObj(j.started)) for (const [k, v] of idEntries(j.started)) if (when(v)) started[k] = v;
	return { ok: true, solves, started, factor0: cleanFactor0(j.factor0), settings: cleanSettings(j.settings) };
}

export const MERGE_TOO_BIG = `Zusammen mit diesem Browser mehr als ${ENTRIES_MAX} Spiele, nicht importiert.`;

/**
 * An import merged in: per puzzle the first solve wins (the earlier `at`); starts keep the
 * earlier; the file's settings and factor0 replace these (it is a restore; a file without factor0
 * leaves this one's). Returns counts for the toast, or
 * null, with nothing changed, when solves or starts together would pass ENTRIES_MAX: storage read
 * back would drop the oldest of them at every reload.
 */
export function mergeBackup(st, b) {
	const union = (here, there) => new Set([...Object.keys(here), ...there]).size;
	if (union(st.solves, b.solves.map(s => s.puzzle)) > ENTRIES_MAX || union(st.started, Object.keys(b.started)) > ENTRIES_MAX) return null;
	let added = 0, replaced = 0, kept = 0;
	for (const s of b.solves) {
		const have = st.solves[s.puzzle];
		if (!have) { st.solves[s.puzzle] = s; added++; delete st.current[s.puzzle]; }
		else if (earlier(s.at, have.at)) { st.solves[s.puzzle] = s; replaced++; }
		else kept++;
		st.inFile[s.puzzle] = true;
	}
	for (const [k, v] of Object.entries(b.started)) if (!st.started[k] || earlier(v, st.started[k])) st.started[k] = v;
	if (b.factor0) st.factor0 = b.factor0;
	st.settings = cleanSettings(b.settings);
	return { added, replaced, kept };
}
