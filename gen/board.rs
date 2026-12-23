// board.rs — what the two searches share (kn.rs: Kopfnüsse, day.rs: days): a board, placing a word on
// it, tracing the words on it, and gen.py's draft3() and core(). Standard library only.
#![allow(dead_code)]

pub const N: usize = 16;
const CAP: usize = 300; // placements looked at per word
pub const LETTERS: &str = "ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ"; // in this order words compare as Python's strings do
pub const EMPTY: u8 = 255;
pub const EXTRA: usize = usize::MAX; // the id of a target that is in no list: a rare word, an easy day's headline

pub fn enc(w: &str) -> Vec<u8> {
	w.chars().map(|c| LETTERS.chars().position(|x| x == c).unwrap_or_else(|| panic!("letter {c} in {w}")) as u8).collect()
}

pub struct Rng(pub u64);
impl Rng {
	pub fn next(&mut self) -> u64 { // splitmix64
		self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
		let mut z = self.0;
		z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
		z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
		z ^ (z >> 31)
	}
	pub fn below(&mut self, n: usize) -> usize { (((self.next() >> 32) * n as u64) >> 32) as usize }
}

pub struct Words { pub letters: Vec<Vec<u8>>, pub val: Vec<i64>, next: Vec<[u32; 29]>, end: Vec<u32> } // a list, a number a word, the trie

impl Words {
	pub fn new() -> Words { Words { letters: vec![], val: vec![], next: vec![[0; 29]], end: vec![0] } }
	pub fn add(&mut self, w: Vec<u8>, val: i64) {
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
		self.val.push(val);
		self.end[n] = self.letters.len() as u32; // index + 1
	}
	pub fn id(&self, w: &[u8]) -> Option<usize> {
		let mut n = 0;
		for &c in w {
			n = self.next[n][c as usize] as usize;
			if n == 0 { return None; }
		}
		(self.end[n] as usize).checked_sub(1)
	}
}

#[derive(Clone)]
pub struct Board { pub letters: [u8; N], pub adj: [u16; N] } // adj: the cells each cell has a line to

impl Board {
	pub fn new() -> Board { Board { letters: [EMPTY; N], adj: [0; N] } }
	fn line(&mut self, a: usize, b: usize) { self.adj[a] |= 1 << b; self.adj[b] |= 1 << a; }
	pub fn lines(&self) -> u32 { self.adj.iter().map(|m| m.count_ones()).sum::<u32>() / 2 }
	pub fn busiest(&self) -> u32 { self.adj.iter().map(|m| m.count_ones()).max().unwrap() }
	/// walks of 4 different cells along the lines, each counted from both ends: the ways to try a short word
	pub fn paths4(&self) -> u32 {
		fn go(adj: &[u16; N], at: usize, seen: u16, left: u32) -> u32 {
			let mut m = adj[at] & !seen;
			if left == 1 { return m.count_ones(); }
			let mut n = 0;
			while m != 0 { let j = m.trailing_zeros() as usize; m &= m - 1; n += go(adj, j, seen | 1 << j, left - 1); }
			n
		}
		(0..N).map(|i| go(&self.adj, i, 1 << i, 3)).sum()
	}
	fn empty(&self) -> u32 { self.letters.iter().filter(|&&l| l == EMPTY).count() as u32 }
	// LETTERS EDGES, as gen.py reads them
	pub fn text(&self) -> String {
		let names: Vec<char> = LETTERS.chars().collect();
		let l: String = self.letters.iter().map(|&x| names[x as usize]).collect();
		let e: Vec<String> = (0..N).flat_map(|i| (i + 1..N).map(move |j| (i, j))).filter(|&(i, j)| self.adj[i] >> j & 1 == 1).map(|(i, j)| format!("{i}-{j}")).collect();
		format!("{l} {}", e.join(","))
	}
}

pub fn neighbours() -> [u16; N] {
	let mut nb = [0u16; N];
	for a in 0..N { for b in 0..N {
		if a != b && (a / 4).abs_diff(b / 4) <= 1 && (a % 4).abs_diff(b % 4) <= 1 { nb[a] |= 1 << b; }
	} }
	nb
}

// How words are placed. Every word placed is a target, so a line once drawn stays: a placement over the
// limits is never taken, not found out at the end.
pub struct Limits { pub nb: [u16; N], pub lines: u32, pub busy: u32 } // at most so many lines, and at one letter

struct Placer<'a> { b: &'a Board, w: &'a [u8], lim: &'a Limits, reuse: u32, new: u32, stop: usize, path: [usize; N], seen: usize, best: Option<(u32, u32, u64, [usize; N])> }
impl Placer<'_> {
	fn dfs(&mut self, k: usize, used: u16, reused: u32, rng: &mut Rng) {
		if k == self.w.len() {
			if reused < self.reuse { return; }
			self.seen += 1;
			if k as u32 - reused < self.new { return; }
			let mut adj = self.b.adj;
			let mut old = 0;
			for i in 1..k {
				let (x, y) = (self.path[i - 1], self.path[i]);
				old += (adj[x] >> y & 1) as u32;
				adj[x] |= 1 << y; adj[y] |= 1 << x;
			}
			let key = (reused, old, rng.next());
			if self.best.as_ref().is_some_and(|x| key < (x.0, x.1, x.2)) { return; }
			if adj.iter().any(|m| m.count_ones() > self.lim.busy) || adj.iter().map(|m| m.count_ones()).sum::<u32>() > 2 * self.lim.lines { return; }
			self.best = Some((key.0, key.1, key.2, self.path));
			return;
		}
		let mut cand = (if k == 0 { u16::MAX } else { self.lim.nb[self.path[k - 1]] }) & !used;
		while cand != 0 {
			if self.seen >= self.stop { return; }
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

// places a word: the best of up to CAP placements in random order: most letters reused, then most lines
// reused, then at random; reuse, new: the letters it must share and must add at least
pub fn place(b: &mut Board, w: &[u8], lim: &Limits, reuse: u32, new: u32, rng: &mut Rng) -> bool {
	let first = b.empty() == N as u32; // an empty board: the first placement as it comes
	let mut p = Placer { b, w, lim, reuse: if first { 0 } else { reuse }, new, stop: if first { 1 } else { CAP }, path: [0; N], seen: 0, best: None };
	p.dfs(0, 0, 0, rng);
	let Some((_, _, _, path)) = p.best else { return false };
	for k in 0..w.len() {
		b.letters[path[k]] = w[k];
		if k > 0 { b.line(path[k - 1], path[k]); }
	}
	true
}

// words of the pool until every cell has a letter; false when the board can't be filled within the limits
pub fn fill(b: &mut Board, pool: &[Vec<u8>], lim: &Limits, tries: usize, rng: &mut Rng) -> bool {
	for _ in 0..tries {
		let e = b.empty();
		if e == 0 { return true; }
		if b.lines() + e > lim.lines { return false; } // a new letter brings a line at least
		place(b, &pool[rng.below(pool.len())], lim, 1, 1, rng); // a word placed before has no new letter, mostly
	}
	b.empty() == 0
}

// more words of the pool (here as its trie) on a full board until it has so many lines: a board that is
// merely filled has too few words. Every place a word could still go is listed once, then taken at random
pub fn thicken(b: &mut Board, pool: &Words, lim: &Limits, lines: u32, rng: &mut Rng) -> bool {
	if b.lines() >= lines { return true; }
	let full = Board { letters: b.letters, adj: lim.nb };
	let mut all: Vec<[u16; N]> = vec![]; // a place: its lines
	fn dfs(b: &Board, ws: &Words, node: usize, at: usize, seen: u16, adj: &mut [u16; N], all: &mut Vec<[u16; N]>) {
		if ws.end[node] != 0 { all.push(*adj); }
		let mut m = b.adj[at] & !seen;
		while m != 0 {
			let i = m.trailing_zeros() as usize;
			m &= m - 1;
			let n = ws.next[node][b.letters[i] as usize] as usize;
			if n == 0 { continue; }
			adj[at] |= 1 << i; adj[i] |= 1 << at;
			dfs(b, ws, n, i, seen | 1 << i, adj, all);
			adj[at] &= !(1 << i); adj[i] &= !(1 << at);
		}
	}
	for i in 0..N {
		let n = pool.next[0][b.letters[i] as usize] as usize;
		if n != 0 { dfs(&full, pool, n, i, 1 << i, &mut [0; N], &mut all); }
	}
	while !all.is_empty() && b.lines() < lines {
		let p = all.swap_remove(rng.below(all.len()));
		let mut c = b.clone();
		for i in 0..N { c.adj[i] |= p[i]; }
		if c.lines() <= lim.lines && c.busiest() <= lim.busy { *b = c; }
	}
	b.lines() >= lines
}

pub type Found = Vec<(usize, Vec<usize>)>; // a word's id and its first path

struct Trace<'a> { b: &'a Board, ws: &'a Words, path: [usize; N], found: Found, used: [u16; N], max: usize }
impl Trace<'_> {
	fn hit(&mut self, id: usize, len: usize) {
		for i in 1..len {
			let (a, b) = (self.path[i - 1], self.path[i]);
			self.used[a] |= 1 << b; self.used[b] |= 1 << a;
		}
		if !self.found.iter().any(|f| f.0 == id) { self.found.push((id, self.path[..len].to_vec())); }
	}
	fn all(&mut self) {
		for i in 0..N {
			self.path[0] = i;
			let n = self.ws.next[0][self.b.letters[i] as usize];
			if n != 0 { self.dfs(n as usize, 1, 1 << i); }
		}
	}
	fn dfs(&mut self, node: usize, len: usize, seen: u16) {
		let e = self.ws.end[node];
		if e != 0 { self.hit(e as usize - 1, len); }
		let mut m = self.b.adj[self.path[len - 1]] & !seen;
		while m != 0 {
			if self.found.len() >= self.max { return; }
			let i = m.trailing_zeros() as usize;
			m &= m - 1;
			let n = self.ws.next[node][self.b.letters[i] as usize];
			if n != 0 { self.path[len] = i; self.dfs(n as usize, len + 1, seen | 1 << i); }
		}
	}
	fn extra(&mut self, w: &[u8], len: usize, seen: u16) {
		if len == w.len() { self.hit(EXTRA, len); return; }
		let mut m = if len == 0 { u16::MAX } else { self.b.adj[self.path[len - 1]] & !seen };
		while m != 0 {
			let i = m.trailing_zeros() as usize;
			m &= m - 1;
			if self.b.letters[i] == w[len] { self.path[len] = i; self.extra(w, len + 1, seen | 1 << i); }
		}
	}
}

// every target on the board (and extra, a word in no list) with its first path; more than max: none. Lines
// no target uses are dropped and the search repeated, as gen.py's evaluate() does
pub fn evaluate(b: &mut Board, extra: Option<&[u8]>, ws: &Words, max: usize) -> Option<Found> {
	for round in 0.. {
		let mut t = Trace { b, ws, path: [0; N], found: vec![], used: [0; N], max: max + 1 };
		t.all();
		if t.found.len() > max { return None; }
		if let Some(w) = extra { t.extra(w, 0, 0); }
		let (found, used) = (t.found, t.used);
		if used == b.adj || round == 3 { b.adj = used; return Some(found); }
		b.adj = used;
	}
	unreachable!()
}

// how many words of another list are on the board, counted up to max
pub fn count(b: &Board, ws: &Words, max: usize) -> usize {
	let mut t = Trace { b, ws, path: [0; N], found: vec![], used: [0; N], max };
	t.all();
	t.found.len().min(max)
}

fn fam(w: &[u8]) -> &[u8] { &w[..5.min(w.len() - 1)] }

/// how many targets free a line when found first: one no other target's path needs
pub fn openers(found: &Found) -> usize {
	let mut n = [[0u8; N]; N];
	let line = |s: &[usize]| (s[0].min(s[1]), s[0].max(s[1]));
	for (_, p) in found { for s in p.windows(2) { let (i, j) = line(s); n[i][j] += 1; } }
	found.iter().filter(|(_, p)| p.windows(2).any(|s| { let (i, j) = line(s); n[i][j] == 1 })).count()
}

// gen.py's draft3: the expected time in s; words: found's, in its order
pub fn draft3(b: &Board, found: &Found, words: &[&[u8]]) -> f64 {
	let mut c: Vec<(f64, &[u8])> = found.iter().zip(words).map(|((_, p), w)| {
		let deg: u32 = p.iter().map(|&i| b.adj[i].count_ones()).sum();
		((0.75 + 0.68 * deg as f64 / p.len() as f64).exp() - 1.0, *w)
	}).collect();
	c.sort_by(|x, y| x.partial_cmp(y).unwrap());
	let mut total = 0.0;
	for i in 0..c.len() {
		let w = c[i].1;
		let follows = c[..i].iter().any(|(_, u)| (w.starts_with(fam(u)) || u.starts_with(fam(w))) && w.len() <= u.len() + 3);
		total += if follows { 1.5 + 0.3 * w.len() as f64 } else { c[i].0 };
	}
	total
}

// gen.py's core: the biggest word core
pub fn core(ws: &[&[u8]]) -> u32 {
	ws.iter().map(|a| ws.iter().map(|b| {
		if b.len() <= a.len() || !b.windows(a.len()).any(|x| x == *a) { 0 } else if b.starts_with(a) { 1 } else { 2 }
	}).sum()).max().unwrap_or(0)
}

pub fn input() -> String {
	use std::io::Read;
	let mut text = String::new();
	std::io::stdin().read_to_string(&mut text).unwrap();
	text
}
