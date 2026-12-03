// scripts/resyncNhapHangNganhHangLive.js — CHẠY 1 LẦN sau bản 11.74 (VIEW
// V_HCRC_NHAPHANG_NGANHHANG thêm 4 cột SoLuongNhap133/GiaTriNhap133/
// SoLuongNhap333/GiaTriNhap333), CHỈ áp dụng cho job "Live" — mirror ĐÚNG
// cơ chế scripts/resyncDoanhThuNganhHangLive.js (bản 9.68), xem file đó
// cho giải thích đầy đủ.
//
// TẠI SAO CẦN SCRIPT RIÊNG — ĐÚNG lỗi watermark lặp lại lần nữa: job
// "Nhập hàng theo ngành hàng - Live (DSMART16)" dùng chính cột WORK_DATE
// làm UpdatedAtColumn (scripts/seedNganhHangSync.js —
// `updatedAtColumn: job.dateColumn`), tức câu truy vấn đồng bộ là
// "WHERE WORK_DATE >= mốc_đã_đồng_bộ" (etl/lib/tableSyncEngine.js).
// WORK_DATE của 1 dòng KHÔNG đổi theo thời gian — những ngày ĐÃ đồng bộ
// TRƯỚC KHI VIEW được thêm 4 cột mới (mốc đã vượt qua WORK_DATE của ngày
// đó) sẽ KHÔNG BAO GIỜ được kéo lại dù job chạy lại bao nhiêu lần — cột
// "Thực nhập — Tổng" (GiaTriNhap) của những ngày đó vẫn ĐÚNG (đã đồng bộ
// từ VIEW cũ, cột này có từ trước), nhưng 2 cột MỚI "Mua riêng (133)"/
// "Mua chung (333)" y như CHƯA từng đồng bộ cho những ngày đó — ĐÚNG hiện
// tượng người dùng báo cáo thật (01/12/2026, ngày 01/11/2026 trống 2 cột
// này dù "Tổng" vẫn đúng).
//
// AN TOÀN: mặc định (không truyền cờ) chỉ ĐẾM và in ra, KHÔNG xoá gì cả
// (dry-run). Truyền đúng --confirm mới thực sự xoá + reset watermark:
//   node scripts/resyncNhapHangNganhHangLive.js           (xem trước, không đổi gì)
//   node scripts/resyncNhapHangNganhHangLive.js --confirm (thực sự chạy)
//
// KHÔNG đụng tới job "Doanh thu theo ngành hàng - Live" (domain khác,
// không liên quan) và KHÔNG đụng tới job "Nhập hàng theo ngành hàng -
// Lịch sử (DSMART16_EOM)" (SourceSystem khác, job Lịch sử vẫn đang chạy
// dở dang kéo lịch sử nhiều năm — reset chung sẽ vô tình bắt job đó kéo
// lại TOÀN BỘ từ đầu, mất thêm thời gian không cần thiết).
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'nhaphang_nganhhang';
const LIVE_JOB_NAME = 'Nhập hàng theo ngành hàng - Live (DSMART16)';
const EPOCH = new Date('1970-01-01T00:00:00.000Z');

async function main() {
  const confirmed = process.argv.includes('--confirm');

  const dwhPool = await getPool('DWH');
  const adminPool = await getPool('ADMIN');

  const jobResult = await adminPool.request()
    .input('name', sql.NVarChar(200), LIVE_JOB_NAME)
    .query('SELECT Id, Name, DataSourceId, TargetDomain FROM etl.SyncJobs WHERE Name = @name');
  const job = jobResult.recordset[0];
  if (!job) {
    console.error(`⛔ Không tìm thấy job "${LIVE_JOB_NAME}" trong etl.SyncJobs — kiểm tra lại tên job (đã đổi tên?) hoặc chạy scripts/seedNganhHangSync.js trước.`);
    process.exit(1);
    return;
  }
  if (job.TargetDomain !== DOMAIN) {
    console.error(`⛔ Job "${LIVE_JOB_NAME}" (Id ${job.Id}) có TargetDomain="${job.TargetDomain}", không phải "${DOMAIN}" như kỳ vọng — dừng lại, kiểm tra lại cấu hình.`);
    process.exit(1);
    return;
  }
  const sourceSystem = `ds${job.DataSourceId}`;

  const countResult = await dwhPool.request()
    .input('domain', sql.VarChar(50), DOMAIN)
    .input('sourceSystem', sql.VarChar(50), sourceSystem)
    .query('SELECT COUNT(*) AS SoLuong FROM dwh.ReportFacts WHERE Domain = @domain AND SourceSystem = @sourceSystem');
  const soLuong = countResult.recordset[0].SoLuong;

  console.log(`Job "${job.Name}" (Id ${job.Id}), SourceSystem="${sourceSystem}": ${soLuong} dòng dwh.ReportFacts sẽ bị xoá + kéo lại. Job "Lịch sử" (SourceSystem khác) KHÔNG bị đụng tới.`);

  if (!confirmed) {
    console.log('\n(Chưa làm gì cả — đây là xem trước. Truyền --confirm để thực sự xoá + reset đồng bộ lại.)');
    process.exit(0);
  }

  // Xoá THEO TỪNG ĐỢT NHỎ (bản 11.93 — mirror ĐÚNG fix ở
  // resyncNhapHangSkuNganhHangLive.js/resyncDoanhThuNganhHangLichSu.js, xem
  // chú thích đầy đủ ở 2 file đó) — xoá 1 lệnh DUY NHẤT dễ vượt quá request
  // timeout + giữ khoá bảng quá lâu nếu domain này nhiều dòng.
  const BATCH_SIZE = 5000;
  let totalDeleted = 0;
  for (;;) {
    const deleteResult = await dwhPool.request()
      .input('domain', sql.VarChar(50), DOMAIN)
      .input('sourceSystem', sql.VarChar(50), sourceSystem)
      .query(`DELETE TOP (${BATCH_SIZE}) FROM dwh.ReportFacts WHERE Domain = @domain AND SourceSystem = @sourceSystem`);
    const batchDeleted = deleteResult.rowsAffected[0] || 0;
    totalDeleted += batchDeleted;
    if (totalDeleted % (BATCH_SIZE * 20) === 0 || batchDeleted < BATCH_SIZE) {
      console.log(`   ... đã xoá ${totalDeleted}/${soLuong} dòng`);
    }
    if (batchDeleted < BATCH_SIZE) break;
  }
  console.log(`✅ Đã xoá ${totalDeleted} dòng (SourceSystem="${sourceSystem}").`);

  await adminPool.request()
    .input('id', sql.Int, job.Id)
    .input('ts', sql.DateTime2, EPOCH)
    .query(`
      MERGE etl.SyncState AS target
      USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
      WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts
      WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, @ts);
    `);
  console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp (tối đa 15 phút tới, theo lịch */15 * * * *) sẽ tự kéo lại toàn bộ dữ liệu Live với đủ 6 cột đo (gồm SoLuongNhap133/GiaTriNhap133/SoLuongNhap333/GiaTriNhap333).`);

  console.log('\nXong. Theo dõi tiến độ ở etl-admin → Đồng bộ → Log (chỉ mất vài phút vì job Live chỉ giữ dữ liệu gần đây, không phải nhiều năm như job Lịch sử). Sau khi job chạy xong 1 lượt, mở lại báo cáo "Nhập hàng theo ngành hàng" — cột "Mua riêng (133)"/"Mua chung (333)" phải có số cho mọi ngày, không chỉ ngày "hôm nay".');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
