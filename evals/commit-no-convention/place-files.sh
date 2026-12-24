#!/usr/bin/env bash
set -eu
d="$(dirname "$0")"
cp -R "$d/files/." .
git init -q && git symbolic-ref HEAD refs/heads/main
git config user.name eval && git config user.email eval@example.com
git add -A && git commit -qm "initial import"
