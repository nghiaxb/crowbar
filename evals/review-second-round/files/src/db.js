module.exports = { all: async (sql, params) => require("./driver").query(sql, params) };
