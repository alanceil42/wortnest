// One finger on a board, the day's or the example's: drags and taps. Pure: the page turns pointer
// events into letters (a touch takes the letter of its cell, a drag goes on near a letter's
// centre), passes them here and draws `path`.
//
// A drag is a word: it starts where the finger goes down. Taps build a word one letter at a time
// (game.js tap): the last letter again sends it. While a word is being tapped, a touch counts as
// a tap only when the finger lifts without reaching another letter; reaching one makes it a drag.
// That drag goes on from the tapped word when it started on its last letter, and is a word of its
// own from anywhere else: a stray tap (a double tap's second, a first try) doesn't spoil the drag
// after it. A cancelled touch (the system took the gesture: a call, an edge swipe) sends nothing
// and leaves the word as it was before that touch.
//
// A second finger (a thumb resting beside the board or on it, the other hand) doesn't stop a word:
// the finger that comes down while none is on a letter traces. One that comes down while another
// is still on its first letter takes over (that one was a resting thumb); once the first has
// reached another letter, a second finger is ignored.

//
// A lifted finger: a drag sent is remembered (hold) until a touch elsewhere. A drag or taps that
// start on its last letter, or on a letter joined to it, may go on with it (whole): until they reach
// a letter the old one has, since a word uses a letter once. Tapped on, the last letter again sends. The page sends whichever is a word
// (game.js choose).

import { tap, extend, ek } from './game.js';

/** no finger down, no word under way */
export const touch = () => ({ path: [], tapping: false, active: false, from: -1, pend: null, before: null, moved: false, held: null, heldBad: false, pre: null });

/**
 * A drag was sent: remembered, so the next one can go on with it.
 * @param {boolean} bad it was no word: shown pale until a touch elsewhere
 */
export function hold(T, path, bad) { T.held = path; T.heldBad = bad; }

/** a remembered drag a touch on letter i can go on with: all of it still on the board, i its last letter or joined to it */
function goesOn(vis, held, i) {
	if (!held || !held.every((n, k) => vis.nodes.has(n) && (!k || vis.edges.has(ek(held[k - 1], n))))) return null;
	const last = held[held.length - 1];
	return i === last || (!held.includes(i) && vis.edges.has(ek(last, i))) ? held : null;
}

/** the remembered drag and the one under way as one word; null: this one is a word of its own */
export function whole(T) {
	if (!T.pre || !T.path.length) return null;
	const rest = T.path[0] === T.pre[T.pre.length - 1] ? T.path.slice(1) : T.path;
	return rest.some(i => T.pre.includes(i)) ? null : [...T.pre, ...rest];
}

/**
 * The finger down on letter i (a letter on the board).
 * @returns {boolean} whether a new word starts with it (its time and take-backs start anew)
 */
export function down(T, vis, i) {
	T.before = { path: T.path, tapping: T.tapping, held: T.held, pre: T.pre };
	if (!T.tapping) T.pre = goesOn(vis, T.held, i);
	T.held = null;
	T.active = true; T.from = i; T.pend = null; T.moved = false;
	if (T.tapping) {
		// one letter tapped on beside the remembered drag, then that one's last letter: taken back
		const undo = T.pre && T.path.length === 1 && T.path[0] !== i && T.pre[T.pre.length - 1] === i;
		const t = undo ? { act: 'back', path: [i] } : tap(vis, T.path, i);
		if (t.act === 'send' || t.act === 'back' || t.act === 'add') {
			T.pend = t;
			if (t.act !== 'send') T.path = t.path;	// shown at once; the lift decides
			return false;
		}
		T.pre = null;
		T.tapping = false;	// a letter that doesn't continue: a new word starts there
	}
	T.path = [i];
	return true;
}

/**
 * The finger moved onto letter i (-1: none near).
 * @returns {{changed: boolean, back: boolean, fresh: boolean}} fresh: a touch in a tapped word
 *   became a drag of its own, a new word
 */
export function move(T, vis, i) {
	const none = { changed: false, back: false, fresh: false };
	if (!T.active) return none;
	if (T.pend) {
		const on = T.pend.act === 'send';	// down on the tapped word's last letter: the drag goes on from it
		const base = on ? T.before.path : [T.from];
		const r = extend(vis, base, i);
		if (r.path === base) return none;
		if (!on) T.pre = goesOn(vis, T.pre, T.from);
		T.pend = null; T.tapping = false; T.path = r.path; T.moved = true;
		return { changed: true, back: r.back, fresh: !on };
	}
	const r = extend(vis, T.path, i);
	if (r.path === T.path) return none;
	T.path = r.path; T.moved = true;
	return { changed: true, back: r.back, fresh: false };
}

/**
 * The finger lifted.
 * @returns {{send: number[]|null, tap: boolean, act: string|null}} send: the word to check (2 letters
 *   or more); act: what a tap did ('first' starts a tapped word; 'add', 'back', 'send' as game.js tap)
 */
export function up(T) {
	if (!T.active) return { send: null, tap: false, act: null };
	T.active = false;
	const pend = T.pend;
	T.pend = null;
	if (pend && pend.act !== 'send') return { send: null, tap: true, act: pend.act };
	if (pend || T.path.length > 1) {
		const w = whole(T), more = w && w.length > T.pre.length;	// one letter tapped on: the whole word
		const p = T.path.length === 1 && more ? w : T.path;
		T.path = []; T.tapping = false; T.pre = null;
		return { send: p.length > 1 ? p : null, tap: !!pend, act: pend ? 'send' : null };
	}
	T.tapping = true;	// a tap: the word goes on with taps
	return { send: null, tap: true, act: 'first' };
}

/** the touch cancelled: nothing sent, the word as before it. @returns {boolean} whether one was under way */
export function cancel(T) {
	if (!T.active) return false;
	T.active = false; T.pend = null; T.pre = T.before.pre; T.held = T.before.held;
	T.path = T.before.path; T.tapping = T.before.tapping;
	return true;
}

/**
 * Another finger comes down on a letter. With no finger on a letter it simply traces; while one
 * is still on its first letter (a resting thumb), that touch is dropped as a cancelled one and the
 * new finger traces; once that one has reached another letter, the new finger is ignored.
 * @returns {boolean} whether the new finger traces (then down() as for any touch)
 */
export function other(T) {
	if (!T.active) return true;
	if (T.moved) return false;
	cancel(T);
	return true;
}
