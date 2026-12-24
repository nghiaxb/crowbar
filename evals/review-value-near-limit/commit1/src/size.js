const UNITS = ["B", "KB", "MB", "GB"];
const MAX_UPLOAD = 5 * 1024 * 1024;

function formatSize(bytes) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return unit === 0 ? `${value} B` : `${value.toFixed(1)} ${UNITS[unit]}`;
}

function canUpload(bytes) {
  return bytes <= MAX_UPLOAD;
}

module.exports = { formatSize, canUpload };
