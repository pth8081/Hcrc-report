// scripts/resyncDonHangSkuCaoGiaTriWatermark.js — CHẠY 1 LẦN sau khi sửa
// VIEW `V_HCRC_DONHANG_SKU_CAOGIATRI` thêm cột MỚI `MaHangHienThi` (=
// SKU_CODE, xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng
// SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql" và
// VERSION.md): job đồng bộ domain `donhang_sku_caogiatri` ĐÃ chạy qua
// nhiều mốc thời gian TRƯỚC KHI VIEW được sửa — watermark
// (etl.SyncState.LastSyncedAt) hiện đã vượt xa thời điểm của dữ liệu đã
// đồng bộ, nên dù VIEW đã có cột mới, job chạy định kỳ tiếp theo CHỈ lấy
// dòng MỚI PHÁT SINH — KHÔNG tự quay lại backfill `MaHangHienThi` cho dữ
// liệu CŨ đã đồng bộ trước đó (đọc ra sẽ thiếu/`undefined`, khiến "B2B
// trong lẻ" tiếp tục ra 0 cho những ngày đó dù VIEW đã sửa đúng).
//
// GIỐNG resyncDoanhThuSkuNganhHangWatermark.js (thêm cột MỚI, dữ liệu cũ
// vẫn ĐÚNG, chỉ THIẾU 1 cột) — KHÔNG xoá dữ liệu cũ. upsertReportFacts()
// (etl/lib/upsert.js) dùng MERGE theo khoá nghiệp vụ, quét lại từ đầu chỉ
// CẬP NHẬT (ghi đè đủ cột, gồm cả MaHangHienThi mới) các dòng đã có.
//
// Reset CẢ 2 job (Live + Lịch sử, nếu đã tạo --with-history) — tìm động
// qua TargetDomain, KHÔNG hardcode tên job (mirror đúng
// resyncDoanhThuSkuNganhHangWatermark.js).
//
// ⚠️ Job "Lịch sử (DSMART16_EOM)" quét qua TOÀN BỘ ~93 bảng STRANS_YYYYMM
// (UNION ALL, xem VIEW nguồn) — reset watermark về EPOCH khiến job NÀY tự
// quét lại TOÀN BỘ lịch sử từ đầu ở lượt chạy kế tiếp (3h sáng, hoặc bấm
// "Chạy thử" ngay) — NẶNG hơn hẳn job "Live" (chỉ 7 ngày gần nhất), có thể
// mất vài chục phút tới vài giờ tuỳ khối lượng STRANS lịch sử — nên chạy
// ngoài giờ cao điểm nếu có thể, theo dõi qua etl-admin → Đồng bộ → Log.
//
// --from=YYYY-MM-DD (bản 18.0): chỉ quét lại từ ngày đó, không quét cả lịch sử. Dùng khi thêm cột LaiGop: báo cáo chỉ cần tới cùng kỳ năm trước.
// Số cũ vẫn giữ trong lúc quét, các báo cáo đang dùng nguồn này không bị trống.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ XEM TRƯỚC, KHÔNG đổi gì
// (dry-run). Truyền đúng --confirm mới thực sự reset watermark:
//   node scripts/resyncDonHangSkuCaoGiaTriWatermark.js           (xem trước)
//   node scripts/resyncDonHangSkuCaoGiaTriWatermark.js --confirm (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'donhang_sku_caogiatri';
const EPOCH = new Date('1970-01-01T00:00:00.000Z');

async function main() {
  const confirmed = process.argv.includes('--confirm');
  const fromArg = (process.argv.find(a => a.startsWith('--from=')) || '').slice('--from='.length);
  const from = fromArg ? new Date(`${fromArg}T00:00:00.000Z`) : EPOCH;
  if (Number.isNaN(from.getTime()) || (fromArg && !/^\d{4}-\d{2}-\d{2}$/.test(fromArg))) {
    console.error(`⛔ Ngày --from không đúng: "${fromArg}". Ghi dạng 2025-01-01.`);
    process.exit(1);
  }

  const adminPool = await getPool('ADMIN');

  const jobsResult = await adminPool.request()
    .input('domain', sql.VarChar(50), DOMAIN)
    .query('SELECT Id, Name FROM etl.SyncJobs WHERE TargetDomain = @domain');
  const jobs = jobsResult.recordset;

  console.log(`Domain "${DOMAIN}": ${jobs.length} job đồng bộ liên quan (${jobs.map(j => j.Name).join(', ') || '(không có)'}).`);

  if (!jobs.length) {
    console.error(`⛔ Không tìm thấy job đồng bộ nào trỏ domain "${DOMAIN}" — kiểm tra lại tên job/TargetDomain trước khi chạy, hoặc chạy scripts/seedDonHangSkuCaoGiaTriSync.js trước.`);
    process.exit(1);
  }

  console.log(fromArg ? `Sẽ quét lại từ ngày ${fromArg}.` : 'Sẽ quét lại TOÀN BỘ lịch sử (muốn nhẹ hơn thì thêm --from=2025-01-01).');
  if (!confirmed) {
    console.log('\n(Chưa đổi gì cả — đây là xem trước. Truyền --confirm để thực sự reset mốc đồng bộ.)');
    process.exit(0);
  }

  for (const job of jobs) {
    await adminPool.request()
      .input('id', sql.Int, job.Id)
      .input('ts', sql.DateTime2, from)
      .query(`
        MERGE etl.SyncState AS target
        USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
        WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts
        WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, @ts);
      `);
    console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp (theo lịch, hoặc bấm "Chạy thử" ngay) sẽ tự quét lại, bổ sung cột mới (MaHangHienThi, LaiGop) cho dữ liệu đã đồng bộ trước đó.`);
  }

  console.log('\nXong. Job "Live" chỉ quét lại ~7 ngày gần nhất (nhanh, vài phút). Job "Lịch sử" (nếu có) quét lại từ ngày đã nêu ở trên — CHẬM HƠN NHIỀU, theo dõi qua etl-admin → Đồng bộ → Log, nên chạy ngoài giờ cao điểm nếu khối lượng lớn.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
