# Bonus words beyond the frequency list: every Hunspell form (no free compound, no name) the board traces.
# The forms are listed once from the dictionary's stems and endings (DATA/hunforms.tsv: FORM STEM, made
# anew when the dictionary or this file changes); asking Hunspell about every path along the lines took
# most of a run. known() is the question itself: gen/test_gen.py checks the list against it.
import hashlib, itertools, os, re

D = None
L = None
gen = None
_path = None
_forms = None        # FORM -> {STEM}
_pre = None          # every beginning of a form


def init(dicpath, genmodule):
	"""load the igerman98 dictionary (package/index of dictionary-de) for the generator module"""
	global D, L, gen, _path, _forms, _pre
	from spylls.hunspell import Dictionary
	D = Dictionary.from_files(dicpath)
	L = D.lookuper
	gen = genmodule
	_path, _forms, _pre = dicpath, None, None


def _usable(stem, flags):
	"""a stem whose forms may be bonus words: no name (Rudi/S), no mere part of compounds"""
	return not (stem[:1].isupper() and set(flags) <= {'S'}) and not set(flags) <= set('hij')


def known(w):
	"""w in capitals (SS for ß); the stems Hunspell knows it by, in capitals, names left out"""
	from spylls.hunspell.algo.capitalization import Type as CT
	low = w.lower()
	variants = {low}
	n = low.count('ss')
	if n:
		parts = low.split('ss')
		for combo in itertools.product(('ss', 'ß'), repeat=n):
			variants.add(''.join(p + (combo[i] if i < n else '') for i, p in enumerate(parts)))
	out = set()
	for v in variants:
		for form, ct in ((v, CT.NO), (v.capitalize(), CT.INIT)):
			for f in L.affix_forms(form, captype=ct):
				e = f.in_dictionary
				if e is not None and _usable(e.stem, e.flags): out.add(gen.up(e.stem))
	return out


def _affixed(stem, flags):
	"""stem with each of its endings and beginnings, and both"""
	aff = D.aff
	yield stem, set(flags)
	sfx = [a for f in flags for a in aff.SFX.get(f, ())]
	pfx = [a for f in flags for a in aff.PFX.get(f, ())]
	ends = []
	def add(s, a):
		if a.strip and not s.endswith(a.strip): return None
		if not a.cond_regexp.search(s): return None
		return (s[:len(s) - len(a.strip)] if a.strip else s) + a.add
	for a in sfx:
		x = add(stem, a)
		if x is None: continue
		ends.append((x, a)); yield x, set(flags) | set(a.flags)
		for f in a.flags:
			for b in aff.SFX.get(f, ()):
				y = add(x, b)
				if y is not None: yield y, set(flags) | set(a.flags) | set(b.flags)
	for p in pfx:
		for x, a in [(stem, None)] + ends:
			if a is not None and not (p.crossproduct and a.crossproduct): continue
			if p.strip and not x.startswith(p.strip) or not p.cond_regexp.search(x): continue
			yield p.add + x[len(p.strip):], set(flags) | set(p.flags) | (set(a.flags) if a else set())


def forms():
	"""{FORM: {STEM}} of 4 to 12 letters, from the file or made anew"""
	global _forms, _pre
	if _forms is not None: return _forms
	h = hashlib.sha1()
	for f in (_path + '.dic', _path + '.aff', __file__):
		with open(f, 'rb') as s: h.update(s.read())
	head = f'# {h.hexdigest()}\n'
	cache = os.path.join(gen.DATA, 'hunforms.tsv')
	if not os.path.exists(cache) or open(cache, encoding='utf-8').readline() != head:
		word = re.compile('[A-ZÄÖÜ]{4,12}')
		skip = {f for f in (D.aff.NEEDAFFIX, D.aff.ONLYINCOMPOUND, D.aff.FORBIDDENWORD) if f}
		rows = set()
		for e in D.dic.words:
			if not _usable(e.stem, e.flags) or D.aff.FORBIDDENWORD in e.flags: continue
			for x, fl in _affixed(e.stem, e.flags):
				if fl & skip and not (x != e.stem and not (fl - set(e.flags)) & skip and D.aff.ONLYINCOMPOUND not in fl): continue
				W = gen.up(x)
				if word.fullmatch(W): rows.add((W, gen.up(e.stem)))
		# a few endings combine in ways Hunspell refuses: it is asked once about every form (a minute)
		import multiprocessing
		ws = sorted({a for a, _ in rows})
		with multiprocessing.get_context('fork').Pool(os.cpu_count()) as pool:
			stems = dict(zip(ws, pool.map(known, ws, chunksize=500)))
		rows = {(a, b) for a in ws for b in stems[a]}
		part = f'{cache}.{os.getpid()}'
		with open(part, 'w', encoding='utf-8') as f:
			f.write(head); f.writelines(f'{a}\t{b}\n' for a, b in sorted(rows))
		os.replace(part, cache)
	_forms = {}
	with open(cache, encoding='utf-8') as f:
		next(f)
		for l in f:
			a, b = l.rstrip('\n').split('\t')
			_forms.setdefault(a, set()).add(b)
	_pre = {w[:i] for w in _forms for i in range(1, len(w) + 1)}
	return _forms


def extra(letters, edges, have):
	"""words of 4-12 letters along the lines that Hunspell knows and `have` lacks: {word: [paths]}"""
	F = forms()
	adj = {i: [] for i in range(16)}
	for a, b in edges: adj[a].append(b); adj[b].append(a)
	out = {}
	def dfs(path, s):
		if s not in _pre: return
		if s in F and s not in have and s not in gen.NAMES and s not in gen.NOWORDS and not gen.bad(s) and F[s] - gen.NAMES:
			out.setdefault(s, []).append(list(path))
		for j in adj[path[-1]]:
			if j not in path:
				path.append(j); dfs(path, s + letters[j]); path.pop()
	for i in range(16): dfs([i], letters[i])
	return out
