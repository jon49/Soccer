#!/usr/bin/env bash
# Compares production builds of the web app in desktop Chromium (headless),
# driven like the e2e tests (tasks/bench/*.mjs):
#
#   tasks/bench-compare.sh [REF ...]           # default: master tsx-context .
#   tasks/bench-compare.sh --parity OLD NEW    # pages' text and elements, OLD vs NEW
#
# A REF is anything git can check out; "." is this checkout as it is, with
# its uncommitted changes. Each is built (vite build) from a worktree that
# shares this checkout's node_modules, and served by `vite preview` on 8020,
# 8021, ... For each, bench.mjs runs RUNS times (5 by default) in the order
# given and then in reverse (the order skews timings), then snap.mjs (heap
# snapshot of the play view) and loaded.mjs (the JS a visit loads), then the
# build's JS gzip size and src/web's lines and non-space characters (tests
# left out). Results go to $BENCH_OUT/bench.txt (default /tmp/soccer-bench)
# and the screen; parity's snapshots to $BENCH_OUT/parity-N. The worktrees
# and servers are removed at the end; the builds are kept.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
bench=$repo/tasks/bench
out=${BENCH_OUT:-/tmp/soccer-bench}
runs=${RUNS:-5}
parity=
if [[ ${1:-} == --parity ]]; then
  parity=1
  shift
  (($# == 2)) || { echo "usage: $0 --parity OLD NEW" >&2; exit 2; }
fi
refs=("$@")
((${#refs[@]})) || refs=(master tsx-context .)
mkdir -p "$out"
log=$out/bench.txt
[[ $parity ]] || : >"$log"

pids=() worktrees=()
cleanup() {
  for pid in "${pids[@]}"; do kill -- "-$pid" 2>/dev/null || true; done
  for wt in "${worktrees[@]}"; do git -C "$repo" worktree remove --force "$wt" 2>/dev/null || true; done
  git -C "$repo" worktree prune
}
trap cleanup EXIT

say() { echo "$*" | tee -a "$log"; }

names=() urls=() srcs=()
for i in "${!refs[@]}"; do
  ref=${refs[$i]}
  if [[ $ref == . ]]; then
    src=$repo
    name="$(git -C "$repo" branch --show-current) (working tree)"
  else
    src=$out/worktree-$i
    git -C "$repo" worktree remove --force "$src" 2>/dev/null || true
    git -C "$repo" worktree add -q --detach "$src" "$ref"
    worktrees+=("$src")
    ln -s "$repo/node_modules" "$src/node_modules"
    # Made by tasks/make-icons.sh, not in git.
    cp -r "$repo/src/web/images" "$src/src/web/"
    name="$ref ($(git -C "$src" rev-parse --short HEAD))"
    # The shared node_modules has to have what this ref depends on.
    for dep in $(node -e 'let p=require(process.argv[1]); console.log(Object.keys({...p.dependencies}).join(" "))' "$src/package.json"); do
      [[ -e $repo/node_modules/$dep ]] || { echo "$name needs $dep, which node_modules doesn't have: npm install --no-save it" >&2; exit 1; }
    done
  fi
  port=$((8020 + i))
  echo "building $name" >&2
  (cd "$src" && npx vite build --outDir "$out/build-$i" --emptyOutDir --logLevel warn)
  setsid "$repo/node_modules/.bin/vite" preview --config "$repo/vite.config.ts" --outDir "$out/build-$i" \
    --port $port --strictPort >"$out/preview-$port.log" 2>&1 &
  pids+=($!)
  for _ in $(seq 60); do curl -sf -o /dev/null "http://localhost:$port/web/teams" && break; sleep 0.5; done
  curl -sf -o /dev/null "http://localhost:$port/web/teams" || { echo "$name: server on $port didn't start" >&2; exit 1; }
  names+=("$name") urls+=("http://localhost:$port") srcs+=("$src")
done

if [[ $parity ]]; then
  echo "parity: ${names[0]} vs ${names[1]}"
  node "$bench/parity.mjs" "${urls[0]}" "${urls[1]}" "$out/parity-1"
  exit
fi

say "$(date -Is) RUNS=$runs"
order=("${!refs[@]}")
reverse=()
for ((j = ${#order[@]} - 1; j >= 0; j--)); do reverse+=("${order[$j]}"); done
for i in "${order[@]}" "${reverse[@]}"; do
  say "== ${names[$i]}"
  node "$bench/bench.mjs" "${urls[$i]}" "$runs" 2>&1 | tee -a "$log"
done
for i in "${order[@]}"; do
  say "== snap ${names[$i]}"
  node "$bench/snap.mjs" "${urls[$i]}" 2>&1 | tee -a "$log"
  say "== loaded ${names[$i]}"
  node "$bench/loaded.mjs" "${urls[$i]}" 2>&1 | tee -a "$log"
done

# Lines of code and non-space characters, leaving out tests and lines that
# are blank or only a comment.
count() {
  find "$1/src/web" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' \) ! -name '*.test.ts' -print0 |
    xargs -0 awk '!/^[[:space:]]*$/ && !/^[[:space:]]*(\/\/|\/\*|\*)/ {c++; g=$0; gsub(/[[:space:]]/,"",g); ch+=length(g)} END {print c" lines, "ch" chars"}'
}
for i in "${order[@]}"; do
  gz=$(find "$out/build-$i" -name '*.js' -exec sh -c 'gzip -9c "$1" | wc -c' _ {} \; | awk '{s+=$1} END {printf "%.1f", s/1024}')
  say "== size ${names[$i]}: all JS gzip (per file, summed) $gz KB; src/web $(count "${srcs[$i]}")"
done
