// booking: { id, day, time, status, checkedInAt } with status "booked", "visited" or "cancelled"
const { load, insert, update, withRowLock } = require("./db");

async function createBooking(booking) {
  await insert({ ...booking, status: "booked", checkedInAt: null });
}

// Only a booking that is still booked can move.
function reschedule(id, day, time) {
  return withRowLock(id, async () => {
    const booking = await load(id);
    if (!booking || booking.status !== "booked") throw new Error("not_bookable");
    await update(id, { day, time });
  });
}

async function checkIn(id, now) {
  const booking = await load(id);
  if (!booking || booking.status !== "booked") throw new Error("not_bookable");
  await update(id, { status: "visited", checkedInAt: now });
}

async function cancel(id) {
  const booking = await load(id);
  if (!booking || booking.status !== "booked") throw new Error("not_bookable");
  await update(id, { status: "cancelled" });
}

module.exports = { createBooking, reschedule, checkIn, cancel };
