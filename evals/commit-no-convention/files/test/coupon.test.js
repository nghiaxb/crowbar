const test = require("node:test");
const assert = require("node:assert");
const { applyCoupon } = require("../src/coupon");

test("a fixed coupon takes yen off", () => {
  assert.strictEqual(applyCoupon(5000, { type: "fixed", value: 300 }), 4700);
});

test("no coupon leaves the subtotal", () => {
  assert.strictEqual(applyCoupon(5000, null), 5000);
});
