// kn.rs — the search for Kopfnuss boards. gen.py (kn_search) compiles it, feeds it the words and the
// rules, and checks every board it finds with its own evaluate() and draft3().
//
// stdin, one record a line:
//	o KEY NUMBER        a rule, every one is needed: minlines maxlines cap (s) top (s) common (Zipf x 100)
//	                    maxcommon maxcore keep threads aim (mean Zipf x 100)
//	t WORD ZIPF100      a target word, in gen.py's sort order
//	p WORD | s WORD     a word to fill the board with | to start it with
//	r WORD SEED TRIES   a rare word to search boards for
// stdout, a line per board, the mean Zipf nearest to aim first, up to keep a rare word:
//	b RARE SEED SUM COUNT LETTERS EDGES   (Zipf x 100 summed over COUNT targets; edges a-b,...)
//	d RARE SEED FULL HARD PASSED     once per r record, after its boards: how many tries got how far
mod board;
use board::*;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

#[derive(Default)]
struct Rules { minlines: u32, maxlines: u32, cap: f64, top: f64, common: i64, maxcommon: usize, maxcore: u32, keep: usize, threads: usize, aim: i64 }

fn search(rare: &[u8], seed: u64, tries: usize, r: &Rules, ws: &Words, pool: &[Vec<u8>], trie: &Words, seeds: &[Vec<u8>], lim: &Limits) -> (Vec<(i64, i64, Board)>, [usize; 3]) {
	let mut rng = Rng(seed);
	let (mut best, mut count): (Vec<(i64, i64, Board)>, _) = (vec![], [0; 3]);
	for _ in 0..tries {
		let mut b = Board::new();
		let s = &seeds[rng.below(seeds.len())];
		if !place(&mut b, s, lim, 0, 1, &mut rng) || !place(&mut b, rare, lim, 1, 1, &mut rng) || !fill(&mut b, pool, lim, 3000, &mut rng) || !thicken(&mut b, trie, lim, r.minlines, &mut rng) { continue; }
		count[0] += 1;
		let Some(found) = evaluate(&mut b, Some(rare), ws, 16) else { continue };
		if !(12..=16).contains(&found.len()) || !(r.minlines..=r.maxlines).contains(&b.lines()) { continue; }
		if b.adj.contains(&0) || !found.iter().any(|f| f.0 == EXTRA) { continue; }
		let w: Vec<&[u8]> = found.iter().map(|f| if f.0 == EXTRA { rare } else { &ws.letters[f.0][..] }).collect();
		if !w.iter().any(|x| x.len() >= 7) { continue; }
		let t = draft3(&b, &found, &w);
		if t <= r.cap || t > r.top { continue; }
		count[1] += 1;
		let z: Vec<i64> = found.iter().filter(|f| f.0 != EXTRA).map(|f| ws.val[f.0]).collect();
		if z.iter().filter(|&&x| x >= r.common).count() > r.maxcommon || core(&w) > r.maxcore { continue; }
		count[2] += 1;
		best.push((z.iter().sum(), z.len() as i64, b));
		best.sort_by_key(|x| (x.0 * 10000 / x.1 - r.aim * 100).abs());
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
				"maxcommon" => r.maxcommon = v as usize, "maxcore" => r.maxcore = v as u32, "keep" => r.keep = v as usize, "threads" => r.threads = v as usize, "aim" => r.aim = v as i64,
				k => panic!("rule {k}") } }
			"t" => ws.add(enc(f[1]), f[2].parse().unwrap()),
			"p" => pool.push(enc(f[1])),
			"s" => seeds.push(enc(f[1])),
			"r" => jobs.push((f[1].to_string(), f[2].parse::<u64>().unwrap(), f[3].parse::<usize>().unwrap())),
			k => panic!("record {k}"),
		}
	}
	let mut trie = Words::new();
	for w in &pool { trie.add(w.clone(), 0); }
	let lim = Limits { nb: neighbours(), lines: r.maxlines, busy: 8 };
	let (at, out) = (AtomicUsize::new(0), Mutex::new(()));
	std::thread::scope(|s| for _ in 0..r.threads { s.spawn(|| while let Some((rare, seed, tries)) = jobs.get(at.fetch_add(1, Ordering::Relaxed)) {
		let (best, c) = search(&enc(rare), *seed, *tries, &r, &ws, &pool, &trie, &seeds, &lim);
		let _one = out.lock().unwrap();
		for (sum, n, b) in best { println!("b {rare} {seed} {sum} {n} {}", b.text()); }
		println!("d {rare} {seed} {} {} {}", c[0], c[1], c[2]);
	}); });
}
