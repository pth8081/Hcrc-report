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
// tên — mirror quy ước đã chốt, tên hàng dài khó tìm theo mã).
const MA_HANG_FILTER = {
  field: 'MaHang', type: 'multiSelect', label: 'Mã hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaHang' }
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
  { key: 'soLuongNhap', label: 'SL nhập', formula: 'measures.SoLuongNhap' },
  { key: 'giaTriNhap', label: 'Giá trị nhập', formula: 'measures.GiaTriNhap' }
];

// resultCacheTtlMs (mirror seedDoanhThuSkuNganhHangReports.js) — domain
// này 1 dòng/(siêu thị, MÃ HÀNG, NCC, ngày), có thể nhiều hơn HÀNG TRĂM/
// HÀNG NGHÌN LẦN số dòng domain gộp theo ngành hàng thường — cache 5
// phút thay vì 30 giây mặc định.
const RESULT_CACHE_TTL_MS = 5 * 60 * 1000;

function buildDefinition() {
  return {
    title: TITLE,
    exportTitle: `${TITLE} ({ngayBaoCao})`,
    domain: DOMAIN,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      MA_HANG_FILTER,
      MA_NCC_FILTER,
      NGANH_HANG_FILTER,
      SIEU_THI_FILTER
    ],
    columns: COLUMNS,
    resultCacheTtlMs: RESULT_CACHE_TTL_MS,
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
