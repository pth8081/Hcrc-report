// lib/pushSaleImport.js — Đọc file Excel "chỉ tiêu theo mã hàng" của 1
// chiến dịch Push Sale và ghi vào dwh.PushSaleCampaignSkus (xem chú thích
// đầy đủ tại CREATE TABLE trong dwh/schema.sql + "bc-push-sale.md"). Mirror
// ĐÚNG cấu trúc etl/lib/promoCampaignImport.js (resolveCellValue cho ô công
// thức/rich text, staging-table MERGE upsert) — CHỈ 1 file duy nhất (không
// có file "trọng số siêu thị" như BRG Weekly Post, Push Sale không phân bổ
// theo siêu thị).
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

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

// resolveCellValue — mirror ĐÚNG promoCampaignImport.js (xem chú thích đầy
// đủ tại đó, bản 11.38 — LỖI THẬT "[object Object]" khi cột dùng công thức/
// rich text).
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

// SKU_FIELDS — CHỈ gồm cột ĐẦU VÀO (chỉ tiêu admin tự khai) — KHÔNG gồm
// "Ngành hàng" (tự suy ra từ domain `doanhthu_sku_nganhhang` lúc chạy báo
// cáo, không nhập tay — xem chú thích ở dwh/schema.sql) lẫn các cột ĐẦU RA
// (Số lượng/Doanh số/Lợi nhuận thực tế M/M-1/N-1 — báo cáo TỰ TÍNH).
const SKU_FIELDS = [
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'SkuName', label: 'Tên hàng' },
  { key: 'SoLuongKeHoach', label: 'SL dự kiến bán' },
  { key: 'DoanhThuKeHoach', label: 'Doanh số dự kiến' },
  { key: 'LoiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
  { key: 'TongDauTu', label: 'Tổng đầu tư' },
  { key: 'DauTuNcc', label: 'Đầu tư NCC' }
];

// { rows: [{maHang, skuName, ...}], rowErrors: string[] }
async function parsePushSaleSkuFile(buffer) {
  const sheet = await readSheet(buffer);
  const { col } = readHeaders(sheet, SKU_FIELDS);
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

    rows.push({
      maHang,
      skuName: str(cell(col.SkuName)) || null,
      soLuongKeHoach: cell(col.SoLuongKeHoach),
      doanhThuKeHoach: cell(col.DoanhThuKeHoach),
      loiNhuanKeHoach: cell(col.LoiNhuanKeHoach),
      tongDauTu: cell(col.TongDauTu),
      dauTuNcc: cell(col.DauTuNcc)
    });
  });

  return { rows, rowErrors };
}

// ---- Staging + MERGE (mirror lib/promoCampaignImport.js).
const ROWS_PER_TRANSACTION = 2000;
const INSERT_BATCH_SIZE = 500;

function buildSkuInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.skuName)}, ${sqlNumOrNull(r.soLuongKeHoach)}, ${sqlNumOrNull(r.doanhThuKeHoach)}, ${sqlNumOrNull(r.loiNhuanKeHoach)}, ${sqlNumOrNull(r.tongDauTu)}, ${sqlNumOrNull(r.dauTuNcc)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingPushSaleSkus (CampaignId, MaHang, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_SKU_SQL = `
IF OBJECT_ID('tempdb..#StagingPushSaleSkus') IS NOT NULL DROP TABLE #StagingPushSaleSkus;
CREATE TABLE #StagingPushSaleSkus (
  CampaignId      INT NOT NULL,
  MaHang          NVARCHAR(50) NOT NULL,
  SkuName         NVARCHAR(300) NULL,
  SoLuongKeHoach  DECIMAL(18,3) NULL,
  DoanhThuKeHoach DECIMAL(18,2) NULL,
  LoiNhuanKeHoach DECIMAL(18,2) NULL,
  TongDauTu       DECIMAL(18,2) NULL,
  DauTuNcc        DECIMAL(18,2) NULL,
  ImportedBy      NVARCHAR(50) NULL
);`;

const MERGE_SKU_SQL = `
MERGE dwh.PushSaleCampaignSkus AS target
USING #StagingPushSaleSkus AS src
  ON target.CampaignId = src.CampaignId AND target.MaHang = src.MaHang
WHEN MATCHED THEN
  UPDATE SET
    SkuName = src.SkuName, SoLuongKeHoach = src.SoLuongKeHoach, DoanhThuKeHoach = src.DoanhThuKeHoach,
    LoiNhuanKeHoach = src.LoiNhuanKeHoach, TongDauTu = src.TongDauTu, DauTuNcc = src.DauTuNcc,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaHang, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaHang, src.SkuName, src.SoLuongKeHoach, src.DoanhThuKeHoach, src.LoiNhuanKeHoach, src.TongDauTu, src.DauTuNcc, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

async function upsertPushSaleSkus(pool, campaignId, rows, importedBy) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
    const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
    const setupSql = [CREATE_STAGING_SKU_SQL, ...buildSkuInsertBatches(campaignId, chunk, importedBy)].join('\n');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_SKU_SQL].join('\n'));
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

// ---- Template file ("Tải file mẫu").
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

async function buildPushSaleSkuTemplate() {
  return buildWorkbook(
    'Ma hang',
    SKU_FIELDS.map(f => f.label),
    [
      ['2001312155', 'Nestle_Thức uống Milo Lốc 8 có đường hộp 180ml', 2800, 210000000, 4000000, 35000000, 20800000],
      ['2001327033', 'Nestle_Lốc thức uống Milo uống liền 180mlx4', 3000, 195000000, 3100000, 58000000, 20900000]
    ],
    [
      'XOÁ 2 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
      '"Mã hàng" = mã hàng người dùng thực tế có/dán (SKU_CODE trên DSMART16) — BẮT BUỘC, là khoá chính của mỗi dòng.',
      '"Tên hàng" CHỈ dùng hiển thị tạm nếu mã hàng này CHƯA có dữ liệu bán hàng trong kỳ xem báo cáo (SKU mới) — có dữ liệu bán hàng rồi thì báo cáo tự lấy đúng tên hàng thật từ dữ liệu đã đồng bộ, bỏ qua cột này.',
      'KHÔNG có cột "Ngành hàng" — hệ thống TỰ XÁC ĐỊNH ngành hàng của từng mã hàng từ dữ liệu bán hàng đã đồng bộ, rồi tự cộng dồn lên sheet "Recap (theo Ngành hàng)" — không nhập tay.',
      'TUYỆT ĐỐI KHÔNG tự thêm/dán các cột: "Số lượng M", "Doanh số M", "Lợi nhuận M", hay bất kỳ cột "M-1"/"N-1" nào — đây là CỘT ĐẦU RA, báo cáo TỰ TÍNH từ dữ liệu bán hàng đã đồng bộ theo đúng khoảng ngày chọn lúc xem báo cáo, không phải thứ admin cung cấp.',
      '5 cột còn lại (SL/Doanh số/Lợi nhuận dự kiến, Tổng đầu tư, Đầu tư NCC) là CHỈ TIÊU CỦA CẢ CHUỖI cho đúng mã hàng đó trong chiến dịch Push Sale này — không tách riêng theo từng siêu thị.'
    ]
  );
}

async function buildPushSaleSkuExport(rows) {
  return buildWorkbook(
    'Ma hang',
    SKU_FIELDS.map(f => f.label),
    rows.map(r => [r.maHang, r.skuName, r.soLuongKeHoach, r.doanhThuKeHoach, r.loiNhuanKeHoach, r.tongDauTu, r.dauTuNcc])
  );
}

module.exports = {
  parsePushSaleSkuFile, upsertPushSaleSkus,
  buildPushSaleSkuTemplate, buildPushSaleSkuExport
};
