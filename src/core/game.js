// The game: one puzzle being played. Pure: the page passes the time (`now`, a
// monotonic clock in ms, performance.now() there) and the random choice, so tests replay a game.
//
// Taken from the first prototype: tracing and
// tapping, letters and lines vanishing once no open target needs them, bonus words -10 s, hints
// that free a few lines of the board, pause, the events it records.

import { isTime, EVENTS_MAX, TIME_MAX } from './records.js';
import { berlinDate } from './days.js';

/** a line's key, the same both ways */
export const ek = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export const HINTS = 3;
export const BONUS_MS = 10000;
export const MIN_LEN = 4;

/**
 * A new game of a puzzle (a day of a batch: letters, edges, targets {W: {z, fam, paths}}, bonus []).
 * @param {object} p the puzzle
 * @param {{id?: string, replay?: boolean}} [o]
 */
export function newGame(p, o = {}) {
	return {
		id: o.id || '',
		puzzle: p.id,
		date: p.date || null,
		p,
		bonusSet: new Set(p.bonus || []),
		startedAt: null,	// wall clock (ISO) of the first touch
		run: 0, since: null, bonusMs: 0,	// active time: run plus the time since `since`
		found: [], foundAt: {}, bonus: [], tries: 0,
		hints: HINTS, hintW: null, hintK: 0,
		spelt: [],	// targets a hint spelt out to the last letter that are still open
		pausedBy: null, solved: false, final: 0, active: 0,
		replay: !!o.replay,
		// the hints go back to HINTS on each new day; used keeps the hints of the days before,
		// hintDay the day of the last reset (YYYY-MM-DD)
		kopfnuss: p.kopfnuss === true, used: 0, hintDay: null,
		events: [],
	};
}

/** the hints used in this game, on all its days */
export const hintsUsed = G => G.used + HINTS - G.hints;

/**
 * A game opened on a day, or on the board as the day turns: on a day after its last reset the
 * hints go back to HINTS (the ones used so far stay counted). A solved game: nothing. A day's game
 * stored before its hints came back (2.12 and earlier) has no hintDay: the day it was started.
 * @param {string} today YYYY-MM-DD in Berlin
 * @returns {boolean} whether the hints were reset
 */
export function newHintDay(G, today, now = 0) {
	if (G.solved) return false;
	const last = G.hintDay ?? (G.startedAt ? berlinDate(new Date(G.startedAt)) : null);
	const reset = last !== null && last !== today && G.hints < HINTS;
	if (reset) {
		G.used += HINTS - G.hints; G.hints = HINTS;
		G.events.push({ t: Math.round(activeMs(G, now)), ty: 'hints', day: today });
	}
	G.hintDay = today;
	return reset;
}

/** active time in ms: the clock while not paused */
export const activeMs = (G, now) => G.run + (G.since != null ? now - G.since : 0);
/** the clock's time: active time minus 10 s per bonus word, never under 0 (found times, the solve) */
export const clockMs = (G, now) => (G.solved ? G.final : Math.max(0, activeMs(G, now) - G.bonusMs));
/** the running clock as shown: under 0 while bonus words are ahead of the time played; the
 * solve's time stays clockMs's */
export const shownMs = (G, now) => (G.solved ? G.final : activeMs(G, now) - G.bonusMs);

function log(G, now, ev) {
	G.events.push({ t: Math.round(activeMs(G, now)), ...ev });
}

/** the start: the tap that uncovers a new board starts the clock */
export function start(G, now, wall = new Date().toISOString()) {
	if (G.startedAt) return false;
	G.startedAt = wall; G.since = now;
	log(G, now, { ty: 'start' });
	return true;
}

/** pause: the clock, the menu, a sheet, leaving the page ('clock', 'menu', 'hidden' ...) */
export function pause(G, why, now) {
	if (!G.startedAt || G.solved || G.since == null) return false;
	G.run += now - G.since; G.since = null; G.pausedBy = why;
	log(G, now, { ty: 'pause', why });
	return true;
}

export function resume(G, now) {
	if (!G.startedAt || G.solved || G.since != null) return false;
	G.since = now; G.pausedBy = null;
	log(G, now, { ty: 'resume' });
	return true;
}

/**
 * What is still on the board: every letter and line of an open target's path. A target with
 * several paths keeps only its first (the one hints follow): what vanishes then tells exactly
 * which paths are left, and lines only another path used are not there from the start. A word
 * traced along another path that is still on the board counts all the same.
 */
export function visible(G) {
	const edges = new Set(), nodes = new Set();
	for (const [w, t] of Object.entries(G.p.targets)) {
		if (G.found.includes(w)) continue;
		const path = t.paths[0];
		path.forEach(i => nodes.add(i));
		for (let k = 1; k < path.length; k++) edges.add(ek(path[k - 1], path[k]));
	}
	return { edges, nodes };
}

/**
 * A trace moving onto letter i: the path it makes. Back onto the one before takes the last
 * back; a letter not joined by a visible line, or already in the path, changes nothing.
 * @returns {{path: number[], back: boolean}}
 */
export function extend(vis, path, i) {
	if (i < 0 || !vis.nodes.has(i)) return { path, back: false };
	const last = path[path.length - 1];
	if (i === last) return { path, back: false };
	if (path.length >= 2 && i === path[path.length - 2]) return { path: path.slice(0, -1), back: true };
	if (path.includes(i) || !vis.edges.has(ek(last, i))) return { path, back: false };
	return { path: [...path, i], back: false };
}

/**
 * A tap while a word is being tapped: the last letter again sends; the one
 * before takes the last back; a joined letter continues; any other starts a new word there.
 * @returns {{act: 'send'|'back'|'add'|'restart'|'none', path: number[]}}
 */
export function tap(vis, path, i) {
	if (i < 0 || !vis.nodes.has(i)) return { act: 'none', path };
	const last = path[path.length - 1];
	if (i === last) return { act: 'send', path };
	if (path.length >= 2 && i === path[path.length - 2]) return { act: 'back', path: path.slice(0, -1) };
	if (!path.includes(i) && vis.edges.has(ek(last, i))) return { act: 'add', path: [...path, i] };
	return { act: 'restart', path: [i] };
}

export const word = (G, path) => path.map(i => G.p.letters[i]).join('');

/**
 * When each target was found, in active time (the clock's foundAt stops at 0:00 and jumps back
 * 10 s at each bonus word): from a game's event log, the first find of each word.
 * @param {object[]} events
 * @returns {Object<string, number>}
 */
export function activeAt(events) {
	const out = Object.create(null);
	for (const e of events || []) if (e && e.ty === 'word' && e.res === 'target' && typeof e.w === 'string' && Number.isFinite(e.t) && !(e.w in out)) out[e.w] = e.t;
	return out;
}

/** whether a path spells a word not found yet, a target or a bonus word */
const isNew = (G, path) => { const w = word(G, path); return path.length >= MIN_LEN && !G.found.includes(w) && !G.bonus.includes(w) && !!(G.p.targets[w] || G.bonusSet.has(w)); };

/**
 * A drag that may go on with the one before (touch.js whole): which of the two to send. After a try
 * that was no word the whole comes first, after a word the new drag (two words in a row are two
 * words); the other where the first is nothing new; neither: the whole.
 * @param {number[]} whole
 * @param {number[]} alone
 * @param {boolean} bad the drag before was no word
 */
export function choose(G, whole, alone, bad) {
	return (bad ? [whole, alone] : [alone, whole]).find(p => isNew(G, p)) || whole;
}

/**
 * A traced word sent: checked and recorded. Solving with it ends the game.
 * @param {number[]} path
 * @param {number} now
 * @param {{down?: number, backs?: number, tap?: boolean, on?: boolean}} [how] when the finger went down, take-backs,
 *   tapped, on: it goes on with the word sent before it, which then was no failed try
 * @returns {{res: 'short'|'dup'|'target'|'bonus'|'invalid', w: string, solved: boolean, left: number}}
 */
export function submit(G, path, now, how = {}) {
	const w = word(G, path);
	if (how.on) {
		const e = G.events.findLast(x => x.ty === 'word');
		if (e && (e.res === 'invalid' || e.res === 'short')) {
			if (e.res === 'invalid') G.tries = Math.max(0, G.tries - 1);
			e.begun = true;
		}
	}
	let res;
	if (path.length < MIN_LEN) res = 'short';
	else if (G.found.includes(w) || G.bonus.includes(w)) res = 'dup';
	else if (G.p.targets[w]) {
		res = 'target'; G.found.push(w); G.foundAt[w] = Math.round(clockMs(G, now));
	} else if (G.bonusSet.has(w)) {
		res = 'bonus'; G.bonus.push(w); G.bonusMs += BONUS_MS;
	} else { res = 'invalid'; G.tries++; }
	log(G, now, { ty: 'word', w, res, path: path.slice(), down: Math.round(how.down ?? activeMs(G, now)), backs: how.backs || 0, tap: !!how.tap, ...(how.on ? { on: true } : {}) });
	const left = Object.keys(G.p.targets).length - G.found.length;
	if (res === 'target' && left === 0) solve(G, now);
	return { res, w, solved: G.solved, left };
}

function solve(G, now) {
	G.active = Math.round(activeMs(G, now));
	G.run = G.active; G.since = null; G.solved = true;
	G.final = Math.max(0, G.active - G.bonusMs);
	log(G, now, { ty: 'solve', ms: G.final, active: G.active, replay: G.replay });
}

/** words share a family when one starts with the other's first letters */
export const fam = w => w.slice(0, Math.min(5, w.length - 1));
export const sameFamily = (a, b) => a.startsWith(fam(b)) || b.startsWith(fam(a));

/**
 * The lines of open target w's path that no other open target needs: what vanishes once w is found.
 * @param {string[]} open the targets not found yet
 */
export function freed(G, w, open) {
	const others = new Set();
	for (const u of open) {
		if (u === w) continue;
		const p = G.p.targets[u].paths[0];
		for (let k = 1; k < p.length; k++) others.add(ek(p[k - 1], p[k]));
	}
	const p = G.p.targets[w].paths[0];
	let n = 0;
	for (let k = 1; k < p.length; k++) if (!others.has(ek(p[k - 1], p[k]))) n++;
	return n;
}

/** how many paths of MIN_LEN letters start at letter i along the visible lines: what a hint's first letter leaves to try */
export function waysOn(vis, i) {
	const go = path => {
		if (path.length === MIN_LEN) return 1;
		let n = 0;
		for (const j of vis.nodes) if (extend(vis, path, j).path.length > path.length) n += go([...path, j]);
		return n;
	};
	return go([i]);
}

/**
 * The targets a hint may start on: the open ones whose find frees a number of lines closest to
 * the hint's own number (the first hint of a game about one line, the second about two ...), so a
 * hint clears some of the board without handing over its biggest part; on a Kopfnuss two lines
 * more (the first about three): on a board nothing has opened yet, one line is no help. A
 * Kopfnuss may also miss that number by one line more than the closest word, and takes the word
 * whose first letter leaves the fewest ways to go: a letter with 20 ways on starts a search
 * instead of helping. Among those, one from a word family not started yet. No open target frees a line: any of them. A target spelt out and
 * still open only when no other is open: its letters were all shown once (the hints come
 * back each day, so one word can be spelt out and the hints go on).
 * @returns {string[]}
 */
export function hintPool(G) {
	const open = Object.keys(G.p.targets).filter(w => !G.found.includes(w));
	const unspelt = open.filter(w => !G.spelt.includes(w));
	const left = unspelt.length ? unspelt : open;
	const aim = hintsUsed(G) + (G.kopfnuss ? 3 : 1);
	const frees = left.map(w => [w, freed(G, w, open)]).filter(([, n]) => n > 0);
	let near = left;
	if (frees.length) {
		const d = Math.min(...frees.map(([, n]) => Math.abs(n - aim)));
		near = frees.filter(([, n]) => Math.abs(n - aim) <= d + (G.kopfnuss ? 1 : 0)).map(([w]) => w);
	}
	if (G.kopfnuss) {
		const vis = visible(G);
		const ways = near.map(w => waysOn(vis, G.p.targets[w].paths[0][0]));
		const least = Math.min(...ways);
		near = near.filter((w, i) => ways[i] === least);
	}
	const untouched = near.filter(w => !G.found.some(u => sameFamily(w, u)));
	return untouched.length ? untouched : near;
}

/**
 * A hint: the next letter of the hinted target; a new target from hintPool() once it is found or
 * spelt out.
 * @param {() => number} rand a number in [0, 1)
 * @returns {{w: string, k: number} | null} null when no hint is left
 */
export function hint(G, now, rand = Math.random) {
	if (G.solved || G.hints <= 0) return null;
	if (!G.hintW || G.found.includes(G.hintW) || G.hintK >= G.hintW.length) {
		if (G.hintW && !G.found.includes(G.hintW) && !G.spelt.includes(G.hintW)) G.spelt.push(G.hintW);
		const pool = hintPool(G);
		if (!pool.length) return null;
		G.hintW = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
		G.hintK = 0;
	}
	G.hintK++; G.hints--;
	log(G, now, { ty: 'hint', w: G.hintW, k: G.hintK });
	return { w: G.hintW, k: G.hintK };
}

/** the hinted target while it is open: its path's first k letters */
export function hintTiles(G) {
	if (!G.hintW || G.found.includes(G.hintW)) return [];
	return G.p.targets[G.hintW].paths[0].slice(0, G.hintK);
}

/** the board turned a quarter: logged only */
export function rotated(G, rot, now) { if (G.startedAt) log(G, now, { ty: 'rotate', rot }); }
/** leaving an unsolved game for another puzzle */
export function leave(G, now) { if (G.startedAt && !G.solved) log(G, now, { ty: 'leave' }); }

/**
 * Rotation (the original's button): tile i is shown at cell view[i]; letters stay upright.
 * @param {number} rot quarter turns
 */
export function rotation(rot) {
	const view = [], cell = [];
	for (let i = 0; i < 16; i++) {
		let r = Math.floor(i / 4), c = i % 4;
		for (let k = 0; k < (rot % 4 + 4) % 4; k++) [r, c] = [c, 3 - r];
		view[i] = r * 4 + c; cell[view[i]] = i;
	}
	return { view, cell };
}

/** the game as stored (no Set, no puzzle): enough to resume it after a reload */
export function snapshot(G, now) {
	const { p, bonusSet, since, ...rest } = G;
	return { ...rest, run: Math.round(activeMs(G, now)), since: null };
}

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const count = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : undefined);
const ms = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= TIME_MAX ? v : undefined);

/**
 * A stored game back, paused (a reload is a pause by leaving the page). Only this page writes
 * the snapshots, but a bug or another release's format could leave anything in storage, and a
 * game that throws would keep the day's board shut on every visit. So only known fields of the
 * right type are taken, words only from this board.
 * @returns {object|null} null when it is no game that can go on (never started, already
 *   solved: a solve is kept apart, or nothing left to find)
 */
export function restore(snap, p) {
	if (!isObj(snap) || !isTime(snap.startedAt) || snap.solved === true) return null;
	const targets = Object.keys(p.targets), bonusSet = new Set(p.bonus || []);
	const words = (v, ok) => [...new Set(Array.isArray(v) ? v.filter(w => typeof w === 'string' && ok(w)) : [])];
	const found = words(snap.found, w => Object.hasOwn(p.targets, w));
	if (found.length >= targets.length) return null;
	const foundAt = {};
	if (isObj(snap.foundAt)) for (const w of found) { const t = ms(snap.foundAt[w]); if (t !== undefined) foundAt[w] = t; }
	const bonus = words(snap.bonus, w => bonusSet.has(w));
	const G = newGame(p, { id: typeof snap.id === 'string' && snap.id.length <= 60 ? snap.id : '', replay: snap.replay === true });
	Object.assign(G, {
		startedAt: snap.startedAt,
		run: ms(snap.run) ?? 0,
		bonusMs: bonus.length * BONUS_MS,
		found, foundAt, bonus,
		tries: count(snap.tries, 1e6) ?? 0,
		hints: count(snap.hints, HINTS) ?? 0,
		used: count(snap.used, 1e6) ?? 0,
		spelt: words(snap.spelt, w => Object.hasOwn(p.targets, w) && !found.includes(w)),
		hintDay: typeof snap.hintDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(snap.hintDay) ? snap.hintDay : null,
		pausedBy: typeof snap.pausedBy === 'string' && snap.pausedBy.length <= 20 ? snap.pausedBy : null,
		events: Array.isArray(snap.events) ? snap.events.filter(isObj).slice(0, EVENTS_MAX) : [],
	});
	if (typeof snap.hintW === 'string' && Object.hasOwn(p.targets, snap.hintW)) {
		G.hintW = snap.hintW;
		G.hintK = count(snap.hintK, snap.hintW.length) ?? 0;
	}
	if (!G.pausedBy) {
		G.pausedBy = 'reload';
		G.events.push({ t: G.run, ty: 'pause', why: 'reload' });
	}
	return G;
}
