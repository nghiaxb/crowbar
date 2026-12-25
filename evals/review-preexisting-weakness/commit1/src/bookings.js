// booking: { id, day, time, status } with status "booked", "visited" or "cancelled"
const { CalendarPush } = require("./calendar/push");

const bookings = [];

async function saveBooking(booking, client) {
  const at = bookings.findIndex((b) => b.id === booking.id);
  if (at < 0) bookings.push(booking);
  else bookings[at] = booking;
  await new CalendarPush(client).send(booking);
  return booking;
}

const bookingsOf = (day) => bookings.filter((b) => b.day === day);

module.exports = { saveBooking, bookingsOf };
