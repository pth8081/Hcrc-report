// scripts/seedPmhGiaNhapKmReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "BC thay đổi GN KM" (bc-pmh-gianhap-km, SourceType='directDb', bản
// 11.87, theo yêu cầu người dùng — sheet cuối còn thiếu của "Mẫu Báo Cáo
// PMH.xlsx", xem "bc-pmh-gianhap.md") — mirror ĐÚNG mẫu
// seedNhapHangSkuNganhHangReport.js.
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Giá
//      nhập khuyến mãi (DSMART16 trung tâm).sql".
//   2. Chạy `node etl/scripts/seedPmhGiaNhapKmSync.js` (tạo job đồng bộ).
// Không làm đủ 2 bước trên, báo cáo luôn trả về rỗng (không lỗi).
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — admin tự làm sau.
//
// Cách dùng:
//   node scripts/seedPmhGiaNhapKmReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-pmh-gianhap-km';
// Title ĐÚNG tên sheet trong file mẫu "Mẫu Báo Cáo PMH.xlsx" — theo quy
// ước đã dùng cho mọi báo cáo PMH khác.
const TITLE = 'BC thay đổi GN KM';
const DOMAIN = 'pmh_gianhap_km';

// labelField: 'MaHangHienThi' (bản 12.3, LỖI THẬT — cùng lớp lỗi phát
// hiện ở seedNhapHangSkuNganhHangReport.js/seedDoanhThuSkuNganhHangReports.js
// bản 12.2, xem chú thích đầy đủ ở đó) — `MaHang` = SKU_ID nội bộ (cột
// lọc, giữ nguyên để lọc nhanh), `MaHangHienThi` = SKU_CODE (mã người
// dùng thực tế có/dán, KHỚP đúng cột "Mã hàng" báo cáo này hiện ở dòng
// 59 bên dưới) — thiếu labelField khiến dán mã thật không bao giờ khớp.
const MA_HANG_FILTER = {
  field: 'MaHang', type: 'multiSelect', label: 'Mã hàng',
  optionsSource: { domain: DOMAIN, valueField: 'MaHang', labelField: 'MaHangHienThi' }
};

const MA_NCC_FILTER = {
  field: 'MaNCC', type: 'multiSelect', label: 'Mã NCC',
  optionsSource: { domain: DOMAIN, valueField: 'MaNCC' }
};

// Siêu thị (mirror ĐÚNG SIEU_THI_FILTER của seedNhapHangSkuNganhHangReport.js
// — translateStkViaDiemStkMapping: dịch nhãn qua "Ánh xạ Điểm - STK_ID",
// GIỮ NGUYÊN value = STK_ID thô).
const SIEU_THI_FILTER = {
  field: 'STK_ID', type: 'multiSelect', label: 'Siêu thị',
  optionsSource: { domain: DOMAIN, valueField: 'STK_ID', translateStkViaDiemStkMapping: true }
};

// Kênh mua (mirror ĐÚNG KENH_MUA_FILTER của seedNhapHangSkuNganhHangReport.js
// — options TĨNH, `field: 'LoaiGiaoDich'` đã trùng tên cột persisted,
// không cần khai `column` riêng).
const KENH_MUA_FILTER = {
  field: 'LoaiGiaoDich', type: 'multiSelect', label: 'Kênh mua',
  options: [
    { value: '133', label: 'Mua riêng (133)' },
    { value: '333', label: 'Mua chung qua Fuji (333)' }
  ]
};

const COLUMNS = [
  { key: 'stt', label: 'TT' },
  { key: 'eventDate', label: 'Ngày nhập', formula: 'eventDate' },
  { key: 'stkId', label: 'Mã kho', formula: 'STK_ID' },
  { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
  { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
  { key: 'maNCC', label: 'Mã NCC', formula: 'MaNCC' },
  { key: 'tenNCC', label: 'Tên NCC', formula: 'TenNCC' },
  { key: 'kenhMua', label: 'Kênh mua', formula: "IF(LoaiGiaoDich == '133', 'Mua riêng (133)', IF(LoaiGiaoDich == '333', 'Mua chung (333)', LoaiGiaoDich))" },
  { key: 'maKhuyenMai', label: 'Mã khuyến mãi', formula: 'MaKhuyenMai' },
  { key: 'soLuong', label: 'Số lượng', formula: 'measures.SoLuong' },
  { key: 'giaNhapTruocKM', label: 'Giá nhập trước KM', formula: 'measures.GiaNhapTruocKM' },
  { key: 'mucGiamDonVi', label: 'Mức giảm/đơn vị', formula: 'measures.MucGiamDonVi' },
  { key: 'tongTienGiam', label: 'Tổng tiền giảm', formula: 'measures.TongTienGiam' },
  { key: 'giaNhapSauKM', label: 'Giá nhập sau KM', formula: 'measures.GiaNhapSauKM' },
  { key: 'phanTramGiam', label: '% giảm', format: 'percent', formula: 'measures.PhanTramGiam' }
];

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
      SIEU_THI_FILTER,
      KENH_MUA_FILTER
    ],
    columns: COLUMNS,
    resultCacheTtlMs: RESULT_CACHE_TTL_MS,
    showGrandTotal: { sumColumns: ['soLuong', 'tongTienGiam'], labelColumn: 'tenHang', label: 'Tổng' }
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
  console.log('   bc-pmh-gianhap-km — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedPmhGiaNhapKmSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
