// scripts/seedReportCatalogSubGroups.js — Tạo các "nhóm con" (bản 13.2, xem
// rp-db/schema.sql:app.ReportCatalogSubGroups) cho 3 nhóm lớn nhiều báo cáo
// (Kinh doanh/Vận hành/Mua hàng) và gán ĐÚNG từng báo cáo hiện có vào nhóm
// con tương ứng — theo yêu cầu người dùng, dựa trên danh sách báo cáo THẬT
// đang chạy trên production (không đoán từ tên file code). "Báo cáo MKT"
// không cần nhóm con (ít báo cáo) — KHÔNG đụng tới, báo cáo trong đó vẫn
// SubGroupId = NULL (hiện thẳng dưới nhóm lớn như trước đây).
//
// Báo cáo nào chưa rõ nên gộp chung với nhóm nào thì xếp vào 1 nhóm con tên
// "Báo cáo chung" (riêng cho TỪNG nhóm lớn — "Mua hàng > Báo cáo chung"
// khác "Vận hành > Báo cáo chung") — theo đúng yêu cầu người dùng.
//
// AN TOÀN, CHẠY LẠI ĐƯỢC NHIỀU LẦN — chỉ UPDATE SubGroupId trên ReportId đã
// liệt kê dưới đây, KHÔNG xoá/sửa gì khác. ReportId không còn tồn tại (đã bị
// xoá/đổi tên) chỉ bị BỎ QUA (in cảnh báo), không làm hỏng cả lượt chạy.
//
// Cách dùng: node scripts/seedReportCatalogSubGroups.js
require('dotenv').config();
const { sql, getPool } = require('../db');

// menuCode -> [{ label, reportIds }] — thứ tự trong mảng = SortOrder hiện
// trên cây (0, 1, 2...). "Báo cáo chung" luôn để CUỐI mỗi nhóm lớn.
const PLAN = {
  'reports-kinh-doanh': [
    { label: 'Doanh thu cuối ngày', reportIds: ['bc-doanh-thu-hcrc', 'bc-doanh-thu-hcrc-thanh-vien', 'bc-doanh-thu-ldtd', 'bc-doanh-thu-ldtd-thanh-vien'] },
    { label: 'Tổng hợp doanh thu siêu thị', reportIds: ['bc-doanh-thu-tong-hop-hcrc', 'bc-doanh-thu-tong-hop-ldtd'] },
    { label: 'Top 5 MART', reportIds: ['top5-mart-doanhthu-cao', 'top5-mart-doanhthu-thap', 'top5-mart-giaodich-cao', 'top5-mart-giaodich-thap'] },
    { label: 'Top 5 MINIMART', reportIds: ['top5-minimart-doanhthu-cao', 'top5-minimart-doanhthu-thap', 'top5-minimart-giaodich-cao', 'top5-minimart-giaodich-thap'] },
    { label: 'Báo cáo chung', reportIds: ['bc-ban-buon-chi-tiet'] }
  ],
  'reports-van-hanh': [
    { label: 'Tồn kho', reportIds: ['bc-canh-bao-ton', 'bc-core-ton-kho-0-mart', 'bc-core-ton-kho-0-minimart', 'bc-ton-kho-0'] },
    { label: 'Phủ hàng Core', reportIds: ['bc-phu-hang-core-chi-tiet', 'bc-phu-hang-core-recap'] },
    { label: 'Doanh thu MTD', reportIds: ['bc-doanhthu-nganhhang-mtd', 'bc-doanhthu-mtd-all'] },
    { label: 'Báo cáo chung', reportIds: ['bc-ke-hoach-nhap-hang', 'bc-voucher-thu-hoi', 'bc-top-200-sale', 'bc-dio-nganhhang'] }
  ],
  'reports-mua-hang': [
    { label: 'Doanh thu & nhập hàng theo ngành hàng', reportIds: ['bc-doanh-thu-nganhhang', 'bc-doanh-thu-sku-nganhhang', 'bc-doanh-thu-nganhhang-ldtd', 'bc-doanh-thu-sku-nganhhang-ldtd', 'bc-nhap-hang-nganhhang', 'bc-nhap-hang-sku-nganhhang'] },
    { label: 'Giá & khuyến mại', reportIds: ['bc-pmh-trangthai-makho', 'bc-thay-doi-gia-ban-km', 'bc-pmh-gianhap-km', 'bc-pmh-gianhap-thuong', 'bc-pmh-full-barcode', 'bc-gia-mua-theo-ncc', 'bc-thay-doi-gia-tuc-thoi', 'bc-thay-doi-gia-tu-thoi-diem', 'bc-push-sale'] },
    { label: 'Đơn đặt hàng / nhập hàng', reportIds: ['bc-don-dat-hang', 'bc-don-nhap-hang', 'bc-gia-tri-dat-theo-don', 'bc-gia-tri-nhap-theo-don', 'bc-so-sanh-dat-nhan', 'bc-so-sanh-gia-tri-ncc'] },
    { label: 'Báo cáo chung', reportIds: ['bc-check-lech-thue-rvorder', 'bc-ton-kho-chi-tiet'] }
  ]
};

async function upsertSubGroup(pool, menuItemId, label, sortOrder) {
  const existing = await pool.request()
    .input('menuItemId', sql.Int, menuItemId)
    .input('label', sql.NVarChar(150), label)
    .query('SELECT Id FROM app.ReportCatalogSubGroups WHERE MenuItemId = @menuItemId AND Label = @label');
  if (existing.recordset.length) return existing.recordset[0].Id;
  const inserted = await pool.request()
    .input('menuItemId', sql.Int, menuItemId)
    .input('label', sql.NVarChar(150), label)
    .input('sortOrder', sql.Int, sortOrder)
    .query('INSERT INTO app.ReportCatalogSubGroups (MenuItemId, Label, SortOrder) OUTPUT INSERTED.Id VALUES (@menuItemId, @label, @sortOrder)');
  return inserted.recordset[0].Id;
}

(async () => {
  const pool = await getPool('RP');
  let totalAssigned = 0;
  let totalSkipped = 0;

  for (const [menuCode, subGroups] of Object.entries(PLAN)) {
    const menuResult = await pool.request().input('code', sql.VarChar(50), menuCode)
      .query('SELECT Id, Label FROM app.MenuItems WHERE Code = @code');
    if (!menuResult.recordset.length) {
      console.warn(`⚠️  Không tìm thấy MenuItems.Code = '${menuCode}' — bỏ qua nhóm này.`);
      continue;
    }
    const { Id: menuItemId, Label: menuLabel } = menuResult.recordset[0];
    console.log(`\n== ${menuLabel} (${menuCode}) ==`);

    for (let i = 0; i < subGroups.length; i++) {
      const { label, reportIds } = subGroups[i];
      const subGroupId = await upsertSubGroup(pool, menuItemId, label, i);
      console.log(`  Nhóm con "${label}" (id ${subGroupId})`);

      for (const reportId of reportIds) {
        const result = await pool.request()
          .input('reportId', sql.VarChar(80), reportId)
          .input('subGroupId', sql.Int, subGroupId)
          .input('menuItemId', sql.Int, menuItemId)
          .query(`
            UPDATE app.ReportCatalog SET SubGroupId = @subGroupId
            WHERE ReportId = @reportId AND MenuItemId = @menuItemId
          `);
        if (result.rowsAffected[0]) {
          console.log(`    ✅ ${reportId}`);
          totalAssigned++;
        } else {
          console.warn(`    ⚠️  Không tìm thấy báo cáo "${reportId}" đúng trong nhóm "${menuLabel}" (đã bị xoá/đổi tên/đổi nhóm lớn?) — bỏ qua.`);
          totalSkipped++;
        }
      }
    }
  }

  console.log(`\nHoàn tất — đã gán ${totalAssigned} báo cáo, bỏ qua ${totalSkipped} báo cáo không khớp.`);
  process.exit(0);
})().catch(err => {
  console.error('Lỗi:', err.message);
  process.exit(1);
});
