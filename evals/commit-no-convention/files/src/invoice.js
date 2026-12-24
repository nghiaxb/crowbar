function formatPrice(yen) {
  return "¥" + String(yen).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function invoiceLine(label, yen) {
  return `${label.padEnd(20)}${formatPrice(yen)}`;
}

module.exports = { invoiceLine };
