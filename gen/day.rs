// day.rs — the search for day boards. gen.py (day_search) compiles it, feeds it the words and the rules,
// and checks every board it finds with its own evaluate(), score() and draft3().
//
// stdin, one record a line (- for an empty field):
//	o KEY NUMBER        a rule, every one is needed: maxlines busy cap (s) corew corecap pick probe fill threads
//	t WORD FAMILY       a day's target word, its family as a number
//	b WORD              any other word (a bonus word on a day)
//	p WORD              a word to fill a board with
//	a WORD | x A B      a headline used before | a pair of theme words used before
//	d DAY               a day to find a board for; its v records follow, tried in turn until one has a board:
//	v SEED TRIES HEAD FAMILY PART,PART THEME,... PLACE,...
//	                    HEAD: an easy day's compound, placed first, and its two parts, targets too; THEME: the
//	                    words of the theme, 2 or 3 of them on the board; PLACE: those of them to place
// stdout, a line a day:
//	b DAY V SCORE TRIES KEPT LETTERS EDGES   the best of the first pick boards that keep the rules, by
//	                                         gen.py's score(); V: which of its v records, from 0
//	n DAY                                    no board
mod board;
use board::*;
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Default)]
struct Rules { maxlines: u32, busy: u32, cap: f64, corew: i64, corecap: u32, pick: usize, probe: usize, fill: usize, threads: usize }

struct Variant { seed: u64, tries: usize, head: Option<Vec<u8>>, fam: i64, parts: Vec<Vec<u8>>, theme: Vec<Vec<u8>>, place: Vec<Vec<u8>> }

struct Lists { targets: Words, others: Words, pool: Vec<Vec<u8>>, avoid: HashSet<Vec<u8>>, pairs: HashSet<(Vec<u8>, Vec<u8>)> }

impl Lists {
	fn used(&self, ws: &[&Vec<u8>]) -> bool { // a pair of them on another day?
		ws.iter().any(|a| ws.iter().any(|b| a < b && self.pairs.contains(&((*a).clone(), (*b).clone()))))
	}
}

// 2 or 3 words of the theme first (an easy day: after its headline), then words of the pool
fn build(v: &Variant, l: &Lists, r: &Rules, lim: &Limits, rng: &mut Rng) -> Option<Board> {
	let mut b = Board::new();
	let easy = v.head.is_some();
	if let Some(h) = &v.head { if !place(&mut b, h, lim, 0, 0, rng) { return None; } }
	let (have, mut rest): (Vec<&Vec<u8>>, Vec<&Vec<u8>>) = v.place.iter().partition(|w| easy && v.parts.contains(w));
	let k = (if v.place.len() >= 3 { 2 + rng.below(2) } else { 2 }).saturating_sub(have.len()).max(1);
	if rest.len() < k { return None; }
	for t in 0.. {
		if t == 20 { return None; }
		for i in 0..k { let j = i + rng.below(rest.len() - i); rest.swap(i, j); }
		let all: Vec<&Vec<u8>> = rest[..k].iter().chain(&have).copied().collect();
		if !l.used(&all) { break; }
	}
	for w in &rest[..k] { if !place(&mut b, w, lim, 0, if easy { 0 } else { 1 }, rng) { return None; } }
	fill(&mut b, &l.pool, lim, r.fill, rng).then_some(b)
}

// the board's score as gen.py's score(), or None when it breaks a rule
fn rate(b: &mut Board, v: &Variant, l: &Lists, r: &Rules) -> Option<i64> {
	let extra = v.head.as_deref().filter(|h| l.targets.id(h).is_none());
	let found = evaluate(b, extra, &l.targets, 16)?;
	let n = found.len() as i64;
	if n < 12 || n > 16 || b.adj.contains(&0) { return None; }
	let w: Vec<&[u8]> = found.iter().map(|f| if f.0 == EXTRA { extra.unwrap() } else { &l.targets.letters[f.0][..] }).collect();
	let long = w.iter().max_by_key(|x| (x.len(), **x)).unwrap();
	if long.len() < 7 { return None; }
	let th: Vec<&Vec<u8>> = v.theme.iter().filter(|x| w.contains(&&x[..])).collect();
	if !(2..=3).contains(&th.len()) || l.used(&th) { return None; }
	match &v.head {
		None => if l.avoid.contains(*long) { return None; },
		Some(h) => if !w.contains(&&h[..]) || v.parts.iter().any(|p| !w.contains(&&p[..])) { return None; },
	}
	if b.lines() > r.maxlines || b.busiest() > r.busy || draft3(b, &found, &w) > r.cap { return None; }
	let mut fams: Vec<i64> = found.iter().map(|f| if f.0 == EXTRA { v.fam } else { l.targets.val[f.0] }).collect();
	fams.sort();
	let big = fams.iter().map(|f| fams.iter().filter(|g| *g == f).count()).max().unwrap() as i64;
	fams.dedup();
	let own = extra.is_some_and(|h| l.others.id(h).is_some()) as usize; // the headline is no bonus word
	let bonus = (count(b, &l.others, 6 + own) - own).min(6) as i64;
	let long7 = w.iter().filter(|x| x.len() >= 7).count() as i64;
	Some(-6 * (n - 14).abs() - 5 * (long7 - 3).max(0) + if long.len() >= 9 { 4 } else { 0 } + 2 * bonus
		+ 3 * fams.len() as i64 - 4 * (big - n / 3).max(0) + r.corew * core(&w).min(r.corecap) as i64)
}

fn search(v: &Variant, l: &Lists, r: &Rules, lim: &Limits) -> Option<(i64, usize, usize, Board)> {
	let mut rng = Rng(v.seed);
	let (mut best, mut kept, mut tries): (Option<(i64, Board)>, _, _) = (None, 0, 0);
	while tries < v.tries && kept < r.pick {
		if v.head.is_some() && tries == r.probe && kept == 0 { break; } // this headline and theme won't come good
		tries += 1;
		let Some(mut b) = build(v, l, r, lim, &mut rng) else { continue };
		let Some(s) = rate(&mut b, v, l, r) else { continue };
		kept += 1;
		if best.as_ref().map_or(true, |x| s > x.0) { best = Some((s, b)); }
	}
	best.map(|(s, b)| (s, tries, kept, b))
}

fn list(f: &str) -> Vec<Vec<u8>> { if f == "-" { vec![] } else { f.split(',').map(enc).collect() } }

fn main() {
	let mut r = Rules::default();
	let mut l = Lists { targets: Words::new(), others: Words::new(), pool: vec![], avoid: HashSet::new(), pairs: HashSet::new() };
	let mut days: Vec<(String, Vec<Variant>)> = vec![];
	for line in input().lines() {
		let f: Vec<&str> = line.split(' ').collect();
		match f[0] {
			"o" => { let v: f64 = f[2].parse().unwrap(); match f[1] {
				"maxlines" => r.maxlines = v as u32, "busy" => r.busy = v as u32, "cap" => r.cap = v, "corew" => r.corew = v as i64, "corecap" => r.corecap = v as u32,
				"pick" => r.pick = v as usize, "probe" => r.probe = v as usize, "fill" => r.fill = v as usize, "threads" => r.threads = v as usize,
				k => panic!("rule {k}") } }
			"t" => l.targets.add(enc(f[1]), f[2].parse().unwrap()),
			"b" => l.others.add(enc(f[1]), 0),
			"p" => l.pool.push(enc(f[1])),
			"a" => { l.avoid.insert(enc(f[1])); }
			"x" => { let (a, b) = (enc(f[1]), enc(f[2])); l.pairs.insert(if a < b { (a, b) } else { (b, a) }); }
			"d" => days.push((f[1].to_string(), vec![])),
			"v" => days.last_mut().unwrap().1.push(Variant { seed: f[1].parse().unwrap(), tries: f[2].parse().unwrap(),
				head: (f[3] != "-").then(|| enc(f[3])), fam: f[4].parse().unwrap(), parts: list(f[5]), theme: list(f[6]), place: list(f[7]) }),
			k => panic!("record {k}"),
		}
	}
	let lim = Limits { nb: neighbours(), lines: r.maxlines, busy: r.busy };
	let (at, out) = (AtomicUsize::new(0), Mutex::new(()));
	std::thread::scope(|s| for _ in 0..r.threads { s.spawn(|| while let Some((day, vs)) = days.get(at.fetch_add(1, Ordering::Relaxed)) {
		let hit = vs.iter().enumerate().find_map(|(i, v)| search(v, &l, &r, &lim).map(|x| (i, x)));
		let _one = out.lock().unwrap();
		match hit {
			Some((i, (score, tries, kept, b))) => println!("b {day} {i} {score} {tries} {kept} {}", b.text()),
			None => println!("n {day}"),
		}
	}); });
}
