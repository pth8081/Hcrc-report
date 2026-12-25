// scripts/resyncNhapHangSkuNganhHangLive.js — CHẠY 1 LẦN sau bản 11.74
// (VIEW V_HCRC_NHAPHANG_SKU_NGANHHANG thêm cột LoaiGiaoDich (133/333) VÀ
// ĐỔI MaThucThe — thêm hậu tố "_133"/"_333"), CHỈ áp dụng cho job "Live"
// — mirror ĐÚNG cơ chế scripts/resyncNhapHangNganhHangLive.js/
// resyncDoanhThuNganhHangLive.js (bản 9.68), xem 2 file đó cho giải
// thích đầy đủ cơ chế watermark.
//
// TẠI SAO CẦN SCRIPT RIÊNG — CÙNG lỗi watermark (job
// "Nhập hàng theo Mã hàng-Ngành hàng - Live (DSMART16)" dùng cột
// WORK_DATE làm UpdatedAtColumn, xem scripts/seedNhapHangSkuNganhHangSync.js)
// NHƯNG Ở ĐÂY NẶNG HƠN: VIEW bản 11.74 ĐỔI LUÔN MaThucThe (khoá dòng,
// thêm hậu tố "_133"/"_333" — khác hẳn VIEW V_HCRC_NHAPHANG_NGANHHANG ở
// script kia, nơi MaThucThe GIỮ NGUYÊN). Hệ quả: dòng dữ liệu CŨ (đồng
// bộ trước bản 11.74) có MaThucThe KHÔNG hậu tố — VIEW mới KHÔNG BAO GIỜ
// còn sinh ra đúng khoá đó nữa, nên cơ chế MERGE (etl/lib/tableSyncEngine.js)
// không bao giờ update/xoá được dòng cũ — dòng cũ trở thành "mồ côi":
// vẫn hiện Số lượng/Giá trị nhập đúng (đã đồng bộ từ VIEW cũ), nhưng cột
// "Kênh mua" sẽ TRỐNG (không có Dimension LoaiGiaoDich), và khi dùng bộ
// lọc "Kênh mua" mới (133/333) nhiều khả năng dòng cũ bị LOẠI HẲN khỏi
// kết quả lọc. XOÁ SẠCH rồi đồng bộ lại từ đầu (dưới đây) giải quyết
// ĐƯỢC CẢ 2 vấn đề cùng lúc (thiếu cột MỚI lẫn dòng mồ côi) vì không còn
// dòng cũ nào sót lại — mọi dòng sau resync đều sinh từ VIEW MỚI, khoá
// đúng chuẩn mới.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ ĐẾM và in ra, KHÔNG xoá gì cả
// (dry-run). Truyền đúng --confirm mới thực sự xoá + reset watermark:
//   node scripts/resyncNhapHangSkuNganhHangLive.js           (xem trước, không đổi gì)
//   node scripts/resyncNhapHangSkuNganhHangLive.js --confirm (thực sự chạy)
//
// KHÔNG đụng tới job "Nhập hàng theo ngành hàng - Live" (domain
// `nhaphang_nganhhang`, script RIÊNG — resyncNhapHangNganhHangLive.js) —
// 2 domain khác hẳn nhau dù cùng nguồn STRANS, PHẢI resync RIÊNG từng
// domain, chạy chung 1 script sẽ xoá nhầm domain còn lại.
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'nhaphang_sku_nganhhang';
const LIVE_JOB_NAME = 'Nhập hàng theo Mã hàng-Ngành hàng - Live (DSMART16)';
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
    console.error(`⛔ Không tìm thấy job "${LIVE_JOB_NAME}" trong etl.SyncJobs — kiểm tra lại tên job (đã đổi tên?) hoặc chạy scripts/seedNhapHangSkuNganhHangSync.js trước.`);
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
    .query('SELECT COUNT(*) AS SoLuong, CONVERT(char(10), MIN(EventDate), 103) AS TuNgay FROM dwh.ReportFacts WHERE Domain = @domain AND SourceSystem = @sourceSystem');
  const { SoLuong: soLuong, TuNgay: tuNgay } = countResult.recordset[0];

  console.log(`Job "${job.Name}" (Id ${job.Id}), SourceSystem="${sourceSystem}": ${soLuong} dòng dwh.ReportFacts sẽ bị xoá + kéo lại (bao gồm cả dòng "mồ côi" MaThucThe cũ chưa có hậu tố 133/333). Job "Nhập hàng theo ngành hàng" (domain khác) KHÔNG bị đụng tới.`);

  // Nguồn này không có job Lịch sử (bản 14.97): xoá rồi đọc lại thì tháng nào DSMART16 không còn giữ sẽ mất hẳn.
  console.log(`🛑 CẢNH BÁO: đang có số từ ngày ${tuNgay || '(chưa có)'}. Tháng nào DSMART16 không còn giữ sẽ MẤT HẲN sau khi chạy, không lấy lại được. Chạy "SELECT MIN(TRAN_DATE) FROM dbo.STRANS" trên DSMART16 trước: ngày đó muộn hơn ${tuNgay || 'ngày đang có'} thì KHÔNG truyền --confirm.`);

  if (!confirmed) {
    console.log('\n(Chưa làm gì cả — đây là xem trước. Truyền --confirm để thực sự xoá + reset đồng bộ lại.)');
    process.exit(0);
  }

  // Xoá THEO TỪNG ĐỢT NHỎ (bản 11.93, SỬA LỖI THẬT — báo cáo người dùng:
  // "Lỗi: Failed to cancel request in 5000ms" khi chạy --confirm thật trên
  // production, domain này 134.633 dòng) — mirror ĐÚNG mẫu đã sửa trước đó
  // ở resyncDoanhThuNganhHangLichSu.js (bản 9.96b): xoá 1 lệnh DUY NHẤT cho
  // hàng trăm nghìn dòng dễ VƯỢT QUÁ request timeout (mặc định 30 giây,
  // `DWH_REQUEST_TIMEOUT_MS`) — mssql tự cố HUỶ (cancel) câu lệnh khi hết
  // timeout, nhưng chính thao tác huỷ đó CŨNG có thể thất bại (tedious hard-code
  // 5000ms cho cancel) nếu SQL Server còn đang bận ghi log giao dịch/cập nhật
  // CẢ CHỤC non-clustered index trên bảng này — kết quả: lệnh treo, KHÔNG xoá
  // được dòng nào, KHÔNG rõ ràng là lỗi gì nếu không đọc kỹ message. Xoá mỗi
  // lượt tối đa BATCH_SIZE dòng, lặp lại tới khi hết — mỗi lượt là 1
  // transaction riêng, ngắn, nhả khoá giữa các lượt (an toàn hơn cho các báo
  // cáo khác đang đọc CÙNG bảng dwh.ReportFacts song song).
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
  console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp (tối đa 15 phút tới, theo lịch */15 * * * *) sẽ tự kéo lại toàn bộ dữ liệu Live với MaThucThe/cột "Kênh mua" ĐÚNG chuẩn mới, không còn dòng mồ côi.`);

  console.log('\nXong. Theo dõi tiến độ ở etl-admin → Đồng bộ → Log (chỉ mất vài phút vì job Live chỉ giữ dữ liệu gần đây, không phải nhiều năm như job Lịch sử). Sau khi job chạy xong 1 lượt, mở lại báo cáo "Nhập hàng theo ngành hàng - theo mã hàng" — cột "Kênh mua" phải có đủ, lọc theo 133/333 phải ra đủ số, không thiếu dòng.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
