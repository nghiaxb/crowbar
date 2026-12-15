const fs = require("fs");
const path = require("path");

const file = process.env.DB_FILE || path.join(__dirname, "..", "data", "dev-seed.json");

function load() {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function save(db) {
  fs.writeFileSync(file, JSON.stringify(db, null, 2));
}

module.exports = { load, save };
