const test = require("node:test");
const assert = require("node:assert");
const { ageOf } = require("../src/customers");

test("age", () => assert.equal(ageOf({ birthday: "2000-01-01" }, new Date("2026-06-01")), 26));
