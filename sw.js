// Wortnest's service worker: the game works offline after one visit, and a new release never
// mixes with the old one.
//
// One cache per release, named after the commit that `git archive` fills in below
// (.gitattributes: export-subst), so every release is a new sw.js and the browser installs it in
// the background. Installing puts every file of the page and every batch of puzzles into the new
// cache: each asked of the server, which answers "unchanged" for what the browser already has from
// this deploy (the page's own loads on a first visit); a batch or its word explanations whose
// sha256 in puzzles/index.json matches the old release's copy is copied from there instead. The
// page is served from the cache of the worker that controls it. A new release
// waits until the page lets it take over (src/ui/update.js: "Neu laden", or the next start); then
// the old caches go. A checkout that wasn't archived (a test server) is "dev": network first,
// the cache only when offline.

const COMMIT = '$Format:%h$';
const RELEASE = COMMIT.startsWith('$') ? 'dev' : COMMIT;
const CACHE = `wortnest-${RELEASE}`;
const PREFIX = 'wortnest-';

/** every file the page loads (tests/sw.test.js checks the list against index.html and the imports) */
const FILES = [
	'./',
	'index.html',
	'app.css',
	'icon.svg',
	'manifest.json',
	'config.json',
	'icons/icon-180.png',
	'icons/icon-192.png',
	'icons/icon-512.png',
	'src/build.js',
	'src/core/days.js',
	'src/core/example.js',
	'src/core/filename.js',
	'src/core/game.js',
	'src/core/gloss.js',
	'src/core/kopfnuss.js',
	'src/core/nest.js',
	'src/core/platform.js',
	'src/core/records.js',
	'src/core/share.js',
	'src/core/timing.js',
	'src/core/touch.js',
	'src/ui/app.js',
	'src/ui/cleanup.js',
	'src/ui/intro.js',
	'src/ui/nest.js',
	'src/ui/store.js',
	'src/ui/update.js',
	'vendor/xxl-scorer/src/core/backup.js',
	'vendor/xxl-scorer/src/core/debugreport.js',
	'vendor/xxl-scorer/src/core/imprint.js',
	'vendor/xxl-scorer/src/core/read.js',
	'vendor/xxl-scorer/src/core/text.js',
	'vendor/xxl-scorer/src/ui/debug.js',
	'puzzles/index.json',
];
/** the site's own settings (the Impressum link): there on Pages when configured, else not */
const OPTIONAL = ['local/config.json'];
/**
 * Every file's sha256 by its path, written in by the site's build (tools/site-sums.py): installing
 * keeps a file only if it is this release's, so a server answering with two releases' files during
 * a deploy installs nothing, and the old release stays until the next try. null in a checkout or an
 * archive built without the sums: then nothing is compared.
 */
const SUMS = null;

// 'no-cache', not 'reload': the server is always asked, and a copy the browser holds from this same
// deploy comes back as a 304 instead of a second download (a first visit loaded it all a moment ago)
const fresh = url => fetch(new Request(url, { cache: 'no-cache' }));

async function install() {
	const cache = await caches.open(CACHE);
	// every file or none: a release with a file missing must not take over
	const put = async (url, kept = null) => {
		const r = kept || await fresh(url);
		if (!r.ok) throw new Error(`${url}: ${r.status}`);
		await ours(url, r);
		await cache.put(url, r);
	};
	await Promise.all(FILES.map(url => put(url)));
	const idx = await (await cache.match('puzzles/index.json')).json();
	const sums = Object.assign({}, ...(idx.batches || []).map(b => (b && typeof b.sha256 === 'object' && b.sha256) || {}));
	const old = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
	// each batch and its word explanations (the Kopfnüsse are in the batch, their words' in the gloss)
	await Promise.all((idx.batches || []).flatMap(b => [b.file, b.gloss])
		.filter(f => typeof f === 'string' && f).map(async f => {
			const url = `puzzles/${encodeURIComponent(f)}`;
			await put(url, await unchanged(url, sums[f], old));
		}));
	await Promise.all(OPTIONAL.map(async url => {
		try { const r = await fresh(url); if (r.ok) await cache.put(url, r); } catch { /* not there */ }
	}));
}

/**
 * The old release's copy of a puzzle file when its bytes have the sha256 the new index names: most
 * releases change only code, and the batch and its explanations are most of a release's bytes.
 * null (so: download it) without a sum, an old copy, or where the sums differ.
 */
async function unchanged(url, sum, old) {
	if (typeof sum !== 'string' || !/^[0-9a-f]{64}$/.test(sum) || !(self.crypto && crypto.subtle)) return null;
	for (const name of old) {
		try {
			const hit = await (await caches.open(name)).match(url);
			if (!hit || !hit.ok) continue;
			if (await sha256(hit) === sum) return hit;
		} catch { /* that cache is going: download it */ }
	}
	return null;
}

const sha256 = async r => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await r.clone().arrayBuffer())), x => x.toString(16).padStart(2, '0')).join('');

/** throws unless the response is this release's file (SUMS); nothing to compare without them */
async function ours(url, r) {
	if (!SUMS || !(self.crypto && crypto.subtle)) return;
	const path = url === './' ? 'index.html' : decodeURIComponent(url);
	if (!Object.prototype.hasOwnProperty.call(SUMS, path)) throw new Error(`${url}: not in this release's sums`);
	if (await sha256(r) !== SUMS[path]) throw new Error(`${url}: not this release's file`);
}

/**
 * What went wrong here, to every open page of the game: the worker has no error log, the page
 * keeps it in its own (the debug report). A failed install would otherwise go unseen: the old
 * release simply stays.
 */
const told = new WeakSet();	// errors already reported, rethrown to fail the install
async function report(what, err) {
	if (err && typeof err === 'object') told.add(err);
	const message = `${RELEASE}: ${what}${err ? `: ${err && err.message || err}` : ''}`;
	try {
		for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
			c.postMessage({ type: 'wortnest-worker-error', message });
		}
	} catch { /* nobody to tell */ }
}
self.addEventListener('error', e => { report(`uncaught ${e.message || 'error'}`); });
self.addEventListener('unhandledrejection', e => {
	if (!(e.reason && typeof e.reason === 'object' && told.has(e.reason))) report('rejection', e.reason);
});

self.addEventListener('install', e => {
	e.waitUntil(install().catch(async err => { await report('install failed', err); throw err; }));
});

self.addEventListener('activate', e => {
	e.waitUntil((async () => {
		for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
		await self.clients.claim();
	})().catch(async err => { await report('activate failed', err); throw err; }));
});

// the page says when the waiting release may take over
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });

/** this file's own path: the page fetches it to learn the server's release (src/ui/update.js) */
const SELF = new URL(self.location.href).pathname;
/** the addresses within the scope that are the page (after the scope's path, without ?query) */
const PAGES = ['', 'index.html'];

self.addEventListener('fetch', e => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== location.origin || !url.href.startsWith(self.registration.scope)) return;
	// straight to the network: it is never in the cache, and offline the page simply gets no answer
	if (url.pathname === SELF) return;
	// only the page's own address is the page: a deeper one (a link to /wortnest/x/) would load it
	// with every relative file under x/, none of them cached, and show an empty game; the server
	// answers it as if there were no worker
	if (req.mode === 'navigate' && !PAGES.includes(url.pathname.slice(new URL(self.registration.scope).pathname.length))) return;
	e.respondWith(answer(req, url, e));
});

async function answer(req, url, e) {
	const cache = await caches.open(CACHE);
	// a navigation that reaches here is the page itself (the scope's root or index.html)
	const key = req.mode === 'navigate' ? 'index.html' : url.href.slice(self.registration.scope.length).split('?')[0] || './';
	if (RELEASE === 'dev') {
		try { return await fetch(req); } catch { return (await cache.match(key)) || Response.error(); }
	}
	if (OPTIONAL.includes(key)) return optional(cache, key, e);
	const hit = await cache.match(key);
	if (hit) return hit;
	try {
		return await fetch(req);
	} catch (err) {
		// not in this release's cache and no network: the page will miss it
		const telling = report(`${key} not cached, fetch failed`, err);
		try { e.waitUntil(telling); } catch { /* the event is over: it runs on as long as it can */ }
		throw err;
	}
}

/**
 * The site's own settings (the Impressum link) can change without a release (the Pages workflow
 * run again): answered from the cache at once, never waiting for the network, and fetched anew
 * behind it for the next start. Gone on the server (404) means gone here too.
 */
async function optional(cache, key, e) {
	const hit = await cache.match(key);
	const update = fresh(key).then(async r => {
		if (r.ok) await cache.put(key, r.clone());
		else if (r.status === 404) await cache.delete(key);
		return r;
	}).catch(() => null);
	if (hit) { e.waitUntil(update); return hit; }
	const r = await update;
	return r && r.ok ? r : new Response('', { status: 404 });
}
