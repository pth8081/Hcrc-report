// scripts/seedTruyXuatHangHoaReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "Báo cáo truy xuất hàng hoá" (bc-truy-xuat-hang-hoa,
// SourceType='truyXuatHangHoa', theo yêu cầu người dùng 17/12/2026) —
// mirror ĐÚNG mẫu seedTop200SaleReport.js (nhiều sheet chọn qua bộ lọc
// nội bộ `sheet`), menu mặc định "reports-adhoc" ("Báo cáo MKT" — ĐÚNG
// yêu cầu người dùng "đưa vào báo cáo của marketing").
//
// KHÔNG cấp quyền xem mặc định cho BẤT KỲ vai trò nào (giống
// seedTop200SaleReport.js/seedCustomerProfileReport.js) — báo cáo này
// CHỨA DỮ LIỆU KHÁCH HÀNG CÁ NHÂN (CardId/Tên/SĐT), admin PHẢI tự cấp
// quyền đúng người cần qua "Hệ thống → Phân quyền".
//
// Xem đầy đủ nghiệp vụ ở bc-truy-xuat-hang-hoa.md.
//
// Cách dùng:
//   node scripts/seedTruyXuatHangHoaReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { TRUY_XUAT_HANG_HOA_SHEET_OPTIONS, TRUY_XUAT_HANG_HOA_DEFAULT_SHEET } = require('../lib/truyXuatHangHoaRunner');

const SOURCE_TYPE = 'truyXuatHangHoa';
const REPORT_ID = 'bc-truy-xuat-hang-hoa';
const TITLE = 'Báo cáo truy xuất hàng hoá';
// domain KHÔNG dùng thật ở tầng app.ReportCatalog (runner tự đọc
// `truy_xuat_hang_hoa`/`nhaphang_sku_nganhhang`/`the_khach_hang`/
// `the_su_dung_app` trực tiếp) — giống quy ước 'top200Sale'/'forecastPost'.
const DOMAIN = 'truy_xuat_hang_hoa_report';
const FILTERS = [
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: TRUY_XUAT_HANG_HOA_DEFAULT_SHEET,
    options: TRUY_XUAT_HANG_HOA_SHEET_OPTIONS.map(s => ({ value: s.value, label: s.label }))
  },
  // eventDate CHỈ áp dụng cho sheet "Chi tiết truy xuất"/"Top khách theo mã
  // hàng" (xem lib/truyXuatHangHoaRunner.js — sheet "Mã hàng theo dõi"
  // KHÔNG đọc filter này, luôn hiện toàn bộ watchlist) — bỏ trống mặc định
  // HÔM NAY (resolveRequestedRange(), KHÁC quy ước "bỏ trống = không lọc"
  // của directDb thường — domain bill-level không giới hạn độ lớn theo
  // thời gian nếu để trống thật sự).
  { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày truy xuất (bỏ trống = hôm nay, chỉ áp dụng sheet "Chi tiết truy xuất"/"Top khách theo mã hàng")' },
  // maHang/maNcc (bản 14.23, theo yêu cầu người dùng 18/12/2026 — "thêm
  // bộ lọc mã hàng, mã nhà cung cấp cho phép copy paste nhiều mã hoặc
  // chọn nhiều mã") — ÁP DỤNG CẢ 3 sheet (bỏ trống = không lọc, giữ hành
  // vi cũ). multiSelect dùng chung component SearchableSelect ĐÃ hỗ trợ
  // sẵn "dán cả danh sách" (paste nhiều mã, tự khớp theo optionsSource),
  // KHÔNG cần component mới — xem lib/truyXuatHangHoaRunner.js:
  // listTruyXuatHangHoaMaHangOptions()/listTruyXuatHangHoaSupplierOptions().
  {
    field: 'maHang', type: 'multiSelect', label: 'Mã hàng (bỏ trống = tất cả mã hàng đang theo dõi)',
    optionsSource: { truyXuatHangHoaMaHang: true }
  },
  {
    field: 'maNcc', type: 'multiSelect', label: 'Mã nhà cung cấp (bỏ trống = tất cả)',
    optionsSource: { truyXuatHangHoaSuppliers: true }
  }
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
  const menuCode = process.argv[2] || 'reports-adhoc';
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
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo bc-truy-xuat-hang-hoa');
  console.log('      — mặc định KHÔNG ai xem được, kể cả admin (báo cáo chứa dữ liệu khách');
  console.log('      hàng cá nhân: CardId/Tên/SĐT — chỉ cấp cho đúng người cần ở phòng MKT).');
  console.log('   2. Vào etl-admin → "Truy xuất hàng hoá — Mã hàng theo dõi" để nhập danh sách');
  console.log('      mã hàng cần theo dõi — báo cáo sẽ RỖNG nếu danh sách này chưa có gì.');
  console.log('   3. Từ bản 14.22, mỗi lần up danh sách mới qua etl-admin TỰ ĐỘNG backfill lịch');
  console.log('      sử cho mã hàng MỚI (không cần chạy tay) — chỉ chạy');
  console.log('      "node etl/scripts/resyncTruyXuatHangHoaWatermark.js --confirm" khi màn hình');
  console.log('      báo tự động backfill LỖI (xem bc-truy-xuat-hang-hoa.md mục 3).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
