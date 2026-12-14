import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as nest from '../src/core/nest.js';
import { monthGrid, monthsOf, spokenDay } from '../src/core/days.js';

// a made-up board: two words over a square with a diagonal; one board line no word uses
const P = {
	targets: { ABCD: { paths: [[0, 1, 2, 3]] }, DCAX: { paths: [[3, 2, 0, 4]] } },
	edges: [[0, 1], [1, 2], [2, 3], [0, 2], [0, 4], [5, 6]],
};

test('the lines are those of the targets, not every line the board lists', () => {
	assert.deepEqual([...nest.lines(P)].sort(), ['0-1', '0-2', '0-4', '1-2', '2-3']);
	assert.equal(nest.progress({ targets: {}, edges: [] }, []), 0);
});

test('progress: half the words found, half the lines no unfound word needs; done exactly when every word is found', () => {
	assert.equal(nest.progress(P, []), 0);
	assert.equal(nest.progress(P, ['ABCD']), (1 / 2 + 2 / 5) / 2);	// 2-3 is DCAX's too
	assert.equal(nest.progress(P, ['DCAX']), (1 / 2 + 2 / 5) / 2);
	assert.equal(nest.progress(P, ['ABCD', 'DCAX']), 1);
});

test('progress: a word that frees no line still adds to the nest', () => {
	// ABC lies inside ABCD: found first, it frees nothing (ABCD still needs every line)
	const Q = { targets: { ABCD: { paths: [[0, 1, 2, 3]] }, ABC: { paths: [[0, 1, 2]] } }, edges: [[0, 1], [1, 2], [2, 3]] };
	assert.equal(nest.progress(Q, ['ABC']), 1 / 4);
	assert.ok(nest.model({ progress: nest.progress(Q, ['ABC']) }).count > 0);
	assert.equal(nest.progress(Q, ['ABC', 'ABCD']), 1);
});

test('sticks: the same every time, 64 or the archive\'s 20, each with its place in the order', () => {
	const a = nest.sticks(), b = nest.sticks(false);
	assert.equal(a, b);
	assert.equal(a.length, nest.STICKS);
	assert.equal(nest.sticks(true).length, nest.SMALL_STICKS);
	assert.deepEqual(a.map(s => s.i), a.map((s, i) => i));
	assert.ok(a.every(s => s.c >= 0 && s.c <= 3 && s.op >= 0.72 && s.op <= 1 && s.w === 3));
	assert.ok(nest.sticks(true).every(s => s.w === 6.5 && s.op === 1));
});

test('the model grows with progress: ring, wall, opening, egg', () => {
	const empty = nest.model({ progress: 0 });
	assert.equal(empty.count, 0);
	assert.ok(empty.empty && !empty.wall && !empty.hollow && !empty.egg && empty.branch);
	assert.deepEqual(empty.box, [0, -10.8, 220, 130.8]);
	const half = nest.model({ progress: 0.5, egg: true });
	assert.equal(half.count, 32);
	assert.equal(half.back.length + half.front.length, 32);
	assert.ok(!half.empty && half.wall.startsWith('M ') && !half.hollow && half.egg && half.egg.rx === 7 && half.egg.cx === 72);
	const full = nest.model({ progress: 1, bird: 'home', crop: true });
	assert.ok(full.hollow && full.count === 64);
	assert.deepEqual(full.box, [28, 29.2, 140, 78.8]);
	// the chick, hatched, gets room above
	assert.deepEqual(nest.model({ progress: 1, bird: 'home', crop: true, egg: true }).box, [28, 19.2, 140, 88.8]);
	assert.equal(nest.model({ progress: 1, bird: 'home', crop: true, egg: true, small: true }).egg.cx, 70);
	assert.equal(nest.model({ progress: 2 }).count, 64);
	assert.equal(nest.model({ progress: 'x' }).count, 0);
	assert.equal(nest.model({ progress: 0.4, egg: true }).egg, null);	// no egg in half a nest
	const small = nest.model({ progress: 1, small: true, crop: true, bird: 'none', egg: true });
	assert.ok(!small.branch && small.count === 20 && small.egg.rx === 9.5);
	assert.deepEqual(small.box, [30, 50, 132, 58]);
});

test('decorations: 24, every kind drawn, shown by the Kopfnuss\'s progress', () => {
	const d = nest.decorations();
	assert.equal(d.length, nest.DECOS);
	assert.equal(nest.decorations(), d);
	assert.deepEqual([...new Set(d.map(x => x.kind))].sort(), ['berry', 'feather', 'flower', 'moss', 'wool']);
	for (const x of d) {
		if (x.kind === 'moss' || x.kind === 'berry') assert.ok(Number.isFinite(x.x2) && Number.isFinite(x.y2));
		if (x.kind === 'wool') assert.match(x.path, /^M .+ Q /);
		if (x.kind === 'flower') assert.ok(x.petals.length === 5 && Number.isFinite(x.fy));
		if (x.kind === 'feather') assert.ok(x.vane.endsWith('Z') && x.quill.includes(' L '));
	}
	const m = nest.model({ progress: 1, deco: 0.5 });
	assert.equal(m.decoCount, 12);
	assert.equal(m.decoBack.length + m.decoFront.length, 12);
	assert.equal(nest.model({ progress: 1, deco: 3 }).decoCount, 24);
});

test('the Archiv\'s month: Monday first, the days, the months there are', () => {
	const g = monthGrid('2026-12');
	assert.equal(g.title, 'Dezember 2026');
	assert.deepEqual(g.cells.slice(0, 2), [null, '2026-12-01']);	// 1.12.2026 is a Tuesday
	assert.equal(g.cells.at(-1), '2026-12-31');
	assert.equal(monthGrid('2026-11').cells.indexOf('2026-11-01'), 6);	// a Sunday
	assert.equal(monthGrid('2027-02').cells.filter(Boolean).length, 28);
	assert.deepEqual(monthsOf(['2027-01-02', '2026-12-12', '2026-12-31']), ['2026-12', '2027-01']);
	assert.equal(spokenDay('2026-12-14'), 'Montag, 14. Dezember 2026');
});
