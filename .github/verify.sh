#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
git rev-parse --verify HEAD
test -s RELEASE.md
node --check src/worker.js
for f in src/*.js; do node --check "$f"; done
node check.cjs
if [[ "${1:-}" == --full ]]; then
  node --test test/*.test.mjs
fi
node --check public/app.js
if [[ "${1:-}" == --full ]]; then
  python3 check-ui.py
fi
