// scripts/resyncTruyXuatHangHoaWatermark.js — DỰ PHÒNG CHẠY TAY (bản
// 14.22, TỪ BẢN NÀY route `routes/admin/truyXuatHangHoaTargets.js` ĐÃ TỰ
// ĐỘNG làm việc này sau MỖI lần admin upload thêm mã hàng MỚI vào
// `etl.TruyXuatHangHoaTargets` — xem `triggerAutoBackfill()` ở file đó —
// KHÔNG còn cần chạy tay script này cho quy trình bình thường nữa). Giữ
// lại script này cho 2 trường hợp: (1) lần tự động bị lỗi (xem log
// server), (2) muốn backfill lại mà không qua upload file (vd admin tự
// SQL thêm thẳng vào bảng).
//
// connector `etl/sources/truyXuatHangHoa.js` chỉ quét lại ~7 ngày gần
// nhất mỗi lượt (RESCAN_LOOKBACK_DAYS), KHÔNG tự quay lại quét TOÀN BỘ
// lịch sử cho mã hàng MỚI thêm — reset watermark về EPOCH để lượt chạy
// kế tiếp tự quét lại từ đầu cho CẢ watchlist (không tách riêng được
// theo từng mã hàng — chấp nhận được vì watchlist nhỏ).
//
// GIỐNG resyncDonHangSkuCaoGiaTriWatermark.js — reset CẢ 2 job (Live +
// Lịch sử), tìm động qua TargetDomain.
//
// ⚠️ Job "Lịch sử (DSMART16_EOM)" quét qua TOÀN BỘ ~93 bảng STRANS_YYYYMM
// (UNION ALL, xem VIEW nguồn) — reset watermark về EPOCH khiến job NÀY tự
// quét lại TOÀN BỘ lịch sử từ đầu ở lượt chạy kế tiếp (3h sáng, hoặc bấm
// "Chạy thử" ngay) — có thể mất vài chục phút tới vài giờ tuỳ khối lượng
// STRANS lịch sử của ĐÚNG các mã hàng trong watchlist (nhẹ hơn NHIỀU so
// với các domain "Lịch sử" khác vì chỉ lọc đúng vài/vài chục mã hàng,
// không phải toàn danh mục) — nên chạy ngoài giờ cao điểm nếu có thể.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ XEM TRƯỚC, KHÔNG đổi gì
// (dry-run). Truyền đúng --confirm mới thực sự reset watermark:
//   node scripts/resyncTruyXuatHangHoaWatermark.js           (xem trước)
//   node scripts/resyncTruyXuatHangHoaWatermark.js --confirm (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'truy_xuat_hang_hoa';
const EPOCH = new Date('1970-01-01T00:00:00.000Z');

async function main() {
  const confirmed = process.argv.includes('--confirm');

  const adminPool = await getPool('ADMIN');

  const jobsResult = await adminPool.request()
    .input('domain', sql.VarChar(50), DOMAIN)
    .query('SELECT Id, Name FROM etl.SyncJobs WHERE TargetDomain = @domain');
  const jobs = jobsResult.recordset;

  console.log(`Domain "${DOMAIN}": ${jobs.length} job đồng bộ liên quan (${jobs.map(j => j.Name).join(', ') || '(không có)'}).`);

  if (!jobs.length) {
    console.error(`⛔ Không tìm thấy job đồng bộ nào trỏ domain "${DOMAIN}" — chạy scripts/seedTruyXuatHangHoaSync.js trước.`);
    process.exit(1);
  }

  if (!confirmed) {
    console.log('\n(Chưa đổi gì cả — đây là xem trước. Truyền --confirm để thực sự reset mốc đồng bộ.)');
    process.exit(0);
  }

  for (const job of jobs) {
    await adminPool.request()
      .input('id', sql.Int, job.Id)
      .input('ts', sql.DateTime2, EPOCH)
      .query(`
        MERGE etl.SyncState AS target
        USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
        WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts
        WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, @ts);
      `);
    console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp sẽ tự quét lại TOÀN BỘ lịch sử cho ĐÚNG watchlist hiện tại (etl.TruyXuatHangHoaTargets).`);
  }

  console.log('\nXong. Job "Live" nhẹ (chỉ quét DSMART16 hiện tại, vài phút). Job "Lịch sử" (DSMART16_EOM) CHẬM HƠN NHIỀU — theo dõi qua etl-admin → Đồng bộ → Log, nên chạy ngoài giờ cao điểm nếu watchlist có mã hàng bán rất chạy/nhiều năm lịch sử.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
