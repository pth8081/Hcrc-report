// lib/usernameListImport.js — Đọc file Excel 1 cột "Username" cho tính
// năng "Kích hoạt hàng loạt (Excel)" ở trang "Phân quyền" (xem
// routes/admin/users.js POST /bulk-activate/preview) — danh sách mã nhân
// viên (Username) cần bật IsActive=1 cùng lúc, thay vì bấm "Cho phép kết
// nối" từng dòng một khi có nhiều tài khoản mới đồng bộ từ HCRC Workspace
// cùng lúc. Đơn giản hơn các *Import.js khác trong etl/lib/ — chỉ 1 cột,
// không ghi gì vào CSDL ở đây (chỉ đọc + trả danh sách, route tự so khớp
// với admin.AdminUsers).
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

// resolveCellValue — mirror ĐÚNG lib/pushSaleImport.js (bản 11.38 — LỖI
// THẬT "[object Object]" khi cột dùng công thức/rich text) — phòng cột
// Username lỡ bị gõ công thức, tránh đọc ra "[object Object]" thay vì
// username thật (review phát hiện cùng lớp lỗi này ở rp-server, mirror vá
// luôn sang đây cho nhất quán).
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

// Trả về mảng Username (đã trim, bỏ dòng trống, KHÔNG loại trùng — route gọi
// tự xử lý trùng qua Map khi so khớp admin.AdminUsers).
async function parseUsernameListFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }

  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const usernameCol = headers.indexOf('Username');
  if (usernameCol === -1) throw new Error('File thiếu cột bắt buộc "Username"');

  const usernames = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw = resolveCellValue(row.getCell(usernameCol).value);
    const username = raw != null ? String(raw).trim() : '';
    if (username) usernames.push(username);
  });

  return usernames;
}

module.exports = { parseUsernameListFile };
