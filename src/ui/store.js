// The page's storage: one JSON object in localStorage (src/core/records.js says what is in it),
// the error log beside it. Safari may wipe a site's storage; the Backup file is what lasts.

import { cleanState } from '../core/records.js';

const KEY = 'wortnest.state';
const ERRORS = 'wortnest.errors';

let writable = true;

/**
 * The state's text as this page last read or wrote it. Every tab holds the whole state and writes
 * all of it: when storage holds another text, another tab wrote since, and writing over it would
 * lose what was played there.
 */
let seen = null;

export function loadState() {
	try {
		const t = localStorage.getItem(KEY);
		seen = t;
		return cleanState(t ? JSON.parse(t) : null);
	} catch {
		return cleanState(null);
	}
}

/** @returns {boolean} false when the browser refused (private mode, storage full) */
export function saveState(st) {
	if (held) return true;
	try {
		const t = JSON.stringify(st);
		localStorage.setItem(KEY, t);
		seen = t;
		writable = true;
	} catch {
		writable = false;
	}
	return writable;
}

export const storageOk = () => writable;

/**
 * What another tab did to the stored state since this page last read or wrote it.
 * @returns {null|'changed'|'deleted'} deleted: "Alle Daten löschen" there (its fresh start leaves
 *   other keys of the page); a storage the browser wiped has none, and this page's state may go back
 */
export function foreign() {
	if (held) return null;
	try {
		const t = localStorage.getItem(KEY);
		if (t === seen) return null;
		if (t !== null) return 'changed';
		return keysOf(localStorage, PREFIX).length ? 'deleted' : null;
	} catch {
		return null;
	}
}
/** a storage event that says another tab took the state away, or cleared everything */
export const deletedBy = e => e.newValue === null && (e.key === KEY || e.key === null) && seen !== null && !held;
/** nothing is written any more: the reload comes next */
export function holdSaves() { held = true; }

/** for startErrorLog (debug.js): the log kept across reloads */
export const errorStore = {
	async load() {
		try { return JSON.parse(localStorage.getItem(ERRORS) || '[]'); } catch { return []; }
	},
	async save(log) {
		if (held) return;
		try { localStorage.setItem(ERRORS, JSON.stringify(log)); } catch { /* the log must never become the error */ }
	},
};

// ---------- "Alle Daten löschen" ----------
// Every key of the page in localStorage goes; other projects on the same origin keep theirs. A
// copy goes to sessionStorage first: it outlives the reload in this tab only, and the toast's
// Undo writes it back. The toast's text after the reload rides there too.
const PREFIX = 'wortnest.';
const COPY = 'wortnest.undo:';	// + the localStorage key
const NOTE = 'wortnest.note';	// the toast after the reload: 'deleted' or 'undone'

/** after a wipe or a restore nothing is written any more: the reload comes next */
let held = false;

const keysOf = (s, prefix) => {
	const out = [];
	for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && k.startsWith(prefix)) out.push(k); }
	return out;
};
function dropCopy() {
	try { for (const k of keysOf(sessionStorage, COPY)) sessionStorage.removeItem(k); } catch { /* nothing kept */ }
}

/**
 * Deletes the page's data in this browser; the caller reloads.
 * @param {boolean} [noCopy] delete without the copy for Undo
 * @returns {boolean} false when the copy didn't fit: nothing deleted
 */
export function deleteAll(noCopy = false) {
	try {
		dropCopy();
		const keys = keysOf(localStorage, PREFIX);
		if (!noCopy) for (const k of keys) sessionStorage.setItem(COPY + k, localStorage.getItem(k));
		for (const k of keys) localStorage.removeItem(k);
		held = true;
		try { sessionStorage.setItem(NOTE, noCopy ? 'deleted-nocopy' : 'deleted'); } catch { /* no toast then */ }
		return true;
	} catch {
		dropCopy();
		return false;
	}
}

/**
 * Undo: the data from before the delete back in place of what the fresh start wrote since; the
 * caller reloads. @returns {boolean} false when it can't (the copy is gone, storage refused)
 */
export function undoDelete() {
	try {
		const copy = keysOf(sessionStorage, COPY);
		if (!copy.length) return false;
		for (const k of keysOf(localStorage, PREFIX)) localStorage.removeItem(k);
		for (const k of copy) localStorage.setItem(k.slice(COPY.length), sessionStorage.getItem(k));
		held = true;
		dropCopy();
		sessionStorage.setItem(NOTE, 'undone');
		return true;
	} catch {
		return false;
	}
}

/** At the start: what the reload after a delete or an Undo says (null: nothing). A copy without its note is left over: it goes. */
export function afterDelete() {
	let note = null;
	try { note = sessionStorage.getItem(NOTE); sessionStorage.removeItem(NOTE); } catch { /* no sessionStorage */ }
	if (note !== 'deleted') dropCopy();
	return note;
}

/** the Undo's time is over: the copy goes */
export const forgetDelete = dropCopy;
