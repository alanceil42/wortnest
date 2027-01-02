#!/usr/bin/env python3
# test_gen.py — the generator's rules; needs the private data (--data or
# WORTNEST_DATA, default ../wortnest-private/gen). Run by tools/test.sh.
#	python3 gen/test_gen.py              the tests in one process per CPU (--jobs N: N)
#	python3 gen/test_gen.py Class.test   these only, in this process (unittest's arguments)
import os, subprocess, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gen

DATA = os.environ.get('WORTNEST_DATA', os.path.join(HERE, '..', '..', 'wortnest-private', 'gen'))
gen.load(DATA)

# every test's temp folders under one, removed when the run ends (the forked workers share it; the
# temp folder may be in memory)
import atexit, shutil, tempfile
tempfile.tempdir = tempfile.mkdtemp(prefix='wortnest-gen-')
atexit.register(shutil.rmtree, tempfile.tempdir, True)


class Targets(unittest.TestCase):
	def test_base_forms_in(self):
		# nouns Hunspell stores as stem + ending
		for w in ('MEINUNG', 'WOHNUNG', 'ZEITUNG', 'KUPPLUNG', 'AUGE', 'KATZE', 'NOTE', 'MARKE'):
			self.assertTrue(w in gen.TARGET, w)

	def test_plurals_and_inflections_out(self):
		for w in ('JAHRE', 'DINGE', 'GESETZE', 'GESETZES', 'HÜTE', 'GRÜNDE', 'THEMEN', 'ÄSTE', 'KÜHE',
				'SCHIFFE', 'BRICHT', 'TRAF', 'GALT', 'EICH'):
			self.assertFalse(w in gen.TARGET, w)

	def test_verb_forms_listed_as_nouns_out(self):
		# Wiktionary lists them as nouns too, Hunspell reads them as verb or adjective forms
		for w in ('SCHAUTE', 'FÜHRE', 'NEUE', 'DEUTSCHE', 'NICHTS'):
			self.assertFalse(w in gen.TARGET, w)

	def test_infinitives_that_are_plurals_stay(self):
		# TRAGEN, WARTEN are also some noun's plural; the verb wins
		for w in ('TRAGEN', 'WARTEN', 'SUCHEN', 'FÜHREN'):
			self.assertTrue(w in gen.TARGET, w)

	def test_sharp_s_words(self):
		# wordfreq folds ß into ss; the lexicon tries both (lexicon.py)
		for w in ('STRASSE', 'GROSS', 'FUSS', 'WEISS'):
			self.assertTrue(w in gen.LEX, w)
		for w in ('STRASSE', 'FUSS'):
			self.assertTrue(w in gen.TARGET, w)

	def test_participles(self):
		# without Hunspell's adjective flag too (0.2); infinitives in GE- stay
		for w in ('GEKLICKT', 'GEGUCKT', 'GEHOLFEN', 'NACHGEGANGEN', 'ANGEDACHT'):
			self.assertFalse(w in gen.TARGET, w)
		for w in ('GEHÖREN', 'GEWINNEN', 'GESTATTEN', 'BEKANNT', 'GESUND'):
			self.assertTrue(w in gen.TARGET, w)

	def test_zu_infinitives(self):
		# a rule instead of bonusonly.txt entries; hinzu- verbs of their own stay
		for w in ('ANZULEGEN', 'ABZUSEHEN', 'AUFZUHÖREN', 'ZUZUGEBEN', 'HINZUZUFÜGEN'):
			self.assertFalse(w in gen.TARGET, w)
		for w in ('HINZUGEBEN', 'HINZUKOMMEN', 'ANZUG', 'AUSZUG'):
			self.assertTrue(w in gen.TARGET, w)

	def test_names(self):
		self.assertTrue('FREUDE' in gen.TARGET)            # read as Freud + e, a noun all the same
		for w in ('PRAGER', 'LONDONER', 'BERLINS', 'JOHANNES', 'DARMSTADT', 'BODENSEE'):
			self.assertFalse(w in gen.LEX, w)
		self.assertFalse('BACHMANN' in gen.TARGET)     # a compound Wiktionary lacks: a bonus word at most

	def test_compounds(self):
		self.assertTrue('BLEISTIFT' in gen.TARGET)         # a compound Wiktionary has
		for w in ('BAHNHOFS', 'FACHKRÄFTEN', 'ZEITRAUMS', 'MITGLIEDERN'):
			self.assertFalse(w in gen.TARGET, w)

	def test_compound_parts_out(self):
		# igerman98 keeps Zeige-, Sende- as compound parts; 0.1 took them for stems
		for w in ('ZEIGE', 'SENDE', 'WERBE', 'PUNKTE', 'TEILE', 'GEISTER', 'ALTEN'):
			self.assertFalse(w in gen.TARGET, w)

	def test_short_imperatives(self):
		# bonus words, never targets (0.2.2): LIEG was rejected on 2026-11-22
		for w in ('LIEG', 'BEKOMM', 'VERLIER', 'TRENN', 'LERN'):
			self.assertTrue(w in gen.LEX and w not in gen.TARGET, w)
		# GEB, NEHM: gib, nimm; ABHOL, ANGEH: separable; ÖFFN, RECHN: needs -e; MÖCHT, BRÄUCHT: no
		# imperative. The rule makes none of them (the word list has some as spoken first persons)
		imp = {x for x, stem in gen.short_imperatives()}
		for w in ('NEHM', 'ABHOL', 'ANGEH', 'MITBRING', 'ÖFFN', 'RECHN', 'MÖCHT', 'BRÄUCHT', 'BITT'):
			self.assertFalse(w in imp, w)
		for w in ('ÖFFN', 'RECHN'):
			self.assertFalse(w in gen.LEX, w)

	def test_allow_list(self):
		# found when traced, never targets: sailing words the word list lacks
		for w in ('BETING', 'VORSTAG', 'MEERRETTICH'):
			self.assertTrue(w in gen.LEX and w not in gen.TARGET, w)
		# LIEK (rejected on 2026-11-22) and its fellows are in the word list now
		for w in ('LIEK', 'BRIE', 'GAFFEL', 'KLAMPE', 'FIEREN', 'SEEMEILE'):
			self.assertTrue(w in gen.LEX, w)

	def test_four_letter_bonus_only(self):
		# 2026-11-22: GEIL, SOLI and others are words, never targets
		for w in ('GEIL', 'SOLI', 'KITA', 'LIES', 'USER', 'ORAL', 'SARG'):
			self.assertTrue(w in gen.LEX and w not in gen.TARGET, w)

	def test_bad_from_data(self):
		self.assertFalse(os.path.exists(os.path.join(HERE, 'disallow.txt')), 'disallow.txt belongs in the data folder')
		self.assertTrue(gen.bad('NAZI') and gen.bad('NAZIS'))
		self.assertFalse('NAZI' in gen.LEX)

	def test_bad_exact(self):
		# disallow-exact.txt: the word only, where a prefix would take real words with it
		self.assertFalse(os.path.exists(os.path.join(HERE, 'disallow-exact.txt')), 'it belongs in the data folder')
		self.assertTrue(gen.bad('ASSI') and gen.bad('TÜRK'))
		self.assertFalse(gen.bad('ASSISTENT') or gen.bad('TÜRKE') or gen.bad('FISTEL'))


class WordList(unittest.TestCase):
	# the Scrabble-style word list is the base (lexicon.py); wordfreq and Hunspell fill its gaps
	def test_words_hunspell_lacks(self):
		# ZEDER was rejected on 2026-11-28: igerman98 lacks it; the word list has it
		for w in ('ZEDER', 'MINZE', 'HUMMEL', 'REIHER', 'ILTIS', 'SCHLEHE'):
			self.assertTrue(w in gen.LEX, w)

	def test_rarer_simple_nouns(self):
		# simple nouns down to NOUN_FLOOR; compounds and other words keep 3.0
		for w in ('ZEDER', 'ILTIS', 'QUALLE', 'ERBSE'):
			self.assertTrue(w in gen.TARGET, w)
		self.assertLess(gen.LEX['ZEDER'][0], 3.0)

	def test_names_the_list_lacks_or_holds(self):
		# not in the list: no word (JAPAN, EUROPA, CHRISTIAN were targets of 0.2)
		for w in ('JAPAN', 'EUROPA', 'CHRISTIAN', 'JOHANN'):
			self.assertFalse(w in gen.LEX, w)
		# in the list, but Wiktionary has them only as names
		for w in ('LAURA', 'SEEHOFER', 'SOLINGEN'):
			self.assertFalse(w in gen.LEX, w)

	def test_gaps_of_the_list(self):
		# the list lacks some verbs and attested compounds; the 0.2 lexicon's reading stays
		for w in ('HINBEKOMMEN', 'APFELKUCHEN'):
			self.assertTrue(w in gen.TARGET, w)

	def test_inflections_from_the_list(self):
		# every form is a word; targets stay base forms
		for w in ('ZEDERN', 'SCHWÄCHST', 'BEKUNDE'):
			self.assertTrue(w in gen.LEX and w not in gen.TARGET, w)


class Days(unittest.TestCase):
	def test_not_on_days(self):
		# notondays.txt: each a target elsewhere, no theme word; a day neither fills with one nor hides one
		self.assertGreater(len(gen.DAYOUT), 100)
		self.assertEqual(gen.DAYOUT - gen.TARGET, set())
		self.assertEqual(gen.DAYOUT & gen.THEME, set())
		self.assertEqual(gen.DAYOUT & set(gen.POOL), set())
		# one of its four-letter words alone on a line (a word the list keeps, so none is named here)
		w = min(x for x in gen.DAYOUT if len(x) == 4 and len(set(x)) == 4)
		letters = list(w + 'X' * 12)
		line = {(0, 1), (1, 2), (2, 3)}
		self.assertIn(w, gen.evaluate(letters, line)[1])
		_, targets, bonus, _ = gen.evaluate(letters, line, (), gen.DAYOUT)
		self.assertNotIn(w, targets)

	def test_names_for_people(self):
		# what one calls people is a bonus word only: no target, no theme word, no rare word; a special day's
		# own list still wins on its day
		for w in ('NARR', 'KETZER', 'SCHELM', 'FANTAST', 'SOZIOPATH'):
			self.assertIn(w, gen.STOP); self.assertIn(w, gen.LEX); self.assertNotIn(w, gen.TARGET); self.assertFalse(gen.rare_ok(w), w)
		self.assertEqual(gen.STOP & (gen.KN_WORDS | gen.DAYOUT | gen.THEME | set(gen.POOL)), set())
		with gen.day_words({'NARR'}): self.assertIn('NARR', gen.TARGET)
		# a bonus word through its other meaning: sie luden ein
		self.assertIn('LUDEN', gen.LEX); self.assertNotIn('LUDEN', gen.TARGET)

	def test_busiest(self):
		self.assertEqual(gen.busiest({(0, 1), (1, 2), (1, 5)}), 3)

	def test_known(self):
		# known.txt: targets by hand, none a bonus word of allow.txt too, each with an entry in Wiktionary or an article in Wikipedia
		import gloss
		self.assertEqual(gen.KNOWN - gen.TARGET, set())
		self.assertEqual(gen.KNOWN & (gen.ALLOW | gen.STOP), set())
		expl, _ = gloss.build(set(gen.KNOWN), DATA)
		wp = gloss.wiki({w for w in gen.KNOWN if not expl[w]}, DATA)
		self.assertEqual(gloss.known(), gen.KNOWN)
		self.assertEqual([w for w in sorted(gen.KNOWN) if not (expl[w] or wp[w])], [])

	def test_rust_search(self):
		"""day.rs: the same boards in one thread and in four, days and easy days, each passing day_check
		(it exits when the two trace or score a board differently)"""
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		G = [g for g in gen.THEMES if not g[1] and len(g[2]) >= 3][:12]
		days = {g[0]: [(90 + i, g, None, g[2], ())] for i, g in enumerate(G)}
		for w, z in gen.long_compounds(hunbonus.D)[:400:40]:
			if len(w) > 12: continue
			parts = gen.split_compound(w)[::2]
			days[w] = [(7, g, w, fit, ()) for g in G for fit in [[x for x in gen.easy_words(g, w) if x not in parts]] if len(fit) >= 2]
		one, four = gen.day_search(days, jobs=1), gen.day_search(days, jobs=4)
		self.assertEqual(one, four)
		self.assertEqual([g[0] for g in G if not one[g[0]][0]], [])
		self.assertTrue(any(b and b['easy'] for b, _, _ in one.values()))
		b = one[G[0][0]][0]
		with self.assertRaises(SystemExit):      # a line too many: refused
			free = next((i, i + 1) for i in range(15) if i % 4 < 3 and [i, i + 1] not in b['edges'])
			gen.day_check(days[G[0][0]][0], b['score'], b['letters'], {tuple(e) for e in b['edges']} | {free}, set(), set())
		with self.assertRaises(SystemExit):      # its headline used before
			gen.day_check(days[G[0][0]][0], b['score'], b['letters'], {tuple(e) for e in b['edges']}, {b['headline']}, set())

	def test_hunspell_forms(self):
		# the list of forms (hunbonus.forms) says what Hunspell says, on words, endings and nonsense
		import hunbonus, random
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		F = hunbonus.forms(); r = random.Random(5)
		ws = r.sample(sorted(F), 300) + r.sample(sorted(w for w in gen.LEX if len(w) <= 12), 300)
		ws += [w[:-1] + r.choice('ENRST') for w in ws] + [''.join(r.sample(w, len(w))) for w in ws[:200]]
		self.assertEqual([w for w in ws if F.get(w, set()) != hunbonus.known(w)], [])

	def test_board_by_the_rules(self):
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		was, gen.MAX_TRIES = gen.MAX_TRIES, 1500
		try:
			b = gen.board(501, next(g for g in gen.THEMES if not g[1] and len(g[2]) >= 3))[0]
		finally:
			gen.MAX_TRIES = was
		self.assertTrue(b)
		self.assertLessEqual(len(b['edges']), gen.DAY_LINES)
		self.assertLessEqual(gen.busiest({tuple(e) for e in b['edges']}), gen.DAY_BUSY)
		self.assertFalse(gen.DAYOUT & set(b['targets']))

	def test_recent_targets_pick(self):
		"""a normal board is picked with fewer targets of the days before (day.rs's r record); its score stays
		score()'s (day_check), and an easy board's pick ignores them"""
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		g = next(g for g in gen.THEMES if not g[1] and len(g[2]) >= 3)
		was, gen.MAX_TRIES = gen.MAX_TRIES, 1500
		try:
			b0 = gen.board(77, g)[0]
			recent = set(b0['targets'])
			b1, tries, kept, _ = gen.board(77, g, recent=recent)
			w, z = next((w, z) for w, z in gen.long_compounds(hunbonus.D) if len(w) <= 12 and len(gen.easy_words(g, w)) >= 2
				and gen.board(5, g, headline=w, place_words=gen.easy_words(g, w))[0])
			e0 = gen.board(5, g, headline=w, place_words=gen.easy_words(g, w))[0]
			e1 = gen.board(5, g, headline=w, place_words=gen.easy_words(g, w), recent=set(e0['targets']))[0]
		finally:
			gen.MAX_TRIES = was
		self.assertTrue(b0 and b1)
		self.assertEqual(kept, gen.DAY_NPICK)
		self.assertLess(len(recent & set(b1['targets'])), len(recent))
		self.assertLessEqual(b1['score'], b0['score'])
		self.assertEqual(e0, e1)

	def test_day_recent(self):
		days = [{'date': '2027-01-01', 'targets': {'REIS': {}}}, {'date': '2027-01-30', 'targets': {'TIER': {}}},
			{'date': '2027-01-31', 'targets': {'EBER': {}}}, {'date': '2027-02-01', 'targets': {'REBE': {}}}]
		self.assertEqual(gen.day_recent(days, '2027-01-31'), {'REIS', 'TIER'})
		self.assertEqual(gen.day_recent(days, '2027-02-01'), {'TIER', 'EBER'})


class Themes(unittest.TestCase):
	def test_groups(self):
		self.assertGreaterEqual(len(gen.THEMES), 50)
		for name, window, words in gen.THEMES:
			self.assertGreaterEqual(len(words), 8, name)
			self.assertLessEqual(len(words), 14, name)

	def test_theme_words_are_targets(self):
		self.assertTrue(gen.THEME <= gen.TARGET)
		for w in ('TULPE', 'MÖWE', 'DÜNE', 'BUCHE'):         # rare, or a verb form first: by hand
			self.assertTrue(w in gen.THEME, w)

	def test_windows(self):
		import datetime
		w = dict((n, win) for n, win, ws in gen.THEMES)['Advent']
		self.assertTrue(gen.in_window(w, datetime.date(2026, 12, 3)))
		self.assertFalse(gen.in_window(w, datetime.date(2027, 1, 3)))
		self.assertTrue(gen.in_window(('12-01', '02-28'), datetime.date(2027, 1, 3)))


class Specials(unittest.TestCase):
	"""special days (specials.txt): their dates, the file's rules, the words counted, a board"""
	def test_dates(self):
		import datetime
		D = datetime.date
		for y, e in ((2024, D(2024, 3, 31)), (2025, D(2025, 4, 20)), (2026, D(2026, 4, 5)), (2027, D(2027, 3, 28)), (2038, D(2038, 4, 25))):
			self.assertEqual(gen.easter(y), e)
		for when, y, want in (('A4', 2026, D(2026, 12, 20)), ('A1', 2026, D(2026, 11, 29)), ('A4', 2027, D(2027, 12, 19)),
				('A4', 2022, D(2022, 12, 18)), ('A1', 2023, D(2023, 12, 3)), ('A4', 2023, D(2023, 12, 24)),   # 25.12. a Monday: A4 the day before
				('05-S2', 2027, D(2027, 5, 9)), ('05-S2', 2026, D(2026, 5, 10)), ('E-48', 2027, D(2027, 2, 8)), ('E+39', 2027, D(2027, 5, 6)),
				('E-2', 2027, D(2027, 3, 26)), ('12-24', 2026, D(2026, 12, 24))):
			self.assertEqual(gen.special_when(when, y), want, (when, y))

	def test_special_of(self):
		self.assertIsNone(gen.special_of('2026-12-19'))
		self.assertIsNone(gen.special_of('2026-12-13'), 'a 3. Advent before SPECIAL_FROM stays a normal day')
		self.assertEqual(gen.special_of(gen.SPECIAL_FROM)['name'], '4. Advent')
		sp = gen.special_of('2026-12-24')
		self.assertEqual(sp['name'], 'Heiligabend')
		self.assertEqual(sp['words'], sp['own'] + sp['also'])
		self.assertIsNone(gen.special_of('2027-05-06'), 'Christi Himmelfahrt: a normal day until its list gives a board')
		self.assertIsNone(gen.special_of('2027-01-02'))

	def test_file(self):
		import tempfile
		names = [s[1] for s in gen.SPECIALS]
		self.assertEqual(len(names), len(set(names)), 'one line a day')
		for when, name, own, also, rare in gen.SPECIALS:
			self.assertGreaterEqual(len(gen.special_distinct(own)), gen.SPECIAL_OWN, name)
		one = next(s for s in gen.SPECIALS if s[1] == 'Heiligabend')
		ok = f"12-24 Test: own: {' '.join(one[2][:3])} | also: {' '.join(one[3][:2])}"
		def read(text):
			with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False, encoding='utf-8') as f: f.write(text + '\n')
			return gen.specials_file(f.name)
		self.assertEqual(read('# a comment\n' + ok)[0][:3], ('12-24', 'Test', one[2][:3]))
		for bad, msg in (('24.12. Test: own: A B C', 'not "WHEN Name'), (ok + ' | gift: X', "'gift': own, also and rare"),
				(f"12-24 Test: own: {' '.join(one[2][:2])}", 'fewer than 3 own words'), (ok + ' QXQXQ', 'QXQXQ is not in the lexicon'),
				(ok + ' | rare: ' + max(gen.LEX, key=len), 'of the wrong length'), (ok.replace(' | also:', f' {one[3][0]} | also:'), 'both own and also')):
			with self.assertRaises(SystemExit) as e: read(bad)
			self.assertIn(msg, str(e.exception), bad)

	def test_distinct(self):
		# a family counts once, by its longest word; a word inside another not at all
		self.assertEqual(gen.special_distinct(['KNALL', 'KNALLER', 'RAKETE']), ['KNALLER', 'RAKETE'])
		self.assertEqual(gen.special_distinct(['OSTERN', 'OSTEREI', 'OSTERHASE', 'HASE', 'NEST']), ['NEST', 'OSTERHASE'])

	def test_day_words(self):
		w = next(x for x in sorted(gen.DAYOUT))
		with gen.day_words({w, 'QXQXQ'}, drop={'QXQXQ'}):
			self.assertIn(w, gen.TARGET); self.assertNotIn(w, gen.DAYOUT); self.assertNotIn('QXQXQ', gen.TARGET)
		self.assertIn(w, gen.DAYOUT)
		self.assertEqual(gen.words_of({'date': '2026-12-24'}).words, set())
		self.assertEqual(gen.words_of({'date': '2026-12-24', 'special': {'name': 'Heiligabend'}}).words, set(gen.special_of('2026-12-24')['words']))

	def test_pairs(self):
		days = [('2026-12-24', ['A', 'B']), ('2026-12-25', ['C', 'D']), ('2027-12-24', ['E', 'F'])]
		self.assertEqual(gen.special_pairs(days, '2026-12-25'), {('A', 'B')})
		self.assertEqual(gen.special_pairs(days, '2027-12-25'), {('E', 'F')}, 'last year\'s 24.12. is far enough')

	def test_rare(self):
		sp = gen.special_of('2026-12-24')
		self.assertTrue(all(gen.special_rare_ok(w, sp) for w in sp['rare']))
		# a word of the day inside the rare word gives it away, though it is no target on other days
		own, sp2 = next((w, gen.special_of(gen.special_when(s[0], 2027))) for s in gen.SPECIALS for w in s[2] if gen.rare_hidden(w + 'ER'))
		self.assertFalse(gen.special_rare_ok(own + 'ER', dict(sp2, rare=(own + 'ER',))))
		self.assertFalse(gen.special_rare_ok(sp['own'][0], dict(sp, rare=(sp['own'][0],))), 'a word of the day is no rare word')

	def test_rules(self):
		# the special days before SPECIAL_EVEN_FROM keep the rules they were made and played under
		self.assertEqual(gen.special_rules('2026-12-25'), gen.SPECIAL_BEFORE)
		self.assertEqual(gen.special_rules('2026-12-26'), (gen.SPECIAL_T, gen.SPECIAL_LINES, gen.SPECIAL_TIME))

	def test_board(self):
		# a special day's board by its rules (day_check checks it again, as gen.py does)
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		date = '2026-12-26'
		sp = gen.special_of(date)
		b = gen.special_board(7, sp, date, set(), [], 2)
		self.assertIsNotNone(b)
		self.assertEqual(b['special'], {'name': sp['name']})
		th = b['theme']['words']
		self.assertTrue(gen.SPECIAL_T[0] <= len(th) <= gen.SPECIAL_T[1], th)
		self.assertGreaterEqual(sum(w in sp['own'] for w in th), gen.SPECIAL_OWN)
		self.assertEqual(th, gen.special_distinct([w for w in b['targets'] if w in sp['words']]))
		self.assertIn(b['headline'], sp['own'])
		self.assertEqual(b['headline'], max(b['targets'], key=lambda w: (len(w), w)))
		edges = {tuple(e) for e in b['edges']}
		self.assertLessEqual(len(edges), gen.SPECIAL_LINES)
		t = gen.draft3(edges, {w: x['paths'] for w, x in b['targets'].items()})
		self.assertTrue(gen.SPECIAL_TIME[0] <= t <= gen.SPECIAL_TIME[1], t)
		self.assertLessEqual(len(edges), gen.DAY_LINES, 'no more lines than a normal day')
		# beside the day's words only normal targets
		self.assertEqual([w for w in b['targets'] if w not in gen.TARGET and w not in sp['words']], [])


class Seeds(unittest.TestCase):
	def test_same_seed_same_board(self):
		# tries only, no wall time; and no dependence on Python's hash seed
		# the two hash seeds side by side
		runs = [subprocess.Popen([sys.executable, os.path.join(HERE, 'gen.py'), '--board', '501', '--data', DATA],
			stdout=subprocess.PIPE, text=True, env=dict(os.environ, PYTHONHASHSEED=hs, MAX_TRIES='1000')) for hs in ('1', '2')]
		ids = []
		for p in runs:
			out = p.communicate()[0]
			self.assertEqual(p.returncode, 0)
			ids.append(out.split('"id": "')[1][:11])
		self.assertEqual(ids[0], ids[1])

	def test_redo_changes_only_its_day(self):
		# after a list fix only the days with a slip get new boards
		import json, tempfile
		out = tempfile.mkdtemp()
		env = dict(os.environ, MAX_TRIES='800')
		g = [sys.executable, os.path.join(HERE, 'gen.py'), '--data', DATA, '--out', out]
		# the first run's explanations: the redo's are read below (days with no special day: 800 tries are too few for one)
		subprocess.run(g + ['--days', '3', '--start', '2030-03-20'], capture_output=True, env=dict(env, NO_GLOSS='1'), check=True)
		f = os.path.join(out, 'batch-2030-03-20.json')
		batch = json.load(open(f, encoding='utf-8'))
		before = batch['days']
		# a stand-in for the day's Kopfnuss: the redo keeps it
		x = before[0]
		kn = {'rare': x['headline'], **{k: x[k] for k in ('id', 'letters', 'edges', 'targets', 'bonus')}}
		before[1]['kn'] = kn
		gen.write_json(f, batch, separators=(',', ':'))
		subprocess.run(g + ['--redo', '2030-03-21'], capture_output=True, env=env, check=True)
		after = json.load(open(f, encoding='utf-8'))['days']
		self.assertEqual(after[1]['kn'], kn)
		self.assertEqual([d['id'] for d in after][::2], [d['id'] for d in before][::2])
		self.assertNotEqual(after[1]['id'], before[1]['id'])
		self.assertEqual(after[1]['redo'], 1)
		self.assertEqual(after[1]['theme']['group'], before[1]['theme']['group'])
		self.assertEqual(len({d['headline'] for d in after}), 3)
		# the redo ends with the batch's word explanations (gloss.py)
		idx = json.load(open(os.path.join(out, 'index.json'), encoding='utf-8'))['batches']
		self.assertEqual(idx[0]['gloss'], 'gloss-2030-03-20.json')
		words = json.load(open(os.path.join(out, idx[0]['gloss']), encoding='utf-8'))['words']
		self.assertTrue({w for d in after for w in list(d['targets']) + d['bonus']} <= set(words))
		# and the index names both files' sums, the redone batch's and its explanations'
		self.assertEqual(idx[0]['sha256'], {'batch-2030-03-20.json': sha256_of(f), 'gloss-2030-03-20.json': sha256_of(out, idx[0]['gloss'])})


class Cores(unittest.TestCase):
	def test_core(self):
		# targets holding the word, plus those holding it not at their start
		self.assertEqual(gen.core(['POST', 'POSTEN', 'VORPOSTEN', 'APOSTEL', 'HAUS']), 5)
		self.assertEqual(gen.core(['HAUS', 'HAUSTÜR', 'BAUM']), 1)
		self.assertEqual(gen.core(['HAUS', 'BAUM']), 0)

	def test_score_rewards_a_core(self):
		base = ['HAUS', 'BAUM', 'TIER', 'MAUS', 'LAMPE', 'STUHL', 'TISCH']
		a = gen.score(base + ['POST', 'POSTEN', 'APOSTEL'], {})
		b = gen.score(base + ['POST', 'RAST', 'KISTE'], {})
		self.assertEqual(a - b, gen.CORE_W * 3)            # the core's 3 points (POSTEN, APOSTEL: families of their own)

	def test_redo_jobs(self):
		# --jobs: no headline or theme pair twice, and a second run gives the same boards; the normal days one by
		# one in date order (each picks against the targets of the days before it), so no rounds
		import json, shutil, tempfile
		out = tempfile.mkdtemp()
		env = dict(os.environ, MAX_TRIES='600', NO_GLOSS='1')      # no explanations: none read here
		g = [sys.executable, os.path.join(HERE, 'gen.py'), '--data', DATA]
		subprocess.run(g + ['--out', out, '--days', '4', '--start', '2030-04-01'], capture_output=True, env=env, check=True)
		days = '2030-04-01,2030-04-02,2030-04-03,2030-04-04'
		ids = []
		# the two runs side by side, a process per day each
		runs = []
		for k in range(2):
			o = tempfile.mkdtemp(); shutil.rmtree(o); shutil.copytree(out, o)
			runs.append((o, subprocess.Popen(g + ['--out', o, '--redo', days, '--jobs', '4'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)))
		for o, p in runs:
			stdout = p.communicate()[0]
			self.assertEqual(p.returncode, 0, stdout)
			self.assertNotIn('round', stdout)
			after = json.load(open(os.path.join(o, 'batch-2030-04-01.json'), encoding='utf-8'))['days']
			self.assertEqual([d['redo'] for d in after], [1] * 4)
			self.assertEqual(len({d['headline'] for d in after}), 4)
			pairs = [p for d in after for p in gen.pairs_of(d['theme']['words'])]
			self.assertEqual(len(pairs), len(set(pairs)))
			ids.append([d['id'] for d in after])
		self.assertEqual(ids[0], ids[1])


class Kopfnuss(unittest.TestCase):
	"""gen.py --kopfnuss: the rare words' rules, the plan that hands them out, and every served day's
	Kopfnuss ("kn"; no rare word is written here: players read this repository)"""
	PUZZLES = os.path.join(HERE, '..', 'puzzles')

	def served(self):
		"""[(batch, its gloss words, day)] for every day of the served batches"""
		import json
		out = []
		for fn, b in gen.batches(self.PUZZLES):
			g = json.load(open(os.path.join(self.PUZZLES, f"gloss-{b['start']}.json"), encoding='utf-8'))['words']
			out += [(b, g, d) for d in b['days']]
		return out

	def test_rare_rules(self):
		for w in ('HAUS', 'KATZE', 'ZEDER'):             # targets: never the rare word
			self.assertFalse(gen.rare_ok(w), w)
		self.assertFalse(gen.rare_ok('XYZQ'))           # not in the lexicon
		# kopfnuss-words.txt: picked by hand; each can be traced, none is a target, nearly all give nothing away
		self.assertGreater(len(gen.KN_WORDS), 350)
		self.assertEqual([w for w in sorted(gen.KN_WORDS) if not gen.rare_ok(w)], [])
		self.assertGreater(sum(gen.rare_hidden(w) for w in gen.KN_WORDS), 350)

	def test_rare_words_have_a_meaning(self):
		self.assertEqual(sorted(gen.KN_WORDS - set(gen.rare_meanings(sorted(gen.KN_WORDS), DATA))), [])

	def test_rare_meaning(self):
		ok = gen.rare_gloss_ok
		self.assertTrue(ok('BAUM', [['Baum', 'Substantiv', ['[1] eine Pflanze']]]))
		self.assertTrue(ok('STRASSE', [['Straße', 'Substantiv', ['[1] ein Weg']]]))
		self.assertFalse(ok('BAUM', None))
		self.assertFalse(ok('BAUM', [['Baum', 'Verb', ['[1] x']]]))                   # no noun
		self.assertFalse(ok('BÄUME', [['Baum', 'Substantiv', ['[1] x']]]))            # a base form's
		self.assertFalse(ok('BAUM', [['Baum', 'Substantiv', ['[1] abwertend: x']]]))
		self.assertFalse(ok('BAUM', [['Baum', 'Substantiv', ['[1] x']], ['Baum', 'Adjektiv', ['[2] abwertend: y']]]))
		# a people, a nation, a faith: by the first meaning
		for m in ('[1] Staatsbürger von X', '[1] Einwohner von X', '[1] Angehöriger eines Volkes',
				'[1] Anhänger des X', '[1] Person, die dem X anhängt', '[1] ein germanischer Volksstamm',
				'[1] Person, die aus der X stammt'):
			self.assertFalse(ok('BAUM', [['Baum', 'Substantiv', [m]]]), m)
		self.assertTrue(ok('BAUM', [['Baum', 'Substantiv', ['[1] Folie aus Zinn', '[2] Einwohner']]]))
		# German Wikipedia's lead, for a word Wiktionary lacks: the article may be the word's own only
		self.assertTrue(ok('ZWERGAAL', [['Aal', 'Substantiv', ['ein Fisch'], 'Wikipedia']]))      # the article a redirect leads to
		self.assertFalse(ok('ZWERGAAL', [['Aal', 'Substantiv', ['ein Fisch']]]))

	def test_plan(self):
		import datetime
		# made-up words: never used first, in the given order; then the one used longest ago, at least
		# KN_GAP days after its last use; with none that free the gap shrinks by KN_GAP_STEP
		day = lambda k: (datetime.date(2030, 1, 1) + datetime.timedelta(k)).isoformat()
		plan = gen.kn_plan([day(50 * k) for k in range(6)], ['A', 'B', 'C'], {}, set())
		self.assertEqual([(w, n) for _, w, n, _ in plan], [('A', 1), ('B', 1), ('C', 1), ('A', 2), ('B', 2), ('C', 2)])
		self.assertEqual([s for *_, s in plan], [None, None, None, 150, 150, 150])
		plan = gen.kn_plan([day(0), day(50), day(100)], ['A', 'B'], {}, set())
		self.assertEqual([(w, s) for _, w, _, s in plan], [('A', None), ('B', None), ('A', 100)], 'the gap down to 100')
		plan = gen.kn_plan([day(0), day(1)], ['A', 'B', 'C'], {'A': ['2029-12-01'], 'B': ['2029-06-01']}, {'C'})
		self.assertEqual([(w, n, s) for _, w, n, s in plan], [('B', 2, 214), ('A', 2, 32)], 'C has no board: never; short: the gap shrinks')
		with self.assertRaises(SystemExit): gen.kn_plan([day(0)], ['A'], {}, {'A'})
		with self.assertRaises(SystemExit): gen.kn_plan([day(0), day(3)], ['A'], {}, set())   # never back within 10 days

	def test_every_day_by_the_rules(self):
		import datetime as dt
		days = self.served()
		self.assertTrue(days)
		last = {}
		for b, g, d in days:
			k = d.get('kn')
			self.assertTrue(k, d['date'])
			w = k['rare']
			if d['date'] >= gen.rules_from():       # the days before it stay as played, by the lists of then
				sp = gen.special_of(d['date']) if d.get('special') else None   # a special day's: its words targets, its own rare word
				self.assertTrue(gen.rare_ok(w) or sp and gen.special_rare_ok(w, sp), d['date'])
				with gen.day_words(sp['words'] if sp else (), drop={w}):
					self.assertEqual([x for x in k['targets'] if x not in gen.TARGET], [w], d['date'])
			self.assertTrue(gen.rare_gloss_ok(w, g.get(w)), d['date'])
			self.assertTrue(gen.KN_LINES <= len(k['edges']) <= gen.KN_MAXLINES, d['date'])
			self.assertGreater(gen.draft3({tuple(e) for e in k['edges']}, {x: t['paths'] for x, t in k['targets'].items()}), gen.KN_CAP, d['date'])
			if d['date'] >= gen.rules_from(): self.assertIsNone(gen.kn_words_off(k['targets'], w), d['date'])
			if d['date'] >= gen.rules_from(): self.assertLessEqual(gen.draft3({tuple(e) for e in k['edges']}, {x: t['paths'] for x, t in k['targets'].items()}), gen.KN_TOP, d['date'])
			self.assertNotEqual(k['id'], d['id'])
			day = dt.date.fromisoformat(d['date'])
			# the served year goes round the words once: the gap's minimum is never reached
			if w in last: self.assertGreaterEqual((day - last[w]).days, gen.KN_GAP, d['date'])
			last[w] = day
		self.assertEqual(len({d['kn']['id'] for _, _, d in days}), len(days))

	def test_same_seed_same_board(self):
		# a Kopfnuss's seed comes from the batch's seed, its rare word, its use and its redo count; its
		# board from that seed and the targets of the Kopfnüsse around it as they stood when it was
		# made (KN_RECENT), so the served board is not made again from the final batch: the same seed
		# and neighbours give the same board, and other neighbours can give another
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		b, _, d = next(x for x in self.served() if x[2]['date'] >= gen.rules_from() and not x[2].get('special'))
		k = d['kn']
		uses = sorted(x['date'] for x in b['days'] if x['kn']['rare'] == k['rare'])
		self.assertEqual(k['seed'], gen.kn_seed(b, k['rare'], uses.index(d['date']) + 1, k.get('redo', 0)))
		key = (k['rare'], k['seed'])
		near = {key: gen.kn_recent(b['days'], d['date'])}
		self.assertTrue(near[key])
		once, again = (gen.kn_search([key], recent=near, apart={key: gen.kn_apart(d)})[key] for _ in range(2))
		self.assertIsNotNone(once)
		self.assertEqual(once, again)
		self.assertEqual(once['id'], gen.board_id(once['letters'], {tuple(e) for e in once['edges']}))

	def test_words_off(self):
		# made from common words, so no served Kopfnuss is named
		z = lambda lo, hi: [w for w in sorted(gen.TARGET) if len(w) == 6 and lo <= gen.LEX[w][0] < hi]
		apart = lambda ws: [w for k, w in enumerate(ws) if k % 40 == 0][:12]
		rare = next(w for w in sorted(gen.LEX) if gen.rare_ok(w) and gen.rare_hidden(w))
		low, top = apart(z(3.0, 3.4)), z(4.5, 9)
		aim = gen.KN_AIM

		def off(ts, r=rare):
			"""the rules but the mean Zipf: aimed at the words' own mean"""
			gen.kn_aim(gen.kn_mean(ts, r))
			try: return gen.kn_words_off(ts, r)
			finally: gen.kn_aim(aim)
		self.assertIsNone(off(low + [rare]))
		self.assertIsNone(off(low + top[:1] + [rare]))
		self.assertEqual(off(low + top[:2] + [rare]), '2 common targets')
		words = [w for w in sorted(gen.TARGET) if gen.LEX[w][0] < 3.6]
		big = next(c for a in words if len(a) == 4 for c in [[w for w in words if a in w]] if gen.core(c) > gen.KN_MAXCORE)
		self.assertRegex(off(big + [rare]), 'a word core of')
		self.assertFalse(gen.rare_hidden('HAUSSCHUH'))
		self.assertEqual(off(low + ['HAUSSCHUH'], 'HAUSSCHUH'), 'a target inside the rare word')
		# the mean Zipf within KN_BAND of KN_AIM: too common and too rare both off
		self.assertRegex(gen.kn_words_off(apart(z(3.7, 4.4)) + [rare], rare), 'mean Zipf')
		self.assertRegex(gen.kn_words_off(apart(z(2.5, 2.9)) + [rare], rare), 'mean Zipf')
		near = apart(z(aim - 0.05, aim + 0.05))
		self.assertIsNone(gen.kn_words_off(near + [rare], rare))

	def test_rust_search(self):
		"""kn.rs on fixed seeds: the same boards in one thread and in four, each passing gen.py's own check
		(kn_check exits when the two trace a board differently), the rules loosened so that few tries do"""
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		todo = [(w, 7 + k) for k, w in enumerate([w for w in sorted(gen.LEX) if gen.rare_ok(w) and gen.rare_hidden(w)][:12])]
		loose = dict(KN_TRIES=6000, KN_LINES=19, KN_MAXLINES=24, KN_CAP=200, KN_TOP=900, KN_MAXCOMMON=3, KN_MAXCORE=9, KN_AIM=3.5, KN_BAND=1.5, KN_PATHS=280, KN_OPENERS=4)
		was = {k: getattr(gen, k) for k in loose}
		for k, v in loose.items(): setattr(gen, k, v)
		try:
			one, four = gen.kn_search(todo, 1), gen.kn_search(todo, 4)
		finally:
			for k, v in was.items(): setattr(gen, k, v)
		self.assertEqual(one, four)
		for b in one.values():
			if b: self.assertLess(gen.paths4({tuple(e) for e in b['edges']}), 280); self.assertGreaterEqual(gen.openers({w: t['paths'] for w, t in b['targets'].items()}), 4)
		self.assertGreater(sum(b is not None for b in one.values()), 6)
		# a board that traces to something else than kn.rs said is refused
		b = next(b for b in one.values() if b)
		with self.assertRaises(SystemExit):
			gen.kn_check(b['rare'], 1, b['letters'], {tuple(e) for e in b['edges']} - {tuple(b['edges'][0])})


class Gloss(unittest.TestCase):
	import gloss

	def sense(self, g, n='1', tags=(), raw=(), form=None):
		s = {'glosses': g if isinstance(g, list) else [g], 'sense_index': n, 'tags': list(tags), 'raw_tags': list(raw)}
		if form: s['tags'].append('form-of'); s['form_of'] = [{'word': form}]
		return s

	def test_fixes(self):
		# a text alone goes under the first entry; Grundform, Wortart and text make an entry of their own
		with tempfile.TemporaryDirectory() as d:
			fn = os.path.join(d, 'fix.txt')
			with open(fn, 'w', encoding='utf-8') as f: f.write('# x\nEINS\t[1] neu\nZWEI\t-\nDREI\tDrei\tSubstantiv\t[1] Zahl\n')
			fx = self.gloss.fixes(fn)
			res = {w: [['alt', 'Verb', ['[1] alt']], ['zweites', 'Verb', ['[1] x']]] for w in ('EINS', 'ZWEI', 'DREI')}
			self.gloss.apply_fixes(res, fx, DATA)
			self.assertEqual(res, {'EINS': [['alt', 'Verb', ['[1] neu']]], 'ZWEI': None, 'DREI': [['Drei', 'Substantiv', ['[1] Zahl']]]})
			with open(fn, 'w', encoding='utf-8') as f: f.write('EINS\tEins\t[1] zwei Felder\n')
			self.assertRaises(SystemExit, self.gloss.fixes, fn)

	def test_fix_takes_the_line_of_gloss_more(self):
		res = {'GAME': [['gamen', 'Verb', ['x']]]}
		self.gloss.apply_fixes(res, {'GAME': '='}, DATA)
		self.assertEqual(res['GAME'][0][0], 'gamen')          # apply_fixes leaves it to batch_gloss()
		r, kind = self.gloss.batch_gloss([{'days': [{'targets': ['GAME', 'KART'], 'bonus': ['HAUS']}]}], DATA)
		self.assertEqual([(r[w][0][0], kind[w]) for w in ('GAME', 'KART')], [('Game', 'more'), ('Kart', 'more')])
		self.assertEqual(r['HAUS'][0][0], 'Haus')

	def more_file(self, text):
		with tempfile.TemporaryDirectory() as d:
			fn = os.path.join(d, 'more.txt')
			with open(fn, 'w', encoding='utf-8') as f: f.write(text)
			return self.gloss.more_file(fn)

	def test_gloss_more_lines(self):
		r = self.more_file('# c\nAB\tab\tVerb\tein Text\tWiktionary:Ab\nCD\tCd\t\tt\thttps://www.dwds.de/wb/Cd\nEF\tEf\t\tt\t-\n'
			'GH\t=AB\nIJ\t=Wiktionary:ij/Verb\nKL\t=Wikipedia:K L\n')
		self.assertEqual(r['AB'], ('text', ['ab', 'Verb', ['ein Text'], 'Wiktionary', 'Ab']))
		self.assertEqual(r['CD'][1][3:], ['Wortnest', 'https://www.dwds.de/wb/Cd'])
		self.assertEqual(r['EF'][1][3:], ['Wortnest', ''])
		self.assertEqual((r['GH'], r['IJ'], r['KL']), (('word', 'AB'), ('Wiktionary', 'ij', 'Verb'), ('Wikipedia', 'K L')))
		for bad in ('AB\tab', 'ab\t=CD', 'AB\t=CD', 'AB\tab\t\tt\thttps://example.org/', 'AB\tab\t\tt\thttps://www.dwds.de/wb/"x',
			'AB\tab\t\t\t-', 'AB\tab\t\t' + 'x' * 201 + '\t-', 'AB\t=Lexikon:x', 'AB\tab\t\tt\t-\nAB\tab\t\tt\t-'):
			with self.assertRaises(SystemExit, msg=bad): self.more_file(bad + '\n')

	def test_gloss_more_explains(self):
		rows = self.gloss.more_file(os.path.join(HERE, 'gloss-more.txt'))
		r = self.gloss.more({'DUKAT', 'TAROT', 'LIEN', 'NIPF', 'ECKEND', 'HAUS'}, rows, DATA)
		self.assertEqual({w: (e[0][0], (e[0][3:4] or ['Wiktionary'])[0]) for w, e in r.items()}, {'DUKAT': ('Dukaten', 'Wiktionary'),
			'TAROT': ('Tarot', 'Wikipedia'), 'LIEN': ('Lien', 'Wikipedia'), 'NIPF': ('Nipf', 'Wortnest'), 'ECKEND': ('ecken', 'Wortnest')})
		with self.assertRaises(SystemExit): self.gloss.more({'AB'}, {'AB': ('Wiktionary', 'gibtesnicht', '')}, DATA)

	def test_nowords(self):
		"""no word at all, on no board from the rules date on; no other list has them, and none has a line in gloss-more.txt"""
		for w in ('EQUIP', 'ABBIEG', 'DREHN'): self.assertIn(w, gen.NOWORDS)
		self.assertFalse(gen.NOWORDS & (set(gen.LEX) | gen.ALLOW | gen.KNOWN | gen.KN_WORDS | gen.STOP | gen.NAMES))
		self.assertFalse(gen.NOWORDS & set(self.gloss.more_file(os.path.join(HERE, 'gloss-more.txt'))))
		on = set()
		for fn, b in gen.batches(os.path.join(HERE, '..', 'puzzles')):
			for d in b['days']:
				if d['date'] >= gen.rules_from(): on |= self.gloss.batch_words({'days': [d]})
		self.assertFalse(gen.NOWORDS & on)

	def test_key(self):
		self.assertEqual(self.gloss.key('Straße'), 'STRASSE')
		self.assertEqual(self.gloss.key('GRÖẞE'), 'GRÖSSE')
		self.assertEqual(self.gloss.key('Bär'), 'BÄR')

	def test_meaning(self):
		m = self.gloss.meaning
		self.assertEqual(m(self.sense('Gebäude', '2', ['colloquial', 'figurative', 'transitive'])),
			'[2] umgangssprachlich, übertragen: Gebäude')
		self.assertEqual(m(self.sense(['Teil', 'Unterseite eines Schiffs'], '4a')), '[4a] Unterseite eines Schiffs')
		self.assertEqual(m(self.sense('Frucht der Pflanze,^([1]) die wie unter ^([2]) gilt;')),
			'[1] Frucht der Pflanze, die wie unter [2] gilt')
		for t in ('vulgar', 'impolite', 'no-gloss'): self.assertIsNone(m(self.sense('x', tags=[t])), t)
		self.assertIsNone(m(self.sense('x', raw=['beleidigend'])))
		self.assertIsNone(m(self.sense('x', raw=['derb'])))
		self.assertEqual(m(self.sense('x', raw=['Lederbearbeitung'])), '[1] x')
		self.assertIsNone(m(self.sense('x', tags=['derogatory'])))
		self.assertEqual(m(self.sense('x', tags=['derogatory']), last=True), '[1] abwertend: x')
		# derogatory by the text alone: out too, and no second label when it is the last
		self.assertIsNone(m(self.sense('abwertend für ein Getränk', '2', ['casual'])))
		self.assertEqual(m(self.sense('abwertende Bezeichnung für x', '2', ['casual']), last=True),
			'[2] salopp: abwertende Bezeichnung für x')
		self.assertEqual(m(self.sense('Szene, ein abwertender Vorgang', '3')), '[3] Szene, ein abwertender Vorgang')
		long = m(self.sense('wort ' * 60, ''))
		self.assertTrue(len(long) <= self.gloss.MAX_CHARS and long.endswith('wort…'), long)

	def test_explain(self):
		ex = self.gloss.explain
		haus = {'word': 'Haus', 'pos_title': 'Substantiv', 'senses': [self.sense(f'b{i}', str(i)) for i in range(1, 7)]}
		form = {'word': 'Häuser', 'pos_title': 'Deklinierte Form', 'senses': [self.sense('Plural', '', form='Haus')]}
		hau = {'word': 'Haus', 'pos_title': 'Deklinierte Form', 'senses': [self.sense('Genitiv', '', form='Hau')]}
		self.assertEqual(ex([form], {'Haus': [haus]}), ([['Haus', 'Substantiv', ['[1] b1', '[2] b2', '[3] b3', '[4] b4']]], 'base'))
		# an own entry wins over a form-of line of the same word
		self.assertEqual(ex([haus, hau], {'Hau': [haus]})[1], 'own')
		self.assertEqual(ex([], {}), (None, 'none'))
		# derogatory only when nothing else; vulgar never
		mies = {'word': 'mies', 'pos_title': 'Adjektiv', 'senses': [self.sense('schlecht', tags=['derogatory'])]}
		self.assertEqual(ex([mies], {})[0], [['mies', 'Adjektiv', ['[1] abwertend: schlecht']]])
		both = dict(mies, senses=mies['senses'] + [self.sense('gut', '2')])
		self.assertEqual(ex([both], {})[0], [['mies', 'Adjektiv', ['[1] abwertend: schlecht', '[2] gut']]])   # the entry's first
		late = dict(mies, senses=[self.sense('gut'), self.sense('schlecht', '2', ['derogatory'])])
		self.assertEqual(ex([late], {})[0], [['mies', 'Adjektiv', ['[1] gut']]])
		self.assertEqual(ex([dict(mies, senses=[self.sense('x', tags=['vulgar'])])], {}), (None, 'none'))
		self.assertEqual(len(ex([haus] * 5, {})[0]), self.gloss.MAX_ENTRIES)

	def test_explain_hidden_noun(self):
		ex = self.gloss.explain
		e = lambda w, pos, title, *ss: {'word': w, 'pos': pos, 'pos_title': title, 'senses': list(ss)}
		form = e('Gurken', 'noun', 'Deklinierte Form', self.sense('Plural', '', form='Gurke'))
		gurke = e('Gurke', 'noun', 'Substantiv', self.sense('Gemüse'))
		slow, plain = (e('gurken', 'verb', 'Verb', self.sense('langsam fahren', tags=t)) for t in (['colloquial'], []))
		names = lambda es, base: [x[0] for x in ex(es, base)[0]]
		self.assertEqual(names([slow, form], {'Gurke': [gurke]}), ['Gurke', 'gurken'])      # every own meaning labelled
		self.assertEqual(names([plain, form], {'Gurke': [gurke]}), ['gurken', 'Gurke'])
		# a verb stays hidden behind an own entry, and a noun with derogatory meanings only
		self.assertEqual(names([plain, form], {'Gurke': [dict(gurke, pos='verb')]}), ['gurken'])
		low = e('Gurke', 'noun', 'Substantiv', self.sense('Person', tags=['derogatory']))
		self.assertEqual(names([plain, form], {'Gurke': [low]}), ['gurken'])

	def test_explain_same_kind(self):
		# a verb's form is explained by the verb, not by the adjective of the same letters (BEFIEL: befallen)
		e = lambda w, pos, *ss: {'word': w, 'pos': pos, 'pos_title': pos, 'senses': list(ss)}
		base = {'befallen': [e('befallen', 'adj', self.sense('betroffen')), e('befallen', 'verb', self.sense('treffen'))]}
		kinds = lambda pos, base=base: [x[1] for x in self.gloss.explain([e('befiel', pos, self.sense('Form', '', form='befallen'))], base)[0]]
		self.assertEqual(kinds('verb'), ['verb'])
		self.assertEqual(kinds('unknown'), ['adj', 'verb'])
		self.assertEqual(kinds('noun'), ['adj', 'verb'])      # none of its kind: all

	def test_headings_and_marks(self):
		own = lambda *ss: self.gloss.own({'word': 'x', 'senses': list(ss)})
		self.assertEqual(own(self.sense('Namibia:', ''), self.sense('Hund'), self.sense('Tier', '2')), ['[1] Namibia: Hund', '[2] Tier'])
		# another part of the page is no meaning
		self.assertEqual(own(self.sense('Hund'), self.sense('Verzeichnis:Deutsch/Tiere', '')), ['[1] Hund'])
		self.assertEqual(own(self.sense('Ähnliche Wörter (Deutsch): :Anagramme: Sirs', '')), [])
		self.assertEqual(own(self.sense('Plural 1:', ''), self.sense('Hund'), self.sense('österreichisch:', '2')), ['[1] Hund'])
		self.assertEqual(own(self.sense('Plural »Bänder«:', ''), self.sense('Streifen'), self.sense('Plural »Bande«:', ''), self.sense('Bindung', '2')), ['[1] Streifen', '[2] Bindung'])
		for a, b in (('allgemein, : Gift', 'allgemein: Gift'), ('Pflanzen, , oft', 'Pflanzen, oft'), ('Barsch , ein Fisch', 'Barsch, ein Fisch'),
			(', an', 'an'), ('ausrasten_([1])', 'ausrasten'), ('( Bart-) Haar', '(Bart-) Haar'), ('Gegenteil einer )', 'Gegenteil einer)'), ('gemäß 8601;; Tag', 'gemäß 8601; Tag'), ('14:30, 3:2', '14:30, 3:2')): self.assertEqual(self.gloss.clean(a), b)

	def test_typos(self):
		import tempfile
		g = self.gloss
		def rows(text):
			with tempfile.TemporaryDirectory() as d:
				fn = os.path.join(d, 't.txt')
				with open(fn, 'w', encoding='utf-8') as f: f.write(text)
				return g.typos(fn)
		def mended(text, *es):
			g.mend(list(es), rows(text)['x'])
			return [m for e in es for m in g.own(e)]
		e = lambda *ss, title='Substantiv': {'word': 'x', 'pos_title': title, 'senses': list(ss)}
		self.assertEqual(mended('# c\nx\tdass ma\tdass man\n', e(self.sense('dass ma wettet', tags=['rare']))), ['[1] selten: dass man wettet'])
		empty = {'sense_index': '1', 'tags': ['no-gloss']}      # the dump has them last
		self.assertEqual(mended('x\t[1]\tdünne Schnur\nx\t[4]\t-\n', e(self.sense('Maß', '3'), self.sense('c', '4'), empty)), ['[1] dünne Schnur', '[3] Maß'])
		# a heading further down stays over its own meaning, not over the first
		heads = e(self.sense('Namibia:', ''), self.sense('a'), self.sense('Schweiz:', ''), self.sense('b', '2'))
		self.assertEqual(mended('x\t[1]\tc\n', heads), ['[1] Namibia: c', '[2] Schweiz: b'])
		# a line that is one meaning's whole text means that one, not the longer one it also stands in
		self.assertEqual(mended('x\tmit haben\t-\n', e(self.sense('mit haben'), self.sense('mit haben oder sein', '2'))), ['[2] mit haben oder sein'])
		two = lambda: (e(self.sense('a')), e(self.sense('b'), title='Verb'))
		self.assertEqual(mended('x/Verb\t[1]\tc\n', *two()), ['[1] a', '[1] c'])
		self.assertEqual(mended('x/1\t[1]\tc\n', *two()), ['[1] c', '[1] b'])
		self.assertEqual(mended('x\t[1]\tc\n', e(self.sense('a'), self.sense('Gebrauch'), self.sense('b', '2'))), ['[1] c', '[2] b'])
		# the kind of word
		es = two(); g.mend(list(es), rows('x/Verb\t=\tAdjektiv\n')['x'])
		self.assertEqual([x['pos_title'] for x in es], ['Substantiv', 'Adjektiv'])
		with self.assertRaises(SystemExit): g.mend(list(two()), rows('x\t=\tAdjektiv\n')['x'])
		# a line that fits no meaning, or two, stops the run
		for bad in ('x\tfehlt\tda\n', 'x\t[1]\tc\n', 'x/Adjektiv\ta\tc\n'):
			with self.assertRaises(SystemExit, msg=bad): mended(bad, *two())
		for bad in ('x\ta\n', 'x\ta\t\n', 'x\t[1]\t' + 'c' * 201 + '\n'):
			with self.assertRaises(SystemExit, msg=bad): rows(bad)

	def test_fixes_order(self):
		res = lambda: {'ZACKEN': [['zacken', 'Verb', ['x']], ['Zacke', 'Substantiv', ['y']]]}
		a = res(); self.gloss.apply_fixes(a, {'ZACKEN': '^Zacke'}, DATA)
		self.assertEqual([e[0] for e in a['ZACKEN']], ['Zacke', 'zacken'])
		a = res(); self.gloss.apply_fixes(a, {'ZACKEN': '~Zacke/Substantiv'}, DATA)
		self.assertEqual([e[0] for e in a['ZACKEN']], ['zacken'])
		with self.assertRaises(SystemExit): self.gloss.apply_fixes(res(), {'ZACKEN': '~Haus'}, DATA)
		three = {'ZACKEN': [['a', 'Verb', ['x']], ['b', 'Verb', ['y']], ['c', 'Verb', ['z']]]}
		self.gloss.apply_fixes(three, {'ZACKEN': '^b ^c'}, DATA)
		self.assertEqual([e[0] for e in three['ZACKEN']], ['b', 'c', 'a'])
		bars = lambda: {'BARS': [['Bar', 'Substantiv', ['Druck']], ['Bar', 'Substantiv', ['Lokal']]]}
		a = bars(); self.gloss.apply_fixes(a, {'BARS': '^Bar/2'}, DATA)
		self.assertEqual([e[2][0] for e in a['BARS']], ['Lokal', 'Druck'])
		with self.assertRaises(SystemExit): self.gloss.apply_fixes(bars(), {'BARS': '^Bar/3'}, DATA)

	def test_index(self):
		# the dump's German lines by key, in the dump's order; made anew when the dump changes
		import gzip, json, tempfile
		d = tempfile.mkdtemp()
		path = os.path.join(d, 'dump.jsonl.gz')
		def dump(entries):
			with gzip.open(path, 'wt', encoding='utf-8') as f:
				for e in entries: f.write(json.dumps(e, ensure_ascii=False) + '\n')
		e = lambda w, lang='de', n=1: {'word': w, 'lang_code': lang, 'n': n}
		dump([e('Straße'), e('Strasse', n=2), e('Straße', 'en'), e('Haus'), e('Straße', n=3)])
		ix = self.gloss.Index(path)
		got = lambda k, w=None: [json.loads(l)['n'] for l in ix.lines(k, w)]
		self.assertEqual(got('STRASSE'), [1, 2, 3])
		self.assertEqual(got('STRASSE', 'Straße'), [1, 3])
		self.assertEqual(got('BAUM'), [])
		dump([e('Baum')])
		self.assertEqual([json.loads(l)['word'] for l in self.gloss.Index(path).lines('BAUM')], ['Baum'])

	@unittest.skipUnless(os.path.exists(os.path.join(DATA, 'dewiktionary-2026-11-01.jsonl.gz')), 'no Wiktionary dump')
	def test_batch_coverage_and_same_bytes(self):
		# the batch of 2026-12-12 by the rules: nearly every target, most bonus words; a second run
		# gives the files in puzzles/ byte for byte
		import json, shutil, tempfile
		out = tempfile.mkdtemp()
		puz = os.path.join(HERE, '..', 'puzzles')
		for f in os.listdir(puz): shutil.copy(os.path.join(puz, f), out)
		for f in os.listdir(out):
			if f.startswith('gloss-'): os.remove(os.path.join(out, f))
		self.gloss.run(out, DATA)
		for f in sorted(os.listdir(puz)):
			with open(os.path.join(puz, f), 'rb') as x, open(os.path.join(out, f), 'rb') as y:
				self.assertEqual(x.read(), y.read(), f)
		b = json.load(open(os.path.join(puz, 'batch-2026-12-12.json'), encoding='utf-8'))
		g = json.load(open(os.path.join(puz, 'gloss-2026-12-12.json'), encoding='utf-8'))['words']
		T = {w for d in b['days'] for w in d['targets']}
		B = {w for d in b['days'] for w in d['bonus']} - T
		self.assertGreaterEqual(sum(1 for w in T if g[w]) / len(T), 0.99)
		self.assertGreaterEqual(sum(1 for w in B if g[w]) / len(B), 0.75)


class Preview(unittest.TestCase):
	"""gen/preview.py: fresh boards apart from puzzles/, a site copy, the server"""
	PUZZLES = os.path.join(HERE, '..', 'puzzles')

	def snapshot(self):
		import hashlib
		return {fn: hashlib.sha1(open(os.path.join(self.PUZZLES, fn), 'rb').read()).hexdigest()
			for fn in sorted(os.listdir(self.PUZZLES))}

	def test_boards_and_site(self):
		import datetime, json, tempfile, hunbonus, preview
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		before = self.snapshot()
		tries, gen.MAX_TRIES = gen.MAX_TRIES, 150
		try:
			today = datetime.date(2027, 3, 2)
			batch = preview.make_batch(2, 7, self.PUZZLES, today=today, log=lambda s: None)
			again = preview.make_batch(2, 7, self.PUZZLES, today=today, log=lambda s: None)
		finally:
			gen.MAX_TRIES = tries
		self.assertEqual([d['date'] for d in batch['days']], ['2027-03-01', '2027-03-02'])
		self.assertEqual([d['id'] for d in batch['days']], [d['id'] for d in again['days']])   # a seed, the same boards
		avoid, pairs = preview.used(self.PUZZLES)
		for d in batch['days']:
			self.assertNotIn(d['headline'], avoid)             # no real day's headline shown early
			self.assertFalse(gen.pairs_of(d['theme']['words']) & pairs)
		srv = tempfile.mkdtemp()
		site = preview.write_site(srv, batch)
		site = preview.write_site(srv, batch)                  # a second run replaces the first
		self.assertEqual(sorted(os.listdir(srv)), ['wortnest'])
		idx = json.load(open(os.path.join(site, 'puzzles', 'index.json'), encoding='utf-8'))
		self.assertEqual(idx['batches'], [{'file': 'batch-2027-03-01.json', 'start': '2027-03-01', 'days': 2}])
		self.assertEqual(sorted(os.listdir(os.path.join(site, 'puzzles'))), ['batch-2027-03-01.json', 'index.json'])
		# not archived: the worker runs as "dev", network first, so a new board shows on reload
		self.assertIn("'$Format:%h$'", open(os.path.join(site, 'sw.js'), encoding='utf-8').read())
		for f in ('index.html', 'src/ui/app.js', 'src/ui/debug.js', 'icons/icon-192.png'):
			self.assertTrue(os.path.isfile(os.path.join(site, f)), f)
		# the recorder: in the copy only, before the page's script; the repository's page has none
		html = open(os.path.join(site, 'index.html'), encoding='utf-8').read()
		self.assertIn('<script src="preview-record.js"></script>\n' + preview.APP_TAG, html)
		self.assertIn(preview.RECORD_PATH, open(os.path.join(site, 'preview-record.js'), encoding='utf-8').read())
		self.assertNotIn('preview-record', open(os.path.join(HERE, '..', 'index.html'), encoding='utf-8').read())
		self.assertEqual(self.snapshot(), before)               # puzzles/ untouched
		# --show: a recorded game on a preview board, word by word; games on other boards left out
		boards = os.path.join(srv, 'boards.json'); record = os.path.join(srv, 'record.json')
		preview.remember(boards, batch)
		d = batch['days'][1]; w = sorted(d['targets'])[0]
		json.dump({'games': [{'puzzle': 'b00000000000', 'events': []}, {'puzzle': d['id'], 'startedAt': '2027-03-02T10:00:00Z',
			'events': [{'t': 0, 'ty': 'start'}, {'t': 4200, 'ty': 'word', 'w': w, 'res': 'target', 'path': [0, 1, 2, 3]},
				{'t': 9000, 'ty': 'hint', 'w': w, 'k': 1}]}], 'current': {}}, open(record, 'w', encoding='utf-8'))
		text = preview.show(preview.fetch_json(1, preview.RECORD_PATH, record), preview.fetch_json(1, preview.BOARDS_PATH, boards))
		self.assertTrue(text.startswith(f"2027-03-02 {d['id']}"), text)
		self.assertIn(f'0:04  {w}', text)
		self.assertIn('0:09  hint', text)
		self.assertNotIn(f' {w} ', text.split('not found:')[1] + ' ')
		self.assertNotIn('b00000000000', text)

	def test_kopfnuss(self):
		"""--kopfnuss 3.3,3.5: a Kopfnuss on each day, each near its aim, rare words no real batch uses, their
		meanings in a gloss file of the copy; the aims not printed while it runs, --show names them"""
		import datetime, json, tempfile, hunbonus, preview
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		tries, gen.MAX_TRIES, kn_tries, aim = gen.MAX_TRIES, 150, gen.KN_TRIES, gen.KN_AIM
		said = []
		try:
			gen.KN_TRIES = 30000
			batch = preview.make_batch(2, 7, self.PUZZLES, today=datetime.date(2027, 3, 2), log=lambda s: None)
			aimed, meant = preview.add_kopfnuesse(batch, [3.3, 3.5], self.PUZZLES, DATA, 8, said.append)
		finally:
			gen.MAX_TRIES, gen.KN_TRIES = tries, kn_tries
			gen.kn_aim(aim)
		self.assertEqual(sorted(aimed.values()), [3.3, 3.5])
		taken = {d['kn']['rare'] for _, b in gen.batches(self.PUZZLES) for d in b['days'] if d.get('kn')}
		for d in batch['days']:
			k = d['kn']
			self.assertLessEqual(abs(gen.kn_mean(k['targets'], k['rare']) - aimed[k['id']]), gen.KN_BAND)
			self.assertNotIn(k['rare'], taken)
			self.assertTrue(meant[k['rare']])
		self.assertFalse(any('3.3' in s or '3.5' in s or 'Zipf' in s for s in said), said)
		# every word of the boards gets its meaning, as a real batch's gloss file has them, not only the rare words
		import gloss
		full = gloss.batch_gloss([batch], DATA)[0]
		self.assertEqual(set(full), gloss.batch_words(batch))
		for w in meant: self.assertEqual(full[w], meant[w], w)
		for d in batch['days']:
			self.assertGreater(sum(1 for w in d['targets'] if full[w]), len(d['targets']) // 2, d['date'])
		srv = tempfile.mkdtemp()
		site = preview.write_site(srv, batch, full)
		g = json.load(open(os.path.join(site, 'puzzles', 'gloss-2027-03-01.json'), encoding='utf-8'))
		self.assertEqual((g['kind'], g['batch'], g['words']), ('wortnest-gloss', 'batch-2027-03-01.json', full))
		boards = os.path.join(srv, 'boards.json'); record = os.path.join(srv, 'record.json')
		preview.remember(boards, batch, aimed)
		k = batch['days'][0]['kn']
		json.dump({'games': [{'puzzle': k['id'], 'startedAt': '2027-03-01T10:00:00Z', 'solved': True, 'final': 400000,
			'active': 420000, 'events': [{'t': 0, 'ty': 'start'}]}]}, open(record, 'w', encoding='utf-8'))
		text = preview.show(json.load(open(record)), json.load(open(boards)))
		self.assertIn(f"2027-03-01 Kopfnuss {k['id']}, solved, time 6:40", text)
		self.assertIn(f"rare word {k['rare']}, aimed at mean Zipf {aimed[k['id']]}", text)

	def test_server(self):
		import tempfile, threading, urllib.error, urllib.request, preview
		srv = tempfile.mkdtemp()
		os.makedirs(os.path.join(srv, 'wortnest', 'src'))
		open(os.path.join(srv, 'wortnest', 'src', 'a.js'), 'w').write('export {};\n')
		record = os.path.join(srv, 'record.json')
		s = preview.make_server(srv, 0, 'right', record)
		t = threading.Thread(target=s.serve_forever); t.start()
		base = f'http://127.0.0.1:{s.server_address[1]}'
		try:
			with urllib.request.urlopen(base + '/wortnest/src/a.js') as r:
				self.assertEqual(r.headers['Content-Type'], 'text/javascript')   # module scripts need it
				self.assertEqual(r.headers['Cache-Control'], 'no-cache')
			# the record: only from the page's own origin, only JSON
			post = lambda body, origin: urllib.request.urlopen(urllib.request.Request(base + preview.RECORD_PATH,
				data=body, method='POST', headers={'Origin': origin}))
			self.assertEqual(post(b'{"games": []}', base).status, 204)
			self.assertEqual(open(record).read(), '{"games": []}')
			# read back through the server: --show works from a shell with another temp folder
			port = s.server_address[1]
			self.assertEqual(preview.fetch_json(port, preview.RECORD_PATH, None), {'games': []})
			with self.assertRaises(urllib.error.HTTPError) as e: urllib.request.urlopen(base + preview.BOARDS_PATH)
			self.assertEqual(e.exception.code, 404)                  # no boards.json yet
			for body, origin, code in ((b'{"x": 1}', 'http://elsewhere.example', 403), (b'{"x": 1}', None, 403), (b'not json', base, 400)):
				with self.assertRaises(urllib.error.HTTPError) as e:
					post(body, origin) if origin else urllib.request.urlopen(urllib.request.Request(base + preview.RECORD_PATH, data=body, method='POST'))
				self.assertEqual(e.exception.code, code)
			self.assertEqual(open(record).read(), '{"games": []}')
			stop = lambda tok: urllib.request.urlopen(urllib.request.Request(base + preview.STOP_PATH, data=tok, method='POST'))
			with self.assertRaises(urllib.error.HTTPError) as e: stop(b'wrong')
			self.assertEqual(e.exception.code, 403)
			self.assertEqual(stop(b'right').status, 204)
			t.join(5)
			self.assertFalse(t.is_alive())
		finally:
			if t.is_alive(): s.shutdown()
			s.server_close()


def swapped(p):
	"""a target of board p (a day or a Kopfnuss) whose first two paths, swapped, order_paths() puts
	back, or None"""
	t = {w: x['paths'] for w, x in p['targets'].items()}
	for w in sorted(t):
		if len(t[w]) > 1:
			s = dict(t, **{w: [t[w][1], t[w][0]] + t[w][2:]})
			if gen.order_paths(s) == t: return w      # on a tie another target's paths may change instead
	return None


class Paths(unittest.TestCase):
	"""order_paths: the page shows a target's first path only, so the first paths keep the fewest
	lines; --repath orders a batch's boards"""

	def test_fewest_lines_first(self):
		# B's second path runs along A's lines: it goes first; C's two paths cost the same: kept as
		# they were; D has one path; ordered paths stay as they are
		t = {'A': [[0, 1, 2, 3]], 'B': [[8, 9, 10], [0, 1, 2], [12, 13, 14]], 'C': [[4, 5], [6, 7]], 'D': [[11, 15]]}
		o = gen.order_paths(t)
		self.assertEqual(o['B'], [[0, 1, 2], [8, 9, 10], [12, 13, 14]])
		self.assertEqual((o['A'], o['C'], o['D']), (t['A'], t['C'], t['D']))
		self.assertEqual(gen.order_paths(o), o)
		self.assertEqual(t['B'], [[8, 9, 10], [0, 1, 2], [12, 13, 14]], 'the argument is left as it was')

	def test_word_by_word(self):
		# past ORDER_MAX combinations each word in turn, until none changes: the same answer here
		t = {'A': [[0, 1, 2, 3]], 'B': [[8, 9, 10], [0, 1, 2]], 'C': [[12, 13], [3, 2]]}
		was, gen.ORDER_MAX = gen.ORDER_MAX, 1
		try:
			self.assertEqual(gen.order_paths(t), {'A': [[0, 1, 2, 3]], 'B': [[0, 1, 2], [8, 9, 10]], 'C': [[3, 2], [12, 13]]})
		finally:
			gen.ORDER_MAX = was

	def test_repath(self):
		# from the rules date on each board's paths back in order, its id and words unchanged; a day as
		# played keeps its order; --from before the rules date is refused
		import argparse, contextlib, io
		out, fn = served_copy(4)
		b = read_json(out, fn)
		hit = []
		for k, d in enumerate(b['days']):
			for p in (d, d['kn']):
				w = swapped(p)
				if w: p['targets'][w]['paths'][:2] = p['targets'][w]['paths'][1::-1]; hit.append((k, p is d, w))
		self.assertTrue([h for h in hit if h[0] >= 1], 'a board under the rules with a target to reorder')
		gen.write_json(os.path.join(out, fn), b, separators=(',', ':'))
		with contextlib.redirect_stdout(io.StringIO()) as said:
			gen.repath(argparse.Namespace(out=out, since=None))
		self.assertIn(f'wrote {fn}: {sum(1 for h in hit if h[0] >= 1)} boards reordered from {gen.rules_from()}', said.getvalue())
		after = read_json(out, fn)['days']
		for k, day, w in hit:
			p, q = (after[k], b['days'][k]) if day else (after[k]['kn'], b['days'][k]['kn'])
			self.assertEqual(p['targets'][w]['paths'], q['targets'][w]['paths'][1::-1] + q['targets'][w]['paths'][2:] if k else q['targets'][w]['paths'])
			self.assertEqual((p['id'], sorted(p['targets']), p['bonus']), (q['id'], sorted(q['targets']), q['bonus']))
		self.assertEqual(read_json(out, 'index.json')['batches'][0]['sha256'], {fn: sha256_of(out, fn)})
		with self.assertRaises(SystemExit) as e: gen.repath(argparse.Namespace(out=out, since=b['days'][0]['date']))
		self.assertRegex(str(e.exception.code), r'--repath: --from \S+ is before ')

	def test_kn_recent(self):
		# the targets of the Kopfnüsse within KN_RECENT days either side, rare words aside; not the
		# day's own, nor those still to be made, nor days without one; each time costs less the further off
		import datetime
		day = lambda n: str(datetime.date(2027, 1, 1) + datetime.timedelta(n))
		kn = lambda *ws: {'kn': {'rare': ws[0], 'targets': {w: {} for w in ws}}}
		r = gen.KN_RECENT
		days = [dict(kn('R0', 'OLD'), date=day(-r - 1)), dict(kn('R1', 'EDGE'), date=day(-r)), dict(kn('R2', 'OWN'), date=day(0)),
			dict(kn('R3', 'SKIP'), date=day(1)), {'date': day(2)}, dict(kn('R4', 'LATE', 'EDGE'), date=day(r)), dict(kn('R5', 'FAR'), date=day(r + 1))]
		cost = gen.kn_recent(days, day(0), {day(1)})
		self.assertEqual(set(cost), {'EDGE', 'LATE'})
		self.assertAlmostEqual(cost['LATE'], gen.KN_REPEAT / r)
		self.assertAlmostEqual(cost['EDGE'], 2 * gen.KN_REPEAT / r)      # twice a target: both times count
		self.assertAlmostEqual(gen.kn_recent(days, day(0))['SKIP'], gen.KN_REPEAT)      # the day after: in full

	def test_recent_costs_pick(self):
		"""kn.rs takes the board whose recent targets cost least: the pick of a search without any, its targets made
		recent, is passed over for one that has fewer of them (the rules loosened, so few tries give several boards)"""
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		todo = [(w, 7 + k) for k, w in enumerate([w for w in sorted(gen.LEX) if gen.rare_ok(w) and gen.rare_hidden(w)][:6])]
		loose = dict(KN_TRIES=6000, KN_LINES=19, KN_MAXLINES=24, KN_CAP=200, KN_TOP=900, KN_MAXCOMMON=3, KN_MAXCORE=9, KN_AIM=3.5, KN_BAND=1.5)
		was = {k: getattr(gen, k) for k in loose}
		for k, v in loose.items(): setattr(gen, k, v)
		try:
			free = gen.kn_search(todo, 4)
			own = {k: set(b['targets']) - {k[0]} for k, b in free.items() if b}
			again = gen.kn_search(todo, 4, {k: dict.fromkeys(ws, 1.0) for k, ws in own.items()})
		finally:
			for k, v in was.items(): setattr(gen, k, v)
		self.assertTrue(own)
		both = [len(ws & set(again[k]['targets'])) - len(ws) for k, ws in own.items()]
		self.assertTrue(all(n <= 0 for n in both)); self.assertLess(sum(both), 0)

	def test_paths4(self):
		# a line of four letters: one path, counted from both ends; a square: four; a star has none
		self.assertEqual(gen.paths4({(0, 1), (1, 2), (2, 3)}), 2)
		self.assertEqual(gen.paths4({(0, 1), (1, 5), (4, 5), (0, 4)}), 8)
		self.assertEqual(gen.paths4({(0, 5), (1, 5), (2, 5), (4, 5)}), 0)

	def test_openers(self):
		# AB frees its own line; BC and CB (read both ways) share theirs; a second path doesn't count
		self.assertEqual(gen.openers({'AB': [[0, 1]], 'BC': [[1, 2]], 'CB': [[2, 1], [2, 3]]}), 1)
		self.assertEqual(gen.openers({'ABC': [[0, 1, 2]], 'BC': [[1, 2]], 'CD': [[2, 3]]}), 2)

	def test_kn_apart(self):
		# a day's targets, from KN_APART_FROM on; before it nothing (the dates as played)
		import datetime
		first = datetime.date.fromisoformat(gen.KN_APART_FROM)
		d = lambda n: {'date': str(first + datetime.timedelta(n)), 'targets': {'EINS': {}, 'ZWEI': {}}}
		self.assertEqual(gen.kn_apart(d(0)), {'EINS', 'ZWEI'})
		self.assertEqual(gen.kn_apart(d(-1)), set())


class Cap(unittest.TestCase):
	def test_draft3_as_the_page(self):
		"""the page's expected time (src/core/timing.js) on the test fixture: 370.693 s at factor 1"""
		import json
		with open(os.path.join(HERE, '..', 'tests', 'fixtures', 'day-2026-11-26.json'), encoding='utf-8') as f:
			d = json.load(f)
		t = gen.draft3({tuple(e) for e in d['edges']}, {w: x['paths'] for w, x in d['targets'].items()})
		self.assertAlmostEqual(t, 370.693, places=2)
		self.assertGreater(t, gen.HARD_CAP, 'that day (2026-11-26) was one past the cap')


class Check(unittest.TestCase):
	"""gen/check.py on a copy of the served batch cut to its first days, broken one way at a time:
	each break its message and exit 1. check.py runs in this process with gen.load stubbed (the
	lexicon is loaded already). No word is named here: players read this repository."""
	PUZZLES = os.path.join(HERE, '..', 'puzzles')
	DAYS = 20

	@classmethod
	def setUpClass(cls):
		import json
		idx = json.load(open(os.path.join(cls.PUZZLES, 'index.json'), encoding='utf-8'))
		cls.entry = idx['batches'][0]
		b = json.load(open(os.path.join(cls.PUZZLES, cls.entry['file']), encoding='utf-8'))
		# from the day before the first special day on (the day before the rules date where that is
		# earlier): days as played before and after each rule's own first day, the others under the rules
		# and at least to the first special day under today's rules, for test_special
		k = min(first_day(b), max(0, sum(d['date'] < gen.SPECIAL_FROM for d in b['days']) - 1))
		even = next(n for n, d in enumerate(b['days']) if d.get('special') and d['date'] >= max(gen.SPECIAL_EVEN_FROM, gen.rules_from()))
		cls.DAYS = max(cls.DAYS, even + 2 - k)
		b['days'] = b['days'][k:][:cls.DAYS]
		b['start'] = cls.entry['start'] = b['days'][0]['date']
		cls.batch = b
		cls.old = read_json(cls.PUZZLES, cls.entry['file'])['days'][:first_day(b) + 5]
		cls.gloss = json.load(open(os.path.join(cls.PUZZLES, cls.entry['gloss']), encoding='utf-8'))
		cls.ruled = [k for k, d in enumerate(b['days']) if d['date'] >= gen.rules_from()]

	def copy(self):
		"""(batch, index, gloss) to break, deep copies"""
		import copy
		idx = {'v': 1, 'batches': [dict({k: v for k, v in self.entry.items() if k != 'sha256'}, days=self.DAYS)]}
		return copy.deepcopy(self.batch), idx, copy.deepcopy(self.gloss)

	def run_check(self, batch, idx, gloss, extra=(), more=None):
		"""check.py --puzzles <a temp folder with these> -> (exit code, output)"""
		import contextlib, io, json, runpy, shutil, tempfile
		d = tempfile.mkdtemp()
		files = dict(more or {}, **{self.entry['file']: batch, 'index.json': idx})
		if gloss is not None: files[self.entry['gloss']] = gloss
		try:
			for fn, x in files.items():
				with open(os.path.join(d, fn), 'w', encoding='utf-8') as f: json.dump(x, f, ensure_ascii=False)
			# an entry without sums gets those of the files as written (a test that breaks them sets its own)
			for i in idx['batches']:
				if 'sha256' not in i:
					i['sha256'] = {f: sha256_of(d, f) for f in (i['file'], i.get('gloss')) if f and os.path.exists(os.path.join(d, f))}
			with open(os.path.join(d, 'index.json'), 'w', encoding='utf-8') as f: json.dump(idx, f, ensure_ascii=False)
			argv, load, buf = sys.argv, gen.load, io.StringIO()
			sys.argv = ['check.py', '--puzzles', d, '--data', DATA] + list(extra)
			gen.load = lambda data: None
			try:
				with contextlib.redirect_stdout(buf):
					try:
						runpy.run_path(os.path.join(HERE, 'check.py'), run_name='__main__')
						code = 0
					except SystemExit as e:
						code = e.code
			finally:
				sys.argv, gen.load = argv, load
			return code, buf.getvalue()
		finally:
			shutil.rmtree(d)

	def broken(self, regex, b, idx, g, **kw):
		code, out = self.run_check(b, idx, g, **kw)
		self.assertEqual(code, 1, out)
		self.assertRegex(out, regex)
		self.assertIn('check: FAILED', out)

	def test_ok(self):
		code, out = self.run_check(*self.copy())
		self.assertEqual(code, 0, out)
		self.assertIn(f"{self.entry['file']}: {self.DAYS} days checked ({self.ruled[0]} as played", out)
		self.assertIn(f"{self.DAYS} Kopfnüsse checked", out)

	def test_days(self):
		k, j = self.ruled[1], self.ruled[2]
		b, idx, g = self.copy(); b['days'][k]['date'] = b['days'][j]['date']
		self.broken(rf'day {k} of the batch should be', b, idx, g)
		# the cap: a day with its Kopfnuss's board (hard by the rules) is over it
		b, idx, g = self.copy(); d = b['days'][k]
		d['edges'], d['targets'] = d['kn']['edges'], d['kn']['targets']
		self.broken(rf"{d['date']}: expected \d+ s, over the cap of {gen.HARD_CAP} s", b, idx, g)

	def test_paths_order(self):
		# a board under the rules whose paths order_paths() would reorder: a day's, a Kopfnuss's
		for kind in ('day', 'kn'):
			b, idx, g = self.copy()
			k = next(k for k in self.ruled if swapped(b['days'][k] if kind == 'day' else b['days'][k]['kn']))
			p = b['days'][k] if kind == 'day' else b['days'][k]['kn']
			w = swapped(p); p['targets'][w]['paths'][:2] = p['targets'][w]['paths'][1::-1]
			self.broken(rf"{b['days'][k]['date']}{' Kopfnuss' if kind == 'kn' else ''}: paths not in the order", b, idx, g)

	def test_headlines_and_themes(self):
		plain = [k for k in self.ruled if not self.batch['days'][k].get('easy') and not self.batch['days'][k].get('special')]
		k, j = plain[1], plain[0]
		b, idx, g = self.copy(); b['days'][k]['headline'] = b['days'][j]['headline']
		self.broken(r'headline \S+ again \(first ', b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['theme'] = b['days'][j]['theme']
		self.broken(r'theme pair \S+\+\S+ again \(first ', b, idx, g)
		b, idx, g = self.copy(); del b['days'][k]['theme']
		self.broken(rf"{b['days'][k]['date']}: no theme", b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['theme']['group'] = 'Keine solche Gruppe'
		self.broken(r'theme group Keine solche Gruppe not in themes.txt', b, idx, g)
		b, idx, g = self.copy(); th = b['days'][k]['theme']; th['words'] = th['words'][:1]
		self.broken(r'not 2-3 of its words as targets', b, idx, g)
		# a third word of its group among the targets, not recorded (no day of the copy need have three)
		b, idx, g = self.copy(); d = b['days'][k]; d['theme']['words'] = d['theme']['words'][:2]
		more = next(w for n, _, ws in gen.THEMES if n == d['theme']['group'] for w in ws if w not in d['targets'])
		d['targets'][more] = dict(next(iter(d['targets'].values())))
		self.broken(r'recorded .*, the board has more of its words', b, idx, g)
		# an easy day's headline needs its two parts as targets
		b, idx, g = self.copy(); d = b['days'][k]
		d['easy'] = True; d['headline'] = next(w for w in sorted(d['targets']) if not gen.split_compound(w))
		self.broken(r'headline \S+ without its parts', b, idx, g)

	def test_special(self):
		# a special day (specials.txt) by its own rules; its rule constants turned up or down here
		sp = [k for k, d in enumerate(self.batch['days']) if d.get('special')]
		even = [k for k in sp if self.batch['days'][k]['date'] >= max(gen.SPECIAL_EVEN_FROM, gen.rules_from())]
		self.assertTrue(even and even[0] > sp[0], 'a special day before SPECIAL_EVEN_FROM and one from it and the rules date on in the copy')
		k, j = even[0], sp[0]
		day, name = self.batch['days'][k]['date'], self.batch['days'][k]['special']['name']
		b, idx, g = self.copy(); del b['days'][k]['special']
		self.broken(rf'{day}: {name} without its special board', b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['special']['name'] = 'Kein Tag'
		self.broken(rf"{day}: special .* is not specials.txt's day", b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['theme']['group'] = 'Kein Tag'
		self.broken(rf"{day}: theme group Kein Tag, not the special day's", b, idx, g)
		b, idx, g = self.copy(); th = b['days'][k]['theme']; th['words'] = th['words'][1:]
		self.broken(rf'{day}: theme .*: the day words on the board that count are', b, idx, g)
		b, idx, g = self.copy(); d = b['days'][k]; d['headline'] = min(d['targets'], key=len)
		self.broken(rf'{day}: headline \S+: not the longest target', b, idx, g)
		b, idx, g = self.copy(); b['days'][j]['theme']['words'] = b['days'][k]['theme']['words']
		self.broken(r'theme pair \S+\+\S+ again \(first .*, a special day within', b, idx, g)
		for const, value, regex in (('SPECIAL_TIME', (10 ** 6, 10 ** 6), rf"{day}: expected \d+ s, not a special day's"), ('SPECIAL_LINES', 1, rf'{day}: \d+ lines'),
				('SPECIAL_OWN', 99, rf'{day}: \d day words, \d own: not'), ('KN_SPECIAL', 99, rf"{day} Kopfnuss: fewer than 99 of {name}'s words")):
			old = getattr(gen, const); setattr(gen, const, value)
			try:
				self.broken(regex, *self.copy())
			finally:
				setattr(gen, const, old)

	def test_paths(self):
		# from KN_PATHS_FROM on a Kopfnuss over the limit fails, a day before it stays as played
		self.assertTrue(self.batch['days'][0]['date'] < gen.KN_PATHS_FROM <= self.batch['days'][-1]['date'])
		old = gen.KN_PATHS; gen.KN_PATHS = 1
		try:
			b, idx, g = self.copy()
			day = next(d['date'] for d in b['days'] if d['date'] >= max(gen.KN_PATHS_FROM, gen.rules_from()))
			self.broken(rf'{day} Kopfnuss: \d+ 4-letter paths, 1 or more', b, idx, g)
			gen.KN_PATHS_FROM, was = '9999-12-31', gen.KN_PATHS_FROM
			try: self.assertRaises(AssertionError, self.broken, r'4-letter paths', *self.copy())
			finally: gen.KN_PATHS_FROM = was
		finally:
			gen.KN_PATHS = old

	def test_bonusonly_are_words(self):
		# a word moved from known.txt to bonusonly.txt stays a word only through the lexicon or allow.txt
		# (36 were lost so, 2.6 to 2.8); two never were one
		self.assertEqual({w for w in gen.STOP if len(w) >= 4 and w not in gen.LEX and not gen.bad(w)}, {'KIRCH', 'KINDERHOSPIZ'})

	def test_openers(self):
		# from KN_OPENERS_FROM on a Kopfnuss with too few openers fails, a day before it stays as played
		self.assertTrue(self.batch['days'][0]['date'] < gen.KN_OPENERS_FROM <= self.batch['days'][-1]['date'])
		old = gen.KN_OPENERS; gen.KN_OPENERS = 17
		try:
			b, idx, g = self.copy()
			day = next(d['date'] for d in b['days'] if d['date'] >= max(gen.KN_OPENERS_FROM, gen.rules_from()))
			self.broken(rf'{day} Kopfnuss: \d+ targets free a line when found first, under 17', b, idx, g)
			gen.KN_OPENERS_FROM, was = '9999-12-31', gen.KN_OPENERS_FROM
			try: self.assertRaises(AssertionError, self.broken, r'free a line', *self.copy())
			finally: gen.KN_OPENERS_FROM = was
		finally:
			gen.KN_OPENERS = old

	def test_apart(self):
		# from KN_APART_FROM on no word is a target on both boards of a date (the Kopfnuss's rare word aside);
		# the days before stay as played (test_ok passes with the copy's days before it)
		self.assertTrue(self.batch['days'][0]['date'] < gen.KN_APART_FROM <= self.batch['days'][-1]['date'])
		k = next(k for k in self.ruled if self.batch['days'][k]['date'] >= gen.KN_APART_FROM)
		b, idx, g = self.copy(); d = b['days'][k]
		w = next(w for w in sorted(d['kn']['targets']) if w != d['kn']['rare'])
		d['targets'][w] = d['kn']['targets'][w]
		self.broken(rf"{d['date']} Kopfnuss: 1 targets of its day's board too", b, idx, g)

	def test_words(self):
		k = self.ruled[0]
		stop = min(gen.STOP)
		for word, regex in ((stop, r'is on bonusonly.txt'), (min(gen.DAYOUT), r'is on notondays.txt'), ('QXQXQ', r'QXQXQ not in the lexicon')):
			b, idx, g = self.copy(); t = b['days'][k]['targets']
			t[word] = dict(next(iter(t.values())))            # a real target's paths: the cap check reads them
			self.broken(regex, b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['bonus'].append('NAZIS')
		self.broken(r'NAZIS matches disallow.txt', b, idx, g)
		# allow.txt: a sailing word that turned into a target
		b, idx, g = self.copy()
		gen.TARGET.add('BETING')
		try:
			self.broken(r'allow list: BETING is not a bonus word', b, idx, g)
		finally:
			gen.TARGET.discard('BETING')

	def test_index_and_gloss(self):
		import copy, datetime
		f = self.entry['file']
		b, idx, g = self.copy(); idx['batches'][0]['days'] += 1
		self.broken(rf'index.json: {f} has {self.DAYS} days, not {self.DAYS + 1}', b, idx, g)
		b, idx, g = self.copy()
		self.broken(r'index.json lists .*, the folder has', b, idx, g, more={'batch-2099-01-01.json': b})
		# a second batch that starts inside the first
		b, idx, g = self.copy(); b2 = copy.deepcopy(b)
		b2['start'] = b['days'][3]['date']
		for d in b2['days']: d['date'] = str(datetime.date.fromisoformat(d['date']) + datetime.timedelta(3))
		fn2 = f"batch-{b2['start']}.json"
		idx['batches'].append({'file': fn2, 'start': b2['start'], 'days': self.DAYS, 'gloss': self.entry['gloss']})
		self.broken(rf'index.json: {fn2} starts {b2["start"]}, the batch before ends', b, idx, g, more={fn2: b2})
		b, idx, g = self.copy(); del idx['batches'][0]['gloss']
		self.broken(rf'index.json: {f} has no gloss file', b, idx, g)
		b, idx, g = self.copy()
		self.broken(rf"{f}'s gloss file \S+ is missing", b, idx, None)
		b, idx, g = self.copy(); g['batch'] = 'batch-2099-01-01.json'
		self.broken(rf'not the gloss file of {f}', b, idx, g)
		b, idx, g = self.copy(); del g['words'][sorted(b['days'][1]['bonus'])[0]]
		self.broken(rf'1 words of {f} missing', b, idx, g)
		b, idx, g = self.copy(); g['pad'] = os.urandom(800 * 1024).hex()
		self.broken(r'KiB gzip, over 512 KiB', b, idx, g)

	def test_sums(self):
		# the sha256 the service worker compares: each file's, of its bytes, nothing else named
		import hashlib, json
		f, gn = self.entry['file'], self.entry['gloss']
		real = lambda x: hashlib.sha256(json.dumps(x, ensure_ascii=False).encode()).hexdigest()
		b, idx, g = self.copy(); idx['batches'][0]['sha256'] = {f: '0' * 64, gn: real(g)}
		self.broken(rf"index.json: {f}'s sha256 of {f} is off \(gen/gloss.py --sha256\)", b, idx, g)
		b, idx, g = self.copy(); b['days'][0]['seed'] = -1; idx['batches'][0]['sha256'] = {f: real(self.batch), gn: real(g)}
		self.broken(rf"sha256 of {f} is off", b, idx, g)
		b, idx, g = self.copy(); idx['batches'][0]['sha256'] = {f: real(b)}
		self.broken(rf"index.json: {f}'s sha256 of {gn} is missing", b, idx, g)
		b, idx, g = self.copy(); idx['batches'][0]['sha256'] = {f: real(b), gn: real(g), 'batch-2099-01-01.json': '0' * 64}
		self.broken(r"sha256 names other files: \['batch-2099-01-01.json'\]", b, idx, g)
		b, idx, g = self.copy(); idx['batches'][0]['sha256'] = {f: real(b), gn: real(g)}
		code, out = self.run_check(b, idx, g)
		self.assertEqual(code, 0, out)

	def test_kopfnuss(self):
		k = self.ruled[0]
		tag = f"{self.batch['days'][k]['date']} Kopfnuss"
		b, idx, g = self.copy(); del b['days'][k]['kn']
		self.broken(rf'{tag}: none \(gen.py --kopfnuss\)', b, idx, g)
		b, idx, g = self.copy(); b['days'][k]['kn']['id'] = 'b00000000000'
		self.broken(rf"{tag}: id is not the board's", b, idx, g)
		b, idx, g = self.copy(); kn = b['days'][k]['kn']
		del kn['targets'][next(w for w in sorted(kn['targets']) if w != kn['rare'])]
		self.broken(rf'{tag}: targets or lines are not what the board traces', b, idx, g)
		b, idx, g = self.copy(); kn = b['days'][k]['kn']
		kn['rare'] = next(w for w in sorted(kn['targets']) if w != kn['rare'])
		self.broken(rf'{tag}: \S+ is no rare word by the rules', b, idx, g)
		b, idx, g = self.copy(); g['words'][b['days'][k]['kn']['rare']] = None
		self.broken(rf'{tag}: \S+ without a usable meaning', b, idx, g)
		b, idx, g = self.copy(); del g['words'][sorted(b['days'][k]['kn']['bonus'])[0]]
		self.broken(rf'{tag}: \S+ has no key in the gloss file', b, idx, g)
		b, idx, g = self.copy(); t = b['days'][k]['kn']['targets']; t[min(gen.STOP)] = dict(next(iter(t.values())))
		self.broken(rf'{tag}: a target is on bonusonly.txt', b, idx, g)
		# a Kopfnuss as played: a target today's lists make a bonus word stays, unreported
		p = self.ruled[0] - 1
		self.assertGreaterEqual(p, 0, 'a day as played in the copy')
		b, idx, g = self.copy(); kn = b['days'][p]['kn']; t = kn['targets']
		t[min(gen.STOP)] = t.pop(next(w for w in sorted(t) if w != kn['rare']))
		g['words'].setdefault(min(gen.STOP), None)
		code, out = self.run_check(b, idx, g)
		self.assertEqual(code, 0, out)
		# a word the disallow lists got later: it stays on a Kopfnuss as played, and fails from the rules date on
		b, idx, g = self.copy(); b['days'][p]['kn']['bonus'].append('NAZIS'); g['words'].setdefault('NAZIS', None)
		code, out = self.run_check(b, idx, g)
		self.assertEqual(code, 0, out)
		b, idx, g = self.copy(); b['days'][k]['kn']['bonus'].append('NAZIS'); g['words'].setdefault('NAZIS', None)
		self.broken(rf'{tag}: a word matches disallow.txt', b, idx, g)
		# not hard by its words: the first day's Kopfnuss, made before that rule
		# (one whose other targets are all targets still: a bonus word among them skips this check)
		b, idx, g = self.copy(); easy = next(d['kn'] for d in self.old if gen.kn_words_off(d['kn']['targets'], d['kn']['rare'])
			and all(w == d['kn']['rare'] or w in gen.TARGET for w in d['kn']['targets']))
		b['days'][k]['kn'] = easy
		self.broken(rf'{tag}: not hard by its words \(', b, idx, g)
		# not a full board: node 0 cut off, the rest as the board then traces (id and targets agree)
		b, idx, g = self.copy(); kn = b['days'][k]['kn']
		edges = {tuple(e) for e in kn['edges'] if 0 not in e}
		e2, t2, _, _ = gen.evaluate(kn['letters'], edges, {kn['rare']})
		kn['edges'] = sorted(list(e) for e in e2); kn['id'] = gen.board_id(kn['letters'], e2)
		kn['targets'] = {w: dict(kn['targets'][w], paths=p) for w, p in t2.items()}
		self.broken(rf'{tag}: not a full board', b, idx, g)

	def test_bonus_lists(self):
		# --bonus: a stored bonus list against today's lists (a short copy: every board is traced)
		import hunbonus
		hunbonus.init(os.path.join(DATA, 'package', 'index'), gen)
		b, idx, g = self.copy()
		b['days'] = b['days'][:self.ruled[0] + 1]; idx['batches'][0]['days'] = len(b['days'])
		code, out = self.run_check(b, idx, g, extra=['--bonus', '--jobs', '1'])
		self.assertEqual(code, 0, out)
		self.assertIn(f"{(len(b['days']) - self.ruled[0]) * 2} bonus lists checked", out)
		d = b['days'][self.ruled[0]]
		gone = d['bonus'].pop(0); d['bonus'].append('QXQXQ')
		self.broken(rf"{d['date']}: bonus list off: \+\['{gone}'\] -\['QXQXQ'\]", b, idx, g, extra=['--bonus', '--jobs', '1'])


def first_day(batch):
	"""the index of the day before rules-from.txt's: the last one as played"""
	return max(0, sum(d['date'] < gen.rules_from() for d in batch['days']) - 1)


def served_copy(days):
	"""a temp out with days of the served batch, the last one as played and the normal days (no special
	ones: their Kopfnüsse go by other rules) after it, and an index.json (no gloss file) -> (out, file name)"""
	import json, tempfile
	puz = os.path.join(HERE, '..', 'puzzles')
	entry = json.load(open(os.path.join(puz, 'index.json'), encoding='utf-8'))['batches'][0]
	with open(os.path.join(puz, entry['file']), encoding='utf-8') as f: b = json.load(f)
	k = first_day(b)
	b['days'] = (b['days'][k:k + 1] + [d for d in b['days'][k + 1:] if not d.get('special')])[:days]
	b['start'] = b['days'][0]['date']
	out = tempfile.mkdtemp()
	gen.write_json(os.path.join(out, entry['file']), b, separators=(',', ':'))
	gen.write_json(os.path.join(out, 'index.json'), {'v': 1, 'batches': [{'file': entry['file'], 'start': b['start'], 'days': days}]}, indent='\t')
	return out, entry['file']


def sha256_of(*path):
	import hashlib
	with open(os.path.join(*path), 'rb') as f: return hashlib.sha256(f.read()).hexdigest()


def read_json(*path):
	import json
	with open(os.path.join(*path), encoding='utf-8') as f: return json.load(f)


class Modes(unittest.TestCase):
	"""gen.py's other modes on a copy of the served batch's first days: --rebonus, --kopfnuss (with
	--jobs), --kopfnuss-redo, a batch after another; the refusals in this process. No word is named:
	players read this repository."""
	# no explanations: none read here; no target on both boards of a date on every day of the copies
	# KN_TRIES: an eighth of the default's, enough for a board, not for the best
	ENV = dict(os.environ, MAX_TRIES='600', KN_TRIES='60000', NO_GLOSS='1', KN_APART_FROM='2000-01-01')
	GEN = [sys.executable, os.path.join(HERE, 'gen.py'), '--data', DATA]
	REDO_DAY = 0        # test_kopfnuss_redo's day of the two: the last as played (the next one's word finds none here)

	def start(self, out, *args):
		return subprocess.Popen(self.GEN + ['--out', out] + list(args), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=self.ENV)

	def done(self, p, code=0):
		stdout = p.communicate()[0]
		self.assertEqual(p.returncode, code, stdout)
		return stdout

	def board(self, d):
		return {k: d[k] for k in ('id', 'letters', 'edges', 'targets')}

	def test_rebonus(self):
		# today's lists back on every day from the rules date on and on its Kopfnuss; boards unchanged;
		# a day as played keeps its list; a day whose targets changed is refused
		out, fn = served_copy(3)
		before = read_json(out, fn)['days']
		self.assertTrue(before[0]['date'] < gen.rules_from() <= before[1]['date'])
		b = read_json(out, fn)
		gone = [b['days'][k]['bonus'].pop(0) for k in (0, 1)]
		b['days'][1]['bonus'].append('QXQXQ')
		kgone = b['days'][1]['kn']['bonus'].pop(0)
		gen.write_json(os.path.join(out, fn), b)
		bad, _ = served_copy(3)
		x = read_json(bad, fn); del x['days'][2]['targets'][sorted(x['days'][2]['targets'])[0]]
		gen.write_json(os.path.join(bad, fn), x)
		runs = [self.start(out, '--rebonus'), self.start(bad, '--rebonus')]
		said = self.done(runs[0])
		self.assertIn(f'wrote {fn}: 1 days changed, 1 bonus words added, 1 removed; 1 Kopfnüsse changed', said)
		self.assertIn(f"{before[2]['date']}: the targets changed; --redo that day first", self.done(runs[1], 1))
		after = read_json(out, fn)['days']
		self.assertEqual([self.board(d) for d in after], [self.board(d) for d in before])
		# the index's sum follows the batch written (no explanations here: NO_GLOSS)
		self.assertEqual(read_json(out, 'index.json')['batches'][0]['sha256'], {fn: sha256_of(out, fn)})
		self.assertEqual(after[1]['bonus'], before[1]['bonus'])
		self.assertEqual(after[1]['kn']['bonus'], before[1]['kn']['bonus'])
		self.assertNotIn(gone[0], after[0]['bonus'])            # as played
		self.assertIn(gone[1], after[1]['bonus']); self.assertIn(kgone, after[1]['kn']['bonus'])

	def test_kopfnuss(self):
		# a Kopfnuss for each day without one, by the rules, in --jobs processes; a day that has one
		# keeps it (a board again from its seed: Kopfnuss.test_same_seed_same_board; the plan: test_plan).
		# KN_TRIES: fewer than the default's, so some words of the plan have none (its further rounds)
		out, fn = served_copy(3)
		b = read_json(out, fn)
		for d in b['days'][1:]: del d['kn']
		gen.write_json(os.path.join(out, fn), b)
		p = subprocess.Popen(self.GEN + ['--out', out, '--kopfnuss', '--jobs', '2'], stdout=subprocess.PIPE,
			stderr=subprocess.STDOUT, text=True, env=self.ENV)
		self.assertRegex(self.done(p), rf'wrote {fn}: 2 Kopfnüsse, 2 rare words, \d+ without a board')
		days = read_json(out, fn)['days']
		self.assertEqual(days[0], read_json(served_copy(1)[0], fn)['days'][0])
		for d in days[1:]:
			k = d['kn']
			sp = gen.special_of(d['date']) if d.get('special') else None   # a special day's: its words targets, its own rare word
			self.assertTrue(gen.rare_ok(k['rare']) or sp and gen.special_rare_ok(k['rare'], sp), d['date'])
			with gen.day_words(sp['words'] if sp else (), drop={k['rare']}):
				self.assertEqual([w for w in k['targets'] if w not in gen.TARGET], [k['rare']], d['date'])
			self.assertTrue(gen.KN_LINES <= len(k['edges']) <= gen.KN_MAXLINES, d['date'])
			self.assertGreater(gen.draft3({tuple(e) for e in k['edges']}, {w: t['paths'] for w, t in k['targets'].items()}), gen.KN_CAP)
			self.assertIsNone(gen.kn_words_off(k['targets'], k['rare']), d['date'])
			self.assertFalse((set(k['targets']) - {k['rare']}) & set(d['targets']), d['date'])
			if sp: self.assertIn(k['seed'], [gen.kn_seed(b, f"{k['rare']}@{d['date']}", 1, r) for r in range(1, gen.KN_SPECIAL_SEEDS + 1)], d['date'])
			else: self.assertEqual(k['seed'], gen.kn_seed(b, k['rare'], 1))
		self.assertEqual(len({d['kn']['rare'] for d in days}), 3)

	def test_kopfnuss_redo(self):
		# a new board for the same rare word, its redo count in the seed and recorded; the other day
		# unchanged (with today's lists this day's word finds one; after a list change it may not)
		out, fn = served_copy(2)
		days = read_json(out, fn)['days']
		day = days[self.REDO_DAY]['date']
		n = days[self.REDO_DAY]['kn'].get('redo', 0) + 1       # the served one may be a redone one
		self.assertIn(f'redo {n}: ', self.done(self.start(out, '--kopfnuss-redo', day)))
		b = read_json(out, fn)
		after = b['days']
		self.assertEqual(after[1 - self.REDO_DAY], days[1 - self.REDO_DAY])
		k, was = after[self.REDO_DAY]['kn'], days[self.REDO_DAY]['kn']
		self.assertEqual((k['rare'], k['redo']), (was['rare'], n))
		self.assertNotEqual(k['id'], was['id'])
		self.assertEqual(k['seed'], gen.kn_seed(b, k['rare'], 1, n))
		self.assertFalse((set(k['targets']) - {k['rare']}) & set(after[self.REDO_DAY]['targets']))
		self.assertEqual({x: v for x, v in after[self.REDO_DAY].items() if x != 'kn'}, {x: v for x, v in days[self.REDO_DAY].items() if x != 'kn'})

	def test_kopfnuss_redo_from(self):
		# DATE..: every Kopfnuss from DATE to the batch's end, in rounds; the day before untouched
		out, fn = served_copy(3)
		days = read_json(out, fn)['days']
		said = self.done(self.start(out, '--kopfnuss-redo', days[1]['date'] + '..', '--jobs', '2'))
		self.assertRegex(said, r'2 Kopfnüsse in \d+ rounds')
		after = read_json(out, fn)['days']
		self.assertEqual(after[0], days[0])
		for d, was in zip(after[1:], days[1:]):
			self.assertEqual(d['kn']['rare'], was['kn']['rare'])
			# the next redo count, or up to KN_RESEED later where a seed finds no board under the rules
			self.assertIn(d['kn']['redo'] - was['kn'].get('redo', 0), range(1, gen.KN_RESEED + 2))
			self.assertIn(f"{'special' if d.get('special') else 'redo'} {d['kn']['redo']}: {was['kn']['id']} -> {d['date']} {d['kn']['id']}", said)

	def test_kopfnuss_redo_new_word(self):
		# a day whose rare word is no longer one gets a new one, by --kopfnuss's plan
		out, fn = served_copy(2)
		b = read_json(out, fn); d = b['days'][1]
		d['kn']['rare'] = sorted(d['kn']['targets'])[0]          # a target: no rare word
		gen.write_json(os.path.join(out, fn), b)
		said = self.done(self.start(out, '--kopfnuss-redo', d['date']))
		self.assertIn(f"a new rare word for 1: {d['date']} {d['kn']['rare']}: no rare word now", said)
		k = read_json(out, fn)['days'][1]['kn']
		self.assertTrue(gen.rare_ok(k['rare']))
		self.assertIsNone(gen.kn_words_off(k['targets'], k['rare']))

	def test_batch_after_batch(self):
		# a new batch inside an earlier one cuts it there; no headline or theme pair of the days kept
		# comes back; index.json lists both, the earlier keeps its gloss entry. One before the earlier's
		# start is refused (one on the same start is the same file: it replaces it).
		import datetime
		out, fn = served_copy(4)
		idx = read_json(out, 'index.json'); idx['batches'][0]['gloss'] = 'gloss-x.json'
		gen.write_json(os.path.join(out, 'index.json'), idx, indent='\t')
		early, _ = served_copy(2)
		first = read_json(out, fn)
		start = first['days'][2]['date']
		before = str(datetime.date.fromisoformat(first['start']) - datetime.timedelta(1))
		runs = [self.start(out, '--days', '2', '--start', start), self.start(early, '--days', '1', '--start', before)]
		said = self.done(runs[0])
		self.assertIn(f'{fn}: cut to 2 days (was 4), the rest is replaced', said)
		self.assertIn(f'{fn} starts on or after {before}; remove it first', self.done(runs[1], 1))
		kept = read_json(out, fn)['days']
		self.assertEqual(kept, first['days'][:2])
		new = read_json(out, f'batch-{start}.json')
		self.assertEqual([d['date'] for d in new['days']], [start, str(datetime.date.fromisoformat(start) + datetime.timedelta(1))])
		self.assertFalse({d['headline'] for d in new['days']} & {d['headline'] for d in kept})
		pairs = lambda ds: [p for d in ds for p in gen.pairs_of(d['theme']['words'])]
		self.assertEqual(len(pairs(kept + new['days'])), len(set(pairs(kept + new['days']))))
		# each with the sums of its files as they are now (the cut one's too; a gloss file not there has none)
		self.assertEqual(read_json(out, 'index.json')['batches'], [
			{'file': fn, 'start': first['start'], 'days': 2, 'gloss': 'gloss-x.json', 'sha256': {fn: sha256_of(out, fn)}},
			{'file': f'batch-{start}.json', 'start': start, 'days': 2, 'sha256': {f'batch-{start}.json': sha256_of(out, f'batch-{start}.json')}}])

	def test_refusals(self):
		# in this process: each refusal comes before any board is made
		import argparse, tempfile
		a = lambda out, **kw: argparse.Namespace(out=out, data=DATA, jobs=1, batch=kw.pop('batch', None), since=kw.pop('since', None), **kw)
		def refused(regex, f, *args):
			with self.assertRaises(SystemExit) as e: f(*args)
			self.assertRegex(str(e.exception.code), regex)
		refused(r'--kopfnuss: no batch in --out', gen.kopfnuss, a(tempfile.mkdtemp()))
		out, fn = served_copy(2)
		refused(r'--kopfnuss: no batch-2099-01-01.json in --out', gen.kopfnuss, a(out, batch='batch-2099-01-01.json'))
		# a Kopfnuss of a day as played stays
		refused(r'--kopfnuss: --from 2026-12-12 is before', gen.kopfnuss, a(out, since='2026-12-12'))
		# every day has one already: nothing to do, the file untouched
		import contextlib, io
		buf = io.StringIO()
		with contextlib.redirect_stdout(buf): gen.kopfnuss(a(out))
		self.assertEqual(buf.getvalue(), f'{fn}: every day has its Kopfnuss\n')
		refused(r"--kopfnuss-redo: no Kopfnuss on \['2099-01-01'\]", gen.kopfnuss_redo, a(out), ['2099-01-01'])
		refused(r'--kopfnuss-redo: \S+ is before ', gen.kopfnuss_redo, a(out), [read_json(out, fn)['days'][0]['date'] + '..'])
		d = read_json(out, fn)['days'][1]
		refused(r'--redo: \[.*\] not all in ', gen.redo, a(out), [d['date'], '2099-01-01'])


def _tests(suite):
	for t in suite:
		if isinstance(t, unittest.TestSuite): yield from _tests(t)
		else: yield t


def _run_one(name):
	"""one test in a worker (forked: the lexicon loaded once, in the parent)"""
	import io, time
	buf = io.StringIO()
	t0 = time.time()
	r = unittest.TextTestRunner(stream=buf, verbosity=0).run(unittest.defaultTestLoader.loadTestsFromName(name, sys.modules[__name__]))
	bad = len(r.failures) + len(r.errors) + len(r.unexpectedSuccesses)
	return name, r.testsRun, bad, len(r.skipped), time.time() - t0, buf.getvalue() if bad else ''


def run_parallel(jobs):
	"""every test of this file in jobs processes, the slowest first; unittest's last lines (Ran,
	OK or FAILED), and the whole output of each test that failed"""
	import multiprocessing, time
	t0 = time.time()
	names = [t.id().split('.', 1)[1] for t in _tests(unittest.defaultTestLoader.loadTestsFromModule(sys.modules[__name__]))]
	# the slow ones first (runs of gen.py, the gloss files, boards from their seeds), so no
	# worker starts one last
	slow = ('Modes.test_kopfnuss', 'Modes.test_kopfnuss_redo_from', 'Modes.test_kopfnuss_redo_new_word', 'Cores.test_redo_jobs', 'Modes.test_kopfnuss_redo', 'Modes.test_rebonus', 'Check.test_bonus_lists', 'Modes.test_batch_after_batch', 'Seeds.test_redo_changes_only_its_day', 'Gloss.test_batch_coverage_and_same_bytes',
		'Kopfnuss.test_same_seed_same_board', 'Seeds.test_same_seed_same_board', 'Preview.test_boards_and_site')
	names.sort(key=lambda n: slow.index(n) if n in slow else len(slow))
	ran = bad = skipped = 0
	with multiprocessing.get_context('fork').Pool(min(jobs, len(names))) as pool:
		for name, n, b, sk, dt, out in pool.imap_unordered(_run_one, names):
			ran += n; bad += b; skipped += sk
			if out: print(f'{name}:\n{out}', flush=True)
	print('-' * 70)
	print(f'Ran {ran} tests in {time.time() - t0:.3f}s ({min(jobs, len(names))} processes)\n')
	print(('FAILED (failures and errors=%d)' % bad) if bad else 'OK' + (f' (skipped={skipped})' if skipped else ''))
	return 1 if bad else 0


if __name__ == '__main__':
	args = sys.argv[1:]
	jobs = os.cpu_count() or 1
	if args[:1] == ['--jobs']:
		jobs, args = int(args[1]), args[2:]
	if args or jobs <= 1:
		unittest.main(argv=[sys.argv[0]] + args, verbosity=1)
	sys.exit(run_parallel(jobs))
