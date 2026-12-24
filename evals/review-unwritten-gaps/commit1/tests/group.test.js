import test from "node:test";
import assert from "node:assert/strict";
import { assertMember, groupGoal, groupReport } from "../src/group.js";

const sale = (gym_id, amount) => ({ gym_id, paid_on: "2026-12-02", sold_on: "2026-12-02", amount, lines: [{ amount }] });
const db = {
  gyms: [{ id: 1, name: "Shibuya", group_id: 9 }, { id: 2, name: "Ueno", group_id: 9 }, { id: 3, name: "Kobe", group_id: null }],
  sales: [sale(1, 100), sale(2, 50), sale(3, 7)],
  goals: [{ gym_id: 1, month: "2026-12", amount: 200 }, { gym_id: 2, month: "2026-12", amount: 100 }],
};

test("the group sums its gyms only", () => assert.equal(groupReport(db, 1, { from: "2026-12-01", to: "2026-12-31" }, "paid").total, 150));
test("the group goal is the sum of the goals", () => assert.equal(groupGoal(db, 1, "2026-12").amount, 300));
test("a gym outside the group is refused", () => assert.throws(() => assertMember(db, 1, 3), { status: 403 }));
