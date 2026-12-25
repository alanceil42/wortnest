// Offline and updates, the page's side (the worker is sw.js). The worker keeps one cache per
// release and serves the page from it. A new release installs in the background and waits:
// - while the page is open, it takes over at once, or as soon as no game runs (load);
// - one that waited takes over at the next start, before anything is shown.
// Either way the page reloads once, all from the new release: never a mix of two.

import { buildInfo } from '../build.js';

const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
let reg = null, reloading = false, lastCheck = 0, busy = () => false, log = () => {}, ready = () => {};
// the player touched the page since it started: a takeover asked for at the start reloads under
// the player's finger only before that
let touched = false;
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { touched = true; }, { capture: true, once: true });
// takeWaiting holds the start back: nothing is drawn yet
let holding = false;

/**
 * What the update code saw, for the debug report: the last TRACE_CAP steps, kept in storage so a
 * reload (a takeover, the button) doesn't lose what came before it. Times in UTC.
 */
const TRACE = 'wortnest.updatetrace';
export const TRACE_CAP = 60;
const trace = (() => {
	try {
		const t = JSON.parse(localStorage.getItem(TRACE) || '[]');
		return Array.isArray(t) ? t.filter(x => typeof x === 'string').slice(-TRACE_CAP) : [];
	} catch {
		return [];
	}
})();
function note(what) {
	trace.push(`${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${what}`);
	if (trace.length > TRACE_CAP) trace.splice(0, trace.length - TRACE_CAP);
	try { localStorage.setItem(TRACE, JSON.stringify(trace)); } catch { /* the trace must never become the error */ }
}
note(`page ${buildInfo().commit || 'dev'} started`);
const workers = () => {
	const st = w => (w ? w.state : '-');
	return reg ? `installing ${st(reg.installing)}, waiting ${st(reg.waiting)}, active ${st(reg.active)}` : 'not registered';
};

/**
 * The release the server has now: the commit in its sw.js; null without an answer or in a checkout.
 * Fetched anew into the browser's HTTP cache ('reload'), which matters as much as the answer: Safari
 * compares the sw.js there when it looks for a new release, despite no-cache and updateViaCache
 * 'none', and found nothing new while the server had a new release, until its cache was emptied.
 * So every look for a new release fetches it first.
 */
async function serverRelease() {
	// a network that hangs answers nothing for minutes (Safari: 90 s and more): give up after LOOK_WAIT
	const stop = new AbortController(), t = setTimeout(() => stop.abort(), LOOK_WAIT);
	try {
		const r = await fetch('sw.js', { cache: 'reload', signal: stop.signal });
		const m = r.ok && (await r.text()).match(/const COMMIT = '([0-9a-f]{4,40})'/);
		return m ? m[1] : null;
	} catch {
		return null;
	} finally {
		clearTimeout(t);
	}
}

/**
 * The new release controls the page: reload into it.
 * - 'start': a takeover the page asked for at its start: at once while nothing is drawn or nobody
 *   touched the page yet (a game it restored is saved and paused); after a touch as 'idle'.
 * - 'idle': at once, unless a game began in that moment: then as soon as none runs.
 * - 'force': "Neue Version laden": at once, during a game too (the player asked).
 */
function reloadWhenTaken(mode, keep = () => {}) {
	sw.addEventListener('controllerchange', () => {
		if (reloading) return;
		const untouched = mode === 'start' && (holding || !touched);
		if (mode !== 'force' && !untouched && busy()) { note('taken over during a game: the reload waits'); ready(); return; }
		reloading = true;
		keep();
		location.reload();
	});
}

/**
 * At the start, before anything is drawn: a release that waited takes over now.
 * @returns {Promise<boolean>} true when the page is about to reload
 */
export async function takeWaiting() {
	if (!sw || !sw.controller) return false;
	try {
		const r = await sw.getRegistration();
		if (!r || !r.waiting) return false;
		holding = true;
		reloadWhenTaken('start');
		skip(r.waiting);
		// if the worker doesn't answer, go on with the old release rather than hang (a takeover after
		// that is a start's: at once while untouched, else once no game runs)
		return await new Promise(res => {
			setTimeout(() => { holding = false; res(reloading); }, 3000);
			sw.addEventListener('controllerchange', () => res(true), { once: true });
		});
	} catch {
		holding = false;
		return false;
	}
}

/**
 * Register the worker and watch for a new release.
 * @param {{ready: () => void, busy: () => boolean, log: (msg: string) => void,
 *   workerError: (msg: string) => void, after?: Promise<unknown>}} o ready: a new release waits,
 *   the page calls load; busy: a reload now would interrupt a game or the like; workerError: what went wrong in the worker, which has no
 *   error log of its own; after: the page's own loads are done (on a first visit the worker
 *   registers only then)
 */
export function startUpdates(o) {
	if (!sw) return;
	busy = o.busy;
	log = o.log;
	ready = o.ready;
	sw.addEventListener('controllerchange', () => note('a new release took over'));
	sw.addEventListener('message', e => {
		const d = e.data;
		if (d && d.type === 'wortnest-worker-error' && typeof d.message === 'string') o.workerError(d.message);
	});
	// a first visit (no worker yet): register only once the page has what it loads itself, the word
	// explanations too, so the install gets them from the browser's cache ("unchanged", sw.js) and
	// doesn't download them a second time beside the page's own loads; FIRST_WAIT at most
	const first = !sw.controller;
	const when = first && o.after ? Promise.race([o.after, new Promise(res => setTimeout(res, FIRST_WAIT))]) : Promise.resolve();
	when.then(() => scriptUrl()).then(url => sw.register(url, { updateViaCache: 'none' })).then(r => {
		reg = r;
		note(`registered${first ? ' (first visit, after the page\'s loads)' : ''}: ${workers()}`);
		// a first visit's own worker is no new release: WebKit may still show it as installed and
		// waiting once it controls the page, and the page reloaded itself for nothing
		const own = first && !r.active ? r.installing || r.waiting : null;
		// once per worker: a first visit sees its worker both as installing and in updatefound
		const watched = new WeakSet();
		const watch = w => {
			if (!w || watched.has(w)) return;
			watched.add(w);
			let was = w.state;
			note(`new release: ${w.state}`);
			w.addEventListener('statechange', () => {
				note(`new release: ${w.state}`);
				// an install that failed or a waiting release replaced, seen from here too (the worker's
				// own message may not arrive); not a release that took over and now gives way to the next
				// (WebKit's page may not see it activate: it is still the registration's active one then)
				if (w.state === 'redundant' && was !== 'activating' && was !== 'activated' && w !== reg.active) log(`a new release was dropped before it took over (${workers()})`);
				was = w.state;
			});
			const done = () => {
				if (w !== own && w.state === 'installed' && sw.controller) ready();
			};
			w.addEventListener('statechange', done);
			done();
		};
		// a release that waited: Chromium may fill in r.waiting a moment after the registration
		let looks = 0;
		const look = () => {
			if (r.waiting && r.waiting !== own && sw.controller) ready();
			else if (++looks < 15) setTimeout(look, 200);
		};
		look();
		watch(r.installing);
		r.addEventListener('updatefound', () => watch(r.installing));
		// at every start: the browser's own look may read a stale sw.js (serverRelease)
		check();
	}).catch(err => o.log(`service worker: ${err && err.message}`));
	// a Home Screen app comes back without a navigation: look for a new release then
	document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}

/**
 * The script URL of the newest worker: register() with any other URL would install the same
 * release anew. sw.js the first time, sw.js?r=<release> after a nudge (below).
 */
async function scriptUrl() {
	try {
		const r = await sw.getRegistration();
		const w = r && (r.installing || r.waiting || r.active);
		if (w) return w.scriptURL;
	} catch { /* none yet */ }
	return 'sw.js';
}

/** a new release the browser installs, or null after ms */
const found = (ms = NEW_WAIT) => soon(() => reg.installing || reg.waiting, ms);

/**
 * The server has a newer release, and the browser's update() still installs nothing: Safari kept
 * comparing an old copy of sw.js, even right after the page fetched the new one. A script URL it
 * has never seen has no old copy: registering sw.js?r=<release> makes it fetch and install that.
 * @returns {Promise<ServiceWorker|null>} the new release, or null when it doesn't come either
 */
async function nudge(server) {
	try {
		reg = await sw.register(`sw.js?r=${server}`, { updateViaCache: 'none' });
	} catch (err) {
		note(`register sw.js?r=${server} failed: ${err && err.message}`);
		return null;
	}
	note(`registered sw.js?r=${server}: ${workers()}`);
	return found();
}
const newer = (page, server) => !!(page && server && server !== page);

/** ask the server for a new sw.js, at most once a minute */
export function check() {
	if (!reg || Date.now() - lastCheck < 60000) return;
	lastCheck = lookFrom = Date.now();
	(async () => {
		const server = await serverRelease();
		note(`check: server ${server}`);
		await reg.update();
		note(`check: ${workers()}`);
		if (newer(buildInfo().commit, server) && !(await found())) await nudge(server);
	})().catch(err => note(`check failed: ${err && err.message}`)).finally(() => { lookFrom = 0; });
}

let lookFrom = 0;	// when check's look began, 0 without one

/**
 * No game runs: the waiting release takes over and the page reloads into it. Where the browser holds
 * it back, nothing reloads (it would be the old release again, over and over): the next start takes it.
 * @param {() => void} keep called right before the reload
 */
export function load(keep) {
	if (!reg || reloading) return;
	// not while a look runs: WebKit answers no update() any more once a page went away during one
	if (lookFrom && Date.now() - lookFrom < LOOK_WAIT) { setTimeout(ready, 500); return; }
	// taken over already (another tab, a late takeover): only the reload is missing
	if (!reg.waiting) { reloading = true; keep(); location.reload(); return; }
	reloadWhenTaken('idle', keep);
	skip(reg.waiting);
}

/** "Neue Version laden": the waiting release takes over, the page reloads, during a game too */
function takeNow() {
	if (!reg || !reg.waiting) { location.reload(); return; }
	reloadWhenTaken('force');
	skip(reg.waiting);
	// if the browser holds the new release back, reload anyway: the old one, whole (it then takes
	// over at the next start)
	setTimeout(() => { if (!reloading) { reloading = true; location.reload(); } }, 6000);
}
/**
 * "Neue Version laden" in Einstellungen: ask the server now (not at most once a minute), wait while
 * a new release installs, then take it over and reload, during a game too: the player asked, and
 * save() keeps the game first. Without a worker (a checkout that wasn't archived, an old browser)
 * a plain reload.
 * @param {(s: 'look'|'load') => void} step what it does now, for the line under the button
 * @param {() => void} save called right before the reload
 * @returns {Promise<'none'|'offline'|'failed'|'slow'|'reload'>} none: this is the newest release;
 *   offline: the server didn't answer (within LOOK_WAIT); failed: the new release didn't install;
 *   slow: it still installs after LOAD_WAIT (it waits, and takes over at the next start or by
 *   another tap)
 */
export async function loadNew(step, save) {
	const r = await lookAndLoad(step, save);
	note(`Neue Version laden: ${r}`);
	return r;
}
async function lookAndLoad(step, save) {
	if (!sw || !reg) { save(); location.reload(); return 'reload'; }
	step('look');
	lastCheck = Date.now();
	const until = Date.now() + LOOK_WAIT;
	const page = buildInfo().commit, server = await serverRelease();
	note(`Neue Version laden: page ${page}, server ${server}, ${workers()}`);
	try {
		// the browser's own look waits as long as the network hangs: the rest of LOOK_WAIT, then
		// "Keine Verbindung" (it may still finish; another tap then finds the release). WebKit answers
		// it only once an install already under way has ended (the look when the app came back to the
		// front began it): that install is the new release, waited for below as "load"
		const looked = reg.update();
		looked.catch(() => {});
		const installing = soon(() => reg.installing, LOOK_WAIT).then(w => w || new Promise(() => {}));
		const got = await within(Promise.race([looked, installing]), until - Date.now());
		if (got === LATE) { note(`update() unanswered after ${LOOK_WAIT / 1000} s: ${workers()}`); return 'offline'; }
	} catch (err) { note(`update() failed: ${err && err.message}`); return 'offline'; }
	note(`update() done or an install under way: ${workers()}`);
	let w = reg.installing || reg.waiting;
	if (!w) {
		// the browser says nothing is new: "the newest" only when the server says so too; a new
		// release the browser reports a moment late is waited for
		if (!newer(page, server)) return 'none';
		w = await found();
		note(`after ${NEW_WAIT / 1000} s: ${workers()}`);
		if (!w) w = await nudge(server);
		if (!w) { log(`Neue Version laden: the server has ${server}, the browser installs nothing (${workers()})`); return 'failed'; }
	}
	if (w.state !== 'installed') {
		step('load');
		const got = await new Promise(res => {
			const t = setTimeout(() => res('slow'), LOAD_WAIT);
			const on = () => {
				if (w.state === 'installed' || w.state === 'activated') { clearTimeout(t); res('ok'); }
				else if (w.state === 'redundant') { clearTimeout(t); res('failed'); }
			};
			w.addEventListener('statechange', on);
			on();
		});
		if (got !== 'ok') { log(`Neue Version laden: ${got} (${workers()})`); return got; }
	}
	save();
	takeNow();
	return 'reload';
}
export const LOAD_WAIT = 30000;
export const NEW_WAIT = 5000;
export const FIRST_WAIT = 20000;
export const LOOK_WAIT = 15000;

const LATE = Symbol('late');
/** what p gives, or LATE when it gave nothing within ms */
const within = (p, ms) => Promise.race([p, new Promise(res => setTimeout(res, Math.max(0, ms), LATE))]);

/** get() once it gives something, looked at every 200 ms; null after ms */
const soon = (get, ms) => new Promise(res => {
	const until = Date.now() + ms;
	const look = () => { const v = get(); if (v || Date.now() >= until) res(v || null); else setTimeout(look, 200); };
	look();
});

/** ask a waiting worker to take over; again while it doesn't (Chromium sometimes holds a release
	back that a page asks for right at its start; ui-check saw it about one reload in three) */
function skip(w, tries = 0) {
	w.postMessage('skip');
	setTimeout(() => { if (w.state === 'installed' && tries < 10) skip(w, tries + 1); }, 500);
}

/** for the debug report: the release of the page and the server's, the workers and their script,
 * the releases kept, and what the update code saw */
export async function swReport() {
	let releases = null;
	try { releases = (await caches.keys()).filter(k => k.startsWith('wortnest-')); } catch { /* no caches */ }
	const w = reg && (reg.active || reg.waiting || reg.installing), u = w && new URL(w.scriptURL);
	return { page: buildInfo().commit, server: await serverRelease(), workers: workers(), script: u ? u.pathname + u.search : null, releases, trace: [...trace] };
}

/** for the debug report and the error log */
export const swState = () => ({
	supported: !!sw,
	controlled: !!(sw && sw.controller),
	waiting: !!(reg && reg.waiting),
});
