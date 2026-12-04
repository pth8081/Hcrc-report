// scripts/seedKhachHangChanDungReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "Báo cáo chân dung khách hàng" (bc-chan-dung-khach-hang,
// SourceType='khachHangChanDung', bản 12.8, theo yêu cầu người dùng, menu
// "Báo cáo MKT" — mã menu `reports-adhoc` là TÊN MÃ LỊCH SỬ, nhãn hiển thị
// THẬT đã đổi thành "Báo cáo MKT" từ trước, xem rp-db/schema.sql) — mirror
// ĐÚNG mẫu seedPushSaleReport.js — xem "bc-chan-dung-khach-hang.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã tạo VIEW `vw_TheKhachHang` (DSMART16) + chạy xong
//      etl/scripts/seedTheKhachHangSync.js ít nhất 1 lượt.
//   2. Đã tạo VIEW `vw_KhachHangGiaoDich` (DSMART16, + DSMART16_EOM nếu
//      cần lịch sử) + chạy xong etl/scripts/seedKhachHangGiaoDichSync.js
//      (+ seedKhachHangGiaoDichHistorySync.js).
//   3. Nên tạo sẵn ít nhất 1 "Hạng khách hàng" (etl-admin) trước khi xem
//      thử báo cáo — không có hạng nào vẫn chạy được, chỉ thiếu sheet
//      "Hạng - X" (2 sheet "Chi tiết"/"Tổng hợp" vẫn có đủ).
//
// Cách dùng:
//   node scripts/seedKhachHangChanDungReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { TRANSACTION_DOMAIN } = require('../lib/customerProfileCore');
const { CUSTOMER_PROFILE_DEFAULT_SHEET } = require('../lib/customerProfileRunner');

const SOURCE_TYPE = 'khachHangChanDung';
const REPORT_ID = 'bc-chan-dung-khach-hang';
const TITLE = 'Báo cáo chân dung khách hàng';
// domain KHÔNG dùng thật — giống 'push_sale'/'brg_weekly_post' (báo cáo
// đọc THẲNG nhiều domain khác nhau tuỳ sheet, xem lib/customerProfileRunner.js).
const DOMAIN = 'khach_hang_chan_dung';
const FILTERS = [
  { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
  // translateStkViaDiemStkMapping (mirror seedVoucherThuHoiReport.js) —
  // dịch NHÃN qua "Ánh xạ Điểm - STK_ID", GIỮ NGUYÊN value = STK_ID thô.
  { field: 'stkId', type: 'multiSelect', label: 'Siêu thị', optionsSource: { domain: TRANSACTION_DOMAIN, valueField: 'StkId', translateStkViaDiemStkMapping: true } },
  // optionsSource.customerProfileSheets (bản 12.8) — DANH SÁCH ĐỘNG theo
  // dwh.CustomerTiers ĐANG BẬT (KHÔNG khai `options` TĨNH như brgWeeklyPost/
  // pushSale — xem routes/reports.js) — KHÔNG khai `default` cũng ĐƯỢC:
  // lib/customerProfileRunner.js tự rơi về 'chiTiet' nếu filterValues.sheet
  // trống.
  { field: 'sheet', type: 'select', label: 'Chọn sheet', default: CUSTOMER_PROFILE_DEFAULT_SHEET, optionsSource: { customerProfileSheets: true } }
];

function buildDefinition() {
  return { title: TITLE, domain: DOMAIN, filters: FILTERS };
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
      .input('sourceType', sql.VarChar(30), SOURCE_TYPE)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE app.ReportCatalog SET
          Title = @title, Domain = @domain, MenuItemId = @menuItemId, DataSourceId = NULL,
          SourceType = @sourceType, ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
          DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${TITLE}" (${REPORT_ID}).`);
  } else {
    await pool.request()
      .input('reportId', sql.VarChar(80), REPORT_ID)
      .input('title', sql.NVarChar(200), TITLE)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('sourceType', sql.VarChar(30), SOURCE_TYPE)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson)
        VALUES (@reportId, @title, @domain, @menuItemId, @sourceType, @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  const menuCode = process.argv[2] || 'reports-adhoc'; // "Báo cáo MKT"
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
  console.log('✅ Xong. NHỚ:');
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo bc-chan-dung-khach-hang');
  console.log('      — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   2. Tạo ít nhất 1 "Hạng khách hàng" ở etl-admin trước khi xem sheet "Hạng - X".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
