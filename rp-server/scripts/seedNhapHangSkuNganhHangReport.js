// scripts/seedNhapHangSkuNganhHangReport.js — Tạo/CẬP NHẬT idempotent báo
// cáo MỚI "Báo cáo nhập hàng theo ngành hàng - theo mã hàng"
// (bc-nhap-hang-sku-nganhhang, SourceType='directDb', bản 11.66, theo
// yêu cầu người dùng — "Bc nhập theo ngành hàng cần thêm siêu thị nhập và
// mã ncc và mã hàng... có lọc theo mã ncc và mã hàng theo kiểu copy nhiều
// mã để tìm kiếm") — mirror ĐÚNG mẫu seedDoanhThuSkuNganhHangReports.js.
//
// ⚠️ VỊ TRÍ MENU — mirror "Doanh thu theo ngành hàng - theo mã hàng":
// "reports-mua-hang" ("Báo cáo Mua hàng") — KHÔNG đặt ở "Báo cáo tự do"
// (route sang trang self-service khác, không hỗ trợ bộ lọc Mã hàng/NCC
// tìm kiếm+dán danh sách).
//
// NGƯỜI DÙNG XÁC NHẬN (qua AskUserQuestion) — cột "Mã kho" (STK_ID) hiện
// MÃ TRẦN, KHÔNG dịch tên siêu thị thật (rp-server hiện CHƯA có cơ chế
// dịch STK_ID -> tên siêu thị cho CỘT KẾT QUẢ, chỉ dịch được cho dropdown
// bộ lọc — đúng mẫu đã chấp nhận ở "bc-doanh-thu-sku-nganhhang.md").
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập
//      hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql".
//   2. Chạy `node etl/scripts/seedNhapHangSkuNganhHangSync.js` (tạo job
//      đồng bộ).
// Không làm đủ 2 bước trên, báo cáo luôn trả về rỗng (không lỗi).
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — admin tự làm sau.
//
// Cách dùng:
//   node scripts/seedNhapHangSkuNganhHangReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-nhap-hang-sku-nganhhang';
const TITLE = 'Báo cáo nhập hàng theo ngành hàng - theo mã hàng';
const DOMAIN = 'nhaphang_sku_nganhhang';

// Bộ lọc "Mã hàng" (mirror ĐÚNG MA_HANG_FILTER của
// seedDoanhThuSkuNganhHangReports.js/seedPurchaseOrderReports.js —
// multiSelect, searchable + dán danh sách để tự chọn, vì
// SearchableSelect.jsx dùng CHUNG toàn hệ thống). CHỈ hiện MÃ (không kèm
// TÊN mặt hàng dài — mirror quy ước đã chốt ở bản 11.18, xem
// seedDoanhThuSkuNganhHangReports.js).
//
// labelField: 'MaHangHienThi' (bản 12.2, LỖI THẬT theo báo cáo người
// dùng — "copy paste nhiều mã hàng vào bộ lọc không được") — field lọc
// `MaHang` CHÍNH LÀ `SKU_ID` nội bộ (cột đã persisted+index, xem
// PERSISTED_DIMENSION_COLUMNS ở lib/reportEngine.js — GIỮ NGUYÊN để lọc
// báo cáo vẫn nhanh), nhưng "Mã hàng" người dùng THẤY/COPY (cả ở cột kết
// quả báo cáo NÀY lẫn trên thực tế) là `MaHangHienThi` = `SKU_CODE` —
// MÃ KHÁC hẳn `SKU_ID` (xem VIEW nguồn). Trước đây dropdown chỉ hiện/so
// khớp theo `MaHang` (SKU_ID) nên dán mã SKU_CODE thật vào KHÔNG BAO GIỜ
// khớp được — đây là MÃ NGẮN (SKU_CODE), KHÁC HẲN tên mặt hàng dài
// (TenHang) đã bị bỏ ở bản 11.18 nói trên — KHÔNG lặp lại lỗi đó.
// SearchableSelect.jsx:handlePaste() so khớp token dán vào với CẢ
// option.value (MaHang/SKU_ID) LẪN option.label (MaHangHienThi/SKU_CODE)
// — nên dán SKU_CODE giờ khớp đúng, mà vẫn GIỮ `value` gửi lên server =
// MaHang (lọc nhanh, không đổi cột lọc).
const MA_HANG_FILTER = {
  field: 'MaHang', type: 'multiSelect', label: 'Mã hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaHang', labelField: 'MaHangHienThi' }
};

// Bộ lọc "Mã NCC" (MỚI, bản 11.66, theo yêu cầu người dùng) — mirror ĐÚNG
// NCC_FILTER của seedPurchaseOrderReports.js (multiSelect, searchable +
// dán danh sách, CHỈ hiện MÃ).
const MA_NCC_FILTER = {
  field: 'MaNCC', type: 'multiSelect', label: 'Mã NCC',
  optionsSource: { domain: DOMAIN, valueField: 'MaNCC' }
};

const NGANH_HANG_FILTER = {
  field: 'MaNganhHang', type: 'multiSelect', label: 'Ngành hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaNganhHang', labelField: 'TenNganhHang' }
};

// Bộ lọc "Siêu thị" (mirror ĐÚNG SIEU_THI_FILTER của
// seedDoanhThuSkuNganhHangReports.js — translateStkViaDiemStkMapping:
// dịch nhãn qua "Ánh xạ Điểm - STK_ID", GIỮ NGUYÊN value = STK_ID thô, vì
// domain này lưu Dimensions.STK_ID trực tiếp).
const SIEU_THI_FILTER = {
  field: 'STK_ID', type: 'multiSelect', label: 'Siêu thị',
  optionsSource: { domain: DOMAIN, valueField: 'STK_ID', translateStkViaDiemStkMapping: true }
};

// Bộ lọc "Kênh mua" (MỚI, bản 11.74, theo yêu cầu người dùng — "nghiệp vụ
// báo bị lệch số" sau khi VIEW mở rộng TRANS_CODE IN ('133','333'), trước
// đó CHỈ '333') — options TĨNH (không cần optionsSource đọc dữ liệu thật,
// mirror KENH_MUA_FILTER ở seedPurchaseOrderReports.js). `column:
// 'LoaiGiaoDich'` (xem lib/reportEngine.js:PERSISTED_DIMENSION_COLUMNS) ĐỂ
// TRỐNG — field 'LoaiGiaoDich' đã trùng tên cột persisted, không cần khai
// riêng.
// THÊM bản 11.88 (theo yêu cầu người dùng, 02/12/2026) — 4 mã "trả lại"
// ('114'/'115'=trả lại mua riêng, '314'/'315'=trả lại mua chung qua Fuji
// — xác nhận qua AskUserQuestion với người dùng). VIEW nguồn ĐÃ đổi dấu
// ÂM cho "SL nhập"/"Giá trị nhập" của 4 mã này (xem SQL — "Thiết lập VIEW
// Nhập hàng theo Mã hàng-Ngành hàng") — chọn ĐỦ cả 6 mã → dòng "Tổng" tự
// ra ĐÚNG (133+333) trừ (114+115+314+315); chọn RIÊNG 1 mã trả lại → thấy
// số ÂM (đúng bản chất, không phải lỗi).
// THÊM bản 14.11 (theo yêu cầu người dùng, 17/12/2026) — '317' = nhập
// khuyến mại giá 0 đồng, KHÔNG có mã trả lại riêng (xác nhận qua
// AskUserQuestion) — VIEW nguồn đã CỘNG DƯƠNG mã này giống '133'/'333'.
const KENH_MUA_FILTER = {
  field: 'LoaiGiaoDich', type: 'multiSelect', label: 'Kênh mua',
  options: [
    { value: '133', label: 'Mua riêng (133)' },
    { value: '333', label: 'Mua chung qua Fuji (333)' },
    { value: '317', label: 'Nhập khuyến mại giá 0 đồng (317)' },
    { value: '114', label: 'Trả lại mua riêng (114)' },
    { value: '115', label: 'Trả lại mua riêng (115)' },
    { value: '314', label: 'Trả lại mua chung (314)' },
    { value: '315', label: 'Trả lại mua chung (315)' }
  ]
};

const COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'eventDate', label: 'Ngày', formula: 'eventDate' },
  // stkId — CHỈ hiện mã kho trần (xem ghi chú đầu file — rp-server CHƯA
  // có cơ chế dịch tên siêu thị cho cột kết quả, mirror
  // bc-doanh-thu-sku-nganhhang/bc-ban-buon-chi-tiet).
  { key: 'stkId', label: 'Mã kho', formula: 'STK_ID' },
  { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
  { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
  { key: 'tenNganhHang', label: 'Ngành hàng', formula: 'TenNganhHang' },
  { key: 'maNCC', label: 'Mã NCC', formula: 'MaNCC' },
  { key: 'tenNCC', label: 'Tên NCC', formula: 'TenNCC' },
  // kenhMua (bản 11.74) — hiện nhãn ĐẦY ĐỦ (không chỉ mã thô '133'/'333')
  // qua formula SWITCH-kiểu-IF lồng nhau (lib/formulaEngine.js không hỗ
  // trợ SWITCH thật — dùng IF/ELSE IF, xem formulaEngine.js:evaluateFormula()
  // đã dùng mẫu này ở báo cáo khác, vd TrangThaiLabel).
  { key: 'kenhMua', label: 'Kênh mua', formula: "IF(LoaiGiaoDich == '133', 'Mua riêng (133)', IF(LoaiGiaoDich == '333', 'Mua chung (333)', IF(LoaiGiaoDich == '317', 'Nhập khuyến mại giá 0 đồng (317)', IF(LoaiGiaoDich == '114', 'Trả lại mua riêng (114)', IF(LoaiGiaoDich == '115', 'Trả lại mua riêng (115)', IF(LoaiGiaoDich == '314', 'Trả lại mua chung (314)', IF(LoaiGiaoDich == '315', 'Trả lại mua chung (315)', LoaiGiaoDich)))))))" },
  // trangThaiGiaoDich (MỚI, bản 11.89, theo yêu cầu người dùng — "phải
  // cho tôi một cột trạng thái giao dịch... để tôi biết cái nào là cái
  // trả lại. Để khi tôi filter theo cái loại giao dịch ấy, thì nó hiển
  // thị rất rõ ràng rồi") — PHÂN LOẠI NHỊ PHÂN đơn giản (chỉ "Nhập hàng"/
  // "Trả lại"), KHÁC "Kênh mua" ở trên (6 giá trị chi tiết riêng/chung) —
  // dễ quét mắt hơn khi lọc nhiều mã cùng lúc, không cần đọc kỹ nhãn.
  { key: 'trangThaiGiaoDich', label: 'Trạng thái giao dịch', formula: "IF(LoaiGiaoDich == '114' || LoaiGiaoDich == '115' || LoaiGiaoDich == '314' || LoaiGiaoDich == '315', 'Trả lại', 'Nhập hàng')" },
  { key: 'soLuongNhap', label: 'SL nhập', formula: 'measures.SoLuongNhap' },
  { key: 'giaTriNhap', label: 'Giá trị nhập', formula: 'measures.GiaTriNhap' },
  // giaNhap (ĐỔI TÊN bản 14.19 — TRƯỚC ĐÂY gọi "Giá vốn", key 'giaVon' —
  // theo yêu cầu người dùng 17/12/2026, phát hiện SAI THUẬT NGỮ: "nếu
  // tính bình quân gia quyền thì mới đúng là giá vốn, còn nếu tính bình
  // quân theo số lượng từng hàng thì lại là giá nhập" — ĐÚNG, dự án đã
  // chốt quy ước này từ trước ở "giá vốn dsmart.md" (giá vốn THẬT = bình
  // quân gia quyền, hiện dùng STRANS.SURPLUS cho "Lãi gộp" — KHÁC HẲN
  // phép tính đơn giản 1 dòng này). CÔNG THỨC GIỮ NGUYÊN — chỉ đổi TÊN
  // cho đúng bản chất: Giá trị nhập / Số lượng nhập CỦA ĐÚNG DÒNG ĐÓ (1
  // tổ hợp ngày/kho/NCC/kênh mua cụ thể — VIEW nguồn đã tự tính sẵn ở cột
  // GiaVonDonVi, xem "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành hàng").
  // Mã 317 (nhập khuyến mại giá 0đ) ra Giá nhập = 0 — ĐÚNG bản chất,
  // không phải lỗi. CHỦ Ý KHÔNG đưa vào `showGrandTotal.sumColumns` bên
  // dưới — cộng dồn đơn giá của nhiều dòng khác nhau là VÔ NGHĨA.
  { key: 'giaNhap', label: 'Giá nhập', formula: 'measures.GiaVonDonVi' },
  // giaVonHangNhap (MỚI bản 14.19, theo yêu cầu người dùng — "giá vốn
  // chính là bình quân gia quyền giá trị tổng các lần nhập của 1 mã (bao
  // gồm khuyến mại 0 đồng) lấy tổng giá trị chia tổng số lượng, đó mới
  // là giá vốn cho mặt hàng đó TOÀN SIÊU THỊ") — ĐÚNG khái niệm "giá
  // vốn" (bình quân gia quyền) theo quy ước đã chốt, KHÁC HẲN "Giá
  // nhập" ở trên (đơn giá riêng 1 dòng). CÔNG THỨC: SUM(Giá trị nhập) /
  // SUM(Số lượng nhập) — GỘP MỌI DÒNG CÙNG 1 MÃ HÀNG đang khớp bộ lọc
  // hiện tại (mọi siêu thị/NCC/kênh mua — xem `groupedWeightedAverageColumn`
  // ở buildDefinition(), tính qua reportEngine.js:fetchGroupedWeightedAverage(),
  // KHÔNG phải cộng trên các dòng đã tải — đúng TOÀN BỘ dữ liệu khớp bộ
  // lọc dù web chỉ hiện 200 dòng/trang). LƯU Ý QUAN TRỌNG: cột này LUÔN
  // tính trong ĐÚNG phạm vi bộ lọc đang áp dụng (khoảng ngày/Mã NCC/Kênh
  // mua/Siêu thị nếu có chọn) — chọn hẹp bộ lọc sẽ ra "giá vốn" hẹp theo
  // đúng phạm vi đó, KHÔNG phải cố định "toàn bộ lịch sử bất kể bộ lọc".
  // Giống Giá nhập, mã 317 (giá 0đ) VẪN gộp vào tử số/mẫu số (đúng yêu
  // cầu người dùng — "bao gồm khuyến mại 0 đồng"), và các dòng "trả lại"
  // (114/115/314/315, đã đổi dấu ÂM sẵn trong VIEW nguồn) tự NETTING đúng
  // qua SUM() — KHÔNG loại trừ riêng. CHỦ Ý KHÔNG đưa vào
  // `showGrandTotal.sumColumns` — cộng dồn giá vốn bình quân của NHIỀU mã
  // hàng khác nhau cũng VÔ NGHĨA như Giá nhập.
  //
  // ĐẶT TÊN "Giá vốn HÀNG NHẬP" (KHÔNG chỉ "Giá vốn" trần) — theo yêu cầu
  // người dùng ngay sau khi merge bản 14.19: "nó sẽ khác giá vốn của
  // toàn hệ thống. Vì giá vốn của hệ thống nó liên quan đến cái phần tồn
  // kho nữa" — ĐÚNG: cột này CHỈ gộp các lần NHẬP (Σ Giá trị nhập/Σ SL
  // nhập của báo cáo này), KHÔNG cộng thêm tồn ĐẦU KỲ như công thức "giá
  // vốn bình quân gia quyền" ĐẦY ĐỦ (tồn đầu kỳ × giá vốn đầu kỳ + Σ nhập
  // × giá nhập) / (tồn đầu kỳ + Σ SL nhập) — xem "giá vốn dsmart.md". Đặt
  // tên RÕ phạm vi để không hiểu nhầm là "giá vốn tồn kho" toàn hệ thống.
  { key: 'giaVonHangNhap', label: 'Giá vốn hàng nhập', formula: 'measures.GiaVonBinhQuan' }
];

// resultCacheTtlMs (mirror seedDoanhThuSkuNganhHangReports.js) — domain
// này 1 dòng/(siêu thị, MÃ HÀNG, NCC, ngày), có thể nhiều hơn HÀNG TRĂM/
// HÀNG NGHÌN LẦN số dòng domain gộp theo ngành hàng thường — cache 5
// phút thay vì 30 giây mặc định.
const RESULT_CACHE_TTL_MS = 5 * 60 * 1000;

// note (bản 11.74, theo yêu cầu người dùng — "có dòng note ở trên báo
// cáo") — text TĨNH, hiện ngay dưới tiêu đề báo cáo (xem
// rp-user/src/modules/reports/ReportsPage.jsx, DÙNG CHUNG được cho BẤT KỲ
// báo cáo nào khác sau này — chỉ cần thêm field này vào DefinitionJson).
const NOTE_133_333 = 'Lưu ý: Từ bản 11.74 (01/12/2026) báo cáo tính CẢ nhập hàng Mua riêng (mã giao dịch 133) và Mua chung qua Fuji (mã giao dịch 333) — trước đó chỉ tính Mua chung (333). Từ bản 11.88 (02/12/2026) báo cáo thêm bộ lọc "Kênh mua" cho CẢ 4 mã trả lại (114/115 = trả lại mua riêng, 314/315 = trả lại mua chung) — chọn ĐỦ cả 6 mã, "SL nhập"/"Giá trị nhập" (dòng Tổng) tự ra số ĐÃ TRỪ trả lại; chọn riêng 1 mã trả lại, số hiện ÂM (đúng bản chất, không phải lỗi). Từ bản 14.11 (17/12/2026) báo cáo thêm tính giao dịch Nhập khuyến mại giá 0 đồng (mã 317, cộng dương như 133/333, không có mã trả lại riêng). Từ bản 14.19 (17/12/2026) TÁCH 2 cột riêng cho rõ đúng thuật ngữ: "Giá nhập" = Giá trị nhập/Số lượng nhập của ĐÚNG 1 dòng (1 lần nhập cụ thể — mã 317 ra 0, đúng bản chất); "Giá vốn hàng nhập" = BÌNH QUÂN GIA QUYỀN của CẢ mã hàng đó TOÀN SIÊU THỊ trong đúng phạm vi bộ lọc đang áp dụng (SUM Giá trị nhập / SUM Số lượng nhập, gộp mọi siêu thị/NCC/kênh mua kể cả 317, tự trừ đúng các dòng trả lại) — CHỈ gộp các lần NHẬP trong báo cáo này, KHÁC "giá vốn" tồn kho của TOÀN HỆ THỐNG (có cộng thêm tồn đầu kỳ, xem "giá vốn dsmart.md"). CẢ 2 cột đều KHÔNG cộng được ở dòng Tổng (cộng dồn đơn giá/bình quân của nhiều dòng khác nhau là vô nghĩa).';

function buildDefinition() {
  return {
    title: TITLE,
    exportTitle: `${TITLE} ({ngayBaoCao})`,
    domain: DOMAIN,
    note: NOTE_133_333,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      MA_HANG_FILTER,
      MA_NCC_FILTER,
      NGANH_HANG_FILTER,
      SIEU_THI_FILTER,
      KENH_MUA_FILTER
    ],
    columns: COLUMNS,
    resultCacheTtlMs: RESULT_CACHE_TTL_MS,
    // groupedWeightedAverageColumn (MỚI bản 14.19) — nguồn tính cột "Giá
    // vốn" (bình quân gia quyền TOÀN SIÊU THỊ theo mã hàng, xem chú thích
    // đầy đủ ở COLUMNS phía trên + lib/reportEngine.js:fetchGroupedWeightedAverage()).
    // groupByField='MaHang' (field Dimensions — KHÔNG phải 'maHang' lowerCamel
    // dùng ở MA_HANG_FILTER.field, mirror ĐÚNG field PascalCase VIEW nguồn đã
    // ghi — xem PERSISTED_DIMENSION_COLUMNS.MaHang ở reportEngine.js, đã có
    // cột thật+index, GROUP BY nhanh, không JSON_VALUE).
    groupedWeightedAverageColumn: {
      key: 'GiaVonBinhQuan', groupByField: 'MaHang',
      valueField: 'measures.GiaTriNhap', qtyField: 'measures.SoLuongNhap'
    },
    // showGrandTotal (bản 11.73, theo yêu cầu người dùng — "cho tôi thêm
    // dòng tổng tiền ở bên dưới", áp dụng cả web/Excel/PDF) — cộng SL
    // nhập + Giá trị nhập qua TOÀN BỘ dòng khớp bộ lọc (không chỉ 200 dòng
    // đang xem trên web) — xem lib/reportEngine.js:fetchGrandTotal().
    showGrandTotal: { sumColumns: ['soLuongNhap', 'giaTriNhap'], labelColumn: 'tenHang', label: 'Tổng' }
  };
}

async function upsertReport(pool, menuItemId) {
  const definitionJson = JSON.stringify(buildDefinition());
  const existing = await pool.request().input('reportId', sql.VarChar(80), REPORT_ID)
    .query('SELECT ReportId FROM app.ReportCatalog WHERE ReportId = @reportId');

  if (existing.recordset.length) {
    await pool.request()
      .input('reportId', sql.VarChar(80), REPORT_ID)
      .input('title', sql.NVarChar(200), TITLE)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE app.ReportCatalog SET
          Title = @title, Domain = @domain, MenuItemId = @menuItemId, DataSourceId = NULL,
          SourceType = 'directDb', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
          DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${TITLE}" (${REPORT_ID}).`);
  } else {
    await pool.request()
      .input('reportId', sql.VarChar(80), REPORT_ID)
      .input('title', sql.NVarChar(200), TITLE)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson)
        VALUES (@reportId, @title, @domain, @menuItemId, 'directDb', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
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

  await upsertReport(pool, menuItemId);

  console.log('');
  console.log('✅ Xong. NHỚ: Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo');
  console.log('   bc-nhap-hang-sku-nganhhang — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedNhapHangSkuNganhHangSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
