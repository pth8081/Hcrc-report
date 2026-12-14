// scripts/seedVoucherThuHoiReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "Báo cáo thu hồi Voucher" (bc-voucher-thu-hoi, SourceType=
// 'voucherThuHoi', bản 11.96, theo yêu cầu người dùng) — xem
// "bc-voucher-thu-hoi.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong etl/scripts/seedVoucherThuHoiSync.js (job đồng bộ
//      domain voucher_thu_hoi) ít nhất 1 lượt.
//
// Cách dùng:
//   node scripts/seedVoucherThuHoiReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-voucher-thu-hoi';
const TITLE = 'Báo cáo thu hồi Voucher';
const DOMAIN = 'voucher_thu_hoi';

function buildDefinition() {
  return {
    title: TITLE,
    sourceType: 'voucherThuHoi',
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      // translateStkViaDiemStkMapping (bản 10.39) — dịch NHÃN qua "Ánh xạ
      // Điểm - STK_ID" thay vì hiện mã STK_ID trần, GIỮ NGUYÊN value =
      // STK_ID thô (báo cáo lọc đúng theo StkId này — xem lib/voucherThuHoiRunner.js).
      { field: 'maKho', type: 'multiSelect', label: 'Kho', optionsSource: { domain: DOMAIN, valueField: 'StkId', translateStkViaDiemStkMapping: true } },
      // soVoucher (theo yêu cầu người dùng — "thêm lọc tìm kiếm theo
      // voucher") — tìm gần đúng (chứa) trên cột "Số voucher", xem
      // lib/voucherThuHoiRunner.js:soVoucherNeedle.
      { field: 'soVoucher', type: 'text', label: 'Tìm theo Số voucher' }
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
          SourceType = 'voucherThuHoi', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
        VALUES (@reportId, @title, @domain, @menuItemId, 'voucherThuHoi', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  const menuCode = process.argv[2] || 'reports-adhoc'; // "Báo cáo MKT" (xem rp-db/schema.sql)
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
  console.log('✅ Xong. NHỚ: Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo');
  console.log('   bc-voucher-thu-hoi — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedVoucherThuHoiSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
