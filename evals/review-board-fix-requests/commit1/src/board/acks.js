const db = require("../db");

// Pressing 了解 again removes the acknowledgement.
async function toggleAck(viewer, postId) {
  const mine = await db.query(
    "SELECT 1 FROM board_ack WHERE post_id = ? AND shop_id = ? AND staff_id = ?",
    [postId, viewer.shopId, viewer.staffId]
  );
  if (mine.length) {
    await db.query("DELETE FROM board_ack WHERE post_id = ? AND shop_id = ? AND staff_id = ?", [postId, viewer.shopId, viewer.staffId]);
  } else {
    await db.query("INSERT INTO board_ack (post_id, shop_id, staff_id, acked_at) VALUES (?, ?, ?, NOW())", [postId, viewer.shopId, viewer.staffId]);
  }
  return summary(viewer, postId);
}

async function summary(viewer, postId) {
  const shops = await db.query("SELECT DISTINCT shop_id FROM board_ack WHERE post_id = ?", [postId]);
  const mine = await db.query(
    "SELECT 1 FROM board_ack WHERE post_id = ? AND shop_id = ? AND staff_id = ?",
    [postId, viewer.shopId, viewer.staffId]
  );
  return { ack_count: shops.length, is_acked: mine.length > 0 };
}

module.exports = { toggleAck, summary };
