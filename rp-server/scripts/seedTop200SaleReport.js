// scripts/seedTop200SaleReport.js — Tạo/CẬP NHẬT idempotent báo cáo MỚI
// "Báo cáo Top 200 sale" (bc-top-200-sale, SourceType='top200Sale', bản
// 12.80, theo yêu cầu người dùng 14/12/2026) — mirror ĐÚNG mẫu
// seedPushSaleReport.js (2 sheet chọn qua bộ lọc nội bộ `sheet`), menu
// mặc định "reports-van-hanh" (cùng menu bc-ton-kho-0 — báo cáo liên quan
// trực tiếp tới xếp hạng bán chạy + tồn kho).
//
// Xem đầy đủ nghiệp vụ ở bc-top-200-sale.md.
//
// Cách dùng:
//   node scripts/seedTop200SaleReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { TOP200_SALE_SHEET_OPTIONS, TOP200_SALE_DEFAULT_SHEET } = require('../lib/top200SaleRunner');

const SOURCE_TYPE = 'top200Sale';
const REPORT_ID = 'bc-top-200-sale';
const TITLE = 'Báo cáo Top 200 sale';
// domain KHÔNG dùng thật (runner tự đọc doanhthu_sku_nganhhang/tonkho_sku
// trực tiếp) — giống quy ước 'pushSale'/'forecastPost'.
const DOMAIN = 'top_200_sale';
const FILTERS = [
  { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày (bỏ trống = hôm nay)' },
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: TOP200_SALE_DEFAULT_SHEET,
    options: TOP200_SALE_SHEET_OPTIONS.map(s => ({ value: s.value, label: s.label }))
  },
  // soSieuThiToiThieu (bản 12.84, theo yêu cầu người dùng 14/12/2026 — sau
  // khi báo cáo lên production ra "Không có dữ liệu", nghi ngờ ngưỡng cố
  // định 8 siêu thị quá chặt cho dữ liệu 1 ngày) — tái dùng type
  // 'numberMin' có sẵn (ô nhập số tự do, xem FilterForm.jsx — đã dùng cho
  // báo cáo Tồn kho) thay vì viết thêm type mới. Để TRỐNG -> mặc định 8
  // (xem lib/top200SaleRunner.js:resolveMinStores(), DEFAULT_MIN_STORES_
  // WITH_SALE) — người dùng tự hạ xuống 5/4/3/2... để kiểm tra/đối chiếu.
  {
    field: 'soSieuThiToiThieu', type: 'numberMin',
    label: 'Mã hàng phải bán ở tối thiểu bao nhiêu siêu thị mới vào Top 200 (bỏ trống = 8)'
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
  console.log('✅ Xong. NHỚ:');
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo bc-top-200-sale');
  console.log('      — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   2. Kiểm tra etl.DiemStkMapping đã khai đủ MaStkMoi cho MỌI siêu thị');
  console.log('      đang hoạt động — thiếu siêu thị nào thì siêu thị đó KHÔNG hiện cột.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
