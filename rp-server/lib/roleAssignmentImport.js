// lib/roleAssignmentImport.js — "Import gán vai trò hàng loạt" ở trang
// "Phân quyền" (theo yêu cầu người dùng — đã yêu cầu file mẫu/upload cho
// tính năng này từ trước, bản này mới thật sự làm). Khuôn file: 2 cột
// "Username"/"Vai trò" — mỗi dòng 1 CẶP username-vai trò, 1 username có
// nhiều vai trò thì lặp lại nhiều dòng (CÙNG kiểu "mỗi dòng 1 username" đã
// quen ở "Kích hoạt hàng loạt (Excel)", xem lib/usernameListImport.js).
// CỘNG DỒN vào vai trò hiện có (KHÔNG xoá vai trò cũ không có trong file —
// theo yêu cầu người dùng, tránh sơ ý gỡ mất vai trò khác nếu file thiếu
// dòng) — route POST /system/users/bulk-assign-roles/apply (routes/users.js)
// tự lọc bỏ cặp (user, vai trò) ĐÃ gán sẵn trước khi ghi, không ghi đè gì.
//
// KHÁC lib/accessMatrixImport.js (khuôn file CỐ ĐỊNH, file xuất = file mẫu
// nhập lại): file mẫu ở đây KHÔNG phụ thuộc dữ liệu hiện có (không cần đọc
// CSDL mới dựng được) — chỉ 2 cột + vài dòng ví dụ, admin tự điền
// Username/Vai trò thật rồi nhập lại.
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const USERNAME_HEADER = 'Username';
const ROLE_HEADER = 'Vai trò';

// resolveCellValue — mirror ĐÚNG lib/usernameListImport.js (xem chú thích
// đầy đủ ở đó) — phòng cột lỡ bị gõ công thức/rich text.
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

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

  // Bỏ dòng trống (thiếu 1 trong 2 cột) — KHÔNG loại trùng ở đây (1 cặp
  // username-vai trò lặp lại trong file chỉ cần hiện/áp dụng 1 lần, nhưng
  // việc đó do route tự khử — CẢ `/preview` (đánh dấu `duplicateInFile`, bản
  // sửa sau review — bản đầu CHỈ `/apply` khử trùng, khiến số "Sẽ gán thêm"
  // ở preview cao hơn số thật sự áp dụng) LẪN `/apply` (seenKeys) — giữ hàm
  // này THUẦN parse, không đụng DB).
  const rows = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const username = String(resolveCellValue(row.getCell(usernameCol).value) ?? '').trim();
    const roleName = String(resolveCellValue(row.getCell(roleCol).value) ?? '').trim();
    if (!username || !roleName) return;
    rows.push({ username, roleName });
  });

  return { rows };
}

// File mẫu — KHÔNG phụ thuộc dữ liệu hiện có (không cần truy vấn CSDL), chỉ
// 2 cột + vài dòng ví dụ minh hoạ đúng khuôn "1 username có thể lặp lại
// nhiều dòng nếu cần gán nhiều vai trò".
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

// findDuplicateRoleNames — app.Roles chỉ UNIQUE theo Code, KHÔNG theo Name
// (xem rp-db/schema.sql) — nếu 2 vai trò trùng Name chỉ khác hoa/thường
// (vd "Nhân viên Kho" và "nhân viên kho"), route preview/apply khớp theo
// Name không phân biệt hoa/thường sẽ ÂM THẦM chỉ nhận 1 trong 2 (review
// phát hiện), gán NHẦM vai trò mà không ai biết. Chặn sớm ở route — mirror
// findDuplicateTitles() ở lib/accessMatrixImport.js (CÙNG lớp rủi ro: khớp
// theo tên hiển thị, tên trùng làm sai kết quả).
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
