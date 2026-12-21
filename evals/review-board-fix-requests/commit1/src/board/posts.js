const db = require("../db");

const OPEN = "open";
const RESOLVED = "resolved";
const HIDDEN = "hidden";

// Other shops never see hidden posts; the core shop sees everything.
async function list(viewer, { keyword } = {}) {
  const where = [];
  const params = [];
  if (!viewer.isCore) where.push(`status <> '${HIDDEN}'`);
  if (keyword) {
    where.push("(title LIKE ? OR body LIKE ?)");
    params.push(`%${keyword}%`, `%${keyword}%`);
  }
  const sql = `SELECT * FROM board_post ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC`;
  return db.query(sql, params);
}

async function create(viewer, { title, body, staffId }) {
  if (!title || !body) throw new Error("title and body are required");
  const res = await db.query(
    "INSERT INTO board_post (shop_id, staff_id, title, body, status, created_at) VALUES (?, ?, ?, ?, ?, NOW())",
    [viewer.shopId, staffId, title, body, OPEN]
  );
  return res.insertId;
}

async function setResolved(viewer, post, value) {
  if (!(viewer.isCore || post.shop_id === viewer.shopId)) throw new Error("forbidden");
  await db.query("UPDATE board_post SET status = ? WHERE id = ?", [value ? RESOLVED : OPEN, post.id]);
}

async function setHidden(viewer, post, value) {
  if (!viewer.isCore) throw new Error("forbidden");
  await db.query("UPDATE board_post SET status = ? WHERE id = ?", [value ? HIDDEN : OPEN, post.id]);
}

module.exports = { list, create, setResolved, setHidden };
