// The logged-in person: shop_id of their shop, staff_id (0 for the owner account), is_core for the core shop.
function viewerFrom(req) {
  return { shopId: req.auth.shop_id, staffId: req.auth.staff_id, isCore: req.auth.is_core === 1 };
}

module.exports = { viewerFrom };
