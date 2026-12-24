// One finger on the board (src/core/touch.js): drags, taps, the two mixed, a cancelled touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../src/core/game.js';
import * as tc from '../src/core/touch.js';

// letters 0-1-2-3-4 in a row, 5 joined to 0, 6 joined to nothing
const vis = { nodes: new Set([0, 1, 2, 3, 4, 5, 6]), edges: new Set([[0, 1], [1, 2], [2, 3], [3, 4], [5, 0]].map(([a, b]) => g.ek(a, b))) };
/** the finger lifted, and the first way to read what is sent */
const up = T => { const [first] = tc.ways(T), r = tc.up(T); return { ...r, send: r.send ? first.path : null }; };
const drag = (T, path) => { const fresh = tc.down(T, vis, path[0]); for (const i of path.slice(1)) tc.move(T, vis, i); return { fresh, ...up(T) }; };
const tapOn = (T, i) => { tc.down(T, vis, i); return up(T); };
const reads = T => tc.ways(T).map(w => w.path);

test('a drag is a word: sent on release, not tapped', () => {
	const T = tc.touch();
	const r = drag(T, [0, 1, 2, 3]);
	assert.deepEqual(r, { fresh: true, send: [0, 1, 2, 3], tap: false, act: null });
	assert.deepEqual(T.path, []);
	assert.equal(T.tapping, false);
});

test('a drag back onto the letter before takes the last back; an unjoined letter changes nothing', () => {
	const T = tc.touch();
	tc.down(T, vis, 0);
	assert.deepEqual(tc.move(T, vis, 1), { changed: true, back: false, fresh: false });
	assert.deepEqual(tc.move(T, vis, 1), { changed: false, back: false, fresh: false }, 'the same letter');
	assert.deepEqual(tc.move(T, vis, 6), { changed: false, back: false, fresh: false }, 'not joined');
	assert.deepEqual(tc.move(T, vis, -1), { changed: false, back: false, fresh: false }, 'between letters');
	tc.move(T, vis, 2);
	assert.deepEqual(tc.move(T, vis, 1), { changed: true, back: true, fresh: false });
	assert.deepEqual(T.path, [0, 1]);
});

test('taps build a word: a tap starts it, joined letters add, the one before takes back, the last again sends', () => {
	const T = tc.touch();
	assert.deepEqual(tapOn(T, 0), { send: null, tap: true, act: 'first' });
	assert.equal(T.tapping, true);
	assert.deepEqual(tapOn(T, 1), { send: null, tap: true, act: 'add' });
	assert.deepEqual(tapOn(T, 2), { send: null, tap: true, act: 'add' });
	assert.deepEqual(tapOn(T, 1), { send: null, tap: true, act: 'back' });
	assert.deepEqual(T.path, [0, 1]);
	tapOn(T, 2); tapOn(T, 3);
	assert.deepEqual(tapOn(T, 3), { send: [0, 1, 2, 3], tap: true, act: 'send' });
	assert.deepEqual(T.path, []);
	assert.equal(T.tapping, false);
});

test('a tapped letter shows at once, on the finger going down', () => {
	const T = tc.touch();
	tapOn(T, 0);
	assert.equal(tc.down(T, vis, 1), false, 'no new word');
	assert.deepEqual(T.path, [0, 1]);
	up(T);
});

test('one letter tapped twice: nothing to check, the word is gone', () => {
	const T = tc.touch();
	tapOn(T, 2);
	assert.deepEqual(tapOn(T, 2), { send: null, tap: true, act: 'send' });
	assert.deepEqual(T.path, []);
	assert.equal(T.tapping, false);
});

test('a tapped word, then a letter that does not continue it: a new word starts there', () => {
	const T = tc.touch();
	tapOn(T, 0); tapOn(T, 1);
	assert.equal(tc.down(T, vis, 4), true);
	assert.deepEqual(T.path, [4]);
	assert.deepEqual(up(T), { send: null, tap: true, act: 'first' });
	assert.equal(T.tapping, true);
});

test('a stray tap, then a drag from a letter joined to it: the drag alone is read first', () => {
	// the bug: the drag's touch was taken as a tap that adds, the drag itself lost
	const T = tc.touch();
	tapOn(T, 5);
	tc.down(T, vis, 0);
	assert.deepEqual(T.path, [5, 0], 'a tap that adds, so far');
	assert.deepEqual(tc.move(T, vis, 1), { changed: true, back: false, fresh: true });
	assert.deepEqual(T.path, [0, 1]);
	tc.move(T, vis, 2); tc.move(T, vis, 3);
	assert.deepEqual(reads(T), [[0, 1, 2, 3], [5, 0, 1, 2, 3]]);
	assert.deepEqual(goingOn(T), [5]);
	assert.deepEqual(up(T), { send: [0, 1, 2, 3], tap: false, act: null });
	assert.equal(T.tapping, false);
});

test('a stray tap, then a drag from the same letter: the drag goes on from it', () => {
	const T = tc.touch();
	tapOn(T, 0);
	assert.equal(tc.down(T, vis, 0), false);
	assert.deepEqual(tc.move(T, vis, 1), { changed: true, back: false, fresh: false });
	tc.move(T, vis, 2); tc.move(T, vis, 3);
	assert.deepEqual(up(T), { send: [0, 1, 2, 3], tap: false, act: null });
});

test('a tapped word, then a drag from its last letter: the word goes on', () => {
	const T = tc.touch();
	tapOn(T, 0); tapOn(T, 1);
	tc.down(T, vis, 1);
	tc.move(T, vis, 2); tc.move(T, vis, 3);
	assert.deepEqual(up(T), { send: [0, 1, 2, 3], tap: false, act: null });
});

test('a tapped word, then a drag from its last letter back onto the one before: a new word, as after a drag', () => {
	const T = tc.touch();
	tapOn(T, 0); tapOn(T, 1); tapOn(T, 2);
	tc.down(T, vis, 2);
	assert.deepEqual(tc.move(T, vis, 1), { changed: true, back: false, fresh: false });
	assert.equal(tc.whole(T), null);
	assert.deepEqual(reads(T), [[2, 1]]);
	tc.move(T, vis, 2);	// back again: the word goes on after all
	tc.move(T, vis, 3);
	assert.deepEqual(reads(T), [[0, 1, 2, 3], [2, 3]]);
});

test('a tapped word, then a drag from the letter before its last: a new word from there', () => {
	const T = tc.touch();
	tapOn(T, 0); tapOn(T, 1); tapOn(T, 2);
	tc.down(T, vis, 1);
	assert.deepEqual(T.path, [0, 1], 'the take-back shows at once');
	assert.deepEqual(tc.move(T, vis, 0), { changed: true, back: false, fresh: true });
	assert.deepEqual(T.path, [1, 0]);
});

test('a touch in a tapped word that stays on its letter is a tap, whatever the finger does there', () => {
	const T = tc.touch();
	tapOn(T, 0);
	tc.down(T, vis, 1);
	assert.deepEqual(tc.move(T, vis, 1), { changed: false, back: false, fresh: false });
	assert.deepEqual(tc.move(T, vis, -1), { changed: false, back: false, fresh: false });
	assert.deepEqual(tc.move(T, vis, 6), { changed: false, back: false, fresh: false });
	assert.deepEqual(up(T), { send: null, tap: true, act: 'add' });
	assert.deepEqual(T.path, [0, 1]);
});

test('a cancelled drag sends nothing and leaves no word', () => {
	const T = tc.touch();
	tc.down(T, vis, 0); tc.move(T, vis, 1); tc.move(T, vis, 2); tc.move(T, vis, 3);
	assert.equal(tc.cancel(T), true);
	assert.deepEqual(T.path, []);
	assert.equal(T.tapping, false);
	assert.deepEqual(up(T), { send: null, tap: false, act: null }, 'the lift after it: nothing');
	assert.equal(tc.cancel(T), false, 'no touch under way');
});

test('a cancelled touch in a tapped word leaves the word as it was', () => {
	for (const [i, then] of [[1, []], [2, [2]], [3, [3]], [1, [1, 2]]]) {
		const T = tc.touch();
		tapOn(T, 0); tapOn(T, 1);
		tc.down(T, vis, i);
		for (const j of then) tc.move(T, vis, j);
		tc.cancel(T);
		assert.deepEqual(T.path, [0, 1], `down on ${i}, moved ${then}`);
		assert.equal(T.tapping, true);
		assert.deepEqual(tapOn(T, 1), { send: [0, 1], tap: true, act: 'send' }, 'the tapped word goes on');
	}
});

test('no finger down: moves and lifts do nothing', () => {
	const T = tc.touch();
	assert.deepEqual(tc.move(T, vis, 1), { changed: false, back: false, fresh: false });
	assert.deepEqual(up(T), { send: null, tap: false, act: null });
	assert.deepEqual(T, tc.touch());
});

test('a second finger: with none on a letter it traces; a resting thumb on its first letter gives way', () => {
	const T = tc.touch();
	assert.equal(tc.other(T), true, 'no finger on a letter (a thumb beside the board): the finger traces');
	tc.down(T, vis, 5);	// a thumb resting on a letter
	assert.equal(tc.other(T), true, 'the thumb is still on its first letter: the new finger takes over');
	assert.equal(T.active, false);
	assert.deepEqual(drag(T, [0, 1, 2, 3]), { fresh: true, send: [0, 1, 2, 3], tap: false, act: null });
});

test('a second finger while the first is tracing is ignored', () => {
	const T = tc.touch();
	tc.down(T, vis, 0); tc.move(T, vis, 1);
	assert.equal(tc.other(T), false);
	tc.move(T, vis, 2);
	assert.deepEqual(up(T), { send: [0, 1, 2], tap: false, act: null });
});

test('a resting thumb in a tapped word gives way and leaves the word as it was', () => {
	const T = tc.touch();
	tapOn(T, 0); tapOn(T, 1);
	tc.down(T, vis, 3);	// the thumb on a letter that doesn't continue the word
	assert.equal(tc.other(T), true);
	assert.deepEqual(T.path, [0, 1]);
	assert.equal(T.tapping, true);
	tc.down(T, vis, 2);	// the finger continues the tapped word
	assert.deepEqual(up(T), { send: null, tap: true, act: 'add' });
	assert.deepEqual(T.path, [0, 1, 2]);
});

// ---------- a lifted finger ----------
import { paleTrace, goingOn } from '../src/core/pale.js';
const down = (T, path) => { tc.down(T, vis, path[0]); for (const i of path.slice(1)) tc.move(T, vis, i); };
/** a drag lifted and sent, on top of what T has */
const lift = (T, path, bad = true) => { down(T, path); const way = tc.ways(T).reduce((a, b) => (b.path.length > a.path.length ? b : a)); tc.up(T); tc.hold(T, way, bad); return T; };
const lifted = (path, bad = true) => lift(tc.touch(), path, bad);

test('a lifted drag goes on from its last letter or from one joined to it', () => {
	for (const rest of [[2, 3, 4], [3, 4]]) {
		const T = lifted([0, 1, 2]);
		assert.deepEqual(paleTrace(T), [0, 1, 2]);
		down(T, rest);
		assert.deepEqual(tc.whole(T), [0, 1, 2, 3, 4]);
		assert.deepEqual([...goingOn(T), ...T.path], [0, 1, 2, 3, 4]);
		assert.deepEqual(reads(T), [[0, 1, 2, 3, 4], rest]);
		tc.up(T);
		assert.equal(T.held, null);
	}
});

test('a drag that reaches a letter of the lifted one, or starts elsewhere, is a new word', () => {
	const T = lifted([0, 1, 2]);
	down(T, [2, 1]);
	assert.equal(tc.whole(T), null);
	assert.deepEqual(paleTrace(T), []);
	tc.move(T, vis, 2); tc.move(T, vis, 3);	// taken back and on: it goes on after all
	assert.deepEqual(tc.whole(T), [0, 1, 2, 3]);
	const U = lifted([0, 1, 2]);
	down(U, [4, 3]);
	assert.equal(tc.whole(U), null);
	assert.deepEqual(paleTrace(U), []);
	const V = lifted([0, 1, 2]);	// no longer on the board
	tc.down(V, { nodes: vis.nodes, edges: new Set([g.ek(1, 2), g.ek(2, 3)]) }, 2);
	assert.equal(tc.whole(V), null);
});

test('a word goes on too, pale only from the second letter on', () => {
	const T = lifted([0, 1, 2], false);
	assert.deepEqual(paleTrace(T), []);
	tc.down(T, vis, 2);
	assert.deepEqual(paleTrace(T), []);
	tc.move(T, vis, 3);
	assert.deepEqual(paleTrace(T), [0, 1, 2]);
	assert.deepEqual(goingOn(T), [0, 1]);
});

test('a touch on the last letter and off again, then the drag: it still goes on; a cancel keeps it', () => {
	const T = lifted([0, 1, 2]);
	tapOn(T, 2);
	down(T, [2, 3]);
	assert.deepEqual(tc.whole(T), [0, 1, 2, 3]);
	const U = lifted([0, 1, 2]);
	down(U, [2, 3]); tc.cancel(U);
	assert.deepEqual(U.held.path, [0, 1, 2]);
});

test('a lifted drag goes on by taps, from its last letter or the next; the last letter again sends the whole', () => {
	for (const bad of [true, false]) for (const taps of [[2, 3, 4], [3, 4]]) {
		const T = lifted([0, 1, 2], bad);
		for (const i of taps) tapOn(T, i);
		assert.deepEqual([...goingOn(T), ...T.path], [0, 1, 2, 3, 4]);
		assert.deepEqual(paleTrace(T), taps[0] === 2 ? [0, 1, 2] : [0, 1, 2, 3]);
		tc.down(T, vis, 4);
		assert.deepEqual(tc.whole(T), [0, 1, 2, 3, 4]);
		assert.deepEqual(reads(T), bad ? [[0, 1, 2, 3, 4], taps] : [taps, [0, 1, 2, 3, 4]]);
		assert.deepEqual(up(T), { send: bad ? [0, 1, 2, 3, 4] : taps, tap: true, act: 'send' });
		assert.equal(T.pre, null);
	}
});

test('one letter missing: tapped twice it sends the whole; the drag\'s last letter takes it back', () => {
	const T = lifted([0, 1, 2], false);
	tapOn(T, 3);
	assert.deepEqual(goingOn(T), [0, 1, 2]);
	tc.down(T, vis, 3);
	assert.deepEqual(reads(T), [[3], [0, 1, 2, 3]]);
	assert.equal(tc.up(T).send, true);
	const U = lifted([0, 1, 2]);
	tapOn(U, 3);
	assert.equal(tapOn(U, 2).act, 'back');
	assert.deepEqual(tc.whole(U), [0, 1, 2]);
	assert.equal(tapOn(U, 2).send, null, 'nothing new: not sent again');
	assert.deepEqual([U.path, U.pre, U.tapping], [[], null, false]);
});

test('taps and drags mixed after a lift; taps back into the old letters or elsewhere are a new word', () => {
	const T = lifted([0, 1]);
	tapOn(T, 2);
	down(T, [2, 3, 4]);
	assert.deepEqual(tc.whole(T), [0, 1, 2, 3, 4]);
	const S = lifted([0, 1]);
	tapOn(S, 1);
	down(S, [2, 3]);	// tapped on the last letter, then drawn from the next
	assert.deepEqual(tc.whole(S), [0, 1, 2, 3]);
	const U = lifted([0, 1, 2]);
	tapOn(U, 2); tapOn(U, 1);
	assert.equal(tc.whole(U), null);
	assert.deepEqual(U.path, [2, 1]);
	assert.deepEqual(paleTrace(U), []);
	const V = lifted([0, 1, 2]);
	tapOn(V, 3); tapOn(V, 5);
	assert.deepEqual([V.path, V.pre], [[5], null]);
	const X = lifted([0, 1, 2]);
	tapOn(X, 3); tc.down(X, vis, 4); tc.cancel(X);
	assert.deepEqual(tc.whole(X), [0, 1, 2, 3]);
});

// ---------- one rule for what goes on, drawn or tapped ----------
// a row of ten letters, and 10 joined to 0 and to 9
const row = { nodes: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), edges: new Set([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 0]].map(([a, b]) => g.ek(a, b))) };
const on = (T, path) => { tc.down(T, row, path[0]); for (const i of path.slice(1)) tc.move(T, row, i); };
const taps = (T, path) => { for (const i of path) { on(T, [i]); tc.up(T); } };
const sent = (T, path, bad = true) => { on(T, path); const way = tc.ways(T).reduce((a, b) => (b.path.length > a.path.length ? b : a)); tc.up(T); tc.hold(T, way, bad); };

test('drawn, tapped, drawn on (BES, S, E, RUNG): one word, from the last tapped letter or the next', () => {
	for (const rest of [[5, 6, 7, 8], [4, 5, 6, 7, 8]]) {
		const T = tc.touch();
		sent(T, [0, 1, 2]); taps(T, [3, 4]);
		on(T, rest);
		assert.deepEqual(reads(T), [[0, 1, 2, 3, 4, 5, 6, 7, 8], [3, 4, 5, 6, 7, 8], rest]);
		assert.deepEqual([...goingOn(T), ...T.path], [0, 1, 2, 3, 4, 5, 6, 7, 8]);
		assert.equal(tc.ways(T)[0].on, true);
		assert.equal(tc.ways(T)[1].on, false, 'without the drag sent before');
	}
});

test('only tapped, then drawn on from the next letter: one word; a drag into its letters is a new one', () => {
	const T = tc.touch();
	taps(T, [1, 2]);
	on(T, [3, 4]);
	assert.deepEqual(reads(T), [[1, 2, 3, 4], [3, 4]]);
	assert.equal(tc.ways(T)[0].on, false, 'nothing was sent before');
	assert.deepEqual(paleTrace(T), [1, 2, 3]);
	const U = tc.touch();
	taps(U, [0, 1, 2]);
	on(U, [2, 1, 0]);
	assert.deepEqual(reads(U), [[2, 1, 0]]);
	assert.deepEqual([goingOn(U), paleTrace(U)], [[], []]);
});

test('after a found word what follows is read first, however many pieces it has', () => {
	const T = tc.touch();
	sent(T, [0, 1, 2, 3], false);
	sent(T, [4, 5, 6]);	// lifted in the middle of the next word
	on(T, [7]); tc.up(T);
	assert.deepEqual(reads(T), [[4, 5, 6, 7], [7], [0, 1, 2, 3, 4, 5, 6, 7]]);
	const U = tc.touch();
	sent(U, [0, 1, 2, 3], false); taps(U, [4, 5]); on(U, [6, 7]);
	assert.deepEqual(reads(U), [[4, 5, 6, 7], [6, 7], [0, 1, 2, 3, 4, 5, 6, 7]]);
});

test('a wrong try, a stray tap, a drag: the whole, then the drag alone, then with the tap', () => {
	const T = tc.touch();
	sent(T, [0, 1, 2]); taps(T, [3]); on(T, [4, 5, 6, 7]);
	assert.deepEqual(reads(T), [[0, 1, 2, 3, 4, 5, 6, 7], [4, 5, 6, 7], [3, 4, 5, 6, 7]]);
});

test('a letter of an earlier piece: only that piece and those before it fall away', () => {
	const T = tc.touch();
	sent(T, [0, 1, 2]); taps(T, [3, 4]); on(T, [5, 6, 7, 8, 9, 10, 0]);
	assert.deepEqual(reads(T), [[3, 4, 5, 6, 7, 8, 9, 10, 0], [5, 6, 7, 8, 9, 10, 0]]);
	tc.move(T, row, 10);	// taken back: all of it again
	assert.equal(reads(T)[0][0], 0);
});

test('a drag on from tapped letters, back to its first one and lifted: a tap, the word goes on', () => {
	const T = tc.touch();
	taps(T, [1, 2]); on(T, [3, 4, 3]);
	assert.deepEqual(up(T), { send: null, tap: true, act: 'first' });
	assert.deepEqual([...goingOn(T), ...T.path], [1, 2, 3]);
	taps(T, [4]); on(T, [4]);
	assert.deepEqual(up(T).send, [1, 2, 3, 4]);
});

test('a drag on from tapped letters, cancelled: they are tapped letters again', () => {
	const T = tc.touch();
	sent(T, [0, 1]); taps(T, [2, 3]); on(T, [4, 5]);
	tc.cancel(T);
	assert.deepEqual([T.path, T.tapping, tc.whole(T)], [[2, 3], true, [0, 1, 2, 3]]);
});
