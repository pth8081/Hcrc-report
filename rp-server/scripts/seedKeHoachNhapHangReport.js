// scripts/seedKeHoachNhapHangReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "Báo cáo Kế hoạch nhập hàng" (bc-ke-hoach-nhap-hang, SourceType=
// 'kehoachNhapHang', bản 12.28, theo yêu cầu người dùng) — xem
// "bc-ke-hoach-nhap-hang.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. DBA đã tạo xong VIEW `V_HCRC_NHAPHANG_CHINHANH` trên DSMART16.
//   2. Đã chạy `node etl/scripts/seedNhapHangChinhanhSync.js` (thư mục
//      `etl/`) — tạo job đồng bộ domain `nhaphang_chinhanh`.
//   3. (Tuỳ chọn, để có "Kế hoạch") — admin đã upload Excel "Kế hoạch nhập
//      hàng" qua etl-admin (trang mới "Kế hoạch nhập hàng") — thiếu bước
//      này báo cáo vẫn chạy được, cột "Kế hoạch" chỉ để trống.
//
// Cách dùng:
//   node scripts/seedKeHoachNhapHangReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-ke-hoach-nhap-hang';
const TITLE = 'Báo cáo Kế hoạch nhập hàng';
// DOMAIN — app.ReportCatalog.Domain là NOT NULL nhưng báo cáo này GHÉP 3
// domain (dwh.SalesTargets 'sales-targets-kehoach-nhap-hang' + dwh.ReportFacts
// 'nhaphang_chinhanh'/'don_dat_hang', xem lib/kehoachNhapHangCore.js) —
// mirror ĐÚNG cách seedDoanhThuMtdKeHoachReports.js/seedKinhDoanhTuanReport.js
// đã làm (ghi domain CHÍNH/mới nhất làm đại diện, không có ý nghĩa lọc
// thật — logic đọc đủ cả 3 domain nằm trong runner, KHÔNG đọc trường này).
const DOMAIN = 'nhaphang_chinhanh';

function buildDefinition() {
  return {
    title: TITLE,
    sourceType: 'kehoachNhapHang',
    exportTitle: `${TITLE} ({ngayBaoCao})`,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' }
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
          SourceType = 'kehoachNhapHang', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
        VALUES (@reportId, @title, @domain, @menuItemId, 'kehoachNhapHang', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  // Mặc định đổi sang 'reports-van-hanh' ("Báo cáo vận hành") — theo yêu
  // cầu người dùng 07/12/2026, SAU KHI báo cáo đã lên production ở
  // 'reports-mua-hang' (mặc định ban đầu lúc bản 12.28) — chạy LẠI script
  // này (idempotent, UPDATE MenuItemId) để CHUYỂN báo cáo ĐÃ CÓ sang menu
  // mới, không phải tạo báo cáo mới.
  const menuCode = process.argv[2] || 'reports-van-hanh';
  const pool = await getPool('RP');

  const menuRow = await pool.request().input('code', sql.VarChar(50), menuCode)
    .query('SELECT Id FROM app.MenuItems WHERE Code = @code');
  if (!menuRow.recordset.length) {
    console.error(`⛔ Không tìm thấy menu "${menuCode}" trong app.MenuItems — kiểm tra lại Code hoặc truyền đúng menuCode qua tham số dòng lệnh.`);
    process.exit(1);
  }
  const menuItemId = menuRow.recordset[0].Id;

  await upsertReport(pool, menuItemId);

  console.log('');
  console.log('✅ Xong. NHỚ:');
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo');
  console.log('      bc-ke-hoach-nhap-hang — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   2. Báo cáo CHƯA CÓ "Đã nhập NCC"/"Nhận từ HUB" cho tới khi tạo xong');
  console.log('      VIEW V_HCRC_NHAPHANG_CHINHANH trên DSMART16 + chạy');
  console.log('      node etl/scripts/seedNhapHangChinhanhSync.js (thư mục etl/).');
  console.log('   3. Cột "Kế hoạch" trống tới khi admin upload Excel qua etl-admin');
  console.log('      trang "Kế hoạch nhập hàng".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
