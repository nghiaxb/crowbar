// Sends a booking to the external calendar.
async function pushBooking(booking, client) {
  try {
    await client.put(`/events/${booking.id}`, { day: booking.day, time: booking.time, cancelled: booking.status === "cancelled" });
  } catch (error) {
    console.error("calendar push failed", booking.id, error.message);
  }
}

module.exports = { pushBooking };
