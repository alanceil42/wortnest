// ui-check.mjs — the page in a real browser (Playwright's Chromium, or CHROME=/path; or WebKit,
// Safari's engine): its looks, a game, the first run, the notice before the boards run out, offline
// and updates, the days' Kopfnüsse. It serves the repository itself, under /wortnest/ as on GitHub Pages.
//
//	node tools/ui-check.mjs
//	SHOTS=dir             screenshots there (default: wortnest-ui in the system's temp folder, each run anew)
//	ONLY=looks,play,...   some parts only (looks, play, gloss, intro, runout, storage, offline, dates, kopfnuss, end,
//	                      tabs, a11y, input, nest)
//	SLICE=x               with ONLY=one part: one slice of it (looks: 390 820 1180 land ipad grow; gloss: main 402 1280 gutter; nest: main reduce;
//	                      end: edges words looks;
//	                      kopfnuss: first 402-light 402-dark 1280-light 1280-dark; offline: update load start race)
//	BACKUP=/path.json     also import a real backup and compare, with play; BACKUP_DAY=date
//	BROWSER=webkit        Playwright's WebKit instead of Chromium (CHROME is then ignored)
//	JOBS=n                parts at once, each in a browser of its own (default: every CPU; 8
//	                      WebKits need about 5 GB; 1: one after the other in this process)
//	PART_TIMEOUT=s        a part still running after this many seconds is stopped and fails (default 180)
//	NAVS=1                each main-frame navigation printed with its time (an unexpected reload)
//	COVERAGE=dir          Chromium only: the page's JavaScript coverage of src/ as V8 dumps there
//	                      (cov-<part>-<n>.json, a snapshot before each navigation and every 300 ms)
//
// Each check prints ok or FAIL; the exit code is the number of failures.
import { chromium, webkit } from 'playwright';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir, availableParallelism } from 'node:os';
import { createHash } from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rec from '../src/core/records.js';
import { dayMap, streak, addDays, shortDay, dayMonth, longDate, monthGrid } from '../src/core/days.js';
import { VERSION } from '../src/build.js';
import { fmt } from '../src/core/timing.js';
import { hintsText } from '../src/core/share.js';
import { wikipediaUrl } from '../src/core/gloss.js';
import * as nestCore from '../src/core/nest.js';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SHOTS = process.env.SHOTS || join(tmpdir(), 'wortnest-ui');	// one folder, not one per run: a temp folder may be memory
mkdirSync(SHOTS, { recursive: true });
// every other temp folder of a run lies in one, which the process that made it removes, also when
// one of its parts was stopped or it is itself
const TMP = process.env.UI_CHECK_TMP || mkdtempSync(join(tmpdir(), 'wortnest-ui-check-'));
if (!process.env.UI_CHECK_TMP) {
	process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));
	for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
}
const SLICE = process.env.SLICE || '';
/** this process runs slice x of its part (all of them without SLICE) */
const slice = x => !SLICE || SLICE === String(x);
let fails = 0, n = 0;
const check = (ok, what, extra = '') => { n++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? `  (${extra})` : ''}`); };
const WEBKIT = process.env.BROWSER === 'webkit';
if (process.env.BROWSER && !WEBKIT && process.env.BROWSER !== 'chromium') throw new Error(`BROWSER=${process.env.BROWSER}: chromium or webkit`);

// ---------- all parts at once: a process each, their output in this order ----------
// play keeps the backup checks (they import the file it saves); the long parts go in slices,
// each a browser and a game of its own. The longest first, so none starts last; the output in the
// order of the parts.
const JOBS = Number(process.env.JOBS) || availableParallelism();
const PART_TIMEOUT = 1000 * (Number(process.env.PART_TIMEOUT) || 180);
if (!process.env.ONLY && JOBS > 1) {
	const groups = [['looks', '390'], ['looks', '820'], ['looks', '1180'], ['looks', 'land'], ['looks', 'ipad'], ['looks', 'grow'], ['play'], ['offline', 'update'], ['offline', 'load'], ['offline', 'start'], ['offline', 'race'], ['offline', 'alone'],
		['kopfnuss', 'first'], ['kopfnuss', '402-light'], ['kopfnuss', '402-dark'], ['kopfnuss', '1280-light'], ['kopfnuss', '1280-dark'],
		['gloss', 'main'], ['gloss', '402'], ['gloss', '1280'], ['gloss', 'gutter'], ['intro'], ['storage'], ['runout'], ['dates'], ['tabs'], ['end', 'edges'], ['end', 'words'], ['end', 'looks'], ['a11y'], ['input'], ['nest', 'main'], ['nest', 'reduce']];
	const first = ['offline update', 'offline load', 'play', 'gloss main'];
	const order = groups.map((g, k) => k).sort((a, b) => ((first.indexOf(groups[a].join(' ')) + 1) || 99) - ((first.indexOf(groups[b].join(' ')) + 1) || 99));
	const outs = groups.map(() => '');
	let next = 0;
	const run = async () => {
		while (next < order.length) {
			const k = order[next++], [only, sl] = groups[k], name = `${only}${sl ? ` ${sl}` : ''}`;
			await new Promise(done => {
				const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ONLY: only, SLICE: sl || '', SHOTS, UI_CHECK_TMP: TMP, JOBS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
				// a part that hangs (a browser that never answers) fails instead of holding the run
				const t = setTimeout(() => { outs[k] += `FAIL ${name}: still running after ${PART_TIMEOUT / 1000} s, stopped\n`; c.kill('SIGKILL'); }, PART_TIMEOUT);
				c.stdout.on('data', d => { outs[k] += d; });
				c.stderr.on('data', d => { outs[k] += d; });
				c.on('close', code => { clearTimeout(t); if (code && !/^FAIL /m.test(outs[k])) outs[k] += `FAIL ${name}: ended with code ${code}\n`; done(); });
			});
		}
	};
	await Promise.all(Array.from({ length: Math.min(JOBS, groups.length) }, run));
	let ok = 0, all = 0;
	for (const o of outs) {
		const lines = o.split('\n').filter(l => l && !/^ui-check: \d+ of \d+ ok$/.test(l) && !/^ui-check in /.test(l));
		console.log(lines.join('\n'));
		ok += lines.filter(l => l.startsWith('ok  ')).length;
		all += lines.filter(l => l.startsWith('ok  ') || l.startsWith('FAIL')).length;
	}
	writeFileSync(`${SHOTS}/result.txt`, `${ok} of ${all}\n`);
	console.log(`\nui-check: ${ok} of ${all} ok (${groups.length} parts, ${Math.min(JOBS, groups.length)} at once; screenshots in ${SHOTS})`);
	process.exit(Math.min(all - ok, 255));
}
let browser = WEBKIT ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME || undefined });
console.log(`ui-check in ${WEBKIT ? 'WebKit' : 'Chromium'} ${browser.version()}`);
if (process.env.COVERAGE && !WEBKIT) {
	let k = 0;
	const newContext = browser.newContext.bind(browser);
	browser.newContext = async (...a) => {
		const ctx = await newContext(...a);
		const newPage = ctx.newPage.bind(ctx), close = ctx.close.bind(ctx);
		const cdps = new Map();
		// a document's counts go with it: a snapshot before every navigation and at the close
		const snap = async p => { const c = cdps.get(p); if (!c) return; try { const { result } = await c.send('Profiler.takePreciseCoverage'); writeFileSync(join(process.env.COVERAGE, `cov-${(process.env.ONLY || 'all').replace(/,/g, '+')}${SLICE}-${k++}.json`), JSON.stringify(result.filter(e => /\/wortnest\/src\//.test(e.url)))); } catch { /* page gone */ } };
		ctx.newPage = async () => {
			const p = await newPage(), c = await ctx.newCDPSession(p);
			await c.send('Profiler.enable');
			await c.send('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
			cdps.set(p, c);
			for (const m of ['reload', 'goto']) { const f = p[m].bind(p); p[m] = async (...a) => { await snap(p); return f(...a); }; }
			p.on('request', r => { if (r.isNavigationRequest() && r.frame() === p.mainFrame()) snap(p); });
			const t = setInterval(() => snap(p), 300); p.on('close', () => clearInterval(t));
			return p;
		};
		ctx.close = async () => { for (const p of ctx.pages()) await snap(p); return close(); };
		return ctx;
	};
}
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const part = name => !ONLY || ONLY.includes(name);

// ---------- a static server: /wortnest/ from a folder that can change ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
let ROOT = REPO;
// Safari's look for a new release compared its cached copy of sw.js. With STALE, the browser's own
// fetch of a worker script (the header Service-Worker: script) gets what that URL got last time, as
// from a cache that never asks the server; the page's fetch of sw.js, without the header, the real one.
let STALE = false;
const scripts = new Map();
// a network that hangs: a request whose path matches HANG gets no answer; hang(null) cuts the held ones
let HANG = null;
const held = [];
const hang = re => { HANG = re; if (!re) for (const r of held.splice(0)) r.destroy(); };
// a slow network: a request whose path matches SLOW.re is answered after SLOW.ms
let SLOW = null;
// Pages' validators: W/"<deploy>-<size>", every file's new at each deploy (here: each ROOT). A
// request that names the current one gets a 304, as there.
const deploys = new Map();
const deployOf = root => { if (!deploys.has(root)) deploys.set(root, deploys.size + 1); return deploys.get(root); };
/** what the server sent per path since the last served.clear(): { full: 200s, same: 304s } */
const served = new Map();
const count = (path, k) => { const c = served.get(path) || { full: 0, same: 0 }; c[k]++; served.set(path, c); };
const server = createServer((req, res) => {
	const u = new URL(req.url, 'http://x');
	if (!u.pathname.startsWith('/wortnest/')) { res.writeHead(404); res.end(); return; }
	if (HANG && HANG.test(u.pathname)) { held.push(res); return; }
	if (SLOW && SLOW.re.test(u.pathname) && !req.slowed) { req.slowed = true; setTimeout(() => server.emit('request', req, res), SLOW.ms); return; }
	let f = decodeURIComponent(u.pathname.slice('/wortnest/'.length));
	if (f === '' || f.endsWith('/')) f += 'index.html';
	f = normalize(f);
	if (f.startsWith('..') || /(^|\/)\./.test(f) || /^(tests|tools|gen|node_modules)(\/|$)/.test(f)) { res.writeHead(404); res.end(); return; }
	const p = join(ROOT, f);
	const script = req.headers['service-worker'] === 'script';
	if (script && STALE && scripts.has(req.url)) { res.writeHead(200, { 'Content-Type': TYPES['.js'] }); res.end(scripts.get(req.url)); return; }
	if (!existsSync(p) || !statSync(p).isFile()) { res.writeHead(404); res.end(); return; }
	const body = readFileSync(p);
	if (script) scripts.set(req.url, body);
	const tag = `W/"${deployOf(ROOT)}-${body.length}"`;
	if ((req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(tag)) {
		count(u.pathname, 'same');
		res.writeHead(304, { ETag: tag, 'Cache-Control': 'no-cache' });
		res.end();
		return;
	}
	count(u.pathname, 'full');
	res.writeHead(200, { 'Content-Type': TYPES[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: tag });
	res.end(body);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/wortnest/`;
// Teilen names the canonical address (the public copy), not the test server's
const CANON = readFileSync(join(REPO, 'index.html'), 'utf8').match(/<link rel="canonical" href="([^"]+)"/)[1];

// ---------- the batches, for states and checks ----------
const index = JSON.parse(readFileSync(join(REPO, 'puzzles/index.json'), 'utf8'));
const DAYS = dayMap(index.batches.map(b => JSON.parse(readFileSync(join(REPO, 'puzzles', b.file), 'utf8'))));
const LAST = [...DAYS.keys()].at(-1);
const TODAY = '2026-12-20';
/** a special day's name, '' on other days; the name Teilen gives a day ("Heiligabend 24.12.2026", "Do 03.12.2026") */
const SPEC = date => DAYS.get(date)?.special?.name || '';
const shareDay = date => (SPEC(date) ? `${SPEC(date)} ${longDate(date)}` : shortDay(date));
/** the header's line under the name, full or short ("16.12."), as app.js makes it */
const headLine = (date, kn, short, plain = false) => `${kn ? 'Kopfnuss · ' : SPEC(date) && !plain ? SPEC(date) + ' · ' : ''}${short ? dayMonth(date) : shortDay(date)}${date === TODAY ? '' : ' · Archiv'}`;
const isHead = (t, date, kn) => t === headLine(date, kn, false) || t === headLine(date, kn, true) || t === headLine(date, kn, true, true);
/** the name alone on its line (or hidden, under 300 px), the day's line under it on one line */
const headShape = page => page.evaluate(() => {
	const n = document.querySelector('.nt h1').getBoundingClientRect(), d = document.getElementById('day'), r = d.getBoundingClientRect();
	return { under: n.height === 0 || n.bottom <= r.top + 0.5, one: r.height < parseFloat(getComputedStyle(d).fontSize) * 1.2 * 1.5, text: d.textContent, h: r.height };
});
const at = date => new Date(`${date}T10:00:00+01:00`);
const INTRO = '2026-12-12T08:00:00.000Z';
/** a solve as the game keeps it: every word of the board, one each 10 s, and its first two bonus words found */
function solveOf(d, p = DAYS.get(d), extra = {}) {
	const found = Object.keys(p.targets), bonus = p.bonus.slice(0, 2);
	const foundAt = Object.fromEntries(found.map((w, k) => [w, 10000 * (k + 1)]));
	return { puzzle: p.id, date: d, at: `${d}T09:30:00.000Z`, ms: 200000, active: 210000, hints: 1, tries: 2, found, foundAt, bonus, activeAt: { ...foundAt, ...Object.fromEntries(bonus.map((w, k) => [w, 45000 + 20000 * k])) }, ratio: 1.1, ratioActive: 1.15, factorBefore: { f: 1, n: 0 }, onTime: true, ...extra };
}
/** a stored state: the first run done, and these solves */
function stateOf(solves, extra = {}) {
	const st = rec.emptyState();
	st.intro = INTRO;
	for (const x of solves) rec.addSolve(st, x);
	Object.assign(st, extra);
	return JSON.stringify(st);
}
const stateWith = (dates = [], extra = {}) => stateOf(dates.map(d => solveOf(d)), extra);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';

// WebKit lets Playwright's screenshot put an inline <style> into the page, which the page's CSP
// refuses: a console error and a "csp" entry in the page's error log, the test's own doing. shot()
// marks the page's time around each screenshot; those refusals are dropped there, and only there.
const SHOT_CSP = /^Refused to apply a stylesheet because/;
async function shot(page, opts) {
	if (!WEBKIT) return page.screenshot(opts);
	const w = { from: await page.evaluate(() => Date.now()), to: Infinity };
	(page.shots ||= []).push(w);
	page.shooting = true;
	try {
		await page.screenshot(opts);
		await page.waitForTimeout(100);
	} finally {
		page.shooting = false;
		w.to = await page.evaluate(() => Date.now());
	}
}
/** the page's error log without the refusals shot() caused */
const ownErrors = (page, log) => log.filter(e => !(e.source === 'csp' && /^style-src(-elem)? blocked inline/.test(e.message) && (page.shots || []).some(w => e.at >= w.from && e.at <= w.to)));

/**
 * A fresh browser on the page.
 * @param {object} o ctx: context options; time; state: stored state (set once, not on reloads);
 *   root: the root font in px (iOS Dynamic Type: 17 L, 23 XXXL, 33 AX2); init: more init script
 */
// WebKit keeps a closed context's web and network processes until the browser exits (about 170 MB
// together; the looks part grew to 3 GB): a fresh browser (0.3 s) for each context, while none is open
let opened = 0;
async function open(o = {}) {
	if (WEBKIT && ++opened > 1 && !browser.contexts().length) {
		await browser.close();
		browser = await webkit.launch();
		opened = 1;
	}
	const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true, ...o.ctx };
	// profile: a browser of its own on that folder, with a disk cache as a real one has (a plain
	// context's worker in WebKit doesn't see the page's loads in the cache)
	const ctx = o.profile
		? await (WEBKIT ? webkit.launchPersistentContext(o.profile, opts) : chromium.launchPersistentContext(o.profile, { ...opts, executablePath: process.env.CHROME || undefined }))
		: await browser.newContext(opts);
	const page = ctx.pages()[0] || await ctx.newPage();
	const errors = [], missing = [], reqs = [];
	page.on('request', r => reqs.push(r.url()));
	page.on('response', r => { if (r.status() === 404) missing.push(r.url()); });
	// a load the page's own navigation cancels (a reload into a new release) is no failure
	page.on('requestfailed', r => { if (!/cancel/i.test((r.failure() || {}).errorText || '')) missing.push(r.url()); });
	page.on('console', m => {
		if (m.type() !== 'error') return;
		if (page.shooting && SHOT_CSP.test(m.text())) return;
		// the site's optional settings (local/config.json) are absent unless a site sets them; the
		// page's look at the server's sw.js fails where a test takes the server away or goes offline
		// (the page goes on without the answer)
		if (/^Failed to load resource/.test(m.text()) && missing.length && missing.every(u => /\/(local\/config\.json|sw\.js)$/.test(u))) return;
		errors.push(m.text());
	});
	// WebKit also reports a fetch that the page's own navigation cut off (a reload while the
	// explanations load) as "<url> due to access control checks.": for this server's own files
	// that can be nothing else (same origin, no access control), so no failure either
	page.on('pageerror', e => {
		if (WEBKIT && e.message.includes(`${new URL(BASE).host}/`) && / due to access control checks\.$/.test(e.message)) return;
		errors.push(`pageerror ${e.message}`);
	});
	if (process.env.LOGS) page.on('console', m => console.log('  console:', m.text()));
	if (process.env.NAVS) page.on('framenavigated', f => { if (f === page.mainFrame()) console.log(`  navigated ${new Date().toISOString()} ${f.url()}`); });
	await page.clock.install({ time: o.time || at(TODAY) });
	// a seeded state comes with this checkout's release, so no "Neue Version geladen." covers the shots
	if (o.state) await page.addInitScript(([s, v]) => { if (!localStorage.getItem('wortnest.state') && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('wortnest.state', s); localStorage.setItem('wortnest.release', `${v} dev`); } }, [o.state, VERSION]);
	// the root font as iOS would set it (before the page's script runs: readyState "interactive")
	if (o.root) await page.addInitScript(px => { document.addEventListener('readystatechange', () => { document.documentElement.style.fontSize = `${px}px`; }, { once: true }); }, o.root);
	if (o.init) await page.addInitScript(o.init);
	for (const [url, fn] of o.route || []) await page.route(url, fn);
	await page.goto(o.url || BASE);
	await ready(page);
	return { ctx, page, errors, reqs, missing };
}
const ready = page => page.waitForFunction(() => window.__wortnest && window.__wortnest.view && (window.__wortnest.game() || ['end', 'over', 'intro'].includes(window.__wortnest.view()) || /^Das erste Rätsel/.test(document.getElementById('msg').textContent)), null, { timeout: 8000 }).catch(() => check(false, 'the page is ready within 8 s'));
/** the page goes behind another app or tab, and comes back */
const hide = (page, hidden) => page.evaluate(h => {
	Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
	Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
	document.dispatchEvent(new Event('visibilitychange'));
}, hidden);
const W = page => page.evaluate(() => {
	const G = window.__wortnest.game();
	return G && { puzzle: G.puzzle, date: G.date, found: G.found.slice(), bonus: G.bonus.slice(), targets: G.p.targets, bonusList: G.p.bonus, letters: G.p.letters, edges: G.p.edges, hints: G.hints, hintW: G.hintW, hintK: G.hintK, pausedBy: G.pausedBy, solved: G.solved, replay: G.replay, startedAt: G.startedAt, tries: G.tries, events: G.events };
});
const xy = (page, i, intro) => page.evaluate(([i, intro]) => (intro ? window.__wortnest.intro() : window.__wortnest).tileXY(i), [i, intro]);
async function drag(page, path, intro = false) {
	const [x0, y0] = await xy(page, path[0], intro);
	await page.mouse.move(x0, y0);
	await page.mouse.down();
	for (const i of path.slice(1)) { const [x, y] = await xy(page, i, intro); await page.mouse.move(x, y, { steps: 4 }); }
	await page.mouse.up();
	await page.clock.runFor(520);	// the flash
}
async function tapPath(page, path, intro = false) {
	for (const i of [...path, path.at(-1)]) { const [x, y] = await xy(page, i, intro); await page.mouse.click(x, y); await page.waitForTimeout(30); }
	await page.clock.runFor(520);
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return !e.closest('[hidden]') && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const txt = (page, sel) => page.evaluate(s => (document.querySelector(s) || {}).textContent || '', sel);
/**
 * Teilen on the end screen, with the share sheet stood in for: 'ok' takes the text, 'fail' throws
 * (the clipboard, also stood in for, gets it), 'abort' is the player closing the sheet.
 * Returns the text that went out, '' for none.
 */
async function shares(page, how) {
	await page.evaluate(h => {
		const t = document.getElementById('toast'); t.hidden = true;
		window.__out = '';
		Object.defineProperty(navigator, 'share', { configurable: true, value: async d => {
			if (h === 'ok') { window.__out = d.text; return; }
			throw new DOMException('no', h === 'abort' ? 'AbortError' : 'NotAllowedError');
		} });
		Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async s => { window.__out = s; } } });
	}, how);
	await page.click('#bShare');
	await page.waitForTimeout(50);
	return page.evaluate(() => window.__out);
}
const view = page => page.evaluate(() => window.__wortnest.view());
/**
 * The Archiv's calendar, the sheet open: the month it opened on, and every month's playable days,
 * oldest first ({ day, label, ok, cur }); it ends on the last month.
 */
async function calendar(page) {
	const opened = await txt(page, '.mnav h3');
	while (await page.$('.mnav .prev:not([disabled])')) await page.click('.mnav .prev');
	const days = [];
	for (;;) {
		days.push(...await page.$$eval('#month .cd[data-day]', b => b.map(x => ({ day: x.dataset.day, label: x.getAttribute('aria-label') || '', ok: x.classList.contains('ok'), cur: x.classList.contains('cur') }))));
		if (!(await page.$('.mnav .next:not([disabled])'))) break;
		await page.click('.mnav .next');
	}
	return { opened, days };
}
const labelOf = (cal, d) => (cal.days.find(x => x.day === d) || {}).label || '';

/** a word along the board's lines that is no word (for "Nicht in der Wortliste") */
function nonsense(st) {
	const adj = Array.from({ length: 16 }, () => []);
	for (const [a, b] of st.edges) { adj[a].push(b); adj[b].push(a); }
	const words = new Set([...Object.keys(st.targets), ...st.bonusList]);
	for (let s = 0; s < 16; s++) for (const a of adj[s]) for (const b of adj[a]) if (b !== s) for (const c of adj[b]) {
		if (c === s || c === a) continue;
		const p = [s, a, b, c];
		const w = p.map(i => st.letters[i]).join('');
		const usable = Object.values(st.targets).some(t => t.paths.some(q => q.includes(s))) && [s, a, b, c].every((i, k, arr) => !k || Object.values(st.targets).some(t => t.paths.some(q => q.some((x, j) => j && ((q[j - 1] === arr[k - 1] && x === i) || (q[j - 1] === i && x === arr[k - 1]))))));
		if (!words.has(w) && usable) return p;
	}
	return null;
}
function bonusPath(st) {
	const adj = Array.from({ length: 16 }, () => []);
	for (const [a, b] of st.edges) { adj[a].push(b); adj[b].push(a); }
	// the lines still there: those of the words not yet found
	const lines = new Set(Object.entries(st.targets).filter(([w]) => !st.found.includes(w)).map(([, t]) => t).flatMap(t => t.paths.flatMap(q => q.slice(1).map((x, j) => `${Math.min(x, q[j])}-${Math.max(x, q[j])}`))));
	for (const w of st.bonusList) {
		const dfs = (path) => {
			if (path.length === w.length) return path;
			for (const j of path.length ? adj[path.at(-1)] : [...Array(16).keys()]) {
				if (path.includes(j) || st.letters[j] !== w[path.length]) continue;
				if (path.length && !lines.has(`${Math.min(j, path.at(-1))}-${Math.max(j, path.at(-1))}`)) continue;
				const r = dfs([...path, j]); if (r) return r;
			}
			return null;
		};
		const p = dfs([]); if (p) return { w, p };
	}
	return null;
}
const overlap = (list) => { for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const p = list[a], q = list[b]; if (p.x < q.r - 0.5 && q.x < p.r - 0.5 && p.y < q.b - 0.5 && q.y < p.b - 0.5) return `${p.n} / ${q.n}`; } return ''; };
const boxes = (page, sel) => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => !e.closest('[hidden]') && e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, r: b.right, b: b.bottom, n: e.id || (typeof e.className === 'string' ? e.className : '') || e.tagName }; }), sel);
const box = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e || e.closest('[hidden]')) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; }, sel);
/** the board's letters from top to bottom: the word bar and the nest reach into the empty edge round them */
const letters = async page => { const t = await boxes(page, '#board .tile circle'); return { y: Math.min(...t.map(b => b.y)), b: Math.max(...t.map(b => b.b)) }; };
/**
 * What is wrong with the end screen as it stands: something past the screen's edges, a text cut or
 * outside its button or card, two parts on top of each other; '' when nothing is. (The nest's
 * drawing reaches past its box, which clips it: the box counts.)
 */
const endFaults = page => page.evaluate(() => {
	const W = document.documentElement.clientWidth, bad = [];
	const all = s => [...document.querySelectorAll(s)].filter(e => !e.closest('[hidden]') && e.getClientRects().length);
	const name = e => `${e.id || e.getAttribute('class') || e.tagName} "${e.textContent.trim().slice(0, 14)}"`;
	if (document.documentElement.scrollWidth > W) bad.push(`sideways ${document.documentElement.scrollWidth - W}`);
	for (const e of all('#end *')) {
		if (e.closest('.enest svg.nest')) continue;
		const b = e.getBoundingClientRect();
		if (b.width && (b.right > W + 1 || b.left < -1)) bad.push(`${name(e)} from ${Math.round(b.left)} to ${Math.round(b.right)}`);
		if (e.clientWidth && getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) bad.push(`${name(e)} cut`);
	}
	for (const e of all('#end .chip, #end .scard, #end .st, #end .btn, #end .gcard, #end .rarecard, #eCmp')) {
		const b = e.getBoundingClientRect(), t = document.createRange();
		t.selectNodeContents(e);
		if ([...t.getClientRects()].some(x => x.width && (x.left < b.left - 1 || x.right > b.right + 1 || x.top < b.top - 3 || x.bottom > b.bottom + 3))) bad.push(`${name(e)}: its text outside`);
	}
	const parts = all('#end h2, #eTitle, #eTime, .enest, #eTiles .st, #end .btn, #eCmp, #eWhy, #eDots, #end .ends, #end .chip, .gcard, .rarecard, .scard, #eNote');
	for (const list of [parts, all('.scard .sl, .scard .sv')]) list.forEach((e, i) => {
		const a = e.getBoundingClientRect();
		for (const f of list.slice(i + 1)) {
			const b = f.getBoundingClientRect();
			if (a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) bad.push(`${name(e)} on ${name(f)}`);
		}
	});
	return bad.slice(0, 4).join(', ');
});
/** the end screen with all it can unfold at once: the line's reason, a found word's card, a missed word's */
const unfold = page => page.evaluate(() => {
	if (document.getElementById('eWhy').hidden) document.getElementById('eCmp').click();
	for (const s of ['#eFound .chip.b', '#eExtra .chip']) { const b = [...document.querySelectorAll(s)].at(-1); if (b && !b.classList.contains('sel')) b.click(); }
});
const sideways = page => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// ---------- looks (done means 10): three screens, light and dark, three text sizes ----------
const TOKENS = { light: { bg: 'rgb(244, 241, 234)', accent: '#8a5a2b' }, dark: { bg: 'rgb(24, 22, 19)', accent: '#d7a56e' } };
const SIZES = [[17, 'L'], [23, 'XXXL'], [33, 'AX2']];
if (part('looks')) for (const [w, h] of [[390, 844], [820, 1180], [1180, 820]].filter(([w]) => slice(w))) for (const scheme of ['light', 'dark']) for (const [root, sz] of SIZES) {
	const phone = w < 500;
	const tag = `${w}x${h} ${scheme} ${sz}`;
	const ctxo = { viewport: { width: w, height: h }, colorScheme: scheme, isMobile: phone, hasTouch: true };
	const shoot = scheme === 'light' || root === 17;
	// the game
	{
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith() });
		const f = await page.evaluate(() => {
			const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
			const cs = getComputedStyle(document.documentElement);
			const t = document.querySelector('.tile text'), c = document.querySelector('.tile circle');
			return {
				board: r('svg.board'), hdr: r('.hdr'), gbar: r('.gbar'), word: r('.wordbar'), left: r('#left'), status: r('.status'),
				innerH: innerHeight, rootPx: parseFloat(cs.fontSize),
				bg: getComputedStyle(document.body).backgroundColor, accent: cs.getPropertyValue('--accent').trim(),
				fs: +t.getAttribute('font-size'), cr: +c.getAttribute('r'), lockMeta: !!document.querySelector('meta[name="darkreader-lock"]'),
			};
		});
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		check((await sideways(page)) <= 0, `${tag}: no sideways scrolling`);
		const hk = await boxes(page, '.hdr > .ib, .name > .mark, .nt > *'), gk = await boxes(page, '.gbar > :not(.gl), .gl > *');
		const o1 = overlap(hk), o2 = overlap(gk);
		check(!o1 && !o2 && Math.max(...hk.map(b => b.r)) <= w + 0.5, `${tag}: the header fits, header and game bar: nothing overlaps`, o1 || o2);
		const lets = await letters(page);
		// upright one column; on its side (1180x820) a book: the board right of the column (ipad slice)
		if (w < h) check(f.hdr.b <= f.gbar.y + 0.5 && f.gbar.b <= f.word.y + 0.5 && f.word.b <= lets.y + 0.5 && (await box(page, '#msg')).b <= lets.y + 0.5 && lets.b <= f.status.y + 0.5, `${tag}: header, game bar, word bar, the board's letters, status stacked without overlap`, `word bar to ${f.word.b.toFixed(1)}, letters ${lets.y.toFixed(1)} to ${lets.b.toFixed(1)}, status from ${f.status.y.toFixed(1)}`);
		else check(f.hdr.b <= f.gbar.y + 0.5 && f.gbar.b <= f.word.y + 0.5 && f.word.b <= f.status.y + 0.5 && Math.max(f.hdr.r, f.gbar.r, f.word.r, f.status.r) <= f.board.x - 8, `${tag}: header, game bar, word bar, status stacked, the board beside them`);
		if (root === 17) check(f.word.y >= 0 && f.board.b <= f.innerH && f.left.b <= f.innerH, `${tag}: word bar, board and "Noch … Wörter" without scrolling`, `board to ${Math.round(f.board.b)}, Noch to ${Math.round(f.left.b)} of ${f.innerH}`);
		check(f.board.w >= Math.min(300, w - 40), `${tag}: the board is big enough to play`, `${Math.round(f.board.w)} px`);
		const s = Math.max(1, root / 17);
		check(Math.abs(f.rootPx - root) < 0.5 && Math.abs(f.fs - 34 * Math.min(1.35, s)) < 0.1 && Math.abs(f.cr - 34 * Math.min(1.15, s)) < 0.1, `${tag}: letters grow to 1.35, circles to 1.15`, `font ${f.fs}, r ${f.cr}`);
		check(f.bg === TOKENS[scheme].bg && f.accent === TOKENS[scheme].accent && f.lockMeta, `${tag}: Bernstein's tokens, darkreader-lock`);
		if (shoot) await shot(page, { path: `${SHOTS}/play-start-${w}-${scheme}-${sz}.png` });
		await page.click('#pausecard');
		check(await vis(page, '#board') && !(await vis(page, '#pausecard')), `${tag}: "Start" uncovers the board`);
		if (shoot) await shot(page, { path: `${SHOTS}/play-${w}-${scheme}-${sz}.png` });
		for (const sh of ['settings', 'archive', 'help']) {
			await page.click(`.hdr [data-open="${sh}"], .gbar [data-open="${sh}"]`);
			await page.waitForTimeout(60);
			const b = await page.evaluate(() => { const e = document.querySelector('.sheet'); const r = e.getBoundingClientRect(); return { r: r.right, sw: e.scrollWidth, cw: e.clientWidth }; });
			const inner = overlap(await boxes(page, '.sheet .top > *, .sheet .two > *'));
			check(b.r <= w + 0.5 && b.sw <= b.cw && !inner, `${tag}: sheet ${sh} fits`, inner);
			if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/sheet-${sh}-${w}-${scheme}-${sz}.png` });
			await page.click('[data-close]');
		}
		await ctx.close();
	}
	// the end screen, as it opens and all unfolded
	{
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith([TODAY]) });
		check(await view(page) === 'end', `${tag}: a solved day opens on its end screen`);
		const tiles = overlap(await boxes(page, '#eTiles .st, #end > .btns .btn'));
		check(!tiles && (await sideways(page)) <= 0, `${tag}: end screen fits`, tiles);
		if (shoot) await shot(page, { path: `${SHOTS}/end-${w}-${scheme}-${sz}.png`, fullPage: true });
		const f0 = await endFaults(page);
		await unfold(page);
		const f1 = await endFaults(page);
		check(!f0 && !f1 && (await page.$$('#end .gcard')).length === 2, `${tag}: its words and their cards fit`, f0 || f1);
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/end-words-${w}-${scheme}-${sz}.png`, fullPage: true });
		check(!errors.length, `${tag}: end screen without errors`, errors.join(' | '));
		await ctx.close();
	}
	// the first run (iPhone: the Home Screen step; else straight to the example)
	{
		const { ctx, page, errors } = await open({ ctx: { ...ctxo, userAgent: phone ? IPHONE : undefined }, root });
		check(await view(page) === 'intro' && (await sideways(page)) <= 0, `${tag}: first run fits`);
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/intro1-${w}-${scheme}-${sz}.png`, fullPage: true });
		if (phone) await page.click('[data-intro="play"]');
		const g = await box(page, '.guide'), bd = await box(page, '#tBoard'), lf = await box(page, '#tLeft');
		check(g && bd && lf && g.b <= bd.y + 0.5 && bd.b <= lf.y + 0.5 && (root > 17 || lf.b <= h), `${tag}: example: guide, board, "Noch …" stacked${root === 17 ? ', on one screen' : ''}`);
		const hk = await boxes(page, '.hdr > button, .name > .mark, .nt > *');
		check(!overlap(hk) && Math.max(...hk.map(b => b.r)) <= w + 0.5, `${tag}: example: header with "Überspringen" fits`, overlap(hk));
		if (shoot && root !== 23) await shot(page, { path: `${SHOTS}/intro2-${w}-${scheme}-${sz}.png`, fullPage: true });
		check(!errors.length, `${tag}: first run without errors`, errors.join(' | '));
		await ctx.close();
	}
}

// ---------- looks, a phone or an iPad on its side: the board right, the rest in a column beside it ----------
// land: 667x375 the small iPhone; 750x369 and 814x409 the 6.1" and 6.7" ones from the Home Screen
// (less the notch on both sides and the home bar). ipad: the 11" in Safari (1180x688) and from the
// Home Screen (1180x800), the mini the same (1133x630, 1133x744): a book, both in the middle
const LAND = { land: [[667, 375], [750, 369], [814, 409]], ipad: [[1180, 688], [1180, 800], [1133, 630], [1133, 744]] };
if (part('looks')) for (const sl of ['land', 'ipad'].filter(slice)) for (const [w, h] of LAND[sl]) for (const [root, sz] of sl === 'ipad' ? SIZES : SIZES.slice(0, 2)) {
	const pad = sl === 'ipad';
	const tag = `${w}x${h} ${sz}`;
	const ctxo = { viewport: { width: w, height: h }, isMobile: !pad, hasTouch: true };
	const column = '.hdr > .ib, .name > .mark, .nt > *, .gbar > :not(.gl), .gl > *, .wordbar, #left, .chips';
	{
		// a game; the last release seen an older one, so "Neue Version geladen." shows
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith(), init: () => localStorage.setItem('wortnest.release', '0.9 dev') });
		const b = await box(page, 'svg.board'), wb = await box(page, '.wordbar'), lf = await box(page, '#left');
		check((await sideways(page)) <= 0, `land ${tag}: no sideways scrolling`);
		const hk = await boxes(page, '.hdr > .ib, .name > .mark, .nt > *'), gk = await boxes(page, '.gbar > :not(.gl), .gl > *');
		check(!overlap(hk) && !overlap(gk), `land ${tag}: header and game bar: nothing overlaps`, overlap(hk) || overlap(gk));
		const right = Math.max(...(await boxes(page, column)).map(x => x.r));
		check(b && right <= b.x - 8, `land ${tag}: the board right of header, game bar, word bar and "Noch …"`, `column to ${Math.round(right)}, board from ${Math.round(b.x)}`);
		check(wb.y >= 0 && b.y >= 0 && b.b <= h + 0.5 && lf.b <= h + 0.5, `land ${tag}: word bar, the whole board and "Noch … Wörter" without scrolling`, `board ${Math.round(b.y)}-${Math.round(b.b)}, Noch to ${Math.round(lf.b)} of ${h}`);
		check(b.w >= 290, `land ${tag}: the board is big enough to play`, `${Math.round(b.w)} px`);
		if (pad) {
			// the board: 560 px, or the height less 64 px, or the width less the column (420 px x text size) and 64 px
			const k = Math.min(1.6, Math.max(1, root / 17)), want = Math.min(560, h - 64, w - 64 - 420 * k);
			const hd = await box(page, '.hdr');
			check(Math.abs(b.w - want) < 1 && Math.abs(b.y + b.h / 2 - h / 2) <= 8 && Math.abs(hd.x - (w - b.r)) < 1.5, `land ${tag}: a book: the board ${Math.round(want)} px, in the middle, the column and board in the middle across`, `board ${Math.round(b.w)} at ${Math.round(b.x)},${Math.round(b.y)}, column from ${Math.round(hd.x)}`);
			const wm = wb.y + wb.h / 2;
			check(Math.abs(wm - (b.y + b.h / 2)) <= b.h / 6, `land ${tag}: the word near the height of the board's middle`, `word bar ${Math.round(wm)}, board ${Math.round(b.y + b.h / 2)}`);
		}
		const pc = await box(page, '#pausecard');
		check(pc && Math.abs(pc.x - b.x) < 1 && Math.abs(pc.y - b.y) < 1 && Math.abs(pc.w - b.w) < 1 && Math.abs(pc.h - b.h) < 1, `land ${tag}: "Start" covers the board`);
		const ts = await box(page, '#toast');
		check(await vis(page, '#toast') && (await txt(page, '#toast')) === 'Neue Version geladen.' && ts.x >= 0 && ts.b <= h && ts.r <= b.x - 8, `land ${tag}: a toast under the column, clear of the board`, ts && `${Math.round(ts.x)}-${Math.round(ts.r)}`);
		if (pad) {
			const hd = await box(page, '.hdr');
			check(Math.abs((ts.x + ts.r) / 2 - (hd.x + hd.r) / 2) < 1.5, `land ${tag}: the toast in the middle under the column`, `toast ${Math.round(ts.x)}-${Math.round(ts.r)}, column ${Math.round(hd.x)}-${Math.round(hd.r)}`);
		}
		await shot(page, { path: `${SHOTS}/land-start-${w}x${h}-${sz}.png` });
		await page.click('#pausecard');
		check(await vis(page, '#board') && !(await vis(page, '#pausecard')), `land ${tag}: "Start" uncovers the board`);
		await page.click('#bRotate');
		// the turn (0.35 s) to its end: a fixed wait was too short with 8 WebKits at once, and a
		// board caught mid-turn has a larger box
		await page.waitForTimeout(450);
		await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {});
		const rb = await box(page, 'svg.board');
		check(Math.abs(rb.x - b.x) < 0.5 && Math.abs(rb.y - b.y) < 0.5 && Math.abs(rb.w - b.w) < 0.5, `land ${tag}: "Brett drehen" turns it where it is`, `board ${Math.round(rb.x)},${Math.round(rb.y)} ${Math.round(rb.w)} px, before ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)} px`);
		const st = await W(page), [word, t] = Object.entries(st.targets)[0];
		await drag(page, t.paths[0]);
		check((await W(page)).found.includes(word) && (await txt(page, '#chips')).includes(word), `land ${tag}: a word by drag on the board at the side`);
		await shot(page, { path: `${SHOTS}/land-play-${w}x${h}-${sz}.png` });
		for (const sh of ['settings', 'archive', 'help']) {
			await page.click(`.hdr [data-open="${sh}"], .gbar [data-open="${sh}"]`);
			await page.waitForTimeout(60);
			const s = await page.evaluate(() => { const e = document.querySelector('.sheet'); const r = e.getBoundingClientRect(); return { y: r.y, r: r.right, b: r.bottom, sw: e.scrollWidth, cw: e.clientWidth }; });
			const inner = overlap(await boxes(page, '.sheet .top > *, .sheet .two > *'));
			check(s.y >= 0 && s.r <= w + 0.5 && s.b <= h + 0.5 && s.sw <= s.cw && !inner, `land ${tag}: sheet ${sh} fits`, inner);
			if (root === 17 && sh === 'archive') await shot(page, { path: `${SHOTS}/land-sheet-${sh}-${w}x${h}.png` });
			await page.click('[data-close]');
		}
		check(!errors.length, `land ${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	{
		// the end screen stays one column; the day's Kopfnuss: its header in the column, a whole game by drag
		const { ctx, page, errors } = await open({ ctx: ctxo, root, state: stateWith([TODAY]) });
		check(await view(page) === 'end' && (await sideways(page)) <= 0 && !overlap(await boxes(page, '#eTiles .st, #end > .btns .btn')), `land ${tag}: the end screen fits`);
		if (root === 17) await shot(page, { path: `${SHOTS}/land-end-${w}x${h}-${sz}.png`, fullPage: true });
		await page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
		await page.clock.runFor(600);	// a player's second tap, not a double tap's
		await page.click('#bKn');
		await page.waitForFunction(() => { const G = window.__wortnest.game(); return G && G.p.kopfnuss; }, null, { timeout: 5000 }).catch(() => {});
		const b = await box(page, 'svg.board');
		const hk = await boxes(page, '.hdr > button:not([hidden]), .name > .mark, .nt > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		check(await view(page) === 'play' && (await txt(page, '#day')).startsWith('Kopfnuss · ') && !overlap(hk) && Math.max(...hk.map(x => x.r)) <= b.x - 8 && !cut, `land ${tag}: a Kopfnuss: the header with "Kopfnuss · …" (whole) beside the board`, overlap(hk));
		if (root === 17) await shot(page, { path: `${SHOTS}/land-kopfnuss-${w}x${h}.png` });
		// solved on each phone; of the iPads, whose boards differ little, on the first
		if (root === 17 && (!pad || LAND.ipad[0].join() === `${w},${h}`)) {
			await solveIt(page);
			check(await view(page) === 'end', `land ${tag}: a Kopfnuss solved by drag on the board at the side`);
		}
		check(!errors.length, `land ${tag}: end screen and Kopfnuss without errors`, errors.join(' | '));
		await ctx.close();
	}
	{
		// the example: its board right of the guide, the word and "Noch …"
		const { ctx, page, errors } = await open({ ctx: { ...ctxo, userAgent: pad ? undefined : IPHONE }, root });
		if (!pad) await page.click('[data-intro="play"]');
		const g = await box(page, '.guide'), bd = await box(page, '#tBoard'), lf = await box(page, '#tLeft');
		if (pad) check(g && bd && lf && g.y >= 0 && g.b <= bd.y + 0.5 && bd.b <= lf.y + 0.5 && (root > 17 || lf.b <= h + 0.5) && (await sideways(page)) <= 0, `land ${tag}: example: guide, board, "Noch …" stacked, as upright${root === 17 ? ', on one screen' : ''}`, bd && lf && `board ${Math.round(bd.w)}x${Math.round(bd.h)}, Noch to ${Math.round(lf.b)} of ${h}`);
		else check(g && bd && lf && g.y >= 0 && bd.b <= h + 0.5 && lf.b <= h + 0.5 && Math.max(g.r, lf.r) <= bd.x - 8 && (await sideways(page)) <= 0, `land ${tag}: example: guide and "Noch …" left of its board, on one screen`);
		await drag(page, [0, 1, 2, 3], true);
		check((await page.evaluate(() => window.__wortnest.intro().game().found)).includes('WORT'), `land ${tag}: example: WORT by drag`);
		if (root === 17) await shot(page, { path: `${SHOTS}/land-intro-${w}x${h}-${sz}.png` });
		check(!errors.length, `land ${tag}: example without errors`, errors.join(' | '));
		await ctx.close();
	}
}
// an iPad from the Home Screen: the page starts under the status bar, and iOS's frosted strip
// reaches about 36 px into it (a device screenshot, 2026-12-14): the header starts below it, on
// its side (the example and the book) and upright
if (part('looks') && slice('ipad')) for (const [w, h] of [[1180, 788], [820, 1148]]) {
	const home = () => Object.defineProperty(navigator, 'standalone', { get: () => true });
	for (const [what, state] of [['example', undefined], ['game', stateWith()]]) {
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, hasTouch: true }, state, init: home });
		const hd = await box(page, '.hdr');
		check(await view(page) === (state ? 'play' : 'intro') && hd && hd.y >= 36 && !errors.length, `land ${w}x${h} Home Screen: ${what}: the header clear of the frosted strip`, hd && `header at ${Math.round(hd.y)}`);
		if (state && w > h) { const b = await box(page, 'svg.board'); check(b.b <= h && b.w === 560, `land ${w}x${h} Home Screen: the book's board 560 px, on the screen`, `${Math.round(b.y)}-${Math.round(b.b)}`); }
		await ctx.close();
	}
}
// found words fill the chips under the nest: in the column beside the board (a desktop, an iPad on
// its side) the word bar and the nest keep their place and new chip lines grow downward; on a
// phone held upright the same. Three lines of chips, or every word but the last.
if (part('looks') && slice('grow')) for (const [w, h] of [[1440, 900], [1180, 820], [402, 874]]) {
	const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h } }, state: stateWith() });
	await page.click('#pausecard');
	const st = await W(page);
	const lines = () => page.evaluate(() => new Set([...document.querySelectorAll('#chips > *')].map(c => Math.round(c.getBoundingClientRect().top))).size);
	const where = async () => ({ wb: (await box(page, '.wordbar')).y, nest: (await box(page, '#nestBand')).y, board: (await box(page, 'svg.board')).y });
	const first = await where();
	const words = Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)).slice(0, -1);
	let moved = 0, k = 0;
	for (const [, t] of words) {
		await drag(page, t.paths[0]);
		await page.clock.runFor(1000);
		k++;
		const now = await where();
		moved = Math.max(moved, ...['wb', 'nest', 'board'].map(x => Math.abs(now[x] - first[x])));
		if (await lines() >= 3) break;
	}
	const n = await lines();
	if (w === 402) check(!(await vis(page, '#bStop')), 'land grow: a first game has no "Beenden"');
	check(n >= 2 && moved < 0.5 && !errors.length, `land grow ${w}x${h}: ${k} words, ${n} lines of chips: word bar, nest and board still`, `moved ${moved.toFixed(1)} px`);
	const ch = await boxes(page, '#chips > *'), ft = await box(page, '#foot');
	check(ft.y >= Math.max(...ch.map(c => c.b)), `land grow ${w}x${h}: the foot under the chips`, `foot ${Math.round(ft.y)}, chips to ${Math.round(Math.max(...ch.map(c => c.b)))}`);
	await shot(page, { path: `${SHOTS}/grow-${w}x${h}.png` });
	await ctx.close();
}
// a short window narrower than 560 px: one column, the board under the word bar
if (part('looks') && slice('land')) {
	const { ctx, page } = await open({ ctx: { viewport: { width: 540, height: 400 } }, state: stateWith() });
	const wb = await box(page, '.wordbar'), b = await letters(page);
	check(b.y >= wb.b - 0.5 && (await sideways(page)) <= 0, 'land 540x400: one column, the board under the word bar');
	await ctx.close();
}

// ---------- play (done means 6, 12): a whole game by finger, 390 px, touch ----------
let backupFile = null, reportFile = null;
// (Chromium forgets the emulated touch points after a reload: they're set here)
const TOUCH = () => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });
if (part('play')) {
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light', isMobile: true, hasTouch: true }, state: stateWith(), init: TOUCH });
	let st = await W(page);
	check(st && st.date === TODAY, 'play: today\'s puzzle by the Berlin date', st && st.date);
	check(!!SPEC(TODAY) && await page.evaluate(() => getComputedStyle(document.getElementById('word'), '::before').content) === `"\u2605 ${SPEC(TODAY)} \u2605"`, 'play: today, a special day (4. Advent), its name in the empty word slot', SPEC(TODAY));
	check((await txt(page, '#ctime')) === '0:00' && !st.startedAt, 'play: the clock waits for the start');
	check(await vis(page, '#pausecard') && (await txt(page, '#pausecard b')) === 'Start' && !(await vis(page, '#board')), 'play: a new board is covered: "Start", the letters hidden');
	await page.clock.runFor(5000);
	check((await txt(page, '#ctime')) === '0:00' && !(await W(page)).startedAt, 'play: covered, the clock stands');
	await page.click('#pausecard');
	st = await W(page);
	check(!!st.startedAt && !(await vis(page, '#pausecard')) && (await txt(page, '#msg')).includes('Zieh den Finger'), 'play: tapping "Start" uncovers the board and starts the clock; the how-to line stays');
	await page.clock.runFor(2000);
	check((await txt(page, '#ctime')) !== '0:00', 'play: the clock runs from the start tap');
	check(!(await page.evaluate(() => !!document.querySelector('#bBackup, #dot, #pop'))), 'play: no Backup in the header');
	const words = Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1));
	const nn = nonsense(st), nnWord = nn && nn.map(i => st.letters[i]).join('');
	if (nn) {
		await drag(page, nn);
		check((await txt(page, '#msg')).includes('Nicht in der Wortliste'), 'play: a word not in the list says so');
		check(!(await page.evaluate(() => !!document.querySelector('.claim'))) && !(await page.evaluate(() => document.body.textContent.includes('Ist doch ein Wort'))), 'play: no "Ist doch ein Wort"');
	} else check(false, 'play: found a nonsense path to try');
	const [w1, t1] = words[0];
	await drag(page, t1.paths[0]);
	st = await W(page);
	check(st.found.includes(w1), `play: sliding ${w1} finds it`);
	check((await txt(page, '#left')).includes(`Noch ${words.length - 1}`), 'play: "Noch n Wörter" counts down');
	const [w2, t2] = words.find(([w]) => !st.found.includes(w));
	await tapPath(page, t2.paths[0]);
	st = await W(page);
	check(st.found.includes(w2) && st.events.some(e => e.ty === 'word' && e.w === w2 && e.tap), `play: tapping ${w2} letter by letter, the last again, finds it`);
	const bp = bonusPath(st);
	if (bp) {
		await drag(page, bp.p);
		st = await W(page);
		check(st.bonus.includes(bp.w) && (await txt(page, '#msg')).includes('−10 s'), `play: bonus word ${bp.w}, −10 s`);
		await page.clock.runFor(300);
		const shown = await txt(page, '#ctime');
		check(/^−0:0\d$/.test(shown) && shown !== '−0:00', 'play: the bonus word ahead of the time played: the clock shows it under 0', shown);
	} else check(false, 'play: a bonus word to trace');
	await page.click('#bHint');
	st = await W(page);
	check(st.hintW && (await page.evaluate(() => document.querySelectorAll('.tile.h').length)) === 1 && (await txt(page, '#word')).startsWith(st.hintW[0]), `play: the hint shows ${st.hintW}'s first letter`);
	await page.click('#bRotate');
	await page.waitForTimeout(400);
	const [w3, t3] = words.find(([w]) => !st.found.includes(w));
	await drag(page, t3.paths[0]);
	st = await W(page);
	check(st.found.includes(w3) && st.events.some(e => e.ty === 'rotate'), `play: after a quarter turn ${w3} still traces`);
	await page.click('#clock');
	check(await vis(page, '#pausecard'), 'play: tapping the clock pauses and covers the board');
	const t0 = await txt(page, '#ctime');
	await page.clock.runFor(5000);
	check((await txt(page, '#ctime')) === t0, 'play: the clock stands while paused');
	await page.click('#pausecard');
	await page.click('.gbar [data-open="archive"]');
	check((await W(page)).pausedBy === 'menu', 'play: opening a sheet pauses');
	const cal = await calendar(page), days = cal.days.map(d => d.day);
	check(cal.opened === monthGrid(TODAY.slice(0, 7)).title && days[0] === '2026-12-12' && days.at(-1) === TODAY && days.length === 9, 'play: the Archiv opens on today\'s month and holds the days reached only', `${cal.opened}: ${days.join(',')}`);
	const stars = await page.$$eval('.cal .cd.spec', b => b.map(x => x.dataset.day));
	check(stars.join() === days.filter(SPEC).join(), 'play: the Archiv stars the special days, only them', stars.join());
	await page.click('[data-close]');
	check(!(await W(page)).pausedBy, 'play: back from the sheet the game goes on by itself');
	await page.reload();
	await ready(page);
	st = await W(page);
	check(st.found.includes(w1) && st.found.includes(w3) && !!st.pausedBy && await view(page) === 'play', 'play: after a reload the game is there, paused, no first run', st.pausedBy);
	await page.click('#pausecard');
	for (const [w, t] of words) if (!(await W(page)).found.includes(w) && !(await W(page)).solved) await drag(page, t.paths[0]);
	await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
	check(await vis(page, '#end'), 'play: solved, the end screen shows');
	const tiles = await page.$$eval('#eTiles .st', t => t.map(x => `${x.querySelector('.v').textContent} ${x.querySelector('.k').textContent}`));
	check(JSON.stringify(tiles) === JSON.stringify([`${words.length} Wörter`, '1 Tipp', '1 Tag Serie']), 'end: Wörter, Tipp, Tage Serie (variant A)', tiles.join(' | '));
	const chips = await page.$$eval('#eFound .chip', c => c.length);
	check(chips === words.length + 1, 'end: the words found as chips, the Extrawort too', String(chips));
	check((await txt(page, '#eTitle')) === 'Gelöst in' && /^\d+:\d\d$/.test(await txt(page, '#eTime')), 'end: "Gelöst in" and the time');
	check(await vis(page, '#end [data-open="archive"]') && await vis(page, '#bShare') && await vis(page, '#bAgain') && (await txt(page, '#bAgain')) === 'Wiederholen' && (await page.getAttribute('#bShare', 'aria-label')) === 'Teilen' && !(await page.$('#bNext, #bKnSkip')), 'end: Archiv, Wiederholen, Teilen (its icon), no Nächstes');
	check(await page.evaluate(() => { const r = [...document.querySelectorAll('#end .btns.acts .btn')].map(b => b.getBoundingClientRect()); return r.length === 3 && r.every(x => Math.abs(x.top - r[0].top) < 1) && r[0].left < r[1].left && r[1].left < r[2].left; }), 'end: Archiv, Wiederholen and Teilen side by side on one line');
	check(await vis(page, '#eKn') && (await txt(page, '#eKnDay')) === `vom ${longDate(TODAY)}` && (await txt(page, '#bKn')) === 'Kopfnuss spielen', 'end: the day\'s Kopfnuss card under them', await txt(page, '#eKn'));
	check(await shares(page, 'ok') === `Wortnest, ${shareDay(TODAY)}\n\u{1FABA}\u26A1 Nest gebaut in ${await txt(page, '#eTime')}, 1 Tipp\n${CANON}`, 'end: Teilen: the share sheet gets the badges (a hint, faster than expected), the day, the time, the hints and the public address (not the server it ran on)');
	check(await shares(page, 'fail') === `Wortnest, ${shareDay(TODAY)}\n\u{1FABA}\u26A1 Nest gebaut in ${await txt(page, '#eTime')}, 1 Tipp\n${CANON}` && (await txt(page, '#toast')) === 'Kopiert.', 'end: Teilen: the sheet fails, the text goes onto the clipboard, "Kopiert."');
	check(await shares(page, 'abort') === '' && !(await vis(page, '#toast')), 'end: Teilen: the sheet closed by the player: nothing else');
	check(/schneller$/.test(await txt(page, '#eCmp')), 'end: the flash in Teilen agrees with the line over the Zeitstrahl: "schneller"', await txt(page, '#eCmp'));
	{
		// by active time: the bonus word's 10 s off the clock is no faster search
		const s = await page.evaluate(() => Object.values(window.__wortnest.state().solves)[0]);
		const cmp = await txt(page, '#eCmp'), order = await page.$$eval('#eFound .chip', c => c.map(x => x.dataset.gloss)), dots = await page.$$eval('#eDots i', d => d.map(x => [x.dataset.w, parseFloat(x.style.left)]));
		check(s.active > s.ms && cmp.startsWith(`Spielzeit ${fmt(s.active)} · erwartet `) && (await txt(page, '#eEnd')) === fmt(s.active), 'end: the line and the Zeitstrahl count the Spielzeit (active time)', `${cmp} | ${s.ms} ${s.active}`);
		const by = Object.entries(s.activeAt || {}).sort((a, b) => a[1] - b[1]).map(x => x[0]);
		check(by.length === words.length + 1 && s.bonus.length === 1 && s.bonus[0] in s.activeAt && order.join() === by.join(), 'end: the bonus word\'s time is kept like the others\', the chips stand in the order found', order.join());
		check(dots.map(d => d[0]).join() === by.join() && dots.every(([w, x]) => Math.abs(x - 100 * s.activeAt[w] / s.active) < 0.1), 'end: a dot for each on the Zeitstrahl, at its time', JSON.stringify(dots.at(-1)));
	}
	check(!(await vis(page, '#eNote')) && !(await page.evaluate(() => document.body.textContent.includes('kein Ziel'))), 'end: a first solve without a replay\'s note, no "kein Ziel"');
	await shot(page, { path: `${SHOTS}/end-played-390.png`, fullPage: true });
	const endText = () => page.evaluate(() => ['#end section:has(#eFound)', '#eSpecial', '#eMissed'].map(s => document.querySelector(s).innerText).join('\n'));
	const before = await endText();
	await page.reload();
	await ready(page);
	check(await view(page) === 'end' && (await endText()) === before && (await page.$$('#eDots i')).length === words.length + 1, 'end: reloaded, the same words and times');
	const solvedMs = await page.evaluate(() => Object.values(window.__wortnest.state().solves)[0].ms);
	await page.click('#bAgain');
	st = await W(page);
	check(st && st.replay && !st.solved && st.found.length === 0, 'end: "Wiederholen" starts it afresh, as a replay');
	// Beenden: a replay ends unfinished, the first solve's end screen back; Rückgängig undoes it
	await page.click('#pausecard');
	await drag(page, words[0][1].paths[0]);
	check(await vis(page, '#bStop') && (await page.getAttribute('#bStop', 'aria-label')) === 'Beenden', 'end: a replay shows "Beenden" beside the hint');
	await page.click('#bStop');
	check(await view(page) === 'end' && !(await txt(page, '#eTitle')).startsWith('Wiederholung') && !Object.keys(await page.evaluate(() => window.__wortnest.state().current)).length && (await txt(page, '#toast')).startsWith('Wiederholung beendet.'), 'end: "Beenden" drops the replay, the first solve\'s end screen, a toast');
	await page.click('#toast [data-act="toast"]');
	st = await W(page);
	check(await view(page) === 'play' && st && st.replay && st.found.length === 1, 'end: its Rückgängig puts the replay back where it was');
	await page.click('#pausecard');
	for (const [, t] of words) await drag(page, t.paths[0]);
	await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
	check((await txt(page, '#eTitle')).startsWith('Wiederholung'), 'end: the replay ends as "Wiederholung"');
	check(!(await vis(page, '#bShare')), 'end: a replay offers no Teilen');
	check((await txt(page, '#eNote')).startsWith('Wiederholung: zählt nicht') && await vis(page, '#eNote') && (await page.$$('#eDots i')).length === words.length && (await page.$$('.scard')).length === 3, 'end: a replay has its own words and times, and says it doesn\'t count', await txt(page, '#eNote'));
	const after = await page.evaluate(() => { const s = window.__wortnest.state(); return { n: Object.keys(s.solves).length, ms: Object.values(s.solves)[0].ms }; });
	check(after.n === 1 && after.ms === solvedMs, 'end: the replay counts for neither stats nor the factor');
	await page.click('#end [data-open="archive"]');
	await page.click('[data-day="2026-12-19"]');
	st = await W(page);
	check(st.date === '2026-12-19' && (await txt(page, '#day')).includes('Archiv'), 'play: an archive day opens');
	// help: the example again, the inspiration
	await page.click('.hdr [data-open="help"]');
	check(await vis(page, '[data-act="example"]') && await page.$$eval('#sheet .ver', x => x.length) === 0 && /^(?:Version )?\d/.test(await txt(page, '#foot')), 'help: "Probierrätsel noch einmal"; the version only in the page\'s foot');
	const credit = await page.evaluate(() => { const a = document.querySelector('.sheet a[href^="https://pzlgames.com/"]'); return a && { t: a.closest('p').textContent, rel: a.rel }; });
	check(credit && credit.t.includes('Zanagrams') && credit.rel.includes('noreferrer'), 'help: names Zanagrams by PZL games, linked without a referrer', credit && credit.t);
	await page.click('[data-close]');
	// settings: hide time, backup; no vibration
	await page.click('.hdr [data-open="settings"]');
	check(!(await page.$('#sVib')) && !(await txt(page, '.sheet')).includes('Vibration') && await vis(page, '.sheet [data-act="export"]') && await vis(page, '.sheet [data-act="import"]'), 'settings: no Vibration; Backup Exportieren and Importieren');
	check((await txt(page, '#sLast')).startsWith('Noch nicht gesichert.'), 'settings: "Noch nicht gesichert." before the first export');
	await page.click('#sHide');
	await page.fill('#sFile', 'mein-netz-{date}');
	check((await txt(page, '#sFileOut')) === 'mein-netz-2026-12-20.json', 'settings: the backup file name from the setting');
	await page.click('[data-close]');
	check(!(await vis(page, '#ctime')), 'settings: "Zeit ausblenden": a pause button instead of the clock');
	const [, t4] = Object.entries(st.targets)[0];
	await drag(page, t4.paths[0]);
	for (const [, t] of Object.entries(st.targets)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
	await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
	check(await vis(page, '#end') && (await txt(page, '#eTime')) === 'Gelöst!' && (await txt(page, '#eTitle')) === '', 'settings: hidden time: "Gelöst!" instead of the time');
	await unfold(page);
	await page.click('#eFound .chip');
	check(!(await vis(page, '#eCmp')) && !(await vis(page, '#eLine')) && !(await vis(page, '#eSpecial')) && await vis(page, '#eWord .gcard') && await vis(page, '#eMissedWord .gcard') && !/\d:\d\d/.test(await endText()), 'settings: hidden time: no line, no Zeitstrahl, no Besondere Wörter; the words and their meanings without times');
	check(await shares(page, 'ok') === `Wortnest, ${shortDay('2026-12-19')}\n\u{1FABA}\u2728 Nest gebaut, ohne Tipp\n${CANON}`, 'settings: hidden time: Teilen without the time and the flash');
	await shot(page, { path: `${SHOTS}/end-hidden-390.png`, fullPage: true });
	await page.click('.hdr [data-open="settings"]');
	const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="export"]')]);
	check(dl.suggestedFilename() === 'mein-netz-2026-12-20.json', 'backup: export from Settings with the set file name', dl.suggestedFilename());
	backupFile = `${SHOTS}/${dl.suggestedFilename()}`;
	await dl.saveAs(backupFile);
	check((await txt(page, '#sLast')).startsWith('Zuletzt gesichert: 20.12.2026,'), 'backup: Settings says when it was last saved', await txt(page, '#sLast'));
	const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
	reportFile = `${SHOTS}/${dr.suggestedFilename()}`;
	await dr.saveAs(reportFile);
	const rep = JSON.parse(readFileSync(reportFile, 'utf8'));
	check(rep.app === 'wortnest' && rep.kind === 'debug-report' && dr.suggestedFilename() === 'wortnest-debug-2026-12-20.json', 'report: saved as wortnest-debug-<date>.json');
	check(rep.games.length >= 3 && rep.rejected.length === 1 && rep.rejected[0].w === nnWord && !('claims' in rep) && !('strikes' in rep), 'report: the rejected word, no claims or strikes', JSON.stringify(rep.rejected));
	check(rep.settings.hideTime === true && !('vibration' in rep.settings) && !('details' in rep.settings) && rep.build.version === VERSION && !('haptics' in rep.env) && rep.intro === INTRO, 'report: settings, version, first run; no vibration');
	// the one error logged is the share sheet that "end: Teilen" made fail on purpose
	const repErrors = ownErrors(page, rep.errors);
	check(repErrors.length === 1 && repErrors[0].source === 'share', 'report: no errors logged but the failed share sheet', JSON.stringify(repErrors));
	await page.click('[data-close]');
	check(!errors.length, 'play: no errors in the console', errors.join(' | '));
	await ctx.close();
}

// ---------- word explanations: the sheet in play, the card after the solve ----------
const glossOf = page => page.evaluate(() => window.__wortnest.gloss());
const glossDone = page => page.waitForFunction(() => { const g = window.__wortnest.gloss(); return g.files && g.done >= g.files; }, null, { timeout: 8000 }).then(() => true, () => false);
// WebKit applies only -webkit-user-select (its userSelect stays "auto"); the page sets both
const userSelect = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); if (!e) return ''; const c = getComputedStyle(e); return c.webkitUserSelect || c.userSelect; }, sel);
/** a game of today with its first (shortest) word found; route: Playwright routes for the gloss files;
 * desktop: no phone emulation (classic scrollbars) */
async function glossGame(o = {}) {
	// a route doesn't see what the service worker fetches: once it controls the page, the files would
	// come anyway, depending on which is first. So no worker where a route takes files away
	const r = await open({ ctx: { colorScheme: o.scheme || 'light', isMobile: !o.desktop, hasTouch: !o.desktop, ...(o.viewport && { viewport: o.viewport }), ...(o.route && { serviceWorkers: 'block' }) }, state: stateWith(), init: TOUCH, route: o.route, root: o.root });
	await r.page.click('#pausecard');
	const st = await W(r.page);
	const words = Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1));
	await drag(r.page, words[0][1].paths[0]);
	await r.page.clock.runFor(100);
	return { ...r, words, w1: words[0][0] };
}
if (part('gloss') && slice('main')) {
	const { ctx, page, errors, reqs, words, w1 } = await glossGame();
	check(await glossDone(page), 'gloss: the files come', JSON.stringify(await glossOf(page)));
	const order = reqs.map(u => (/\/puzzles\/batch-/.test(u) ? 'b' : /\/puzzles\/gloss-/.test(u) ? 'g' : '')).join('');
	check(/^[^g]*b[^g]*g/.test(order) && order.lastIndexOf('b') < order.indexOf('g'), 'gloss: asked for only after every batch, so the first board never waits for them', order.replace(/(.)\1+/g, '$1…'));
	await page.click(`#chips [data-gloss="${w1}"]`);
	check(await vis(page, '#sheet .gloss') && (await txt(page, '#sheetTitle')) === w1 && (await W(page)).pausedBy === 'menu', `gloss: in play a tap on ${w1} opens the sheet, the clock paused`);
	// the game's clock as it stood when the sheet paused it; the page's time runs on in real time,
	// so a second may tick over between the close and the look: 1 s allowed, the 20 s not
	const t0 = await txt(page, '#ctime');
	const secs = t => t.split(':').reduce((a, x) => a * 60 + Number(x), 0);
	check((await page.$$eval('#sheet .gloss li', l => l.length)) > 0 && (await txt(page, '#sheet .gloss .src')).startsWith('Aus Wiktionary: ') && (await txt(page, '#sheet .src')).includes('CC BY-SA 4.0'), 'gloss: meanings and the source line');
	check(await userSelect(page, '#sheet .gloss li') === 'text', 'gloss: the explanation is selectable');
	await page.clock.runFor(20000);
	await page.click('[data-close]');
	check(!(await W(page)).pausedBy && secs(await txt(page, '#ctime')) - secs(t0) <= 1, 'gloss: closed, the game goes on; the open time didn\'t count', `${t0} -> ${await txt(page, '#ctime')}`);
	check(await userSelect(page, '#chips .chip') === 'none', 'gloss: chips stay not selectable');
	const hit = await page.$eval('#chips .chip', e => { const b = e.getBoundingClientRect(), a = getComputedStyle(e, '::after'); return b.height + parseFloat(a.top) * -1 + parseFloat(a.bottom) * -1; });
	check(hit >= 36, 'gloss: a chip\'s hit area is at least 36 px high', hit.toFixed(1));
	for (const [w, t] of words) if (!(await W(page)).found.includes(w) && !(await W(page)).solved) await drag(page, t.paths[0]);
	await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
	check(await vis(page, '#end'), 'gloss: solved');
	const [a, b] = await page.$$eval('#eFound [data-gloss]', c => c.slice(0, 2).map(x => x.dataset.gloss));
	await page.click(`#eFound [data-gloss="${a}"]`);
	const after = () => page.evaluate(() => { const c = document.querySelector('.gcard'); return c ? `${c.closest('section').querySelector('.wl').id}:${c.dataset.word}` : ''; });
	check(await after() === `eFound:${a}` && (await page.$$eval('#eFound .sel', x => x.map(e => e.dataset.gloss).join())) === a, `gloss: after the solve a tap on ${a} opens the card under the chips`);
	check(await userSelect(page, '.gcard li') === 'text', 'gloss: the card\'s text is selectable');
	await page.click(`#eFound [data-gloss="${b}"]`);
	check(await after() === `eFound:${b}` && (await page.$$eval('.gcard', x => x.length)) === 1 && (await page.$$eval('#eFound .sel', x => x.map(e => e.dataset.gloss).join())) === b, 'gloss: another chip moves the card');
	await page.click(`#eFound [data-gloss="${b}"]`);
	check(await after() === '' && !(await page.$('#eFound .sel')), 'gloss: a second tap closes it');
	await page.click(`#eFound [data-gloss="${a}"]`);
	await page.evaluate(() => document.querySelector('.hdr [data-open="settings"]').click());
	await page.click('label[for="sHide"]');
	check(await after() === '' && !(await page.$('#eFound .sel')), 'gloss: the end screen drawn anew (another day, "Zeit ausblenden") has no old explanation');
	await page.click('label[for="sHide"]');
	await page.click('[data-close]');
	const xw = await page.$$eval('#eExtra .chip', x => x.map(e => e.dataset.gloss));
	if (xw.length) {
		await page.click(`#eExtra [data-gloss="${xw.at(-1)}"]`);
		check(await after() === `eExtra:${xw.at(-1)}` && (await page.$$('#eMissedWord .gloss')).length === 1, 'gloss: a missed Extrawort explains too, under its chips');
		await page.click(`#eExtra [data-gloss="${xw.at(-1)}"]`);
		check(await after() === '', 'gloss: … and a second tap closes it');
	} else check(false, 'gloss: the day has Extrawörter to tap');
	check(!errors.length && await sideways(page) <= 0, 'gloss: no errors, nothing sideways', errors.join(' | '));
	await ctx.close();
}
// looks: the sheet and the card at 402 and 1280, light and dark
if (part('gloss')) for (const scheme of ['light', 'dark']) for (const width of [402, 1280].filter(slice)) {
	const o = await glossGame({ scheme, viewport: { width, height: width > 800 ? 900 : 874 } });
	await glossDone(o.page);
	await o.page.click(`#chips [data-gloss="${o.w1}"]`);
	const sh = await box(o.page, '#sheet');
	check(sh && sh.b <= (width > 800 ? 900 : 874) + 0.5 && sh.x >= -0.5 && await sideways(o.page) <= 0, `gloss looks: the sheet fits, ${width} ${scheme}`);
	await shot(o.page, { path: `${SHOTS}/gloss-sheet-${width}-${scheme}.png` });
	await o.page.click('[data-close]');
	for (const [w, t] of o.words) if (!(await W(o.page)).found.includes(w) && !(await W(o.page)).solved) await drag(o.page, t.paths[0]);
	await o.page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
	await o.page.click(`#eFound [data-gloss="${o.w1}"]`);
	const c = await box(o.page, '.gcard'), f = await box(o.page, '#eFound'), nx = await box(o.page, '#eSpecial:not([hidden]), #eMissed:not([hidden])');
	check(c && f && c.y >= f.b - 0.5 && (!nx || nx.y >= c.b - 0.5) && await sideways(o.page) <= 0, `gloss looks: the card sits under the chips, overlapping nothing, ${width} ${scheme}`);
	await shot(o.page, { path: `${SHOTS}/gloss-card-${width}-${scheme}.png`, fullPage: true });
	check(!o.errors.length, `gloss looks: no errors, ${width} ${scheme}`, o.errors.join(' | '));
	await o.ctx.close();
}
// classic scrollbars (macOS with a mouse, Windows; Chromium without Playwright's --hide-scrollbars):
// the end screen that starts to scroll when a word card opens doesn't move sideways. Chromium only:
// Playwright's WebKit has overlay scrollbars, as Safari without a mouse
if (part('gloss') && slice('gutter') && !WEBKIT) {
	const own = browser;
	browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, ignoreDefaultArgs: ['--hide-scrollbars'] });
	try {
		const o = await glossGame({ viewport: { width: 1280, height: 900 }, desktop: true });
		for (const [w, t] of o.words) if (!(await W(o.page)).found.includes(w) && !(await W(o.page)).solved) await drag(o.page, t.paths[0]);
		await o.page.clock.runFor(1100);
		// just as high as the end screen: the card makes it scroll
		const hgt = await o.page.evaluate(() => document.documentElement.scrollHeight);
		await o.page.setViewportSize({ width: 1280, height: hgt + 2 });
		await o.page.waitForTimeout(100);
		const before = { t: await box(o.page, '#eTiles'), f: await box(o.page, '#eFound'), bar: await o.page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'overflow:scroll;width:100px;height:50px;position:absolute'; document.body.append(d); const w = d.offsetWidth - d.clientWidth; d.remove(); return w; }) };
		await o.page.click(`#eFound [data-gloss="${o.w1}"]`);
		await o.page.waitForTimeout(100);
		const scrolls = await o.page.evaluate(() => document.documentElement.scrollHeight > innerHeight);
		const t = await box(o.page, '#eTiles'), f = await box(o.page, '#eFound');
		const moved = Math.max(Math.abs(t.x - before.t.x), Math.abs(f.x - before.f.x));
		check(before.bar > 0 && scrolls && moved < 0.5 && !o.errors.length, 'gloss: classic scrollbars: the card makes the end screen scroll, nothing moves sideways', `scrollbar ${before.bar} px, moved ${moved.toFixed(1)} px`);
		await o.ctx.close();
	} finally { await browser.close(); browser = own; }
}
if (part('gloss') && slice('main')) {
	// the files fail: the chips still answer, "not loaded"; a word the dictionary lacks says so
	{
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', r => r.abort()]] });
		await o.page.clock.runFor(1000);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		check((await txt(o.page, '#sheet .gloss')) === 'Die Erklärungen sind noch nicht geladen.', 'gloss: without the files "noch nicht geladen", the game goes on');
		await o.page.click('[data-close]');
		check(!(await W(o.page)).pausedBy, 'gloss: without the files, closing resumes');
		await o.ctx.close();
	}
	{
		const none = async route => {
			const r = await route.fetch(), j = await r.json();
			for (const k of Object.keys(j.words)) j.words[k] = null;
			await route.fulfill({ response: r, json: j });
		};
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', none]] });
		await glossDone(o.page);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		check((await txt(o.page, '#sheet .gloss')) === 'Für dieses Wort steht nichts im Wörterbuch.', 'gloss: a word without an explanation says so');
		await o.ctx.close();
	}
	// a Wikipedia lead (a Kopfnuss's rare word that Wiktionary lacks) of another title's article
	{
		const wp = async route => {
			const r = await route.fetch(), j = await r.json();
			for (const k of Object.keys(j.words)) j.words[k] = [['Testartikel Ü', 'Substantiv', ['Ein Testartikel ist ein Satz.'], 'Wikipedia']];
			await route.fulfill({ response: r, json: j });
		};
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', wp]] });
		await glossDone(o.page);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		check((await txt(o.page, '#sheet .gloss h3')) === 'Artikel: Testartikel Ü' && (await txt(o.page, '#sheet .gloss li')) === 'Ein Testartikel ist ein Satz.', 'gloss: a Wikipedia lead names its article', await txt(o.page, '#sheet .gloss'));
		const src = await txt(o.page, '#sheet .gloss .src');
		check(src.startsWith('Aus Wikipedia: Testartikel Ü · CC BY-SA 4.0') && !src.includes('Wiktionary') && await o.page.getAttribute('#sheet .gloss .src a', 'href') === wikipediaUrl('Testartikel Ü'), 'gloss: … "Aus Wikipedia" with the article\'s link', src);
		check(!o.errors.length, 'gloss: Wikipedia, no errors', o.errors.join(' | '));
		await o.ctx.close();
	}
	// a text of ours, its link to more; one after OpenThesaurus
	for (const [entry, line, href] of [
		[['Testwort', 'Substantiv', ['ein Text'], 'Wortnest', 'https://www.dwds.de/wb/Testwort'], 'Erklärt von Wortnest · mehr im DWDS: Testwort', 'https://www.dwds.de/wb/Testwort'],
		[['Testwort', 'Substantiv', ['Synonyme: Wort'], 'OpenThesaurus', 'Testwort'], 'Aus OpenThesaurus: Testwort · CC BY-SA 4.0', 'https://www.openthesaurus.de/synonyme/Testwort'],
	]) for (const width of [320, 402]) {
		const own = async route => {
			const r = await route.fetch(), j = await r.json();
			for (const k of Object.keys(j.words)) j.words[k] = [entry];
			await route.fulfill({ response: r, json: j });
		};
		const o = await glossGame({ route: [['**/puzzles/gloss-*.json', own]], viewport: { width, height: 700 }, ...(width === 320 && { root: 33 }) });
		await glossDone(o.page);
		await o.page.click(`#chips [data-gloss="${o.w1}"]`);
		const src = await txt(o.page, '#sheet .gloss .src');
		check(src === line && await o.page.getAttribute('#sheet .gloss .src a', 'href') === href && await sideways(o.page) <= 0 && !o.errors.length, `gloss: the source line of ${entry[3]}, ${width}`, src);
		await shot(o.page, { path: `${SHOTS}/gloss-${entry[3]}-${width}.png` });
		await o.ctx.close();
	}
}

// ---------- backup into an empty browser (done means 6); Undo ----------
async function importInto(page, file) {
	await page.click('.hdr [data-open="settings"]');
	const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-act="import"]')]);
	await chooser.setFiles(file);
	await page.waitForTimeout(300);
}
if (backupFile) {
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'dark' }, state: stateWith() });
	const fileJson = JSON.parse(readFileSync(backupFile, 'utf8'));
	await importInto(page, backupFile);
	check(await vis(page, '#toast [data-act="toast"]') && (await txt(page, '#toast')).includes('Rückgängig'), 'backup: the toast offers Undo');
	await page.click('#toast [data-act="toast"]');
	const st0 = await page.evaluate(() => window.__wortnest.state());
	check(Object.keys(st0.solves).length === 0 && st0.settings.hideTime === false, 'backup: Undo takes the import back');
	await page.waitForTimeout(3100);
	await importInto(page, backupFile);
	const st = await page.evaluate(() => window.__wortnest.state());
	const solves = Object.values(st.solves).sort((a, b) => (a.at < b.at ? -1 : 1));
	check(JSON.stringify(solves) === JSON.stringify(fileJson.solves), 'backup: import into an empty browser: the same solves');
	check(st.settings.hideTime === true && st.settings.fileName === 'mein-netz-{date}' && !('vibration' in st.settings), 'backup: … and the same settings');
	check(await view(page) === 'end', 'backup: the imported solve of today shows its end screen');
	const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
	check(tiles[2] === '1', 'backup: … with the same streak', tiles.join(','));
	check(!errors.length, 'backup: no errors in the console', errors.join(' | '));
	await ctx.close();
	// storage full: the import is undone at once and says so, so no later save fails unseen
	{
		const { ctx, page } = await open({ ctx: { colorScheme: 'light' }, state: stateWith() });
		const before = await page.evaluate(() => localStorage.getItem('wortnest.state'));
		const filled = await page.evaluate(() => {
			// as much filler as the browser takes, to the last character
			let lo = 0, hi = 16 << 20;
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				try { localStorage.setItem('ui-check.filler', 'x'.repeat(mid)); lo = mid; } catch { hi = mid - 1; }
			}
			localStorage.setItem('ui-check.filler', 'x'.repeat(lo));
			return lo;
		});
		await importInto(page, backupFile);
		const toastText = await txt(page, '#toast');
		const st = await page.evaluate(() => window.__wortnest.state());
		check(toastText.includes('Zu groß für den Speicher dieses Browsers, nicht importiert.'), 'backup: storage full: the import says so', `${filled} filler; ${toastText}`);
		check(Object.keys(st.solves).length === 0 && (await page.evaluate(() => localStorage.getItem('wortnest.state'))) === before, 'backup: storage full: nothing of the file stays, in the page or in storage');
		await ctx.close();
	}
}
// a real backup (BACKUP=): the same solves, streak and factor after the import as in the file
if (process.env.BACKUP && part('play')) {
	const text = readFileSync(process.env.BACKUP, 'utf8');
	const byId = new Map([...DAYS.values()].flatMap(d => [[d.id, d], ...(d.kn ? [[d.kn.id, { ...d.kn, date: d.date, kopfnuss: true }]] : [])]));
	const puzzleOf = id => byId.get(id);
	const b = rec.readBackup(text, id => byId.has(id));
	const want = rec.emptyState(); rec.mergeBackup(want, b);
	const newest = b.solves.map(s => s.date).filter(Boolean).sort().at(-1);
	const day = process.env.BACKUP_DAY || newest;
	const s = rec.stats(want);
	const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light', isMobile: true, hasTouch: true }, state: stateWith(), time: at(day) });
	await importInto(page, process.env.BACKUP);
	const got = await page.evaluate(() => window.__wortnest.state());
	check(JSON.stringify(Object.keys(got.solves).sort()) === JSON.stringify(Object.keys(want.solves).sort()), `real backup: the same ${Object.keys(want.solves).length} solves`);
	check(JSON.stringify(rec.factorNow(got, puzzleOf)) === JSON.stringify(rec.factorNow(want, puzzleOf)), 'real backup: the same factor', JSON.stringify(rec.factorNow(want, puzzleOf)));
	await page.click('[data-open="archive"]:visible');
	const solvedDays = (await calendar(page)).days.filter(d => d.ok).length;
	check(solvedDays === Object.values(want.solves).filter(x => x.date && x.date <= day && DAYS.has(x.date) && DAYS.get(x.date).id === x.puzzle).length, 'real backup: the archive shows them solved', String(solvedDays));
	await page.click('[data-close]');
	if (await view(page) === 'end') {
		const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
		check(tiles[2] === String(streak(s.onTime, day)), `real backup: streak ${streak(s.onTime, day)} on ${day}`, tiles.join(','));
		await shot(page, { path: `${SHOTS}/real-backup-end.png`, fullPage: true });
	} else {
		// a whole real game on a new board, on top of the imported solves: drag, tap, hint,
		// rotate, pause, an Extrawort; the streak goes on; the debug report without errors
		let st = await W(page);
		const words = Object.entries(st.targets);
		const bp = bonusPath(st);
		if (bp) await drag(page, bp.p);
		await page.click('#bHint');
		await tapPath(page, words[0][1].paths[0]);
		await page.click('#bRotate');
		await page.waitForTimeout(400);
		await page.click('#clock');
		await page.click('#pausecard');
		for (const [, t] of words.slice(1)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
		await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve, on the page's clock
		st = await W(page);
		const tiles = await page.$$eval('#eTiles .v', v => v.map(x => x.textContent));
		const streakNow = streak(new Set([...s.onTime, day]), day);
		check(await view(page) === 'end' && st.solved && (!bp || st.bonus.includes(bp.w)) && tiles[2] === String(streakNow), `real backup: a whole game on ${day} played through, streak ${streakNow}`, tiles.join(','));
		const f = rec.factorNow(await page.evaluate(() => window.__wortnest.state()), puzzleOf);
		check(f.n === Math.min(10, rec.factorNow(want, puzzleOf).n + 1), 'real backup: the factor takes the new solve', JSON.stringify(f));
		await shot(page, { path: `${SHOTS}/real-game-end.png`, fullPage: true });
		await page.click('.hdr [data-open="settings"]');
		const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
		const rf = `${SHOTS}/real-${dr.suggestedFilename()}`;
		await dr.saveAs(rf);
		const rep = JSON.parse(readFileSync(rf, 'utf8'));
		check(rep.errors.length === 0 && rep.solves.length === Object.keys(want.solves).length + 1, 'real backup: the debug report: no errors, every solve', `${rep.errors.length} errors, ${rep.solves.length} solves`);
	}
	check(!errors.length, 'real backup: no errors', errors.join(' | '));
	await ctx.close();
}

// ---------- the first run (done means 7) ----------
if (part('intro')) {
	{
		// iPhone, Safari: the Home Screen step, then the example by drag and by tap
		const { ctx, page, errors } = await open({ ctx: { userAgent: IPHONE, isMobile: true, hasTouch: true } });
		check(await view(page) === 'intro' && (await page.evaluate(() => document.getElementById('intro').textContent.includes('Zuerst auf den Home-Bildschirm'))), 'first run: iPhone Safari: the Home Screen step first');
		check((await txt(page, '#intro ol')).includes('⋯') && (await txt(page, '#intro ol')).includes('unten'), 'first run: iPhone: "⋯" and Teilen, at the bottom');
		check(!(await vis(page, '.hdr [data-open="settings"]')) && !(await vis(page, '#gbar')), 'first run: no gear, no game bar');
		await page.click('[data-intro="play"]');
		check(await vis(page, '#bSkip') && (await txt(page, '.guide')).startsWith('Zieh den Finger von W bis T.'), 'first run: the example: the guide, "Überspringen"');
		const E = { WORT: [0, 1, 2, 3], NEST: [7, 6, 5, 4], ORTE: [1, 2, 3, 6], ORTEN: [1, 2, 3, 6, 7], WORTNEST: [0, 1, 2, 3, 7, 6, 5, 4] };
		await drag(page, E.WORT, true);
		check((await page.evaluate(() => window.__wortnest.intro().game().found)).includes('WORT') && (await txt(page, '.guide')).includes('Das W bleibt'), 'first run: WORT by drag');
		await tapPath(page, E.NEST, true);
		check((await page.evaluate(() => window.__wortnest.intro().game().found)).includes('NEST'), 'first run: NEST by tap, the T again to send');
		await drag(page, E.ORTE, true);
		check((await page.evaluate(() => window.__wortnest.intro().game().bonus)).includes('ORTE') && (await txt(page, '.guide')).includes('Extrawort'), 'first run: ORTE: an Extrawort');
		await drag(page, E.ORTEN, true);
		check((await txt(page, '.guide')).includes('schräge Linie ist weg'), 'first run: ORTEN: the slanted line goes');
		await shot(page, { path: `${SHOTS}/intro-playing-390.png` });
		await drag(page, E.WORTNEST, true);
		await page.waitForTimeout(1400);
		check((await txt(page, '#intro')).includes('Geschafft!') && await vis(page, '[data-intro="done"]'), 'first run: solved: "Geschafft!" and the tips');
		await shot(page, { path: `${SHOTS}/intro-done-390.png`, fullPage: true });
		await page.click('[data-intro="done"]');
		check(await view(page) === 'play' && (await W(page)).date === TODAY && (await vis(page, '.hdr [data-open="settings"]')), 'first run: "Zum heutigen Rätsel" opens today\'s puzzle');
		check(!!(await page.evaluate(() => window.__wortnest.state().intro)), 'first run: done, remembered');
		await page.reload();
		await ready(page);
		check(await view(page) === 'play', 'first run: once per fresh storage: not again after a reload');
		// "So geht's" plays it again; the running game waits, paused, and goes on afterwards
		const words = Object.entries((await W(page)).targets);
		await page.click('#pausecard');
		await drag(page, words[0][1].paths[0]);
		await page.click('.hdr [data-open="help"]');
		await page.click('[data-act="example"]');
		check(await view(page) === 'intro' && (await W(page)).pausedBy === 'menu' && (await txt(page, '.guide')).startsWith('Zieh'), '"So geht\'s": the example again, the game paused');
		check(await page.evaluate(() => getComputedStyle(document.getElementById('tBoard')).visibility === 'visible'), '"So geht\'s": the example\'s board shows (the paused game hides only its own)');
		await drag(page, [0, 1, 2, 3], true);
		check((await page.evaluate(() => window.__wortnest.intro().game().found)).includes('WORT') && await page.evaluate(() => getComputedStyle(document.getElementById('tWord')).visibility === 'visible'), '"So geht\'s": WORT by drag, the word shows');
		await page.click('#bSkip');
		check(await view(page) === 'play' && !(await W(page)).pausedBy && (await W(page)).found.length === 1, '"So geht\'s": back, the game goes on where it was');
		check(!errors.length, 'first run: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	{
		// from the Home Screen: no step, straight to the example
		const { ctx, page } = await open({ ctx: { userAgent: IPHONE, isMobile: true, hasTouch: true }, init: () => Object.defineProperty(navigator, 'standalone', { get: () => true }) });
		check(await view(page) === 'intro' && await vis(page, '.guide') && !(await txt(page, '#intro')).includes('Home-Bildschirm'), 'first run: from the Home Screen: no step, the example');
		await ctx.close();
	}
	{
		// an iPad (iPadOS: a Mac's user agent with a touch screen): the step, Share at the top
		const { ctx, page } = await open({ ctx: { userAgent: IPAD, viewport: { width: 820, height: 1180 }, hasTouch: true }, init: () => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 }) });
		check(await view(page) === 'intro' && (await txt(page, '#intro ol')).includes('oben'), 'first run: iPad: the step, Teilen at the top');
		await ctx.close();
	}
	{
		// a desktop: no step; "Überspringen" goes to today's puzzle and counts as done
		const { ctx, page } = await open({ ctx: { viewport: { width: 1280, height: 800 } } });
		check(await view(page) === 'intro' && await vis(page, '.guide'), 'first run: a desktop: no step, the example');
		await page.click('#bSkip');
		check(await view(page) === 'play' && !!(await page.evaluate(() => window.__wortnest.state().intro)), 'first run: "Überspringen": today\'s puzzle, done');
		await ctx.close();
	}
	{
		// a browser that played before, without the first-run mark: no first run
		const st = JSON.parse(stateWith(['2026-12-12'])); st.intro = null;
		const { ctx, page } = await open({ state: JSON.stringify(st) });
		check(await view(page) === 'play' && (await W(page)).date === TODAY, 'first run: not for a browser that played before');
		await ctx.close();
	}
}

// ---------- the boards run out (done means 8) ----------
if (part('runout')) {
	const soon = addDays(LAST, -30), quiet = addDays(LAST, -31), after = addDays(LAST, 1);
	let o = await open({ time: at(quiet), state: stateWith([quiet]) });
	check(await view(o.page) === 'end' && !(await vis(o.page, '#eSoon')), `run-out: ${quiet}, 31 days before the end: no notice`);
	await o.ctx.close();
	o = await open({ time: at(soon), state: stateWith([soon]) });
	check(await vis(o.page, '#eSoon') && (await txt(o.page, '#eSoon')) === `Neue Rätsel kommen bald. Die jetzigen reichen bis zum ${longDate(LAST)}.`, `run-out: ${soon}, 30 days before: the quiet line on the end screen`, await txt(o.page, '#eSoon'));
	await o.page.click('#end [data-open="archive"]');
	check((await txt(o.page, '.sheet')).includes('Neue Rätsel kommen bald'), 'run-out: … and in the archive');
	await shot(o.page, { path: `${SHOTS}/runout-soon-390.png`, fullPage: true });
	await o.ctx.close();
	o = await open({ time: at(after), state: stateWith() });
	check(await view(o.page) === 'over' && (await txt(o.page, '#over')).includes('Alle Rätsel gespielt'), `run-out: ${after}, after the last day: the message instead of the board`);
	await shot(o.page, { path: `${SHOTS}/runout-over-390.png` });
	await o.page.click('#over [data-open="archive"]');
	const cal = await calendar(o.page), days = cal.days.map(d => d.day);
	check(cal.opened === monthGrid(LAST.slice(0, 7)).title && days.at(-1) === LAST && days.length === DAYS.size, 'run-out: the Archiv still opens, on the last month, every day in its months', `${cal.opened}, ${days.length}`);
	await o.page.click(`[data-day="${LAST}"]`);
	check(await view(o.page) === 'play' && (await W(o.page)).date === LAST, 'run-out: an archive day plays');
	check(!o.errors.length, 'run-out: no errors', o.errors.join(' | '));
	await o.ctx.close();
}

// ---------- offline and updates (done means 9): releases as git archive makes them ----------
let BUILDS;	// a folder of this process's own (made at the first build): parts run side by side
/** a release in a folder of its own; batch: its first batch changed too (a field "build", its sum anew) */
function build(commit, { batch = false } = {}) {
	BUILDS ||= mkdtempSync(join(TMP, 'wortnest-builds-'));
	const dir = join(BUILDS, commit);
	for (const f of ['index.html', 'app.css', 'icon.svg', 'manifest.json', 'config.json', 'sw.js', 'icons', 'src', 'puzzles']) cpSync(join(REPO, f), join(dir, f), { recursive: true });
	for (const f of ['sw.js', 'src/build.js']) writeFileSync(join(dir, f), readFileSync(join(dir, f), 'utf8').replace('$Format:%h$', commit).replace('$Format:%cs$', '2026-11-20'));
	writeFileSync(join(dir, 'app.css'), `${readFileSync(join(dir, 'app.css'), 'utf8')}\n/* build ${commit} */\n`);
	if (batch) {
		const idx = JSON.parse(readFileSync(join(dir, 'puzzles/index.json'), 'utf8')), e = idx.batches[0], f = join(dir, 'puzzles', e.file);
		const text = JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), build: commit });
		writeFileSync(f, text);
		e.sha256[e.file] = createHash('sha256').update(text).digest('hex');
		writeFileSync(join(dir, 'puzzles/index.json'), JSON.stringify(idx, null, '\t'));
	}
	// every file's sha256 into sw.js, as the Pages workflow and the deploy do
	execFileSync('python3', ['-I', join(REPO, 'tools/site-sums.py'), dir], { stdio: 'ignore' });
	return dir;
}
/** how often the server sent a path whole (200) since served.clear() */
const fulls = path => (served.get(path) || { full: 0 }).full;
const PUZ = index.batches.flatMap(b => [b.file, b.gloss]).map(f => `/wortnest/puzzles/${f}`);
const swReady = page => page.waitForFunction(() => navigator.serviceWorker.controller && navigator.serviceWorker.controller.state === 'activated', null, { timeout: 15000 }).then(() => true, () => false);
const css = page => page.evaluate(() => fetch('app.css').then(r => r.text()).then(t => (t.match(/build (\w+)/) || [])[1]));
const cacheNames = page => page.evaluate(() => caches.keys());
const versionLine = page => txt(page, '#foot');
/** a release waits (polled from here: waitForFunction takes a returned promise for a yes), its
 * script URL ending in end when given */
async function waiting(page, end = '') {
	for (const until = Date.now() + 15000; Date.now() < until; await page.waitForTimeout(200)) {
		if (await page.evaluate(e => navigator.serviceWorker.getRegistration().then(r => !!(r && r.waiting && r.waiting.scriptURL.endsWith(e))), end)) return true;
	}
	return false;
}
/** the browser looks for a new release. 20 s at most: WebKit answers no update() any more, in any tab, once
 * a page was closed while one of its own ran */
const askUpdate = page => Promise.race([
	page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update())),
	new Promise((res, no) => { setTimeout(() => no(new Error('update() unanswered after 20 s')), 20000).unref(); }),
]);
/** the page's own look for a new release at its start has ended (its update trace says so): before it is closed (askUpdate) */
const lookDone = page => page.waitForFunction(() => {
	const t = JSON.parse(localStorage.getItem('wortnest.updatetrace') || '[]');
	return t.slice(t.findLastIndex(x => / started$/.test(x))).some(x => / check(:(?! server)| failed)/.test(x));
}, null, { timeout: 10000 }).catch(() => {});
// ---------- what storage holds or refuses: a stored game that can't go on, a save refused ----------
if (part('storage')) {
	const day = DAYS.get(TODAY);
	const started = '2026-12-20T08:00:00.000Z';
	const t = Object.keys(day.targets);
	const plant = snap => stateWith([], { current: { [day.id]: snap } });
	const kept = page => page.evaluate(id => (JSON.parse(localStorage.getItem('wortnest.state')).current || {})[id] || null, day.id);
	const logged = page => page.evaluate(() => localStorage.getItem('wortnest.errors') || '');
	{
		// junk in the fields: the game resumes with what holds, the rest dropped
		const { ctx, page, errors } = await open({ state: plant({ startedAt: started, run: 30000, found: [t[0], 'NICHTDA'], foundAt: { [t[0]]: 5000 }, bonus: [], hints: 9, events: 5, pausedBy: null }) });
		const st = await W(page);
		check(await view(page) === 'play' && st && st.startedAt === started && JSON.stringify(st.found) === JSON.stringify([t[0]]) && st.hints === 0 && Array.isArray(st.events) && st.pausedBy === 'reload', 'storage: a stored game with junk resumes, paused, with only what holds', st && JSON.stringify({ found: st.found, hints: st.hints }));
		check(!errors.length, 'storage: … without errors', errors.join(' | '));
		await ctx.close();
	}
	for (const [what, snap] of [['solved', { startedAt: started, solved: true }], ['nothing left to find', { startedAt: started, found: t }], ['no start time', { startedAt: '1', events: 5 }]]) {
		const { ctx, page, errors } = await open({ state: plant(snap) });
		const st = await W(page);
		check(await view(page) === 'play' && st && !st.startedAt && st.found.length === 0 && !(await kept(page)) && (await logged(page)).includes('restore'), `storage: a stored game that can't go on (${what}): dropped, logged, the board opens fresh`);
		check(!errors.length, `storage: … (${what}) without errors`, errors.join(' | '));
		await ctx.close();
	}
	{
		// a save the browser refuses: told once, again only after a save worked in between
		const SAY = 'Nicht gespeichert: Der Browser nimmt nichts mehr an. Einstellungen, Backup, Exportieren sichert deine Lösungen.';
		const { ctx, page } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		const fill = () => page.evaluate(() => {
			let lo = 0, hi = 16 << 20;
			localStorage.removeItem('ui-check.filler');
			while (lo < hi) {
				const mid = (lo + hi + 1) >> 1;
				try { localStorage.setItem('ui-check.filler', 'x'.repeat(mid)); lo = mid; } catch { hi = mid - 1; }
			}
			localStorage.setItem('ui-check.filler', 'x'.repeat(lo));
		});
		const shown = async () => { const v = await vis(page, '#toast'), x = await txt(page, '#toast'); await page.evaluate(() => { document.getElementById('toast').hidden = true; }); return v ? x : ''; };
		const words = Object.values(day.targets);
		await page.evaluate(() => { document.getElementById('toast').hidden = true; });
		await fill();
		await drag(page, words[0].paths[0]);
		const first = await shown();
		check(first === SAY && await page.evaluate(() => document.getElementById('toast').classList.contains('warn')), 'storage: a refused save shows the warning', first);
		await drag(page, words[1].paths[0]);
		check(await shown() === '', 'storage: the next refused save shows nothing');
		await page.evaluate(() => localStorage.removeItem('ui-check.filler'));
		await drag(page, words[2].paths[0]);
		check(await shown() === '' && (await kept(page)), 'storage: room again: the save works, no warning');
		await fill();
		await drag(page, words[3].paths[0]);
		check(await shown() === SAY, 'storage: full again: the warning once more');
		await ctx.close();
	}
	// files the import refuses: each its warning, storage as before
	{
		const dir = mkdtempSync(join(TMP, 'wortnest-import-'));
		const { ctx, page, errors } = await open({ state: stateWith([TODAY]) });
		const one = Object.values(JSON.parse(stateWith([TODAY])).solves)[0];
		const many = Array.from({ length: rec.ENTRIES_MAX }, (_, k) => ({ ...one, puzzle: `b${k.toString(16).padStart(10, '0')}` }));
		const files = [
			['big.json', 'x'.repeat(rec.BACKUP_MAX_BYTES + 1), rec.BACKUP_TOO_BIG, 'a file over 4 MB'],
			['text.json', 'Hallo', 'Keine JSON-Datei.', 'not JSON'],
			['other.json', JSON.stringify({ kind: 'other-app', v: 1, solves: [] }), 'Kein Wortnest-Backup.', 'another app\'s JSON'],
			['newer.json', JSON.stringify({ kind: rec.BACKUP_KIND, v: rec.BACKUP_VERSION + 1, solves: [] }), 'Backup einer neueren Version.', 'a newer version\'s'],
			['long.json', JSON.stringify({ kind: rec.BACKUP_KIND, v: rec.BACKUP_VERSION, solves: [...many, { ...one, puzzle: 'bffffffffff' }] }), rec.BACKUP_TOO_BIG, `over ${rec.ENTRIES_MAX} solves in the file`],
			['merge.json', JSON.stringify({ kind: rec.BACKUP_KIND, v: rec.BACKUP_VERSION, solves: many, started: {}, settings: {} }), rec.MERGE_TOO_BIG, `${rec.ENTRIES_MAX} solves, with this browser's one past the limit`],
		];
		const before = await page.evaluate(() => localStorage.getItem('wortnest.state'));
		for (const [name, text, say, what] of files) {
			writeFileSync(join(dir, name), text);
			await importInto(page, join(dir, name));
			const t = await txt(page, '#toast'), warn = await page.evaluate(() => document.getElementById('toast').classList.contains('warn'));
			check(t.includes(say) && warn && (await page.evaluate(() => localStorage.getItem('wortnest.state'))) === before, `import refused: ${what}: "${say}", storage as before`, t);
			if (await vis(page, '#sheet')) await page.click('[data-close]');
		}
		check(Object.keys((await page.evaluate(() => window.__wortnest.state())).solves).length === 1 && !errors.length, 'import refused: the page keeps its one solve, no errors', errors.join(' | '));
		await ctx.close();
		rmSync(dir, { recursive: true, force: true });
	}
	// an import whose file has a solve of the board being played: that solve's end screen, as on the
	// device that solved it; Undo brings the game back as it was
	{
		const dir = mkdtempSync(join(TMP, 'wortnest-import-'));
		const file = JSON.parse(stateWith([TODAY]));
		Object.values(file.solves)[0].ms = 99000;
		writeFileSync(join(dir, 'b.json'), JSON.stringify(rec.backupJson(file)));
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		await page.click('#pausecard');
		await page.clock.runFor(600);
		for (const w of t.slice(0, 2)) await drag(page, day.targets[w].paths[0]);
		const now = () => page.evaluate(id => ({ G: !!window.__wortnest.game(), kept: !!window.__wortnest.state().current[id], ms: (window.__wortnest.state().solves[id] || {}).ms }), day.id);
		await importInto(page, join(dir, 'b.json'));
		const after = { ...await now(), view: await view(page), title: await txt(page, '#eTitle') };
		check(after.view === 'end' && !after.G && !after.kept && after.ms === 99000 && after.title.startsWith('Gelöst'), 'import mid-game: the file solves the board being played: its end screen, the game dropped', JSON.stringify(after));
		await page.click('#toast [data-act="toast"]');
		const undone = { ...await now(), view: await view(page), found: (await W(page)).found.length, replay: await page.evaluate(() => window.__wortnest.game().replay), stop: await vis(page, '#bStop') };
		check(undone.view === 'play' && undone.G && undone.kept && undone.found === 2 && !undone.replay && !undone.stop && undone.ms === undefined, 'import mid-game: Undo: the game back as it was, a first game', JSON.stringify(undone));
		// a replay of a solved board goes on as one after an import (the file adds nothing to it); the stop button stays
		await page.clock.runFor(3100);
		await importInto(page, join(dir, 'b.json'));
		await page.click('#bAgain');
		await page.click('#pausecard');
		await page.clock.runFor(600);
		await drag(page, day.targets[t[0]].paths[0]);
		await page.clock.runFor(3100);
		await importInto(page, join(dir, 'b.json'));
		const re = { view: await view(page), replay: await page.evaluate(() => window.__wortnest.game().replay), stop: await vis(page, '#bStop') };
		check(re.view === 'play' && re.replay && re.stop, 'import during a replay: it goes on, the stop button shown', JSON.stringify(re));
		check(!errors.length, 'import mid-game: no errors', errors.join(' | '));
		await ctx.close();
		rmSync(dir, { recursive: true, force: true });
	}
	// Alle Daten löschen: every wortnest key goes, another project's on the same origin stays, the
	// page starts as on a first visit; Undo in the toast after the reload puts it all back
	{
		const seed = stateWith([TODAY], { current: { [`${day.id}x`]: { startedAt: started } } });
		// seeded once (open's state would come back with each reload)
		const { ctx, page, errors } = await open({ init: `if (!sessionStorage.getItem('ui-check.seeded')) {
			sessionStorage.setItem('ui-check.seeded', '1');
			localStorage.setItem('wortnest.state', ${JSON.stringify(seed)});
			localStorage.setItem('wortnest.errors', '[{"source":"x","message":"alt","at":1}]');
			localStorage.setItem('other.app', 'bleibt');
		}` });
		const before = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('wortnest.')).map(k => [k, localStorage.getItem(k)])));
		const own = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('wortnest.')).sort());
		const copies = () => page.evaluate(() => Object.keys(sessionStorage).filter(k => k.startsWith('wortnest.undo:')).length);
		const del = async () => {
			await page.click('.hdr [data-open="settings"]');
			check((await txt(page, '.sheet [data-act="delete-all"]')) === 'Alle Daten löschen', 'delete all: the button in Einstellungen');
			await Promise.all([page.waitForEvent('load'), page.click('.sheet [data-act="delete-all"]')]);
			await ready(page);
		};
		await del();
		const keys = await own(), st = await page.evaluate(() => window.__wortnest.state());
		check(await view(page) === 'intro' && !Object.keys(st.solves).length && !st.intro && !keys.includes('wortnest.errors'), 'delete all: the first visit\'s intro, no solves, no error log', keys.join(','));
		check(await page.evaluate(() => localStorage.getItem('other.app')) === 'bleibt', 'delete all: another project\'s key on the origin stays');
		check((await txt(page, '#toast')).startsWith('Alle Daten gelöscht.') && await vis(page, '#toast [data-act="toast"]') && await copies() === Object.keys(before).length, 'delete all: the toast offers Rückgängig, the copy kept for it');
		await Promise.all([page.waitForEvent('load'), page.click('#toast [data-act="toast"]')]);
		await ready(page);
		const back = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('wortnest.')).map(k => [k, localStorage.getItem(k)])));
		check(JSON.stringify(back['wortnest.state']) === JSON.stringify(before['wortnest.state']) && back['wortnest.errors'] === before['wortnest.errors'] && await view(page) !== 'intro', 'delete all: Rückgängig puts the data back as it was', Object.keys(back).join(','));
		check((await txt(page, '#toast')) === 'Löschen zurückgenommen.' && await copies() === 0, 'delete all: … says so, the copy gone');
		// a tap elsewhere ends the Undo: the copy goes, a reload offers nothing
		await page.clock.runFor(3100);
		await del();
		await page.mouse.click(5, 5);
		check(!(await vis(page, '#toast')) && await copies() === 0, 'delete all: a tap elsewhere ends the Undo, the copy gone');
		await page.reload(); await ready(page);
		check(await view(page) === 'intro' && !(await vis(page, '#toast')), 'delete all: a reload after it: still the first visit, no toast');
		check(!errors.length, 'delete all: no errors', errors.join(' | '));
		await ctx.close();
	}
}

if (part('offline') && slice('update')) {
	const A = build('aaaaaaa'), B = build('bbbbbbb'), C = build('ccccccc', { batch: true });
	ROOT = A;
	{
		// a first visit downloads each file once: the worker registers after the page's own loads (the
		// explanations too) and asks with no-cache, so what the page has comes back as a 304
		const dir = mkdtempSync(join(TMP, 'wortnest-profile-'));
		served.clear();
		const { ctx, page } = await open({ profile: dir, ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		await swReady(page);
		const twice = [...served].filter(([path, c]) => !path.endsWith('/sw.js') && c.full > 1).map(([path, c]) => `${path} ${c.full}x`);
		check(!twice.length && PUZ.every(p => fulls(p) === 1), 'first visit: every file downloaded once, the batch and its explanations too', twice.join(', ') || PUZ.map(p => `${p} ${fulls(p)}x`).join(', '));
		await ctx.close();
		rmSync(dir, { recursive: true, force: true });
	}
	const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
	check(await swReady(page), 'offline: the worker controls the page after one load');
	const keys = await page.evaluate(() => caches.open('wortnest-aaaaaaa').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname)));
	const want = index.batches.flatMap(b => [b.file, b.gloss].filter(Boolean)).map(f => `/wortnest/puzzles/${f}`);
	check(want.every(k => keys.includes(k)) && keys.includes('/wortnest/src/ui/app.js') && keys.includes('/wortnest/index.html'), `offline: every batch, its explanations and every file in the release's cache (${keys.length})`, want.filter(k => !keys.includes(k)).join());
	{
		// a link to a deeper path: the server's answer (here 404), not the page with every file missing
		const p = await ctx.newPage();
		const r = await p.goto(`${BASE}x/`);
		check(r && r.status() === 404 && !(await p.$('#board')), 'offline: a deeper link (/wortnest/x/) is left to the server, not answered as the page', r ? `${r.status()}` : 'no response');
		const q = await p.goto(`${BASE}?from=link`);
		await ready(p);
		check(q && q.status() === 200 && await p.evaluate(() => !!(window.__wortnest && window.__wortnest.view())), 'offline: … the page\'s address with a query is still the page');
		await lookDone(p);
		await p.close();
	}
	await ctx.setOffline(true);
	await page.reload();
	await ready(page);
	check(await view(page) === 'play' && (await W(page)).date === TODAY, 'offline: with the network off the page opens today\'s puzzle');
	// the page's look at the server's release gets no answer: no error, it goes on without it
	await page.waitForTimeout(500);
	const offLog = await page.evaluate(() => localStorage.getItem('wortnest.errors') || '');
	check(offLog === '' || offLog === '[]', 'offline: … and the error log stays empty', offLog);
	await page.click('.gbar [data-open="archive"]');
	await page.click('[data-day="2026-12-12"]');
	check((await W(page)).date === '2026-12-12', 'offline: … and the first day from the archive');
	await page.click('.gbar [data-open="archive"]');
	await page.click(`[data-day="${TODAY}"]`);
	await ctx.setOffline(false);
	// a game runs; a new release comes
	const words = Object.entries((await W(page)).targets);
	await page.clock.runFor(600);	// a tap of its own, not the Archiv row's double tap
	await page.click('#pausecard');
	await page.clock.runFor(600);	// a player looks first: a touch near "Start" at once counts as its double tap
	await drag(page, words[0][1].paths[0]);
	ROOT = B;
	served.clear();
	await askUpdate(page);
	check(await waiting(page), 'update: the new release installs and waits');
	// a release that changes only code: the batch and its explanations from the old release's cache
	const bKeys = await page.evaluate(() => caches.open('wortnest-bbbbbbb').then(c => c.keys()).then(k => k.map(r => new URL(r.url).pathname)));
	check(PUZ.every(p => fulls(p) === 0 && bKeys.includes(p)) && fulls('/wortnest/puzzles/index.json') === 1, 'update: a code-only release downloads no puzzle file, it copies them from the old release', PUZ.map(p => `${p} ${fulls(p)}x${bKeys.includes(p) ? '' : ' not cached'}`).join(', '));
	await page.waitForTimeout(300);
	check(!(await vis(page, '#toast')), 'update: no toast while a game runs');
	check(await css(page) === 'aaaaaaa', 'update: meanwhile every file still comes from the running release');
	const codeOf = p => p.evaluate(() => import('./src/build.js').then(m => m.buildInfo().commit)).catch(() => '?');
	for (const [, t] of words.slice(1)) if (!(await W(page)).solved) await drag(page, t.paths[0]);
	for (const until = Date.now() + 10000; Date.now() < until && await codeOf(page) !== 'bbbbbbb';) await page.waitForTimeout(200);
	await ready(page);
	check(await codeOf(page) === 'bbbbbbb' && await view(page) === 'end', 'update: the game solved, the new release loads by itself, the end screen back', `${await codeOf(page)} ${await view(page)}`);
	check((await txt(page, '#toast')).includes('Neue Version geladen.'), 'update: … and says "Neue Version geladen."', await txt(page, '#toast'));
	await shot(page, { path: `${SHOTS}/update-toast-390.png` });
	await page.waitForFunction(() => document.getElementById('foot').textContent, null, { timeout: 5000 }).catch(() => {});	// comes after the site's settings
	check((await txt(page, '#foot')).startsWith(`Version ${VERSION} · bbbbbbb · Quellcode (GPLv3)`), 'the foot of the page: version, commit, source, licence', await txt(page, '#foot'));
	{
		// one line always: "Version" goes where the line would take two, and comes back with the room
		const footLines = () => page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('foot')); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; });
		const lines390 = await footLines();
		await page.setViewportSize({ width: 240, height: 844 });	// no Impressum here: the line is shorter than on the site
		await page.waitForFunction(() => !document.getElementById('foot').textContent.startsWith('Version'), null, { timeout: 3000 }).catch(() => {});
		const t240 = await txt(page, '#foot'), lines240 = await footLines();
		await page.setViewportSize({ width: 390, height: 844 });
		await page.waitForFunction(() => document.getElementById('foot').textContent.startsWith('Version'), null, { timeout: 3000 }).catch(() => {});
		const t390 = await txt(page, '#foot');
		check(lines390 === 1 && t240.startsWith(`${VERSION} · bbbbbbb · Quellcode (GPLv3)`) && lines240 === 1 && t390.startsWith(`Version ${VERSION} · `), 'the foot: one line, "Version" at 390 px, without it at 240 px, back at 390', `${lines390} | ${t240} (${lines240}) | ${t390}`);
	}
	check(await page.getAttribute('#foot a', 'href') === `https://github.com/alanceil42/wortnest/releases/tag/v${VERSION}`, 'the foot: the version links to its release', await page.getAttribute('#foot a', 'href'));
	check(await css(page) === 'bbbbbbb' && (await versionLine(page)).includes('bbbbbbb'), 'update: the new release, page and files');
	check(JSON.stringify(await cacheNames(page)) === '["wortnest-bbbbbbb"]', 'update: the old release\'s cache is gone', JSON.stringify(await cacheNames(page)));
	check(Object.keys(await page.evaluate(() => window.__wortnest.state().solves)).length === 1, 'update: the solve is kept');
	// never loaded: the next start takes it. A start is the app opened again after it was closed (the
	// page gone); a mere reload may take it too (src/ui/update.js), Chromium doesn't always let it.
	// An open sheet holds the release back until then
	await page.click('.hdr [data-open="help"]');
	ROOT = C;
	served.clear();
	await askUpdate(page);
	check(await waiting(page), 'update: another release waits');
	// its batch changed (its sum in the index differs from the old copy's): that one is downloaded
	const [batchUrl, glossUrl] = PUZ;
	const cBatch = await page.evaluate(u => caches.open('wortnest-ccccccc').then(c => c.match(u)).then(r => r && r.json()).then(b => b && b.build), batchUrl);
	check(fulls(batchUrl) === 1 && fulls(glossUrl) === 0 && cBatch === 'ccccccc', 'update: a changed batch is downloaded, its unchanged explanations copied', `batch ${fulls(batchUrl)}x, explanations ${fulls(glossUrl)}x, cached batch of ${cBatch}`);
	await page.close();
	await new Promise(r => setTimeout(r, 2000));	// closed for a moment, as an app between two days
	const page2 = await ctx.newPage();
	page2.on('pageerror', e => errors.push(`pageerror ${e.message}`));
	await page2.goto(BASE);
	await ready(page2);
	const next = { css: await css(page2), ver: await versionLine(page2), caches: await cacheNames(page2) };
	check(next.css === 'ccccccc' && next.ver.includes('ccccccc') && JSON.stringify(next.caches) === '["wortnest-ccccccc"]', 'update: a release that waited, the next start takes it, all of it', JSON.stringify(next));
	check(Object.keys(await page2.evaluate(() => window.__wortnest.state().solves)).length === 1 && await view(page2) === 'end', 'update: … with the solve, on its end screen');
	check((await txt(page2, '#toast')).includes('Neue Version geladen.'), 'update: … and says "Neue Version geladen."');
	// a release found while the page is still starting (a reload on an iPhone):
	// it takes over without a notice first
	await page2.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
		const t = document.getElementById('toast');
		new MutationObserver(() => { if (!t.hidden) sessionStorage.setItem('toasts', `${sessionStorage.getItem('toasts') || ''}|${t.textContent}`); }).observe(t, { attributes: true, childList: true, subtree: true });
	}));
	await page2.waitForTimeout(3500);
	ROOT = build('ddddddd');
	await page2.reload();
	await page2.waitForTimeout(6000);
	await ready(page2);
	const toasts = await page2.evaluate(() => sessionStorage.getItem('toasts') || '');
	check(!toasts.includes('Neue Version da.'), 'update: found at the start, no "Neue Version da." flash', toasts);
	const took = await css(page2);
	check(took === 'ddddddd' ? toasts.includes('Neue Version geladen.') : took === 'ccccccc', `update: found at the start, ${took === 'ddddddd' ? 'it took over and said so' : 'held back by Chromium, the old release whole'}`, `${took} ${toasts}`);
	check(!errors.length, 'offline and updates: no errors in the console', errors.join(' | '));
	{
		// a server answering with another release's file (a CDN during a deploy): that release
		// installs nothing, the running one stays whole, the error log names the file (its half-filled
		// cache stays until a release takes over: it may be the running release's own, from a nudge)
		const E = build('eeeeeee');
		cpSync(join(BUILDS, 'ddddddd', 'app.css'), join(E, 'app.css'));
		const before = await css(page2);
		ROOT = E;
		await askUpdate(page2).catch(() => {});
		let log = '';
		for (const until = Date.now() + 15000; Date.now() < until && !log.includes('eeeeeee'); await page2.waitForTimeout(200)) log = await page2.evaluate(() => localStorage.getItem('wortnest.errors') || '');
		const waits = await page2.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!(r.installing || r.waiting)));
		check(log.includes('eeeeeee: install failed: app.css: not this release\'s file') && !waits && await css(page2) === before, 'update: a release whose server sends another release\'s file installs nothing, the running one stays', `${waits ? 'waits ' : ''}${before}->${await css(page2)} ${JSON.stringify(await cacheNames(page2))} ${log.slice(-600)}`);
	}
	await ctx.close();
	ROOT = REPO;
}
// "Neue Version laden" in Einstellungen: the newest already, offline, a new one during a game
if (part('offline') && slice('load')) {
	{
		ROOT = build('eeeeeee');
		const { ctx, page, errors, missing } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		check(await swReady(page), 'load new: the worker controls the page');
		const words = Object.entries((await W(page)).targets);
		await page.click('#pausecard');
		await drag(page, words[0][1].paths[0]);
		const before = await W(page);
		await page.click('.hdr [data-open="settings"]');
		check(await txt(page, '#sVer') === `Version ${VERSION} · eeeeeee`, 'load new: Einstellungen, Version: the version and the commit', await txt(page, '#sVer'));
		const said = t => page.waitForFunction(x => document.getElementById('sUpd').textContent === x, t, { timeout: 15000 }).then(() => true, () => false);
		await page.click('[data-act="update"]');
		check(await said('Das ist die neueste Version.'), 'load new: nothing newer: "Das ist die neueste Version."', await txt(page, '#sUpd'));
		await page.evaluate(() => { document.getElementById('toast').hidden = true; });
		await shot(page, { path: `${SHOTS}/update-button-390.png` });
		// the server doesn't answer with a worker (Chromium's offline mode doesn't reach the
		// worker's update fetch; a missing sw.js fails it the same way)
		ROOT = join(BUILDS, 'gone');
		await page.click('[data-act="update"]');
		check(await said('Keine Verbindung. Später noch einmal.'), 'load new: no answer from the server: "Keine Verbindung."', await txt(page, '#sUpd'));
		// a network that hangs (the request goes out, no answer comes; Safari waited 90 s and more):
		// "Keine Verbindung." after 15 s on the page's clock, the button usable again
		hang(/\/sw\.js$/);
		await page.click('[data-act="update"]');
		const looking = { t: await txt(page, '#sUpd'), off: await page.$eval('[data-act="update"]', b => b.disabled) };
		await page.clock.runFor(14000);
		await page.waitForTimeout(300);
		const at14 = await txt(page, '#sUpd');
		await page.clock.runFor(1500);
		const hungUp = await said('Keine Verbindung. Später noch einmal.');
		check(looking.t === 'Sucht …' && looking.off && at14 === 'Sucht …' && hungUp && !(await page.$eval('[data-act="update"]', b => b.disabled)), 'load new: a network that hangs: "Sucht …" for 15 s, then "Keine Verbindung." and the button usable again', `${JSON.stringify(looking)}, at 14 s "${at14}", then "${await txt(page, '#sUpd')}"`);
		hang(null);
		// the browser compares its old copy of sw.js while the server has a new release (Safari did),
		// and a register() under a new URL brings nothing either: not "the newest" but "lädt nicht"
		ROOT = build('fffffff');
		STALE = true;
		await page.evaluate(() => { const C = ServiceWorkerContainer.prototype; C.realRegister = C.register; C.register = function () { return this.getRegistration(); }; });
		// the page's waits for a late report and for the nudge run on its clock, stepped here (nothing
		// installs in this case however long it waits)
		const saidSoon = async t => { for (let i = 0; i < 150; i++) { if (await txt(page, '#sUpd') === t) return true; await page.clock.runFor(1000); await page.waitForTimeout(100); } return false; };
		await page.click('[data-act="update"]');
		check(await saidSoon('Die neue Version lädt nicht. Später noch einmal.'), 'load new: the server has a new release, the browser installs nothing: "lädt nicht", never "neueste"', await txt(page, '#sUpd'));
		check((await page.evaluate(() => localStorage.getItem('wortnest.errors') || '')).includes('the server has fffffff, the browser installs nothing'), 'load new: … and the error log says so');
		// a new release reported a moment late: waited for, no nudge
		STALE = false;
		await page.evaluate(() => { ServiceWorkerContainer.prototype.register = ServiceWorkerContainer.prototype.realRegister; });
		await page.evaluate(() => { const P = ServiceWorkerRegistration.prototype; P.realUpdate = P.update; P.update = function () { setTimeout(() => P.realUpdate.call(this), 500); return Promise.resolve(this); }; });
		const loaded = await Promise.all([page.waitForEvent('load', { timeout: 45000 }), page.click('[data-act="update"]')]).then(() => true, () => false);
		check(loaded, 'load new: a new release during a game, reported late by the browser: the page reloads');
		await ready(page);
		const after = await W(page);
		check(await css(page) === 'fffffff' && (await versionLine(page)).includes('fffffff'), 'load new: … into the new release', await css(page));
		check(await view(page) === 'play' && after.startedAt === before.startedAt && JSON.stringify(after.found) === JSON.stringify(before.found) && !after.solved, 'load new: … the game goes on with its words and start', JSON.stringify({ b: before.found, a: after.found }));
		check((await txt(page, '#toast')).includes('Neue Version geladen.'), 'load new: … and says "Neue Version geladen."', await txt(page, '#toast'));
		check(JSON.stringify(await cacheNames(page)) === '["wortnest-fffffff"]', 'load new: the old release\'s cache is gone', JSON.stringify(await cacheNames(page)));
		const script = () => page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => { const w = r.installing || r.waiting || r.active; return w && w.scriptURL.replace(/^.*\//, ''); }));
		check(await script() === 'sw.js', 'load new: … its worker still sw.js (no nudge when the release comes)', await script());
		// Safari's case: the browser's look never finds the new release; the nudge (sw.js?r=<release>)
		// does
		STALE = true;
		ROOT = build('1111111');
		await page.click('.hdr [data-open="settings"]');
		const nudged = await Promise.all([page.waitForEvent('load', { timeout: 45000 }), page.click('[data-act="update"]')]).then(() => true, () => false);
		check(nudged, 'load new: the browser\'s update() finds nothing, the server has a new release: the page reloads');
		await ready(page);
		check(await css(page) === '1111111' && await script() === 'sw.js?r=1111111', 'load new: … into the new release, its worker registered as sw.js?r=1111111', `${await css(page)} ${await script()}`);
		check(JSON.stringify(await cacheNames(page)) === '["wortnest-1111111"]', 'load new: … the old release\'s cache gone', JSON.stringify(await cacheNames(page)));
		// the next start registers the URL it has: nothing installs again
		await page.reload();
		await ready(page);
		await page.waitForTimeout(6000);
		check(await css(page) === '1111111' && await script() === 'sw.js?r=1111111' && !(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!(r.installing || r.waiting)))), 'load new: the next start installs nothing anew', `${await script()}`);
		await page.click('.hdr [data-open="settings"]');
		const [dr] = await Promise.all([page.waitForEvent('download'), page.click('.sheet [data-act="debug"]')]);
		await dr.saveAs(`${SHOTS}/update-report.json`);
		const u = JSON.parse(readFileSync(`${SHOTS}/update-report.json`, 'utf8')).update;
		// WebKit's page sometimes never sees the last step after a takeover reload (the worker itself
		// says activated); the page's code doesn't depend on it, the report shows what the page sees
		check(u && u.page === '1111111' && u.server === '1111111' && u.script.endsWith('/sw.js?r=1111111') && JSON.stringify(u.releases) === '["wortnest-1111111"]' && (/active activated/.test(u.workers) || (WEBKIT && /active activating/.test(u.workers))) && u.trace.some(t => t.includes('registered')) && u.trace.some(t => t.includes('check: server 1111111')), 'load new: the debug report names the page\'s release, the server\'s, the workers and their script, the caches, what was seen (the look at every start too)', JSON.stringify(u));
		await page.click('[data-close]');
		// at a start, the same: the page's look finds the server newer, the browser's nothing; the
		// nudge's release waits for the toast or the next start (Home Screen apps never press the button)
		ROOT = build('2222222');
		await page.reload();
		await ready(page);
		check(await waiting(page, 'sw.js?r=2222222'), 'start: the browser\'s update() finds nothing, the server is newer: the nudge installs it', await script());
		check(!errors.length, 'load new: no errors in the console', `${errors.join(' | ')}${errors.length ? `; missing: ${missing.join(' ')}` : ''}`);
		await ctx.close();
	}
	ROOT = REPO;
	STALE = false;
}
// "Neue Version laden" right after the app came back to the front with a game on the board: the
// page's own look (visibilitychange) has begun installing the server's new release, which takes a
// while. WebKit answers the button's update() only after that install, past the 15 s the button
// gives the network: it must wait for the install, not say "Keine Verbindung.". And the takeover's
// retired worker is no error; what the update code saw stays in the debug report over the reload
if (part('offline') && slice('race')) {
	ROOT = build('a0a0a0a');
	// a first visit: the page sees its first release install (it watched that worker since)
	const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
	check(await swReady(page), 'race: the worker controls the page');
	const g = await W(page);
	await page.click('#pausecard');
	await page.clock.runFor(600);
	await drag(page, Object.values(g.targets)[0].paths[0]);
	await page.clock.runFor(61000);	// past the look's once a minute
	await page.evaluate(() => { window.untouched = true; });
	ROOT = build('b0b0b0b');
	// the new release's install takes 17 s (one of its files that long), past the button's 15 s
	SLOW = { re: /\/src\/ui\/app\.js$/, ms: 17000 };
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await page.waitForTimeout(300);
	await page.click('.hdr [data-open="settings"]');
	const said = [];
	let reloaded = false;
	await page.click('[data-act="update"]');
	for (const until = Date.now() + 40000; Date.now() < until && !reloaded; await page.waitForTimeout(250)) {
		const s = await page.evaluate(() => ({ same: window.untouched, t: (document.getElementById('sUpd') || {}).textContent })).catch(() => null);
		if (!s) continue;
		if (!s.same) reloaded = true;
		else if (said.at(-1) !== s.t) said.push(s.t);
	}
	SLOW = null;
	await ready(page);
	check(reloaded && !said.includes('Keine Verbindung. Später noch einmal.') && said.includes('Lädt die neue Version …') && await css(page) === 'b0b0b0b', 'race: the button tapped while the new release still installs: "Lädt die neue Version …", then the page reloads into it (no "Keine Verbindung.")', `${reloaded ? 'reloaded' : 'no reload'}, ${await css(page)}: ${said.join(' / ')}`);
	const W1 = await W(page);
	check(W1 && W1.found.length === 1 && !W1.solved, 'race: … the game goes on');
	const log = await page.evaluate(() => localStorage.getItem('wortnest.errors') || '');
	check(!log.includes('dropped'), 'race: a takeover is no error: the retired release isn\'t logged as dropped', log);
	const rep = await page.evaluate(() => import('./src/ui/update.js').then(m => m.swReport()));
	const at = re => rep.trace.findIndex(t => re.test(t));
	const [a, b, c] = [at(/page a0a0a0a started/), at(/Neue Version laden: page a0a0a0a, server b0b0b0b/), at(/page b0b0b0b started/)];
	check(a >= 0 && b > a && c > b && rep.trace.every(t => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /.test(t)), 'race: the debug report\'s update trace keeps the page before the reload: its start, the tap, then the new page', JSON.stringify(rep.trace));
	check(at(/Neue Version laden: reload/) > b, 'race: … and the button\'s outcome', JSON.stringify(rep.trace));
	// a release that fails to install is still logged (the server sends another release's file)
	const C = build('c0c0c0c');
	cpSync(join(BUILDS, 'a0a0a0a', 'app.css'), join(C, 'app.css'));
	ROOT = C;
	await askUpdate(page).catch(() => {});
	let log2 = '';
	for (const until = Date.now() + 15000; Date.now() < until && !(log2.includes('dropped') && log2.includes('c0c0c0c')); await page.waitForTimeout(200)) log2 = await page.evaluate(() => localStorage.getItem('wortnest.errors') || '');
	check(log2.includes('a new release was dropped before it took over') && log2.includes('c0c0c0c: install failed'), 'race: a release that fails to install is still logged as dropped', log2.slice(-600));
	// the trace is capped
	for (let i = 0; i < 70; i++) await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))).then(() => page.clock.fastForward(61000));
	const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('wortnest.updatetrace') || '[]').length);
	check(kept > 0 && kept <= 60, 'race: the stored trace keeps the last 60 lines', `${kept}`);
	check(!errors.length, 'race: no errors in the console', errors.join(' | '));
	await ctx.close();
	ROOT = REPO;
}
// a new release at the start with a game on the board (the app opened again mid-game): the page and
// its files stay of one release, nothing reloads under the player, the toast comes after the game;
// a takeover the worker answers late: at once while untouched, else the toast. And a sheet shut by a
// tap beside it offers a release that came meanwhile, as its X does
if (part('offline') && slice('start')) {
	const T = { ctx: { isMobile: true, hasTouch: true } };
	const code = page => page.evaluate(() => import('./src/build.js').then(m => m.buildInfo().commit));
	const origin = page => page.evaluate(() => performance.timeOrigin);
	const loads = async (page, commit) => {
		for (const until = Date.now() + 10000; Date.now() < until; await page.waitForTimeout(200)) if (await code(page).catch(() => '?') === commit) { await ready(page); return true; }
		return false;
	};
	const reopen = async (ctx, errors) => {
		const p = await ctx.newPage();
		p.on('pageerror', e => errors.push(`pageerror ${e.message}`));
		await p.goto(BASE);
		await ready(p);
		return p;
	};
	const solveRest = async (page, g) => {
		if (await vis(page, '#pausecard')) { await page.click('#pausecard'); await page.clock.runFor(600); }
		for (const [w, t] of Object.entries(g.targets)) if (!(await W(page)).found.includes(w)) await drag(page, t.paths[0]);
		await page.clock.runFor(1100);	// the end screen comes 900 ms after the solve
		await page.waitForTimeout(300);
	};
	{
		// a game of today begun under one release, the app closed; a new release on the server
		ROOT = build('3333333');
		const { ctx, page, errors } = await open({ ...T, state: stateWith() });
		check(await swReady(page), 'start: the worker controls the page');
		const g = await W(page);
		await page.click('#pausecard');
		await page.clock.runFor(600);
		await drag(page, Object.values(g.targets)[0].paths[0]);
		await page.close();
		ROOT = build('4444444');
		const p = await reopen(ctx, errors);
		const g0 = await W(p);
		await p.waitForTimeout(5000);	// untouched: the start's own look finds the new release
		const t0 = await origin(p), s = { code: await code(p), css: await css(p), paused: g0 && g0.pausedBy, found: g0 && g0.found.length };
		check(s.paused && s.found === 1 && s.code === s.css, 'start: a game restored, a new release found: 5 s on, the page\'s code and its files are of one release', JSON.stringify(s));
		await solveRest(p, g0);
		const e = { reloaded: (await origin(p).catch(() => 0)) !== t0 };
		await loads(p, '4444444');
		check(await view(p) === 'end' && await code(p) === '4444444' && await css(p) === '4444444', `start: … solved (${JSON.stringify(e)}): the new release, its end screen`, `${await code(p)} ${await view(p)}`);
		check(!errors.length, 'start: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// a release waits; at the next start (a reload: the old release keeps the page meanwhile, so
		// the new one still waits) the worker answers the takeover only after 6 s, when the page has
		// gone on with the old release and restored the game
		ROOT = build('5555555');
		const { ctx, page: p, errors } = await open({ ...T, state: stateWith() });
		await swReady(p);
		const g = await W(p);
		await p.click('#pausecard');
		await p.clock.runFor(600);
		await drag(p, Object.values(g.targets)[0].paths[0]);
		ROOT = build('6666666');
		await askUpdate(p);
		check(await waiting(p), 'start, late takeover: a release waits');
		await p.addInitScript(() => {
			const P = ServiceWorker.prototype, post = P.postMessage;
			P.postMessage = function (m, ...a) { if (m === 'skip') { setTimeout(() => post.call(this, m, ...a), 6000); return undefined; } return post.call(this, m, ...a); };
		});
		// untouched: the takeover reloads at once, the game restored again (it used to wait for the game's end)
		await p.reload();
		await ready(p);
		const first = { code: await code(p), paused: ((await W(p)) || {}).pausedBy };
		let took = false;
		for (let k = 0; k < 50 && !took; k++) { await p.waitForTimeout(200); took = await code(p).then(c => c === '6666666', () => false); }
		await ready(p);
		const g1 = await W(p), u = { first, code: await code(p).catch(() => '?'), css: await css(p).catch(() => '?'), found: g1 && g1.found.length, paused: g1 && g1.pausedBy };
		check(first.code === '5555555' && first.paused && u.code === '6666666' && u.css === '6666666' && u.found === 1 && u.paused, 'start, late takeover, untouched: the page reloads into the new release at once, the game restored', JSON.stringify(u));
		// touched first: the game goes on, no reload; after it the new release loads
		ROOT = build('7777777');
		await askUpdate(p);
		check(await waiting(p), 'start, late takeover: another release waits');
		await p.reload();
		await ready(p);
		const t0 = await origin(p), g2 = await W(p), c0 = await code(p);
		await p.click('#pausecard');
		await p.waitForTimeout(6000);
		const now = (await W(p)) || {};
		const v = { c0, reloaded: (await origin(p)) !== t0, code: await code(p), runs: !!now.startedAt && !now.pausedBy, controller: await p.evaluate(() => (navigator.serviceWorker.controller ? navigator.serviceWorker.controller.state : '-')), toast: await vis(p, '#toast') };
		check(c0 === '6666666' && !v.reloaded && v.code === '6666666' && v.runs && !v.toast, 'start, late takeover after a touch: no reload, the game runs on, no toast during it', JSON.stringify(v));
		await solveRest(p, g2);
		check(await loads(p, '7777777') && await css(p) === '7777777' && await view(p) === 'end', 'start, late takeover after a touch: … solved: the new release loads, page and files, the end screen back', `${await code(p)} ${await view(p)}`);
		check(!errors.length, 'start, late takeover: no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// today solved; a sheet open when a new release is ready; shut by a tap on the dimmed page
		ROOT = build('8888888');
		const { ctx, page, errors } = await open({ ...T, state: stateWith([TODAY]) });
		await swReady(page);
		await page.mouse.click(5, 300);	// a first touch: the start is over
		await page.clock.runFor(5000);	// the start's own toast ("Neue Version geladen.": a build, not this checkout) gone
		await page.click('#end [data-open="archive"]');
		ROOT = build('9999999');
		await askUpdate(page);
		check(await waiting(page), 'sheet: a new release waits while the Archiv is open');
		await page.waitForTimeout(500);
		const under = (await vis(page, '#toast')) && await txt(page, '#toast');
		const onScrim = await page.evaluate(() => document.elementFromPoint(10, 10) === document.getElementById('scrim'));
		const still = await code(page);
		await page.mouse.click(10, 10);
		check(!under && onScrim && still === '8888888' && await loads(page, '9999999'), 'sheet: shut by a tap beside it: the new release loads (not while it was open)', `under ${under}, on the scrim ${onScrim}, before ${still}`);
		check(!errors.length, 'sheet: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// "Beenden" offers its Undo for 8 s: a release that comes meanwhile waits for them
		ROOT = build('aaaa111');
		const { ctx, page, errors } = await open({ ...T, state: stateWith([TODAY]) });
		await swReady(page);
		await page.mouse.click(5, 300);
		await page.clock.runFor(5000);
		await page.click('#bAgain'); await page.clock.runFor(600);
		await page.click('#pausecard'); await page.clock.runFor(600);
		ROOT = build('bbbb222');
		await page.click('#bStop');
		await askUpdate(page);
		check(await waiting(page), 'undo: a new release waits while "Rückgängig" is on offer');
		await page.waitForTimeout(500);
		const during = await txt(page, '#toast'), still = await code(page);
		await page.clock.runFor(8000);
		check(during.includes('Rückgängig') && still === 'aaaa111' && await loads(page, 'bbbb222'), 'undo: "Rückgängig" stays its 8 s, then the new release loads', `${during}, ${still}`);
		check(!errors.length, 'undo: … no errors', errors.join(' | '));
		await ctx.close();
	}
	ROOT = REPO;
}

// a new release that comes while no game runs loads at once, back where the page was: today's end
// screen, an older day's, a Kopfnuss not begun; never into a game, a paused one neither
if (part('offline') && slice('alone')) {
	const code = page => page.evaluate(() => import('./src/build.js').then(m => m.buildInfo().commit)).catch(() => '?');
	const comes = async (page, commit) => {
		await lookDone(page);
		ROOT = build(commit);
		await askUpdate(page).catch(() => {});	// the reload may cut the question off
		for (const until = Date.now() + 10000; Date.now() < until; await page.waitForTimeout(200)) if (await code(page) === commit) { await ready(page); return true; }
		return false;
	};
	ROOT = build('a10e001');
	const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith(['2026-12-13', TODAY]) });
	await swReady(page);
	await page.mouse.click(5, 300);	// a first touch: the start is over
	check(await comes(page, 'a10e002') && await css(page) === 'a10e002' && await view(page) === 'end', 'alone: the new release loads at once, page and files, the end screen back', await code(page));
	check((await txt(page, '#toast')).includes('Neue Version geladen.'), 'alone: … and says "Neue Version geladen."', await txt(page, '#toast'));
	await page.click('#end [data-open="archive"]');
	await page.click('[data-day="2026-12-13"]');
	check(await comes(page, 'a10e003') && await view(page) === 'end' && (await txt(page, '#day')).includes('13.12.'), 'alone: an older day\'s end screen comes back', await txt(page, '#day'));
	await page.click('#bKn');
	const kn = (await W(page)).puzzle;
	check(await comes(page, 'a10e004') && (await W(page)).puzzle === kn && !(await W(page)).startedAt, 'alone: a Kopfnuss not begun comes back', await txt(page, '#day'));
	await page.clock.runFor(600);
	await page.click('#pausecard'); await page.clock.runFor(600);
	await hide(page, true); await hide(page, false);
	const g = await W(page);
	await comes(page, 'a10e005').catch(() => {});
	const n = await W(page);
	check(await code(page) === 'a10e004' && !!g.startedAt && !!g.pausedBy && n.startedAt === g.startedAt && !(await vis(page, '#toast')), 'alone: a paused game: nothing loads, no notice', `${await code(page)} ${g.pausedBy}`);
	check(!errors.length, 'alone: no errors', errors.join(' | '));
	await ctx.close();
	ROOT = REPO;
}

// ---------- the game open in two tabs: each holds the whole state, none writes over the other's ----------
if (part('tabs')) {
	const YDAY = addDays(TODAY, -1), id = DAYS.get(TODAY).id;
	const stored = page => page.evaluate(() => { const s = JSON.parse(localStorage.getItem('wortnest.state') || 'null'); return s && { solves: Object.values(s.solves).map(x => x.date).sort().join(), current: Object.values(s.current).map(x => `${x.date}:${x.found.length}`).join(), hide: s.settings.hideTime }; });
	/** a tab that was open first and lies behind, and a second one in front, some minutes later */
	const two = async (before = async () => {}) => {
		const a = await open({ state: stateWith([YDAY]) });
		await before(a.page);
		await hide(a.page, true);
		const b = await a.ctx.newPage();
		b.on('pageerror', e => a.errors.push(e.message));
		await b.clock.install({ time: new Date(at(TODAY).getTime() + 5 * 60000) });
		await b.goto(BASE); await ready(b);
		return { ...a, b };
	};
	const start = async p => { await p.click('#pausecard'); await p.clock.runFor(600); };
	const find = async (p, n) => { const st = await W(p); for (const w of Object.keys(st.targets).filter(w => !st.found.includes(w)).slice(0, n)) await drag(p, st.targets[w].paths[0]); };
	{
		const { ctx, page: a, b, errors } = await two();
		await start(b); await find(b, 99); await b.clock.runFor(1500);
		await hide(b, true); await hide(a, false);
		check(await view(a) === 'end', 'tabs: solved in the other tab: this one shows its end screen when it comes back');
		await a.click('#bAgain'); await a.clock.runFor(600); await start(a);
		check((await stored(a)).solves === `${YDAY},${TODAY}`, 'tabs: … and playing on here keeps that solve', JSON.stringify(await stored(a)));
		check(!errors.length, 'tabs: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// the same game goes on in the other tab; the old tab closed from behind writes nothing
		const { ctx, page: a, b, errors } = await two(async p => { await start(p); await find(p, 2); });
		check((await W(b)).found.length === 2, 'tabs: a second tab goes on with the game as the first left it');
		await start(b); await find(b, 2);
		await a.evaluate(() => dispatchEvent(new Event('pagehide')));
		check((await stored(b)).current === `${TODAY}:4`, 'tabs: the older tab shut from behind keeps the newer one\'s words', JSON.stringify(await stored(b)));
		await b.click('.hdr [data-open="settings"]'); await b.click('label[for="sHide"]');
		await hide(b, true); await hide(a, false);
		// WebKit passes a tab's save on to the other a moment late; the page reads it then, at the storage event
		for (const until = Date.now() + 5000; Date.now() < until && ((await W(a)).found.length !== 4 || await vis(a, '#ctime'));) await a.waitForTimeout(50);
		const s = await W(a);
		check(s.puzzle === id && s.found.length === 4 && s.pausedBy && !(await vis(a, '#ctime')), 'tabs: … come back to, it goes on from there, with the setting changed there', JSON.stringify([s.found.length, s.pausedBy]));
		check(!errors.length, 'tabs: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// both in front, side by side: what one saves the other reads at once
		const { ctx, page: a, b, errors } = await two();
		await hide(a, false);
		await start(b); await find(b, 99); await b.clock.runFor(1500);
		const until = Date.now() + 5000;
		while (await view(a) !== 'end' && Date.now() < until) await a.waitForTimeout(100);
		check(await view(a) === 'end', 'tabs: two windows side by side: solved in one, the other shows it');
		check(!errors.length, 'tabs: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		const { ctx, page: a, b, errors } = await two(async p => { await start(p); await find(p, 1); });
		await b.click('.hdr [data-open="settings"]');
		await Promise.all([b.waitForEvent('load'), b.click('[data-act="delete-all"]')]);
		await ready(b);
		await a.waitForTimeout(500);
		await hide(a, false).catch(() => {}); await ready(a); await hide(a, true);
		check(await view(a) === 'intro' && !((await stored(a)) || { solves: '' }).solves && !((await stored(a)) || { current: '' }).current, 'tabs: "Alle Daten löschen" in one tab: the other starts anew too, nothing comes back', JSON.stringify([await view(a), await stored(a)]));
		await Promise.all([b.waitForEvent('load'), b.click('#toast [data-act="toast"]')]);
		await ready(b);
		check((await stored(b)).solves === YDAY && (await stored(b)).current === `${TODAY}:1`, 'tabs: … its Undo brings all back', JSON.stringify(await stored(b)));
		await ctx.close();
		check(!errors.length, 'tabs: … no errors', errors.join(' | '));
	}
}

// ---------- the end screen's edges: Teilen with no share sheet and no clipboard, the example from
// the end, the page in another site's frame ----------
if (part('end') && slice('edges')) {
	{
		// "Beenden" while a found word still flashes (0.45 s): the board is gone when the flash ends
		const { ctx, page, errors } = await open({ state: stateWith([TODAY]) });
		await page.click('#bAgain'); await page.clock.runFor(600);
		await page.click('#pausecard'); await page.clock.runFor(600);
		await page.clock.pauseAt(new Date(at(TODAY).getTime() + 60000));
		const path = Object.values((await W(page)).targets)[0].paths[0];
		const [x0, y0] = await xy(page, path[0]);
		await page.mouse.move(x0, y0); await page.mouse.down();
		for (const i of path.slice(1)) { const [x, y] = await xy(page, i); await page.mouse.move(x, y, { steps: 4 }); }
		await page.mouse.up();
		await page.click('#bStop');
		await page.clock.runFor(1000).catch(e => errors.push(e.message));
		check(await view(page) === 'end' && !errors.length, 'end: "Beenden" right after a found word: the end screen, no error', errors.join(' | '));
		await ctx.close();
	}
	{
		const { ctx, page, errors } = await open({ state: stateWith([TODAY]) });
		check(await view(page) === 'end', 'end: today solved, its end screen');
		// no share sheet (a desktop), no clipboard API: the hidden textarea and execCommand('copy')
		const copy = ok => page.evaluate(ok => {
			document.getElementById('toast').hidden = true;
			window.__out = '';
			Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new DOMException('no', 'NotAllowedError'); } } });
			document.execCommand = c => { const t = document.activeElement; if (c === 'copy' && ok && t && t.tagName === 'TEXTAREA') window.__out = t.value.slice(t.selectionStart, t.selectionEnd); return ok; };
		}, ok);
		await copy(true);
		await page.click('#bShare');
		await page.waitForTimeout(50);
		const out = await page.evaluate(() => window.__out);
		check(out.startsWith(`Wortnest, ${shareDay(TODAY)}\n`) && out.endsWith(CANON) && (await txt(page, '#toast')) === 'Kopiert.' && !(await page.$('textarea')), 'end: Teilen without clipboard API: the whole text copied by the old way, "Kopiert.", the textarea gone', out.split('\n')[0]);
		await copy(false);
		await page.click('#bShare');
		await page.waitForTimeout(50);
		check((await txt(page, '#toast')) === 'Kopieren geht in diesem Browser nicht.' && await page.evaluate(() => document.getElementById('toast').classList.contains('warn')), 'end: Teilen when nothing copies: "Kopieren geht in diesem Browser nicht."', await txt(page, '#toast'));
		// "Probierrätsel noch einmal" from the end screen comes back to it
		await page.click('.hdr [data-open="help"]');
		await page.click('[data-act="example"]');
		check(await view(page) === 'intro', 'end: the example from the end screen');
		await page.click('#bSkip');
		check(await view(page) === 'end' && isHead(await txt(page, '#day'), TODAY, false), 'end: … and back on the end screen', `${await view(page)} ${await txt(page, '#day')}`);
		check(!errors.length, 'end: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	{
		// another site frames the page: it doesn't start, a link opens it on its own. The page asks
		// only whether it is the top window; the framing page here has its origin (a frame of another
		// local origin doesn't load in the headless browser)
		const ctx = await browser.newContext();
		const page = await ctx.newPage();
		const framer = `${BASE}framer.html`;
		await page.route(framer, r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><iframe src="${BASE}" width="400" height="300"></iframe>` }));
		await page.goto(framer);
		const f = await (await page.waitForSelector('iframe')).contentFrame();
		await f.waitForSelector('.framed', { timeout: 8000 }).catch(() => {});
		const a = await f.evaluate(() => { const l = document.querySelector('.framed a'); return { text: document.body.textContent, href: l && l.href, target: l && l.target, rel: l && l.rel, board: !!document.querySelector('#board, #end:not([hidden])') }; });
		check(a.text === 'Wortnest läuft nur als eigene Seite. Direkt öffnen.' && a.href === BASE && a.target === '_blank' && /noopener/.test(a.rel) && !a.board, 'frame: in another site\'s frame the page doesn\'t start; "Direkt öffnen" opens it on its own', JSON.stringify(a));
		await ctx.close();
	}
}

// ---------- the end screen's words: the line of the time played, three notable ones, the missed ones ----------
if (part('end') && slice('words')) {
	const D1 = '2026-12-12', p1 = DAYS.get(D1), sec = o => Object.fromEntries(Object.entries(o).map(([w, s]) => [w, s * 1000]));
	// a made-up game on the first day's board: 14 words and 3 bonus words in 2:49
	const targets = sec({ POST: 9, OSTEN: 15, APOSTEL: 29, EITEL: 31, GELTEN: 34, KAPITEL: 65, LEITEN: 73, POSTEN: 78, SEITE: 79, SELEN: 127, SELTEN: 139, STELE: 143, STIEL: 162, VORPOSTEN: 169 });
	const extra = sec({ SEITEN: 45, GELTE: 52, POSTE: 152 });
	const game = o => solveOf(D1, p1, { found: Object.keys(targets), ms: 139000, active: 169000, bonus: Object.keys(extra), activeAt: { ...targets, ...extra }, foundAt: targets, ...o });
	const show = (solve, st = {}) => open({ ctx: { isMobile: true, hasTouch: true }, time: at(D1), state: stateOf([solve], st) });
	/** what is marked: chips; dots; cards; missed chips */
	const marked = page => page.evaluate(() => ['#eFound .chip.sel', '#eDots .sel', '#eCards .sel', '#eExtra .sel'].map(s => [...document.querySelectorAll(s)].map(e => e.dataset.gloss || e.dataset.w || e.dataset.special).join(' ') || '-').join('; '));
	const NONE = '-; -; -; -';
	const cards = page => page.$$eval('.scard', c => c.map(x => [...x.querySelectorAll('.sk, .wd, .sv')].map(e => e.textContent).join(' ')).join(' | '));
	const found = page => page.$$eval('#eFound .chip', c => c.map(x => x.dataset.gloss + (x.classList.contains('b') ? '+' : '')).join(' '));
	const tap = (page, w) => page.click(`#eFound [data-gloss="${w}"]`);
	{
		const { ctx, page, errors } = await show(game());
		await glossDone(page);
		check((await txt(page, '#eCmp')) === 'Spielzeit 2:49 · erwartet 3:01 · 0:12 schneller' && !(await vis(page, '#eWhy')), 'words: the time played against the expected one', await txt(page, '#eCmp'));
		await page.click('#eCmp');
		check((await txt(page, '#eWhy')) === 'Gelöst in 2:19: Spielzeit minus 0:30 für 3 Extrawörter. Erwartet: geschätzt aus dem Brett.' && await vis(page, '#eWhy'), 'words: a tap on it says how the two come about', await txt(page, '#eWhy'));
		await page.click('#eCmp');
		check(!(await vis(page, '#eWhy')), 'words: a second tap shuts it');
		check(await found(page) === 'POST OSTEN APOSTEL EITEL GELTEN SEITEN+ GELTE+ KAPITEL LEITEN POSTEN SEITE SELEN SELTEN STELE POSTE+ STIEL VORPOSTEN', 'words: the chips in the order found, Extrawörter among them in their colour', await found(page));
		const dots = await page.$$eval('#eDots i', d => d.map(x => `${x.dataset.w}${x.classList.contains('b') ? '+' : ''} ${x.style.left}`));
		check(dots.length === 17 && dots[5] === 'SEITEN+ 26.6%' && dots[11] === 'SELEN 75.1%' && dots[16] === 'VORPOSTEN 100%' && (await txt(page, '#eLine')) === '0:002:49', 'words: the Zeitstrahl from 0:00 to 2:49, a dot per word at its time', dots.join(', '));
		check(await cards(page) === 'Längste Suche SELEN 0:48 | Schnellste drei APOSTEL, EITEL, GELTEN 0:05 | Letztes Wort VORPOSTEN 2:49', 'words: Längste Suche, Schnellste drei, Letztes Wort', await cards(page));
		const missed = p1.bonus.filter(w => !(w in extra));
		check((await txt(page, '#eMissed h2')) === 'Hätte es noch gegeben' && (await page.$$eval('#eExtra .chip', c => c.map(x => x.dataset.gloss).join())) === missed.join(), `words: "Hätte es noch gegeben": the ${missed.length} missed ones, all at once`);
		// a chip: its dot, the card with its time and meaning
		for (const [w, marks, say] of [['SELEN', 'SELEN; SELEN; 0; -', 'Gefunden nach 2:07, 0:48 nach SEITE'], ['SEITEN', 'SEITEN; SEITEN; -; -', 'Extrawort nach 0:45, 0:11 nach GELTEN'], ['POST', 'POST; POST; -; -', 'Gefunden nach 0:09, das erste Wort']]) {
			await tap(page, w);
			const m = await marked(page), t = await txt(page, '#eWord .when');
			check(m === marks && t === say && (await page.$$('#eWord .gloss li')).length > 0, `words: a tap on ${w} marks its dot; when it was found, what it means`, `${m}: ${t}`);
		}
		await tap(page, 'POST');
		check(await marked(page) === NONE && !(await page.$('.gcard')), 'words: a second tap closes it');
		// a notable one: its chips and dots, the card under the three
		await page.click('[data-special="1"]');
		check(await marked(page) === 'APOSTEL EITEL GELTEN; APOSTEL EITEL GELTEN; 1; -' && (await txt(page, '#eSpecialWord')).trim() === 'APOSTEL, EITEL, GELTEN zwischen 0:29 und 0:34 gefunden' && !(await page.$('#eWord .gcard')), 'words: Schnellste drei marks the three, its card under the cards', `${await marked(page)}: ${await txt(page, '#eSpecialWord')}`);
		await page.click('[data-special="0"]');
		check(await marked(page) === 'SELEN; SELEN; 0; -' && (await txt(page, '#eSpecialWord .when')) === 'Gefunden nach 2:07, 0:48 nach SEITE' && (await page.$$('#eSpecialWord .gloss li')).length > 0, 'words: Längste Suche: the word, its time and meaning', await marked(page));
		// a missed one, beside what is picked
		const m = missed[2];
		await page.click(`#eExtra [data-gloss="${m}"]`);
		check(await marked(page) === `SELEN; SELEN; 0; ${m}` && (await txt(page, '#eMissedWord h3')) === m && !(await page.$('#eMissedWord .when')) && (await page.$$('#eMissedWord .gloss')).length === 1, 'words: a missed word: the word and its meaning, nothing else', await txt(page, '#eMissedWord h3'));
		await page.click(`#eExtra [data-gloss="${m}"]`);
		await page.click('[data-special="0"]');
		check(await marked(page) === NONE && !(await page.$('.gcard')), 'words: second taps close both');
		// a card shuts above what is tapped: that stays under the finger
		await tap(page, 'SELEN');
		const look = () => page.evaluate(() => ({ top: document.querySelector('[data-special="2"]').getBoundingClientRect().top, y: scrollY }));
		await page.evaluate(() => document.querySelector('[data-special="2"]').scrollIntoView({ block: 'center' }));
		const l0 = await look();
		await page.evaluate(() => document.querySelector('[data-special="2"]').click());
		await page.waitForTimeout(80);
		const l1 = await look();
		check(Math.abs(l1.top - l0.top) < 1.5 && l0.y - l1.y > 20, 'words: a card shut above the tapped one: the page scrolls along, the tapped one stays under the finger', `moved ${(l1.top - l0.top).toFixed(1)}, scrolled ${Math.round(l0.y - l1.y)}`);
		check(!errors.length, 'words: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	// what a solve can lack: some or all of its times, a missed word
	const line = async page => `${await vis(page, '#eLine') ? (await page.$$('#eDots i')).length : 'no'} dots, ${await vis(page, '#eSpecial') ? (await page.$$('.scard')).length : 'no'} cards`;
	const plain = Object.keys(targets).join(' '), after = `${plain} ${Object.keys(extra).map(w => `${w}+`).join(' ')}`;
	const events = Object.entries({ ...targets, ...extra }).map(([w, t]) => ({ t, ty: 'word', w, res: w in extra ? 'bonus' : 'target' }));
	const kept = { games: [{ puzzle: p1.id, date: D1, solved: true, replay: false, final: 139000, active: 169000, events }] };
	for (const [what, solve, st, want, order] of [
		['a solve from before the bonus words\' times: these last, without a dot', game({ activeAt: targets }), {}, '14 dots, 3 cards', after],
		['the same with its game kept: the log has their times', game({ activeAt: targets }), kept, '17 dots, 3 cards', ''],
		['a solve without active times, bonus words found: no Zeitstrahl', game({ activeAt: undefined }), {}, 'no dots, no cards', after],
		['a solve without active times, no bonus word: the clock\'s', game({ activeAt: undefined, bonus: [], ms: 169000 }), {}, '14 dots, 3 cards', plain],
	]) {
		const { ctx, page, errors } = await show(solve, st);
		await glossDone(page);
		const l = await line(page), f = await found(page), n = solve.found.length + solve.bonus.length;
		check(l === want && f.split(' ').length === n && (!order || f === order), `words: ${what}`, `${l}: ${f}`);
		if (solve.bonus.length && !st.games) {
			await tap(page, 'SEITEN');
			check(!(await page.$('#eWord .when')) && (await page.$$('#eWord .gloss li')).length > 0, 'words: … a word without a time: its meaning alone', await txt(page, '#eWord .when'));
		}
		const bad = await endFaults(page);
		check(await vis(page, '#eCmp') && !bad && !errors.length, 'words: … its end screen fits, no errors', bad || errors.join(' | '));
		await ctx.close();
	}
	{
		const { ctx, page } = await show(game({ bonus: p1.bonus }));
		check(!(await vis(page, '#eMissed')) && (await page.$$('#eFound .chip.b')).length === p1.bonus.length, 'words: every Extrawort found: no "Hätte es noch gegeben"');
		await ctx.close();
	}
}
// its looks with the longest lists: the day with the most Extrawörter, the Kopfnuss with the most
// words; phones and a desktop, light and dark, text at 1, 1.6 and 2 times (17, 27.2, 34 px)
if (part('end') && slice('looks')) {
	const most = (list, n) => list.reduce((a, b) => (n(b) > n(a) ? b : a));
	const size = p => 100 * Object.keys(p.targets).length + p.bonus.length;
	const wide = most([...DAYS.values()], d => d.bonus.length), kn = most([...DAYS.values()].filter(d => d.kn), d => size(d.kn));
	for (const [w, h] of [[320, 568], [390, 844], [402, 874], [1280, 900]]) for (const isKn of [false, true]) {
		const d = isKn ? kn : wide, p = isKn ? kn.kn : wide, tag = `end looks ${w} ${isKn ? 'Kopfnuss' : 'Extrawörter'}`;
		const solves = [solveOf(d.date, d), ...(isKn ? [solveOf(d.date, p, { kopfnuss: true, onTime: false })] : [])];
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, isMobile: w < 500, hasTouch: true }, time: at(d.date), state: stateOf(solves) });
		await glossDone(page);
		if (isKn) { await page.waitForSelector('#eKn:not([hidden])'); await page.click('#bKn'); await page.waitForSelector('#eRare:not([hidden])'); }
		const n = Object.keys(p.targets).length, x = p.bonus.length;
		check(await view(page) === 'end' && (isKn ? n >= 16 : x >= 40) && (await page.$$('#end .chip')).length === n + x, `${tag}: ${n} words, ${x} Extrawörter, all there`);
		for (const scheme of ['light', 'dark']) for (const root of [17, 27.2, 34]) {
			await page.emulateMedia({ colorScheme: scheme });
			await page.evaluate(px => { document.documentElement.style.fontSize = `${px}px`; }, root);
			const f0 = await endFaults(page);
			await unfold(page);
			const f1 = await endFaults(page);
			if (scheme === 'light' || root === 17) await shot(page, { path: `${SHOTS}/end-most-${isKn ? 'kopfnuss' : 'extra'}-${w}-${scheme}-${root}.png`, fullPage: true });
			const special = () => page.evaluate(() => document.querySelector('[data-special="1"]').click());
			await special();
			const f2 = await endFaults(page);
			await special();
			await page.evaluate(() => { document.querySelector('#eExtra .sel').click(); document.getElementById('eCmp').click(); });
			check(!f0 && !f1 && !f2, `${tag} ${scheme} text ${root}px: nothing cut or overlapping, cards shut and open`, f0 || f1 || f2);
		}
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
}

// ---------- accessibility: double taps, narrow screens and large text, contrast, a missed letter,
// what a screen reader hears ----------
/** WCAG's contrast ratio of two #rrggbb colours (b under a when a has alpha: not needed here) */
function contrast(a, b) {
	const L = h => { const [r, g, bl] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; };
	const x = L(a), y = L(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
/** a over b at share p (the chips' 18 % tint on the paper) */
const tint = (a, b, p) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');
if (part('a11y')) {
	// the game colours: lines and rings 3:1 (a graphic one plays by), white on the bonus fill 3:1
	// (large text), text 4.5:1 on the paper, the cards and the chips' tint
	for (const scheme of ['light', 'dark']) {
		const { ctx, page } = await open({ ctx: { colorScheme: scheme }, state: stateWith() });
		const c = await page.evaluate(() => { const cs = getComputedStyle(document.documentElement); return Object.fromEntries(['bg', 'surface', 'line', 'edge', 'good', 'bonus', 'good-text', 'bonus-text', 'bad-text', 'zero-text', 'pressed', 'ink', 'muted'].map(k => [k, cs.getPropertyValue(`--${k}`).trim().toLowerCase()])); });
		const hex = Object.values(c).every(v => /^#[0-9a-f]{6}$/.test(v));
		const r = {
			'lines on the paper': [contrast(c.edge, c.bg), 3], 'lines on the cards': [contrast(c.edge, c.surface), 3],
			'white on the bonus fill': [contrast('#ffffff', c.bonus), 3],
			'bonus text on the paper': [contrast(c['bonus-text'], c.bg), 4.5], 'bonus text on its chip': [contrast(c['bonus-text'], tint(c.bonus, c.bg, 0.18)), 4.5],
			'good text on the paper': [contrast(c['good-text'], c.bg), 4.5], 'good text on its chip': [contrast(c['good-text'], tint(c.good, c.bg, 0.18)), 4.5],
			'bad text on the paper': [contrast(c['bad-text'], c.bg), 4.5], 'bad text on the cards': [contrast(c['bad-text'], c.surface), 4.5],
			'the hint badge\'s 0': [contrast(c['zero-text'], c.line), 4.5],
			'grey text on the paper': [contrast(c.muted, c.bg), 4.5], 'grey text on the cards': [contrast(c.muted, c.surface), 4.5],
			// the pressed look where a button stands on the paper (no WCAG figure: seen under a finger)
			'a pressed icon button on the paper': [contrast(c.pressed, c.bg), 1.4], 'the icon on it': [contrast(c.ink, c.pressed), 4.5],
		};
		const low = Object.entries(r).filter(([, [v, min]]) => !(v >= min)).map(([k, [v]]) => `${k} ${v.toFixed(2)}`);
		check(hex && !low.length, `a11y ${scheme}: contrast of lines, bonus fill, game colours as text and the pressed look`, hex ? low.join(', ') : JSON.stringify(c));
		// the icon buttons and the clock take it while pressed
		const rgb = h => `rgb(${[1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ')})`;
		const pressed = [];
		for (const sel of ['.gbar [data-open="archive"]', '#bRotate', '#bHint', '.hdr [data-open="settings"]', '#clock']) {
			const b = await box(page, sel);
			await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2); await page.mouse.down();
			pressed.push(`${sel} ${await page.evaluate(s => getComputedStyle(document.querySelector(s)).backgroundColor, sel)}`);
			await page.mouse.move(1, 1); await page.mouse.up();
		}
		check(hex && pressed.every(p => p.endsWith(rgb(c.pressed))), `a11y ${scheme}: the icon buttons and the clock show the pressed look`, pressed.filter(p => !p.endsWith(rgb(c.pressed))).join(', '));
		// the board and the sheets measure the screen with Safari's bars shown, so they keep their size while the bars slide
		const sh = await page.evaluate(() => [getComputedStyle(document.documentElement).getPropertyValue('--sh').trim(), CSS.supports('height: 1svh')]);
		check(sh[0] === (sh[1] ? '100svh' : '100vh'), `a11y ${scheme}: the board's height is the small viewport's (svh), not the bars' dynamic one`, sh.join(' '));
		await ctx.close();
	}
	// the page stays put only while it fits (html.fits, a one-finger move held), and behind an open sheet
	{
		const move = (page, sel) => page.evaluate(s => {
			const ev = new Event('touchmove', { bubbles: true, cancelable: true });
			Object.defineProperty(ev, 'touches', { value: [{}] });
			document.querySelector(s).dispatchEvent(ev);
			return ev.defaultPrevented;
		}, sel);
		const fit = page => page.evaluate(() => [document.documentElement.classList.contains('fits'), getComputedStyle(document.documentElement).overscrollBehaviorY]);
		const { ctx, page } = await open({ ctx: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, state: stateWith() });
		const f1 = await fit(page), h1 = await move(page, '.gbar');
		check(f1[0] && f1[1] === 'none' && h1, 'spring: a page that fits: html.fits, overscroll none, a move held', `${f1} held ${h1}`);
		// a page taller than the screen (an iPad on its side before its own layout, large text): it scrolls and springs
		await page.setViewportSize({ width: 390, height: 300 }); await page.waitForTimeout(500);
		const f2 = await fit(page), h2 = await move(page, '.gbar');
		check(!f2[0] && f2[1] !== 'none' && !h2, 'spring: a page taller than the screen: no html.fits, overscroll as usual, a move not held', `${f2} held ${h2}`);
		// a sheet open on that page: the page behind stays put, a sheet that scrolls scrolls
		await page.click('.hdr [data-open="settings"]'); await page.waitForSelector('#scrim:not([hidden])');
		const h3 = await move(page, '#scrim'), long = await page.evaluate(() => { const s = document.getElementById('sheet'); return s.scrollHeight > s.clientHeight + 1; });
		const h4 = await move(page, '#sheetTitle');
		check(h3 && long && !h4, 'spring: a sheet open: a move beside it held, one in a sheet that scrolls not', `scrim ${h3}, long ${long}, sheet ${h4}`);
		await ctx.close();
	}
	// narrow screens and large text: 320 pt with AX text, Safari's page zoom 175 and 200 %
	for (const [w, h, root] of [[390, 664, 21], [320, 568, 28], [320, 568, 53], [260, 563, 23], [223, 483, 23], [195, 422, 23]]) {
		const tag = `a11y ${w} px, text ${root}px`;
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, isMobile: true, hasTouch: true }, root, state: stateWith() });
		const hk = await boxes(page, '.hdr > .ib, .name > .mark, .nt > *'), gk = await boxes(page, '.gbar > :not(.gl), .gl > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		const o = overlap(hk) || overlap(gk);
		check((await sideways(page)) <= 0 && !o && !cut && Math.max(...hk.map(b => b.r), ...gk.map(b => b.r)) <= w + 0.5, `${tag}: no sideways scrolling, header and game bar fit, the day whole`, o || (cut ? 'day cut' : ''));
		const hs = await headShape(page);
		check(hs.under && hs.one && isHead(hs.text, TODAY, false), `${tag}: the name alone, the day's line under it on one line`, JSON.stringify(hs));
		const [ar, ro, cl, hi] = await Promise.all(['.gbar [data-open="archive"]', '#bRotate', '#clock', '#bHint'].map(s => box(page, s)));
		check(ar.r <= ro.x + 0.5 && ro.r <= cl.x + 0.5 && cl.r <= hi.x + 0.5, `${tag}: Archiv and Drehen left of the clock, Tipp alone on the right`);
		for (const sh of ['settings', 'archive', 'help']) {
			await page.click(`[data-open="${sh}"]`);
			await page.waitForTimeout(60);
			if (sh === 'archive') {
				// the month's name (the longest one too), the weekdays and the days each on one line
				const one = await page.evaluate(() => {
					const lines = e => [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).every(n => { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects().length === 1; });
					const t = document.querySelector('.mnav h3'), [a, b] = [...document.querySelectorAll('.mnav .ib')].map(e => e.getBoundingClientRect());
					const fits = () => { const r = t.getBoundingClientRect(); return lines(t) && t.scrollWidth <= t.clientWidth + 0.5 && r.left >= a.right - 0.5 && r.right <= b.left + 0.5; };
					const was = t.textContent, f1 = fits(); t.textContent = 'September 2026'; const f2 = fits(); t.textContent = was;
					return { title: [f1, f2], wrapped: [...document.querySelectorAll('#month .wd, #month .cd')].filter(e => e.textContent.trim() && !lines(e)).map(e => e.textContent.trim()) };
				});
				check(one.title.every(Boolean) && !one.wrapped.length, `${tag}: Archiv: the month's name, the weekdays and the days each on one line`, JSON.stringify(one));
			}
			const past = await page.evaluate(W => [...document.querySelectorAll('#sheet *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > W + 1; }).map(e => `${e.id || e.getAttribute("class") || e.tagName} to ${Math.round(e.getBoundingClientRect().right)}`).slice(0, 3), w);
			check(!past.length, `${tag}: sheet ${sh}: nothing past the screen's edge`, past.join(', '));
			await page.click('[data-close]');
		}
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
		const e = await open({ ctx: { viewport: { width: w, height: h }, isMobile: true, hasTouch: true }, root, state: stateWith([TODAY]) });
		const acts = await e.page.evaluate(() => [...document.querySelectorAll('#end .btns.acts .btn')].map(b => { const r = b.getBoundingClientRect(); return { top: Math.round(r.top), over: b.scrollWidth - b.clientWidth }; }));
		if (w >= 260) check(acts.length === 3 && acts.every(a => a.top === acts[0].top && a.over <= 0), `${tag}: the end screen: Archiv, Wiederholen and Teilen on one line, their words whole`, JSON.stringify(acts));
		const f0 = await endFaults(e.page);
		await unfold(e.page);
		const f1 = await endFaults(e.page);
		check(!f0 && !f1, `${tag}: the end screen, also with its cards open: nothing past the screen's edge, cut or overlapping`, f0 || f1);
		await e.ctx.close();
	}
	// a normal phone with the largest text: the icon buttons keep their full size; reading text
	// grows on to 2 times, the header stays at 1.6
	{
		const { ctx, page } = await open({ ctx: { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true }, root: 53, state: stateWith() });
		const ib = await box(page, '.hdr .ib');
		check(ib.w >= 70 && ib.h >= 70, 'a11y 375 px, text 53px: the icon buttons at full size (70 px)', `${Math.round(ib.w)}x${Math.round(ib.h)}`);
		await page.click('.hdr [data-open="settings"]');
		const f = await page.evaluate(() => ({ h1: parseFloat(getComputedStyle(document.querySelector('.name h1')).fontSize), p: parseFloat(getComputedStyle(document.querySelector('.sheet .group p.text') || document.querySelector('.sheet p')).fontSize), sw: document.querySelector('.sw').getBoundingClientRect().height }));
		check(Math.abs(f.h1 - 32) < 0.5 && f.p >= 29.5, 'a11y text 53px: the sheet\'s text at 2 times, the header\'s name at 1.6', `name ${f.h1}, text ${f.p}`);
		check(f.sw >= 44, 'a11y: a switch\'s row is 44 px high at least', `${f.sw}`);
		await ctx.close();
	}
	// the game: one hint per double tap, a missed letter, the live line, the sheet as a dialog
	{
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		check(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction) === 'manipulation', 'a11y: a quick second tap doesn\'t zoom the page (touch-action: manipulation)');
		await page.click('#pausecard');
		const h0 = (await W(page)).hints;
		check(await page.getAttribute('#bHint', 'aria-label') === `Tipp, noch ${h0}`, 'a11y: Tipp says how many hints are left', await page.getAttribute('#bHint', 'aria-label'));
		await page.click('#bHint');
		await page.click('#bHint');
		const h1 = (await W(page)).hints;
		await page.clock.runFor(1100);
		await page.click('#bHint');
		const h2 = (await W(page)).hints;
		check(h1 === h0 - 1 && h2 === h0 - 2, 'a11y: Tipp tapped twice quickly gives one hint; a second later, the next', `${h0} -> ${h1} -> ${h2}`);
		check(/^Tipp: \d+ Buchstaben: /.test(await txt(page, '#live')) && await page.getAttribute('#bHint', 'aria-label') === `Tipp, noch ${h2}`, 'a11y: the hint is said on the live line, the count on Tipp', await txt(page, '#live'));
		// a target word by drag: the live line says the word, the praise and what is left
		const st = await W(page);
		const [w, t] = Object.entries(st.targets).find(([x]) => !st.found.includes(x));
		await drag(page, t.paths[0]);
		check((await txt(page, '#live')).startsWith(`${w}: `) && /[.!?] Noch \d+ W/.test(await txt(page, '#live')) && !/[.!?]\. /.test(await txt(page, '#live')), 'a11y: a found word is said on the live line, with what is left', await txt(page, '#live'));
		// a tap off a letter's ring but in its cell takes the letter; a drag doesn't go on to a
		// letter passed at that distance
		const unit = (await box(page, '#board')).w / 400;
		const st2 = await W(page);
		const q = Object.entries(st2.targets).find(([x]) => !st2.found.includes(x))[1].paths[0];
		const [ax, ay] = await xy(page, q[0]), [bx, by] = await xy(page, q[1]);
		const bd = await box(page, '#board');
		const col = Math.floor((ax - bd.x) / (100 * unit));
		await page.mouse.click(ax + (col < 2 ? 45 : -45) * unit, ay);
		await page.waitForTimeout(30);
		// the word drawn before may stand in front of it, pale: a tap can go on with it
		check((await txt(page, '#word')).endsWith(st2.letters[q[0]]) && await page.evaluate(() => document.querySelectorAll('#board .tile.on').length) === 1, 'a11y: a tap beside a letter, in its cell, takes it', `"${await txt(page, '#word')}"`);
		await page.mouse.click(ax + (col < 2 ? 45 : -45) * unit, ay);	// the same letter again: off
		await page.clock.runFor(520);
		const len = Math.hypot(bx - ax, by - ay), px = -(by - ay) / len * 45 * unit, py = (bx - ax) / len * 45 * unit;
		const inside = (x, y) => x > bd.x && x < bd.r && y > bd.y && y < bd.b;
		const [ox, oy] = inside(bx + px, by + py) ? [bx + px, by + py] : [bx - px, by - py];
		await page.mouse.move(ax, ay);
		await page.mouse.down();
		await page.mouse.move(ox, oy, { steps: 6 });
		const passed = await txt(page, '#word');
		await page.mouse.move(bx, by, { steps: 4 });
		const onB = await txt(page, '#word');
		await page.mouse.up();
		await page.clock.runFor(520);
		check(passed === st2.letters[q[0]] && onB === st2.letters[q[0]] + st2.letters[q[1]], 'a11y: a drag passing 45 from a letter leaves it out, onto it takes it', `"${passed}" "${onB}"`);
		// a sheet is a dialog: the focus on its heading, the page behind out of reach, the focus back
		await page.focus('.hdr [data-open="settings"]');
		await page.keyboard.press('Enter');
		await page.waitForTimeout(60);
		const inSheet = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.id, inert: document.getElementById('app').inert }));
		await page.click('[data-close]');
		const back = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.getAttribute('data-open'), inert: document.getElementById('app').inert }));
		check(inSheet.focus === 'sheetTitle' && inSheet.inert && back.focus === 'settings' && !back.inert, 'a11y: a sheet takes the focus to its heading and the page behind out of reach; closed, the focus goes back', JSON.stringify([inSheet, back]));
		check(!errors.length, 'a11y: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	// the end screen: what a screen reader hears of the words; Teilen rests until the share sheet is done
	{
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith([TODAY]) });
		const named = async name => (await page.getByRole('button', { name, exact: true }).count()) === 1;
		const last = await page.$$eval('#eFound .chip', c => c.at(-1).dataset.gloss);
		check(await named(`${DAYS.get(TODAY).bonus[0]}, Extrawort`) && await named(last) && await named(`Letztes Wort ${last} 2:20`) && (await page.getAttribute('#eLine', 'aria-hidden')) === 'true', 'a11y: a found Extrawort is called one, a card says its kind, word and time, the Zeitstrahl is left out', last);
		const states = () => page.evaluate(w => [document.getElementById('eCmp').getAttribute('aria-expanded'), document.querySelector(`#eFound [data-gloss="${w}"]`).getAttribute('aria-pressed'), document.querySelector('.scard:last-child').getAttribute('aria-pressed')].join(), last);
		const s1 = await states();
		await page.click('#eCmp');
		await page.click(`#eFound [data-gloss="${last}"]`);
		const s2 = await states();
		check(s1 === 'false,false,false' && s2 === 'true,true,true' && (await page.getAttribute('#eWord', 'aria-live')) === 'polite', 'a11y: the line says it is open, the chip and its card that they are picked; the explanation is read out', `${s1} | ${s2}`);
		await page.evaluate(() => {
			window.__calls = 0;
			Object.defineProperty(navigator, 'share', { configurable: true, value: () => { window.__calls++; return new Promise(r => { window.__done = r; }); } });
		});
		await page.click('#bShare');
		const during = await page.evaluate(() => document.getElementById('bShare').disabled);
		await page.click('#bShare', { force: true });
		await page.evaluate(() => window.__done());
		await page.waitForTimeout(50);
		const after = await page.evaluate(() => ({ disabled: document.getElementById('bShare').disabled, calls: window.__calls }));
		check(during && !after.disabled && after.calls === 1, 'a11y: Teilen rests while the share sheet is open: a second tap does nothing', JSON.stringify({ during, ...after }));
		check(!errors.length, 'a11y end: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
}

// ---------- the Berlin date at midnight; before the first day ----------
if (part('dates')) {
	const { ctx, page } = await open({ time: new Date('2026-12-19T23:30:00Z'), state: stateWith() });	// 00:30 in Berlin
	check((await W(page)).date === '2026-12-20', 'play: 00:30 in Berlin is already the next puzzle (UTC still says the 19th)');
	await ctx.close();
	const b = await open({ time: new Date('2026-12-11T12:00:00Z'), state: stateWith() });
	check((await txt(b.page, '#msg')).includes('Das erste Rätsel kommt am 12.12.2026.'), 'play: before the first day the page says when it starts');
	await b.ctx.close();
	// the streak counts a day's game started on its day: begun 23:55, solved 00:03; one started from
	// the Archiv the day after doesn't count
	const YDAY = addDays(TODAY, -1), NEXT = addDays(TODAY, 1);
	const onTime = page => page.evaluate(d => { const s = Object.values(window.__wortnest.state().solves).find(x => x.date === d); return s ? s.onTime : null; }, TODAY);
	{
		const { ctx, page, errors } = await open({ time: new Date(`${TODAY}T22:55:00Z`), state: stateWith([YDAY]) });	// 23:55 in Berlin
		await page.click('#pausecard');
		await page.clock.runFor(600);
		const st = await W(page), ws = Object.keys(st.targets);
		for (const w of ws.slice(0, -1)) await drag(page, st.targets[w].paths[0]);
		await page.clock.runFor(8 * 60000);	// 00:03
		const mid = { today: await page.evaluate(() => window.__wortnest.today()), date: (await W(page)).date };
		check(mid.today === NEXT && mid.date === TODAY, 'dates: midnight in a running game: the new day begins, the game goes on', JSON.stringify(mid));
		await drag(page, st.targets[ws.at(-1)].paths[0]);
		await page.clock.runFor(1500);
		check(await onTime(page) === true && (await txt(page, '#eTiles .st:nth-child(3) .v')) === '2', 'dates: a game of the day started 23:55 and solved 00:03 counts for the streak', `onTime ${await onTime(page)}, tiles ${await txt(page, '#eTiles')}`);
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// midnight with the page in front (no visibilitychange): the day solved, its end screen; at
		// midnight the new day's board, its header and its row in the Archiv
		const { ctx, page, errors } = await open({ time: new Date(`${TODAY}T22:59:00Z`), state: stateWith([TODAY]) });	// 23:59
		const before = await view(page);
		await page.clock.runFor(2 * 60000);
		const s = { before, today: await page.evaluate(() => window.__wortnest.today()), view: await view(page), date: ((await W(page)) || {}).date, day: await txt(page, '#day') };
		check(before === 'end' && s.today === NEXT && s.view === 'play' && s.date === NEXT && s.day === shortDay(NEXT), 'dates: midnight with the end screen in front: the new day\'s board and header', JSON.stringify(s));
		await page.click('.gbar [data-open="archive"]');
		check(!!(await page.$(`#sheet [data-day="${NEXT}"]`)), 'dates: … the new day in the Archiv');
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// a game begun 23:58 and paused by a sheet: at midnight the new day's board under the sheet;
		// shut, the new board waits for its start, the old game kept
		const { ctx, page, errors } = await open({ time: new Date(`${NEXT}T22:58:00Z`), state: stateWith([TODAY]) });
		await page.click('#pausecard');
		await page.clock.runFor(600);
		const g = await W(page);
		await drag(page, Object.values(g.targets)[0].paths[0]);
		await page.click('.gbar [data-open="archive"]');
		await page.clock.runFor(2 * 60000);
		await page.click('[data-close]');
		const AFTER = addDays(NEXT, 1);
		const t = { today: await page.evaluate(() => window.__wortnest.today()), date: ((await W(page)) || {}).date, started: !!((await W(page)) || {}).startedAt, card: await vis(page, '#pausecard'), kept: await page.evaluate(id => !!window.__wortnest.state().current[id], DAYS.get(NEXT).id) };
		check(t.today === AFTER && t.date === AFTER && !t.started && t.card && t.kept, 'dates: midnight with a sheet over a paused game: shut, the new day\'s board waits for its start, the old game kept', JSON.stringify(t));
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// a game over midnight: its hints are back; a short look at another app doesn't end it; in the
		// morning the new day's board, the game kept
		const { ctx, page, errors } = await open({ time: new Date(`${TODAY}T22:50:00Z`), state: stateWith([YDAY]) });
		const now = async () => ({ today: await page.evaluate(() => window.__wortnest.today()), date: ((await W(page)) || {}).date, hints: ((await W(page)) || {}).hints });
		const away = async ms => { await hide(page, true); await page.clock.fastForward(ms); await hide(page, false); };
		await page.click('#pausecard');
		await page.clock.runFor(600);
		await page.click('#bHint'); await page.clock.runFor(1100); await page.click('#bHint');
		const h0 = await now();
		await page.clock.runFor(5 * 60000);
		await away(7 * 60000);	// 23:55 to 00:02
		const h1 = await now();
		check(h0.hints === 1 && h1.today === NEXT && h1.date === TODAY && h1.hints === 3, 'dates: a short look at another app over midnight: the game goes on, its three hints back', JSON.stringify([h0, h1]));
		await page.click('#pausecard'); await page.clock.runFor(60000);
		await away(60000);
		check((await now()).date === TODAY, 'dates: … another look after midnight: still the game');
		await page.click('#pausecard'); await page.clock.runFor(1000);
		await away(8 * 3600000);
		const h2 = await now();
		check(h2.date === NEXT && h2.hints === 3 && await page.evaluate(id => !!window.__wortnest.state().current[id], DAYS.get(TODAY).id), 'dates: … back in the morning: the new day\'s board, the game kept', JSON.stringify(h2));
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		// the example puzzle left open overnight; the Archiv after New Year, the page never closed
		const { ctx, page, errors } = await open({ time: new Date('2026-12-30T21:00:00Z'), state: stateWith() });
		await page.click('.hdr [data-open="help"]');
		const help = await txt(page, '#sheet');
		check(/Tippe auf ein gefundenes Wort/.test(help) && /3 Tipps pro Rätsel/.test(help), 'help: "So geht\'s" says that a found word explains itself, and when the Tipps come back');
		check(['\u{1FABA} Tagesrätsel gelöst', '\u{1F423} Kopfnuss gelöst', '\u2728 ohne Tipp', '\u26A1 schneller als erwartet'].every(t => help.includes(t)) && /Jeder hat seine eigene erwartete Zeit/.test(help), 'help: "So geht\'s" explains the badges in Teilen, and that the expected time is each player\'s own', help);
		await page.click('[data-act="example"]');
		await hide(page, true); await page.clock.fastForward(10 * 3600000); await hide(page, false);
		await page.click('#bSkip');
		check(await txt(page, '#day') === headLine('2026-12-31', false, false).replace(' · Archiv', ''), 'dates: the example left open overnight: the new day after it', await txt(page, '#day'));
		const month = async () => { await page.click('.gbar [data-open="archive"]'); const t = await txt(page, '#monthTitle'); await page.click('[data-close]'); return t; };
		const m = [await month()];
		await hide(page, true); await page.clock.fastForward(24 * 3600000); await hide(page, false);
		m.push(await month());
		check(m.join() === 'Dezember 2026,Januar 2027', 'dates: after New Year the Archiv opens on January', m.join());
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
	{
		const { ctx, page, errors } = await open({ time: at(NEXT), state: stateWith() });
		await page.click('.gbar [data-open="archive"]');
		await page.click(`[data-day="${TODAY}"]`);
		await solveIt(page);
		check(await onTime(page) === false, 'dates: a day\'s game started the day after (from the Archiv) doesn\'t count for the streak', `onTime ${await onTime(page)}`);
		check(!errors.length, 'dates: … no errors', errors.join(' | '));
		await ctx.close();
	}
}

// ---------- Kopfnüsse: each day's, once that day is solved: the card, its game, its end, the Archiv ----------
const knOpen = (page, date) => page.waitForFunction(d => { const G = window.__wortnest.game(); return G && G.p.kopfnuss && G.date === d; }, date, { timeout: 5000 }).then(() => true, () => false);
const cardShown = page => page.waitForFunction(() => !document.getElementById('eKn').hidden, null, { timeout: 5000 }).catch(() => {});
const dm = longDate;
async function solveIt(page) {
	await page.clock.runFor(600);	// "Start" where "Kopfnuss spielen" was: a tap of its own, not a double tap's second
	await page.click('#pausecard');
	const G0 = await W(page);
	for (const t of Object.keys(G0.targets)) { await drag(page, G0.targets[t].paths[0]); if ((await W(page)).solved) break; }
	await page.waitForFunction(() => window.__wortnest.view() === 'end', null, { timeout: 5000 }).catch(() => {});
	return G0;
}
if (part('kopfnuss')) {
	const YDAY = addDays(TODAY, -1), OLD = addDays(TODAY, -2);
	// a day not yet solved: no card, no Kopfnuss row; a solved past day: its card, before today's solve
	if (slice('first')) {
		const { ctx, page, errors } = await open({ state: stateWith([YDAY]) });
		check(await view(page) === 'play' && !(await vis(page, '#eKn')), 'kopfnuss: today unsolved: no card on the board');
		await page.click('.gbar [data-open="archive"]');
		const cal = await calendar(page);
		check(labelOf(cal, YDAY).endsWith(': gelöst in 3:20') && labelOf(cal, TODAY).endsWith(': offen') && !cal.days.some(d => d.label.includes('Kopfnuss')), 'kopfnuss: the Archiv: yesterday solved, today open, no Kopfnuss solved', [YDAY, TODAY].map(d => labelOf(cal, d)).join(' | '));
		await page.click(`[data-day="${YDAY}"]`);
		await page.waitForTimeout(300);
		check(await view(page) === 'end' && await vis(page, '#eKn') && (await txt(page, '#eKnDay')) === `vom ${dm(YDAY)}`, 'kopfnuss: a solved past day\'s end screen offers its own Kopfnuss', await txt(page, '#eKn'));
		await page.click('#bKn');
		check(await knOpen(page, YDAY) && isHead(await txt(page, '#day'), YDAY, true), 'kopfnuss: … and plays it, the header "Kopfnuss · <day> · Archiv"', await txt(page, '#day'));
		check(!errors.length, 'kopfnuss: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	for (const [w, h] of [[402, 874], [1280, 900]]) for (const scheme of ['light', 'dark']) {
		const tag = `${w}-${scheme}`;
		if (!slice(tag)) continue;
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, colorScheme: scheme, isMobile: w < 500, hasTouch: true }, state: stateWith([YDAY, TODAY]) });
		await cardShown(page);
		check(await vis(page, '#eKn') && (await txt(page, '#eKnDay')) === `vom ${dm(TODAY)}` && (await txt(page, '#eKnText')) === 'Bonusrätsel: schwereres Rätsel mit einem seltenen Wort.' && (await txt(page, '#bKn')) === 'Kopfnuss spielen', `kopfnuss ${tag}: after today's solve the card offers today's`, await txt(page, '#eKn'));
		const btns = await box(page, '#end > .btns'), card = await box(page, '#eKn');
		check(btns && card && card.y >= btns.b - 0.5, `kopfnuss ${tag}: the card under Archiv and Teilen`);
		check(!(await page.$('#bNext, #bKnSkip')), `kopfnuss ${tag}: no Nächstes, no Überspringen`);
		const streakTile = await txt(page, '#eTiles .st:nth-child(3)');
		const dayShare = await shares(page, 'ok');
		await shot(page, { path: `${SHOTS}/kopfnuss-card-${tag}.png`, fullPage: true });
		await page.click('#bKn');
		check(await knOpen(page, TODAY) && isHead(await txt(page, '#day'), TODAY, true), `kopfnuss ${tag}: the card opens it`, await txt(page, '#day'));
		const hk = await boxes(page, '.hdr > button:not([hidden]), .name > .mark, .nt > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		const hs = await headShape(page);
		check(!overlap(hk) && Math.max(...hk.map(b => b.r)) <= w + 0.5 && !cut && hs.under && hs.one, `kopfnuss ${tag}: the header fits: "Wortnest", under it "Kopfnuss · …" (whole) on one line`, overlap(hk) || JSON.stringify(hs));
		if (w > 1000) check(hs.text === headLine(TODAY, true, false), `kopfnuss ${tag}: room enough: the full date`, hs.text);
		const G0 = await solveIt(page);
		const st = await page.evaluate(() => window.__wortnest.state());
		const s = st.solves[G0.puzzle];
		check(!!s && s.kopfnuss === true && s.date === TODAY && !s.onTime, `kopfnuss ${tag}: solved, kept with its day and no streak`, JSON.stringify(s && { kopfnuss: s.kopfnuss, date: s.date, onTime: s.onTime }));
		check(isHead(await txt(page, '#day'), TODAY, true) && (await txt(page, '#eTiles .st:nth-child(3) .k')) === 'Kopfnuss' && (await txt(page, '#eTiles .st:nth-child(3) .v')) === '1', `kopfnuss ${tag}: its end screen's header and the tile "Kopfnuss" 1`, await txt(page, '#eTiles'));
		check(await vis(page, '#eFound .chip.rare') && await vis(page, '#eRare') && (await txt(page, '#eRare')).startsWith('Seltenes Wort') && /Aus (Wiktionary|Wikipedia)/.test(await txt(page, '#eRare')), `kopfnuss ${tag}: the rare word outlined, its meaning open under the chips`, (await txt(page, '#eRare')).slice(0, 80));
		check(!(await vis(page, '#eKn')) && await vis(page, '#bDay') && (await txt(page, '#bDay')) === 'Zurück zum Tag', `kopfnuss ${tag}: no card, "Zurück zum Tag"`);
		const line = `\u{1F423}${s.hints ? '' : '\u2728'}\u26A1 Kopfnuss geknackt in ${await txt(page, '#eTime')}, ${hintsText(s.hints)}`;
		const sent = await shares(page, 'ok');
		check(dayShare.endsWith(`\n${CANON}`) && dayShare.split('\n').length === 3 && !dayShare.includes('Kopfnuss'), `kopfnuss ${tag}: Teilen before the Kopfnuss is solved: the day alone`, dayShare);
		check(sent === dayShare.replace(`\n${CANON}`, `\n${line}\n${CANON}`), `kopfnuss ${tag}: Teilen: the day's line and under it "Kopfnuss geknackt"`, sent);
		await shot(page, { path: `${SHOTS}/kopfnuss-end-${tag}.png`, fullPage: true });
		// one explanation at a time: the rare word's is the selection to begin with; another chip takes it over
		const shown = () => page.evaluate(() => ({ rare: !document.getElementById('eRare').hidden, cards: [...document.querySelectorAll('.gcard')].map(c => c.dataset.word).join(), sel: [...document.querySelectorAll('#eFound .sel')].map(c => c.dataset.gloss).join() }));
		const rw = await page.$eval('#eFound .chip.rare', c => c.dataset.gloss), other = await page.$eval('#eFound [data-gloss]:not(.rare)', c => c.dataset.gloss);
		const s0 = await shown();
		await page.click(`#eFound [data-gloss="${other}"]`);
		const s1 = await shown();
		await page.click(`#eFound [data-gloss="${rw}"]`);
		const s2 = await shown();
		await page.click(`#eFound [data-gloss="${rw}"]`);
		const s3 = await shown();
		await page.click(`#eFound [data-gloss="${rw}"]`);
		const s4 = await shown();
		check(JSON.stringify([s0, s1, s2, s3, s4]) === JSON.stringify([{ rare: true, cards: '', sel: rw }, { rare: false, cards: other, sel: other }, { rare: true, cards: '', sel: rw }, { rare: false, cards: '', sel: '' }, { rare: true, cards: '', sel: rw }]), `kopfnuss ${tag}: one explanation at a time: the rare word's selected first, another chip replaces it, the rare chip brings it back, a second tap shuts it`, JSON.stringify([s0, s1, s2, s3, s4]));
		await page.click('#bDay');
		await page.waitForTimeout(300);
		check(await view(page) === 'end' && isHead(await txt(page, '#day'), TODAY, false) && (await txt(page, '#eTiles .st:nth-child(3)')) === streakTile, `kopfnuss ${tag}: back on the day's end, the streak as before`, `${streakTile} / ${await txt(page, '#eTiles .st:nth-child(3)')}`);
		check((await txt(page, '#eKnText')) === `Gelöst in ${fmt(s.ms)}.` && (await txt(page, '#bKn')) === 'Ansehen', `kopfnuss ${tag}: the card says solved, "Ansehen"`, await txt(page, '#eKn'));
		const again = await shares(page, 'ok');
		check(again === sent, `kopfnuss ${tag}: Teilen from the day's end screen: the same text`, again);
		await page.click('#bKn');
		await page.waitForTimeout(300);
		check(await view(page) === 'end' && isHead(await txt(page, '#day'), TODAY, true), `kopfnuss ${tag}: "Ansehen" opens its end screen`);
		// yesterday's from the Archiv: started, then the card resumes it
		await page.click('#end [data-open="archive"]');
		const cal = await calendar(page);
		const egg = d => page.evaluate(d => { const e = document.querySelector(`#month [data-day="${d}"] .egg`); return !!e && getComputedStyle(e).display !== 'none'; }, d);
		check(new RegExp(`: gelöst in \\d+:\\d\\d, Kopfnuss gelöst in ${fmt(s.ms)}$`).test(labelOf(cal, TODAY)) && labelOf(cal, YDAY).endsWith(': gelöst in 3:20') && labelOf(cal, OLD).endsWith(': offen') && await egg(TODAY) && !(await egg(YDAY)), `kopfnuss ${tag}: the Archiv: today with its Kopfnuss solved (the egg in its nest), yesterday solved, the day before open`, [TODAY, YDAY, OLD].map(d => labelOf(cal, d)).join(' | '));
		await shot(page, { path: `${SHOTS}/kopfnuss-archiv-${tag}.png` });
		await page.click(`#month [data-day="${YDAY}"]`);
		await page.waitForTimeout(300);
		check(await view(page) === 'end' && (await txt(page, '#bKn')) === 'Kopfnuss spielen', `kopfnuss ${tag}: yesterday from the Archiv: its end screen offers its Kopfnuss`, await txt(page, '#eKn'));
		await page.click('#bKn');
		check(await knOpen(page, YDAY) && await view(page) === 'play', `kopfnuss ${tag}: … and plays it`);
		await page.clock.runFor(600);	// not a double tap on the row
		await page.click('#pausecard');
		const G1 = await W(page);
		await drag(page, Object.values(G1.targets)[0].paths[0]);
		await page.click('.gbar [data-open="archive"]');
		const begun = await page.getAttribute(`#month [data-day="${YDAY}"]`, 'aria-label');
		check(begun.endsWith(': gelöst in 3:20, Kopfnuss angefangen'), `kopfnuss ${tag}: the Archiv: yesterday's day says its Kopfnuss is begun`, begun);
		await page.click(`[data-day="${YDAY}"]`);
		await page.waitForTimeout(300);
		check(await vis(page, '#eKn') && (await txt(page, '#bKn')) === 'Weiterspielen', `kopfnuss ${tag}: yesterday's card says Weiterspielen`, await txt(page, '#eKn'));
		const over = await page.evaluate(() => { const els = [...document.querySelectorAll('#end > *:not([hidden])')].map(e => e.getBoundingClientRect()); return els.some((a, i) => els.some((b, j) => j > i && a.bottom > b.top + 1 && b.bottom > a.top + 1)); });
		check(!over, `kopfnuss ${tag}: nothing on the end screen overlaps`);
		await page.click('#bKn');
		check(await knOpen(page, YDAY) && (await W(page)).found.length === 1, `kopfnuss ${tag}: … and goes on with its word`);
		check(!errors.length, `kopfnuss ${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	// larger text on a phone: the header's line stays whole and on one line, its date short where needed
	for (const root of [23, 33].filter(() => slice('first'))) {
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: 390, height: 844 } }, root, state: stateWith([TODAY]) });
		await cardShown(page);
		await page.click('#bKn');
		await knOpen(page, TODAY);
		const hk = await boxes(page, '.hdr > button:not([hidden]), .name > .mark, .nt > *');
		const cut = await page.evaluate(() => { const d = document.getElementById('day'); return d.scrollWidth > d.clientWidth + 0.5; });
		const hs = await headShape(page);
		// the largest text: even the short line takes two lines beside the buttons, whole
		check(!overlap(hk) && Math.max(...hk.map(b => b.r)) <= 390.5 && !cut && hs.under && (hs.one || root === 33), `kopfnuss text ${root}px: the header fits, "Kopfnuss · …" whole under the name${root === 33 ? '' : ', on one line'}`, overlap(hk) || JSON.stringify(hs));
		if (root === 33) check(hs.text === headLine(TODAY, true, true), `kopfnuss text ${root}px: the full date would take two lines: "Kopfnuss · ${dayMonth(TODAY)}"`, hs.text);
		if (root === 33) await shot(page, { path: `${SHOTS}/kopfnuss-head-390-${root}.png` });
		check(!errors.length, `kopfnuss text ${root}px: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	// the batch: every day has its Kopfnuss
	const without = [...DAYS.values()].filter(d => !d.kn).map(d => d.date);
	if (slice('first')) check(!without.length, `kopfnuss: every day of the batches has one (${DAYS.size})`, without.slice(0, 5).join());
}

// ---------- taps and drags mixed, a cancelled touch, double taps on what puts a board up ----------
if (part('input')) {
	const on = page => page.evaluate(() => document.querySelectorAll('#board .tile.on').length);
	/** a target and a letter joined to its first letter that isn't in its path (a stray tap there) */
	const strayFor = st => {
		const joined = new Set(st.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
		for (const [w, t] of Object.entries(st.targets).sort((a, b) => a[0].length - b[0].length)) {
			if (st.found.includes(w)) continue;
			const p = t.paths[0];
			const a = st.letters.findIndex((_, i) => !p.includes(i) && joined.has(`${Math.min(i, p[0])}-${Math.max(i, p[0])}`)
				&& Object.values(st.targets).some(x => x.paths[0].includes(i)));	// still on the board
			if (a >= 0) return { w, p, a };
		}
		return null;
	};
	{
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith() });
		// a double tap on Start: the second tap lands on the uncovered board
		const card = await box(page, '#pausecard');
		await page.mouse.click(card.x + card.w / 2, card.y + card.h / 2);
		await page.mouse.click(card.x + card.w / 2, card.y + card.h / 2);
		check(!!(await W(page)).startedAt && await on(page) === 0 && (await txt(page, '#word')) === '', 'input: a double tap on "Start" starts the game and picks no letter', `${await on(page)} on, word "${await txt(page, '#word')}"`);
		// a tap far from it at once is taken
		const st0 = await W(page);
		const far = [0, 3, 12, 15].find(i => Object.values(st0.targets).some(x => x.paths[0].includes(i)));	// a corner letter on the board
		if (far !== undefined) {
			await page.clock.runFor(100);
			const [fx, fy] = await xy(page, far);
			await page.mouse.click(fx, fy);
			check(await on(page) === 1, 'input: right after "Start", a tap on a corner letter is taken');
			await page.mouse.click(fx, fy);	// the same letter again: off
		}
		await page.clock.runFor(600);
		// a stray tap on a letter, then a drag from a letter joined to it: the drag finds its word
		let st = await W(page);
		const s = strayFor(st);
		check(!!s, 'input: the board has a target with a joined letter outside its path');
		if (s) {
			const [ax, ay] = await xy(page, s.a);
			await page.mouse.click(ax, ay);
			await page.clock.runFor(300);
			await drag(page, s.p);
			st = await W(page);
			check(st.found.includes(s.w) && (await W(page)).events.filter(e => e.ty === 'word').length === 1, 'input: a stray tap, then a drag from a letter joined to it: the drag finds its word at once', `found ${st.found.includes(s.w)}, word bar "${await txt(page, '#word')}"`);
		}
		// a tapped beginning, the rest by drag from its last letter: one word
		st = await W(page);
		const [w2, t2] = Object.entries(st.targets).filter(([w]) => !st.found.includes(w)).sort((a, b) => a[0].length - b[0].length)[0];
		const p2 = t2.paths[0];
		for (const i of p2.slice(0, 2)) { const [x, y] = await xy(page, i); await page.mouse.click(x, y); await page.waitForTimeout(30); }
		await drag(page, p2.slice(1));
		st = await W(page);
		check(st.found.includes(w2), 'input: two letters tapped, then a drag on from the second: the whole word', `found ${st.found.includes(w2)}`);
		// a drag the system cancels (a call, an edge swipe) sends nothing
		const [w3, t3] = Object.entries(st.targets).filter(([w]) => !st.found.includes(w)).sort((a, b) => a[0].length - b[0].length)[0];
		const p3 = t3.paths[0];
		await page.evaluate(() => document.getElementById('board').addEventListener('pointerdown', e => { window.__pid = e.pointerId; }));
		const words = (await W(page)).events.filter(e => e.ty === 'word').length;
		const [x0, y0] = await xy(page, p3[0]);
		await page.mouse.move(x0, y0); await page.mouse.down();
		for (const i of p3.slice(1)) { const [x, y] = await xy(page, i); await page.mouse.move(x, y, { steps: 4 }); }
		await page.evaluate(() => document.getElementById('board').dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: window.__pid })));
		const cancelled = { found: (await W(page)).found.includes(w3), words: (await W(page)).events.filter(e => e.ty === 'word').length, on: await on(page), bar: await txt(page, '#word') };
		await page.mouse.up();
		await page.clock.runFor(520);
		check(!cancelled.found && cancelled.words === words && cancelled.on === 0 && cancelled.bar === '' && (await W(page)).events.filter(e => e.ty === 'word').length === words, 'input: a cancelled drag sends nothing, counts nothing and clears the word', JSON.stringify(cancelled));
		await drag(page, p3);
		check((await W(page)).found.includes(w3), 'input: … the same drag again finds it');
		// a finger lifted in the middle of a word: pale, then on from the last letter, and from the next one
		for (const from of [0, 1]) {
			st = await W(page);
			const words = new Set([...Object.keys(st.targets), ...st.found]);
			const cand = Object.entries(st.targets).filter(([w]) => !st.found.includes(w) && w.length >= 5 && !words.has(w.slice(0, 3))).sort((a, b) => a[0].length - b[0].length)[0];
			check(!!cand, 'input: the board has a word to lift the finger in');
			if (!cand) break;
			const [wl, tl] = cand, pl = tl.paths[0], tries = st.tries;
			await drag(page, pl.slice(0, 3));
			check(await page.evaluate(() => document.querySelector('#word').classList.contains('held') && !document.querySelector('#board .no')), 'input: a finger lifted in a word: nothing red');
			await page.clock.runFor(520);
			const pale = await page.evaluate(() => document.querySelectorAll('#board .tile.pale').length);
			check(pale === 3, 'input: a lifted finger leaves its letters pale', `${pale}`);
			if (process.env.SHOT_LIFT) await page.screenshot({ path: `${process.env.SHOT_LIFT}-${from}.png` });
			const [lx, ly] = await xy(page, pl[2 + from]);
			await page.mouse.move(lx, ly); await page.mouse.down();
			for (const i of pl.slice(3 + from, -1)) { const [x, y] = await xy(page, i); await page.mouse.move(x, y, { steps: 6 }); }
			check(await txt(page, '#word') === wl.slice(0, -1), 'input: … going on, the word bar shows the whole word', await txt(page, '#word'));
			if (process.env.SHOT_LIFT) await page.screenshot({ path: `${process.env.SHOT_LIFT}-${from}b.png` });
			{ const [x, y] = await xy(page, pl.at(-1)); await page.mouse.move(x, y, { steps: 6 }); }
			await page.mouse.up();
			await page.clock.runFor(520);
			const s = await W(page);
			check(s.found.includes(wl) && s.tries === tries && await page.evaluate(() => !document.querySelector('#board .tile.pale')), `input: … drawn on from ${from ? 'the next' : 'the last'} letter, the word is found and nothing stays pale`, `found ${s.found.includes(wl)}, tries ${tries} -> ${s.tries}`);
		}
		// lifted, then tapped on: the last letter twice sends the whole word
		{
			st = await W(page);
			const c = Object.entries(st.targets).filter(([w]) => !st.found.includes(w) && w.length >= 5).sort((a, b) => a[0].length - b[0].length)[0];
			check(!!c, 'input: the board has a word to draw and tap');
			if (c) {
				const pt = c[1].paths[0];
				await drag(page, pt.slice(0, 2));
				await page.clock.runFor(520);
				for (const i of [...pt.slice(2), pt.at(-1)]) { const [x, y] = await xy(page, i); await page.mouse.click(x, y); await page.clock.runFor(300); }
				check((await W(page)).found.includes(c[0]), 'input: a finger lifted, the rest tapped: the word is found', await txt(page, '#word'));
			}
		}
		// drawn, two letters tapped, drawn on from the next one or the last: one word
		for (const from of [0, 1]) {
			st = await W(page);
			const c = Object.entries(st.targets).filter(([w]) => !st.found.includes(w) && w.length >= 6).sort((a, b) => a[0].length - b[0].length)[0];
			check(!!c, 'input: the board has a word to draw, tap and draw');
			if (!c) break;
			const pm = c[1].paths[0], tries = st.tries;
			await drag(page, pm.slice(0, 2));
			await page.clock.runFor(520);
			for (const i of pm.slice(2, 4)) { const [x, y] = await xy(page, i); await page.mouse.click(x, y); await page.clock.runFor(300); }
			const [mx, my] = await xy(page, pm[4 - from]);
			await page.mouse.move(mx, my); await page.mouse.down();
			for (const i of pm.slice(5 - from)) { const [x, y] = await xy(page, i); await page.mouse.move(x, y, { steps: 6 }); }
			check(await txt(page, '#word') === c[0], 'input: drawn, tapped, drawn on: the word bar shows the whole word', await txt(page, '#word'));
			if (process.env.SHOT_LIFT) await page.screenshot({ path: `${process.env.SHOT_LIFT}-mix${from}.png` });
			await page.mouse.up();
			await page.clock.runFor(520);
			const s = await W(page);
			check(s.found.includes(c[0]) && s.tries === tries && await page.evaluate(() => !document.querySelector('#board .tile.pale')), `input: … from ${from ? 'the last tapped letter' : 'the next letter'}: the word is found`, `found ${s.found.includes(c[0])}, tries ${tries} -> ${s.tries}`);
		}
		// a right click on a letter picks nothing
		st = await W(page);
		const [w4, t4] = Object.entries(st.targets).filter(([w]) => !st.found.includes(w)).sort((a, b) => a[0].length - b[0].length)[0];
		const [rx, ry] = await xy(page, t4.paths[0][0]);
		await page.mouse.click(rx, ry, { button: 'right' });
		check(await on(page) === 0 && !(await page.$('#word.trace')), 'input: a right click on a letter picks nothing', `${await on(page)} on`);
		await drag(page, t4.paths[0]);
		check((await W(page)).found.includes(w4), 'input: … and the drag after it finds its word');
		// a second finger: touches as iOS sends them (the first finger down is the primary one),
		// dispatched on the board; i null: beside the board. Capture needs a real pointer: stood in for
		await page.evaluate(() => { document.getElementById('board').setPointerCapture = () => {}; });
		const pe = (type, id, primary, i) => page.evaluate(([type, id, primary, i]) => {
			const [x, y] = i === null ? [5, 5] : window.__wortnest.tileXY(i);
			(i === null ? document.body : document.getElementById('board')).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, isPrimary: primary, pointerType: 'touch', clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1 }));
		}, [type, id, primary, i]);
		const finger = async (id, path) => { await pe('pointerdown', id, false, path[0]); for (const i of path.slice(1)) await pe('pointermove', id, false, i); await pe('pointerup', id, false, path.at(-1)); await page.clock.runFor(520); };
		const next = async () => { const s = await W(page); return Object.entries(s.targets).filter(([w]) => !s.found.includes(w)).sort((a, b) => a[0].length - b[0].length)[0]; };
		let [w5, t5] = await next();
		await pe('pointerdown', 31, true, null);	// a thumb resting beside the board
		await finger(32, t5.paths[0]);
		await pe('pointerup', 31, true, null);
		check((await W(page)).found.includes(w5), 'input: a thumb resting beside the board, a finger traces: the word is found', `word bar "${await txt(page, '#word')}"`);
		[w5, t5] = await next();
		const st6 = await W(page);
		const thumb = st6.letters.findIndex((_, i) => !t5.paths[0].includes(i) && Object.entries(st6.targets).some(([w, x]) => !st6.found.includes(w) && x.paths[0].includes(i)));
		if (thumb >= 0) {
			await pe('pointerdown', 41, true, thumb);	// a thumb resting on a letter
			await finger(42, t5.paths[0]);
			await pe('pointerup', 41, true, thumb);
			await page.clock.runFor(520);
			const s = await W(page);
			check(s.found.includes(w5) && await on(page) === 0, 'input: a thumb resting on a letter, a finger traces from another: the finger\'s word is found, the thumb picks nothing', `found ${s.found.includes(w5)}, ${await on(page)} on, word bar "${await txt(page, '#word')}"`);
		} else check(false, 'input: the board has a letter outside the next target\'s path');
		[w5, t5] = await next();
		const p5 = t5.paths[0];
		await pe('pointerdown', 51, true, p5[0]); await pe('pointermove', 51, true, p5[1]);
		await pe('pointerdown', 52, false, p5.at(-1));	// a second finger while the first traces
		for (const i of p5.slice(2)) await pe('pointermove', 51, true, i);
		await pe('pointerup', 52, false, p5.at(-1));
		await pe('pointerup', 51, true, p5.at(-1));
		await page.clock.runFor(520);
		check((await W(page)).found.includes(w5), 'input: a second finger while the first traces is ignored: the first finger\'s word is found');
		check(!errors.length, 'input: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	// a double tap on what puts a board up: the second tap lands on its start card
	{
		const YDAY = addDays(TODAY, -1);
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true }, state: stateWith([TODAY]) });
		const twice = async (sel, what) => {
			const b = await box(page, sel);
			const [x, y] = [b.x + b.w / 2, b.y + b.h / 2];
			await page.mouse.click(x, y);
			// under the second tap: the start card, or nothing that acts (the status under the board)
			const under = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y), c = e && e.closest('button, a, input, label, svg.board'); return !c ? 'nothing' : c.id || c.className || c.tagName; }, [x, y]);
			await page.mouse.click(x, y);
			const g = await W(page);
			check(['pausecard', 'nothing'].includes(under) && g && !g.startedAt && await vis(page, '#pausecard'), `input: a double tap on ${what}: the new board waits for "Start"`, `under the second tap: ${under}, started ${g && g.startedAt}`);
			await page.clock.runFor(600);
		};
		await twice('#bAgain', '"Wiederholen"');
		await page.click('.gbar [data-open="archive"]');
		await twice(`[data-day="${YDAY}"]`, 'an Archiv day');
		await page.click('#pausecard');
		await page.clock.runFor(600);
		await page.click('.gbar [data-open="archive"]');
		await page.click(`[data-day="${TODAY}"]`);
		await page.clock.runFor(600);
		if (await vis(page, '#bKn')) await twice('#bKn', '"Kopfnuss spielen"');
		else check(false, 'input: today\'s end screen offers its Kopfnuss');
		check(!errors.length, 'input boards: no errors in the console', errors.join(' | '));
		await ctx.close();
	}
	// the first run: a tap before the drag (a beginner taps first)
	for (const [stray, what] of [[0, 'W'], [1, 'O']]) {
		const { ctx, page, errors } = await open({ ctx: { isMobile: true, hasTouch: true } });
		if (await vis(page, '[data-intro="play"]')) await page.click('[data-intro="play"]');
		const [x, y] = await xy(page, stray, true);
		await page.mouse.click(x, y);
		await page.clock.runFor(300);
		await drag(page, [0, 1, 2, 3], true);
		check((await page.evaluate(() => window.__wortnest.intro().game().found)).includes('WORT'), `input: first run: a tap on ${what}, then the drag W to T finds WORT at once`, `word "${await txt(page, '#tWord')}"`);
		check(!errors.length, `input: first run (${what}): no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
}

// ---------- the nest: under the board, on the end screen, in the Archiv ----------
// It grows by the words found and the lines they free (half each, of 64 sticks); the bird carries
// each new bit over, from the first word on, and sits in the nest at the solve. A Kopfnuss
// decorates its day's nest (24 in all), and the bird lays the egg. The Archiv's month: a small
// nest (20 sticks) per day.
if (part('nest')) {
	const count = (page, sel) => page.$$eval(sel, s => s.length);
	const pose = (page, sel) => page.$eval(`${sel} .bird`, b => b.getAttribute('class').replace('bird ', ''));
	const shown = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; }, sel);
	// the bird's poses as they come
	const watch = page => page.evaluate(() => { window.__poses = []; const b = document.querySelector('#play svg.nest .bird'); new MutationObserver(() => window.__poses.push(b.getAttribute('class').replace('bird ', ''))).observe(b, { attributes: true, attributeFilter: ['class'] }); });
	const poses = page => page.evaluate(() => window.__poses.join(' '));
	/** the unfound target that frees the most lines, and the nest's progress after it */
	const best = (st, found) => Object.keys(st.targets).filter(w => !found.includes(w)).map(w => [w, nestCore.progress(st, [...found, w])]).sort((a, b) => b[1] - a[1])[0];
	/** a target that, found first, frees no line (the others still need all of them), if the board has one */
	const quietFirst = st => Object.keys(st.targets).find(w => nestCore.lines({ targets: Object.fromEntries(Object.entries(st.targets).filter(([u]) => u !== w)) }).size === nestCore.lines(st).size);
	const solveRest = async (page, st, found) => { for (const w of Object.keys(st.targets)) if (!found.includes(w) && !(await W(page)).solved) { await drag(page, st.targets[w].paths[0]); found.push(w); } };

	// where it sits: under the board, "Noch …" under it, both on the screen; narrower where the height
	// is short (Safari's bars at 402x670, a small phone), never the board; on its side in the column
	for (const [w, h, where] of [[390, 844, 210], [402, 670, 210], [375, 667, 210], [375, 548, 100], [667, 375, 'side'], [1180, 688, 'side']]) {
		const tag = `nest ${w}x${h}`;
		if (!slice('main')) break;
		const { ctx, page, errors } = await open({ ctx: { viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: true }, state: stateWith() });
		const band = await vis(page, '#nestBand svg.nest');
		const n = await box(page, '#play svg.nest'), bd = await box(page, 'svg.board'), lf = await box(page, '#left');
		const where_ = `band ${band}, nest ${JSON.stringify(n && [n.x, n.y, n.r, n.b].map(Math.round))}, board ${JSON.stringify(bd && [bd.x, bd.y, bd.r, bd.b].map(Math.round))}, Noch ${JSON.stringify(lf && [lf.x, lf.y, lf.r, lf.b].map(Math.round))}`;
		if (where === 'side') check(band && n.y >= lf.b - 0.5 && n.r <= bd.x + 0.5, `${tag}: on its side: the nest in the column under "Noch …"`, where_);
		else check(band && n.w >= where - 0.5 && n.w <= 210.5 && n.y >= bd.b - 8.5 && n.b <= lf.y + 0.5 && lf.b <= h, `${tag}: the nest between the board and "Noch …", on the screen, at least ${where} px wide`, where_);
		if (w === 402) check((await box(page, '#foot')).b <= h, `${tag}: the foot on the screen too`, `foot to ${Math.round((await box(page, '#foot')).b)}`);
		check(await page.$eval('#play svg.nest', s => s.getAttribute('aria-hidden') === 'true'), `${tag}: the drawing is hidden from screen readers ("Noch …" says it)`);
		await shot(page, { path: `${SHOTS}/nest-${w}x${h}.png` });
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}

	// a game: the nest grows, the bird carries; at the solve it sits in the nest; the end screen's nest
	for (const motion of ['no-preference', 'reduce']) {
		const tag = `nest${motion === 'reduce' ? ', reduced motion' : ''}`;
		if (!slice(motion === 'reduce' ? 'reduce' : 'main')) continue;
		const { ctx, page, errors } = await open({ ctx: { reducedMotion: motion, isMobile: true, hasTouch: true }, state: stateWith() });
		await page.click('#pausecard');
		const st = await W(page), found = [];
		check(await count(page, '#play svg.nest .st') === 0 && await shown(page, '#play svg.nest .ring') && await pose(page, '#play svg.nest') === 'sit', `${tag}: a new board: no sticks, the empty ring, the bird beside it`);
		await watch(page);
		// the first word of most games frees no line: the nest grows and the bird carries even so
		const w0 = quietFirst(st);
		check(!!w0, `${tag}: the test board has a first word that frees no line`);
		if (w0) {
			const goneAtStart = await count(page, '.ln.gone');	// lines the board lists that no target uses
			await drag(page, st.targets[w0].paths[0]); found.push(w0);
			await page.clock.runFor(1000);
			const n0 = await count(page, '#play svg.nest .st'), ps0 = await poses(page), gone0 = await count(page, '.ln.gone') - goneAtStart;
			check(gone0 === 0 && n0 > 0 && n0 === Math.round(nestCore.progress(st, found) * nestCore.STICKS), `${tag}: ${w0} frees no line, yet the nest has its sticks`, `${n0} sticks, ${gone0} lines gone`);
			if (motion !== 'reduce') check(/carry place sit$/.test(ps0), `${tag}: … and the bird carries one over on that first word`, ps0);
			await page.evaluate(() => { window.__poses = []; });
		}
		const [w1, pr1] = best(st, found), gone1 = await count(page, '.ln.gone');
		await drag(page, st.targets[w1].paths[0]); found.push(w1);
		await page.clock.runFor(1000);
		const n1 = await count(page, '#play svg.nest .st'), ps = await poses(page);
		await page.waitForTimeout(500);	// the line's transition runs on the browser's own time
		const tf = await page.$$eval('.ln.gone', l => l.map(x => { const t = getComputedStyle(x).transform; return t === 'matrix(1, 0, 0, 1, 0, 0)' ? 'none' : t; }));
		check(pr1 > 0 && n1 === Math.round(pr1 * nestCore.STICKS) && await count(page, '.ln.gone') > gone1, `${tag}: ${w1} frees lines: the nest has the words' and lines' share of ${nestCore.STICKS} sticks`, `${n1} for ${pr1.toFixed(3)}`);
		if (motion === 'reduce') check(!/carry|place/.test(ps) && tf.length && tf.every(t => t === 'none'), `${tag}: the bird stays put, a freed line only fades`, `${ps}; ${tf[0]}`);
		else check(/carry place sit$/.test(ps) && tf.length && tf.every(t => t !== 'none'), `${tag}: the bird carries a stick over, tucks it in and goes back; a freed line rises and turns`, `${ps}; ${tf[0]}`);
		await shot(page, { path: `${SHOTS}/nest-grown-${motion}.png` });
		await solveRest(page, st, found);
		await page.clock.runFor(1100);
		check(await view(page) === 'end' && (await poses(page)).endsWith('home') && await count(page, '#play svg.nest .st') === nestCore.STICKS, `${tag}: solved: the whole nest, the bird in it`, (await poses(page)).slice(-40));
		check(await count(page, '#eNest svg.nest .st') === nestCore.STICKS && await pose(page, '#eNest svg.nest') === 'home' && !(await shown(page, '#eNest .egg')) && !(await count(page, '#eNest .dc')), `${tag}: the end screen: the finished nest under the tiles, the bird in it, no egg`);
		const tiles = await box(page, '#eTiles'), en = await box(page, '#eNest'), acts = await box(page, '#end > .btns.acts');
		check(tiles && en && acts && en.y >= tiles.b - 0.5 && en.b <= acts.y + 0.5, `${tag}: … between the tiles and the buttons`);
		if (motion !== 'reduce') check(await page.$eval('#eNest .c0', l => getComputedStyle(l).stroke) === 'rgb(138, 90, 43)', `${tag}: light browns`);
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}

	// taps on the bird and the chick: in play a hop, "Piep!" and a look at the board, the game none
	// the wiser; in the end screen's nest every fifth tap a lap of honour, a doze when left alone
	for (const motion of ['no-preference', 'reduce']) {
		const tag = `nest taps${motion === 'reduce' ? ', reduced motion' : ''}`;
		if (!slice(motion === 'reduce' ? 'reduce' : 'main')) continue;
		const { ctx, page, errors } = await open({ ctx: { reducedMotion: motion, isMobile: true, hasTouch: true }, state: stateWith([TODAY]) });
		const air = sel => page.$eval(`${sel} .air`, a => a.getAttribute('class'));
		const piep = sel => shown(page, `${sel} .piep`);
		const tap = async sel => { const b = await box(page, sel); await page.touchscreen.tap((b.x + b.r) / 2, (b.y + b.b) / 2); };
		const calm = motion === 'reduce', END = '#eNest svg.nest', PLAY = '#play svg.nest';
		check(!(await piep(END)) && await air(END) === 'air', `${tag}: the end screen's bird at rest`);
		const hit = await box(page, `${END} .bird .hit`);
		check(hit.w >= 44 && hit.h >= 44, `${tag}: the bird at least 44 px to tap`, `${hit.w.toFixed(0)}x${hit.h.toFixed(0)}`);
		await tap(`${END} .bird .hit`);
		check(await piep(END) && await air(END) === (calm ? 'air' : 'air hop'), `${tag}: a tap: "Piep!"${calm ? ', no hop' : ' and a hop'}`, await air(END));
		await page.clock.runFor(1100);
		check(!(await piep(END)) && await air(END) === 'air', `${tag}: … and it rests again`, await air(END));
		for (let i = 0; i < 4; i++) { await tap(`${END} .bird .hit`); await page.clock.runFor(100); }
		if (calm) check(await air(END) === 'air' && await piep(END), `${tag}: the fifth tap: "Piep!", no flight`);
		else {
			check(await air(END) === 'air leaving' && !(await piep(END)), `${tag}: the fifth tap: off it flies`, await air(END));
			await page.clock.runFor(900);
			check(await air(END) === 'air flying', `${tag}: … and home again`, await air(END));
			await page.clock.runFor(1500);
			check(await air(END) === 'air', `${tag}: … into the nest`, await air(END));
		}
		await page.clock.runFor(10_100);
		check(await air(END) === 'air doze' && await shown(page, `${END} .lid`) && !(await shown(page, `${END} .eye`)) && await shown(page, `${END} .z0`), `${tag}: left alone it dozes off, the eye shut`, await air(END));
		await shot(page, { path: `${SHOTS}/nest-doze-${motion}.png` });
		await tap(`${END} .bird .hit`);
		check(await piep(END) && !/doze/.test(await air(END)) && await shown(page, `${END} .eye`), `${tag}: a tap wakes it`);
		if (!calm) {
			// a stored solve an hour long: no flash in Teilen
			const slow = JSON.parse(stateWith([TODAY]));
			for (const s of Object.values(slow.solves)) { s.ms = 3_600_000; s.active = 3_600_000; }
			const o = await open({ state: JSON.stringify(slow) });
			const sent = await shares(o.page, 'ok');
			check(sent.includes('\n\u{1FABA}') && !sent.includes('\u26A1'), `${tag}: Teilen after a slow solve: no flash`, sent);
			await o.ctx.close();
		}
		// in play: the Kopfnuss
		await page.click('#bKn');
		await page.waitForTimeout(300);
		await page.click('#pausecard');
		const before = await W(page), dz = await air(PLAY);
		await tap(`${PLAY} .bird .hit`);
		check(await piep(PLAY) && dz === 'air' && await air(PLAY) === (calm ? 'air' : 'air hop'), `${tag}: in play: "Piep!"`, await air(PLAY));
		await shot(page, { path: `${SHOTS}/nest-piep-${motion}.png` });
		await page.clock.runFor(600);
		check(await air(PLAY) === (calm ? 'air' : 'air look'), `${tag}: … ${calm ? 'nothing moves' : 'and it looks up at the board'}`, await air(PLAY));
		await page.clock.runFor(1600);
		const after = await W(page);
		check(await air(PLAY) === 'air' && after.found.length === before.found.length && !after.solved, `${tag}: … then waits again; the game goes on as it was`);
		const w = Object.keys(before.targets)[0];
		await tap(`${PLAY} .bird .hit`);
		await drag(page, before.targets[w].paths[0]);
		await page.clock.runFor(1200);
		check((await W(page)).found.includes(w) && await pose(page, PLAY) === 'sit' && await air(PLAY) === 'air' && !(await piep(PLAY)), `${tag}: a word found during the hop counts, the bird carries as ever`);
		const found = (await W(page)).found.slice();
		await solveRest(page, before, found);
		await page.clock.runFor(4500);
		const egg = () => page.$eval(`${END} .egg`, e => e.getAttribute('class'));
		await tap(`${END} .egg .hit`);
		if (calm) check(await piep(END) && await egg() === 'egg hatched', `${tag}: the chick tapped: only the bird's "Piep!"`, await egg());
		else {
			check(await egg() === 'egg hatched duck', `${tag}: the chick tapped ducks into its shell`, await egg());
			await page.clock.runFor(1200);
			check(await egg() === 'egg hatched', `${tag}: … and comes up again`, await egg());
		}
		await page.click('#end [data-open="archive"]');
		check(await page.$$eval('#month .hit', h => h.length > 0 && h.every(x => getComputedStyle(x).pointerEvents === 'none')), `${tag}: the Archiv's birds take no taps: a tap opens the day`);
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}

	// the Kopfnuss: the day's whole nest; its freed lines decorate it; at its solve the egg, which
	// hatches on the end screen (with reduced motion the chick is just there; that run dark, wide)
	for (const motion of ['no-preference', 'reduce']) {
		const tag = `nest Kopfnuss${motion === 'reduce' ? ', reduced motion, dark, 1280' : ''}`;
		if (!slice(motion === 'reduce' ? 'reduce' : 'main')) continue;
		const { ctx, page, errors } = await open({ ctx: motion === 'reduce' ? { reducedMotion: motion, colorScheme: 'dark', viewport: { width: 1280, height: 800 } } : { isMobile: true, hasTouch: true }, state: stateWith([TODAY]) });
		await page.click('#bKn');
		await page.waitForTimeout(300);
		await page.click('#pausecard');
		const st = await W(page), found = [];
		check(await count(page, '#play svg.nest .st') === nestCore.STICKS && !(await count(page, '#play svg.nest .dc')) && !(await shown(page, '#play svg.nest .egg')), `${tag}: the day's whole nest, no decorations yet`);
		const [w1, pr1] = best(st, found);
		await drag(page, st.targets[w1].paths[0]); found.push(w1);
		await page.clock.runFor(1000);
		const d1 = await count(page, '#play svg.nest .dc');
		check(pr1 > 0 && d1 === Math.round(pr1 * nestCore.DECOS), `${tag}: ${w1} decorates it (the words' and lines' share of ${nestCore.DECOS})`, `${d1} for ${pr1.toFixed(3)}`);
		await shot(page, { path: `${SHOTS}/nest-kopfnuss.png` });
		// the end screen's egg as it changes
		await page.evaluate(() => { window.__eggs = []; window.__birds = []; new MutationObserver(ms => ms.forEach(m => { if (m.target.matches('svg.nest.end .egg')) window.__eggs.push(m.target.getAttribute('class')); if (m.target.matches('svg.nest.end .air')) window.__birds.push(m.target.getAttribute('class')); })).observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] }); });
		await solveRest(page, st, found);
		await page.clock.runFor(1000);
		const eggIs = sel => page.evaluate(s => { const e = document.querySelector(s); const on = x => !!e.querySelector(x) && getComputedStyle(e.querySelector(x)).display !== 'none'; return { cls: e.getAttribute('class'), whole: on('.whole'), chick: on('.chick') && on('.lower') && on('.cap') }; }, sel);
		const e0 = await eggIs('#eNest .egg');
		check(await view(page) === 'end' && await count(page, '#eNest .dc') === nestCore.DECOS && await shown(page, '#eNest .egg') && await pose(page, '#eNest svg.nest') === 'home', `${tag}: solved: the end screen's nest decorated, the egg, the bird in it`);
		if (motion === 'reduce') check(!e0.whole && e0.chick && await page.$eval('#eNest .air', a => a.getAttribute('class') === 'air'), `${tag}: no flight, no hatch: the bird and the chick are there`, JSON.stringify(e0));
		else {
			check(e0.cls === 'egg hatching' ? e0.whole && !e0.chick : /wobble/.test(e0.cls), `${tag}: first the whole egg`, JSON.stringify(e0));
			const air = await page.evaluate(() => { const a = document.querySelector('#eNest .air'), of = s => document.querySelector(`#eNest ${s}`).getAnimations().map(x => x.animationName).join(' '); return { cls: a.getAttribute('class'), air: of('.air'), body: of('.bd'), wing: of('.near'), spread: getComputedStyle(document.querySelector('#eNest .near')).display }; });
			check(air.cls === 'air flying' && air.air === 'flyin' && air.body === 'swoop' && /flap/.test(air.wing) && air.spread !== 'none', `${tag}: the bird in flight, its wings flapping`, JSON.stringify(air));
			await page.clock.runFor(2600);
			const e2 = await eggIs('#eNest .egg'), seen = await page.evaluate(() => window.__eggs.join(' | '));
			check(!e2.whole && e2.chick && /open/.test(e2.cls), `${tag}: … the cap lifts, the chick`, JSON.stringify(e2));
			check(/egg hatching \| egg hatching wobble \| egg hatched open$/.test(seen), `${tag}: … in that order: the egg, a wobble, the chick`, seen);
			const flew = await page.evaluate(() => window.__birds.join(' | '));
			check(/air flying \| air$/.test(flew) && await page.$eval('#eNest .near', w => getComputedStyle(w).display === 'none'), `${tag}: the bird flies into the nest first, then folds its wings`, flew);
			await page.waitForTimeout(500);	// the animations run on the browser's own time
		}
		// the chick clear of the bird's beak
		const clear = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return Math.min(r('#eNest .bird .beak').left, r('#eNest .bird .body').left) - Math.max(r('#eNest .egg .head').right, r('#eNest .egg .cap').right); });
		check(clear >= 0, `${tag}: the chick clear of the bird`, `${clear.toFixed(1)} px, ${await page.$eval("#eNest .air", a => a.getAttribute("class"))}`);
		await shot(page, { path: `${SHOTS}/nest-kopfnuss-end${motion === 'reduce' ? '-dark' : ''}.png`, fullPage: true });
		// the Archiv: the chick, no hatch
		await page.click('#end [data-open="archive"]');
		const ar = await eggIs(`#month [data-day="${TODAY}"] .egg`);
		check(!ar.whole && ar.chick && /hatched/.test(ar.cls), `${tag}: the Archiv: the chick in the day's nest`, JSON.stringify(ar));
		await shot(page, { path: `${SHOTS}/nest-kopfnuss-archiv${motion === 'reduce' ? '-dark' : ''}.png` });
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}

	// the Archiv's months, dark: a solved day's nest with the bird, one begun as far as it got, one
	// not played an empty ring; the arrows keep the focus
	if (slice('main')) {
		const tag = 'nest Archiv', JAN = '2027-01-05', DEC = '2026-12-20';
		const { ctx, page, errors } = await open({ ctx: { colorScheme: 'dark', isMobile: true, hasTouch: true }, time: at(JAN), state: stateWith([DEC]) });
		await page.click('#pausecard');
		const st = await W(page), [w1, pr1] = best(st, []);
		await drag(page, st.targets[w1].paths[0]);
		await page.click('.gbar [data-open="archive"]');
		const cell = d => `#month [data-day="${d}"]`;
		const dayN = addDays(JAN, -1);
		check((await txt(page, '.mnav h3')) === 'Januar 2027' && !(await page.$eval('.mnav .prev', b => b.disabled)) && await page.$eval('.mnav .next', b => b.disabled), `${tag}: opens on today's month, back to December, no month ahead`);
		// VoiceOver: the month a heading, the arrows say where they go
		const nav = await page.evaluate(() => [document.querySelector('#month h3').textContent, ...[...document.querySelectorAll('.mnav .ib')].map(b => b.getAttribute('aria-label'))].join(' | '));
		check(nav === 'Januar 2027 | Voriger Monat, Dezember 2026 | Nächster Monat', `${tag}: the month a heading (h3), the arrow back names its month`, nav);
		check((await page.getAttribute(cell(JAN), 'aria-label')).endsWith(': angefangen') && await count(page, `${cell(JAN)} .st`) === Math.round(pr1 * nestCore.SMALL_STICKS) && await pose(page, cell(JAN)) === 'none', `${tag}: today begun: its nest as far as it got, no bird`, `${await count(page, `${cell(JAN)} .st`)} for ${pr1.toFixed(3)}`);
		check((await page.getAttribute(cell(dayN), 'aria-label')).endsWith(': offen') && !(await count(page, `${cell(dayN)} .st`)) && await shown(page, `${cell(dayN)} .ring`), `${tag}: a day not played: an empty ring`);
		check(!(await page.$('#month [data-day="2027-01-06"]')) && await count(page, '#month .cd.off[aria-hidden="true"]') > 0, `${tag}: days ahead are no buttons`);
		await shot(page, { path: `${SHOTS}/nest-archiv-jan.png` });
		await page.focus('.mnav .prev');
		await page.click('.mnav .prev');
		const f1 = await page.evaluate(() => document.activeElement.getAttribute('class'));
		check((await txt(page, '.mnav h3')) === 'Dezember 2026' && /next/.test(f1), `${tag}: back to the first month, the focus moves to the other arrow`, f1);
		const said = await txt(page, '#monthLive'), nav2 = await page.evaluate(() => [...document.querySelectorAll('.mnav .ib')].map(b => b.getAttribute('aria-label')).join(' | '));
		check(said === `Dezember 2026. ${await txt(page, '#month .note')}` && /Tag gelöst/.test(said) && nav2 === 'Voriger Monat | Nächster Monat, Januar 2027', `${tag}: the new month is said (its name and what was played), the arrows name theirs`, `${said} / ${nav2}`);
		check((await page.getAttribute(cell(DEC), 'aria-label')).endsWith(': gelöst in 3:20'), `${tag}: a solved day says its time`, await page.getAttribute(cell(DEC), 'aria-label'));
		check(await page.$eval(cell(DEC), b => b.classList.contains('ok')) && await count(page, `${cell(DEC)} .st`) === nestCore.SMALL_STICKS && await pose(page, cell(DEC)) === 'home', `${tag}: a solved day: the tile, the whole nest, the bird in it`);
		check(await page.$eval(`${cell(DEC)} .c0`, l => getComputedStyle(l).stroke) === 'rgb(176, 122, 66)', `${tag}: dark browns`);
		await shot(page, { path: `${SHOTS}/nest-archiv-dec.png` });
		await page.click('.mnav .next');
		const f2 = await page.evaluate(() => document.activeElement.getAttribute('class'));
		check((await txt(page, '.mnav h3')) === 'Januar 2027' && /prev/.test(f2), `${tag}: forward to the last month, the focus on the arrow back`, f2);
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
	// a day to play: a solid ring (3:1 on its cell, about 1.5 px on the screen at any size) and
	// its number in ink; muted only without a puzzle. "Zeit ausblenden" takes the time out of a label
	for (const scheme of ['light', 'dark'].filter(() => slice('main'))) {
		const tag = `nest Archiv ${scheme}`, DEC = '2026-12-19', OPEN = '2026-12-14';
		const { ctx, page, errors } = await open({ ctx: { colorScheme: scheme, isMobile: true, hasTouch: true }, state: stateWith([DEC]) });
		await page.click('.gbar [data-open="archive"]');
		const look = await page.evaluate(d => {
			const hex = c => '#' + c.match(/[\d.]+/g).slice(0, 3).map(x => Math.round(+x).toString(16).padStart(2, '0')).join('');
			const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return hex(c); } return '#ffffff'; };
			const ring = document.querySelector(`#month [data-day="${d}"] .ring`), rs = getComputedStyle(ring), cd = ring.closest('.cd');
			const root = getComputedStyle(document.documentElement), v = k => root.getPropertyValue(k).trim().toLowerCase();
			return { ring: hex(rs.stroke), cell: bgOf(cd), opacity: rs.opacity, width: parseFloat(rs.strokeWidth), ve: rs.vectorEffect, dash: rs.strokeDasharray, shown: rs.display !== 'none', num: hex(getComputedStyle(cd).color), none: hex(getComputedStyle(document.querySelector('#month .cd.off[aria-hidden]')).color), ink: v('--ink'), muted: v('--muted') };
		}, OPEN);
		const ratio = contrast(look.ring, look.cell);
		check(look.shown && ratio >= 3 && look.opacity === '1' && look.width >= 1.4 && look.ve === 'non-scaling-stroke' && look.dash === 'none', `${tag}: a day to play: a solid ring, 3:1 on its cell, 1.5 px on the screen`, `${ratio.toFixed(2)} ${JSON.stringify(look)}`);
		check(look.num === look.ink && look.none === look.muted, `${tag}: its number in ink, a day without a puzzle muted`, JSON.stringify(look));
		if (scheme === 'light') {
			await page.click('[data-close]');
			await page.click('.hdr [data-open="settings"]');
			await page.click('#sHide');
			await page.click('[data-close]');
			await page.click('.gbar [data-open="archive"]');
			const l = await page.getAttribute(`#month [data-day="${DEC}"]`, 'aria-label');
			check(l.endsWith(': gelöst'), `${tag}: "Zeit ausblenden": a solved day's label without its time`, l);
		}
		check(!errors.length, `${tag}: no errors in the console`, errors.join(' | '));
		await ctx.close();
	}
}

await browser.close();
server.close();
if (BUILDS) rmSync(BUILDS, { recursive: true, force: true });	// the releases made for offline
writeFileSync(`${SHOTS}/result.txt`, `${n - fails} of ${n}\n`);
console.log(`\nui-check: ${n - fails} of ${n} ok`);
process.exit(fails);
