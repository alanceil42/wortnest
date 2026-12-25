// What the end screen tells about the words of a solve: each one's time in active time (the clock
// jumps back 10 s at each bonus word), their order, and three of them worth a look. Pure.

const sec = ms => Math.max(0, Math.round(ms / 1000));

/**
 * The words found, targets and bonus words, in the order they were found; those without a known
 * time last. Whole seconds, as shown, so that a gap agrees with the two times it lies between.
 * @param {{found: string[], bonus: string[], activeAt?: Object<string, number>|null, foundAt?: Object<string, number>|null}} e
 *   activeAt: ms of active time per word; a solve kept without it has the clock's times (foundAt),
 *   the same as long as no bonus word was found, and no use otherwise
 * @returns {{w: string, extra: boolean, ms: number|null, at: number|null, gap: number|null, after: string}[]}
 *   at: seconds; gap: seconds since the word before (after; '' for the first, its gap from 0:00)
 */
export function foundWords(e) {
	const times = e.activeAt || (e.bonus.length ? null : e.foundAt) || {};
	const all = [...e.found.map(w => ({ w, extra: false })), ...e.bonus.map(w => ({ w, extra: true }))]
		.map(x => { const ms = Number.isFinite(times[x.w]) ? times[x.w] : null; return { ...x, ms, at: ms === null ? null : sec(ms), gap: null, after: '' }; });
	const timed = all.filter(x => x.ms !== null).sort((a, b) => a.ms - b.ms);
	timed.forEach((x, i) => { x.gap = x.at - (i ? timed[i - 1].at : 0); x.after = i ? timed[i - 1].w : ''; });
	return [...timed, ...all.filter(x => x.ms === null)];
}

/**
 * Three of them: the one searched for longest, the three found closest together, the last one; of
 * equals the first. Fewer than three with a known time: none.
 * @param {ReturnType<typeof foundWords>} words
 * @returns {{kind: 'longest'|'fastest'|'last', words: string[], s: number}[]} s: the seconds shown with it
 */
export function notable(words) {
	const t = words.filter(x => x.ms !== null);
	if (t.length < 3) return [];
	const longest = t.reduce((a, x) => (x.gap > a.gap ? x : a));
	let k = 0;
	const span = i => t[i + 2].at - t[i].at;
	for (let i = 1; i + 2 < t.length; i++) if (span(i) < span(k)) k = i;
	const last = t.at(-1);
	return [
		{ kind: 'longest', words: [longest.w], s: longest.gap },
		{ kind: 'fastest', words: t.slice(k, k + 3).map(x => x.w), s: span(k) },
		{ kind: 'last', words: [last.w], s: last.at },
	];
}

/**
 * When the words of a kept solve were found: its own times, and for what it lacks (targets before
 * 2.8, bonus words before 2.17) the event log of its game while that is kept.
 * @param {{puzzle: string, ms: number, activeAt?: Object<string, number>}} s the solve
 * @param {{puzzle: string, final: number, solved: boolean, replay: boolean, events: object[]}[]} games the kept games
 * @param {(events: object[]) => Object<string, number>} timesOf the log's times (game.js activeAt)
 * @returns {Object<string, number>|null}
 */
export function solveTimes(s, games, timesOf) {
	// the same time too: after an import the solve may be another device's, the game this one's
	const game = games.find(x => x.puzzle === s.puzzle && x.solved && !x.replay && x.final === s.ms);
	if (!game) return s.activeAt || null;
	return { ...timesOf(game.events), ...s.activeAt };
}
