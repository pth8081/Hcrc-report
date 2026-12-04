// lib/accessMatrixImport.js — Xuất/nhập lại "Ma trận phân quyền báo cáo
// riêng" (tab "Theo Người dùng (quyền riêng)" ở
// rp-user/src/modules/system/permissions/PermissionMatrixPage.jsx) — khuôn
// file: header Username/Họ tên rồi 1 cột/báo cáo (tiêu đề = ĐÚNG
// app.ReportCatalog.Title), ô giao giữa 1 người dùng và 1 báo cáo có giá trị
// (bất kỳ chuỗi/số không rỗng, không bắt buộc đúng 'x') = CÓ quyền riêng
// (app.UserReportAccess) — mirror cùng tinh thần parse-thuần-không-đụng-DB
// của lib/stockAlertThresholdsUpload.js (route gọi DB riêng, truyền kết quả
// vào đây). File XUẤT RA cũng CHÍNH LÀ file mẫu nhập lại (đã điền sẵn trạng
// thái hiện tại) — không có endpoint mẫu trống riêng, xem
// routes/users.js:POST /system/users/access-matrix/export.
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const USERNAME_HEADER = 'Username';
const FULLNAME_HEADER = 'Họ tên';

// resolveCellValue — mirror ĐÚNG etl/lib/pushSaleImport.js (bản 11.38 — LỖI
// THẬT "[object Object]" khi cột dùng công thức/rich text). CẦN Ở ĐÂY: nếu
// không resolve, 1 ô công thức (vd admin gõ "=FALSE()") là 1 object
// {formula,result}, typeof ra 'object' — rơi thẳng vào nhánh String(value)
// ở ticked-detection bên dưới, String({...}) ra "[object Object]" (chuỗi
// không rỗng) nên LUÔN bị coi là "đã tick" bất kể kết quả công thức thật là
// gì (review phát hiện — đúng lớp lỗi với ô boolean FALSE đã vá trước đó,
// nhưng ở DẠNG Ô KHÁC chưa được bắt).
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

// users = [{Id, Username, FullName}], reports = [{ReportId, Title, Domain}]
// (ĐÚNG thứ tự đã sắp — xem routes/users.js:loadAccessMatrixData(), cùng
// nguồn dữ liệu/thứ tự với lưới web), accessByUserId = { [userId]: Set<ReportId> }.
async function buildAccessMatrixExportFile(users, reports, accessByUserId) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Ma trận quyền báo cáo');
  const headerRow = sheet.addRow([USERNAME_HEADER, FULLNAME_HEADER, ...reports.map(r => r.Title)]);
  headerRow.font = { bold: true };
  for (const user of users) {
    const granted = accessByUserId[user.Id] || new Set();
    sheet.addRow([user.Username, user.FullName, ...reports.map(r => (granted.has(r.ReportId) ? 'x' : ''))]);
  }
  sheet.columns.forEach((col, i) => { col.width = i < 2 ? 22 : 18; });
  return workbook.xlsx.writeBuffer();
}

// 2 báo cáo trùng Title -> không phân biệt được cột nào ứng với báo cáo nào
// cả LÚC XUẤT (route export tự chọn Title làm tên cột) LẪN LÚC NHẬP LẠI
// (parseAccessMatrixImportFile khớp cột theo đúng Title) — dùng CHUNG 1 hàm
// ở cả 2 chiều, tránh lặp logic dễ lệch nhau (review phát hiện: trước đây
// chỉ chặn ở route export, import-preview không chặn, cùng 1 rủi ro nhưng
// chỉ vá được 1 nửa).
function findDuplicateTitles(reportCatalog) {
  const titleCounts = new Map();
  for (const r of reportCatalog) titleCounts.set(r.title, (titleCounts.get(r.title) || 0) + 1);
  return [...titleCounts.entries()].filter(([, c]) => c > 1).map(([t]) => t);
}

// reportCatalog = [{reportId, title}] CỦA ĐÚNG lúc này (route tự truy vấn
// fresh rồi truyền vào) — hàm này CHỈ parse, KHÔNG đụng DB (giữ tách biệt
// đúng tinh thần lib/stockAlertThresholdsUpload.js: DB matching luôn ở
// route, lib chỉ lo đọc file).
async function parseAccessMatrixImportFile(buffer, reportCatalog) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }

  // Map dưới đây âm thầm chỉ GIỮ 1 reportId cho mỗi Title trùng (cái ghi
  // sau đè cái trước) nếu không chặn trước — xem findDuplicateTitles() ở trên.
  const duplicateTitles = findDuplicateTitles(reportCatalog);
  if (duplicateTitles.length) {
    throw new Error(`Có báo cáo trùng tên trong danh mục, không nhập lại được file ma trận (trùng tên gây nhầm lẫn khi khớp cột): ${duplicateTitles.join(', ')}`);
  }

  const titleToReportId = new Map(reportCatalog.map(r => [r.title, r.reportId]));

  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const usernameCol = headers.indexOf(USERNAME_HEADER);
  if (usernameCol === -1) throw new Error(`File thiếu cột bắt buộc "${USERNAME_HEADER}"`);

  // Cột KHÔNG phải Username/Họ tên và KHÔNG khớp đúng Title báo cáo nào
  // hiện có -> unknownColumns (danh sách CẤP FILE, không phải lỗi từng
  // dòng) — bỏ qua hẳn khi đọc giá trị tick, không cố đoán.
  const colReportId = new Map();
  const unknownColumns = [];
  headers.forEach((header, colIndex) => {
    if (!header || header === USERNAME_HEADER || header === FULLNAME_HEADER) return;
    const reportId = titleToReportId.get(header);
    if (reportId) colReportId.set(colIndex, reportId);
    else unknownColumns.push(header);
  });

  const rows = [];
  const rowErrors = [];
  const seenUsernames = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let hasAnyValue = false;
    row.eachCell({ includeEmpty: false }, () => { hasAnyValue = true; });
    if (!hasAnyValue) return; // dòng trống bỏ qua

    const username = String(resolveCellValue(row.getCell(usernameCol).value) ?? '').trim();
    if (!username) { rowErrors.push(`Dòng ${rowNumber}: thiếu Username`); return; }
    // Username trùng ở NHIỀU dòng trong file (review phát hiện: trước đây
    // không kiểm tra — dòng SAU âm thầm ĐÈ LÊN reportIds của dòng TRƯỚC khi
    // áp dụng, báo "thành công" cho cả 2 dòng nhưng mất nửa thay đổi admin
    // định làm) — mirror đúng cách lib/stockAlertThresholdsUpload.js báo lỗi
    // trùng khoá trong file, bắt admin tự sửa file thay vì đoán dòng nào đúng.
    if (seenUsernames.has(username)) {
      rowErrors.push(`Dòng ${rowNumber}: Username "${username}" đã xuất hiện ở dòng khác trong file`);
      return;
    }
    seenUsernames.add(username);

    // "Tick" = bất kỳ chuỗi không rỗng hoặc số khác 0 — KHÔNG bắt buộc
    // đúng chữ 'x' (dễ nhầm khi người dùng gõ tay/copy dữ liệu từ nơi khác).
    // Set (không phải mảng) — PHÒNG 2 cột khác nhau trong file lỡ trùng
    // header (cùng tên báo cáo) cùng trỏ về 1 reportId: không gộp lại sẽ
    // đẩy reportId trùng lặp vào reportIds, vỡ UNIQUE (UserId, ReportId) ở
    // app.UserReportAccess lúc INSERT (review phát hiện).
    const reportIds = new Set();
    for (const [colIndex, reportId] of colReportId) {
      // resolveCellValue() TRƯỚC — ô công thức/rich text là object
      // {formula,result}/{richText:[...]}, cần lấy ra giá trị THẬT trước khi
      // soi kiểu/ép chuỗi (xem chú thích resolveCellValue() đầu file).
      const value = resolveCellValue(row.getCell(colIndex).value);
      // Kiểm tra kiểu boolean TRƯỚC khi ép chuỗi (bản review phát hiện: ô
      // Excel kiểu boolean FALSE bị String(false)="false" (chuỗi không
      // rỗng) coi nhầm là "đã tick", cấp nhầm quyền báo cáo mà admin không
      // hề muốn) — number khác 0 = tick, boolean đọc nguyên giá trị, còn lại
      // (chuỗi/khác) coi bất kỳ chuỗi không rỗng nào là tick.
      let ticked;
      if (typeof value === 'number') ticked = value !== 0;
      else if (typeof value === 'boolean') ticked = value;
      else ticked = !!String(value ?? '').trim();
      if (ticked) reportIds.add(reportId);
    }
    rows.push({ username, reportIds: [...reportIds] });
  });

  return { rows, unknownColumns, rowErrors };
}

module.exports = { buildAccessMatrixExportFile, parseAccessMatrixImportFile, findDuplicateTitles, MAX_IMPORT_ROWS };
