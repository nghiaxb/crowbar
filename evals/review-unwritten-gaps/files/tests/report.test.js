import test from "node:test";
import assert from "node:assert/strict";
import { gymReport } from "../src/report.js";

const db = { sales: [{ gym_id: 1, paid_on: "2026-12-02", sold_on: "2026-11-30", amount: 100, lines: [{ amount: 100 }] }] };

test("a sale counts on its payment day", () => {
  assert.equal(gymReport(db, 1, { from: "2026-12-01", to: "2026-12-31" }, "paid").total, 100);
  assert.equal(gymReport(db, 1, { from: "2026-12-01", to: "2026-12-31" }, "sales").total, 0);
});
