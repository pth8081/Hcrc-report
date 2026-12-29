// scripts/seedDoanhThuMtdSieuThiReport.js — Tạo/cập nhật báo cáo "Theo dõi doanh thu MTD theo siêu thị" (bản 16.3).
// Chạy rp-db/schema.sql trước (thêm SourceType 'doanhThuMtdSieuThi'). Cách dùng: node scripts/seedDoanhThuMtdSieuThiReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { TITLE, NHOM_SIEU_THI, DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS, DOANHTHU_MTD_SIEUTHI_DEFAULT_SHEET } = require('../lib/doanhThuMtdSieuThiRunner');

const SOURCE_TYPE = 'doanhThuMtdSieuThi';
const REPORT_ID = 'bc-doanhthu-mtd-sieu-thi';
const DOMAIN = 'doanhthu_sku_nganhhang';
const FILTERS = [
  { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày (bỏ trống = đầu tháng hiện tại → hôm nay)' },
  { field: 'maDiem', type: 'multiSelect', label: 'Siêu thị (bỏ trống = tất cả)', optionsSource: { storeCatalog: true } },
  { field: 'nhomSieuThi', type: 'select', label: 'Nhóm siêu thị', default: NHOM_SIEU_THI[0].value, options: NHOM_SIEU_THI },
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: DOANHTHU_MTD_SIEUTHI_DEFAULT_SHEET,
    options: DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS
  }
];

function buildDefinition() {
  return { title: TITLE, exportTitle: TITLE, exportFileCode: 'doanhthu-mtd-sieu-thi', domain: DOMAIN, resultCacheTtlMs: 5 * 60 * 1000, filters: FILTERS };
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
  console.log(`✅ Xong. Vào "Hệ thống" → "Phân quyền", cấp quyền xem báo cáo ${REPORT_ID}: mặc định chưa ai xem được, kể cả admin.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
