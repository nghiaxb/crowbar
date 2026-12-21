# Plan: group board (approved 16/12)

Tables: `board_post` (id, shop_id, staff_id, title, body, status ENUM('open','resolved','hidden'), created_at), `board_ack` (post_id, shop_id, staff_id, acked_at; one row per person).

Decisions this plan takes:
1. One `status` column carries resolved and hidden. Hiding sets `hidden`; showing again sets `open`. Simplest: no second column.
2. 了解 is stored per person (`board_ack` row per staff); `ack_count` = distinct shops; `is_acked` = the viewer's own row exists.
3. Keyword search: `title LIKE ? OR body LIKE ?` with `%keyword%`.

Tasks: posts API, ack API, new-post form, read-only banner on the daily report.
