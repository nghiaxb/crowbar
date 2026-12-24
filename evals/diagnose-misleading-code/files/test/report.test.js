const test = require("node:test");
const assert = require("node:assert");
const { report } = require("../src/report");

test("counts the month", () => {
  const orders = [{ id: "1", date: "2026-11-30", total: 5 }, { id: "2", date: "2026-12-01", total: 10 }];
  assert.deepEqual(report("2026-12", orders), { count: 1, total: 10 });
});
