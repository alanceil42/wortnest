// The service worker (sw.js): it caches every file the page loads, so the game starts with
// no network; the list is checked here against index.html, the manifest and the module imports,
// since a file missing from it would only show offline.
import { test } from 'node:test';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, cpSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = f => readFileSync(join(root, f), 'utf8');
const sw = read('sw.js');
const FILES = JSON.parse(sw.match(/const FILES = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));

/** every module the page imports, from src/ui/app.js down */
function imports(f, seen = new Set()) {
	if (seen.has(f)) return seen;
	seen.add(f);
	for (const m of read(f).matchAll(/^\s*import\s[^;]*?from\s+'([^']+)'/gm)) imports(normalize(join(dirname(f), m[1])), seen);
	return seen;
}

test('the list names every module the page imports, and nothing that isn\'t there', () => {
	const mods = [...imports('src/ui/app.js')].sort();
	for (const m of mods) assert.ok(FILES.includes(m), `missing in sw.js: ${m}`);
	for (const f of FILES) if (f !== './') assert.ok(existsSync(join(root, f)), `not there: ${f}`);
	const js = FILES.filter(f => f.endsWith('.js'));
	assert.deepEqual(js.sort(), mods, 'no module listed that the page doesn\'t load');
});

test('index.html preloads no module: WebKit keeps the preloaded modules of a page the worker served, and the next release\'s page then runs the old ones', () => {
	assert.doesNotMatch(read('index.html'), /modulepreload/);
});

test('the worker leaves sw.js to the network: the page\'s look at the server\'s release, offline, is no worker error', () => {
	const handler = sw.slice(sw.indexOf("self.addEventListener('fetch'"), sw.indexOf('async function answer'));
	assert.match(handler, /url\.pathname === SELF\) return;/);
	assert.match(sw, /const SELF = new URL\(self\.location\.href\)\.pathname;/);
});

test('the list names every file index.html and the manifest point at', () => {
	const html = read('index.html');
	const refs = [...html.matchAll(/\s(?:href|src)="([^"#][^"]*)"/g)].map(m => m[1]).filter(u => !/^[a-z]+:/.test(u));
	const man = JSON.parse(read('manifest.json')).icons.map(i => i.src);
	for (const r of [...refs, ...man, 'puzzles/index.json', 'config.json']) assert.ok(FILES.includes(r), `missing in sw.js: ${r}`);
});

test('install takes every batch and its word explanations from the index (the Kopfnüsse are in the batch)', () => {
	const inst = sw.slice(sw.indexOf('async function install'), sw.indexOf("self.addEventListener('install'"));
	assert.match(inst, /flatMap\(b => \[b\.file, b\.gloss\]\)/);
	assert.match(inst, /\.filter\(f => typeof f === 'string' && f\)/, 'an index without gloss fields still installs');
	const idx = JSON.parse(read('puzzles/index.json'));
	for (const b of idx.batches) assert.ok(existsSync(join(root, 'puzzles', b.gloss)), `${b.file}: its gloss file ${b.gloss}`);
});

test('install asks the server with no-cache, not reload: a file the page loaded a moment ago from the same deploy is a 304, not a second download', () => {
	assert.match(sw, /const fresh = url => fetch\(new Request\(url, \{ cache: 'no-cache' \}\)\);/);
	assert.doesNotMatch(sw, /cache: 'reload'/);
});

test('a puzzle file whose sha256 in the index matches the old release\'s copy is copied from there; the served index names each file\'s sum', () => {
	const inst = sw.slice(sw.indexOf('async function install'), sw.indexOf('const told'));
	assert.match(inst, /put\(url, await unchanged\(url, sums\[f\], old\)\)/);
	assert.match(inst, /k\.startsWith\(PREFIX\) && k !== CACHE/, 'only our own older releases');
	assert.match(inst, /crypto\.subtle\.digest\('SHA-256'/, 'the old copy\'s own bytes are compared, not its index');
	const idx = JSON.parse(read('puzzles/index.json'));
	for (const b of idx.batches) {
		for (const f of [b.file, b.gloss]) assert.equal(b.sha256[f], createHash('sha256').update(readFileSync(join(root, 'puzzles', f))).digest('hex'), `${f}: gen/gloss.py --sha256`);
	}
});

test('one cache per release: the commit from git archive, our prefix only', () => {
	assert.match(sw, /const COMMIT = '\$Format:%h\$';/);
	assert.match(read('.gitattributes'), /^sw\.js export-subst$/m);
	assert.match(sw, /k\.startsWith\(PREFIX\) && k !== CACHE/, 'old releases go, other apps\' caches on the same site stay');
	assert.match(sw, /const PREFIX = 'wortnest-';/);
	assert.doesNotMatch(sw.match(/addEventListener\('install'[^\n]*/)[0], /skipWaiting/, 'installing never takes over by itself');
	assert.match(sw, /if \(e\.data === 'skip'\) self\.skipWaiting\(\)/, 'only when the page says so');
});

test('the page registers it with the policy\'s blessing (worker-src falls back to script-src \'self\')', () => {
	const upd = read('src/ui/update.js');
	assert.match(upd, /return 'sw\.js';/, 'sw.js next to the page, scope its folder');
	assert.match(upd, /register\(`sw\.js\?r=\$\{server\}`/, 'the nudge: the same file, a URL the browser has no old copy of');
	const csp = read('index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
	assert.match(csp, /script-src 'self'/);
	assert.doesNotMatch(csp, /worker-src|child-src/);
});

/** sw.js run as a released worker (its commit filled in) with a cache holding the page; ask(url,
 * mode) is what its fetch handler answers: the body, or null where it leaves the request to the
 * browser */
function released() {
	const on = {};
	const cache = { match: async k => (k === 'index.html' ? new Response('page') : k === 'app.css' ? new Response('css') : undefined), put: async () => {} };
	const ctx = {
		addEventListener: (t, f) => { on[t] = f; },
		registration: { scope: 'https://x.test/wortnest/' },
		location: new URL('https://x.test/wortnest/sw.js'),
		caches: { open: async () => cache, keys: async () => [] },
		fetch: async () => new Response('network', { status: 404 }),
		Request, Response, URL,
	};
	ctx.self = ctx;
	vm.createContext(ctx);
	vm.runInContext(sw.replace('$Format:%h$', 'abc1234'), ctx);
	return async (url, mode = 'navigate') => {
		let answer = null;
		on.fetch({ request: { method: 'GET', url, mode }, respondWith: p => { answer = p; }, waitUntil() {} });
		return answer && (await answer).text();
	};
}

test('a navigation is the page only at the scope\'s root or index.html: a deeper link goes to the server, not to a page whose files would all miss', async () => {
	const ask = released();
	assert.equal(await ask('https://x.test/wortnest/'), 'page');
	assert.equal(await ask('https://x.test/wortnest/?from=link'), 'page');
	assert.equal(await ask('https://x.test/wortnest/index.html'), 'page');
	assert.equal(await ask('https://x.test/wortnest/index.html#x'), 'page');
	for (const deep of ['x/', 'x', 'x/index.html', 'puzzles/', 'src/ui/app.js', 'index.html/']) {
		assert.equal(await ask(`https://x.test/wortnest/${deep}`), null, deep);
	}
	assert.equal(await ask('https://x.test/wortnest/app.css', 'no-cors'), 'css', 'the page\'s own files still from the cache');
	assert.equal(await ask('https://x.test/other/'), null, 'outside the scope: not ours');
});

/** a site as the Pages workflow builds it, in a temp folder: the page's files, the commit in sw.js
 * and every file's sum written in by tools/site-sums.py */
function site() {
	const dir = mkdtempSync(join(tmpdir(), 'wortnest-site-'));
	for (const f of ['index.html', 'app.css', 'icon.svg', 'manifest.json', 'config.json', 'sw.js', 'icons', 'src', 'vendor', 'puzzles']) cpSync(join(root, f), join(dir, f), { recursive: true });
	writeFileSync(join(dir, 'sw.js'), sw.replace('$Format:%h$', 'abc1234'));
	const run = spawnSync('python3', ['-I', join(root, 'tools/site-sums.py'), dir], { encoding: 'utf8' });
	assert.equal(run.status, 0, run.stderr);
	return dir;
}

/** installs the worker of the site in dir with a server that answers from served (a folder) */
async function install(dir, served = dir) {
	const on = {}, store = new Map();
	const cache = { match: async k => { const r = store.get(String(k)); return r && r.clone(); }, put: async (k, r) => { store.set(String(k), r); } };
	const base = 'https://x.test/wortnest/sw.js';
	const ctx = {
		addEventListener: (t, f) => { on[t] = f; },
		registration: { scope: 'https://x.test/wortnest/' },
		location: new URL(base),
		caches: { open: async () => cache, keys: async () => ['wortnest-abc1234'] },
		clients: { matchAll: async () => [] },
		Request: class extends Request { constructor(u, o) { super(new URL(u, base), o); } },
		fetch: async q => {
			const f = join(served, decodeURIComponent(new URL(q.url).pathname.slice('/wortnest/'.length)) || 'index.html');
			return existsSync(f) ? new Response(readFileSync(f)) : new Response('', { status: 404 });
		},
		Response, URL, crypto: globalThis.crypto,
	};
	ctx.self = ctx;
	vm.createContext(ctx);
	vm.runInContext(readFileSync(join(dir, 'sw.js'), 'utf8'), ctx);
	let done;
	on.install({ waitUntil: p => { done = p; } });
	await done;
	return store;
}

test('the site\'s build writes every file\'s sha256 into sw.js, once: every file installing takes, each puzzle file of the index', () => {
	const dir = site();
	try {
		const text = readFileSync(join(dir, 'sw.js'), 'utf8');
		const sums = JSON.parse(text.match(/^const SUMS = (\{.*\});$/m)[1]);
		for (const f of FILES.filter(f => f !== './')) assert.match(sums[f] || '', /^[0-9a-f]{64}$/, f);
		for (const b of JSON.parse(read('puzzles/index.json')).batches) for (const f of [b.file, b.gloss]) assert.equal(sums[`puzzles/${f}`], b.sha256[f], f);
		assert.equal(sums['app.css'], createHash('sha256').update(readFileSync(join(root, 'app.css'))).digest('hex'));
		assert.ok(!('sw.js' in sums) && !Object.keys(sums).some(f => f.startsWith('local/')), 'not the worker itself, not the site\'s own settings');
		assert.notEqual(spawnSync('python3', ['-I', join(root, 'tools/site-sums.py'), dir]).status, 0, 'a second run refuses: the line is gone');
		assert.match(sw, /^const SUMS = null;$/m, 'the repository\'s sw.js keeps the line the build fills in');
		assert.match(read('.github/workflows/pages.yml'), /python3 -I tools\/site-sums\.py "\$site"/);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('installing keeps a release only when every file is the one its sums name: a server sending another release\'s file installs nothing', async () => {
	const dir = site();
	const other = mkdtempSync(join(tmpdir(), 'wortnest-served-'));
	try {
		const store = await install(dir);
		assert.ok(store.has('app.css') && store.has('./') && [...store.keys()].some(k => k.startsWith('puzzles/batch-')), 'the release whole');
		cpSync(dir, other, { recursive: true });
		writeFileSync(join(other, 'app.css'), `${readFileSync(join(dir, 'app.css'), 'utf8')}\n/* the next release */\n`);
		await assert.rejects(install(dir, other), /app\.css: not this release's file/);
		const idx = JSON.parse(readFileSync(join(dir, 'puzzles/index.json'), 'utf8'));
		cpSync(dir, other, { recursive: true });
		writeFileSync(join(other, 'puzzles', idx.batches[0].gloss), '{}');
		await assert.rejects(install(dir, other), /not this release's file/, 'a puzzle file too (its index sum alone would let it through)');
	} finally { for (const d of [dir, other]) rmSync(d, { recursive: true, force: true }); }
});
