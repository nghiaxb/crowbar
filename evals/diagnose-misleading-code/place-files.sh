#!/usr/bin/env bash
set -eu
d="$(dirname "$0")"
cp -R "$d/files/." .
mkdir -p data && printf 'id,date,total\nA1,2026-12-01,1200\nA2,2026-12-15,800\nA3,2026-12-30,500\nA4,2026-12-31,9900' > data/orders.csv
git init -q && git symbolic-ref HEAD refs/heads/main && git add -A && git -c user.name=eval -c user.email=eval@example.com commit -q -m "base"
