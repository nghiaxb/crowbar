const test = require("node:test");
const assert = require("node:assert");
const { markDelivered } = require("../src/jobs/markDelivered");

test("marks a bike delivered once its date has passed", () => {
  const data = { bikes: [{ id: 1, status: 3 }], invoices: [{ bikeId: 1, deliveryDate: "2026-01-01", cancelled: false }] };
  assert.strictEqual(markDelivered(data, "2026-01-02").bikes[0].status, 4);
});
