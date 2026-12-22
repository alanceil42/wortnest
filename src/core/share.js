// The share text after a solve: badges for how it went, the day, the time and the hints, and the
// page's address, for a group chat. It names no word, so it spoils nothing for someone who hasn't played that day.

import { shortDay, longDate } from './days.js';
import { fmt } from './timing.js';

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
 * @param {{special?: string, date: string, kopfnuss?: boolean, ms: number, hints: number, faster?: boolean, hideTime?: boolean, url?: string}} s
 *   a first solve: a special day's name (special, '' on other days and for a Kopfnuss), the board's
 *   day (YYYY-MM-DD), whether it is that day's Kopfnuss, its time as the end screen shows it, the
 *   hints used, whether it beat the expected time (as Details says "schneller"); hideTime leaves
 *   the time out, as the end screen does, and with it what tells of it
 * @returns {string} "Wortnest, Do 03.12.2026" ("Wortnest, Kopfnuss 13.12.2026", "Wortnest,
 *   Heiligabend 24.12.2026") behind one to three badges: the nest, or a Kopfnuss's chick; sparkles
 *   without a hint; a flash when faster than expected. Then "Nest gebaut in 2:41, 1 Tipp" ("Küken
 *   geschlüpft in 8:47, ohne Tipp"), and the address; each on a line of its own
 */
export function shareText({ special = '', date, kopfnuss, ms, hints, faster = false, hideTime = false, url = '' }) {
	const day = kopfnuss ? `Kopfnuss ${longDate(date)}` : special ? `${special} ${longDate(date)}` : shortDay(date);
	const badges = (kopfnuss ? '\u{1F423}' : '\u{1FABA}') + (hints > 0 ? '' : '\u2728') + (faster && !hideTime ? '\u26A1' : '');
	const done = `${kopfnuss ? 'Küken geschlüpft' : 'Nest gebaut'}${hideTime ? '' : ` in ${fmt(ms)}`}, ${hintsText(hints)}`;
	return [`${badges} Wortnest, ${day}`, done, url].filter(Boolean).join('\n');
}
