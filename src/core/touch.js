// One finger on a board, the day's or the example's: drags and taps. Pure: the page turns pointer
// events into letters (a touch takes the letter of its cell, a drag goes on near a letter's
// centre), passes them here and draws `path`.
//
// A word may come in pieces, drawn and tapped as the player likes. A drag is sent at the lift. Taps
// build a word one letter at a time (game.js tap): the last letter again sends it. While a word is
// being tapped, a touch counts as a tap only when the finger lifts without reaching another letter;
// reaching one makes it a drag.
//
// One rule for what goes on: a drag or a tap that starts on the last letter so far, or on a letter
// joined to it, goes on with what came before (`pre`), drawn or tapped, until it reaches a letter of
// it, since a word uses a letter once: then it is a new word. Where each piece starts is kept, so
// that at the lift every way to read the pieces can be checked (ways; game.js choose): whichever is
// a word counts. A cancelled touch (the system took the gesture: a call, an edge swipe) sends
// nothing and leaves the word as it was before that touch.
//
// A second finger (a thumb resting beside the board or on it, the other hand) doesn't stop a word:
// the finger that comes down while none is on a letter traces. One that comes down while another
// is still on its first letter takes over (that one was a resting thumb); once the first has
// reached another letter, a second finger is ignored.

import { tap, extend, ek } from './game.js';

/**
 * What came before, for the next touch to go on with.
 * @typedef {object} Pre
 * @property {number[]} path all its letters
 * @property {{at: number, apart: boolean, sent: boolean}[]} parts its pieces: where each starts in
 *   path; apart: what follows is read without it first (a word already, or one letter that may be
 *   a stray tap); sent: it was sent when the finger lifted
 * @property {boolean} show pale on the board at once; false (after a word) only once a touch goes on with it
 */

/** no finger down, no word under way. held: the last drag sent; pre: what the word under way may go on with */
export const touch = () => ({ path: [], tapping: false, active: false, from: -1, pend: null, before: null, moved: false, held: null, pre: null });

/**
 * A drag was sent: remembered until the next touch, which may go on with it.
 * @param {{path: number[], parts: object[]}} way what was sent (one of ways)
 * @param {boolean} bad it was no word: shown pale
 */
export function hold(T, way, bad) {
	const parts = bad ? way.parts.map(p => ({ ...p, sent: true })) : [{ at: 0, apart: true, sent: true }];
	T.held = { path: way.path, parts, show: bad };
}

const onBoard = (vis, path) => path.every((n, k) => vis.nodes.has(n) && (!k || vis.edges.has(ek(path[k - 1], n))));

/** pre, if a touch on letter i can go on with it: all of it still on the board, i its last letter or joined to it */
function goesOn(vis, pre, i) {
	if (!pre || !onBoard(vis, pre.path)) return null;
	const last = pre.path[pre.path.length - 1];
	return i === last || (!pre.path.includes(i) && vis.edges.has(ek(last, i))) ? pre : null;
}

/**
 * What came before and the letters under way as one word: with as many of the pieces before as
 * share no letter with what follows them.
 * @returns {{path: number[], parts: object[]}|null} null: the letters under way are a word of their own
 */
function join(pre, path, apart = false) {
	if (!pre || !path.length) return null;
	const all = pre.path, shared = path[0] === all[all.length - 1];
	const rest = shared ? path.slice(1) : path;
	const part = pre.parts.find(p => !rest.some(i => all.includes(i, p.at)));
	if (!part) return null;
	const before = all.slice(part.at), at = before.length - (shared ? 1 : 0);
	const parts = pre.parts.filter(p => p.at >= part.at && p.at - part.at < at).map(p => ({ ...p, at: p.at - part.at }));
	return parts.length ? { path: [...before, ...rest], parts: [...parts, { at, apart, sent: false }] } : null;
}

/** the word under way with what it goes on with; null: it is a word of its own */
export function whole(T) { const j = join(T.pre, T.path); return j && j.path; }

/**
 * The ways to read the word under way, the one to check first in front: everything as one word,
 * then without the first piece, and so on; what follows a piece that stands apart comes before it.
 * @returns {{path: number[], parts: object[], on: boolean}[]} on: goes on with a drag sent before
 */
export function ways(T) {
	const j = join(T.pre, T.path) || { path: T.path, parts: [{ at: 0, apart: false, sent: false }] };
	return j.parts.reduceRight((rest, { at, apart }, k) => {
		const parts = j.parts.slice(k).map(p => ({ ...p, at: p.at - at }));
		const way = { path: j.path.slice(at), parts, on: parts.some(p => p.sent) };
		return apart ? [...rest, way] : [way, ...rest];
	}, []);
}

/** the letters tapped so far, with what they go on with, as what a drag may go on with */
function tapped(vis, pre, path) {
	const apart = path.length === 1;	// one letter may be a stray tap
	const j = pre && onBoard(vis, pre.path) ? join(pre, path, apart) : null;
	return { ...(j || { path, parts: [{ at: 0, apart, sent: false }] }), show: true };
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
		// one letter tapped on beside the drag before, then that one's last letter: taken back
		const undo = T.pre && T.path.length === 1 && T.path[0] !== i && T.pre.path[T.pre.path.length - 1] === i;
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
 *   became a drag from a letter that wasn't its last
 */
export function move(T, vis, i) {
	const none = { changed: false, back: false, fresh: false };
	if (!T.active) return none;
	const base = T.pend ? [T.from] : T.path;
	const r = extend(vis, base, i);
	if (r.path === base) return none;
	const act = T.pend && T.pend.act;
	if (act) {	// a tap no more: a drag from the letter it went down on
		T.pre = act === 'back' ? goesOn(vis, T.pre, T.from) : tapped(vis, T.pre, T.before.path);
		T.pend = null; T.tapping = false;
	}
	T.path = r.path; T.moved = true;
	return { changed: true, back: r.back, fresh: !!act && act !== 'send' };
}

/**
 * The finger lifted.
 * @returns {{send: boolean, tap: boolean, act: string|null}} send: there is a word to check (2
 *   letters or more; ways, asked before the lift, says which); act: what a tap did ('first' starts
 *   a tapped word; 'add', 'back', 'send' as game.js tap)
 */
export function up(T) {
	if (!T.active) return { send: false, tap: false, act: null };
	T.active = false;
	const pend = T.pend;
	T.pend = null;
	if (pend && pend.act !== 'send') return { send: false, tap: true, act: pend.act };
	if (pend || T.path.length > 1) {
		// one letter tapped on to what came before is a word to check too, its last letter alone nothing new
		const send = T.path.length > 1 || (!!whole(T) && T.path[0] !== T.pre.path[T.pre.path.length - 1]);
		T.path = []; T.tapping = false; T.pre = null;
		return { send, tap: !!pend, act: pend ? 'send' : null };
	}
	T.tapping = true;	// a tap: the word goes on with taps
	return { send: false, tap: true, act: 'first' };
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
