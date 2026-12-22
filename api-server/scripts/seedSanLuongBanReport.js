// scripts/seedSanLuongBanReport.js — Tạo/CẬP NHẬT idempotent báo cáo
// "san-luong-ban-sku" (api.ReportCatalog) — bản 14.24, theo yêu cầu người
// dùng 18/12/2026: đối tác "HCRC Workspace" cần API lấy "mã sản phẩm, số
// lượng bán" — `GET /api/v1/reports/san-luong-ban-sku/run` — xem
// "deploy/api/api-san-luong-ban-sku-cho-doi-tac.md".
//
// Đọc domain `doanhthu_sku_nganhhang` ĐÃ CÓ SẴN (job "Doanh thu theo Mã
// hàng-Ngành hàng - Live/Lịch sử (DSMART16)", xem
// etl/scripts/seedDoanhThuSkuNganhHangSync.js) — KHÔNG tạo domain/VIEW/job
// đồng bộ mới. Số lượng bán theo NGÀY, theo TỪNG SIÊU THỊ (xác nhận người
// dùng) — khác hẳn "ton-kho" (snapshot 1 thời điểm): BẮT BUỘC bộ lọc dải
// ngày (`eventDate`, type `dateRange`) để đối tác tự chọn khoảng cần lấy.
//
// LOẠI TRỪ Kho (bản 14.24, qua `definition.excludeKhoStores` MỚI ở
// lib/reportEngine.js/routes/v1/reports.js) — theo CLAUDE.md "Mọi báo cáo
// TRỪ Báo cáo tổng hợp doanh thu siêu thị (HCRC/LĐTĐ) PHẢI LOẠI TRỪ Kho —
// chỉ tính Mart/Minimart".
//
// "Số lượng bán" = `SoLuongBan` (TỔNG số lượng, gồm CẢ bán lẻ lẫn bán
// buôn, đã trừ số lượng trả hàng — xem "bc-doanh-thu-sku-nganhhang.md")
// — KHÁC `SoLuongBanLe` (chỉ bán lẻ, dùng cho báo cáo nội bộ khác) — chọn
// `SoLuongBan` vì đối tác yêu cầu chung chung "số lượng bán", không nói rõ
// loại trừ bán buôn.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Domain `doanhthu_sku_nganhhang` đã có dữ liệu (job đồng bộ đã chạy
//      ít nhất 1 lần — domain này DÙNG CHUNG cho nhiều báo cáo nội bộ
//      khác, gần như chắc chắn đã có sẵn).
//   2. `.env` của api-server đã điền đủ `ETL_DIEM_STK_*` (dùng lại "Ánh
//      xạ Điểm - STK_ID" đã có cho API "ton-kho"/"gia-ban") — thiếu thì
//      API này LUÔN báo lỗi 503 "chưa đọc được danh sách siêu thị" (từ bản
//      14.63, trước đó trả rỗng nên đối tác tưởng không có số).
//
// Cách dùng:
//   node scripts/seedSanLuongBanReport.js
require('dotenv').config();
const { sql, getPool } = require('../db');

const REPORT_ID = 'san-luong-ban-sku';
const DOMAIN = 'doanhthu_sku_nganhhang';

const DEFINITION = {
  title: 'Số lượng bán theo mã hàng',
  domain: DOMAIN,
  filters: [
    { field: 'eventDate', type: 'dateRange' }
  ],
  columns: [
    { key: 'maHang', label: 'Mã sản phẩm', formula: 'MaHangHienThi' },
    { key: 'tenHang', label: 'Tên sản phẩm', formula: 'TenHang' },
    { key: 'maNganhHang', label: 'Mã ngành hàng', formula: 'MaNganhHang' },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', formula: 'TenNganhHang' },
    // maKho/maDiem/tenSieuThi — mirror ĐÚNG mẫu seedTonKhoReport.js:
    // formula CHỈ LÀ GIÁ TRỊ TẠM (placeholder, bắt buộc phải có vì
    // projectColumns() yêu cầu mọi cột object có formula) — GIÁ TRỊ THẬT
    // được GHI ĐÈ sau, qua definition.translateStkToStore bên dưới
    // (routes/v1/reports.js).
    { key: 'maKho', label: 'Mã kho (thô)', formula: 'STK_ID' },
    { key: 'maDiem', label: 'Mã Điểm (siêu thị)', formula: 'STK_ID' },
    { key: 'tenSieuThi', label: 'Tên siêu thị', formula: 'STK_ID' },
    { key: 'ngay', label: 'Ngày', formula: 'eventDate' },
    { key: 'soLuongBan', label: 'Số lượng bán', formula: 'measures.SoLuongBan' }
  ],
  // translateStkToStore — xem routes/v1/reports.js: dịch `maKho` (STK_ID
  // thô) sang Mã Điểm/Tên siêu thị CHUẨN qua "Ánh xạ Điểm - STK_ID", GHI
  // ĐÈ 2 cột placeholder ở trên (mirror ĐÚNG seedTonKhoReport.js).
  translateStkToStore: { stkField: 'maKho', maDiemField: 'maDiem', tenField: 'tenSieuThi', rawStkField: 'STK_ID' },
  // excludeKhoStores (MỚI, bản 14.24) — xem lib/diemStkMapping.js:
  // buildNonKhoStkIdList() + routes/v1/reports.js — LOẠI TRỪ Kho VÔ ĐIỀU
  // KIỆN, độc lập với api.ConsumerStoreAccess (nếu có cấu hình riêng cho
  // đối tác này).
  excludeKhoStores: { rawStkField: 'STK_ID' },
  // dailyByStore (bản 14.63) — đọc theo từng ngày, khử dòng trùng giữa job Live và Lịch sử,
  // bắt buộc khoảng ngày (tối đa 31 ngày/lần) — xem lib/dailyStoreReport.js. PHẢI khai kèm
  // excludeKhoStores (danh sách mã kho được phép lấy từ đó).
  dailyByStore: true
};

async function main() {
  const pool = await getPool('ADMIN');
  const definitionJson = JSON.stringify(DEFINITION);

  const existing = await pool.request().input('reportId', sql.VarChar(80), REPORT_ID)
    .query('SELECT ReportId FROM api.ReportCatalog WHERE ReportId = @reportId');

  if (existing.recordset.length) {
    await pool.request()
      .input('reportId', sql.VarChar(80), REPORT_ID)
      .input('title', sql.NVarChar(200), DEFINITION.title)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE api.ReportCatalog SET
          Title = @title, Domain = @domain, DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${DEFINITION.title}" (${REPORT_ID}).`);
  } else {
    await pool.request()
      .input('reportId', sql.VarChar(80), REPORT_ID)
      .input('title', sql.NVarChar(200), DEFINITION.title)
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        INSERT INTO api.ReportCatalog (ReportId, Title, Domain, DefinitionJson)
        VALUES (@reportId, @title, @domain, @definitionJson)
      `);
    console.log(`✅ Đã tạo báo cáo "${DEFINITION.title}" (${REPORT_ID}).`);
  }

  console.log('');
  console.log('✅ Xong. NHỚ:');
  console.log('   1. Vào api-admin → "Đối tác" → "HCRC Workspace" → nút "Báo cáo được');
  console.log(`      gọi" → tick "${DEFINITION.title}" (${REPORT_ID}) — mặc định KHÔNG`);
  console.log('      đối tác nào gọi được, kể cả có scope "reports" hợp lệ.');
  console.log('   2. Kiểm tra: GET /api/v1/reports/san-luong-ban-sku/run?from=2026-12-01&to=2026-12-18&pageSize=5');
  console.log('      kèm header X-API-Key đúng của "HCRC Workspace".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
