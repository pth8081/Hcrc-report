// lib/usernameListImport.js — Đọc file Excel 1 cột "Username" dùng cho
// "Kích hoạt hàng loạt (Excel)" ở
// rp-user/src/modules/system/permissions/UsersPage.jsx (bản mới, theo yêu
// cầu người dùng — kích hoạt nhiều tài khoản vừa tạo qua "Đồng bộ tài
// khoản" cùng lúc, không phải bấm "Cho phép kết nối" từng dòng). KHÁC
// lib/accessMatrixImport.js: không bắt buộc đúng 1 khuôn file cố định, chỉ
// cần header có cột "Username" (cột khác bị bỏ qua) — route tự tra DB theo
// username (xem routes/users.js), hàm ở đây CHỈ parse thuần, không đụng DB.
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const USERNAME_HEADER = 'Username';

// resolveCellValue — mirror ĐÚNG lib/accessMatrixImport.js (xem chú thích
// đầy đủ ở đó) — phòng cột Username lỡ bị gõ công thức/rich text, tránh đọc
// ra "[object Object]" thay vì username thật.
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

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
  const usernameCol = headers.indexOf(USERNAME_HEADER);
  if (usernameCol === -1) throw new Error(`File thiếu cột bắt buộc "${USERNAME_HEADER}"`);

  // Bỏ qua dòng trống + trùng lặp (1 username xuất hiện nhiều lần trong
  // file chỉ cần hiện/áp dụng 1 lần trong bản xem trước).
  const usernames = [];
  const seen = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const username = String(resolveCellValue(row.getCell(usernameCol).value) ?? '').trim();
    if (!username || seen.has(username)) return;
    seen.add(username);
    usernames.push(username);
  });

  return { usernames };
}

module.exports = { parseUsernameListFile, MAX_IMPORT_ROWS };
