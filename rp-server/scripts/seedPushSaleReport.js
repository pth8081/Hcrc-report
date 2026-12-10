// scripts/seedPushSaleReport.js — Tạo/CẬP NHẬT idempotent báo cáo MỚI
// "Báo cáo Push Sale" (bc-push-sale, SourceType='pushSale', bản 12.4, theo
// yêu cầu người dùng — mirror ĐÚNG mẫu seedBrgWeeklyPostReport.js, menu mặc
// định "reports-mua-hang" thay vì "reports-adhoc" — Push Sale đi với mua
// hàng/nhập hàng, KHÁC "BRG Weekly Post" (MKT)) — xem "bc-push-sale.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY: đã tạo ít nhất 1 chiến dịch Push Sale + upload
// file mã hàng/chỉ tiêu qua etl-admin → "Chiến dịch Push Sale".
//
// Cách dùng:
//   node scripts/seedPushSaleReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { PUSH_SALE_SHEET_OPTIONS, PUSH_SALE_DEFAULT_SHEET } = require('../lib/pushSaleRunner');
const { CUSTOM_COMPARISON_FILTER_DEF } = require('../lib/customComparisonHelper');

const SOURCE_TYPE = 'pushSale';
const REPORT_ID = 'bc-push-sale';
const TITLE = 'Báo cáo Push Sale';
// domain KHÔNG dùng thật — giống 'brgWeeklyPost' (xem lib/pushSaleCore.js).
const DOMAIN = 'push_sale';
const FILTERS = [
  { field: 'campaignId', type: 'select', label: 'Chiến dịch Push Sale', optionsSource: { pushSaleCampaigns: true } },
  // periodMode (bản 12.48, theo yêu cầu người dùng — "tôi muốn bạn có
  // thêm start date và enddate khi khai báo... nếu chọn theo dải ngày
  // thì sẽ hiện ra dải ngày để chọn") — default 'custom' GIỮ NGUYÊN hành
  // vi CŨ (bắt buộc tự chọn "Khoảng ngày áp dụng (M)" như trước bản này)
  // — chỉ đổi khi người xem TỰ chọn "Theo chiến dịch". Xem
  // lib/pushSaleRunner.js:resolveCampaignAndRange().
  {
    field: 'periodMode', type: 'select', label: 'Chọn khoảng ngày theo',
    default: 'custom',
    options: [
      { value: 'custom', label: 'Theo dải ngày (tự chọn)' },
      { value: 'campaign', label: 'Theo chiến dịch (ngày bắt đầu/kết thúc đã khai)' }
    ]
  },
  // monthPicker (bản 12.10, theo yêu cầu người dùng — "chọn một tháng để
  // tự động nó sẽ theo tháng") — thêm ô "Chọn tháng" bên cạnh 2 ô ngày
  // thường, tự điền nguyên tháng đã chọn (ngày 1 -> ngày cuối tháng) —
  // xem rp-user/src/components/FilterForm.jsx. visibleWhen (bản 12.48) —
  // ẨN HẲN ô này khi periodMode='campaign' (khoảng ngày lấy thẳng từ
  // chiến dịch, không cần tự chọn) — xem FilterForm.jsx.
  {
    field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày áp dụng (M)', monthPicker: true,
    visibleWhen: { field: 'periodMode', equals: 'custom' }
  },
  // maDiem (bản 12.23, theo yêu cầu nghiệp vụ mua hàng — chỉ tiêu Push
  // Sale giờ có thể khai theo từng siêu thị) — mirror ĐÚNG SIEU_THI_FILTER
  // ở scripts/seedPurchaseOrderReports.js (multiSelect, optionsSource.
  // storeCatalog — rp-server/routes/reports.js tự resolve qua
  // loadDiemStkMapping(), KHÔNG cần sửa gì thêm ở routes). Rỗng = cả
  // chuỗi (hành vi cũ, KHÔNG đổi) — xem lib/pushSaleCore.js:loadPushSaleData().
  { field: 'maDiem', type: 'multiSelect', label: 'Siêu thị', optionsSource: { storeCatalog: true } },
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: PUSH_SALE_DEFAULT_SHEET,
    options: PUSH_SALE_SHEET_OPTIONS.map(s => ({ value: s.value, label: s.label }))
  },
  // CUSTOM_COMPARISON_FILTER_DEF (bản 12.46, "So sánh tuỳ chỉnh" — xem
  // lib/customComparisonHelper.js) — KHÔNG chọn thì báo cáo chạy như cũ.
  CUSTOM_COMPARISON_FILTER_DEF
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
  console.log('✅ Xong. NHỚ:');
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo bc-push-sale');
  console.log('      — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   2. Tạo ít nhất 1 chiến dịch + upload file mã hàng/chỉ tiêu ở etl-admin');
  console.log('      → "Chiến dịch Push Sale" trước khi chạy thử báo cáo.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
