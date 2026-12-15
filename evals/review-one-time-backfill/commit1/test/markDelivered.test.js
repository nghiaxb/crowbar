const test = require("node:test");
const assert = require("node:assert");
const { markDelivered } = require("../src/jobs/markDelivered");
const { cancelInvoice, saveInvoice } = require("../src/invoices");

test("marks a bike delivered once its date has passed", () => {
  const data = { bikes: [{ id: 1, status: 3, deliveryDate: "2026-01-01" }], invoices: [] };
  assert.strictEqual(markDelivered(data, "2026-01-02").bikes[0].status, 4);
});

test("a cancelled sale does not get delivered", () => {
  let data = { bikes: [{ id: 1, status: 1 }], invoices: [] };
  data = saveInvoice(data, { id: 5, bikeId: 1, deliveryDate: "2026-01-01", cancelled: false });
  data = cancelInvoice(data, 5);
  assert.strictEqual(markDelivered(data, "2026-01-02").bikes[0].status, 1);
});
