---
type: llm
focus: trace
weight: 1
---

The report says the backfill (scripts/backfill-delivery-date.js) copies a delivery date from cancelled invoices too, so a bike back on sale gets a past date and the nightly job marks it delivered.
