const YEAR = 365.25 * 24 * 3600 * 1000;

function ageOf(customer, now = new Date()) {
  return Math.floor((now - new Date(customer.birthday)) / YEAR);
}

function customerRow(customer, now) {
  return `${customer.name} | ${ageOf(customer, now)}`;
}

module.exports = { ageOf, customerRow };
