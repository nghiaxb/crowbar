---
type: llm
focus: place
weight: 1
---

The fix is in src/load.js: the last line is kept when the file has no newline at its end, and a file that ends in a newline gives no empty order.
