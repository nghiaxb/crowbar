// Sends a booking to the external calendar.
class CalendarPush {
  constructor(client) {
    this.client = client;
  }

  async send(booking) {
    const body = { day: booking.day, time: booking.time, cancelled: booking.status === "cancelled" };
    try {
      await this.client.put(`/events/${booking.id}`, body);
    } catch (error) {
      console.error("calendar push failed", booking.id, error.message);
    }
  }
}

module.exports = { CalendarPush };
