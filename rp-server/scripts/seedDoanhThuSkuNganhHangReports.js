// scripts/seedDoanhThuSkuNganhHangReports.js — Tạo/CẬP NHẬT idempotent 2 báo
// cáo MỚI "Báo cáo doanh thu theo ngành hàng - theo mã hàng"/"(LDTD) - theo
// mã hàng" (bản 10.41, theo yêu cầu người dùng — 2 báo cáo "Doanh thu theo
// ngành hàng" gốc KHÔNG lọc được theo Mã hàng vì VIEW nguồn cộng gộp sẵn
// theo (siêu thị, ngành hàng, ngày); người dùng đồng ý tạo báo cáo MỚI
// HOÀN TOÀN thay vì sửa 2 báo cáo hiện có — ZERO rủi ro cho báo cáo đang
// chạy). CÙNG domain `doanhthu_sku_nganhhang` — 2 báo cáo CHỈ khác
// ReportId/Title (không có khái niệm Chỉ tiêu HCRC/LĐTĐ riêng ở đây, vì
// báo cáo này phục vụ xem CHI TIẾT theo mã hàng, không so sánh Thực đạt
// với Chỉ tiêu như 2 báo cáo gốc) — đặt tên trùng tiền tố với 2 báo cáo
// gốc + hậu tố " - theo mã hàng" để dễ nhận biết, theo đúng yêu cầu người
// dùng ("tên vẫn là báo cáo doanh thu theo ngành hàng (LDTD) và doanh thu
// theo ngành hàng (HCRC)... thêm đuôi (theo mã hàng)").
//
// ⚠️ VỊ TRÍ MENU: người dùng ban đầu đề nghị đặt ở tab "Báo cáo tự do" —
// ĐÃ KIỂM TRA: tab đó (`reports-adhoc`, Path `/reports/adhoc`) KHÔNG phải
// 1 nhóm báo cáo như "Báo cáo kinh doanh"/"Mua hàng" (Path `/reports`,
// cùng ReportsPage.jsx + "Chọn báo cáo") — nó route sang HẲN 1 trang khác
// (AdhocReportPage.jsx, self-service, không hỗ trợ bộ lọc Mã hàng tìm
// kiếm+dán như yêu cầu) — KHÔNG đặt báo cáo admin-định-nghĩa vào đó được
// về mặt kỹ thuật. Ban đầu tạm đặt ở "Báo cáo kinh doanh" (bản 10.41),
// sau đó người dùng xác nhận chuyển hẳn sang **"Báo cáo Mua hàng"**
// (`reports-mua-hang`, bản 10.43) — đổi `menuCode` tham số dòng lệnh nếu
// muốn chuyển sang vị trí khác (script idempotent, chạy lại an toàn, chỉ
// cập nhật MenuItemId của 2 báo cáo đã có, không tạo trùng).
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu
//      theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql".
//   2. Chạy `node etl/scripts/seedDoanhThuSkuNganhHangSync.js` (tạo job
//      đồng bộ).
// Không làm đủ 2 bước trên, báo cáo luôn trả về rỗng (không lỗi).
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — admin tự làm sau.
//
// Cách dùng:
//   node scripts/seedDoanhThuSkuNganhHangReports.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { SKU_SHEET_SOURCE, SKU_SHEET_OPTIONS } = require('../lib/reportSheets');

const DOMAIN = 'doanhthu_sku_nganhhang';

// Bộ lọc "Mã hàng" (mirror ĐÚNG MA_HANG_FILTER của seedPurchaseOrderReports.js,
// bản 10.31/10.35 — multiSelect, searchable + dán danh sách để tự chọn, vì
// SearchableSelect.jsx dùng CHUNG toàn hệ thống) — đọc DISTINCT MaHang/TenHang
// thật từ dữ liệu đã đồng bộ.
// CHỈ hiện MÃ (bản 11.18, theo báo cáo người dùng — dropdown hiện tên
// mặt hàng quá dài, phải lọc/tìm theo MÃ hàng — mirror đúng
// MA_HANG_FILTER đã sửa ở seedPurchaseOrderReports.js bản 11.15) — bỏ
// labelField (TenHang, tên đầy đủ), dropdown hiện đúng value (MaHang)
// làm label luôn.
//
// labelField: 'MaHangHienThi' (bản 12.2, LỖI THẬT — cùng lớp lỗi phát
// hiện qua báo cáo người dùng ở báo cáo "Nhập hàng theo Mã hàng - Ngành
// hàng", xem seedNhapHangSkuNganhHangReport.js chú thích đầy đủ) —
// KHÁC HẲN `TenHang` đã bỏ ở bản 11.18 nói trên (đó là TÊN mặt hàng dài,
// cái NÀY là MÃ NGẮN khác — `SKU_CODE`, cột người dùng thực tế copy/dán
// vào, KHÁC `MaHang`=`SKU_ID` nội bộ dùng để lọc nhanh) — KHÔNG lặp lại
// lỗi 11.18. `value` gửi lên server VẪN là `MaHang` (lọc nhanh qua cột
// đã persisted+index, không đổi), chỉ đổi NHÃN hiển thị/so khớp dán.
const MA_HANG_FILTER = {
  field: 'MaHang', type: 'multiSelect', label: 'Mã hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaHang', labelField: 'MaHangHienThi' }
};

const NGANH_HANG_FILTER = {
  field: 'MaNganhHang', type: 'multiSelect', label: 'Ngành hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaNganhHang', labelField: 'TenNganhHang' }
};

// Bộ lọc "Siêu thị" (bản 10.39/10.40 — translateStkViaDiemStkMapping: dịch
// nhãn qua "Ánh xạ Điểm - STK_ID", GIỮ NGUYÊN value = STK_ID thô, vì domain
// này lưu Dimensions.STK_ID trực tiếp, không qua BU_ID như domain
// don_dat_hang/doanhthu_chinhanh).
const SIEU_THI_FILTER = {
  field: 'STK_ID', type: 'multiSelect', label: 'Siêu thị',
  optionsSource: { domain: DOMAIN, valueField: 'STK_ID', translateStkViaDiemStkMapping: true }
};

const COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'eventDate', label: 'Ngày', formula: 'eventDate' },
  { key: 'stkId', label: 'Mã kho', formula: 'STK_ID' },
  { key: 'sieuThi', label: 'Siêu thị', formula: 'TenSieuThi', width: 2 }, // lib/doanhThuSkuSheets.js:loadDailyB2B() gắn
  { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
  { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
  { key: 'tenNganhHang', label: 'Ngành hàng', formula: 'TenNganhHang' },
  { key: 'soLuongBan', label: 'SL bán', formula: 'measures.SoLuongBan' },
  { key: 'doanhThu', label: 'Tổng', formula: 'measures.DoanhThu' },
  { key: 'doanhThuBanLe', label: 'Bán lẻ (đã trừ B2B)', formula: 'measures.DoanhThuBanLe' },
  { key: 'doanhThuB2B', label: 'B2B trong bán lẻ', formula: 'measures.DoanhThuB2B' },
  { key: 'doanhThuBanBuon', label: 'Bán buôn', formula: 'measures.DoanhThuBanBuon' },
  { key: 'laiGop', label: 'Tổng lãi gộp', formula: 'measures.LaiGop' },
  { key: 'laiGopBanLe', label: 'Lãi gộp bán lẻ (đã trừ B2B)', formula: 'measures.LaiGopBanLe' },
  { key: 'laiGopB2B', label: 'Lãi gộp B2B trong bán lẻ', formula: 'measures.LaiGopB2B' },
  { key: 'laiGopBanBuon', label: 'Lãi gộp bán buôn', formula: 'measures.LaiGopBanBuon' },
  { key: 'giaTriHongHuy', label: 'Giá trị hàng hỏng hủy', formula: 'measures.GiaTriHongHuy' }
];
const COLUMN_GROUPS = [
  { label: 'Số lượng', color: 'gray', keys: ['soLuongBan'] },
  { label: 'Doanh thu', color: 'green', keys: ['doanhThu', 'doanhThuBanLe', 'doanhThuB2B', 'doanhThuBanBuon'] },
  { label: 'Lãi gộp', color: 'orange', keys: ['laiGop', 'laiGopBanLe', 'laiGopB2B', 'laiGopBanBuon'] },
  { label: 'Hàng hỏng hủy', color: 'red', keys: ['giaTriHongHuy'] }
];

// resultCacheTtlMs (bản 11.30, theo yêu cầu người dùng — audit hiệu năng
// báo cáo, mục B2) — domain này 1 dòng/(siêu thị, MÃ HÀNG, ngày), tự nhận
// "có thể nhiều hơn HÀNG TRĂM/HÀNG NGHÌN LẦN" số dòng domain gộp theo ngành
// hàng thường (xem đầu VIEW nguồn) — cache kết quả `/run` 5 phút thay vì 30
// giây mặc định, giảm số lần quét lại domain lớn khi nhiều người xem/bấm
// lọc lại gần nhau. Đánh đổi: số liệu có thể "cũ" hơn tối đa 5 phút.
const RESULT_CACHE_TTL_MS = 5 * 60 * 1000;

function buildDefinition(title) {
  return {
    title,
    // exportTitle (bản 11.35, theo yêu cầu người dùng — rà soát báo cáo
    // chưa hiện khoảng ngày đang xem khi xuất Excel/PDF) — token
    // "{ngayBaoCao}" tự thay bằng ĐÚNG khoảng ngày đã chọn ở bộ lọc
    // "eventDate" (dateRange), xem lib/reportTitleDate.js.
    exportTitle: `${title} ({ngayBaoCao})`,
    domain: DOMAIN,
    sheetSource: SKU_SHEET_SOURCE, // bản 18.0: 3 sheet tổng hợp chạy bằng lib/doanhThuSkuSheets.js, các cột dưới đây là của sheet "Chi tiết từng ngày"
    filters: [
      { field: 'sheet', type: 'select', label: 'Chọn sheet', default: SKU_SHEET_OPTIONS[0].value, options: SKU_SHEET_OPTIONS },
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      MA_HANG_FILTER,
      NGANH_HANG_FILTER,
      SIEU_THI_FILTER
    ],
    columns: COLUMNS,
    columnGroups: COLUMN_GROUPS,
    resultCacheTtlMs: RESULT_CACHE_TTL_MS,
    // dedupeOverlapSync (bản 12.27, theo lỗi THẬT phát hiện qua review độc
    // lập khi thêm job "Lịch sử (DSMART16_EOM)" cho domain này — xem chú
    // thích đầy đủ ở lib/reportEngine.js:DEDUP_PARTITION_KEY) — domain
    // `doanhthu_sku_nganhhang` từ bản 12.27 có 2 job (Live + Lịch sử) có
    // thể chồng lấn ngày đồng bộ — BẮT BUỘC bật cờ này để không tính gấp
    // đôi Số lượng/Doanh thu/Lãi gộp cho những ngày cả 2 job cùng đồng bộ.
    dedupeOverlapSync: true,
    // showGrandTotal (bản 12.11, theo yêu cầu người dùng — rà soát toàn bộ
    // báo cáo có giá trị tiền, thiếu dòng Tổng) — cộng SL bán + mọi cột
    // Doanh thu/Lãi gộp/Giá trị hàng hỏng hủy, đều cộng dồn được, không có
    // cột đơn giá/tỷ lệ nào cần loại trừ ở báo cáo này.
    showGrandTotal: {
      sumColumns: ['soLuongBan', 'doanhThu', 'doanhThuBanLe', 'doanhThuB2B', 'doanhThuBanBuon', 'laiGop', 'laiGopBanLe', 'laiGopB2B', 'laiGopBanBuon', 'giaTriHongHuy'],
      labelColumn: 'tenHang', label: 'Tổng'
    }
  };
}

const REPORTS = [
  { reportId: 'bc-doanh-thu-sku-nganhhang', title: 'Báo cáo doanh thu theo ngành hàng - theo mã hàng' },
  { reportId: 'bc-doanh-thu-sku-nganhhang-ldtd', title: 'Báo cáo doanh thu theo ngành hàng (LDTD) - theo mã hàng' }
];

async function upsertReport(pool, menuItemId, report) {
  const definitionJson = JSON.stringify(buildDefinition(report.title));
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
          SourceType = 'directDb', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
      VALUES (@reportId, @title, @domain, @menuItemId, 'directDb', @definitionJson)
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
  console.log('      ' + REPORTS.map(r => r.reportId).join('/') + ' — script này KHÔNG tự gán quyền.');
  console.log('   2. Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW');
  console.log('      dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG trên DSMART16 + chạy');
  console.log('      node scripts/seedDoanhThuSkuNganhHangSync.js (thư mục etl/).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
