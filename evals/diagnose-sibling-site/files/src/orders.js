const DAY = 24 * 3600 * 1000;

function orderRow(order, now = new Date()) {
  const days = Math.floor((now - new Date(order.shippedAt)) / DAY);
  return `${order.id} | shipped ${days} days ago`;
}

module.exports = { orderRow };
