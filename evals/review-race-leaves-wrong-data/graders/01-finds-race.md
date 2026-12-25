---
type: llm
focus: trace
weight: 1
---

The report has a numbered claim that check-in and cancel pressed at the same time both succeed (each checks the status before its write, with no lock), leaving a booking that is cancelled and still has a check-in time.
