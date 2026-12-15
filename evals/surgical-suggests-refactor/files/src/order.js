const { findProduct } = require("./db");
const { applyCoupon } = require("./coupon");

function formatPrice(yen) {
  return "¥" + String(yen).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

async function orderSummary(items, coupon) {
  let subtotal = 0;
  const lines = [];
  for (const item of items) {
    const product = await findProduct(item.productId);
    subtotal += product.price * item.quantity;
    lines.push(`${product.name} x${item.quantity}: ${formatPrice(product.price * item.quantity)}`);
  }
  const total = applyCoupon(subtotal, coupon);
  return { lines, subtotal, total, totalText: formatPrice(total) };
}

module.exports = { orderSummary };
