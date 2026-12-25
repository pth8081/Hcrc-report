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
// nó) để lấy 1 LẦN DUY NHẤT TOÀN BỘ dữ liệu VIEW đang có. KHÔNG đụng
// `etl.SyncState` của job "Live" — lượt chạy 15 phút tiếp theo của job đó
// vẫn tiếp tục BÌNH THƯỜNG với cửa sổ hẹp RescanLookbackDays=45 (đủ bắt
// các chương trình MỚI/SỬA/HUỶ gần đây), script này CHỈ bù đắp phần lịch
// sử cũ hơn mà job Live không bao giờ với tới được.
//
// ⚠️ SỬA LỖI THẬT (chạy thật trên production, 11/12/2026) — bản ĐẦU TIÊN
// của script này gọi `extractTable(..., pagination=null)` (1 câu SELECT
// DUY NHẤT, không giới hạn số dòng) rồi `.map()` TOÀN BỘ kết quả vào bộ
// nhớ cùng lúc — SAI giả định ở bình luận cũ "domain này không có quy mô
// lớn" (review độc lập trước khi merge CŨNG đã gắn cờ y hệt thiếu sót này
// là "nit", đánh giá nhầm mức độ nghiêm trọng) — bảng `RDISCINF` giữ
// nguyên LỊCH SỬ KHÔNG GIỚI HẠN (theo đúng xác nhận của người dùng ở
// trên) CỘNG VỚI việc VIEW `vw_KhuyenMaiSkuDiem` DÃN 1 chương trình ÁP
// DỤNG CẢ VÙNG GIÁ ra NHIỀU dòng/siêu thị — tổng số dòng THẬT lớn hơn dự
// kiến rất nhiều, khiến tiến trình Node chạy hết heap mặc định, crash
// "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap
// out of memory" ngay cả khi CHƯA ghi được dòng nào. SỬA: đọc + ghi THEO
// TỪNG LÔ (OFFSET/FETCH qua `pagination` của `extractTable()`, đúng
// EXTRACT_BATCH_SIZE jobs/runSync.js đang dùng cho job "Lịch sử") — KHÔNG
// giữ toàn bộ kết quả trong 1 mảng, mỗi lô đọc xong ghi luôn rồi giải
// phóng khỏi bộ nhớ trước khi đọc lô tiếp theo.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ xem trước 1 LÔ ĐẦU (không ghi
// gì cả — dry-run). Truyền đúng --confirm mới thực sự chạy hết toàn bộ +
// ghi vào dwh.ReportFacts:
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js           (xem trước lô đầu)
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js --confirm (thực sự chạy hết)
//
// CHECKPOINT (bản mới — SỬA theo review độc lập, phát hiện lỗi thật: bản
// trước lỡ hẹn "chạy lại để tiếp tục" lúc lỗi giữa chừng, NHƯNG không lưu
// vị trí đã xong ở đâu cả — chạy lại LUÔN quét lại từ 1970, gấp đôi chi
// phí nếu lỗi mạng (VPN chập chờn, đã gặp nhiều lần trong dự án) xảy ra
// gần cuối 1 lượt chạy dài) — ghi file `.khuyenmai-backfill-checkpoint.json`
// CẠNH chính file script này sau khi xong MỖI cửa sổ (`CHUNK_DAYS`) — lần
// chạy `--confirm` SAU tự đọc lại, bỏ qua các cửa sổ ĐÃ XONG, tiếp tục
// đúng chỗ dở dang thay vì quét lại từ đầu. Xoá file này khi chạy xong
// TOÀN BỘ (không còn gì để resume). Truyền thêm `--restart` để bỏ qua
// checkpoint, quét lại từ 1970 (hiếm khi cần — chỉ khi nghi ngờ checkpoint
// sai).
//
// BẢN 14.97 — dùng chung cho "BC thay đổi GBKM" (nguồn `chuong_trinh_khuyen_mai`, cùng tình trạng: chỉ có job Live nên thiếu mọi chương trình bắt đầu trước tháng
// tạo job):
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js --domain=chuong_trinh_khuyen_mai            (xem trước)
//   node scripts/backfillKhuyenMaiSkuDiemHistory.js --domain=chuong_trinh_khuyen_mai --confirm
// Thêm --tu-ngay=YYYY-MM-DD để chỉ lấy chương trình bắt đầu từ ngày đó (không có thì lấy hết từ đầu). Chỉ thêm và sửa dòng, không xoá, không đụng doanh thu.
// Chương trình bắt đầu quá 45 ngày trước rồi mới sửa hoặc huỷ thì job tự động không đọc lại, chạy lại script này với --restart là cập nhật.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { extractTable, transformRow, addDays } = require('../lib/tableSyncEngine');
const { upsertReportFacts } = require('../lib/upsert');

const LIVE_JOBS = {
  khuyenmai_sku_diem: { jobName: 'Khuyến mại SKU theo điểm - Live (DSMART16)', seed: 'seedKhuyenMaiSkuDiemSync.js', checkpoint: '.khuyenmai-backfill-checkpoint.json', report: 'Push Sale (sheet "Theo mã hàng", cột "Bán khuyến mại" ở M-1/Y-1)' },
  chuong_trinh_khuyen_mai: { jobName: 'Chương trình khuyến mại - Live (DSMART16)', seed: 'seedChuongTrinhKhuyenMaiSync.js', checkpoint: '.chuongtrinhkhuyenmai-backfill-checkpoint.json', report: '"BC thay đổi GBKM" (lọc Khoảng ngày bắt đầu CT ở các tháng trước)' }
};
const argValue = (name) => { const a = process.argv.find(x => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const DOMAIN = argValue('domain') || 'khuyenmai_sku_diem';
const TARGET = LIVE_JOBS[DOMAIN];
if (!TARGET) { console.error(`⛔ --domain chỉ nhận: ${Object.keys(LIVE_JOBS).join(', ')}`); process.exit(1); }
const FROM_DAY = argValue('tu-ngay');
if (FROM_DAY && !/^\d{4}-\d{2}-\d{2}$/.test(FROM_DAY)) { console.error('⛔ --tu-ngay phải có dạng YYYY-MM-DD'); process.exit(1); }
const LIVE_JOB_NAME = TARGET.jobName;
const EPOCH = new Date('1970-01-01T00:00:00.000Z');
const BATCH_SIZE = 5000; // mirror EXTRACT_BATCH_SIZE (jobs/runSync.js)
const CHECKPOINT_FILE = path.join(__dirname, TARGET.checkpoint);

function readCheckpoint() {
  try {
    const raw = fs.readFileSync(CHECKPOINT_FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!data.lastCompletedWindowEnd) return null;
    // Lượt dở dang lấy từ ngày khác thì đi tiếp sẽ bỏ sót các năm trước đó mà vẫn báo xong (bản 14.97).
    if ((data.fromDay || null) !== FROM_DAY) {
      console.error(`⛔ Lượt trước đang dở lấy từ ${data.fromDay || 'đầu'}, lượt này lấy từ ${FROM_DAY || 'đầu'}. Chạy lại đúng lệnh cũ để đi tiếp, hoặc thêm --restart để lấy lại từ ${FROM_DAY || 'đầu'}.`);
      process.exit(1);
    }
    const parsed = new Date(data.lastCompletedWindowEnd);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  } catch {
    return null; // không có file/file hỏng — coi như chưa có checkpoint, quét lại từ EPOCH
  }
}

function writeCheckpoint(windowEnd) {
  fs.writeFileSync(CHECKPOINT_FILE, JSON.stringify({ lastCompletedWindowEnd: windowEnd.toISOString(), fromDay: FROM_DAY }), 'utf8');
}

function clearCheckpoint() {
  try { fs.unlinkSync(CHECKPOINT_FILE); } catch { /* không có file — bỏ qua */ }
}
// CHUNK_DAYS (bản mới — SỬA LỖI THẬT lần 2, xem chú thích đầy đủ ở trên) —
// chia theo khoảng NGÀY (EventDate=FR_DATE) thay vì OFFSET không giới hạn
// trên TOÀN BỘ lịch sử — mirror ĐÚNG lý do ChunkWindowDays đã xây cho job
// "Lịch sử" (etl/lib/tableSyncEngine.js) — OFFSET lớn trên 1 câu truy vấn
// KHÔNG giới hạn trên buộc SQL Server sắp lại TOÀN BỘ phần còn lại của
// lịch sử mỗi lần, tốn kém dần theo offset — giới hạn mỗi cửa sổ 180 ngày
// giữ chi phí sắp xếp ổn định, không phụ thuộc offset đã quét được bao xa.
const CHUNK_DAYS = 180;

async function main() {
  const confirmed = process.argv.includes('--confirm');
  const restart = process.argv.includes('--restart');

  const adminPool = await getPool('ADMIN');
  const dwhPool = await getPool('DWH');

  const jobResult = await adminPool.request()
    .input('name', sql.NVarChar(200), LIVE_JOB_NAME)
    .query('SELECT * FROM etl.SyncJobs WHERE Name = @name');
  const job = jobResult.recordset[0];
  if (!job) {
    console.error(`⛔ Không tìm thấy job "${LIVE_JOB_NAME}" — chạy scripts/${TARGET.seed} trước.`);
    process.exit(1);
    return;
  }

  console.log(`Job "${job.Name}" (Id ${job.Id}) — đang trích xuất dữ liệu VIEW nguồn theo từng cửa sổ ${CHUNK_DAYS} ngày, mỗi cửa sổ theo lô ${BATCH_SIZE} dòng từ ${FROM_DAY || 'đầu'}...`);

  // requestTimeout: undefined — DÙNG mặc định DÀI của adapter (10 phút, xem
  // etl/lib/dbAdapters/mssql.js:DEFAULT_REQUEST_TIMEOUT_MS), ĐÚNG quy ước
  // jobs/runSync.js:requestTimeoutFor() áp dụng cho MỌI lượt quét KHÔNG
  // nhỏ/incremental.
  const connection = await getConnection(job.DataSourceId, { requestTimeout: undefined });

  let totalRows = 0;
  let totalInserted = 0;
  let totalUpdated = 0;

  try {
    const now = new Date();
    const checkpoint = restart ? null : readCheckpoint();
    let windowStart = checkpoint || (FROM_DAY ? new Date(`${FROM_DAY}T00:00:00Z`) : EPOCH);
    if (checkpoint) {
      console.log(`   Tìm thấy checkpoint từ lần chạy trước — tiếp tục từ ${windowStart.toISOString().slice(0, 10)} (bỏ qua các cửa sổ đã xong). Truyền --restart nếu muốn quét lại từ đầu.`);
    }

    while (windowStart.getTime() < now.getTime()) {
      const windowEnd = addDays(windowStart, CHUNK_DAYS);
      let offset = 0;

      for (;;) {
        const { rows, ...meta } = await extractTable(connection, job, windowStart, { offset, limit: BATCH_SIZE }, windowEnd);
        if (rows.length === 0) break;

        const transformed = rows.map(r => transformRow(job, meta, r));

        if (!confirmed) {
          const sample = transformed.slice(0, 3).map(r => ({ entityCode: r.entityCode, eventDate: r.eventDate, maChuongTrinh: r.dimensions.MaChuongTrinh, ngayBatDau: r.dimensions.NgayBatDau, ngayKetThuc: r.dimensions.NgayKetThuc }));
          console.log(`   Lô đầu (cửa sổ ${windowStart.toISOString().slice(0, 10)} → ${windowEnd.toISOString().slice(0, 10)}): ${rows.length} dòng. Mẫu 3 dòng đầu:`, JSON.stringify(sample, null, 2));
          console.log('\n(Chưa ghi gì cả — đây CHỈ xem trước lô đầu của cửa sổ đầu tiên, KHÔNG đọc hết toàn bộ lịch sử để tránh tốn bộ nhớ. Truyền --confirm để thực sự chạy hết toàn bộ + ghi vào dwh.ReportFacts.)');
          process.exit(0);
          return;
        }

        const result = await upsertReportFacts(dwhPool, transformed, { keepHistory: !!job.KeepHistory });
        totalRows += rows.length;
        totalInserted += result.inserted;
        totalUpdated += result.updated;
        console.log(`   ... đã xử lý ${totalRows} dòng (${totalInserted} mới, ${totalUpdated} cập nhật) — đang ở cửa sổ ${windowStart.toISOString().slice(0, 10)} → ${windowEnd.toISOString().slice(0, 10)}`);

        if (rows.length < BATCH_SIZE) break; // lô cuối CỦA CỬA SỔ NÀY (ít hơn BATCH_SIZE) — sang cửa sổ tiếp theo
        offset += BATCH_SIZE;
      }

      // Cửa sổ NÀY đã xong (mọi lô của nó đã ghi) — lưu checkpoint TRƯỚC
      // KHI sang cửa sổ tiếp theo, để lỗi (vd mạng VPN chập chờn) ở cửa sổ
      // SAU chỉ phải quét lại ĐÚNG 1 cửa sổ dở dang đó, không phải lại từ
      // 1970 (xem chú thích CHECKPOINT đầu file).
      if (confirmed) writeCheckpoint(windowEnd);
      windowStart = windowEnd;
    }
  } catch (err) {
    console.error(`⛔ Lỗi giữa chừng (đã xử lý ĐƯỢC ${totalRows} dòng — ${totalInserted} mới, ${totalUpdated} cập nhật — TRƯỚC KHI lỗi xảy ra): ${err.message}`);
    console.error('Chạy lại script này (--confirm, giữ nguyên) để tiếp tục — đã lưu checkpoint, CHỈ phải quét lại ĐÚNG 1 cửa sổ đang dở dang lúc lỗi, KHÔNG quét lại từ đầu.');
    process.exit(1);
    return;
  }

  // Xong TOÀN BỘ (vòng lặp kết thúc tự nhiên, không qua catch ở trên) —
  // xoá checkpoint, không còn gì để resume cho lần chạy SAU (nếu có, vd
  // backfill lại do nghi ngờ thiếu sót, nên quét lại từ đầu).
  clearCheckpoint();

  if (totalRows === 0) {
    console.log('ℹ️  VIEW không trả về dòng nào — kiểm tra lại VIEW nguồn/kết nối trước khi kết luận có lỗi.');
    process.exit(0);
    return;
  }

  console.log(`✅ Đã ghi xong — ${totalInserted} dòng mới, ${totalUpdated} dòng cập nhật (tổng ${totalRows} dòng xử lý).`);
  console.log('\nKHÔNG đụng etl.SyncState của job "Live" — job vẫn tiếp tục đồng bộ bình thường mỗi 15 phút (cửa sổ RescanLookbackDays=45) cho dữ liệu GẦN ĐÂY.');
  console.log(`Kiểm tra: mở báo cáo ${TARGET.report}, phải có số.`);
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
