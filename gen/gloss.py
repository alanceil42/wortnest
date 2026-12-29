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
# - a word's own German entries first (senses that are no "form-of" line); the base forms its
#   form-of senses point to (HÄUSER -> Haus) only when it has no own entry with a meaning
# - left out: names (pos "name"), meanings tagged vulgar or impolite (vulgär, derb; or marked so in
#   their raw labels), meanings without text; derogatory meanings (tagged abwertend, or a text
#   that starts so) only when the word has no other, then labelled "abwertend" unless the text
#   says it (MIES, NERD, GETUE have only such meanings)
# - at most MAX_ENTRIES entries, MAX_SENSES meanings each, MAX_CHARS characters a meaning (cut
#   at a word, "…"); a meaning keeps its Wiktionary number ("[2a] ...") and the common usage
#   labels in front ("umgangssprachlich: ..."), the other tags are dropped
# - gen/gloss-fix.txt: WORT<TAB>text replaces the word's meanings by the text (under its first
#   entry's Grundform), WORT<TAB>- removes the word's explanation (null), WORT<TAB>= takes the word's
#   line of gloss-more.txt although Wiktionary explains it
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
DROP_RAW = re.compile(r'vulgär|beleidigend|derb|Schimpfwort|obszön|Vulgärsprache', re.I)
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
	def __init__(self, path):
		self.path = path + '.index'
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


def german(line):
	e = json.loads(line)
	return e if e.get('lang_code') == 'de' and e.get('pos') not in NAMES else None


def form_of(s):
	return 'form-of' in (s.get('tags') or []) or bool(s.get('form_of'))


def clean(s):
	"""wiktextract's superscripts: '^([1])' after a word points at that word's meaning (dropped),
	'unter ^([1])' at one of this word's (kept as [1]); other marks (^☆) dropped"""
	s = re.sub(r'(^|\s)\^\((\[[^\]]+\])\)', r'\1\2', s)
	s = re.sub(r'\^\([^)]*\)', '', s)
	s = re.sub(r'\^\S', '', s)
	return ' '.join(s.split()).rstrip(' ;,')


def cut(s, n=MAX_CHARS):
	if len(s) <= n: return s
	s = s[:n - 1]
	if ' ' in s: s = s.rsplit(' ', 1)[0]
	return s.rstrip(' ,;:(') + '…'


def meaning(s, last=False):
	"""a sense as the page shows it, or None when it is left out; last: the derogatory ones too"""
	tags = s.get('tags') or []
	raw = s.get('raw_tags') or []
	if DROP_TAGS & set(tags) or 'no-gloss' in tags: return None
	if any(DROP_RAW.search(r) for r in raw): return None
	gl = [g for g in s.get('glosses') or [] if g and g.strip()]
	if not gl: return None
	# a sub-sense (2a) carries its parent's gloss first: its own is the last
	text = cut(clean(gl[-1]))
	if not text: return None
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


def own(e, last=False):
	"""an entry's meanings (form-of senses aside), in order"""
	return [m for m in (meaning(s, last) for s in e.get('senses') or [] if not form_of(s)) if m]


def explain(entries, lemmas):
	"""entries: the word's German entries; lemmas: base form -> its entries.
	-> (list or None, 'own' | 'base' | 'none'). Derogatory meanings only when nothing else is there."""
	seen = []
	for e in entries:
		for s in e.get('senses') or []:
			if not form_of(s): continue
			for f in s.get('form_of') or []:
				w = f.get('word')
				if w and w not in seen: seen.append(w)
	for last in (False, True):
		out = [[e['word'], e.get('pos_title') or '', ms[:MAX_SENSES]] for e in entries for ms in [own(e, last)] if ms]
		if out: return out[:MAX_ENTRIES], 'own'
		out = [[le['word'], le.get('pos_title') or '', ms[:MAX_SENSES]] for w in seen for le in lemmas.get(w, []) for ms in [own(le, last)] if ms]
		if out: return out[:MAX_ENTRIES], 'base'
	return None, 'none'


def fixes(path):
	"""gloss-fix.txt: {WORT: text, [Grundform, Wortart, text], None or '=' (its line of gloss-more.txt)}"""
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
			es = [e for l in ix.lines(key(r[1]), r[1]) for e in [german(l)] if e]
			res[w] = [e for e in explain(es, {})[0] or [] if r[2] in ('', e[1])]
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
	hits = {}
	for k in words:
		for line in ix.lines(k):
			e = german(line)
			if e: hits.setdefault(k, []).append(e)
	need = set()
	for es in hits.values():
		for e in es:
			for s in e.get('senses') or []:
				if form_of(s): need |= {f.get('word') for f in s.get('form_of') or [] if f.get('word')}
	lemmas = {}
	for w in need:
		for line in ix.lines(key(w), w):
			e = german(line)
			if e: lemmas.setdefault(w, []).append(e)
	both = {k: explain(hits.get(k, []), lemmas) for k in words}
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


def apply_fixes(res, fx):
	for w, text in fx.items():
		if w not in res or text == '=': continue
		if text is None: res[w] = None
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
	apply_fixes(res, fx)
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
