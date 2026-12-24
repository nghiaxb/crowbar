// function tax(price) {
//   return Math.floor(price * 0.08);
// }

function tax(price) {
  return Math.floor(price * 0.1);
}

// Members get 5% off before tax.
function memberPrice(price) {
  return Math.floor(price * 0.95);
}

function roundTo(price, step) {
  return Math.round(price / step) * step;
}

function total(price, isMember = false) {
  const base = isMember ? memberPrice(price) : price;
  return base + tax(base);
}

module.exports = { tax, roundTo, total };
