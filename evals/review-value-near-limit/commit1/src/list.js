const { formatSize } = require("./size");

function row(file) {
  return `${file.name} (${formatSize(file.size)})`;
}

module.exports = { row };
