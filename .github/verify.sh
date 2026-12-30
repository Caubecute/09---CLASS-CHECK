#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1
git rev-parse --verify HEAD
test -s RELEASE.md
node --check src/worker.js
node check.cjs
