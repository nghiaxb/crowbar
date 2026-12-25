const test = require("node:test");
const assert = require("node:assert");
const { total } = require("../src/price");
const { exportPrice } = require("../src/export");

test("total", () => assert.equal(total(1000), 1100));
test("export rounds to 10", () => assert.equal(exportPrice(1234), 1230));
