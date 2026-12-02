// scripts/seedThayDoiGiaBanKmReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// MỚI "BC thay đổi GBKM" (bc-thay-doi-gia-ban-km, SourceType='directDb',
// bản 11.67, theo yêu cầu người dùng — dựa trên sheet "BC thay đổi GBKM"
// của file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem "bc-thay-doi-gia-ban-km.md".
// Mirror ĐÚNG mẫu `bc-thay-doi-gia-tu-thoi-diem`
// (rp-server/scripts/seedThayDoiGiaReports.js) — CÙNG cột/bộ lọc, chỉ
// khác domain (đã lọc sẵn "KM" ngay từ VIEW nguồn).
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW BC thay
//      đổi GBKM (DSMART16 trung tâm).sql".
//   2. Chạy `node etl/scripts/seedThayDoiGiaBanKmSync.js` (tạo job đồng
//      bộ).
// Không làm đủ 2 bước trên, báo cáo luôn trả về rỗng (không lỗi).
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — admin tự làm sau.
//
// Cách dùng:
//   node scripts/seedThayDoiGiaBanKmReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-thay-doi-gia-ban-km';
// Title ĐÚNG tên sheet trong file mẫu "Mẫu Báo Cáo PMH.xlsx" — theo yêu
// cầu người dùng, KHÔNG đổi/diễn giải lại.
const TITLE = 'BC thay đổi GBKM';
const DOMAIN = 'thaydoigia_bankhuyenmai';

function buildDefinition() {
  return {
    title: TITLE,
    exportTitle: `${TITLE} ({ngayBaoCao})`,
    domain: DOMAIN,
    filters: [
      // 'eventDate' = EventDate = MODI_DATE = "ngày cải giá" (ngày đợt
      // giá được NHẬP/SỬA vào DSMART) — xem chú thích đầy đủ (lịch sử
      // bản 11.91/11.92) ở "Thiết lập VIEW BC thay đổi GBKM (DSMART16
      // trung tâm).sql"/seedThayDoiGiaReports.js.
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày cải giá', quickPresets: true },
      { field: 'MaNganhHang', type: 'multiSelect', label: 'Ngành hàng', optionsSource: { domain: DOMAIN, valueField: 'MaNganhHang', labelField: 'TenNganhHang' } },
      { field: 'MaHangHienThi', type: 'multiSelect', label: 'Mã hàng', optionsSource: { domain: DOMAIN, valueField: 'MaHangHienThi', labelField: 'TenHang' } },
      { field: 'MaVungGia', type: 'multiSelect', label: 'Vùng giá', optionsSource: { domain: DOMAIN, valueField: 'MaVungGia' } },
      // ngayApDungRange (MỚI, bản 11.92, theo yêu cầu người dùng — "BC
      // thay đổi GBKM" cần lọc được CẢ ngày cải giá LẪN ngày áp dụng,
      // khác "Thay đổi giá từ thời điểm" chỉ cần ngày cải giá) — bộ lọc
      // khoảng ngày ĐỘC LẬP với 'eventDate' ở trên, dùng
      // `filterDef.column` trỏ sang cột `NgayApDung` (ĐÃ CÓ SẴN trong
      // VIEW, không đổi gì thêm — xem reportEngine.js:buildFilterConditions(),
      // type 'dateRange' đã hỗ trợ sẵn `column` override). Chọn cái nào
      // dùng cái đó, KHÔNG bắt buộc điền cả 2 cùng lúc.
      { field: 'ngayApDungRange', type: 'dateRange', label: 'Khoảng ngày áp dụng', column: 'NgayApDung' },
      // Mirror ĐÚNG bộ lọc "Chỉ hiện giá áp dụng trong tương lai" của
      // "Thay đổi giá từ thời điểm" — CÙNG khái niệm NgayApDung ở tương lai.
      {
        field: 'chiApDungTuongLai', type: 'onlyFutureDate', column: 'NgayApDung',
        label: 'Chỉ hiện giá áp dụng trong tương lai',
        hint: 'Tick để ẩn các đợt có Ngày áp dụng TRƯỚC hôm nay (đã áp dụng) — chỉ còn Ngày áp dụng từ hôm nay trở đi (gồm cả hôm nay).'
      }
    ],
    columns: [
      { key: 'stt', label: 'TT' },
      { key: 'capNhatLuc', label: 'Lên lịch lúc', formula: 'CapNhatLuc' },
      { key: 'ngayApDung', label: 'Ngày áp dụng', formula: 'NgayApDung' },
      { key: 'maVungGia', label: 'Vùng giá', formula: 'MaVungGia' },
      { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
      { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
      { key: 'tenNganhHang', label: 'Ngành hàng', formula: 'TenNganhHang' },
      { key: 'giaCu', label: 'Giá cũ', formula: 'measures.GiaCu' },
      { key: 'giaMoi', label: 'Giá mới', formula: 'measures.GiaMoi' },
      { key: 'maDotThayDoi', label: 'Mã đợt', formula: 'MaDotThayDoi' },
      { key: 'moTaDot', label: 'Mô tả đợt', formula: 'MoTaDot' }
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
          SourceType = 'directDb', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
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
        VALUES (@reportId, @title, @domain, @menuItemId, 'directDb', @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
  }
}

async function main() {
  // reports-mua-hang mặc định (Phòng Mua Hàng, mirror các sheet PMH khác) —
  // đổi menuCode dòng lệnh nếu muốn đặt cạnh "Thay đổi giá từ thời điểm"
  // ở menu "reports-kinh-doanh" thay vì "reports-mua-hang".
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
  console.log('✅ Xong. NHỚ: Vào Hệ thống → Phân quyền, gán quyền xem cho báo cáo');
  console.log('   bc-thay-doi-gia-ban-km — mặc định KHÔNG ai xem được, kể cả admin.');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedThayDoiGiaBanKmSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
