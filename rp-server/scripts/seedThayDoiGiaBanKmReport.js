// scripts/seedThayDoiGiaBanKmReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// "BC thay đổi GBKM" (bc-thay-doi-gia-ban-km, SourceType='directDb',
// bản 11.67, theo yêu cầu người dùng — dựa trên sheet "BC thay đổi GBKM"
// của file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem "bc-thay-doi-gia-ban-km.md".
//
// ⚠️ THIẾT KẾ LẠI (bản mới, 12/12/2026) — CÙNG gốc sửa lỗi với Push Sale
// (domain cũ `thaydoigia_bankhuyenmai` lọc `RTPRPRG.DESCRIPT LIKE '%KM%'`
// đã KHÔNG còn khớp dữ liệu thật từ 2024-03-29, xem chú thích đầy đủ ở
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Chương trình khuyến
// mại (DSMART16).sql"). Domain MỚI `chuong_trinh_khuyen_mai` (nguồn
// `dbo.RDISCINF` — bảng chương trình khuyến mãi THẬT) thay thế hoàn toàn
// — KHÔNG còn mirror "Thay đổi giá từ thời điểm" nữa (2 nguồn/2 nghiệp vụ
// khác hẳn nhau: đợt cải giá đơn lẻ vs. chương trình khuyến mãi có
// khoảng ngày hiệu lực). KHÔNG CÒN cột "Giá cũ"/"Giá mới"/"Mô tả đợt"
// (DBA xác nhận BỎ QUA `CHG_TYPE`/`CHG_VALUE` — không có bảng mã chính
// thức để tra ý nghĩa, RDISCINF cũng không có cột mô tả tự do nào) — xem
// "bc-thay-doi-gia-ban-km.md" mục 1 để hiểu đầy đủ.
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU:
//   1. DBA chạy "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Chương
//      trình khuyến mại (DSMART16).sql".
//   2. Chạy `node etl/scripts/seedChuongTrinhKhuyenMaiSync.js` (tạo job
//      đồng bộ).
// Không làm đủ 2 bước trên, báo cáo luôn trả về rỗng (không lỗi).
//
// Cách dùng:
//   node scripts/seedThayDoiGiaBanKmReport.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-thay-doi-gia-ban-km';
// Title ĐÚNG tên sheet trong file mẫu "Mẫu Báo Cáo PMH.xlsx" — theo yêu
// cầu người dùng, KHÔNG đổi/diễn giải lại.
const TITLE = 'BC thay đổi GBKM';
const DOMAIN = 'chuong_trinh_khuyen_mai';

function buildDefinition() {
  return {
    title: TITLE,
    exportTitle: `${TITLE} ({ngayBaoCao})`,
    domain: DOMAIN,
    filters: [
      // 'eventDate' = EventDate = FR_DATE = "Ngày bắt đầu" (mirror đúng
      // kỹ thuật DateColumn/UpdatedAtColumn đã dùng ở VIEW nguồn).
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày bắt đầu CT', quickPresets: true },
      // ngayKetThucRange (MỚI, thay 'ngayApDungRange'/'chiApDungTuongLai'
      // cũ — domain mới có khoảng NGÀY HIỆU LỰC THẬT, không phải 1 "ngày
      // áp dụng" đơn lẻ) — dùng `column` override lọc riêng NgayKetThuc,
      // ĐỘC LẬP với 'eventDate' (NgayBatDau) ở trên.
      { field: 'ngayKetThucRange', type: 'dateRange', label: 'Khoảng ngày kết thúc CT', column: 'NgayKetThuc' },
      { field: 'MaNganhHang', type: 'multiSelect', label: 'Ngành hàng', optionsSource: { domain: DOMAIN, valueField: 'MaNganhHang', labelField: 'TenNganhHang' } },
      { field: 'MaHangHienThi', type: 'multiSelect', label: 'Mã hàng', optionsSource: { domain: DOMAIN, valueField: 'MaHangHienThi', labelField: 'TenHang' } },
      { field: 'MaVungGia', type: 'multiSelect', label: 'Vùng giá', optionsSource: { domain: DOMAIN, valueField: 'MaVungGia' } },
      // TrangThai (MỚI) — mặc định KHÔNG lọc gì (hiện CẢ chương trình đang
      // áp dụng lẫn đã huỷ) — người xem tự chọn nếu chỉ muốn xem 1 loại.
      {
        field: 'TrangThai', type: 'multiSelect', label: 'Trạng thái',
        hieuLuc: { tuNgay: 'NgayBatDau', denNgay: 'NgayKetThuc' },
        options: [
          { value: '1', label: 'Đang áp dụng' },
          { value: 'chuaBatDau', label: 'Chưa bắt đầu' },
          { value: 'hetHan', label: 'Đã hết hạn' },
          { value: '0', label: 'Đã huỷ' }
        ]
      }
    ],
    columns: [
      { key: 'stt', label: 'TT' },
      { key: 'maHang', label: 'Mã hàng', formula: 'MaHangHienThi' },
      { key: 'tenHang', label: 'Tên hàng', formula: 'TenHang' },
      { key: 'tenNganhHang', label: 'Ngành hàng', formula: 'TenNganhHang' },
      { key: 'maVungGia', label: 'Vùng giá', formula: 'MaVungGia' },
      // maDiemApDung — trống (NULL) = áp dụng CẢ vùng giá (xem VIEW nguồn).
      { key: 'maDiemApDung', label: 'Điểm áp dụng (trống = cả vùng giá)', formula: 'MaDiemApDung' },
      { key: 'ngayBatDau', label: 'Ngày bắt đầu', formula: 'NgayBatDau' },
      { key: 'ngayKetThuc', label: 'Ngày kết thúc', formula: 'NgayKetThuc' },
      { key: 'maChuongTrinh', label: 'Mã chương trình', formula: 'MaChuongTrinh' },
      { key: 'trangThai', label: 'Trạng thái', formula: "IF(TrangThai == '1', IF(NgayKetThuc < homNay, 'Đã hết hạn', IF(NgayBatDau > homNay, 'Chưa bắt đầu', 'Đang áp dụng')), IF(TrangThai == '0', 'Đã huỷ', 'Không rõ'))" },
      // giaBanThuong (MỚI, theo xác nhận người dùng — "RTPRICE bảng này
      // lấy giá bán thường") — giá bán THƯỜNG tham khảo tại thời điểm
      // Ngày bắt đầu, KHÔNG phải giá khuyến mãi (xem VIEW nguồn) — trống
      // (NULL) nếu SKU/vùng giá chưa từng có lịch sử đổi giá trong
      // RTPRPRG, KHÔNG phải lỗi.
      { key: 'giaBanThuong', label: 'Giá bán thường (tham khảo)', formula: 'measures.GiaBanThuong' }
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
  console.log('✅ Xong — báo cáo "BC thay đổi GBKM" đã chuyển sang domain mới');
  console.log('   chuong_trinh_khuyen_mai.');
  console.log('   KIỂM TRA LẠI quyền xem (Hệ thống → Phân quyền) — nếu chưa ai xem');
  console.log('   được báo cáo này, gán quyền cho đúng vai trò cần dùng (không giả');
  console.log('   định đã gán sẵn từ bản 11.67, kiểm tra thực tế trước).');
  console.log('   Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong VIEW trên DSMART16 +');
  console.log('   chạy node etl/scripts/seedChuongTrinhKhuyenMaiSync.js.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
