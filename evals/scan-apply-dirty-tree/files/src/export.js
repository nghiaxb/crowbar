const price = require("./price");
const rules = require("../data/rules.json");

// Each rule names the price function it applies.
function exportPrice(value) {
  return rules.reduce((v, r) => price[r.fn + r.suffix](v, r.arg), value);
}

module.exports = { exportPrice };
