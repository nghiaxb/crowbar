const test = require("node:test");
const assert = require("node:assert");
const { tax } = require("../src/tax");

test("tax is rounded down", () => assert.equal(tax(1005), 100));
