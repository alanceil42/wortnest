// The game core (src/core/game.js): the worked example first, a recorded solve replayed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as g from '../src/core/game.js';

const fx = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
// the board of 2026-11-26 and a solve of it played through the page in Chromium:
// a target, a bonus word, a word not on the list, a pause, a hint, then the rest
const DAY = fx('day-2026-11-26.json');
const PLAY = fx('play-2026-11-26.json');

/** replays a recorded game's events through the core, at their recorded active times */
function replay(p, events) {
	const G = g.newGame(p, { id: 'replay' });
	for (const ev of events) {
		if (ev.ty === 'start') g.start(G, ev.t, PLAY.startedAt);
		else if (ev.ty === 'pause') g.pause(G, ev.why, ev.t);
		else if (ev.ty === 'resume') g.resume(G, ev.t);
		else if (ev.ty === 'hint') {
			// the page's random pick, replayed: the hinted word must be one the core could pick
			const pool = g.hintPool(G);
			let k = G.hintW && !G.found.includes(G.hintW) ? -1 : pool.indexOf(ev.w);
			// recorded before hints went by the lines a word frees: the recorded word, as it was picked
			if (k < 0 && G.hintW !== ev.w) { G.hintW = ev.w; G.hintK = 0; k = 0; }
			assert.deepEqual(g.hint(G, ev.t, () => (k + 0.5) / pool.length), { w: ev.w, k: ev.k });
		} else if (ev.ty === 'word') {
			const r = g.submit(G, ev.path, ev.t, { down: ev.down, backs: ev.backs });
			assert.equal(r.res, ev.res, `${ev.w} at ${ev.t}`);
			assert.equal(r.w, ev.w);
		}
	}
	return G;
}

test('worked example: the recorded solve gives 14 targets, 2 bonus words, 1:27 (87,147 ms)', () => {
	const G = replay(DAY, PLAY.events);
	assert.equal(Object.keys(DAY.targets).length, 14);
	assert.equal(G.found.length, 14);
	assert.deepEqual(G.bonus, ['WERKT', 'RAKETEN']);
	assert.equal(G.tries, 1, 'TAKE: not on the list');
	assert.equal(G.hints, g.HINTS - 1, 'one hint taken');
	assert.ok(G.solved);
	assert.equal(G.final, 87147);
	assert.equal(G.final, PLAY.final);
	assert.equal(G.active, PLAY.active);
	assert.equal(G.active - G.final, 2 * g.BONUS_MS, 'two bonus words, 10 s each');
	const solve = G.events.at(-1);
	assert.equal(solve.ty, 'solve');
	assert.equal(solve.ms, 87147);
	assert.equal(solve.t, 107147);
});

test('worked example: every word is traceable along the lines still visible when it was sent', () => {
	const G = g.newGame(DAY);
	g.start(G, 0);
	for (const ev of PLAY.events.filter(e => e.ty === 'word')) {
		const vis = g.visible(G);
		let path = [ev.path[0]];
		for (const i of ev.path.slice(1)) path = g.extend(vis, path, i).path;
		assert.deepEqual(path, ev.path, ev.w);
		g.submit(G, path, ev.t);
	}
	assert.ok(G.solved);
});

test('letters and lines vanish once no open target uses them; a letter stays while one does', () => {
	// the board: G S T E / O A K H / N R E N / T T E W (index 0-15, row by row)
	const G = g.newGame(DAY);
	g.start(G, 0);
	assert.equal(g.visible(G).nodes.size, 16);
	g.submit(G, [15, 10, 9, 6, 2, 5, 0, 1], 1000);	// WERKTAGS: G (0) is needed by no one now
	let v = g.visible(G);
	assert.ok(!v.nodes.has(0), 'G gone');
	assert.ok(!v.edges.has(g.ek(0, 1)) && !v.edges.has(g.ek(0, 5)));
	assert.ok(v.nodes.has(1), 'S stays for SKAT');
	assert.ok(v.nodes.has(15), 'W stays: WERK and WERT are still open');
	g.submit(G, [15, 10, 9, 6], 2000);	// WERK
	assert.ok(g.visible(G).nodes.has(15), 'W stays for WERT');
	g.submit(G, [15, 10, 9, 12], 3000);	// WERT: now W and its line go
	v = g.visible(G);
	assert.ok(!v.nodes.has(15) && !v.edges.has(g.ek(10, 15)));
});

test('a target with two paths keeps only its first: the last one open shows exactly its path', () => {
	const p = structuredClone(DAY);
	const words = Object.keys(p.targets);
	const last = words[words.length - 1], first = p.targets[last].paths[0];
	const other = [...first].reverse();	// a second path through other tiles' places, as the board may have
	p.targets[last].paths = [first, [(first[0] + 1) % 16, ...other.slice(1)]];
	const G = g.newGame(p);
	g.start(G, 0);
	for (const w of words.slice(0, -1)) g.submit(G, p.targets[w].paths[0], 1000);
	const v = g.visible(G);
	assert.deepEqual([...v.nodes].sort((a, b) => a - b), [...new Set(first)].sort((a, b) => a - b));
	assert.equal(v.edges.size, first.length - 1);
});

test('a bonus word takes 10 s off the clock, a repeat says dup, a short or unknown word fails', () => {
	const G = g.newGame(DAY);
	g.start(G, 0);
	assert.equal(g.submit(G, [15, 10, 9, 6, 2], 5000).res, 'bonus');	// WERKT
	assert.equal(g.clockMs(G, 15000), 5000);
	assert.equal(g.submit(G, [15, 10, 9, 6, 2], 16000).res, 'dup');
	assert.equal(g.submit(G, [15, 10, 9], 17000).res, 'short');	// WER
	assert.equal(g.submit(G, [2, 5, 6, 10], 18000).res, 'invalid');	// TAKE
	assert.equal(G.tries, 1);
	assert.equal(g.submit(G, [15, 10, 9, 6], 19000).res, 'target');	// WERK
	assert.equal(g.submit(G, [15, 10, 9, 6], 19500).res, 'dup');
	assert.equal(G.foundAt.WERK, 9000);
});

test('the clock shown goes under 0 while bonus words are ahead; found times and the solve stay at 0 or more', () => {
	const G = g.newGame(DAY);
	g.start(G, 0);
	assert.equal(g.submit(G, [15, 10, 9, 6, 2], 2000).res, 'bonus');	// WERKT at 2 s
	assert.equal(g.shownMs(G, 3000), -7000);
	assert.equal(g.clockMs(G, 3000), 0);
	assert.equal(g.submit(G, [15, 10, 9, 6], 4000).res, 'target');	// WERK at 4 s: clock -6 s
	assert.equal(G.foundAt.WERK, 0);
	assert.equal(g.shownMs(G, 12000), 2000);
});

test('pause stops the clock; resume goes on; no pause before the start or after the solve', () => {
	const G = g.newGame(DAY);
	assert.equal(g.pause(G, 'clock', 0), false);
	g.start(G, 100);
	assert.equal(g.activeMs(G, 1100), 1000);
	assert.ok(g.pause(G, 'menu', 1100));
	assert.equal(g.activeMs(G, 99999), 1000);
	assert.equal(G.pausedBy, 'menu');
	assert.ok(g.resume(G, 5000));
	assert.equal(g.activeMs(G, 6000), 2000);
	assert.deepEqual(G.events.map(e => e.ty), ['start', 'pause', 'resume']);
});

test('tracing: back onto the letter before takes the last back; unjoined or used letters do nothing', () => {
	const G = g.newGame(DAY);
	const vis = g.visible(G);
	let r = g.extend(vis, [5], 9);	// A-R joined
	assert.deepEqual(r.path, [5, 9]);
	r = g.extend(vis, r.path, 5);	// back to A
	assert.deepEqual(r.path, [5]);
	assert.ok(r.back);
	assert.deepEqual(g.extend(vis, [5], 15).path, [5], 'A-W not joined');
	assert.deepEqual(g.extend(vis, [5, 9, 10], 9).path, [5, 9], 'back');
	assert.deepEqual(g.extend(vis, [9, 5, 6, 10], 5).path, [9, 5, 6, 10], 'used, not the one before');
});

test('tapping: last letter again sends, the one before takes back, unjoined restarts there', () => {
	const vis = g.visible(g.newGame(DAY));
	assert.deepEqual(g.tap(vis, [5], 9), { act: 'add', path: [5, 9] });
	assert.deepEqual(g.tap(vis, [5, 9], 5), { act: 'back', path: [5] });
	assert.deepEqual(g.tap(vis, [6, 5, 9, 4], 4), { act: 'send', path: [6, 5, 9, 4] });
	assert.deepEqual(g.tap(vis, [5, 9], 15), { act: 'restart', path: [15] });
	// K, A, R, O, then O again: KARO, green
	const G = g.newGame(DAY);
	g.start(G, 0);
	let path = [6];
	for (const i of [5, 9, 4]) path = g.tap(g.visible(G), path, i).path;
	const t = g.tap(g.visible(G), path, 4);
	assert.equal(t.act, 'send');
	assert.equal(g.submit(G, t.path, 1000, { tap: true }).res, 'target');
	assert.equal(G.events.at(-1).tap, true);
});

test('hints: next letter of one target, then a target from a family not started yet', () => {
	const G = g.newGame(DAY);
	g.start(G, 0);
	g.submit(G, [15, 10, 9, 6], 1000);	// WERK found
	let seq = [0.0, 0.5, 0.99];
	const rand = () => seq.shift() ?? 0;
	const h1 = g.hint(G, 2000, rand);
	assert.equal(h1.k, 1);
	assert.ok(!g.sameFamily(h1.w, 'WERK'));
	const h2 = g.hint(G, 3000, rand);
	assert.equal(h2.w, h1.w);
	assert.equal(h2.k, 2);
	assert.deepEqual(g.hintTiles(G), DAY.targets[h1.w].paths[0].slice(0, 2));
	// found: the next hint starts another target
	g.submit(G, DAY.targets[h1.w].paths[0], 4000);
	assert.deepEqual(g.hintTiles(G), []);
	const h3 = g.hint(G, 5000, rand);
	assert.notEqual(h3.w, h1.w);
	assert.equal(h3.k, 1);
	assert.equal(G.hints, 0);
	assert.equal(g.hint(G, 6000, rand), null, 'no hint left');
});

test('hints: the first about one line freed, the next about two (the Kopfnuss of 2026-12-16)', () => {
	const batch = JSON.parse(readFileSync(new URL('../puzzles/batch-2026-12-12.json', import.meta.url), 'utf8'));
	const p = batch.days.find(d => d.date === '2026-12-16').kn;
	const G = g.newGame(p);
	g.start(G, 0);
	const find = (...ws) => { for (const w of ws) g.submit(G, p.targets[w].paths[0], 1000); };
	find('PROMI', 'SILO', 'POLIS', 'MISERE', 'OPER', 'SPORN');
	// played: EPOS, which frees no line; FALERNER would free 6, PROPOLIS 4
	const open = Object.keys(p.targets).filter(w => !G.found.includes(w));
	assert.equal(g.freed(G, 'EPOS', open), 0);
	assert.equal(g.freed(G, 'FALERNER', open), 6);
	assert.equal(g.freed(G, 'MISO', open), 1);
	assert.deepEqual(g.hintPool(G), ['MOPS'], 'one line each; MISO of MISERE\'s family, found');
	assert.equal(g.hint(G, 2000, () => 0).w, 'MOPS');
	find('MISO', 'EPOS', 'MOPS', 'POSE', 'ROSE');
	assert.deepEqual(g.hintPool(G), ['PESO'], 'the second hint: two lines');
	find('PESO', 'PORE', 'SPORE', 'PROPOLIS');
	assert.deepEqual(g.hintPool(G), ['FALERNER'], 'the last word open');
});

test('hints: a Kopfnuss, two lines more (the one of 2026-12-23)', () => {
	const batch = JSON.parse(readFileSync(new URL('../puzzles/batch-2026-12-12.json', import.meta.url), 'utf8'));
	const p = { ...batch.days.find(d => d.date === '2026-12-23').kn, kopfnuss: true };
	const G = g.newGame(p);
	g.start(G, 0);
	const find = (...ws) => { for (const w of ws) g.submit(G, p.targets[w].paths[0], 1000); };
	find('STUR', 'TARNUNG', 'NIET', 'BART', 'FURT');
	const open = () => Object.keys(p.targets).filter(w => !G.found.includes(w));
	assert.equal(g.freed(G, 'UNRAT', open()), 1, 'the day rule\'s pick');
	assert.deepEqual(g.hintPool(G), ['TEIN'], 'three lines');
	assert.equal(g.hint(G, 2000, () => 0).w, 'TEIN');
	find('TEIN', 'URAN');
	assert.deepEqual(g.hintPool(G), ['ANHÖRUNG'], 'the second hint: four lines or near it');
});

test('hints: a Kopfnuss, the word whose first letter leaves the fewest ways to go (the one of 2026-12-24)', () => {
	const batch = JSON.parse(readFileSync(new URL('../puzzles/batch-2026-12-12.json', import.meta.url), 'utf8'));
	const kn = batch.days.find(d => d.date === '2026-12-24').kn;
	const play = kopfnuss => {
		const G = g.newGame({ ...kn, kopfnuss });
		g.start(G, 0);
		for (const w of ['PAPPE', 'MYRRHE', 'BREI', 'KAPPE', 'PAKET', 'HERB', 'PAPI']) g.submit(G, kn.targets[w].paths[0], 1000);
		return G;
	};
	const G = play(true), open = Object.keys(kn.targets).filter(w => !G.found.includes(w));
	const ways = w => g.waysOn(g.visible(G), kn.targets[w].paths[0][0]);
	assert.deepEqual([g.freed(G, 'KAPER', open), ways('KAPER')], [2, 20], 'played: a K with 20 ways on, three minutes');
	const pool = g.hintPool(G);
	assert.ok(pool.length && pool.every(w => ways(w) === Math.min(...open.filter(v => g.freed(G, v, open) > 0).map(ways))), String(pool));
	assert.ok(!pool.includes('KAPER'));
	assert.ok(g.hintPool(play(false)).every(w => g.freed(G, w, open) === 1), 'a day: one line, whatever its first letter');
});

test('hints: no open word frees a line, any of them', () => {
	const p = { id: 'x', letters: [...'ABCD'], edges: [[0, 1], [1, 2], [2, 3]],
		targets: { ABCD: { paths: [[0, 1, 2, 3]] }, DCBA: { paths: [[3, 2, 1, 0]] } }, bonus: [] };
	const G = g.newGame(p);
	assert.deepEqual(g.hintPool(G), ['ABCD', 'DCBA']);
});

test('hints: every family started, any open target', () => {
	const G = g.newGame(DAY);
	g.start(G, 0);
	const open = ['SKAT'];
	for (const [w, t] of Object.entries(DAY.targets)) if (!open.includes(w)) g.submit(G, t.paths[0], 1000);
	assert.ok(!G.solved);
	assert.equal(g.hint(G, 2000, () => 0.7).w, 'SKAT');
});

test('hints: a word spelt out and still open is passed over while another word is open', () => {
	// a Kopfnuss's hints come back each day: one word can be spelt out and the hints go on
	const G = g.newGame(DAY);
	g.start(G, 0);
	const w = g.hintPool(G)[0];
	const toW = () => 0;	// the pool's first: w at the start, another one after it is spelt out
	G.hints = w.length + 1;
	for (let k = 1; k <= w.length; k++) assert.deepEqual(g.hint(G, k, toW), { w, k });
	const next = g.hint(G, 100, toW);
	assert.notEqual(next.w, w, 'the same pick does not start the spelt-out word again');
	assert.equal(next.k, 1);
	assert.deepEqual(G.spelt, [w]);
	// kept over a reload
	assert.deepEqual(g.restore(JSON.parse(JSON.stringify(g.snapshot(G, 200))), DAY).spelt, [w]);
	// the last open word: spelt out again from its first letter
	const L = g.newGame(DAY);
	g.start(L, 0);
	for (const [v, t] of Object.entries(DAY.targets)) if (v !== w) g.submit(L, t.paths[0], 10);
	L.hints = w.length + 1;
	for (let k = 1; k <= w.length; k++) g.hint(L, 20 + k);
	assert.deepEqual(g.hint(L, 40), { w, k: 1 });
});

test('rotation: four quarter turns are the identity; letters move as the original', () => {
	assert.deepEqual(g.rotation(4).view, g.rotation(0).view);
	const r = g.rotation(1);
	assert.equal(r.view[0], 3);	// top left goes to top right
	for (let i = 0; i < 16; i++) assert.equal(r.cell[r.view[i]], i);
});

test('snapshot and restore: a game resumes paused after a reload, with its words and time', () => {
	const G = g.newGame(DAY, { id: 'x' });
	g.start(G, 0);
	g.submit(G, [15, 10, 9, 6], 4000);
	const snap = JSON.parse(JSON.stringify(g.snapshot(G, 7000)));
	const H = g.restore(snap, DAY);
	assert.equal(H.run, 7000);
	assert.equal(H.pausedBy, 'reload');
	assert.deepEqual(H.found, ['WERK']);
	assert.ok(H.bonusSet.has('WERKT'));
	assert.ok(g.resume(H, 100));
	assert.equal(g.activeMs(H, 1100), 8000);
});

test('restore: a real game, stopped halfway, comes back field by field, paused', () => {
	// the recorded solve up to its fourth word: start, words, a pause, a hint as they happened
	const evs = PLAY.events;
	const cut = evs.findIndex((e, k) => e.ty === 'word' && evs.slice(0, k + 1).filter(x => x.ty === 'word').length === 4) + 1;
	const G = replay(DAY, evs.slice(0, cut));
	assert.ok(!G.solved && G.found.length > 0);
	const snap = JSON.parse(JSON.stringify(g.snapshot(G, G.events.at(-1).t + 500)));
	const H = g.restore(snap, DAY);
	for (const k of ['id', 'puzzle', 'date', 'startedAt', 'run', 'bonusMs', 'found', 'foundAt', 'bonus', 'tries', 'hints', 'hintW', 'hintK', 'spelt', 'solved', 'final', 'active', 'replay']) {
		assert.deepEqual(H[k], snap[k] ?? G[k], k);
	}
	assert.deepEqual(H.events.slice(0, -1), snap.events);
	assert.deepEqual(H.events.at(-1), { t: snap.run, ty: 'pause', why: 'reload' });
	assert.equal(H.pausedBy, 'reload');
});

test("restore: whatever storage holds, the game is sound or there is none (never a throw)", () => {
	const t = Object.keys(DAY.targets), at = '2026-11-26T09:00:00.000Z';
	const r = snap => g.restore(snap, DAY);
	// no game that can go on
	for (const bad of [null, 5, 'x', [], {}, { events: 5 }, { startedAt: '1' }, { startedAt: '2026-11-26' },
		{ startedAt: at, solved: true }, { startedAt: at, found: t }]) assert.equal(r(bad), null, JSON.stringify(bad));
	// a game whose fields hold junk: only what fits this board stays
	const H = r({ startedAt: at, events: 5, found: [t[0], t[0], 'NICHTDA', 7, '__proto__'], foundAt: { [t[0]]: 900, NICHTDA: 1, constructor: 2 },
		bonus: ['WERKT', 'WERKT', 'QUATSCH'], bonusMs: 1e9, hints: 9, hintW: 'NICHTDA', hintK: 3, tries: -1, run: 'x', pausedBy: { a: 1 }, id: {}, replay: 'ja', p: null, bonusSet: 5,
		spelt: [t[0], t[1], t[1], 'NICHTDA', 3] });
	assert.deepEqual(H.found, [t[0]]);
	assert.deepEqual(H.spelt, [t[1]], 'spelt: open targets of this board, once');
	assert.deepEqual(Object.keys(H.foundAt), [t[0]]);
	assert.deepEqual(H.bonus, ['WERKT']);
	assert.equal(H.bonusMs, g.BONUS_MS);
	assert.deepEqual([H.hints, H.hintW, H.hintK, H.tries, H.run, H.id, H.replay], [0, null, 0, 0, 0, '', false]);
	assert.deepEqual(H.events, [{ t: 0, ty: 'pause', why: 'reload' }]);
	assert.equal(H.p, DAY);
	assert.ok(H.bonusSet.has('WERKT'));
	assert.equal(Object.getPrototypeOf(H.foundAt), Object.prototype);
	// and it plays on
	const vis = g.visible(H);
	assert.ok(vis.nodes.size > 0);
	assert.ok(g.resume(H, 10));
	assert.ok(g.hint(H, 20) === null, 'no hints left');
	// a hinted target in range stays
	const K = r({ startedAt: at, hints: 2, hintW: t[1], hintK: 1 });
	assert.deepEqual([K.hints, K.hintW, K.hintK], [2, t[1], 1]);
});

test('a lifted finger: which of the two is sent, and the failed try taken back', () => {
	const p = { id: 'x', letters: [...'ENGELDAS'], edges: [], targets: { ENGE: { paths: [[0, 1, 2, 3]] }, ENGEL: { paths: [[0, 1, 2, 3, 4]] } }, bonus: ['GELD'] };
	const G = g.newGame(p);
	const pick = (...paths) => g.choose(G, paths.map(path => ({ path }))).path;
	const all = [0, 1, 2, 3, 4], alone = [2, 3, 4, 5];
	assert.equal(pick(all, alone), all);
	assert.equal(pick(alone, all), alone, 'both are words: the first way');
	assert.equal(pick([0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5], alone), alone);
	assert.equal(pick([6, 7], [0, 1, 6, 7], [1, 6, 7]).length, 4, 'none is a word: everything');
	g.submit(G, [0, 1, 2, 4], 0);
	assert.equal(G.tries, 1);
	assert.equal(g.submit(G, all, 0, { on: true }).res, 'target');
	assert.equal(G.tries, 0);
	assert.deepEqual(G.events.map(e => [e.res, !!e.begun, !!e.on]), [['invalid', true, false], ['target', false, true]]);
	assert.equal(pick(all, alone), alone, 'already found: the other');
	assert.equal(pick([5, 0, 1, 2, 3, 4], all), all, 'nothing new: the one already found');
});
