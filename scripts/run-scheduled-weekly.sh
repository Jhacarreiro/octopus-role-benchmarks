#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

LOCK_FILE="${BENCHMARK_LOCK_FILE:-/tmp/octopus-role-benchmarks-weekly.lock}"
exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Benchmark refresh already running; exiting."
  exit 75
fi

if ! git diff --quiet || ! git diff --cached --quiet || [ -n "$(git ls-files --others --exclude-standard -- data site/data)" ]; then
  echo "Refusing benchmark refresh: working tree is not clean." >&2
  exit 2
fi

BRANCH="$(git branch --show-current)"
if [ "$BRANCH" != "main" ]; then
  echo "Refusing benchmark refresh: expected main branch, found ${BRANCH:-detached}." >&2
  exit 2
fi

git fetch origin main
git merge --ff-only origin/main

if [ "${BENCHMARK_SKIP_INSTALL:-0}" != "1" ]; then
  npm ci
fi

set +e
bash scripts/run-weekly-refresh.sh
refresh_code=$?
set -e

if [ "$refresh_code" -eq 0 ]; then
  npm run check:all >> /tmp/octopus-refresh.log 2>&1 || refresh_code=$?
  if [ "$refresh_code" -ne 0 ]; then
    node scripts/write-refresh-status.mjs --status error --stage final-validation --log-file /tmp/octopus-refresh.log
  fi
fi

if [ "$refresh_code" -eq 0 ]; then
  git add data site/data methodology/cai-estimation-validation.md
else
  # The runner starts clean. Keep the failed attempt in ignored storage and
  # restore the previous scoreboard before building its public error report.
  failure_dir="$(mktemp -d "$ROOT/tmp/failed-weekly-XXXXXX")"
  cp data/refresh-status.json "$failure_dir/status.json"
  while IFS= read -r -d '' artifact; do
    mkdir -p "$failure_dir/$(dirname "$artifact")"
    mv -- "$artifact" "$failure_dir/$artifact"
  done < <(git ls-files --others --exclude-standard -z -- data site/data)
  git restore --worktree -- data site/data methodology/cai-estimation-validation.md
  cp "$failure_dir/status.json" data/refresh-status.json
  cp "$failure_dir/status.json" site/data/refresh-status.json
  node scripts/write-public-weekly-review.mjs
  git add data/refresh-status.json site/data/refresh-status.json data/weekly-review.json site/data/weekly-review.json
fi

if ! git diff --cached --quiet; then
  if [ "$refresh_code" -eq 0 ]; then
    msg="data: weekly benchmark snapshot $(date -u +%F)"
  else
    msg="status: benchmark refresh failed $(date -u +%F)"
  fi
  git diff --cached --stat
  git commit -m "$msg"
  if [ "${BENCHMARK_NO_PUSH:-0}" != "1" ]; then
    git push origin main
  fi
else
  echo "No public benchmark state changes."
fi

if [ -f data/weekly-review.json ]; then
  jq -r '.message // empty' data/weekly-review.json
fi

exit "$refresh_code"
