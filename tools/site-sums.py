#!/usr/bin/env python3
"""Writes the sha256 of every file of the page into a built site's sw.js.

The service worker then installs a release only when every file it fetched is that release's:
during a deploy a CDN may serve some files of the old release and some of the new, and the worker
would otherwise keep the mix until the next release. The sums go into sw.js itself, not into a
file of their own, so they always belong to the worker that checks them.

Usage: python3 -I tools/site-sums.py SITE
  SITE is a folder made by git archive (the Pages workflow's, a deploy's); its sw.js has the line
  "const SUMS = null;", which becomes "const SUMS = {path: sum, ...};". Run it once per build.
"""
import hashlib
import json
import os
import sys

# what the page is made of (the Pages workflow publishes these; sw.js checks itself by its commit)
PATHS = ['index.html', 'app.css', 'icon.svg', 'manifest.json', 'config.json', 'icons', 'src', 'vendor', 'puzzles']
LINE = 'const SUMS = null;'


def files(site):
	"""every regular file under PATHS, as the page names it (relative, with /)"""
	for p in PATHS:
		full = os.path.join(site, p)
		if os.path.islink(full) or not os.path.exists(full):
			sys.exit(f'site-sums: {p}: missing or a link in {site}')
		if os.path.isfile(full):
			yield p
			continue
		for d, dirs, names in os.walk(full):
			dirs.sort()
			for n in sorted(names):
				f = os.path.join(d, n)
				if os.path.islink(f) or not os.path.isfile(f):
					sys.exit(f'site-sums: {os.path.relpath(f, site)}: not a regular file')
				yield os.path.relpath(f, site).replace(os.sep, '/')


def sums(site):
	out = {}
	for f in files(site):
		with open(os.path.join(site, f), 'rb') as h:
			out[f] = hashlib.sha256(h.read()).hexdigest()
	return out


def main(argv):
	if len(argv) != 2:
		sys.exit(__doc__.strip().split('\n\n')[2])
	site = argv[1]
	sw = os.path.join(site, 'sw.js')
	with open(sw, encoding='utf-8', newline='') as h:
		lines = h.read().split('\n')
	at = [i for i, line in enumerate(lines) if line == LINE]
	if len(at) != 1:
		sys.exit(f'site-sums: {sw} has {len(at)} lines "{LINE}", needs one (written already?)')
	s = sums(site)
	lines[at[0]] = f'const SUMS = {json.dumps(s, sort_keys=True, separators=(",", ":"))};'
	with open(sw, 'w', encoding='utf-8', newline='') as h:
		h.write('\n'.join(lines))
	print(f'site-sums: {len(s)} files in {sw}')


if __name__ == '__main__':
	main(sys.argv)
