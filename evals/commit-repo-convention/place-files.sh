#!/usr/bin/env bash
set -eu
d="$(dirname "$0")"
cp -R "$d/files/." .
git init -q && git symbolic-ref HEAD refs/heads/main
git config user.name eval && git config user.email eval@example.com
git add package.json && git commit -qm "[SHOP-97] Set up the shop package" -m "Why: the web team needs one place for order logic."
git add src/db.js src/order.js && git commit -qm "[SHOP-103] Added the order summary" -m "Why: support could not see an order's lines."
git add src/invoice.js && git commit -qm "[SHOP-118] Added the invoice text" -m "Why: customers asked for a printable invoice."
git add -A && git commit -qm "[SHOP-131] Added coupons" -m "Why: the spring campaign gives fixed and percent discounts."
