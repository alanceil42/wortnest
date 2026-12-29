// The puzzle files the page serves (puzzles/), checked for their shape without the word data, so
// CI can run it on any pull request: every field the generator writes and no other, words as the
// board spells them, and the word explanations (outside text: Wiktionary, Wikipedia) within the
// limits gen/gloss.py sets, without links, markup or control characters. Whether the words are
// allowed is gen/check.py's, which needs the word data: it runs before a batch's pull request.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../puzzles/', import.meta.url);
const json = f => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
const index = json('index.json');
const glossPy = readFileSync(new URL('../gen/gloss.py', import.meta.url), 'utf8');
const constant = name => Number(glossPy.match(new RegExp(`^${name} = (\\d+)$`, 'm'))[1]);
const MAX = { entries: constant('MAX_ENTRIES'), senses: constant('MAX_SENSES'), chars: constant('MAX_CHARS'), wp: constant('WP_MAX_CHARS') };
// the labels gloss.py puts before a meaning ("umgangssprachlich, veraltet: ...")
const LABELS = ['abwertend', ...[...glossPy.match(/^LABELS = \[([\s\S]*?)^\]/m)[1].matchAll(/\('[^']*', '([^']+)'\)/g)].map(m => m[1])];
const SENSE = new RegExp(`^(?:\\[[0-9]{1,3}[a-z]?\\] )?(?:(?:${LABELS.join('|')})(?:, (?:${LABELS.join('|')}))*: )?(.+)$`, 's');

const WORD = /^[A-ZÄÖÜ]{4,16}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NAME = /^[0-9A-Za-zÄÖÜäöüß][0-9A-Za-zÄÖÜäöüß. -]{0,29}$/;   // a special day's name: plain text the page shows
// what would read as a link or an address, markup, and characters that hide or turn text
const URLISH = /:\/\/|[Ww][Ww][Ww]\.|\b[a-z0-9-]+\.(?:de|com|org|net|info|io|ru|cn|xyz|ly|me|co|at|ch)\b/;
const ODD = /[<>\u0000-\u001f\u007f​-‏‪-‮⁦-⁩﻿]/;
const keysIn = (o, allowed, what) => {
	assert.ok(o && typeof o === 'object' && !Array.isArray(o), `${what}: not an object`);
	const extra = Object.keys(o).filter(k => !allowed.includes(k));
	assert.deepEqual(extra, [], `${what}: fields the generator doesn't write`);
};
const int = (x, lo, hi, what) => assert.ok(Number.isInteger(x) && x >= lo && x <= hi, `${what}: ${x}`);

test('puzzles/ holds index.json and the files it names, nothing else (all of it is published)', () => {
	keysIn(index, ['v', 'batches'], 'index.json');
	assert.equal(index.v, 1);
	const named = ['index.json'];
	for (const b of index.batches) {
		keysIn(b, ['file', 'start', 'days', 'gloss', 'sha256'], `index.json ${b.file}`);
		assert.match(b.start, DATE);
		assert.equal(b.file, `batch-${b.start}.json`);
		assert.equal(b.gloss, `gloss-${b.start}.json`);
		int(b.days, 1, 800, `${b.file} days`);
		named.push(b.file, b.gloss);
	}
	assert.deepEqual(readdirSync(dir).sort(), named.sort());
});

/** a board (a day's or its Kopfnuss's): letters, lines, targets with their paths, bonus words */
function board(d, what) {
	assert.match(d.id, /^b[0-9a-f]{10}$/, what);
	int(d.seed, 0, 2 ** 53, `${what} seed`);
	assert.ok(WORD.test(d.headline), `${what}: headline`);
	assert.ok(Array.isArray(d.letters) && d.letters.length === 16 && d.letters.every(l => /^[A-ZÄÖÜ]$/.test(l)), `${what}: letters`);
	assert.ok(Array.isArray(d.edges) && d.edges.length <= 60, `${what}: lines`);
	for (const e of d.edges) assert.ok(Array.isArray(e) && e.length === 2 && e.every(i => Number.isInteger(i) && i >= 0 && i < 16) && e[0] !== e[1], `${what}: line ${JSON.stringify(e)}`);
	const ws = Object.keys(d.targets);
	assert.ok(ws.length >= 1 && ws.length <= 20, `${what}: ${ws.length} targets`);
	for (const [w, t] of Object.entries(d.targets)) {
		assert.ok(WORD.test(w), `${what}: target ${w.length} letters`);
		keysIn(t, ['z', 'fam', 'paths'], `${what} target`);
		assert.ok(Number.isFinite(t.z) && t.z >= 0 && t.z <= 8, `${what}: z`);
		assert.match(t.fam, /^[A-ZÄÖÜ]{1,16}$/, `${what}: fam`);
		assert.ok(Array.isArray(t.paths) && t.paths.length >= 1 && t.paths.length <= 50, `${what}: paths`);
		for (const p of t.paths) assert.ok(Array.isArray(p) && p.length === w.length && p.every(i => Number.isInteger(i) && i >= 0 && i < 16), `${what}: a path`);
	}
	assert.ok(Array.isArray(d.bonus) && d.bonus.length <= 300 && d.bonus.every(w => WORD.test(w)), `${what}: bonus words`);
}

for (const b of index.batches) {
	test(`${b.file}: every field in its shape, no other`, () => {
		const data = json(b.file);
		keysIn(data, ['v', 'kind', 'gen', 'seed', 'start', 'made', 'days'], b.file);
		assert.equal(data.v, 1);
		assert.equal(data.kind, 'wortnest-batch');
		assert.match(data.gen, /^g\d{1,2}$/);
		assert.match(data.made, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/);
		assert.equal(data.start, b.start);
		for (const d of data.days) {
			const what = `${b.file} ${d.date}`;
			keysIn(d, ['id', 'seed', 'score', 'easy', 'headline', 'special', 'theme', 'letters', 'edges', 'targets', 'bonus', 'date', 'kn', 'redo'], what);
			assert.match(d.date, DATE);
			board(d, what);
			int(d.score, 0, 1000, `${what} score`);
			assert.equal(typeof d.easy, 'boolean', what);
			if ('redo' in d) int(d.redo, 1, 99, `${what} redo`);
			// a special day (a holiday's own board): its name, shown on the page, is its theme group
			if ('special' in d) {
				keysIn(d.special, ['name'], `${what} special`);
				assert.match(d.special.name, NAME, `${what}: special day's name`);
				assert.ok(d.theme && d.theme.group === d.special.name, `${what}: a special day's theme is its own`);
			}
			if (d.theme) {
				keysIn(d.theme, ['group', 'words'], `${what} theme`);
				assert.match(d.theme.group, d.special ? NAME : /^[A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß -]{0,29}$/, `${what}: theme group`);
				const [lo, hi] = d.special ? [4, 7] : [2, 3];
				assert.ok(Array.isArray(d.theme.words) && d.theme.words.length >= lo && d.theme.words.length <= hi && d.theme.words.every(w => w in d.targets), `${what}: theme words`);
			}
			if (d.kn) {
				keysIn(d.kn, ['id', 'seed', 'rare', 'headline', 'letters', 'edges', 'targets', 'bonus', 'redo'], `${what} Kopfnuss`);
				if ('redo' in d.kn) int(d.kn.redo, 1, 99, `${what} Kopfnuss redo`);
				board(d.kn, `${what} Kopfnuss`);
				assert.ok(WORD.test(d.kn.rare) && d.kn.rare in d.kn.targets, `${what}: the Kopfnuss's rare word`);
			}
		}
	});

	test(`${b.gloss}: the explanations within gloss.py's limits, as plain text: no link, markup or control character`, () => {
		const g = json(b.gloss);
		keysIn(g, ['v', 'kind', 'batch', 'license', 'source', 'wikipedia', 'words'], b.gloss);
		assert.equal(g.v, 1);
		assert.equal(g.kind, 'wortnest-gloss');
		assert.equal(g.batch, b.file);
		assert.equal(g.license, 'CC BY-SA 4.0');
		for (const s of [g.source, g.wikipedia]) assert.ok(typeof s === 'string' && s.length <= 120 && !/:\/\/|www\./.test(s) && !ODD.test(s), `${b.gloss}: ${s}`);
		const plain = (s, n, what) => {
			assert.equal(typeof s, 'string', what);
			assert.ok(s.length >= 1 && s.length <= n, `${what}: ${s.length} characters`);
			const link = s.match(URLISH);
			assert.ok(!link, `${what}: reads as a link: ${link && link[0]}`);
			assert.ok(!ODD.test(s), `${what}: markup or a control character`);
		};
		let n = 0;
		for (const [w, v] of Object.entries(g.words)) {
			assert.ok(WORD.test(w), `${b.gloss}: key ${w.length} letters`);
			if (v === null) continue;
			assert.ok(Array.isArray(v) && v.length >= 1 && v.length <= MAX.entries, `${w}: ${v.length} entries`);
			for (const e of v) {
				const wp = e.length === 4;
				assert.ok(Array.isArray(e) && (e.length === 3 || (wp && e[3] === 'Wikipedia') || (e.length === 5 && ['Wiktionary', 'Wikipedia', 'OpenThesaurus', 'Wortnest'].includes(e[3]))), `${w}: an entry's fields`);
				if (e[3] === 'Wortnest') assert.match(e[4], /^$|^https:\/\/www\.(dwds\.de\/wb|duden\.de\/(rechtschreibung|konjugation|synonyme))\/[A-Za-z0-9_.%-]+$/, `${w}: our text's link`);
				else if (e.length === 5) plain(e[4], 80, `${w}: the page's title`);
				plain(e[0], 80, `${w}: lemma`);
				assert.ok(typeof e[1] === 'string' && e[1].length <= 40 && !URLISH.test(e[1]) && !ODD.test(e[1]), `${w}: part of speech`);
				assert.ok(Array.isArray(e[2]) && e[2].length >= 1 && e[2].length <= MAX.senses, `${w}: ${e[2].length} meanings`);
				for (const s of e[2]) {
					if (wp) plain(s, MAX.wp, `${w}: Wikipedia's lead`);
					else {
						plain(s, MAX.chars + 120, `${w}: a meaning`);
						plain(s.match(SENSE)[1], MAX.chars, `${w}: a meaning's text`);
					}
					n++;
				}
			}
		}
		assert.ok(n > 0);
	});
}

test('the link check catches what a vandalised meaning would carry, and leaves German text alone', () => {
	for (const s of ['siehe https://example.org', 'auf www.example.de', 'bei example.com bestellen', 'evil.ru']) assert.match(s, URLISH, s);
	for (const s of ['z. B. ein Haus', 'Abk. für etwas', 'u.a. der Rhein', 'ca. 3 m lang, d. h. kurz', 'Das Ende.De facto']) assert.doesNotMatch(s, URLISH, s);
	assert.match('a‮b', ODD);
	assert.match('<b>', ODD);
	assert.deepEqual('[2a] umgangssprachlich, veraltet: ein Text'.match(SENSE)[1], 'ein Text');
	assert.ok(LABELS.includes('umgangssprachlich') && LABELS.length > 10, 'the labels read from gloss.py');
	assert.ok(MAX.chars >= 100 && MAX.wp >= MAX.chars && MAX.senses >= 1 && MAX.entries >= 1, 'the limits read from gloss.py');
});
