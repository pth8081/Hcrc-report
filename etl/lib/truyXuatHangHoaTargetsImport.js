// lib/truyXuatHangHoaTargetsImport.js — Đọc file Excel "Danh sách mã hàng
// theo dõi" và ghi (UPSERT, cộng dồn theo MaHang — mirror ĐÚNG
// b2bTrongLeSkusImport.js, "bổ sung thêm dần" chứ không thay hẳn danh
// sách) vào etl.TruyXuatHangHoaTargets (xem chú thích đầy đủ tại CREATE
// TABLE trong etl-db/schema.sql). Dùng cho báo cáo "Truy xuất hàng hoá"
// (rp-server/lib/truyXuatHangHoaRunner.js).
//
// Định dạng file (.xlsx): 1 sheet, dòng 1 header — MaHang (BẮT BUỘC),
// GhiChu (TUỲ CHỌN — lý do theo dõi, vd "Kiểm tra lô SX theo yêu cầu thu
// hồi"). KHÔNG có cột Mã NCC/Tên NCC/Tên hàng trong file — MKT KHÔNG tự
// điền, hệ thống tự tra LIVE lúc hiển thị báo cáo (xem bc-truy-xuat-hang-hoa.md
// mục 1) — tránh 2 nguồn sự thật lệch nhau nếu lưu cứng ở đây rồi NCC thật
// đổi sau này.
//
// Thêm 1 mã hàng MỚI (chưa từng có trong bảng) qua file này KHÔNG tự có
// ngay lịch sử cũ trong báo cáo — TỪ BẢN 14.22, route
// `routes/admin/truyXuatHangHoaTargets.js` TỰ ĐỘNG reset watermark +
// "Chạy thử" job đồng bộ NGAY sau khi import (xem
// `triggerAutoBackfill()` ở file đó), KHÔNG cần IT/Dev chạy tay nữa.
// `scripts/resyncTruyXuatHangHoaWatermark.js` vẫn GIỮ LẠI để dùng tay khi
// cần (vd lần tự động bị lỗi, hoặc muốn backfill lại không qua upload).
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');
const { missingColumns } = require('./importPlan');

const MAX_IMPORT_ROWS = 2000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

const HEADER_ALIASES = {
  maHang: ['MaHang', 'Mã hàng', 'Mã sản phẩm'],
  ghiChu: ['GhiChu', 'Ghi chú', 'Lý do theo dõi']
};
function resolveHeaderIndex(headers, aliases) {
  for (const name of aliases) {
    const idx = headers.indexOf(name);
    if (idx !== -1) return idx;
  }
  return -1;
}

// resolveCellValue — ĐÚNG mẫu etl/lib/b2bTrongLeSkusImport.js (lỗi THẬT
// "[object Object]" khi cột dùng công thức/rich text — unwrap đủ cả
// hyperlink/.text, công thức/.result, rich text/.richText).
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

function cellText(sheet, row, idx) {
  if (idx === -1) return null;
  const v = resolveCellValue(sheet.getRow(row).getCell(idx).value);
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

// { rows: [{maHang, ghiChu}], rowErrors: string[] }
async function parseTruyXuatHangHoaTargetsFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');

  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const col = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    col[key] = resolveHeaderIndex(headers, aliases);
  }
  if (col.maHang === -1) {
    throw new Error('Thiếu cột "Mã hàng" (hoặc "Mã sản phẩm") — kiểm tra lại dòng tiêu đề (dòng 1)');
  }

  // Khử trùng theo Mã hàng NGAY TRONG 1 FILE (dòng SAU đè dòng TRƯỚC) —
  // ĐÚNG tinh thần b2bTrongLeSkusImport.js, tránh lỗi SQL "UPDATE/DELETE
  // cùng 1 dòng nhiều lần" ở bước MERGE.
  const rowsByMaHang = new Map();
  const rowErrors = [];
  const lastRow = Math.min(sheet.rowCount, MAX_IMPORT_ROWS + 1);
  for (let r = 2; r <= lastRow; r++) {
    const maHang = cellText(sheet, r, col.maHang);
    if (!maHang) continue; // dòng trống/hết dữ liệu — bỏ qua, không báo lỗi
    if (rowsByMaHang.has(maHang)) {
      rowErrors.push(`Dòng ${r}: Mã hàng "${maHang}" bị lặp lại trong file này — chỉ giữ dòng CUỐI (dòng ${r}), các dòng trước đó của mã này trong file bị bỏ qua.`);
    }
    rowsByMaHang.set(maHang, { maHang, ghiChu: cellText(sheet, r, col.ghiChu) });
  }
  if (sheet.rowCount > MAX_IMPORT_ROWS + 1) {
    rowErrors.push(`File có hơn ${MAX_IMPORT_ROWS} dòng — chỉ đọc ${MAX_IMPORT_ROWS} dòng đầu, các dòng sau bị bỏ qua.`);
  }
  const missing = missingColumns({ ghiChu: 'Ghi chú' }, () => col.ghiChu !== -1);
  return { rows: [...rowsByMaHang.values()], rowErrors, missing };
}

function sqlNStr(value) { return `N'${String(value).replace(/'/g, "''")}'`; }
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}

// MERGE theo MaHang — KHÔNG xoá dòng cũ không có trong file ("bổ sung
// thêm", mirror b2bTrongLeSkusImport.js). GhiChu để trống ở 1 mã hàng ĐÃ
// CÓ -> GIỮ NGUYÊN ghi chú cũ (KHÔNG xoá — cùng lý do GiaTriDieuKien ở
// B2BTrongLeSkus: để trống khi chỉ định sửa việc khác không nên âm thầm
// xoá mất ghi chú đã có).
const MERGE_SQL = `
MERGE etl.TruyXuatHangHoaTargets AS target
USING #StagingTruyXuatHangHoaTargets AS src
  ON target.MaHang = src.MaHang
WHEN MATCHED THEN
  UPDATE SET GhiChu = COALESCE(src.GhiChu, target.GhiChu), ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (MaHang, GhiChu, ImportedAt, ImportedBy)
  VALUES (src.MaHang, src.GhiChu, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

// INSERT_BATCH_SIZE — ĐÚNG mẫu b2bTrongLeSkusImport.js (SQL Server chặn
// cứng tối đa 1000 row-constructor/1 câu INSERT...VALUES).
const INSERT_BATCH_SIZE = 500;

async function upsertTruyXuatHangHoaTargets(pool, rows, importedBy) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    if (!chunk.length) continue;
    const values = chunk.map(r => `(${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.ghiChu)}, ${sqlNStrOrNull(importedBy)})`).join(',\n');
    const batchSql = `
IF OBJECT_ID('tempdb..#StagingTruyXuatHangHoaTargets') IS NOT NULL DROP TABLE #StagingTruyXuatHangHoaTargets;
CREATE TABLE #StagingTruyXuatHangHoaTargets (
  MaHang     NVARCHAR(50)  NOT NULL,
  GhiChu     NVARCHAR(500) NULL,
  ImportedBy NVARCHAR(50)  NULL
);
INSERT INTO #StagingTruyXuatHangHoaTargets (MaHang, GhiChu, ImportedBy) VALUES
${values};
${MERGE_SQL}`;
    const result = await pool.request().query(batchSql);
    const actions = result.recordset.map(r => r.Action);
    inserted += actions.filter(a => a === 'INSERT').length;
    updated += actions.filter(a => a === 'UPDATE').length;
  }
  return { inserted, updated };
}

const EXPORT_HEADERS = ['Mã hàng', 'Ghi chú'];

function buildSheet(workbook, rows) {
  const sheet = workbook.addWorksheet('Mã hàng theo dõi');
  sheet.addRow(EXPORT_HEADERS);
  for (const r of rows) {
    sheet.addRow([r.maHang, r.ghiChu || '']);
  }
  sheet.columns.forEach(c => { c.width = 30; });
  return sheet;
}

async function buildTruyXuatHangHoaTargetsTemplate() {
  const workbook = new ExcelJS.Workbook();
  buildSheet(workbook, [
    { maHang: '2001333468', ghiChu: 'Kiểm tra lô SX 12/2026 theo yêu cầu thu hồi' },
    { maHang: '1001290535', ghiChu: 'Phản ánh khách hàng về chất lượng' }
  ]);
  return workbook.xlsx.writeBuffer();
}

async function buildTruyXuatHangHoaTargetsExport(rows) {
  const workbook = new ExcelJS.Workbook();
  buildSheet(workbook, rows);
  return workbook.xlsx.writeBuffer();
}

module.exports = {
  parseTruyXuatHangHoaTargetsFile, upsertTruyXuatHangHoaTargets,
  buildTruyXuatHangHoaTargetsTemplate, buildTruyXuatHangHoaTargetsExport
};
