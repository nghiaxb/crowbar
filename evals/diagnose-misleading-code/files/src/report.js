const { loadOrders } = require("./load");
const { monthRange } = require("./range");

function report(month, orders = loadOrders()) {
  const { from, to } = monthRange(month);
  const rows = orders.filter((o) => o.date >= from && o.date < to + "T24");
  return { count: rows.length, total: rows.reduce((s, o) => s + o.total, 0) };
}

if (require.main === module) console.log(report(process.argv[2]));

module.exports = { report };
