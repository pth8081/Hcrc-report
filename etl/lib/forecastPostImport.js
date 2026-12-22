// lib/forecastPostImport.js — Đọc 1 file Excel GỘP CHUNG của báo cáo
// "Forecast Post" (xem "bc-forecast-post.md" cho đầy đủ nghiệp vụ), gồm 2
// SHEET riêng trong CÙNG 1 workbook ("Ma hang" + "Chi tiet sieu thi"), ghi
// vào 2 bảng dwh.ForecastPostTargets (Chỉ tiêu cấp MÃ HÀNG)/
// dwh.ForecastPostPricing (Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG) — mirror cấu
// trúc etl/lib/pushSaleImport.js (staging-table MERGE upsert,
// resolveCellValue cho ô công thức/rich text).
//
// SỬA bản mới (theo yêu cầu người dùng — "gộp 2 file mẫu thành 1 file cho
// tiện, 2 cái điểm chung là mã hàng với các điểm siêu thị áp dụng"): BAN
// ĐẦU thiết kế 2 file .xlsx RIÊNG (1 file/1 loại Chỉ tiêu, đọc sheet đầu
// tiên `workbook.worksheets[0]`) — giờ GỘP thành 1 workbook DUY NHẤT, đọc
// ĐÚNG TÊN sheet ("Ma hang"/"Chi tiet sieu thi", KHÔNG phải vị trí sheet
// đầu tiên) để không phụ thuộc thứ tự tab trong file. VẪN giữ NGUYÊN 2
// BẢNG ĐÍCH riêng (Targets/Pricing) — 2 nghiệp vụ KHÁC HẲN NHAU (Targets là
// 1 CỜ PHẠM VI theo danh sách "áp dụng/loại trừ", Pricing là GIÁ TRỊ THẬT
// khác nhau theo TỪNG điểm cụ thể — xem CREATE TABLE trong dwh/schema.sql),
// không thể gộp chung 1 bảng/1 sheet dữ liệu mà không mất thông tin. Thiếu
// hẳn 1 trong 2 sheet (hoặc sheet có header nhưng không có dòng dữ liệu)
// KHÔNG phải lỗi — coi như "không cập nhật gì" cho ĐÚNG loại Chỉ tiêu đó
// (admin chỉ cần sửa 1 trong 2 sheet rồi nhập lại CẢ file, không bắt buộc
// lúc nào cũng phải điền đủ cả 2).
const ALL_STORES_SENTINEL = 'ALL';
const TARGET_SHEET_NAME = 'Ma hang';
const PRICING_SHEET_NAME = 'Chi tiet sieu thi';
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { deleteByIds } = require('./importPlan');
const { describeRowDifferences } = require('./priceConflict');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const ROWS_PER_BATCH = 2000;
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

function readHeaders(sheet, fields) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(resolveCellValue(cell.value) ?? '').trim();
  });
  const col = {};
  for (const f of fields) col[f.key] = headers.indexOf(f.label);
  return { headers, col };
}

const PRICE_LABELS = { giaBan: 'Giá bán', giaKM: 'Giá KM' };

const SCOPE_KEYS = new Set(['MaDiemApDung', 'MaDiem', 'MaDiemLoaiTru', 'ApDungMart', 'MaDiemLoaiTruMart', 'ApDungMinimart', 'MaDiemLoaiTruMinimart']);
function missingFields(fields, col) {
  return fields.filter(f => f.key !== 'MaHang' && !SCOPE_KEYS.has(f.key) && col[f.key] === -1)
    .map(f => ({ field: f.key[0].toLowerCase() + f.key.slice(1), label: f.label }));
}

function checkRowLimit(sheet, sheetName) {
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`Sheet "${sheetName}" có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }
}

// ============================================================================
// PHẦN 1 — Chỉ tiêu cấp MÃ HÀNG (dwh.ForecastPostTargets, sheet "Ma hang")
// ============================================================================

// TARGET_FIELDS (bản 12.85, theo yêu cầu người dùng — file mẫu
// "Demo-Forecast-Post-2-sheet") — BỎ 3 cột "SL/Doanh số/Lợi nhuận dự
// kiến" (ước lượng tay, đã thay bằng TB 15 ngày/TB 15 ngày cao nhất tự
// tính từ bản 12.77) — THAY bằng Giá bán/Giá KM/Scheme KM/Mã hàng tặng
// kèm/HOT/Đơn vị sản phẩm, mirror Y HỆT 4 cột Giá/Scheme đã có ở
// PRICING_FIELDS bên dưới nhưng nhập ĐỘC LẬP ở CẤP MÃ HÀNG (không theo
// từng siêu thị — xem dwh/schema.sql).
// ApDungMart..MaDiemLoaiTruMinimart (bản mới 16/12/2026, theo yêu cầu
// người dùng — "thêm các cột áp dụng mini mart, loại trừ mini mart, áp
// dụng mart, loại trừ mart để có thêm nhiều điều kiện lọc") — LỚP LỌC
// THÊM, GIAO (AND) với "Mã điểm áp dụng/loại trừ" ở trên, mirror Y HỆT ở
// PRICING_FIELDS bên dưới (chỉ khác tên cột "Mã ST..." cho đúng sheet đó)
// — xem dwh/schema.sql + lib/forecastPostCore.js:matchesChainTypeScope().
const TARGET_FIELDS = [
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'SkuName', label: 'Tên hàng' },
  { key: 'MaDiemApDung', label: 'Mã điểm áp dụng' },
  { key: 'MaDiemLoaiTru', label: 'Mã điểm loại trừ' },
  { key: 'ApDungMart', label: 'Áp dụng Mart' },
  { key: 'MaDiemLoaiTruMart', label: 'Mã điểm loại trừ Mart' },
  { key: 'ApDungMinimart', label: 'Áp dụng Minimart' },
  { key: 'MaDiemLoaiTruMinimart', label: 'Mã điểm loại trừ Minimart' },
  { key: 'GiaBan', label: 'Giá bán' },
  { key: 'GiaKM', label: 'Giá KM' },
  { key: 'SchemeKM', label: 'Scheme KM' },
  { key: 'MaHangTangKem', label: 'Mã hàng tặng kèm' },
  { key: 'Hot', label: 'HOT' },
  { key: 'DonViSanPham', label: 'Đơn vị sản phẩm' }
];

const TARGET_CONTENT_LABELS = Object.fromEntries(TARGET_FIELDS.filter(f => f.key !== 'MaHang' && !SCOPE_KEYS.has(f.key)).map(f => [f.key, f.label]));

const TARGET_EXAMPLE_ROWS = [
  // "HOT" (bản mới 21/12/2026) — gõ NGUYÊN VĂN gì cũng được (không bắt
  // buộc đúng chữ "x"), hệ thống lưu/hiện lại ĐÚNG như vậy.
  ['1002320095', "Bánh mì hoa cúc ngàn lớp Fe'sta 120g", 'All', '', '', '', '', '', 40000, 29900, 'Mua 1 tặng 1', '', 'Hot cao điểm', 'Gói'],
  // ĐÍNH CHÍNH 16/12/2026 — ví dụ "Mã điểm loại trừ" này TRƯỚC ĐÂY ghi SAI
  // "10041, 10061" (mã KHO 5 số, xem anh-xa-diem-stk.xlsx) — ĐÚNG phải là
  // MÃ ĐIỂM 3 SỐ (vd "004"/"006" — xem etl.DiemStkMapping.MaDiem, KHÔNG
  // khai mã kho, vì 1 Mã Điểm có thể gồm NHIỀU mã kho — người dùng xác
  // nhận "mã điểm sẽ là mã điểm siêu thị 3 số... không cần khai báo mã
  // kho"). Đây CHÍNH LÀ lỗi thật từng gây nhầm ở mục hướng dẫn trên.
  ['1002317069', 'MINH TIEN_Ba chỉ bò 500g', 'All', '004, 006', '', '', '', '', 175000, 157900, 'Giảm giá trực tiếp', '', '', 'Khay'],
  // Ví dụ minh hoạ 4 cột Mart/Minimart MỚI (bản mới 16/12/2026) — dòng này
  // CHỈ áp dụng cho các Mã Điểm loại MART (etl.DiemStkMapping.LoaiChuoi=
  // 'MART'), KHÔNG áp dụng Minimart (để trống "Áp dụng Minimart") — GIAO
  // (AND) với "Mã điểm áp dụng"="All" ở cột bên trái.
  ['1002330088', 'Ví dụ: CHỈ áp dụng cho các điểm MART', 'All', '', 'All', '', '', '', 60000, 45900, 'Giảm giá trực tiếp', '', '', 'Thùng']
];

const TARGET_GUIDE_LINES = [
  'XOÁ 3 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
  '"Mã hàng" = mã hàng người dùng thực tế có/dán (SKU_CODE trên DSMART16) — BẮT BUỘC. Thông thường 1 dòng/mã hàng/chiến dịch; CHO PHÉP nhiều dòng CÙNG mã hàng nếu PHẠM VI áp dụng KHÁC NHAU (bản 21/12/2026 — vd 1 dòng chỉ Mart, 1 dòng chỉ Minimart, mỗi dòng Giá/HOT riêng) — chỉ báo lỗi "trùng lặp" khi 2 dòng CÙNG mã hàng VÀ cùng hệt phạm vi (Mã điểm áp dụng/loại trừ + Áp dụng Mart/Minimart).',
  'Cùng mã hàng, CÙNG 1 siêu thị mà khai 2 giá khác nhau (Giá bán hoặc Giá KM) thì hệ thống báo lỗi và KHÔNG nhập cả file, kể cả khi 1 dòng ghi "All", 1 dòng ghi mã điểm. Khác siêu thị thì giá khác nhau vẫn nhập bình thường.',
  '"Mã điểm áp dụng" — để trống hoặc gõ "All" = áp dụng CẢ CHUỖI; hoặc gõ danh sách Mã Điểm (etl.DiemStkMapping.MaDiem, mã 3 số, vd "001, 004" — KHÔNG gõ mã kho/STK_ID, 1 Mã Điểm có thể gồm nhiều mã kho) cách nhau dấu phẩy = CHỈ áp dụng đúng các điểm đó.',
  '"Mã điểm loại trừ" — CHỈ có tác dụng khi "Mã điểm áp dụng" đang là "All"/để trống — gõ danh sách Mã Điểm (cùng khuôn 3 số như trên) cách nhau dấu phẩy = áp dụng TẤT CẢ các điểm TRỪ những điểm này.',
  'KHÔNG được vừa điền "Mã điểm áp dụng" cụ thể vừa điền "Mã điểm loại trừ" cho CÙNG 1 dòng — hệ thống sẽ báo lỗi.',
  '"Áp dụng Mart"/"Áp dụng Minimart" (bản mới 16/12/2026) — LỚP LỌC THÊM theo LOẠI CHUỖI (etl.DiemStkMapping.LoaiChuoi), GIAO (AND) với "Mã điểm áp dụng/loại trừ" ở trên — để trống CẢ 2 ô = KHÔNG lọc thêm gì (mặc định, giữ nguyên hành vi cũ). Gõ "All" vào 1 trong 2 ô (hoặc cả 2) = CHỈ tính các Mã Điểm thuộc ĐÚNG loại chuỗi đã gõ "All" (vd gõ "All" ở "Áp dụng Mart" và để trống "Áp dụng Minimart" = CHỈ áp dụng các điểm MART, bỏ hẳn Minimart lẫn Kho — xem ví dụ dòng 3).',
  '"Mã điểm loại trừ Mart"/"Mã điểm loại trừ Minimart" — CHỈ có tác dụng khi "Áp dụng Mart"/"Áp dụng Minimart" tương ứng đang = "All" — gõ danh sách Mã Điểm (3 số) cách nhau dấu phẩy để loại thêm vài điểm cụ thể KHỎI trục Mart/Minimart đó (vd đang "Áp dụng Mart"="All" nhưng muốn loại riêng 1-2 điểm Mart).',
  '"Giá bán"/"Giá KM"/"Scheme KM"/"Mã hàng tặng kèm" nhập tay TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 (giai đoạn lập kế hoạch) — RIÊNG của sheet này (cấp CẢ chiến dịch, không theo từng siêu thị), KHÔNG liên quan tới sheet "Chi tiet sieu thi" (giá/scheme CÓ THỂ khác nhau theo từng siêu thị — nhập ở sheet đó).',
  '"HOT" — gõ BẤT KỲ nội dung gì (vd "x", "HOT", "Hot cao điểm") để đánh dấu mặt hàng HOT của chiến dịch — hệ thống LƯU NGUYÊN VĂN và hiện LẠI ĐÚNG như vậy trên báo cáo/khi xuất file (KHÔNG tự đổi thành "x"), để trống = không HOT.',
  '"Đơn vị sản phẩm" (tuỳ chọn) — vd "Lon"/"Thùng"/"Gói" — để phân biệt "1 đơn vị" là gì khi đối chiếu số lượng bán.',
  'Thứ tự liệt kê trong danh sách Mã Điểm ("Mã điểm áp dụng"/"loại trừ"/"loại trừ Mart"/"loại trừ Minimart") KHÔNG quan trọng — hệ thống tự sắp xếp lại khi lưu, "004, 001" và "001, 004" được coi là CÙNG 1 phạm vi.',
  'MỖI LẦN nhập lại ĐÚNG 1 Mã hàng + ĐÚNG 1 phạm vi áp dụng (Mã điểm áp dụng/loại trừ + Áp dụng Mart/Minimart) y hệt dòng đã có, các cột có trong file (kể cả "HOT") được cập nhật đúng theo file — để trống 1 ô = xoá giá trị cũ của ô đó; còn file KHÔNG có hẳn cột nào (trừ các cột phạm vi, luôn bắt buộc) thì giữ giá trị cũ của cột đó. Nhập lại CÙNG mã hàng nhưng ĐỔI phạm vi (vd đổi từ "All" sang chỉ "Áp dụng Mart") sẽ tạo THÊM 1 dòng mới, KHÔNG xoá dòng phạm vi cũ — hệ thống báo lại các dòng này sau khi nhập; tự xoá dòng cũ nếu không còn dùng, hoặc chọn "Thay toàn bộ" khi nhập để chiến dịch chỉ còn đúng các dòng trong file.'
];

// normalizeScopeListForDedup — CHỈ dùng để SO SÁNH trùng lặp (không đổi
// giá trị THẬT sẽ lưu xuống CSDL, giữ nguyên thứ tự/chữ hoa-thường admin
// đã gõ cho mục đích hiển thị) — "Mã điểm áp dụng"/"Mã điểm loại trừ"
// đều là danh sách mã cách nhau dấu phẩy, 2 dòng gõ CÙNG 1 tập mã nhưng
// KHÁC THỨ TỰ (vd "004, 006" so với "006, 004") vẫn phải coi là CÙNG 1
// phạm vi khi xét trùng lặp — sort + viết hoa trước khi so sánh.
function normalizeScopeListForDedup(value) {
  if (!value) return '';
  if (value.toUpperCase() === ALL_STORES_SENTINEL) return ALL_STORES_SENTINEL;
  return value.split(',').map(s => s.trim().toUpperCase()).filter(Boolean).sort().join(',');
}

// canonicalizeScopeListForStorage (SỬA LỖI THẬT qua review độc lập) —
// ĐỔI THẬT giá trị sẽ LƯU xuống CSDL (khác normalizeScopeListForDedup()
// ở trên, chỉ dùng để SO SÁNH) — PHẢI sắp xếp lại danh sách mã TRƯỚC khi
// ghi, vì MERGE_TARGET_SQL (ON khớp theo nguyên văn cột, không qua
// normalizeScopeListForDedup()) so sánh chuỗi THÔ — nếu KHÔNG canonical
// hoá trước khi lưu, 2 lần nhập CÙNG 1 tập mã nhưng gõ KHÁC THỨ TỰ (vd
// "004, 001" rồi sau đó "001, 004") sẽ bị MERGE coi là 2 PHẠM VI KHÁC
// NHAU — tạo THÊM 1 dòng CSDL trùng phạm vi thật (KHÔNG bị dedup bắt, vì
// dedup chỉ xét trong CHÍNH file đang nhập, không so với dữ liệu ĐÃ CÓ
// trong CSDL) thay vì UPDATE đúng dòng cũ.
// ĐÍNH CHÍNH qua review độc lập (vòng kế): giá trị "All" CŨNG PHẢI canonical
// hoá về ĐÚNG chữ hoa của `ALL_STORES_SENTINEL` ('ALL') — KHÔNG giữ
// nguyên chữ hoa/thường admin gõ như dự định BAN ĐẦU. Lý do: MERGE_TARGET_SQL
// so sánh `target.MaDiemApDung = src.MaDiemApDung` theo đúng NGUYÊN VĂN
// cột (không qua .toUpperCase() như các nơi ĐỌC khác) — nếu 1 lần nhập
// để trống (parseTargetSheet() tự điền 'ALL' hoa) rồi lần sau admin gõ
// tay "All"/"all", 2 giá trị khác chữ hoa/thường này sẽ KHÔNG khớp nhau
// trên collation phân biệt hoa/thường, gây đúng lỗi "tạo dòng trùng lặp"
// mà cả tính năng này sinh ra để tránh.
function canonicalizeScopeListForStorage(value) {
  if (!value) return value;
  if (value.toUpperCase() === ALL_STORES_SENTINEL) return ALL_STORES_SENTINEL;
  // .toUpperCase() từng mã (SỬA LỖI THẬT qua review độc lập vòng 8) —
  // PHẢI khớp ĐÚNG cách normalizeScopeListForDedup() ở trên chuẩn hoá để
  // SO SÁNH (cũng .toUpperCase() trước khi sort) — thiếu bước này, 1 mã
  // chỉ khác NHAU VỀ CHỮ HOA/THƯỜNG giữa 2 lần nhập (vd mã kho tự nội suy
  // ra khác hoa/thường lúc nào đó) sẽ được normalizeScopeListForDedup()
  // coi là CÙNG phạm vi (không báo trùng lặp), nhưng lại LƯU xuống CSDL
  // thành 2 chuỗi khác nhau (MERGE_TARGET_SQL so khớp nguyên văn, không
  // qua .toUpperCase()) — tạo dòng trùng phạm vi thật mà không bị dedup
  // bắt được, đúng lỗi tính năng này sinh ra để tránh.
  const codes = value.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  // CHỈ 1 mã PHẢI trả về giá trị ĐÃ trim (SỬA LỖI THẬT qua review độc
  // lập) — trả thẳng `value` thô ở đây sẽ bỏ sót khoảng trắng thừa (vd
  // "004 " từ dữ liệu CŨ trước bản 14.45), khiến script
  // backfillForecastPostTargetsScopeCanonical.js coi dòng đó "không cần
  // sửa" (so sánh y hệt giá trị thô có khoảng trắng), rồi lần nhập SAU
  // (đã trim sạch) không khớp MERGE_TARGET_SQL — đúng lỗi trùng lặp tính
  // năng này sinh ra để tránh. Toàn RỖNG sau khi lọc (vd chỉ gồm dấu
  // phẩy/khoảng trắng ", , ") — trả `null` (KHÔNG trả `value` thô chứa
  // rác) — các nơi khác (resolveScopeList()/matchesScope()) đều coi
  // null/rỗng là "không giới hạn", không phải 1 giá trị phạm vi thật.
  if (codes.length === 0) return null;
  if (codes.length === 1) return codes[0];
  return [...new Set(codes)].sort((a, b) => a.localeCompare(b)).join(', ');
}

// parseTargetSheet — nhận SHEET (đã lấy đúng tên "Ma hang" từ workbook, xem
// parseForecastPostFile()) — KHÔNG validate "Mã điểm áp dụng/loại trừ" có
// phải Mã Điểm hợp lệ không (file này không có pool CSDL) — việc đó làm ở
// routes/admin/forecastPostCampaigns.js (mirror ĐÚNG cách
// routes/admin/pushSaleCampaigns.js xử lý "Mã ST").
function parseTargetSheet(sheet) {
  checkRowLimit(sheet, TARGET_SHEET_NAME);
  const { col } = readHeaders(sheet, TARGET_FIELDS);
  if (col.MaHang === -1) throw new Error(`Sheet "${TARGET_SHEET_NAME}" thiếu cột bắt buộc "Mã hàng"`);
  // Thiếu HẲN 1 cột "Chỉ tiêu" khỏi dòng 1 (col.X === -1, vd dùng lại file
  // mẫu CŨ trước bản 12.85 — lúc đó 6 cột Giá bán/Giá KM/Scheme KM/Mã
  // hàng tặng kèm/HOT/Đơn vị sản phẩm CHƯA tồn tại) PHẢI báo lỗi rõ ràng —
  // SỬA LỖI THẬT phát hiện trên production (15/12/2026): thiếu kiểm tra
  // này khiến cell(col.X) luôn trả `null` cho MỌI dòng, khác hẳn "1 dòng
  // cụ thể để trống đúng ô đó" (vẫn hợp lệ) — MERGE_TARGET_SQL sau đó ghi
  // NULL đè lên dữ liệu ĐÃ nhập trước đó qua nhánh UPDATE mà không ai
  // biết (admin thấy "Nhập dữ liệu" báo thành công bình thường). Mirror
  // ĐÚNG pattern đã có ở parsePricingSheet() cho "Mã ST" bên dưới.
  // Cột phạm vi là khoá của dòng nên bắt buộc có; cột khác thiếu thì giữ giá trị cũ (importPlan.js).
  const missingHeaders = TARGET_FIELDS.filter(f => SCOPE_KEYS.has(f.key) && col[f.key] === -1).map(f => f.label);
  if (missingHeaders.length) {
    throw new Error(`Sheet "${TARGET_SHEET_NAME}" thiếu cột "${missingHeaders.join('", "')}" — có thể đang dùng file mẫu CŨ, tải lại đúng file HIỆN TẠI (nút "Xuất Excel" trên trang, hoặc "Tải file mẫu" nếu nhập mới) rồi điền tiếp, KHÔNG xoá cột nào có sẵn trong file`);
  }

  const rows = [];
  const rowErrors = [];
  // seenScopeKeys (bản mới 21/12/2026, theo yêu cầu người dùng — "mã
  // trùng nhau nhưng áp dụng cho Mart hoặc Minimart phải giữ nguyên, chỉ
  // loại trừ khi 1 dòng giống hệt nhau") — TRƯỚC ĐÂY chỉ khoá theo
  // `maHang` ĐƠN THUẦN (seenInFile cũ) khiến 2 dòng CÙNG mã hàng nhưng
  // ÁP DỤNG PHẠM VI KHÁC NHAU (vd 1 dòng chỉ Mart, 1 dòng chỉ Minimart,
  // hoặc 2 danh sách Mã điểm khác nhau) bị báo "trùng lặp" và LOẠI BỎ
  // dòng thứ 2, dù đây là nghiệp vụ HỢP LỆ — KHÁC Weekly Post
  // (etl/lib/promoCampaignImport.js:buildSkuRows(), phải GỘP 2 dòng
  // Mart/MiniMart vào 1 dòng CSDL vì schema chỉ có 1 bộ giá trị/dòng),
  // dwh.ForecastPostTargets đã BỎ HẲN UNIQUE constraint cũ (bản 14.45,
  // xem dwh/schema.sql) để CHO PHÉP nhiều dòng/mã hàng nếu khác phạm vi
  // (KHÔNG thay bằng constraint rộng hơn — 4/6 cột phạm vi là
  // NVARCHAR(500), dễ vượt giới hạn độ dài khoá UNIQUE của SQL Server;
  // dedup giờ dựa HOÀN TOÀN vào tầng ứng dụng, xem check ngay dưới đây +
  // dupeTargetAfterResolve ở routes/admin/forecastPostCampaigns.js) — ở
  // đây CHỈ CẦN sửa đúng điều kiện trùng lặp, KHÔNG cần gộp dòng.
  // "Phạm vi" = TOÀN BỘ 6 cột
  // quyết định phạm vi áp dụng (Mã điểm áp dụng/loại trừ + Áp dụng/loại
  // trừ Mart + Áp dụng/loại trừ Minimart) — dùng giá trị ĐÃ chuẩn hoá (ô
  // trống "Mã điểm áp dụng" -> "All") để khớp đúng cách matchesScope() so
  // khớp lúc chạy báo cáo — CHỈ khi CẢ 6 cột này GIỐNG HỆT NHAU mới coi
  // là trùng lặp THẬT. Đây là check dựa trên văn bản THÔ gõ trong CHÍNH
  // sheet này — 2 dòng gõ KHÁC chữ nhưng CÙNG quy về 1 Mã Điểm sau khi
  // resolve (vd 1 dòng gõ Mã Điểm, 1 dòng khác gõ mã kho STK_ID của ĐÚNG
  // siêu thị đó) sẽ LỌT qua đây — bắt THÊM 1 lớp "dedup sau resolve" ở
  // routes/admin/forecastPostCampaigns.js (mirror dupeAfterResolve của
  // Pricing).
  const seenScopeKeys = new Map(); // khoá phạm vi -> dòng đầu tiên
  const priceConflicts = []; // cùng mã, cùng phạm vi mà khác giá: không nhập cả file (xem priceConflict.js)
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    if (!maHang) return; // dòng trống bỏ qua

    const maDiemApDungRaw = str(cell(col.MaDiemApDung));
    // Ô trống -> 'All' (KHÁC "Mã ST" của Push Sale — ở đây rỗng = mặc
    // định cả chuỗi là hành vi HỢP LÝ, không phải lỗi gõ thiếu, vì đây
    // là 1 CỜ phạm vi chứ không phải khoá chính phân biệt dòng).
    const maDiemApDung = maDiemApDungRaw || ALL_STORES_SENTINEL;
    const maDiemLoaiTru = str(cell(col.MaDiemLoaiTru)) || null;
    // apDungMart/apDungMinimart (bản mới 16/12/2026) — đọc THÔ ở đây
    // (chuẩn hoá "All"/validate làm ở routes/admin/forecastPostCampaigns.js,
    // mirror ĐÚNG cách maDiemApDung/maDiemLoaiTru đang xử lý) — KHÁC
    // maDiemApDung, Ô TRỐNG ở đây GIỮ NGUYÊN rỗng (KHÔNG mặc định
    // 'All') — rỗng = "trục Mart/Minimart KHÔNG kích hoạt", có nghĩa
    // khác hẳn "All" (= "kích hoạt, áp dụng CẢ Mart/Minimart").
    const apDungMart = str(cell(col.ApDungMart)) || null;
    const maDiemLoaiTruMart = str(cell(col.MaDiemLoaiTruMart)) || null;
    const apDungMinimart = str(cell(col.ApDungMinimart)) || null;
    const maDiemLoaiTruMinimart = str(cell(col.MaDiemLoaiTruMinimart)) || null;

    const scopeKey = [
      maHang.toUpperCase(),
      normalizeScopeListForDedup(maDiemApDung),
      normalizeScopeListForDedup(maDiemLoaiTru),
      (apDungMart || '').toUpperCase(),
      normalizeScopeListForDedup(maDiemLoaiTruMart),
      (apDungMinimart || '').toUpperCase(),
      normalizeScopeListForDedup(maDiemLoaiTruMinimart)
    ].join('\u0000');
    const content = { rowNumber };
    for (const key of Object.keys(TARGET_CONTENT_LABELS)) content[key] = cell(col[key]);
    const first = seenScopeKeys.get(scopeKey);
    if (first) {
      const diffs = describeRowDifferences(first, content, TARGET_CONTENT_LABELS);
      if (diffs) {
        priceConflicts.push(`Sheet "${TARGET_SHEET_NAME}": Mã hàng "${maHang}" ở dòng ${first.rowNumber} và dòng ${rowNumber} cùng phạm vi siêu thị nhưng khác nhau (${diffs})`);
        return;
      }
      rowErrors.push(`Sheet "${TARGET_SHEET_NAME}" dòng ${rowNumber}: Mã hàng "${maHang}" đã xuất hiện ở dòng khác, CÙNG phạm vi áp dụng (Mã điểm áp dụng/loại trừ, Áp dụng Mart/Minimart đều giống hệt) — trùng lặp thật, dòng này bị LOẠI TRỪ (không nhập). Nếu mã hàng này áp dụng cho phạm vi KHÁC (vd 1 dòng Mart, 1 dòng Minimart, hoặc danh sách Mã điểm khác), sửa lại đúng cột phạm vi cho khác nhau — sẽ được GIỮ LẠI cả 2 dòng, không bị loại trừ.`);
      return;
    }
    seenScopeKeys.set(scopeKey, content);

    rows.push({
      rowNumber,
      maHang,
      skuName: str(cell(col.SkuName)) || null,
      maDiemApDung,
      maDiemLoaiTru,
      apDungMart,
      maDiemLoaiTruMart,
      apDungMinimart,
      maDiemLoaiTruMinimart,
      giaBan: cell(col.GiaBan),
      giaKM: cell(col.GiaKM),
      schemeKM: str(cell(col.SchemeKM)) || null,
      maHangTangKem: str(cell(col.MaHangTangKem)) || null,
      // "HOT" (bản mới 21/12/2026, theo yêu cầu người dùng — "ra đúng
      // thông tin chuỗi ký tự khi nhập ở chỉ tiêu và ko tự đổi sang x") —
      // LƯU NGUYÊN VĂN chuỗi đã gõ (TRƯỚC ĐÂY ép thành boolean rồi LUÔN
      // hiện/xuất lại cố định là 'x', xoá mất nội dung admin đã gõ) — để
      // trống = null (không HOT).
      hot: str(cell(col.Hot)) || null,
      donViSanPham: str(cell(col.DonViSanPham)) || null
    });
  });

  return { rows, rowErrors, priceConflicts, missing: missingFields(TARGET_FIELDS, col) };
}

function buildTargetInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.skuName)}, ${sqlNStr(r.maDiemApDung)}, ${sqlNStrOrNull(r.maDiemLoaiTru)}, ${sqlNStrOrNull(r.apDungMart)}, ${sqlNStrOrNull(r.maDiemLoaiTruMart)}, ${sqlNStrOrNull(r.apDungMinimart)}, ${sqlNStrOrNull(r.maDiemLoaiTruMinimart)}, ${sqlNumOrNull(r.giaBan)}, ${sqlNumOrNull(r.giaKM)}, ${sqlNStrOrNull(r.schemeKM)}, ${sqlNStrOrNull(r.maHangTangKem)}, ${sqlNStrOrNull(r.hot)}, ${sqlNStrOrNull(r.donViSanPham)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingForecastPostTargets (CampaignId, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem, Hot, DonViSanPham, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_TARGET_SQL = `
IF OBJECT_ID('tempdb..#StagingForecastPostTargets') IS NOT NULL DROP TABLE #StagingForecastPostTargets;
CREATE TABLE #StagingForecastPostTargets (
  CampaignId             INT NOT NULL,
  MaHang                 NVARCHAR(50) NOT NULL,
  SkuName                NVARCHAR(300) NULL,
  MaDiemApDung           NVARCHAR(500) NOT NULL,
  MaDiemLoaiTru          NVARCHAR(500) NULL,
  ApDungMart             NVARCHAR(10) NULL,
  MaDiemLoaiTruMart      NVARCHAR(500) NULL,
  ApDungMinimart         NVARCHAR(10) NULL,
  MaDiemLoaiTruMinimart  NVARCHAR(500) NULL,
  GiaBan                 DECIMAL(18,2) NULL,
  GiaKM                  DECIMAL(18,2) NULL,
  SchemeKM               NVARCHAR(500) NULL,
  MaHangTangKem          NVARCHAR(50) NULL,
  Hot                    NVARCHAR(50) NULL,
  DonViSanPham           NVARCHAR(50) NULL,
  ImportedBy             NVARCHAR(50) NULL
);`;

// ON MaHang + ĐỦ 6 cột phạm vi (bản 21/12/2026, theo yêu cầu người dùng
// — "mã trùng nhau nhưng áp dụng Mart/Minimart khác nhau phải giữ
// nguyên") — TRƯỚC ĐÂY khớp CHỈ theo (CampaignId, MaHang) vì
// dwh.ForecastPostTargets lúc đó RÀNG BUỘC đúng 1 dòng/mã hàng (UNIQUE
// constraint cũ, nay đã BỎ — xem dwh/schema.sql) — giờ 1 mã hàng CÓ THỂ
// có nhiều dòng khác phạm vi, nên khoá khớp PHẢI gồm ĐỦ cả
// phạm vi, nếu không 2 dòng Mart/Minimart cùng mã hàng trong staging sẽ
// cùng khớp 1 dòng CSDL cũ, gây lỗi MERGE "UPDATE/DELETE cùng 1 dòng 2
// lần" hoặc ghi đè nhầm dòng của phạm vi KHÁC. Dùng ISNULL(...,N'') cho
// 4 cột CÓ THỂ NULL (so sánh NULL=NULL luôn ra UNKNOWN trong SQL, không
// coi là khớp) — admin nhập lại ĐÚNG mã hàng + ĐÚNG phạm vi y hệt dòng
// cũ (kể cả khi cả 2 đều để trống) vẫn phải UPDATE đúng dòng đó, không
// tạo dòng mới trùng lặp.
const MERGE_TARGET_SQL = `
MERGE dwh.ForecastPostTargets AS target
USING #StagingForecastPostTargets AS src
  ON target.CampaignId = src.CampaignId AND target.MaHang = src.MaHang
     AND target.MaDiemApDung = src.MaDiemApDung
     AND ISNULL(target.MaDiemLoaiTru, N'') = ISNULL(src.MaDiemLoaiTru, N'')
     AND ISNULL(target.ApDungMart, N'') = ISNULL(src.ApDungMart, N'')
     AND ISNULL(target.MaDiemLoaiTruMart, N'') = ISNULL(src.MaDiemLoaiTruMart, N'')
     AND ISNULL(target.ApDungMinimart, N'') = ISNULL(src.ApDungMinimart, N'')
     AND ISNULL(target.MaDiemLoaiTruMinimart, N'') = ISNULL(src.MaDiemLoaiTruMinimart, N'')
WHEN MATCHED THEN
  UPDATE SET
    SkuName = src.SkuName,
    GiaBan = src.GiaBan, GiaKM = src.GiaKM, SchemeKM = src.SchemeKM, MaHangTangKem = src.MaHangTangKem,
    Hot = src.Hot, DonViSanPham = src.DonViSanPham,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem, Hot, DonViSanPham, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaHang, src.SkuName, src.MaDiemApDung, src.MaDiemLoaiTru, src.ApDungMart, src.MaDiemLoaiTruMart, src.ApDungMinimart, src.MaDiemLoaiTruMinimart, src.GiaBan, src.GiaKM, src.SchemeKM, src.MaHangTangKem, src.Hot, src.DonViSanPham, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

// writeTargetBatches — PHẦN GHI THẬT, nhận 1 TRANSACTION ĐÃ `begin()` SẴN
// (không tự begin/commit/rollback) — CHỈ gọi từ upsertForecastPostBoth()
// (xem chú thích đầy đủ ở đó). TRƯỚC ĐÂY (SỬA LỖI THẬT phát hiện qua review
// độc lập) có thêm 1 hàm `upsertForecastPostTargets()` RIÊNG tự mở
// transaction của chính nó, gọi `Promise.all` song song với
// `upsertForecastPostPricing()` cũng tự mở transaction riêng — Targets ghi
// xong/COMMIT trước khi biết Pricing có lỗi hay không, nên 1 file lỗi ở
// sheet Pricing vẫn để lại Targets đã ghi "nửa chừng", trái với đúng ý đồ
// code — "không ghi gì nếu còn lỗi". Đã BỎ 2 hàm standalone đó (không còn
// nơi nào gọi sau khi route chuyển hẳn sang upsertForecastPostBoth()).
async function writeTargetBatches(tx, campaignId, rows, importedBy) {
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_BATCH) {
    const chunk = rows.slice(i, i + ROWS_PER_BATCH);
    const setupSql = [CREATE_STAGING_TARGET_SQL, ...buildTargetInsertBatches(campaignId, chunk, importedBy)].join('\n');
    const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_TARGET_SQL].join('\n'));
    const actions = mergeResult.recordset.map(r => r.Action);
    inserted += actions.filter(a => a === 'INSERT').length;
    updated += actions.filter(a => a === 'UPDATE').length;
  }
  return { inserted, updated };
}

// ============================================================================
// PHẦN 2 — Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (dwh.ForecastPostPricing, sheet
// "Chi tiet sieu thi")
// ============================================================================

// ApDungMart..MaDiemLoaiTruMinimart (bản mới 16/12/2026) — mirror Y HỆT
// TARGET_FIELDS ở trên (xem chú thích đầy đủ tại đó), chỉ khác tên 2 cột
// "loại trừ" theo đúng quy ước "Mã ST..." đã dùng ở sheet này.
const PRICING_FIELDS = [
  { key: 'MaDiem', label: 'Mã ST' },
  { key: 'MaDiemLoaiTru', label: 'Mã ST loại trừ' },
  { key: 'ApDungMart', label: 'Áp dụng Mart' },
  { key: 'MaDiemLoaiTruMart', label: 'Mã ST loại trừ Mart' },
  { key: 'ApDungMinimart', label: 'Áp dụng Minimart' },
  { key: 'MaDiemLoaiTruMinimart', label: 'Mã ST loại trừ Minimart' },
  { key: 'MaHang', label: 'Mã hàng' },
  { key: 'GiaBan', label: 'Giá bán' },
  { key: 'GiaKM', label: 'Giá KM' },
  { key: 'SchemeKM', label: 'Scheme KM' },
  { key: 'MaHangTangKem', label: 'Mã hàng tặng kèm' }
];

const PRICING_CONTENT_LABELS = Object.fromEntries(PRICING_FIELDS.filter(f => f.key !== 'MaHang' && !SCOPE_KEYS.has(f.key)).map(f => [f.key, f.label]));

// ĐÍNH CHÍNH 16/12/2026 — ví dụ dòng 2 TRƯỚC ĐÂY ghi "Mã ST loại trừ" =
// "10041, 10061" (mã KHO 5 số — tuy hệ thống VẪN tự nội suy đúng được qua
// resolveScopeList(), nhưng dễ gây hiểu nhầm giống lỗi đã phát hiện ở
// sheet "Ma hang" — xem TARGET_EXAMPLE_ROWS) — đổi sang đúng khuôn MÃ
// ĐIỂM 3 SỐ cho nhất quán + dễ hiểu. Dòng 4 (mới) minh hoạ 4 cột
// Mart/Minimart.
const PRICING_EXAMPLE_ROWS = [
  ['All', '', '', '', '', '', '1002320095', 40000, 29900, 'Mua 1 tặng 1', ''],
  ['All', '004, 006', '', '', '', '', '1002330088', 60000, 45900, 'Giảm giá trực tiếp', ''],
  ['004', '', '', '', '', '', '1002317069', 175000, 157900, 'Giảm giá trực tiếp', ''],
  // Ví dụ: CHỈ áp dụng cho các điểm MINIMART (để trống "Áp dụng Mart").
  ['All', '', '', '', 'All', '', '1002305512', 25000, 19900, 'Giảm giá trực tiếp', '']
];

const PRICING_GUIDE_LINES = [
  'XOÁ 4 dòng ví dụ trước khi nhập — chỉ giữ lại để minh hoạ đúng khuôn cột.',
  '"Mã ST" = "All" (giá/scheme giống nhau TOÀN CHUỖI, hoặc TOÀN CHUỖI TRỪ vài điểm — xem "Mã ST loại trừ" bên dưới) hoặc 1 Mã Điểm cụ thể (etl.DiemStkMapping.MaDiem, mã 3 số, xem "Ánh xạ Điểm - STK_ID") — gõ nhầm mã kho (STK_ID, 5 số) hệ thống tự nội suy về đúng Mã Điểm, nhưng NÊN gõ đúng Mã Điểm 3 số ngay từ đầu (1 Mã Điểm có thể gồm NHIỀU mã kho).',
  '"Mã ST loại trừ" — CHỈ có tác dụng khi "Mã ST" đang là "All" — gõ danh sách Mã Điểm (3 số, vd "004, 006") cách nhau dấu phẩy = áp dụng giá/scheme này cho TẤT CẢ siêu thị TRỪ những điểm này (dùng khi áp dụng cho phần lớn siêu thị, chỉ loại trừ 1 vài điểm — khỏi phải gõ hết từng điểm còn lại). KHÔNG được vừa điền "Mã ST" cụ thể vừa điền "Mã ST loại trừ" cho CÙNG 1 dòng — hệ thống sẽ báo lỗi.',
  '"Áp dụng Mart"/"Áp dụng Minimart" (bản mới 16/12/2026) — LỚP LỌC THÊM theo LOẠI CHUỖI (etl.DiemStkMapping.LoaiChuoi), GIAO (AND) với "Mã ST"/"Mã ST loại trừ" ở trên — để trống CẢ 2 ô = KHÔNG lọc thêm gì. Gõ "All" vào 1 trong 2 ô (hoặc cả 2) = CHỈ áp dụng các Mã Điểm thuộc ĐÚNG loại chuỗi đã gõ "All" (vd dòng ví dụ cuối: "Áp dụng Minimart"="All", để trống "Áp dụng Mart" = CHỈ áp dụng các điểm MINIMART). KHÔNG được dùng CÙNG với "Mã ST" cụ thể (không phải "All") trên CÙNG 1 dòng — hệ thống sẽ báo lỗi.',
  '"Mã ST loại trừ Mart"/"Mã ST loại trừ Minimart" — CHỈ có tác dụng khi "Áp dụng Mart"/"Áp dụng Minimart" tương ứng đang = "All" — gõ danh sách Mã Điểm (3 số) cách nhau dấu phẩy để loại thêm vài điểm cụ thể KHỎI trục đó.',
  '"Mã hàng" = SKU_CODE như sheet "Ma hang" — 1 dòng/(Mã ST, Mã hàng).',
  'Cùng mã hàng, CÙNG 1 siêu thị mà khai 2 giá khác nhau thì hệ thống báo lỗi và KHÔNG nhập cả file. Khác siêu thị thì giá khác nhau vẫn nhập bình thường.',
  '"Giá bán"/"Giá KM"/"Scheme KM" nhập tay TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 (giai đoạn lập kế hoạch) — báo cáo CHỈ hiển thị, không đọc ngược từ DSMART16.',
  '"Mã hàng tặng kèm" (tuỳ chọn) — dùng cho scheme kiểu "Mua 1 tặng 1 [mã khác]" — để trống nếu scheme không tặng kèm mã khác (vd giảm giá trực tiếp).',
  'KHÔNG cần nhập "Tên NCC"/"Tên hàng"/"ĐVT" — báo cáo TỰ lấy từ danh mục nguồn (SKU_DEF/SUPPLIER) theo đúng Mã hàng.'
];

function normalizeMaDiem(raw) {
  const v = raw != null ? String(raw).trim() : '';
  if (v.toUpperCase() === ALL_STORES_SENTINEL) return ALL_STORES_SENTINEL;
  return v;
}

// parsePricingSheet — nhận SHEET (đã lấy đúng tên "Chi tiet sieu thi" từ
// workbook, xem parseForecastPostFile()).
function parsePricingSheet(sheet) {
  checkRowLimit(sheet, PRICING_SHEET_NAME);
  const { col } = readHeaders(sheet, PRICING_FIELDS);
  if (col.MaHang === -1) throw new Error(`Sheet "${PRICING_SHEET_NAME}" thiếu cột bắt buộc "Mã hàng"`);
  // col.MaDiem === -1 (thiếu cột "Mã ST") PHẢI báo lỗi rõ ràng — SỬA LỖI
  // THẬT phát hiện qua review độc lập: thiếu kiểm tra này trước đây khiến
  // cell(col.MaDiem) luôn trả `null`, normalizeMaDiem(null) || ALL_STORES_SENTINEL
  // ÂM THẦM coi MỌI dòng là "All" (áp dụng cả chuỗi) thay vì báo lỗi rõ —
  // nguy hiểm vì Pricing là GIÁ TRỊ THẬT khác nhau theo từng điểm.
  if (col.MaDiem === -1) throw new Error(`Sheet "${PRICING_SHEET_NAME}" thiếu cột bắt buộc "Mã ST"`);
  // Thiếu HẲN 1 cột "Chỉ tiêu" khỏi dòng 1 (col.X === -1) PHẢI báo lỗi rõ
  // ràng — ĐÚNG lớp lỗi vừa sửa ở parseTargetSheet() (xem chú thích đầy đủ
  // ở đó) — KHÔNG được âm thầm coi "thiếu cột" là "mọi dòng để trống đúng
  // ô đó" rồi ghi NULL đè lên dữ liệu đã nhập trước đó qua MERGE UPDATE.
  // Cột phạm vi là khoá của dòng nên bắt buộc có; cột khác thiếu thì giữ giá trị cũ (importPlan.js).
  const missingHeaders = PRICING_FIELDS.filter(f => SCOPE_KEYS.has(f.key) && col[f.key] === -1).map(f => f.label);
  if (missingHeaders.length) {
    throw new Error(`Sheet "${PRICING_SHEET_NAME}" thiếu cột "${missingHeaders.join('", "')}" — có thể đang dùng file mẫu CŨ, tải lại đúng file HIỆN TẠI (nút "Xuất Excel" trên trang, hoặc "Tải file mẫu" nếu nhập mới) rồi điền tiếp, KHÔNG xoá cột nào có sẵn trong file`);
  }

  const rows = [];
  const rowErrors = [];
  // seenScopeKeys (SỬA LỖI THẬT, 21/12/2026, phát hiện qua người dùng báo
  // cáo "mã hàng điền rất nhiều minimart nhưng ra chi tiết minimart lại
  // có ít mã" — đối chiếu file upload thật: 113/115 mã hàng Minimart bị
  // LOẠI do khoá `seenInFile` CŨ chỉ gồm (maHang, maDiem) — KHÔNG xét 4
  // cột Áp dụng/loại trừ Mart/Minimart. Khi "Mã ST" để trống (mặc định
  // ALL_STORES_SENTINEL) cho CẢ 2 dòng của 1 mã hàng (1 dòng chỉ Mart, 1
  // dòng chỉ Minimart — CHỈ khác nhau ở "Áp dụng Mart"/"Áp dụng
  // Minimart"), khoá CŨ trùng y hệt nhau -> dòng Minimart (đọc SAU dòng
  // Mart trong file) bị LOẠI OAN là "trùng lặp", dù đây là nghiệp vụ hợp
  // lệ (1 mã hàng CÓ THỂ áp dụng giá/KM khác nhau cho Mart/Minimart) —
  // ĐÚNG lớp lỗi "mã hàng áp dụng Mart/Minimart bị coi trùng lặp sai" đã
  // sửa cho parseTargetSheet() ở trên (seenScopeKeys, bản 21/12/2026) —
  // Pricing khi đó LẠI BỊ BỎ SÓT không sửa theo. Nay mirror ĐÚNG 6 thành
  // phần "Phạm vi" của Targets (Mã ST áp dụng/loại trừ + Áp dụng/loại trừ
  // Mart + Áp dụng/loại trừ Minimart) — CHỈ khi CẢ 6 giống hệt nhau mới
  // coi là trùng lặp THẬT.
  const seenScopeKeys = new Map(); // khoá phạm vi -> dòng đầu tiên
  const priceConflicts = []; // cùng mã, cùng phạm vi mà khác giá: không nhập cả file (xem priceConflict.js)
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    if (!maHang) return; // dòng trống bỏ qua
    const maDiem = normalizeMaDiem(cell(col.MaDiem)) || ALL_STORES_SENTINEL;
    // "Mã ST loại trừ" đọc thô ở đây — VALIDATE (có phải "All"/khớp đúng
    // mix-error/nội suy mã kho) làm ở routes/admin/forecastPostCampaigns.js,
    // mirror ĐÚNG cách Targets.maDiemLoaiTru đang xử lý.
    const maDiemLoaiTru = str(cell(col.MaDiemLoaiTru)) || null;
    // apDungMart..maDiemLoaiTruMinimart (bản mới 16/12/2026) — mirror
    // ĐÚNG parseTargetSheet() (xem chú thích đầy đủ tại đó).
    const apDungMart = str(cell(col.ApDungMart)) || null;
    const maDiemLoaiTruMart = str(cell(col.MaDiemLoaiTruMart)) || null;
    const apDungMinimart = str(cell(col.ApDungMinimart)) || null;
    const maDiemLoaiTruMinimart = str(cell(col.MaDiemLoaiTruMinimart)) || null;

    const scopeKey = [
      maHang.toUpperCase(),
      // maDiem.toUpperCase() — KHÔNG qua normalizeScopeListForDedup() như
      // maDiemLoaiTru/maDiemLoaiTruMart/maDiemLoaiTruMinimart bên dưới —
      // "Mã ST" (khác "Mã điểm áp dụng" của Targets) LUÔN là 1 MÃ ĐƠN,
      // không phải danh sách cách dấu phẩy, nên KHÔNG cần sắp xếp lại
      // danh sách để so sánh (normalizeScopeListForDedup() sẽ tách theo
      // dấu phẩy, sai ý nghĩa nếu áp cho 1 mã đơn).
      maDiem.toUpperCase(),
      normalizeScopeListForDedup(maDiemLoaiTru),
      (apDungMart || '').toUpperCase(),
      normalizeScopeListForDedup(maDiemLoaiTruMart),
      (apDungMinimart || '').toUpperCase(),
      normalizeScopeListForDedup(maDiemLoaiTruMinimart)
    ].join('\u0000');
    const content = { rowNumber };
    for (const key of Object.keys(PRICING_CONTENT_LABELS)) content[key] = cell(col[key]);
    const first = seenScopeKeys.get(scopeKey);
    if (first) {
      const diffs = describeRowDifferences(first, content, PRICING_CONTENT_LABELS);
      if (diffs) {
        priceConflicts.push(`Sheet "${PRICING_SHEET_NAME}": Mã hàng "${maHang}" ở dòng ${first.rowNumber} và dòng ${rowNumber} cùng phạm vi siêu thị nhưng khác nhau (${diffs})`);
        return;
      }
      rowErrors.push(`Sheet "${PRICING_SHEET_NAME}" dòng ${rowNumber}: Mã hàng "${maHang}" đã xuất hiện ở dòng khác, CÙNG phạm vi áp dụng (Mã ST/Mã ST loại trừ, Áp dụng Mart/Minimart đều giống hệt) — trùng lặp thật, dòng này bị LOẠI TRỪ (không nhập). Nếu mã hàng này áp dụng cho phạm vi KHÁC (vd 1 dòng Mart, 1 dòng Minimart, hoặc Mã ST khác), sửa lại đúng cột phạm vi cho khác nhau — sẽ được GIỮ LẠI cả 2 dòng, không bị loại trừ.`);
      return;
    }
    seenScopeKeys.set(scopeKey, content);

    rows.push({
      rowNumber,
      maHang,
      maDiem,
      maDiemLoaiTru,
      apDungMart,
      maDiemLoaiTruMart,
      apDungMinimart,
      maDiemLoaiTruMinimart,
      giaBan: cell(col.GiaBan),
      giaKM: cell(col.GiaKM),
      schemeKM: str(cell(col.SchemeKM)) || null,
      maHangTangKem: str(cell(col.MaHangTangKem)) || null
    });
  });

  return { rows, rowErrors, priceConflicts, missing: missingFields(PRICING_FIELDS, col) };
}

function buildPricingInsertBatches(campaignId, rows, importedBy) {
  const batches = [];
  for (let i = 0; i < rows.length; i += INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${campaignId}, ${sqlNStr(r.maDiem)}, ${sqlNStrOrNull(r.maDiemLoaiTru)}, ${sqlNStrOrNull(r.apDungMart)}, ${sqlNStrOrNull(r.maDiemLoaiTruMart)}, ${sqlNStrOrNull(r.apDungMinimart)}, ${sqlNStrOrNull(r.maDiemLoaiTruMinimart)}, ${sqlNStr(r.maHang)}, ${sqlNumOrNull(r.giaBan)}, ${sqlNumOrNull(r.giaKM)}, ${sqlNStrOrNull(r.schemeKM)}, ${sqlNStrOrNull(r.maHangTangKem)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
    batches.push(`INSERT INTO #StagingForecastPostPricing (CampaignId, MaDiem, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedBy) VALUES\n${values};`);
  }
  return batches;
}

const CREATE_STAGING_PRICING_SQL = `
IF OBJECT_ID('tempdb..#StagingForecastPostPricing') IS NOT NULL DROP TABLE #StagingForecastPostPricing;
CREATE TABLE #StagingForecastPostPricing (
  CampaignId             INT NOT NULL,
  MaDiem                 NVARCHAR(10) NOT NULL,
  MaDiemLoaiTru          NVARCHAR(500) NULL,
  ApDungMart             NVARCHAR(10) NULL,
  MaDiemLoaiTruMart      NVARCHAR(500) NULL,
  ApDungMinimart         NVARCHAR(10) NULL,
  MaDiemLoaiTruMinimart  NVARCHAR(500) NULL,
  MaHang                 NVARCHAR(50) NOT NULL,
  GiaBan                 DECIMAL(18,2) NULL,
  GiaKM                  DECIMAL(18,2) NULL,
  SchemeKM               NVARCHAR(500) NULL,
  MaHangTangKem          NVARCHAR(50) NULL,
  ImportedBy             NVARCHAR(50) NULL
);`;

const MERGE_PRICING_SQL = `
MERGE dwh.ForecastPostPricing AS target
USING #StagingForecastPostPricing AS src
  ON target.CampaignId = src.CampaignId AND target.MaDiem = src.MaDiem AND target.MaHang = src.MaHang
     AND ISNULL(target.MaDiemLoaiTru, N'') = ISNULL(src.MaDiemLoaiTru, N'')
     AND ISNULL(target.ApDungMart, N'') = ISNULL(src.ApDungMart, N'')
     AND ISNULL(target.MaDiemLoaiTruMart, N'') = ISNULL(src.MaDiemLoaiTruMart, N'')
     AND ISNULL(target.ApDungMinimart, N'') = ISNULL(src.ApDungMinimart, N'')
     AND ISNULL(target.MaDiemLoaiTruMinimart, N'') = ISNULL(src.MaDiemLoaiTruMinimart, N'')
WHEN MATCHED THEN
  UPDATE SET
    MaDiemLoaiTru = src.MaDiemLoaiTru,
    ApDungMart = src.ApDungMart, MaDiemLoaiTruMart = src.MaDiemLoaiTruMart,
    ApDungMinimart = src.ApDungMinimart, MaDiemLoaiTruMinimart = src.MaDiemLoaiTruMinimart,
    GiaBan = src.GiaBan, GiaKM = src.GiaKM, SchemeKM = src.SchemeKM, MaHangTangKem = src.MaHangTangKem,
    ImportedAt = SYSUTCDATETIME(), ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (CampaignId, MaDiem, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedAt, ImportedBy)
  VALUES (src.CampaignId, src.MaDiem, src.MaDiemLoaiTru, src.ApDungMart, src.MaDiemLoaiTruMart, src.ApDungMinimart, src.MaDiemLoaiTruMinimart, src.MaHang, src.GiaBan, src.GiaKM, src.SchemeKM, src.MaHangTangKem, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

// writePricingBatches — mirror ĐÚNG writeTargetBatches() (xem chú thích đầy
// đủ ở đó) — nhận 1 transaction ĐÃ begin() sẵn, không tự begin/commit/rollback.
async function writePricingBatches(tx, campaignId, rows, importedBy) {
  let inserted = 0, updated = 0;
  for (let i = 0; i < rows.length; i += ROWS_PER_BATCH) {
    const chunk = rows.slice(i, i + ROWS_PER_BATCH);
    const setupSql = [CREATE_STAGING_PRICING_SQL, ...buildPricingInsertBatches(campaignId, chunk, importedBy)].join('\n');
    const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_PRICING_SQL].join('\n'));
    const actions = mergeResult.recordset.map(r => r.Action);
    inserted += actions.filter(a => a === 'INSERT').length;
    updated += actions.filter(a => a === 'UPDATE').length;
  }
  return { inserted, updated };
}

// upsertForecastPostBoth — 1 TRANSACTION DUY NHẤT bọc CẢ 2 bảng (SỬA LỖI
// THẬT phát hiện qua review độc lập — xem chú thích đầy đủ ở
// writeTargetBatches()) — dùng cho route nhập file GỘP
// (POST /:id/import): hoặc CẢ Targets lẫn Pricing cùng ghi thành công, hoặc
// KHÔNG ghi gì cả (rollback cả 2) nếu BẤT KỲ bước nào lỗi.
// oldTargets/oldPricing: dòng cũ phải xoá khi chọn "Thay toàn bộ".
async function upsertForecastPostBoth(pool, campaignId, targetRows, pricingRows, importedBy, { oldTargets = [], oldPricing = [] } = {}) {
  if (!targetRows.length && !pricingRows.length) {
    return { targets: { inserted: 0, updated: 0 }, pricing: { inserted: 0, updated: 0 } };
  }
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    // sp_getapplock (SỬA LỖI THẬT phát hiện qua review độc lập vòng 8) —
    // dwh/schema.sql đã BỎ HẲN UNIQUE constraint trên ForecastPostTargets
    // (xem chú thích đầy đủ ở đó — rủi ro vượt giới hạn độ dài khoá index
    // với cột NVARCHAR(500)), nên KHÔNG còn tầng nào ở CSDL chặn 2 request
    // ghi ĐỒNG THỜI cho CÙNG 1 campaign tạo ra dòng trùng phạm vi thật
    // (dedup ở route admin chỉ xét trong ĐÚNG 1 request, không thấy được
    // request kia đang chạy song song — MERGE dưới READ COMMITTED mặc định
    // không tự loại race này). Khoá ĐỘC QUYỀN theo đúng campaignId (khoá
    // tên khác nhau cho campaign khác nhau, campaign khác vẫn nhập song
    // song bình thường) — request thứ 2 cho CÙNG campaign phải ĐỢI request
    // thứ 1 commit/rollback xong rồi mới được chạy MERGE, loại hẳn race
    // condition thay vì chỉ "hiếm khi xảy ra".
    const lockResult = await new sql.Request(tx)
      .input('resource', sql.NVarChar(100), `ForecastPostImport_${campaignId}`)
      .query("DECLARE @r INT; EXEC @r = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 30000; SELECT @r AS ReturnCode;");
    // Chống dòng rỗng (SỬA LỖI THẬT qua review độc lập vòng 9) — đọc thẳng
    // `recordset[0]` không kiểm tra có dòng hay không sẽ NÉM TypeError thô
    // ("Cannot read properties of undefined") nếu driver/SQL Server trả về
    // recordset rỗng (vd quirk hiếm của driver) — che mất đúng thông báo
    // lỗi RÕ RÀNG bên dưới, khó debug hơn hẳn.
    const lockCode = (lockResult.recordset && lockResult.recordset.length) ? lockResult.recordset[0].ReturnCode : -999;
    if (lockCode < 0) {
      throw new Error(`Không lấy được khoá nhập liệu cho chiến dịch ${campaignId} (mã lỗi sp_getapplock: ${lockCode}) — có thể đang có 1 lượt nhập file khác cho ĐÚNG chiến dịch này chạy quá lâu, thử lại sau.`);
    }
    const targets = targetRows.length ? await writeTargetBatches(tx, campaignId, targetRows, importedBy) : { inserted: 0, updated: 0 };
    const pricing = pricingRows.length ? await writePricingBatches(tx, campaignId, pricingRows, importedBy) : { inserted: 0, updated: 0 };
    await deleteByIds(() => new sql.Request(tx), 'dwh.ForecastPostTargets', oldTargets);
    await deleteByIds(() => new sql.Request(tx), 'dwh.ForecastPostPricing', oldPricing);
    await tx.commit();
    return { targets, pricing };
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// ============================================================================
// PHẦN 3 — File GỘP (1 workbook, 2 sheet "Ma hang"/"Chi tiet sieu thi")
// ============================================================================

// parseForecastPostFile — đọc 1 workbook, lấy ĐÚNG TÊN 2 sheet (không phụ
// thuộc thứ tự tab). Thiếu CẢ 2 sheet -> lỗi rõ ràng (nhiều khả năng gõ sai
// tên tab/tải nhầm file khác). Thiếu 1 trong 2 -> coi phần đó là "không có
// gì để nhập" (rows rỗng), KHÔNG lỗi — cho phép chỉ sửa đúng 1 loại Chỉ
// tiêu mỗi lượt mà không bắt buộc giữ cả 2 sheet.
// findSheetByName — SỬA LỖI THẬT phát hiện qua review độc lập:
// `workbook.getWorksheet(name)` so khớp CHÍNH XÁC từng ký tự — gõ/đổi tên
// tab lệch dù chỉ 1 dấu cách/hoa-thường (dễ xảy ra khi sửa tay trong Excel)
// khiến hàm trả `undefined`, bị hiểu NHẦM thành "sheet để trống có chủ ý"
// (0 dòng, KHÔNG báo lỗi) thay vì "gõ sai tên tab" — admin tưởng đã nhập
// xong nhưng dữ liệu sheet đó ÂM THẦM không được ghi. So khớp sau khi TRIM
// khoảng trắng + KHÔNG phân biệt hoa/thường, khoan dung hơn gõ tay.
// normalizeSheetName — bỏ dấu tiếng Việt (NFD + xoá combining mark) NGOÀI
// trim+hoa/thường — SỬA LỖI THẬT phát hiện qua review độc lập: tên hằng số
// TARGET_SHEET_NAME="Ma hang" KHÔNG dấu, nhưng admin rất dễ gõ/đổi tên tab
// CÓ dấu ("Mã hàng", đúng chữ hiển thị ở phần giải thích trên trang) khi
// sửa tay trong Excel — nếu chỉ so khớp hoa/thường vẫn bỏ sót trường hợp
// này, lặp lại ĐÚNG lỗi "âm thầm coi là sheet rỗng" đang sửa.
function normalizeSheetName(name) {
  return name.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
}

function findSheetByName(workbook, expectedName) {
  const target = normalizeSheetName(expectedName);
  return workbook.worksheets.find(ws => normalizeSheetName(ws.name) === target) || null;
}

async function parseForecastPostFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const targetSheet = findSheetByName(workbook, TARGET_SHEET_NAME);
  const pricingSheet = findSheetByName(workbook, PRICING_SHEET_NAME);
  if (!targetSheet && !pricingSheet) {
    throw new Error(`File không có sheet nào tên "${TARGET_SHEET_NAME}" hoặc "${PRICING_SHEET_NAME}" — tải lại đúng file mẫu rồi điền tiếp, KHÔNG đổi tên tab.`);
  }
  return {
    targets: targetSheet ? parseTargetSheet(targetSheet) : { rows: [], rowErrors: [], priceConflicts: [], missing: [] },
    pricing: pricingSheet ? parsePricingSheet(pricingSheet) : { rows: [], rowErrors: [], priceConflicts: [], missing: [] }
  };
}

function addDataSheet(workbook, sheetName, fields, dataRows) {
  const sheet = workbook.addWorksheet(sheetName);
  const headerRow = sheet.addRow(fields.map(f => f.label));
  headerRow.font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((col) => { col.width = 22; });
  return sheet;
}

function addGuideSheet(workbook) {
  const guideSheet = workbook.addWorksheet('Hướng dẫn');
  guideSheet.getColumn(1).width = 100;
  const addSectionTitle = (title) => { const r = guideSheet.addRow([title]); r.font = { bold: true }; };
  addSectionTitle(`Sheet "${TARGET_SHEET_NAME}" — Chỉ tiêu Mã hàng`);
  for (const line of TARGET_GUIDE_LINES) guideSheet.addRow([line]);
  guideSheet.addRow(['']);
  addSectionTitle(`Sheet "${PRICING_SHEET_NAME}" — Giá/Scheme KM`);
  for (const line of PRICING_GUIDE_LINES) guideSheet.addRow([line]);
}

// buildForecastPostTemplate — 1 file DUY NHẤT (theo yêu cầu người dùng —
// "gộp 2 file mẫu thành 1 file cho tiện, điểm chung là mã hàng với các
// điểm siêu thị áp dụng") thay cho 2 file riêng trước đây — vẫn 2 sheet dữ
// liệu TÁCH BIỆT (không gộp chung 1 bảng, xem chú thích đầu file) + 1
// sheet "Hướng dẫn" chung.
async function buildForecastPostTemplate() {
  const workbook = new ExcelJS.Workbook();
  addDataSheet(workbook, TARGET_SHEET_NAME, TARGET_FIELDS, TARGET_EXAMPLE_ROWS);
  addDataSheet(workbook, PRICING_SHEET_NAME, PRICING_FIELDS, PRICING_EXAMPLE_ROWS);
  addGuideSheet(workbook);
  return workbook.xlsx.writeBuffer();
}

// buildForecastPostExport — xuất dữ liệu HIỆN CÓ của 1 chiến dịch, GỘP
// CHUNG 1 file (đồng bộ với file mẫu/file nhập — admin tải về sửa tiếp rồi
// nhập lại ĐÚNG khuôn, không cần đổi tên tab).
async function buildForecastPostExport(targetRows, pricingRows) {
  const workbook = new ExcelJS.Workbook();
  addDataSheet(workbook, TARGET_SHEET_NAME, TARGET_FIELDS,
    targetRows.map(r => [
      r.maHang, r.skuName, r.maDiemApDung, r.maDiemLoaiTru,
      r.apDungMart, r.maDiemLoaiTruMart, r.apDungMinimart, r.maDiemLoaiTruMinimart,
      r.giaBan, r.giaKM, r.schemeKM, r.maHangTangKem, r.hot || '', r.donViSanPham
    ]));
  addDataSheet(workbook, PRICING_SHEET_NAME, PRICING_FIELDS,
    pricingRows.map(r => [
      r.maDiem, r.maDiemLoaiTru,
      r.apDungMart, r.maDiemLoaiTruMart, r.apDungMinimart, r.maDiemLoaiTruMinimart,
      r.maHang, r.giaBan, r.giaKM, r.schemeKM, r.maHangTangKem
    ]));
  return workbook.xlsx.writeBuffer();
}

module.exports = {
  PRICE_LABELS,
  ALL_STORES_SENTINEL, TARGET_SHEET_NAME, PRICING_SHEET_NAME,
  parseForecastPostFile,
  upsertForecastPostBoth,
  buildForecastPostTemplate, buildForecastPostExport,
  normalizeMaDiem, normalizeScopeListForDedup, canonicalizeScopeListForStorage
};
