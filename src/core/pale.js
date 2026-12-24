// What the page shows pale: the letters the word under way goes on with, drawn or tapped before
// (touch.js whole). A drag that was no word stays on the board until a touch elsewhere; a word's
// trace comes back only once a new drag from it has reached a second letter, or a letter was
// tapped on.

import { whole } from './touch.js';

const shown = T => { const w = whole(T); return w && (T.pre.show || T.tapping || T.path.length > 1) ? w : null; };

/** the letters before the ones under way, for the word bar */
export function goingOn(T) {
	const w = shown(T);
	return w ? w.slice(0, w.length - T.path.length) : [];
}

/** the path to draw pale: up to the letter the drag under way starts on */
export function paleTrace(T) {
	if (T.path.length) return shown(T) ? [...goingOn(T), T.path[0]] : [];
	return T.held && T.held.show ? T.held.path : [];
}
