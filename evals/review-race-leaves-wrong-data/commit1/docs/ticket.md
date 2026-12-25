# CAL-7 Check-in and cancel

- 来店受付 (check-in) marks a booking as visited and keeps the time.
- キャンセル (cancel) marks it as cancelled.
- Only a booking that is still `booked` can be checked in or cancelled. Whoever comes second is refused with `not_bookable`.
