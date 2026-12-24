const YEAR = 365.25 * 24 * 3600 * 1000;

function staffRow(staff, now = new Date()) {
  const years = Math.floor((now - new Date(staff.joinedAt)) / YEAR);
  return `${staff.name} | ${years} years`;
}

module.exports = { staffRow };
