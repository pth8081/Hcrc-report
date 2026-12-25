// lib/pushSaleImport.js — Đọc file Excel "chỉ tiêu theo mã hàng" của 1
// chiến dịch Push Sale và ghi vào dwh.PushSaleCampaignSkus (xem chú thích
// đầy đủ tại CREATE TABLE trong dwh/schema.sql + "bc-push-sale.md"). Mirror
// ĐÚNG cấu trúc etl/lib/promoCampaignImport.js (resolveCellValue cho ô công
// thức/rich text, staging-table MERGE upsert) — CHỈ 1 file duy nhất (không
// có file "trọng số siêu thị" như BRG Weekly Post — Push Sale phân bổ theo
// siêu thị qua cột "Mã ST" ngay trong CHÍNH file này, bản 12.23).
//
// "Mã ST" (bản 12.23, theo yêu cầu nghiệp vụ mua hàng) — BẮT BUỘC là 1 Mã
// Điểm thật (etl.DiemStkMapping.MaDiem) HOẶC chữ "All" (không phân biệt
// hoa/thường, tự trim khoảng trắng) = chỉ tiêu CẢ CHUỖI cho mã hàng đó.
// Bản 12.24 (theo yêu cầu người dùng) — CŨNG chấp nhận mã kho/STK_ID thô
// (1 siêu thị có thể có NHIỀU mã kho — xem "anh-xa-diem-stk_1.xlsx"), hệ
// thống TỰ NỘI SUY về đúng Mã Điểm của siêu thị đó (routes/admin/
// pushSaleCampaigns.js:resolveMaDiemRows()) thay vì chặn hẳn — SỬA LỖI
// THAY người dùng, có báo lại rõ đã tự sửa gì (`autoMapped`). Validate
// thật (khớp Mã Điểm hay mã kho, dịch về case/Mã Điểm chuẩn) làm ở
// routes/admin/pushSaleCampaigns.js (cần pool 'ADMIN' đọc
// etl.DiemStkMapping — file này KHÔNG có pool, chỉ parse + chuẩn hoá chuỗi).
// QUY TẮC KHÔNG TRỘN: 1 Mã hàng trong 1 chiến dịch chỉ được khai TOÀN BỘ
// bằng "All" HOẶC TOÀN BỘ bằng Mã Điểm cụ thể — không được vừa có dòng
// "All" vừa có dòng Mã Điểm cho CÙNG 1 Mã hàng (validate ở
// validateNoMixedMaDiem(), gọi từ routes — cần biết cả dữ liệu ĐÃ CÓ trong
// DB của chiến dịch, không chỉ trong file mới).
const ALL_STORES_SENTINEL = 'ALL';
const ExcelJS = require('exceljs');
const { numberRow } = require('./numberCell');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { deleteByIds, makeKey } = require('./importPlan');
const { describeRowDifferences } = require('./priceConflict');
const { isRealCode, matchStoredRows, sameFields, sameProduct } = require('./forecastPostRows');
const { lockCampaign, assertUnchanged } = require('./campaignLock');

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
// "Tên ST áp dụng" (bản 12.23) CỐ TÌNH KHÔNG có trong SKU_FIELDS/không lưu
// DB — chỉ để người nhập dễ đối chiếu lúc gõ "Mã ST" trong Excel, tên hiển
// thị thật LUÔN lấy lại từ etl.DiemStkMapping lúc hiện/xuất (đúng quy ước
// CLAUDE.md "Tên hiển thị... PHẢI lấy từ đúng bảng danh mục nguồn").
const SKU_FIELDS = [
  { key: 'MaDiem', label: 'Mã ST' },
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'SkuName', label: 'Tên hàng' },
  { key: 'SoLuongKeHoach', label: 'SL dự kiến bán' },
  { key: 'DoanhThuKeHoach', label: 'Doanh số dự kiến' },
  { key: 'LoiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
  { key: 'TongDauTu', label: 'Tổng đầu tư' },
  { key: 'DauTuNcc', label: 'Đầu tư NCC' }
];

// normalizeMaDiem — CHỈ nhận diện "All" (không phân biệt hoa/thường) ->
// sentinel chuẩn 'ALL'; mã cụ thể khác GIỮ NGUYÊN case người nhập gõ — SAU
// ĐÓ routes/admin/pushSaleCampaigns.js (ĐÚNG nơi có pool đọc
// etl.DiemStkMapping) sẽ DỊCH LẠI về ĐÚNG case chuẩn đang lưu trong bảng
// "Ánh xạ Điểm - STK_ID" trước khi ghi DB — BẮT BUỘC làm vậy (không tự
// uppercase ở đây) để `dwh.PushSaleCampaignSkus.MaDiem` LUÔN cùng 1 case
// với `etl.DiemStkMapping.MaDiem` — lib/pushSaleCore.js (rp-server) so
// khớp bộ lọc "Siêu thị" (lấy từ CHÍNH etl.DiemStkMapping qua
// optionsSource.storeCatalog) với cột này bằng so sánh CHUỖI THƯỜNG,
// KHÔNG tự uppercase lại — 2 bên lệch case sẽ làm bộ lọc "biến mất" sai
// mã hàng mà không báo lỗi gì (rút kinh nghiệm phát hiện qua review độc
// lập bản 12.23 — Mã Điểm KHÔNG đảm bảo luôn là số/chữ hoa, admin tự khai
// tay ở "Ánh xạ Điểm - STK_ID", xem etl/lib/diemStkMappingImport.js).
// Trả '' nếu rỗng — gọi nơi CẦN BẮT BUỘC (parsePushSaleSkuFile bên dưới) tự
// báo lỗi, hàm này KHÔNG tự bịa ra 'ALL' cho ô bỏ trống.
function normalizeMaDiem(raw) {
  const v = raw != null ? String(raw).trim() : '';
  if (v.toUpperCase() === ALL_STORES_SENTINEL) return ALL_STORES_SENTINEL;
  return v;
}

// { rows: [{maHang, maDiem, skuName, ...}], rowErrors: string[] }
// Lưu ý: KHÔNG validate "maDiem có phải Mã Điểm hợp lệ không" ở đây (file
// này không có pool CSDL) — việc đó (VÀ dịch lại đúng case chuẩn) làm ở
// routes/admin/pushSaleCampaigns.js qua pool 'ADMIN' (bảng
// etl.DiemStkMapping), SAU khi parse — xem chú thích normalizeMaDiem().
async function parsePushSaleSkuFile(buffer) {
  const sheet = await readSheet(buffer);
  const { col } = readHeaders(sheet, SKU_FIELDS);
  if (col.MaHang === -1) throw new Error('File thiếu cột bắt buộc "Mã hàng"');

  const rows = [];
  const rowErrors = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    if (!maHang) return; // dòng trống bỏ qua
    const maDiem = normalizeMaDiem(cell(col.MaDiem));
    // "Mã ST" BẮT BUỘC (bc-push-sale.md) — ô trống KHÔNG được tự hiểu
    // thành "All" (SỬA LỖI THẬT phát hiện qua review độc lập: admin bỏ
    // trống nhầm 1 dòng lẽ ra khai theo siêu thị cụ thể sẽ bị hiểu SAI
    // thành chỉ tiêu CẢ CHUỖI mà KHÔNG báo lỗi gì).
    if (!maDiem) { rowErrors.push(`Dòng ${rowNumber}: thiếu "Mã ST" (mã hàng "${maHang}") — bắt buộc gõ "All" hoặc 1 Mã Điểm cụ thể`); return; }

    const num = numberRow(), numCell = (colIndex) => (colIndex === -1 ? null : row.getCell(colIndex).value);
    const parsed = {
      rowNumber,
      maHang,
      maDiem,
      skuName: str(cell(col.SkuName)) || null,
      soLuongKeHoach: num('SL dự kiến bán', numCell(col.SoLuongKeHoach)),
      doanhThuKeHoach: num('Doanh số dự kiến', numCell(col.DoanhThuKeHoach)),
      loiNhuanKeHoach: num('Lợi nhuận dự kiến', numCell(col.LoiNhuanKeHoach)),
      tongDauTu: num('Tổng đầu tư', numCell(col.TongDauTu)),
      dauTuNcc: num('Đầu tư NCC', numCell(col.DauTuNcc))
    };
    if (num.errors.length) { rowErrors.push(`Dòng ${rowNumber} (mã hàng "${maHang}"): ${num.errorText()}`); return; }
    rows.push(parsed);
  });

  const missing = SKU_FIELDS.filter(f => !['MaHang', 'MaDiem'].includes(f.key) && col[f.key] === -1)
    .map(f => ({ field: f.key[0].toLowerCase() + f.key.slice(1), label: f.label }));
  return { rows, rowErrors, missing };
}

// validateNoMixedMaDiem — QUY TẮC KHÔNG TRỘN: với MỖI Mã hàng xuất hiện
// trong `rows` (file mới), tập hợp TOÀN BỘ Mã ST sẽ có SAU KHI nhập (gồm cả
// dòng CŨ đã có trong DB của chiến dịch này, trừ các dòng sẽ bị THAY bởi
// file mới) không được vừa có 'ALL' vừa có Mã Điểm cụ thể khác 'ALL'.
// `existingMaDiemByMaHang`: Map<maHang, Set<maDiem>> — trạng thái ĐANG CÓ
// trong DB (KHÔNG tính dòng sẽ bị ghi đè — xem routes, truyền vào đã lọc).
function validateNoMixedMaDiem(rows, existingMaDiemByMaHang) {
  const errors = [];
  const byMaHang = new Map();
  for (const r of rows) {
    if (!byMaHang.has(r.maHang)) byMaHang.set(r.maHang, new Set(existingMaDiemByMaHang?.get(r.maHang) || []));
    byMaHang.get(r.maHang).add(r.maDiem);
  }
  for (const [maHang, maDiemSet] of byMaHang) {
    const hasAll = maDiemSet.has(ALL_STORES_SENTINEL);
    const hasSpecific = [...maDiemSet].some(d => d !== ALL_STORES_SENTINEL);
    if (hasAll && hasSpecific) {
      errors.push(`Mã hàng "${maHang}": không được trộn dòng "All" (cả chuỗi) với dòng Mã ST cụ thể trong cùng 1 chiến dịch — chọn 1 trong 2 cách.`);
    }
  }
  return errors;
}

// ---- Staging + MERGE (mirror lib/promoCampaignImport.js).
// ---- Mã khai nhiều dòng cho cùng 1 siêu thị (quy tắc C4, bản 14.80) ----
// Giống hệt 100% thì bỏ bớt. Khác nội dung thì hỏi người dùng: đồng ý loại trừ (giữ dòng đầu) hay nhập hết (báo cáo cộng chỉ tiêu).
const CONTENT_LABELS = Object.fromEntries(SKU_FIELDS.filter(f => !['MaHang', 'MaDiem'].includes(f.key)).map(f => [f.key[0].toLowerCase() + f.key.slice(1), f.label]));
const CONTENT_FIELDS = Object.keys(CONTENT_LABELS);
const rowKey = (r) => makeKey(r.maHang, r.maDiem);

// Trả { conflicts: câu nêu từng cặp dòng, extra: các dòng sau (sẽ bỏ nếu đồng ý loại trừ) }.
function findDuplicateSkus(rows) {
  const kept = new Map();
  const conflicts = [];
  const extra = new Set();
  for (const r of rows) {
    const key = rowKey(r);
    if (!kept.has(key)) kept.set(key, []);
    const first = kept.get(key).find(x => sameProduct(x, r));
    if (!first) { kept.get(key).push(r); continue; }
    const diffs = describeRowDifferences(first, r, CONTENT_LABELS);
    if (!diffs) continue; // giống hệt: matchPushSaleRows bỏ bớt và báo
    extra.add(r);
    conflicts.push(`Mã hàng "${r.maHang}" (${r.maDiem}): dòng ${first.rowNumber} và dòng ${r.rowNumber} khác nhau (${diffs})`);
  }
  return { conflicts, extra };
}

// Ghép dòng trong file với dòng đang lưu theo Id. File không có cột giá để phân biệt các dòng của 1 mã nên ghép dòng giống hệt trước, còn
// lại theo thứ tự dòng.
function matchPushSaleRows(rows, existing, missing) {
  return matchStoredRows(rows, existing, {
    fields: CONTENT_FIELDS, missing, groupKeyOf: rowKey, productFields: ['skuName'], priceFields: [],
    newRowFields: CONTENT_FIELDS.filter(f => f !== 'skuName'),
    isSame: sameProduct,
    linkSteps: [(r, o) => sameFields(r, o, ['skuName', 'soLuongKeHoach']), sameProduct],
    identities: [CONTENT_FIELDS],
    canPairByOrder: isRealCode // mã tạm khác tên là mặt hàng khác, không ghi đè
  });
}

// Dòng đang lưu cùng mã, cùng siêu thị, cùng mặt hàng với 1 dòng trong file nhưng không được ghép.
function leftoverSkus(notInFile, rows) {
  const byKey = new Map();
  for (const r of rows) byKey.set(rowKey(r), [...(byKey.get(rowKey(r)) || []), r]);
  return notInFile.filter(o => (byKey.get(rowKey(o)) || []).some(r => sameProduct(r, o)));
}

const ROWS_PER_TRANSACTION = 2000;
const INSERT_BATCH_SIZE = 500;

function buildSkuInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${sqlNumOrNull(r.id)}, ${campaignId}, ${sqlNStr(r.maHang)}, ${sqlNStr(r.maDiem)}, ${sqlNStrOrNull(r.skuName)}, ${sqlNumOrNull(r.soLuongKeHoach)}, ${sqlNumOrNull(r.doanhThuKeHoach)}, ${sqlNumOrNull(r.loiNhuanKeHoach)}, ${sqlNumOrNull(r.tongDauTu)}, ${sqlNumOrNull(r.dauTuNcc)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingPushSaleSkus (OldId, CampaignId, MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_SKU_SQL = `
IF OBJECT_ID('tempdb..#StagingPushSaleSkus') IS NOT NULL DROP TABLE #StagingPushSaleSkus;
CREATE TABLE #StagingPushSaleSkus (
  OldId           BIGINT NULL,
  CampaignId      INT NOT NULL,
  MaHang          NVARCHAR(50) NOT NULL,
  MaDiem          NVARCHAR(10) NOT NULL,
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
  ON target.Id = src.OldId AND target.CampaignId = src.CampaignId
WHEN MATCHED THEN
  UPDATE SET
    SkuName = src.SkuName, SoLuongKeHoach = src.SoLuongKeHoach, DoanhThuKeHoach = src.DoanhThuKeHoach,
    LoiNhuanKeHoach = src.LoiNhuanKeHoach, TongDauTu = src.TongDauTu, DauTuNcc = src.DauTuNcc,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaHang, src.MaDiem, src.SkuName, src.SoLuongKeHoach, src.DoanhThuKeHoach, src.LoiNhuanKeHoach, src.TongDauTu, src.DauTuNcc, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

// Ghi tất cả trong 1 transaction, ghép theo Id. stored: các dòng đang lưu lúc ghép với file. toDelete: dòng phải xoá.
async function savePushSaleSkus(pool, campaignId, rows, importedBy, { stored, toDelete }) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await lockCampaign(tx, `PushSaleImport_${campaignId}`);
    await assertUnchanged(tx, 'dwh.PushSaleCampaignSkus', campaignId, stored);
    for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
      const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
      await new sql.Request(tx).query([CREATE_STAGING_SKU_SQL, ...buildSkuInsertBatches(campaignId, chunk, importedBy), MERGE_SKU_SQL].join('\n'));
    }
    await deleteByIds(() => new sql.Request(tx), 'dwh.PushSaleCampaignSkus', toDelete);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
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

// TEMPLATE_EXPORT_HEADERS — khuôn cột HIỂN THỊ thật trên file mẫu/file
// xuất (9 cột, gồm "Tên ST áp dụng" CHỈ ĐỂ THAM KHẢO — xem chú thích ở
// SKU_FIELDS) — TÁCH RIÊNG khỏi SKU_FIELDS.map(f=>f.label) (8 cột, dùng
// để PARSE/khớp cột lúc đọc file, KHÔNG gồm "Tên ST áp dụng") — SỬA LỖI
// THẬT phát hiện qua review độc lập bản 12.23: dùng CHUNG 1 danh sách cho
// cả header hiển thị (9 cột, có "Tên ST áp dụng") VÀ dataRows (9 giá trị)
// trong khi header lấy từ SKU_FIELDS (chỉ 8 cột) làm LỆCH toàn bộ cột từ
// "Mã hàng" trở đi 1 vị trí trên file mẫu/file xuất.
const TEMPLATE_EXPORT_HEADERS = ['Mã ST', 'Tên ST áp dụng', ...SKU_FIELDS.filter(f => f.key !== 'MaDiem').map(f => f.label)];

async function buildPushSaleSkuTemplate() {
  return buildWorkbook(
    'Ma hang',
    TEMPLATE_EXPORT_HEADERS,
    [
      ['All', '', '2001312155', 'Nestle_Thức uống Milo Lốc 8 có đường hộp 180ml', 2800, 210000000, 4000000, 35000000, 20800000],
      ['001', 'Siêu thị ví dụ (xem đúng tên ở "Ánh xạ Điểm - STK_ID")', '2001327033', 'Nestle_Lốc thức uống Milo uống liền 180mlx4', 3000, 195000000, 3100000, 58000000, 20900000]
    ],
    [
      'XOÁ 2 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
      '"Mã hàng" = mã hàng người dùng thực tế có/dán (SKU_CODE trên DSMART16) — BẮT BUỘC, là khoá chính của mỗi dòng.',
      '"Tên hàng" CHỈ dùng hiển thị tạm nếu mã hàng này CHƯA có dữ liệu bán hàng trong kỳ xem báo cáo (SKU mới) — có dữ liệu bán hàng rồi thì báo cáo tự lấy đúng tên hàng thật từ dữ liệu đã đồng bộ, bỏ qua cột này.',
      'KHÔNG có cột "Ngành hàng" — hệ thống TỰ XÁC ĐỊNH ngành hàng của từng mã hàng từ dữ liệu bán hàng đã đồng bộ, rồi tự cộng dồn lên sheet "Recap (theo Ngành hàng)" — không nhập tay.',
      'TUYỆT ĐỐI KHÔNG tự thêm/dán các cột: "Số lượng M", "Doanh số M", "Lợi nhuận M", hay bất kỳ cột "M-1"/"N-1" nào — đây là CỘT ĐẦU RA, báo cáo TỰ TÍNH từ dữ liệu bán hàng đã đồng bộ theo đúng khoảng ngày chọn lúc xem báo cáo, không phải thứ admin cung cấp.',
      '"Mã ST" (bản 12.23) = chữ "All" (chỉ tiêu CẢ CHUỖI cho mã hàng đó) HOẶC 1 "Mã Điểm"/mã kho (STK_ID) lấy từ trang "Ánh xạ Điểm - STK_ID" (etl-admin) — NÊN dùng Mã Điểm, nhưng gõ nhầm mã kho hệ thống SẼ TỰ nhận ra và tự nội suy về đúng Mã Điểm của siêu thị đó (bản 12.24), báo lại sau khi nhập.',
      '"Tên ST áp dụng" CHỈ để tham khảo lúc gõ file — KHÔNG lưu vào hệ thống, báo cáo/màn hình LUÔN hiện lại đúng tên thật từ "Ánh xạ Điểm - STK_ID" theo "Mã ST" đã nhập.',
      'KHÔNG được trộn: 1 Mã hàng trong 1 chiến dịch CHỈ được khai TOÀN BỘ bằng "All" HOẶC TOÀN BỘ bằng Mã ST cụ thể (nhiều dòng, mỗi dòng 1 siêu thị) — không được vừa có dòng "All" vừa có dòng Mã ST cụ thể cho CÙNG 1 Mã hàng. Hệ thống sẽ báo lỗi và không nhập nếu trộn.',
      '5 cột chỉ tiêu (SL/Doanh số/Lợi nhuận dự kiến, Tổng đầu tư, Đầu tư NCC) áp dụng cho đúng "Mã ST" của dòng đó — dòng "All" là CẢ CHUỖI, dòng Mã ST cụ thể là CHỈ siêu thị đó.',
      '1 Mã hàng ở cùng 1 "Mã ST" nên khai 1 dòng. Khai nhiều dòng khác số liệu thì lúc nhập hệ thống sẽ hỏi: đồng ý loại trừ (giữ dòng đầu) hay nhập hết (báo cáo cộng chỉ tiêu của các dòng). Dòng giống hệt 100% tự bỏ bớt.'
    ]
  );
}

async function buildPushSaleSkuExport(rows) {
  return buildWorkbook(
    'Ma hang',
    TEMPLATE_EXPORT_HEADERS,
    rows.map(r => [r.maDiem, r.tenSieuThi || '', r.maHang, r.skuName, r.soLuongKeHoach, r.doanhThuKeHoach, r.loiNhuanKeHoach, r.tongDauTu, r.dauTuNcc])
  );
}

module.exports = {
  parsePushSaleSkuFile, savePushSaleSkus, findDuplicateSkus, matchPushSaleRows, leftoverSkus,
  buildPushSaleSkuTemplate, buildPushSaleSkuExport,
  normalizeMaDiem, validateNoMixedMaDiem, ALL_STORES_SENTINEL
};
