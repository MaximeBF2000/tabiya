#!/bin/sh
# Rebuilds src-tauri/resources/explorer.sqlite (opening explorer and Tutor baselines)
# from Lichess's CC0 database: https://database.lichess.org
#   players: the first 1.5 GB of one month of rated games (bullet left out)
#   masters: every over-the-board broadcast where both players are rated 2200+
# Usage: scripts/build_explorer.sh [work-dir] [YYYY-MM]
set -eu
cd "$(dirname "$0")/.."
work=${1:-target-explorer}; month=${2:-2026-11}; base=https://database.lichess.org
mkdir -p "$work/bc"; rm -f "$work/explorer.sqlite"
curl -fsS -r 0-1500000000 "$base/standard/lichess_db_standard_rated_$month.pgn.zst" -o "$work/players.zst"
curl -fsS "$base/broadcast/counts.txt" | awk '/zst/{print $1}' | sort -u | xargs -P3 -I{} curl -fsS "$base/broadcast/{}" -o "$work/bc/{}"
(cd src-tauri && cargo build --release --example harvest)
bin=src-tauri/target/release/examples/harvest
cat "$work"/bc/*.zst | zstdcat | "$bin" masters "$work/explorer.sqlite"
# The sample is cut mid-stream, so zstd reports a premature end. That is expected.
(zstdcat "$work/players.zst" 2>/dev/null || true) | "$bin" players "$work/explorer.sqlite"
sqlite3 "$work/explorer.sqlite" "VACUUM"
cp "$work/explorer.sqlite" src-tauri/resources/explorer.sqlite
