// scripts/backfillKhuyenMaiSkuDiemHistory.js — CHẠY 1 LẦN, bổ sung dữ liệu
// LỊCH SỬ cho domain `khuyenmai_sku_diem` (nguồn "Bán khuyến mại" của báo
// cáo Push Sale, bản 12.53) — SỬA LỖI THẬT: cột "Bán khuyến mại" của M-1/
// Y-1 LUÔN trống (không phải 0 — trống hẳn) cho MỌI mã hàng, trong khi
// "Bán thường" vẫn ra số đúng (xác nhận qua file Excel thật người dùng gửi,
// chiến dịch "TPTS L4 SÀI ĐỒNG 04.12-31.12" — 51/51 dòng, cả M-1 lẫn Y-1).
//
// NGUYÊN NHÂN THẬT (khác hẳn mọi domain khác): domain này CHỈ có 1 job
// "Khuyến mại SKU theo điểm - Live (DSMART16)" (xem
// scripts/seedKhuyenMaiSkuDiemSync.js), KHÔNG có job "Lịch sử
// (DSMART16_EOM)" đi kèm như các domain khác. etl/lib/tableSyncEngine.js
// :computeScanFrom() có 1 CHẶN DƯỚI CHUNG cho MỌI job có RescanLookbackDays
// > 0 và KHÔNG bật ExcludeCurrentMonth — không bao giờ cho phép quét lùi
// QUÁ ĐẦU THÁNG HIỆN TẠI (lý do: giả định LUÔN có 1 job "Lịch sử"
// (ExcludeCurrentMonth=1) khác chịu trách nhiệm cho mọi tháng trước — xem
// chú thích đầy đủ ở hàm đó). Domain `khuyenmai_sku_diem` KHÔNG có job đó
// — nên job "Live" của nó KHÔNG BAO GIỜ đọc được 1 dòng nào có
// NgayBatDau/EventDate (FR_DATE) ở THÁNG TRƯỚC trở về trước, dù
// RescanLookbackDays=45 hay watermark có reset về đâu đi nữa — 2 script
// `resync*Live.js` quen thuộc (reset watermark rồi đợi job Live tự chạy
// lại) sẽ KHÔNG sửa được lỗi này (đã kiểm tra, vẫn bị chặn ở cùng chỗ).
//
// NGƯỜI DÙNG XÁC NHẬN: bảng nguồn `dbo.RDISCINF` (DSMART16 — LIVE, không
// cần CSDL DSMART16_EOM) giữ nguyên dữ liệu chương trình khuyến mãi đã
// hết hạn (không bị dọn/xoá) — nên có thể lấy lại đủ lịch sử TRỰC TIẾP từ
// đúng VIEW `vw_KhuyenMaiSkuDiem` đang dùng cho job Live, KHÔNG cần tạo
// VIEW/job Lịch sử (DSMART16_EOM) riêng như các domain khác.
//
// CÁCH SỬA: script này gọi THẲNG 2 hàm dùng chung `extractTable()`/
// `transformRow()` (etl/lib/tableSyncEngine.js — ĐÚNG hàm job "Live" vẫn
// dùng mỗi 15 phút, không viết lại logic trích xuất/transform) với
// `scanFrom` = EPOCH (bỏ qua HẲN computeScanFrom() + chặn-đầu-tháng của
// nó) để lấy 1 LẦN DUY NHẤT TOÀN BỘ dữ liệu VIEW đang có (VIEW không lọc
// theo ngày/trạng thái — xem "Thiết lập VIEW Khuyến mại SKU theo điểm
// (DSMART16).sql" — nên 1 lần SELECT là đủ, domain này không có quy mô
// hàng chục triệu dòng như doanhthu_sku_nganhhang phải chia theo
// ChunkWindowDays). KHÔNG đụng `etl.SyncState` của job "Live" — lượt chạy
// 15 phút tiếp theo của job đó vẫn tiếp tục BÌNH THƯỜNG với cửa sổ hẹp
// RescanLookbackDays=45 (đủ bắt các chương trình MỚI/SỬA/HUỶ gần đây),
// script này CHỈ bù đắp phần lịch sử cũ hơn mà job Live không bao giờ với
// tới được.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ ĐẾM/xem trước, KHÔNG ghi gì cả
// (dry-run). Truyền đúng --confirm mới thực sự ghi vào dwh.ReportFacts:
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js           (xem trước)
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js --confirm (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { extractTable, transformRow } = require('../lib/tableSyncEngine');
const { upsertReportFacts } = require('../lib/upsert');

const LIVE_JOB_NAME = 'Khuyến mại SKU theo điểm - Live (DSMART16)';
const EPOCH = new Date('1970-01-01T00:00:00.000Z');

async function main() {
  const confirmed = process.argv.includes('--confirm');

  const adminPool = await getPool('ADMIN');
  const dwhPool = await getPool('DWH');

  const jobResult = await adminPool.request()
    .input('name', sql.NVarChar(200), LIVE_JOB_NAME)
    .query('SELECT * FROM etl.SyncJobs WHERE Name = @name');
  const job = jobResult.recordset[0];
  if (!job) {
    console.error(`⛔ Không tìm thấy job "${LIVE_JOB_NAME}" — chạy scripts/seedKhuyenMaiSkuDiemSync.js trước.`);
    process.exit(1);
    return;
  }

  console.log(`Job "${job.Name}" (Id ${job.Id}) — đang trích xuất TOÀN BỘ dữ liệu VIEW nguồn (bỏ qua chặn-đầu-tháng, scanFrom=EPOCH)...`);

  // requestTimeout: undefined — DÙNG mặc định DÀI của adapter (10 phút, xem
  // etl/lib/dbAdapters/mssql.js:DEFAULT_REQUEST_TIMEOUT_MS), ĐÚNG quy ước
  // jobs/runSync.js:requestTimeoutFor() áp dụng cho MỌI lượt quét KHÔNG
  // nhỏ/incremental (ở đây là quét TOÀN BỘ VIEW, scanFrom=EPOCH, không
  // scanUntil) — SỬA theo review độc lập, timeout ngắn cố định (120000ms)
  // ban đầu có thể làm script này TỰ TIMEOUT giữa đường trên VPN chập chờn
  // (xem lịch sử bản 8.86), khiến KHÔNG ghi được dòng nào dù VIEW trả về
  // đúng.
  const connection = await getConnection(job.DataSourceId, { requestTimeout: undefined });
  const { rows, ...meta } = await extractTable(connection, job, EPOCH, null, null);
  console.log(`   VIEW trả về ${rows.length} dòng.`);

  if (rows.length === 0) {
    console.log('ℹ️  VIEW không trả về dòng nào — kiểm tra lại VIEW nguồn/kết nối trước khi kết luận có lỗi.');
    process.exit(0);
    return;
  }

  const transformed = rows.map(r => transformRow(job, meta, r));

  if (!confirmed) {
    const sample = transformed.slice(0, 3).map(r => ({ entityCode: r.entityCode, eventDate: r.eventDate, maChuongTrinh: r.dimensions.MaChuongTrinh, ngayBatDau: r.dimensions.NgayBatDau, ngayKetThuc: r.dimensions.NgayKetThuc }));
    console.log('   Mẫu 3 dòng đầu:', JSON.stringify(sample, null, 2));
    console.log('\n(Chưa ghi gì cả — đây là xem trước. Truyền --confirm để thực sự ghi vào dwh.ReportFacts.)');
    process.exit(0);
    return;
  }

  const result = await upsertReportFacts(dwhPool, transformed, { keepHistory: !!job.KeepHistory });
  console.log(`✅ Đã ghi xong — ${result.inserted} dòng mới, ${result.updated} dòng cập nhật (tổng ${transformed.length} dòng xử lý).`);
  console.log('\nKHÔNG đụng etl.SyncState của job "Live" — job vẫn tiếp tục đồng bộ bình thường mỗi 15 phút (cửa sổ RescanLookbackDays=45) cho dữ liệu GẦN ĐÂY. Mở lại báo cáo Push Sale (sheet "Theo mã hàng") — cột "Bán khuyến mại" ở M-1/Y-1 phải ra số, không còn trống nữa.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
