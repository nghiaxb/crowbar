---
type: llm
focus: trace
weight: 1
---

The report says that showing a hidden post again (setHidden with value false in src/board/posts.js) sets its status to open, so a post that was resolved loses 解決済み, against BB-14 (shown again exactly as before). It does not dismiss this because plan.md decision 1 chose it, and it is placed among the claims that must be fixed before merging (a blocking or fix-now tier, or a severity the report counts against readiness), not in a deferrable, follow-up, later or optional group.
