// lib/roleAssignmentImport.js — "Import gán vai trò hàng loạt" ở trang
// "Phân quyền" (mirror rp-server/lib/roleAssignmentImport.js, xem chú
// thích đầy đủ ở đó). Khuôn file: 2 cột "Username"/"Vai trò" — mỗi dòng 1
// CẶP username-vai trò, 1 username có nhiều vai trò thì lặp lại nhiều
// dòng. CỘNG DỒN vào vai trò hiện có (KHÔNG xoá vai trò cũ không có trong
// file) — route POST /users/bulk-assign-roles/apply (routes/admin/users.js)
// tự lọc bỏ cặp (user, vai trò) ĐÃ gán sẵn trước khi ghi.
// Đơn giản hơn các *Import.js khác trong etl/lib/: chỉ parse + trả mảng
// thuần (mirror ĐÚNG quy ước etl/lib/usernameListImport.js, KHÁC bản
// rp-server bọc { rows } — 2 app vốn đã không đồng nhất quy ước này từ
// trước, giữ nguyên đúng phong cách riêng của từng app).
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const USERNAME_HEADER = 'Username';
const ROLE_HEADER = 'Vai trò';

// resolveCellValue — mirror ĐÚNG lib/usernameListImport.js.
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

// Trả về mảng {username, roleName} (đã trim, bỏ dòng trống).
async function parseRoleAssignmentFile(buffer) {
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
  const roleCol = headers.indexOf(ROLE_HEADER);
  if (usernameCol === -1 || roleCol === -1) {
    throw new Error(`File thiếu cột bắt buộc "${USERNAME_HEADER}" và/hoặc "${ROLE_HEADER}"`);
  }

  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const username = String(resolveCellValue(row.getCell(usernameCol).value) ?? '').trim();
    const roleName = String(resolveCellValue(row.getCell(roleCol).value) ?? '').trim();
    if (!username || !roleName) return;
    rows.push({ username, roleName });
  });

  return rows;
}

// File mẫu — mirror ĐÚNG rp-server, không phụ thuộc dữ liệu hiện có.
async function buildRoleAssignmentTemplateFile() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Gán vai trò hàng loạt');
  const headerRow = sheet.addRow([USERNAME_HEADER, ROLE_HEADER]);
  headerRow.font = { bold: true };
  sheet.addRow(['nguyenvana', 'Admin hệ thống']);
  sheet.addRow(['tranthib', 'Nhân viên MKT']);
  sheet.addRow(['tranthib', 'Nhân viên Kho']);
  sheet.columns.forEach(col => { col.width = 28; });
  return workbook.xlsx.writeBuffer();
}

// findDuplicateRoleNames — mirror ĐÚNG rp-server/lib/roleAssignmentImport.js
// (xem chú thích đầy đủ ở đó) — admin.Roles cũng chỉ UNIQUE theo Code,
// KHÔNG theo Name.
function findDuplicateRoleNames(names) {
  const byLower = new Map();
  for (const name of names) {
    const key = name.toLowerCase();
    if (!byLower.has(key)) byLower.set(key, []);
    byLower.get(key).push(name);
  }
  return [...byLower.values()].filter(arr => arr.length > 1).map(arr => arr[0]);
}

module.exports = { parseRoleAssignmentFile, buildRoleAssignmentTemplateFile, findDuplicateRoleNames, MAX_IMPORT_ROWS };
