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

import { tap, extend } from './game.js';

/** no finger down, no word under way */
export const touch = () => ({ path: [], tapping: false, active: false, from: -1, pend: null, before: null, moved: false });

/**
 * The finger down on letter i (a letter on the board).
 * @returns {boolean} whether a new word starts with it (its time and take-backs start anew)
 */
export function down(T, vis, i) {
	T.before = { path: T.path, tapping: T.tapping };
	T.active = true; T.from = i; T.pend = null; T.moved = false;
	if (T.tapping) {
		const t = tap(vis, T.path, i);
		if (t.act === 'send' || t.act === 'back' || t.act === 'add') {
			T.pend = t;
			if (t.act !== 'send') T.path = t.path;	// shown at once; the lift decides
			return false;
		}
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
		const p = T.path;
		T.path = []; T.tapping = false;
		return { send: p.length > 1 ? p : null, tap: !!pend, act: pend ? 'send' : null };
	}
	T.tapping = true;	// a tap: the word goes on with taps
	return { send: null, tap: true, act: 'first' };
}

/** the touch cancelled: nothing sent, the word as before it. @returns {boolean} whether one was under way */
export function cancel(T) {
	if (!T.active) return false;
	T.active = false; T.pend = null;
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
