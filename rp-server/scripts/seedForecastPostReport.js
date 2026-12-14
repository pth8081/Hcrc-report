// scripts/seedForecastPostReport.js — Tạo/CẬP NHẬT idempotent báo cáo MỚI
// "Báo cáo Forecast Post" (bc-forecast-post, SourceType='forecastPost', bản
// 12.65, theo yêu cầu người dùng 12/12/2026) — mirror ĐÚNG mẫu
// seedPushSaleReport.js (khác menu mặc định — SỬA bản sau, theo yêu cầu
// người dùng "cho vào mục Báo cáo MKT" — menu mặc định "reports-adhoc",
// KHÔNG phải "reports-mua-hang" như Push Sale) — xem "bc-forecast-post.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY: đã tạo ít nhất 1 chiến dịch Forecast Post +
// upload file Chỉ tiêu Mã hàng/Giá-Scheme KM qua etl-admin → "Chiến dịch
// Forecast Post".
//
// Cách dùng:
//   node scripts/seedForecastPostReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { FORECAST_POST_SHEET_OPTIONS, FORECAST_POST_DEFAULT_SHEET } = require('../lib/forecastPostRunner');

const SOURCE_TYPE = 'forecastPost';
const REPORT_ID = 'bc-forecast-post';
const TITLE = 'Báo cáo Forecast Post';
// domain KHÔNG dùng thật — giống 'pushSale' (xem lib/forecastPostCore.js).
const DOMAIN = 'forecast_post';
const FILTERS = [
  { field: 'campaignId', type: 'select', label: 'Chiến dịch Forecast Post', optionsSource: { forecastPostCampaigns: true } },
  // eventDate — type: 'date' (1 NGÀY DUY NHẤT, KHÔNG phải dateRange — bản
  // 12.72, THAY HẲN bộ lọc "periodMode"/"Khoảng ngày áp dụng (kỳ)" cũ,
  // theo yêu cầu người dùng 14/12/2026: "mặc định báo cáo forecast sẽ là
  // ngày Today lùi 365 ngày, nếu lấy ngày quá khứ thì cũng tính lùi nên
  // không cần dải ngày, chỉ cần chọn ngày thôi nhé, không cần tháng áp
  // dụng nhé vì báo cáo này đặc thù") — mirror mẫu "bỏ trống = hôm nay" đã
  // dùng ở seedPhuHangCoreReports.js. "Kỳ trước liền kề"/"Kỳ trước nữa"
  // VÀ 2 cột TB 15 ngày/TB 15 ngày cao nhất đều lùi từ ĐÚNG ngày này — xem
  // lib/forecastPostRunner.js:resolveCampaignAndBaseDate().
  { field: 'eventDate', type: 'date', label: 'Ngày lấy báo cáo (bỏ trống = hôm nay)' },
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: FORECAST_POST_DEFAULT_SHEET,
    options: FORECAST_POST_SHEET_OPTIONS.map(s => ({ value: s.value, label: s.label }))
  }
];

// RESULT_CACHE_TTL_MS (bản 12.72, theo review độc lập — mirror ĐÚNG mẫu đã
// dùng ở seedBanBuonChiTietReport.js/seedDoanhThuMtdKeHoachReports.js) —
// công thức TB 15 ngày/TB 15 ngày cao nhất MỚI lùi AVERAGE_LOOKBACK_DAYS=365
// ngày (thay vì 90 ngày cũ) để đọc RAW từng ngày (KHÔNG gộp ở tầng SQL —
// xem fetchRawDailyRows() ở lib/forecastPostCore.js), tăng đáng kể khối
// lượng dòng đọc mỗi lượt chạy — cache kết quả `/run` 5 phút thay vì 30
// giây mặc định để giảm số lần phải quét lại 365 ngày khi người dùng bấm
// lại/đổi sheet liên tục trong cùng 1 lượt xem. Đánh đổi: số liệu có thể
// "cũ" hơn tối đa 5 phút.
const RESULT_CACHE_TTL_MS = 5 * 60 * 1000;

function buildDefinition() {
  return { title: TITLE, domain: DOMAIN, filters: FILTERS, resultCacheTtlMs: RESULT_CACHE_TTL_MS };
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
  // menuCode (bản mới, theo yêu cầu người dùng — "Báo cáo này cho vào mục
  // Báo cáo MKT") — Code='reports-adhoc' là TÊN MÃ LỊCH SỬ, nhãn hiển thị
  // THẬT đã đổi thành "Báo cáo MKT" từ trước (xem rp-db/schema.sql), mirror
  // đúng các báo cáo MKT khác (seedKhachHangChanDungReport.js/
  // seedVoucherThuHoiReport.js...).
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
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo bc-forecast-post');
  console.log('      — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   2. Tạo ít nhất 1 chiến dịch + upload Chỉ tiêu Mã hàng/Giá-Scheme KM ở');
  console.log('      etl-admin → "Chiến dịch Forecast Post" trước khi chạy thử báo cáo.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
