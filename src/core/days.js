// Days: one puzzle per day of a batch, by the date in Europe/Berlin: today's puzzle by the Berlin
// date, and an archive of the days reached so far, none ahead.

const BERLIN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD in Berlin at this moment */
export function berlinDate(d = new Date()) {
	const p = Object.fromEntries(BERLIN.formatToParts(d).map(x => [x.type, x.value]));
	return `${p.year}-${p.month}-${p.day}`;
}

const CLOCK = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' });

/**
 * Milliseconds to just after the next midnight in Berlin, an hour at most: a timer set again each
 * time it fires gets a night with a clock change, and a device clock set anew, right too.
 */
export function toMidnight(d = new Date()) {
	const p = Object.fromEntries(CLOCK.formatToParts(d).map(x => [x.type, Number(x.value)]));
	const left = (86400 - (p.hour * 3600 + p.minute * 60 + p.second)) * 1000 - d.getMilliseconds();
	return Math.min(3600000, left + 500);
}

/** a date string moved by n days (calendar arithmetic in UTC, no time zone involved) */
export function addDays(date, n) {
	const d = new Date(`${date}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/**
 * All days of the batches, by date (a later batch wins a date both have).
 * @param {Array<{start: string, days: Array<{date: string}>}>} batches
 * @returns {Map<string, object>}
 */
export function dayMap(batches) {
	const m = new Map();
	for (const b of batches) for (const d of b.days || []) if (d && typeof d.date === 'string') m.set(d.date, d);
	return new Map([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

/** the days up to and including today, newest first: the archive */
export function reached(days, today) {
	return [...days.keys()].filter(d => d <= today).sort().reverse();
}

/**
 * The daily streak: days in a row, back from today, whose own puzzle was solved in a game started
 * on that day (begun at 23:55 and solved after midnight still counts).
 * Today not solved yet doesn't break it: it counts from yesterday then.
 * @param {Set<string>} onTime dates whose puzzle's first solve came from a game started that same day
 */
export function streak(onTime, today) {
	let d = onTime.has(today) ? today : addDays(today, -1), n = 0;
	while (onTime.has(d)) { n++; d = addDays(d, -1); }
	return n;
}

export const NOTICE_DAYS = 30;

/**
 * How long the boards last: 'soon' from 30 days before the last day of the last batch
 * (a quiet line), 'over' after it (a message instead of the board, the archive still open).
 * @param {Map<string, object>} days the day map, sorted
 * @returns {{state: 'ok'|'soon'|'over'|'none', last: string|null, left: number}} left: days after today
 */
export function runOut(days, today) {
	const last = [...days.keys()].at(-1) || null;
	if (!last) return { state: 'none', last, left: 0 };
	const left = Math.round((Date.parse(`${last}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5);
	return { state: left < 0 ? 'over' : left <= NOTICE_DAYS ? 'soon' : 'ok', last, left };
}

/** "05.01.2027": every date the game shows is in full, two digits for day and month */
export const longDate = date => `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(0, 4)}`;

/** a moment's local date, "05.01.2027" */
export const localDate = d => longDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);

/** "05.01.": the header's short date, where the full one would take a second line */
export const dayMonth = date => `${date.slice(8, 10)}.${date.slice(5, 7)}.`;

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** "Mi 18.11.2026" */
export function shortDay(date) {
	return `${WD[new Date(`${date}T12:00:00Z`).getUTCDay()]} ${longDate(date)}`;
}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/**
 * A month for the Archiv's calendar: its title and its weeks, Monday first, days before the 1st
 * as null.
 * @param {string} ym 'YYYY-MM'
 * @returns {{ title: string, cells: (string|null)[] }}
 */
export function monthGrid(ym) {
	const [y, m] = ym.split('-').map(Number);
	const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
	const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
	const cells = Array(lead).fill(null);
	for (let d = 1; d <= n; d++) cells.push(`${ym}-${String(d).padStart(2, '0')}`);
	return { title: `${MONTHS[m - 1]} ${y}`, cells };
}
/** the months that hold any of the dates, oldest first ('YYYY-MM') */
export const monthsOf = dates => [...new Set(dates.map(d => d.slice(0, 7)))].sort();
/** a day for a screen reader: "Montag, 14. Dezember 2026" */
export function spokenDay(date) {
	const d = new Date(`${date}T12:00:00Z`);
	return `${WD_LONG[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
