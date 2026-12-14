// Kopfnüsse: every day of a batch carries one ("kn", made by gen/gen.py --kopfnuss), a hard extra
// board with one rare word whose meaning its end screen shows, the same for everyone. It opens
// once its day's puzzle is solved: after today's solve, or from the Archiv for a past day. Pure:
// the page asks here for a day's Kopfnuss as a puzzle and what its card offers.

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^b[0-9a-f]{10}$/;

/**
 * A day's Kopfnuss as a puzzle (its day's date, "kopfnuss": true), or null when the day has none
 * in its shape: a bad one only takes itself away, never its day.
 * @param {object} day a day of a batch
 */
export function ofDay(day) {
	const k = isObj(day) ? day.kn : null;
	if (!isObj(k) || typeof k.id !== 'string' || !ID.test(k.id) || !Array.isArray(k.letters) || k.letters.length !== 16
		|| !Array.isArray(k.edges) || !isObj(k.targets) || typeof k.rare !== 'string' || !Object.hasOwn(k.targets, k.rare)) return null;
	return { ...k, bonus: Array.isArray(k.bonus) ? k.bonus : [], date: day.date, kopfnuss: true };
}

/**
 * The Kopfnüsse of the days, by date.
 * @param {Map<string, object>} days date -> day's puzzle
 * @returns {Map<string, object>} date -> Kopfnuss puzzle
 */
export function byDate(days) {
	const m = new Map();
	for (const [date, d] of days) { const k = ofDay(d); if (k) m.set(date, k); }
	return m;
}

/**
 * What a day's Kopfnuss card offers, once that day is solved.
 * @param {object} k the Kopfnuss puzzle
 * @param {object} solves puzzle id -> first solve
 * @param {object} current puzzle id -> unfinished game
 * @returns {'play'|'resume'|'solved'}
 */
export function state(k, solves, current) {
	if (solves[k.id]) return 'solved';
	return current[k.id] && current[k.id].startedAt ? 'resume' : 'play';
}
