// The share text after a solve, for a group chat: the day, a line for its puzzle and one for its
// Kopfnuss (badges for how it went, the time, the hints), and the page's address. It names no word,
// so it spoils nothing for someone who hasn't played that day.

import { shortDay, longDate } from './days.js';
import { fmt } from './timing.js';

/** the badges in front of a line; "So geht's" explains them */
export const BADGES = { day: '\u{1FABA}', kopfnuss: '\u{1F423}', noHint: '\u2728', faster: '\u26A1' };

/** "ohne Tipp", "1 Tipp", "2 Tipps" */
export const hintsText = n => (n > 0 ? `${n} ${n === 1 ? 'Tipp' : 'Tipps'}` : 'ohne Tipp');

/**
 * The page's address as a player would type it: no query, no fragment, no index.html.
 * @param {string} href location.href
 */
export function pageUrl(href) {
	const u = new URL(href);
	return `${u.origin}${u.pathname.replace(/index\.html$/, '')}`;
}

/**
 * The address the share line names: the page's canonical one (index.html's link rel="canonical",
 * the public copy) when it has one, so a line shared from a test copy or a preview names the
 * public game and not the server it ran on; the page's own address otherwise.
 * @param {string|undefined} canonical the canonical link's href, if any
 * @param {string} href location.href
 */
export function shareUrl(canonical, href) {
	return pageUrl(canonical || href);
}

/**
 * One text for a day, whichever of its two end screens it is shared from: a line for the day's
 * puzzle and, once that is solved, one for its Kopfnuss, named so that nobody takes it for another
 * day's puzzle.
 * @typedef {{ms: number, hints: number, faster?: boolean}} Solve a first solve: its time as the
 *   end screen shows it, the hints used, whether it beat the expected time (as the end screen says "schneller")
 * @param {{special?: string, date: string, day?: Solve|null, kopfnuss?: Solve|null, hideTime?: boolean, url?: string}} s
 *   a special day's name ('' on other days), the day (YYYY-MM-DD), its solves; hideTime leaves the
 *   times out, as the end screens do, and with them what tells of them
 * @returns {string} "Wortnest, Do 03.12.2026" ("Wortnest, Heiligabend 24.12.2026"), then "Nest gebaut
 *   in 2:41, 1 Tipp" and "Kopfnuss geknackt in 8:47, ohne Tipp", each behind its badges: the nest or
 *   the chick; sparkles without a hint; a flash when faster than expected. Then the address
 */
export function shareText({ special = '', date, day = null, kopfnuss = null, hideTime = false, url = '' }) {
	const line = (s, icon, done) => s && `${icon}${s.hints > 0 ? '' : BADGES.noHint}${s.faster && !hideTime ? BADGES.faster : ''} ${done}${hideTime ? '' : ` in ${fmt(s.ms)}`}, ${hintsText(s.hints)}`;
	return [
		`Wortnest, ${special ? `${special} ${longDate(date)}` : shortDay(date)}`,
		line(day, BADGES.day, 'Nest gebaut'),
		line(kopfnuss, BADGES.kopfnuss, 'Kopfnuss geknackt'),
		url,
	].filter(Boolean).join('\n');
}
