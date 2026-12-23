// lib/b2bTrongLeSkusImport.js — Đọc file Excel "Danh sách B2B trong lẻ" và
// ghi (UPSERT, cộng dồn theo MaHang — KHÁC coreItemListImport.js replace
// hẳn, vì danh sách này "bổ sung thêm dần" theo yêu cầu người dùng, không
// phải danh sách cố định định nghĩa lại từ đầu mỗi lần) vào
// etl.B2BTrongLeSkus (xem chú thích đầy đủ tại CREATE TABLE trong
// etl-db/schema.sql). Dùng cho rp-server/lib/doanhThuMtdKeHoachRunner.js.
//
// Định dạng file (.xlsx): 1 sheet, dòng 1 header — MaHang (BẮT BUỘC),
// TenHang (TUỲ CHỌN), MaDiemApDung (TUỲ CHỌN, mặc định "All" nếu để trống —
// ghi "All" hoặc danh sách mã Điểm cách nhau dấu phẩy), MaDiemLoaiTru
// (TUỲ CHỌN — CHỈ có ý nghĩa khi MaDiemApDung="All", xem chú thích đầy đủ ở
// CREATE TABLE etl.B2BTrongLeSkus), GiaTriDieuKien (TUỲ CHỌN, bản mới —
// NGƯỠNG GIÁ TRỊ/1 ĐƠN HÀNG để coi mã này là "B2B trong lẻ", mặc định
// 5.000.000đ nếu để trống — theo yêu cầu người dùng: đổi ngưỡng sau này
// (vd 6.000.000đ) CHỈ cần sửa số ở cột này rồi nhập lại file, KHÔNG cần
// sửa VIEW/code). Chấp nhận alias tiếng Việt khớp đúng tên cột file mẫu
// người dùng thật đã gửi ("Mã sản phẩm"/"Tên hàng ").
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { missingColumns } = require('./importPlan');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

// SAN_KY_THUAT — PHẢI khớp ngưỡng cố định trong VIEW nguồn
// `dbo.V_HCRC_DONHANG_SKU_CAOGIATRI` (xem "deploy/VIEW DSMART16 (trung
// tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao...sql") — VIEW chỉ đồng bộ
// những đơn hàng có AMOUNT VƯỢT sàn này, nên GiaTriDieuKien của BẤT KỲ mã
// hàng nào KHÔNG được đặt thấp hơn — thấp hơn sẽ có đơn hàng bị VIEW loại
// từ sớm, không bao giờ tới được bước so ngưỡng ở rp-server (sai số liệu
// NGẦM, không báo lỗi gì). Muốn hạ ngưỡng kinh doanh xuống dưới mức này
// (hiếm) phải hạ CẢ sàn này trong VIEW rồi chạy lại Script A+B.
const SAN_KY_THUAT = 1000000;
const NGUONG_GIA_TRI_MAC_DINH = 5000000;

const HEADER_ALIASES = {
  maHang: ['MaHang', 'Mã hàng', 'Mã sản phẩm'],
  tenHang: ['TenHang', 'Tên hàng', 'Tên hàng ', 'Tên hàng hoá'],
  maDiemApDung: ['MaDiemApDung', 'Mã Điểm áp dụng', 'Áp dụng', 'Siêu thị áp dụng'],
  maDiemLoaiTru: ['MaDiemLoaiTru', 'Mã Điểm loại trừ', 'Loại trừ', 'Siêu thị không áp dụng'],
  giaTriDieuKien: ['GiaTriDieuKien', 'Giá trị điều kiện', 'Ngưỡng', 'Ngưỡng giá trị', 'Giá trị áp dụng']
};
function resolveHeaderIndex(headers, aliases) {
  for (const name of aliases) {
    const idx = headers.indexOf(name);
    if (idx !== -1) return idx;
  }
  return -1;
}

// resolveCellValue — ĐÚNG mẫu etl/lib/promoCampaignImport.js/pushSaleImport.js
// (bản 11.38 — LỖI THẬT "[object Object]" khi cột dùng công thức/rich
// text — SỬA LỖI do review phát hiện: bản đầu file này chỉ unwrap đúng ô
// hyperlink `.text`, bỏ sót ô công thức `.result`/rich text `.richText`,
// quay lại ĐÚNG lỗi đã sửa ở các file kia).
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

// parseGiaTriDieuKien — chấp nhận số viết có dấu phân cách nghìn kiểu VN
// ("5.000.000"/"5,000,000") lẫn số thô ("5000000"). KHÔNG đơn giản bỏ MỌI
// ký tự không phải chữ số rồi parseInt — SỬA LỖI do review phát hiện: làm
// vậy sẽ đọc SAI nếu có người gõ kèm phần thập phân (vd "5.000.000,50"
// hay "5,000,000.50" — VND không có đơn vị nhỏ hơn đồng nhưng người nhập
// VẪN CÓ THỂ gõ nhầm) — dấu phân cách CUỐI CÙNG kèm ĐÚNG 1-2 chữ số sau
// nó (KHÁC nhóm hàng nghìn, LUÔN đúng 3 chữ số) được coi là phần thập
// phân và CẮT BỎ (không cộng vào số nguyên) TRƯỚC khi bỏ dấu phân cách
// hàng nghìn còn lại — tránh ra số to gấp ~100 lần do nối nhầm phần thập
// phân vào cuối số nguyên.
function parseGiaTriDieuKien(text) {
  if (text === null || text === undefined) return null;
  const trimmed = String(text).trim();
  if (!trimmed) return null;
  const decimalMatch = trimmed.match(/[.,](\d{1,2})$/);
  const integerPart = decimalMatch ? trimmed.slice(0, trimmed.length - decimalMatch[0].length) : trimmed;
  const digitsOnly = integerPart.replace(/[^0-9]/g, '');
  if (!digitsOnly) return NaN; // có nhập nhưng không chứa số nào -> NaN để phân biệt "để trống"
  return parseInt(digitsOnly, 10);
}

const isAllStores = (row) => row.maDiemApDung.toUpperCase() === 'ALL';
const storeList = (text) => [...new Set(String(text || '').split(',').map(x => x.trim()).filter(Boolean))];

// Các dòng cùng mã hàng (quy tắc C4): khác siêu thị thì gộp siêu thị lại, không mất dòng nào. Khác "Giá trị điều
// kiện" thì hỏi người nhập (duplicateChecker), đồng ý thì bỏ các dòng khác giá trị của dòng đầu.
function mergeSameSku(list, duplicates, rowErrors, priceConflicts, mergedNotes) {
  const [first] = list;
  if (list.length === 1) return first;
  const withValue = list.filter(r => r.giaTriDieuKien !== null);
  const others = withValue.filter(r => r.giaTriDieuKien !== withValue[0].giaTriDieuKien);
  if (others.length) {
    const text = (r) => `dòng ${r.rowNumber} là ${r.giaTriDieuKien.toLocaleString('vi-VN')}`;
    for (const other of others) duplicates.report(`Mã hàng "${first.maHang}" có 2 "Giá trị điều kiện" khác nhau: ${text(withValue[0])}, ${text(other)}. Mỗi mã hàng chỉ có 1 giá trị điều kiện cho mọi siêu thị`, rowErrors);
    return mergeSameSku(list.filter(r => r.giaTriDieuKien === null || r.giaTriDieuKien === withValue[0].giaTriDieuKien), duplicates, rowErrors, priceConflicts, mergedNotes);
  }
  const all = list.filter(isAllStores);
  const named = storeList(list.filter(r => !isAllStores(r)).map(r => r.maDiemApDung).join(','));
  const merged = { ...first, tenHang: list.map(r => r.tenHang).find(Boolean) || null, giaTriDieuKien: withValue.length ? withValue[0].giaTriDieuKien : null };
  if (all.length) {
    // "All trừ X" gộp với dòng khác: siêu thị X chỉ còn bị trừ nếu không dòng nào áp dụng nó.
    const excluded = storeList(all[0].maDiemLoaiTru)
      .filter(code => all.every(r => storeList(r.maDiemLoaiTru).includes(code)) && !named.includes(code));
    merged.maDiemApDung = 'All';
    merged.maDiemLoaiTru = excluded.join(', ') || null;
  } else {
    merged.maDiemApDung = named.join(', ');
    merged.maDiemLoaiTru = null;
  }
  // Cột trong CSDL chứa tối đa 500 ký tự (khoảng 100 mã Điểm).
  if (Math.max(merged.maDiemApDung.length, (merged.maDiemLoaiTru || '').length) > 500) {
    priceConflicts.push(`Mã hàng "${first.maHang}": danh sách siêu thị của ${list.length} dòng gộp lại quá dài. Dùng 1 dòng "All" kèm "Mã Điểm loại trừ" thay cho việc liệt kê`);
    return first;
  }
  const otherName = list.map(r => r.tenHang).find(t => t && t !== merged.tenHang);
  mergedNotes.push(`Mã hàng "${first.maHang}": đã gộp ${list.length} dòng (${list.map(r => r.rowNumber).join(', ')}), áp dụng ${merged.maDiemApDung}${merged.maDiemLoaiTru ? ` trừ ${merged.maDiemLoaiTru}` : ''}${otherName ? `. Tên hàng ghi khác nhau, lấy "${merged.tenHang}", không lấy "${otherName}"` : ''}`);
  return merged;
}

// { rows, rowErrors, priceConflicts, mergedNotes, missing }
async function parseB2BTrongLeSkusFile(buffer, duplicates) {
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

  // Cùng mã hàng có nhiều dòng: gộp danh sách siêu thị về 1 dòng (CSDL giữ 1 dòng/mã hàng), xem mergeSameSku().
  const rowsByMaHang = new Map();
  const rowErrors = [];
  const lastRow = Math.min(sheet.rowCount, MAX_IMPORT_ROWS + 1);
  for (let r = 2; r <= lastRow; r++) {
    const maHang = cellText(sheet, r, col.maHang);
    if (!maHang) continue; // dòng trống/hết dữ liệu — bỏ qua, không báo lỗi
    const maDiemApDung = cellText(sheet, r, col.maDiemApDung) || 'All';
    const giaTriDieuKienRaw = cellText(sheet, r, col.giaTriDieuKien);
    const parsedGiaTri = parseGiaTriDieuKien(giaTriDieuKienRaw);
    // để trống (parsedGiaTri === null) -> GIỮ null ở đây (KHÔNG gán mặc
    // định 5.000.000đ ngay lúc parse — SỬA LỖI do review phát hiện: gán
    // mặc định SỚM thế này sẽ làm MẤT dấu hiệu "để trống", khiến
    // upsertB2BTrongLeSkus() HIỂU NHẦM thành "người dùng MUỐN đặt lại
    // 5.000.000đ", ÂM THẦM ghi đè GHI TRỊ ĐIỀU KIỆN đã khai RIÊNG trước đó
    // nếu mã hàng này được nhập lại trong 1 file KHÁC chỉ để sửa cột khác
    // — vd sửa "Mã Điểm áp dụng" mà bỏ trống cột này, tưởng giữ nguyên
    // nhưng bị reset về mặc định, đổi NGẦM số liệu báo cáo mà không ai
    // biết). Mặc định CHỈ áp dụng ở MERGE_SQL, và CHỈ cho dòng MỚI (INSERT)
    // — dòng ĐÃ CÓ (UPDATE) để trống nghĩa là GIỮ NGUYÊN giá trị cũ.
    // Có nhập nhưng KHÔNG đọc được số, hoặc THẤP HƠN sàn kỹ thuật của VIEW
    // nguồn -> BỎ QUA dòng này (KHÔNG âm thầm dùng mặc định/giá trị cũ —
    // người dùng cần biết để sửa lại, vì nhập sai ở đây sẽ làm SAI số
    // liệu báo cáo mà không có dấu hiệu gì khác).
    if (parsedGiaTri !== null && (Number.isNaN(parsedGiaTri) || parsedGiaTri < SAN_KY_THUAT)) {
      rowErrors.push(`Dòng ${r} (Mã hàng "${maHang}"): Giá trị điều kiện "${giaTriDieuKienRaw}" không hợp lệ — phải là số và PHẢI ≥ ${SAN_KY_THUAT.toLocaleString('vi-VN')}đ (sàn kỹ thuật của VIEW nguồn) — dòng này bị BỎ QUA, không nhập.`);
      continue;
    }
    const key = maHang.toUpperCase();
    if (!rowsByMaHang.has(key)) rowsByMaHang.set(key, []);
    rowsByMaHang.get(key).push({
      rowNumber: r,
      maHang,
      tenHang: cellText(sheet, r, col.tenHang),
      maDiemApDung,
      maDiemLoaiTru: cellText(sheet, r, col.maDiemLoaiTru),
      giaTriDieuKien: parsedGiaTri // null = để trống, xử lý ở MERGE_SQL (giữ cũ nếu UPDATE, mặc định nếu INSERT)
    });
  }
  const priceConflicts = [];
  const mergedNotes = [];
  const rows = [...rowsByMaHang.values()].map(list => mergeSameSku(list, duplicates, rowErrors, priceConflicts, mergedNotes));
  if (sheet.rowCount > MAX_IMPORT_ROWS + 1) {
    rowErrors.push(`File có hơn ${MAX_IMPORT_ROWS} dòng — chỉ đọc ${MAX_IMPORT_ROWS} dòng đầu, các dòng sau bị bỏ qua.`);
  }
  const missing = missingColumns(
    { tenHang: 'Tên hàng', maDiemApDung: 'Mã Điểm áp dụng', maDiemLoaiTru: 'Mã Điểm loại trừ', giaTriDieuKien: 'Giá trị điều kiện' },
    (field) => col[field] !== -1
  );
  return { rows, rowErrors, priceConflicts, mergedNotes, missing };
}

// Staging + MERGE theo MaHang — ĐÚNG tinh thần etl/lib/salesTargetsImport.js
// (upsert cộng dồn theo khoá, KHÔNG xoá dòng cũ không có trong file —
// "bổ sung thêm" đúng theo yêu cầu người dùng).
function sqlNStr(value) { return `N'${String(value).replace(/'/g, "''")}'`; }
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}

// GiaTriDieuKien — COALESCE(src..., ...) ở CẢ 2 nhánh (KHÁC các cột khác,
// LUÔN ghi ĐÈ từ src) — để trống ở file upload, với 1 mã hàng ĐÃ CÓ, PHẢI
// GIỮ NGUYÊN giá trị cũ (KHÔNG reset về mặc định — xem chú thích đầy đủ ở
// parseB2BTrongLeSkusFile()); mã hàng MỚI (chưa có target.GiaTriDieuKien
// để giữ) mới dùng mặc định 5.000.000đ.
const MERGE_SQL = `
MERGE etl.B2BTrongLeSkus AS target
USING #StagingB2BTrongLeSkus AS src
  ON target.MaHang = src.MaHang
WHEN MATCHED THEN
  UPDATE SET TenHang = src.TenHang, MaDiemApDung = src.MaDiemApDung, MaDiemLoaiTru = src.MaDiemLoaiTru,
             GiaTriDieuKien = COALESCE(src.GiaTriDieuKien, target.GiaTriDieuKien),
             ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (MaHang, TenHang, MaDiemApDung, MaDiemLoaiTru, GiaTriDieuKien, ImportedAt, ImportedBy)
  VALUES (src.MaHang, src.TenHang, src.MaDiemApDung, src.MaDiemLoaiTru, COALESCE(src.GiaTriDieuKien, ${NGUONG_GIA_TRI_MAC_DINH}), SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

// INSERT_BATCH_SIZE — ĐÚNG mẫu etl/lib/coreItemListImport.js
// (CORE_ITEM_INSERT_BATCH_SIZE=500) — SQL Server CHẶN CỨNG tối đa 1000
// row-constructor/1 câu lệnh INSERT ... VALUES (...), (...); file này cho
// phép tới MAX_IMPORT_ROWS=5000 dòng/lượt nên PHẢI chia lô, KHÔNG gửi 1
// câu INSERT duy nhất cho mọi dòng (sẽ lỗi "exceeds the maximum allowed
// number of 1000" nếu file có hơn 1000 mã hàng hợp lệ).
const INSERT_BATCH_SIZE = 500;

async function upsertB2BTrongLeSkus(pool, rows, importedBy) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    if (!chunk.length) continue;
    const values = chunk.map(r => `(${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.tenHang)}, ${sqlNStr(r.maDiemApDung)}, ${sqlNStrOrNull(r.maDiemLoaiTru)}, ${r.giaTriDieuKien === null ? 'NULL' : Number(r.giaTriDieuKien)}, ${sqlNStrOrNull(importedBy)})`).join(',\n');
    const batchSql = `
IF OBJECT_ID('tempdb..#StagingB2BTrongLeSkus') IS NOT NULL DROP TABLE #StagingB2BTrongLeSkus;
CREATE TABLE #StagingB2BTrongLeSkus (
  MaHang        NVARCHAR(50)  NOT NULL,
  TenHang       NVARCHAR(300) NULL,
  MaDiemApDung  NVARCHAR(500) NOT NULL,
  MaDiemLoaiTru NVARCHAR(500) NULL,
  GiaTriDieuKien DECIMAL(18,0) NULL,
  ImportedBy    NVARCHAR(50)  NULL
);
INSERT INTO #StagingB2BTrongLeSkus (MaHang, TenHang, MaDiemApDung, MaDiemLoaiTru, GiaTriDieuKien, ImportedBy) VALUES
${values};
${MERGE_SQL}`;
    const result = await pool.request().query(batchSql);
    const actions = result.recordset.map(r => r.Action);
    inserted += actions.filter(a => a === 'INSERT').length;
    updated += actions.filter(a => a === 'UPDATE').length;
  }
  return { inserted, updated };
}

const EXPORT_HEADERS = ['Mã hàng', 'Tên hàng', 'Mã Điểm áp dụng', 'Mã Điểm loại trừ', 'Giá trị điều kiện'];

function buildSheet(workbook, rows) {
  const sheet = workbook.addWorksheet('B2B trong lẻ');
  sheet.addRow(EXPORT_HEADERS);
  for (const r of rows) {
    sheet.addRow([r.maHang, r.tenHang || '', r.maDiemApDung, r.maDiemLoaiTru || '', r.giaTriDieuKien ?? NGUONG_GIA_TRI_MAC_DINH]);
  }
  sheet.columns.forEach(c => { c.width = 24; });
  return sheet;
}

async function buildB2BTrongLeSkusTemplate() {
  const workbook = new ExcelJS.Workbook();
  buildSheet(workbook, [
    { maHang: '2002216367', tenHang: 'C - Bia 333 lon 330ml', maDiemApDung: 'All', maDiemLoaiTru: '', giaTriDieuKien: 5000000 },
    // Dòng mẫu 2 CỐ Ý ghi 6.000.000 (khác dòng 1) — minh hoạ ngưỡng có thể
    // khai RIÊNG từng mã hàng, KHÔNG bắt buộc cùng 1 số cho mọi mã.
    { maHang: '2005200394', tenHang: 'DOUBLE RICH -Keo bọt Mousse soft hold 150ml', maDiemApDung: 'All', maDiemLoaiTru: '203,001', giaTriDieuKien: 6000000 }
  ]);
  return workbook.xlsx.writeBuffer();
}

async function buildB2BTrongLeSkusExport(rows) {
  const workbook = new ExcelJS.Workbook();
  buildSheet(workbook, rows);
  return workbook.xlsx.writeBuffer();
}

module.exports = { parseB2BTrongLeSkusFile, upsertB2BTrongLeSkus, buildB2BTrongLeSkusTemplate, buildB2BTrongLeSkusExport };
