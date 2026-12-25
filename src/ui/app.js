// Wortnest 0.2: the page. The game itself is src/core/game.js; this file draws it, takes the
// finger, keeps what lasts (src/core/records.js through ./store.js), and holds the sheets:
// archive, help, settings with Backup and the debug report, and 0.2's
// plain end screen, the first run, larger type,
// offline with updates, the notice before the boards run out; each day's Kopfnuss, the extra
// board after its day's solve.

import * as g from '../core/game.js';
import * as tc from '../core/touch.js';
import { paleTrace, goingOn } from '../core/pale.js';
import { expected, ratios, fmt, fmtClock, FORMULA } from '../core/timing.js';
import { berlinDate, toMidnight, dayMap, reached, streak, shortDay, dayMonth, runOut, longDate, localDate, monthGrid, monthsOf, spokenDay } from '../core/days.js';
import * as nest from '../core/nest.js';
import { createNest } from './nest.js';
import * as rec from '../core/records.js';
import { backupFileName } from '../core/filename.js';
import { shareText, shareUrl } from '../core/share.js';
import * as gl from '../core/gloss.js';
import * as kn from '../core/kopfnuss.js';
import { homeScreenStep, isIPad, holdPageMove } from '../core/platform.js';
import { loadState, saveState, storageOk, errorStore, foreign, deletedBy, holdSaves, deleteAll, undoDelete, afterDelete, forgetDelete } from './store.js';
import { startIntro } from './intro.js';
import * as upd from './update.js';
import { startErrorLog, environment, jsFeatures, layoutFacts, saveFile } from './debug.js';
import { makeReport, reportFileName } from '../core/debugreport.js';
import { imprintLink } from '../core/imprint.js';
import { buildInfo } from '../build.js';

const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const now = () => performance.now();
// each entry ends with the version and the worker's state: the log outlives an update
const errorLog = startErrorLog(errorStore, { state: () => {
	const sw = upd.swState();
	return [buildInfo().version, sw.supported && !sw.controlled && 'no worker', sw.waiting && 'update waiting'];
} });
/** the game Wortnest is made after, named in "So geht's": a link the player may follow, no request of the page */
const ORIGINAL = 'https://pzlgames.com/games/zanagrams/';
/** where the source is: the version links to its release there, as in xxl-scorer's foot */
const SOURCE = 'https://github.com/alanceil42/wortnest';

// ---------- state ----------
let ST = loadState();
let DAYS = new Map();	// date -> puzzle
let BYID = new Map();	// puzzle id -> puzzle
let TODAY = berlinDate();
/** a special day's name ("Heiligabend"), '' on other days */
const SPECIAL = date => DAYS.get(date)?.special?.name || '';
let G = null;	// the game on the board
let day = null;	// its puzzle
let endG = null;	// what the end screen shows
let view = 'play';	// play | end | over | intro
let rot = 0, VIEW = g.rotation(0).view, CELL = g.rotation(0).cell;
let vis = { nodes: new Set(), edges: new Set(), found: [] };
let chipsMeasured = -1;	// how many chips --chips was measured for
/** the board as the game now has it, and the words found at that moment (for the nest) */
const see = () => { vis = { ...g.visible(G), found: [...G.found] }; };
// T: the finger on the board (core/touch.js); down: when the word's first letter was touched, downAt: the last touch
let T = tc.touch(), pid = null, down = 0, downAt = 0, backs = 0, lastPt = null, flashP = null;
let sayT = null;
let CONFIG = {};
let intro = null;	// the first run while it shows
let updateReady = false, updateRest = 0;	// a new release to offer; not again before this time
let KNS = new Map();	// date -> that day's Kopfnuss (a puzzle)
let KNBYID = new Map();	// Kopfnuss id -> puzzle
let GLOSS = gl.store();	// word explanations, the Kopfnüsse's too: their files come after the first board
let glossFiles = [];

/** a refused save is told once, and again only after a save worked in between */
let refusalTold = false;
function save() {
	const f = foreign();
	if (f) {
		// behind another tab that played on, this page writes nothing: it reads anew when it comes back (sync)
		if (document.hidden) return;
		if (f === 'deleted') { startAnew(); return; }
		ST = rec.joinState(loadState(), ST, G && G.puzzle);
	}
	if (saveState(ST)) { refusalTold = false; return; }
	errorLog.add('storage', 'localStorage refused the save');
	if (refusalTold) return;
	refusalTold = true;
	toast('Nicht gespeichert: Der Browser nimmt nichts mehr an. Einstellungen, Backup, Exportieren sichert deine Lösungen.', { warn: true });
}
/** the running game kept for a reload, and its record for the debug report */
function persist() {
	if (!G || !G.startedAt) return;
	if (G.solved) delete ST.current[G.puzzle];
	else ST.current[G.puzzle] = g.snapshot(G, now());
	save();
}
/** the data was deleted in another tab: this one starts as on a first visit too, and writes nothing */
function startAnew() { holdSaves(); location.reload(); }
/**
 * This tab comes to the front, or another one saved while both show: what was played there is read
 * before anything here writes. An open game goes on unless it was solved or played further there.
 */
function sync() {
	const f = foreign();
	if (f === 'deleted') { startAnew(); return; }
	if (!f) return;
	const hid = ST.settings.hideTime;
	ST = loadState();
	// an Undo offered here would put back the state from before the other tab's play
	if (actionFn) { $('toast').hidden = true; endAction(); }
	showClock();
	const sw = $('sHide');
	if (sw) sw.checked = ST.settings.hideTime;
	if ($('month') && !$('scrim').hidden) drawMonth();
	if (view === 'end' && endG) {
		const s = ST.solves[endG.p.id];
		if (!s) openPuzzle(day);
		else if (hid !== ST.settings.hideTime) showEnd(endG);
		else knCard();
		return;
	}
	const c = G && G.startedAt && !G.solved && ST.current[G.puzzle];
	if (view === 'play' && c && (c.id !== G.id || (Array.isArray(c.events) && c.events.length > G.events.length))) { T = tc.touch(); openPuzzle(day); return; }
	if (view === 'play') reopen();
}
const gameRecord = G => ({ id: G.id, puzzle: G.puzzle, date: G.date, ...(G.kopfnuss ? { kopfnuss: true } : {}), startedAt: G.startedAt, replay: G.replay, solved: G.solved, final: G.final, active: G.active, found: G.found.length, of: Object.keys(G.p.targets).length, bonus: G.bonus, hints: g.hintsUsed(G), events: G.events });

// ---------- puzzles, the site's config ----------
async function loadPuzzles() {
	const idx = await (await fetch('puzzles/index.json', { cache: 'no-cache' })).json();
	// all batches at once (a first visit waits one round trip, not one per batch), kept in the
	// index's order: a later batch wins a day both have
	const batches = await Promise.all((idx.batches || []).map(async b => {
		const r = await fetch(`puzzles/${encodeURIComponent(b.file)}`, { cache: 'no-cache' });
		return r.ok ? r.json() : null;
	}));
	DAYS = dayMap(batches.filter(Boolean));
	BYID = new Map([...DAYS.values()].map(p => [p.id, p]));
	KNS = kn.byDate(DAYS);
	KNBYID = new Map([...KNS.values()].map(p => [p.id, p]));
	glossFiles = (idx.batches || []).map(b => b.gloss).filter(f => typeof f === 'string' && f);
}
/** a day's puzzle solved (first solve kept): its Kopfnuss is open */
const daySolved = date => { const p = DAYS.get(date); return !!(p && ST.solves[p.id]); };
/** what a day's Kopfnuss offers: null while the day is unsolved or has none */
const knOffer = date => { const k = KNS.get(date); return k && daySolved(date) ? { k, state: kn.state(k, ST.solves, ST.current) } : null; };
/**
 * The word explanations, after the first board is drawn: they are big and only a tap needs them.
 * Taken in the index's order once all are here; a file that fails leaves its words "not loaded",
 * the game goes on. An open explanation that waited for them is shown again.
 */
function loadGlosses() {
	const st = gl.store(glossFiles.length);
	GLOSS = st;
	return Promise.all(glossFiles.map(f => fetch(`puzzles/${encodeURIComponent(f)}`, { cache: 'no-cache' })
		.then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
		.catch(err => { errorLog.add('gloss', `${f}: ${err && err.message}`); return undefined; })))
		.then(files => {
			for (const f of files) if (f === undefined) gl.fail(st); else gl.add(st, f);
			refreshGloss();
		});
}
/** the puzzle of an id among the days and their Kopfnüsse, for the ratios (the factor leaves Kopfnüsse out) */
const puzzleOf = id => BYID.get(id) || KNBYID.get(id);
const puzzleNo = date => [...DAYS.keys()].indexOf(date) + 1;
/** config.json, then the site's own local/config.json (the Impressum link): later wins */
async function loadConfig() {
	for (const url of ['config.json', 'local/config.json']) {
		try {
			const r = await fetch(url, { cache: 'no-cache' });
			if (r.ok) CONFIG = { ...CONFIG, ...(await r.json()) };
		} catch { /* no config: the defaults */ }
	}
}

/** "Version 0.2 · 3ca4930 · Quellcode (GPLv3) · Impressum" at the page's foot, short ("0.2 · ...")
 * where that would take two lines (fitFoot); the commit tells two builds of one version apart (a
 * branch tried before its release) */
function verLine(short = false) {
	const b = buildInfo();
	const link = imprintLink(CONFIG);
	const out = (href, text, attrs = '') => `<a${attrs} href="${esc(href)}" target="_blank" rel="noopener nofollow">${esc(text)}</a>`;
	return out(`${SOURCE}/releases/tag/v${b.version}`, short ? b.version : `Version ${b.version}`)
		+ (b.commit ? ` · ${esc(b.commit)}` : '')
		+ ` · ${out(SOURCE, 'Quellcode')} (GPLv3)`
		+ (link ? ` · ${out(link.href, link.label, ' id="imprintFoot"')}` : '');
}
let footShown = false;
/** the foot stays one line: "Version 0.2 · ..." where it fits, "0.2 · ..." where it would take two
 * (a narrow phone, large text); measured as the header's line is (fitDay) */
function fitFoot() {
	if (!footShown) return;
	const el = $('foot');
	el.innerHTML = verLine();
	el.style.whiteSpace = 'nowrap';
	const r = document.createRange();
	r.selectNodeContents(el);
	const long = r.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.01;
	el.style.whiteSpace = '';
	if (long) el.innerHTML = verLine(true);
}

// ---------- larger type ----------
/** the text size against iOS's default (17 pt = 1): the root font follows Dynamic Type (app.css) */
const textScale = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 17) / 17;
/** the tiles: letters grow up to 1.35 times, circles up to 1.15 (else the short lines between them vanish) */
function tileSizes() {
	const s = Math.max(1, textScale());
	return { r: Math.round(34 * Math.min(1.15, s) * 10) / 10, fs: Math.round(34 * Math.min(1.35, s) * 10) / 10 };
}
let drawnScale = 0;

// ---------- drawing the board ----------
const svg = $('board');
let lineEls = {}, tileEls = [], traceG = null;
const XY0 = c => [50 + 100 * (c % 4), 50 + 100 * Math.floor(c / 4)];
const XY = i => XY0(VIEW[i]);

function setAttrs(el, a) { for (const [k, v] of Object.entries(a)) el.setAttribute(k, v); return el; }
function draw() {
	svg.replaceChildren(); lineEls = {}; tileEls = [];
	if (!G) return;
	const { r, fs } = tileSizes();
	drawnScale = textScale();
	const gl = document.createElementNS(NS, 'g'); svg.append(gl);
	G.p.edges.forEach(([a, b], n) => {
		const [x1, y1] = XY(a), [x2, y2] = XY(b);
		const l = setAttrs(document.createElementNS(NS, 'line'), { x1, y1, x2, y2, class: 'ln' });
		// freed, it turns on its way to the nest: an upright line more, every other one the other way
		l.style.setProperty('--turn', `${(x1 === x2 ? 25 : 12) * (n % 2 ? 1 : -1)}deg`);
		gl.append(l); lineEls[g.ek(a, b)] = l;
	});
	traceG = document.createElementNS(NS, 'g'); svg.append(traceG);
	G.p.letters.forEach((ch, i) => {
		const [x, y] = XY(i);
		const t = setAttrs(document.createElementNS(NS, 'g'), { class: 'tile' });
		t.append(setAttrs(document.createElementNS(NS, 'circle'), { cx: x, cy: y, r }));
		t.append(setAttrs(document.createElementNS(NS, 'circle'), { class: 'ring', cx: x, cy: y, r: r + 7 }));
		const tx = setAttrs(document.createElementNS(NS, 'text'), { x, y: y + 1, 'font-size': fs });
		tx.textContent = ch; t.append(tx);
		svg.append(t); tileEls.push(t);
	});
}

function render() {
	if (!G) return;
	for (const [k, l] of Object.entries(lineEls)) l.classList.toggle('gone', !vis.edges.has(k));
	tileEls.forEach((t, i) => { t.classList.toggle('gone', !vis.nodes.has(i)); t.classList.toggle('on', T.path.includes(i)); });
	traceG.replaceChildren();
	const pale = flashP && !T.active ? [] : paleTrace(T);
	tileEls.forEach((t, i) => t.classList.toggle('pale', pale.includes(i) && !T.path.includes(i)));
	const line = (p, cls) => {
		for (let k = 1; k < p.length; k++) {
			const [x1, y1] = XY(p[k - 1]), [x2, y2] = XY(p[k]);
			traceG.append(setAttrs(document.createElementNS(NS, 'line'), { x1, y1, x2, y2, class: cls }));
		}
	};
	line(pale, 'tr pale');
	// while a word flashes, its line stays, in the flash colour
	const tp = T.path.length ? T.path : flashP ? flashP.p : [];
	const cls = T.path.length || !flashP ? 'tr' : `tr ${flashP.cls}`;
	line(tp, cls);
	const ht = g.hintTiles(G);	// the ring only (a number looked out of place); the word bar shows the order
	tileEls.forEach((t, i) => t.classList.toggle('h', ht.includes(i)));
	const left = Object.keys(G.p.targets).length - G.found.length;
	$('left').textContent = left ? `Noch ${left} ${left === 1 ? 'Wort' : 'Wörter'}` : 'Gelöst!';
	playNest.set(nestOf(G), { grow: true });
	$('hintN').textContent = G.hints;
	$('hintN').classList.toggle('zero', !G.hints);
	$('bHint').setAttribute('aria-label', `Tipp, noch ${G.hints}`);
	$('bStop').hidden = !G.replay || G.solved;
	$('chips').replaceChildren(...G.found.map(w => chip(w, '')), ...G.bonus.map(w => chip(w, 'b')));
	// in the column beside the board the chips hang below it (app.css): the foot goes under them,
	// measured only when their number changed (not per move while tracing)
	const nChips = G.found.length + G.bonus.length;
	if (nChips !== chipsMeasured) { chipsMeasured = nChips; measureChips(); }
	// a new board stays covered until tapped: the clock starts when the letters show
	const covered = !G.solved && (!!G.pausedBy || !G.startedAt);
	$('app').classList.toggle('paused', covered);
	$('pausecard').querySelector('b').textContent = G.startedAt ? 'Pause' : 'Start';
	$('pausecard').querySelector('span').textContent = G.startedAt ? 'Tippen zum Weiterspielen' : 'Tippen zum Starten';
	showClock();
}
/** a found word: a tap explains it (in play the sheet, after the solve the card) */
function chip(w, cls) {
	const b = document.createElement('button');
	b.type = 'button'; b.className = `chip ${cls}`; b.dataset.gloss = w; b.textContent = w;
	return b;
}
const chipHtml = (w, cls) => `<button type="button" class="${cls}" data-gloss="${esc(w)}">${esc(w)}</button>`;

function showClock() {
	const c = $('clock'), hide = ST.settings.hideTime;
	c.classList.toggle('notime', hide);
	c.classList.toggle('idle', !hide && (!G || !G.startedAt));
	$('ctime').hidden = hide;
	if (!hide && G) $('ctime').textContent = fmtClock(g.shownMs(G, now()));
	c.disabled = !G || !G.startedAt || G.solved;
	const label = G && G.pausedBy ? 'Weiter' : 'Pause';
	c.setAttribute('aria-label', label); c.title = label;
}
setInterval(() => { if (G && G.startedAt && !G.solved && !ST.settings.hideTime) $('ctime').textContent = fmtClock(g.shownMs(G, now())); }, 250);

// ---------- the nest ----------
// It grows by the words found and the lines they free, as the board shows them (vis, after the
// word's flash: the words of the same moment). A Kopfnuss shows its day's finished nest, and its
// words decorate it; at its solve the egg, which hatches on the end screen.
const playNest = createNest('play');
function nestOf(G) {
	const pr = nest.progress(G.p, vis.found || []);
	const bird = G.solved && !vis.edges.size ? 'home' : 'sit';
	return G.kopfnuss ? { progress: 1, deco: pr, egg: bird === 'home', bird } : { progress: pr, bird };
}
/** the nest stands under the board, "Noch N Wörter" under it: 210 px wide where both stay on the
 * screen, else as wide as the rest of the screen's height lets it (Safari's bars, a small phone,
 * large text), down to 68 px; the board and the text keep their size. On its side a phone or iPad
 * has it in the column, at app.css's width */
const SIDE = matchMedia('(orientation: landscape) and (max-height: 500px) and (min-width: 560px), (orientation: landscape) and (min-width: 900px) and (min-height: 501px)');
function placeNest() {
	const host = $('nestBand'), el = playNest.el;
	if (el.parentNode !== host) host.append(el);
	el.classList.remove('tiny');
	if (SIDE.matches) { el.style.width = ''; return; }
	// the page's own height down to the nest, whatever it is scrolled; under it the gap, the line, 4 px of air
	const top = host.getBoundingClientRect().top - $('app').getBoundingClientRect().top;
	const room = $('room').getBoundingClientRect().height - top - $('left').getBoundingClientRect().height - 8;
	const w = Math.round(Math.max(68, Math.min(210, room * 220 / 77)));
	el.style.width = `${w}px`;
	el.classList.toggle('tiny', w < 150);	// "Piep!" would be too small to read
}
/** a board's nest as kept: a day's from its solve or its unfinished game; its Kopfnuss's on it */
function keptNest(p, o = {}) {
	const k = KNS.get(p.date), ks = k && ST.solves[k.id], kc = k && ST.current[k.id];
	const s = ST.solves[p.id], c = ST.current[p.id];
	const started = c => !!(c && c.startedAt && Array.isArray(c.found));
	const solvedDay = p.kopfnuss || !!s;
	return {
		progress: solvedDay ? 1 : started(c) ? nest.progress(p, c.found) : 0,
		deco: ks || (p.kopfnuss && ST.solves[p.id]) ? 1 : started(kc) && solvedDay ? nest.progress(k, kc.found) : 0,
		egg: !!(ks || (p.kopfnuss && ST.solves[p.id])),
		bird: solvedDay ? 'home' : 'none', crop: true, ...o,
	};
}

// ---------- the word bar ----------
/** for screen readers: what a word or a hint did (the word bar changes too often to be live itself);
 * the same words twice get a space more, so they are read again */
function announce(text) {
	const l = $('live');
	l.textContent = l.textContent === text ? `${text}\u00a0` : text;
}
function say(word, msg, cls, keep) {
	clearTimeout(sayT);
	const w = $('word'), m = $('msg');
	w.textContent = word; w.className = `word${word ? ` ${cls}` : ''}`;
	m.textContent = msg; m.className = `msg ${cls || ''}`;
	if (!keep && cls) sayT = setTimeout(hintBar, 1400);
}
function hintBar() {
	if (!G) return;
	if (G.hintW && !G.found.includes(G.hintW) && !G.solved) {
		const w = G.hintW;
		say(w.slice(0, G.hintK) + '·'.repeat(w.length - G.hintK), `Tipp: ${w.length} Buchstaben`, 'hint', true);
	} else if (T.held && T.held.show && !T.path.length) say(g.word(G, T.held.path), '', 'held', true);	// it can go on: it stays in the bar
	else if (!G.events.some(e => e.ty === 'word')) say('', 'Zieh den Finger über die Buchstaben', '', true);
	else say('', '', '', true);
}

// ---------- views ----------
function showView(v) {
	view = v;
	for (const id of ['play', 'end', 'over', 'intro']) $(id).hidden = id !== v;
	$('gbar').hidden = v !== 'play';
	const inIntro = v === 'intro';
	document.querySelectorAll('.hdr > [data-open]').forEach(b => { b.hidden = inIntro; });
	if (!inIntro) $('bSkip').hidden = true;
	fitDay();	// the buttons beside the line come and go
	if (v !== 'end') endG = null;
	offerUpdate();
}
/** the line under the name: "Mi 16.12.2026", "Kopfnuss · Mi 16.12.2026", "Heiligabend · Do 24.12.2026"
 * on a special day, " · Archiv" after an older day's; short, the date is "16.12." */
const dayLine = (date, kopfnuss, short, plain = false) => `${kopfnuss ? 'Kopfnuss · ' : SPECIAL(date) && !plain ? SPECIAL(date) + ' · ' : ''}${short ? dayMonth(date) : shortDay(date)}${date === TODAY ? '' : ' · Archiv'}`;
/** a day's line, full and short, for setDay; a special day's last without its name ("20.12."), which
 * the empty word slot shows anyway */
const dayLabel = (date, kopfnuss = false) => [dayLine(date, kopfnuss, false), dayLine(date, kopfnuss, true), dayLine(date, kopfnuss, true, true)];
/** the header's line for a board: its day's, a Kopfnuss's with "Kopfnuss · " before it */
const boardLabel = p => dayLabel(p.date, !!p.kopfnuss);
let dayText = ['', ''];
/** the header's line under the name: a text, or [full, short, ...] (dayLabel), the first that fits */
function setDay(label) {
	dayText = Array.isArray(label) ? label : [label];
	fitDay();
}
/** the line stays one line under the name: where the full one would take two, the short one (then
 * the next, the last one in any case) */
function fitDay() {
	const el = $('day');
	const put = text => {
		// a break allowed before the year: under 300 px with large text even "14.12.2026" may be wider
		// than the header's room, and "Mi 14.12." over "2026" reads better than a cut
		const m = /^(.*\d\d\.\d\d\.)(\d{4}.*)$/.exec(text), parts = m ? m.slice(1) : [text];
		el.replaceChildren(...parts.flatMap((t, i) => (i ? [document.createElement('wbr'), t] : [t])));
	};
	const texts = dayText.filter((t, i) => t !== dayText[i - 1]);
	// measured as plain text on one line, to the fraction of a pixel: Chrome breaks at a <wbr> even
	// under nowrap, and a whole-pixel scrollWidth misses a line a third of a pixel too wide
	const fits = text => {
		el.textContent = text;
		el.style.whiteSpace = 'nowrap';
		const r = document.createRange();
		r.selectNodeContents(el);
		const ok = r.getBoundingClientRect().width <= el.getBoundingClientRect().width + 0.01;
		el.style.whiteSpace = '';
		return ok;
	};
	put(texts.slice(0, -1).find(fits) ?? texts.at(-1));
}

// ---------- opening a day ----------
function openDay(date, o) {
	const p = DAYS.get(date);
	if (p) openPuzzle(p, o);
}
/** a day's Kopfnuss, once that day is solved */
function openKopfnuss(date, o) {
	const k = knOffer(date);
	if (k) openPuzzle(k.k, o);
}
/** a board, a day's or a Kopfnuss: its unfinished game, its first solve's end, or a new game */
function openPuzzle(p, { fresh = false } = {}) {
	if (G && G.puzzle !== p.id) leaveGame();
	if (p.date === TODAY) turned = false;
	day = p;
	setDay(boardLabel(p));
	// a special day's name in the empty word slot ("★ Heiligabend ★", app.css), until a word is traced
	{ const sp = !p.kopfnuss && SPECIAL(p.date); $('word').dataset.spec = sp ? `★ ${sp} ★` : ''; document.documentElement.classList.toggle('special', !!sp); }
	const snap = ST.current[p.id];
	const solve = ST.solves[p.id];
	if (!fresh && snap) {
		// an unfinished game that can't go on is dropped: the day's board opens either way
		let back = null;
		try {
			back = g.restore(snap, p);
			// on a new day its hints are back
			if (back && g.newHintDay(back, TODAY, now())) ST.current[p.id] = g.snapshot(back, now());
			if (back) showGame(back);
		} catch (err) { back = null; errorLog.add('restore', err && err.message); }
		if (back) return;
		errorLog.add('restore', `unfinished game of ${p.id} dropped`);
		delete ST.current[p.id];
		save();
	}
	if (!fresh && solve) { G = null; showStored(p, solve); return; }
	const game = g.newGame(p, { id: gameId(), replay: !!solve });
	g.newHintDay(game, TODAY);
	showGame(game);
}
function showGame(game) {
	G = game;
	rot = 0; ({ view: VIEW, cell: CELL } = g.rotation(0));
	see(); T = tc.touch(); flashP = null;
	showView('play'); placeNest(); playNest.set(nestOf(G)); draw(); render(); hintBar();
	if (G.pausedBy) say('', '', '', true);
}
const gameId = () => `${new Date().toISOString().replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 6)}`;

/** today's puzzle; after the last day of the boards a message instead, the archive still open */
function openToday() {
	turned = waits = false;
	if (DAYS.has(TODAY)) { openDay(TODAY); return; }
	if (runOut(DAYS, TODAY).state === 'over') {
		if (G) leaveGame();
		G = null; day = null;
		setDay(dayLabel(TODAY));
		showView('over');
		return;
	}
	const first = [...DAYS.keys()][0];
	showView('play');
	say('', first ? `Das erste Rätsel kommt am ${longDate(first)}.` : 'Keine Rätsel gefunden.', '', true);
}

function leaveGame() {
	if (!G) return;
	if (G.startedAt && !G.solved) {
		g.pause(G, 'leave', now());
		g.leave(G, now());
		ST.current[G.puzzle] = g.snapshot(G, now());
		save();
	}
}

// ---------- the clock, pause ----------
/**
 * A double tap on a button that puts a board up or takes its cover away (Start, Weiter,
 * Wiederholen, Kopfnuss spielen, a day in the Archiv): its second tap lands on what that tap
 * showed, the start card or a letter. A tap within half a second and 40 px of such a tap is
 * ignored there; a touch elsewhere on the board is taken at once.
 */
let shownBy = { t: -Infinity, x: 0, y: 0 };
const showsBoard = e => { shownBy = { t: now(), x: e.clientX, y: e.clientY }; };
const secondTap = e => now() - shownBy.t < 500 && Math.hypot(e.clientX - shownBy.x, e.clientY - shownBy.y) < 40;
function startClock() {
	if (!G || G.startedAt) return;
	g.start(G, now());
	if (!G.replay && !ST.started[G.puzzle]) ST.started[G.puzzle] = G.startedAt;
	persist(); showClock();
}
function pause(why) {
	if (!G) return false;
	T = tc.touch();
	const did = g.pause(G, why, now());
	if (did) { persist(); render(); }
	return did;
}
function resume() {
	if (!G || !G.pausedBy || G.pausedBy === 'solved') return;
	if (g.resume(G, now())) { persist(); render(); hintBar(); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause('hidden'); persist(); hiddenAt = Date.now(); } else sync(); });
addEventListener('pagehide', () => persist());
addEventListener('pageshow', e => { if (e.persisted) sync(); });
addEventListener('storage', e => {
	if (deletedBy(e)) startAnew();
	else if (!document.hidden) sync();
});
$('clock').addEventListener('click', () => { if (!G || !G.startedAt || G.solved) return; if (G.pausedBy) resume(); else pause('clock'); });
$('pausecard').addEventListener('click', e => {
	if (secondTap(e)) return;
	showsBoard(e);
	if (G && !G.startedAt && !G.solved) { startClock(); render(); hintBar(); return; }
	resume();
});

// ---------- tracing and tapping ----------
function pt(e) {
	const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
	const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y];
}
/**
 * The letter under a point. A touch (cell true) takes the letter of the cell it lands in, so a
 * slightly missed letter still counts; a drag goes on to a letter only within 40 of its centre,
 * so a line past a corner doesn't pick up the neighbours.
 */
function tileAt(x, y, cell = false) {
	const c = Math.round((x - 50) / 100), r = Math.round((y - 50) / 100);
	if (c < 0 || c > 3 || r < 0 || r > 3) return -1;
	const [cx, cy] = XY0(r * 4 + c);
	return cell || Math.hypot(x - cx, y - cy) <= 40 ? CELL[r * 4 + c] : -1;
}
function traced() {
	say(g.word(G, T.path), '', 'trace', true);
	const n = goingOn(T);	// the letters before that this touch goes on with, pale
	if (n.length) { const b = document.createElement('span'); b.className = 'pale'; b.textContent = g.word(G, n); $('word').prepend(b); }
}
svg.addEventListener('pointerdown', e => {
	// one finger traces: a thumb resting elsewhere doesn't stop it (core/touch.js other); a right click is ignored
	if (!G || G.solved || G.pausedBy || e.button !== 0 || secondTap(e)) return;
	const [x, y] = pt(e); const i = tileAt(x, y, true);
	if (i < 0 || !vis.nodes.has(i)) return;
	if (!G.startedAt) return;	// covered until the start card is tapped
	if (!tc.other(T)) return;	// a second finger: see core/touch.js
	svg.setPointerCapture(e.pointerId);
	pid = e.pointerId; lastPt = [x, y];
	const t = g.activeMs(G, now());
	if (tc.down(T, vis, i)) { backs = 0; down = t; }
	downAt = t;
	traced(); render();
});
svg.addEventListener('pointermove', e => {
	if (!T.active || e.pointerId !== pid) return;
	const [x, y] = pt(e); const [x0, y0] = lastPt;
	const n = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 8));
	let changed = false;
	for (let k = 1; k <= n; k++) {
		const r = tc.move(T, vis, tileAt(x0 + (x - x0) * k / n, y0 + (y - y0) * k / n));
		if (r.fresh) { backs = 0; down = downAt; }
		if (r.back) backs++;
		changed ||= r.changed;
	}
	lastPt = [x, y];
	if (changed) { traced(); render(); }
});
svg.addEventListener('pointerup', e => { if (e.pointerId === pid) finish(); });
// the system took the gesture (a call, an edge swipe): the touch counts for nothing
svg.addEventListener('pointercancel', e => {
	if (e.pointerId !== pid || !tc.cancel(T)) return;
	if (T.path.length) traced(); else hintBar();
	render();
});

const PRAISE = ['Schönes Wort!', 'Prima!', 'Stark!', 'Weiter so!', 'Sehr gut!'];
function finish() {
	const ways = tc.ways(T);
	const { send, tap, act } = tc.up(T);
	if (act === 'back') backs++;
	if (!send) {
		if (act === 'send') { render(); hintBar(); }	// one letter tapped twice: nothing to check
		else if (act) { traced(); render(); }
		return;
	}
	const way = g.choose(G, ways), p = way.path;
	const r = g.submit(G, p, now(), { down, backs, tap, on: way.on });
	if (!tap) tc.hold(T, way, r.res === 'invalid' || r.res === 'short');	// a lifted finger can go on with it
	// a lifted finger may be in the middle of a word: no red then, the trace turns pale (render)
	if (T.held && T.held.show) say(r.w, r.res === 'short' ? 'Mindestens 4 Buchstaben' : 'Nicht in der Wortliste', 'held');
	else if (r.res === 'short') { say(r.w, 'Mindestens 4 Buchstaben', 'bad'); flash(p, 'no'); }
	else if (r.res === 'dup') say(r.w, 'Schon gefunden', 'dup');
	else if (r.res === 'target') {
		say(r.w, G.found.length === 1 ? 'Guter Anfang!' : r.left === 0 ? 'Gelöst!' : r.w.length >= 8 ? 'Großartig!' : PRAISE[Math.floor(Math.random() * PRAISE.length)], 'good');
		const me = G;	// within the flash another board may come, or none (Beenden)
		flash(p, 'ok', () => { if (G === me) { see(); render(); } });
	} else if (r.res === 'bonus') {
		say(r.w, 'Extrawort (−10 s)', 'bonus'); flash(p, 'bo');
		if (!ST.settings.hideTime) {
			const f = document.createElement('span'); f.className = 'flash'; f.textContent = '−10 s';
			$('clock').append(f); setTimeout(() => f.remove(), 1400);
		}
	} else { say(r.w, 'Nicht in der Wortliste', 'bad'); flash(p, 'no'); }
	persist();
	render();
	const m = $('msg').textContent;
	announce(`${r.w}: ${m}${r.res === 'target' ? `${/[.!?]$/.test(m) ? '' : '.'} ${$('left').textContent}` : ''}`);
	if (r.solved) solved();
}
function flash(p, cls, then) {
	p.forEach(i => tileEls[i].classList.add(cls));
	const me = flashP = { p, cls }; render();
	setTimeout(() => {
		p.forEach(i => tileEls[i] && tileEls[i].classList.remove(cls));
		if (flashP === me) flashP = null;
		if (then) then(); else render();
	}, 450);
}

// ---------- hint, rotate ----------
/** when the last hint was given: a second tap within a second is a double tap, not a second hint */
let hintAt = -Infinity;
// a replay ends without finishing it: back to the first solve's end screen (an old board looked at,
// its stats seen); the toast's Rückgängig puts the replay back where it was
$('bStop').addEventListener('click', () => {
	if (!G || !G.replay || G.solved) return;
	const p = day, solve = ST.solves[p.id];
	let snap = null;
	if (G.startedAt) { g.pause(G, 'leave', now()); g.leave(G, now()); snap = g.snapshot(G, now()); }
	delete ST.current[p.id];
	save();
	G = null;
	if (solve) showStored(p, solve); else openPuzzle(p);
	toast('Wiederholung beendet.', { action: { label: 'Rückgängig', run: () => {
		if (snap) { ST.current[p.id] = snap; save(); }
		openPuzzle(p, { fresh: !snap });
	} } });
});
$('bHint').addEventListener('click', () => {
	if (!G || G.solved || G.pausedBy || !G.startedAt) return;
	if (now() - hintAt < 1000) return;
	if (!G.hints) { say('', 'Keine Tipps mehr', 'bad'); announce('Keine Tipps mehr'); return; }
	hintAt = now();
	g.hint(G, now());
	persist(); render(); hintBar();
	announce(`${$('msg').textContent}: ${$('word').textContent.replace(/·/g, '').split('').join(' ')}`);
});
$('bRotate').addEventListener('click', () => {
	if (!G || G.solved || T.active || G.pausedBy || !G.startedAt) return;
	rot = (rot + 1) % 4; ({ view: VIEW, cell: CELL } = g.rotation(rot));
	draw(); render();
	svg.classList.remove('turn'); void svg.getBoundingClientRect(); svg.classList.add('turn');
	g.rotated(G, rot, now()); persist();
});

// ---------- solved: the end screen (0.2: variant A with Details) ----------
function solved() {
	const done = G;
	const pre = rec.factorNow(ST, puzzleOf), first = !done.replay && !ST.solves[done.puzzle];
	if (first) {
		const at = new Date();
		const { ratio, ratioActive } = ratios(done.p, done.final, done.active);
		// a Kopfnuss never counts for the streak (no onTime), and the factor leaves it out. A day's
		// game counts for the streak when it was started on its day: one begun at 23:55 and solved
		// after midnight, or finished later from the Archiv, still does
		const kept = rec.addSolve(ST, {
			puzzle: done.puzzle, date: done.date, at: at.toISOString(), ms: done.final, active: done.active,
			hints: g.hintsUsed(done), tries: done.tries, found: done.found, foundAt: done.foundAt, activeAt: g.activeAt(done.events), bonus: done.bonus,
			ratio, ratioActive, formula: FORMULA, factorBefore: pre,
			...(done.kopfnuss ? { kopfnuss: true } : { onTime: done.date === berlinDate(new Date(done.startedAt)) }),
		});
		// a first solve the records turn away: the day opens again after a reload, so the debug report says why
		if (!kept) errorLog.add('solve', `first solve of ${done.puzzle} not kept (ms ${done.final}, active ${done.active})`);
	}
	delete ST.current[done.puzzle];
	rec.keepGame(ST, gameRecord(done));
	save();
	// the bird flies home into the finished nest; at a Kopfnuss's first solve its egg then hatches
	setTimeout(() => { if (G === done) showEnd({ ...solveView(done), factorBefore: pre, arrive: true, hatch: first && !!done.kopfnuss }); }, 900);
}
const solveView = G => ({ p: G.p, date: G.date, found: G.found, foundAt: G.foundAt, activeAt: g.activeAt(G.events), bonus: G.bonus, hints: g.hintsUsed(G), tries: G.tries, final: G.final, active: G.active, replay: G.replay });
/** a kept first solve as the end screen shows it */
function storedView(p, s) {
	// the factor from the solves before this one, by today's formula (the kept factorBefore may be an older formula's);
	// a solve from before 2.8 has no activeAt: its game's event log has it while the game is kept
	const game = ST.games.find(x => x.puzzle === s.puzzle && x.solved && !x.replay);
	const activeAt = s.activeAt || (game ? g.activeAt(game.events) : null);
	return { p, date: p.date, found: s.found, foundAt: s.foundAt, activeAt, bonus: s.bonus || [], hints: s.hints || 0, tries: s.tries || 0, final: s.ms, active: s.active ?? s.ms, stored: true, at: s.at, factorBefore: rec.factorNow(ST, puzzleOf, s.at) };
}
const showStored = (p, s) => showEnd(storedView(p, s));
/** when a word was found, in active time (the comparison's); the clock's where none is known */
const activeOf = (e, w) => (e.activeAt && e.activeAt[w] != null ? e.activeAt[w] : e.foundAt[w] ?? 0);

let endView = 'table';
const endNest = createNest('end');
const plural = (n, one, many) => (n === 1 ? one : many);
function showEnd(e) {
	showView('end');
	endG = e;
	document.querySelector('.gcard')?.remove();	// the last end screen's word explained
	setDay(boardLabel(e.p));
	const hide = ST.settings.hideTime;
	const on = e.stored && e.at ? (() => { const d = berlinDate(new Date(e.at)); return `am ${longDate(d)}`; })() : '';
	if (hide) {
		$('eTitle').textContent = e.replay ? 'Wiederholung' : on ? `Gelöst ${on}` : '';
		$('eTime').textContent = 'Gelöst!';
	} else {
		$('eTitle').textContent = e.replay ? 'Wiederholung · gelöst in' : `Gelöst${on ? ` ${on}` : ''} in`;
		$('eTime').textContent = fmt(e.final);
	}
	const s = rec.stats(ST), days = streak(s.onTime, TODAY);
	const third = e.p.kopfnuss ? [s.kopfnuss, plural(s.kopfnuss, 'Kopfnuss', 'Kopfnüsse')] : [days, plural(days, 'Tag Serie', 'Tage Serie')];
	$('eTiles').innerHTML = [[e.found.length, plural(e.found.length, 'Wort', 'Wörter')], [e.hints, plural(e.hints, 'Tipp', 'Tipps')], third].map(tileHtml).join('');
	if (!$('eNest').firstChild) $('eNest').append(endNest.el);
	endNest.set(keptNest(e.p, { progress: 1, bird: 'home' }), { hatch: !!e.hatch, arrive: !!e.arrive });
	e.hatch = e.arrive = false;	// once: the end screen drawn again (a setting changed) shows them at rest
	const rare = e.p.kopfnuss ? e.p.rare : '';
	$('eFound').innerHTML = e.found.map(w => chipHtml(w, w === rare ? 'chip rare' : 'chip')).join('') + e.bonus.map(w => chipHtml(w, 'chip b')).join('');
	rareCard(rare);
	if (rare) { const c = $('eFound').querySelector('.chip.rare'); if (c) c.classList.add('sel'); }
	$('bShare').hidden = !!e.replay;	// a replay's time doesn't count: the line is the first solve's
	knCard();
	const ro = runOut(DAYS, TODAY);
	$('eSoon').hidden = ro.state !== 'soon';
	$('eSoon').textContent = ro.state === 'soon' ? soonText(ro) : '';
	details();
	scrollTo(0, 0);
}
/**
 * Under Archiv | Teilen: on a day's end screen the card of that day's Kopfnuss (the day solved);
 * on a Kopfnuss's, the way back to its day.
 */
function knCard() {
	const e = endG, c = $('eKn');
	$('eBack').hidden = !(e && e.p.kopfnuss);
	if (e && e.p.kopfnuss) $('bDay').dataset.date = e.date;
	const o = e && !e.p.kopfnuss ? knOffer(e.date) : null;
	c.hidden = !o;
	if (!o) return;
	$('eKnDay').textContent = `vom ${longDate(e.date)}`;
	const s = o.state === 'solved' ? ST.solves[o.k.id] : null;
	$('eKnText').textContent = s ? (ST.settings.hideTime ? 'Gelöst.' : `Gelöst in ${fmt(s.ms)}.`) : 'Bonusrätsel: schwereres Rätsel mit einem seltenen Wort.';
	$('bKn').textContent = s ? 'Ansehen' : o.state === 'resume' ? 'Weiterspielen' : 'Kopfnuss spielen';
	$('bKn').dataset.date = e.date;
}
/** a Kopfnuss's rare word: its meaning under the chips, open */
function rareCard(w) {
	const c = $('eRare');
	c.hidden = !w;
	if (!w) { c.replaceChildren(); return; }
	const r = glossOf(w);
	// the word as the dictionary writes it; a Wikipedia lead of another article's: the word itself
	const e0 = r.state === 'ok' ? r.entries[0] : null;
	const head = e0 && !(e0.src === 'Wikipedia' && gl.key(e0.lemma) !== gl.key(w)) ? e0.lemma : w;
	c.innerHTML = `<h3>Seltenes Wort</h3><div class="rw">${esc(head)}</div>${glossHtml(w)}`;
}
const soonText = ro => `Neue Rätsel kommen bald. Die jetzigen reichen bis zum ${longDate(ro.last)}.`;
/** ms a solve was faster than expected (below 0: slower), by active time: a bonus word's 10 s off
 * the clock is no faster search. Under a second either way counts as on time */
const aheadBy = e => expected(e.p, (e.factorBefore || { f: 1 }).f).total - (e.active ?? e.final);
/** behind "Details", remembered open or shut: expected times, the table or timeline, Extrawörter, the counts */
function details() {
	const e = endG; if (!e) return;
	const open = ST.settings.details, hide = ST.settings.hideTime;
	$('bDetails').setAttribute('aria-expanded', String(open));
	$('bDetails').classList.toggle('open', open);
	$('eDet').hidden = !open;
	if (!open) return;
	const fb = e.factorBefore || { f: 1, n: 0 };
	const ex = expected(e.p, fb.f);
	// where bonus words made the clock differ from the active time, the time compared stands first
	const active = e.active ?? e.final;
	const diff = -aheadBy(e);
	$('eCmp').innerHTML = hide ? '' : `${active !== e.final ? `Spielzeit ${fmt(active)} · ` : ''}erwartet ${fmt(ex.total)}${fb.n ? ` <small>(Formel × ${fb.f.toFixed(2).replace('.', ',')}, aus ${fb.n} ${fb.n === 1 ? 'Spiel' : 'Spielen'})</small>` : ''} · `
		+ (Math.abs(diff) < 1000 ? 'genau im Plan' : diff < 0 ? `<b class="f">${fmt(-diff)} schneller</b>` : `<b class="l">${fmt(diff)} langsamer</b>`);
	$('eCmp').hidden = hide;
	$('eWordsH').textContent = hide ? 'Deine Wörter' : 'Deine Wörter und Zeiten';
	$('eView').hidden = hide;
	endWords();
	const unfound = e.p.bonus.filter(w => !e.bonus.includes(w));
	$('eBonus').innerHTML = `<h3>Extrawörter</h3>` + ((e.bonus.length || unfound.length)
		? `<div class="wl">${e.bonus.map(w => chipHtml(w, 'xw b')).join('')}${unfound.map(w => chipHtml(w, 'xw')).join('')}</div><p class="note">Orange: von dir gefunden. Grau: hätte es noch gegeben.</p>`
		: '<p class="note">Dieses Brett hat keine Extrawörter.</p>');
	const s = rec.stats(ST);
	$('eStats').innerHTML = [[s.played, 'Gespielt'], [s.solved, 'Gelöst'], [e.tries, 'Fehlversuche']].map(tileHtml).join('');
	$('eNote').textContent = e.stored ? 'Deine erste Lösung dieses Rätsels. „Wiederholen“ spielt es noch einmal.' : e.replay ? 'Wiederholung: zählt nicht für Statistik und Faktor.' : '';
}
$('bDetails').addEventListener('click', () => { ST.settings.details = !ST.settings.details; save(); details(); });
const tileHtml = ([v, k]) => `<div class="st"><div class="v">${esc(v)}</div><div class="k">${esc(k)}</div></div>`;

function endWords() {
	const e = endG; if (!e) return;
	const hide = ST.settings.hideTime;
	const ex = expected(e.p, (e.factorBefore || { f: 1 }).f);
	const ws = e.found.slice().sort((a, b) => activeOf(e, a) - activeOf(e, b));
	document.querySelectorAll('#eView button').forEach(b => { b.classList.toggle('sel', b.dataset.v === endView); b.setAttribute('aria-pressed', String(b.dataset.v === endView)); });
	const box = $('eWords');
	if (hide || endView === 'table') {
		const head = hide ? '<tr><th>#</th><th>Wort</th></tr>' : '<tr><th>#</th><th>Wort</th><th>erwartet</th><th>du</th><th>±</th></tr>';
		box.innerHTML = `<table>${head}${ws.map((w, k) => {
			const d = activeOf(e, w) - ex.at[w];
			const times = hide ? '' : `<td>${fmt(ex.at[w])}</td><td>${fmt(activeOf(e, w))}</td><td class="${d <= 0 ? 'fast' : 'slow'}">${d <= 0 ? '−' : '+'}${fmt(Math.abs(d))}</td>`;
			return `<tr><td class="n">${k + 1}</td><td class="w">${esc(w)}</td>${times}</tr>`;
		}).join('')}</table>`;
		return;
	}
	// the timeline: positions set through the style object (the policy allows no style attributes)
	const max = Math.max(e.active ?? e.final, ex.total, 1);
	const pc = ms => `${(100 * ms / max).toFixed(1)}%`;
	const div = (cls, txt) => { const d = document.createElement('div'); if (cls) d.className = cls; if (txt != null) d.textContent = txt; return d; };
	const legend = div('legend'); legend.innerHTML = '<span><i></i>du</span><span><i class="e"></i>erwartet</span>';
	const tl = div('tl');
	for (const w of ws) {
		const a = activeOf(e, w), b = ex.at[w];
		const row = div('tlrow');
		const track = div('track');
		const bar = div('bar'); bar.style.left = pc(Math.min(a, b)); bar.style.width = pc(Math.abs(a - b));
		const em = div('e'); em.style.left = pc(b);
		const y = div(`y${a > b ? ' slow' : ''}`); y.style.left = pc(a);
		track.append(bar, em, y);
		row.append(div('w', w), track);
		tl.append(row);
	}
	const axis = div('axis'); axis.append(div(), div());
	axis.lastChild.append(...[0, max / 2, max].map(t => { const s = document.createElement('span'); s.textContent = fmt(t); return s; }));
	box.replaceChildren(legend, tl, axis);
}
$('eView').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; endView = b.dataset.v; endWords(); });
$('bAgain').addEventListener('click', e => { if (endG) { showsBoard(e); openPuzzle(endG.p, { fresh: true }); } });
$('bKn').addEventListener('click', e => { const d = $('bKn').dataset.date; if (d) { showsBoard(e); openKopfnuss(d); } });
$('bDay').addEventListener('click', e => { const d = $('bDay').dataset.date; if (d) { showsBoard(e); openDay(d); } });
/**
 * Teilen: the day, for its puzzle and (once solved) its Kopfnuss the badges, the time and the hints, no
 * word; the same text from either end screen. On a phone the share sheet (as Backup's file: the chat
 * apps and Kopieren); elsewhere, or where the sheet fails, onto the clipboard.
 */
$('bShare').addEventListener('click', () => busy($('bShare'), share));
async function share() {
	const e = endG; if (!e || e.replay) return;
	// the solve on the screen as it stands there, the day's other one as kept
	const result = p => {
		const s = p && ST.solves[p.id];
		const v = p && p.id === e.p.id ? e : s ? storedView(p, s) : null;
		return v && { ms: v.final, hints: v.hints, faster: aheadBy(v) >= 1000 };
	};
	const text = shareText({ special: SPECIAL(e.date), date: e.date, day: result(DAYS.get(e.date)), kopfnuss: result(KNS.get(e.date)), hideTime: ST.settings.hideTime, url: shareUrl(document.querySelector('link[rel="canonical"]')?.href, location.href) });
	if (matchMedia('(pointer: coarse)').matches && typeof navigator.share === 'function') {
		try { await navigator.share({ text }); return; } catch (err) {
			if (err && err.name === 'AbortError') return;	// closed by the player
			errorLog.add('share', String(err && err.message || err));
		}
	}
	if (await copyText(text)) toast('Kopiert.');
	else toast('Kopieren geht in diesem Browser nicht.', { warn: true });
}
/** a button that starts something slow is disabled until it is done: a second tap does nothing, and
 * the tap shows */
async function busy(b, run) {
	if (b.disabled) return;
	b.disabled = true;
	running++;
	try { await run(); } finally { b.disabled = false; running--; }
}
let running = 0;	// how many of them are at it (a share sheet stays open until the player shuts it)
/** onto the clipboard; older browsers: a hidden textarea and execCommand (as xxl-scorer and catch-triage) */
async function copyText(text) {
	try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
	const ta = document.createElement('textarea');
	ta.value = text; ta.setAttribute('readonly', '');
	// properties, not a style attribute: the Content-Security-Policy blocks those
	ta.style.position = 'fixed'; ta.style.opacity = '0';
	document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
	let ok = false;
	try { ok = document.execCommand('copy'); } catch { /* nothing left to try */ }
	ta.remove();
	return ok;
}

// ---------- the first run ----------
/**
 * The welcome (Home Screen step in Safari on iPhone and iPad), the example puzzle, the tips.
 * @param {(() => void) | null} back where "So geht's" came from; null on the first run
 */
function showIntro(back = null) {
	const env = { ua: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints || 0, standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches };
	const home = !back && homeScreenStep(env);
	showView('intro');
	const finish = () => {
		intro = null;
		$('intro').replaceChildren();
		if (!ST.intro) { ST.intro = new Date().toISOString(); save(); }
		if (back) back(); else openToday();
	};
	$('bSkip').onclick = finish;
	intro = startIntro({
		root: $('intro'), home, ipad: isIPad(env),
		header: (text, skip) => { setDay(text); $('bSkip').hidden = !skip; },
		done: finish,
		sizes: tileSizes,
	});
}

// ---------- sheets: archive, help, settings ----------
let sheetPaused = false;
/** what had the focus before the sheet: it gets it back when the sheet shuts */
let opener = null;
function openSheet(kind, word = '') {
	sheetPaused = pause('menu');
	opener = document.activeElement;
	glossSheet = kind === 'gloss' ? word : '';
	let h = '';
	const close = '<button class="ib" type="button" data-close aria-label="Schließen"><svg class="i" aria-hidden="true"><use href="#i-x"/></svg></button>';
	const ro = runOut(DAYS, TODAY);
	if (kind === 'gloss') {
		h = `<div class="top"><h2 id="sheetTitle">${esc(word)}</h2>${close}</div>${glossHtml(word)}`;
	} else if (kind === 'settings') {
		const last = ST.lastExport ? new Date(ST.lastExport) : null;
		const lastTxt = last ? `Zuletzt gesichert: ${localDate(last)}, ${last.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}.` : 'Noch nicht gesichert.';
		h = `<div class="top"><h2 id="sheetTitle">Einstellungen</h2>${close}</div>
		<div class="group"><h3>Spiel</h3>
			<label class="sw" for="sHide">Zeit ausblenden<input type="checkbox" id="sHide" ${ST.settings.hideTime ? 'checked' : ''}></label>
			<p class="note">Keine laufende Uhr beim Spielen, am Ende keine Zeiten. Gemessen wird trotzdem, damit „erwartet“ weiter lernt.</p>
		</div>
		<div class="group"><h3>Backup</h3>
			<div class="two"><button class="btn" type="button" data-act="export"><svg class="i" aria-hidden="true"><use href="#i-down"/></svg>Exportieren</button><button class="btn" type="button" data-act="import"><svg class="i" aria-hidden="true"><use href="#i-up"/></svg>Importieren</button></div>
			<p class="note" id="sLast">${esc(lastTxt)} Sichert deine Lösungen als Datei, zum Aufheben oder für ein anderes Gerät.</p>
			<label class="f" for="sFile">Dateiname<input type="text" id="sFile" placeholder="${rec.DEFAULT_FILE_NAME}" value="${esc(ST.settings.fileName)}" autocomplete="off" spellcheck="false" maxlength="100"></label>
			<p class="note">{date} wird zum Datum. Ohne {date} jedes Mal derselbe Name, die alte Datei wird ersetzt. Nächste Datei: <b id="sFileOut"></b></p>
		</div>
		<div class="group"><h3>Fehler melden</h3>
			<button class="btn" type="button" data-act="debug"><svg class="i" aria-hidden="true"><use href="#i-file"/></svg>Debug-Bericht sichern</button>
			<p class="note">Eine Datei mit deinen Spielen (Wörter, Zeiten, Tipps), Einstellungen, Gerät und den letzten Fehlern. Kein Name, keine Bilder.</p>
		</div>
		<div class="group"><h3>Version</h3>
			<p class="text" id="sVer">Version ${esc(buildInfo().version)} · ${esc(buildInfo().commit || 'dev')}</p>
			<button class="btn" type="button" data-act="update">Neue Version laden</button>
			<p class="note" id="sUpd" aria-live="polite">${UPD_TEXT.idle}</p>
		</div>
		<div class="group"><h3>Neu anfangen</h3>
			<button class="btn bad" type="button" data-act="delete-all">Alle Daten löschen</button>
			<p class="note">Löscht deine Lösungen und Einstellungen auf diesem Gerät; Wortnest startet wie beim ersten Mal. Gleich danach geht es noch rückgängig, sonst nur mit einem Backup.</p>
		</div>`;
	} else if (kind === 'archive') {
		const days = reached(DAYS, TODAY), months = monthsOf(days);
		if (!months.includes(archMonth)) archMonth = (day && months.includes(day.date.slice(0, 7))) ? day.date.slice(0, 7) : months[months.length - 1] || TODAY.slice(0, 7);
		h = `<div class="top"><h2 id="sheetTitle">Archiv</h2>${close}</div>
		${ro.state === 'soon' ? `<p class="note">${esc(soonText(ro))}</p>` : ro.state === 'over' ? '<p class="note">Alle Rätsel gespielt. Neue kommen mit der nächsten Version.</p>' : ''}
		<div class="month" id="month">${monthHtml(months)}</div>
		<div class="sr" id="monthLive" aria-live="polite"></div>`;
	} else {
		h = `<div class="top"><h2 id="sheetTitle">So geht's</h2>${close}</div>
		<div class="group"><p class="text">Zieh den Finger über verbundene Buchstaben, mindestens 4. Oder tippe sie nacheinander an und den letzten noch einmal zum Abschicken. Jedes gefundene Wort macht Buchstaben und Linien frei, die kein anderes Wort mehr braucht. Tippe auf ein gefundenes Wort, um zu lesen, was es bedeutet.</p>
			<button class="btn" type="button" data-act="example">Probierrätsel noch einmal</button></div>
		<div class="group"><p class="text">Ein echtes Wort, das nicht gesucht ist, zählt als Extrawort und nimmt 10 Sekunden von der Uhr. Jeden Tag ein Rätsel; verpasste Tage im Archiv (Kalender). Auf die Uhr tippen hält sie an. Du hast 3 Tipps pro Rätsel; an jedem neuen Tag sind es wieder 3.</p></div>
		<div class="group"><p class="text">Nach jedem gelösten Tagesrätsel wartet eine Kopfnuss: ein schwereres Rätsel mit einem seltenen Wort, für alle dieselbe, auch im Archiv. Sie zählt für „Gelöst“, nicht für die Serie und nicht für die erwartete Zeit.</p></div>
		<div class="group"><p class="text">Gespeichert wird nur auf diesem Gerät. Einstellungen, Backup sichert deine Lösungen als Datei.</p></div>
		<div class="group"><p class="text">Wortnest ist eine deutsche Version von <a href="${ORIGINAL}" target="_blank" rel="noopener noreferrer nofollow">Zanagrams</a>, einem englischen Worträtsel von PZL games. Danke für die Idee! Wortnest ist ein Hobbyprojekt und nicht mit PZL games verbunden.</p></div>`;
	}
	$('sheet').innerHTML = h;
	$('scrim').hidden = false;
	// a dialog: the page behind it out of reach (VoiceOver, the keyboard), the focus on its heading
	$('app').inert = true;
	const t = $('sheetTitle'); t.tabIndex = -1; t.focus({ preventScroll: true });
	if (kind === 'settings') wireSettings();
	if (kind === 'archive') monthNests();
}
// the Archiv: a month of nests; a solved day's sits on a tile with the bird in it, its solved
// Kopfnuss's decorated, the chick hatched in it; a tap opens the day (its end screen has the Kopfnuss card)
let archMonth = '';
function monthHtml(months) {
	const i = months.indexOf(archMonth), { title, cells } = monthGrid(archMonth);
	// an arrow says where it goes ("Voriger Monat, November 2026"); the tooltip stays short
	const nav = (to, label, icon) => `<button class="ib ${icon.slice(2)}" type="button" data-month="${to || ''}" aria-label="${to ? `${label}, ${monthGrid(to).title}` : label}" title="${label}"${to ? '' : ' disabled'}><svg class="i" aria-hidden="true"><use href="#${icon}"/></svg></button>`;
	let solvedN = 0, startedN = 0, knN = 0;
	const cell = d => {
		if (!d) return '<div class="cd"></div>';
		const p = DAYS.get(d), n = +d.slice(8, 10);
		if (!p || d > TODAY) return `<div class="cd off" aria-hidden="true">${n}</div>`;
		const s = ST.solves[p.id], c = ST.current[p.id], k = KNS.get(d), ks = k && ST.solves[k.id];
		const st = s ? 'gelöst' : c && c.startedAt ? 'angefangen' : 'offen';
		if (s) solvedN++; else if (c && c.startedAt) startedN++;
		if (ks) knN++;
		const cur = day && (day.id === p.id || (k && day.id === k.id)) ? ' cur' : '';
		// what the list said: the time (unless hidden), a Kopfnuss begun
		const solved = x => (ST.settings.hideTime ? 'gelöst' : `gelöst in ${fmt(x.ms)}`);
		const kc = k && !ks && ST.current[k.id];
		const label = `${spokenDay(d)}${SPECIAL(d) ? `, ${SPECIAL(d)}` : ''}: ${s ? solved(s) : st}${ks ? `, Kopfnuss ${solved(ks)}` : kc && kc.startedAt ? ', Kopfnuss angefangen' : ''}`;
		return `<button class="cd${SPECIAL(d) ? ' spec' : ''}${s ? ' ok' : ''}${st === 'offen' ? ' open' : ''}${cur}" type="button" data-day="${d}" aria-label="${esc(label)}"${cur ? ' aria-current="date"' : ''}><span class="cn"></span>${n}</button>`;
	};
	const grid = cells.map(cell).join('');
	const sum = [solvedN && `${solvedN} ${plural(solvedN, 'Tag', 'Tage')} gelöst`, startedN && `${startedN} angefangen`, knN && `${knN} ${plural(knN, 'Kopfnuss', 'Kopfnüsse')}`].filter(Boolean).join(', ');
	return `<div class="mnav">${nav(months[i - 1], 'Voriger Monat', 'i-prev')}<h3 id="monthTitle">${title}</h3>${nav(months[i + 1], 'Nächster Monat', 'i-next')}</div>
		<div class="cal">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(w => `<div class="wd" aria-hidden="true">${w}</div>`).join('')}${grid}</div>
		<p class="note">${sum || 'In diesem Monat noch nichts gespielt.'}</p>`;
}
/** the nests into the month's days (SVG built in place, not as text) */
function monthNests() {
	for (const b of document.querySelectorAll('#month .cd[data-day]')) {
		const n = createNest('day');
		n.set(keptNest(DAYS.get(b.dataset.day), { small: true }));
		b.querySelector('.cn').replaceWith(n.el);
	}
}
function drawMonth() {
	$('month').innerHTML = monthHtml(monthsOf(reached(DAYS, TODAY)));
	monthNests();
}
function showMonth(to, dir) {
	archMonth = to;
	drawMonth();
	// VoiceOver: the new month and what was played in it (#live is behind the sheet, inert)
	$('monthLive').textContent = `${$('monthTitle').textContent}. ${$('month').querySelector('.note').textContent}`;
	// the focus stays on the arrow, or goes to the other one at the end of the months
	const same = $('month').querySelector(`.mnav .${dir}`), other = $('month').querySelector(`.mnav .${dir === 'next' ? 'prev' : 'next'}`);
	(same.disabled ? other : same).focus({ preventScroll: true });
}
function hideSheet() {
	$('scrim').hidden = true;
	$('app').inert = false;
}
function closeSheet() {
	hideSheet();
	if (opener && opener.isConnected && opener !== document.body && !opener.closest('[hidden]')) opener.focus({ preventScroll: true });
	opener = null;
	glossSheet = '';
	if (sheetPaused && G && G.pausedBy === 'menu') resume();
	sheetPaused = false;
}
function wireSettings() {
	const out = () => { $('sFileOut').textContent = backupFileName(ST.settings.fileName); };
	out();
	$('sHide').addEventListener('change', e => {
		ST.settings.hideTime = e.target.checked; save(); showClock();
		if (endG) showEnd(endG);
	});
	$('sFile').addEventListener('input', e => { ST.settings.fileName = e.target.value; save(); out(); });
}
/** the player shut the sheet (its X or a tap beside it): a new release that came meanwhile is offered now */
function shutSheet() {
	closeSheet();
	offerUpdate();
}
$('scrim').addEventListener('click', e => { if (e.target === $('scrim')) shutSheet(); });

// ---------- Backup (in Settings since 0.2, without a dot) ----------
async function doExport() {
	const name = backupFileName(ST.settings.fileName);
	const file = new File([JSON.stringify(rec.backupJson(ST), null, '\t')], name, { type: 'application/json' });
	const ok = await saveFile(file);
	if (!ok) return;
	rec.markExported(ST); save();
	if ($('sLast')) { const d = new Date(ST.lastExport); $('sLast').textContent = `Zuletzt gesichert: ${localDate(d)}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}. Sichert deine Lösungen als Datei, zum Aufheben oder für ein anderes Gerät.`; }
	toast(`Gesichert: ${name}`);
}
$('fImport').addEventListener('change', async e => {
	const f = e.target.files && e.target.files[0];
	e.target.value = '';
	if (!f) return;
	if (f.size > rec.BACKUP_MAX_BYTES) { toast(rec.BACKUP_TOO_BIG, { warn: true }); return; }
	let text;
	try { text = await f.text(); } catch (err) { toast('Datei nicht lesbar.', { warn: true }); return; }
	const b = rec.readBackup(text);
	if (!b.ok) { toast(b.error, { warn: true }); return; }
	importBackup(b);
});
/** an import acts at once; Undo in the toast takes it back (no dialog) */
function importBackup(b) {
	persist();	// the open game kept as it stands, so the toast's Undo brings it back as it was
	const before = JSON.stringify(ST);
	const r = rec.mergeBackup(ST, b);
	if (!r) { toast(rec.MERGE_TOO_BIG, { warn: true }); return; }
	if (!ST.intro) ST.intro = new Date().toISOString();
	if (!saveState(ST)) {
		// the browser's storage is full (or refuses): nothing of the file stays, so no later save fails unseen
		errorLog.add('storage', 'import refused by localStorage, undone');
		ST = rec.cleanState(JSON.parse(before));
		save();
		toast('Zu groß für den Speicher dieses Browsers, nicht importiert.', { warn: true });
		return;
	}
	closeSheet();
	reopen();
	toast(`Importiert: ${r.added} neu${r.replaced ? `, ${r.replaced} ersetzt` : ''}${r.kept ? `, ${r.kept} schon da` : ''}.`, {
		action: { label: 'Rückgängig', run: () => { ST = rec.cleanState(JSON.parse(before)); save(); reopen(); toast('Import zurückgenommen.'); } },
	});
}
function reopen() {
	showClock();
	// a game in progress stays as it is; a fresh board or an end screen shows the day anew
	if (day && (!G || !G.startedAt || G.solved || endG)) { openPuzzle(day); return; }
	// a game in progress whose board the file has solved: that solve's end screen, as on the device
	// that solved it (the game is dropped; the toast's Undo brings it back as it was)
	if (G && !G.solved && !G.replay && ST.solves[G.puzzle]) {
		delete ST.current[G.puzzle]; save();
		G = null; showStored(day, ST.solves[day.id]); return;
	}
	// a replay goes on as a first game again when Undo takes the file's solve back
	if (G && !G.solved && G.replay && !ST.solves[G.puzzle]) { G.replay = false; persist(); render(); }
}

// ---------- the debug report ----------
const LAYOUT = ['.hdr', '.gbar', '.wordbar', 'svg.board', '.status', 'svg.nest', '.chips', '#end', '#intro', '.sheet', '.toast'];
async function debugReport() {
	const games = [...ST.games, ...Object.values(ST.current).map(s => ({ ...s, current: true }))];
	const pick = ty => games.flatMap(x => (x.events || []).filter(e => e.ty === ty).map(e => ({ game: x.id, puzzle: x.puzzle, ...e })));
	const solves = rec.solvesInOrder(ST);
	const report = makeReport({
		app: 'wortnest',
		build: buildInfo(),
		env: { ...(await environment()), localStorageOk: storageOk(), standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches, textScale: Math.round(textScale() * 100) / 100, sw: upd.swState() },
		layout: { ...layoutFacts({ elements: LAYOUT, css: ['color: color-mix(in srgb, red 50%, blue)', 'height: 1svh', 'text-wrap: balance', 'font: -apple-system-body'] }), js: jsFeatures() },
		errors: errorLog.entries(),
		sections: {
			today: TODAY,
			showing: { date: day ? day.date : null, puzzle: day ? day.id : null, view, rotation: rot, paused: G ? G.pausedBy : null },
			settings: ST.settings,
			intro: ST.intro,
			kopfnuss: { days: KNS.size, today: knOffer(TODAY) && knOffer(TODAY).state },
			batch: { days: DAYS.size, first: [...DAYS.keys()][0] || null, last: [...DAYS.keys()].at(-1) || null, runOut: runOut(DAYS, TODAY).state },
			stats: { ...rec.stats(ST), onTime: [...rec.stats(ST).onTime] },
			factor: { formula: FORMULA, now: rec.factorNow(ST, puzzleOf), factor0: ST.factor0, byClock: rec.factorNow(ST, puzzleOf, null, 'ratio'), ratios: solves.map(s => ({ puzzle: s.puzzle, ...(s.kopfnuss ? { kopfnuss: true } : {}), ...rec.ratiosNow(s, puzzleOf), kept: { ratio: s.ratio, ratioActive: s.ratioActive, formula: s.formula ?? 2 } })) },
			solves,
			// every word the list didn't know
			rejected: pick('word').filter(e => e.res === 'invalid' && !e.begun).map(({ game, puzzle, w, t }) => ({ game, puzzle, w, t })),
			backup: { lastExport: ST.lastExport, unsaved: rec.unsaved(ST) },
			update: await upd.swReport(),
			games,
		},
	});
	const file = new File([JSON.stringify(report, null, '\t')], reportFileName('wortnest'), { type: 'application/json' });
	if (await saveFile(file)) toast(`Gesichert: ${file.name}`);
}

// ---------- toast with an action: Undo, "Neu laden" ----------
let toastT = null, actionFn = null, dropFn = null, lateFn = null;
/** an offered action is over without its tap: its drop runs */
function endAction() {
	const d = dropFn;
	actionFn = null; dropFn = null; lateFn = null;
	if (d) d();
}
/**
 * @param {string} msg
 * @param {{warn?: boolean, action?: {label: string, run: () => void}, drop?: () => void, late?: () => void}} [o] an
 *   action's toast stays about 8 s, or until the next tap elsewhere or the next toast; then drop runs;
 *   late: only when the 8 s passed without either
 */
function toast(msg, { warn = false, action = null, drop = null, late = null } = {}) {
	if (warn) errorLog.add('toast', msg);
	clearTimeout(toastT);
	endAction();
	actionFn = action && action.run;
	dropFn = action && drop;
	lateFn = action && late;
	const t = $('toast');
	t.replaceChildren();
	const m = document.createElement('div'); m.textContent = msg; t.append(m);
	if (action) { const b = document.createElement('button'); b.className = 'btn'; b.type = 'button'; b.dataset.act = 'toast'; b.textContent = action.label; t.append(b); }
	t.classList.toggle('warn', warn);
	t.hidden = false;
	toastT = setTimeout(() => { const l = lateFn; t.hidden = true; endAction(); if (l) l(); else offerUpdate(); }, action ? 8000 : warn ? 6000 : 3000);
}
// an offered action ends with the next tap elsewhere
document.addEventListener('pointerdown', e => {
	const t = $('toast');
	if (actionFn && !t.hidden && !t.contains(e.target)) { t.hidden = true; endAction(); updateSoon(); }
}, true);

// ---------- a new release ----------
/** the line under "Neue Version laden" in Einstellungen, before and after the tap */
const UPD_TEXT = {
	idle: 'Lädt eine neuere Version, wenn es eine gibt. Ein laufendes Rätsel geht danach weiter.',
	look: 'Sucht …',
	load: 'Lädt die neue Version …',
	reload: 'Startet neu …',
	none: 'Das ist die neueste Version.',
	offline: 'Keine Verbindung. Später noch einmal.',
	failed: 'Die neue Version lädt nicht. Später noch einmal.',
	slow: 'Lädt noch. Gleich noch einmal tippen.',
};
/** a game runs: started, not solved, on the board. The toast waits for its end */
const gameRuns = () => view === 'play' && G && G.startedAt && !G.solved;
const canOffer = () => !(actionFn || gameRuns() || view === 'intro' || !$('scrim').hidden);
/**
 * A new release is offered; left alone, it loads by itself when the toast's time is up. A tap
 * elsewhere means "not now": offered again after UPDATE_AGAIN, or once the game or sheet is over.
 */
function offerUpdate() {
	// an Undo on offer stays: the release is offered once that toast is gone
	if (!updateReady || !canOffer() || Date.now() < updateRest) return;
	const alone = loadsAlone();
	updateRest = Date.now() + UPDATE_AGAIN;
	if (alone) setTimeout(offerUpdate, UPDATE_AGAIN + 100);
	else updateReady = false;	// once; ignored, the release takes over at the next start
	toast(alone ? 'Neue Version da. Lädt gleich.' : 'Neue Version da.', {
		action: { label: 'Neu laden', run: () => { updateReady = false; persist(); keepPlace(); upd.takeNow(); } },
		late: alone ? () => {
			if (!quiet()) return;	// offered again
			updateReady = false;
			upd.takeQuietly(() => { keepPlace(); try { sessionStorage.setItem(ALONE, `${Date.now()}`); } catch { /* loadsAlone saw it work */ } });
		} : null,
	});
}
const UPDATE_AGAIN = 30000;
/** a reload now would interrupt nothing: no game, sheet or Undo, no explanation being read, no share
 * sheet open, no solve that storage refused (it would be lost) */
const quiet = () => canOffer() && !running && !refusalTold && !(view === 'end' && document.querySelector('.gcard'));
const ALONE = 'wortnest.alone';	// when this tab last loaded a release by itself
/** at most one release by itself in 10 minutes: a server that answers with two releases in turn (a
 * CDN during a deploy) must not reload the page back and forth. None while storage refuses saves */
function loadsAlone() {
	if (refusalTold) return false;
	try {
		const last = +sessionStorage.getItem(ALONE) || 0;
		sessionStorage.setItem(ALONE, `${last}`);
		return Math.abs(Date.now() - last) > 600000;
	} catch { return false; }
}

const PLACE = 'wortnest.place';
/** the board or end screen shown, for the page after the reload into a new release */
function keepPlace() {
	if (!day) return;
	try { sessionStorage.setItem(PLACE, JSON.stringify({ id: day.id, today: TODAY, fresh: view === 'play' && !!G && G.replay && !G.startedAt, at: Date.now() })); } catch { /* today's board then */ }
}
/** back to it: true when it is open again */
function openPlace() {
	let k = null;
	try { k = JSON.parse(sessionStorage.getItem(PLACE)); sessionStorage.removeItem(PLACE); } catch { /* none */ }
	const p = k && k.today === TODAY && Math.abs(Date.now() - k.at) < 60000 && (BYID.get(k.id) || KNBYID.get(k.id));
	if (!p) return false;
	openPuzzle(p, { fresh: k.fresh === true });
	return true;
}

/** a moment after an action's toast went, not under the finger that ended it; a toast that followed keeps its time */
const updateSoon = () => setTimeout(() => { if ($('toast').hidden) offerUpdate(); }, 600);

/** the release changed since the last start (a toast, as any other): "Neue Version geladen."
 * Storage from before this key counts as an older release when something was played on it. */
// ---------- word explanations ----------
let glossSheet = '';	// the word the sheet explains, '' when it shows something else or is shut
/** a word's explanation: base forms, numbered meanings, the source; or why there is none */
const glossOf = word => gl.lookup(GLOSS, word);
function glossHtml(word) {
	const r = glossOf(word);
	if (r.state !== 'ok') return `<div class="gloss"><p class="note">${esc(gl.TEXT[r.state])}</p></div>`;
	const link = (href, t) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${esc(t)}</a>`;
	return `<div class="gloss">${r.entries.map(e => `${e.head ? `<h3>${esc(e.head)}</h3>` : ''}<ul>${e.senses
		.map(m => `<li>${m.n ? `<span class="n">[${esc(m.n)}]</span> ` : ''}${esc(m.text)}</li>`).join('')}</ul>`).join('')}
		<p class="src">${[r.sources.length && `Aus Wiktionary: ${r.sources.map(l => link(gl.wikiUrl(l), l)).join(', ')}`,
			r.wikipedia.length && `Aus Wikipedia: ${r.wikipedia.map(l => link(gl.wikipediaUrl(l), l)).join(', ')}`].filter(Boolean).join(' · ')} · ${link(gl.LICENSE.href, gl.LICENSE.name)}</p></div>`;
}
/** a chip tapped: in play the sheet (it pauses the clock like the menu); after the solve the card
 * under the chip's list, shut by a second tap on the same chip, moved by another */
function explain(b) {
	const w = b.dataset.gloss;
	if (view === 'play') { openSheet('gloss', w); return; }
	// one explanation at a time: a Kopfnuss's rare word has its own card (#eRare), open at first
	const old = document.querySelector('.gcard');
	const sel = document.querySelector('[data-gloss].sel');
	if (sel) sel.classList.remove('sel');
	if (old) old.remove();
	rareCard('');
	if (sel === b) return;
	b.classList.add('sel');
	if (b.classList.contains('rare')) { rareCard(w); return; }
	const c = document.createElement('div');
	c.className = 'gcard'; c.dataset.word = w;
	c.setAttribute('role', 'region'); c.setAttribute('aria-label', `Erklärung: ${w}`);
	c.innerHTML = `<h3>${esc(w)}</h3>${glossHtml(w)}`;
	b.parentElement.after(c);
}
/** the explanation files came: what shows "not loaded" now shows the text */
function refreshGloss() {
	if (glossSheet && !$('scrim').hidden) {
		const s = $('sheet').querySelector('.gloss');
		if (s) s.outerHTML = glossHtml(glossSheet);
	}
	const c = document.querySelector('.gcard');
	if (c) c.innerHTML = `<h3>${esc(c.dataset.word)}</h3>${glossHtml(c.dataset.word)}`;
	if (endG && endG.p.kopfnuss && !$('eRare').hidden) rareCard(endG.p.rare);
}

const RELEASE = 'wortnest.release';
function announceRelease() {
	const b = buildInfo();
	const cur = `${b.version} ${b.commit || 'dev'}`;
	let prev;
	try { prev = localStorage.getItem(RELEASE); localStorage.setItem(RELEASE, cur); } catch { return; }
	if (prev !== cur && (prev || !rec.needsIntro(ST)) && view !== 'intro') toast('Neue Version geladen.');
}

// ---------- Alle Daten löschen ----------
/**
 * At once and without asking: the page starts anew as on a first visit; the toast after the
 * reload has the Undo. The open game isn't kept (storage takes nothing more until the reload).
 * @param {boolean} [noCopy] the player's "Trotzdem löschen" when the copy for Undo didn't fit
 */
function deleteAllData(noCopy = false) {
	if (deleteAll(noCopy)) { location.reload(); return; }
	toast('Nicht gelöscht: Für Rückgängig ist kein Platz im Browser.', { warn: true, action: { label: 'Trotzdem löschen', run: () => deleteAllData(true) } });
}
/** the reload after a delete or its Undo says so */
function afterReload(note) {
	if (note === 'deleted') {
		toast('Alle Daten gelöscht.', {
			action: { label: 'Rückgängig', run: () => { if (undoDelete()) location.reload(); else toast('Rückgängig geht nicht mehr.', { warn: true }); } },
			drop: forgetDelete,
		});
	} else if (note === 'deleted-nocopy') toast('Alle Daten gelöscht.');
	else if (note === 'undone') toast('Löschen zurückgenommen.');
}

// ---------- one click handler for the buttons ----------
document.addEventListener('click', e => {
	const b = e.target.closest('button');
	if (!b) return;
	if (b.dataset.gloss) { explain(b); return; }
	if (b.dataset.open) { openSheet(b.dataset.open); return; }
	if (b.hasAttribute('data-close')) { shutSheet(); return; }
	if (b.dataset.day) { showsBoard(e); hideSheet(); sheetPaused = false; openDay(b.dataset.day); return; }
	if (b.dataset.month) { showMonth(b.dataset.month, b.classList.contains('next') ? 'next' : 'prev'); return; }
	const act = b.dataset.act;
	// Export and the debug report: the button rests until the file is out (the share sheet can take a moment)
	if (act === 'export') { busy(b, () => doExport().catch(err => toast(`Export fehlgeschlagen: ${err.message}`, { warn: true }))); }
	else if (act === 'import') { $('fImport').click(); }
	else if (act === 'debug') { busy(b, () => debugReport().catch(err => toast(`Bericht fehlgeschlagen: ${err.message}`, { warn: true }))); }
	else if (act === 'update') {
		const say = t => { const n = $('sUpd'); if (n) n.textContent = t; };
		b.disabled = true;
		upd.loadNew(step => say(UPD_TEXT[step]), persist).then(r => {
			say(UPD_TEXT[r]);
			if (r !== 'reload') b.disabled = false;
		}, () => { say(UPD_TEXT.failed); b.disabled = false; });
	}
	else if (act === 'toast') { const u = actionFn; actionFn = null; dropFn = null; lateFn = null; $('toast').hidden = true; if (u) u(); updateSoon(); }
	else if (act === 'delete-all') deleteAllData();
	else if (act === 'example') {
		// the example puzzle again; the game stays paused by the menu and goes on afterwards
		hideSheet();
		// showIntro's view change lets go of the end screen's game: kept here for the way back
		const was = view, wasEnd = endG, paused = sheetPaused; sheetPaused = false;
		showIntro(() => {
			// the day turned meanwhile, or what it covered was solved or ended in another tab
			if (waits) { openToday(); return; }
			if (was === 'end' ? wasEnd && !ST.solves[wasEnd.p.id] : G && !G.replay && ST.solves[G.puzzle]) { G = null; openPuzzle(day); return; }
			if (was === 'end' && wasEnd) { showView('end'); endG = wasEnd; }
			else if (was === 'over') showView('over');
			else { showView('play'); draw(); render(); hintBar(); }
			setDay(day ? boardLabel(day) : dayLabel(TODAY));
			if (paused && G && G.pausedBy === 'menu') resume();
		});
	}
});

// iOS shows :active (the pressed look of buttons, chips, rows) only on a page that listens to touches
document.addEventListener('touchstart', () => {}, { passive: true });

// the text size changed (iOS: Settings, Display, Text Size): the tiles follow
const measureChips = () => document.documentElement.style.setProperty('--chips', `${$('chips').scrollHeight}px`);
function sizeChanged() {
	fitDay();
	fitFoot();
	if (G && view === 'play') { placeNest(); measureChips(); }
	if (Math.abs(textScale() - drawnScale) < 0.01) return;
	if (G && view === 'play') { draw(); render(); }
	if (intro) intro.redraw();
}
addEventListener('resize', sizeChanged);

// started from the Home Screen icon: the page sits a little lower, clear of iOS's frosted strip
if (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches) document.documentElement.classList.add('home');
// The page stays put while it fits the screen, in Safari and the Home Screen app alike: iOS would
// pull it past its edge and spring it back. A page taller than the screen (a long end screen, an
// iPad on its side, large text) scrolls and springs as usual. html.fits says which, for the CSS too.
function pageFits() {
	const r = document.documentElement;
	return r.scrollHeight <= r.clientHeight + 1 && r.scrollWidth <= r.clientWidth + 1;
}
const markFit = () => document.documentElement.classList.toggle('fits', pageFits());
// the class, not a fresh measure, on each move: a measure there would lay the page out per move while tracing
document.addEventListener('touchmove', e => {
	if (e.cancelable && holdPageMove({ fits: document.documentElement.classList.contains('fits'), sheet: !$('scrim').hidden, fingers: e.touches.length, zoomed: (window.visualViewport?.scale ?? 1) > 1.01, inScroller: inScroller(e.target) })) e.preventDefault();
}, { passive: false });
// turned to landscape (taller than the screen, scrolled) and back, iOS leaves the page scrolled
// although it fits now: the header under the status bar, and taps in a sheet landed below the
// finger. The pull that would spring it back is held above, so it goes back to the top here.
const toTop = () => { markFit(); if (pageFits() && (scrollX || scrollY)) scrollTo(0, 0); };
const settle = () => { toTop(); requestAnimationFrame(toTop); setTimeout(toTop, 400); };
addEventListener('resize', settle);
addEventListener('orientationchange', settle);
window.visualViewport?.addEventListener('resize', settle);
document.addEventListener('touchstart', toTop, { passive: true });
// the views change the page's height (play, the end screen, the example): measured afresh at each
// touch's start, before its first move (a ResizeObserver here made WebKit report a loop)
markFit();
// something between the finger and the page that scrolls on its own: a long sheet, the end screen's word table
function inScroller(el) {
	for (; el instanceof Element && el !== document.body && el !== document.documentElement; el = el.parentElement) {
		const s = getComputedStyle(el);
		if (/auto|scroll/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) return true;
		if (/auto|scroll/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
	}
	return false;
}

// ---------- start ----------
async function main() {
	if (await upd.takeWaiting()) return;	// a release that waited takes over now
	afterReload(afterDelete());
	let loaded;
	const after = new Promise(res => { loaded = res; });	// the page's own loads: puzzles and explanations
	upd.startUpdates({ ready: () => { updateReady = true; offerUpdate(); }, busy: () => !!(gameRuns() || actionFn), quiet, log: m => errorLog.add('update', m), workerError: m => errorLog.add('worker', m), after });
	showClock();
	const config = loadConfig();
	try {
		await loadPuzzles();
	} catch (err) {
		errorLog.add('puzzles', err && err.message);
		$('word').textContent = '';
		say('', 'Rätsel nicht geladen. Neu laden?', 'bad', true);
		return;
	}
	config.then(() => { footShown = true; fitFoot(); });
	TODAY = berlinDate();
	if (rec.needsIntro(ST)) showIntro();
	else if (!openPlace()) openToday();
	announceRelease();
	requestAnimationFrame(() => setTimeout(() => loadGlosses().then(loaded), 0));	// after the board's first frame
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) return;
		sizeChanged();
		newDay(Date.now() - hiddenAt);
	});
	// midnight with the page in front brings no visibilitychange
	const midnight = () => setTimeout(() => { newDay(); midnight(); }, toMidnight());
	midnight();
}

/** away this long, a player comes back to the new day; after a shorter look elsewhere a game goes on */
const AWAY_MS = 30 * 60000;
let hiddenAt = Infinity;	// when the page last went behind another (Date's clock: performance.now may stop in sleep)
let turned = false;	// a new day began, and the page still shows what was on it before
let waits = false;	// the new day opens once the example puzzle is over
/**
 * A new day while the page stays open (an app coming back, midnight with the page in front): the
 * new day's board. A game being played isn't cut off, neither at midnight nor by a short look at
 * another app: it goes on, with the new day's hints, and the new day opens once the player comes
 * back after AWAY_MS (the game is kept, in the Archiv). An open sheet stays; the game it paused is
 * left, not resumed when it shuts.
 * @param {number} [away] ms the page was hidden, when it comes back
 */
function newDay(away = 0) {
	if (document.hidden) return;	// the look when it comes back sees the day
	const t = berlinDate(), isNew = t !== TODAY;
	if (isNew) {
		TODAY = t; turned = true;
		archMonth = '';	// the Archiv opens on the new day's month
		if (G && G.startedAt && g.newHintDay(G, TODAY, now())) { persist(); if (view === 'play') render(); }
	}
	if (!turned) return;
	const playing = G && G.startedAt && !G.solved && (!G.pausedBy || (away > 0 && G.pausedBy === 'hidden'));
	if (away < AWAY_MS && (!isNew || playing)) return;
	if (view === 'intro') { waits = true; return; }
	sheetPaused = false;
	openToday();
}

/**
 * Inside another site's frame the page doesn't start: that site could lay its own buttons over
 * the board or pass itself off as Wortnest. A link opens the page on its own.
 */
function framed() {
	const a = document.createElement('a');
	a.href = location.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Direkt öffnen';
	const p = document.createElement('p');
	p.className = 'framed';
	p.append('Wortnest läuft nur als eigene Seite. ', a, '.');
	document.body.replaceChildren(p);
}

if (window.top === window.self) main();
else framed();

// for tools/ui-check.mjs: the page's own functions, read-only use
window.__wortnest = {
	state: () => ST, game: () => G, today: () => TODAY, view: () => view, intro: () => intro,
	kopfnuss: () => ({ days: KNS.size, today: knOffer(TODAY) && knOffer(TODAY).state }),
	gloss: () => ({ files: GLOSS.files, done: GLOSS.done, failed: GLOSS.failed, words: GLOSS.words.size }),
	/** a tile's centre in page coordinates, as drawn now (rotation included) */
	tileXY(i) { const [x, y] = XY(i); const p = svg.createSVGPoint(); p.x = x; p.y = y; const q = p.matrixTransform(svg.getScreenCTM()); return [q.x, q.y]; },
};
