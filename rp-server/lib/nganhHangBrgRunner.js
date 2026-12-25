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
const { assignSttIfPresent } = require('./reportCellFormat');
const { loadLatestDimensionsForDomain } = require('./reportFactsHelpers');
const { runSalesTargetsBlockRange } = require('./salesTargetsReader');
const { formatDateVN } = require('./reportTitleDate');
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

// Mỗi 1 trong 8 chỉ số (4 Doanh thu + 4 Lãi gộp) có đúng 3 cột con
// Total/Bán lẻ/Bán buôn — ĐÚNG cấu trúc file mẫu Excel gốc (24 cột giá trị).
const COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'maNganhHang', label: 'Mã ngành hàng' },
  { key: 'tenNganhHang', label: 'Ngành hàng', width: 2 },
  { key: 'chiTieuTotal', label: 'Total', width: 1.2 },
  { key: 'chiTieuBanLe', label: 'Bán lẻ', width: 1.2 },
  { key: 'chiTieuBanBuon', label: 'Bán buôn', width: 1.2 },
  { key: 'thucDatTotal', label: 'Total', width: 1.2 },
  { key: 'thucDatBanLe', label: 'Bán lẻ', width: 1.2 },
  { key: 'thucDatBanBuon', label: 'Bán buôn', width: 1.2 },
  { key: 'tyLeDatTotal', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'tyLeDatBanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'tyLeDatBanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  // m1* (bản mới, theo yêu cầu người dùng — "% so cùng M-1") — ĐẶT NGAY
  // SAU "% so chỉ tiêu", TRƯỚC "% so cùng kỳ năm trước" (đúng thứ tự người
  // dùng chỉ rõ) — mirror HOÀN TOÀN công thức/quy ước "—" của cungKy* ngay
  // dưới đây, chỉ khác kỳ so sánh (lùi 1 THÁNG thay vì 1 NĂM).
  { key: 'm1Total', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'm1BanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'm1BanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  { key: 'cungKyTotal', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'cungKyBanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'cungKyBanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  { key: 'giaTriHongHuyTotal', label: 'Total', width: 1.2 },
  { key: 'giaTriHongHuyBanLe', label: 'Bán lẻ', width: 1.2 },
  { key: 'giaTriHongHuyBanBuon', label: 'Bán buôn', width: 1.2 },
  // chiTieuLaiGop* (bản 9.99, theo yêu cầu người dùng — "đưa các cột lãi
  // gộp chỉ tiêu tổng bán buôn bán lẻ") — HIỆN SỐ CHỈ TIÊU LÃI GỘP THÔ
  // (Total/Bán lẻ/Bán buôn), KHÁC "% so chỉ tiêu" ngay sau (đó là TỶ LỆ,
  // không phải số tiền) — mirror đúng cấu trúc "Doanh thu — Chỉ tiêu"
  // (Chỉ tiêu số tiền đứng TRƯỚC % so chỉ tiêu). Biến chiTieuLaiGopTotal/
  // hasChiTieuLaiGop* ĐÃ được tính sẵn trong computeRowFields() (dùng cho
  // % so chỉ tiêu từ bản 9.73/9.74), chỉ THÊM vào object trả về, không
  // tính lại.
  { key: 'chiTieuLaiGopTotal', label: 'Total', width: 1.2 },
  { key: 'chiTieuLaiGopBanLe', label: 'Bán lẻ', width: 1.2 },
  { key: 'chiTieuLaiGopBanBuon', label: 'Bán buôn', width: 1.2 },
  // tyLeLaiGopSoChiTieu* (bản 9.98, theo yêu cầu người dùng — "đứng cạnh
  // hàng hỏng hủy, đứng trước lãi gộp tỷ lệ") — ĐỔI VỊ TRÍ lên NGAY SAU
  // "Giá trị hàng hỏng hủy", TRƯỚC "Lãi gộp — Tỷ lệ"/"Giá trị" (trước đây
  // nằm cuối cùng, ngay trước "% so cùng kỳ năm trước") — CHỈ đổi thứ tự
  // hiển thị, KHÔNG đổi field/công thức tính (đã có từ bản 9.73/9.74).
  { key: 'tyLeLaiGopSoChiTieuTotal', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'tyLeLaiGopSoChiTieuBanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'tyLeLaiGopSoChiTieuBanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  { key: 'tyLeLaiGopTotal', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'tyLeLaiGopBanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'tyLeLaiGopBanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  { key: 'giaTriLaiGopTotal', label: 'Total', width: 1.2 },
  { key: 'giaTriLaiGopBanLe', label: 'Bán lẻ', width: 1.2 },
  { key: 'giaTriLaiGopBanBuon', label: 'Bán buôn', width: 1.2 },
  // laiGopM1* (bản mới, theo yêu cầu người dùng) — ĐẶT NGAY SAU "Giá trị",
  // TRƯỚC "% so cùng kỳ năm trước" cuối nhóm (đúng thứ tự người dùng chỉ
  // rõ) — mirror HOÀN TOÀN công thức/quy ước "—" của laiGopCungKy* ngay
  // dưới đây (so Lãi gộp Giá trị ĐÃ TRỪ hàng hỏng hủy với CÙNG kỳ đó của
  // M-1, cũng đã trừ hàng hỏng hủy của M-1 — xem computeRowFields()).
  { key: 'laiGopM1Total', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'laiGopM1BanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'laiGopM1BanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 },
  { key: 'laiGopCungKyTotal', label: 'Total', format: 'percent', width: 0.9 },
  { key: 'laiGopCungKyBanLe', label: 'Bán lẻ', format: 'percent', width: 0.9 },
  { key: 'laiGopCungKyBanBuon', label: 'Bán buôn', format: 'percent', width: 0.9 }
];

// COLUMN_SUPER_GROUPS (bản 9.73, theo yêu cầu người dùng — gửi file mẫu
// Excel gốc có 3 CẤP tiêu đề: "Doanh thu"/"Lãi gộp" (CẤP 1, gộp ngang 4
// nhóm con mỗi bên) -> 4 nhóm con mỗi bên (CẤP 2, "Chỉ tiêu"/"Thực đạt"/
// "% so chỉ tiêu"/"% so cùng kỳ năm trước") -> Total/Bán lẻ/Bán buôn (CẤP
// 3) — trước đây CHỈ có CẤP 2+3 (COLUMN_GROUPS ở trên đã TỰ GHÉP tên CẤP 1
// vào label, vd "Doanh thu — Chỉ tiêu", thay vì vẽ thêm 1 dòng banner
// riêng như file mẫu).
//
// "Giá trị hàng hỏng hủy" (cột MỚI THÊM bản 9.68, KHÔNG có trong file mẫu
// Excel gốc) — bản đầu (9.73) để "trôi nổi" không thuộc super-group nào,
// nhưng để TRỐNG cả dòng banner CẤP 1 ngay phía trên nó tạo 1 khoảng
// TRẮNG xen giữa "Doanh thu"/"Lãi gộp", nhìn ĐỨT QUÃNG — người dùng phản
// hồi bản 9.74 ("merge cái dòng ở trên cho đồng bộ liền mạch... nhìn nó
// đẹp") — giờ CŨNG có banner CẤP 1 riêng (tự nó 1 nhóm, `groupLabels` chỉ
// có đúng 1 phần tử) để dòng banner trên cùng liền 1 dải màu không hở,
// KHÔNG gộp chung banner với "Doanh thu"/"Lãi gộp" (vẫn là 1 cụm riêng,
// chỉ đổi từ "không vẽ gì" sang "tự vẽ banner của chính nó"). Cơ chế dựng
// dòng banner xem lib/exportExcel.js:addReportSheet()/lib/exportPdf.js:
// drawHeader()/rp-user/src/components/DataTable.jsx:buildSuperHeader().
const COLUMN_SUPER_GROUPS = [
  {
    label: 'Doanh thu', color: '1F3B57',
    // 'Doanh thu — % so cùng M-1' (bản mới, theo yêu cầu người dùng) —
    // chèn ĐÚNG vị trí giữa "% so chỉ tiêu" và "% so cùng kỳ năm trước",
    // khớp thứ tự cột thật ở COLUMNS/COLUMN_GROUPS.
    groupLabels: ['Doanh thu — Chỉ tiêu', 'Doanh thu — Thực đạt', 'Doanh thu — % so chỉ tiêu', 'Doanh thu — % so cùng M-1', 'Doanh thu — % so cùng kỳ năm trước']
  },
  {
    // Mã hex riêng (không dùng tên 'red' có sẵn) — GIỐNG CÁCH 2 super-group
    // trên/dưới đã làm (1F3B57/7A3E13 đều là hex riêng, ĐẬM hơn hẳn màu
    // nhóm con bên dưới để tạo phân cấp rõ "dòng trên đậm, dòng dưới nhạt")
    // — dùng thẳng tên 'red' sẽ ra CÙNG 1 màu nhạt (E3B8B5) với dòng nhóm
    // con ngay bên dưới, mất phân cấp, nhìn 2 dòng dính thành 1 khối không
    // rõ ranh giới (khác hẳn 2 bên cạnh).
    label: 'Giá trị hàng hỏng hủy', color: '8B2E2E',
    groupLabels: ['Giá trị hàng hỏng hủy']
  },
  {
    // bản 9.98/9.99 — "Chỉ tiêu"/"% so chỉ tiêu" chuyển LÊN ĐẦU nhóm Lãi
    // gộp (theo yêu cầu người dùng), khớp đúng thứ tự mới trong
    // COLUMNS/COLUMN_GROUPS.
    label: 'Lãi gộp', color: '7A3E13',
    // 'Lãi gộp — % so M-1' (bản mới, theo yêu cầu người dùng) — chèn ĐÚNG
    // vị trí giữa "Giá trị" và "% so cùng kỳ năm trước", khớp thứ tự cột
    // thật ở COLUMNS/COLUMN_GROUPS.
    groupLabels: ['Lãi gộp — Chỉ tiêu', 'Lãi gộp — % so chỉ tiêu', 'Lãi gộp — Tỷ lệ', 'Lãi gộp — Giá trị', 'Lãi gộp — % so M-1', 'Lãi gộp — % so cùng kỳ năm trước']
  }
];

const COLUMN_GROUPS = [
  { label: 'Doanh thu — Chỉ tiêu', color: 'green', keys: ['chiTieuTotal', 'chiTieuBanLe', 'chiTieuBanBuon'] },
  { label: 'Doanh thu — Thực đạt', color: 'green', keys: ['thucDatTotal', 'thucDatBanLe', 'thucDatBanBuon'] },
  { label: 'Doanh thu — % so chỉ tiêu', color: 'green', keys: ['tyLeDatTotal', 'tyLeDatBanLe', 'tyLeDatBanBuon'] },
  { label: 'Doanh thu — % so cùng M-1', color: 'green', keys: ['m1Total', 'm1BanLe', 'm1BanBuon'] },
  { label: 'Doanh thu — % so cùng kỳ năm trước', color: 'green', keys: ['cungKyTotal', 'cungKyBanLe', 'cungKyBanBuon'] },
  { label: 'Giá trị hàng hỏng hủy', color: 'red', keys: ['giaTriHongHuyTotal', 'giaTriHongHuyBanLe', 'giaTriHongHuyBanBuon'] },
  { label: 'Lãi gộp — Chỉ tiêu', color: 'orange', keys: ['chiTieuLaiGopTotal', 'chiTieuLaiGopBanLe', 'chiTieuLaiGopBanBuon'] },
  { label: 'Lãi gộp — % so chỉ tiêu', color: 'orange', keys: ['tyLeLaiGopSoChiTieuTotal', 'tyLeLaiGopSoChiTieuBanLe', 'tyLeLaiGopSoChiTieuBanBuon'] },
  { label: 'Lãi gộp — Tỷ lệ', color: 'orange', keys: ['tyLeLaiGopTotal', 'tyLeLaiGopBanLe', 'tyLeLaiGopBanBuon'] },
  { label: 'Lãi gộp — Giá trị', color: 'orange', keys: ['giaTriLaiGopTotal', 'giaTriLaiGopBanLe', 'giaTriLaiGopBanBuon'] },
  { label: 'Lãi gộp — % so M-1', color: 'orange', keys: ['laiGopM1Total', 'laiGopM1BanLe', 'laiGopM1BanBuon'] },
  { label: 'Lãi gộp — % so cùng kỳ năm trước', color: 'orange', keys: ['laiGopCungKyTotal', 'laiGopCungKyBanLe', 'laiGopCungKyBanBuon'] }
];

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

// Tính 1 dòng ngành hàng (hoặc dòng "Tổng cộng" — khi gọi với measures đã
// CỘNG DỒN sẵn từ 12 ngành hàng, isTotalRow=true để biết nhãn/màu riêng).
// `current`/`lastYear`/`target` — object measures thô đọc được (hoặc sums
// cộng dồn khi tính dòng Tổng cộng), `hasLastYear*`/`hasChiTieu*` — cờ
// phân biệt "KHÔNG có dữ liệu" (null, hiện "—") với "có dữ liệu = 0".
// excludeHongHuy (bản 9.90, theo yêu cầu người dùng — "Bỏ Hàng hỏng hủy:
// không đưa hàng hỏng hủy vào và lãi theo doanh thu không trừ hàng hỏng
// hủy", bộ lọc TUỲ CHỌN trên rp-user) — khi BẬT, Giá trị hàng hỏng hủy
// KHÔNG còn trừ vào Lãi gộp (Giá trị/Tỷ lệ, cả kỳ hiện tại LẪN cùng kỳ năm
// trước) — Lãi gộp trở thành margin THÔ (laiGopGross), mẫu số "Tỷ lệ Lãi
// gộp Total" dùng thẳng Thực đạt Total (không trừ gì) thay vì "Doanh thu
// cuối". Cột "Giá trị hàng hỏng hủy" VẪN hiện đúng số THẬT (không ẩn/không
// về 0) — CHỈ đổi cách nó ảnh hưởng tới Lãi gộp, không đổi dữ liệu hiển
// thị của chính cột đó (minh bạch — người xem vẫn biết có bao nhiêu hàng
// hỏng hủy, chỉ là Lãi gộp không còn trừ đi).
// m1ThucDat/hasM1/m1GiaTriHongHuy/m1LaiGopGross/hasM1LaiGop (bản mới,
// theo yêu cầu người dùng — "% so cùng M-1") — mirror HOÀN TOÀN cách 5
// tham số lastYear*/hasLastYear* ở trên đã làm cho "% so cùng kỳ năm
// trước", chỉ khác kỳ so sánh là M-1 (lùi 1 THÁNG, xem shiftMonthMinus1())
// thay vì Y-1 (lùi 1 năm).
function computeRowFields({ thucDat, lastYearThucDat, hasLastYear, m1ThucDat, hasM1, giaTriHongHuy, lastYearGiaTriHongHuy, m1GiaTriHongHuy, laiGopGross, lastYearLaiGopGross, hasLastYearLaiGop, m1LaiGopGross, hasM1LaiGop, chiTieu, hasChiTieuBanLe, hasChiTieuBanBuon, chiTieuLaiGop, hasChiTieuLaiGopBanLe, hasChiTieuLaiGopBanBuon, excludeHongHuy }) {
  // Chỉ tiêu Bán lẻ/Bán buôn (bản 9.73, theo yêu cầu người dùng — "tách chỉ
  // tiêu bán buôn, bán lẻ") — TRƯỚC ĐÂY hệ thống chỉ có 1 số Chỉ tiêu THEO
  // TOÀN BỘ (Total), 2 cột Bán lẻ/Bán buôn LUÔN "—" (null cố định). Giờ file
  // nhập có 2 cột riêng (ChiTieuDoanhThuBanLe/BanBuon,
  // ChiTieuLaiGopBanLe/BanBuon — xem etl/server.js) — "Total" = CỘNG hai cột
  // lại (giống cách Thực đạt/Lãi gộp Total đã tính), "có dữ liệu" (khác "—")
  // khi ÍT NHẤT 1 trong 2 kênh có số — kênh còn thiếu coi như 0 khi cộng vào
  // Total (không phải "chưa nhập cả 2 kênh" mới tính là có dữ liệu, tránh ẩn
  // Total chỉ vì 1 kênh ít gặp chưa kịp nhập).
  const hasChiTieu = hasChiTieuBanLe || hasChiTieuBanBuon;
  const chiTieuTotal = (hasChiTieuBanLe ? chiTieu.banLe : 0) + (hasChiTieuBanBuon ? chiTieu.banBuon : 0);
  const hasChiTieuLaiGop = hasChiTieuLaiGopBanLe || hasChiTieuLaiGopBanBuon;
  const chiTieuLaiGopTotal = (hasChiTieuLaiGopBanLe ? chiTieuLaiGop.banLe : 0) + (hasChiTieuLaiGopBanBuon ? chiTieuLaiGop.banBuon : 0);
  // Hàng hỏng hủy gán HẾT cho kênh Bán lẻ (Bán buôn thường không có — theo
  // người dùng xác nhận bản 9.68) — cả kỳ hiện tại VÀ cùng kỳ năm trước.
  // hhTotal/hhBanLe/hhBanBuon — số THẬT, LUÔN dùng để HIỂN THỊ cột "Giá trị
  // hàng hỏng hủy" (xem cuối hàm) bất kể excludeHongHuy. calcHh* (bản 9.90)
  // — số dùng để TRỪ vào Lãi gộp, về 0 khi excludeHongHuy bật (xem chú
  // thích đầu hàm).
  const hhTotal = giaTriHongHuy.total;
  const hhBanLe = giaTriHongHuy.total;
  const hhBanBuon = 0;
  const hhTotalLY = lastYearGiaTriHongHuy.total;
  const hhBanLeLY = lastYearGiaTriHongHuy.total;
  const hhBanBuonLY = 0;
  // hhBanLeM1/hhBanBuonM1 (bản mới) — mirror HOÀN TOÀN 2 biến *LY ngay
  // trên, chỉ khác kỳ so sánh (M-1 thay vì Y-1).
  const hhBanLeM1 = m1GiaTriHongHuy.total;
  const hhBanBuonM1 = 0;
  const calcHhTotal = excludeHongHuy ? 0 : hhTotal;
  const calcHhBanLe = excludeHongHuy ? 0 : hhBanLe;
  const calcHhBanBuon = excludeHongHuy ? 0 : hhBanBuon;
  const calcHhBanLeLY = excludeHongHuy ? 0 : hhBanLeLY;
  const calcHhBanBuonLY = excludeHongHuy ? 0 : hhBanBuonLY;
  const calcHhBanLeM1 = excludeHongHuy ? 0 : hhBanLeM1;
  const calcHhBanBuonM1 = excludeHongHuy ? 0 : hhBanBuonM1;

  const doanhThuCuoiTotal = thucDat.total - calcHhTotal;

  const giaTriLaiGopBanLe = laiGopGross.banLe - calcHhBanLe;
  const giaTriLaiGopBanBuon = laiGopGross.banBuon - calcHhBanBuon;
  const giaTriLaiGopTotal = giaTriLaiGopBanLe + giaTriLaiGopBanBuon;

  const lastYearLaiGopBanLe = hasLastYearLaiGop ? (lastYearLaiGopGross.banLe - calcHhBanLeLY) : null;
  const lastYearLaiGopBanBuon = hasLastYearLaiGop ? (lastYearLaiGopGross.banBuon - calcHhBanBuonLY) : null;
  const lastYearLaiGopTotal = hasLastYearLaiGop ? (lastYearLaiGopBanLe + lastYearLaiGopBanBuon) : null;

  // m1LaiGop* (bản mới, theo yêu cầu người dùng) — mirror HOÀN TOÀN 3 biến
  // lastYearLaiGop* ngay trên (Lãi gộp Giá trị ĐÃ TRỪ hàng hỏng hủy của
  // ĐÚNG kỳ M-1, không phải trừ hàng hỏng hủy của kỳ hiện tại).
  const m1LaiGopBanLe = hasM1LaiGop ? (m1LaiGopGross.banLe - calcHhBanLeM1) : null;
  const m1LaiGopBanBuon = hasM1LaiGop ? (m1LaiGopGross.banBuon - calcHhBanBuonM1) : null;
  const m1LaiGopTotal = hasM1LaiGop ? (m1LaiGopBanLe + m1LaiGopBanBuon) : null;

  return {
    chiTieuTotal: hasChiTieu ? chiTieuTotal : null,
    chiTieuBanLe: hasChiTieuBanLe ? chiTieu.banLe : null,
    chiTieuBanBuon: hasChiTieuBanBuon ? chiTieu.banBuon : null,
    thucDatTotal: thucDat.total, thucDatBanLe: thucDat.banLe, thucDatBanBuon: thucDat.banBuon,
    tyLeDatTotal: hasChiTieu ? pctOrNull(thucDat.total, chiTieuTotal) : null,
    tyLeDatBanLe: hasChiTieuBanLe ? pctOrNull(thucDat.banLe, chiTieu.banLe) : null,
    tyLeDatBanBuon: hasChiTieuBanBuon ? pctOrNull(thucDat.banBuon, chiTieu.banBuon) : null,
    // m1Total/m1BanLe/m1BanBuon (bản mới, theo yêu cầu người dùng) — mirror
    // HOÀN TOÀN 3 dòng cungKy* ngay dưới đây, chỉ khác kỳ so sánh (M-1
    // thay vì Y-1).
    m1Total: hasM1 ? pctOrNull(thucDat.total, m1ThucDat.total) : null,
    m1BanLe: hasM1 ? pctOrNull(thucDat.banLe, m1ThucDat.banLe) : null,
    m1BanBuon: hasM1 ? pctOrNull(thucDat.banBuon, m1ThucDat.banBuon) : null,
    cungKyTotal: hasLastYear ? pctOrNull(thucDat.total, lastYearThucDat.total) : null,
    cungKyBanLe: hasLastYear ? pctOrNull(thucDat.banLe, lastYearThucDat.banLe) : null,
    cungKyBanBuon: hasLastYear ? pctOrNull(thucDat.banBuon, lastYearThucDat.banBuon) : null,
    giaTriHongHuyTotal: hhTotal, giaTriHongHuyBanLe: hhBanLe, giaTriHongHuyBanBuon: hhBanBuon,
    // "Tỷ lệ" lãi gộp Total chia theo DOANH THU CUỐI (= Thực đạt − Giá trị
    // hàng hỏng hủy, bản 9.64) — ÁP DỤNG ĐỒNG NHẤT cả 3 khối từ bản 9.68
    // (trước đây chỉ khối BRG, vì hàng hỏng hủy khi đó chỉ có ở khối đó).
    // Bán lẻ/Bán buôn không có khái niệm "doanh thu cuối" riêng theo kênh
    // — chia trực tiếp theo Thực đạt của kênh đó.
    tyLeLaiGopTotal: pctOrNull(giaTriLaiGopTotal, doanhThuCuoiTotal),
    tyLeLaiGopBanLe: pctOrNull(giaTriLaiGopBanLe, thucDat.banLe),
    tyLeLaiGopBanBuon: pctOrNull(giaTriLaiGopBanBuon, thucDat.banBuon),
    giaTriLaiGopTotal, giaTriLaiGopBanLe, giaTriLaiGopBanBuon,
    // chiTieuLaiGop* (bản 9.99, theo yêu cầu người dùng) — HIỆN SỐ CHỈ
    // TIÊU LÃI GỘP THÔ (Total/Bán lẻ/Bán buôn), mirror đúng cách
    // "chiTieuTotal/BanLe/BanBuon" (Doanh thu — Chỉ tiêu) đã hiện ở trên —
    // biến chiTieuLaiGopTotal/hasChiTieuLaiGop* đã tính sẵn ở đầu hàm (dùng
    // chung cho tyLeLaiGopSoChiTieu* ngay dưới đây), KHÔNG tính lại.
    chiTieuLaiGopTotal: hasChiTieuLaiGop ? chiTieuLaiGopTotal : null,
    chiTieuLaiGopBanLe: hasChiTieuLaiGopBanLe ? chiTieuLaiGop.banLe : null,
    chiTieuLaiGopBanBuon: hasChiTieuLaiGopBanBuon ? chiTieuLaiGop.banBuon : null,
    tyLeLaiGopSoChiTieuTotal: hasChiTieuLaiGop ? pctOrNull(giaTriLaiGopTotal, chiTieuLaiGopTotal) : null,
    tyLeLaiGopSoChiTieuBanLe: hasChiTieuLaiGopBanLe ? pctOrNull(giaTriLaiGopBanLe, chiTieuLaiGop.banLe) : null,
    tyLeLaiGopSoChiTieuBanBuon: hasChiTieuLaiGopBanBuon ? pctOrNull(giaTriLaiGopBanBuon, chiTieuLaiGop.banBuon) : null,
    // laiGopM1* (bản mới, theo yêu cầu người dùng) — mirror HOÀN TOÀN 3
    // dòng laiGopCungKy* ngay dưới đây, chỉ khác kỳ so sánh (M-1 thay vì
    // Y-1) — cả 2 đều so Lãi gộp Giá trị ĐÃ TRỪ hàng hỏng hủy với CÙNG kỳ
    // đó của kỳ so sánh (cũng đã trừ hàng hỏng hủy của ĐÚNG kỳ so sánh).
    laiGopM1Total: hasM1LaiGop ? pctOrNull(giaTriLaiGopTotal, m1LaiGopTotal) : null,
    laiGopM1BanLe: hasM1LaiGop ? pctOrNull(giaTriLaiGopBanLe, m1LaiGopBanLe) : null,
    laiGopM1BanBuon: hasM1LaiGop ? pctOrNull(giaTriLaiGopBanBuon, m1LaiGopBanBuon) : null,
    laiGopCungKyTotal: hasLastYearLaiGop ? pctOrNull(giaTriLaiGopTotal, lastYearLaiGopTotal) : null,
    laiGopCungKyBanLe: hasLastYearLaiGop ? pctOrNull(giaTriLaiGopBanLe, lastYearLaiGopBanLe) : null,
    laiGopCungKyBanBuon: hasLastYearLaiGop ? pctOrNull(giaTriLaiGopBanBuon, lastYearLaiGopBanBuon) : null,
    // Giữ lại giá trị NET (đã trừ hàng hỏng hủy) để dòng "Tổng cộng" cộng
    // dồn đúng — KHÔNG cộng dồn giaTriLaiGopGross (đã trừ rồi ở trên).
    __netLaiGop: { total: giaTriLaiGopTotal, banLe: giaTriLaiGopBanLe, banBuon: giaTriLaiGopBanBuon },
    __netLaiGopLY: hasLastYearLaiGop ? { total: lastYearLaiGopTotal, banLe: lastYearLaiGopBanLe, banBuon: lastYearLaiGopBanBuon } : null,
    __doanhThuCuoiTotal: doanhThuCuoiTotal
  };
}

// overrideChiTieuTotal (bản 10.17, theo yêu cầu người dùng — "chọn siêu
// thị thì sẽ lấy chỉ tiêu theo siêu thị ở phần chỉ tiêu doanh thu hàng
// ngày ... theo HCRC") — null = hành vi CŨ (Tổng cộng = cộng Chỉ tiêu của
// các dòng ngành hàng phía trên, không đổi gì); số (kể cả 0) = GHI ĐÈ Chỉ
// tiêu Total của dòng "Tổng cộng" đúng khối này bằng tổng "Chỉ tiêu HCRC"
// (domain `sales-targets-hcrc`, theo TỪNG SIÊU THỊ/NGÀY) của (các) siêu
// thị người dùng đã chọn ở bộ lọc riêng của khối đó — xem
// runNganhHangBrgReport() nơi tính giá trị này. CHỈ áp dụng ở dòng Tổng
// cộng, KHÔNG đụng từng dòng ngành hàng (đúng yêu cầu người dùng).
// customMap (bản 12.46, "So sánh tuỳ chỉnh") — CHỈ tính cho "Doanh thu —
// Thực đạt Total" (KHÔNG nhân ra Bán lẻ/Bán buôn/Lãi gộp như M-1/Y-1 —
// computeRowFields() đã có 20 tham số, mở rộng thêm 1 bộ tỷ lệ kênh nữa
// cho 1 tính năng TUỲ CHỌN sẽ làm hàm khó đọc quá mức cần thiết; "Total"
// là đủ để người xem so sánh nhanh) — tính RIÊNG ở đây, merge thẳng vào
// row/totalFields, không đi qua computeRowFields().
function buildSegmentRows(section, currentMap, lastYearMap, m1Map, targetMap, nganhHangList, excludeHongHuy, overrideChiTieuTotal, customMap) {
  const rows = [{ __isSectionHeader: true, __sectionLabel: section.headerLabel, __sectionColor: section.color }];

  const sums = {
    thucDat: { total: 0, banLe: 0, banBuon: 0 },
    lastYearThucDat: { total: 0, banLe: 0, banBuon: 0 }, hasLastYear: false,
    customThucDatTotal: 0, hasCustom: false,
    // m1ThucDat/hasM1/m1GiaTriHongHuy/m1LaiGopGross/hasM1LaiGop (bản mới,
    // theo yêu cầu người dùng) — mirror HOÀN TOÀN các trường lastYear*
    // ngay trên/dưới, chỉ khác kỳ so sánh (M-1 thay vì Y-1).
    m1ThucDat: { total: 0, banLe: 0, banBuon: 0 }, hasM1: false,
    giaTriHongHuy: { total: 0 }, lastYearGiaTriHongHuy: { total: 0 }, m1GiaTriHongHuy: { total: 0 },
    laiGopGross: { banLe: 0, banBuon: 0 }, lastYearLaiGopGross: { banLe: 0, banBuon: 0 }, hasLastYearLaiGop: false,
    m1LaiGopGross: { banLe: 0, banBuon: 0 }, hasM1LaiGop: false,
    chiTieu: { banLe: 0, banBuon: 0 }, hasChiTieuBanLe: false, hasChiTieuBanBuon: false,
    chiTieuLaiGop: { banLe: 0, banBuon: 0 }, hasChiTieuLaiGopBanLe: false, hasChiTieuLaiGopBanBuon: false
  };

  const suf = section.targetSuffix || '';
  for (const item of nganhHangList) {
    const current = currentMap.get(item.code);
    const lastYear = lastYearMap.get(item.code);
    const m1 = m1Map.get(item.code);
    const target = targetMap.get(item.code);
    const custom = customMap ? customMap.get(item.code) : null;
    const hasCustom = custom?.measures?.DoanhThu != null;
    const customThucDatTotal = custom?.measures?.DoanhThu || 0;

    const thucDat = {
      total: current?.measures?.DoanhThu || 0,
      banLe: current?.measures?.DoanhThuBanLe || 0,
      banBuon: current?.measures?.DoanhThuBanBuon || 0
    };
    const hasLastYear = lastYear?.measures?.DoanhThu != null;
    const lastYearThucDat = {
      total: lastYear?.measures?.DoanhThu || 0,
      banLe: lastYear?.measures?.DoanhThuBanLe || 0,
      banBuon: lastYear?.measures?.DoanhThuBanBuon || 0
    };
    // m1/hasM1/m1ThucDat (bản mới, theo yêu cầu người dùng) — mirror
    // HOÀN TOÀN lastYear/hasLastYear/lastYearThucDat ngay trên, chỉ khác
    // kỳ so sánh (M-1 thay vì Y-1).
    const hasM1 = m1?.measures?.DoanhThu != null;
    const m1ThucDat = {
      total: m1?.measures?.DoanhThu || 0,
      banLe: m1?.measures?.DoanhThuBanLe || 0,
      banBuon: m1?.measures?.DoanhThuBanBuon || 0
    };
    const giaTriHongHuy = { total: current?.measures?.GiaTriHongHuy || 0 };
    const lastYearGiaTriHongHuy = { total: lastYear?.measures?.GiaTriHongHuy || 0 };
    const m1GiaTriHongHuy = { total: m1?.measures?.GiaTriHongHuy || 0 };
    const laiGopGross = { banLe: current?.measures?.LaiGopBanLe || 0, banBuon: current?.measures?.LaiGopBanBuon || 0 };
    const hasLastYearLaiGop = lastYear?.measures?.LaiGop != null;
    const lastYearLaiGopGross = { banLe: lastYear?.measures?.LaiGopBanLe || 0, banBuon: lastYear?.measures?.LaiGopBanBuon || 0 };
    const hasM1LaiGop = m1?.measures?.LaiGop != null;
    const m1LaiGopGross = { banLe: m1?.measures?.LaiGopBanLe || 0, banBuon: m1?.measures?.LaiGopBanBuon || 0 };
    // Chỉ tiêu Bán lẻ/Bán buôn (bản 9.73) — ChiTieuDoanhThu/ChiTieuLaiGop
    // CŨ (1 số Total duy nhất) ĐỔI thành 2 field riêng mỗi bên, xem
    // etl/server.js + chú thích computeRowFields() ở trên.
    // Hậu tố `suf` (bản 9.89, xem chú thích SECTIONS[].targetSuffix ở trên)
    // — ĐỌC ĐÚNG bộ cột Chỉ tiêu riêng của khối đang build (Total/LFL/NSO),
    // KHÔNG còn dùng chung 1 bộ Total cho cả 3 khối như trước.
    const hasChiTieuBanLe = target?.[`ChiTieuDoanhThuBanLe${suf}`] != null;
    const hasChiTieuBanBuon = target?.[`ChiTieuDoanhThuBanBuon${suf}`] != null;
    const chiTieu = { banLe: target?.[`ChiTieuDoanhThuBanLe${suf}`] || 0, banBuon: target?.[`ChiTieuDoanhThuBanBuon${suf}`] || 0 };
    const hasChiTieuLaiGopBanLe = target?.[`ChiTieuLaiGopBanLe${suf}`] != null;
    const hasChiTieuLaiGopBanBuon = target?.[`ChiTieuLaiGopBanBuon${suf}`] != null;
    const chiTieuLaiGop = { banLe: target?.[`ChiTieuLaiGopBanLe${suf}`] || 0, banBuon: target?.[`ChiTieuLaiGopBanBuon${suf}`] || 0 };

    const fields = computeRowFields({
      thucDat, lastYearThucDat, hasLastYear, m1ThucDat, hasM1,
      giaTriHongHuy, lastYearGiaTriHongHuy, m1GiaTriHongHuy,
      laiGopGross, lastYearLaiGopGross, hasLastYearLaiGop, m1LaiGopGross, hasM1LaiGop,
      chiTieu, hasChiTieuBanLe, hasChiTieuBanBuon, chiTieuLaiGop, hasChiTieuLaiGopBanLe, hasChiTieuLaiGopBanBuon,
      excludeHongHuy
    });

    rows.push({
      maNganhHang: item.code,
      tenNganhHang: current?.dimensions?.TenNganhHang || lastYear?.dimensions?.TenNganhHang || m1?.dimensions?.TenNganhHang || item.name,
      ...fields,
      thucDatSoSanh: hasCustom ? customThucDatTotal : null,
      tySoSoSanh: hasCustom ? pctOrNull(thucDat.total, customThucDatTotal) : null
    });

    if (hasCustom) { sums.hasCustom = true; sums.customThucDatTotal += customThucDatTotal; }
    sums.thucDat.total += thucDat.total; sums.thucDat.banLe += thucDat.banLe; sums.thucDat.banBuon += thucDat.banBuon;
    if (hasLastYear) {
      sums.hasLastYear = true;
      sums.lastYearThucDat.total += lastYearThucDat.total;
      sums.lastYearThucDat.banLe += lastYearThucDat.banLe;
      sums.lastYearThucDat.banBuon += lastYearThucDat.banBuon;
    }
    // m1* (bản mới, theo yêu cầu người dùng) — mirror HOÀN TOÀN các khối
    // lastYear*/hasLastYear* ngay trên/dưới.
    if (hasM1) {
      sums.hasM1 = true;
      sums.m1ThucDat.total += m1ThucDat.total;
      sums.m1ThucDat.banLe += m1ThucDat.banLe;
      sums.m1ThucDat.banBuon += m1ThucDat.banBuon;
    }
    sums.giaTriHongHuy.total += giaTriHongHuy.total;
    sums.lastYearGiaTriHongHuy.total += lastYearGiaTriHongHuy.total;
    sums.m1GiaTriHongHuy.total += m1GiaTriHongHuy.total;
    sums.laiGopGross.banLe += laiGopGross.banLe; sums.laiGopGross.banBuon += laiGopGross.banBuon;
    if (hasLastYearLaiGop) {
      sums.hasLastYearLaiGop = true;
      sums.lastYearLaiGopGross.banLe += lastYearLaiGopGross.banLe;
      sums.lastYearLaiGopGross.banBuon += lastYearLaiGopGross.banBuon;
    }
    if (hasM1LaiGop) {
      sums.hasM1LaiGop = true;
      sums.m1LaiGopGross.banLe += m1LaiGopGross.banLe;
      sums.m1LaiGopGross.banBuon += m1LaiGopGross.banBuon;
    }
    if (hasChiTieuBanLe) { sums.chiTieu.banLe += chiTieu.banLe; sums.hasChiTieuBanLe = true; }
    if (hasChiTieuBanBuon) { sums.chiTieu.banBuon += chiTieu.banBuon; sums.hasChiTieuBanBuon = true; }
    if (hasChiTieuLaiGopBanLe) { sums.chiTieuLaiGop.banLe += chiTieuLaiGop.banLe; sums.hasChiTieuLaiGopBanLe = true; }
    if (hasChiTieuLaiGopBanBuon) { sums.chiTieuLaiGop.banBuon += chiTieuLaiGop.banBuon; sums.hasChiTieuLaiGopBanBuon = true; }
  }

  const totalFields = computeRowFields({
    thucDat: sums.thucDat, lastYearThucDat: sums.lastYearThucDat, hasLastYear: sums.hasLastYear,
    m1ThucDat: sums.m1ThucDat, hasM1: sums.hasM1,
    giaTriHongHuy: sums.giaTriHongHuy, lastYearGiaTriHongHuy: sums.lastYearGiaTriHongHuy, m1GiaTriHongHuy: sums.m1GiaTriHongHuy,
    laiGopGross: sums.laiGopGross, lastYearLaiGopGross: sums.lastYearLaiGopGross, hasLastYearLaiGop: sums.hasLastYearLaiGop,
    m1LaiGopGross: sums.m1LaiGopGross, hasM1LaiGop: sums.hasM1LaiGop,
    chiTieu: sums.chiTieu, hasChiTieuBanLe: sums.hasChiTieuBanLe, hasChiTieuBanBuon: sums.hasChiTieuBanBuon,
    chiTieuLaiGop: sums.chiTieuLaiGop, hasChiTieuLaiGopBanLe: sums.hasChiTieuLaiGopBanLe, hasChiTieuLaiGopBanBuon: sums.hasChiTieuLaiGopBanBuon,
    excludeHongHuy
  });
  delete totalFields.__netLaiGop;
  delete totalFields.__netLaiGopLY;
  delete totalFields.__doanhThuCuoiTotal;

  // Bản 10.17 — xem chú thích tham số overrideChiTieuTotal ở đầu hàm. Chỉ
  // tiêu HCRC không tách Bán lẻ/Bán buôn nên 2 cột đó (cả Chỉ tiêu lẫn %
  // so chỉ tiêu) về "—" thay vì giữ số CŨ (sẽ không còn khớp Total mới,
  // gây hiểu lầm số liệu sai lệch).
  if (overrideChiTieuTotal != null) {
    totalFields.chiTieuTotal = overrideChiTieuTotal;
    totalFields.chiTieuBanLe = null;
    totalFields.chiTieuBanBuon = null;
    totalFields.tyLeDatTotal = pctOrNull(sums.thucDat.total, overrideChiTieuTotal);
    totalFields.tyLeDatBanLe = null;
    totalFields.tyLeDatBanBuon = null;
    // Chỉ tiêu lãi gộp chỉ nhập cho cả công ty, không có theo siêu thị: đang xem vài siêu thị mà chia cho số cả công ty thì ra % thấp vô lý, nên để trống (bản 14.97).
    for (const key of ['Total', 'BanLe', 'BanBuon']) {
      totalFields[`chiTieuLaiGop${key}`] = null;
      totalFields[`tyLeLaiGopSoChiTieu${key}`] = null;
    }
  }

  rows.push({
    maNganhHang: null, tenNganhHang: section.totalLabel,
    ...totalFields,
    thucDatSoSanh: sums.hasCustom ? sums.customThucDatTotal : null,
    tySoSoSanh: sums.hasCustom ? pctOrNull(sums.thucDat.total, sums.customThucDatTotal) : null,
    __isSubtotal: true,
    __isGrandTotal: section.isGrandTotal
  });

  return rows;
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

async function runNganhHangBrgReport(definition, filterValues = {}) {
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

  const [currentRows, lastYearRows, m1Rows, customRows] = await Promise.all([
    fetchDomain(DOANHTHU_DOMAIN, range),
    fetchDomain(DOANHTHU_DOMAIN, lastYearRange),
    fetchDomain(DOANHTHU_DOMAIN, monthMinus1Range),
    customRange ? fetchDomain(DOANHTHU_DOMAIN, customRange) : Promise.resolve([])
  ]);

  // loadNganhHangTargetsProportional (bản 10.1) THAY cho
  // runSalesTargetsBlockRange() — chia chỉ tiêu theo tỷ lệ số ngày khi
  // khoảng ngày xem báo cáo không tròn 1 (hay nhiều) tháng, xem chú thích
  // đầy đủ ở định nghĩa hàm.
  const scope = await loadStoreScope(filterValues);
  // Chỉ tiêu ngành hàng khai chung cả công ty, không chia được cho từng siêu thị.
  const targetMap = scope ? new Map() : await loadNganhHangTargetsProportional(dwhPool, targetDomain, range);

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
  const { isNsoStk, isClosedStk, isExcludedStk, stkLookup } = await loadStkClassifier(stores, scope);

  const lflStkIds = new Set();
  const nsoStkIds = new Set();
  const closedStkIds = new Set();
  for (const r of [...currentRows, ...lastYearRows, ...m1Rows, ...customRows]) {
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
  const deptsWithRevenue = [currentRows, lastYearRows, m1Rows, customRows].map(r => groupByDeptId(r, null, isExcludedStk));
  const nganhHangToShow = NGANH_HANG_LIST.filter(item =>
    targetMap.has(item.code) || deptsWithRevenue.some(m => m.has(item.code))
  );

  const totalHasClosed = !selectedBrg.length || selectedBrg.some(stk => closedStkIds.has(stk.trim())); // người xem có thể chọn riêng vài siêu thị
  const sections = !closedStkIds.size ? SECTIONS : [
    totalHasClosed ? { ...SECTIONS[0], totalLabel: `${SECTIONS[0].totalLabel} (gồm cửa hàng đã đóng)` } : SECTIONS[0],
    ...SECTIONS.slice(1),
    { key: 'closed', headerLabel: CLOSED_GROUP_LABEL, totalLabel: CLOSED_TOTAL_LABEL, color: CLOSED_SECTION_COLOR, isGrandTotal: false, targetSuffix: '_DONG_CUA' } // không có chỉ tiêu riêng
  ];
  let rows = [];
  for (const section of sections) {
    const stkFilter = stkFilterBySection[section.key];
    const currentMap = groupByDeptId(currentRows, stkFilter, isExcludedStk);
    const lastYearMap = groupByDeptId(lastYearRows, stkFilter, isExcludedStk);
    const m1Map = groupByDeptId(m1Rows, stkFilter, isExcludedStk);
    const customMap = customRange ? groupByDeptId(customRows, stkFilter, isExcludedStk) : null;
    rows = rows.concat(buildSegmentRows(section, currentMap, lastYearMap, m1Map, targetMap, nganhHangToShow, excludeHongHuy, dailyStoreOverrideBySection[section.key], customMap));
  }

  // customColumns/customGroup/customSuperGroup (bản 12.46, "So sánh tuỳ
  // chỉnh") — CHỈ thêm khi customRange có giá trị; mirror cách "Giá trị
  // hàng hỏng hủy" tự có 1 banner CẤP 1 riêng ở trên (groupLabels chỉ 1
  // phần tử) để dải màu banner không bị hở.
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'thucDatSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Doanh thu — Thực đạt (Total)' })
    : [];
  const columns = describeColumns([...COLUMNS, ...customColumns]);
  assignSttIfPresent(rows, columns);

  const warnings = [
    ...(scope ? ['Chỉ tiêu từng ngành hàng khai chung cho cả công ty nên không hiện khi tài khoản chỉ được xem một số siêu thị. Chỉ tiêu ở dòng tổng là của các siêu thị đó.'] : []),
    ...otherDeptWarning(currentRows, stkFilterBySection.brg, isExcludedStk, filterValues, range),
    ...(excludeHongHuy
      ? ['Bộ lọc "Bỏ hàng hỏng hủy" đang BẬT — cột "Giá trị hàng hỏng hủy" vẫn hiện đúng số thật, nhưng Lãi gộp (Giá trị/Tỷ lệ, cả % so chỉ tiêu/% so cùng kỳ năm trước) KHÔNG trừ hàng hỏng hủy nữa (= margin thô theo doanh thu).']
      : []),
    ...dailyStoreOverrideWarnings
  ];

  const customGroup = customRange
    ? buildCustomComparisonGroup({ keys: ['thucDatSoSanh', 'tySoSoSanh'], baseColor: 'blue' })
    : null;
  const columnGroups = customGroup ? [...COLUMN_GROUPS, customGroup] : COLUMN_GROUPS;
  const columnSuperGroups = customGroup
    ? [...COLUMN_SUPER_GROUPS, { label: customGroup.label, color: customGroup.color, groupLabels: [customGroup.label] }]
    : COLUMN_SUPER_GROUPS;

  return addClosedStoresNote({
    columns,
    rows,
    columnGroups,
    columnSuperGroups,
    warnings,
    periodLabel: appendCustomComparisonNote(buildPeriodLabel(definition, range), customRange)
  }, stores, earliestFrom(range, monthMinus1Range, lastYearRange, customRange), { shown: stores.countClosed([...closedStkIds].map(stk => stkLookup.get(stk)?.maDiem)) });
}

module.exports = { runNganhHangBrgReport, resolveNganhHangBranchOptions };
