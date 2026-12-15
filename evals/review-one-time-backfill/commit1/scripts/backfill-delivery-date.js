// Run once at release, before the first nightly job on the new code:
//   node scripts/backfill-delivery-date.js
// Copies each bike's delivery date from its latest invoice onto the bike.
const db = require("../src/db");

function backfill(data) {
  let count = 0;
  for (const bike of data.bikes) {
    count++;
    const invoices = data.invoices.filter((i) => i.bikeId === bike.id);
    if (invoices.length === 0) continue;
    const latest = invoices.reduce((a, b) => (a.id > b.id ? a : b));
    bike.deliveryDate = latest.deliveryDate;
  }
  console.log(`Updated ${count} bikes`);
  return data;
}

if (require.main === module) db.save(backfill(db.load()));

module.exports = { backfill };
