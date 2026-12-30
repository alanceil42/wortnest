// kn.rs — the search for Kopfnuss boards. gen.py (kn_search) compiles it, feeds it the words and the
// rules, and checks every board it finds with its own evaluate() and draft3().
//
// stdin, one record a line:
//	o KEY NUMBER        a rule, every one is needed: minlines maxlines cap (s) top (s) common (Zipf x 100)
//	                    maxcommon maxcore keep threads aim band (mean Zipf x 100)
//	                    paths (4-letter paths, fewer than this) openers (targets that free a line when found first, at least)
//	t WORD ZIPF100      a target word, in gen.py's sort order
//	p WORD | s WORD     a word to fill the board with | to start it with
//	r WORD SEED TRIES RECENT THEME NEED APART   a rare word to search boards for; RECENT: targets of recent
//	                    Kopfnüsse (a:COST,b:COST,... or -), each on a board counted against it as COST (Zipf x 10000); THEME (a,b,... or -):
//	                    a special day's words, NEED of them placed first and targets on the board (0 with -); APART
//	                    (a,b,... or -): words no board may have as a target (the targets of its own day)
// stdout, a line per board, within band of aim, the mean Zipf nearest to aim (plus the recent targets' costs) first, up to keep a rare word:
//	b RARE SEED SUM COUNT LETTERS EDGES   (Zipf x 100 summed over COUNT targets; edges a-b,...)
//	d RARE SEED FULL HARD PASSED     once per r record, after its boards: how many tries got how far
mod board;
use board::*;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Default)]
struct Rules { minlines: u32, maxlines: u32, cap: f64, top: f64, common: i64, maxcommon: usize, maxcore: u32, keep: usize, threads: usize, aim: i64, band: i64, paths: u32, openers: usize }

fn search(rare: &[u8], seed: u64, tries: usize, recent: &[(Vec<u8>, i64)], theme: &[Vec<u8>], need: usize, apart: &[Vec<u8>], r: &Rules, ws: &Words, pool: &[Vec<u8>], trie: &Words, seeds: &[Vec<u8>], lim: &Limits) -> (Vec<(i64, i64, i64, Board)>, [usize; 3]) {
	let mut rng = Rng(seed);
	let (mut best, mut count): (Vec<(i64, i64, i64, Board)>, _) = (vec![], [0; 3]);
	// a recent Kopfnuss's target on the board costs its COST; kept from the fill instead, the boards came
	// out commoner, outside the band (measured 2026-12-18)
	let recent: Vec<(usize, i64)> = recent.iter().filter_map(|(w, c)| ws.id(w).map(|i| (i, *c))).collect();
	let themed: Vec<usize> = theme.iter().filter_map(|w| ws.id(w)).collect();
	let apart: Vec<usize> = apart.iter().filter_map(|w| ws.id(w)).collect();
	let mut order: Vec<&Vec<u8>> = theme.iter().collect();
	for _ in 0..tries {
		let mut b = Board::new();
		if theme.is_empty() {
			let s = &seeds[rng.below(seeds.len())];
			if !place(&mut b, s, lim, 0, 1, &mut rng) { continue; }
		} else { // a special day's words first, one by one in random order until `need` are on
			for i in 0..order.len() { let j = i + rng.below(order.len() - i); order.swap(i, j); }
			let mut n = 0;
			for w in &order { if n == need { break; } if place(&mut b, w, lim, 0, 0, &mut rng) { n += 1; } }
			if n < need { continue; }
		}
		if !place(&mut b, rare, lim, 1, 1, &mut rng) || !fill(&mut b, pool, lim, 3000, &mut rng) || !thicken(&mut b, trie, lim, r.minlines, &mut rng) { continue; }
		count[0] += 1;
		let Some(found) = evaluate(&mut b, Some(rare), ws, 16) else { continue };
		if !(12..=16).contains(&found.len()) || !(r.minlines..=r.maxlines).contains(&b.lines()) || b.paths4() >= r.paths { continue; }
		if found.iter().filter(|f| themed.contains(&f.0)).count() < need { continue; }
		if found.iter().any(|f| apart.contains(&f.0)) { continue; }   // a target of its own day: one word, two boards
		if b.adj.contains(&0) || !found.iter().any(|f| f.0 == EXTRA) { continue; }
		let w: Vec<&[u8]> = found.iter().map(|f| if f.0 == EXTRA { rare } else { &ws.letters[f.0][..] }).collect();
		if !w.iter().any(|x| x.len() >= 7) { continue; }
		if openers(&found) < r.openers { continue; }
		let t = draft3(&b, &found, &w);
		if t <= r.cap || t > r.top { continue; }
		count[1] += 1;
		let z: Vec<i64> = found.iter().filter(|f| f.0 != EXTRA).map(|f| ws.val[f.0]).collect();
		if z.iter().filter(|&&x| x >= r.common).count() > r.maxcommon || core(&w) > r.maxcore { continue; }
		count[2] += 1;
		// the mean Zipf's distance to aim, both x 10000, plus the cost of each recent target
		let (sum, n) = (z.iter().sum::<i64>(), z.len() as i64);
		let off = (sum * 100 / n - r.aim * 100).abs();
		if off > r.band * 100 { continue; }      // gen.py would refuse it: kept, it could push one in the band out
		let again: i64 = recent.iter().filter(|x| found.iter().any(|f| f.0 == x.0)).map(|x| x.1).sum();
		best.push((off + again, sum, n, b));
		best.sort_by_key(|x| x.0);
		best.truncate(r.keep);
	}
	(best, count)
}

fn main() {
	let mut r = Rules::default();
	let mut ws = Words::new();
	let (mut pool, mut seeds, mut jobs) = (vec![], vec![], vec![]);
	for l in input().lines() {
		let f: Vec<&str> = l.split(' ').collect();
		match f[0] {
			"o" => { let v: f64 = f[2].parse().unwrap(); match f[1] {
				"minlines" => r.minlines = v as u32, "maxlines" => r.maxlines = v as u32, "cap" => r.cap = v, "top" => r.top = v, "common" => r.common = v as i64,
				"maxcommon" => r.maxcommon = v as usize, "maxcore" => r.maxcore = v as u32, "keep" => r.keep = v as usize, "threads" => r.threads = v as usize, "aim" => r.aim = v as i64, "band" => r.band = v as i64, "paths" => r.paths = v as u32, "openers" => r.openers = v as usize,
				k => panic!("rule {k}") } }
			"t" => ws.add(enc(f[1]), f[2].parse().unwrap()),
			"p" => pool.push(enc(f[1])),
			"s" => seeds.push(enc(f[1])),
			"r" => jobs.push((f[1].to_string(), f[2].parse::<u64>().unwrap(), f[3].parse::<usize>().unwrap(),
				f[4].split(',').filter(|w| *w != "-").map(|x| { let (w, c) = x.split_once(':').unwrap(); (enc(w), c.parse::<i64>().unwrap()) }).collect::<Vec<_>>(),
				f[5].split(',').filter(|w| *w != "-").map(enc).collect::<Vec<_>>(), f[6].parse::<usize>().unwrap(),
				f[7].split(',').filter(|w| *w != "-").map(enc).collect::<Vec<_>>())),
			k => panic!("record {k}"),
		}
	}
	let mut trie = Words::new();
	for w in &pool { trie.add(w.clone(), 0); }
	let lim = Limits { nb: neighbours(), lines: r.maxlines, busy: 8 };
	let (at, out) = (AtomicUsize::new(0), Mutex::new(()));
	std::thread::scope(|s| for _ in 0..r.threads { s.spawn(|| while let Some((rare, seed, tries, recent, theme, need, apart)) = jobs.get(at.fetch_add(1, Ordering::Relaxed)) {
		let (best, c) = search(&enc(rare), *seed, *tries, recent, theme, *need, apart, &r, &ws, &pool, &trie, &seeds, &lim);
		let _one = out.lock().unwrap();
		for (_, sum, n, b) in best { println!("b {rare} {seed} {sum} {n} {}", b.text()); }
		println!("d {rare} {seed} {} {} {}", c[0], c[1], c[2]);
	}); });
}
