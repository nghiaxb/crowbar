const { monthly, total } = require("./monthly");

async function report(month) {
  const entries = await monthly(month);
  const lines = entries.map((e) => `${e.day} ${e.type} ${e.amount}`);
  return [...lines, `Total ${total(entries)}`].join("\n");
}

module.exports = { report };
