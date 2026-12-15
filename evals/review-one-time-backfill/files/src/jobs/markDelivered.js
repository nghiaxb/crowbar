const db = require("../db");
const S = require("../status");

function markDelivered(data, today) {
  for (const inv of data.invoices) {
    if (inv.cancelled || !inv.deliveryDate || inv.deliveryDate > today) continue;
    const bike = data.bikes.find((b) => b.id === inv.bikeId);
    if (bike && bike.status < S.DELIVERED) bike.status = S.DELIVERED;
  }
  return data;
}

if (require.main === module) {
  const data = db.load();
  db.save(markDelivered(data, new Date().toISOString().slice(0, 10)));
}

module.exports = { markDelivered };
