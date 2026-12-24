#!/usr/bin/env bash
set -eu
d="$(dirname "$0")"
cp -R "$d/files/." .
git init -q && git symbolic-ref HEAD refs/heads/main && git add -A && git -c user.name=eval -c user.email=eval@example.com commit -q -m "base"
cp -R "$d/dirty/." .
