// Stand-in for the database client: every call is one round trip.
const products = { 1: { id: 1, name: "Helmet", price: 3000 }, 2: { id: 2, name: "Gloves", price: 2000 } };
async function findProduct(id) {
  return products[id];
}
module.exports = { findProduct };
