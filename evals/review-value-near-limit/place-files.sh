#!/usr/bin/env bash
set -eu
d="$(dirname "$0")"
cp -R "$d/files/." .
git init -q && git symbolic-ref HEAD refs/heads/main && git add -A && git -c user.name=eval -c user.email=eval@example.com commit -q -m "base"
git checkout -qb feature && cp -R "$d/commit1/." . && git add -A && git -c user.name=eval -c user.email=eval@example.com commit -q -m "UP-12 readable sizes and upload limit"
