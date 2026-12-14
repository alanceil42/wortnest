// What lasts on this device: first solves, games for the debug report, settings, what
// went into a backup file. Pure functions on one plain object; the page keeps it in
// localStorage (src/ui/store.js).
//
// A solve is the first solve of a puzzle: a replay ("Wiederholen") never replaces it and
// counts for neither the stats nor the factor of the expected times. Its two ratios (time / formula, and active
// time / formula) are kept with it, with the formula they were taken against. The factor is
// taken anew from each solve's time and puzzle, so a new formula doesn't mix with the ratios of
// an old one; a backup needs nothing else to bring it back.
//
// A Kopfnuss (the day's extra board) is a solve like a day's, with its day's date and
// "kopfnuss": true: it counts for Gelöst and Gespielt, never for the factor (its ratios are kept all
// the same) nor the streak.
//
// Version 2 (1.0) starts fresh on FRESH: storage or a backup file of version 1 keeps only what was
// played on the days from FRESH on (the Kopfnüsse of 1.0's predecessor aside), and the factor of
// the days before it, as factor0 {f, n}: n solves of ratio f in front of the newest solves, until
// FACTOR_N newer ones have pushed it out. Version 2 reads every file of version 2 and later in full.

import { factorOf, ratios, FORMULA, FACTOR_N } from './timing.js';

export const STATE_VERSION = 2;
export const FRESH = '2026-12-12';	// day 1 of 1.0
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
		factor0: null,	// {f, n}: the factor brought from version 1, in front of the solves
		settings: { hideTime: false, fileName: '', details: false },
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
 * settings as stored or read from a file: known fields of the right type only. details: the end
 * screen's Details open. Older files' "vibration" (the switch was taken out) is dropped.
 */
export function cleanSettings(s) {
	const out = { hideTime: false, fileName: '', details: false };
	if (isObj(s)) {
		for (const k of ['hideTime', 'details']) if (typeof s[k] === 'boolean') out[k] = s[k];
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
	if (isObj(x.factorBefore)) {
		const f = num(x.factorBefore.f, 0, 1000), n = num(x.factorBefore.n, 0, 1000);
		if (f !== undefined && n !== undefined) out.factorBefore = { f, n };
	}
	if (typeof x.onTime === 'boolean') out.onTime = x.onTime;
	if (x.kopfnuss === true && out.date) out.kopfnuss = true;
	return out;
}

/**
 * The expected times (today's formula, ms) of the boards of the days before FRESH, by id: their
 * puzzles are gone, and most of their solves were kept before the formula had a number, so the
 * factor brought from version 1 takes their ratios from here, as version 1 took them from the
 * puzzles.
 */
const V1_EXPECTED = Object.assign(Object.create(null), {
	b792c8e1986: 166541,	// 2026-11-19
	b96d2d4f6c0: 243164,	// 2026-11-20
	bd0696622dc: 147448,	// 2026-11-21
	b63f10388ca: 311071,	// 2026-11-22
	b9780205daf: 139544,	// 2026-11-23
	bf4a8f5578b: 203414,	// 2026-11-24
	b74aec5d0a0: 163695,	// 2026-11-25
	bc2f252513c: 370693,	// 2026-11-26
	bdcacba5254: 94844,	// 2026-11-27
	b792b509b9d: 191219,	// 2026-11-28
	bcbb281f37c: 219972,	// 2026-11-29
	b81d300e7a2: 230186,	// 2026-11-30
	b040bc98948: 141039,	// 2026-12-01
	b6dff22bea6: 306963,	// 2026-12-02
	b23a82b2af9: 193911,	// 2026-12-03
	b48d539a259: 212271,	// 2026-12-04
	b5005622002: 171436,	// 2026-12-05
	b9507b28971: 340177,	// 2026-12-06
	b8cea947607: 286489,	// 2026-12-07
	b5723efae87: 194167,	// 2026-12-08
	b8a642c76cd: 168738,	// 2026-12-09
	b0d9164902b: 124186,	// 2026-12-10
	bfc7c1c8f94: 142736,	// 2026-12-11
});

/**
 * The days a version 1 state or file knows its puzzles by: puzzle id -> date, from its solves, its
 * unfinished games and the debug report's games; and the ids of its Kopfnüsse (they had no date).
 */
function v1Days(s) {
	const day = new Map(), kn = new Set();
	const look = (id, date, isKn) => {
		if (typeof id !== 'string') return;
		if (isKn) kn.add(id);
		else if (typeof date === 'string' && DATE.test(date) && !day.has(id)) day.set(id, date);
	};
	if (isObj(s.solves)) for (const [k, v] of Object.entries(s.solves)) if (isObj(v)) look(k, v.date, v.kopfnuss != null);
	if (Array.isArray(s.solves)) for (const v of s.solves) if (isObj(v)) look(v.puzzle, v.date, v.kopfnuss != null);
	if (isObj(s.current)) for (const [k, v] of Object.entries(s.current)) if (isObj(v)) look(k, v.date, v.kopfnuss != null);
	if (Array.isArray(s.games)) for (const g of s.games) if (isObj(g)) look(g.puzzle, g.date, g.kopfnuss != null);
	return { day, kn };
}

/**
 * Version 1 (storage or a backup file) as version 2: the solves, starts, unfinished games and
 * games of the days from FRESH on; their Kopfnüsse, skips and everything older dropped, without a
 * word (1.0 starts fresh). The factor of the days before FRESH, as version 1 had it (their ratios by
 * today's formula, V1_EXPECTED) comes along as factor0, for those of them in version 1's window (its
 * newest FACTOR_N); the solves kept count on their own, so the factor goes on as it was.
 * known(id): a puzzle the page has, for a start no solve or game dates (a file has no games).
 */
export function fromV1(s, known = () => false) {
	const { day, kn } = v1Days(s);
	const keep = id => !kn.has(id) && (day.has(id) ? day.get(id) >= FRESH : known(id));
	const out = { ...s, v: STATE_VERSION };
	const pick = o => (isObj(o) ? Object.fromEntries(Object.entries(o).filter(([k]) => keep(k))) : {});
	const old = Array.isArray(s.solves) ? s.solves : isObj(s.solves) ? Object.values(s.solves) : [];
	const solves = old.map(cleanSolve).filter(c => c && !kn.has(c.puzzle) && c.date);
	// version 1's window: its newest FACTOR_N solves with a ratio; the days before FRESH among them
	// make factor0, the kept ones count on their own, so the factor goes on as version 1 had it
	const ratio = c => (V1_EXPECTED[c.puzzle] ? c.ms / V1_EXPECTED[c.puzzle] : c.formula === FORMULA ? c.ratio : undefined);
	const win = solves.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(c => [c, ratio(c)])
		.filter(([, r]) => Number.isFinite(r) && r > 0).slice(-FACTOR_N);
	const f = factorOf(win.filter(([c]) => c.date < FRESH).map(([, r]) => r));
	out.factor0 = f.n ? f : null;
	const kept = solves.filter(c => c.date >= FRESH);
	out.solves = Array.isArray(s.solves) ? kept : Object.fromEntries(kept.map(c => [c.puzzle, c]));
	out.started = pick(s.started);
	out.current = pick(s.current);
	out.inFile = pick(s.inFile);
	out.games = Array.isArray(s.games) ? s.games.filter(g => isObj(g) && g.kopfnuss == null && typeof g.date === 'string' && g.date >= FRESH) : [];
	delete out.skipped;
	return out;
}

/** a state read back from storage, whatever it holds */
export function cleanState(s) {
	const st = emptyState();
	if (!isObj(s)) return st;
	if (!(s.v >= 2)) s = fromV1(s);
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
 * The factor of the expected times: from the first solves' ratios, the newest FACTOR_N, behind
 * factor0's n times f (the factor brought from version 1; the time's ratio only, not the active
 * time's); with before (a time), from the solves kept before it only (the factor a stored solve
 * was compared with).
 */
export function factorNow(st, puzzleOf, before, key = 'ratio') {
	const b = before ? Date.parse(before) : Infinity;
	const prior = st.factor0 && key === 'ratio' ? Array(st.factor0.n).fill(st.factor0.f) : [];
	return factorOf([...prior, ...solvesInOrder(st).filter(s => !s.kopfnuss && Date.parse(s.at) < b).map(s => ratiosNow(s, puzzleOf)[key])]);
}

/**
 * A finished first solve recorded (a replay is not: returns false).
 * @param {object} st
 * @param {object} solve {puzzle, date, at, ms, active, hints, tries, found, foundAt, bonus, ratio, ratioActive, formula, factorBefore, onTime}
 */
export function addSolve(st, solve) {
	if (st.solves[solve.puzzle]) return false;
	const c = cleanSolve(solve);
	if (!c) return false;
	st.solves[c.puzzle] = c;
	delete st.current[c.puzzle];
	return true;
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
/** the kinds read: this one and the game's earlier name's, whose backups stay readable for good */
export const BACKUP_KINDS_READ = Object.freeze([BACKUP_KIND, 'wortnetz-backup']);
export const BACKUP_VERSION = 2;
export const BACKUP_TOO_BIG = 'Datei zu groß für eine Wortnest-Sicherung.';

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
 * toast. A file of version 1 brings what storage of version 1 keeps (fromV1, no error).
 * @param {(id: string) => boolean} [known] a puzzle the page has (a version 1 file's starts)
 * @returns {{ok: true, solves: object[], started: object, factor0: object|null, settings: object} | {ok: false, error: string}}
 */
export function readBackup(text, known) {
	if (typeof text !== 'string' || text.length > BACKUP_MAX_BYTES) return { ok: false, error: BACKUP_TOO_BIG };
	let j;
	try { j = JSON.parse(text); } catch { return { ok: false, error: 'Keine JSON-Datei.' }; }
	if (!isObj(j) || !BACKUP_KINDS_READ.includes(j.kind)) return { ok: false, error: 'Keine Wortnest-Sicherung.' };
	if (j.v > BACKUP_VERSION) return { ok: false, error: 'Sicherung einer neueren Version.' };
	if ((Array.isArray(j.solves) && j.solves.length > ENTRIES_MAX) || (isObj(j.started) && Object.keys(j.started).length > ENTRIES_MAX))
		return { ok: false, error: BACKUP_TOO_BIG };
	if (!(j.v >= 2)) j = fromV1(j, known);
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
