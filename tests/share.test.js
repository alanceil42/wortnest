// The share text after a solve (src/core/share.js): one to three badges, the day, the time, the
// hints, the address; never a word of the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shareText, hintsText, pageUrl, shareUrl } from '../src/core/share.js';

const URL_ = 'https://example.github.io/wortnest/';
const NEST = '\u{1FABA}', CHICK = '\u{1F423}', CLEAN = '\u2728', FAST = '\u26A1';

test('the badges and the day, the time and the hints, the address, each on a line of its own', () => {
	assert.equal(shareText({ date: '2026-12-03', ms: 161_400, hints: 1, url: URL_ }), `${NEST} Wortnest, Do 03.12.2026\nNest gebaut in 2:41, 1 Tipp\n${URL_}`);
	assert.equal(shareText({ date: '2027-01-01', ms: 754_000, hints: 3 }), `${NEST} Wortnest, Fr 01.01.2027\nNest gebaut in 12:34, 3 Tipps`);
});

test('the badges: sparkles without a hint, a flash when faster than expected; never more than three', () => {
	const badges = o => shareText({ date: '2026-12-03', ms: 161_400, ...o }).split(' ')[0];
	assert.equal(badges({ hints: 0, faster: true }), NEST + CLEAN + FAST);
	assert.equal(badges({ hints: 0, faster: false }), NEST + CLEAN);
	assert.equal(badges({ hints: 2, faster: true }), NEST + FAST);
	assert.equal(badges({ hints: 2 }), NEST);
	assert.equal(badges({ hints: 0, faster: true, kopfnuss: true }), CHICK + CLEAN + FAST);
});

test('a special day names itself; its Kopfnuss stays a Kopfnuss', () => {
	assert.equal(shareText({ special: 'Heiligabend', date: '2026-12-24', ms: 161_400, hints: 0 }), `${NEST}${CLEAN} Wortnest, Heiligabend 24.12.2026\nNest gebaut in 2:41, ohne Tipp`);
	assert.equal(shareText({ special: '', kopfnuss: true, date: '2026-12-24', ms: 527_000, hints: 2 }), `${CHICK} Wortnest, Kopfnuss 24.12.2026\nKüken geschlüpft in 8:47, 2 Tipps`);
});

test('with the time hidden neither the time nor the flash', () => {
	assert.equal(shareText({ date: '2026-12-03', ms: 161_400, hints: 2, faster: true, hideTime: true }), `${NEST} Wortnest, Do 03.12.2026\nNest gebaut, 2 Tipps`);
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
	const [line, done] = shareText({ date: '2026-12-03', ms: 161_400, hints: 1, faster: true }).split('\n');
	assert.match(line, /^\u{1FABA}\u2728?\u26A1? Wortnest, (Mo|Di|Mi|Do|Fr|Sa|So) \d\d\.\d\d\.\d{4}$/u);
	assert.match(done, /^Nest gebaut in \d+:\d\d, (ohne Tipp|\d Tipps?)$/u);
});

test('the line names the canonical address, not the server the page ran on; without one the page\'s own', () => {
	const canon = 'https://example.github.io/wortnest/';
	assert.equal(shareUrl(canon, 'https://test-stage.example.org/wortnest/index.html?x=1'), canon);
	assert.equal(shareUrl(canon, 'http://127.0.0.1:8003/wortnest/'), canon);
	assert.equal(shareUrl(undefined, 'https://fork.example.net/wortnest/index.html#y'), 'https://fork.example.net/wortnest/');
	assert.equal(shareUrl('', 'https://fork.example.net/wortnest/'), 'https://fork.example.net/wortnest/');
});
