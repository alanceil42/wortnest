// The earlier name's leftovers (src/ui/cleanup.js): its worker, caches and keys go; everything
// else of the shared origin stays, another project's included.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removeOldName } from '../src/ui/cleanup.js';

function storage(keys) {
	const m = new Map(keys.map(k => [k, 'x']));
	return {
		get length() { return m.size; },
		key: i => [...m.keys()][i] ?? null,
		removeItem: k => { m.delete(k); },
		keys: () => [...m.keys()].sort(),
	};
}
function registrations(scopes) {
	const live = new Set(scopes);
	return {
		getRegistrations: async () => [...live].map(scope => ({ scope, unregister: async () => live.delete(scope) })),
		scopes: () => [...live].sort(),
	};
}
function cacheStorage(names) {
	const live = new Set(names);
	return { keys: async () => [...live], delete: async n => live.delete(n), names: () => [...live].sort() };
}

const BASE = 'https://example.github.io/wortnest/';

test('the old name\'s worker, caches and keys go; another project\'s and this one\'s stay', async () => {
	const st = storage(['wortnetz.state', 'wortnetz.errors', 'wortnetz.updatetrace', 'wortnetz.release', 'wortnest.state', 'xxl-scorer.state', 'wortnetzer', 'mywortnetz.state']);
	const sw = registrations(['https://example.github.io/wortnetz/', 'https://example.github.io/wortnest/', 'https://example.github.io/xxl-scorer/', 'https://example.github.io/wortnetz/deeper/']);
	const cs = cacheStorage(['wortnetz-29e426e', 'wortnetz-439af4a', 'wortnest-abc1234', 'xxl-scorer-v1', 'other-wortnetz']);
	const said = [];
	const gone = await removeOldName(m => said.push(m), { sw, caches: cs, storage: st, base: BASE });
	assert.deepEqual(st.keys(), ['mywortnetz.state', 'wortnest.state', 'wortnetzer', 'xxl-scorer.state']);
	assert.deepEqual(sw.scopes(), ['https://example.github.io/wortnest/', 'https://example.github.io/wortnetz/deeper/', 'https://example.github.io/xxl-scorer/']);
	assert.deepEqual(cs.names(), ['other-wortnetz', 'wortnest-abc1234', 'xxl-scorer-v1']);
	assert.deepEqual(gone.workers, ['/wortnetz/']);
	assert.equal(said.length, 1);
	assert.match(said[0], /worker \/wortnetz\/; caches wortnetz-29e426e, wortnetz-439af4a; keys wortnetz\.state, wortnetz\.errors, wortnetz\.updatetrace, wortnetz\.release removed$/);
});

test('the old scope is the page\'s sibling: on another server too, never another origin\'s', async () => {
	const sw = registrations(['https://stage.example.org/games/wortnetz/', 'https://other.example.org/wortnetz/']);
	await removeOldName(() => {}, { sw, caches: null, storage: null, base: 'https://stage.example.org/games/wortnest/index.html?x=1' });
	assert.deepEqual(sw.scopes(), ['https://other.example.org/wortnetz/']);
});

test('nothing there: nothing said; no APIs at all: no error', async () => {
	const said = [];
	await removeOldName(m => said.push(m), { sw: registrations([]), caches: cacheStorage([]), storage: storage(['wortnest.state']), base: BASE });
	assert.deepEqual(said, []);
	const gone = await removeOldName(() => { throw new Error('no'); }, { sw: null, caches: null, storage: null, base: BASE });
	assert.deepEqual(gone, { workers: [], caches: [], keys: [] });
	const bad = { getRegistrations: async () => { throw new Error('SecurityError'); } };
	const st = storage(['wortnetz.state']);
	await removeOldName(() => {}, { sw: bad, caches: { keys: async () => { throw new Error('no'); } }, storage: st, base: BASE });
	assert.deepEqual(st.keys(), [], 'the keys go even when the other parts fail');
});
