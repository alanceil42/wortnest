// The end screen's words (src/core/recap.js), and their times from the game to the backup file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foundWords, notable, solveTimes } from '../src/core/recap.js';
import * as g from '../src/core/game.js';
import * as rec from '../src/core/records.js';

const S = o => Object.fromEntries(Object.entries(o).map(([w, s]) => [w, s * 1000]));
// a made-up game on the first day's board: 14 words and 3 bonus words in 2:49
const GAME = {
	found: ['POST', 'OSTEN', 'APOSTEL', 'EITEL', 'GELTEN', 'KAPITEL', 'LEITEN', 'POSTEN', 'SEITE', 'SELEN', 'SELTEN', 'STELE', 'STIEL', 'VORPOSTEN'],
	bonus: ['SEITEN', 'GELTE', 'POSTE'],
	activeAt: S({ POST: 9, OSTEN: 15, APOSTEL: 29, EITEL: 31, GELTEN: 34, KAPITEL: 65, LEITEN: 73, POSTEN: 78, SEITE: 79, SELEN: 127, SELTEN: 139, STELE: 143, STIEL: 162, VORPOSTEN: 169, SEITEN: 45, GELTE: 52, POSTE: 152 }),
};

test('the words in the order found, a gap counted from the word before of either kind', () => {
	const ws = foundWords(GAME);
	assert.deepEqual(ws.map(x => x.w), ['POST', 'OSTEN', 'APOSTEL', 'EITEL', 'GELTEN', 'SEITEN', 'GELTE', 'KAPITEL', 'LEITEN', 'POSTEN', 'SEITE', 'SELEN', 'SELTEN', 'STELE', 'POSTE', 'STIEL', 'VORPOSTEN']);
	const of = w => { const { extra, at, gap, after } = ws.find(x => x.w === w); return [extra, at, gap, after]; };
	assert.deepEqual(of('POST'), [false, 9, 9, '']);
	assert.deepEqual(of('SELEN'), [false, 127, 48, 'SEITE']);
	assert.deepEqual(of('SEITEN'), [true, 45, 11, 'GELTEN']);
	assert.deepEqual(of('KAPITEL'), [false, 65, 13, 'GELTE']);
});

test('three of them: the longest search, the fastest three, the last word', () => {
	assert.deepEqual(notable(foundWords(GAME)), [
		{ kind: 'longest', words: ['SELEN'], s: 48 },
		{ kind: 'fastest', words: ['APOSTEL', 'EITEL', 'GELTEN'], s: 5 },
		{ kind: 'last', words: ['VORPOSTEN'], s: 169 },
	]);
	// the first word can be the longest search, a bonus word one of the fastest; of equals the first
	const e = { found: ['AAAA', 'BBBB', 'CCCC', 'DDDD'], bonus: ['XXXX'], activeAt: S({ AAAA: 40, BBBB: 50, XXXX: 51, CCCC: 60, DDDD: 61 }) };
	assert.deepEqual(notable(foundWords(e)).map(x => [x.words.join(), x.s]), [['AAAA', 40], ['BBBB,XXXX,CCCC', 10], ['DDDD', 61]]);
	assert.deepEqual(notable(foundWords({ ...e, activeAt: S({ AAAA: 1, BBBB: 2 }) })), [], 'fewer than three with a time');
});

test('a gap agrees with the seconds shown on both sides', () => {
	const ws = foundWords({ found: ['AAAA', 'BBBB', 'CCCC'], bonus: [], activeAt: { AAAA: 28600, BBBB: 30400, CCCC: 34400 } });
	assert.deepEqual(ws.map(x => [x.at, x.gap]), [[29, 29], [30, 1], [34, 4]]);
	assert.equal(notable(ws)[1].s, 5);
});

test('words without a time come last, in the order kept', () => {
	const { SEITEN, POSTE, ...some } = GAME.activeAt;
	const ws = foundWords({ ...GAME, activeAt: some });
	assert.deepEqual(ws.slice(-2).map(x => [x.w, x.extra, x.at, x.gap, x.after]), [['SEITEN', true, null, null, ''], ['POSTE', true, null, null, '']]);
	assert.equal(ws.length, 17);
	assert.equal(notable(ws)[2].words[0], 'VORPOSTEN');
});

test('a solve without active times: the clock\'s only where no bonus word moved the clock', () => {
	const e = { found: ['AAAA', 'BBBB', 'CCCC'], foundAt: S({ AAAA: 5, BBBB: 9, CCCC: 30 }), activeAt: null };
	assert.deepEqual(foundWords({ ...e, bonus: [] }).map(x => x.at), [5, 9, 30]);
	assert.deepEqual(foundWords({ ...e, bonus: ['XXXX'] }).map(x => x.at), [null, null, null, null]);
	assert.deepEqual(foundWords({ found: ['AAAA'], bonus: [] }).map(x => x.at), [null]);
});

test('the times of a kept solve: its own first, the rest from its game\'s log', () => {
	const events = [{ t: 5000, ty: 'word', w: 'AAAA', res: 'target' }, { t: 7000, ty: 'word', w: 'XXXX', res: 'bonus' }];
	const game = { puzzle: 'p', solved: true, replay: false, final: 100, events };
	const s = { puzzle: 'p', ms: 100, activeAt: { AAAA: 5001 } };
	assert.deepEqual(solveTimes(s, [game], g.activeAt), { AAAA: 5001, XXXX: 7000 });
	assert.deepEqual(solveTimes({ puzzle: 'p', ms: 100 }, [game], g.activeAt), { AAAA: 5000, XXXX: 7000 });
	for (const other of [{ ...game, replay: true }, { ...game, solved: false }, { ...game, final: 99 }, { ...game, puzzle: 'q' }])
		assert.equal(solveTimes(s, [other], g.activeAt), s.activeAt, 'another game\'s log is not this solve\'s');
	assert.equal(solveTimes({ puzzle: 'p', ms: 100 }, [], g.activeAt), null);
});

test('a bonus word\'s active time lasts: played, resumed, solved, stored, exported, imported', () => {
	const DAY = JSON.parse(readFileSync(new URL('fixtures/day-2026-11-26.json', import.meta.url), 'utf8'));
	const p = DAY.days ? DAY.days[0] : DAY;
	const targets = Object.entries(p.targets);
	let G = g.newGame(p);
	g.start(G, 0, '2026-11-26T07:16:00.000Z');
	// a bonus word's path: any walk along the lines that spells one
	const walk = path => {
		if (path.length >= g.MIN_LEN && G.bonusSet.has(g.word(G, path))) return path;
		if (path.length >= 9) return null;
		for (const [a, b] of p.edges) for (const [x, y] of [[a, b], [b, a]]) if (x === path.at(-1) && !path.includes(y)) { const r = walk([...path, y]); if (r) return r; }
		return null;
	};
	let bonus = null;
	for (let i = 0; i < 16 && !bonus; i++) bonus = walk([i]);
	g.submit(G, targets[0][1].paths[0], 4000);
	assert.equal(g.submit(G, bonus, 9000).res, 'bonus');
	G = g.restore(JSON.parse(JSON.stringify(g.snapshot(G, 10000))), p);	// a reload
	g.resume(G, 50000);
	targets.slice(1).forEach(([, t], i) => g.submit(G, t.paths[0], 52000 + 1000 * i));
	assert.ok(G.solved);
	const w = G.bonus[0], st = rec.emptyState();
	assert.ok(rec.addSolve(st, { puzzle: p.id, date: p.date, at: '2026-11-26T07:17:51.505Z', ms: G.final, active: G.active, found: G.found, foundAt: G.foundAt, activeAt: g.activeAt(G.events), bonus: G.bonus }));
	const all = s => [s.activeAt[w], s.activeAt[targets[0][0]], Object.keys(s.activeAt).length];
	const want = [9000, 4000, targets.length + 1];
	assert.deepEqual(all(st.solves[p.id]), want);
	const back = rec.cleanState(JSON.parse(JSON.stringify(st)));
	assert.deepEqual(all(back.solves[p.id]), want, 'after a reload');
	const other = rec.emptyState();
	rec.mergeBackup(other, rec.readBackup(JSON.stringify(rec.backupJson(back))));
	assert.deepEqual(all(other.solves[p.id]), want, 'after an export and import');
	assert.deepEqual(foundWords(other.solves[p.id]).map(x => x.w)[1], w);
});
