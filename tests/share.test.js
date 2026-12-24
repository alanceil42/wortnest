// The share text after a solve (src/core/share.js): the day, a line for its puzzle and one for its
// Kopfnuss, each behind one to three badges, the address; never a word of the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareText, hintsText, pageUrl, shareUrl } from '../src/core/share.js';

const URL_ = 'https://example.github.io/wortnest/';
const NEST = '\u{1FABA}', CHICK = '\u{1F423}', CLEAN = '\u2728', FAST = '\u26A1';

test('the day, its puzzle with the time and the hints, the address, each on a line of its own', () => {
	assert.equal(shareText({ date: '2026-12-03', day: { ms: 161_400, hints: 1 }, url: URL_ }), `Wortnest, Do 03.12.2026\n${NEST} Nest gebaut in 2:41, 1 Tipp\n${URL_}`);
	assert.equal(shareText({ date: '2027-01-01', day: { ms: 754_000, hints: 3 }, kopfnuss: null }), `Wortnest, Fr 01.01.2027\n${NEST} Nest gebaut in 12:34, 3 Tipps`);
});

test('the Kopfnuss solved too: one text for the day, a line each, each with its own badges', () => {
	assert.equal(shareText({ date: '2026-12-13', day: { ms: 161_400, hints: 0, faster: true }, kopfnuss: { ms: 527_000, hints: 2 }, url: URL_ }),
		`Wortnest, So 13.12.2026\n${NEST}${CLEAN}${FAST} Nest gebaut in 2:41, ohne Tipp\n${CHICK} Kopfnuss geknackt in 8:47, 2 Tipps\n${URL_}`);
	assert.equal(shareText({ date: '2026-12-13', kopfnuss: { ms: 527_000, hints: 0, faster: true } }), `Wortnest, So 13.12.2026\n${CHICK}${CLEAN}${FAST} Kopfnuss geknackt in 8:47, ohne Tipp`, 'no solve kept for the day itself');
});

test('the badges: sparkles without a hint, a flash when faster than expected; never more than three', () => {
	for (const [key, icon] of [['day', NEST], ['kopfnuss', CHICK]]) {
		const badges = o => shareText({ date: '2026-12-03', [key]: { ms: 161_400, ...o } }).split('\n')[1].split(' ')[0];
		assert.equal(badges({ hints: 0, faster: true }), icon + CLEAN + FAST);
		assert.equal(badges({ hints: 0, faster: false }), icon + CLEAN);
		assert.equal(badges({ hints: 2, faster: true }), icon + FAST);
		assert.equal(badges({ hints: 2 }), icon);
	}
});

test('a special day names itself, for its Kopfnuss too', () => {
	assert.equal(shareText({ special: 'Heiligabend', date: '2026-12-24', day: { ms: 161_400, hints: 0 }, kopfnuss: { ms: 527_000, hints: 1 } }),
		`Wortnest, Heiligabend 24.12.2026\n${NEST}${CLEAN} Nest gebaut in 2:41, ohne Tipp\n${CHICK} Kopfnuss geknackt in 8:47, 1 Tipp`);
});

test('with the times hidden neither the times nor the flashes', () => {
	assert.equal(shareText({ date: '2026-12-03', day: { ms: 161_400, hints: 2, faster: true }, kopfnuss: { ms: 527_000, hints: 0, faster: true }, hideTime: true }),
		`Wortnest, Do 03.12.2026\n${NEST} Nest gebaut, 2 Tipps\n${CHICK}${CLEAN} Kopfnuss geknackt, ohne Tipp`);
});

test('hints: none, one, more', () => {
	assert.deepEqual([0, 1, 2, 3].map(hintsText), ['ohne Tipp', '1 Tipp', '2 Tipps', '3 Tipps']);
});

test('the address drops query, fragment and index.html', () => {
	assert.equal(pageUrl('https://example.github.io/wortnest/'), URL_);
	assert.equal(pageUrl('https://example.github.io/wortnest/index.html?x=1#y'), URL_);
	assert.equal(pageUrl('http://127.0.0.1:8003/wortnest/'), 'http://127.0.0.1:8003/wortnest/');
});

test('no word of the board gets in: only the day, digits, fixed words and the badges', () => {
	const [head, day, kn, ...rest] = shareText({ date: '2026-12-03', day: { ms: 161_400, hints: 1, faster: true }, kopfnuss: { ms: 527_000, hints: 0 } }).split('\n');
	assert.match(head, /^Wortnest, (Mo|Di|Mi|Do|Fr|Sa|So) \d\d\.\d\d\.\d{4}$/u);
	assert.match(day, /^\u{1FABA}\u2728?\u26A1? Nest gebaut in \d+:\d\d, (ohne Tipp|\d Tipps?)$/u);
	assert.match(kn, /^\u{1F423}\u2728?\u26A1? Kopfnuss geknackt in \d+:\d\d, (ohne Tipp|\d Tipps?)$/u);
	assert.deepEqual(rest, []);
});

test('the line names the canonical address, not the server the page ran on; without one the page\'s own', () => {
	const canon = 'https://example.github.io/wortnest/';
	assert.equal(shareUrl(canon, 'https://test-stage.example.org/wortnest/index.html?x=1'), canon);
	assert.equal(shareUrl(canon, 'http://127.0.0.1:8003/wortnest/'), canon);
	assert.equal(shareUrl(undefined, 'https://fork.example.net/wortnest/index.html#y'), 'https://fork.example.net/wortnest/');
	assert.equal(shareUrl('', 'https://fork.example.net/wortnest/'), 'https://fork.example.net/wortnest/');
});
