// The nest under the board: half of it grows by the words found, half by the lines they free, so
// every word adds to it, and it is done exactly when the board is empty. This file is the drawing as data (sticks, wall, decorations, egg, where the
// bird stands); src/ui/nest.js turns it into SVG. Nothing here is kept: the nest of a game follows
// from its found words.
//
// Coordinates are those of a 220 x 120 box: the nest's middle at x 96, the bird beside it at x 188.

import { ek } from './game.js';

export const STICKS = 64;	// the full nest; the archive's small one has 20 thicker sticks
export const SMALL_STICKS = 20;
export const DECOS = 24;	// a Kopfnuss's decorations on the day's nest
export const BIRD_SCALE = 1.3;
const LIFT = (BIRD_SCALE - 1) * 36;	// room above the box for the bigger bird's head
const CHICK = 10;	// and for the chick that hatches from the egg, with its shell's cap on its head

/** the lines a board shows at the start: those of its targets' paths (a board may list more) */
export function lines(p) {
	const s = new Set();
	for (const t of Object.values(p.targets)) {
		const path = t.paths[0];
		for (let k = 1; k < path.length; k++) s.add(ek(path[k - 1], path[k]));
	}
	return s;
}

/**
 * How far the nest is: half the share of targets found, half the share of lines no unfound target
 * needs any more (of all the board showed). Lines alone left the first words of most games with
 * nothing: they share their lines with words still to find.
 * @param {object} p the puzzle
 * @param {string[]} found the targets found
 * @returns {number} 0..1, 1 exactly when every target is found
 */
export function progress(p, found) {
	const all = lines(p), words = Object.keys(p.targets);
	if (!all.size) return 0;
	const need = new Set();
	let got = 0;
	for (const w of words) {
		if (found.includes(w)) { got++; continue; }
		const path = p.targets[w].paths[0];
		for (let k = 1; k < path.length; k++) need.add(ek(path[k - 1], path[k]));
	}
	return got === words.length ? 1 : (got / words.length + (all.size - need.size) / all.size) / 2;
}

/** a small fixed random sequence (mulberry32): every nest of the same size looks the same */
function seq(seed) {
	let a = seed;
	return () => {
		a = (a + 0x6D2B79F5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const f1 = v => Number(v.toFixed(1));
/** the ring a stick lies on, from the bottom (t 0) to the rim (t 1) */
const ring = t => ({ cy: 97 - 32 * t, rx: 18 + 40 * Math.sin(t * Math.PI / 2), ry: 4 + 9 * t });

const cache = new Map();
/**
 * Every stick of a full nest, in the order they are added: c is one of four browns (0..3),
 * back those behind the opening.
 * @param {boolean} small the archive's: 20 thick sticks
 */
export function sticks(small = false) {
	if (cache.has(small)) return cache.get(small);
	const rnd = seq(11), N = small ? SMALL_STICKS : STICKS, all = [];
	for (let i = 0; i < N; i++) {
		const t = i / (N - 1);
		const { cy, rx, ry } = ring(t);
		const th = (i * 2.39996 + (rnd() - 0.5) * 0.5) % (Math.PI * 2);
		const px = 96 + rx * Math.cos(th), py = cy + ry * Math.sin(th);
		let dx = -rx * Math.sin(th), dy = ry * Math.cos(th);
		const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
		const j = (rnd() - 0.5) * (small ? 0.25 : (t > 0.88 ? 0.8 : 0.35));
		const ux = dx * Math.cos(j) - dy * Math.sin(j), uy = dx * Math.sin(j) + dy * Math.cos(j);
		const L = small ? 22 + 8 * rnd() : (13 + 12 * rnd()) * (t > 0.88 ? 1.3 : 1);
		const c = small ? [0, 3, 1, 2][i % 4] : Math.floor(rnd() * 4);
		all.push({
			i,
			x1: f1(px - ux * L / 2), y1: f1(py - uy * L / 2), x2: f1(px + ux * L / 2), y2: f1(py + uy * L / 2),
			c, w: small ? 6.5 : 3, op: small ? 1 : Number((0.72 + 0.28 * rnd()).toFixed(2)), back: Math.sin(th) < 0,
		});
	}
	cache.set(small, all);
	return all;
}

/** the solid front wall under the front sticks, its top edge sinking as the nest grows */
function wallPath(yL) {
	const tp = [], bt = [];
	for (let k = 0; k <= 28; k++) {
		const x = 40 + 112 * k / 28, u = (x - 96) / 56, sq = Math.sqrt(Math.max(0, 1 - u * u));
		const yt = Math.max(66 + 11 * sq, yL), yb = 66 + 32 * sq;
		if (yb > yt + 0.1) { tp.push(`${x.toFixed(1)} ${yt.toFixed(1)}`); bt.unshift(`${x.toFixed(1)} ${yb.toFixed(1)}`); }
	}
	return tp.length ? `M ${tp.concat(bt).join(' L ')} Z` : '';
}

const KINDS = ['moss', 'berry', 'wool', 'flower', 'moss', 'feather', 'berry', 'flower'];
let decoCache = null;
/** the Kopfnuss's decorations on the nest's wall, in the order they are added */
export function decorations() {
	if (decoCache) return decoCache;
	decoCache = [];
	for (let i = 0; i < DECOS; i++) {
		const th = (i * 2.39996 + 0.9) % (Math.PI * 2), kind = KINDS[i % KINDS.length];
		const x = 96 + 50 * Math.cos(th), y = (Math.sin(th) < 0 ? 63 : 69) + 10 * Math.sin(th), side = Math.cos(th) < 0 ? -1 : 1;
		const d = { i, kind, back: Math.sin(th) < 0, x: f1(x), y: f1(y) };
		if (kind === 'moss' || kind === 'berry') Object.assign(d, { x2: f1(x + 4 * side), y2: f1(y - 2) });
		else if (kind === 'wool') d.path = `M ${(x - 9).toFixed(1)} ${(y + 1).toFixed(1)} Q ${x.toFixed(1)} ${(y - 7).toFixed(1)} ${(x + 9).toFixed(1)} ${(y + 1).toFixed(1)}`;
		else if (kind === 'flower') {
			d.petals = [0, 1, 2, 3, 4].map(k => [f1(x + 2.8 * Math.cos(k * 1.2566)), f1(y - 4 + 2.8 * Math.sin(k * 1.2566))]);
			d.fy = f1(y - 4);
		} else {
			const tx = x + side * 9, ty = y - 24, mx = (x + tx) / 2, my = (y + ty) / 2;
			d.vane = `M ${x.toFixed(1)} ${y.toFixed(1)} Q ${(mx - 8).toFixed(1)} ${(my - 2).toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)} Q ${(mx + 8).toFixed(1)} ${(my + 3).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)} Z`;
			d.quill = `M ${(x - side).toFixed(1)} ${(y + 3).toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
		}
		decoCache.push(d);
	}
	return decoCache;
}

/**
 * The nest as data.
 * @param {object} o
 * @param {number} o.progress 0..1 (progress())
 * @param {number} [o.deco] 0..1, the Kopfnuss's decorations shown
 * @param {boolean} [o.egg] the egg, a chick once hatched (shown once the nest is half built)
 * @param {boolean} [o.small] the archive's nest: 20 thick sticks, no branch
 * @param {boolean} [o.crop] the box tight round the nest when the bird is in it (end screen, archive)
 * @param {string} [o.bird] none | sit | home (carry and place are the UI's, between sit and sit)
 */
export function model({ progress: p0, deco = 0, egg = false, small = false, crop = false, bird = 'sit' }) {
	const p = Math.max(0, Math.min(1, Number(p0) || 0));
	const all = sticks(small), N = all.length;
	const shown = all.slice(0, Math.round(p * N));
	const top = ring(Math.max(0, shown.length - 1) / (N - 1));
	const d = decorations().slice(0, Math.round(Math.max(0, Math.min(1, deco)) * DECOS));
	const hasEgg = egg && p >= 0.5;
	const box = crop && bird === 'none' ? [30, 50, 132, 58]
		: crop && bird === 'home' ? [28, 40 - LIFT - (hasEgg ? CHICK : 0), 140, 68 + LIFT + (hasEgg ? CHICK : 0)]
			: [0, 29, 220, 77];	// in play: from the bird's head in the finished nest to just under the branch
	return {
		box: box.map(f1),
		branch: !small,
		empty: shown.length < 4,
		hollow: shown.length > N * 0.5 ? { cy: f1(top.cy + 5), rx: f1(top.rx * 0.8), ry: f1(top.ry * 0.55) } : null,
		wall: p > 0.15 ? wallPath(98 - 32 * p) : '',
		back: shown.filter(s => s.back), front: shown.filter(s => !s.back),
		count: shown.length,
		decoBack: d.filter(x => x.back), decoFront: d.filter(x => !x.back),
		decoCount: d.length,
		// left of the opening, clear of the bird's beak in the nest
		egg: hasEgg ? { cx: small ? 70 : 72, cy: f1(top.cy - 2), rx: small ? 9.5 : 7, ry: small ? 12 : 9 } : null,
		bird,
	};
}
