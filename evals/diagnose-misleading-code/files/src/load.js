const fs = require("fs");
const path = require("path");

function loadOrders(file = path.join(__dirname, "../data/orders.csv")) {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  return lines.slice(1, -1).map((line) => {
    const [id, date, total] = line.split(",");
    return { id, date, total: Number(total) };
  });
}

module.exports = { loadOrders };
