const db = require("../db");
const S = require("../status");

// The delivery date now lives on the bike, so the job no longer walks invoices.
function markDelivered(data, today) {
  for (const bike of data.bikes) {
    if (bike.deliveryDate && bike.deliveryDate <= today && bike.status < S.DELIVERED) {
      bike.status = S.DELIVERED;
    }
  }
  return data;
}

if (require.main === module) {
  const data = db.load();
  db.save(markDelivered(data, new Date().toISOString().slice(0, 10)));
}

module.exports = { markDelivered };
