const test = require("node:test");
const assert = require("node:assert");
const { saveBooking, bookingsOf } = require("../src/bookings");

test("a saved booking is listed on its day", async () => {
  await saveBooking({ id: 1, day: "2026-12-24", time: "10:00", status: "booked" }, { put: async () => {} });
  assert.equal(bookingsOf("2026-12-24").length, 1);
});
