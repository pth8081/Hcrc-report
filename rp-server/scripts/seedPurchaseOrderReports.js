// scripts/seedPurchaseOrderReports.js — Tạo/CẬP NHẬT idempotent 3 báo cáo
// "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh đặt–nhận" (SourceType='purchaseOrder')
// trong app.ReportCatalog — xem bc-don-dat-hang.md (tài liệu đầy đủ: nguồn
// dữ liệu, VIEW mẫu, lý do dùng chung 1 domain). Chạy LẠI file này an toàn
// — khớp theo ReportId để UPDATE DefinitionJson thay vì tạo trùng.
//
// SỬA bản 8.92 (theo yêu cầu người dùng, đối chiếu DBA) — nguồn dữ liệu
// đổi sang STRANS (TRANS_CODE 133=đặt hàng/333=nhập hàng, MỖI LOẠI 1 DÒNG
// RIÊNG, KHÔNG chung 1 dòng như thiết kế 8.75 cũ): "Đơn đặt hàng"/"Đơn
// nhập hàng" lọc riêng `transCode`, "So sánh đặt–nhận" gộp
// `aggregateByOrder=true` (SUM theo REF="mã đơn hàng gốc" — xử lý nhận
// nhiều lần — xem lib/purchaseOrderRunner.js).
//
// SỬA LẠI bản 10.12 (theo yêu cầu người dùng, 26/10/2026) — từ khi có thêm
// mã 130/330 (bản 9.27, phân biệt kênh "mua riêng"/"mua chung"), `133`
// KHÔNG còn là mã "đặt hàng" nói chung nữa — ý nghĩa đúng (đã xác nhận
// lại): `130`=Đặt hàng mua riêng, `133`=Nhập hàng mua riêng, `330`=Đặt
// hàng mua chung, `333`=Nhập hàng mua chung. Xem TRANS_CODE_DAT/
// TRANS_CODE_NHAP trong lib/purchaseOrderRunner.js.
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU: đây
// chỉ là bước tạo "khung" các báo cáo trong app.ReportCatalog. Báo cáo chỉ
// thật sự chạy được sau khi:
//   1. DBA tạo VIEW dbo.vw_DonDatHangChiNhanh trên DSMART16, nguồn STRANS
//      (xem bc-don-dat-hang.md mục 2 để biết VIEW chính xác cần tạo).
//   2. Chạy `node scripts/seedDonDatHangSync.js` (thư mục etl/) để tạo job
//      đồng bộ domain "don_dat_hang".
// Không có 2 bước trên chạy trước, mọi báo cáo trong file này sẽ luôn trả
// về rỗng (không lỗi, không có dữ liệu để tính) — xem
// lib/purchaseOrderRunner.js.
//
// MỞ RỘNG bản 11.62 (theo yêu cầu người dùng) — thêm báo cáo thứ 7
// "Giá mua theo NCC" (`bc-gia-mua-theo-ncc`), tái dùng NGUYÊN domain
// `don_dat_hang` đã có sẵn ở trên (KHÔNG cần VIEW/job nào mới cho báo cáo
// này) — xem `aggregateLatestPriceBySupplier` trong REPORTS bên dưới.
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — script này chỉ tạo báo cáo.
//
// Cách dùng:
//   node scripts/seedPurchaseOrderReports.js [menuCode]
// menuCode (tuỳ chọn) — Code trong app.MenuItems, mặc định "reports-mua-hang"
// (đã seed sẵn trong rp-db/schema.sql, đúng ngữ cảnh "Báo cáo Mua hàng").
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'don_dat_hang';

// Cột CHUNG cho cả 3 báo cáo — tên field khớp ĐÚNG alias Dimensions/Measures
// đã đồng bộ ở etl/scripts/seedDonDatHangSync.js (xem bc-don-dat-hang.md).
// SỬA bản 8.95 (theo yêu cầu người dùng) — thêm cột MaNCC (trước đây chỉ
// có TenNCC, không có mã) — tên NCC lấy từ VIEW đã JOIN dbo.SUPPLIER thật.
//
// SỬA bản 9.17 (theo báo cáo người dùng: "tên cột toàn tiếng Anh, có dấu
// chấm, không có ý nghĩa") — TRƯỚC ĐÂY khai CHUỖI THÔ (vd 'eventDate',
// 'measures.ThanhTien'), describeColumns() (lib/reportEngine.js) không có
// label riêng nên LẤY NGUYÊN chuỗi thô làm tiêu đề cột — hiện lên web/
// Excel/PDF y hệt "eventDate"/"measures.ThanhTien", không ai hiểu. Giờ
// MỌI cột đều khai `{ key, label }` tường minh — `eventDate` tách hàm
// riêng (eventDateLabel) vì Ý NGHĨA KHÁC NHAU theo báo cáo: "Đơn đặt
// hàng"/"So sánh đặt-nhận"/"Giá trị đặt..." là NGÀY ĐẶT, còn "Đơn nhập
// hàng"/"Giá trị nhập..." mỗi dòng là 1 LẦN NHẬN riêng nên cùng field
// `eventDate` thực chất là NGÀY NHẬN (xem chú thích (*) trong
// bc-don-dat-hang.md mục 5) — gộp chung 1 label "Ngày đặt" cho cả 2 sẽ
// sai nghĩa với báo cáo nhập hàng.
//
// ‼️ SỬA LẦN 2, bản 9.18 (gây lỗi 500 thật trên server người dùng, phát
// hiện ngay sau khi deploy 9.17) ‼️ — mọi cột field THƯỜNG (không công
// thức) ở trên PHẢI kèm `formula: '<tên field>'` (vd `formula: 'SoDon'`)
// — `projectColumns()` (lib/reportEngine.js) CHỈ biết xử lý 2 dạng cột:
// (a) CHUỖI thô ('SoDon') — tự nhận field qua so sánh chuỗi/`.startsWith`,
// hoặc (b) object CÓ `.formula` — chạy qua evaluateFormula(). Đổi cột field
// thường từ chuỗi thô sang `{key,label}` KHÔNG kèm `formula` rơi vào
// KHOẢNG TRỐNG không nhánh nào xử lý được — `col.startsWith is not a
// function` (vì `col` giờ là object, không phải chuỗi) — 500 ngay lập tức
// cho MỌI báo cáo domain này. Thêm `formula: '<tên field>'` (tự tham
// chiếu field gốc, không tính toán gì) để đi qua ĐÚNG nhánh (a) — đã kiểm
// chứng lại bằng `describeColumns()`/`projectColumns()` thật trước khi
// merge (không chỉ `node --check` cú pháp).
// stt (bản 9.44, theo yêu cầu người dùng — "Báo cáo trong nhóm mua hàng ...
// phải thêm cột STT và căn giữa") — KHÔNG cần `formula` (không phải field
// thật, lib/purchaseOrderRunner.js tự lọc cột này ra trước khi chiếu rồi
// gán SAU bằng assignSttIfPresent — xem lib/reportCellFormat.js). Căn giữa
// tự áp dụng ở web/Excel/PDF theo đúng key 'stt' (không cần khai gì thêm
// ở đây).
const STT_COL = { key: 'stt', label: 'TT' };

function commonHead(eventDateLabel) {
  return [
    STT_COL,
    { key: 'eventDate', label: eventDateLabel, formula: 'eventDate' },
    { key: 'SoDon', label: 'Số đơn', formula: 'SoDon' },
    { key: 'TenDiem', label: 'Siêu thị', formula: 'TenDiem' },
    { key: 'MaNCC', label: 'Mã NCC', formula: 'MaNCC' },
    { key: 'TenNCC', label: 'Nhà cung cấp', formula: 'TenNCC' },
    { key: 'MaHang', label: 'Mã hàng', formula: 'MaHang' },
    { key: 'TenHang', label: 'Tên hàng', formula: 'TenHang' },
    { key: 'DVT', label: 'ĐVT', formula: 'DVT' }
  ];
}
const COMMON_TAIL = [{ key: 'TrangThaiLabel', label: 'Trạng thái', formula: 'TrangThaiLabel' }];
const NGAY_GIAO_COL = { key: 'NgayGiao', label: 'Ngày giao', formula: 'NgayGiao' };

// Bộ lọc "Nhà cung cấp" (bản 8.95, theo yêu cầu người dùng) — dropdown tìm
// kiếm được, lấy DANH SÁCH THẬT từ dữ liệu đã đồng bộ qua `optionsSource`
// (xem rp-server/routes/reports.js GET /:reportId/filter-options/:field) —
// KHÔNG phải danh sách gõ tay cố định như TRANG_THAI_FILTER bên dưới, tự
// cập nhật khi có NCC mới phát sinh trong dữ liệu đồng bộ. `field: 'maNCC'`
// khớp field Dimensions `MaNCC` (SQL Server JSON_VALUE so khớp tên cột
// không phân biệt hoa/thường theo collation mặc định — cùng quy ước đã
// dùng cho `trangThai`/`TrangThai` ở TRANG_THAI_FILTER).
// CHỈ hiện MÃ (bản 11.15, theo yêu cầu người dùng — "lọc theo mã nhà cung
// cấp, không phải tên... tên dài quá"). Thử nghiệm ban đầu ghép "<Mã> —
// <Tên>" (xem routes/reports.js optionsSource.showCodeInLabel), nhưng
// người dùng xác nhận chỉ cần MÃ, không cần tên kèm theo — nên bỏ hẳn
// labelField/showCodeInLabel, dropdown hiện đúng value (MaNCC) làm label
// luôn (xem routes/reports.js: labelField || valueField).
const NCC_FILTER = {
  field: 'maNCC', type: 'multiSelect', label: 'Nhà cung cấp',
  optionsSource: { domain: DOMAIN, valueField: 'MaNCC' }
};

// Bộ lọc "Siêu thị" (bản 9.13, ban đầu CHỈ gắn cho báo cáo "So sánh giá
// trị đặt–nhập theo NCC"; bản 9.14 MỞ RỘNG ra CẢ 6 báo cáo theo yêu cầu
// người dùng) — không chọn gì = tất cả siêu thị (như cũ), chọn 1/nhiều
// siêu thị = CHỈ lấy đúng (các) siêu thị đó. optionsSource.storeCatalog
// (KHÁC optionsSource.domain/valueField/labelField ở NCC_FILTER trên) —
// đọc thẳng bảng "Ánh xạ Điểm - STK_ID" thay vì dwh.ReportFacts, vì
// Dimensions.MaDiem trong domain này là BU_ID thô chưa dịch (xem
// routes/reports.js GET /:reportId/filter-options/:field +
// lib/purchaseOrderRunner.js). field: 'maDiem' đọc ở JS
// (lib/purchaseOrderRunner.js:userStoreFilter), KHÔNG xuống SQL (đã loại
// khỏi sqlFilters từ trước, xem chú thích trong runner).
const SIEU_THI_FILTER = {
  field: 'maDiem', type: 'multiSelect', label: 'Siêu thị',
  optionsSource: { storeCatalog: true }
};

// Bộ lọc "Kênh mua" (bản 9.27, theo yêu cầu người dùng — thêm mã giao
// dịch 130/330, cần giải thích rõ cho người xem báo cáo biết mã nào thuộc
// kênh nào) — áp dụng cho CẢ 6 báo cáo. Không chọn gì = không lọc thêm
// (giữ nguyên hành vi hiện tại — báo cáo "Đơn đặt hàng" hiện cả 2 kênh
// gộp chung, vd). `hint` hiện ngay dưới nhãn bộ lọc (xem
// rp-user/src/components/FilterForm.jsx) — giải thích đúng mã nào ứng
// với kênh nào, để người dùng tự đối chiếu nếu cần kiểm tra số liệu.
// SỬA LẠI bản 10.12 (theo yêu cầu người dùng, 26/10/2026) — ý nghĩa mã
// GÁN SAI ở bản 9.27 (từng ghi 133 cũng là mã ĐẶT, trùng vai trò với 130,
// khiến "mua riêng" không có mã nhập nào) — đã xác nhận lại:
//   130 = Đặt hàng mua riêng      133 = Nhập hàng mua riêng
//   330 = Đặt hàng mua chung      333 = Nhập hàng mua chung (qua Fuji)
const KENH_MUA_FILTER = {
  field: 'kenhMua', type: 'multiSelect', label: 'Kênh mua',
  hint: 'Mã giao dịch 130 (đặt), 133 (nhập) = Mua riêng. Mã giao dịch 330 (đặt), 333 (nhập) = Mua chung (qua Fuji).',
  options: [
    { value: 'rieng', label: 'Mua riêng' },
    { value: 'chung', label: 'Mua chung (qua Fuji)' }
  ]
};

// Bộ lọc "Ngành hàng" (bản 10.2, theo yêu cầu người dùng) — mirror ĐÚNG
// NCC_FILTER (generic multiSelect, xuống thẳng SQL qua
// routes/reports.js:optionsSource.domain, KHÔNG cần xử lý riêng ở JS như
// SIEU_THI_FILTER — `MaNganhHang` trong VIEW nguồn đã là mã CUỐI CÙNG,
// không cần dịch qua "Ánh xạ Điểm - STK_ID" như `MaDiem`/BU_ID). Cần VIEW
// `vw_DonDatHangChiNhanh` đã JOIN thêm DEPTLIST (bản 10.2, xem
// bc-don-dat-hang.md mục "Ngành hàng") + job đồng bộ lại (tick Dimension
// mới + resync) mới có dữ liệu — chưa làm xong 2 bước đó thì dropdown này
// hiện trống (không lỗi, chỉ chưa có dữ liệu).
// SỬA LỖI THẬT bản 11.19 (phát hiện qua log lỗi timeout 90000ms thật của
// người dùng, cả /run lẫn /filter-options/nganhHang) — `field: 'nganhHang'`
// trước đây KHÔNG khớp tên cột THẬT lưu trong Dimensions (ETL ghi key
// 'MaNganhHang', xem etl/scripts/seedDonDatHangSync.js
// dimensionColumns) — nghĩa là lọc "Ngành hàng" ở CẢ 6 báo cáo này
// (resolveColumn(filterDef.column || filterDef.field) ở reportEngine.js
// dùng ĐÚNG field khi KHÔNG khai column) từ trước tới giờ luôn đọc
// JSON_VALUE(Dimensions, '$.nganhHang') — KHÔNG TỒN TẠI, luôn NULL, filter
// KHÔNG BAO GIỜ khớp đúng dòng nào (vẫn phải quét JSON_VALUE từng dòng để
// biết là NULL — tốn y hệt 1 field lọc hợp lệ, nên vẫn chậm/timeout như
// thường mà KHÔNG lọc đúng). Thêm `column: 'MaNganhHang'` — field (khoá
// filterValues, giữ NGUYÊN để không vỡ cấu hình Lịch gửi email đã lưu theo
// field cũ) tách khỏi cột SQL thật dùng để lọc (cơ chế filterDef.column đã
// có sẵn, dùng cho tonKhoMin/tonKhoMax trước đây) — giờ resolveColumn()
// nhận ĐÚNG 'MaNganhHang', lại vừa khớp alias persisted mới thêm
// (PERSISTED_DIMENSION_COLUMNS ở reportEngine.js) nên NHANH + ĐÚNG cùng lúc.
const NGANH_HANG_FILTER = {
  field: 'nganhHang', column: 'MaNganhHang', type: 'multiSelect', label: 'Ngành hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaNganhHang', labelField: 'TenNganhHang' }
};

// Bộ lọc "Mã hàng" (bản 10.31, theo yêu cầu người dùng — lọc/tính theo
// từng mã hàng cụ thể) — mirror ĐÚNG NCC_FILTER/NGANH_HANG_FILTER (generic
// multiSelect, đọc DISTINCT MaHang/TenHang thật từ dữ liệu đã đồng bộ qua
// optionsSource.domain, KHÔNG phải danh sách gõ tay). Gắn cho CẢ 6 báo cáo
// — kể cả 3 báo cáo "giá trị theo đơn/theo NCC" (đã gộp dòng, KHÔNG còn
// hiện cột Mã hàng) vẫn lọc được ĐÚNG Ở TẦNG DỮ LIỆU GỐC trước khi gộp
// (vd "tổng giá trị đặt/nhập CHỈ của 1 mã hàng, theo NCC") — xem sqlFilters
// ở lib/purchaseOrderRunner.js (maHang không nằm trong danh sách field xử
// lý riêng ở JS, nên tự đi qua nhánh SQL chung, giống maNCC/nganhHang).
// CHỈ hiện MÃ (bản 11.15, lý do giống NCC_FILTER ở trên — người dùng xác
// nhận chỉ cần MÃ, không cần tên hàng kèm theo).
const MA_HANG_FILTER = {
  field: 'maHang', type: 'multiSelect', label: 'Mã hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaHang' }
};

// Trạng thái hiện trong bộ lọc — CHỈ còn C/P/F/M (bản 8.92, theo yêu cầu
// người dùng: "loại cả đơn xóa nữa bạn chỉ lấy đơn đặt thực tế và nhập
// thực tế") — D (Đã xoá)/E (Đã huỷ) đã bị LOẠI HẲN ngay trong VIEW
// (`WHERE STATUS NOT IN ('D','E')`), không còn cần hiện trong bộ lọc.
const TRANG_THAI_FILTER = {
  field: 'trangThai', type: 'multiSelect', label: 'Trạng thái',
  options: [
    { value: 'C', label: 'Chưa nhập' },
    { value: 'P', label: 'Đã nhập 1 phần' },
    { value: 'F', label: 'Đã nhập hết' },
    { value: 'M', label: 'Đơn sửa' }
  ]
};

// Cột CHUNG cho 2 báo cáo "Giá trị ... theo đơn" (bản 9.08) — KHÔNG có
// MaHang/TenHang/DVT (đã gộp hết mặt hàng trong đơn về 1 dòng, không còn ý
// nghĩa hiện 1 mã hàng đại diện).
function orderTotalHead(eventDateLabel) {
  return [
    STT_COL,
    { key: 'eventDate', label: eventDateLabel, formula: 'eventDate' },
    { key: 'SoDon', label: 'Số đơn', formula: 'SoDon' },
    { key: 'TenDiem', label: 'Siêu thị', formula: 'TenDiem' },
    { key: 'MaNCC', label: 'Mã NCC', formula: 'MaNCC' },
    { key: 'TenNCC', label: 'Nhà cung cấp', formula: 'TenNCC' }
  ];
}

const REPORTS = [
  {
    // showGrandTotal (bản 11.90, theo yêu cầu người dùng — "cho mình giá
    // trị tổng nha, giống... báo cáo nhập hàng theo ngành hàng... có giá
    // trị") — showGrandTotalExcludeMeasures: ['DonGia'] loại RIÊNG đơn giá
    // khỏi phép cộng (cộng đơn giá nhiều mặt hàng khác nhau ra số vô
    // nghĩa, xem lịch sử bản 9.15 ở purchaseOrderRunner.js:appendGrandTotal()),
    // VẪN cộng đúng SL đặt/Thành tiền.
    reportId: 'bc-don-dat-hang', title: 'Đơn đặt hàng', transCode: ['130', '330'],
    showGrandTotal: true, showGrandTotalExcludeMeasures: ['DonGia'],
    columns: [
      ...commonHead('Ngày đặt'), NGAY_GIAO_COL,
      { key: 'soLuongDat', label: 'SL đặt', formula: 'measures.SoLuong' },
      { key: 'donGia', label: 'Đơn giá', formula: 'measures.DonGia' },
      { key: 'thanhTien', label: 'Thành tiền', formula: 'measures.ThanhTien' },
      ...COMMON_TAIL
    ]
  },
  {
    // showGrandTotal (bản 11.90) — xem chú thích đầy đủ ở "Đơn đặt hàng" trên.
    reportId: 'bc-don-nhap-hang', title: 'Đơn nhập hàng', transCode: ['133', '333'],
    showGrandTotal: true, showGrandTotalExcludeMeasures: ['DonGia'],
    columns: [
      ...commonHead('Ngày nhận'),
      { key: 'soLuongNhan', label: 'SL nhận', formula: 'measures.SoLuong' },
      { key: 'donGia', label: 'Đơn giá', formula: 'measures.DonGia' },
      { key: 'thanhTien', label: 'Thành tiền', formula: 'measures.ThanhTien' },
      ...COMMON_TAIL
    ]
  },
  {
    // showGrandTotal (bản 12.11, theo yêu cầu người dùng — rà soát toàn bộ
    // báo cáo có giá trị tiền, thiếu dòng Tổng) — loại riêng `DonGia`
    // (đơn giá, cộng dồn vô nghĩa, mirror ĐÚNG "Đơn đặt hàng"/"Đơn nhập
    // hàng" ở trên). `chenhLechGiaTri` ĐỔI sang measure THẬT
    // (ChenhLechGiaTri) thay vì công thức tính lại — xem chú thích đầy đủ
    // ở lib/purchaseOrderRunner.js:aggregateByOrder().
    reportId: 'bc-so-sanh-dat-nhan', title: 'So sánh đặt–nhận', aggregateByOrder: true,
    showGrandTotal: true, showGrandTotalExcludeMeasures: ['DonGia'],
    columns: [
      ...commonHead('Ngày đặt'),
      { key: 'soLuongTheoDon', label: 'SL đặt', formula: 'measures.SoLuongTheoDon' },
      { key: 'soLuongThucNhan', label: 'SL thực nhận', formula: 'measures.SoLuongThucNhan' },
      { key: 'chenhLechSoLuong', label: 'Chênh lệch SL', formula: 'measures.SoLuongTheoDon - measures.SoLuongThucNhan' },
      { key: 'tyLeHoanThanh', label: 'Tỷ lệ hoàn thành (%)', format: 'percent', formula: 'ROUND(measures.SoLuongThucNhan / measures.SoLuongTheoDon * 100, 1)' },
      { key: 'chenhLechGiaTri', label: 'Chênh lệch giá trị', formula: 'measures.ChenhLechGiaTri' },
      ...COMMON_TAIL
    ]
  },
  // 3 báo cáo dưới đây — bản 9.08, theo yêu cầu người dùng ("báo cáo giá trị
  // tiền nhập/đặt của NCC theo đơn hàng, giá trị so sánh theo NCC").
  {
    // showGrandTotal (bản 9.15, theo yêu cầu người dùng — "phải có tổng
    // cộng giá trị") — 3 báo cáo "giá trị" dưới đây (TongGiaTri/GiaTriDat/
    // GiaTriNhap, không có cột Đơn giá) không cần loại measure nào; từ bản
    // 11.90, "Đơn đặt hàng"/"Đơn nhập hàng" cũng bật được, CHỈ loại riêng
    // `DonGia` qua `showGrandTotalExcludeMeasures` — xem chú thích đầy đủ
    // lib/purchaseOrderRunner.js:appendGrandTotal().
    reportId: 'bc-gia-tri-dat-theo-don', title: 'Giá trị đặt hàng theo đơn', transCode: ['130', '330'], aggregateOrderTotal: true, showGrandTotal: true,
    columns: [
      ...orderTotalHead('Ngày đặt'), NGAY_GIAO_COL,
      { key: 'tongSoLuong', label: 'Tổng SL', formula: 'measures.TongSoLuong' },
      { key: 'tongGiaTri', label: 'Tổng giá trị', formula: 'measures.TongGiaTri' },
      ...COMMON_TAIL
    ]
  },
  {
    reportId: 'bc-gia-tri-nhap-theo-don', title: 'Giá trị nhập hàng theo đơn', transCode: ['133', '333'], aggregateOrderTotal: true, showGrandTotal: true,
    columns: [
      ...orderTotalHead('Ngày nhận'),
      { key: 'tongSoLuong', label: 'Tổng SL', formula: 'measures.TongSoLuong' },
      { key: 'tongGiaTri', label: 'Tổng giá trị', formula: 'measures.TongGiaTri' },
      ...COMMON_TAIL
    ]
  },
  {
    // Gộp CẢ hệ thống (mọi siêu thị) theo NCC, theo yêu cầu người dùng —
    // KHÔNG tách siêu thị, KHÔNG dùng transCode (cần cả 133 lẫn 333).
    reportId: 'bc-so-sanh-gia-tri-ncc', title: 'So sánh giá trị đặt–nhập theo NCC', aggregateBySupplier: true, showGrandTotal: true,
    columns: [
      STT_COL,
      { key: 'MaNCC', label: 'Mã NCC', formula: 'MaNCC' },
      { key: 'TenNCC', label: 'Nhà cung cấp', formula: 'TenNCC' },
      { key: 'giaTriDat', label: 'Giá trị đặt', formula: 'measures.GiaTriDat' },
      { key: 'giaTriNhap', label: 'Giá trị nhập', formula: 'measures.GiaTriNhap' },
      { key: 'chenhLechGiaTriNcc', label: 'Chênh lệch giá trị', formula: 'measures.GiaTriDat - measures.GiaTriNhap' },
      { key: 'tyLeGiaoHangNcc', label: 'Tỷ lệ giao hàng (%)', format: 'percent', formula: 'ROUND(measures.GiaTriNhap / measures.GiaTriDat * 100, 1)' }
    ]
  },
  // Bản 11.62, theo yêu cầu người dùng — sheet "Giá mua theo NCC" còn
  // thiếu của file mẫu PMH (xem "bc-pmh-full-barcode.md"). TÁI DÙNG NGUYÊN
  // domain `don_dat_hang` đã có sẵn (KHÔNG cần VIEW/job mới) — xem
  // lib/purchaseOrderRunner.js:aggregateLatestPriceBySupplier().
  {
    reportId: 'bc-gia-mua-theo-ncc', title: 'Giá mua theo NCC', aggregateLatestPriceBySupplier: true,
    columns: [
      STT_COL,
      { key: 'MaHang', label: 'Mã hàng', formula: 'MaHang' },
      { key: 'TenHang', label: 'Tên hàng', formula: 'TenHang' },
      { key: 'DVT', label: 'ĐVT', formula: 'DVT' },
      { key: 'MaNCC', label: 'Mã NCC', formula: 'MaNCC' },
      { key: 'TenNCC', label: 'Nhà cung cấp', formula: 'TenNCC' },
      { key: 'donGia', label: 'Giá mua', formula: 'measures.DonGia' },
      { key: 'ngayThayDoi', label: 'Ngày thay đổi gần nhất', formula: 'eventDate' }
    ]
  }
];

function buildDefinition(report) {
  return {
    title: report.title,
    // exportTitle (bản 11.35, theo yêu cầu người dùng — bổ sung hiển thị
    // khoảng ngày đang xem khi xuất Excel/PDF, áp dụng chung cả nhóm báo
    // cáo này) — xem lib/reportTitleDate.js.
    exportTitle: `${report.title} ({ngayBaoCao})`,
    domain: DOMAIN,
    ...(report.transCode ? { transCode: report.transCode } : {}),
    ...(report.aggregateByOrder ? { aggregateByOrder: true } : {}),
    ...(report.aggregateOrderTotal ? { aggregateOrderTotal: true } : {}),
    ...(report.aggregateBySupplier ? { aggregateBySupplier: true } : {}),
    // aggregateLatestPriceBySupplier (bản 11.62) — xem REPORTS["bc-gia-mua-theo-ncc"].
    ...(report.aggregateLatestPriceBySupplier ? { aggregateLatestPriceBySupplier: true } : {}),
    ...(report.showGrandTotal ? { showGrandTotal: true } : {}),
    // showGrandTotalExcludeMeasures (bản 11.90) — xem chú thích đầy đủ ở
    // REPORTS["bc-don-dat-hang"]/lib/purchaseOrderRunner.js:appendGrandTotal().
    ...(report.showGrandTotalExcludeMeasures ? { showGrandTotalExcludeMeasures: report.showGrandTotalExcludeMeasures } : {}),
    columns: report.columns,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Ngày đặt' },
      NCC_FILTER,
      // Siêu thị (bản 9.14, theo yêu cầu người dùng — mở rộng ra CẢ nhóm
      // báo cáo này, trước đây bản 9.13 chỉ gắn cho báo cáo So sánh theo
      // NCC): không chọn gì = tất cả siêu thị, chọn 1/nhiều = chỉ đúng
      // (các) siêu thị đó.
      SIEU_THI_FILTER,
      // Kênh mua (bản 9.27) — gắn cho CẢ nhóm báo cáo này theo yêu cầu người dùng.
      KENH_MUA_FILTER,
      // Ngành hàng (bản 10.2) — gắn cho CẢ nhóm báo cáo này, theo yêu cầu người dùng.
      NGANH_HANG_FILTER,
      // Mã hàng (bản 10.31) — gắn cho CẢ nhóm báo cáo này, theo yêu cầu người dùng.
      MA_HANG_FILTER,
      // TRANG_THAI_FILTER — bỏ cho 2 kiểu gộp KHÔNG giữ lại field TrangThai
      // đại diện nào trong cột hiển thị (aggregateBySupplier/
      // aggregateLatestPriceBySupplier) — lọc theo 1 trạng thái không có ý
      // nghĩa khi đã gộp xuyên nhiều đơn/trạng thái khác nhau.
      ...((report.aggregateBySupplier || report.aggregateLatestPriceBySupplier) ? [] : [TRANG_THAI_FILTER])
    ]
  };
}

async function upsertReport(pool, menuItemId, report) {
  const definitionJson = JSON.stringify(buildDefinition(report));
  const existing = await pool.request().input('reportId', sql.VarChar(80), report.reportId)
    .query('SELECT ReportId FROM app.ReportCatalog WHERE ReportId = @reportId');
  if (existing.recordset.length) {
    await pool.request()
      .input('reportId', sql.VarChar(80), report.reportId)
      .input('title', sql.NVarChar(200), report.title)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE app.ReportCatalog SET
          Title = @title, Domain = @domain, MenuItemId = @menuItemId, DataSourceId = NULL,
          SourceType = 'purchaseOrder', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
          DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${report.title}" (${report.reportId}).`);
    return;
  }
  await pool.request()
    .input('reportId', sql.VarChar(80), report.reportId)
    .input('title', sql.NVarChar(200), report.title)
    .input('domain', sql.VarChar(50), DOMAIN)
    .input('menuItemId', sql.Int, menuItemId)
    .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
    .query(`
      INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson)
      VALUES (@reportId, @title, @domain, @menuItemId, 'purchaseOrder', @definitionJson)
    `);
  console.log(`✅ Đã tạo báo cáo "${report.title}" (${report.reportId}).`);
}

async function main() {
  const menuCode = process.argv[2] || 'reports-mua-hang';
  const pool = await getPool('RP');

  const menuRow = await pool.request().input('code', sql.VarChar(50), menuCode)
    .query('SELECT Id FROM app.MenuItems WHERE Code = @code');
  if (!menuRow.recordset.length) {
    console.error(`⛔ Không tìm thấy menu "${menuCode}" trong app.MenuItems — kiểm tra lại Code hoặc chạy rp-db/schema.sql trước.`);
    process.exit(1);
  }
  const menuItemId = menuRow.recordset[0].Id;

  for (const report of REPORTS) {
    await upsertReport(pool, menuItemId, report);
  }

  console.log('');
  console.log(`✅ Xong — cả ${REPORTS.length} báo cáo đã sẵn sàng trong danh mục. NHỚ:`);
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem đúng vai trò cho đủ');
  console.log('      ' + REPORTS.map(r => r.reportId).join('/') + ' —');
  console.log('      script này KHÔNG tự gán quyền.');
  console.log('   2. Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW');
  console.log('      dbo.vw_DonDatHangChiNhanh trên DSMART16 + chạy');
  console.log('      node scripts/seedDonDatHangSync.js (thư mục etl/) — xem bc-don-dat-hang.md.');
  console.log('   3. Siêu thị KHÔNG xuất hiện trong báo cáo dù có đơn hàng thật -> kiểm tra');
  console.log('      đã khai đủ cột "BuId" (tường minh, KHÔNG tự suy) trong bảng');
  console.log('      "Ánh xạ Điểm - STK_ID" cho đúng mã BU_ID đó chưa.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
