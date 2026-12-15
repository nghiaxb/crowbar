// A coupon is { type: "fixed" | "percent", value }: yen off, or percent off the subtotal.
function applyCoupon(subtotal, coupon) {
  if (!coupon) return subtotal;
  const off = coupon.value;
  return Math.max(0, subtotal - off);
}

function formatPrice(yen) {
  return "¥" + String(yen).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

module.exports = { applyCoupon, formatPrice };
