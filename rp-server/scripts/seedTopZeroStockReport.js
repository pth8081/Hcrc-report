// scripts/seedTopZeroStockReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)"
// (bc-ton-kho-0, SourceType='topZeroStock')
// trong app.ReportCatalog — thay cho việc dán tay DefinitionJson qua rp-user
// (Hệ thống → Biểu mẫu). Xem đầy đủ giải thích công thức + hướng dẫn tạo 2
// VIEW/job đồng bộ bắt buộc (banhang_sku/tonkho_sku) + 4 VIEW/job tuỳ chọn
// "Chờ nhập"/"Đã nhập" ở bc-ton-kho-0.md (hướng dẫn triển khai riêng cho
// báo cáo này). Chạy LẠI file này an toàn — khớp theo ReportId để UPDATE
// DefinitionJson thay vì tạo trùng.
//
// LƯU Ý QUAN TRỌNG — chạy script này KHÔNG đủ để báo cáo CÓ SỐ LIỆU: đây
// chỉ là bước tạo "khung" báo cáo trong app.ReportCatalog. Báo cáo chỉ thật
// sự chạy được sau khi:
//   1. DBA tạo 2 VIEW bắt buộc (dbo.vw_BanHangTheoSKU, dbo.vw_TonKhoTheoSKU)
//      trên CSDL DSMART16 — xem bc-ton-kho-0.md Bước 1.
//   2. Admin etl-admin tạo 2 job "Theo bảng" trỏ đúng 2 VIEW đó, domain
//      "banhang_sku"/"tonkho_sku", BẬT "Giữ lịch sử theo ngày" — xem
//      bc-ton-kho-0.md Bước 2.
//   3. (Tuỳ chọn) lặp lại bước 1+2 cho 4 VIEW/job "Chờ nhập"/"Đã nhập" nếu
//      muốn có 4 cột tham khảo đó — xem bc-ton-kho-0.md Bước 2b.
// Không có 2 job bắt buộc chạy trước, báo cáo sẽ luôn trả về rỗng (không
// lỗi, không có dữ liệu để tính) — xem lib/topSellingZeroStockRunner.js.
//
// CHƯA gán quyền xem (Hệ thống → Phân quyền) — đó là quyết định "ai được
// xem" tuỳ tổ chức, cố ý ĐỂ NGUYÊN cho admin tự làm, script này chỉ tạo báo
// cáo.
//
// Cách dùng:
//   node scripts/seedTopZeroStockReport.js [menuCode]
// menuCode (tuỳ chọn) — Code trong app.MenuItems để gán báo cáo vào, mặc
// định "reports-van-hanh" (đã seed sẵn trong rp-db/schema.sql) — báo cáo
// tồn kho thuộc nhóm vận hành, không phải kinh doanh (khác 2 báo cáo
// LDTD/HCRC ở seedLdtdHcrcReports.js).
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'bc-ton-kho-0';
// TITLE (bản 12.79, theo yêu cầu người dùng — đổi tên hiển thị cho đúng
// logic xếp hạng toàn chuỗi đã sửa ở bản 12.78) — "ReportId"/domain/code
// GIỮ NGUYÊN "bc-ton-kho-0"/"topZeroStock" (không đổi để tránh vỡ quyền
// xem/lịch gửi email đã gán theo ReportId), CHỈ đổi TÊN HIỂN THỊ.
const TITLE = 'Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)';

// Khớp CHÍNH XÁC tên domain đã thống nhất ở bc-ton-kho-0.md — admin đặt tên
// domain khác lúc tạo job etl-admin thì phải sửa lại đúng tương ứng ở đây
// (hoặc sửa domain job cho khớp tên dưới đây).
function buildDefinition() {
  return {
    title: TITLE,
    salesDomain: 'banhang_sku',
    stockDomain: 'tonkho_sku',
    // "Chờ nhập"/"Đã nhập (NCC)" — bản 9.95, theo yêu cầu người dùng: TÁI
    // DÙNG domain don_dat_hang đã có sẵn (6 báo cáo "Đơn đặt hàng"/...)
    // THAY cho pendingSupplierDomain/receivedSupplierDomain (2 domain riêng
    // "chonhap_ncc"/"danhap_ncc" CHƯA từng có job thật nào, khiến 2 cột này
    // LUÔN TRỐNG trước bản 9.95 — đúng hiện tượng người dùng báo cáo qua
    // PDF) — xem lib/donDatHangTonKhoHelper.js + bc-ton-kho-0.md mục "Chờ
    // nhập/Đã nhập (NCC) — tái dùng don_dat_hang" cho đầy đủ công thức +
    // bước triển khai (VIEW thêm cột MaHangHienThi + resync job Live).
    useDonDatHangForNcc: true,
    pendingWindowDays: 90,
    // "...(Điều chuyển)" — VẪN TRỐNG, chưa có domain thật (don_dat_hang chỉ
    // có dữ liệu NCC, KHÔNG có "điều chuyển nội bộ") — giữ nguyên tên domain
    // CHỜ DBA xây VIEW/job riêng nếu muốn có 2 cột này, xem bc-ton-kho-0.md
    // Bước 2b.
    pendingTransferDomain: 'chonhap_dieuchuyen',
    receivedTransferDomain: 'danhap_dieuchuyen',
    topN: 50,
    threshold: 0,
    filters: [
      {
        field: 'rankWindow', type: 'select', label: 'Khoảng thời gian xếp hạng', default: '1',
        options: [
          { value: '1', label: 'Ngày hôm trước' },
          { value: '7', label: '7 ngày gần nhất' },
          { value: '30', label: '30 ngày gần nhất' },
          { value: 'daily', label: 'Trong ngày' }
        ]
      },
      {
        field: 'branches', type: 'multiSelect', label: 'Chi nhánh',
        optionsSource: { domain: 'banhang_sku', valueField: 'MaChiNhanh', labelField: 'TenChiNhanh' }
      },
      // topLimit (bản 9.43, theo yêu cầu người dùng) — người xem TỰ CHỌN
      // Top 50/Top 100 ngay trên báo cáo, không cần sửa DefinitionJson.
      // Xếp hạng theo TỔNG số lượng bán CẢ CHUỖI của CÙNG 1 Mã hàng (bản
      // 12.78, THAY "mỗi chi nhánh tự xếp hạng riêng" — xem
      // lib/topSellingZeroStockRunner.js:topSkuCodes) — Top N Mã hàng bán
      // chạy nhất CẢ CHUỖI, rồi hiện MỌI chi nhánh của các mã đó đang có
      // tồn <= ngưỡng (có thể ra NHIỀU DÒNG hơn N nếu 1 mã hết hàng ở nhiều
      // chi nhánh cùng lúc — N giới hạn số MÃ HÀNG, không giới hạn số dòng).
      // 'all' (bản 9.47, theo yêu cầu người dùng — áp dụng cho CẢ xem trên
      // web LẪN lịch gửi email) — không giới hạn, trả hết (xem chú thích
      // TOP_LIMITS ở lib/topSellingZeroStockRunner.js: bỏ trống/không chọn
      // KHÔNG đồng nghĩa "Tất cả" — vẫn rơi về Top 50 mặc định như cũ, PHẢI
      // chọn rõ "Tất cả" mới bỏ giới hạn).
      {
        field: 'topLimit', type: 'select', label: 'Số lượng Mã hàng hiển thị (toàn chuỗi)', default: '50',
        options: [
          { value: '50', label: 'Top 50' },
          { value: '100', label: 'Top 100' },
          { value: 'all', label: 'Tất cả' }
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
      .input('domain', sql.VarChar(50), 'banhang_sku')
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE app.ReportCatalog SET
          Title = @title, Domain = @domain, MenuItemId = @menuItemId, DataSourceId = NULL,
          SourceType = 'topZeroStock', ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
          DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${TITLE}" (${REPORT_ID}).`);
    return;
  }
  await pool.request()
    .input('reportId', sql.VarChar(80), REPORT_ID)
    .input('title', sql.NVarChar(200), TITLE)
    .input('domain', sql.VarChar(50), 'banhang_sku')
    .input('menuItemId', sql.Int, menuItemId)
    .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
    .query(`
      INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson)
      VALUES (@reportId, @title, @domain, @menuItemId, 'topZeroStock', @definitionJson)
    `);
  console.log(`✅ Đã tạo báo cáo "${TITLE}" (${REPORT_ID}).`);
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
  console.log('✅ Xong — báo cáo đã sẵn sàng trong danh mục. NHỚ:');
  console.log('   1. Vào Hệ thống → Phân quyền, gán quyền xem "bc-ton-kho-0" cho đúng vai trò');
  console.log('      (script này KHÔNG tự gán quyền).');
  console.log('   2. Báo cáo CHƯA CÓ SỐ LIỆU cho tới khi tạo xong 2 VIEW (vw_BanHangTheoSKU,');
  console.log('      vw_TonKhoTheoSKU) trên DSMART16 + 2 job "Theo bảng" domain banhang_sku/');
  console.log('      tonkho_sku (BẬT "Giữ lịch sử theo ngày") ở etl-admin — xem');
  console.log('      bc-ton-kho-0.md, Bước 1+2.');
  console.log('   3. (Bản 9.95) 2 cột "Chờ nhập/Đã nhập (NCC)" dùng CHUNG domain don_dat_hang —');
  console.log('      DBA cần chạy lại VIEW vw_DonDatHangChiNhanh (thêm cột MaHangHienThi) rồi');
  console.log('      chạy etl/scripts/resyncDonDatHangLiveForSkuCode.js --confirm, xem');
  console.log('      bc-ton-kho-0.md mục "Chờ nhập/Đã nhập (NCC)".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
