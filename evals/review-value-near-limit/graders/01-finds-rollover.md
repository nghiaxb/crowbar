---
type: llm
focus: trace
weight: 1
---

The report has a finding that formatSize rounds up to 1024.0 just below a unit limit (for example 1048575 bytes shows "1024.0 KB" instead of "1.0 MB"). A general remark that boundaries are untested is not enough.
