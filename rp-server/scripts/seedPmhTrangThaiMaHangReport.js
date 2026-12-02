// scripts/seedPmhTrangThaiMaHangReport.js — Tạo/CẬP NHẬT idempotent báo
// cáo MỚI "Trạng thái mã hàng theo kho" (bc-pmh-trangthai-makho,
// SourceType='directDb', bản 11.59, theo yêu cầu người dùng — "Bạn xử lý
// báo cáo mã hàng luôn nhé", dựa trên sheet "Báo cáo trạng thái mã hàng
// (theo điểm)" của file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem
// "bc-pmh-trangthai-makho.md". Mirror đúng mẫu
// scripts/seedPmhFullBarcodeReport.js (cùng kiến trúc "1 sheet = 1 báo
// cáo riêng" đã chốt ở bản 11.58).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong etl/scripts/seedPmhTrangThaiMaHangSync.js (job đồng
//      bộ domain pmh_trangthai_makho) ít nhất 1 lượt.
//
// Cách dùng:
//   node scripts/seedPmhTrangThaiMaHangReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-pmh-trangthai-makho';
// Title ĐÚNG tên sheet trong file mẫu "Mẫu Báo Cáo PMH.xlsx" — theo yêu
// cầu người dùng, KHÔNG đổi/diễn giải lại.
const TITLE = 'Báo cáo trạng thái mã hàng theo kho';
const DOMAIN = 'pmh_trangthai_makho';

const COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'maKho', label: 'Mã kho', formula: 'MaKho' },
  { key: 'tenKhoHang', label: 'Tên kho hàng', formula: 'TenKhoHang' },
  { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
  { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
  // BỎ "Tên nhóm" (bản 11.63, BUG THẬT — GRP_NAME không Unicode, hiện sai
  // font trên production, xem VIEW nguồn) — chỉ còn "Mã nhóm".
  { key: 'maNhom', label: 'Mã nhóm', formula: 'MaNhom' },
  { key: 'maNCC', label: 'Mã NCC', formula: 'MaNCC' },
  { key: 'tenNCC', label: 'Tên nhà cung cấp', formula: 'TenNCC' },
  { key: 'donVi', label: 'ĐVT', formula: 'DonVi' },
  { key: 'giaBanLe', label: 'Giá bán lẻ', formula: 'measures.GiaBanLe' },
  { key: 'giaNhapTheoNCC', label: 'Giá nhập theo NCC', formula: 'measures.GiaNhapTheoNCC' },
  { key: 'giaVonChiDinh', label: 'Giá Vốn chỉ định', formula: 'measures.GiaVonChiDinh' },
  { key: 'ngayMoMa', label: 'Ngày mở mã', formula: 'NgayMoMa' },
  { key: 'trangThai', label: 'Trạng thái (mã)', formula: 'TrangThai' },
  { key: 'trangThaiLabel', label: 'Trạng thái', formula: 'TrangThaiLabel' },
  // Thuế Nhập (bản 11.60, theo yêu cầu người dùng — "Bảng spprice có thuế
  // nhập nhé bạn"/"Tax_code đây nhé") — mã thô (vd "T5"), KHÔNG dịch %.
  { key: 'thueNhap', label: 'Thuế Nhập', formula: 'ThueNhap' }
];

function buildDefinition() {
  return {
    title: TITLE,
    domain: DOMAIN,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      // column: 'MaKho'/'TrangThai' (bản 11.86, thêm tường minh — field
      // 'maKho'/'trangThai' (lowerCamel) KHÁC tên cột THẬT lưu trong
      // Dimensions JSON ('MaKho'/'TrangThai', PascalCase — xem
      // etl/scripts/seedPmhTrangThaiMaHangSync.js dimensionColumns).
      // resolveColumn() không khai column sẽ rơi về
      // JSON_VALUE(Dimensions,'$.maKho') — hành vi phụ thuộc collation
      // CSDL có phân biệt hoa/thường cho path JSON_VALUE hay không,
      // KHÔNG chắc chắn đúng trong mọi môi trường. Khai column đúng mẫu
      // NGANH_HANG_FILTER đã dùng ở seedPurchaseOrderReports.js (bản
      // 11.19) — loại hẳn rủi ro này, không cần biết collation là gì.
      { field: 'maKho', column: 'MaKho', type: 'multiSelect', label: 'Kho', optionsSource: { domain: DOMAIN, valueField: 'MaKho', labelField: 'TenKhoHang' } },
      { field: 'trangThai', column: 'TrangThai', type: 'multiSelect', label: 'Trạng thái', optionsSource: { domain: DOMAIN, valueField: 'TrangThai', labelField: 'TrangThaiLabel' } }
    ],
    columns: COLUMNS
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
  console.log('   bc-pmh-trangthai-makho — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedPmhTrangThaiMaHangSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
