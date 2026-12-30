// lib/tempFile.js — File tạm khi xuất báo cáo rất lớn. File của lần chạy trước còn sót (server tắt giữa chừng) thì xoá theo lịch dọn hằng đêm.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const PREFIX = 'hcrc-xuat-';
const tempFilePath = () => path.join(os.tmpdir(), `${PREFIX}${crypto.randomUUID()}.xlsx`);

function removeStaleTempFiles(olderThanMs = 60 * 60 * 1000) {
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!name.startsWith(PREFIX)) continue;
      const file = path.join(os.tmpdir(), name);
      if (Date.now() - fs.statSync(file).mtimeMs > olderThanMs) fs.rmSync(file, { force: true });
    }
  } catch (err) {
    console.warn(`⚠️  Không dọn được file xuất tạm: ${err.message}`);
  }
}

module.exports = { tempFilePath, removeStaleTempFiles };
