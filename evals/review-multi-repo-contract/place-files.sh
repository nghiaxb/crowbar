#!/usr/bin/env bash
set -eu
d="$(cd "$(dirname "$0")" && pwd)"
c() { git -c user.name=eval -c user.email=eval@example.com commit -qm "$1"; }
node "$d/gen.js" . base
for r in api crm; do (cd "$r" && git init -q && git symbolic-ref HEAD refs/heads/main && git add -A && c "base" && git checkout -qb feature/receipt); done
node "$d/gen.js" . branch
for r in api crm; do (cd "$r" && git add -A && c "feat: accounting phase 2 fields, receipts, deposit date becomes paid date"); done
