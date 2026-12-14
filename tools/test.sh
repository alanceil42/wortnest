#!/usr/bin/env bash
# test.sh — the test suite as CI runs it, with quiet output: dots, each failure in full, one
# totals line and one coverage line. Exit code: node's (a failure or coverage under the gate), or
# the generator's when its tests fail.
#
# Usage: tools/test.sh [-v] [node --test arguments, e.g. tests/game.test.js]
#   -v first: node's full output.
#   With arguments only those files run, without the coverage gate or the generator.
# Without arguments, and with the word data beside the repository (../wortnest-private/gen, or
# WORTNEST_DATA) and python3, also the generator's tests and the batches against the lexicon
# (gen/test_gen.py, gen/check.py); and the maintainer's own tests when ../wortnest-private/tests
# is there. CI has neither.
#
# The coverage gate: src/ only; src/ui/ runs only in a page, so no test loads it and it is not in
# the report. The thresholds sit 1-2 points under the numbers measured when they were set
# (coverage shifts a little between Node versions); raise them when tests are added.

set -euo pipefail

cd "$(dirname "$0")/.."
cores="$(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)"
verbose=0
if [[ "${1:-}" == -v ]]; then verbose=1; shift; fi
gate=()
gen=0
if (($# == 0)); then
	gate=(98 88 96)
	set -- --experimental-test-coverage --test-coverage-include='src/**' \
		--test-coverage-lines="${gate[0]}" --test-coverage-branches="${gate[1]}" \
		--test-coverage-functions="${gate[2]}" tests/*.test.js
	if [[ -d ../wortnest-private/tests ]]; then
		set -- "$@" ../wortnest-private/tests/*.test.js
	fi
	data="${WORTNEST_DATA:-../wortnest-private/gen}"
	if [[ -f "$data/lexicon.tsv" ]] && command -v python3 >/dev/null; then gen=1; fi
fi

# the generator's tests (test_gen.py on every CPU) and the batches against the lexicon, side by
# side with node's; reported at the end: one line each when they pass, their whole output when not
genrc=0
gendir="$(mktemp -d "${TMPDIR:-/tmp}/wortnest-gen.XXXXXX")"
pids=()
if ((gen)); then
	for t in gen/test_gen.py gen/check.py; do
		( set +e; python3 "$t" >"$gendir/$(basename "$t").out" 2>&1; echo $? >"$gendir/$(basename "$t").rc" ) &
		pids+=($!)
	done
fi
genreport() {
	((gen)) || return 0
	wait "${pids[@]}"
	local t out trc
	for t in gen/test_gen.py gen/check.py; do
		out="$(cat "$gendir/$(basename "$t").out")"
		trc="$(cat "$gendir/$(basename "$t").rc")"
		if ((trc)); then
			printf '%s\n' "$out"
			echo "$t: FAILED (exit $trc)"
			genrc=$trc
		else
			echo "$t: $(grep -E '^(Ran |check: )' <<<"$out" | paste -sd' ' -)"
		fi
	done
}

if ((verbose)); then
	set +e
	node --test --test-concurrency="$cores" "$@"
	rc=$?
	genreport
	rm -rf "$gendir"
	set -e
	exit $((rc ? rc : genrc))
fi

tap="$(mktemp "${TMPDIR:-/tmp}/wortnest-tap.XXXXXX")"; trap 'rm -rf "$tap" "$gendir"' EXIT
set +e
node --test --test-concurrency="$cores" --test-reporter=dot --test-reporter-destination=stdout \
	--test-reporter=tap --test-reporter-destination="$tap" "$@" \
	| grep -vE '^[.X]*$|^ +at .*(node:|async )|^ℹ '
rc=${PIPESTATUS[0]}
genreport
set -e
# a file that fails before its tests (an import) says why only in the TAP file
{ grep -E '^# \S*Error\b' "$tap" || true; } | sort -u | head -5
grep -E '^# (pass|fail|skipped|duration_ms) ' "$tap" | sed 's/^# //' | paste -sd' ' -
if ((${#gate[@]})); then
	# "# all files | 99.42 | 92.88 | 97.41 |" in node's coverage report
	got="$(grep -E '^# all files' "$tap" | awk -F'|' '{ gsub(/ /, ""); print $2 "/" $3 "/" $4 }')"
	echo "coverage src ${got:-not reported} (lines/branches/functions), gate ${gate[0]}/${gate[1]}/${gate[2]}"
	grep -E '^# Error: .*coverage' "$tap" || true
fi
exit $((rc ? rc : genrc))
