// scripts/seedTichDiemReport.js — Tạo hoặc cập nhật "Chương trình tặng voucher - tích điểm khách hàng" (bc-tich-diem, SourceType 'tichDiem', bản 15.0), menu "Báo cáo MKT".
// Cách dùng: node scripts/seedTichDiemReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { TICH_DIEM_SHEET_OPTIONS, TICH_DIEM_DEFAULT_SHEET, TRANG_THAI_OPTIONS } = require('../lib/tichDiemRunner');
const { TINH_TRANG_OPTIONS } = require('../lib/tichDiemPhatVoucher');

const REPORT_ID = 'bc-tich-diem';
const TITLE = 'Chương trình tặng voucher - tích điểm khách hàng';
const DOMAIN = 'tich_diem'; // không có trong dwh.ReportFacts, báo cáo đọc dwh.LoyaltyLedger
const FILTERS = [
  { field: 'programId', type: 'select', label: 'Chương trình', optionsSource: { loyaltyPrograms: true } },
  { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày (bỏ trống = cả chương trình)' },
  { field: 'maDiem', type: 'multiSelect', label: 'Siêu thị', optionsSource: { storeCatalog: true } },
  { field: 'maThe', type: 'text', label: 'Mã thẻ' },
  { field: 'trangThai', type: 'select', label: 'Trạng thái', options: TRANG_THAI_OPTIONS },
  { field: 'tinhTrangPhat', type: 'select', label: 'Tình trạng phát voucher', options: TINH_TRANG_OPTIONS },
  { field: 'sheet', type: 'select', label: 'Chọn sheet', default: TICH_DIEM_DEFAULT_SHEET, options: TICH_DIEM_SHEET_OPTIONS }
];

(async () => {
  const menuCode = process.argv[2] || 'reports-adhoc'; // "Báo cáo MKT"
  const pool = await getPool('RP');
  const menu = await pool.request().input('code', sql.VarChar(50), menuCode).query('SELECT Id FROM app.MenuItems WHERE Code = @code');
  if (!menu.recordset.length) throw new Error(`Không tìm thấy menu "${menuCode}"`);
  const bind = (req) => req
    .input('reportId', sql.VarChar(80), REPORT_ID).input('title', sql.NVarChar(200), TITLE).input('domain', sql.VarChar(50), DOMAIN)
    .input('menuItemId', sql.Int, menu.recordset[0].Id).input('json', sql.NVarChar(sql.MAX), JSON.stringify({ title: TITLE, domain: DOMAIN, filters: FILTERS }));
  const updated = await bind(pool.request()).query(`
    UPDATE app.ReportCatalog SET Title = @title, Domain = @domain, MenuItemId = @menuItemId, SourceType = 'tichDiem', DataSourceId = NULL, ApiConnectionId = NULL, ApiTarget = NULL,
      ExternalConnectionId = NULL, DefinitionJson = @json, IsActive = 1 WHERE ReportId = @reportId`);
  if (!updated.rowsAffected[0]) {
    await bind(pool.request()).query("INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson) VALUES (@reportId, @title, @domain, @menuItemId, 'tichDiem', @json)");
  }
  console.log(`✅ ${updated.rowsAffected[0] ? 'Đã cập nhật' : 'Đã tạo'} "${TITLE}" (${REPORT_ID}).`);
  console.log('   Vào Hệ thống → Phân quyền gán quyền xem: báo cáo mới mặc định chưa ai xem được.');
  process.exit(0);
})().catch((err) => { console.error('⛔ Lỗi:', err.message); process.exit(1); });
