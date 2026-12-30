#!/usr/bin/env python3
# gloss.py — word explanations for a batch: the meanings of the German Wiktionary, as extracted by
# wiktextract and published by kaikki.org (CC BY-SA 4.0), shortened for the page.
#
#	python3 -I gen/gloss.py [puzzles/batch-2026-11-30.json ...] [--data ../wortnest-private/gen]
#	                        [--out puzzles] [--stats]
#	python3 -I gen/gloss.py --sha256 [--out puzzles]     only the index's sums (no dump needed)
#
# For every batch in index.json (or the ones named) writes puzzles/gloss-<start>.json and names it
# in the batch's index entry ("gloss"). Each entry also gets "sha256": {file: sum} of the batch and
# its gloss file (sha256s()), which the service worker compares to copy an unchanged file from the
# old release instead of downloading it again; every write of the index sets them. Every target and bonus word of the batch's days and their
# Kopfnüsse (gen.py --kopfnuss) has a key: a list
# of [Grundform, Wortart, [meaning, ...]] or null (nothing in the dictionary). A second run gives
# the same bytes. The dump is not in this repository; never run in CI. The first run writes an
# index beside the dump (<dump>.index, about 750 MB, a minute or two; class Index).
#
# Rules:
# - key: upper case, ß and ẞ as SS (the board's letters); Ä Ö Ü stay
# - a word's own German entries (senses that are no "form-of" line), then the nouns its form-of
#   senses point to (GURKEN: gurken and Gurke); other base forms (HÄNGT -> hängen) only when it has no
#   own entry with a meaning; of a base form with entries of several kinds only the form's own kind
#   (BEFIEL: the verb befallen, not the adjective). The nouns come first where every own meaning carries a usage label, for
#   then the word is known as the noun's form
# - left out: names (pos "name"), meanings tagged vulgar or impolite (vulgär, derb; or marked so in
#   their raw labels), meanings without text; derogatory meanings (tagged abwertend, or a text
#   that starts so) but an entry's first, the one a reader knows (KETZER), and all of them where the
#   word has no other (MIES, NERD, GETUE); labelled "abwertend" unless the text says it
# - at most MAX_ENTRIES entries, MAX_SENSES meanings each, MAX_CHARS characters a meaning (cut
#   at a word, "…"); a meaning keeps its Wiktionary number ("[2a] ...") and the common usage
#   labels in front ("umgangssprachlich: ..."), the other tags are dropped
# - gen/gloss-fix.txt: WORT<TAB>text replaces the word's meanings by the text (under its first
#   entry's Grundform), WORT<TAB>- removes the word's explanation (null), WORT<TAB>= takes the word's
#   line of gloss-more.txt although Wiktionary explains it, WORT<TAB>^Grundform puts that base form's
#   entry first (^Grundform ^Grundform2: in this order), WORT<TAB>~Grundform leaves its entry out (Grundform/Wortart or
#   Grundform/2, the word's second of that name: only that one)
# - gen/gloss-typos.txt: slips in Wiktionary's own texts, by base form (class Index, mend())
# - a Kopfnuss's rare word that Wiktionary lacks: German Wikipedia's lead sentence (wiki()), read
#   offline from a Kiwix ZIM file by libzim, as [Titel, "Substantiv", [sentence], "Wikipedia"]
#   (the fourth field names the source); redirects followed, disambiguation pages left out
# - gen/gloss-more.txt, for a word still without one: a text of its own, another entry's meanings or
#   an article's lead (more()); a text is [Grundform, Wortart, [text], source, ref]: ref is the page it
#   was shortened from (Wiktionary, Wikipedia, OpenThesaurus), for ours (Wortnest) a link or ''
#
# The dumps are untrusted data: this script only reads them (JSON lines; the ZIM's HTML by
# html.parser, nothing of it run) and never runs from their folder.
import argparse, gzip, hashlib, html.parser, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DUMP = 'dewiktionary-2026-11-01.jsonl.gz'   # kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz
SOURCE = 'de.wiktionary.org, dump 2026-11-01, wiktextract via kaikki.org'
LICENSE = 'CC BY-SA 4.0'
MAX_ENTRIES = 3
MAX_SENSES = 4
MAX_CHARS = 200
NAMES = {'name', 'proper noun'}
DROP_TAGS = {'vulgar', 'impolite'}               # vulgär, derb: always out
LAST_TAGS = {'derogatory', 'pejorative'}          # abwertend: only when a word has nothing else
DROP_RAW = re.compile(r'vulgär|beleidigend|\bderb|Schimpfwort|obszön|Vulgärsprache', re.I)
LAST_RAW = re.compile(r'abwertend|pejorativ', re.I)
LAST_TEXT = re.compile(r'\(?(abwertend|pejorativ)', re.I)   # at a meaning's start
# the common usage tags (the top ones by count among the dump's German meanings), as Wiktionary
# writes them; in this order before the meaning. Grammar and subject tags are dropped.
LABELS = [
	('archaic', 'veraltet'), ('outdated', 'veraltet'), ('historical', 'historisch'),
	('colloquial', 'umgangssprachlich'), ('casual', 'salopp'), ('literary', 'gehoben'),
	('gehoben', 'gehoben'), ('poetic', 'dichterisch'), ('humorous', 'scherzhaft'),
	('jocular', 'scherzhaft'), ('jargon', 'fachsprachlich'), ('figurative', 'übertragen'),
	('rare', 'selten'), ('regional', 'regional'), ('Austrian German', 'österreichisch'),
	('Swiss Standard German', 'schweizerisch'), ('Germany', 'Deutschland'),
	('North German', 'norddeutsch'), ('South German', 'süddeutsch'), ('South-German', 'süddeutsch'),
	('Bavarian', 'bayrisch'), ('Swabian', 'schwäbisch'),
]
WORD = re.compile(r'^\{"word": "((?:[^"\\]|\\.)*)"')
# German Wikipedia, for the rare words and known.txt's words Wiktionary lacks (wiki())
ZIM = 'wikipedia_de_all_mini_2026-12.zim'          # download.kiwix.org/zim/wikipedia/, the lead of every article
WP = 'Wikipedia'
WP_SOURCE = 'de.wikipedia.org, Kiwix ZIM wikipedia_de_all_mini_2026-12'
WP_MAX_CHARS = 240
OURS = 'Wortnest'          # the source of a text of ours in gloss-more.txt
PAGES = ('Wiktionary', WP, 'OpenThesaurus')
LINK = re.compile(r'https://www\.(?:dwds\.de/wb|duden\.de/(?:rechtschreibung|konjugation|synonyme))/[A-Za-z0-9_.%-]+')
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
SKIP_TAGS = {'style', 'script', 'sup', 'table', 'figure'}
SKIP_CLASS = re.compile(r'\b(noexcerpt|ext-phonos|mw-ref|reference)\b')
# a full stop that ends no sentence: after a known abbreviation, a single letter or a number
ABBR = re.compile(r'(?:\b(?:griech|lat|engl|franz|frz|ital|span|altgriech|mhd|ahd|nhd|bzw|vgl|ca|etc|usw|z\.\s?B|u\.\s?a|d\.\s?h|o\.\s?ä|evtl|insb|Abk|Pl|Sg|lic|St|Op|Nr|geb|gest|lt|sog|ggf|urspr|eigtl|ursprüngl|zw|Jh|Jahrh|v\.\s?Chr|n\.\s?Chr|Chr)|\b\w|\d)\.$')


def key(w):
	return w.replace('ß', 'SS').replace('ẞ', 'SS').upper()


def lines(path):
	"""(word, line) of the dump, the word read from the line's start without parsing the rest"""
	with gzip.open(path, 'rt', encoding='utf-8') as f:
		for line in f:
			m = WORD.match(line)
			if m: yield json.loads(f'"{m.group(1)}"'), line


# The dump inflates in about ten seconds a pass on one core, and build() needs two. So the first
# run writes an index beside it (<dump>.index): the German lines (lang_code "de"), each
# compressed on its own, and where each word's lines lie, under its key(); build() then reads
# only the lines of the words it needs. The index names the dump's size and mtime and INDEX_V
# and is made anew when they differ; german() still decides at each read. Built under a lock, so
# parallel runs make it once.
INDEX_V = 1


class Index:
	def __init__(self, path, mends=None):
		self.path = path + '.index'
		self.mends = typos(os.path.join(HERE, 'gloss-typos.txt')) if mends is None else mends
		stamp = {'v': INDEX_V, 'dump': os.path.basename(path), 'size': os.path.getsize(path),
			'mtime': os.stat(path).st_mtime_ns}
		if self.stamp() != stamp:
			import fcntl
			with open(self.path + '.lock', 'w') as lock:
				fcntl.flock(lock, fcntl.LOCK_EX)
				if self.stamp() != stamp: self.make(path, stamp)
		self.f = open(self.path, 'rb')
		self.f.readline()
		self.at = json.loads(self.f.readline())
		self.base = self.f.tell()

	def stamp(self):
		try:
			with open(self.path, 'rb') as f: return json.loads(f.readline())
		except (OSError, ValueError): return None

	@staticmethod
	def make(path, stamp):
		import tempfile, zlib
		at, off = {}, 0
		fd, body = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.index-')
		with os.fdopen(fd, 'wb') as out:
			for w, line in lines(path):
				if json.loads(line).get('lang_code') != 'de': continue
				z = zlib.compress(line.encode('utf-8'), 6)
				out.write(z)
				at.setdefault(key(w), []).append([w, off, len(z)])
				off += len(z)
		fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix='.index-')
		with os.fdopen(fd, 'wb') as out, open(body, 'rb') as src:
			out.write(json.dumps(stamp).encode() + b'\n')
			out.write(json.dumps(at, ensure_ascii=False, separators=(',', ':')).encode('utf-8') + b'\n')
			while chunk := src.read(1 << 22): out.write(chunk)
		os.remove(body)
		os.replace(tmp, path + '.index')

	def lines(self, k, w=None):
		"""the dump's German lines under key k (only word w's when given), in the dump's order"""
		import zlib
		for x, off, n in self.at.get(k, ()):
			if w is None or x == w:
				self.f.seek(self.base + off)
				yield zlib.decompress(self.f.read(n)).decode('utf-8')

	def entries(self, k, w=None):
		"""the German entries under key k (only word w's when given), their slips mended"""
		es = [e for line in self.lines(k, w) for e in [german(line)] if e]
		for x in dict.fromkeys(e['word'] for e in es):
			if x in self.mends: mend([e for e in es if e['word'] == x], self.mends[x])
		return es


def german(line):
	e = json.loads(line)
	return e if e.get('lang_code') == 'de' and e.get('pos') not in NAMES else None


def form_of(s):
	return 'form-of' in (s.get('tags') or []) or bool(s.get('form_of'))


def clean(s):
	"""wiktextract's superscripts: '^([1])' after a word points at that word's meaning (dropped),
	'unter ^([1])' at one of this word's (kept as [1]); other marks (^☆) dropped"""
	s = re.sub(r'(^|\s)\^\((\[[^\]]+\])\)', r'\1\2', s)
	s = re.sub(r'\^\([^)]*\)|\s*_\(\[[^\]]*\]\)', '', s)
	s = re.sub(r'\^\S', '', s)
	s = ' '.join(s.split())
	# marks a template left without its text: "allgemein, : x", "Gefäßpflanzen, , oft", ": , an"
	s = re.sub(r' ([,;:])(?= |$)', r'\1', s)
	s = re.sub(r'[,;]+([,;:])(?= |$)', r'\1', s)
	s = re.sub(r':[,;](?= )', ':', s)
	s = re.sub(r'\( +', '(', re.sub(r' +\)', ')', s))
	return s.lstrip(' ;,:').rstrip(' ;,')


def cut(s, n=MAX_CHARS):
	if len(s) <= n: return s
	s = s[:n - 1]
	if ' ' in s: s = s.rsplit(' ', 1)[0]
	return s.rstrip(' ,;:(') + '…'


def typos(path):
	"""gloss-typos.txt: {Grundform: [(which entry or '', old, new)]}"""
	res = {}
	if not os.path.exists(path): return res
	with open(path, encoding='utf-8') as f:
		for n, line in enumerate(f, 1):
			line = line.rstrip('\n')
			if not line.strip() or line.startswith('#'): continue
			x = line.split('\t')
			if len(x) != 3 or not all(t.strip() == t and t for t in x): sys.exit(f'{path}:{n}: Grundform<TAB>old<TAB>new')
			w, _, which = x[0].partition('/')
			if len(x[2]) > MAX_CHARS and NUMBER.fullmatch(x[1]): sys.exit(f'{path}:{n}: {len(x[2])} characters, over {MAX_CHARS}')
			res.setdefault(w, []).append((which, x[1], x[2]))
	return res


NUMBER = re.compile(r'\[(\d+[a-z]?)\]')


def mend(entries, rows):
	"""one word's entries, their meanings corrected in place by its lines of gloss-typos.txt; a line that
	fits no meaning, or more than one, stops the run: the dump is another then, or the line is wrong"""
	real = [e for e in entries if any(not form_of(s) for s in e.get('senses') or [])]
	for which, old, new in rows:
		def off(why): sys.exit(f"gloss-typos.txt: {entries[0]['word']}: {old!r}: {why}")
		es = real if not which else real[int(which) - 1:int(which)] if which.isdigit() else [e for e in real if e.get('pos_title') == which]
		ss = [(e, s) for e in es for s in e['senses'] if not form_of(s)]
		if old == '=':      # the kind of word (schal, an adverb in the dump)
			if len(es) != 1: off(f'{len(es)} entries, not one')
			es[0]['pos_title'] = new; continue
		n = NUMBER.fullmatch(old)
		if n:
			hit = [(e, s) for e, s in ss if (s.get('sense_index') or '').strip() == n[1]]
			if not hit and new != '-' and len(es) == 1:      # a number the dump lacks altogether
				es[0]['senses'].append({'sense_index': n[1]})
				hit = [(es[0], es[0]['senses'][-1])]
		else: hit = [(e, s) for e, s in ss if old == text_of(s)] or [(e, s) for e, s in ss if old in text_of(s)]      # a whole one first
		if n and new != '-' and len({id(e) for e, _ in hit}) == 1:      # one meaning over several lines (wegen)
			rest = {id(x) for _, x in hit[1:]}
			hit[0][0]['senses'] = [x for x in hit[0][0]['senses'] if id(x) not in rest]
			hit = hit[:1]
		if len(hit) != 1: off(f'{len(hit)} meanings, not one' if hit or es else f'no entry {which}')
		e, s = hit[0]
		if new == '-': e['senses'] = [x for x in e['senses'] if x is not s]
		elif n:
			s.clear()
			s.update(sense_index=n[1], glosses=[new])
			# the dump puts the meanings it has no text for last; one without a number, a heading, stays before the next
			at, rank = (float('inf'), ''), {}
			for s in reversed(e['senses']):
				m = re.match(r'(\d+)(.*)', s.get('sense_index') or '')
				if m: at = int(m[1]), m[2]
				rank[id(s)] = at
			e['senses'].sort(key=lambda s: rank[id(s)])
		else: s['glosses'] = [text_of(s).replace(old, new)]


def text_of(s):
	"""a sense's text; a sub-sense (2a) carries its parent's gloss first: its own is the last"""
	gl = [g for g in s.get('glosses') or [] if g and g.strip()]
	return clean(gl[-1]) if gl and not JUNK.match(gl[-1].strip()) else ''


def meaning(s, last=False, head=''):
	"""a sense as the page shows it, or None when it is left out; last: the derogatory ones too; head: a
	heading's text to stand before it (own())"""
	tags = s.get('tags') or []
	raw = s.get('raw_tags') or []
	if DROP_TAGS & set(tags) or 'no-gloss' in tags: return None
	if any(DROP_RAW.search(r) for r in raw): return None
	text = text_of(s)
	if not text or HEADING.search(text): return None
	text = cut(head + text)
	# derogatory by its tags, or by its text alone ("abwertend für ...", "abwertende Bezeichnung
	# ..."): the dump has no tag for those; such a text needs no label in front
	said = bool(LAST_TEXT.match(text))
	low = said or bool(LAST_TAGS & set(tags)) or any(LAST_RAW.search(r) for r in raw)
	if low and not last: return None
	labels = ['abwertend'] if low and not said else []
	for t, de in LABELS:
		if t in tags and de not in labels: labels.append(de)
	if labels: text = ', '.join(labels) + ': ' + text
	n = (s.get('sense_index') or '').strip()
	return f'[{n}] {text}' if n else text


def own(e, last=False, first=False):
	"""an entry's meanings (form-of senses aside), in order; last: the derogatory ones too, first: only
	when it is the entry's first"""
	ss = [s for s in e.get('senses') or [] if not form_of(s)]
	top = next((s for s in ss if (s.get('sense_index') or '').strip() == '1'), None) or next((s for s in ss if text_of(s)), None)
	out, head = [], ''
	for s in ss:
		# a place or a usage alone in its line ("Namibia:", "transitiv:") stands over the next meanings: put
		# before the next one; which plural an entry's numbers mean ("Plural 1:", "Plural »Bänder«:") tells a reader nothing
		if HEADING.search(text_of(s)): head = '' if PLURAL.match(text_of(s)) else text_of(s) + ' '; continue
		m = meaning(s, last or first and s is top, head)
		if m: out.append(m); head = ''
	return out


# the page's other parts, taken for a meaning by the extraction
JUNK = re.compile(r'Ähnliche Wörter|Verzeichnis:|=== *|Alle weiteren Informationen zu diesem Begriff')
HEADING, PLURAL = re.compile(r':$'), re.compile(r'Plural [\d»]')


LABELLED = re.compile(r'(?:\[[^\]]*\] )?(?:L)(?:, (?:L))*: '.replace('L', '|'.join(['abwertend', *sorted({de for _, de in LABELS})])))


def explain(entries, lemmas):
	"""entries: the word's German entries; lemmas: base form -> its entries.
	-> (list or None, 'own' | 'base' | 'none')"""
	seen = {}      # base form -> the kinds of word it is a form of
	for e in entries:
		for s in e.get('senses') or []:
			if not form_of(s): continue
			for f in s.get('form_of') or []:
				if f.get('word'): seen.setdefault(f['word'], set()).add(e.get('pos'))
	def of(w):
		"""a base form's entries of the form's own kind (BEFIEL: the verb befallen, not the adjective), or all"""
		same = [le for le in lemmas.get(w, []) if le.get('pos') in seen[w] and own(le, last=True)]
		return same if same and 'unknown' not in seen[w] else lemmas.get(w, [])
	def rows(es, **how):
		return [[e['word'], e.get('pos_title') or '', ms[:MAX_SENSES]] for e in es for ms in [own(e, **how)] if ms]
	has = {e['word'] for e in entries if own(e, last=True)}
	base = [le for w in seen if w not in has for le in of(w)]
	if any(own(e) for e in entries): base = [le for le in base if le.get('pos') == 'noun' and own(le)]
	elif not any(own(le) for le in base):      # nothing but derogatory meanings
		mine = rows(entries, last=True)
		return (mine or rows(base, last=True))[:MAX_ENTRIES] or None, 'own' if mine else 'base' if rows(base, last=True) else 'none'
	mine, forms = rows(entries, first=True), rows(base, first=True)
	out = forms + mine if forms and all(LABELLED.match(m) for r in mine for m in r[2]) else mine + forms
	return out[:MAX_ENTRIES], 'own' if mine else 'base'


def fixes(path):
	"""gloss-fix.txt: {WORT: text, [Grundform, Wortart, text], None, '=' (its line of gloss-more.txt) or
	'^Grundform' or '~Grundform' (that entry first, or left out; several with a space between)}"""
	res = {}
	if not os.path.exists(path): return res
	with open(path, encoding='utf-8') as f:
		for n, line in enumerate(f, 1):
			line = line.rstrip('\n')
			if not line.strip() or line.startswith('#'): continue
			if '\t' not in line: sys.exit(f'{path}:{n}: WORT<TAB>text or WORT<TAB>-')
			w, text = line.split('\t', 1)
			f = [x.strip() for x in text.split('\t')]
			if len(f) not in (1, 3): sys.exit(f'{path}:{n}: WORT<TAB>Grundform<TAB>Wortart<TAB>text')
			res[key(w.strip())] = f if len(f) == 3 else None if f[0] == '-' else f[0]
	return res


def more_file(path):
	"""gloss-more.txt: {WORT: ('text', entry) | ('Wiktionary', lemma, Wortart or '') | ('Wikipedia', title) | ('word', WORT2)}"""
	res = {}
	if not os.path.exists(path): return res
	with open(path, encoding='utf-8') as f:
		for n, line in enumerate(f, 1):
			line = line.rstrip('\n')
			if not line.strip() or line.startswith('#'): continue
			w, *x = line.split('\t')
			def off(why): sys.exit(f'{path}:{n}: {w}: {why}')
			if w != key(w) or w in res: off('not in capitals, or twice')
			if len(x) == 1 and x[0].startswith('='):
				k, _, t = x[0][1:].partition(':')
				if not t: res[w] = ('word', k)
				elif k == 'Wiktionary': res[w] = (k, *(t.split('/') + [''])[:2])
				elif k == WP: res[w] = (k, t)
				else: off('=Wiktionary:, =Wikipedia: or =WORT')
			elif len(x) == 4 and x[0] and x[2]:
				lemma, pos, text, src = x
				k, _, ref = src.partition(':')
				if len(text) > MAX_CHARS: off(f'{len(text)} characters, over {MAX_CHARS}')
				if k in PAGES and ref: res[w] = ('text', [lemma, pos, [text], k, ref])
				elif src == '-' or LINK.fullmatch(src): res[w] = ('text', [lemma, pos, [text], OURS, '' if src == '-' else src])
				else: off(f'source {src}')
			else: off('Grundform, Wortart, text and source, or one look-up')
	for w, r in res.items():
		if r[0] == 'word' and res.get(r[1], ('word',))[0] == 'word': sys.exit(f'{path}: {w}={r[1]}: no line with an explanation')
	return res


def more(words, rows, data):
	"""{WORT: explanation} for the words gloss-more.txt has a line for; a line that finds nothing stops the run"""
	ix = z = None
	res = {}
	for w in sorted(set(words) & set(rows)):
		r = rows[w]
		if r[0] == 'word': r = rows[r[1]]
		if r[0] == 'text': res[w] = [r[1]]; continue
		if r[0] == 'Wiktionary':
			ix = ix or Index(os.path.join(data, DUMP))
			res[w] = [e for e in explain(ix.entries(key(r[1]), r[1]), {})[0] or [] if r[2] in ('', e[1])]
		else:
			z = z or zim(data)
			t = lead(z, r[1].replace(' ', '_'))
			res[w] = [[t[0], 'Substantiv', [cut(t[1], WP_MAX_CHARS)], WP]] if t and not t[2] and len(t[1]) > 20 else []
		if not res[w]: sys.exit(f'gloss-more.txt: {w}: nothing found under {" ".join(r)}')
	return res


def batch_words(b):
	"""every target and bonus word of a batch's days and their Kopfnüsse"""
	ws = set()
	for d in b['days']:
		ws |= set(d['targets']) | set(d['bonus'])
		if d.get('kn'): ws |= set(d['kn']['targets']) | set(d['kn']['bonus'])
	return ws


def known():
	"""known.txt: the hidden words picked by hand"""
	with open(os.path.join(HERE, 'known.txt'), encoding='utf-8') as f:
		return {w for l in f for w in l.split('#')[0].split()}


def rare_words(b):
	return {d['kn']['rare'] for d in b['days'] if d.get('kn')}


def build(words, data):
	"""{WORT: explanation or None} for the words, from the dump (by its index: the words, then the
	base forms their form-of meanings name)"""
	path = os.path.join(data, DUMP)
	if not os.path.exists(path): sys.exit(f'gloss.py: {path} missing (kaikki.org dewiktionary, see {DUMP} in gloss.py)')
	ix = Index(path)
	hits = {k: ix.entries(k) for k in words}
	need = set()
	for es in hits.values():
		for e in es:
			for s in e.get('senses') or []:
				if form_of(s): need |= {f.get('word') for f in s.get('form_of') or [] if f.get('word')}
	lemmas = {w: ix.entries(key(w), w) for w in need}
	both = {k: explain(hits[k], lemmas) for k in words}
	return {k: v[0] for k, v in both.items()}, {k: v[1] for k, v in both.items()}


class Paras(html.parser.HTMLParser):
	"""an article's paragraphs as text, with whether each holds a bold word (the lead's headword);
	footnotes, styles, the audio button and other non-text parts left out"""
	def __init__(self):
		super().__init__(convert_charrefs=True)
		self.stack, self.skip, self.cur, self.paras = [], 0, None, []

	def handle_starttag(self, tag, attrs):
		if tag in VOID: return
		a = dict(attrs)
		skip = tag in SKIP_TAGS or bool(SKIP_CLASS.search(a.get('class') or ''))
		self.stack.append((tag, skip))
		if skip: self.skip += 1
		if tag == 'p' and self.cur is None and not self.skip: self.cur = {'text': [], 'bold': False, 'depth': len(self.stack)}
		if tag == 'b' and self.cur is not None and not self.skip: self.cur['bold'] = True

	def handle_endtag(self, tag):
		if tag in VOID or not any(t == tag for t, _ in self.stack): return
		while self.stack:
			t, skip = self.stack.pop()
			if skip: self.skip -= 1
			if self.cur is not None and len(self.stack) < self.cur['depth']:
				self.paras.append((' '.join(''.join(self.cur['text']).split()), self.cur['bold']))
				self.cur = None
			if t == tag: break

	def handle_data(self, data):
		if self.cur is not None and not self.skip: self.cur['text'].append(data)


def unbracket(s):
	"""round and square brackets out (pronunciation, dates, asides), inner ones first; the slash
	between two pronunciations ([a]/[b]) with them"""
	s = re.sub(r'\]\s*/\s*\[', '] [', s)
	while True:
		t = re.sub(r'\s*[(\[][^()\[\]]*[)\]]', '', s)
		if t == s: return ' '.join(s.split()).replace(' ,', ',').replace(' ;', ';')
		s = t


def first_sentence(t):
	for m in re.finditer(r'[.!?](?=\s+[A-ZÄÖÜ„]|$)', t):
		if m.group() == '.' and ABBR.search(t[:m.end()]): continue
		return t[:m.end()]
	return t


def lead(z, title):
	"""(article title, lead sentence, disambiguation page?) for a title, or None"""
	if not z.has_entry_by_path(title): return None
	e = z.get_entry_by_path(title)
	while e.is_redirect: e = e.get_redirect_entry()
	h = bytes(e.get_item().content).decode('utf-8', 'replace')
	p = Paras(); p.feed(h); p.close()
	paras = [(t, b) for t, b in p.paras if len(t) > 20]
	# the lead opens with the headword in bold; infobox cells are paragraphs too
	first = next((t for t, b in paras if b), paras[0][0] if paras else '')
	disamb = 'Begriffsklärung' in h[:5000] or bool(re.search(r'(steht|bezeichnet|ist|steht für|bedeutet) für:$|:$', first))
	return e.title, first_sentence(unbracket(first)), disamb


def zim(data):
	"""the ZIM archive, by libzim (pip install libzim; or a folder pylib/ beside --data)"""
	try:
		from libzim.reader import Archive
	except ImportError:
		sys.path.insert(0, os.path.join(data, '..', 'pylib'))
		try:
			from libzim.reader import Archive
		except ImportError: sys.exit('gloss.py: libzim missing (pip install libzim)')
	path = os.path.join(data, ZIM)
	if not os.path.exists(path): sys.exit(f'gloss.py: {path} missing (Kiwix, see ZIM in gloss.py)')
	return Archive(path)


def titles(w):
	"""the article titles a board word may stand for: Zitteraal; an SS may be ß"""
	t = w[0] + w[1:].lower()
	res = [t]
	for m in re.finditer('ss', t):
		res.append(t[:m.start()] + 'ß' + t[m.end():])
	return res


def wiki(words, data):
	"""{WORT: [[Titel, 'Substantiv', [Satz], 'Wikipedia']] or None}: German Wikipedia's lead sentence
	for each word (only nouns are asked); None when there is no article or a disambiguation page"""
	z = zim(data)
	res = {}
	for w in sorted(words):
		res[w] = None
		for t in titles(w):
			r = lead(z, t)
			if not r: continue
			title, s, disamb = r
			if not disamb and len(s) > 20: res[w] = [[title, 'Substantiv', [cut(s, WP_MAX_CHARS)], WP]]
			break
	return res


def apply_fixes(res, fx, data):
	ix = None
	for w, text in fx.items():
		if w not in res or text == '=': continue
		if text is None: res[w] = None
		elif isinstance(text, str) and text[:1] in ('^', '~'):
			for one in reversed(text.split(' ')):      # '^weiß ^wissen': weiß first, then wissen
				lemma, _, pos = one[1:].partition('/')
				nth = int(pos) if pos.isdigit() else 0
				it = lambda r: r[0] == lemma and (nth or pos in ('', r[1])) and not r[3:]
				top = [r for r in res[w] or [] if it(r)][nth and nth - 1:nth or None]
				if one[0] == '~':
					if not top or len(top) == len(res[w]): sys.exit(f'gloss-fix.txt: {w}: {one[1:]} is not one of its entries')
					res[w] = [r for r in res[w] if r not in top]; continue
				if not top and not nth:
					ix = ix or Index(os.path.join(data, DUMP))
					top = [r for r in explain(ix.entries(key(lemma), lemma), {})[0] or [] if it(r)]
				if not top: sys.exit(f'gloss-fix.txt: {w}: nothing found under {one[1:]}')
				res[w] = (top + [r for r in res[w] or [] if r not in top])[:MAX_ENTRIES]
		elif isinstance(text, list): res[w] = [[text[0], text[1], [text[2]]]]
		else:
			first = res[w][0] if res[w] else [w.capitalize(), '', []]
			res[w] = [[first[0], first[1], [text]]]


def write(path, obj):
	with open(path + '.part', 'w', encoding='utf-8') as f:
		json.dump(obj, f, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
	os.replace(path + '.part', path)


def batch_gloss(batches, data):
	"""({WORT: explanation or None}, {WORT: kind}) for every word of the batches, as their gloss files
	have them (also gen/preview.py's)"""
	words = set().union(*(batch_words(b) for b in batches))
	res, kind = build(words, data)
	# a Kopfnuss's rare word or a word of known.txt that Wiktionary lacks: German Wikipedia's lead
	rare = set().union(*(rare_words(b) for b in batches))
	for w, e in wiki({w for w in rare | (known() & words) if not res[w]}, data).items():
		if e: res[w], kind[w] = e, 'wikipedia'
	fx, rows = fixes(os.path.join(HERE, 'gloss-fix.txt')), more_file(os.path.join(HERE, 'gloss-more.txt'))
	if bad := [w for w, t in fx.items() if t == '=' and w not in rows]: sys.exit(f'gloss-fix.txt: no line in gloss-more.txt for {bad}')
	for w, e in more({w for w in words if not res[w] or fx.get(w) == '='}, rows, data).items(): res[w], kind[w] = e, 'more'
	apply_fixes(res, fx, data)
	return res, kind


def run(out, data, names=None, stats=False):
	"""gloss files for the batches named (file names in out) or every batch of index.json;
	sets each index entry's "gloss" field"""
	ipath = os.path.join(out, 'index.json')
	idx = json.load(open(ipath, encoding='utf-8'))
	todo = [i for i in idx['batches'] if not names or i['file'] in names]
	if names and len(todo) != len(set(names)): sys.exit(f'gloss.py: not all of {sorted(names)} in index.json')
	batches = {i['file']: json.load(open(os.path.join(out, i['file']), encoding='utf-8')) for i in todo}
	res, kind = batch_gloss(batches.values(), data)
	for i in todo:
		b = batches[i['file']]
		gname = f"gloss-{b['start']}.json"
		ws = batch_words(b)
		write(os.path.join(out, gname), {'v': 1, 'kind': 'wortnest-gloss', 'batch': i['file'], 'source': SOURCE,
			'license': LICENSE, 'wikipedia': WP_SOURCE, 'words': {w: res[w] for w in sorted(ws)}})
		i['gloss'] = gname
		T = {w for d in b['days'] for w in d['targets']}
		K = {w for d in b['days'] if d.get('kn') for w in d['kn']['targets']}
		R = rare_words(b)
		B = ws - T - K
		print(f"wrote {gname}: targets {sum(1 for w in T if res[w])} of {len(T)}, Kopfnuss targets "
			f"{sum(1 for w in K if res[w])} of {len(K)}, rare words {sum(1 for w in R if res[w])} of {len(R)} "
			f"({sum(1 for w in R if kind[w] == 'wikipedia')} from Wikipedia), bonus {sum(1 for w in B if res[w])} of {len(B)}", flush=True)
		if stats: report(b, res, kind)
	write_index(out, idx)


def sha256s(out, idx):
	"""each index entry's "sha256": {file: sum} of its batch and gloss file, from the bytes in out"""
	for i in idx['batches']:
		i['sha256'] = {f: hashlib.sha256(open(os.path.join(out, f), 'rb').read()).hexdigest()
			for f in (i.get('file'), i.get('gloss')) if f and os.path.exists(os.path.join(out, f))}


def write_index(out, idx=None):
	"""index.json in out (as read there when idx is None), the sums set anew"""
	ipath = os.path.join(out, 'index.json')
	if idx is None: idx = json.load(open(ipath, encoding='utf-8'))
	sha256s(out, idx)
	with open(ipath + '.part', 'w', encoding='utf-8') as f:
		json.dump(idx, f, ensure_ascii=False, indent='\t')
		f.write('\n')
	os.replace(ipath + '.part', ipath)


def report(b, res, kind):
	T = {w for d in b['days'] for w in d['targets']}
	B = batch_words(b) - T
	for name, ws in (('targets', T), ('bonus', B)):
		c = {k: sum(1 for w in ws if kind[w] == k and res[w]) for k in ('own', 'base')}
		print(f"  {name}: {len(ws)} distinct, {c['own']} own entry, {c['base']} via base form, {len(ws) - c['own'] - c['base']} none")
	slots = [w for d in b['days'] for w in d['targets']]
	print(f"  target slots {sum(1 for w in slots if res[w])} of {len(slots)}; days with every target "
		f"{sum(1 for d in b['days'] if all(res[w] for w in d['targets']))} of {len(b['days'])}")


def main():
	ap = argparse.ArgumentParser(description='wortnest word explanations from the German Wiktionary')
	ap.add_argument('files', nargs='*', help='batch files (default: every batch in index.json)')
	ap.add_argument('--out', default=os.path.join(HERE, '..', 'puzzles'))
	ap.add_argument('--data', default=os.environ.get('WORTNEST_DATA', os.path.join(HERE, '..', '..', 'wortnest-private', 'gen')))
	ap.add_argument('--stats', action='store_true', help='coverage per batch')
	ap.add_argument('--sha256', action='store_true', help='only set the sums in index.json')
	a = ap.parse_args()
	if a.sha256: write_index(a.out); return
	run(a.out, a.data, [os.path.basename(f) for f in a.files] or None, a.stats)


if __name__ == '__main__':
	main()
