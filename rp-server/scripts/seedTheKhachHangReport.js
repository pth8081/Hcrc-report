// scripts/seedTheKhachHangReport.js — Tạo/CẬP NHẬT idempotent báo cáo MỚI
// "Báo cáo thẻ khách hàng" (bc-the-khach-hang, SourceType='theKhachHang',
// theo yêu cầu người dùng 13-14/12/2026, menu "Báo cáo MKT" — xem
// "bc-the-khach-hang.md" + rp-server/lib/theKhachHangRunner.js).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã tạo xong VIEW `vw_TheKhachHangSoDuDiem` trên DSMART16.
//   2. Đã chạy xong `etl/scripts/seedTheKhachHangSoDuDiemSync.js` ít nhất
//      1 lượt.
//   3. Domain `the_khach_hang` (Chân dung khách hàng) VÀ `the_su_dung_app`
//      (Thẻ sử dụng App) đã đồng bộ sẵn — báo cáo tái dùng CẢ 2 domain này
//      để lấy Tên/SĐT + Kênh (xem lib/theKhachHangRunner.js), KHÔNG tự
//      đồng bộ domain MỚI nào cho 2 phần này.
//
// Cách dùng:
//   node scripts/seedTheKhachHangReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { describeColumns } = require('../lib/theKhachHangRunner');

const REPORT_ID = 'bc-the-khach-hang';
const TITLE = 'Báo cáo thẻ khách hàng';
const DOMAIN = 'the_khach_hang_so_du_diem';

function buildDefinition() {
  return {
    title: TITLE,
    sourceType: 'theKhachHang',
    columns: describeColumns(),
    filters: [
      // type:'text' (ô nhập tự do, so khớp ĐÚNG — không phải tìm gần
      // đúng/contains, xem lib/theKhachHangRunner.js:FILTER_DEFS) — theo
      // yêu cầu người dùng "lọc tìm kiếm theo mã thẻ và theo mã khách
      // hàng".
      { field: 'maThe', type: 'text', label: 'Mã thẻ' },
      { field: 'maKhachHang', type: 'text', label: 'Mã khách hàng' },
      { field: 'ngayDangKy', type: 'dateRange', label: 'Ngày đăng ký thẻ' },
      { field: 'ngayTichDiemGanNhat', type: 'dateRange', label: 'Ngày tích điểm gần nhất' },
      { field: 'soDuDiemMin', type: 'numberMin', label: 'Số dư điểm — lớn hơn' },
      { field: 'soDuDiemMax', type: 'numberMax', label: 'Số dư điểm — nhỏ hơn' },
      {
        field: 'kenh', type: 'select', label: 'Kênh',
        options: [
          { value: '', label: 'Tất cả' },
          { value: 'app', label: 'Dùng App' },
          { value: 'the', label: 'Dùng Thẻ' }
        ]
      }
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
          SourceType = 'theKhachHang', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
        VALUES (@reportId, @title, @domain, @menuItemId, 'theKhachHang', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  const menuCode = process.argv[2] || 'reports-adhoc'; // "Báo cáo MKT" (theo yêu cầu người dùng)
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
  console.log(`   ${REPORT_ID} — mặc định KHÔNG ai xem được, kể cả admin.`);
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedTheKhachHangSoDuDiemSync.js (etl/).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
