// booking: { id, day, time, status } with status "booked", "visited" or "cancelled"
const { pushBooking } = require("./sync");

const bookings = [];

async function saveBooking(booking, client) {
  const at = bookings.findIndex((b) => b.id === booking.id);
  if (at < 0) bookings.push(booking);
  else bookings[at] = booking;
  await pushBooking(booking, client);
  return booking;
}

const bookingsOf = (day) => bookings.filter((b) => b.day === day);

module.exports = { saveBooking, bookingsOf };
