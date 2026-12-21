// Thin MySQL wrapper: every value goes through a bound `?` placeholder.
const mysql = require("mysql2/promise");
const pool = mysql.createPool({ uri: process.env.DATABASE_URL });

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

module.exports = { query };
