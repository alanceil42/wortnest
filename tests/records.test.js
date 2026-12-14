// What lasts (src/core/records.js): first solves, replays, stats, the factor, and the backup file:
// export, then import into an empty browser gives the same archive, stats, factor and settings;
// a merge keeps the first solve; a file anyone could have edited brings nothing else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as rec from '../src/core/records.js';
import * as g from '../src/core/game.js';
import { ratios, FORMULA, factorOf, FACTOR_N } from '../src/core/timing.js';
import { backupFileName } from '../src/core/filename.js';

const DAY = JSON.parse(readFileSync(new URL('./fixtures/day-2026-11-26.json', import.meta.url), 'utf8'));

function solveOf(p, { at, ms = 60000, active = 70000, date = '2026-11-18', onTime = true, factorBefore = { f: 1, n: 0 } }) {
	const r = ratios(p, ms, active);
	return { puzzle: p.id, date, at, ms, active, hints: 1, tries: 2, found: Object.keys(p.targets), foundAt: Object.fromEntries(Object.keys(p.targets).map((w, k) => [w, 1000 * (k + 1)])), bonus: ['BEST'], ratio: r.ratio, ratioActive: r.ratioActive, formula: FORMULA, factorBefore, onTime };
}
const P = (id, date) => ({ ...DAY, id, date });
/** a board id as the generator makes them: "b" and 10 hex digits */
const id = k => `b${String(k).padStart(10, '0')}`;

function playedState() {
	const st = rec.emptyState();
	st.settings = { hideTime: true, fileName: 'mein-netz-{date}', details: true };
	const days = ['2026-11-19', '2026-11-20', '2026-11-21'];
	days.forEach((d, k) => {
		st.started[id(k)] = `${d}T08:00:00.000Z`;
		rec.addSolve(st, solveOf(P(id(k), d), { at: `${d}T08:0${k + 1}:00.000Z`, ms: 50000 + 10000 * k, date: d }));
	});
	st.started[id(3)] = '2026-11-22T08:00:00.000Z';	// played, not solved
	return st;
}

test('a first solve counts; a replay never replaces it', () => {
	const st = rec.emptyState();
	assert.ok(rec.addSolve(st, solveOf(DAY, { at: '2026-11-26T07:17:51.505Z', ms: 87147, date: '2026-11-26' })));
	assert.equal(rec.addSolve(st, solveOf(DAY, { at: '2026-11-27T10:00:00.000Z', ms: 25000, date: '2026-11-26' })), false);
	assert.equal(st.solves['bc2f252513c'].ms, 87147);
	assert.equal(rec.factorNow(st).n, 1);
});

test('the factor is taken by today\'s formula: an older formula\'s ratios are taken anew or left out', () => {
	const st = rec.emptyState();
	const a = P(id(1), '2026-11-19'), b = P(id(2), '2026-11-20');
	const old = { ...solveOf(a, { at: '2026-11-19T08:00:00.000Z', ms: 60000 }), ratio: 99, ratioActive: 99 };
	delete old.formula;	// kept before the formula carried its number
	rec.addSolve(st, old);
	rec.addSolve(st, solveOf(b, { at: '2026-11-20T08:00:00.000Z', ms: 90000 }));
	assert.equal(st.solves[id(1)].formula, undefined);
	assert.equal(st.solves[id(2)].formula, FORMULA, 'kept through cleaning');
	const byId = new Map([[a.id, a], [b.id, b]]);
	const want = Math.sqrt(ratios(a, 60000, 0).ratio * ratios(b, 90000, 0).ratio);
	const f = rec.factorNow(st, k => byId.get(k));
	assert.equal(f.n, 2);
	assert.ok(Math.abs(f.f - want) < 1e-12, 'the old ratio 99 is not used: taken anew from its puzzle');
	assert.equal(rec.factorNow(st).n, 1, 'without the puzzles, only the ratio of today\'s formula');
	assert.equal(rec.factorNow(st, k => byId.get(k), '2026-11-20T08:00:00.000Z').n, 1, 'before a solve: the solves kept before it');
	assert.ok(Math.abs(rec.factorNow(st, k => byId.get(k), null, 'ratioActive').f - Math.sqrt(ratios(a, 0, 70000).ratioActive * ratios(b, 0, 70000).ratioActive)) < 1e-12);
	assert.equal(rec.cleanSolve({ ...old, formula: 2.5 }).formula, undefined, 'a formula is a whole number');
});

test('stats: played, solved, the on-time dates for the streak', () => {
	const s = rec.stats(playedState());
	assert.equal(s.played, 4);
	assert.equal(s.solved, 3);
	assert.deepEqual([...s.onTime].sort(), ['2026-11-19', '2026-11-20', '2026-11-21']);
});

test('backup: export, then import into an empty browser: same archive, stats, factor and settings', () => {
	const st = playedState();
	const file = JSON.stringify(rec.backupJson(st, new Date('2026-11-22T09:00:00.000Z')));
	const b = rec.readBackup(file);
	assert.ok(b.ok);
	const fresh = rec.emptyState();
	const r = rec.mergeBackup(fresh, b);
	assert.deepEqual(r, { added: 3, replaced: 0, kept: 0 });
	assert.deepEqual(fresh.solves, st.solves, 'archive (solves, with times and words)');
	assert.deepEqual({ ...rec.stats(fresh), onTime: [...rec.stats(fresh).onTime] }, { ...rec.stats(st), onTime: [...rec.stats(st).onTime] });
	assert.deepEqual(rec.factorNow(fresh), rec.factorNow(st));
	assert.deepEqual(fresh.settings, st.settings);
	assert.deepEqual(rec.unsaved(fresh), [], 'what came from a file is in a file: no dot');
});

test('backup: a merge keeps the first solve of each puzzle', () => {
	const here = rec.emptyState();
	rec.addSolve(here, solveOf(P(id(0), '2026-11-19'), { at: '2026-11-19T12:00:00.000Z', ms: 99000 }));	// later than the file's
	rec.addSolve(here, solveOf(P(id(9), '2026-11-25'), { at: '2026-11-25T12:00:00.000Z', ms: 42000 }));	// only here
	const b = rec.readBackup(JSON.stringify(rec.backupJson(playedState())));
	const r = rec.mergeBackup(here, b);
	assert.deepEqual(r, { added: 2, replaced: 1, kept: 0 });
	assert.equal(here.solves[id(0)].ms, 50000, 'the earlier solve won');
	assert.equal(here.solves[id(9)].ms, 42000, 'a solve only here stays');
	// and the other way round: the browser's earlier solve stays
	const early = rec.emptyState();
	rec.addSolve(early, solveOf(P(id(0), '2026-11-19'), { at: '2026-11-19T07:00:00.000Z', ms: 11000 }));
	assert.equal(rec.mergeBackup(early, b).kept, 1);
	assert.equal(early.solves[id(0)].ms, 11000);
});

test('backup: the dot shows solves in no file; an export clears it', () => {
	const st = playedState();
	assert.equal(rec.unsaved(st).length, 3);
	rec.markExported(st, new Date('2026-11-22T10:00:00.000Z'));
	assert.deepEqual(rec.unsaved(st), []);
	assert.equal(st.lastExport, '2026-11-22T10:00:00.000Z');
	rec.addSolve(st, solveOf(P(id(7), '2026-11-23'), { at: '2026-11-23T08:00:00.000Z' }));
	assert.deepEqual(rec.unsaved(st), [id(7)]);
});

test('backup: a file of the earlier name (kind wortnetz-backup) reads as one of this name', () => {
	const solves = [{ puzzle: id(1), at: '2026-11-19T08:00:00.000Z', ms: 1000, active: 1000, date: '2026-11-19' }];
	const old = rec.readBackup(JSON.stringify({ app: 'wortnetz', kind: 'wortnetz-backup', v: 2, solves, started: {}, settings: { hideTime: true } }));
	const now = rec.readBackup(JSON.stringify({ app: 'wortnest', kind: 'wortnest-backup', v: 2, solves, started: {}, settings: { hideTime: true } }));
	assert.ok(old.ok && now.ok);
	assert.deepEqual(old, now);
	assert.equal(rec.backupJson(rec.emptyState()).kind, 'wortnest-backup');
	assert.equal(rec.readBackup('{"kind":"wortnetz-other","v":2}').ok, false);
});

test('backup: a file anyone could have edited: wrong kind, junk fields and bad words are dropped', () => {
	assert.equal(rec.readBackup('nope').ok, false);
	assert.equal(rec.readBackup('{"kind":"xxl-backup"}').ok, false);
	assert.equal(rec.readBackup('{"kind":"wortnest-backup","v":99}').ok, false);
	const b = rec.readBackup(JSON.stringify({ kind: 'wortnest-backup', v: 2, solves: [
		{ puzzle: id(1), at: '2026-11-19T08:00:00.000Z', ms: 1000, found: ['HASE', '<img>', 'x'.repeat(30)], foundAt: { HASE: 5, '<img>': 3 }, evil: 'drop me', ratio: 1e9 },
		{ puzzle: '../../etc', at: '2026-11-19T08:00:00.000Z', ms: 1 },
		{ puzzle: 'nodate', at: 'yesterday', ms: 1 },
		'junk',
	], settings: { hideTime: 'yes', fileName: 'x'.repeat(500), other: 1 } }));
	assert.ok(b.ok);
	assert.equal(b.solves.length, 1);
	assert.deepEqual(b.solves[0].found, ['HASE']);
	assert.deepEqual({ ...b.solves[0].foundAt }, { HASE: 5 });
	assert.equal(b.solves[0].evil, undefined);
	assert.equal(b.solves[0].ratio, undefined);
	assert.deepEqual(b.settings, { hideTime: false, fileName: '', details: false });
});

test('state read back from storage survives junk', () => {
	assert.deepEqual(JSON.stringify(rec.cleanState('garbage')), JSON.stringify(rec.emptyState()));
	const st = rec.cleanState({ v: 2, solves: { [id(1)]: { puzzle: id(2), at: '2026-11-19T08:00:00.000Z', ms: 1 } }, games: [1, {}, null], settings: null });
	assert.deepEqual({ ...st.solves }, {}, 'a solve filed under another id is dropped');
	assert.equal(st.games.length, 1);
});

test('the debug games: kept newest last, at most GAMES_MAX', () => {
	const st = rec.emptyState();
	for (let k = 0; k < rec.GAMES_MAX + 5; k++) rec.keepGame(st, { id: `g${k}`, events: [] });
	assert.equal(st.games.length, rec.GAMES_MAX);
	assert.equal(st.games.at(-1).id, `g${rec.GAMES_MAX + 4}`);
	rec.keepGame(st, { id: `g${rec.GAMES_MAX + 4}`, events: [1] });
	assert.equal(st.games.length, rec.GAMES_MAX, 'the same game replaces itself');
});

test("backup file name: xxl-scorer's rules with Wortnest's default", () => {
	const d = new Date(2026, 10, 18, 22, 0);
	assert.equal(backupFileName('', d), 'wortnest-2026-11-18.json');
	assert.equal(backupFileName('   ', d), 'wortnest-2026-11-18.json');
	assert.equal(backupFileName('...', d), 'wortnest-2026-11-18.json');
	assert.equal(backupFileName('.json', d), 'wortnest-2026-11-18.json');
	assert.equal(backupFileName('netz {date}', d), 'netz 2026-11-18.json');
	assert.equal(backupFileName('a/b:c', d), 'a-b-c.json');
	assert.equal(backupFileName('immer-gleich.json', d), 'immer-gleich.json');
	assert.equal(backupFileName(undefined, d), 'wortnest-2026-11-18.json');
});

test('a played game snapshot carries no Set and restores', () => {
	const G = g.newGame(DAY, { id: 'x' });
	g.start(G, 0);
	const snap = g.snapshot(G, 10);
	assert.equal(snap.bonusSet, undefined);
	assert.equal(snap.p, undefined);
	const st = rec.cleanState({ v: 2, current: { 'bc2f252513c': JSON.parse(JSON.stringify(snap)) } });
	assert.ok(st.current['bc2f252513c']);
});

test('the first run shows on fresh storage only', () => {
	const st = rec.emptyState();
	assert.equal(rec.needsIntro(st), true);
	st.intro = '2026-11-26T08:00:00.000Z';
	assert.equal(rec.needsIntro(st), false);
	assert.equal(rec.cleanState(JSON.parse(JSON.stringify(st))).intro, st.intro, 'kept across a reload');
	const played = playedState();
	assert.equal(played.intro, null);
	assert.equal(rec.needsIntro(played), false, '0.1 played here: no first run');
	const started = rec.emptyState(); started.started[id(1)] = '2026-11-19T07:00:00.000Z';
	assert.equal(rec.needsIntro(started), false);
	assert.equal(rec.backupJson(st).intro, undefined, 'not part of a backup');
});

test('settings: details shut unless stored otherwise; an older file\'s vibration is dropped', () => {
	assert.deepEqual(rec.cleanSettings(undefined), { hideTime: false, fileName: '', details: false });
	assert.deepEqual(rec.cleanSettings({ vibration: false, details: true, hideTime: 1 }), { hideTime: false, fileName: '', details: true });
});

// keys a crafted file or storage might bring: own names of Object.prototype, and __proto__
const PROTO = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'isPrototypeOf'];

test('ids: only board ids and the example; prototype names never become keys', () => {
	const at = '2026-11-19T08:00:00.000Z';
	const solves = Object.fromEntries([...PROTO, '../../etc', 'a1-500', 'B0000000001', id(1)].map(k => [k, { puzzle: k, at, ms: 1 }]));
	// JSON.parse makes "__proto__" an own key, as a file or storage would bring it
	const text = `{"v":2,"solves":${JSON.stringify(solves).replace('{', '{"__proto__":{"puzzle":"__proto__","at":"x","ms":1},')},`
		+ `"started":{"__proto__":"${at}","constructor":"${at}","example":"${at}","${id(2)}":"${at}"},`
		+ `"current":{"__proto__":{"a":1},"toString":{},"${id(3)}":{}},"inFile":{"__proto__":true,"valueOf":true,"${id(1)}":true}}`;
	const st = rec.cleanState(JSON.parse(text));
	assert.deepEqual(Object.keys(st.solves), [id(1)]);
	assert.deepEqual(Object.keys(st.started).sort(), [id(2), 'example'].sort());
	assert.deepEqual(Object.keys(st.current), [id(3)]);
	assert.deepEqual(Object.keys(st.inFile), [id(1)]);
	for (const m of [st.solves, st.started, st.current, st.inFile]) {
		assert.equal(Object.getPrototypeOf(m), null);
		for (const k of PROTO) assert.equal(m[k], undefined, k);
	}
	assert.equal(Object.getPrototypeOf(st.solves[id(1)].foundAt), null);
	// the same keys in a backup file
	const b = rec.readBackup(`{"kind":"wortnest-backup","v":2,"solves":${JSON.stringify(Object.values(solves))},`
		+ `"started":{"__proto__":"${at}","toString":"${at}","${id(4)}":"${at}"}}`);
	assert.ok(b.ok);
	assert.deepEqual(b.solves.map(s => s.puzzle), [id(1)]);
	assert.deepEqual(Object.keys(b.started), [id(4)]);
	const into = rec.emptyState();
	rec.mergeBackup(into, b);
	assert.equal(Object.getPrototypeOf(into.solves), null);
	assert.equal(rec.stats(into).solved, 1);
	assert.equal(rec.stats(into).played, 2);
	// a stored state survives JSON both ways with its maps prototype-free
	const back = rec.cleanState(JSON.parse(JSON.stringify(into)));
	assert.deepEqual(Object.keys(back.solves), [id(1)]);
});

test('backup limits: file size, entries', () => {
	const head = '{"kind":"wortnest-backup","v":2,';
	assert.deepEqual(rec.readBackup(' '.repeat(rec.BACKUP_MAX_BYTES + 1)), { ok: false, error: rec.BACKUP_TOO_BIG });
	assert.equal(rec.readBackup(null).ok, false);
	const many = n => Array.from({ length: n }, (_, k) => ({ puzzle: id(k), at: '2026-11-19T08:00:00.000Z', ms: 1 }));
	assert.deepEqual(rec.readBackup(`${head}"solves":${JSON.stringify(many(rec.ENTRIES_MAX + 1))}}`), { ok: false, error: rec.BACKUP_TOO_BIG });
	const starts = n => Object.fromEntries(Array.from({ length: n }, (_, k) => [id(k), '2026-11-19T08:00:00.000Z']));
	assert.equal(rec.readBackup(`${head}"started":${JSON.stringify(starts(rec.ENTRIES_MAX + 1))}}`).ok, false);
	const full = rec.readBackup(`${head}"solves":${JSON.stringify(many(rec.ENTRIES_MAX))},"started":${JSON.stringify(starts(rec.ENTRIES_MAX))}}`);
	assert.ok(full.ok);
	assert.equal(full.solves.length, rec.ENTRIES_MAX);
	// storage read back: the same limits
	const st = rec.cleanState({ v: 2, started: starts(rec.ENTRIES_MAX + 10) });
	assert.equal(Object.keys(st.started).length, rec.ENTRIES_MAX);
	// a real year of daily play stays far below the file limit
	const year = JSON.stringify(rec.backupJson((() => {
		const y = rec.emptyState();
		for (let k = 0; k < 365; k++) rec.addSolve(y, solveOf(P(id(k), '2026-11-26'), { at: '2026-11-26T08:00:00.000Z' }));
		return y;
	})()), null, '\t');
	assert.ok(year.length * 8 < rec.BACKUP_MAX_BYTES, `a year: ${year.length} bytes`);
});

test("times: only the page's own form, as toISOString writes it; ordered as times", () => {
	assert.ok(rec.isTime(new Date('2026-11-19T07:12:08.712Z').toISOString()));
	assert.ok(rec.isTime('2026-11-19T07:12:08.712Z'));
	// V8 reads "2026-11-19 (and then two megabytes)" as a date; Safari reads less: neither counts
	const long = `2026-11-19 (${'x'.repeat(100)})`;
	assert.ok(!Number.isNaN(Date.parse(long)));
	const odd = ['1', '2026-11-19', '2026-11-19T07:12:08Z', '2026-11-19T07:12:08.7Z', '2026-11-19T08:12:08.712+01:00',
		'2026-02-30T00:00:00.000Z', '2026-11-19T24:00:00.000Z', ' 2026-11-19T07:12:08.712Z', long, 1763536328712, null, {}];
	for (const v of odd) assert.ok(!rec.isTime(v), String(v));
	// a backup file: a solve or a start with such a time brings nothing
	const head = '{"kind":"wortnest-backup","v":2,';
	const solve = (k, at) => ({ puzzle: id(k), at, ms: 1000 });
	const b = rec.readBackup(`${head}"solves":${JSON.stringify(odd.map((v, k) => solve(k, v)).concat(solve(99, '2026-11-19T07:12:08.712Z')))},` +
		`"started":${JSON.stringify(Object.fromEntries(odd.map((v, k) => [id(k), v]).concat([[id(99), '2026-11-19T07:00:00.000Z']])))}}`);
	assert.deepEqual(b.solves.map(x => x.puzzle), [id(99)]);
	assert.deepEqual(Object.keys(b.started), [id(99)]);
	// storage read back: the same
	const st = rec.cleanState({ v: 2, solves: Object.fromEntries(odd.map((v, k) => [id(k), solve(k, v)])), started: Object.fromEntries(odd.map((v, k) => [id(k), v])), lastExport: '1', intro: long });
	assert.deepEqual([Object.keys(st.solves).length, Object.keys(st.started).length, st.lastExport, st.intro], [0, 0, null, null]);
	// "first solve wins" by time: a file's "1" no longer replaces a real solve (it is no time)
	const mine = playedState();
	const real = mine.solves[id(0)];
	const r = rec.mergeBackup(mine, rec.readBackup(`${head}"solves":[${JSON.stringify({ ...real, at: '1' })}]}`));
	assert.deepEqual(r, { added: 0, replaced: 0, kept: 0 });
	assert.equal(mine.solves[id(0)].at, real.at);
	// an earlier solve in a file still wins, a later one doesn't
	const earlier = { ...real, at: '2026-11-19T07:59:59.999Z', ms: 1234 };
	const later = { ...mine.solves[id(1)], at: '2026-11-20T23:00:00.000Z', ms: 4321 };
	assert.deepEqual(rec.mergeBackup(mine, rec.readBackup(`${head}"solves":${JSON.stringify([earlier, later])}}`)), { added: 0, replaced: 1, kept: 1 });
	assert.equal(mine.solves[id(0)].ms, 1234);
	assert.notEqual(mine.solves[id(1)].ms, 4321);
	assert.deepEqual(rec.solvesInOrder(mine).map(x => x.puzzle), [id(0), id(1), id(2)]);
});

// Security review round 2: what an import, a long game or stored junk could still do.
const at = k => new Date(Date.UTC(2026, 10, 19) + k * 60000).toISOString();
const solvesState = (from, n) => {
	const st = rec.emptyState();
	for (let k = from; k < from + n; k++) { st.solves[id(k)] = { puzzle: id(k), at: at(k), ms: 1, found: [], bonus: [], foundAt: {} }; st.inFile[id(k)] = true; }
	return st;
};
const fileOf = (from, n, started = {}) => ({ ok: true, solves: Object.values(solvesState(from, n).solves), started, settings: rec.cleanSettings(null) });

test('an import that would take solves or starts past ENTRIES_MAX is refused, nothing changed', () => {
	const st = solvesState(0, 4000), before = JSON.stringify(st);
	assert.equal(rec.mergeBackup(st, fileOf(3000, 2001)), null, '4000 here and 1001 new are 5001');
	assert.equal(JSON.stringify(st), before);
	assert.deepEqual(rec.mergeBackup(st, fileOf(3000, 2000)), { added: 1000, replaced: 0, kept: 1000 }, 'exactly 5000 fit');
	assert.equal(rec.cleanState(JSON.parse(JSON.stringify(st))).solves[id(4999)].at, at(4999), 'and survive a reload');
	const starts = (from, n) => Object.fromEntries(Array.from({ length: n }, (_, k) => [id(from + k), at(from + k)]));
	const here = rec.emptyState();
	here.started = starts(0, 3000);
	assert.equal(rec.mergeBackup(here, fileOf(0, 0, starts(1000, 4001))), null, '3000 here and 2001 new: the same for starts');
	assert.equal(Object.keys(here.started).length, 3000);
	assert.match(rec.MERGE_TOO_BIG, /^Zusammen mit diesem Browser mehr als 5000 Spiele/);
});

test('storage past ENTRIES_MAX keeps the newest solves, starts and unfinished games', () => {
	// stored oldest last: insertion order must not decide
	const st = solvesState(10, rec.ENTRIES_MAX), old = solvesState(0, 10);
	const stored = { v: 2, solves: { ...st.solves, ...old.solves }, inFile: { ...st.inFile, ...old.inFile }, started: {}, current: {} };
	for (let k = rec.ENTRIES_MAX + 9; k >= 0; k--) {
		stored.started[id(k)] = at(k);
		stored.current[id(k)] = { startedAt: at(k), events: [] };
	}
	const back = rec.cleanState(JSON.parse(JSON.stringify(stored)));
	for (const part of ['solves', 'started', 'current', 'inFile']) {
		assert.equal(Object.keys(back[part]).length, rec.ENTRIES_MAX, part);
		assert.ok(back[part][id(rec.ENTRIES_MAX + 9)], `${part}: the newest kept`);
		assert.equal(back[part][id(9)], undefined, `${part}: the oldest gone`);
	}
});

test('a solve after more than a day of active time is kept, up to TIME_MAX', () => {
	const st = rec.emptyState(), day = 864e5;
	assert.ok(rec.addSolve(st, solveOf(P(id(1), '2026-11-19'), { at: '2026-11-20T09:00:00.000Z', ms: day + 5000, active: day + 9000 })));
	const back = rec.cleanState(JSON.parse(JSON.stringify(st))).solves[id(1)];
	assert.deepEqual([back.ms, back.active], [day + 5000, day + 9000], 'through a reload');
	assert.equal(rec.addSolve(st, solveOf(P(id(2), '2026-11-19'), { at: '2026-11-20T09:00:00.000Z', ms: rec.TIME_MAX + 1 })), false);
	// the same cap as a stored game's
	const G = g.newGame(DAY, { id: 'x' });
	g.start(G, 0);
	assert.equal(g.restore(g.snapshot(G, day + 1000), DAY).run, day + 1000);
});

test("stored games' events: a list of objects, whatever storage held (the debug report reads them)", () => {
	const junk = [5, 'x', null, {}, [null, 3, { ty: 'word', w: 'NETZ' }]];
	const st = rec.cleanState({
		v: 2,
		games: junk.map((events, k) => ({ id: `g${k}`, events })),
		current: Object.fromEntries(junk.map((events, k) => [id(k), { startedAt: at(k), events }])),
	});
	const all = [...st.games, ...Object.values(st.current)];
	assert.equal(all.length, 10);
	for (const x of all) assert.ok(Array.isArray(x.events) && x.events.every(e => e && typeof e === 'object' && !Array.isArray(e)));
	assert.deepEqual(st.games.at(-1).events, [{ ty: 'word', w: 'NETZ' }]);
	// what debugReport's pick does with them
	assert.deepEqual(all.flatMap(x => x.events.filter(e => e.ty === 'word').map(e => e.w)), ['NETZ', 'NETZ']);
	const long = rec.cleanState({ v: 2, games: [{ events: Array.from({ length: rec.EVENTS_MAX + 3 }, (_, t) => ({ t })) }] });
	assert.equal(long.games[0].events.length, rec.EVENTS_MAX);
});

// 1.0's fresh start: storage and backup files of version 1 keep only the days from FRESH on, and
// the factor as it stood, as factor0.

/** version 1 as 0.8 kept it: two old days, the fresh day, a numbered Kopfnuss, a skip */
function v1State() {
	const old1 = P(id(1), '2026-12-10'), old2 = P(id(2), '2026-12-11'), day1 = P(id(3), rec.FRESH);
	const s = (p, at, ms, extra = {}) => ({ ...solveOf(p, { at, ms, date: p.date }), ...extra });
	return {
		solves: {
			[id(1)]: s(old1, '2026-12-10T08:00:00.000Z', 60000),
			[id(2)]: { ...s(old2, '2026-12-11T08:00:00.000Z', 90000), formula: 2, ratio: 50 },	// an older formula: not in the factor
			[id(3)]: s(day1, '2026-12-12T08:00:00.000Z', 80000),
			[id(4)]: { ...s(P(id(4)), '2026-12-12T09:00:00.000Z', 400000), date: undefined, kopfnuss: 7 },
		},
		started: { [id(1)]: '2026-12-10T07:59:00.000Z', [id(3)]: '2026-12-12T07:59:00.000Z', [id(4)]: '2026-12-12T08:30:00.000Z', [id(5)]: '2026-12-12T10:00:00.000Z', [id(6)]: '2026-12-09T10:00:00.000Z' },
		current: { [id(5)]: { date: rec.FRESH, startedAt: '2026-12-12T10:00:00.000Z', events: [] }, [id(6)]: { date: '2026-12-09', startedAt: '2026-12-09T10:00:00.000Z', events: [] } },
		games: [{ id: 'g1', puzzle: id(1), date: '2026-12-10', events: [] }, { id: 'g3', puzzle: id(3), date: rec.FRESH, events: [] }, { id: 'g4', puzzle: id(4), date: null, kopfnuss: 7, events: [] }],
		inFile: { [id(1)]: true, [id(3)]: true },
		skipped: { 8: '2026-12-11T19:00:00.000Z' },
		settings: { hideTime: true, fileName: 'netz', details: true, vibration: false },
		intro: '2026-11-20T08:00:00.000Z',
		lastExport: '2026-12-12T08:05:00.000Z',
	};
}
/** factor0 of v1State: in version 1's window, the days before FRESH with a ratio of today's formula (one) */
const v1Factor = v => factorOf([v.solves[id(1)].ratio]);

test('storage of version 1: the days from FRESH on kept, everything older and the Kopfnüsse dropped, the factor as factor0', () => {
	const v = v1State();
	const st = rec.cleanState(JSON.parse(JSON.stringify(v)));
	assert.equal(st.v, rec.STATE_VERSION);
	assert.deepEqual(Object.keys(st.solves), [id(3)]);
	assert.deepEqual(Object.keys(st.started).sort(), [id(3), id(5)], 'an older day\'s start, the Kopfnuss\'s and one without a date gone');
	assert.deepEqual(Object.keys(st.current), [id(5)]);
	assert.deepEqual(st.games.map(x => x.id), ['g3']);
	assert.deepEqual(Object.keys(st.inFile), [id(3)]);
	assert.equal(st.skipped, undefined);
	const f = v1Factor(v);
	assert.equal(f.n, 1, 'an older formula\'s ratio and the kept day aside');
	assert.deepEqual(st.factor0, f);
	assert.deepEqual([st.settings, st.intro, st.lastExport], [{ hideTime: true, fileName: 'netz', details: true }, v.intro, v.lastExport]);
	assert.equal(rec.needsIntro(st), false);
	assert.deepEqual(JSON.parse(JSON.stringify(rec.cleanState(JSON.parse(JSON.stringify(st))))), JSON.parse(JSON.stringify(st)), 'version 2 reads back as it is');
	// nothing of version 1 at all: no factor0
	assert.equal(rec.cleanState({ solves: {} }).factor0, null);
});

test('a backup file of version 1: the same as its storage, no error; its starts by the puzzles the page has', () => {
	const v = v1State();
	const file = { app: 'wortnest', kind: rec.BACKUP_KIND, v: 1, made: '2026-12-12T10:00:00.000Z', solves: Object.values(v.solves), started: v.started, skipped: v.skipped, settings: v.settings };
	const b = rec.readBackup(JSON.stringify(file), k => k === id(5));
	assert.ok(b.ok);
	assert.deepEqual(b.solves.map(s => s.puzzle), [id(3)]);
	assert.deepEqual(Object.keys(b.started).sort(), [id(3), id(5)]);
	assert.deepEqual(b.factor0, v1Factor(v));
	assert.deepEqual(b.settings, { hideTime: true, fileName: 'netz', details: true });
	assert.deepEqual(Object.keys(rec.readBackup(JSON.stringify(file)).started), [id(3)], 'a start of no known puzzle: gone');
	const into = rec.emptyState();
	rec.mergeBackup(into, b);
	assert.deepEqual(into.factor0, b.factor0);
	assert.equal(rec.stats(into).solved, 1);
});

test('factor0: n solves of ratio f in front of the newest, until FACTOR_N newer ones push it out', () => {
	const st = rec.emptyState();
	st.factor0 = { f: 2, n: 4 };
	assert.deepEqual(rec.factorNow(st), { f: 2, n: 4 });
	const r = [];
	for (let k = 0; k < FACTOR_N; k++) {
		const d = `2026-12-${String(12 + k).padStart(2, '0')}`;
		const s = solveOf(P(id(k), d), { at: `${d}T08:00:00.000Z`, date: d });
		rec.addSolve(st, s); r.push(s.ratio);
		assert.deepEqual(rec.factorNow(st), factorOf([2, 2, 2, 2, ...r]), `${k + 1} solves`);
	}
	assert.deepEqual(rec.factorNow(st), factorOf(r), 'pushed out');
	// a Kopfnuss never counts, here either
	const k = P(id(99), '2026-12-12');
	rec.addSolve(st, { ...solveOf(k, { at: '2026-12-30T08:00:00.000Z', date: k.date }), kopfnuss: true, ratio: 9 });
	assert.deepEqual(rec.factorNow(st), factorOf(r));
});

test('factor0 in the backup file: kept, restored; a file without it leaves this one\'s; junk is none', () => {
	const st = playedState();
	st.factor0 = { f: 1.3, n: 7 };
	const b = rec.readBackup(JSON.stringify(rec.backupJson(st)));
	assert.equal(rec.backupJson(st).v, 2);
	assert.deepEqual(b.factor0, { f: 1.3, n: 7 });
	const fresh = rec.emptyState();
	rec.mergeBackup(fresh, b);
	assert.deepEqual(rec.factorNow(fresh), rec.factorNow(st));
	const none = rec.readBackup(JSON.stringify(rec.backupJson(playedState())));
	assert.equal(none.factor0, null);
	rec.mergeBackup(fresh, none);
	assert.deepEqual(fresh.factor0, { f: 1.3, n: 7 });
	for (const x of [null, 5, { f: 0, n: 3 }, { f: 1, n: 0 }, { f: 1, n: 2.5 }, { f: 1, n: FACTOR_N + 1 }, { f: '1', n: 3 }, [1, 3]]) assert.equal(rec.cleanFactor0(x), null, JSON.stringify(x));
	assert.deepEqual(rec.cleanState({ v: 2, factor0: { f: 1.1, n: 3, x: 1 } }).factor0, { f: 1.1, n: 3 });
});

test('factor0: the factor goes on as version 1 had it; an unnumbered solve of a day before FRESH by its board\'s expected time', () => {
	// a board of 2026-12-10 (expected 124186 ms by today's formula), its solve kept before the formula had a number
	const B = 'b0d9164902b';
	const v = { solves: {} };
	const r = [];
	for (let k = 0; k < 12; k++) {
		const date = `2026-11-${String(19 + k).padStart(2, '0')}`;
		const s = { puzzle: id(100 + k), date, at: `${date}T08:00:00.000Z`, ms: 60000 + 1000 * k, ratio: 0.5 + k / 20, formula: FORMULA };
		v.solves[s.puzzle] = s; r.push(s.ratio);
	}
	v.solves[B] = { puzzle: B, date: '2026-12-10', at: '2026-12-10T08:00:00.000Z', ms: 99000, ratio: 77 };
	r.push(99000 / 124186);
	const day1 = { ...solveOf(P(id(3), rec.FRESH), { at: '2026-12-12T08:00:00.000Z', date: rec.FRESH }) };
	v.solves[day1.puzzle] = day1;
	const st = rec.cleanState(JSON.parse(JSON.stringify(v)));
	assert.equal(st.factor0.n, FACTOR_N - 1, 'the kept day takes its own place in the window');
	const byId = new Map([[day1.puzzle, P(id(3), rec.FRESH)]]);
	const v1 = factorOf([...r, day1.ratio]);	// version 1: its newest FACTOR_N
	const now = rec.factorNow(st, k => byId.get(k));
	assert.equal(now.n, FACTOR_N);
	assert.ok(Math.abs(now.f - v1.f) < 1e-12, `${now.f} vs ${v1.f}`);
	assert.equal(rec.factorNow(st, k => byId.get(k), null, 'ratioActive').n, 1, 'the active time\'s factor: no prior');
});
