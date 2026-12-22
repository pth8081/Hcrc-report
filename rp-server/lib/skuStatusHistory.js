// Đọc dwh.SkuStatusHistory (ETL ghi mỗi khi 1 mã hàng đổi trạng thái trên DSMART,
// xem etl/lib/skuStatusHistory.js) để biết mã nào bị khoá/mở lại trong 1 khoảng ngày.
const { sql } = require('../db');

const TRANG_THAI_HOAT_DONG = '01';

// Trả { startedOn, deltaByMaHang }:
//   startedOn      — ngày (giờ VN) bắt đầu có lịch sử, null = chưa có dữ liệu.
//   deltaByMaHang  — Map<maHang, -1 | 1>: -1 = đang Hoạt động thành khoá, 1 = khoá
//                    thành Hoạt động, so trạng thái ĐẦU với CUỐI khoảng ngày (khoá
//                    rồi mở lại trong cùng khoảng = không đổi). Mã không đổi: vắng mặt.
async function loadSkuStatusDelta(pool, from, to) {
  let recordsets;
  try {
    const result = await pool.request().input('to', sql.Date, to).query(`
      SELECT CONVERT(VARCHAR(10), DATEADD(HOUR, 7, MIN(ChangedAt)), 23) AS StartedOn FROM dwh.SkuStatusHistory;
      SELECT h.MaHang, h.TrangThai, CONVERT(VARCHAR(10), DATEADD(HOUR, 7, h.ChangedAt), 23) AS Ngay
      FROM dwh.SkuStatusHistory h
      WHERE h.MaHang IN (SELECT MaHang FROM dwh.SkuStatusHistory GROUP BY MaHang HAVING COUNT(*) > 1)
        AND CAST(DATEADD(HOUR, 7, h.ChangedAt) AS DATE) <= @to
      ORDER BY h.MaHang, h.Id;
    `);
    recordsets = result.recordsets;
  } catch (err) {
    console.warn(`⚠️  [skuStatusHistory] Không đọc được dwh.SkuStatusHistory (đã chạy dwh/schema.sql bản 14.59 chưa?): ${err.message}`);
    return { startedOn: null, deltaByMaHang: new Map() };
  }

  const startedOn = recordsets[0][0]?.StartedOn || null;
  const byMaHang = new Map();
  for (const r of recordsets[1]) {
    const maHang = r.MaHang.trim();
    if (!byMaHang.has(maHang)) byMaHang.set(maHang, []);
    byMaHang.get(maHang).push(r);
  }
  const deltaByMaHang = new Map();
  for (const [maHang, changes] of byMaHang) {
    // Mốc đầu kỳ = trạng thái cuối cùng TRƯỚC ngày bắt đầu; chưa có thì lấy lần ghi đầu tiên.
    const start = changes.filter(c => c.Ngay < from).pop() || changes[0];
    const end = changes[changes.length - 1];
    const wasActive = start.TrangThai.trim() === TRANG_THAI_HOAT_DONG;
    const isActive = end.TrangThai.trim() === TRANG_THAI_HOAT_DONG;
    if (wasActive !== isActive) deltaByMaHang.set(maHang, isActive ? 1 : -1);
  }
  return { startedOn, deltaByMaHang };
}

module.exports = { loadSkuStatusDelta };
