// The game was called "wortnetz" before 2.0 and lived next door, at ../wortnetz/ on the same
// origin. Its service worker, caches and storage keys would stay in the browser for good (an old
// Home Screen app or bookmark would still open the old release offline), so this release removes
// them at each start: only what carries the old name exactly, since the origin is shared with
// other projects (other paths, other caches, other keys). Saved games are not taken over: a
// backup file of the old name imports as one of this name (src/core/records.js).
// A later release drops this file once every browser it ran in has started it.

export const OLD_SCOPE = '../wortnetz/';	// from the page's address
export const OLD_CACHES = 'wortnetz';	// cache names that start so
export const OLD_KEYS = 'wortnetz.';	// localStorage keys that start so

/**
 * Removes the old name's worker, caches and keys; tells note() what it removed (nothing said when
 * there was nothing). Never throws: a browser without one of these APIs skips that part.
 * @param {(what: string) => void} note
 * @param {{ sw?: ServiceWorkerContainer|null, caches?: CacheStorage|null, storage?: Storage|null, base?: string }} [env]
 * @returns {Promise<{workers: string[], caches: string[], keys: string[]}>}
 */
export async function removeOldName(note, env = {}) {
	const sw = 'sw' in env ? env.sw : (typeof navigator !== 'undefined' && navigator.serviceWorker) || null;
	const cs = 'caches' in env ? env.caches : (typeof caches !== 'undefined' ? caches : null);
	const storage = 'storage' in env ? env.storage : (() => { try { return localStorage; } catch { return null; } })();
	const base = env.base || location.href;
	const gone = { workers: [], caches: [], keys: [] };

	try {
		const keys = [];
		for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k !== null && k.startsWith(OLD_KEYS)) keys.push(k); }
		for (const k of keys) { storage.removeItem(k); gone.keys.push(k); }
	} catch { /* no storage */ }

	const scope = new URL(OLD_SCOPE, base);
	try {
		for (const r of await sw.getRegistrations()) {
			const s = new URL(r.scope);
			if (s.origin === scope.origin && s.pathname === scope.pathname && await r.unregister()) gone.workers.push(s.pathname);
		}
	} catch { /* no service workers */ }

	try {
		for (const name of await cs.keys()) if (name.startsWith(OLD_CACHES) && await cs.delete(name)) gone.caches.push(name);
	} catch { /* no caches */ }

	const said = [];
	if (gone.workers.length) said.push(`worker ${gone.workers.join(', ')}`);
	if (gone.caches.length) said.push(`caches ${gone.caches.join(', ')}`);
	if (gone.keys.length) said.push(`keys ${gone.keys.join(', ')}`);
	if (said.length) { try { note(`the old name's ${said.join('; ')} removed`); } catch { /* the note must never become the error */ } }
	return gone;
}
