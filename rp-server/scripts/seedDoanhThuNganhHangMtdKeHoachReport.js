// scripts/seedDoanhThuNganhHangMtdKeHoachReport.js — Tạo/CẬP NHẬT idempotent
// báo cáo MỚI "Doanh thu ngành hàng theo MTD" (bc-doanhthu-nganhhang-mtd,
// SourceType='doanhThuMtdNHang' (bản 11.72 dùng
// 'doanhThuNganhHangMtdKeHoach' — 27 ký tự, LỖI THẬT: cột
// app.ReportCatalog.SourceType là VARCHAR(20), CHECK constraint cũng chỉ
// nhận đúng danh sách giá trị khai trong rp-db/schema.sql — chạy script
// này trên production báo "String or binary data would be truncated",
// đã đổi lại tên ngắn còn 16 ký tự + thêm vào whitelist, xem schema.sql
// dòng gần CK_ReportCatalog_SourceType), nhóm "Báo cáo vận
// hành", theo yêu cầu người dùng — "Thêm phần báo cáo doanh thu ngành
// hàng theo TMD của vận hành") — xem bc-doanhthu-nganhhang-mtd.md. MIRROR
// ĐÚNG mẫu scripts/seedDoanhThuMtdKeHoachReports.js (báo cáo gốc theo
// siêu thị) — chỉ đổi ReportId/Title/SourceType.
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. Domain `doanhthu_nganhhang` (Thực đạt + so M-1/N-1) ĐÃ CÓ SẴN (dùng
//      chung báo cáo "Theo dõi doanh thu MTD theo kế hoạch" + "Doanh thu
//      theo ngành hàng") — không cần làm gì thêm.
//   2. Domain MỚI `sales-targets-doanhthu-nganhhang-mtd` (Chỉ tiêu) — cần
//      mount route etl-admin (etl/server.js) TRƯỚC — xem
//      bc-doanhthu-nganhhang-mtd.md mục 3.
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — admin tự làm sau.
//
// Cách dùng:
//   node scripts/seedDoanhThuNganhHangMtdKeHoachReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { CUSTOM_COMPARISON_FILTER_DEF } = require('../lib/customComparisonHelper');

const REPORT_ID = 'bc-doanhthu-nganhhang-mtd';
const TITLE = 'Doanh thu ngành hàng theo MTD';
const DOMAIN = 'doanhthu_nganhhang';

function buildDefinition() {
  return {
    title: TITLE,
    exportTitle: TITLE,
    exportFileCode: 'doanhthu-nganhhang-mtd',
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày (bỏ trống = đầu tháng hiện tại → hôm nay)' },
      // CUSTOM_COMPARISON_FILTER_DEF (bản 12.46, "So sánh tuỳ chỉnh" — xem
      // lib/customComparisonHelper.js).
      CUSTOM_COMPARISON_FILTER_DEF
    ]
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
          SourceType = 'doanhThuMtdNHang', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
        VALUES (@reportId, @title, @domain, @menuItemId, 'doanhThuMtdNHang', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  const menuCode = process.argv[2] || 'reports-van-hanh';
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
  console.log('   bc-doanhthu-nganhhang-mtd — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ Chỉ tiêu cho tới khi admin nhập qua etl-admin →');
  console.log('   "Chỉ tiêu Doanh thu ngành hàng theo MTD" (cần mount route trước, xem bc-doanhthu-nganhhang-mtd.md).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
