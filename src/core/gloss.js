// Word explanations: the meanings of the German Wiktionary for a batch's words, one file per
// batch (puzzles/gloss-<start>.json, made by gen/gloss.py); for a Kopfnuss's rare word that
// Wiktionary lacks, the lead sentence of its German Wikipedia article (the entry's 4th field). A word
// neither has: a short text after an entry of the three sources (the 5th field names it), or one of
// ours, with a link to the DWDS or the Duden. Pure: the page fetches the files and
// asks here what to show for a word. Nothing of it is kept.

/** the board's spelling: upper case, ß as SS (Ä Ö Ü stay) */
export const key = w => String(w).replace(/[ßẞ]/g, 'SS').toUpperCase();

export const WIKI = 'https://de.wiktionary.org/wiki/';
export const WIKIPEDIA = 'https://de.wikipedia.org/wiki/';
export const THESAURUS = 'https://www.openthesaurus.de/synonyme/';
export const LICENSE = { name: 'CC BY-SA 4.0', href: 'https://creativecommons.org/licenses/by-sa/4.0/' };
export const TEXT = {
	none: 'Für dieses Wort steht nichts im Wörterbuch.',
	loading: 'Die Erklärungen sind noch nicht geladen.',
};

/** an empty store: nothing loaded yet; files expected: how many gloss files are on their way */
export const store = (files = 0) => ({ words: new Map(), files, done: 0, failed: 0 });

const str = x => typeof x === 'string';
const SOURCES = ['Wikipedia', 'OpenThesaurus', 'Wortnest'];
/** the only links a gloss file may carry: a word's page in the DWDS or the Duden */
const LINK = /^https:\/\/www\.(?:(dwds)\.de\/wb|(duden)\.de\/(?:rechtschreibung|konjugation|synonyme))\/[\w.%-]+$/;

/**
 * A gloss file into the store. Anything not in its shape is skipped, so a bad file never breaks
 * the page; a later file wins a word both have.
 * @returns the number of words taken
 */
export function add(st, file) {
	st.done++;
	if (!file || file.kind !== 'wortnest-gloss' || !file.words || typeof file.words !== 'object') { st.failed++; return 0; }
	let n = 0;
	for (const [w, v] of Object.entries(file.words)) {
		if (v === null) { st.words.set(key(w), null); n++; continue; }
		if (!Array.isArray(v)) continue;
		const entries = v.filter(e => Array.isArray(e) && str(e[0]) && str(e[1]) && Array.isArray(e[2]))
			.map(([lemma, pos, ms, src, ref]) => ({ lemma, pos, senses: ms.filter(str).map(sense), src: SOURCES.includes(src) ? src : 'Wiktionary', ref: str(ref) ? ref : '' }))
			.filter(e => e.senses.length);
		st.words.set(key(w), entries.length ? entries : null);
		n++;
	}
	return n;
}
/** a gloss file that didn't come */
export function fail(st) { st.done++; st.failed++; }

/** "[2a] umgangssprachlich: text" -> { n: '2a', text: 'umgangssprachlich: text' } */
export function sense(s) {
	const m = /^\[([0-9]{1,3}[a-z]?)\]\s+/.exec(s);
	return m ? { n: m[1], text: s.slice(m[0].length) } : { n: '', text: s };
}

/**
 * What to show for a word.
 * @returns { state: 'ok', entries: [{ lemma, pos, head, senses, src, ref }], sources: [lemma], wikipedia: [title],
 *     thesaurus: [word], ours: [{ lemma, name, href }] }
 *   | { state: 'none' } (nothing in the dictionary) | { state: 'loading' } (its file not here, yet or at all)
 *   head: the line over an entry's meanings: "Grundform: Haus (Substantiv)" when the lemma isn't
 *   the word, "Bank (Substantiv)" when the word has more than one entry, else ''; a Wikipedia
 *   lead names its article when that is another word's ("Artikel: Dekokt"); sources: the
 *   Wiktionary lemmas, wikipedia: the Wikipedia articles, thesaurus: the OpenThesaurus words (ref
 *   where an entry has one); ours: our own texts, name and href '' without a link to more
 */
export function lookup(st, word) {
	const k = key(word);
	if (!st.words.has(k)) return { state: st.done >= st.files && !st.failed ? 'none' : 'loading' };
	const es = st.words.get(k);
	if (!es) return { state: 'none' };
	const pos = e => (e.pos ? ` (${e.pos})` : '');
	const entries = es.map(e => ({
		...e,
		head: e.src === 'Wikipedia' && !e.ref ? (key(e.lemma) !== k ? `Artikel: ${e.lemma}` : '')
			: key(e.lemma) !== k ? `Grundform: ${e.lemma}${pos(e)}` : es.length > 1 ? `${e.lemma}${pos(e)}` : '',
	}));
	const of = src => [...new Set(es.filter(e => e.src === src).map(e => e.ref || e.lemma))];
	return { state: 'ok', entries, sources: of('Wiktionary'), wikipedia: of('Wikipedia'), thesaurus: of('OpenThesaurus'),
		ours: es.filter(e => e.src === 'Wortnest').map(e => {
			const m = LINK.exec(e.ref);
			return { lemma: e.lemma, name: m ? (m[1] ? 'DWDS' : 'Duden') : '', href: m ? e.ref : '' };
		}) };
}

/** the Wiktionary page of a lemma */
export const wikiUrl = lemma => WIKI + encodeURIComponent(lemma.replace(/ /g, '_'));
/** the German Wikipedia's article of a title */
export const wikipediaUrl = title => WIKIPEDIA + encodeURIComponent(title.replace(/ /g, '_'));
/** a word's page in OpenThesaurus */
export const thesaurusUrl = word => THESAURUS + encodeURIComponent(word);
