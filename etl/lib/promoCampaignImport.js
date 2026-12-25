// lib/promoCampaignImport.js — Đọc 1 file Excel GỘP "dữ liệu gốc" của 1
// chiến dịch khuyến mãi ("BRG Weekly Post") và ghi vào
// dwh.PromoCampaignSkus/dwh.PromoCampaignStoreWeights (xem chú thích đầy đủ
// tại CREATE TABLE trong dwh/schema.sql + "bc-brg-weekly-post.md").
//
// 1 FILE, 2 SHEET (bản 14.25, theo yêu cầu người dùng 18/12/2026 — "nhập
// file của weekly post phải nhập 2 file bạn cho gộp vào nhập 1 file được
// không?") — TRƯỚC ĐÂY là 2 FILE RIÊNG (2 nút nhập khác nhau); giờ CHỈ còn
// 1 nút "Nhập file" đọc ĐÚNG 2 sheet có tên CỐ ĐỊNH trong CÙNG 1 file:
//   1. Sheet "Ma hang" — 1 dòng/SKU, chỉ tiêu CẢ CHUỖI.
//   2. Sheet "Trong so sieu thi" — 1 dòng/mã Điểm, 1 số trọng số dùng để
//      CHIA chỉ tiêu cả chuỗi của mỗi SKU về từng siêu thị theo tỉ lệ
//      StoreWeight(X) / TỔNG StoreWeight mọi siêu thị trong chiến dịch.
// KHÔNG GỘP THÀNH 1 BẢNG PHẲNG (SKU × Siêu thị) — 2 khái niệm vẫn lưu 2
// bảng CSDL riêng (dwh.PromoCampaignSkus/dwh.PromoCampaignStoreWeights,
// không đổi schema) — chỉ gộp ĐÚNG bước ĐÓNG GÓI FILE (nhập/xuất/tải mẫu),
// giữ nguyên khả năng "Tính tự động" trọng số RIÊNG (không cần sửa file).
const ExcelJS = require('exceljs');
const { numberRow, readNumber } = require('./numberCell');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { makeKey, sameValue, deleteByIds } = require('./importPlan');
const { dropIdentical, sameProduct, withoutDuplicates } = require('./forecastPostRows');
const { findFileDuplicates, isSimple, shareStores, matchSkuEntries, sharedStoreWarnings, describeEntry } = require('./promoSkuRows');
const { lockCampaign, assertUnchanged } = require('./campaignLock');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const APPLY_SCOPE_HOP_LE = ['All', 'Mart', 'MiniMart'];

// Tên 2 sheet CỐ ĐỊNH — dùng CHUNG cho cả đọc (tra theo tên, KHÔNG theo vị
// trí sheet[0]/sheet[1] — admin có thể lỡ đảo thứ tự 2 sheet khi tự ghép
// file) lẫn ghi (template/export) — ĐÚNG 2 tên đã quen dùng từ bản 2 file
// riêng trước đây, giữ nguyên để người đã quen khuôn cột cũ không bỡ ngỡ.
const SKU_SHEET_NAME = 'Ma hang';
const STORE_WEIGHT_SHEET_NAME = 'Trong so sieu thi';

function sqlNStr(value) { return `N'${String(value).replace(/'/g, "''")}'`; }
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}
// Số — KHÔNG được quote (SQL hiểu nhầm là chuỗi), nhưng PHẢI qua Number()
// validate hữu hạn trước khi ghép thẳng vào câu SQL (chặn injection qua
// giá trị không phải số, vd công thức/chuỗi lạ trong ô Excel).
function sqlNumOrNull(value) {
  if (value === null || value === undefined || value === '') return 'NULL';
  const n = Number(value);
  if (!Number.isFinite(n)) return 'NULL';
  return String(n);
}

// resolveCellValue (bản 11.38, SỬA LỖI THẬT — "Mã hiển thị" hiện
// "[object Object]" trên etl-admin, báo cáo người dùng; đồng thời làm BÁO
// CÁO "Tồn kho khuyến mãi" của Weekly Post LUÔN RA 0, vì "SkuCode" lưu
// SAI thành chuỗi "[object Object]" không khớp được mã hàng thật nào khi
// JOIN sang tồn kho) — ExcelJS trả `cell.value` là 1 OBJECT (không phải
// chuỗi/số thường) cho CÔNG THỨC (`{formula, result}`, vd cột "Mã sản
// phẩm" dùng =RIGHT(A2,6) — ĐÚNG file người dùng đã upload) và cho Ô RICH
// TEXT nhiều định dạng trong 1 ô (`{richText: [{text,...}, ...]}`) — gọi
// thẳng `String(cellValue)` trên các object này ra "[object Object]" (JS
// mặc định), KHÔNG BAO GIỜ ra đúng giá trị hiển thị. Giải nén đúng giá trị
// THẬT trước khi dùng — áp dụng NGAY tại hàm `cell()` (1 chỗ DUY NHẤT mỗi
// hàm parse) để MỌI cột dùng `str()`/số thô phía sau đều tự động được bảo
// vệ, không cần sửa riêng từng cột.
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if (Object.prototype.hasOwnProperty.call(v, 'result')) return v.result; // công thức: {formula, result}
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join(''); // rich text nhiều định dạng
    if (Object.prototype.hasOwnProperty.call(v, 'text')) return v.text; // hyperlink: {text, hyperlink}
  }
  return v;
}

function normalizeApplyScope(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { value: 'All', error: null };
  const matched = APPLY_SCOPE_HOP_LE.find(v => v.toLowerCase() === trimmed.toLowerCase());
  if (!matched) {
    return { value: null, error: `"Áp dụng" = "${trimmed}" không hợp lệ — chỉ nhận "All", "Mart" hoặc "MiniMart"` };
  }
  return { value: matched, error: null };
}

// loadWorkbookChecked/getNamedSheet (bản 14.25, THAY readSheet() cũ — đọc
// workbook[0] THEO VỊ TRÍ) — tra sheet THEO TÊN, vì 1 file giờ có 2 sheet
// dữ liệu (không còn chỉ 1 sheet[0] duy nhất).
async function loadWorkbookChecked(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
}

function getNamedSheet(workbook, name) {
  const sheet = workbook.getWorksheet(name);
  if (!sheet) {
    throw new Error(`File thiếu sheet "${name}" — đặt tên sheet ĐÚNG như file mẫu (xem "Tải file mẫu"), KHÔNG đổi tên sheet.`);
  }
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`Sheet "${name}" có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }
  return sheet;
}

// readHeaders — `fields` = [{key, label}], tìm cột theo ĐÚNG `label` (chữ
// hiển thị trên file Excel, tiếng Việt thân thiện — bản 11.28, theo yêu
// cầu người dùng: "tôi muốn file mẫu với các trường thông tin giống như
// trong file excel [mẫu MKT gốc]... để người dùng có thể xử lý được
// ngay"), trả về `col[key]` (tên trường NỘI BỘ, giữ NGUYÊN không đổi —
// toàn bộ code parse/MERGE phía dưới vẫn dùng đúng `col.MaHang`/
// `col.GiaBanLe`/... như cũ, chỉ ĐỔI CÁCH TÌM CỘT, không đổi field nào).
function readHeaders(sheet, fields) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const col = {};
  for (const f of fields) col[f.key] = headers.indexOf(f.label);
  return { headers, col };
}

// SKU_FIELDS — `label` lấy ĐÚNG tên cột đã dùng trong sheet "By items" của
// file báo cáo MKT thật ("BRG_Weekly_Post_T6K1_BC1.xlsx") cho các cột
// NGƯỜI DÙNG ĐÃ QUEN MẮT — CHỈ gồm cột ĐẦU VÀO (giá/scope/chỉ tiêu CẢ
// CHUỖI), KHÔNG gồm 12 cột ĐẦU RA của sheet đó (Số lượng/Doanh thu thực
// tế/dự kiến, % Thực hiện, Tồn kho, Giá trị tồn — báo cáo TỰ TÍNH từ dữ
// liệu đã đồng bộ, không phải thứ tải lên) — xem sheet "Hướng dẫn" trong
// chính file mẫu (buildPromoCampaignCombinedTemplate()) để người nhập
// không nhầm dán nguyên cả 23 cột từ file báo cáo gốc vào đây.
//
// BẢN 21/12/2026 (theo yêu cầu người dùng) — BỎ 2 cột khỏi danh sách
// nhập tay, cả 2 đều TỰ TÍNH trong parseSkuEntries()/buildSkuRows() bên dưới:
//   - "Mã sản phẩm" (SkuCode, 6 số) — LUÔN = RIGHT("Mã 10 số", 6), đúng
//     quy tắc đã áp dụng ở MỌI nơi khác trong hệ thống (xem
//     lib/brgWeeklyPostCore.js — SkuCode là khoá JOIN tồn kho/NCC, không
//     chỉ hiển thị) — nhập tay dễ gõ sai 6 số cuối, tra sai tồn kho/NCC
//     mà KHÔNG báo lỗi gì. File CŨ còn cột này vẫn nhập được bình thường
//     (cột bị BỎ QUA, không đọc, không báo lỗi thiếu).
//   - "Doanh thu kế hoạch (cả chuỗi)" (DoanhThuKeHoachTotal) — TỰ TÍNH =
//     Số lượng kế hoạch × Giá khuyến mại ÷ (1 + Thuế), ĐÚNG công thức
//     "Giá trị tồn" đã dùng (xem resolveStoreValuationPrice() ở
//     lib/brgWeeklyPostCore.js) — dòng "MiniMart" ưu tiên Giá khuyến mại
//     Mini, dòng "Mart"/"All" ưu tiên Giá khuyến mại MART. File CŨ còn
//     cột này cũng bị BỎ QUA tương tự (không còn tác dụng nhập tay).
const SKU_FIELDS = [
  { key: 'MaHang', label: 'Mã 10 số' },
  { key: 'SkuName', label: 'Tên sản phẩm' },
  { key: 'DeptName', label: 'Ngành hàng' },
  { key: 'GiaBanLe', label: 'Giá bán lẻ' },
  { key: 'GiaKmMart', label: 'Giá khuyến mại MART' },
  { key: 'GiaKmMini', label: 'Giá khuyến mại Mini' },
  { key: 'PromoNote', label: 'Note' },
  { key: 'PercentKm', label: 'Total KM' },
  { key: 'TaxRate', label: 'Thuế' },
  { key: 'ApplyScope', label: 'Áp dụng' },
  { key: 'SoLuongKeHoachTotal', label: 'Số lượng kế hoạch (cả chuỗi)' }
];

// computePlannedRevenue(qty, applyScope, giaBanLe, giaKmMart, giaKmMini,
// taxRate) -> Doanh thu kế hoạch TỰ TÍNH cho ĐÚNG 1 dòng (trước khi gộp
// Mart+MiniMart) = Số lượng kế hoạch × Giá khuyến mại ÷ (1+Thuế) — mirror
// ĐÚNG công thức/thứ tự ưu tiên giá của resolveStoreValuationPrice() ở
// lib/brgWeeklyPostCore.js (dòng "MiniMart" ưu tiên Giá KM Mini → Giá KM
// MART → Giá bán lẻ; dòng "Mart"/"All" ưu tiên Giá KM MART → Giá bán lẻ).
// emptyToNull(v) (bản 21/12/2026, theo /code-review) — 1 ô Excel có thể
// đọc về chuỗi RỖNG `''` (vd công thức `=""`, KHÁC hẳn ô thật sự TRỐNG
// đọc về `null` qua resolveCellValue()) — nếu KHÔNG chuẩn hoá, chuỗi RỖNG
// làm `??` DỪNG LẠI ngay (vì `''` KHÔNG phải null/undefined), bỏ qua giá
// FALLBACK đáng lẽ phải dùng (vd GiaKmMart trống do công thức rỗng — giá
// KHÔNG rơi về GiaBanLe mà đứng yên ở `''`, rồi `'' || 0` -> 0, SAI lặng
// lẽ thay vì dùng GiaBanLe) — khác các chỗ khác trong hệ thống đã chuẩn
// hoá điều này qua `sqlNumOrNull()` TRƯỚC khi giá trị tới được CSDL —
// `computePlannedRevenue()` tính TOÁN TRỰC TIẾP trên giá trị ô thô, chưa
// qua bước chuẩn hoá đó.
function emptyToNull(v) {
  return v === '' ? null : v;
}

function computePlannedRevenue(qty, applyScope, giaBanLe, giaKmMart, giaKmMini, taxRate) {
  giaBanLe = emptyToNull(giaBanLe);
  giaKmMart = emptyToNull(giaKmMart);
  giaKmMini = emptyToNull(giaKmMini);
  const price = (applyScope === 'MiniMart' ? (giaKmMini ?? giaKmMart ?? giaBanLe) : (giaKmMart ?? giaBanLe)) || 0;
  return (qty || 0) * price / (1 + (taxRate || 0));
}

// parseSkuEntries(sheet) -> { entriesByMaHang, missing, rowErrors, rowWarnings }, rồi
// buildSkuRows() gộp thành dòng CSDL — TÁCH RIÊNG
// khỏi việc đọc file/tra sheet (bản 14.25) để dùng lại được từ CẢ parser
// combined bên dưới LẪN (nếu sau này cần) đọc đơn lẻ, không còn gắn liền
// với readSheet(buffer) cũ.
//
// `rowWarnings` (bản 14.32, TÁCH RIÊNG khỏi `rowErrors`) — cảnh báo
// KHÔNG chặn dòng (dòng VẪN được nhập/gộp bình thường), khác hẳn
// `rowErrors` (dòng bị LOẠI TRỪ, không nhập) — trước bản này cả 2 loại
// dồn chung 1 mảng, khiến UI etl-admin hiện NHẦM cảnh báo không chặn
// dưới tiêu đề "X dòng BỊ BỎ QUA" (xem PromoCampaignsPage.jsx).
//
// 1 mã có nhiều dòng (quy tắc C4, bản 14.80): giống hệt 100% thì bỏ bớt; đúng 1 dòng Mart + 1 dòng MiniMart thì gộp thành 1 dòng CSDL
// có 2 chỉ tiêu riêng (bản 14.32); còn lại (cùng Mart mà 2 giá, "All" kèm "Mart"...) thì mỗi dòng là 1 dòng CSDL, xem promoSkuRows.js.
const SKU_CONTENT_LABELS = Object.fromEntries(SKU_FIELDS.filter(f => f.key !== 'MaHang').map(f => [f.key[0].toLowerCase() + f.key.slice(1), f.label]));

function parseSkuEntries(sheet) {
  const { col } = readHeaders(sheet, SKU_FIELDS);
  if (col.MaHang === -1) throw new Error(`Sheet "${SKU_SHEET_NAME}" thiếu cột bắt buộc "Mã 10 số"`);

  const rowErrors = [];
  const rowWarnings = [];
  const spelling = new Map(); // SQL Server không phân biệt hoa/thường: "ab1" và "AB1" là cùng 1 mã
  const entriesByMaHang = new Map(); // maHang -> mảng { applyScope, ...dữ liệu dòng, rowNumber } theo thứ tự xuất hiện

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');
    const readNum = numberRow();
    const num = (label, colIndex, options) => readNum(label, colIndex === -1 ? null : row.getCell(colIndex).value, options);

    const rawMaHang = str(cell(col.MaHang));
    if (!rawMaHang) return; // dòng trống bỏ qua
    if (!spelling.has(rawMaHang.toUpperCase())) spelling.set(rawMaHang.toUpperCase(), rawMaHang);
    const maHang = spelling.get(rawMaHang.toUpperCase());

    // skuCode (bản 21/12/2026) — TỰ TÍNH = RIGHT(maHang, 6), KHÔNG còn
    // đọc từ file (xem chú thích SKU_FIELDS phía trên).
    const skuCode = maHang.slice(-6);

    const { value: applyScope, error: applyScopeError } = normalizeApplyScope(str(cell(col.ApplyScope)));
    if (applyScopeError) { rowErrors.push(`Sheet "${SKU_SHEET_NAME}" dòng ${rowNumber}: ${applyScopeError}`); return; }

    // CẢNH BÁO (bản 11.35, theo yêu cầu người dùng — audit "BRG Weekly
    // Post" phát hiện rủi ro: công thức Giá trị tồn dùng `taxRate` dưới
    // dạng PHÂN SỐ, vd 0.1 = 10%, xem lib/brgWeeklyPostCore.js) — nhập số
    // NGUYÊN (vd "10" thay vì "0.1"/"10%") làm Giá trị tồn sai lệch ~9 lần,
    // KHÔNG có cách nào phân biệt chắc chắn 100% đây là lỗi hay thuế thật
    // sự ≥100% (không có trong thực tế bán lẻ VN), nên CHỈ CẢNH BÁO (không
    // chặn dòng — vẫn nhập, admin tự xem lại nếu thấy cảnh báo này). Chuyển
    // sang `rowWarnings` ở bản 14.32 (TRƯỚC Ở `rowErrors`, sai lẫn với
    // "bị bỏ qua" dù dòng này KHÔNG bị loại trừ).
    const taxRate = num('Thuế', col.TaxRate, { percent: true });
    if (typeof taxRate === 'number' && taxRate >= 1) {
      rowWarnings.push(`Sheet "${SKU_SHEET_NAME}" dòng ${rowNumber}: Thuế = ${taxRate} — có vẻ nhập SỐ NGUYÊN (vd "10") thay vì PHÂN SỐ ("0.1" = 10%), kiểm tra lại định dạng ô này (dòng VẪN ĐƯỢC NHẬP, chỉ là cảnh báo).`);
    }
    // CẢNH BÁO (bản 21/12/2026, theo /code-review — Thuế <= -1 làm
    // `1 + Thuế` <= 0, "Doanh thu kế hoạch" TỰ TÍNH ở computePlannedRevenue()
    // bên dưới chia cho 0/số âm ra Infinity/NaN, ÂM THẦM hỏng dòng đó mà
    // không báo gì — trước bản này "Doanh thu kế hoạch" do admin gõ tay
    // nên lỗi Thuế kiểu này chỉ ảnh hưởng "Giá trị tồn", chưa ảnh hưởng
    // số TRỰC TIẾP admin kiểm tra lại được).
    if (typeof taxRate === 'number' && taxRate <= -1) {
      rowWarnings.push(`Sheet "${SKU_SHEET_NAME}" dòng ${rowNumber}: Thuế = ${taxRate} — giá trị KHÔNG HỢP LỆ (Thuế ≤ -100% làm công thức "Doanh thu kế hoạch"/"Giá trị tồn" chia cho 0 hoặc số âm), kiểm tra lại ô này (dòng VẪN ĐƯỢC NHẬP, chỉ là cảnh báo — nhưng "Doanh thu kế hoạch" của dòng này sẽ SAI: TRỐNG/0 nếu Thuế đúng bằng -100%, hoặc 1 số ÂM vô nghĩa nếu Thuế nhỏ hơn -100%).`);
    }

    const giaBanLe = num('Giá bán lẻ', col.GiaBanLe);
    const giaKmMart = num('Giá khuyến mại MART', col.GiaKmMart);
    const giaKmMini = num('Giá khuyến mại Mini', col.GiaKmMini);
    const soLuongKeHoachTotal = num('Số lượng kế hoạch (cả chuỗi)', col.SoLuongKeHoachTotal);
    const percentKm = num('Total KM', col.PercentKm, { percent: true });
    if (readNum.errors.length) { rowErrors.push(`Sheet "${SKU_SHEET_NAME}" dòng ${rowNumber} (mã "${maHang}"): ${readNum.errorText()}`); return; }

    if (!entriesByMaHang.has(maHang)) entriesByMaHang.set(maHang, []);
    entriesByMaHang.get(maHang).push({
      rowNumber,
      skuCode,
      skuName: str(cell(col.SkuName)) || null,
      deptName: str(cell(col.DeptName)) || null,
      giaBanLe,
      giaKmMart,
      giaKmMini,
      promoNote: str(cell(col.PromoNote)) || null,
      percentKm,
      taxRate,
      applyScope,
      soLuongKeHoachTotal
    });
  });

  const missing = SKU_FIELDS.filter(f => f.key !== 'MaHang' && col[f.key] === -1)
    .map(f => ({ field: f.key[0].toLowerCase() + f.key.slice(1), label: f.label }));
  return { entriesByMaHang, missing, rowErrors, rowWarnings };
}

// Dòng MiniMart không có Giá KM Mini tính theo Giá KM MART (nếu dòng đó có ghi), rồi tới Giá bán lẻ.
// CSDL chỉ giữ Giá KM MART của dòng Mart, nên suy lại từ doanh thu đang lưu xem dòng MiniMart đã
// dùng giá nào, để không tự đổi doanh thu kế hoạch khi ghép/xuất lại.
function miniGiaKmMart(old) {
  if (emptyToNull(old.giaKmMini) != null || emptyToNull(old.giaKmMart) == null) return null;
  const revenue = computePlannedRevenue(old.soLuongKeHoachMini, 'MiniMart', old.giaBanLe, old.giaKmMart, null, old.taxRate);
  return sameValue(revenue, old.doanhThuKeHoachMini) ? old.giaKmMart : null;
}

// Tách dòng đang có trong CSDL về dạng "mỗi phạm vi 1 dòng" như trong file.
function oldRowToEntries(old) {
  const shared = {
    skuName: old.skuName, deptName: old.deptName, giaBanLe: old.giaBanLe, giaKmMart: old.giaKmMart, giaKmMini: old.giaKmMini,
    promoNote: old.promoNote, percentKm: old.percentKm, taxRate: old.taxRate
  };
  if (!isSplitRow(old)) return [{ ...shared, applyScope: old.applyScope, soLuongKeHoachTotal: old.soLuongKeHoachTotal }];
  return [
    { ...shared, isSplit: true, giaKmMini: null, applyScope: 'Mart', soLuongKeHoachTotal: old.soLuongKeHoachMart },
    { ...shared, isSplit: true, giaKmMart: miniGiaKmMart(old), applyScope: 'MiniMart', soLuongKeHoachTotal: old.soLuongKeHoachMini }
  ];
}

// Ghép các dòng của 1 mã hàng trong file với dòng đang có (bản 14.62):
//  - File thiếu cột nào thì lấy giá trị cũ của cột đó.
//  - Mã đang có chỉ tiêu Mart (hoặc MiniMart) mà file chỉ có dòng của phạm vi kia: giữ nguyên chỉ
//    tiêu đang có, trừ khi chọn "Thay toàn bộ" (khi đó ghi vào droppedScopes để hỏi lại).
// Trả mảng dòng mới, rỗng nếu không xác định được (đã ghi vào rowErrors).
function mergeWithOldEntries(maHang, entries, old, { missing, replaceAll, rowErrors, rowWarnings, droppedScopes }) {
  const lacks = (field) => missing.some(m => m.field === field);
  const oldEntries = oldRowToEntries(old);
  const oldIsSplit = oldEntries.length === 2;
  const lacksQty = lacks('soLuongKeHoachTotal');
  const where = `Sheet "${SKU_SHEET_NAME}" dòng ${entries[0].rowNumber}: Mã "${maHang}"`;

  let result = entries;
  if (oldIsSplit && entries.length === 1 && (lacks('applyScope') || (entries[0].applyScope === 'All' && lacksQty))) {
    if (!lacksQty) {
      rowErrors.push(`${where} đang khai chỉ tiêu riêng cho Mart và MiniMart, nhưng file không có cột "Áp dụng" nên không biết số lượng này của dòng nào — dòng này bị bỏ qua`);
      return [];
    }
    result = oldEntries.map(o => ({
      ...entries[0], applyScope: o.applyScope,
      ...(o.applyScope === 'Mart' ? { giaKmMini: null } : { giaKmMart: o.giaKmMart == null ? null : entries[0].giaKmMart })
    }));
  } else if (!oldIsSplit && entries.length === 2 && lacksQty && old.applyScope === 'All') {
    rowErrors.push(`${where} đang có 1 chỉ tiêu chung cho cả chuỗi, file tách thành Mart và MiniMart nhưng không có cột "Số lượng kế hoạch (cả chuỗi)" nên không chia được — các dòng của mã này bị bỏ qua`);
    return [];
  }

  // Phạm vi (Mart/MiniMart) đang có chỉ tiêu mà file không có dòng.
  const fileScopes = result.map(e => e.applyScope);
  const other = !lacks('applyScope') && !fileScopes.includes('All')
    ? oldEntries.find(o => o.applyScope !== 'All' && !fileScopes.includes(o.applyScope)) : null;

  result = result.map(e => {
    const sameScope = oldEntries.find(o => o.applyScope === e.applyScope);
    const source = sameScope || (result.length === 1 && !oldIsSplit && !other ? oldEntries[0] : { ...oldEntries[0], giaKmMart: old.giaKmMart, giaKmMini: old.giaKmMini, soLuongKeHoachTotal: null });
    const filled = { ...e };
    for (const { field } of missing) if (field !== 'applyScope') filled[field] = source[field];
    if (lacks('applyScope') && !oldIsSplit) filled.applyScope = old.applyScope;
    return filled;
  });

  if (other && replaceAll) droppedScopes.push({ id: `${old.id}:${other.applyScope}`, maHang, applyScope: other.applyScope });
  if (other && !replaceAll) {
    const [e] = result;
    // Các cột dùng chung cho cả 2 phạm vi thì theo dòng vừa nhập.
    result.push({
      ...other, rowNumber: null, skuCode: e.skuCode, skuName: e.skuName, deptName: e.deptName,
      giaBanLe: e.giaBanLe, promoNote: e.promoNote, percentKm: e.percentKm, taxRate: e.taxRate
    });
    rowWarnings.push(`${where}: file chỉ có dòng ${e.applyScope}, chỉ tiêu ${other.applyScope} đang có được giữ nguyên. Muốn bỏ thì chọn "Thay toàn bộ".`);
  }
  return result;
}

// buildSkuRows(sku, existing, replaceAll) -> { rows, droppedScopes, obsolete, oldRows, sharedWarnings, duplicates, excludedOldRows }. rows: dòng CSDL cần ghi, có `id` nếu là
// cập nhật. droppedScopes: chỉ tiêu Mart/MiniMart sẽ mất khi "Thay toàn bộ". obsolete: dòng CSDL đã gộp hoặc bị thay, phải xoá.
// oldRows: dòng đang lưu được giữ mà file không có. `sku` là kết quả của parseSkuEntries(); lỗi/cảnh báo phát sinh được ghi thêm vào
// sku.rowErrors/sku.rowWarnings.
// duplicates: các cặp dòng khai trùng khác nội dung trong file. excludedPairs: các cặp người nhập đã đồng ý loại trừ; dòng
// đang lưu trùng với dòng được giữ của các cặp này cũng bị bỏ (excludedOldRows).
function buildSkuRows(sku, existing, replaceAll, excludedPairs = []) {
  const { entriesByMaHang, missing, rowErrors, rowWarnings } = sku;
  const storedByMaHang = new Map();
  for (const r of existing) {
    const key = makeKey(r.maHang);
    if (!storedByMaHang.has(key)) storedByMaHang.set(key, []);
    storedByMaHang.get(key).push(r);
  }
  const droppedScopes = [];
  const obsolete = [];
  const oldRows = [];
  const sharedWarnings = [];
  const duplicates = { conflicts: [], pairs: [] };
  const keptRowNumbers = new Set(excludedPairs.map(([first]) => first.rowNumber));
  const excludedOldRows = [];
  const rows = [];
  const contentFields = Object.keys(SKU_CONTENT_LABELS);
  const withRevenue = (e) => ({
    ...e,
    doanhThuKeHoachTotal: computePlannedRevenue(e.soLuongKeHoachTotal, e.applyScope, e.giaBanLe, e.giaKmMart, e.giaKmMini, e.taxRate)
  });
  for (const [maHang, readEntries] of entriesByMaHang) {
    const excludedNotes = [];
    const allEntries = excludedPairs.length
      ? withoutDuplicates(readEntries.map(e => ({ ...e, maHang })), excludedPairs, contentFields, excludedNotes) : readEntries;
    rowErrors.push(...excludedNotes.map(n => `Sheet "${SKU_SHEET_NAME}" ${n}`));
    const stored = storedByMaHang.get(makeKey(maHang)) || [];
    const notes = [];
    const fileEntries = dropIdentical(allEntries.map(e => ({ ...e, maHang })), contentFields, notes);
    // Mã tạm đang lưu tên khác là mặt hàng khác, không được ghi đè.
    const isOtherItem = fileEntries.some(e => stored.some(o => !sameProduct(e, o)));
    if (stored.length > 1 || isOtherItem || !isSimple(maHang, fileEntries)) {
      const storedEntries = stored.flatMap(r => oldRowToEntries(r).map(e => ({ ...e, rowId: r.id })));
      const found = matchSkuEntries(maHang, allEntries, storedEntries, missing);
      rowErrors.push(...found.notes.map(n => `Sheet "${SKU_SHEET_NAME}" ${n}`));
      if (found.isGuessed) {
        rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": Mã "${maHang}" có nhiều dòng cùng siêu thị mà file thiếu cột ${missing.map(m => `"${m.label}"`).join(', ')}, không rõ sửa dòng nào. Đã nhập và ghép theo thứ tự dòng, cần xem lại. Để chắc chắn, bấm "Xuất file" lấy file đủ cột rồi sửa trên đó.`);
      }
      for (const e of found.replaced) {
        rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": Mã "${maHang}" đổi "Áp dụng", dòng cũ (${describeEntry(e)}) đã được thay.`);
      }
      const inFile = findFileDuplicates(maHang, found.entries, SKU_CONTENT_LABELS);
      duplicates.conflicts.push(...inFile.conflicts);
      duplicates.pairs.push(...inFile.pairs);
      const keptOfPairs = found.entries.filter(e => keptRowNumbers.has(e.rowNumber));
      if (keptOfPairs.length) {
        const isShared = (o) => keptOfPairs.some(e => shareStores(e, o) && sameProduct({ ...e, maHang }, { ...o, maHang }));
        const excluded = found.kept.filter(isShared);
        excludedOldRows.push(...excluded.map(e => `${maHang} (${describeEntry(e)})`));
        found.replaced.push(...excluded);
        found.kept = found.kept.filter(e => !isShared(e));
      }
      if (found.isQtyMoved) {
        rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": Mã "${maHang}" đổi "Áp dụng" thành nhiều dòng mà file không có cột "Số lượng kế hoạch (cả chuỗi)". Chỉ tiêu cũ được giữ ở dòng đầu, các dòng sau để trống, cần nhập lại số lượng.`);
      }
      const kept = replaceAll ? [] : found.kept;
      oldRows.push(...kept.map(e => `${maHang} (${describeEntry(e)})`));
      sharedWarnings.push(...sharedStoreWarnings(maHang, found.entries, kept, SKU_CONTENT_LABELS));

      // Dòng gộp Mart + MiniMart cũ mà chỉ 1 phần còn dùng thì tách ra, phần được giữ phải ghi lại thành dòng riêng.
      const touched = new Set([...found.entries, ...found.replaced].map(e => e.rowId).filter(Boolean));
      const finalEntries = [...found.entries, ...kept.filter(e => touched.has(e.rowId))].map(withRevenue);
      const packed = !kept.length && finalEntries.length === 2 && isSimple(maHang, finalEntries)
        ? [packMartMini(maHang, finalEntries)] : finalEntries.map(e => packSingle(maHang, { ...e, skuCode: maHang.slice(-6) }));
      if (packed.length < finalEntries.length && !missing.some(m => m.field === 'applyScope')) warnPacked(maHang, finalEntries, rowWarnings);
      const freeIds = [...touched];
      packed.forEach((row, i) => {
        const wanted = finalEntries[i].rowId;
        const at = freeIds.indexOf(wanted);
        row.id = at >= 0 ? freeIds.splice(at, 1)[0] : null;
      });
      obsolete.push(...freeIds.map(id => stored.find(r => r.id === id)));
      if (replaceAll) {
        droppedScopes.push(...[...found.kept.filter(e => touched.has(e.rowId)), ...found.replaced]
          .map(e => ({ id: `${e.rowId}:${e.applyScope}`, maHang, applyScope: e.applyScope })));
      }
      rows.push(...packed);
      continue;
    }

    rowErrors.push(...notes.map(n => `Sheet "${SKU_SHEET_NAME}" ${n}`));
    const [old] = stored;
    const entries = (old ? mergeWithOldEntries(maHang, fileEntries, old, { missing, replaceAll, rowErrors, rowWarnings, droppedScopes }) : fileEntries).map(withRevenue);
    if (!entries.length) continue;
    const lost = old ? oldRowToEntries(old).filter(o => !entries.some(e => e.applyScope === o.applyScope) && entries.some(e => shareStores(e, o))) : [];
    for (const o of lost) {
      rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": Mã "${maHang}" đổi "Áp dụng" từ ${o.applyScope} sang ${entries.map(e => e.applyScope).join(' + ')}, dòng cũ (${describeEntry(o)}) đã được thay.`);
    }
    if (entries.length === 1) {
      rows.push({ ...packSingle(maHang, entries[0]), id: old ? old.id : null });
      continue;
    }

    // Dòng ghép với chỉ tiêu cũ (không phải 2 dòng trong file) đã có cảnh báo riêng hoặc không cần báo.
    if (fileEntries.length === 2) warnPacked(maHang, entries, rowWarnings);
    rows.push({ ...packMartMini(maHang, entries), id: old ? old.id : null });
  }

  return { rows, droppedScopes, obsolete, oldRows, sharedWarnings, duplicates, excludedOldRows };
}

// Báo khi gộp 1 dòng Mart + 1 dòng MiniMart của file thành 1 dòng CSDL, và các cột của dòng MiniMart không giữ được.
function warnPacked(maHang, entries, rowWarnings) {
  const martEntry = entries.find(e => e.applyScope === 'Mart');
  const miniEntry = entries.find(e => e.applyScope === 'MiniMart');
  rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": MaHang "${maHang}" xuất hiện ở dòng ${martEntry.rowNumber} ("Áp dụng"=Mart) và dòng ${miniEntry.rowNumber} ("Áp dụng"=MiniMart) — ĐÃ GỘP thành 1 dòng duy nhất, giữ ĐÚNG giá/chỉ tiêu RIÊNG từng phạm vi (KHÔNG loại trừ dòng nào).`);

  // CẢNH BÁO (bản 14.32, sửa theo /code-review) — "Giá bán lẻ"/"Total
  // KM" (PercentKm)/"Thuế"/"Note" KHÔNG tách riêng Mart/MiniMart (CHỈ
  // "Giá khuyến mại MART"/"Giá khuyến mại Mini" VÀ 2 cặp chỉ tiêu mới
  // tách riêng) — nếu 2 dòng Mart/MiniMart ghi KHÁC NHAU ở các cột
  // dùng-chung này, CHỈ giữ lại giá trị của dòng Mart (đứng trước theo
  // quy ước `entries[0]`/`base`), dòng MiniMart bị ÂM THẦM bỏ qua phần
  // này nếu KHÔNG cảnh báo — nên BẮT BUỘC cảnh báo rõ để admin tự sửa
  // lại cho khớp (vd Thuế áp dụng CHUNG cho giá trị tồn của CẢ Mart lẫn
  // MiniMart, sai Thuế ảnh hưởng SAI số "Giá trị tồn" của CẢ 2 phía).
  const sharedFieldLabels = { giaBanLe: 'Giá bán lẻ', percentKm: 'Total KM', taxRate: 'Thuế', promoNote: 'Note' };
  // So sánh SỐ dùng sai số nhỏ (epsilon), KHÔNG so `!==` tuyệt đối —
  // tránh cảnh báo GIẢ khi 2 ô Excel nhìn GIỐNG NHAU nhưng lệch nhau 1
  // chút do làm tròn dấu phẩy động (vd 1 ô là công thức, 1 ô gõ tay).
  const EPSILON = 1e-9;
  const valuesDiffer = (a, b) => {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) > EPSILON;
    return a !== b;
  };
  const mismatched = Object.keys(sharedFieldLabels).filter(key => valuesDiffer(martEntry[key], miniEntry[key]));
  if (mismatched.length) {
    rowWarnings.push(`Sheet "${SKU_SHEET_NAME}": MaHang "${maHang}" — dòng Mart (dòng ${martEntry.rowNumber}) và dòng MiniMart (dòng ${miniEntry.rowNumber}) ghi KHÁC NHAU ở cột ${mismatched.map(k => `"${sharedFieldLabels[k]}"`).join(', ')} (các cột này KHÔNG tách riêng Mart/MiniMart) — CHỈ giữ giá trị của dòng Mart (${mismatched.map(k => `${sharedFieldLabels[k]}=${martEntry[k]}`).join(', ')}), giá trị ở dòng MiniMart bị BỎ QUA. Sửa lại cho khớp 2 dòng nếu đây KHÔNG phải chủ ý.`);
  }
}

// 1 dòng trong file = 1 dòng CSDL.
function packSingle(maHang, e) {
  return {
    maHang, skuCode: e.skuCode, skuName: e.skuName, deptName: e.deptName,
    giaBanLe: e.giaBanLe, giaKmMart: e.giaKmMart, giaKmMini: e.giaKmMini,
    promoNote: e.promoNote, percentKm: e.percentKm, taxRate: e.taxRate,
    applyScope: e.applyScope,
    soLuongKeHoachMart: null, doanhThuKeHoachMart: null,
    soLuongKeHoachMini: null, doanhThuKeHoachMini: null,
    soLuongKeHoachTotal: e.soLuongKeHoachTotal, doanhThuKeHoachTotal: e.doanhThuKeHoachTotal
  };
}

// 1 dòng Mart + 1 dòng MiniMart = 1 dòng CSDL có 2 chỉ tiêu riêng.
function packMartMini(maHang, entries) {
  const [base] = entries;
  const mart = entries.find(e => e.applyScope === 'Mart');
  const mini = entries.find(e => e.applyScope === 'MiniMart');
  return {
    maHang, skuCode: base.skuCode, skuName: base.skuName, deptName: base.deptName,
    giaBanLe: mart.giaBanLe,
    giaKmMart: mart.giaKmMart, giaKmMini: mini.giaKmMini,
    promoNote: mart.promoNote, percentKm: mart.percentKm, taxRate: mart.taxRate,
    applyScope: 'All',
    soLuongKeHoachMart: mart.soLuongKeHoachTotal, doanhThuKeHoachMart: mart.doanhThuKeHoachTotal,
    soLuongKeHoachMini: mini.soLuongKeHoachTotal, doanhThuKeHoachMini: mini.doanhThuKeHoachTotal,
    soLuongKeHoachTotal: (mart.soLuongKeHoachTotal || 0) + (mini.soLuongKeHoachTotal || 0),
    doanhThuKeHoachTotal: (mart.doanhThuKeHoachTotal || 0) + (mini.doanhThuKeHoachTotal || 0)
  };
}

const STORE_WEIGHT_FIELDS = [
  { key: 'MaDiem', label: 'Mã điểm' },
  { key: 'StoreWeight', label: 'Trọng số' }
];

// parseStoreWeightRows(sheet) -> { rows, rowErrors } — mirror parseSkuEntries()
// ở trên (bản 14.25, tách khỏi readSheet(buffer) cũ).
function parseStoreWeightRows(sheet) {
  const { col } = readHeaders(sheet, STORE_WEIGHT_FIELDS);
  if (col.MaDiem === -1) throw new Error(`Sheet "${STORE_WEIGHT_SHEET_NAME}" thiếu cột bắt buộc "Mã điểm"`);
  if (col.StoreWeight === -1) throw new Error(`Sheet "${STORE_WEIGHT_SHEET_NAME}" thiếu cột bắt buộc "Trọng số"`);

  const rows = [];
  const rowErrors = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maDiem = str(cell(col.MaDiem));
    const weightRaw = cell(col.StoreWeight);
    if (!maDiem && (weightRaw === null || weightRaw === undefined || weightRaw === '')) return; // dòng trống
    if (!maDiem) { rowErrors.push(`Sheet "${STORE_WEIGHT_SHEET_NAME}" dòng ${rowNumber}: thiếu MaDiem`); return; }

    const weight = readNumber(row.getCell(col.StoreWeight).value);
    if (weight.error) { rowErrors.push(`Sheet "${STORE_WEIGHT_SHEET_NAME}" dòng ${rowNumber} (mã điểm "${maDiem}"): "Trọng số" ${weight.error}`); return; }

    rows.push({ rowNumber, maDiem, storeWeight: weight.value || 0 });
  });

  return { rows, rowErrors };
}

// parsePromoCampaignCombinedFile(buffer) -> { sku (xem parseSkuEntries),
// storeWeightRows, storeWeightRowErrors } (bản 14.25) — ĐỌC CẢ 2 SHEET trong CÙNG 1 file,
// tra theo TÊN sheet (KHÔNG theo vị trí — admin ghép file có thể lỡ đảo
// thứ tự 2 sheet). Thiếu BẤT KỲ sheet nào trong 2 sheet bắt buộc -> ném
// lỗi NGAY (KHÔNG xử lý được 1 phần), route trả 400 rõ ràng tên sheet
// còn thiếu.
async function parsePromoCampaignCombinedFile(buffer) {
  const workbook = await loadWorkbookChecked(buffer);
  const skuSheet = getNamedSheet(workbook, SKU_SHEET_NAME);
  const storeWeightSheet = getNamedSheet(workbook, STORE_WEIGHT_SHEET_NAME);
  const sku = parseSkuEntries(skuSheet);
  const storeWeight = parseStoreWeightRows(storeWeightSheet);
  return {
    sku,
    storeWeightRows: storeWeight.rows, storeWeightRowErrors: storeWeight.rowErrors
  };
}

// ---- Staging + MERGE (mirror lib/diemStkMappingImport.js).
const ROWS_PER_TRANSACTION = 2000;
const INSERT_BATCH_SIZE = 500;

function buildSkuInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${sqlNumOrNull(r.id)}, ${campaignId}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.skuCode)}, ${sqlNStrOrNull(r.skuName)}, ${sqlNStrOrNull(r.deptName)}, ${sqlNumOrNull(r.giaBanLe)}, ${sqlNumOrNull(r.giaKmMart)}, ${sqlNumOrNull(r.giaKmMini)}, ${sqlNStrOrNull(r.promoNote)}, ${sqlNumOrNull(r.percentKm)}, ${sqlNumOrNull(r.taxRate)}, ${sqlNStr(r.applyScope)}, ${sqlNumOrNull(r.soLuongKeHoachMart)}, ${sqlNumOrNull(r.doanhThuKeHoachMart)}, ${sqlNumOrNull(r.soLuongKeHoachMini)}, ${sqlNumOrNull(r.doanhThuKeHoachMini)}, ${sqlNumOrNull(r.soLuongKeHoachTotal)}, ${sqlNumOrNull(r.doanhThuKeHoachTotal)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingPromoSkus (OldId, CampaignId, MaHang, SkuCode, SkuName, DeptName, GiaBanLe, GiaKmMart, GiaKmMini, PromoNote, PercentKm, TaxRate, ApplyScope, SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini, SoLuongKeHoachTotal, DoanhThuKeHoachTotal, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_SKU_SQL = `
IF OBJECT_ID('tempdb..#StagingPromoSkus') IS NOT NULL DROP TABLE #StagingPromoSkus;
CREATE TABLE #StagingPromoSkus (
  OldId                BIGINT NULL,
  CampaignId           INT NOT NULL,
  MaHang               NVARCHAR(50) NOT NULL,
  SkuCode              NVARCHAR(50) NULL,
  SkuName              NVARCHAR(300) NULL,
  DeptName             NVARCHAR(100) NULL,
  GiaBanLe             DECIMAL(18,2) NULL,
  GiaKmMart            DECIMAL(18,2) NULL,
  GiaKmMini            DECIMAL(18,2) NULL,
  PromoNote            NVARCHAR(300) NULL,
  PercentKm            DECIMAL(9,6) NULL,
  TaxRate              DECIMAL(9,6) NULL,
  ApplyScope           VARCHAR(20) NOT NULL,
  -- SoLuongKeHoachMart/DoanhThuKeHoachMart/SoLuongKeHoachMini/DoanhThuKeHoachMini
  -- (bản 14.32) — chỉ tiêu RIÊNG Mart/MiniMart khi 1 mã hàng được GỘP từ
  -- 2 dòng "Áp dụng" khác nhau trong file nhập (xem buildSkuRows()); NULL
  -- khi mã hàng KHÔNG bị tách (chỉ 1 dòng trong file).
  SoLuongKeHoachMart   DECIMAL(18,3) NULL,
  DoanhThuKeHoachMart  DECIMAL(18,2) NULL,
  SoLuongKeHoachMini   DECIMAL(18,3) NULL,
  DoanhThuKeHoachMini  DECIMAL(18,2) NULL,
  SoLuongKeHoachTotal  DECIMAL(18,3) NULL,
  DoanhThuKeHoachTotal DECIMAL(18,2) NULL,
  ImportedBy           NVARCHAR(50) NULL
);`;

const MERGE_SKU_SQL = `
MERGE dwh.PromoCampaignSkus AS target
USING #StagingPromoSkus AS src
  ON target.Id = src.OldId AND target.CampaignId = src.CampaignId
WHEN MATCHED THEN
  UPDATE SET
    SkuCode = src.SkuCode, SkuName = src.SkuName, DeptName = src.DeptName,
    GiaBanLe = src.GiaBanLe, GiaKmMart = src.GiaKmMart, GiaKmMini = src.GiaKmMini,
    PromoNote = src.PromoNote, PercentKm = src.PercentKm, TaxRate = src.TaxRate,
    ApplyScope = src.ApplyScope,
    SoLuongKeHoachMart = src.SoLuongKeHoachMart, DoanhThuKeHoachMart = src.DoanhThuKeHoachMart,
    SoLuongKeHoachMini = src.SoLuongKeHoachMini, DoanhThuKeHoachMini = src.DoanhThuKeHoachMini,
    SoLuongKeHoachTotal = src.SoLuongKeHoachTotal,
    DoanhThuKeHoachTotal = src.DoanhThuKeHoachTotal,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaHang, SkuCode, SkuName, DeptName, GiaBanLe, GiaKmMart, GiaKmMini, PromoNote, PercentKm, TaxRate, ApplyScope, SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini, SoLuongKeHoachTotal, DoanhThuKeHoachTotal, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaHang, src.SkuCode, src.SkuName, src.DeptName, src.GiaBanLe, src.GiaKmMart, src.GiaKmMini, src.PromoNote, src.PercentKm, src.TaxRate, src.ApplyScope, src.SoLuongKeHoachMart, src.DoanhThuKeHoachMart, src.SoLuongKeHoachMini, src.DoanhThuKeHoachMini, src.SoLuongKeHoachTotal, src.DoanhThuKeHoachTotal, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

async function upsertChunked(pool, rows, buildBatches, mergeSql, createStagingSql) {
  if (!rows.length) return { inserted: 0, updated: 0 };
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
    const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
    const setupSql = [createStagingSql, ...buildBatches(chunk)].join('\n');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const mergeResult = await new sql.Request(tx).query([setupSql, mergeSql].join('\n'));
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

// Ghi tất cả trong 1 transaction, ghép theo Id. stored: các dòng đang lưu lúc ghép với file. toDelete: dòng phải xoá.
async function savePromoCampaignSkus(pool, campaignId, rows, importedBy, { stored, toDelete }) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await lockCampaign(tx, `PromoCampaignImport_${campaignId}`);
    await assertUnchanged(tx, 'dwh.PromoCampaignSkus', campaignId, stored);
    for (let i = 0; i < rows.length; i += ROWS_PER_TRANSACTION) {
      const chunk = rows.slice(i, i + ROWS_PER_TRANSACTION);
      await new sql.Request(tx).query([CREATE_STAGING_SKU_SQL, ...buildSkuInsertBatches(campaignId, chunk, importedBy), MERGE_SKU_SQL].join('\n'));
    }
    await deleteByIds(() => new sql.Request(tx), 'dwh.PromoCampaignSkus', toDelete);
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

function buildStoreWeightInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maDiem)}, ${sqlNumOrNull(r.storeWeight)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingPromoStoreWeights (CampaignId, MaDiem, StoreWeight, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_STORE_WEIGHT_SQL = `
IF OBJECT_ID('tempdb..#StagingPromoStoreWeights') IS NOT NULL DROP TABLE #StagingPromoStoreWeights;
CREATE TABLE #StagingPromoStoreWeights (
  CampaignId  INT NOT NULL,
  MaDiem      NVARCHAR(50) NOT NULL,
  StoreWeight DECIMAL(18,4) NOT NULL,
  ImportedBy  NVARCHAR(50) NULL
);`;

const MERGE_STORE_WEIGHT_SQL = `
MERGE dwh.PromoCampaignStoreWeights AS target
USING #StagingPromoStoreWeights AS src
  ON target.CampaignId = src.CampaignId AND target.MaDiem = src.MaDiem
WHEN MATCHED THEN
  UPDATE SET StoreWeight = src.StoreWeight, ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaDiem, StoreWeight, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaDiem, src.StoreWeight, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

async function upsertPromoCampaignStoreWeights(pool, campaignId, rows, importedBy) {
  return upsertChunked(pool, rows, (chunk) => buildStoreWeightInsertBatches(campaignId, chunk, importedBy), MERGE_STORE_WEIGHT_SQL, CREATE_STAGING_STORE_WEIGHT_SQL);
}

// ---- Template/Xuất file (bản 14.25 — GỘP "Tải file mẫu"/"Xuất file"
// thành 1 FILE DUY NHẤT, 2 sheet "Ma hang"/"Trong so sieu thi", ĐÚNG tên
// sheet readSheet()/getNamedSheet() ở trên tra theo — đồng bộ với bước
// "Nhập file" đã gộp, round-trip Xuất -> sửa -> Nhập lại vẫn chạy đúng).
async function buildMultiSheetWorkbook(dataSheets, guideLines) {
  const workbook = new ExcelJS.Workbook();
  for (const s of dataSheets) {
    const sheet = workbook.addWorksheet(s.name);
    const headerRow = sheet.addRow(s.headers);
    headerRow.font = { bold: true };
    for (const row of s.dataRows) sheet.addRow(row);
    sheet.columns.forEach((col) => { col.width = 22; });
  }
  if (guideLines && guideLines.length) {
    const guideSheet = workbook.addWorksheet('Hướng dẫn');
    guideSheet.getColumn(1).width = 100;
    for (const line of guideLines) guideSheet.addRow([line]);
  }
  return workbook.xlsx.writeBuffer();
}

async function buildPromoCampaignCombinedTemplate() {
  return buildMultiSheetWorkbook(
    [
      {
        name: SKU_SHEET_NAME,
        headers: SKU_FIELDS.map(f => f.label),
        dataRows: [
          ['2002216367', 'Bia 333 lon 330ml', 'Đồ uống', 12500, 12000, 12000, '', 0.04, 0.1, 'All', 37037],
          ['2006330931', 'Combo 2 túi nước giặt MAXK 3kg', 'Hóa mỹ phẩm', 265000, 205000, '', '', 0.226415, 0.08, 'Mart', 0]
        ]
      },
      {
        name: STORE_WEIGHT_SHEET_NAME,
        headers: STORE_WEIGHT_FIELDS.map(f => f.label),
        dataRows: [
          ['001', 1985833112],
          ['002', 1012926484]
        ]
      }
    ],
    [
      `BẢN GỘP (bản 14.25) — file này gồm ĐÚNG 2 sheet "${SKU_SHEET_NAME}" và "${STORE_WEIGHT_SHEET_NAME}" — GIỮ NGUYÊN tên 2 sheet (hệ thống tra theo TÊN, không theo thứ tự) khi nhập lại qua nút "Nhập file".`,
      `--- Sheet "${SKU_SHEET_NAME}" (chỉ tiêu cả chuỗi theo mã hàng) ---`,
      'XOÁ 2 dòng ví dụ (Bia 333/Combo nước giặt) trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
      'Tên cột cố ý đặt GIỐNG HỆT sheet "By items" trong file báo cáo MKT gửi hàng tuần, cho quen mắt — NHƯNG CHỈ gồm 11 cột ĐẦU VÀO (giá/scope/chỉ tiêu CẢ CHUỖI), KHÔNG dán nguyên cả sheet "By items" vào đây.',
      'TUYỆT ĐỐI KHÔNG tự thêm/dán các cột: "Mã sản phẩm", "Số lượng thực tế", "Số lượng dự kiến", "Doanh thu thực tế", "doanh thu dự kiến", "Doanh thu kế hoạch (cả chuỗi)", "% Thực hiện doanh số...", "Tồn kho", "Giá trị tồn" — đây là CỘT ĐẦU RA, báo cáo TỰ TÍNH từ dữ liệu bán hàng/tồn kho đã đồng bộ sẵn trong hệ thống, không phải thứ admin cung cấp.',
      '"Mã 10 số" = mã hàng (SKU_CODE trên DSMART16, dbo.SKU_DEF.SKU_CODE — KHÔNG PHẢI SKU_ID đầy đủ dù tên cột ghi "10 số", xem VERSION.md bản 11.49) — BẮT BUỘC, là khoá chính của mỗi dòng. ĐÂY LÀ CỘT DUY NHẤT BẮT BUỘC về mặt định danh mã hàng.',
      '"Tên sản phẩm" KHÔNG BẮT BUỘC (bản 21/12/2026) — báo cáo TỰ LẤY tên hàng thật từ dữ liệu bán hàng đã đồng bộ nếu mã hàng đó ĐÃ từng bán; chỉ cần tự điền cột này cho mã hàng MỚI, CHƯA TỪNG bán (campaign tương lai) để báo cáo có tên hiển thị tạm trước khi có doanh số thật. "Mã NCC"/"Tên NCC" KHÔNG có trong file này — báo cáo TỰ TRA theo mã hàng, không cần admin điền.',
      '"Áp dụng" chỉ nhận ĐÚNG 1 trong 3 giá trị: "All" (áp dụng cả Mart và Mini Mart), "Mart" (chỉ Mart), "MiniMart" (chỉ Mini Mart, viết liền không dấu cách) — viết khác đi sẽ bị báo lỗi khi nhập.',
      '"Total KM"/"Thuế" là tỷ lệ PHẦN THẬP PHÂN (vd 4% ghi là 0.04, 10% ghi là 0.1), KHÔNG ghi "4"/"10".',
      '"Số lượng kế hoạch (cả chuỗi)" = CHỈ TIÊU SỐ LƯỢNG CỦA CẢ CHUỖI cho đúng SKU đó trong CTKM này — báo cáo "Theo siêu thị" tự chia về từng siêu thị theo sheet "Trọng số siêu thị" bên dưới, KHÔNG điền chỉ tiêu riêng từng siêu thị ở đây.',
      '"Mã sản phẩm" (6 số) và "Doanh thu kế hoạch (cả chuỗi)" KHÔNG còn là cột cần nhập (bản 21/12/2026) — BÁO CÁO TỰ TÍNH: "Mã sản phẩm" = 6 số cuối của "Mã 10 số"; "Doanh thu kế hoạch" = Số lượng kế hoạch × Giá khuyến mại ÷ (1 + Thuế) — dòng "Áp dụng"=MiniMart dùng "Giá khuyến mại Mini" (hoặc "Giá khuyến mại MART"/"Giá bán lẻ" nếu bỏ trống), dòng "Mart"/"All" dùng "Giá khuyến mại MART" (hoặc "Giá bán lẻ" nếu bỏ trống) — ĐÚNG công thức "Giá trị tồn" đã dùng ở báo cáo này. Nếu file CŨ còn 2 cột này, vẫn nhập được bình thường (2 cột bị BỎ QUA, không đọc, không báo lỗi).',
      `--- Sheet "${STORE_WEIGHT_SHEET_NAME}" (trọng số chia chỉ tiêu về từng siêu thị) ---`,
      'XOÁ 2 dòng ví dụ trước khi nhập.',
      '"Mã điểm" = mã Điểm chuẩn (khai ở etl-admin → "Ánh xạ Điểm - STK_ID"), KHÔNG phải mã kho STK_ID thô.',
      '"Trọng số" là 1 con số BẤT KỲ cho từng siêu thị — dùng để CHIA chỉ tiêu cả chuỗi của mỗi SKU về siêu thị đó theo tỉ lệ Trọng số(siêu thị này) / TỔNG Trọng số mọi siêu thị ÁP DỤNG ĐƯỢC SKU đó trong chiến dịch. Điền tạm số nào cũng được (vd 1) — sau khi nhập xong, hệ thống TỰ TÍNH lại ngay theo doanh thu thật gần đây của từng siêu thị (nút "Tính lại trọng số" vẫn dùng được riêng sau này nếu muốn đổi số ngày, KHÔNG cần nhập lại file — xem "bc-brg-weekly-post.md" mục "Trọng số siêu thị").',
      'KHÔNG cần điền đủ MỌI siêu thị đang hoạt động — siêu thị không có dòng ở đây coi như Trọng số = 0 (không nhận phân bổ chỉ tiêu).',
      '--- SKU áp CHỈ TIÊU RIÊNG cho Mart và MiniMart (bản 14.32) ---',
      'Muốn 1 mã hàng có Số lượng/Doanh thu kế hoạch KHÁC NHAU giữa Mart và MiniMart (không chỉ khác giá) — khai 2 DÒNG cùng "Mã 10 số" đó: 1 dòng "Áp dụng"=Mart với chỉ tiêu riêng, 1 dòng "Áp dụng"=MiniMart với chỉ tiêu riêng khác. Hệ thống TỰ GỘP 2 dòng này thành 1 (KHÔNG báo lỗi/loại trừ) — xem "bc-brg-weekly-post.md" mục "SKU tách Mart/MiniMart".',
      'Lưu ý: "Giá bán lẻ"/"Total KM"/"Thuế"/"Note" KHÔNG tách riêng được theo Mart/MiniMart — nếu 2 dòng ghi khác nhau ở các cột này, hệ thống CHỈ giữ giá trị của dòng Mart (có cảnh báo khi nhập) — nên ghi GIỐNG NHAU ở 2 dòng cho các cột này.',
      '1 mã khai nhiều dòng cho cùng siêu thị (vd 2 dòng Mart khác giá, hoặc 1 dòng All và 1 dòng Mart) thì lúc nhập hệ thống sẽ hỏi: đồng ý loại trừ (giữ dòng ghi trước) hay nhập hết. Nhập hết thì báo cáo CỘNG số lượng kế hoạch của các dòng này, còn hàng bán và tồn kho chỉ tính 1 lần. Dòng giống hệt 100% tự bỏ bớt.'
    ]
  );
}

// buildPromoCampaignCombinedExport — xuất lại Y HỆT khuôn file mẫu (bản
// 14.32: 1 mã hàng ĐÃ GỘP Mart+MiniMart lúc nhập — SoLuongKeHoachMart/
// DoanhThuKeHoachMart/SoLuongKeHoachMini/DoanhThuKeHoachMini khác NULL —
// được TÁCH LẠI thành 2 dòng khi xuất, round-trip Xuất -> sửa -> Nhập lại
// cho ra ĐÚNG y hệt file nhập ban đầu khi 2 dòng Mart/MiniMart gốc GHI
// GIỐNG NHAU ở "Giá bán lẻ"/"Total KM"/"Thuế"/"Note" (4 cột KHÔNG tách
// riêng được, xem buildSkuRows()) — nếu 2 dòng gốc KHÁC NHAU ở các cột
// này, round-trip KHÔNG còn chính xác tuyệt đối (chỉ giữ lại giá trị
// dòng Mart, xem rowWarnings lúc nhập) — KHÔNG đổi khuôn cột theo yêu
// cầu người dùng "tôi muốn giữ nguyên mẫu này". Mã hàng KHÔNG bị tách
// xuất nguyên 1 dòng như cũ.
function isSplitRow(r) {
  return r.soLuongKeHoachMart != null || r.doanhThuKeHoachMart != null
    || r.soLuongKeHoachMini != null || r.doanhThuKeHoachMini != null;
}

function skuRowToExportRows(r) {
  if (!isSplitRow(r)) {
    return [[
      r.maHang, r.skuName, r.deptName, r.giaBanLe, r.giaKmMart, r.giaKmMini,
      r.promoNote, r.percentKm, r.taxRate, r.applyScope, r.soLuongKeHoachTotal
    ]];
  }
  return [
    [r.maHang, r.skuName, r.deptName, r.giaBanLe, r.giaKmMart, null,
      r.promoNote, r.percentKm, r.taxRate, 'Mart', r.soLuongKeHoachMart],
    [r.maHang, r.skuName, r.deptName, r.giaBanLe, miniGiaKmMart(r), r.giaKmMini,
      r.promoNote, r.percentKm, r.taxRate, 'MiniMart', r.soLuongKeHoachMini]
  ];
}

async function buildPromoCampaignCombinedExport(skuRows, storeWeightRows) {
  return buildMultiSheetWorkbook([
    {
      name: SKU_SHEET_NAME,
      headers: SKU_FIELDS.map(f => f.label),
      dataRows: skuRows.flatMap(skuRowToExportRows)
    },
    {
      name: STORE_WEIGHT_SHEET_NAME,
      headers: STORE_WEIGHT_FIELDS.map(f => f.label),
      dataRows: storeWeightRows.map(r => [r.maDiem, r.storeWeight])
    }
  ]);
}

// computeStoreRevenueByMaDiem (bản 11.44, theo yêu cầu người dùng — "nhập
// tay Trọng số mất thời gian, hệ thống có sẵn doanh thu rồi, tự tính giúp
// được không?") — TỔNG doanh thu domain `doanhthu_chinhanh` (domain NHỎ,
// 1 dòng/siêu thị/ngày — KHÁC HẲN domain SKU lớn `doanhthu_sku_nganhhang`,
// không có rủi ro hiệu năng như đã gặp ở fetchCurrentStock(), xem
// lib/brgWeeklyPostCore.js:fetchStoreWideTotals() bên rp-server — cùng
// domain, cùng tinh thần) trong [from, to], gộp theo mã Điểm qua
// `stkToMaDiem` (Map<STK_ID, MaDiem> — caller tự dựng từ
// etl.DiemStkMapping.MaStkMoi, domain CHỈ có kho HIỆN TẠI, không cần tách
// kỳ cũ/mới). STK_ID không khớp mã Điểm nào (chưa khai ở "Ánh xạ Điểm -
// STK_ID") bị bỏ qua, không tính nhầm.
//
// Đọc qua pool "DWH_PROMO_IMPORTER" (SELECT-ONLY dwh.ReportFacts, xem
// dwh/grants.sql) — KHÔNG mượn pool "DWH"/etl_writer quyền rộng hơn, giữ
// đúng tinh thần phòng thủ chiều sâu của cả file này.
async function computeStoreRevenueByMaDiem(dwhPool, stkToMaDiem, fromISO, toISO) {
  const result = await dwhPool.request()
    .input('domain', sql.VarChar(50), 'doanhthu_chinhanh')
    .input('from', sql.Date, fromISO)
    .input('to', sql.Date, toISO)
    .query('SELECT EntityCode, Measures FROM dwh.ReportFacts WHERE Domain = @domain AND EventDate BETWEEN @from AND @to');
  const revenueByMaDiem = new Map();
  for (const row of result.recordset) {
    const maDiem = stkToMaDiem.get(row.EntityCode);
    if (!maDiem) continue;
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    // SỬA LỖI THẬT (bản 11.46, báo cáo người dùng — "Tính tự động" ra 0
    // hết dù mã kho đã khớp đúng 100% qua etl.DiemStkMapping) — domain
    // `doanhthu_chinhanh` lưu measure "doanhThu" chữ "d" THƯỜNG (xem
    // measureColumns ở etl/scripts/seedLdtdHcrcSync.js), KHÔNG PHẢI
    // "DoanhThu" chữ "D" HOA — đọc nhầm khoá JSON khiến luôn ra `undefined`
    // -> về 0. Xem chú thích đầy đủ (lý do 2 domain khác quy ước viết hoa/
    // thường) ở lib/brgWeeklyPostCore.js:fetchStoreWideTotals() bên
    // rp-server, cùng lỗi, cùng đợt sửa.
    const doanhThu = measures.doanhThu || 0;
    revenueByMaDiem.set(maDiem, (revenueByMaDiem.get(maDiem) || 0) + doanhThu);
  }
  return revenueByMaDiem;
}

module.exports = {
  parsePromoCampaignCombinedFile, buildSkuRows,
  savePromoCampaignSkus, upsertPromoCampaignStoreWeights,
  buildPromoCampaignCombinedTemplate, buildPromoCampaignCombinedExport,
  computeStoreRevenueByMaDiem,
  normalizeApplyScope, APPLY_SCOPE_HOP_LE
};
