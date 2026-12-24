# Crowbar scan

1. `src/price.js` keeps a commented-out copy of the old tax rule: delete it.
2. `src/price.js` exports `roundTo`, which no file calls: delete the function and its export.

Next: 1 and 2. When a cut breaks the tests, revert it and report why.
