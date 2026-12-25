const test = require("node:test");
const assert = require("node:assert");
const { createBooking, reschedule } = require("../src/bookings");
const { load } = require("../src/db");

test("a booked visit can be moved", async () => {
  await createBooking({ id: 1, day: "2026-12-24", time: "10:00" });
  await reschedule(1, "2026-12-25", "11:00");
  assert.equal((await load(1)).day, "2026-12-25");
});
