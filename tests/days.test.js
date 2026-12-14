// Days of the batches (src/core/days.js): the notice before the boards run out, on the real
// batches: 30 days before the last day a quiet line, after it the message, the archive still open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayMap, runOut, addDays, reached, longDate, localDate, NOTICE_DAYS, toMidnight, berlinDate } from '../src/core/days.js';

const dir = new URL('../puzzles/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
const DAYS = dayMap(index.batches.map(b => JSON.parse(readFileSync(new URL(b.file, dir), 'utf8'))));
const last = [...DAYS.keys()].at(-1);

test('the last day is the last batch\'s last day', () => {
	const b = index.batches.at(-1);
	assert.equal(last, addDays(b.start, b.days - 1));
});

test('run-out: quiet until 30 days before the end, the notice from then, the message after it', () => {
	assert.equal(NOTICE_DAYS, 30);
	assert.deepEqual(runOut(DAYS, addDays(last, -31)), { state: 'ok', last, left: 31 });
	assert.deepEqual(runOut(DAYS, addDays(last, -30)), { state: 'soon', last, left: 30 });
	assert.equal(runOut(DAYS, last).state, 'soon');
	assert.deepEqual(runOut(DAYS, addDays(last, 1)), { state: 'over', last, left: -1 });
	assert.equal(runOut(DAYS, '2026-11-27').state, 'ok');
	assert.equal(runOut(new Map(), '2026-11-27').state, 'none');
});

test('after the last day the archive holds every day', () => {
	assert.equal(reached(DAYS, addDays(last, 5)).length, DAYS.size);
});

test('longDate', () => {
	assert.equal(longDate('2027-11-25'), '25.11.2027');
	assert.equal(longDate('2027-01-05'), '05.01.2027');
	assert.equal(localDate(new Date(2027, 0, 5, 23, 59)), '05.01.2027');
	assert.equal(localDate(new Date(2026, 11, 31, 0, 1)), '31.12.2026');
});

test('midnight in Berlin: half a second after it, an hour at most, across clock changes', () => {
	const at = s => new Date(s);
	assert.equal(toMidnight(at('2026-12-20T22:59:59.900Z')), 600, '23:59:59.9 in winter (UTC+1)');
	assert.equal(toMidnight(at('2027-06-20T21:30:00Z')), 30 * 60000 + 500, '23:30 in summer (UTC+2)');
	assert.equal(toMidnight(at('2026-12-20T11:00:00Z')), 3600000, 'noon: an hour, then again');
	assert.equal(toMidnight(at('2026-12-20T23:00:00Z')), 3600000, 'just past midnight: an hour');
	// the nights the clock moves (02:00 -> 03:00 on 2027-03-28, 03:00 -> 02:00 on 2026-10-25):
	// midnight comes at its own time on both sides
	assert.equal(toMidnight(at('2027-03-27T22:20:00Z')), 40 * 60000 + 500, '23:20 the evening before the spring change');
	assert.equal(toMidnight(at('2027-03-28T21:20:00Z')), 40 * 60000 + 500, '23:20 the evening after it');
	assert.equal(toMidnight(at('2026-10-24T21:20:00Z')), 40 * 60000 + 500, '23:20 the evening before the autumn change');
	assert.equal(toMidnight(at('2026-10-25T22:20:00Z')), 40 * 60000 + 500, '23:20 the evening after it');
	// set again each time it fires, from any moment it ends just after a midnight
	for (const start of ['2026-12-20T09:17:03.250Z', '2027-03-27T20:00:00Z', '2026-10-24T23:30:00Z']) {
		let t = Date.parse(start);
		const day = berlinDate(new Date(t));
		for (let k = 0; k < 30 && berlinDate(new Date(t)) === day; k++) t += toMidnight(new Date(t));
		const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(t));
		assert.equal(berlinDate(new Date(t)), addDays(day, 1), start);
		assert.equal(clock, '00:00:00', `${start}: just after midnight`);
	}
});
