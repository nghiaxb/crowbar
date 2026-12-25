// A stand-in for the real database: every call is a round trip.
const rows = new Map();
const locks = new Map();
const roundTrip = () => new Promise((done) => setImmediate(done));

async function load(id) {
  await roundTrip();
  const row = rows.get(id);
  return row ? { ...row } : null;
}

async function insert(row) {
  await roundTrip();
  rows.set(row.id, { ...row });
}

// Writes only the given columns.
async function update(id, columns) {
  await roundTrip();
  rows.set(id, { ...rows.get(id), ...columns });
}

// Runs work alone for this row: a second caller waits until the first is done.
async function withRowLock(id, work) {
  const before = locks.get(id) || Promise.resolve();
  const mine = before.then(work, work);
  locks.set(id, mine.catch(() => {}));
  return mine;
}

module.exports = { load, insert, update, withRowLock };
