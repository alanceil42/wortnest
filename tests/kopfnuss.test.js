// Kopfnüsse (src/core/kopfnuss.js, and their parts in game.js, records.js, share.js): each day's
// "kn" in its batch, what its card offers, hints back on each new day, and a solve that counts for
// Gelöst but never for the factor or the streak.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as kn from '../src/core/kopfnuss.js';
import * as g from '../src/core/game.js';
import * as rec from '../src/core/records.js';
import { ratios, FORMULA } from '../src/core/timing.js';
import { streak } from '../src/core/days.js';
import { shareText } from '../src/core/share.js';

const DAY = JSON.parse(readFileSync(new URL('./fixtures/day-2026-11-26.json', import.meta.url), 'utf8'));
const RARE = Object.keys(DAY.targets)[0];
/** a day of a batch with its Kopfnuss (the fixture's board again, under another id) */
const KN = { id: 'b00000000aa', letters: DAY.letters, edges: DAY.edges, targets: DAY.targets, bonus: DAY.bonus, rare: RARE };
const day = (date, kn = KN, id = 'b0000000001') => ({ ...DAY, id, date, kn });

test('a day\'s Kopfnuss: a puzzle with its day\'s date and "kopfnuss": true; one not in its shape is none, the day stays', () => {
	const k = kn.ofDay(day('2026-12-13'));
	assert.equal(k.id, KN.id);
	assert.equal(k.date, '2026-12-13');
	assert.equal(k.kopfnuss, true);
	assert.equal(k.rare, RARE);
	assert.deepEqual(kn.ofDay(day('2026-12-13', { ...KN, bonus: undefined })).bonus, []);
	for (const bad of [undefined, null, [], 'x', { ...KN, id: 'x' }, { ...KN, id: 'B00000000AA' }, { ...KN, letters: DAY.letters.slice(1) },
		{ ...KN, edges: null }, { ...KN, targets: [] }, { ...KN, rare: 5 }, { ...KN, rare: 'NIRGENDS' }, { ...KN, rare: 'toString' }])
		assert.equal(kn.ofDay({ ...DAY, date: '2026-12-13', kn: bad }), null, String(JSON.stringify(bad)).slice(0, 60));
	assert.equal(kn.ofDay(null), null);
	const m = kn.byDate(new Map([['2026-12-12', day('2026-12-12')], ['2026-12-13', day('2026-12-13', null)], ['2026-12-14', day('2026-12-14', { ...KN, id: 'b00000000bb' })]]));
	assert.deepEqual([...m.keys()], ['2026-12-12', '2026-12-14']);
	assert.equal(m.get('2026-12-14').id, 'b00000000bb');
});

test('the card: play, resume once started, solved once solved', () => {
	const k = kn.ofDay(day('2026-12-13'));
	assert.equal(kn.state(k, {}, {}), 'play');
	assert.equal(kn.state(k, {}, { [k.id]: { startedAt: null } }), 'play', 'opened, never started');
	assert.equal(kn.state(k, {}, { [k.id]: { startedAt: '2026-12-13T20:00:00.000Z' } }), 'resume');
	assert.equal(kn.state(k, { [k.id]: { puzzle: k.id } }, { [k.id]: { startedAt: '2026-12-13T20:00:00.000Z' } }), 'solved');
	assert.equal(kn.state(k, { b0000000001: {} }, {}), 'play', 'its day\'s solve is not its own');
});

test('hints: a day\'s game has 3 again on the next day too; one stored without its hint day goes by its start', () => {
	const G = g.newGame(DAY, { id: 'd1' });
	assert.equal(g.newHintDay(G, '2026-12-10'), false);
	g.start(G, 0, '2026-12-10T20:00:00.000Z');
	for (const t of [1, 2, 3]) g.hint(G, t, () => 0);
	assert.equal(g.newHintDay(G, '2026-12-10'), false, 'the same day: none come back');
	assert.equal(g.newHintDay(G, '2026-12-11', 50), true, 'the day turns with the game on the board');
	assert.deepEqual([G.hints, G.used, g.hintsUsed(G)], [3, 3, 3]);
	const old = { ...JSON.parse(JSON.stringify(g.snapshot(G, 60))), hints: 0, used: 0, hintDay: null };
	assert.equal(g.newHintDay(g.restore(old, DAY), '2026-12-10'), false, 'started that day (Berlin)');
	const back = g.restore(old, DAY);
	assert.equal(g.newHintDay(back, '2026-12-11'), true);
	assert.deepEqual([back.hints, back.used], [3, 3]);
	const late = g.restore({ ...old, startedAt: '2026-12-10T23:30:00.000Z' }, DAY);
	assert.equal(g.newHintDay(late, '2026-12-11'), false, '00:30 in Berlin is the 11th');
});

test('hints: a Kopfnuss started with 2 used, reopened the next day, has 3 again; the end counts 2 + the new day\'s', () => {
	const p = kn.ofDay(day('2026-12-10'));
	const G = g.newGame(p, { id: 'k1' });
	assert.equal(G.kopfnuss, true);
	assert.equal(g.newHintDay(G, '2026-12-10'), false, 'the first day: nothing to reset');
	g.start(G, 0, '2026-12-10T20:00:00.000Z');
	g.submit(G, DAY.targets[Object.keys(DAY.targets)[1]].paths[0], 1000);
	g.hint(G, 2000, () => 0); g.hint(G, 3000, () => 0);
	assert.equal(g.hintsUsed(G), 2);
	const snap = JSON.parse(JSON.stringify(g.snapshot(G, 60000)));
	const same = g.restore(snap, p);
	assert.equal(g.newHintDay(same, '2026-12-10'), false, 'the same day: no reset');
	assert.equal(same.hints, 1);
	const back = g.restore(snap, p);
	assert.equal(g.newHintDay(back, '2026-12-11', 0), true);
	assert.equal(back.hints, g.HINTS);
	assert.equal(back.found.length, 1, 'found words stay');
	assert.equal(back.run, 60000, 'the time stays');
	assert.equal(g.hintsUsed(back), 2);
	g.hint(back, 61000, () => 0);
	assert.equal(g.hintsUsed(back), 3);
	assert.equal(back.events.at(-2).ty, 'hints');
	const again = g.restore(JSON.parse(JSON.stringify(g.snapshot(back, 62000))), p);
	assert.deepEqual([again.used, again.hints, again.hintDay], [2, 2, '2026-12-11'], 'kept through a reload');
	assert.equal(g.restore({ ...snap, used: -1, hintDay: '11.12.2026' }, p).used, 0, 'junk in storage: none');
	const d = g.newGame(DAY);
	assert.equal(d.kopfnuss, false);
	assert.equal(g.newHintDay(d, '2026-12-11'), false, 'a day\'s new board: nothing to reset');
});

/** a solve as the page records it */
function solve(p, at, extra) {
	const r = ratios(p, 300000, 320000);
	return { puzzle: p.id, date: p.date, at, ms: 300000, active: 320000, hints: 2, tries: 1, found: Object.keys(p.targets), foundAt: {}, bonus: [], ratio: r.ratio, ratioActive: r.ratioActive, formula: FORMULA, factorBefore: { f: 1, n: 0 }, ...extra };
}

test('a Kopfnuss solve raises Gelöst and Kopfnüsse, leaves the factor and the streak as they were', () => {
	const st = rec.emptyState();
	const d = { ...DAY, id: 'b0000000001', date: '2026-12-13' };
	rec.addSolve(st, solve(d, '2026-12-13T19:00:00.000Z', { onTime: true }));
	const before = { f: rec.factorNow(st), s: rec.stats(st) };
	const k = kn.ofDay(day('2026-12-13'));
	// the page never gives it onTime; a file might: never the streak
	assert.ok(rec.addSolve(st, solve(k, '2026-12-13T20:00:00.000Z', { kopfnuss: true, onTime: true, ratio: 9, ratioActive: 9 })));
	const s = rec.stats(st);
	assert.equal(s.solved, before.s.solved + 1);
	assert.equal(s.kopfnuss, 1);
	assert.deepEqual(rec.factorNow(st), before.f, 'the factor leaves it out');
	assert.equal(st.solves[k.id].ratio, 9, 'its ratio is kept');
	assert.deepEqual([...s.onTime], [...before.s.onTime]);
	assert.equal(streak(s.onTime, '2026-12-13'), streak(before.s.onTime, '2026-12-13'));
});

test('backup: a Kopfnuss solve reads back as one; "kopfnuss" is true with a date, else dropped', () => {
	const st = rec.emptyState();
	const k = kn.ofDay(day('2026-12-13'));
	rec.addSolve(st, solve(k, '2026-12-13T20:00:00.000Z', { kopfnuss: true }));
	const b = rec.readBackup(JSON.stringify(rec.backupJson(st)));
	assert.ok(b.ok);
	assert.equal(b.solves[0].kopfnuss, true);
	const fresh = rec.emptyState();
	rec.mergeBackup(fresh, b);
	assert.equal(rec.stats(fresh).kopfnuss, 1);
	for (const v of [5, 1, 'true', null]) assert.equal(rec.cleanSolve({ ...solve(k, '2026-12-13T20:00:00.000Z'), kopfnuss: v }).kopfnuss, undefined, String(v));
	assert.equal(rec.cleanSolve({ ...solve(k, '2026-12-13T20:00:00.000Z'), date: undefined, kopfnuss: true }).kopfnuss, undefined, 'no date: no Kopfnuss');
});

test('Teilen after a Kopfnuss: "Kopfnuss" and its day instead of the weekday', () => {
	assert.equal(shareText({ date: '2026-12-13', kopfnuss: true, ms: 527_000, hints: 2, url: 'https://example.github.io/wortnest/' }),
		`\u{1F423} Wortnest, Kopfnuss 13.12.2026\nKüken geschlüpft in 8:47, 2 Tipps\nhttps://example.github.io/wortnest/`);
	assert.equal(shareText({ date: '2027-01-05', kopfnuss: true, ms: 0, hints: 0, hideTime: true }), '\u{1F423}\u2728 Wortnest, Kopfnuss 05.01.2027\nKüken geschlüpft, ohne Tipp');
});

test('every day of the served batches has its Kopfnuss, in its shape', () => {
	const dir = new URL('../puzzles/', import.meta.url);
	const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
	for (const b of index.batches) {
		const days = JSON.parse(readFileSync(new URL(b.file, dir), 'utf8')).days;
		const m = kn.byDate(new Map(days.map(d => [d.date, d])));
		assert.equal(m.size, days.length, `${b.file}: a Kopfnuss every day`);
		assert.equal(new Set([...m.values()].map(k => k.id)).size, m.size, `${b.file}: no board twice`);
		for (const k of m.values()) assert.ok(!days.some(d => d.id === k.id), `${k.date}: a day's board`);
	}
});
