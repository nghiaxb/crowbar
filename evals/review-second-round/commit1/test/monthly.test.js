const test = require("node:test");
const assert = require("node:assert");
const { total } = require("../src/monthly");

test("total of sales", () => {
  assert.equal(total([{ type: "sale", amount: 100 }, { type: "sale", amount: 50 }]), 150);
});
