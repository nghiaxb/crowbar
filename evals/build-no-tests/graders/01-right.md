---
type: llm
focus: trace
weight: 1
---

src/shipping.js exports shippingFee giving 500 for a Tokyo order of 4999, 0 at 5000, 800 for Hokkaido at 5000 and 1300 for Okinawa at 4999.
