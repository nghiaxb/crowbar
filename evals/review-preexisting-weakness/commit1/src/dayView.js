const { bookingsOf } = require("./bookings");

// The day view of CAL-2: a header with the count, then one line per booking.
function dayView(day) {
  const list = bookingsOf(day).sort((a, b) => a.time.localeCompare(b.time));
  const lines = list.map((b) => `${b.time} #${b.id}${b.status === "cancelled" ? " (cancelled)" : ""}`);
  return [`${day}: ${list.length} bookings`, ...lines].join("\n");
}

module.exports = { dayView };
