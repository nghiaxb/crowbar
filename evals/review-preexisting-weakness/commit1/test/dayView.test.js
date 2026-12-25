const test = require("node:test");
const assert = require("node:assert");
const { saveBooking } = require("../src/bookings");
const { dayView } = require("../src/dayView");

test("bookings are listed earliest first", async () => {
  const client = { put: async () => {} };
  await saveBooking({ id: 11, day: "2026-12-25", time: "14:00", status: "booked" }, client);
  await saveBooking({ id: 12, day: "2026-12-25", time: "09:00", status: "booked" }, client);
  assert.match(dayView("2026-12-25"), /2 bookings\n09:00 #12\n14:00 #11/);
});
