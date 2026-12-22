// scripts/seedAsmReport.js — Tạo/CẬP NHẬT idempotent báo cáo MỚI "Báo cáo
// ASM" (bc-asm, SourceType='asm', 18/12/2026, theo yêu cầu người dùng —
// menu mặc định "reports-mua-hang" giống Push Sale/Cảnh báo hàng tồn) —
// xem "bc-asm.md".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY: đã khai ít nhất 1 dòng Tồn min ASM qua
// etl-admin → "Tồn min ASM" (báo cáo hiện ra RỖNG nếu chưa khai gì, KHÔNG
// phải lỗi).
//
// Cách dùng:
//   node scripts/seedAsmReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { ASM_SHEET_OPTIONS, ASM_DEFAULT_SHEET } = require('../lib/asmRunner');

const SOURCE_TYPE = 'asm';
const REPORT_ID = 'bc-asm';
const TITLE = 'Báo cáo ASM';
// domain KHÔNG dùng trực tiếp (giống 'stockAlert'/'truyXuatHangHoa') —
// dữ liệu thật đọc qua definition.stockDomain/catalogDomain bên dưới.
const DOMAIN = 'asm';

const FILTERS = [
  {
    field: 'maDiem', type: 'multiSelect', label: 'Siêu thị',
    optionsSource: { storeCatalog: true }
  },
  {
    field: 'sheet', type: 'select', label: 'Chọn sheet', default: ASM_DEFAULT_SHEET,
    options: ASM_SHEET_OPTIONS.map(s => ({ value: s.value, label: s.label }))
  },
  // dsNganhHangRange (bản mới, 19/12/2026, CHỈ dùng cho sheet "Recap 2") —
  // TUỲ CHỌN, để trống = CẢ NĂM hiện tại (xem
  // lib/asmRunner.js:resolveDsNganhHangRange()) — cho phép xem lại doanh
  // số của NĂM QUÁ KHỨ hoặc 1 khoảng ngày khác khi cần. Áp dụng CHUNG cho
  // CẢ 2 cột "Doanh số All hệ thống"/"Doanh số Siêu thị Quy hoạch" (bản
  // 21/12/2026, tách từ 1 cột "DS toàn ngành" cũ — xem describeRecap2Columns()).
  {
    field: 'dsNganhHangRange', type: 'dateRange',
    label: 'Khoảng ngày tính doanh số (All hệ thống/Siêu thị Quy hoạch) ở Recap 2 (để trống = cả năm hiện tại)'
  }
];

function buildDefinition() {
  return {
    title: TITLE, domain: DOMAIN, filters: FILTERS,
    stockDomain: 'tonkho_chitiet_sku', catalogDomain: 'pmh_full_barcode',
    // exportTitle (bắt buộc CLAUDE.md — mọi báo cáo phải có tiêu đề + ngày
    // trong sheet) — thời gian thật của từng sheet do lib/asmRunner.js trả
    // qua periodLabel; token này chỉ còn dùng cho ngày trong tên file.
    exportTitle: `${TITLE} ({ngayBaoCao})`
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
  const menuResult = await pool.request().input('code', sql.VarChar(80), menuCode)
    .query('SELECT Id FROM app.MenuItems WHERE Code = @code');
  if (!menuResult.recordset.length) {
    throw new Error(`Không tìm thấy menu "${menuCode}" trong app.MenuItems — kiểm tra lại tên menu.`);
  }
  await upsertReport(pool, menuResult.recordset[0].Id);
  console.log('Xong. Nhớ gán quyền xem báo cáo ở Hệ thống → Phân quyền (script này KHÔNG tự gán quyền).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
