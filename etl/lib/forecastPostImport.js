// lib/forecastPostImport.js — Đọc 2 file Excel của báo cáo "Forecast Post"
// (xem "bc-forecast-post.md" cho đầy đủ nghiệp vụ) và ghi vào
// dwh.ForecastPostTargets (Chỉ tiêu cấp MÃ HÀNG, sheet "Ma hang")/
// dwh.ForecastPostPricing (Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG, sheet "Chi tiết
// theo siêu thị") — mirror cấu trúc etl/lib/pushSaleImport.js (staging-table
// MERGE upsert, resolveCellValue cho ô công thức/rich text).
//
// Targets dùng cặp "Mã điểm áp dụng/loại trừ" (mirror
// etl/lib/b2bTrongLeSkusImport.js) — KHÁC Pricing dùng kiểu "ALL hoặc 1
// dòng/Mã Điểm cụ thể" (mirror pushSaleImport.js) — xem chú thích đầy đủ ở
// CREATE TABLE trong dwh/schema.sql (lý do: Targets là 1 CỜ PHẠM VI, Pricing
// là GIÁ TRỊ THẬT khác nhau theo từng điểm).
const ALL_STORES_SENTINEL = 'ALL';
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const ROWS_PER_TRANSACTION = 2000;
const INSERT_BATCH_SIZE = 500;

function sqlNStr(value) { return `N'${String(value).replace(/'/g, "''")}'`; }
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}
function sqlNumOrNull(value) {
  if (value === null || value === undefined || value === '') return 'NULL';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'NULL';
  return String(n);
}

// resolveCellValue — mirror ĐÚNG pushSaleImport.js (ô công thức/rich text).
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text;
  }
  return v;
}

async function readSheet(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }
  return sheet;
}

function readHeaders(sheet, fields) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const col = {};
  for (const f of fields) col[f.key] = headers.indexOf(f.label);
  return { headers, col };
}

async function buildWorkbook(sheetName, headers, dataRows, guideLines) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((col) => { col.width = 22; });
  if (guideLines && guideLines.length) {
    const guideSheet = workbook.addWorksheet('Hướng dẫn');
    guideSheet.getColumn(1).width = 100;
    for (const line of guideLines) guideSheet.addRow([line]);
  }
  return workbook.xlsx.writeBuffer();
}

// ============================================================================
// PHẦN 1 — Chỉ tiêu cấp MÃ HÀNG (dwh.ForecastPostTargets)
// ============================================================================

const TARGET_FIELDS = [
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'SkuName', label: 'Tên hàng' },
  { key: 'MaDiemApDung', label: 'Mã điểm áp dụng' },
  { key: 'MaDiemLoaiTru', label: 'Mã điểm loại trừ' },
  { key: 'SoLuongKeHoach', label: 'SL dự kiến bán' },
  { key: 'DoanhThuKeHoach', label: 'Doanh số dự kiến' },
  { key: 'LoiNhuanKeHoach', label: 'Lợi nhuận dự kiến' }
];

// parseForecastPostTargetFile — KHÔNG validate "Mã điểm áp dụng/loại trừ"
// có phải Mã Điểm hợp lệ không (file này không có pool CSDL) — việc đó làm
// ở routes/admin/forecastPostCampaigns.js (mirror ĐÚNG cách
// routes/admin/pushSaleCampaigns.js xử lý "Mã ST").
async function parseForecastPostTargetFile(buffer) {
  const sheet = await readSheet(buffer);
  const { col } = readHeaders(sheet, TARGET_FIELDS);
  if (col.MaHang === -1) throw new Error('File thiếu cột bắt buộc "Mã hàng"');

  const rows = [];
  const rowErrors = [];
  const seenInFile = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    if (!maHang) return; // dòng trống bỏ qua
    if (seenInFile.has(maHang)) { rowErrors.push(`Dòng ${rowNumber}: Mã hàng "${maHang}" đã xuất hiện ở dòng khác trong CHÍNH file này`); return; }
    seenInFile.add(maHang);

    const maDiemApDungRaw = str(cell(col.MaDiemApDung));
    rows.push({
      maHang,
      skuName: str(cell(col.SkuName)) || null,
      // Ô trống -> 'All' (KHÁC "Mã ST" của Push Sale — ở đây rỗng = mặc
      // định cả chuỗi là hành vi HỢP LÝ, không phải lỗi gõ thiếu, vì đây
      // là 1 CỜ phạm vi chứ không phải khoá chính phân biệt dòng).
      maDiemApDung: maDiemApDungRaw || ALL_STORES_SENTINEL,
      maDiemLoaiTru: str(cell(col.MaDiemLoaiTru)) || null,
      soLuongKeHoach: cell(col.SoLuongKeHoach),
      doanhThuKeHoach: cell(col.DoanhThuKeHoach),
      loiNhuanKeHoach: cell(col.LoiNhuanKeHoach)
    });
  });

  return { rows, rowErrors };
}

function buildTargetInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.skuName)}, ${sqlNStr(r.maDiemApDung)}, ${sqlNStrOrNull(r.maDiemLoaiTru)}, ${sqlNumOrNull(r.soLuongKeHoach)}, ${sqlNumOrNull(r.doanhThuKeHoach)}, ${sqlNumOrNull(r.loiNhuanKeHoach)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingForecastPostTargets (CampaignId, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_TARGET_SQL = `
IF OBJECT_ID('tempdb..#StagingForecastPostTargets') IS NOT NULL DROP TABLE #StagingForecastPostTargets;
CREATE TABLE #StagingForecastPostTargets (
  CampaignId      INT NOT NULL,
  MaHang          NVARCHAR(50) NOT NULL,
  SkuName         NVARCHAR(300) NULL,
  MaDiemApDung    NVARCHAR(500) NOT NULL,
  MaDiemLoaiTru   NVARCHAR(500) NULL,
  SoLuongKeHoach  DECIMAL(18,3) NULL,
  DoanhThuKeHoach DECIMAL(18,2) NULL,
  LoiNhuanKeHoach DECIMAL(18,2) NULL,
  ImportedBy      NVARCHAR(50) NULL
);`;

const MERGE_TARGET_SQL = `
MERGE dwh.ForecastPostTargets AS target
USING #StagingForecastPostTargets AS src
  ON target.CampaignId = src.CampaignId AND target.MaHang = src.MaHang
WHEN MATCHED THEN
  UPDATE SET
    SkuName = src.SkuName, MaDiemApDung = src.MaDiemApDung, MaDiemLoaiTru = src.MaDiemLoaiTru,
    SoLuongKeHoach = src.SoLuongKeHoach, DoanhThuKeHoach = src.DoanhThuKeHoach, LoiNhuanKeHoach = src.LoiNhuanKeHoach,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaHang, src.SkuName, src.MaDiemApDung, src.MaDiemLoaiTru, src.SoLuongKeHoach, src.DoanhThuKeHoach, src.LoiNhuanKeHoach, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

async function upsertForecastPostTargets(pool, campaignId, rows, importedBy) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
    const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
    const setupSql = [CREATE_STAGING_TARGET_SQL, ...buildTargetInsertBatches(campaignId, chunk, importedBy)].join('\n');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_TARGET_SQL].join('\n'));
      await tx.commit();
      const actions = mergeResult.recordset.map(r => r.Action);
      inserted += actions.filter(a => a === 'INSERT').length;
      updated += actions.filter(a => a === 'UPDATE').length;
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  }
  return { inserted, updated };
}

async function buildForecastPostTargetTemplate() {
  return buildWorkbook(
    'Ma hang',
    TARGET_FIELDS.map(f => f.label),
    [
      ['1002320095', "Bánh mì hoa cúc ngàn lớp Fe'sta 120g", 'All', '', 4500, 81000000, 4500000],
      ['1002317069', 'MINH TIEN_Ba chỉ bò 500g', 'All', '10041, 10061', 600, 64000000, 970000]
    ],
    [
      'XOÁ 2 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
      '"Mã hàng" = mã hàng người dùng thực tế có/dán (SKU_CODE trên DSMART16) — BẮT BUỘC, là khoá chính của mỗi dòng (1 dòng/mã hàng/chiến dịch).',
      '"Mã điểm áp dụng" — để trống hoặc gõ "All" = áp dụng CẢ CHUỖI; hoặc gõ danh sách Mã Điểm cách nhau dấu phẩy (vd "10011, 10041") = CHỈ áp dụng đúng các điểm đó.',
      '"Mã điểm loại trừ" — CHỈ có tác dụng khi "Mã điểm áp dụng" đang là "All"/để trống — gõ danh sách Mã Điểm cách nhau dấu phẩy = áp dụng TẤT CẢ các điểm TRỪ những điểm này.',
      'KHÔNG được vừa điền "Mã điểm áp dụng" cụ thể vừa điền "Mã điểm loại trừ" cho CÙNG 1 dòng — hệ thống sẽ báo lỗi.',
      '3 cột chỉ tiêu (SL/Doanh số/Lợi nhuận dự kiến) là SỐ DỰ KIẾN merchandising tự nhập theo kinh nghiệm — báo cáo CHỈ hiển thị + đối chiếu, không tự tính.'
    ]
  );
}

async function buildForecastPostTargetExport(rows) {
  return buildWorkbook(
    'Ma hang',
    TARGET_FIELDS.map(f => f.label),
    rows.map(r => [r.maHang, r.skuName, r.maDiemApDung, r.maDiemLoaiTru, r.soLuongKeHoach, r.doanhThuKeHoach, r.loiNhuanKeHoach])
  );
}

// ============================================================================
// PHẦN 2 — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (dwh.ForecastPostPricing)
// ============================================================================

const PRICING_FIELDS = [
  { key: 'MaDiem', label: 'Mã ST' },
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'GiaBan', label: 'Giá bán' },
  { key: 'GiaKM', label: 'Giá KM' },
  { key: 'SchemeKM', label: 'Scheme KM' },
  { key: 'MaHangTangKem', label: 'Mã hàng tặng kèm' }
];

function normalizeMaDiem(raw) {
  const v = raw != null ? String(raw).trim() : '';
  if (v.toUpperCase() === ALL_STORES_SENTINEL) return ALL_STORES_SENTINEL;
  return v;
}

async function parseForecastPostPricingFile(buffer) {
  const sheet = await readSheet(buffer);
  const { col } = readHeaders(sheet, PRICING_FIELDS);
  if (col.MaHang === -1) throw new Error('File thiếu cột bắt buộc "Mã hàng"');

  const rows = [];
  const rowErrors = [];
  const seenInFile = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    if (!maHang) return; // dòng trống bỏ qua
    const maDiem = normalizeMaDiem(cell(col.MaDiem)) || ALL_STORES_SENTINEL;
    const seenKey = `${maHang}\u0000${maDiem.toUpperCase()}`;
    if (seenInFile.has(seenKey)) { rowErrors.push(`Dòng ${rowNumber}: Mã hàng "${maHang}" + Mã ST "${maDiem}" đã xuất hiện ở dòng khác trong CHÍNH file này`); return; }
    seenInFile.add(seenKey);

    rows.push({
      maHang,
      maDiem,
      giaBan: cell(col.GiaBan),
      giaKM: cell(col.GiaKM),
      schemeKM: str(cell(col.SchemeKM)) || null,
      maHangTangKem: str(cell(col.MaHangTangKem)) || null
    });
  });

  return { rows, rowErrors };
}

function buildPricingInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maDiem)}, ${sqlNStr(r.maHang)}, ${sqlNumOrNull(r.giaBan)}, ${sqlNumOrNull(r.giaKM)}, ${sqlNStrOrNull(r.schemeKM)}, ${sqlNStrOrNull(r.maHangTangKem)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingForecastPostPricing (CampaignId, MaDiem, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_PRICING_SQL = `
IF OBJECT_ID('tempdb..#StagingForecastPostPricing') IS NOT NULL DROP TABLE #StagingForecastPostPricing;
CREATE TABLE #StagingForecastPostPricing (
  CampaignId     INT NOT NULL,
  MaDiem         NVARCHAR(10) NOT NULL,
  MaHang         NVARCHAR(50) NOT NULL,
  GiaBan         DECIMAL(18,2) NULL,
  GiaKM          DECIMAL(18,2) NULL,
  SchemeKM       NVARCHAR(500) NULL,
  MaHangTangKem  NVARCHAR(50) NULL,
  ImportedBy     NVARCHAR(50) NULL
);`;

const MERGE_PRICING_SQL = `
MERGE dwh.ForecastPostPricing AS target
USING #StagingForecastPostPricing AS src
  ON target.CampaignId = src.CampaignId AND target.MaDiem = src.MaDiem AND target.MaHang = src.MaHang
WHEN MATCHED THEN
  UPDATE SET
    GiaBan = src.GiaBan, GiaKM = src.GiaKM, SchemeKM = src.SchemeKM, MaHangTangKem = src.MaHangTangKem,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaDiem, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaDiem, src.MaHang, src.GiaBan, src.GiaKM, src.SchemeKM, src.MaHangTangKem, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

async function upsertForecastPostPricing(pool, campaignId, rows, importedBy) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
    const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
    const setupSql = [CREATE_STAGING_PRICING_SQL, ...buildPricingInsertBatches(campaignId, chunk, importedBy)].join('\n');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_PRICING_SQL].join('\n'));
      await tx.commit();
      const actions = mergeResult.recordset.map(r => r.Action);
      inserted += actions.filter(a => a === 'INSERT').length;
      updated += actions.filter(a => a === 'UPDATE').length;
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  }
  return { inserted, updated };
}

async function buildForecastPostPricingTemplate() {
  return buildWorkbook(
    'Chi tiet sieu thi',
    PRICING_FIELDS.map(f => f.label),
    [
      ['All', '1002320095', 40000, 29900, 'Mua 1 tặng 1', ''],
      ['10041', '1002317069', 175000, 157900, 'Giảm giá trực tiếp', '']
    ],
    [
      'XOÁ 2 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
      '"Mã ST" = "All" (giá/scheme giống nhau TOÀN CHUỖI) hoặc 1 Mã Điểm cụ thể (etl.DiemStkMapping.MaDiem, xem "Ánh xạ Điểm - STK_ID") — gõ nhầm mã kho (STK_ID) hệ thống tự nội suy về đúng Mã Điểm.',
      '"Mã hàng" = SKU_CODE như sheet "Ma hang" — 1 dòng/(Mã ST, Mã hàng).',
      '"Giá bán"/"Giá KM"/"Scheme KM" nhập tay TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 (giai đoạn lập kế hoạch) — báo cáo CHỈ hiển thị, không đọc ngược từ DSMART16.',
      '"Mã hàng tặng kèm" (tuỳ chọn) — dùng cho scheme kiểu "Mua 1 tặng 1 [mã khác]" — để trống nếu scheme không tặng kèm mã khác (vd giảm giá trực tiếp).',
      'KHÔNG cần nhập "Tên NCC"/"Tên hàng"/"ĐVT" — báo cáo TỰ lấy từ danh mục nguồn (SKU_DEF/SUPPLIER) theo đúng Mã hàng.'
    ]
  );
}

async function buildForecastPostPricingExport(rows) {
  return buildWorkbook(
    'Chi tiet sieu thi',
    PRICING_FIELDS.map(f => f.label),
    rows.map(r => [r.maDiem, r.maHang, r.giaBan, r.giaKM, r.schemeKM, r.maHangTangKem])
  );
}

module.exports = {
  ALL_STORES_SENTINEL,
  parseForecastPostTargetFile, upsertForecastPostTargets,
  buildForecastPostTargetTemplate, buildForecastPostTargetExport,
  normalizeMaDiem,
  parseForecastPostPricingFile, upsertForecastPostPricing,
  buildForecastPostPricingTemplate, buildForecastPostPricingExport
};
