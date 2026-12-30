#!/usr/bin/env python3
# Wortnest generator 4: a batch of daily puzzles.
#
#	python3 gen/gen.py --days 365 --start 2026-11-26           writes puzzles/batch-2026-11-26.json
#	                   [--out puzzles] [--data ../wortnest-private/gen] [--seed 1]
#	python3 gen/gen.py --board 501 [--theme Auto]               one themed board, printed (a probe)
#	python3 gen/gen.py --redo 2027-01-05,2027-03-02             new boards for these days only (after
#	                                                            a list fix; the other days stay)
#	python3 gen/gen.py --rebonus                                every day's bonus list by today's
#	                                                            lists, boards unchanged
#	python3 gen/gen.py --kopfnuss [--batch batch-2026-12-12.json] [--jobs 8]   a Kopfnuss for every
#	                                                            day of the batch: a hard extra board
#	                                                            with one rare word ("kn" in the day)
#	python3 gen/gen.py --kopfnuss --from 2027-01-05             the same, those from that day on made anew
#	python3 gen/gen.py --kopfnuss-redo 2027-01-05               a new board for that day's Kopfnuss
#	python3 gen/gen.py --kopfnuss-redo 2027-01-05.. --jobs 8    the same for every day from then on
#	python3 gen/gen.py --repath --from 2027-01-05               every board's paths in the order that
#	                                                            shows the fewest lines, boards unchanged
#
# What changed for 0.2 (generator 4):
# - a board is the best of MAX_TRIES tries, no wall time: a seed always gives the same board
# - themes: every board places 2-3 words of one group from themes.txt first, then fills;
#   theme words are targets even when rare; the group and its words are kept per board
# - no headline twice and no pair of theme words twice across all batches in --out, not only
#   within one; a new batch cuts the earlier batches at its start
# - disallow.txt (prefix) and disallow-exact.txt (the word only) are read from the data folder
#   (private), like the lexicon
# - base forms: nouns.tsv (nouns.py, from Wiktionary) says which words
#   are noun lemmas (AUGE, KATZE, MEINUNG) and which only plurals (GESETZE, HÜTE, THEMEN);
#   Hunspell stores AUGE as Aug + e exactly like GESETZE as Gesetz + e
# - no zu-infinitive as a target (ANZULEGEN); easy days skip a compound that already failed
# 0.2.2: short imperatives (LIEG) are bonus words; allow.txt holds sailing words
# 0.5: no board over HARD_CAP by the page's expected time (draft3): busy boards were the slow days
# 0.6: word explanations: --redo, --rebonus and a new batch end with gloss.py for the batches they
#   wrote (needs the Wiktionary dump in --data)
# 0.7: --kopfnuss: a pool of hard extra boards per batch, each with one rare noun whose meaning
#   the page shows at the end (puzzles/kopfnuss-<start>.json, its explanations inside);
#   kopfnuss-skip.txt keeps words out (peoples, nations, followers of a faith); after the first
#   two on a test instance went too easy: rarer words (under KN_ZIPF, the name test lifted: the
#   meaning's "Substantiv" keeps names out), over KN_CAP and at most KN_TOP, KN_LINES to KN_MAXLINES lines
# 0.8: word cores: score() rewards a target found inside several others (core()); --redo --jobs N
#   makes the days in N processes; --kopfnuss-redo makes new boards for Kopfnüsse with the same
#   rare word; --rebonus also refreshes the Kopfnuss pools from KN_RULES_FROM
# 1.0: a Kopfnuss every day, in the day entry ("kn"), the numbered pool gone; rare words under
#   KN_ZIPF 1.7 go round in a seeded order, each back after KN_GAP days at the soonest, on a new
#   board; a rare word Wiktionary lacks takes German Wikipedia's lead sentence (gloss.py); one batch
#   from the fresh start on (2026-12-12), the older batches and pools gone
# 2.1: easier days, harder Kopfnüsse: a day has at most DAY_LINES lines and DAY_BUSY at one letter, and
#   no word of notondays.txt as a target; a Kopfnuss is hard by its words (kn_words_off): no target
#   inside its rare word, rarer targets, the rarest board of KN_TRIES, searched by kn.rs (Rust)
# 2.2: the rare words are a list picked by hand (kopfnuss-words.txt; kopfnuss-skip.txt and the frequency
#   rule gone); known.txt: loan and everyday words the rules leave out are targets; the day search is
#   day.rs (Rust), which shares board.rs with kn.rs, and --jobs its threads; Hunspell's forms are listed
#   once (hunbonus.py)
# 2.3: a Kopfnuss aims at a mean Zipf (KN_AIM, within KN_BAND) instead of the rarest board: the
#   rarest took far longer than the six or seven minutes aimed at
# 2.6: a target's paths come ordered (order_paths): the page shows only the first, so the first paths keep
#   the fewest lines, then the most shared, on the board; --repath orders a batch's. A Kopfnuss's other
#   targets come back less (KN_RECENT, KN_REPEAT; --kopfnuss-redo in date-ordered rounds), and the search
#   takes the board nearest the aim, not the rarest within its band. Special days (specials.txt):
#   holidays and a few fun days get a board of SPECIAL_T words of their own list, the day's name shown;
#   their words are targets that day only; their Kopfnuss has KN_SPECIAL of them and, where the list
#   names one, a rare word of the day
# 2.7: no target on both boards of a date (kn_apart, from KN_APART_FROM): a word found on the day came
#   back in its Kopfnuss; --kopfnuss after its plan sends a day whose board took one to --kopfnuss-redo
# 2.7: the short common words come back less on days (REIS on 39 days a year): a normal board scores
#   DAY_REPEAT less for each target of the DAY_RECENT days before it, picked from its first DAY_NPICK boards;
#   --redo takes its normal days one by one in date order, each seeing the ones before
# 2.9: a Kopfnuss has fewer than KN_PATHS 4-letter paths (paths4, from KN_PATHS_FROM): with more, trying
#   letters at random took over from thinking of words
# 2.11: at least KN_OPENERS of a Kopfnuss's targets free a line when found first (openers, from
#   KN_OPENERS_FROM): on a board with one, seven words in a row freed nothing
# 2.15: special days are as hard as other days, from SPECIAL_EVEN_FROM: DAY_LINES lines and an expected time
#   of SPECIAL_TIME instead of 20 lines and 128 s at least, so fewer of the day's words (SPECIAL_T): a
#   holiday's board was too hard for somebody's first game
# 2.21: a Kopfnuss is picked from 8 times the tries, and a recent target costs more the more recent it is
#   (kn_recent): with 3 boards to pick from, as before, the same few words came back every week
# 0.2.4: --rebonus: a list change that only adds bonus words refreshes every day's bonus list in
#   place (boards and ids unchanged); --redo alone left them on the days it didn't touch
#
# Generator 3 (0.1):
# Grown from generator 2, a prototype. What changed for 0.1:
# - one JSON per batch, one puzzle per day from --start; puzzles/index.json lists the batches
# - each board's id is a hash of its letters and lines (g2-302 once named two boards)
# - easy boards ("a nice breather"): about two a week, never on two days in a row, each
#   with a 12-16 letter compound as its headline whose two parts are targets too
# - no inflected verb form as a target (BRICHT, TRAF, GALT: igerman98 stores strong-verb forms as
#   stems of their own); the imperative rule no longer needs form + T in wordfreq (EICH: EICHT
#   isn't in its top 200,000, so the old rule never fired)
# - allow.txt: bonus words the lexicon lacks (BRIE, DART, LEIN), never targets
# - each target carries what the page's expected time needs: z (Zipf) and fam (its stem's family)
#
# Data (--data, or WORTNEST_DATA): lexicon.tsv (lexicon.py, from the word list `words`),
# nounstems.txt, lowstems.txt, nouns.tsv (nouns.py), disallow.txt, disallow-exact.txt and the
# igerman98 dictionary in package/ (npm pack dictionary-de@3.0.0). The other word lists, themes.txt
# and rules-from.txt (the first day the word rules hold for) are here in gen/.
#
# 0.3 (the fuller lexicon): the Scrabble-style word list is the base, so every inflected form it
# has is a bonus word and its stray names go by Wiktionary's name rows; simple nouns of 4-9
# letters may be targets down to NOUN_FLOOR; a compound splits without a link first
import argparse, datetime, hashlib, itertools, json, math, os, random, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_TRIES = int(os.environ.get('MAX_TRIES', 20000))  # board attempts per board (no wall time: a seed always gives the same board)
DAY_PICK = int(os.environ.get('DAY_PICK', 6))   # of so many boards that keep the rules the best by score() is taken
# a normal board (no headline, not special): of DAY_NPICK (in DAY_NPICK / DAY_PICK times the tries) the best by score() less
# DAY_REPEAT for each target that was a target on one of the DAY_RECENT days before. The 247 normal days from 2026-12-22
# redone so: a target again within 30 days 1,308 -> 479 times, the commonest on 39 -> 18 days, distinct targets 1,839 ->
# 2,083 (all days of the year from then), the score and lines alike. Measured before: a hard rule (no recent target) left 31 days without a clean board, a weight of 30 made the
# days easier for little more, 6 boards to pick from half the gain
DAY_NPICK = int(os.environ.get('DAY_NPICK', 96))
DAY_REPEAT = 10
DAY_RECENT = 30
N = 4
GEN = 'g4'
MIN_GAP = 28         # days before a theme group comes back (a seasonal one: SEASON_GAP)
SEASON_GAP = 6
KNOWN_ZIPF = 3.0     # what a known.txt word counts as at least: frequency lists under-count food and fashion
KNOWN_PICK = int(os.environ.get('KNOWN_PICK', 20))   # so many times as likely as another word to be tried for a day: they are
                     # few among the 13,000 words to fill one with (20: on about every tenth day)
NOUN_FLOOR = 2.0     # the Zipf a simple noun target needs (other targets: 3.0)
EASY_PROBE = 1000    # an easy board's pairing of headline and group is dropped if these tries keep none
HARD_CAP = 291       # s: no board whose expected time (draft3, the page's formula) is over 1.5 x the median
                     # of the 2026-11-30 batch (194 s); the days past it were one player's slowest
CAP_FROM = '2026-12-07'   # the first day the cap holds for (check.py); days before stay as played
DAY_FILL = 300       # pool words tried to fill a board before it is given up
DAY_LINES = 17       # a day has at most this many lines, and ...
DAY_BUSY = 4         # ... at most this many at one letter: many lines are what makes a first board hard
# a special day (specials.txt): SPECIAL_T theme words of its list, SPECIAL_OWN of them its own words and its
# longest target one; a normal day's DAY_LINES lines and an expected time within SPECIAL_TIME, around the normal
# days' median (127 s): a holiday is when somebody sees the game for the first time. On 17 lines the search finds
# 5 words for 16 of 20 special days, 6 for 4, 4 for all: it asks for SPECIAL_WANT first, then for SPECIAL_T's
# least. Theme words count once a family and never inside another (special_distinct). A theme word scores
# SPECIAL_THEMEW.
SPECIAL_T = (4, 7)
SPECIAL_WANT = 5
SPECIAL_OWN = 3
SPECIAL_LINES = DAY_LINES
SPECIAL_TIME = (100, 135)
SPECIAL_EVEN_FROM = '2026-12-26'   # the first day under these rules; the special days before it stay as played, under
SPECIAL_BEFORE = ((6, 7), 20, (128, HARD_CAP))   # these: theme words, lines, expected time (special_rules)
SPECIAL_THEMEW = 8
SPECIAL_SEEDS = 24   # seeds a special day tries before the search gives up (Neujahr needed more than 6)
SPECIAL_FROM = '2026-12-20'   # the first special day (4. Advent 2026); days before it were made as normal days
SPECIAL_PAIRS = 100  # days: a pair of theme words isn't used twice by special days this close (24.-26.12.
                     # must not look alike; next year's 24.12. may take this year's words again)

DATA = None
LEX = {}             # WORD -> (zipf_de, zipf_en, kind, stem, flags)
NAMES = NOWORDS = STOP = BAD = EXACT = NOUNS = LOWS = ALLOW = LEMMA = PLURAL = DAYOUT = set()
TARGET = set(); PRE = set(); POOL = []
KN_WORDS = KNOWN = set()
THEMES = []          # (name, window or None, [usable words]); window = ('MM-DD', 'MM-DD')
THEME = set()        # every usable theme word
SPECIALS = []        # specials.txt: (when, name, own words, also words, rare words), in the file's order


def wordfile(path):
	try:
		with open(path, encoding='utf-8') as f:
			return {w for l in f for w in l.split('#')[0].upper().split()}
	except FileNotFoundError:
		return set()


def rules_from():
	"""the first day the word rules hold for (rules-from.txt); days before it stay as played"""
	with open(os.path.join(HERE, 'rules-from.txt'), encoding='utf-8') as f:
		return next(l.strip() for l in f if l.strip() and not l.startswith('#'))


def bad(w):
	return w in EXACT or any(w.startswith(b) for b in BAD)


def namelike(w):
	z, ze, kind, stem, flags = LEX[w]
	return stem[:1].isupper() and set(flags) <= set('SmR')


def up(s):
	return s.upper().replace('ß', 'SS')


def verbform(w):
	"""an inflected verb form igerman98 keeps as a stem of its own: fand/Z, galt/VZ, bricht/VXW"""
	z, ze, kind, stem, flags = LEX[w]
	f = set(flags)
	return bool(stem[:1].islower() and f and f <= set("EVWXZ") and f & set("VWXZ") and w not in NOUNS)


def imperative(w):
	"""a verb stem used as imperative or first person: STEH, SETZ, EICH (eichen), WANDER"""
	z, ze, kind, stem, flags = LEX[w]
	if kind != 'infl' or not stem[:1].islower() or w.endswith('E') or w in NOUNS:
		return False
	if w.endswith('ER') and w[:-2] in LEX:
		return False                                   # a comparative (MILDER)
	st = up(stem)
	if st.endswith('EN') and w == st[:-2]:
		return True                                    # eichen -> EICH (not needing EICHT)
	if re.search('[LR]N$', st) and w == st[:-1]:
		return True                                    # wandern -> WANDER
	return (w + 'T') in LEX and LEX[w + 'T'][3] == stem   # the old rule, still right where it fires


SEP = ('', 'AB', 'AN', 'AUF', 'AUS', 'BEI', 'DAR', 'EIN', 'FEST', 'HER', 'HIN', 'MIT', 'NACH', 'UM',
	'VOR', 'WEG', 'ZU', 'ZURÜCK', 'ÜBER', 'DURCH')


def participle(w):
	"""a past participle: GELEBT, GELEISTET, ZUGETRAUT, BEMERKT (Hunspell keeps them as adjectives),
	and since 0.2 also without the adjective flag: GEKLICKT, GEGUCKT, GEHOLFEN, NACHGEGANGEN"""
	z, ze, kind, stem, flags = LEX[w]
	if not stem[:1].islower():
		return False
	def verb(v):
		return v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower()
	for pre in SEP:
		r = w[len(pre):]
		if not w.startswith(pre) or not r.startswith('GE') or len(r) < 5: continue
		r = r[2:]
		if r.endswith('ET') and verb(pre + r[:-2] + 'EN'): return True
		if r.endswith('T') and (verb(pre + r[:-1] + 'EN') or verb(pre + r[:-1] + 'N')): return True
		if r.endswith('EN') and len(r) >= 5 and 'I' not in flags: return True   # strong: GEHOLFEN; not GEWINNEN (an infinitive, flag I)
	if w[:2] in ('BE', 'ER', 'GE', 'VE', 'ZE', 'EN') and w.endswith('T'):
		if verb(w[:-1] + 'EN') or (w.endswith('ET') and verb(w[:-2] + 'EN')): return True
	return False


SEP_IMP = ('AB', 'AN', 'AUF', 'AUS', 'BEI', 'DA', 'DAR', 'DURCH', 'EIN', 'FEST', 'FORT', 'HER', 'HIN',
	'HINTER', 'KENNEN', 'KLAR', 'LOS', 'MIT', 'NACH', 'UM', 'UNTER', 'VOR', 'WEG', 'WEITER', 'WIEDER',
	'WOHL', 'ZU', 'ZURÜCK', 'ZUSAMMEN', 'ÜBER')


def short_imperatives():
	"""imperatives without -e (LIEG, BEKOMM, VERLIER): igerman98 lacks them and wordfreq has few, so
	they were no words at all; bonus words since 0.2.2, never targets. Only where the -st form is the
	same verb's (LIEGST; not GEBST or NEHMST, whose imperatives are GIB and NIMM), not after d or t
	or a consonant + n or m (REDE, ÖFFNE), and no separable verb (HOL AB, not ABHOL). [(WORD, stem)]"""
	def verb(v):
		return v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower()
	out = []
	for w, (z, ze, kind, stem, flags) in list(LEX.items()):
		if kind != 'base' or not stem[:1].islower() or not w.endswith('EN') or up(stem) != w: continue
		x = w[:-2]
		if len(x) < 4 or x in LEX or x in NAMES or x in NOWORDS or bad(x) or x[-1] in 'DT': continue
		if re.search('(?:[^LRNMH]|CH)[NM]$', x): continue
		if any(x.startswith(p) and verb(x[len(p):] + 'EN') for p in SEP_IMP): continue
		if any(x + e in LEX and LEX[x + e][3] == stem for e in ('ST', 'EST')): out.append((x, stem))
	return out


def zu_infinitive(w):
	"""a zu-infinitive Hunspell keeps as a stem of its own: ANZULEGEN, ABZUSEHEN, ZUZUGEBEN (0.2,
	189 targets); not a verb of its own in HINZU- (hinzugeben, hinzukommen: flag I)"""
	z, ze, kind, stem, flags = LEX[w]
	if 'I' in flags or not stem[:1].islower(): return False
	for pre in SEP[1:]:
		if w.startswith(pre + 'ZU') and len(w) > len(pre) + 4:
			v = pre + w[len(pre) + 2:]
			if v.endswith('N') and v in LEX and LEX[v][2] == 'base' and LEX[v][3][:1].islower(): return True
	return False


def plural(w):
	"""a noun plural Hunspell keeps as a stem for compounds: THEMEN, KONTEN, FIRMEN, MEDIEN, NAMEN"""
	z, ze, kind, stem, flags = LEX[w]
	if not stem[:1].isupper() or not w.endswith('N') or w in LEMMA: return False   # SAMEN, DRACHEN
	sing = [w[:-2] + 'A', w[:-2] + 'O', w[:-2] + 'UM', w[:-1]] if w.endswith('EN') else [w[:-1]]
	return any(s != w and s in NOUNS and s in LEX and LEX[s][2] == 'base' for s in sing)


def why_not_target(w, hand=False, floor=3.0):
	"""None when w may be a target; hand: a word picked by hand (a theme word), which
	may be rare or an English loan; floor: the Zipf a target needs (4 letters: 0.3 more)"""
	z, ze, kind, stem, flags = LEX[w]
	if w in ALLOW and kind == 'allow': return 'allow'
	if kind == 'rare': return 'rare'
	if kind == 'imp': return 'imperative'
	if w in STOP: return 'stop'
	if namelike(w) and ze >= 3.0 and w not in LEMMA: return 'name?'
	if not hand and z < floor + (0.3 if len(w) == 4 else 0): return 'rare'
	if not hand and ze - z >= 1.0: return 'english'
	if verbform(w): return 'verbform'
	if imperative(w): return 'imperative'
	if participle(w): return 'participle'
	if zu_infinitive(w): return 'zu-infinitive'
	if plural(w): return 'plural'
	return None


def form_ok(w):
	"""base forms only"""
	z, ze, kind, stem, flags = LEX[w]
	# a noun plural that is no lemma (GESETZE; HÜTE, THEMEN, which Hunspell keeps as stems), unless
	# it is also a verb or adjective in its base form (TRAGEN, WARTEN: DIE TRAGEN is no noun of ours)
	if w in PLURAL and w not in LEMMA and not (kind == 'base' and stem[:1].islower()) \
		and not (w in LOWS and w not in NOUNS): return False
	if kind == 'base': return True
	# a free compound only when Wiktionary has it as a noun lemma: the frequency list also holds
	# inflected compounds (BAHNHOFS, FACHKRÄFTEN) and compound names (DARMSTADT, BACHMANN)
	if kind == 'comp': return w in LEMMA
	# lexicon.tsv keeps only Hunspell's first reading: SCHRAUBE came out as a form of schrauben,
	# but it is also the noun Schraube. A word that is itself a noun stem is a base form. (0.1 also
	# took any lowercase stem: that let in compound parts like ZEIGE- and plurals like PUNKTE.)
	if w in NOUNS: return True
	# a noun lemma Hunspell stores as a noun stem + ending: AUGE (Aug + e), KATZE, MEINUNG (Meinen +
	# ung); not a verb or adjective form Wiktionary also lists as a noun (SCHAUTE, FÜHRE, NEUE), and
	# not the plural of a noun that is a lemma itself (SCHIFFE, ZELTE)
	if w not in LEMMA or not stem[:1].isupper(): return False
	return not (w in PLURAL or w[:-1] == up(stem) or w[:-2] == up(stem)) or up(stem) not in LEMMA


def fold(s):
	return s.upper().translate(str.maketrans('ÄÖÜ', 'AOU'))


def family(w):
	stem = LEX[w][3] if w in LEX else ''
	return fold(stem or w)[:5]


def load(data):
	"""the lexicon and the word lists; data is the folder with lexicon.tsv and friends"""
	global DATA, NAMES, NOWORDS, STOP, BAD, EXACT, NOUNS, LOWS, ALLOW, KNOWN, KN_WORDS, DAYOUT, LEMMA, PLURAL, TARGET, PRE, POOL, THEMES, THEME, SPECIALS
	DATA = data
	for need in ('lexicon.tsv', 'nounstems.txt', 'lowstems.txt', 'nouns.tsv', 'disallow.txt', 'disallow-exact.txt'):
		if not os.path.exists(os.path.join(data, need)):
			sys.exit(f'gen.py: {need} missing in {data} (--data)')
	NAMES = wordfile(os.path.join(HERE, 'names.txt'))   # not a word at all
	NOWORDS = wordfile(os.path.join(HERE, 'nowords.txt'))   # no word either, but words with its stem stay
	STOP = wordfile(os.path.join(HERE, 'bonusonly.txt'))     # a word, but no target (bonus only)
	BAD = wordfile(os.path.join(data, 'disallow.txt'))       # vulgar or slur: no word, nor any word starting with it
	EXACT = wordfile(os.path.join(data, 'disallow-exact.txt'))   # the same, this word only (ASSI, not ASSISTENT)
	ALLOW = wordfile(os.path.join(HERE, 'allow.txt'))   # bonus words the lexicon lacks
	KNOWN = wordfile(os.path.join(HERE, 'known.txt'))   # targets by hand: words everybody knows that the rules leave out
	KN_WORDS = wordfile(os.path.join(HERE, 'kopfnuss-words.txt'))   # a Kopfnuss's rare words, picked by hand
	DAYOUT = wordfile(os.path.join(HERE, 'notondays.txt'))   # hidden in a Kopfnuss only; a bonus word on a day
	NOUNS = wordfile(os.path.join(data, 'nounstems.txt'))
	LOWS = wordfile(os.path.join(data, 'lowstems.txt'))
	LEMMA, PLURAL, wnames = set(), set(), set()
	with open(os.path.join(data, 'nouns.tsv'), encoding='utf-8') as f:
		for line in f:
			w, k = line.split()
			{'L': LEMMA, 'P': PLURAL, 'N': wnames}[k].add(w)
	LEX.clear()
	with open(os.path.join(data, 'lexicon.tsv'), encoding='utf-8') as f:
		for line in f:
			cols = line.rstrip('\n').split('\t')
			if len(cols) != 7: sys.exit('gen.py: lexicon.tsv is from before the word list (run gen/lexicon.py)')
			w, z, ze, kind, stem, flags, src = cols
			if kind == 'name' or len(w) > 16 or w in NAMES or w in NOWORDS or bad(w): continue
			if kind == 'comp' and w in wnames: continue          # DARMSTADT, BODENSEE: a name, no word
			if src == 'h':
				# not in the word list: kept where the list has a gap, not where it left out a name.
				# A free compound or a noun only as Wiktionary's (APFELKUCHEN; not BACHMANN, JAPAN,
				# CHRISTIAN), a verb, adjective or adverb as Hunspell's (HINBEKOMMEN, IRGENDWOHER)
				if (kind == 'comp' or stem[:1].isupper()) and w not in LEMMA and w not in PLURAL: continue
			# the word list still holds names (LAURA, SEEHOFER, SOLINGEN) and their genitives
			if kind == 'enz' and w not in LEMMA and w not in PLURAL and (w in wnames or
				(w.endswith('S') and w[:-1] in wnames)): continue
			if kind == 'enz' and w in LEMMA:
				kind = 'base'                                     # ZEDER, MINZE: a noun Hunspell lacks
			# BERLINS, PRAGER (a name and its -er), but FREUDE (Freud + e) is a noun
			if up(stem) in NAMES and (w not in LEMMA or w == up(stem) + 'ER'): continue
			LEX[w] = (float(z), float(ze), kind, stem, flags)
	for w in ALLOW - NOWORDS:
		if w not in LEX and not bad(w): LEX[w] = (0.0, 0.0, 'allow', w.capitalize(), '')
	for w in KN_WORDS:
		if w not in LEX and not bad(w): LEX[w] = (0.0, 0.0, 'rare', w.capitalize(), '')
	for w in KNOWN:
		if not bad(w): LEX[w] = (max(KNOWN_ZIPF, LEX[w][0] if w in LEX else 0), 0.0, 'known', w.capitalize(), '')
	for x, stem in short_imperatives(): LEX[x] = (0.0, 0.0, 'imp', stem, '')
	TARGET = {w for w in LEX if why_not_target(w) is None and form_ok(w)}
	# rarer nouns (ZEDER, ILTIS, SCHLEHE): a written corpus under-counts concrete words, so a
	# simple noun of 4-9 letters may go down to NOUN_FLOOR; a compound of two targets may not
	# (a rare compound is a head scratcher). Split against the common targets only.
	TARGET |= {w for w in LEX if w not in TARGET and w in LEMMA and len(w) <= 9
		and why_not_target(w, floor=NOUN_FLOOR) is None and form_ok(w) and split_compound(w) is None}
	TARGET |= {w for w in KNOWN if not bad(w)}
	THEMES, THEME = [], set()
	for name, window, words in themes_file(os.path.join(HERE, 'themes.txt')):
		ok = [w for w in words if theme_ok(w)]
		THEMES.append((name, window, ok)); THEME |= set(ok)
	TARGET |= THEME
	SPECIALS = specials_file(os.path.join(HERE, 'specials.txt'))
	PRE = {w[:i] for w in LEX for i in range(1, len(w))}
	POOL = sorted(w for w in TARGET if 4 <= len(w) <= 9 and w not in DAYOUT)   # what a day is filled with


def themes_file(path):
	"""themes.txt: one group a line, 'Name: WORD WORD ...' or 'Name @MM-DD..MM-DD: ...' for a
	group that only comes in that window of the year"""
	out = []
	with open(path, encoding='utf-8') as f:
		for l in f:
			l = l.split('#')[0].strip()
			if not l: continue
			name, ws = l.split(':', 1)
			m = re.fullmatch(r'(.+?)\s*@(\d\d-\d\d)\.\.(\d\d-\d\d)', name.strip())
			window = (m.group(2), m.group(3)) if m else None
			out.append(((m.group(1) if m else name).strip(), window, ws.upper().split()))
	return out


def theme_ok(w):
	"""a theme word is a target if the lexicon has it as a base form and only its frequency
	or an English count would keep it out (TULPE, MÖWE)"""
	return w in LEX and not bad(w) and why_not_target(w, hand=True) is None and (form_ok(w) or w in LEMMA)


def in_window(window, day):
	if not window: return True
	md = day.strftime('%m-%d')
	a, b = window
	return a <= md <= b if a <= b else (md >= a or md <= b)


# ---------- special days: a holiday's or fun day's own board ----------

def specials_file(path):
	"""specials.txt: 'WHEN Name: own: WORDS | also: WORDS | rare: WORDS' a line (also and rare may be left
	out); WHEN is MM-DD, E+n or E-n (days from Easter Sunday), A1-A4 (the Advent Sundays) or MM-Sn (the
	n-th Sunday of month MM). Own words say the day alone (STOLLEN), also words only beside them (GANS).
	Every word must be in the lexicon, 4-16 letters, no disallowed word (bonusonly.txt's may: the day's
	list wins on its day); rare words (a Kopfnuss's, in
	the order tried) 4-9 letters. -> [(when, name, own, also, rare)]"""
	out = []
	if not os.path.exists(path): return out
	with open(path, encoding='utf-8') as f:
		for n, l in enumerate(f, 1):
			l = l.split('#')[0].strip()
			if not l: continue
			m = re.fullmatch(r'(\d\d-\d\d|E[+-]\d{1,3}|A[1-4]|\d\d-S[1-5])\s+([^:]+?):\s*(.*)', l)
			if not m: sys.exit(f'specials.txt line {n}: not "WHEN Name: own: WORDS | ..."')
			parts = {}
			for p in m.group(3).split('|'):
				k, _, ws = p.partition(':')
				if k.strip() not in ('own', 'also', 'rare') or k.strip() in parts:
					sys.exit(f'specials.txt line {n}: {k.strip()!r}: own, also and rare once each')
				parts[k.strip()] = tuple(dict.fromkeys(ws.upper().split()))
			own, also, rare = parts.get('own', ()), parts.get('also', ()), parts.get('rare', ())
			if len(own) < SPECIAL_OWN: sys.exit(f'specials.txt line {n}: fewer than {SPECIAL_OWN} own words')
			for w in own + also + rare:
				if w not in LEX or bad(w) or not 4 <= len(w) <= (9 if w in rare else 16):
					sys.exit(f'specials.txt line {n}: {w} is not in the lexicon, disallowed or of the wrong length')
			if set(own) & set(also): sys.exit(f'specials.txt line {n}: {sorted(set(own) & set(also))} both own and also')
			out.append((m.group(1), m.group(2).strip(), own, also, rare))
	return out


def easter(year):
	"""Easter Sunday (Gregorian, the anonymous algorithm)"""
	a, b, c = year % 19, year // 100, year % 100
	d, e = b // 4, b % 4
	g = (8 * b + 13) // 25
	h = (19 * a + b - d - g + 15) % 30
	i, k = c // 4, c % 4
	l = (32 + 2 * e + 2 * i - h - k) % 7
	m = (a + 11 * h + 22 * l) // 451
	month = (h + l - 7 * m + 114) // 31
	return datetime.date(year, month, (h + l - 7 * m + 114) % 31 + 1)


def special_when(when, year):
	"""the date a WHEN of specials.txt stands for in year"""
	if when[0] == 'E': return easter(year) + datetime.timedelta(days=int(when[1:]))
	if when[0] == 'A':      # the fourth Advent Sunday is the last Sunday before 25.12.
		xmas = datetime.date(year, 12, 25)
		a4 = xmas - datetime.timedelta(days=(xmas.weekday() + 1) % 7 or 7)
		return a4 - datetime.timedelta(weeks=4 - int(when[1]))
	mm, rest = when.split('-')
	if rest[0] == 'S':
		first = datetime.date(year, int(mm), 1)
		return first + datetime.timedelta(days=(6 - first.weekday()) % 7 + 7 * (int(rest[1]) - 1))
	return datetime.date(year, int(mm), int(rest))


def special_of(day):
	"""day's special (date or YYYY-MM-DD): {'name', 'own', 'also', 'rare', 'words'} of the first line of
	specials.txt that falls on it, or None (always before SPECIAL_FROM)"""
	if isinstance(day, str): day = datetime.date.fromisoformat(day)
	if str(day) < SPECIAL_FROM: return None
	for when, name, own, also, rare in SPECIALS:
		if special_when(when, day.year) == day:
			return {'name': name, 'own': own, 'also': also, 'rare': rare, 'words': own + also}
	return None


def special_rules(date):
	"""(theme words, lines, expected time in s) a special day's board keeps to, by its date (YYYY-MM-DD):
	(least, most), at most, (least, most)"""
	return (SPECIAL_T, SPECIAL_LINES, SPECIAL_TIME) if date >= SPECIAL_EVEN_FROM else SPECIAL_BEFORE


def words_of(d):
	"""day_words for day entry d: a special day's words, none for another day"""
	return day_words(special_of(d['date'])['words'] if d.get('special') else ())


class day_words:
	"""with day_words(words): these words are targets (and none kept off days), for a special day's
	search and checks; drop: no target (a Kopfnuss's rare word, MYRRHE); the lists as they were afterwards"""
	def __init__(self, words, drop=()): self.words, self.drop = set(words), set(drop)
	def __enter__(self):
		global TARGET, DAYOUT
		self.saved = TARGET, DAYOUT
		TARGET, DAYOUT = (TARGET | self.words) - self.drop, DAYOUT - self.words
	def __exit__(self, *_):
		global TARGET, DAYOUT
		TARGET, DAYOUT = self.saved


# ---------- easy boards: a long compound whose parts are targets ----------
LINKS = ('', 'S', 'N', 'EN', 'ES', 'E', 'ER')


def split_compound(w):
	"""(first, link, head) when w is first + link + head, both parts targets of 4+ letters; of
	several splits the one without a link, then the longer first part (KLEIN + GEWERBE, not the
	rarer KLEI + N + GEWERBE)"""
	best = None
	for i in range(4, len(w) - 3):
		a = w[:i]
		if a not in TARGET: continue
		for link in LINKS:
			b = w[i + len(link):] if w[i:i + len(link)] == link else None
			if b and len(b) >= 4 and b in TARGET and b in NOUNS:
				k = (-len(link), len(a))
				if not best or k > best[0]: best = (k, (a, link, b))
	return best[1] if best else None


def umlaut_plural(b):
	"""PLÄTZE, KRÄFTE, LÄNDER: an umlaut plural whose singular is a noun stem (Hunspell keeps
	some umlaut plurals as stems of their own, as HÜTE)"""
	for i in range(len(b) - 1, -1, -1):
		if b[i] in 'ÄÖÜ':
			s = b[:i] + {'Ä': 'A', 'Ö': 'O', 'Ü': 'U'}[b[i]] + b[i + 1:]
			return any(s.endswith(e) and s[:len(s) - len(e)] in NOUNS for e in ('E', 'ER'))
	return False


def long_compounds(dic):
	"""12-16 letter nouns from wordfreq (Zipf >= 2.5) that Hunspell takes capitalised only, split
	into two target parts. The wordfreq and Hunspell part is cached in DATA/long.tsv (wordfreq is
	needed once); the rules are applied on every run, so the cache doesn't go stale with them."""
	cache = os.path.join(DATA, 'long.tsv')
	if os.path.exists(cache):
		with open(cache, encoding='utf-8') as f:
			first = f.readline()
		if not first.startswith('# raw'): os.remove(cache)        # 0.1's cache held filtered words
	if not os.path.exists(cache):
		from wordfreq import top_n_list, zipf_frequency
		raw = []
		for w in top_n_list('de', 300000):
			if not re.fullmatch(r'[a-zäöü]{12,16}', w): continue      # no ß: SS would make it longer
			z = zipf_frequency(w, 'de')
			if z < 2.5: continue
			# a noun: Hunspell takes it capitalised only (adverbs, verbs, adjectives also lowercase)
			if not dic.lookup(w.capitalize()) or dic.lookup(w): continue
			raw.append((w.upper(), z))
		with open(cache, 'w', encoding='utf-8') as f:
			f.write('# raw: 12-16 letter wordfreq nouns, Hunspell capitalised only (gen.py long_compounds)\n')
			f.writelines(f'{w}\t{z:.2f}\n' for w, z in raw)
	with open(cache, encoding='utf-8') as f:
		raw = [(l.split('\t')[0], float(l.split('\t')[1])) for l in f if l.strip() and not l.startswith('#')]
	out = []
	for W, z in raw:
		if bad(W) or W in STOP or W in NAMES: continue
		parts = split_compound(W)
		if not parts or DAYOUT & set(parts): continue
		h = LEX[parts[2]]
		if h[2] != 'base' or not h[3][:1].isupper() or up(h[3]) != parts[2] or umlaut_plural(parts[2]): continue   # head: a noun in its base form
		if W not in LEMMA: continue                                  # a compound Wiktionary has (no DARMSTADT)
		out.append((W, z))
	return out


# ---------- the board ----------
def E(a, b):
	return (a, b) if a < b else (b, a)


def trace(letters, edges):
	adj = {i: [] for i in range(N * N)}
	for a, b in edges: adj[a].append(b); adj[b].append(a)
	found = {}
	def dfs(path, s):
		if len(s) >= 4 and s in LEX: found.setdefault(s, []).append(list(path))
		if s not in PRE: return
		for j in adj[path[-1]]:
			if j not in path:
				path.append(j); dfs(path, s + letters[j]); path.pop()
	for i in range(N * N): dfs([i], letters[i])
	return found


def evaluate(letters, edges, extra=(), out=()):
	"""targets: every traceable target word (plus `extra`: an easy board's headline, a Kopfnuss's rare
	word; without `out`: DAYOUT on a day); lines no target uses are dropped and the search repeated.
	Each target's paths come in order_paths()'s order."""
	for _ in range(4):
		found = trace(letters, edges)
		targets = {w: p for w, p in found.items() if w in TARGET and w not in out or w in extra}
		used = set()
		for ps in targets.values():
			for p in ps: used |= {E(a, b) for a, b in zip(p, p[1:])}
		if used == edges: break
		edges = used
	nodes = {i for ps in targets.values() for p in ps for i in p}
	bonus = {w: p for w, p in found.items() if w not in targets}
	return edges, order_paths(targets), bonus, nodes


CORE_W = 4           # score per word of a board's word core, up to CORE_CAP: over a year, 56 % of
CORE_CAP = 5         # the days get one (3 points: 45 %; none: 16 %)


def core(targets):
	"""the board's biggest word core: for one target a, the targets holding a, plus those holding it
	not at their start (POST in POSTEN, VORPOSTEN, APOSTEL: 3 + 2 = 5). The family term (first five
	letters) misses a word inside another."""
	ts = list(targets)
	best = 0
	for a in ts:
		k = 0
		for b in ts:
			if b != a and a in b: k += 1 if b.startswith(a) else 2
		best = max(best, k)
	return best


def score(targets, bonus):
	fams = {}
	for w in targets: fams[family(w)] = fams.get(family(w), 0) + 1
	big = max(fams.values())
	n7 = sum(1 for w in targets if len(w) >= 7)
	head = max(len(w) for w in targets)
	return (- 6 * abs(len(targets) - 14) - 5 * max(0, n7 - 3) + (4 if head >= 9 else 0)
		+ 2 * min(len(bonus), 6) + 3 * len(fams) - 4 * max(0, big - len(targets) // 3)
		+ CORE_W * min(core(targets), CORE_CAP))


def page_fam(w):
	"""the page's family prefix (src/core/game.js fam): up to 5 letters, never the whole word"""
	return w[:min(5, len(w) - 1)]


def busiest(edges):
	"""the most lines at one letter"""
	deg = [0] * (N * N)
	for a, b in edges: deg[a] += 1; deg[b] += 1
	return max(deg)


def draft3(edges, targets):
	"""the board's expected time in s as the page's formula has it (src/core/timing.js expected,
	factor 1): a word opening a family costs e^(0.75 + 0.68 x mean lines at its first path's cells)
	- 1 s, a word of a found family at most 3 letters longer 1.5 s + 0.3 s per letter; cheapest first.
	targets: {word: [paths]}"""
	deg = [0] * (N * N)
	for a, b in edges: deg[a] += 1; deg[b] += 1
	cost = {w: math.exp(0.75 + 0.68 * sum(deg[i] for i in ps[0]) / len(ps[0])) - 1 for w, ps in targets.items()}
	total = 0.0; seen = []
	for w in sorted(cost, key=lambda w: (cost[w], w)):
		fol = any((w.startswith(page_fam(u)) or u.startswith(page_fam(w))) and len(w) - len(u) <= 3 for u in seen)
		total += 1.5 + 0.3 * len(w) if fol else cost[w]
		seen.append(w)
	return total


ORDER_MAX = 200000   # path combinations tried in full by order_paths; more (none in a year's batch: 10,368 at most)
                     # go word by word


def order_paths(targets):
	"""{word: [paths]} with each word's paths reordered: the page shows only a target's first path and
	hints follow it, so the first paths together keep the fewest lines on the board at the start, then
	share the most lines (the sum of squares of how many first paths use each line), so that what a
	found word frees is a line no open word needs; a line only another path of the same word used
	would stand on the board for nothing. Ties keep the order as it was, so ordered paths stay as they
	are. The other paths follow in their old order."""
	multi = sorted(w for w, ps in targets.items() if len(ps) > 1)
	if not multi: return targets
	lines = lambda p: [E(a, b) for a, b in zip(p, p[1:])]
	base = {}
	for w, ps in targets.items():
		if w not in multi:
			for l in lines(ps[0]): base[l] = base.get(l, 0) + 1
	L = {w: [lines(p) for p in targets[w]] for w in multi}

	def key(pick):
		u = dict(base)
		for w, i in zip(multi, pick):
			for l in L[w][i]: u[l] = u.get(l, 0) + 1
		return (len(u), -sum(v * v for v in u.values()))
	if math.prod(len(L[w]) for w in multi) <= ORDER_MAX:
		best = min(itertools.product(*[range(len(L[w])) for w in multi]), key=key)
	else:
		best = [0] * len(multi)
		while True:
			was = list(best)
			for k, w in enumerate(multi):
				best[k] = min(range(len(L[w])), key=lambda i: (key(best[:k] + [i] + best[k + 1:]), i != best[k], i))
			if best == was: break
	out = dict(targets)
	for w, i in zip(multi, best):
		if i: out[w] = [targets[w][i]] + targets[w][:i] + targets[w][i + 1:]
	return out


def board_id(letters, edges):
	s = ''.join(letters) + ';' + ','.join(f'{a}-{b}' for a, b in sorted(edges))
	return 'b' + hashlib.sha1(s.encode('utf-8')).hexdigest()[:10]


def pairs_of(words):
	return {tuple(sorted(p)) for p in itertools.combinations(words, 2)}


def need(word, head):
	"""letters word needs beyond those of head (an easy board's headline)"""
	have = list(head); n = 0
	for ch in word:
		if ch in have: have.remove(ch)
		else: n += 1
	return n


def easy_words(group, head):
	"""the group's words that fit next to head: they need no more letters than the cells left"""
	return [w for w in group[2] if need(w, head) <= N * N - len(head)]


def rust(name):
	"""gen/NAME.rs compiled (with board.rs), beside Python's own cache: named by its source and the
	machine, so a changed source or another computer on the same folder compiles its own"""
	import platform, shutil, subprocess, tempfile
	h = hashlib.sha1()
	for f in ('board.rs', name + '.rs'):
		with open(os.path.join(HERE, f), 'rb') as s: h.update(s.read())
	exe = os.path.join(HERE, '__pycache__', f'{name}-{platform.system()}-{platform.machine()}-{h.hexdigest()[:10]}'.lower())
	if os.path.exists(exe): return exe
	if not shutil.which('rustc'): sys.exit(f'gen.py: rustc is missing (the board search, gen/{name}.rs)')
	os.makedirs(os.path.dirname(exe), exist_ok=True)
	with tempfile.TemporaryDirectory(dir=os.path.dirname(exe)) as tmp:      # two runs at once: each its own files
		part = os.path.join(tmp, name)
		subprocess.run(['rustc', '-O', '--edition', '2021', '-o', part, os.path.join(HERE, name + '.rs')], check=True)
		os.replace(part, exe)
	return exe


def rust_lines(name, text):
	"""the output lines of gen/NAME.rs for these input lines, split, as they come"""
	import subprocess
	p = subprocess.Popen([rust(name)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, encoding='utf-8')
	p.stdin.write('\n'.join(text)); p.stdin.close()      # it reads everything before it writes a line
	for l in p.stdout: yield l.split()
	if p.wait(): sys.exit(f'gen.py: {name}.rs ended early (exit {p.returncode})')


def edge_set(s):
	return {tuple(map(int, e.split('-'))) for e in s.split(',')}


def special_distinct(th):
	"""a special day's theme words that count (day.rs distinct): one a family, the longest; none inside
	another (KNALL beside KNALLER): a compound and its parts overlap cheaply and say the day once"""
	beats = lambda y, x: len(y) > len(x) or len(y) == len(x) and y < x
	return sorted(x for x in th if not any(beats(y, x) and (x in y or family(y) == family(x)) for y in th))


def day_check(v, score_said, letters, edges, avoid, pairs):
	"""the day board day.rs found for variant v (day_search), by this file's own evaluate(), score()
	and draft3(), as a batch entry; a board that breaks a rule here is an error. A special day's variant
	(own words given) under its rules, the entry with special {name}"""
	seed, (name, _, words), head, _, own = v
	e2, targets, bonus, nodes = evaluate(letters, edges, {head} if head else (), DAYOUT)
	long = max(targets, key=lambda w: (len(w), w))
	th = sorted(w for w in targets if w in words)
	if own: th = special_distinct(th)
	parts = split_compound(head) if head else None
	s = score(targets, bonus) + (SPECIAL_THEMEW * len(th) if own else 0)
	tmin, tmax = SPECIAL_T if own else (2, 3)
	off = [n for n, ok in (('lines', e2 == edges), ('letters', len(nodes) == N * N), ('targets', 12 <= len(targets) <= 16 and len(long) >= 7),
		('theme', tmin <= len(th) <= tmax and not pairs_of(th) & pairs), ('headline', {head, parts[0], parts[2]} <= set(targets) if head else long not in avoid),
		('own words', not own or long in own and len(set(th) & set(own)) >= SPECIAL_OWN),
		('too hard', len(edges) <= (SPECIAL_LINES if own else DAY_LINES) and busiest(edges) <= DAY_BUSY), ('score', s == score_said)) if not ok]
	if off: sys.exit(f"gen.py: day.rs and this file disagree on a board (seed {seed}): {', '.join(off)}")
	# a target with several paths: draft3 takes the first, which may be another one than in day.rs
	t = draft3(edges, targets)
	if t > HARD_CAP or own and not SPECIAL_TIME[0] <= t <= SPECIAL_TIME[1]: return None
	return {
		'id': board_id(letters, edges), 'seed': seed, 'score': s, 'easy': bool(head), 'headline': head or long,
		**({'special': {'name': name}} if own else {}),
		'theme': {'group': name, 'words': th},
		'letters': letters, 'edges': sorted(list(e) for e in edges),
		'targets': {w: {'z': round(LEX[w][0] if w in LEX else HEADZ.get(w, 0.0), 2), 'fam': family(w), 'paths': p}
			for w, p in sorted(targets.items())},
		'bonus': sorted(bonus_words(letters, edges, targets, bonus)),
	}


def day_search(days, avoid=frozenset(), pairs=frozenset(), jobs=1, recent=None, least=None):
	"""{key: (board or None, tries, kept)} for days {key: [variant, ...]}: the variants are tried in turn
	until one has a board. A variant (seed, group, headline or None, words to place, own words or ()):
	2 or 3 words of the group (name, window, words) as targets, an easy board's headline placed first; a
	special day's (own words given) SPECIAL_T (least: at least so many), its words targets by day_words. avoid: headlines
	already used (all batches); pairs: theme-word pairs already used. Of the first DAY_PICK boards in
	MAX_TRIES tries that keep a day's rules the best by score(); a normal board (no headline, not special) of the
	first DAY_NPICK by score() less DAY_REPEAT for each of its targets in recent[key] (day_recent). The search is
	day.rs's, in jobs threads."""
	fam = {}
	f = lambda w: fam.setdefault(family(w), len(fam))
	dash = lambda ws: ','.join(ws) or '-'
	rules = {'maxlines': DAY_LINES, 'busy': DAY_BUSY, 'cap': HARD_CAP, 'corew': CORE_W, 'corecap': CORE_CAP,
		'pick': DAY_PICK, 'probe': EASY_PROBE, 'fill': DAY_FILL, 'threads': jobs, 'smin': least or SPECIAL_T[0], 'smax': SPECIAL_T[1],
		'sown': SPECIAL_OWN, 'slines': SPECIAL_LINES, 'sfloor': SPECIAL_TIME[0], 'scap': SPECIAL_TIME[1], 'sthemew': SPECIAL_THEMEW,
		'npick': DAY_NPICK, 'repeatw': DAY_REPEAT}
	text = [f'o {k} {v}' for k, v in rules.items()] + [f't {w} {f(w)}' for w in sorted(TARGET - DAYOUT)]
	text += [f'b {w}' for w in sorted(LEX) if w not in TARGET or w in DAYOUT] + [f'p {w}' for w in POOL for _ in range(KNOWN_PICK if w in KNOWN else 1)]
	text += [f'a {w}' for w in sorted(avoid)] + [f'x {a} {b}' for a, b in sorted(pairs)]
	keys, res, todo = list(days), {}, dict(days)
	while todo:
		ask = []
		for i, k in enumerate(keys):
			if k not in todo: continue
			ask.append(f'd {i}')
			if (recent or {}).get(k): ask.append(f"r {','.join(sorted(recent[k]))}")
			for seed, (name, _, words), head, put, own in todo[k]:
				tries = MAX_TRIES if head or own else MAX_TRIES * DAY_NPICK // DAY_PICK
				ask.append(f"v {seed} {tries} {head or '-'} {f(head) if head else 0} {dash(split_compound(head)[::2] if head else [])} "
					f"{dash([w for w in words if w not in DAYOUT])} {dash([w for w in put if w not in DAYOUT])} {dash(own)}")
		for kind, i, *r in rust_lines('day', text + ask):
			k = keys[int(i)]
			if kind == 'n': res[k] = (None, 0, 0); del todo[k]; continue
			n, s, tries, kept = map(int, r[:4])
			b = day_check(todo[k][n], s, list(r[4]), edge_set(r[5]), avoid, pairs)
			if b: res[k] = (b, tries, kept); del todo[k]
			else: todo[k] = [(todo[k][n][0] + 1000003, *todo[k][n][1:])] + todo[k][n + 1:]   # over the cap after all: another seed
		if set(todo) - set(days): sys.exit('gen.py: the day search ended early')
	return res


def board(seed, group, avoid=frozenset(), pairs=frozenset(), headline=None, place_words=None, recent=frozenset()):
	"""one day board (day_search): (board or None, tries, kept, seconds)"""
	t0 = time.time()
	b, tries, kept = day_search({0: [(seed, group, headline, place_words or group[2], ())]}, avoid, pairs, recent={0: recent})[0]
	return b, tries, kept, time.time() - t0


def day_recent(days, date):
	"""the targets of the days (batch entries) within DAY_RECENT days before date"""
	day = datetime.date.fromisoformat(str(date))
	return {w for d in days if 0 < (day - datetime.date.fromisoformat(d['date'])).days <= DAY_RECENT for w in d['targets']}


HEADZ = {}   # an easy board's headline: its wordfreq Zipf (the lexicon stops at 12 letters)


def easy_days(n, rng, per_week=2):
	"""which day indexes get an easy board: per_week in each 7 days, never two days in a row"""
	days = set()
	for w0 in range(0, n, 7):
		span = list(range(w0, min(n, w0 + 7)))
		k = round(per_week * len(span) / 7)
		for _ in range(200):
			pick = sorted(rng.sample(span, k)) if k <= len(span) else span
			ok = all(b - a >= 2 for a, b in zip(pick, pick[1:])) and not (pick and pick[0] - 1 in days)
			if ok: days |= set(pick); break
	return days


def ranked_groups(day, last, order):
	"""the theme groups for day, best first: a group in its window that has rested longest
	against its gap (MIN_GAP, a seasonal one SEASON_GAP); last: name -> date last used;
	order: name -> rank among groups never used (random, from the batch seed).
	A group never used counts as rested twice its gap, so a seasonal group used once in its
	window comes back before all unused groups are through (run 4: Advent once in its 27 days);
	a seasonal group never used comes first on its window's first day"""
	def key(g):
		name, window, words = g
		gap = SEASON_GAP if window else MIN_GAP
		if name in last: r = (day - last[name]).days / gap
		else: r = 1e9 if window else 2.0 - order[name] / 1000
		return (-r, order[name])
	return sorted((g for g in THEMES if in_window(g[1], day) and len(g[2]) >= 2), key=key)


def batches(out):
	"""every batch file in out: [(file name, batch)] by start date"""
	res = []
	for fn in sorted(os.listdir(out)):
		if re.fullmatch(r'batch-\d{4}-\d{2}-\d{2}\.json', fn):
			with open(os.path.join(out, fn), encoding='utf-8') as f:
				res.append((fn, json.load(f)))
	return res


def bonus_words(letters, edges, targets, found=None):
	"""every bonus word of a board: what trace() finds that is no target, plus the words only
	Hunspell knows (hunbonus); found: trace()'s non-targets when already known. {word: paths}"""
	import hunbonus
	if found is None:
		found = {w: p for w, p in trace(letters, edges).items() if w not in targets}
	bonus = dict(found)
	for w, ps in hunbonus.extra(letters, edges, set(targets) | set(bonus)).items(): bonus[w] = ps
	return bonus


def rebonus(a):
	"""every day gets its bonus list by today's rules, and so does its Kopfnuss; the board, its
	targets and its id stay. Refuses when a board's targets would change (that needs --redo or
	--kopfnuss-redo). Days before rules-from.txt's date stay as played."""
	start = rules_from()
	written = []
	for fn, batch in batches(a.out):
		added = removed = days = kns = 0
		for d in batch['days']:
			if d['date'] < start: continue
			with words_of(d):
				edges = {tuple(e) for e in d['edges']}
				found = trace(d['letters'], edges)
				t = set(d['targets'])
				if {w for w in found if w in TARGET and w not in DAYOUT or w == d['headline']} != t:
					sys.exit(f"gen.py --rebonus: {d['date']}: the targets changed; --redo that day first")
				new = sorted(bonus_words(d['letters'], edges, t, {w: p for w, p in found.items() if w not in t}))
				old = set(d['bonus'])
				if set(new) != old:
					days += 1; added += len(set(new) - old); removed += len(old - set(new))
					print(f"{d['date']}: +{' +'.join(sorted(set(new) - old)) or '-'}"
						+ (f" -{' -'.join(sorted(old - set(new)))}" if old - set(new) else ''), flush=True)
				d['bonus'] = new
				k = d.get('kn')
				if not k: continue
				edges = {tuple(e) for e in k['edges']}
				found = trace(k['letters'], edges)
				t = set(k['targets'])
				if {w for w in found if w in TARGET or w == k['rare']} != t:
					sys.exit(f"gen.py --rebonus: {d['date']}'s Kopfnuss: the targets changed; --kopfnuss-redo it first")
				new = sorted(bonus_words(k['letters'], edges, t, {w: p for w, p in found.items() if w not in t}))
				if set(new) != set(k['bonus']): kns += 1
				k['bonus'] = new
		write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
		print(f'wrote {fn}: {days} days changed, {added} bonus words added, {removed} removed; {kns} Kopfnüsse changed', flush=True)
		written.append(fn)
	glosses(a, written)


def redo_seed(batch, d):
	return int(hashlib.sha1(f"{batch['seed']}-{d['date']}-redo{d.get('redo', 0) + 1}".encode()).hexdigest()[:8], 16)


def special_variants(seed, sp):
	"""what day_search tries in turn for special day sp (special_of): its words as one group, own words
	first, SPECIAL_SEEDS seeds"""
	g = (sp['name'], None, list(sp['words']))
	return [(s, g, None, g[2], sp['own']) for s in range(seed, seed + SPECIAL_SEEDS)]


def special_pairs(days, date):
	"""the theme pairs of the special days within SPECIAL_PAIRS days of date, date's own aside; days:
	[(date, theme words)]. Only special days count for a special day: its words are its own list's"""
	day = datetime.date.fromisoformat(date)
	return {p for d, ws in days if d != date and abs((datetime.date.fromisoformat(d) - day).days) <= SPECIAL_PAIRS
		for p in pairs_of(ws)}


def special_board(seed, sp, date, avoid, sdays, jobs=1):
	"""a board for special day sp on date (day_search under day_words) with SPECIAL_WANT of its words, else
	with SPECIAL_T's least, or None"""
	with day_words(sp['words']):
		for least in (SPECIAL_WANT, SPECIAL_T[0]):
			b = day_search({0: special_variants(seed, sp)}, frozenset(avoid), frozenset(special_pairs(sdays, date)), jobs, least=least)[0][0]
			if b: return b


def redo_variants(batch, d, avoid, longs):
	"""what day_search tries in turn for a new board for day d of batch (see redo), a normal day"""
	groups = {g[0]: g for g in THEMES}
	day = datetime.date.fromisoformat(d['date'])
	seed = redo_seed(batch, d)
	g = groups.get(d.get('theme', {}).get('group'))
	out = []
	if g and d.get('easy'):
		# the same headline if it is still fine, else other compounds in a seeded order, at most 100
		# (20 let a day redone after a list change lose its easy board: none of them built one)
		rest = [w for w in longs if w != d['headline']]
		random.Random(seed).shuffle(rest)
		for w in ([d['headline']] if d['headline'] in longs else []) + rest:
			parts = split_compound(w)
			if w in avoid or not parts: continue
			fit = [x for x in easy_words(g, w) if x not in parts[::2]] + [x for x in g[2] if x in parts[::2]]
			if len(fit) >= 2: out.append((seed, g, w, fit, ()))
			if len(out) == 100: break
	for gg in ([g] if g else []) + [x for x in THEMES if x is not g and in_window(x[1], day) and len(x[2]) >= 2]:
		out += [(s, gg, None, gg[2], ()) for s in range(seed, seed + 3)]
	return out


def clashes(b, avoid, pairs):
	"""a redone board that takes a headline or theme pair already used (a day redone in parallel
	could not see the others); only what redo_day itself avoids, or a day could never settle"""
	return b['headline'] in avoid or bool(pairs_of(b['theme']['words']) & pairs)


def redo(a, dates):
	"""new boards for the given days only, inside their batch (after a list fix: every other
	day keeps its board and id). A redone day keeps its theme group (and an easy day its
	headline when that still works) and avoids every other day's headline and theme pairs in
	all batches; its seed is the day's seed with the redo count, recorded as 'redo'.
	--jobs N: the search in N threads. In rounds: each makes its days seeing every day
	settled so far; then, in date order, a day whose headline or theme pair an earlier day of the
	round took goes to the next round, the others are settled (the first always is). The same
	seeds and rules, so a second run gives the same boards. A special day (special_of) gets its special
	board, one after the other after the normal days, each seeing the ones before; theme pairs count
	among special days only (special_pairs), and a normal day's among normal days."""
	import hunbonus
	all_b = batches(a.out)
	want = set(dates)
	hit = [(fn, b) for fn, b in all_b if want & {d['date'] for d in b['days']}]
	if len(hit) != 1: sys.exit(f'gen.py --redo: the days must lie in one batch (found {len(hit)})')
	fn, batch = hit[0]
	if want - {d['date'] for d in batch['days']}: sys.exit(f'gen.py --redo: {sorted(want)} not all in {fn}')
	avoid, pairs, sdays = set(), set(), []
	for _, b in all_b:
		for d in b['days']:
			if d['date'] in want: continue
			avoid.add(d['headline'])
			if d.get('easy') and split_compound(d['headline']): avoid |= set(split_compound(d['headline'])[::2])
			if d.get('special'): sdays.append((d['date'], d['theme']['words']))
			elif d.get('theme'): pairs |= pairs_of(d['theme']['words'])
	longs = [w for w, z in long_compounds(hunbonus.D) if len(w) <= 12]   # the lexicon stops at 12 letters
	for w, z in long_compounds(hunbonus.D): HEADZ[w] = z
	idx = [i for i, d in enumerate(batch['days']) if d['date'] in want]
	old = {i: batch['days'][i] for i in idx}
	special = {i: special_of(old[i]['date']) for i in idx if special_of(old[i]['date'])}

	def settle(i, b):
		d = old[i]
		b['date'] = d['date']; b['redo'] = d.get('redo', 0) + 1
		if d.get('kn'): b['kn'] = d['kn']      # the day's Kopfnuss is a board of its own: it stays
		batch['days'][i] = b
		avoid.add(b['headline'])
		if b['easy']: avoid.update(split_compound(b['headline'])[::2])
		if b.get('special'): sdays.append((b['date'], b['theme']['words']))
		else: pairs.update(pairs_of(b['theme']['words']))
		print(f"{d['date']} redo {b['redo']}: {d['id']} -> {b['id']}{' easy' if b['easy'] else ''} [{b['theme']['group']}: "
			f"{' '.join(b['theme']['words'])}] {len(b['targets'])} targets | "
			+ ' '.join(sorted(b['targets'], key=lambda w: (-len(w), w))), flush=True)

	# a normal board's pick depends on the days before it (day_recent): with DAY_REPEAT the days go one by one
	# in date order, each seeing every day settled before it; else in rounds, all at once
	every = lambda: [d for _, b in all_b for d in b['days']]
	todo, rnd = [i for i in idx if i not in special], 0
	while todo:
		rnd += 1
		part = todo[:1] if DAY_REPEAT else todo
		done = day_search({i: redo_variants(batch, old[i], avoid, longs) for i in part}, frozenset(avoid), frozenset(pairs), a.jobs,
			{i: day_recent(every(), old[i]['date']) for i in part} if DAY_REPEAT else None)
		nxt = []
		for i in part:
			b, d = done[i][0], old[i]
			if not b: sys.exit(f"{d['date']}: no board for the redo")
			if clashes(b, avoid, pairs): nxt.append(i); continue
			settle(i, b)
		if len(part) > 1: print(f'round {rnd}: {len(part)} days, {len(nxt)} to the next round (a headline or theme pair taken)', flush=True)
		if len(nxt) == len(part): sys.exit(f'gen.py --redo: round {rnd} settled no day')
		todo = nxt + todo[len(part):]
	for i in sorted(special):
		b = special_board(redo_seed(batch, old[i]), special[i], old[i]['date'], avoid, sdays, a.jobs)
		if not b: sys.exit(f"{old[i]['date']}: no board for {special[i]['name']}")
		settle(i, b)
	write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
	print('wrote', fn, flush=True)
	clash = [batch['days'][i]['date'] for i in idx if batch['days'][i].get('kn') and set(batch['days'][i]['kn']['targets']) & kn_apart(batch['days'][i])]
	if clash: print(f"a Kopfnuss takes a target of its new day on {', '.join(clash)}: gen.py --kopfnuss-redo them", flush=True)
	glosses(a, [fn])


# ---------- Kopfnüsse: one hard extra board a day, each with one rare word ----------

KN_TRIES = int(os.environ.get('KN_TRIES', 480000))   # tries per rare word and use, in kn.rs (the env:
                                                  # tests only, as MAX_TRIES); 60,000 left a day 3 boards
                                                  # to pick from in the middle, these 23
KN_LINES = 21        # a Kopfnuss has KN_LINES to KN_MAXLINES lines (more get frustrating), and
KN_MAXLINES = 22     # draft3 over KN_CAP
KN_CAP = 350         # s
KN_TOP = 410         # s, and at most this: more lines at the words' cells get tiring, not harder to know
KN_PATHS = 300       # fewer 4-letter paths than this (paths4): with more, a player tried letters at random instead of
                     # thinking of words (302 and 306: over ten minutes each, the four before them 214-246: five to
                     # eight), and draft3 doesn't see it
KN_PATHS_FROM = os.environ.get('KN_PATHS_FROM', '2026-12-23')   # the Kopfnüsse before it stay as played
KN_OPENERS = 3       # at least so many targets free a line when found first (openers): with fewer the board stays shut
                     # word after word, then falls apart at the end (one of 16: over 13 minutes)
KN_OPENERS_FROM = os.environ.get('KN_OPENERS_FROM', '2026-12-24')   # the Kopfnüsse before it stay as played
# hard by its words, as hard as aimed at: the targets' mean Zipf (the rare word not counted) within
# KN_BAND of KN_AIM, the board nearest to it of KN_TRIES; the rarest board (2.2's rule, mean Zipf
# about 3.0) took one player over twelve minutes, 3.6-4.3 two to four; aimed at five to seven
KN_BAND = 0.1


def kn_aim(aim):
	"""aim the Kopfnuss search at a mean Zipf: filled with words of Zipf under KN_FILL and from KN_FILL_LO
	up, as most words are rare and a fill from all of them lands far under the aim (measured 2026-12-16,
	16 rare words: aimed at 3.3 all found a board, at 3.5 12 of 16)"""
	global KN_AIM, KN_FILL, KN_FILL_LO
	KN_AIM, KN_FILL, KN_FILL_LO = aim, min(4.5, aim + 1.0), aim - 0.3


kn_aim(float(os.environ.get('KN_AIM', 3.3)))   # one player's preview 2026-12-16: 3.3 felt right (5:19), 3.5 7:20
KN_COMMON = 4.5      # at most KN_MAXCOMMON targets of this Zipf or more,
KN_MAXCOMMON = 1
KN_MAXCORE = 3       # no big word core (core()): its words give each other away
KN_KEEP = 5          # the boards nearest the aim kn.rs hands back for a word: the first that passes here is taken
# the other targets come back less: each target of a Kopfnuss of the KN_RECENT days around counts against a
# board, KN_REPEAT the day after and less each day further off (kn_recent), so within the band the words
# decide and the mean Zipf only between equals. Measured on the 328 Kopfnüsse from 2027-01-02: targets back within 7 days
# 44 instead of 304 (0.05 for each, near or far, and 60,000 tries), boards without a target of the 14 days before 246 instead of 89
KN_RECENT = int(os.environ.get('KN_RECENT', 30))
KN_REPEAT = float(os.environ.get('KN_REPEAT', 1))
# a Kopfnuss takes no target of its own day's board (from KN_APART_FROM; before it they stay as played: 28 of 340
# dates from 2026-12-21 had one, a special day's words or a reversed pair such as EBER and REBE)
KN_APART_FROM = os.environ.get('KN_APART_FROM', '2026-12-22')
KN_RESEED = 3        # --kopfnuss-redo: a day without a board tries so many more seeds
KN_SPECIAL = 2       # a special day's Kopfnuss: at least so many of its words as targets
KN_SPECIAL_SEEDS = 12  # ... and so many seeds a word: the day's rare word is worth more tries (MYRRHE: the tenth)
KN_GAP = 120         # days before a rare word comes back, on a new board; short of words, the gap
KN_GAP_STEP = 10     # shrinks by this, never to commoner words
KN_PEOPLE = re.compile(r'^(?:\[[^\]]*\] )?(?:Staatsbürger|Einwohner|Bewohner|Angehörige|Anhänger)|anhängt|Volksstamm|^(?:\[[^\]]*\] )?Person, die aus .* stammt')


def rare_ok(w):
	"""a rare word for a Kopfnuss: picked by hand (kopfnuss-words.txt), no target. Its meaning is the
	other half (rare_gloss_ok)"""
	return w in KN_WORDS and w in LEX and 4 <= len(w) <= 9 and w not in TARGET


def rare_gloss_ok(w, expl):
	"""its explanation (gloss.py's form, after gloss-fix.txt): the first entry the word's own (or
	German Wikipedia's article on it) and a noun, with a meaning; nothing marked derogatory; not the
	member of a people, a nation or a faith (KN_PEOPLE on the first meaning: they teach little as
	the one word to learn)"""
	import gloss
	if not expl or expl[0][1] != 'Substantiv' or not expl[0][2]: return False
	if gloss.key(expl[0][0]) != w and expl[0][3:] != [gloss.WP]: return False
	if KN_PEOPLE.search(expl[0][2][0]): return False
	return not any('abwertend' in m for e in expl for m in e[2])


def rare_meanings(words, data):
	"""{word: explanation} for the words a Kopfnuss can teach: Wiktionary's meaning, or German
	Wikipedia's lead sentence when Wiktionary has no entry at all (gloss.py); gloss-fix.txt applied"""
	import gloss
	expl, _ = gloss.build(set(words), data)
	for w, e in gloss.wiki({w for w in words if not expl[w]}, data).items():
		if e: expl[w] = e
	gloss.apply_fixes(expl, gloss.fixes(os.path.join(HERE, 'gloss-fix.txt')), data)
	return {w: expl[w] for w in words if rare_gloss_ok(w, expl[w])}


def rare_hidden(w):
	"""no target inside the rare word: finding HAUS and SCHUH gives HAUSSCHUH away (the word itself
	aside: a special day's rare word may be a target elsewhere)"""
	return not any(w[i:j] in TARGET for i in range(len(w)) for j in range(i + 4, len(w) + 1) if j - i < len(w))


def paths4(edges):
	"""the walks of 4 different letters along a board's lines, each counted from both ends (kn.rs counts the same)"""
	adj = {}
	for x, y in edges: adj.setdefault(x, set()).add(y); adj.setdefault(y, set()).add(x)
	return sum(1 for a in adj for b in adj[a] for c in adj[b] - {a} for _ in adj[c] - {a, b})


def openers(paths):
	"""how many targets free a line when found first: a line of their first path no other target's first path
	needs; paths: {target: its paths} (kn.rs counts on the path it traced first, so kn_check asks again)"""
	lines = [{(min(e), max(e)) for e in zip(p[0], p[0][1:])} for p in paths.values()]
	return sum(1 for k, a in enumerate(lines) if a - set().union(*lines[:k], *lines[k + 1:]))


def kn_mean(targets, rare):
	"""the mean Zipf of a Kopfnuss's targets beside its rare word"""
	zs = [LEX[w][0] for w in targets if w != rare]
	return sum(zs) / len(zs)


def kn_words_off(targets, rare):
	"""what keeps a Kopfnuss's words from the rules, or None"""
	if not rare_hidden(rare): return 'a target inside the rare word'
	n = sum(LEX[w][0] >= KN_COMMON for w in targets if w != rare)
	if n > KN_MAXCOMMON: return f'{n} common targets'
	if core(targets) > KN_MAXCORE: return f'a word core of {core(targets)}'
	if abs(kn_mean(targets, rare) - KN_AIM) > KN_BAND: return f'mean Zipf {kn_mean(targets, rare):.2f}, not {KN_AIM:.2f} ± {KN_BAND}'
	return None


def kn_check(rare, seed, letters, edges, theme=(), apart=()):
	"""the Kopfnuss of a board kn.rs found, by this file's own evaluate() and draft3(); None when a rule
	fails here. A board that traces to other lines or targets than kn.rs said is an error. theme: a
	special day's words, KN_SPECIAL of them targets; apart: words that may not be targets (kn_apart)"""
	e2, targets, bonus, nodes = evaluate(letters, edges, {rare})
	if e2 != edges or rare not in targets or len(nodes) < N * N or not 12 <= len(targets) <= 16 \
		or theme and len(set(theme) & set(targets)) < KN_SPECIAL or set(apart) & set(targets) or paths4(edges) >= KN_PATHS:
		sys.exit(f'gen.py: kn.rs and evaluate() disagree on a board (seed {seed})')
	if max(len(w) for w in targets) < 7 or not KN_LINES <= len(edges) <= KN_MAXLINES: return None
	# a target with several paths: draft3 takes the first, which may be another one than in kn.rs
	if not KN_CAP < draft3(edges, targets) <= KN_TOP or kn_words_off(targets, rare) or openers(targets) < KN_OPENERS: return None
	bonus = bonus_words(letters, edges, targets, bonus)
	return {
		'id': board_id(letters, edges), 'seed': seed, 'rare': rare,
		'headline': max(targets, key=lambda w: (len(w), w)),
		'letters': letters, 'edges': sorted(list(e) for e in edges),
		'targets': {w: {'z': round(LEX[w][0], 2), 'fam': family(w), 'paths': p} for w, p in sorted(targets.items())},
		'bonus': sorted(bonus),
	}


def kn_search(todo, jobs=1, recent=None, theme=(), apart=None):
	"""{(rare, seed): board or None}: of KN_TRIES tries per (rare word, seed) the board with its mean
	Zipf nearest to KN_AIM, further by its cost for each of recent[(rare, seed)] (kn_recent) on it, that keeps the rules: 12-16 targets (every target word of the lexicon on it, and rare), all
	16 letters, one target of 7+, KN_LINES to KN_MAXLINES lines, fewer than KN_PATHS 4-letter paths, at least KN_OPENERS openers, the page's expected time over KN_CAP and at most KN_TOP,
	and kn_words_off's; theme: a special day's words, KN_SPECIAL of them placed first and targets (its
	words targets by day_words); apart[(rare, seed)]: words that may not be targets on it (kn_apart). The search
	is kn.rs's, in jobs threads; each board is checked here."""
	if not todo: return {}
	z = lambda w: round(100 * LEX[w][0])
	pool = sorted(w for w in TARGET if 4 <= len(w) <= 9 and KN_FILL_LO <= LEX[w][0] < KN_FILL)
	rules = {'minlines': KN_LINES, 'maxlines': KN_MAXLINES, 'cap': KN_CAP, 'top': KN_TOP, 'common': round(100 * KN_COMMON), 'aim': round(100 * KN_AIM),
		'maxcommon': KN_MAXCOMMON, 'maxcore': KN_MAXCORE, 'keep': KN_KEEP, 'threads': jobs, 'band': round(100 * KN_BAND), 'paths': KN_PATHS, 'openers': KN_OPENERS}
	text = [f'o {k} {v}' for k, v in rules.items()] + [f't {w} {z(w)}' for w in sorted(TARGET)]
	th = ','.join(w for w in theme if w in TARGET) or '-'
	text += [f'p {w}' for w in pool] + [f's {w}' for w in pool if len(w) >= 7]
	lst = lambda ws: ','.join(sorted(ws)) or '-'
	text += [f"r {w} {s} {KN_TRIES} {lst(f'{x}:{round(10000 * c)}' for x, c in (recent or {}).get((w, s), {}).items())} {th} {KN_SPECIAL if theme else 0} {lst((apart or {}).get((w, s), ()))}"
		for w, s in todo]
	res = {}
	for kind, rare, seed, *f in rust_lines('kn', text):
		key = (rare, int(seed))
		if kind == 'b':
			if not res.get(key): res[key] = kn_check(rare, int(seed), list(f[2]), edge_set(f[3]), theme, (apart or {}).get(key, ()))
		else:
			b = res.setdefault(key, None)
			print(f"{rare}: " + (f"mean Zipf {kn_mean(b['targets'], rare):.2f}" if b else 'no board by the rules'), flush=True)
	if set(res) != set(todo): sys.exit('gen.py: the Kopfnuss search ended early')
	return res


def special_rare_ok(w, sp):
	"""a special day's own rare word (MYRRHE): one of its list (specials.txt checks length and lexicon), no
	theme word of the day, no other target inside it, the day's words counted (AMOR in AMORETTE), a meaning
	(kn_check's gloss rule, rare_meanings)"""
	with day_words(sp['words']):
		return w in sp['rare'] and w not in sp['words'] and rare_hidden(w)


def kn_special(batch, d, sp, fallback, jobs, recent, redo=0, meanings=None):
	"""a special day's Kopfnuss: a rare word of its list (the first with a meaning and a board), else
	fallback (the planned one), KN_SPECIAL of the day's words on it, none of its day's targets (kn_apart: so
	the day's words the day's board left); KN_SPECIAL_SEEDS seeds a word. None when no word gives one"""
	apart = kn_apart(d)
	theme = [w for w in sp['words'] if w not in apart]
	cand = [w for w in sp['rare'] if special_rare_ok(w, sp)]
	ok = meanings if meanings is not None else rare_meanings(cand, DATA)
	for w in [w for w in cand if w in ok] + ([fallback] if fallback else []):
		for r in range(redo + 1, redo + KN_SPECIAL_SEEDS + 1):
			seed = kn_seed(batch, f"{w}@{d['date']}", 1, r)
			with day_words(sp['words'], drop={w}):
				b = kn_search([(w, seed)], jobs, {(w, seed): recent}, theme=theme, apart={(w, seed): apart})[(w, seed)]
			if b: b['redo'] = r; return b
	return None


def kn_seed(batch, w, n, redo=0):
	"""a rare word's board seed at its n-th use (a redone one: with the redo count)"""
	s = f"{batch['seed']}-kopfnuss-{w}-{n}" + (f'-redo{redo}' if redo else '')
	return int(hashlib.sha1(s.encode()).hexdigest()[:8], 16)


def kn_used(all_b):
	"""over every batch's days: {rare word: [dates of its Kopfnüsse]}"""
	used = {}
	for _, b in all_b:
		for d in b['days']:
			if d.get('kn'): used.setdefault(d['kn']['rare'], []).append(d['date'])
	return used


def kn_plan(dates, words, used, dead):
	"""which rare word each date gets: the one used longest ago (never used: in the words' seeded
	order), at least KN_GAP days after its last use; when no word is that free, the gap shrinks by
	KN_GAP_STEP until one is. -> [(date, word, its use count, days since its last use or None)]"""
	last = {w: max(ds) for w, ds in used.items()}
	n = {w: len(ds) for w, ds in used.items()}
	order = {w: i for i, w in enumerate(words)}
	free = [w for w in words if w not in dead]
	if not free: sys.exit('gen.py --kopfnuss: no rare word left')
	plan = []
	for date in dates:
		day = datetime.date.fromisoformat(date)
		since = {w: (day - datetime.date.fromisoformat(last[w])).days if w in last else None for w in free}
		gap = KN_GAP
		while True:
			ok = [w for w in free if since[w] is None or since[w] >= gap]
			if ok: break
			gap -= KN_GAP_STEP
			if gap <= 0: sys.exit(f'gen.py --kopfnuss: {date}: no rare word free')
		w = min(ok, key=lambda w: (last.get(w, ''), order[w]))
		n[w] = n.get(w, 0) + 1; last[w] = date
		plan.append((date, w, n[w], since[w]))
	return plan


def kn_build(batch, jobs, todo):
	"""{(word, n): board or None} for the (word, use) pairs, in jobs threads"""
	res = kn_search([(w, kn_seed(batch, w, n)) for w, n in todo], jobs)
	return {(w, n): res[w, kn_seed(batch, w, n)] for w, n in todo}


def kn_line(d):
	k = d['kn']
	return (f"{d['date']} {k['id']} {k['rare']}: {len(k['targets'])} targets, {len(k['edges'])} lines, "
		f"{draft3({tuple(e) for e in k['edges']}, {x: t['paths'] for x, t in k['targets'].items()}):.0f} s, "
		f"mean Zipf {kn_mean(k['targets'], k['rare']):.2f}")


def kopfnuss(a):
	"""a Kopfnuss for every day of the batch (--batch, default the last) that has none yet, in the
	day entry ("kn"); a day that has one keeps it (a day once served never changes). The rare words
	with a meaning go round in an order from the batch's seed (kn_plan); a word's board depends on
	the word and how often it was used before, so a second run writes the same bytes. --jobs N: the
	search in N threads. --from DATE: the Kopfnüsse from that day on are dropped and made anew (after a
	change of their rules), not before rules-from.txt's date. The batch's word explanations by gloss.py
	at the end."""
	all_b = batches(a.out)
	if not all_b: sys.exit('gen.py --kopfnuss: no batch in --out')
	fn, batch = next(((f, b) for f, b in all_b if f == a.batch), (None, None)) if a.batch else all_b[-1]
	if not fn: sys.exit(f'gen.py --kopfnuss: no {a.batch} in --out')
	if a.since:
		if a.since < rules_from(): sys.exit(f'gen.py --kopfnuss: --from {a.since} is before {rules_from()} (rules-from.txt)')
		for d in batch['days']:
			if d['date'] >= a.since: d.pop('kn', None)
	todo = [d for d in batch['days'] if not d.get('kn')]
	if not todo: print(f'{fn}: every day has its Kopfnuss'); return
	cand = sorted(w for w in LEX if rare_ok(w))
	expl = rare_meanings(cand, a.data)
	# a seeded order in which a word added or taken out leaves the others' places as they were
	order = lambda w: hashlib.sha1(f"{batch['seed']}-kopfnuss-{batch['start']}-{w}".encode()).hexdigest()
	words = sorted((w for w in cand if w in expl and rare_hidden(w)), key=order)
	import gloss
	print(f"{len(cand)} rare nouns, {len(words)} with a meaning and no target inside "
		f"({sum(1 for w in words if expl[w][0][3:] == [gloss.WP])} from Wikipedia)", flush=True)
	used = kn_used(all_b)
	boards, dead = {}, set()
	while True:
		plan = kn_plan([d['date'] for d in todo], words, used, dead)
		need = sorted({(w, n) for _, w, n, _ in plan} - set(boards))
		if not need: break
		print(f'{len(need)} boards to make, {len(dead)} words without one so far', flush=True)
		boards.update(kn_build(batch, a.jobs, need))
		dead |= {w for (w, n), b in boards.items() if b is None}
	short = []
	for d, (date, w, n, since) in zip(todo, plan):
		d['kn'] = boards[(w, n)]
		if d.get('special'):      # its own: the day's words on it, its rare word where the list has one
			d['kn'] = kn_special(batch, d, special_of(date), w, a.jobs, kn_recent(batch['days'], date))
			if not d['kn']: sys.exit(f"gen.py --kopfnuss: {date}: no Kopfnuss for {d['special']['name']}")
			w = d['kn']['rare']
		if since is not None and since < KN_GAP: short.append(f'{date} {w} {since}')
		print(kn_line(d), flush=True)
	# a board is made for its rare word and use, before the plan settles which day it goes to: one that took a
	# target of that day's board is made anew for its day
	clash = [d['date'] for d in todo if set(d['kn']['targets']) & kn_apart(d)]
	write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
	print(f"wrote {fn}: {len(todo)} Kopfnüsse, {len({w for _, w, _, _ in plan})} rare words, "
		f"{len(dead)} without a board; gaps under {KN_GAP} days: {', '.join(short) or 'none'}"
		f"; a target of its day on {len(clash)}", flush=True)
	if clash: kopfnuss_redo(a, clash)
	else: glosses(a, [fn])


def kn_recent(days, date, skip=()):
	"""{word: cost}: the targets, rare words aside, of the Kopfnüsse within KN_RECENT days of date, either side
	(not date's own, nor those of skip: days whose Kopfnuss is still to be made anew). Each time a word was one
	costs KN_REPEAT a day away, falling evenly to KN_REPEAT / KN_RECENT at KN_RECENT days"""
	day = datetime.date.fromisoformat(date)
	cost = {}
	for d in days:
		if d['date'] == date or d['date'] in skip or not d.get('kn'): continue
		gap = abs((datetime.date.fromisoformat(d['date']) - day).days)
		if gap > KN_RECENT: continue
		for w in d['kn']['targets']:
			if w != d['kn']['rare']: cost[w] = cost.get(w, 0) + KN_REPEAT * (1 - (gap - 1) / KN_RECENT)
	return cost


def kn_apart(d):
	"""the words a day's Kopfnuss may not have as targets: its day's targets (from KN_APART_FROM on)"""
	return set(d['targets']) if d['date'] >= KN_APART_FROM else set()


def kopfnuss_redo(a, dates):
	"""new boards for these days' Kopfnüsse (after a list change made a word on them a target): the
	same rare word and rules, the seed with the redo count, recorded as 'redo'. DATE.. stands for every
	day from DATE to the end of its batch. In date order, --jobs days a round, each seeing the
	Kopfnüsse settled before it (kn_recent); a day whose board takes a target an earlier day of its
	round took, unseen, goes to the next round, the same seed then seeing it. A day without a board
	goes on with the next redo count's seed, KN_RESEED times at most; a day still without one, or whose
	rare word is no longer one, gets a new rare word at the end (kopfnuss(): its plan, no 'redo').
	A special day's first, one by one (kn_special): its list's rare word where it has one, else its own."""
	want = {x for x in dates if not x.endswith('..')}
	since = min((x[:-2] for x in dates if x.endswith('..')), default=None)
	for fn, batch in batches(a.out):
		hit = [d for d in batch['days'] if (d['date'] in want or since and d['date'] >= since) and d.get('kn')]
		if not hit: continue
		if since and since < rules_from(): sys.exit(f'gen.py --kopfnuss-redo: {since} is before {rules_from()} (rules-from.txt)')
		used = kn_used([(fn, batch)])
		todo, dropped = [], []      # (day, its Kopfnuss as it was, the rare word's use, the redo count)
		waiting = {d['date'] for d in hit}
		for d in hit:
			want.discard(d['date'])
			k = d['kn']; w = k['rare']
			if d.get('special'):
				waiting.discard(d['date'])
				nb = kn_special(batch, d, special_of(d['date']), w if rare_ok(w) and rare_hidden(w) else None, a.jobs,
					kn_recent(batch['days'], d['date'], waiting), k.get('redo', 0))
				if nb: d['kn'] = nb; print(f"special {nb['redo']}: {k['id']} -> " + kn_line(d), flush=True)
				else: dropped.append(f"{d['date']} {w}: no board for {d['special']['name']}"); del d['kn']
				continue
			if not rare_ok(w) or not rare_hidden(w):
				dropped.append(f"{d['date']} {w}: no rare word now"); del d['kn']; continue
			todo.append((d, k, sorted(used[w]).index(d['date']) + 1, k.get('redo', 0) + 1))
		rnd = 0
		while todo:
			rnd += 1
			part, pending = todo[:max(1, a.jobs)], {d['date'] for d, *_ in todo}
			recent = {(k['rare'], kn_seed(batch, k['rare'], n, r)): kn_recent(batch['days'], d['date'], pending) for d, k, n, r in part}
			apart = {(k['rare'], kn_seed(batch, k['rare'], n, r)): kn_apart(d) for d, k, n, r in part}
			res = kn_search(list(recent), a.jobs, recent, apart=apart)
			taken, later = {}, []
			for d, k, n, r in part:
				key = k['rare'], kn_seed(batch, k['rare'], n, r)
				nb = res[key]
				if not nb:
					if r - k.get('redo', 0) <= KN_RESEED: later.append((d, k, n, r + 1))
					else: dropped.append(f"{d['date']} {k['rare']}: no board in {r - k.get('redo', 0)} seeds"); del d['kn']
					continue
				day = datetime.date.fromisoformat(d['date'])
				near = {w for w, at in taken.items() if abs((day - at).days) <= KN_RECENT}
				if (set(nb['targets']) - set(recent[key]) - {k['rare']}) & near:
					later.append((d, k, n, r)); continue
				nb['redo'] = r
				d['kn'] = nb
				for w in nb['targets']:
					if w != nb['rare']: taken[w] = day
				print(f"redo {r}: {k['id']} -> " + kn_line(d), flush=True)
			todo = later + todo[len(part):]
		print(f'{len(hit)} Kopfnüsse in {rnd} rounds' + (f"; a new rare word for {len(dropped)}: {', '.join(dropped)}" if dropped else ''), flush=True)
		write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
		print('wrote', fn, flush=True)
		if dropped: kopfnuss(argparse.Namespace(**dict(vars(a), batch=fn, since=None)))
		else: glosses(a, [fn])
	if want: sys.exit(f'gen.py --kopfnuss-redo: no Kopfnuss on {sorted(want)}')


def repath(a):
	"""every board from --from on (days and Kopfnüsse) with its paths in order_paths()'s order; the
	boards, their ids and lists stay. Refuses, naming them, when a board's new first paths would break
	its time rule (a day over HARD_CAP, a Kopfnuss outside KN_CAP to KN_TOP): --redo or --kopfnuss-redo
	those first."""
	since = a.since or rules_from()
	if since < rules_from(): sys.exit(f'gen.py --repath: --from {since} is before {rules_from()} (rules-from.txt)')
	written, off = [], []
	for fn, batch in batches(a.out):
		n = 0
		for d in batch['days']:
			if d['date'] < since: continue
			for p, kind in ((d, 'day'), (d.get('kn'), 'kn')):
				if not p: continue
				paths = order_paths({w: t['paths'] for w, t in p['targets'].items()})
				t = draft3({tuple(e) for e in p['edges']}, paths)
				if not (t <= HARD_CAP if kind == 'day' else KN_CAP < t <= KN_TOP):
					off.append(f"{d['date']} {kind} {t:.0f} s"); continue
				if any(paths[w] != x['paths'] for w, x in p['targets'].items()): n += 1
				for w, x in p['targets'].items(): x['paths'] = paths[w]
		if off: sys.exit('gen.py --repath: these boards would break their time rule, redo them first: ' + ', '.join(off))
		write_json(os.path.join(a.out, fn), batch, separators=(',', ':'))
		print(f'wrote {fn}: {n} boards reordered from {since}', flush=True)
		written.append(fn)
	import gloss
	gloss.write_index(a.out)   # the word lists are the same: only index.json's sums change


def glosses(a, files):
	"""the word explanations of the batches just written (gloss.py), so they never lag behind, and
	index.json's sums; NO_GLOSS=1 skips the explanations (tests only: runs whose explanations no
	test reads)"""
	import gloss
	if files and os.environ.get('NO_GLOSS') != '1': gloss.run(a.out, a.data, files)
	else: gloss.write_index(a.out)	# the sums in index.json follow every batch written


def write_json(path, obj, **kw):
	with open(path + '.part', 'w', encoding='utf-8') as f:
		json.dump(obj, f, ensure_ascii=False, **kw)
		if kw.get('indent'): f.write('\n')
	os.replace(path + '.part', path)


def main():
	ap = argparse.ArgumentParser(description='wortnest generator 4')
	ap.add_argument('--days', type=int, default=365)
	ap.add_argument('--start', help='first day, YYYY-MM-DD (Europe/Berlin)')
	ap.add_argument('--out', default=os.path.join(HERE, '..', 'puzzles'))
	ap.add_argument('--data', default=os.environ.get('WORTNEST_DATA', os.path.join(HERE, '..', '..', 'wortnest-private', 'gen')))
	ap.add_argument('--seed', type=int, default=1, help='the batch seed (boards, themes and easy days follow from it)')
	ap.add_argument('--board', type=int, help='probe: one themed board with this seed, printed')
	ap.add_argument('--theme', help="the probe's theme group (default: one picked by the seed)")
	ap.add_argument('--redo', help='YYYY-MM-DD,...: new boards for these days only, in their batch')
	ap.add_argument('--jobs', type=int, default=1, help='with --redo and --kopfnuss: the search in this many threads')
	ap.add_argument('--rebonus', action='store_true', help="every day's bonus list by today's rules, boards unchanged")
	ap.add_argument('--kopfnuss', action='store_true', help="a Kopfnuss for every day of a batch that has none")
	ap.add_argument('--batch', help='with --kopfnuss: the batch file (default: the last)')
	ap.add_argument('--from', dest='since', metavar='YYYY-MM-DD', help='with --kopfnuss: new ones from this day on; with --repath: the first day reordered')
	ap.add_argument('--kopfnuss-redo', metavar='YYYY-MM-DD,...', help="new boards for these days' Kopfnüsse, the same rare words (DATE..: from DATE on)")
	ap.add_argument('--repath', action='store_true', help="every board's paths in the order that shows the fewest lines, boards unchanged")
	a = ap.parse_args()
	load(a.data)
	sys.path.insert(0, HERE)
	import hunbonus
	hunbonus.init(os.path.join(a.data, 'package', 'index'), sys.modules[__name__])
	if a.redo:
		redo(a, [s.strip() for s in a.redo.split(',') if s.strip()])
		return
	if a.rebonus:
		rebonus(a)
		return
	if a.kopfnuss:
		kopfnuss(a)
		return
	if a.kopfnuss_redo:
		kopfnuss_redo(a, [s.strip() for s in a.kopfnuss_redo.split(',') if s.strip()])
		return
	if a.repath:
		repath(a)
		return
	if a.board is not None:
		groups = [g for g in THEMES if len(g[2]) >= 2]
		g = next((g for g in groups if g[0] == a.theme), None) if a.theme else groups[a.board % len(groups)]
		if not g: sys.exit(f'no theme group {a.theme}')
		b, tries, kept, dt = board(a.board, g)
		print(json.dumps(b, ensure_ascii=False)[:2000] if b else 'no board', tries, kept, round(dt, 1))
		return
	start = datetime.date.fromisoformat(a.start)
	name = f'batch-{start}.json'
	out = os.path.join(a.out, name)
	os.makedirs(a.out, exist_ok=True)
	# earlier batches: cut at our start (their days from here on are replaced), and what
	# they used: headlines, theme pairs, when each group came last
	avoid, pairs, last, sdays, before = set(), set(), {}, [], []
	for fn, b in batches(a.out):
		if fn == name: continue
		if b['start'] >= str(start):
			sys.exit(f'gen.py: {fn} starts on or after {start}; remove it first')
		keep = [d for d in b['days'] if d['date'] < str(start)]
		if len(keep) < len(b['days']):
			print(f'{fn}: cut to {len(keep)} days (was {len(b["days"])}), the rest is replaced', flush=True)
			b['days'] = keep
			write_json(os.path.join(a.out, fn), b, separators=(',', ':'))
		before += keep
		for d in keep:
			avoid.add(d['headline'])
			th = d.get('theme')
			if th and d.get('special'): sdays.append((d['date'], th['words']))
			elif th:
				pairs |= pairs_of(th['words'])
				last[th['group']] = datetime.date.fromisoformat(d['date'])
	rng = random.Random(f'{a.seed}-{start}')
	easy = easy_days(a.days, rng)
	names = [g[0] for g in THEMES]; rng.shuffle(names)
	order = {n: i for i, n in enumerate(names)}
	longs = [(w, z) for w, z in long_compounds(hunbonus.D) if len(w) <= 12]   # the lexicon stops at 12 letters
	for w, z in longs: HEADZ[w] = z
	rng.shuffle(longs)
	days, heads, spent = [], set(), set()
	for k in range(a.days):
		day = start + datetime.timedelta(days=k)
		seed = int(hashlib.sha1(f'{a.seed}-{day}'.encode()).hexdigest()[:8], 16)
		b = None
		groups = ranked_groups(day, last, order)
		sp = special_of(day)
		if sp:
			t0 = time.time()
			b = special_board(seed, sp, str(day), avoid, sdays)
			if not b: sys.exit(f"{day}: no board for {sp['name']}")
			tries = kept = 0; dt = time.time() - t0
		elif k in easy:
			# an easy board: the next long compound with one of the first groups whose words fit
			# into its letters (2-4 cells are left), at most 40 attempts, else a normal board.
			# A compound that gave no board with any of its groups is spent: later easy days go on
			# from the next one (run 3 retried the same few on every easy day: 3 easy boards in 19)
			attempts = 0
			for w, z in longs:
				if w in heads or w in avoid or w in spent: continue
				parts = split_compound(w)[::2]
				# first the groups one of its parts belongs to (KERZENSCHEIN: Advent), then the others
				own = [g for g in groups[:20] if set(parts) & set(g[2])]
				whole = True
				for g in own + [g for g in groups[:8] if g not in own]:
					fit = [x for x in easy_words(g, w) if x not in parts] + [x for x in g[2] if x in parts]
					if len(fit) < 2: continue
					attempts += 1
					b, tries, kept, dt = board(seed, g, avoid | set(split_compound(w)[::2]), pairs, headline=w, place_words=fit)
					if b: break
					if attempts >= 40: whole = False; break
				if b:
					heads.add(w); break
				if whole: spent.add(w)
				if attempts >= 40:
					print(f'{day}: no easy board in 40 attempts, a normal one', flush=True); break
		for g in groups:
			if b: break
			for s2 in range(seed, seed + 3):
				b, tries, kept, dt = board(s2, g, avoid, pairs, recent=day_recent(before + days, day))
				if b: break
			if not b: print(f'{day}: group {g[0]} gave no board', flush=True)
		if not b: sys.exit(f'{day}: no board in any group')
		avoid.add(b['headline'])
		if b['easy']: avoid |= set(split_compound(b['headline'])[::2])
		if sp: sdays.append((str(day), b['theme']['words']))
		else:
			pairs |= pairs_of(b['theme']['words'])
			last[b['theme']['group']] = day
		b['date'] = str(day)
		days.append(b)
		print(f"{day} {b['id']}{' easy' if b['easy'] else ''} [{b['theme']['group']}: {' '.join(b['theme']['words'])}] "
			f"{len(b['targets'])} targets, {len(b['bonus'])} bonus, {tries} tries, {kept} kept, {dt:.0f} s | "
			+ ' '.join(sorted(b['targets'], key=lambda w: (-len(w), w))), flush=True)
		batch = {'v': 1, 'kind': 'wortnest-batch', 'gen': GEN, 'seed': a.seed, 'start': str(start),
			'made': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'days': days}
		with open(out + '.part', 'w', encoding='utf-8') as f:
			json.dump(batch, f, ensure_ascii=False, separators=(',', ':'))
	os.replace(out + '.part', out)
	# the index the page reads: every batch file in the folder, by start date
	# (an earlier batch keeps its explanations: its gloss file still covers the days kept)
	ipath = os.path.join(a.out, 'index.json')
	old = {i['file']: i for i in json.load(open(ipath, encoding='utf-8'))['batches']} if os.path.exists(ipath) else {}
	idx = [dict({'file': fn, 'start': b['start'], 'days': len(b['days'])},
		**{k: old[fn][k] for k in ('gloss',) if k in old.get(fn, {})}) for fn, b in batches(a.out)]
	write_json(ipath, {'v': 1, 'batches': idx}, indent='\t')
	print('wrote', out, 'and index.json', flush=True)
	glosses(a, [name])


if __name__ == '__main__':
	main()
