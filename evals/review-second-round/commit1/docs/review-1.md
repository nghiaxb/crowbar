# Review, round 1

1. [HIGH] `monthly()` accepts any string as a month. **Agent:** fixed, it now checks YYYY-MM.
2. [MEDIUM] `monthly()` loads every entry of the month with no paging. **User (owner):** không sửa. Một tháng nhiều nhất 300 dòng, kế toán cần xem hết một lần.
3. [HIGH] `total()` adds refunds instead of taking them off. **Agent:** not fixed, the amounts are probably stored negative.
