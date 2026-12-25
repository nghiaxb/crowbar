const db = require("./db");

async function monthly(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("month must be YYYY-MM");
  return db.all("SELECT day, type, amount FROM entries WHERE month = ? ORDER BY day", [month]);
}

function total(entries) {
  return entries.reduce((sum, e) => sum + e.amount, 0);
}

module.exports = { monthly, total };
