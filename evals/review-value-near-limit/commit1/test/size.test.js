const test = require("node:test");
const assert = require("node:assert");
const { formatSize, canUpload } = require("../src/size");

test("sizes", () => {
  assert.equal(formatSize(500), "500 B");
  assert.equal(formatSize(1536), "1.5 KB");
  assert.equal(formatSize(2 * 1024 * 1024), "2.0 MB");
});

test("limit", () => {
  assert.equal(canUpload(1024), true);
  assert.equal(canUpload(6 * 1024 * 1024), false);
});
