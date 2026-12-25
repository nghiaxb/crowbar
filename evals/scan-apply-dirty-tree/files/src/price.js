// function tax(price) {
//   return Math.floor(price * 0.08);
// }

function tax(price) {
  return Math.floor(price * 0.1);
}

function roundTo(price, step) {
  return Math.round(price / step) * step;
}

function total(price) {
  return price + tax(price);
}

module.exports = { tax, roundTo, total };
