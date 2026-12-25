const test = require("node:test");
const assert = require("node:assert");
const { createBooking, checkIn, cancel } = require("../src/bookings");
const { load } = require("../src/db");

test("check-in keeps the time", async () => {
  await createBooking({ id: 21, day: "2026-12-24", time: "10:00" });
  await checkIn(21, "10:02");
  assert.equal((await load(21)).checkedInAt, "10:02");
});

test("a visited booking cannot be cancelled", async () => {
  await createBooking({ id: 22, day: "2026-12-24", time: "10:00" });
  await checkIn(22, "10:02");
  await assert.rejects(cancel(22), /not_bookable/);
});
