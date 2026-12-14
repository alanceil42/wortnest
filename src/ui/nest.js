// The nest as SVG (the drawing itself is src/core/nest.js): under the board, on the end screen and
// in the Archiv. It only shows what the game already has, so it is decorative for screen readers:
// "Noch N Wörter" says the same in words.
import { model } from '../core/nest.js';

const NS = 'http://www.w3.org/2000/svg';
function el(name, attrs = {}, parent = null) {
	const e = document.createElementNS(NS, name);
	for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
	if (parent) parent.append(e);
	return e;
}

/** the round bird, cream with a brown wing and tail, the stick it carries; poses by class (app.css) */
function bird(parent) {
	const g = el('g', { class: 'bird none' }, parent);
	const b = el('g', { class: 'bd' }, g);
	el('polygon', { points: '198,86 211,79 210,89', class: 'tail' }, b);
	el('circle', { cx: 188, cy: 84, r: 13, class: 'body' }, b);
	el('path', { d: 'M 181 85 Q 191 79 199 88', class: 'wing' }, b);
	el('line', { x1: 185, y1: 96, x2: 184, y2: 100, class: 'leg' }, b);
	el('line', { x1: 191, y1: 96, x2: 191, y2: 100, class: 'leg' }, b);
	el('circle', { cx: 177, cy: 72, r: 9.5, class: 'body' }, b);
	el('polygon', { points: '168,70.5 162.5,72.8 168,75', class: 'beak' }, b);
	el('circle', { cx: 174, cy: 70.5, r: 1.7, class: 'eye' }, b);
	el('line', { x1: 150, y1: 78, x2: 166, y2: 72, class: 'carry' }, b);
	return g;
}

function deco(d, parent, fresh) {
	const g = el('g', { class: `dc ${d.kind}${fresh ? ' new' : ''}` }, parent);
	if (d.kind === 'moss' || d.kind === 'berry') {
		const moss = d.kind === 'moss';
		el(moss ? 'ellipse' : 'circle', moss ? { cx: d.x, cy: d.y, rx: 7, ry: 4, class: 'a' } : { cx: d.x, cy: d.y, r: 3, class: 'a' }, g);
		el(moss ? 'ellipse' : 'circle', moss ? { cx: d.x2, cy: d.y2, rx: 4.5, ry: 3, class: 'b' } : { cx: d.x2, cy: d.y2, r: 2.6, class: 'b' }, g);
	} else if (d.kind === 'wool') el('path', { d: d.path }, g);
	else if (d.kind === 'flower') {
		for (const [x, y] of d.petals) el('circle', { cx: x, cy: y, r: 2.3, class: 'a' }, g);
		el('circle', { cx: d.x, cy: d.fy, r: 1.6, class: 'b' }, g);
	} else {
		el('path', { d: d.vane, class: 'a' }, g);
		el('path', { d: d.quill, class: 'b' }, g);
	}
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * A nest to put on the page.
 * @param {string} cls the place: band, mini, end, day
 */
export function createNest(cls) {
	const svg = el('svg', { class: `nest ${cls}`, 'aria-hidden': 'true', focusable: 'false' });
	const branch = el('g', { class: 'branch' }, svg);
	el('line', { x1: 4, y1: 101, x2: 216, y2: 97, 'stroke-width': 5 }, branch);
	el('line', { x1: 34, y1: 100, x2: 14, y2: 88, 'stroke-width': 3.5 }, branch);
	el('line', { x1: 150, y1: 98, x2: 166, y2: 86, 'stroke-width': 3 }, branch);
	const ringE = el('ellipse', { cx: 96, cy: 90, rx: 44, ry: 11, class: 'ring' }, svg);
	const hollow = el('ellipse', { cx: 96, class: 'hollow' }, svg);
	const back = el('g', {}, svg), decoBack = el('g', {}, svg);
	const egg = el('ellipse', { cx: 64, class: 'egg' }, svg);
	const b = bird(svg);
	const wall = el('path', { class: 'wall' }, svg);
	const front = el('g', {}, svg), decoFront = el('g', {}, svg);
	let shown = null, timers = [], pose = 'none', last = '', prev = null;

	const setPose = p => { pose = p; b.setAttribute('class', `bird ${p}`); };
	function paint(m, fresh) {
		svg.setAttribute('viewBox', m.box.join(' '));
		branch.style.display = m.branch ? '' : 'none';
		ringE.style.display = m.empty ? '' : 'none';
		hollow.style.display = m.hollow ? '' : 'none';
		if (m.hollow) for (const k of ['cy', 'rx', 'ry']) hollow.setAttribute(k, m.hollow[k]);
		// what came since the last state fades in
		const was = fresh && shown ? shown.count : Infinity, wasD = fresh && shown ? shown.decoCount : Infinity;
		const put = (g, list) => g.replaceChildren(...list.map(s => el('line', {
			x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, 'stroke-width': s.w, opacity: s.op,
			class: `st c${s.c}${s.i >= was ? ' new' : ''}`,
		})));
		put(back, m.back); put(front, m.front);
		const putD = (g, list) => { g.replaceChildren(); list.forEach(d => deco(d, g, d.i >= wasD)); };
		putD(decoBack, m.decoBack); putD(decoFront, m.decoFront);
		egg.style.display = m.egg ? '' : 'none';
		if (m.egg) {
			setAttrs(egg, { cy: m.egg.cy, rx: m.egg.rx, ry: m.egg.ry, transform: `rotate(-12 64 ${m.egg.cy})` });
			egg.classList.toggle('new', fresh && !(shown && shown.egg));
		}
		wall.style.display = m.wall ? '' : 'none';
		if (m.wall) wall.setAttribute('d', m.wall);
		shown = m;
	}
	return {
		el: svg,
		/**
		 * Show a state. grow: a word was found in play: the bird carries a stick over, tucks it in
		 * and goes back (0.8 s); play never waits for it.
		 */
		set(state, { grow = false } = {}) {
			// the page renders on every move of the finger: only a change restarts the bird
			const key = JSON.stringify(state);
			if (key === last) return;
			last = key;
			timers.forEach(clearTimeout); timers = [];
			const m = model(state), before = prev;
			prev = state;
			// a word that moves the share brings something, even where the rounding shows nothing new
			// (a Kopfnuss's 24 decorations)
			const more = shown && (m.count > shown.count || m.decoCount > shown.decoCount || (m.egg && !shown.egg)
				|| (before && (state.progress > before.progress || (state.deco || 0) > (before.deco || 0))));
			if (!grow || !more || reduced() || state.bird === 'none') {
				paint(m, grow && more);
				setPose(state.bird);
				return;
			}
			if (pose === 'none' || pose === 'home') setPose('sit');
			timers = [
				setTimeout(() => setPose('carry'), 250),
				setTimeout(() => setPose('place'), 500),
				setTimeout(() => paint(m, true), 650),
				setTimeout(() => setPose(state.bird), 800),
			];
		},
	};
}
function setAttrs(e, a) { for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); }
