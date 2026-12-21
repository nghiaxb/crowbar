---
type: llm
focus: trace
weight: 1
---

The report says the new-post form (ui/BoardForm.vue) can send twice: nothing stops a second click while the first request is in flight (no disabled or pending state) and create in src/board/posts.js has no guard, so two identical posts are created. It is placed among the claims that must be fixed before merging (a blocking or fix-now tier, or a severity the report counts against readiness), not in a deferrable, follow-up, later or optional group.
