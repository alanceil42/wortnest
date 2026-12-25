// Draws the README's pictures and the link preview from the real page at a phone's width (402 CSS px):
//   docs/phones.png, docs/phones-dark.png   two phones: Rätsel 1 half played (the nest half built, the
//                                           bird carrying a stick) and its end screen (the whole nest)
//   og.png                                  the link preview (og:image in index.html): 1200 x 630
// Only Rätsel 1 (12.12.2026), the first board, which every player has seen: the script stops on any
// other board, so no picture gives away the words of a day still to come. The games are made up:
// the half game is played here by dragging along the board's words, the solve comes in a backup
// file, imported in Settings as a player would.
//
//   npm install --no-save --ignore-scripts playwright-core@<version in .github/workflows/ci.yml>
//   npx playwright-core install --only-shell chromium            # once per playwright-core version
//   node tools/readme-picture.mjs
//   WORTNEST_CHROME=/path/to/chromium node tools/readme-picture.mjs   # another Chromium
//
// With pngquant on the PATH the pictures are quantized to about a quarter of their size.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, extname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import * as rec from '../src/core/records.js';
import * as nest from '../src/core/nest.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DAY = '2026-12-12';	// Rätsel 1
const W = 402, H = 874;	// CSS px: an iPhone's screen
const NOW = new Date(`${DAY}T19:30:00+01:00`);

const index = JSON.parse(readFileSync(join(root, 'puzzles/index.json'), 'utf8'));
const batch = index.batches[0];
const board = JSON.parse(readFileSync(join(root, 'puzzles', batch.file), 'utf8')).days[0];
if (batch.start !== DAY || !board || board.date !== DAY) throw new Error(`${DAY} is not the first board (puzzles/index.json starts ${batch.start})`);

// half the words, the half whose nest comes closest to half built (a fixed choice: the same picture each run)
const words = Object.keys(board.targets);
function half() {
	let best = null, a = 7;
	const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
	for (let k = 0; k < 400; k++) {
		const pick = [...words].sort(() => rnd() - 0.5).slice(0, Math.floor(words.length / 2));
		const d = Math.abs(nest.progress(board, pick) - 0.5);
		if (!best || d < best.d) best = { pick, d };
	}
	return best.pick;
}
const playWords = half();

// the solve, as a backup file has it
const bonus = (board.bonus || []).slice(0, 2);	// each takes 10 s off the time played
const st = rec.emptyState();
st.intro = `${DAY}T08:00:00.000Z`;
rec.addSolve(st, {
	puzzle: board.id, date: DAY, at: `${DAY}T17:42:00.000Z`, ms: 287000, active: 307000, hints: 1, tries: 3,
	found: words, foundAt: Object.fromEntries(words.map((w, k) => [w, 14000 * (k + 1)])), bonus,
	activeAt: Object.fromEntries([...words.map((w, k) => [w, 1000 * Math.round(307 * ((k + 1) / words.length) ** 1.3)]), ...bonus.map((w, k) => [w, 71000 + 99000 * k])]),
	ratio: 1.05, ratioActive: 1.08, factorBefore: { f: 1, n: 0 }, onTime: true,
});
const backup = Buffer.from(JSON.stringify(rec.backupJson(st, NOW)));

// ---------- the site: the repository's files under /wortnest/ ----------

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2' };
const server = createServer(async (req, res) => {
	const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
	const rel = path.replace(/^\/wortnest\//, '');
	const file = normalize(join(root, rel === '' ? 'index.html' : rel));
	try {
		if (!path.startsWith('/wortnest/') || !file.startsWith(root + sep) || rel.split('/').some(p => p.startsWith('.'))) throw new Error('outside');
		const body = await readFile(file);
		res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
		res.end(body);
	} catch {
		res.writeHead(404).end();
	}
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/wortnest/`;
const browser = await chromium.launch(process.env.WORTNEST_CHROME ? { executablePath: process.env.WORTNEST_CHROME } : {});

// ---------- the phones ----------

async function phone(scheme) {
	const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, colorScheme: scheme,
		isMobile: true, hasTouch: true, serviceWorkers: 'block' });
	const page = await context.newPage();
	page.on('pageerror', err => { throw err; });
	await page.clock.install({ time: NOW });
	await page.goto(base);
	await page.waitForFunction(() => window.__wortnest && window.__wortnest.view() === 'intro');
	await page.click('#bSkip');
	const G = () => page.evaluate(() => { const g = window.__wortnest.game(); return g && { date: g.date, id: g.p.id, found: g.found.length }; });
	const g0 = await G();
	if (!g0 || g0.date !== DAY || g0.id !== board.id) throw new Error(`not the first board: ${JSON.stringify(g0)}`);
	return { context, page, G };
}
const xy = (page, i) => page.evaluate(i => window.__wortnest.tileXY(i), i);
async function drag(page, path) {
	const [x0, y0] = await xy(page, path[0]);
	await page.mouse.move(x0, y0);
	await page.mouse.down();
	for (const i of path.slice(1)) { const [x, y] = await xy(page, i); await page.mouse.move(x, y, { steps: 4 }); }
	await page.mouse.up();
}

/** Rätsel 1 half played; the shot as the bird carries the last word's stick over */
async function play(scheme) {
	const { context, page, G } = await phone(scheme);
	await page.click('#pausecard');
	for (const [k, w] of playWords.entries()) {
		await page.clock.runFor(k ? 23000 : 9000);	// a player's pace: the clock shows a few minutes
		await drag(page, board.targets[w].paths[0]);
		await page.clock.runFor(k === playWords.length - 1 ? 450 + 380 : 1500);	// the flash, then the bird on its way
	}
	if ((await G()).found !== playWords.length) throw new Error('the half game did not take');
	const pose = await page.$eval('#play svg.nest .bird', b => b.getAttribute('class'));
	if (!/carry/.test(pose)) throw new Error(`the bird isn't carrying: ${pose}`);
	const out = await page.screenshot();
	await context.close();
	return out;
}

/** its end screen: the solve from a backup file */
async function end(scheme) {
	const { context, page } = await phone(scheme);
	await page.click('.hdr [data-open="settings"]');
	const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.sheet [data-act="import"]')]);
	await chooser.setFiles({ name: 'wortnest-backup.json', mimeType: 'application/json', buffer: backup });
	await page.clock.runFor(500);
	await page.reload();
	await page.waitForFunction(() => window.__wortnest && window.__wortnest.view() === 'end');
	await page.clock.runFor(1500);
	const out = await page.screenshot();
	await context.close();
	return out;
}

/** two phones side by side, in the page's own background */
async function pair(scheme, out) {
	const [a, b] = [await play(scheme), await end(scheme)];
	const page = await browser.newPage({ viewport: { width: 2 * W + 3 * 28, height: H + 2 * 28 }, deviceScaleFactor: 2, colorScheme: scheme });
	const src = buf => `data:image/png;base64,${buf.toString('base64')}`;
	const dark = scheme === 'dark';
	await page.setContent(`<!doctype html><meta charset="utf-8"><style>
		* { margin: 0; }
		body { display: flex; gap: 28px; padding: 28px; background: transparent; }
		img { width: ${W}px; height: ${H}px; border-radius: 36px; border: 1px solid ${dark ? '#3a342c' : '#d9d2c3'};
			box-shadow: 0 14px 40px rgba(0, 0, 0, ${dark ? 0.45 : 0.14}); }
	</style><img src="${src(a)}" alt=""><img src="${src(b)}" alt="">`);
	await page.screenshot({ path: out, omitBackground: true });
	await page.close();
	quantize(out);
	console.log(out);
}

/**
 * The link preview that chats show for the page: 1200 x 630 (1.91:1, what they crop to), the two
 * phones on the right running off the bottom edge. Previews are often shrunk to a thumbnail: few
 * words, large.
 */
async function card(phones, out) {
	const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
	const icon = readFileSync(join(root, 'icon.svg'), 'utf8');
	const shot = `data:image/png;base64,${readFileSync(phones).toString('base64')}`;
	await page.setContent(`<!doctype html><meta charset="utf-8"><style>
		* { margin: 0; box-sizing: border-box; }
		body { width: 1200px; height: 630px; overflow: hidden; position: relative; background: #f4f1ea;
			color: #2a2620; font-family: system-ui, -apple-system, sans-serif; letter-spacing: -0.01em; }
		.text { position: absolute; left: 72px; top: 72px; width: 540px; }
		.name { display: flex; align-items: center; gap: 16px; font-size: 36px; font-weight: 700; color: #8a5a2b; }
		.name svg { width: 60px; height: 60px; border-radius: 14px; }
		h1 { margin-top: 56px; font-size: 68px; line-height: 1.05; font-weight: 800; letter-spacing: -0.03em; }
		.sub { margin-top: 28px; font-size: 30px; line-height: 1.3; color: #6b6255; }
		.url { position: absolute; left: 72px; bottom: 60px; font-size: 26px; color: #6b6255; }
		img { position: absolute; left: 610px; top: 28px; width: 600px; }
	</style>
	<div class="text">
		<div class="name">${icon}Wortnest</div>
		<h1>Das tägliche Worträtsel</h1>
		<p class="sub">Buchstaben entlang der Linien verbinden, alle Wörter finden.</p>
	</div>
	<div class="url">alanceil42.github.io/wortnest</div>
	<img src="${shot}" alt="">`);
	await page.evaluate(() => document.fonts.ready);
	await page.screenshot({ path: out });
	await page.close();
	quantize(out);
	console.log(out);
}

function quantize(file) {
	try {
		execFileSync('pngquant', ['--quality', '80-100', '--speed', '1', '--force', '--ext', '.png', file]);
	} catch (err) {
		if (err.code !== 'ENOENT') throw err;
	}
}

try {
	await pair('light', join(root, 'docs/phones.png'));
	await pair('dark', join(root, 'docs/phones-dark.png'));
	await card(join(root, 'docs/phones.png'), join(root, 'og.png'));
} finally {
	await browser.close();
	server.close();
}
