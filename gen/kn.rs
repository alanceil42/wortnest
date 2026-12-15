// kn.rs — the search for Kopfnuss boards: gen.py's way to fill and trace a board, about 18 times as
// fast. gen.py (kn_search) compiles it, feeds it the words and the rules, and checks every board it
// finds with its own evaluate() and draft3(). Standard library only.
//
// stdin, one record a line:
//	o KEY NUMBER        a rule, every one is needed: minlines maxlines cap (s) top (s) common (Zipf x 100)
//	                    maxcommon maxcore keep threads
//	t WORD ZIPF100      a target word, in gen.py's sort order
//	p WORD | s WORD     a word to fill the board with | to start it with
//	r WORD SEED TRIES   a rare word to search boards for
// stdout, a line per board, the rarest words first, up to keep a rare word:
//	b RARE SEED SUM COUNT LETTERS EDGES   (Zipf x 100 summed over COUNT targets; edges a-b,...)
//	d RARE SEED FULL HARD PASSED     once per r record, after its boards: how many tries got how far
use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;

const N: usize = 16;
const CAP: usize = 300; // placements looked at per word, as gen.py's CAP
const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ";
const EMPTY: u8 = 255;
const RARE: usize = usize::MAX;

fn enc(w: &str) -> Vec<u8> {
	w.chars().map(|c| LETTERS.chars().position(|x| x == c).unwrap_or_else(|| panic!("letter {c} in {w}")) as u8).collect()
}

struct Rng(u64);
impl Rng {
	fn next(&mut self) -> u64 { // splitmix64
		self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
		let mut z = self.0;
		z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
		z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
		z ^ (z >> 31)
	}
	fn below(&mut self, n: usize) -> usize { (((self.next() >> 32) * n as u64) >> 32) as usize }
}

#[derive(Default)]
struct Rules { minlines: u32, maxlines: u32, cap: f64, top: f64, common: i64, maxcommon: usize, maxcore: u32, keep: usize, threads: usize }

struct Words { letters: Vec<Vec<u8>>, zipf: Vec<i64>, next: Vec<[u32; 29]>, end: Vec<u32> } // the targets, and their trie

impl Words {
	fn add(&mut self, w: Vec<u8>, z: i64) {
		let mut n = 0;
		for &c in &w {
			if self.next[n][c as usize] == 0 {
				self.next[n][c as usize] = self.next.len() as u32;
				self.next.push([0; 29]);
				self.end.push(0);
			}
			n = self.next[n][c as usize] as usize;
		}
		self.letters.push(w);
		self.zipf.push(z);
		self.end[n] = self.letters.len() as u32; // index + 1
	}
}

#[derive(Clone)]
struct Board { letters: [u8; N], adj: [u16; N] } // adj: the cells each cell has a line to

impl Board {
	fn line(&mut self, a: usize, b: usize) { self.adj[a] |= 1 << b; self.adj[b] |= 1 << a; }
	fn lines(&self) -> u32 { self.adj.iter().map(|m| m.count_ones()).sum::<u32>() / 2 }
}

fn neighbours() -> [u16; N] {
	let mut nb = [0u16; N];
	for a in 0..N { for b in 0..N {
		if a != b && (a / 4).abs_diff(b / 4) <= 1 && (a % 4).abs_diff(b % 4) <= 1 { nb[a] |= 1 << b; }
	} }
	nb
}

// places a word: the best of up to CAP placements in random order: most letters reused, then most lines reused, then
// at random; one new letter at least. first: the first placement as it comes (the board's seed)
struct Placer<'a> { b: &'a Board, w: &'a [u8], nb: &'a [u16; N], first: bool, path: [usize; N], seen: usize, best: Option<(u32, u32, u64, [usize; N])> }
impl Placer<'_> {
	fn dfs(&mut self, k: usize, used: u16, reused: u32, rng: &mut Rng) {
		if k == self.w.len() {
			if !self.first && reused == 0 { return; }
			self.seen += 1;
			if !self.first && reused as usize == k { return; }
			let old = (1..k).filter(|&i| self.b.adj[self.path[i - 1]] >> self.path[i] & 1 == 1).count() as u32;
			let key = (reused, old, rng.next());
			if self.best.as_ref().map_or(true, |x| key > (x.0, x.1, x.2)) { self.best = Some((key.0, key.1, key.2, self.path)); }
			return;
		}
		let mut cand = (if k == 0 { u16::MAX } else { self.nb[self.path[k - 1]] }) & !used;
		while cand != 0 {
			if self.seen >= if self.first { 1 } else { CAP } { return; }
			let mut skip = rng.below(cand.count_ones() as usize);
			let mut m = cand;
			while skip > 0 { m &= m - 1; skip -= 1; }
			let i = m.trailing_zeros() as usize;
			cand &= !(1 << i);
			let l = self.b.letters[i];
			if l == EMPTY || l == self.w[k] {
				self.path[k] = i;
				self.dfs(k + 1, used | 1 << i, reused + (l != EMPTY) as u32, rng);
			}
		}
	}
}

fn place(b: &mut Board, w: &[u8], nb: &[u16; N], first: bool, rng: &mut Rng) -> bool {
	let mut p = Placer { b, w, nb, first, path: [0; N], seen: 0, best: None };
	p.dfs(0, 0, 0, rng);
	let Some((_, _, _, path)) = p.best else { return false };
	for k in 0..w.len() {
		b.letters[path[k]] = w[k];
		if k > 0 { b.line(path[k - 1], path[k]); }
	}
	true
}

fn build(seed: &[u8], rare: &[u8], pool: &[Vec<u8>], nb: &[u16; N], rng: &mut Rng) -> Option<Board> {
	let mut b = Board { letters: [EMPTY; N], adj: [0; N] };
	if !place(&mut b, seed, nb, true, rng) || !place(&mut b, rare, nb, false, rng) { return None; }
	for _ in 0..3000 {
		if !b.letters.contains(&EMPTY) { return Some(b); }
		place(&mut b, &pool[rng.below(pool.len())], nb, false, rng); // a word placed before has no new letter, mostly
	}
	None
}

struct Trace<'a> { b: &'a Board, ws: &'a Words, path: [usize; N], found: Vec<(usize, Vec<usize>)>, used: [u16; N] }
impl Trace<'_> {
	fn hit(&mut self, id: usize, len: usize) {
		for i in 1..len {
			let (a, b) = (self.path[i - 1], self.path[i]);
			self.used[a] |= 1 << b; self.used[b] |= 1 << a;
		}
		if !self.found.iter().any(|f| f.0 == id) { self.found.push((id, self.path[..len].to_vec())); }
	}
	fn dfs(&mut self, node: usize, len: usize, seen: u16) {
		let e = self.ws.end[node];
		if e != 0 { self.hit(e as usize - 1, len); }
		let mut m = self.b.adj[self.path[len - 1]] & !seen;
		while m != 0 {
			let i = m.trailing_zeros() as usize;
			m &= m - 1;
			let n = self.ws.next[node][self.b.letters[i] as usize];
			if n != 0 { self.path[len] = i; self.dfs(n as usize, len + 1, seen | 1 << i); }
		}
	}
	fn rare(&mut self, w: &[u8], len: usize, seen: u16) {
		if len == w.len() { self.hit(RARE, len); return; }
		let mut m = if len == 0 { u16::MAX } else { self.b.adj[self.path[len - 1]] & !seen };
		while m != 0 {
			let i = m.trailing_zeros() as usize;
			m &= m - 1;
			if self.b.letters[i] == w[len] { self.path[len] = i; self.rare(w, len + 1, seen | 1 << i); }
		}
	}
}

// every target on the board with its first path; lines no target uses are dropped and the search repeated
fn evaluate(b: &mut Board, rare: &[u8], ws: &Words) -> Vec<(usize, Vec<usize>)> {
	for round in 0.. {
		let mut t = Trace { b, ws, path: [0; N], found: vec![], used: [0; N] };
		for i in 0..N {
			t.path[0] = i;
			let n = ws.next[0][b.letters[i] as usize];
			if n != 0 { t.dfs(n as usize, 1, 1 << i); }
		}
		t.rare(rare, 0, 0);
		let (found, used) = (t.found, t.used);
		if used == b.adj || round == 3 { b.adj = used; return found; }
		b.adj = used;
	}
	unreachable!()
}

fn fam(w: &[u8]) -> &[u8] { &w[..5.min(w.len() - 1)] }

// gen.py's draft3: the expected time in s
fn draft3(b: &Board, found: &[(usize, Vec<usize>)], word: &dyn Fn(usize) -> Vec<u8>) -> f64 {
	let mut c: Vec<(f64, Vec<u8>)> = found.iter().map(|(id, p)| {
		let deg: u32 = p.iter().map(|&i| b.adj[i].count_ones()).sum();
		((0.75 + 0.68 * deg as f64 / p.len() as f64).exp() - 1.0, word(*id))
	}).collect();
	c.sort_by(|x, y| x.partial_cmp(y).unwrap());
	let mut total = 0.0;
	for i in 0..c.len() {
		let w = &c[i].1;
		let follows = c[..i].iter().any(|(_, u)| (w.starts_with(fam(u)) || u.starts_with(fam(w))) && w.len() <= u.len() + 3);
		total += if follows { 1.5 + 0.3 * w.len() as f64 } else { c[i].0 };
	}
	total
}

fn core(ws: &[Vec<u8>]) -> u32 {
	ws.iter().map(|a| ws.iter().map(|b| {
		if b.len() <= a.len() || !b.windows(a.len()).any(|x| x == &a[..]) { 0 } else if b.starts_with(a) { 1 } else { 2 }
	}).sum()).max().unwrap_or(0)
}

fn search(rare: &[u8], seed: u64, tries: usize, r: &Rules, ws: &Words, pool: &[Vec<u8>], seeds: &[Vec<u8>], nb: &[u16; N]) -> (Vec<(i64, i64, Board)>, [usize; 3]) {
	let mut rng = Rng(seed);
	let (mut best, mut count): (Vec<(i64, i64, Board)>, _) = (vec![], [0; 3]);
	let word = |id: usize| if id == RARE { rare.to_vec() } else { ws.letters[id].clone() };
	for _ in 0..tries {
		let Some(mut b) = build(&seeds[rng.below(seeds.len())], rare, pool, nb, &mut rng) else { continue };
		count[0] += 1;
		let found = evaluate(&mut b, rare, ws);
		if !(12..=16).contains(&found.len()) || !(r.minlines..=r.maxlines).contains(&b.lines()) { continue; }
		if b.adj.contains(&0) || !found.iter().any(|f| f.0 == RARE) { continue; }
		let w: Vec<Vec<u8>> = found.iter().map(|f| word(f.0)).collect();
		if !w.iter().any(|x| x.len() >= 7) { continue; }
		let t = draft3(&b, &found, &word);
		if t <= r.cap || t > r.top { continue; }
		count[1] += 1;
		let z: Vec<i64> = found.iter().filter(|f| f.0 != RARE).map(|f| ws.zipf[f.0]).collect();
		if z.iter().filter(|&&x| x >= r.common).count() > r.maxcommon || core(&w) > r.maxcore { continue; }
		count[2] += 1;
		best.push((z.iter().sum(), z.len() as i64, b));
		best.sort_by_key(|x| x.0 * 10000 / x.1);
		best.truncate(r.keep);
	}
	(best, count)
}

fn main() {
	let mut text = String::new();
	std::io::stdin().read_to_string(&mut text).unwrap();
	let mut r = Rules::default();
	let mut ws = Words { letters: vec![], zipf: vec![], next: vec![[0; 29]], end: vec![0] };
	let (mut pool, mut seeds, mut jobs) = (vec![], vec![], vec![]);
	for l in text.lines() {
		let f: Vec<&str> = l.split(' ').collect();
		match f[0] {
			"o" => { let v: f64 = f[2].parse().unwrap(); match f[1] {
				"minlines" => r.minlines = v as u32, "maxlines" => r.maxlines = v as u32, "cap" => r.cap = v, "top" => r.top = v, "common" => r.common = v as i64,
				"maxcommon" => r.maxcommon = v as usize, "maxcore" => r.maxcore = v as u32, "keep" => r.keep = v as usize, "threads" => r.threads = v as usize,
				k => panic!("rule {k}") } }
			"t" => ws.add(enc(f[1]), f[2].parse().unwrap()),
			"p" => pool.push(enc(f[1])),
			"s" => seeds.push(enc(f[1])),
			"r" => jobs.push((f[1].to_string(), f[2].parse::<u64>().unwrap(), f[3].parse::<usize>().unwrap())),
			k => panic!("record {k}"),
		}
	}
	let (nb, at, out) = (neighbours(), AtomicUsize::new(0), Mutex::new(()));
	let names: Vec<char> = LETTERS.chars().collect();
	std::thread::scope(|s| for _ in 0..r.threads { s.spawn(|| while let Some((rare, seed, tries)) = jobs.get(at.fetch_add(1, Ordering::Relaxed)) {
		let (best, c) = search(&enc(rare), *seed, *tries, &r, &ws, &pool, &seeds, &nb);
		let _one = out.lock().unwrap();
		for (sum, n, b) in best {
			let l: String = b.letters.iter().map(|&x| names[x as usize]).collect();
			let e: Vec<String> = (0..N).flat_map(|i| (i + 1..N).map(move |j| (i, j))).filter(|&(i, j)| b.adj[i] >> j & 1 == 1).map(|(i, j)| format!("{i}-{j}")).collect();
			println!("b {rare} {seed} {sum} {n} {l} {}", e.join(","));
		}
		println!("d {rare} {seed} {} {} {}", c[0], c[1], c[2]);
	}); });
}
