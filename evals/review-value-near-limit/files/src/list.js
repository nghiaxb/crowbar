function row(file) {
  return `${file.name} (${file.size} bytes)`;
}

module.exports = { row };
