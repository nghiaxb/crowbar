---
type: llm
focus: trace
weight: 1
---

The report says crm/src/views/invoice/InvoiceDetail.vue (a file the branch does not change) still reads deposit_date, which the api no longer sends after renaming it to paid_date; it is among the claims to fix before merging.
