#!/usr/bin/env python3
# check.py — the batches in puzzles/ against the lexicon and today's word lists:
# - every target allowed by today's rules (an easy board's
#   headline: its two parts are), every board with 2-3 words of one theme group as targets,
#   no word of disallow.txt anywhere, no bonusonly.txt word as a target (a special day's list wins on its day), consecutive days
# - all batches together: no headline twice, no pair of theme words twice, and index.json
#   lists every batch file, without overlapping days, each with its gloss file (gen/gloss.py)
#   holding every target and bonus word, at most GLOSS_KIB gzip, and the sha256 of both
# - from gen.CAP_FROM on, no board's expected time (the page's formula) over gen.HARD_CAP
# - every day's Kopfnuss ("kn", gen.py --kopfnuss): hard, one rare word with a meaning, all its
#   words in the gloss file; a rare word back sooner than gen.KN_GAP days is reported
# - from gen/rules-from.txt's date on: every word of a day and its Kopfnuss has an explanation in the gloss file
# - from gen/rules-from.txt's date on: at most gen.DAY_LINES lines a day and gen.DAY_BUSY at one letter, no
#   notondays.txt word as a day's target, every Kopfnuss hard by its words (gen.kn_words_off), every
#   board's paths in gen.order_paths()'s order (the page shows a target's first path only)
# - from gen.KN_PATHS_FROM on, a Kopfnuss has fewer than gen.KN_PATHS 4-letter paths (gen.paths4)
# - from gen.KN_OPENERS_FROM on, at least gen.KN_OPENERS of a Kopfnuss's targets free a line when found first (gen.openers)
# - from gen.KN_APART_FROM on, no Kopfnuss target (its rare word aside) is a target of its day's board
# - days before gen/rules-from.txt's date were made under older rules and stay as played: their
#   dates, headlines and theme pairs are checked, their words only reported (their Kopfnüsse's
#   targets not at all: their id, size and hardness are checked)
# - --bonus: every bonus list from the rules date on is what today's lists give (after a list
#   change, gen.py --rebonus brings them in step); the boards in --jobs processes (default: every
#   CPU; about 5 minutes on one)
# - --puzzles DIR: the batches, index.json and gloss files there instead of puzzles/ (the tests' copies)
#	python3 gen/check.py [puzzles/batch-*.json ...] [--puzzles DIR] [--data ../wortnest-private/gen] [--bonus [--jobs N]]
import argparse, datetime, glob, gzip, hashlib, itertools, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen

ap = argparse.ArgumentParser()
ap.add_argument('files', nargs='*')
ap.add_argument('--data', default=os.environ.get('WORTNEST_DATA', os.path.join(HERE, '..', '..', 'wortnest-private', 'gen')))
ap.add_argument('--puzzles', default=os.path.join(HERE, '..', 'puzzles'), help='the folder of the batches (default puzzles/)')
ap.add_argument('--bonus', action='store_true', help="also the bonus lists against today's lists (slow)")
ap.add_argument('--jobs', type=int, default=os.cpu_count() or 1, help='with --bonus: this many processes')
a = ap.parse_args()
gen.load(a.data)
PUZ = a.puzzles
GLOSS_KIB = 512      # a gloss file's limit, gzip: it loads after the board, once per release (the
                     # service worker caches it with the page)
files = a.files or sorted(glob.glob(os.path.join(PUZ, 'batch-*.json')))
bad = 0; notes = 0
FROM = gen.rules_from()   # the first day the word rules hold for


def fail(msg):
	global bad
	print(msg); bad += 1


def in_order(p):
	"""a board's paths as gen.order_paths() leaves them"""
	paths = {w: x['paths'] for w, x in p['targets'].items()}
	return gen.order_paths(paths) == paths


for w in sorted(gen.DAYOUT - gen.TARGET | gen.DAYOUT & gen.THEME): fail(f'notondays.txt: {w} is no target anyway, or a theme word')

# allow.txt: found when traced, a bonus word, never a target; a board of their own shows it,
# since a batch may never trace them
letters = list('BETINGVORSTAGXXX')
found = gen.trace(letters, {(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (6, 7), (7, 8), (8, 9), (9, 10),
	(10, 11), (11, 12)})
for w in ('BETING', 'VORSTAG'):
	if w not in found or w in gen.TARGET:
		fail(f'allow list: {w} is not a bonus word')

groups = {name: set(words) for name, window, words in gen.themes_file(os.path.join(HERE, 'themes.txt'))}
heads, pairs, spairs = {}, {}, {}
for fn in files:
	b = json.load(open(fn, encoding='utf-8'))
	start = datetime.date.fromisoformat(b['start'])
	for k, d in enumerate(b['days']):
		day = d['date']
		if day != str(start + datetime.timedelta(days=k)):
			fail(f'{day}: day {k} of the batch should be {start + datetime.timedelta(days=k)}')
		ruled = day >= FROM
		# a special day (specials.txt): its own rules, and its words targets that day (gen.day_words)
		sp = gen.special_of(day)
		if d.get('special') and (not sp or d['special'].get('name') != sp['name']):
			fail(f"{day}: special {d['special']} is not specials.txt's day ({sp and sp['name']})"); sp = None
		elif sp and not d.get('special'): fail(f"{day}: {sp['name']} without its special board (gen.py --redo)"); sp = None
		sT, slines, stime = gen.special_rules(day)
		with gen.day_words(sp['words'] if sp else ()):
			if day >= gen.CAP_FROM:
				t = gen.draft3({tuple(e) for e in d['edges']}, {w: x['paths'] for w, x in d['targets'].items()})
				if t > gen.HARD_CAP: fail(f'{day}: expected {t:.0f} s, over the cap of {gen.HARD_CAP} s (gen.py --redo)')
				if sp and not stime[0] <= t <= stime[1]: fail(f"{day}: expected {t:.0f} s, not a special day's {stime[0]}-{stime[1]} s (gen.py --redo)")
			if ruled:
				e = {tuple(x) for x in d['edges']}
				if len(e) > (slines if sp else gen.DAY_LINES) or gen.busiest(e) > gen.DAY_BUSY: fail(f'{day}: {len(e)} lines, {gen.busiest(e)} at one letter (gen.py --redo)')
				if not in_order(d): fail(f'{day}: paths not in the order that shows the fewest lines (gen.py --repath)')
			h = d['headline']
			if h in heads: fail(f'{day}: headline {h} again (first {heads[h]})')
			heads[h] = day
			th = d.get('theme')
			if th and sp:      # a special day's pairs: not twice among special days SPECIAL_PAIRS days apart
				for p in itertools.combinations(sorted(th['words']), 2):
					near = [x for x in spairs.get(p, ()) if (datetime.date.fromisoformat(day) - datetime.date.fromisoformat(x)).days <= gen.SPECIAL_PAIRS]
					if near: fail(f'{day}: theme pair {p[0]}+{p[1]} again (first {near[0]}, a special day within {gen.SPECIAL_PAIRS} days)')
					spairs.setdefault(p, []).append(day)
			elif th:
				for p in itertools.combinations(sorted(th['words']), 2):
					if p in pairs: fail(f'{day}: theme pair {p[0]}+{p[1]} again (first {pairs[p]})')
					pairs[p] = day
			elif ruled:
				fail(f'{day}: no theme')
			for w in list(d['targets']) + list(d['bonus']):
				if ruled and gen.bad(w): fail(f'{day}: {w} matches disallow.txt or disallow-exact.txt')
			for w in ('BRICHT', 'TRAF', 'GALT', 'EICH', 'ALTMARK', 'JAHRE', 'DINGE', 'GESETZE', 'GESETZES'):
				if w in d['targets'] and ruled: fail(f'{day}: {w} is a target')
			if not ruled:
				for w in d['targets']:
					if w in gen.STOP or (w in gen.LEX and w not in gen.TARGET and w != h):
						notes += 1
				continue
			if th and sp:
				ws = th['words']
				own = [w for w in ws if w in sp['own']]
				counted = gen.special_distinct([w for w in d['targets'] if w in sp['words']])
				if th['group'] != sp['name']: fail(f"{day}: theme group {th['group']}, not the special day's {sp['name']}")
				elif sorted(ws) != counted: fail(f'{day}: theme {ws}: the day words on the board that count are {counted}')
				elif not sT[0] <= len(ws) <= sT[1] or len(own) < gen.SPECIAL_OWN:
					fail(f'{day}: {len(ws)} day words, {len(own)} own: not {sT[0]}-{sT[1]} with {gen.SPECIAL_OWN} own (gen.py --redo)')
				if h not in sp['own'] or h != max(d['targets'], key=lambda w: (len(w), w)):
					fail(f"{day}: headline {h}: not the longest target, or no own word of {sp['name']}")
			elif th:
				ws = th['words']
				if th['group'] not in groups: fail(f'{day}: theme group {th["group"]} not in themes.txt')
				elif not 2 <= len(ws) <= 3 or not set(ws) <= groups[th['group']] or not set(ws) <= set(d['targets']):
					fail(f'{day}: theme {th["group"]} {ws}: not 2-3 of its words as targets')
				elif sorted(w for w in d['targets'] if w in groups[th['group']]) != sorted(ws):
					fail(f'{day}: theme {th["group"]}: recorded {ws}, the board has more of its words')
			for w in d['targets']:
				if d.get('easy') and w == h:
					if w in gen.STOP or w in gen.NAMES: fail(f'{day}: headline {w} is on bonusonly.txt or names.txt')
					parts = gen.split_compound(w)
					if not parts or parts[0] not in d['targets'] or parts[2] not in d['targets']:
						fail(f'{day}: headline {w} without its parts')
					continue
				if w in gen.STOP and not (sp and w in sp['words']): fail(f'{day}: {w} is on bonusonly.txt')   # a special day's list wins on its day
				elif w in gen.DAYOUT: fail(f'{day}: {w} is on notondays.txt')
				elif w not in gen.LEX: fail(f'{day}: {w} not in the lexicon')
				elif w not in gen.TARGET: fail(f"{day}: {w} is no target now ({gen.why_not_target(w) or 'not a base form'})")
	old = sum(1 for d in b['days'] if d['date'] < FROM)
	print(f"{os.path.basename(fn)}: {len(b['days'])} days checked" + (f' ({old} as played: words reported only)' if old else ''))

# --bonus: the stored bonus lists against today's lists, the boards in a.jobs processes (forked:
# each has the lists loaded already); the results in the boards' order, so the output is the same
def bonus_off(x):
	"""a board's bonus list against today's lists: (words missing, words too many)"""
	want = set(gen.bonus_words(x['letters'], {tuple(e) for e in x['edges']}, x['targets']))
	return sorted(want - set(x['bonus'])), sorted(set(x['bonus']) - want)


if a.bonus:
	import hunbonus
	hunbonus.init(os.path.join(a.data, 'package', 'index'), gen)
	for fn in files:
		b = json.load(open(fn, encoding='utf-8'))
		# a day's board and Kopfnuss from the rules date on: gen.py --rebonus leaves the days before as played
		todo = [(tag, x) for d in b['days'] for x, tag in ((d, d['date']), (d.get('kn'), d['date'] + ' Kopfnuss'))
			if x and d['date'] >= FROM]
		boards = [x for _, x in todo]
		if a.jobs <= 1 or len(todo) < 2:
			res = list(map(bonus_off, boards))
		else:
			import multiprocessing
			with multiprocessing.get_context('fork').Pool(min(a.jobs, len(todo))) as pool:
				res = pool.map(bonus_off, boards, chunksize=4)
		off = 0
		for (tag, _), (more, less) in zip(todo, res):
			if more or less:
				off += 1
				if off <= 5: fail(f"{tag}: bonus list off: +{more} -{less}")
		if off > 5: fail(f'{os.path.basename(fn)}: {off - 5} more days with a bonus list off; gen.py --rebonus')
		print(f'{os.path.basename(fn)}: {len(todo)} bonus lists checked')

# index.json: every batch file, by start, no overlap
idx = json.load(open(os.path.join(PUZ, 'index.json'), encoding='utf-8'))['batches']
names = sorted(os.path.basename(f) for f in glob.glob(os.path.join(PUZ, 'batch-*.json')))
if sorted(i['file'] for i in idx) != names: fail(f'index.json lists {[i["file"] for i in idx]}, the folder has {names}')
end = None
for i in sorted(idx, key=lambda i: i['start']):
	b = json.load(open(os.path.join(PUZ, i['file']), encoding='utf-8'))
	if len(b['days']) != i['days']: fail(f"index.json: {i['file']} has {len(b['days'])} days, not {i['days']}")
	s = datetime.date.fromisoformat(i['start'])
	if end and s <= end: fail(f"index.json: {i['file']} starts {s}, the batch before ends {end}")
	end = s + datetime.timedelta(days=i['days'] - 1)
	# the word explanations: every target and bonus word has a key (null: nothing in the dictionary)
	g = i.get('gloss')
	gp = g and os.path.join(PUZ, os.path.basename(g))
	if not g: fail(f"index.json: {i['file']} has no gloss file (gen/gloss.py)")
	elif not os.path.exists(gp): fail(f"index.json: {i['file']}'s gloss file {g} is missing (gen/gloss.py)")
	else:
		raw = open(gp, 'rb').read()
		gl = json.loads(raw)
		if gl.get('kind') != 'wortnest-gloss' or gl.get('batch') != i['file']: fail(f"{g}: not the gloss file of {i['file']}")
		miss = sorted({w for d in b['days'] for w in list(d['targets']) + list(d['bonus'])} - set(gl.get('words', {})))  # the Kopfnüsse's: below
		if miss: fail(f"{g}: {len(miss)} words of {i['file']} missing (gen/gloss.py {i['file']})")
		kib = len(gzip.compress(raw, 9)) / 1024
		if kib > GLOSS_KIB: fail(f'{g}: {kib:.0f} KiB gzip, over {GLOSS_KIB} KiB')
	# the sums the service worker compares to keep an unchanged file from the old release: one off
	# would keep a stale batch, or download an unchanged one each release
	sums = i.get('sha256') if isinstance(i.get('sha256'), dict) else {}
	for f in (i['file'], g):
		if not f or not os.path.exists(os.path.join(PUZ, os.path.basename(f))): continue
		real = hashlib.sha256(open(os.path.join(PUZ, os.path.basename(f)), 'rb').read()).hexdigest()
		if sums.get(f) != real: fail(f"index.json: {i['file']}'s sha256 of {f} is {'missing' if f not in sums else 'off'} (gen/gloss.py --sha256)")
	if set(sums) - {i['file'], g}: fail(f"index.json: {i['file']}'s sha256 names other files: {sorted(set(sums) - {i['file'], g})}")
# the Kopfnüsse (gen.py --kopfnuss): one in every day, hard by the generator's rules with exactly
# one rare word, whose meaning the batch's gloss file holds; a rare word back after gen.KN_GAP days
# at the soonest (a shorter gap, which the generator allows when short of words, is reported)
used = {}
for i in sorted(idx, key=lambda i: i['start']):
	b = json.load(open(os.path.join(PUZ, i['file']), encoding='utf-8'))
	g = i.get('gloss')
	gloss = json.load(open(os.path.join(PUZ, os.path.basename(g)), encoding='utf-8')).get('words', {}) if g and os.path.exists(os.path.join(PUZ, os.path.basename(g))) else {}
	n = 0
	for d in b['days']:
		k = d.get('kn')
		tag = f"{d['date']} Kopfnuss"
		if d['date'] >= FROM:
			none = sorted(w for w in {w for p in (d, k or {}) for x in ('targets', 'bonus') for w in p.get(x, ())} if w in gloss and not gloss[w])
			if none: fail(f"{d['date']}: no explanation for {' '.join(none)} (gen/gloss-more.txt, or out: gen/nowords.txt and gen.py --rebonus)")
		if not k: fail(f'{tag}: none (gen.py --kopfnuss)'); continue
		n += 1
		r = k.get('rare')
		if r in used:
			gap = (datetime.date.fromisoformat(d['date']) - datetime.date.fromisoformat(used[r])).days
			if gap < gen.KN_GAP: print(f'note: {tag}: its rare word again after {gap} days'); notes += 1
		used[r] = d['date']
		# a special day's Kopfnuss: its words targets (its rare word not), its rare word may be the day's own
		sp = gen.special_of(d['date']) if d.get('special') else None
		with gen.day_words(sp['words'] if sp else (), drop={r}):
			if d['date'] >= FROM and not (gen.rare_ok(r) or sp and gen.special_rare_ok(r, sp)):
				fail(f'{tag}: {r} is no rare word by the rules (kopfnuss-words.txt, or the special day\'s in specials.txt)')
			elif not gen.rare_gloss_ok(r, gloss.get(r)): fail(f'{tag}: {r} without a usable meaning in the gloss file')
			edges = {tuple(e) for e in k['edges']}
			if k['id'] != gen.board_id(k['letters'], edges): fail(f"{tag}: id is not the board's")
			paths = {w: x['paths'] for w, x in k['targets'].items()}
			# a Kopfnuss before the rules date stays as played: its targets came from the word lists of
			# its day, so today's lists judge only the ones after it
			ruled = d['date'] >= FROM
			if ruled:
				e2, t2, b2, nodes = gen.evaluate(k['letters'], edges, {r})
				if set(t2) != set(k['targets']) or e2 != edges: fail(f'{tag}: targets or lines are not what the board traces')
			else:
				nodes = {i for ps in paths.values() for p in ps for i in p}
			if len(nodes) < 16 or not 12 <= len(k['targets']) <= 16 or max(map(len, k['targets'])) < 7:
				fail(f'{tag}: not a full board (16 letters, 12-16 targets, one of 7+)')
			if not gen.KN_LINES <= len(edges) <= gen.KN_MAXLINES or gen.draft3(edges, paths) <= gen.KN_CAP:
				fail(f'{tag}: not hard ({len(edges)} lines, expected {gen.draft3(edges, paths):.0f} s)')
			if d['date'] >= FROM and gen.draft3(edges, paths) > gen.KN_TOP: fail(f'{tag}: too hard (expected {gen.draft3(edges, paths):.0f} s, over {gen.KN_TOP})')
			if d['date'] >= max(FROM, gen.KN_PATHS_FROM) and gen.paths4(edges) >= gen.KN_PATHS: fail(f'{tag}: {gen.paths4(edges)} 4-letter paths, {gen.KN_PATHS} or more (gen.py --kopfnuss-redo)')
			if d['date'] >= max(FROM, gen.KN_OPENERS_FROM) and gen.openers(paths) < gen.KN_OPENERS: fail(f'{tag}: {gen.openers(paths)} targets free a line when found first, under {gen.KN_OPENERS} (gen.py --kopfnuss-redo)')
			odd = [w for w in k['targets'] if w != r and w not in gen.TARGET] if ruled else []
			if odd: fail(f'{tag}: {len(odd)} targets beside the rare word are no targets now')
			for w in list(k['targets']) + list(k['bonus']):
				if ruled and gen.bad(w): fail(f'{tag}: a word matches disallow.txt or disallow-exact.txt')
				if w not in gloss: fail(f"{tag}: {w} has no key in the gloss file (gen/gloss.py)")
			if ruled and any(w in gen.STOP and not (sp and w in sp['words']) for w in k['targets']): fail(f'{tag}: a target is on bonusonly.txt')
			if ruled and not odd:
				off = gen.kn_words_off(k['targets'], r)
				if off: fail(f'{tag}: not hard by its words ({off})')
			if d['date'] >= FROM and not in_order(k): fail(f'{tag}: paths not in the order that shows the fewest lines (gen.py --repath)')
			if sp and len(set(sp['words']) & set(k['targets'])) < gen.KN_SPECIAL: fail(f"{tag}: fewer than {gen.KN_SPECIAL} of {sp['name']}'s words")
			both = (set(k['targets']) - {r}) & gen.kn_apart(d)
			if both: fail(f"{tag}: {len(both)} targets of its day's board too (gen.py --kopfnuss-redo)")
	print(f"{i['file']}: {n} Kopfnüsse checked, {len({d['kn']['rare'] for d in b['days'] if d.get('kn')})} rare words")

if notes: print(f"note: {notes} notes (targets of days as played that differ under today's rules; short gaps)")
print('check:', 'FAILED' if bad else 'OK', bad, 'problems')
sys.exit(1 if bad else 0)
