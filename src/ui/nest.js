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

/**
 * The round bird, cream with a brown wing and tail, the stick it carries; poses by class (app.css).
 * Around its body a group for the flight home, which goes sideways there and up and down in the
 * body's own; the two spread wings show only in flight. The head is a group of its own (it looks up
 * at the board), with a closed eye for the doze; the bubble and the z's show only on a tap and
 * asleep. The hit circle takes the taps, a finger wide at the nest's usual 200 px.
 */
function bird(parent) {
	const g = el('g', { class: 'bird none' }, parent);
	const b = el('g', { class: 'bd' }, el('g', { class: 'air' }, g));
	el('path', { d: 'M 182 80 Q 184 60 200 54 Q 203 70 193 82 Z', class: 'spread far' }, b);
	el('polygon', { points: '198,86 211,79 210,89', class: 'tail' }, b);
	el('circle', { cx: 188, cy: 84, r: 13, class: 'body' }, b);
	el('path', { d: 'M 181 85 Q 191 79 199 88', class: 'wing' }, b);
	el('line', { x1: 185, y1: 96, x2: 184, y2: 100, class: 'leg' }, b);
	el('line', { x1: 191, y1: 96, x2: 191, y2: 100, class: 'leg' }, b);
	const hd = el('g', { class: 'hd' }, b);
	el('circle', { cx: 177, cy: 72, r: 9.5, class: 'body' }, hd);
	el('polygon', { points: '168,70.5 162.5,72.8 168,75', class: 'beak' }, hd);
	el('circle', { cx: 174, cy: 70.5, r: 1.7, class: 'eye' }, hd);
	el('path', { d: 'M 171.6 70.6 Q 174 73 176.4 70.6', class: 'lid' }, hd);
	el('path', { d: 'M 181 84 Q 187 62 207 58 Q 209 77 197 88 Q 188 91 181 84 Z', class: 'spread near' }, b);
	el('line', { x1: 150, y1: 78, x2: 166, y2: 72, class: 'carry' }, b);
	[[190, 64, 6], [195, 57, 7.5], [201, 49, 9]].forEach(([x, y, size], i) => { el('text', { x, y, 'font-size': size, class: `z z${i}` }, g).textContent = 'z'; });
	const say = el('g', { class: 'piep', transform: 'translate(3 -4)' }, g);
	el('path', { d: 'M 191 50 H 217 Q 221 50 221 54 V 59 Q 221 63 217 63 H 196 L 189 67 L 191 61 Q 188 61 188 59 V 54 Q 188 50 191 50 Z' }, say);
	el('text', { x: 204.5, y: 59.7, 'text-anchor': 'middle' }, say).textContent = 'Piep!';
	el('circle', { cx: 185, cy: 80, r: 22, class: 'hit' }, g);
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

const FLIGHT = 1500;	// ms, the flight home (app.css: .air.flying)
const LEAVE = 800;	// ms, off to the left before a lap of honour's flight home (.air.leaving)
const HOP = 500, LOOK = 1500, PIEP = 1000, DUCK = 1100;	// ms, what a tap brings
const DOZE = 10_000;	// ms without a tap until the bird in the end screen's nest falls asleep
const LAP = 5;	// every fifth tap there is a lap of honour
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The Kopfnuss's egg, tilted, and what hatches from it: the whole speckled egg, then the chick in
 * the lower shell with the cap on its head. Drawn at the egg's place and size (s: the egg's
 * width over 7, its size in the band); app.css shows one or the other, and the hatch between them.
 */
function eggDraw(g, { cx, cy, rx, ry }) {
	const s = rx / 7, X = v => (cx + v * s).toFixed(1), Y = v => (cy + v * s).toFixed(1), S = v => (v * s).toFixed(2);
	g.replaceChildren();
	g.setAttribute('transform', `rotate(-12 ${cx} ${cy})`);
	// the page's CSP takes no style attributes: the pivots by the CSSOM
	const whole = el('g', { class: 'whole' }, g);
	whole.style.transformOrigin = `${cx}px ${cy + ry}px`;
	el('ellipse', { cx, cy, rx, ry, class: 'shell' }, whole);
	for (const [u, v, r] of [[-.35, -.45, .9], [.3, -.2, .7], [-.1, .15, 1], [.4, .4, .6], [-.45, .35, .7], [.05, -.7, .6], [.15, .55, .8]]) {
		el('circle', { cx: (cx + u * rx).toFixed(1), cy: (cy + v * ry).toFixed(1), r: S(r), class: 'spot' }, whole);
	}
	el('ellipse', { cx: (cx - rx * .35).toFixed(1), cy: (cy - ry * .4).toFixed(1), rx: (rx * .22).toFixed(1), ry: (ry * .3).toFixed(1), class: 'shine' }, whole);
	const chick = el('g', { class: 'chick' }, g);
	el('circle', { cx: X(0), cy: Y(-7), r: S(7.5), class: 'head' }, chick);
	el('path', { d: `M ${X(-1)} ${Y(-14.2)} q ${S(-1)} ${S(-3)} ${S(-3)} ${S(-3.5)} M ${X(.5)} ${Y(-14.4)} q ${S(.5)} ${S(-3)} ${S(2.5)} ${S(-3.8)}`, class: 'tuft' }, chick);
	el('circle', { cx: X(-2.6), cy: Y(-8.5), r: S(1.2), class: 'eye' }, chick);
	el('polygon', { points: `${X(-7)},${Y(-7.8)} ${X(-11)},${Y(-6.4)} ${X(-7)},${Y(-5)}`, class: 'beak' }, chick);
	el('path', { d: `M ${X(-8.6)} ${Y(0)} Q ${X(-9)} ${Y(11)} ${X(0)} ${Y(11.5)} Q ${X(9)} ${Y(11)} ${X(8.6)} ${Y(0)} L ${X(6)} ${Y(-2.5)} L ${X(3.5)} ${Y(.5)} L ${X(1)} ${Y(-2.8)} L ${X(-1.5)} ${Y(.5)} L ${X(-4)} ${Y(-2.5)} L ${X(-6.5)} ${Y(.5)} Z`, class: 'lower' }, g);
	// the cap lifts from the egg's top onto the head: its pose there is the path's own, the lift the group's
	const cap = el('g', { class: 'cap' }, g);
	cap.style.transformOrigin = `${X(0)}px ${Y(-14)}px`;
	el('path', { d: `M ${X(-6)} ${Y(-13)} Q ${X(0)} ${Y(-22)} ${X(6)} ${Y(-13)} L ${X(4)} ${Y(-11.5)} L ${X(2)} ${Y(-13.5)} L ${X(0)} ${Y(-11.5)} L ${X(-2)} ${Y(-13.5)} L ${X(-4)} ${Y(-11.5)} Z`, transform: `rotate(18 ${X(0)} ${Y(-14)})` }, cap);
	el('circle', { cx: X(0), cy: Y(-4), r: S(15), class: 'hit' }, g);
	g.style.setProperty('--rise', `${S(7)}px`);
	g.style.setProperty('--pop', `${S(-12)}px`);
	g.style.setProperty('--duck', `${S(11)}px`);
}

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
	const egg = el('g', { class: 'egg' }, svg);
	const b = bird(svg);
	const wall = el('path', { class: 'wall' }, svg);
	const front = el('g', {}, svg), decoFront = el('g', {}, svg);
	const air = b.querySelector('.air');
	let shown = null, timers = [], pose = 'none', last = '', prev = null;

	// ---------- taps ----------
	// For fun only: nothing is kept, and the clock and the board don't notice. In play the bird hops,
	// says "Piep!" and looks up at the board; in the end screen's nest every fifth tap is a lap of
	// honour, left alone it dozes off, and a hatched chick ducks into its shell. With reduced motion
	// only the bubble shows, and the bird sleeps without breathing.
	const piep = b.querySelector('.piep');
	let taps = 0, tapTimers = [], piepTimer = 0, duckTimer = 0, dozeTimer = 0;
	const airIs = c => air.setAttribute('class', c ? `air ${c}` : 'air');
	/** a class that starts an animation, again if it is still on */
	const restart = (e, c) => { e.setAttribute('class', c.split(' ')[0]); void e.getBoundingClientRect(); e.setAttribute('class', c); };
	const later = (f, ms) => tapTimers.push(setTimeout(f, ms));
	function calm() {
		tapTimers.forEach(clearTimeout); tapTimers = [];
		clearTimeout(piepTimer); piep.setAttribute('class', 'piep');
	}
	function awake() {
		clearTimeout(dozeTimer);
		if (cls === 'end') dozeTimer = setTimeout(() => { if (pose === 'home') airIs('doze'); }, DOZE);
	}
	function say() {
		clearTimeout(piepTimer);
		restart(piep, 'piep on');
		piepTimer = setTimeout(() => piep.setAttribute('class', 'piep'), PIEP);
	}
	function tapBird() {
		// on the way with a stick or in the air it has no time
		if (!['sit', 'home'].includes(pose) || /flying|leaving/.test(air.getAttribute('class'))) return;
		awake(); calm(); taps++;
		if (reduced()) { airIs(''); say(); return; }
		if (cls === 'end' && taps % LAP === 0) {
			airIs('leaving');
			later(() => airIs('flying'), LEAVE);
			later(() => airIs(''), LEAVE + FLIGHT);
			return;
		}
		say();
		restart(air, 'air hop');
		if (cls === 'play') { later(() => airIs('look'), HOP); later(() => airIs(''), HOP + LOOK); } else later(() => airIs(''), HOP);
	}
	function tapChick() {
		if (!/hatched/.test(egg.getAttribute('class')) || /duck/.test(egg.getAttribute('class'))) return;
		if (reduced()) { tapBird(); return; }
		awake();
		if (/doze/.test(air.getAttribute('class'))) airIs('');
		egg.setAttribute('class', 'egg hatched duck');
		duckTimer = setTimeout(() => egg.setAttribute('class', 'egg hatched'), DUCK);
	}
	if (cls !== 'day') svg.addEventListener('click', e => {
		if (!e.target.closest('.hit')) return;
		if (e.target.closest('.bird')) tapBird(); else if (cls === 'end') tapChick();
	});

	const setPose = p => { pose = p; b.setAttribute('class', `bird ${p}`); };
	let eggAt = '';
	function paint(m, fresh, hatch = false) {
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
			const at = JSON.stringify(m.egg);
			if (at !== eggAt) { eggDraw(egg, m.egg); eggAt = at; }
			// hatched, unless it hatches now: the whole egg, a wobble, the cap lifts, the chick (1 s)
			egg.setAttribute('class', `egg ${hatch ? 'hatching' : 'hatched'}${fresh && !hatch && !(shown && shown.egg) ? ' new' : ''}`);
		}
		wall.style.display = m.wall ? '' : 'none';
		if (m.wall) wall.setAttribute('d', m.wall);
		shown = m;
	}
	return {
		el: svg,
		/**
		 * Show a state. grow: a word was found in play: the bird carries a stick over, tucks it in
		 * and goes back (0.8 s); play never waits for it. arrive: just solved: the bird flies in
		 * from the right, flapping, and lands in the finished nest (1.5 s). hatch: a Kopfnuss just
		 * solved: then its egg wobbles three times, the chick comes up and the cap pops off onto its
		 * head (about 3 s in all). With reduced motion the bird and the chick are just there.
		 */
		set(state, { grow = false, hatch = false, arrive = false } = {}) {
			// the page renders on every move of the finger: only a change restarts the bird
			const key = JSON.stringify(state);
			if (key === last && !hatch && !arrive) return;
			last = key;
			calm(); clearTimeout(duckTimer); taps = 0; awake();
			timers.forEach(clearTimeout); timers = [];
			air.setAttribute('class', 'air');
			const m = model(state), before = prev;
			prev = state;
			if ((arrive || hatch) && !reduced()) {
				const h = hatch && !!m.egg, fly = arrive && state.bird === 'home';
				paint(m, false, h);
				setPose(state.bird);
				if (fly) {
					air.setAttribute('class', 'air flying');
					timers.push(setTimeout(() => air.setAttribute('class', 'air'), FLIGHT));
				}
				if (h) {
					const t = fly ? FLIGHT + 50 : 300;
					timers.push(setTimeout(() => egg.setAttribute('class', 'egg hatching wobble'), t), setTimeout(() => egg.setAttribute('class', 'egg hatched open'), t + 900));
				}
				return;
			}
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
