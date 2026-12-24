// What the page shows pale of a drag the finger was lifted from (touch.js hold, whole): a try that
// was no word stays on the board until a touch elsewhere; a word's trace comes back only once a new
// drag from it has reached a second letter.

import { whole } from './touch.js';

const shown = T => { const w = whole(T); return w && (T.heldBad || T.path.length > 1) ? w : null; };

/** the remembered drag's letters in front of the drag under way, for the word bar */
export function goingOn(T) {
	const w = shown(T);
	return w ? w.slice(0, w.length - T.path.length) : [];
}

/** the path to draw pale: up to the letter the drag under way starts on */
export function paleTrace(T) {
	if (T.active) return shown(T) ? [...goingOn(T), T.path[0]] : [];
	return T.held && T.heldBad && !T.path.length ? T.held : [];
}
