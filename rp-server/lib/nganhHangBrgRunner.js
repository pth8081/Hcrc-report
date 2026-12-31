// lib/nganhHangBrgRunner.js — SourceType='nganhHangBrg': định dạng cho 2
// báo cáo "Doanh thu theo ngành hàng" (`bc-doanh-thu-nganhhang`) và "Doanh
// thu theo ngành hàng (LDTD)" (`bc-doanh-thu-nganhhang-ldtd`).
// `targetDomain` lấy từ `definition.targetDomain` (MỖI báo cáo 1 domain
// Chỉ tiêu RIÊNG — `sales-targets-nganhhang-dt`/
// `sales-targets-nganhhang-dt-ldtd`).
//
// RIÊNG so với định dạng CŨ của báo cáo gốc (SourceType='composite', xem
// lib/compositeReportRunner.js) vì CHIA 3 KHỐI LẶP LẠI "Toàn hệ thống BRG" /
// "LFL" / "NSO" từ CÙNG 1 lần đọc domain — composite chỉ ghép ĐÚNG 1 dòng/
// entityCode, không tự nhân bản theo nhóm siêu thị, nên viết runner RIÊNG
// (mirror lib/purchaseOrderRunner.js: dedicated runner cho báo cáo có hình
// dạng đặc thù, TÁI DÙNG các hàm đọc/gộp dữ liệu đã có ở
// lib/compositeReportRunner.js, KHÔNG viết lại logic đọc dwh.ReportFacts).
// Báo cáo "Nhập hàng theo ngành hàng" (`bc-nhap-hang-nganhhang`) KHÔNG đổi
// — giữ nguyên SourceType='composite' cũ, không có khái niệm Lãi gộp/hàng
// hỏng hủy/Bán lẻ-Bán buôn cho nhập hàng.
//
// 3 KHỐI:
//   - "Toàn hệ thống BRG" — CỘNG DỒN MỌI siêu thị (không lọc gì).
//   - "LFL" ("Like For Like", siêu thị ỔN ĐỊNH) — siêu thị KHÔNG có trong
//     danh sách "Siêu thị NSO" (etl.NsoStores, xem lib/nsoStores.js).
//   - "NSO" ("New Store Opening", siêu thị MỚI MỞ) — siêu thị CÓ trong
//     danh sách đó.
// Phân loại qua STK_ID (dimension của domain doanh thu) -> mã Điểm (qua
// "Ánh xạ Điểm - STK_ID", lib/diemStkMapping.js:buildStkIdLookup()) -> đối
// chiếu danh sách NSO. STK_ID KHÔNG tra được mã Điểm (chưa khai ánh xạ) MẶC
// ĐỊNH rơi vào khối LFL (an toàn hơn loại hẳn khỏi cả 2 khối con, dù vẫn
// luôn có trong khối "Toàn hệ thống BRG").
//
// BẢN 9.68 (theo yêu cầu người dùng — "trong báo cáo doanh thu có phần bán
// buôn ấy... bạn xử lý tiếp báo cáo doanh thu theo ngành hàng ldtd và hcrc
// đi nhé") — 3 THAY ĐỔI LỚN so với bản 9.63/9.67:
//
// 1. "Khối" KHÔNG còn là 1 CỘT (dòng tiêu đề colSpan riêng đã được thêm —
//    xem `__isSectionHeader` bên dưới + rp-user/src/components/DataTable.jsx/
//    lib/exportExcel.js/lib/exportPdf.js, mục "Dòng tiêu đề nhóm" — tính
//    năng MỚI, opt-in qua cờ này, KHÔNG ảnh hưởng báo cáo khác nào đã có).
//    Theo đúng góp ý người dùng ("Chỗ khối phải quy ngang trên dòng đầu
//    tiên của khối và cover all cột theo kiểu merge lại thành 1 dòng").
// 2. Thêm kênh "Bán lẻ"/"Bán buôn" (TRANS_CODE 221/222 và 211/212 trong
//    VIEW V_HCRC_DOANHTHU_NGANHHANG — xem mục 2 tài liệu) dưới dạng CỘT con
//    của TỪNG chỉ số (Chỉ tiêu/Thực đạt/%CT/%CK của Doanh thu VÀ Lãi gộp) —
//    ĐÚNG cấu trúc file mẫu Excel gốc người dùng gửi (8 chỉ số × 3 cột con
//    Total/Bán lẻ/Bán buôn = 24 cột) — KHÔNG tách DÒNG (bản demo lần đầu
//    làm sai, người dùng phản hồi "Format bc bạn đang làm chưa chính xác
//    vơi file tôi gửi" - đã sửa lại đúng kiểu cột).
//    GIẢ ĐỊNH (đã nêu rõ trong demo, người dùng xác nhận) — TRANS_CODE 232
//    (đã gộp sẵn trong "Total" từ trước) KHÔNG tách được 1 trong 2 kênh,
//    nên CHỈ cộng vào cột "Total", KHÔNG cộng vào "Bán lẻ"/"Bán buôn" (2
//    cột đó CHỈ từ 211/212 và 221/222 — có thể không cộng đúng bằng Total
//    nếu 232 khác 0 trong kỳ).
//    "Chỉ tiêu"/"% so chỉ tiêu" (cả Doanh thu và Lãi gộp) hệ thống CHỈ có 1
//    số THEO TOÀN BỘ (Total) — 2 cột "Bán lẻ"/"Bán buôn" luôn `null` ("—").
// 3. "Giá trị hàng hỏng hủy" (TRANS_CODE 318) GIỜ GỘP VÀO domain
//    `doanhthu_nganhhang` (CÙNG VIEW/STK_ID với doanh thu — KHÔNG CÒN domain
//    `hanghonghuy_nganhhang`/job `seedHangHongHuySync.js` riêng NỮA, đã
//    XOÁ file đó) — vì vậy hiện được ở CẢ 3 khối BRG/LFL/NSO (trước đây
//    CHỈ có ở BRG vì nguồn cũ không có STK_ID). Theo người dùng xác nhận
//    ("bán buôn thường không có hàng hỏng hủy") — TOÀN BỘ giá trị hàng
//    hỏng hủy gán cho kênh "Bán lẻ" (Bán buôn = 0 cố định, KHÔNG đọc từ
//    nguồn nào khác — mã 318 không tự phân biệt kênh trong dữ liệu gốc).
//    "Lãi gộp — Giá trị" cột "Bán lẻ" = margin thô (LaiGopBanLe từ VIEW)
//    TRỪ giá trị hàng hỏng hủy của Bán lẻ; cột "Bán buôn" trừ hàng hỏng hủy
//    Bán buôn (= 0, không đổi số); cột "Total" = Bán lẻ (đã trừ) + Bán buôn
//    (đã trừ) — ĐẢM BẢO khớp tổng (theo yêu cầu người dùng, bản 9.68).
//    "Tỷ lệ" Lãi gộp ở Total dùng **Doanh thu cuối** (= Thực đạt Total −
//    Giá trị hàng hỏng hủy) làm mẫu số, ở ĐỦ CẢ 3 khối (bản 9.64 trước đây
//    CHỈ áp dụng ở khối BRG vì hàng hỏng hủy khi đó CHỈ có ở khối đó — giờ
//    có ở mọi khối nên áp dụng ĐỒNG NHẤT, không cần nhánh includeHongHuy
//    riêng nữa); "Bán lẻ"/"Bán buôn" chia theo đúng Thực đạt của kênh đó
//    (không có khái niệm "doanh thu cuối" riêng theo kênh).
//    "Doanh thu cuối" KHÔNG còn là CỘT HIỂN THỊ riêng (đúng file mẫu gốc
//    không có cột này) — chỉ dùng NGẦM để tính mẫu số Tỷ lệ lãi gộp Total.
const { sql, getPool } = require('../db');
const {
  fetchAllReportRows, remapEntityCode, aggregateDailyRowsByEntity, resolveRequestedRange
} = require('./compositeReportRunner');
const { buildStkIdLookup, buildKhoStkIdSet } = require('./diemStkMapping');
const { loadRevenueStores, addClosedStoresNote, earliestFrom, INCLUDE_CLOSED_FIELD, CLOSED_GROUP_LABEL, CLOSED_TOTAL_LABEL, CLOSED_SECTION_COLOR } = require('./closedStores');
const { loadStoreScope } = require('./storeScope');
const { loadNsoMaDiemSet } = require('./nsoStores');
const { vietnamTodayISO } = require('./doanhThuTongHopHcrcRunner');
const { describeColumns } = require('./reportEngine');
const { describeForecast } = require('./uocThang');
const { loadB2BSales, sumB2B, b2bLoadWarning, THIEU_LAI_GOP_NOTE } = require('./b2bTrongLeSales');
const { loadPool, loadSkuSales, loadDeptOfSkus, mchOf, MCH_COLUMNS, missingGroupWarning } = require('./nganhHangSkuData');
const { withRequestCache } = require('./reportHeavyDataCache');
const { loadShared } = require('./doanhThuMtdSieuThiRunner');
const { describeUpdatedTo } = require('./dataFreshness');
const { assignSttIfPresent } = require('./reportCellFormat');
const { loadLatestDimensionsForDomain } = require('./reportFactsHelpers');
const { runSalesTargetsBlockRange } = require('./salesTargetsReader');
const { formatDateVN, updatedText, resolveTitleWithDate } = require('./reportTitleDate');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian") — `range` ở đây LUÔN có giá trị
// (resolveRequestedRange() mặc định "hôm nay" khi bỏ trống bộ lọc, ĐÚNG
// tinh thần báo cáo SourceType='composite' cũ mà runner này thay thế — xem
// lib/compositeReportRunner.js:buildCompositePeriodLabel()). BỎ QUA khi
// `exportTitle` đã dùng token "{ngayBaoCao}" — CẢ 2 báo cáo dùng runner
// này (`bc-doanh-thu-nganhhang`/`bc-doanh-thu-nganhhang-ldtd`, xem
// scripts/seedNganhHangReports.js) ĐỀU khai token này — tránh lặp lại
// ngày 2 lần ở tiêu đề xuất Excel/PDF.
function buildPeriodLabel(definition, range) {
  const titleWithToken = definition.exportTitle || definition.title;
  if (titleWithToken?.includes('{ngayBaoCao}')) return null;
  return range.from === range.to
    ? `Dữ liệu ngày ${formatDateVN(range.from, '/')}`
    : `Dữ liệu từ ${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')}`;
}

const DOANHTHU_DOMAIN = 'doanhthu_nganhhang';

// Danh mục 12 ngành hàng CỐ ĐỊNH, ĐÚNG thứ tự mã tăng dần — khớp mẫu Excel
// người dùng gửi. Đây là DANH SÁCH ĐẦY ĐỦ tối đa — bản 9.77 (theo yêu cầu
// người dùng, "up ngành hàng nào chỉ hiện ra được báo cáo ngành hàng đó")
// CHỈ hiện dòng cho ngành hàng ĐÃ có Chỉ tiêu được nhập (targetMap, xem
// runNganhHangBrgReport() bên dưới — lọc theo ĐÚNG kỳ/khoảng ngày báo cáo
// đang xem, không phải "đã từng nhập bất kỳ lúc nào"); ngành hàng CHƯA có
// Chỉ tiêu trong kỳ đó (dù có phát sinh doanh thu thật) sẽ KHÔNG hiện dòng
// VÀ KHÔNG cộng vào dòng "Tổng cộng" mỗi khối (Tổng cộng = tổng CHỈ các
// dòng đang hiển thị, để khớp đúng số cộng hiển thị trên báo cáo).
const NGANH_HANG_LIST = [
  { code: '1001', name: 'UltraFresh' },
  { code: '1002', name: 'Fresh' },
  { code: '2001', name: 'Bánh kẹo sữa thạch' },
  { code: '2002', name: 'Đồ uống, thuốc lá' },
  { code: '2003', name: 'Thực phẩm công nghệ' },
  { code: '2004', name: 'Nông sản, bột các loại' },
  { code: '2005', name: 'Mỹ phẩm (Cosmetic)' },
  { code: '2006', name: 'Hóa phẩm (Chemical)' },
  { code: '2007', name: 'Giấy và bông (Tissue and diaper)' },
  { code: '3001', name: 'Quần áo, giày dép, bông vải sợi' },
  { code: '3002', name: 'Gia dụng, VPP, đồ chơi' },
  { code: '3003', name: 'Other Nonfood' }
];

// 3 khối — label dòng tiêu đề ngang (__isSectionHeader) ngắn gọn, và label
// ĐẦY ĐỦ cho dòng "Tổng cộng ..." cuối khối (khớp ĐÚNG chữ trong file mẫu
// Excel gốc, dòng 17/30/43).
// targetSuffix (bản 9.89, theo yêu cầu người dùng — "muốn nhập file chỉ
// tiêu có tách doanh thu tổng, doanh thu theo LFL và doanh thu NSO, hiện
// tại upload chỉ tiêu đang chỉ theo tổng nên số liệu tính chưa đúng") —
// TRƯỚC ĐÂY buildSegmentRows() dùng CHUNG 1 targetMap (không hậu tố) cho
// CẢ 3 khối, khiến "% so chỉ tiêu" của khối LFL/NSO so SAI (Thực đạt của
// ĐÚNG khối đó / Chỉ tiêu TOÀN HỆ THỐNG, không phải chỉ tiêu riêng của khối
// đó). Giờ mỗi khối đọc ĐÚNG bộ cột Chỉ tiêu riêng trong TargetsJson (hậu
// tố nối vào tên field gốc — "" = Total/BRG, "_LFL", "_NSO" — xem
// etl/server.js:NGANH_HANG_DOANH_THU_TARGET_COLUMNS) — 3 SỐ ĐỘC LẬP, KHÔNG
// tự ràng buộc Total = LFL + NSO (người dùng xác nhận, admin tự nhập đúng
// kế hoạch kinh doanh).
const SECTIONS = [
  { key: 'brg', headerLabel: 'Toàn hệ thống BRG', totalLabel: 'Tổng cộng toàn hệ thống BRG', color: '174A7C', isGrandTotal: true, filter: null, targetSuffix: '' },
  { key: 'lfl', headerLabel: 'LFL', totalLabel: 'Tổng cộng nhóm siêu thị LFL', color: '2E7D32', isGrandTotal: false, filter: 'lfl', targetSuffix: '_LFL' },
  { key: 'nso', headerLabel: 'NSO', totalLabel: 'Tổng cộng nhóm siêu thị NSO', color: 'B45309', isGrandTotal: false, filter: 'nso', targetSuffix: '_NSO' }
];

// Cột chia theo kênh. "Bán lẻ" ĐÃ TRỪ B2B trong bán lẻ (bản 18.0, người dùng chốt 31/12/2026), nên Tổng = Bán lẻ + B2B trong bán lẻ + Bán buôn.
// Chỉ tiêu không khai riêng cho B2B trong bán lẻ nên 3 nhóm Chỉ tiêu và Hàng hỏng hủy vẫn 3 cột.
const KENH3 = [['Total', 'Tổng'], ['BanLe', 'Bán lẻ'], ['BanBuon', 'Bán buôn']];
const KENH4 = [['Total', 'Tổng'], ['BanLe', 'Bán lẻ (đã trừ B2B)'], ['B2b', 'B2B trong bán lẻ'], ['BanBuon', 'Bán buôn']];
const UOC_DOANH_THU = [['Total', 'Tổng doanh thu'], ['BanLe', 'Bán lẻ (trừ B2B bán lẻ)'], ['B2b', 'B2B trong bán lẻ'], ['BanBuon', 'Bán buôn']];
const UOC_LAI_GOP = [['Total', 'Tổng lãi gộp'], ['BanLe', 'Lãi gộp trong bán lẻ'], ['B2b', 'Lãi gộp B2B trong bán lẻ'], ['BanBuon', 'Lãi gộp bán buôn']];
const group = (label, color, prefix, kenh, { percent = false, target = false } = {}) => ({
  label, color, target,
  cols: kenh.map(([k, text]) => ({ key: prefix + k, label: text, ...(percent ? { format: 'percent', width: 0.9, excelMinWidth: 11 } : { width: 1.2, excelMinWidth: 15 }) }))
});
// Thứ tự nhóm theo yêu cầu người dùng: "% so M-1" đứng trước "% so cùng kỳ năm trước"; nhóm Lãi gộp bắt đầu bằng Chỉ tiêu (bản 9.98, 9.99, 12.40).
const GROUPS = [
  group('Doanh thu — Chỉ tiêu', 'green', 'chiTieu', KENH3, { target: true }),
  group('Doanh thu — Thực đạt', 'green', 'thucDat', KENH4),
  group('Doanh thu — % so chỉ tiêu', 'green', 'tyLeDat', KENH3, { percent: true, target: true }),
  group('Doanh thu — % so cùng M-1', 'green', 'm1', KENH4, { percent: true }),
  group('Doanh thu — % so cùng kỳ năm trước', 'green', 'cungKy', KENH4, { percent: true }),
  group('Giá trị hàng hỏng hủy', 'red', 'giaTriHongHuy', KENH3),
  group('Lãi gộp — Chỉ tiêu', 'orange', 'chiTieuLaiGop', KENH3, { target: true }),
  group('Lãi gộp — % so chỉ tiêu', 'orange', 'tyLeLaiGopSoChiTieu', KENH3, { percent: true, target: true }),
  group('Lãi gộp — Tỷ lệ', 'orange', 'tyLeLaiGop', KENH4, { percent: true }),
  group('Lãi gộp — Giá trị', 'orange', 'giaTriLaiGop', KENH4),
  group('Lãi gộp — % so M-1', 'orange', 'laiGopM1', KENH4, { percent: true }),
  group('Lãi gộp — % so cùng kỳ năm trước', 'orange', 'laiGopCungKy', KENH4, { percent: true }),
  group('Ước doanh thu', 'blue', 'uoc', UOC_DOANH_THU),
  group('Ước lãi gộp', 'blue', 'uocLaiGop', UOC_LAI_GOP)
];
const ID_COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'maNganhHang', label: 'Mã ngành hàng' },
  { key: 'tenNganhHang', label: 'Ngành hàng', width: 2 }
];

/** Cột, nhóm màu và dải tiêu đề trên cùng của 1 sheet. Sheet MCH3, MCH5 không có Chỉ tiêu vì chỉ tiêu chỉ khai theo ngành hàng. */
function describeLayout(sheet, forecast) {
  const groups = GROUPS.filter(g => sheet === 'nganhHang' || !g.target);
  const labels = (start) => groups.map(g => g.label).filter(l => l.startsWith(start));
  return {
    columns: [...ID_COLUMNS, ...(MCH_COLUMNS[sheet] || []), ...groups.flatMap(g => g.cols)],
    columnGroups: groups.map(g => ({ label: g.label, color: g.color, keys: g.cols.map(c => c.key) })),
    columnSuperGroups: [
      { label: 'Doanh thu', color: '1F3B57', groupLabels: labels('Doanh thu') },
      { label: 'Giá trị hàng hỏng hủy', color: '8B2E2E', groupLabels: ['Giá trị hàng hỏng hủy'] }, // màu đậm hơn nhóm con để thấy rõ 2 cấp
      { label: 'Lãi gộp', color: '7A3E13', groupLabels: labels('Lãi gộp') },
      { label: forecast.header, color: '1D4E89', groupLabels: ['Ước doanh thu', 'Ước lãi gộp'] }
    ]
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function pctOrNull(numerator, denominator) {
  if (denominator === null || denominator === undefined || denominator === 0) return null;
  return round1(numerator / denominator * 100);
}

// Dịch (dateStr ISO yyyy-mm-dd, năm) -> cùng ngày/tháng năm TRƯỚC (29/02 ->
// 28/02 nếu năm đích không nhuận) — bản rút gọn CHỈ cho offset = -1, mirror
// ĐÚNG ý nghĩa shiftYears() ở lib/compositeReportRunner.js (không export
// hàm đó, viết lại y hệt logic cho 1 trường hợp dùng ở đây).
function shiftYearMinus1(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetYear = y - 1;
  const isLeap = (yr) => (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
  const day = (m === 2 && d === 29 && !isLeap(targetYear)) ? 28 : d;
  return `${targetYear}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function firstOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
}

// shiftMonthMinus1 (bản mới — "% so cùng M-1", theo yêu cầu người dùng) —
// dịch LÙI ĐÚNG 1 THÁNG THEO LỊCH (KHÔNG PHẢI 30 ngày — khác hẳn
// pushSaleCore.js:computePeriods(), nơi "M-1" = "cùng SỐ NGÀY ngay trước
// kỳ M", phù hợp cho báo cáo đó nhưng SAI Ý NGHĨA cho báo cáo này — người
// dùng xác nhận rõ "lùi về 1 THÁNG trước", vd kỳ 01/11-08/12 thì M-1 phải
// là 01/10-08/11, KHÔNG phải "38 ngày ngay trước 01/11"). Giữ nguyên
// NGÀY-TRONG-THÁNG, chỉ lùi THÁNG (và NĂM nếu tháng hiện tại là tháng 1) —
// ngày không tồn tại ở tháng đích (vd 31 ở tháng chỉ có 30 ngày) tự kẹp về
// ngày CUỐI CÙNG của tháng đó (dùng CHUNG daysInMonth() đã có ở trên, mirror
// đúng cách shiftYearMinus1() xử lý 29/02 không nhuận).
function shiftMonthMinus1(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  let targetYear = y;
  let targetMonth = m - 1;
  if (targetMonth < 1) { targetMonth = 12; targetYear -= 1; }
  const day = Math.min(d, daysInMonth(targetYear, targetMonth));
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function daysInMonth(year, month) { // month: 1-12
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseISODateUTC(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

// Số ngày giao nhau (cả 2 đầu) giữa [aFrom,aTo] và [bFrom,bTo] — tất cả ISO
// string "YYYY-MM-DD" — trả 0 nếu không giao nhau.
function overlapDays(aFrom, aTo, bFrom, bTo) {
  const from = aFrom > bFrom ? aFrom : bFrom;
  const to = aTo < bTo ? aTo : bTo;
  if (from > to) return 0;
  return Math.round((parseISODateUTC(to) - parseISODateUTC(from)) / 86400000) + 1;
}

// loadNganhHangTargetsProportional (bản 10.1, theo yêu cầu người dùng —
// "tự động tạo chỉ tiêu theo ngày (chia trung bình theo đúng tháng chọn)
// nếu báo cáo chọn một ngày hoặc nhiều ngày không phải nguyên 1 tháng") —
// THAY cho runSalesTargetsBlockRange() (lib/salesTargetsReader.js) CHỈ ở
// RIÊNG 2 báo cáo ngành hàng — KHÔNG sửa runSalesTargetsBlockRange() dùng
// CHUNG cho báo cáo "doanh thu cuối ngày" LDTD/HCRC, tránh ảnh hưởng 2 báo
// cáo đó (đang hoạt động đúng, cộng NGUYÊN chỉ tiêu cả tháng — hành vi họ
// CẦN GIỮ, khác yêu cầu mới này chỉ áp dụng cho ngành hàng).
//
// CÔNG THỨC: với MỖI tháng dính khoảng ngày [range.from, range.to] đã
// chọn, lấy (chỉ tiêu tháng đó ÷ số ngày THẬT trong tháng đó) × (số ngày
// ĐƯỢC CHỌN nằm trong tháng đó), cộng dồn qua các tháng dính khoảng đó.
// Chọn ĐÚNG 1 tháng trọn vẹn (vd cả tháng 10) thì công thức tự ra kết quả
// Y HỆT trước đây (tỷ lệ = 1, không chia gì cả) — KHÔNG cần tách nhánh
// riêng cho "chọn nguyên 1 tháng" vs "chọn lẻ ngày".
//
// TrangThai='DaDong' xử lý GIỐNG HỆT aggregateTargetRowsByEntity() (dùng
// chung cho LDTD/HCRC, xem salesTargetsReader.js) — loại phần đóng góp
// của THÁNG đã đóng cửa khỏi tổng, đánh dấu TrangThai='DaDong' cho dòng
// kết quả CHỈ KHI MỌI tháng dính khoảng đó đều đóng (còn lại, dù 1 tháng
// mở cũng đủ để có số, tháng đóng chỉ đơn giản không góp phần).
async function loadNganhHangTargetsProportional(pool, domain, range) {
  const fromMonthStart = firstOfMonth(range.from);
  const toMonthStart = firstOfMonth(range.to);
  const result = await pool.request()
    .input('domain', sql.VarChar(50), domain)
    .input('fromMonth', sql.Date, fromMonthStart)
    .input('toMonth', sql.Date, toMonthStart)
    .query('SELECT EntityCode, PeriodMonth, TargetsJson FROM dwh.SalesTargets WHERE Domain = @domain AND PeriodMonth BETWEEN @fromMonth AND @toMonth');

  const byEntity = new Map();
  for (const row of result.recordset) {
    if (!byEntity.has(row.EntityCode)) byEntity.set(row.EntityCode, { sums: {}, hasAnyPeriod: false, hasOpenPeriod: false });
    const acc = byEntity.get(row.EntityCode);
    acc.hasAnyPeriod = true;

    const periodDate = row.PeriodMonth instanceof Date ? row.PeriodMonth : new Date(row.PeriodMonth);
    const year = periodDate.getUTCFullYear();
    const month = periodDate.getUTCMonth() + 1;
    const monthDays = daysInMonth(year, month);
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(monthDays).padStart(2, '0')}`;

    const targets = JSON.parse(row.TargetsJson);
    if (targets.TrangThai === 'DaDong') continue; // loại khỏi tổng, KHÔNG tính acc.hasOpenPeriod

    acc.hasOpenPeriod = true;
    const selectedDays = overlapDays(range.from, range.to, monthStart, monthEnd);
    const weight = selectedDays / monthDays;
    for (const [key, value] of Object.entries(targets)) {
      if (key === 'TrangThai' || typeof value !== 'number') continue;
      acc.sums[key] = (acc.sums[key] || 0) + value * weight;
    }
  }

  const targetMap = new Map();
  for (const [entityCode, acc] of byEntity) {
    if (acc.hasOpenPeriod) targetMap.set(entityCode, { entityCode, ...acc.sums });
    else if (acc.hasAnyPeriod) targetMap.set(entityCode, { entityCode, TrangThai: 'DaDong' });
  }
  return targetMap;
}

// Dùng CHUNG cho CẢ runNganhHangBrgReport() (phân loại STK_ID thật trong dữ
// liệu đang xem) LẪN resolveNganhHangBranchOptions() (liệt kê STK_ID cho
// dropdown bộ lọc, bản 9.90) — tránh chép lại logic tra "chain"/NSO 2 nơi.
// stores: xem lib/closedStores.js (cửa hàng đã đóng cửa bị loại, hoặc giữ lại kèm cờ dongCua khi người xem chọn gồm).
async function loadStkClassifier(stores, scope) {
  const diemMapping = stores.mapping;
  const stkLookup = buildStkIdLookup(diemMapping);
  const nsoSet = await loadNsoMaDiemSet();
  // khoStkIdSet (bản mới, 21/12/2026) — dựng CHUNG ở đây (gồm CẢ MaStkCu
  // LẪN MaStkMoi qua buildKhoStkIdSet(), xem lib/diemStkMapping.js) để
  // isExcludedStk() nhận diện ĐÚNG cả STK_ID CŨ của 1 mã Điểm Kho (vd Kho từng
  // đổi mã STK) — review độc lập bắt lỗi THẬT: dùng `stkLookup` (CHỈ
  // MaStkMoi, xem buildStkIdLookup()) để nhận diện Kho sẽ BỎ SÓT dòng
  // lastYearRows/customRows mang mã STK CŨ của Kho đó, khiến doanh thu Kho
  // lọt lại vào "Tổng cộng toàn hệ thống BRG"/LFL/NSO cho đúng kỳ đó.
  const khoStkIdSet = buildKhoStkIdSet(diemMapping);
  return {
    stkLookup,
    isNsoStk: (stkId) => {
      const info = stkLookup.get(String(stkId));
      return !!(info && nsoSet.has(info.maDiem));
    },
    isClosedStk: (stkId) => stores.closedStkIds.has(String(stkId)),
    excludedStkIds: new Set([...khoStkIdSet, ...stores.excludedStkIds]),
    isExcludedStk: (stkId) => khoStkIdSet.has(String(stkId)) || stores.excludedStkIds.has(String(stkId)) || !!(scope && !scope.hasStk(stkId))
  };
}

// Danh sách {value, label} CHO ĐÚNG 1 trong 3 bộ lọc "Siêu thị" mới (bản
// 9.90, theo yêu cầu người dùng — "3 số độc lập... 3 filter theo Total/
// LFL/NSO: chọn siêu thị") — segment = 'brg' (mọi STK_ID đã từng có dữ
// liệu doanh thu ngành hàng, không lọc LFL/NSO), 'lfl' (CHỈ STK_ID không
// thuộc NSO), 'nso' (CHỈ STK_ID thuộc NSO). Quét TOÀN BỘ domain (không
// giới hạn khoảng ngày báo cáo đang xem — khác stkFilterBySection trong
// runNganhHangBrgReport() CHỈ thấy STK_ID xuất hiện trong khoảng ngày đó)
// để dropdown luôn đủ lựa chọn dù đổi khoảng ngày khác. Domain
// `doanhthu_nganhhang` KHÔNG thuộc nhóm domain triệu dòng (xem bản 9.83/
// 9.87) — quét không giới hạn ngày an toàn, không cần sinceDate.
async function resolveNganhHangBranchOptions(definition, segment) {
  const pool = await getPool('DWH');
  const dims = await loadLatestDimensionsForDomain(pool, DOANHTHU_DOMAIN, ['STK_ID', 'TenChiNhanh']);
  const stkTenChiNhanh = new Map();
  for (const { dimensions } of dims.values()) {
    const stk = typeof dimensions.STK_ID === 'string' ? dimensions.STK_ID.trim() : dimensions.STK_ID;
    if (!stk) continue;
    const key = String(stk);
    // null (KHÔNG fallback về key ở đây) — domain `doanhthu_nganhhang` THỰC
    // RA không có TenChiNhanh (VIEW nguồn không chọn cột này, xem mục 2 tài
    // liệu báo cáo) nên luôn null, nhưng giữ nhánh này phòng VIEW sau này bổ
    // sung cột — fallback về key SỚM ở đây sẽ khiến nhánh `tenChiNhanh` phía
    // dưới LUÔN đúng (= chính mã STK) và không bao giờ rơi xuống được nhánh
    // "chưa khai tên" rõ ràng hơn.
    if (!stkTenChiNhanh.has(key)) stkTenChiNhanh.set(key, dimensions.TenChiNhanh || null);
  }

  // Danh sách để chọn gồm cả cửa hàng đã đóng cửa (tên kèm ngày đóng), chỉ ở bộ lọc "Toàn hệ thống".
  const stores = await loadRevenueStores({ [INCLUDE_CLOSED_FIELD]: true }, vietnamTodayISO());
  const { stkLookup, isNsoStk, isClosedStk, isExcludedStk } = await loadStkClassifier(stores);
  const options = [];
  for (const [stk, tenChiNhanh] of stkTenChiNhanh) {
    // isExcludedStk() (bản mới, 21/12/2026, từ loadStkClassifier() — gồm CẢ MaStkCu
    // LẪN MaStkMoi, xem chú thích đầy đủ ở đó) — Kho KHÔNG được chọn thủ
    // công ở bộ lọc "Siêu thị" của báo cáo này (báo cáo KHÔNG thuộc 2
    // ngoại lệ Kho) — loại HẲN khỏi dropdown, không chỉ khỏi tổng mặc
    // định (xem groupByDeptId()/isExcludedStk() ở runNganhHangBrgReport()).
    if (isExcludedStk(stk)) continue;
    // info.tenSieuThi (buildStkIdLookup() đã gắn SẴN đúng tên, không cần
    // tra lại diemMapping.get(info.maDiem) — xem lib/diemStkMapping.js).
    const info = stkLookup.get(stk);
    const isNso = isNsoStk(stk);
    if (segment !== 'brg' && isClosedStk(stk)) continue;
    if (segment === 'lfl' && isNso) continue;
    if (segment === 'nso' && !isNso) continue;
    // Chưa khai "Ánh xạ Điểm - STK_ID" cho mã này (bản 9.92, theo báo cáo
    // người dùng — "Siêu thị — khối..." hiện toàn mã số, không ra tên") —
    // KHÔNG bịa tên, chỉ ghi chú rõ lý do thay vì hiện trần 1 con số khó
    // hiểu, để admin biết cần bổ sung dòng đó vào "Ánh xạ Điểm - STK_ID"
    // (cùng nguyên tắc đã áp dụng ở coreZeroStockRunner.js bản 9.56).
    const label = (info && info.tenSieuThi) || tenChiNhanh || `${stk} (chưa khai tên)`;
    options.push({ value: stk, label });
  }
  options.sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  return options;
}

// Gộp mảng rows (đã qua aggregateDailyRowsByEntity) theo DEPT_ID, LỌC
// TRƯỚC theo tập STK_ID cho đúng khối (null = không lọc, "Toàn hệ thống
// BRG") — trả về Map<DEPT_ID, {dimensions, measures}>.
// .trim() (bản 9.91, SỬA LỖI — báo cáo người dùng: khai đủ "Siêu thị NSO" +
// "Ánh xạ Điểm - STK_ID" đúng mã, khối NSO vẫn ra 0) — STK_ID đọc thẳng từ
// Dimensions JSON (reportEngine.js:JSON.parse(row.Dimensions), KHÔNG qua
// loadLatestDimensionsForDomain() nên KHÔNG được trim tự động như domain
// khác) có thể mang khoảng trắng thừa từ cột CHAR cố định độ dài ở nguồn
// DSMART (đúng lỗi đã gặp 1 lần — xem bản 9.58, reportFactsHelpers.js) —
// stkLookup (diemStkMapping.js:buildStkIdLookup) ĐÃ trim khi đọc MaStkMoi,
// nên 2 bên lệch nhau 1 khoảng trắng là so sánh chuỗi luôn SAI, STK_ID rơi
// về "không tra được mã Điểm" → mặc định LFL (không nhận ra NSO).
// isExcludedStk (tham số TUỲ CHỌN, bản mới 21/12/2026, theo yêu cầu người
// dùng — SỬA LỖI THẬT: segment 'brg' ("Toàn hệ thống BRG"/"Tổng cộng
// toàn hệ thống BRG", dòng Tổng toàn hệ thống) VÀ
// deptsWithRevenue (xem nơi gọi bên dưới) gọi groupByDeptId(rows, null)
// — KHÔNG lọc STK_ID nào — nên nếu mã Điểm khai LoaiChuoi='KHO' ở "Ánh
// xạ Điểm - STK_ID" có phát sinh doanh thu ở domain `doanhthu_nganhhang`,
// nó LẪN THẲNG vào dòng "Tổng cộng toàn hệ thống BRG", đúng lớp lỗi vừa
// sửa ở lib/doanhThuMtdKeHoachRunner.js (bản 14.49) — khác hẳn khối LFL/
// NSO (luôn có `stkIdFilterSet` cụ thể, dù hiện tại cũng CHƯA loại trừ
// Kho khỏi 2 tập lflStkIds/nsoStkIds — Kho hiếm khi rơi vào NSO/LFL vì 2
// tập đó suy từ etl.NsoStores, nhưng vẫn lọc Kho ở ĐÂY cho AN TOÀN, áp
// dụng ĐỒNG NHẤT mọi `stkIdFilterSet`, không chỉ riêng trường hợp null).
function groupByDeptId(rows, stkIdFilterSet, isExcludedStk) {
  const filtered = rows.filter(r => {
    const stk = String(r.dimensions?.STK_ID ?? '').trim();
    if (isExcludedStk && isExcludedStk(stk)) return false;
    return !stkIdFilterSet || stkIdFilterSet.has(stk);
  });
  const grouped = remapEntityCode(filtered, { field: 'DEPT_ID' }, {});
  return new Map(grouped.map(r => [r.entityCode, r]));
}

/** Số của 1 kỳ, đọc từ 1 dòng nguồn hoặc cộng dồn. coDoanhThu, coLaiGop: phân biệt "không có dữ liệu" (để trống) với "bằng 0". */
const emptyPeriod = () => ({ coDoanhThu: false, coLaiGop: false, tong: 0, banLe: 0, b2b: 0, banBuon: 0, lgBanLe: 0, lgB2b: 0, lgBanBuon: 0, hongHuy: 0, thieuLaiGopB2b: 0 });
function readPeriod(row) {
  const m = (row && row.measures) || {};
  return {
    coDoanhThu: m.DoanhThu != null, coLaiGop: m.LaiGop != null, tong: m.DoanhThu || 0, banLe: m.DoanhThuBanLe || 0, b2b: m.B2B || 0, banBuon: m.DoanhThuBanBuon || 0,
    lgBanLe: m.LaiGopBanLe || 0, lgB2b: m.B2BLaiGop || 0, lgBanBuon: m.LaiGopBanBuon || 0, hongHuy: m.GiaTriHongHuy || 0, thieuLaiGopB2b: m.B2BThieuLaiGop || 0
  };
}
function addPeriod(sum, p) {
  for (const key of Object.keys(sum)) sum[key] = typeof sum[key] === 'boolean' ? sum[key] || p[key] : sum[key] + p[key];
}

/**
 * 4 số doanh thu và 4 số lãi gộp của 1 kỳ. Bán lẻ = bán lẻ gốc trừ B2B trong bán lẻ. Hàng hỏng hủy (mã 318) tính hết cho Bán lẻ và trừ vào Lãi gộp, trừ
 * khi người xem chọn "Không trừ" (excludeHongHuy). Có đơn B2B chưa đồng bộ lãi gộp thì để trống lãi gộp Bán lẻ và B2B, lãi gộp Tổng vẫn đúng.
 */
function channelsOf(p, excludeHongHuy) {
  const hongHuy = excludeHongHuy ? 0 : p.hongHuy;
  const thieu = p.thieuLaiGopB2b > 0;
  return {
    doanhThu: { Total: p.tong, BanLe: p.banLe - p.b2b, B2b: p.b2b, BanBuon: p.banBuon },
    laiGop: {
      Total: p.lgBanLe - hongHuy + p.lgBanBuon, BanLe: thieu ? null : p.lgBanLe - p.lgB2b - hongHuy, B2b: thieu ? null : p.lgB2b, BanBuon: p.lgBanBuon
    },
    doanhThuCuoi: p.tong - hongHuy
  };
}

/** Các ô số của 1 dòng. ky: { m, m1, y1, uoc }. chiTieu, chiTieuLaiGop: { BanLe, BanBuon }, null = chưa khai. ratio: hệ số Ước tháng, null = chưa ước được. */
function computeRowFields({ ky, chiTieu = {}, chiTieuLaiGop = {}, excludeHongHuy, ratio }) {
  const m = channelsOf(ky.m, excludeHongHuy), m1 = channelsOf(ky.m1, excludeHongHuy), y1 = channelsOf(ky.y1, excludeHongHuy), uoc = channelsOf(ky.uoc, excludeHongHuy);
  const pct = (a, b, has = true) => (has && a !== null && b !== null ? pctOrNull(a, b) : null);
  const scale = (v) => (ratio === null || v === null ? null : v * ratio);
  const total = (t) => (t.BanLe == null && t.BanBuon == null ? null : (t.BanLe || 0) + (t.BanBuon || 0));
  const target = { Total: total(chiTieu), BanLe: chiTieu.BanLe ?? null, BanBuon: chiTieu.BanBuon ?? null };
  const targetLg = { Total: total(chiTieuLaiGop), BanLe: chiTieuLaiGop.BanLe ?? null, BanBuon: chiTieuLaiGop.BanBuon ?? null };
  const out = { giaTriHongHuyTotal: ky.m.hongHuy, giaTriHongHuyBanLe: ky.m.hongHuy, giaTriHongHuyBanBuon: 0 };
  for (const k of ['Total', 'BanLe', 'B2b', 'BanBuon']) {
    out[`thucDat${k}`] = m.doanhThu[k];
    out[`m1${k}`] = pct(m.doanhThu[k], m1.doanhThu[k], ky.m1.coDoanhThu);
    out[`cungKy${k}`] = pct(m.doanhThu[k], y1.doanhThu[k], ky.y1.coDoanhThu);
    out[`giaTriLaiGop${k}`] = m.laiGop[k];
    out[`tyLeLaiGop${k}`] = pct(m.laiGop[k], k === 'Total' ? m.doanhThuCuoi : m.doanhThu[k]);
    out[`laiGopM1${k}`] = pct(m.laiGop[k], m1.laiGop[k], ky.m1.coLaiGop);
    out[`laiGopCungKy${k}`] = pct(m.laiGop[k], y1.laiGop[k], ky.y1.coLaiGop);
    out[`uoc${k}`] = scale(uoc.doanhThu[k]);
    out[`uocLaiGop${k}`] = scale(uoc.laiGop[k]);
  }
  for (const k of ['Total', 'BanLe', 'BanBuon']) {
    out[`chiTieu${k}`] = target[k];
    out[`tyLeDat${k}`] = pct(m.doanhThu[k], target[k]);
    out[`chiTieuLaiGop${k}`] = targetLg[k];
    out[`tyLeLaiGopSoChiTieu${k}`] = pct(m.laiGop[k], targetLg[k]);
  }
  return out;
}

/**
 * Các dòng của 1 khối (Toàn hệ thống, LFL, NSO, đã đóng cửa). list: [{ code, cells, name }], code khớp khoá của các map. maps: { m, m1, y1, uoc, custom }.
 * overrideChiTieuTotal (bản 10.17): chỉ tiêu Tổng lấy từ chỉ tiêu ngày của các siêu thị đang chọn thay vì cộng chỉ tiêu ngành hàng. hideEmpty: bỏ dòng không
 * có số ở kỳ nào (sheet MCH có hàng trăm nhóm). "So sánh tuỳ chỉnh" chỉ so Tổng doanh thu.
 */
function buildSegmentRows({ section, maps, targetMap, list, excludeHongHuy, overrideChiTieuTotal, ratio, hideEmpty }) {
  const rows = [{ __isSectionHeader: true, __sectionLabel: section.headerLabel, __sectionColor: section.color }];
  const PERIODS = ['m', 'm1', 'y1', 'uoc'];
  const sums = Object.fromEntries(PERIODS.map(k => [k, emptyPeriod()]));
  const sumTarget = {}, sumTargetLg = {};
  const custom = { has: false, total: 0 };
  const suf = section.targetSuffix || '';
  const addTarget = (sum, t) => { for (const [k, v] of Object.entries(t)) if (v !== null) sum[k] = (sum[k] || 0) + v; };

  for (const item of list) {
    const found = Object.fromEntries(PERIODS.map(k => [k, maps[k].get(item.code)]));
    const customValue = maps.custom?.get(item.code)?.measures?.DoanhThu;
    if (hideEmpty && !PERIODS.some(k => found[k]) && customValue == null) continue;
    const ky = Object.fromEntries(PERIODS.map(k => [k, readPeriod(found[k])]));
    const target = targetMap.get(item.code);
    const chiTieu = { BanLe: target?.[`ChiTieuDoanhThuBanLe${suf}`] ?? null, BanBuon: target?.[`ChiTieuDoanhThuBanBuon${suf}`] ?? null };
    const chiTieuLaiGop = { BanLe: target?.[`ChiTieuLaiGopBanLe${suf}`] ?? null, BanBuon: target?.[`ChiTieuLaiGopBanBuon${suf}`] ?? null };
    const nameRow = found.m || found.y1 || found.m1;
    rows.push({
      ...(item.cells || { maNganhHang: item.code, tenNganhHang: nameRow?.dimensions?.TenNganhHang || item.name }),
      ...computeRowFields({ ky, chiTieu, chiTieuLaiGop, excludeHongHuy, ratio }),
      thucDatSoSanh: customValue != null ? customValue : null,
      tySoSoSanh: customValue != null ? pctOrNull(ky.m.tong, customValue) : null
    });
    for (const k of PERIODS) addPeriod(sums[k], ky[k]);
    addTarget(sumTarget, chiTieu);
    addTarget(sumTargetLg, chiTieuLaiGop);
    if (customValue != null) { custom.has = true; custom.total += customValue; }
  }

  const total = computeRowFields({ ky: sums, chiTieu: sumTarget, chiTieuLaiGop: sumTargetLg, excludeHongHuy, ratio });
  if (overrideChiTieuTotal != null) {
    for (const key of ['Total', 'BanLe', 'BanBuon']) {
      total[`chiTieu${key}`] = null;
      total[`tyLeDat${key}`] = null;
      total[`chiTieuLaiGop${key}`] = null; // chỉ tiêu ngày của siêu thị không có chỉ tiêu lãi gộp
      total[`tyLeLaiGopSoChiTieu${key}`] = null;
    }
    total.chiTieuTotal = overrideChiTieuTotal;
    total.tyLeDatTotal = pctOrNull(sums.m.tong, overrideChiTieuTotal);
  }
  rows.push({
    maNganhHang: null, tenNganhHang: section.totalLabel, ...total,
    thucDatSoSanh: custom.has ? custom.total : null, tySoSoSanh: custom.has ? pctOrNull(sums.m.tong, custom.total) : null,
    __isSubtotal: true, __isGrandTotal: section.isGrandTotal
  });
  return { rows, thieuLaiGopB2b: PERIODS.some(k => sums[k].thieuLaiGopB2b > 0) };
}

// Bản 10.18 (SỬA bản 10.17, theo yêu cầu người dùng — "Nếu chọn theo
// doanh thu ngành hàng lãnh đạo tập đoàn thì phải lấy thông tin từ cái
// chỉ tiêu doanh thu hàng ngày của lãnh đạo tập đoàn. Nếu chọn là doanh
// thu ngành hàng HCRC thì phải lấy cái chỉ tiêu doanh thu hàng ngày của
// HCRC"): bản 10.17 LUÔN đọc domain `sales-targets-hcrc` cho CẢ 2 báo cáo
// (sai — báo cáo LDTD phải đọc `sales-targets-ldtd`, chỉ tiêu RIÊNG của
// Lãnh đạo Tập đoàn, KHÁC HCRC). Chọn domain Chỉ tiêu hàng ngày đúng báo
// cáo qua CHÍNH `targetDomain` (định nghĩa báo cáo ngành hàng) đang chạy —
// mỗi báo cáo ngành hàng đã có targetDomain RIÊNG (xem đầu file) nên tra
// thẳng 1-1, không cần thêm tham số mới.
const DAILY_STORE_TARGET_DOMAIN_MAP = {
  'sales-targets-nganhhang-dt': 'sales-targets-hcrc',
  'sales-targets-nganhhang-dt-ldtd': 'sales-targets-ldtd'
};
const DAILY_STORE_TARGET_LABEL_MAP = {
  'sales-targets-hcrc': 'Chỉ tiêu HCRC',
  'sales-targets-ldtd': 'Chỉ tiêu Lãnh đạo Tập đoàn'
};

// Ngành hàng có doanh thu nhưng nằm ngoài 12 ngành của báo cáo thì không có dòng, không vào tổng (bản 14.97: nhắc, không tự thêm vào).
function otherDeptWarning(rows, stkFilter, isExcludedStk, filterValues, range) {
  if (filterValues.__storeScope) return []; // người chỉ được xem vài siêu thị
  const known = new Set(NGANH_HANG_LIST.map(item => item.code));
  const others = [...groupByDeptId(rows, stkFilter, isExcludedStk)]
    .map(([code, r]) => ({ code: String(code).trim(), name: r.dimensions?.TenNganhHang, amount: Math.round(r.measures?.DoanhThu || 0) }))
    .filter(d => !known.has(d.code) && d.amount !== 0)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  if (!others.length) return [];
  const money = (v) => `${v.toLocaleString('vi-VN')}đ`;
  const list = others.slice(0, 10).map(d => `${d.code} ${d.name || '(chưa khai tên)'} (${money(d.amount)})`).join(', ') + (others.length > 10 ? '...' : '');
  return [`Chưa tính ${others.length} ngành hàng ngoài danh mục 12 ngành của báo cáo: ${list}. Tổng ${money(others.reduce((t, d) => t + d.amount, 0))}, từ ${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')}.`];
}

/** Tiêu đề của sheet MCH3, MCH5: chèn tên sheet trước phần ngày, để người nhận file biết đang xem sheet nào. */
function sheetTitle(definition, sheet) {
  const title = definition.exportTitle || definition.title;
  return title.includes(' ngày {ngayBaoCao}') ? title.replace(' ngày {ngayBaoCao}', ` — ${sheet.label} ngày {ngayBaoCao}`) : `${title} — ${sheet.label}`;
}

const SHEET_OPTIONS = [{ value: 'nganhHang', label: 'Ngành hàng' }, { value: 'mch3', label: 'MCH3' }, { value: 'mch5', label: 'MCH5' }];
const KY_SO = { DoanhThu: 'T', DoanhThuBanLe: 'L', DoanhThuBanBuon: 'B', LaiGop: 'GT', LaiGopBanLe: 'GL', LaiGopBanBuon: 'GB', GiaTriHongHuy: 'H' };

/** Gắn B2B trong bán lẻ vào đúng dòng (mã kho, ngành hàng hoặc nhóm hàng) của 1 kỳ. b2b: Map "<mã kho>|<DEPT_ID>" -> { dt, lg, thieu }. */
function attachB2B(rows, b2b) {
  const left = new Map(b2b);
  for (const row of rows) {
    const key = `${String(row.dimensions?.STK_ID ?? '').trim()}|${String(row.dimensions?.DEPT_ID ?? '').trim()}`;
    const found = left.get(key);
    if (!found) continue;
    left.delete(key);
    row.measures = { ...row.measures, B2B: found.dt, B2BLaiGop: found.lg, B2BThieuLaiGop: found.thieu };
  }
  return rows;
}

/** Sheet MCH3, MCH5: đọc nguồn theo mã hàng, trả các dòng cùng dạng với nguồn theo ngành hàng (DEPT_ID = khoá nhóm) để dùng chung cách tính. */
async function loadMchData({ sheet, periods, classifier, scope, cache }) {
  const pool = await loadPool();
  const names = ['m', 'uoc', 'm1', 'y1', 'custom'];
  const onlyStk = scope ? scope.stkIds : null;
  const key = `nganhHangMch:${JSON.stringify([names.map(k => periods[k]), onlyStk && [...onlyStk].sort(), [...classifier.excludedStkIds].sort()])}`;
  const { updated, data } = await withRequestCache(cache, 'nganhHangBrg:mch', () => loadShared(key, async () => ({ // đổi qua lại MCH3, MCH5 không phải đọc lại
    updated: await describeUpdatedTo(pool, ['doanhthu_sku_nganhhang', 'donhang_sku_caogiatri']),
    data: await loadSkuSales(pool, {
      periods: names.map(k => periods[k] || null), reads: [[0, 1], [2], [3], [4]], maNganh: NGANH_HANG_LIST.map(n => n.code),
      onlyStk, excludedStk: classifier.excludedStkIds
    })
  })));
  const byNhom = new Map();
  for (const item of data.items.values()) byNhom.set(`${item.maNhom}|${item.maNganh}`, item);
  const groups = new Map();
  const rowsOf = Object.fromEntries(names.map(k => [k, new Map()]));
  for (const r of data.rows) {
    const mch = mchOf(byNhom.get(r.key), sheet);
    if (!groups.has(mch.key)) groups.set(mch.key, { code: mch.key, cells: mch.cells, order: mch.order });
    names.forEach((k, i) => {
      const so = r.so[i];
      if (!so || !Object.values(so).some(v => v !== 0)) return;
      const id = `${r.stk}|${mch.key}`;
      let row = rowsOf[k].get(id);
      if (!row) {
        row = { entityCode: id, eventDate: periods[k].to, dimensions: { STK_ID: r.stk, DEPT_ID: mch.key }, measures: Object.fromEntries(Object.keys(KY_SO).map(n => [n, 0])) };
        rowsOf[k].set(id, row);
      }
      for (const [name, col] of Object.entries(KY_SO)) row.measures[name] += so[col];
    });
  }
  const keyOf = (sale) => { const item = data.items.get(sale.skuId); return item ? `${sale.stk}|${mchOf(item, sheet).key}` : null; };
  const rows = Object.fromEntries(names.map(k => [k, [...rowsOf[k].values()]]));
  return { rows, updated, keyOf, list: [...groups.values()].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)), items: data.items };
}

/** 2 nguồn (theo ngành hàng, theo mã hàng) phải bằng nhau. So các kỳ đã qua, không so kỳ có hôm nay vì 2 nguồn cập nhật lệch nhau vài phút. */
function compareSources(deptRows, mchRows, isExcludedStk) {
  const known = new Set(NGANH_HANG_LIST.map(n => n.code));
  const sum = (rows, onlyKnown) => rows.reduce((t, r) => (isExcludedStk(String(r.dimensions?.STK_ID ?? '').trim())
    || (onlyKnown && !known.has(String(r.dimensions?.DEPT_ID ?? '').trim())) ? t : t + (r.measures?.DoanhThu || 0)), 0);
  const out = [];
  for (const [k, label] of [['uoc', 'Từ đầu tháng'], ['m1', 'Kỳ M-1'], ['y1', 'Cùng kỳ năm trước']]) {
    const a = sum(deptRows[k], true), b = sum(mchRows[k], false);
    if (Math.abs(a - b) > Math.max(1000, Math.abs(a) * 0.005)) {
      out.push(`${label}: tổng doanh thu ở sheet này lệch ${Math.round(b - a).toLocaleString('vi-VN')}đ so với sheet "Ngành hàng". Nguồn theo mã hàng của kỳ này có thể chưa đồng bộ đủ, báo IT kiểm tra.`);
    }
  }
  return out;
}

async function runNganhHangBrgReport(definition, filterValues = {}) {
  const sheet = SHEET_OPTIONS.find(o => o.value === filterValues.sheet) || SHEET_OPTIONS[0];
  const isMch = sheet.value !== SHEET_OPTIONS[0].value;
  const targetDomain = definition.targetDomain;
  if (!targetDomain) {
    throw new Error('Báo cáo thiếu DefinitionJson.targetDomain (vd "sales-targets-nganhhang-dt" hoặc "sales-targets-nganhhang-dt-ldtd") — SourceType=\'nganhHangBrg\' bắt buộc phải khai domain Chỉ tiêu riêng của báo cáo đó.');
  }
  // null khi targetDomain không có trong map (hiện tại luôn có, vì runner
  // này chỉ phục vụ đúng 2 báo cáo ngành hàng doanh thu) — khi đó BỎ QUA
  // override hoàn toàn (giữ hành vi CŨ ở mọi trường hợp), an toàn hơn ném lỗi.
  const dailyStoreTargetDomain = DAILY_STORE_TARGET_DOMAIN_MAP[targetDomain] || null;
  const dailyStoreTargetLabel = DAILY_STORE_TARGET_LABEL_MAP[dailyStoreTargetDomain] || 'Chỉ tiêu doanh thu hàng ngày';
  const dwhPool = await getPool('DWH');
  const range = resolveRequestedRange(filterValues);
  const lastYearRange = { from: shiftYearMinus1(range.from), to: shiftYearMinus1(range.to) };
  // monthMinus1Range (bản mới, theo yêu cầu người dùng — "% so cùng M-1")
  // — xem chú thích đầy đủ ở shiftMonthMinus1().
  const monthMinus1Range = { from: shiftMonthMinus1(range.from), to: shiftMonthMinus1(range.to) };
  // customRange (bản 12.46, "So sánh tuỳ chỉnh") — null nếu người xem
  // KHÔNG chọn bộ lọc, báo cáo chạy ĐÚNG như trước.
  const customRange = getCustomComparisonRange(filterValues);

  const fetchDomain = async (domain, dateRange) => {
    const blockDefinition = { domain, filters: [{ field: 'eventDate', type: 'dateRange' }] };
    const raw = await fetchAllReportRows(dwhPool, blockDefinition, { eventDate: dateRange });
    return aggregateDailyRowsByEntity(raw, dateRange.to);
  };

  const forecast = describeForecast(range.to, vietnamTodayISO());
  const [currentRows, lastYearRows, m1Rows, customRows, uocRows] = await Promise.all([
    fetchDomain(DOANHTHU_DOMAIN, range),
    fetchDomain(DOANHTHU_DOMAIN, lastYearRange),
    fetchDomain(DOANHTHU_DOMAIN, monthMinus1Range),
    customRange ? fetchDomain(DOANHTHU_DOMAIN, customRange) : Promise.resolve([]),
    forecast.range ? fetchDomain(DOANHTHU_DOMAIN, forecast.range) : Promise.resolve([])
  ]);

  // loadNganhHangTargetsProportional (bản 10.1) THAY cho
  // runSalesTargetsBlockRange() — chia chỉ tiêu theo tỷ lệ số ngày khi
  // khoảng ngày xem báo cáo không tròn 1 (hay nhiều) tháng, xem chú thích
  // đầy đủ ở định nghĩa hàm.
  const scope = await loadStoreScope(filterValues);
  // Chỉ tiêu ngành hàng khai chung cả công ty, không chia được cho từng siêu thị.
  const targetMap = scope || isMch ? new Map() : await loadNganhHangTargetsProportional(dwhPool, targetDomain, range);

  // Bản 10.17/10.18 (theo yêu cầu người dùng — "chọn siêu thị thì sẽ lấy
  // chỉ tiêu theo siêu thị ở phần chỉ tiêu doanh thu hàng ngày... báo cáo
  // HCRC lấy Chỉ tiêu HCRC, báo cáo LDTD lấy Chỉ tiêu Lãnh đạo Tập đoàn") —
  // đọc Chỉ tiêu hàng ngày ĐÚNG domain của BÁO CÁO ĐANG CHẠY
  // (dailyStoreTargetDomain, suy từ targetDomain ở trên — xem
  // DAILY_STORE_TARGET_DOMAIN_MAP), CÙNG bảng `dwh.SalesTargets`, theo
  // TỪNG SIÊU THỊ/NGÀY (xem lib/salesTargetsReader.js), 1 LẦN cho CẢ báo
  // cáo, dùng khi tính dòng "Tổng cộng" từng khối bên dưới (xem
  // stkFilterBySection/dailyStoreOverrideBySection). EntityCode của domain
  // này LÀ mã Điểm CHUẨN (MaDiem) — KHÁC STK_ID thô của domain doanh thu
  // ngành hàng — nên lưu vào Map khoá theo MaDiem, dịch qua stkLookup lúc
  // dùng. dailyStoreTargetDomain = null (không có map) -> bỏ qua, Map rỗng.
  const stores = await loadRevenueStores(filterValues, range.to);
  const dailyStoreTargetRows = dailyStoreTargetDomain
    ? await runSalesTargetsBlockRange(dwhPool, dailyStoreTargetDomain, range.from, range.to, stores.targetOn)
    : [];
  const dailyStoreTargetByMaDiem = new Map(dailyStoreTargetRows.map((r) => [r.entityCode, r.ChiTieuDoanhThu || 0]));

  // isExcludedStk() LẤY THẲNG từ loadStkClassifier() (bản mới, 21/12/2026 — review
  // độc lập bắt lỗi THẬT: bản đầu tự dựng qua stkLookup — CHỈ MaStkMoi,
  // xem buildStkIdLookup() — BỎ SÓT STK_ID CŨ của 1 mã Điểm Kho từng đổi
  // mã, khiến `lastYearRows`/`customRows` mang mã CŨ đó KHÔNG bị nhận
  // diện là Kho. Dùng CHUNG đúng `isExcludedStk` đã có sẵn ở loadStkClassifier()
  // (gồm CẢ MaStkCu lẫn MaStkMoi qua buildKhoStkIdSet()) — truyền vào MỌI
  // lần gọi groupByDeptId() bên dưới (kể cả 2 lần gọi với
  // stkIdFilterSet=null) để Kho KHÔNG BAO GIỜ lẫn vào bất kỳ tổng nào của
  // báo cáo này, bất kể kỳ M/M-1/Y-1/custom.
  const classifier = await loadStkClassifier(stores, scope);
  const { isNsoStk, isClosedStk, isExcludedStk, stkLookup } = classifier;

  const lflStkIds = new Set();
  const nsoStkIds = new Set();
  const closedStkIds = new Set();
  for (const r of [...currentRows, ...lastYearRows, ...m1Rows, ...customRows, ...uocRows]) {
    const stk = String(r.dimensions?.STK_ID ?? '').trim(); // xem chú thích .trim() ở groupByDeptId()
    if (!stk) continue;
    // Loại Kho NGAY khi xây 2 tập lọc mặc định (bản mới, review độc lập —
    // ĐÚNG bằng xây, không chỉ ĐÚNG nhờ groupByDeptId() lọc lại sau) — nếu
    // sau này có nơi khác dùng thẳng stkFilterBySection.lfl/.nso mà QUÊN
    // truyền isExcludedStk riêng, Kho vẫn không lọt vào vì đã bị loại từ gốc.
    if (isExcludedStk(stk)) continue;
    if (isClosedStk(stk)) closedStkIds.add(stk);
    else if (isNsoStk(stk)) nsoStkIds.add(stk);
    else lflStkIds.add(stk);
  }

  // 3 bộ lọc "Siêu thị" ĐỘC LẬP theo từng khối (bản 9.90, theo yêu cầu
  // người dùng — "3 filter theo Total/LFL/NSO: chọn siêu thị") — NGƯỜI
  // DÙNG chọn thêm 1 TẬP CON của đúng khối đó (không chọn = giữ nguyên mặc
  // định như trước: BRG = mọi siêu thị, LFL/NSO = đúng 2 tập đã phân loại
  // ở trên) — khớp quy ước "rỗng = không lọc" dùng xuyên suốt hệ thống (xem
  // lib/coreZeroStockRunner.js). Khối LFL/NSO: lựa chọn NGƯỜI DÙNG giao với
  // đúng tập mặc định của khối đó (lỡ chọn nhầm 1 STK_ID thuộc khối kia
  // không có tác dụng gì, luôn AN TOÀN đúng nghĩa khối). Khối BRG không có
  // tập mặc định nào để giao (vốn "mọi siêu thị") — lựa chọn người dùng
  // dùng THẲNG làm tập lọc.
  const parseBranchFilter = (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : []);
  const selectedBrg = parseBranchFilter(filterValues.branchesBrg);
  const selectedLfl = parseBranchFilter(filterValues.branchesLfl);
  const selectedNso = parseBranchFilter(filterValues.branchesNso);
  const intersectSet = (baseSet, selected) => {
    if (!selected.length) return baseSet;
    const selectedSet = new Set(selected);
    const out = new Set();
    for (const v of baseSet) if (selectedSet.has(v)) out.add(v);
    return out;
  };
  const stkFilterBySection = {
    brg: selectedBrg.length ? new Set(selectedBrg) : null,
    lfl: intersectSet(lflStkIds, selectedLfl),
    nso: intersectSet(nsoStkIds, selectedNso),
    closed: closedStkIds
  };

  // Bản 10.17/10.18 — tính Chỉ tiêu hàng ngày (đúng domain báo cáo đang
  // chạy — xem dailyStoreTargetDomain/dailyStoreTargetByMaDiem ở trên) GHI
  // ĐÈ cho dòng "Tổng cộng" từng khối, CHỈ khi người dùng CHỦ ĐỘNG chọn ≥1
  // siêu thị ở ĐÚNG bộ lọc của khối đó (selectedBrg/Lfl/Nso — mảng NGƯỜI
  // DÙNG chọn, KHÁC stkFilterBySection ở trên vốn LUÔN là 1 Set dù không
  // chọn gì, không phân biệt được "không chọn" với "chọn đúng bằng tập mặc
  // định"). KHÔNG chọn gì -> giữ nguyên hành vi CŨ (null, xem
  // buildSegmentRows) — người dùng xác nhận không muốn đổi màn hình mặc
  // định. STK_ID chưa khai "Ánh xạ Điểm - STK_ID" (không tra được mã Điểm)
  // bị BỎ QUA khi cộng (không đóng góp gì, không chặn cả báo cáo) — cảnh
  // báo riêng cho người dùng tự biết qua `warnings`.
  const sumDailyStoreTargetForStks = (stkIds) => {
    let sum = 0;
    let unmatched = 0;
    for (const stk of stkIds) {
      // isExcludedStk() (bản mới, 21/12/2026) — review độc lập bắt lỗi THẬT:
      // dropdown "Siêu thị" đã loại Kho khỏi lựa chọn (xem
      // resolveNganhHangBranchOptions()), NHƯNG `selected` ở đây đến
      // THẲNG từ filterValues.branchesBrg/Lfl/Nso — nếu lỡ có mã Kho lọt
      // vào (vd filter preset lưu từ trước lúc chưa có fix này, hoặc gọi
      // thẳng API không qua dropdown), vòng lặp cũ VẪN cộng Chỉ tiêu của
      // Kho vào dòng "Tổng cộng" dù `groupByDeptId()` đã loại doanh thu
      // Kho khỏi đúng dòng đó — ra Chỉ tiêu > 0 mà Doanh thu không có
      // phần tương ứng, sai %hoàn thành. Loại Kho NGAY tại đây, cùng
      // nguyên tắc "Kho không tính" áp dụng xuyên suốt hàm này.
      // .trim() (review độc lập bắt lỗi THẬT) — `stk` đến từ
      // `filterValues.branchesBrg/Lfl/Nso` (chuỗi NGƯỜI DÙNG/API gửi lên,
      // KHÔNG chắc đã trim), trong khi `khoStkIdSet` (đằng sau
      // `isExcludedStk()`) luôn chứa STK_ID ĐÃ trim (qua `parseStkList()` —
      // xem lib/diemStkMapping.js) — thiếu `.trim()` ở đây sẽ khiến 1 mã
      // Kho lỡ có khoảng trắng thừa KHÔNG khớp Set, lọt qua y hệt lỗi đã
      // sửa ở `groupByDeptId()` cho trường hợp STK_ID đọc thẳng từ JSON.
      const stkTrimmed = String(stk).trim();
      if (isExcludedStk(stkTrimmed)) continue;
      // .trim() dùng CHUNG (bản mới) — stkLookup cũng chỉ có key ĐÃ trim,
      // cùng lý do ở isExcludedStk() ngay trên.
      const maDiem = stkLookup.get(stkTrimmed)?.maDiem;
      if (!maDiem) { unmatched++; continue; }
      sum += dailyStoreTargetByMaDiem.get(maDiem) || 0;
    }
    return { sum, unmatched };
  };
  // Người chỉ được xem vài siêu thị (quy tắc A12): cộng chỉ tiêu của các siêu thị đó, đã theo quy tắc cửa hàng đã đóng như doanh thu. null = không có siêu thị nào.
  const sumDailyStoreTargetInScope = (section) => {
    const keys = [...stores.mapping].filter(([key, info]) => {
      const stk = info.maStkMoi[0];
      if (!stk || isExcludedStk(stk) || !scope.hasMaDiem(stores.maDiemOf(key))) return false;
      return section === 'brg' || (!info.dongCua && (section === 'nso') === isNsoStk(stk));
    }).map(([key]) => key);
    return keys.length ? keys.reduce((sum, key) => sum + (dailyStoreTargetByMaDiem.get(key) || 0), 0) : null;
  };
  const dailyStoreOverrideBySection = {};
  const dailyStoreOverrideWarnings = [];
  for (const [key, selected] of [['brg', selectedBrg], ['lfl', selectedLfl], ['nso', selectedNso]]) {
    if (!selected.length && scope && dailyStoreTargetDomain) {
      dailyStoreOverrideBySection[key] = sumDailyStoreTargetInScope(key);
      continue;
    }
    if (!selected.length || !dailyStoreTargetDomain) { dailyStoreOverrideBySection[key] = null; continue; }
    const { sum, unmatched } = sumDailyStoreTargetForStks(selected);
    dailyStoreOverrideBySection[key] = sum;
    if (unmatched > 0) {
      const sectionLabel = SECTIONS.find((s) => s.key === key).headerLabel;
      dailyStoreOverrideWarnings.push(`Khối "${sectionLabel}": ${unmatched} mã siêu thị đã chọn chưa khai "Ánh xạ Điểm - STK_ID", bỏ qua khi cộng ${dailyStoreTargetLabel} vào dòng Tổng cộng (số có thể thấp hơn thực tế).`);
    }
  }

  // "Bỏ hàng hỏng hủy" (bản 9.90, theo yêu cầu người dùng) — xem chú thích
  // đầy đủ ở computeRowFields(). filterValues.excludeHongHuy đến từ ô lọc
  // `type:'select'` (giá trị chuỗi '1'/'' — xem seedNganhHangReports.js),
  // chấp nhận cả boolean true cho an toàn nếu sau này đổi kiểu ô lọc.
  const excludeHongHuy = filterValues.excludeHongHuy === '1' || filterValues.excludeHongHuy === true;

  // Bản 9.77 (theo yêu cầu người dùng — "up ngành hàng nào chỉ hiện ra
  // được báo cáo ngành hàng đó"): hiện ngành hàng đã có Chỉ tiêu trong
  // ĐÚNG kỳ/khoảng ngày đang xem (targetMap — xây từ
  // loadNganhHangTargetsProportional() ở trên, đã cộng dồn theo
  // entityCode cho khoảng [range.from, range.to]).
  //
  // Bản 10.10 (theo yêu cầu người dùng — "lấy được thông tin doanh thu
  // ngay cả khi không có dữ liệu chỉ tiêu"): MỞ RỘNG thêm — ngành hàng
  // CÓ DOANH THU THẬT (kỳ hiện tại HOẶC cùng kỳ năm trước, ở BẤT KỲ
  // STK_ID nào, không lọc theo khối/bộ lọc Siêu thị — đúng tinh thần
  // "Toàn hệ thống BRG" nhìn thấy mọi phát sinh) CŨNG hiện dòng dù CHƯA
  // có Chỉ tiêu kỳ đó — trước đây bị ẩn hẳn, đúng lỗi người dùng báo cáo.
  // Dùng groupByDeptId(..., null) = không lọc STK_ID, chỉ để biết ngành
  // hàng đó CÓ PHÁT SINH gì không, KHÔNG dùng map này để lấy số liệu hiển
  // thị (số liệu hiển thị vẫn đọc từ currentMap/lastYearMap RIÊNG của
  // từng khối trong buildSegmentRows() như cũ, không đổi).
  // Bản 14.74: thêm ngành hàng chỉ có doanh thu tháng trước (M-1) hoặc ở khoảng "So sánh tuỳ chỉnh", để số so sánh của
  // dòng Tổng cộng đủ mọi ngành. Không có Chỉ tiêu và không có doanh thu ở kỳ nào thì vẫn ẩn.
  const deptsWithRevenue = [currentRows, lastYearRows, m1Rows, customRows, uocRows].map(r => groupByDeptId(r, null, isExcludedStk));
  const nganhHangToShow = NGANH_HANG_LIST.filter(item =>
    targetMap.has(item.code) || deptsWithRevenue.some(m => m.has(item.code))
  );

  // B2B trong bán lẻ và sheet MCH3, MCH5 (bản 18.0). Kỳ đang xem và kỳ tính Ước nằm liền nhau nên đọc chung 1 lần.
  const periods = {
    m: range, m1: monthMinus1Range, y1: lastYearRange, uoc: forecast.range, custom: customRange,
    mUoc: { from: forecast.range && forecast.range.from < range.from ? forecast.range.from : range.from, to: range.to }
  };
  const cache = filterValues.__heavyDataCache;
  const b2b = await withRequestCache(cache, 'nganhHangBrg:b2b', async () => {
    const [m, m1, y1] = await Promise.all([periods.mUoc, periods.m1, periods.y1].map(r => loadB2BSales(dwhPool, r, stores, isExcludedStk)));
    return { m, m1, y1, uoc: m };
  });
  const deptRows = { m: currentRows, m1: m1Rows, y1: lastYearRows, uoc: uocRows, custom: customRows };
  const mch = isMch ? await loadMchData({ sheet: sheet.value, periods, classifier, scope, cache }) : null;
  let keyOfSale = mch && mch.keyOf;
  if (!mch) {
    const deptOfSku = await loadDeptOfSkus(dwhPool, ['m', 'm1', 'y1'].flatMap(k => b2b[k].sales));
    keyOfSale = sale => (deptOfSku.has(sale.skuId) ? `${sale.stk}|${deptOfSku.get(sale.skuId)}` : null);
  }
  const sourceRows = mch ? { ...mch.rows } : deptRows;
  for (const k of ['m', 'm1', 'y1', 'uoc']) attachB2B(sourceRows[k], sumB2B(b2b[k].sales, periods[k], keyOfSale));

  const totalHasClosed = !selectedBrg.length || selectedBrg.some(stk => closedStkIds.has(stk.trim())); // người xem có thể chọn riêng vài siêu thị
  const sections = !closedStkIds.size ? SECTIONS : [
    totalHasClosed ? { ...SECTIONS[0], totalLabel: `${SECTIONS[0].totalLabel} (gồm cửa hàng đã đóng)` } : SECTIONS[0],
    ...SECTIONS.slice(1),
    { key: 'closed', headerLabel: CLOSED_GROUP_LABEL, totalLabel: CLOSED_TOTAL_LABEL, color: CLOSED_SECTION_COLOR, isGrandTotal: false, targetSuffix: '_DONG_CUA' } // không có chỉ tiêu riêng
  ];
  let rows = [];
  let thieuLaiGopB2b = false;
  for (const section of sections) {
    const mapOf = (k) => groupByDeptId(sourceRows[k], stkFilterBySection[section.key], isExcludedStk);
    const segment = buildSegmentRows({
      section, targetMap, excludeHongHuy, ratio: forecast.ratio, list: mch ? mch.list : nganhHangToShow, hideEmpty: isMch,
      maps: { m: mapOf('m'), m1: mapOf('m1'), y1: mapOf('y1'), uoc: mapOf('uoc'), custom: customRange ? mapOf('custom') : null },
      overrideChiTieuTotal: isMch ? null : dailyStoreOverrideBySection[section.key]
    });
    rows = rows.concat(segment.rows);
    thieuLaiGopB2b = thieuLaiGopB2b || segment.thieuLaiGopB2b;
  }

  // customColumns/customGroup/customSuperGroup (bản 12.46, "So sánh tuỳ
  // chỉnh") — CHỈ thêm khi customRange có giá trị; mirror cách "Giá trị
  // hàng hỏng hủy" tự có 1 banner CẤP 1 riêng ở trên (groupLabels chỉ 1
  // phần tử) để dải màu banner không bị hở.
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'thucDatSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Doanh thu — Thực đạt (Tổng)' })
    : [];
  const layout = describeLayout(sheet.value, forecast);
  const columns = describeColumns([...layout.columns, ...customColumns]);
  assignSttIfPresent(rows, columns);

  const warnings = [
    ...(mch ? mch.updated.warnings : []),
    ...(scope && !isMch ? ['Chỉ tiêu từng ngành hàng khai chung cho cả công ty nên không hiện khi tài khoản chỉ được xem một số siêu thị. Chỉ tiêu ở dòng tổng là của các siêu thị đó.'] : []),
    ...otherDeptWarning(currentRows, stkFilterBySection.brg, isExcludedStk, filterValues, range),
    ...(excludeHongHuy
      ? ['Bộ lọc "Bỏ hàng hỏng hủy" đang BẬT — cột "Giá trị hàng hỏng hủy" vẫn hiện đúng số thật, nhưng Lãi gộp (Giá trị/Tỷ lệ, cả % so chỉ tiêu/% so cùng kỳ năm trước) KHÔNG trừ hàng hỏng hủy nữa (= margin thô theo doanh thu).']
      : []),
    ...(isMch ? [] : dailyStoreOverrideWarnings),
    ...(forecast.range ? [] : [`${forecast.note}.`]),
    ...[
      b2bLoadWarning(b2b.m.error || b2b.m1.error || b2b.y1.error), thieuLaiGopB2b && THIEU_LAI_GOP_NOTE, mch && missingGroupWarning(mch.items)
    ].filter(Boolean),
    ...(mch ? compareSources(deptRows, mch.rows, isExcludedStk) : [])
  ];

  const customGroup = customRange
    ? buildCustomComparisonGroup({ keys: ['thucDatSoSanh', 'tySoSoSanh'], baseColor: 'blue' })
    : null;
  const columnGroups = customGroup ? [...layout.columnGroups, customGroup] : layout.columnGroups;
  const columnSuperGroups = customGroup
    ? [...layout.columnSuperGroups, { label: customGroup.label, color: customGroup.color, groupLabels: [customGroup.label] }]
    : layout.columnSuperGroups;

  return addClosedStoresNote({
    columns,
    rows,
    columnGroups,
    columnSuperGroups,
    warnings,
    ...(isMch ? { displayTitle: resolveTitleWithDate(sheetTitle(definition, sheet), filterValues, '/'), updatedLabel: updatedText(mch.updated.label) } : {}),
    periodLabel: appendCustomComparisonNote([buildPeriodLabel(definition, range), forecast.note].filter(Boolean).join(' · '), customRange)
  }, stores, earliestFrom(range, monthMinus1Range, lastYearRange, customRange), { shown: stores.countClosed([...closedStkIds].map(stk => stkLookup.get(stk)?.maDiem)) });
}

module.exports = { NGANH_HANG_SHEET_OPTIONS: SHEET_OPTIONS, runNganhHangBrgReport, resolveNganhHangBranchOptions };
