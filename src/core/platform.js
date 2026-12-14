// What the device is, for the first run's Home Screen step, and the page's touch rule. Pure: the page passes what the browser says (user agent, touch points, the standalone
// flag), so the rules are tested on real user agents.

/** iPhone, iPod, or an iPad (iPadOS 13+ says "Macintosh", but a Mac has no touch screen) */
export function isIOS({ ua = '', maxTouchPoints = 0 } = {}) {
	return /\b(iPhone|iPad|iPod)\b/.test(ua) || (/\bMacintosh\b/.test(ua) && maxTouchPoints > 1);
}

/** an iPad, including iPadOS's desktop user agent */
export function isIPad({ ua = '', maxTouchPoints = 0 } = {}) {
	return /\biPad\b/.test(ua) || (/\bMacintosh\b/.test(ua) && maxTouchPoints > 1);
}

/** Safari itself, not another browser on iOS (they all run WebKit but name themselves) */
export function isSafari({ ua = '' } = {}) {
	return /\bSafari\//.test(ua) && /\bVersion\//.test(ua) && !/\b(CriOS|FxiOS|EdgiOS|OPiOS|OPT|YaBrowser|GSA|DuckDuckGo|Brave)\b/.test(ua);
}

/**
 * The first run's Home Screen step: in Safari on iPhone and iPad, while not opened from the
 * Home Screen. Safari deletes a site's storage after 7 days of use without a visit; a
 * Home Screen web app keeps it.
 * @param {{ua: string, maxTouchPoints: number, standalone: boolean}} env
 */
export function homeScreenStep(env) {
	return isIOS(env) && isSafari(env) && !env.standalone;
}

/**
 * Whether a finger's move is held back, so the page stays put. iOS pulls the whole page past its
 * edge and lets it spring back even when it fits the screen (in Safari it slides the bars away
 * too), and in the Home Screen app overscroll-behavior doesn't reach the page itself. Held while
 * the page fits, or while a sheet is open (the page behind it would slide away under the
 * finger, the sheet with it); then only with one finger (two zoom), not zoomed in (then the
 * finger moves the view), and with nothing under the finger that scrolls on its own (a long
 * sheet, the end screen's word table). A page taller than the screen scrolls and springs as usual.
 * @param {{fits: boolean, sheet: boolean, fingers: number, zoomed: boolean, inScroller: boolean}} touch
 */
export function holdPageMove({ fits, sheet = false, fingers, zoomed, inScroller }) {
	return (fits || sheet) && fingers === 1 && !zoomed && !inScroller;
}
