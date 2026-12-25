const { canUpload, formatSize } = require("./size");

function checkUpload(file) {
  if (!canUpload(file.size)) {
    return { ok: false, message: `${file.name} is ${formatSize(file.size)}; the limit is 5 MB.` };
  }
  return { ok: true };
}

module.exports = { checkUpload };
