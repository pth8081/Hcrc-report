// scripts/resyncDoanhThuSkuNganhHangWatermark.js — CHẠY 1 LẦN sau bản 11.65
// (thêm cột `SoLuongBanLe` vào VIEW `V_HCRC_DOANHTHU_SKU_NGANHHANG` — xem
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Mã
// hàng-Ngành hàng (DSMART16 trung tâm).sql" và VERSION.md): job đồng bộ
// domain `doanhthu_sku_nganhhang` đã chạy qua rất nhiều mốc thời gian
// TRƯỚC KHI VIEW được sửa — watermark (etl.SyncState.LastSyncedAt) hiện đã
// vượt xa thời điểm của dữ liệu LỊCH SỬ, nên dù VIEW đã có cột mới, job
// chạy định kỳ tiếp theo CHỈ lấy dòng MỚI PHÁT SINH (WHERE UpdatedAt >=
// watermark) — KHÔNG tự quay lại backfill `SoLuongBanLe` cho dữ liệu CŨ đã
// đồng bộ trước đó (đọc ra sẽ thiếu/`undefined`, không phải 0 thật).
//
// GIỐNG resyncDonDatHangWatermark.js (thêm cột MỚI, dữ liệu cũ vẫn ĐÚNG,
// chỉ THIẾU 1 cột) — KHÔNG xoá dữ liệu cũ. upsertReportFacts()
// (etl/lib/upsert.js) dùng MERGE theo khoá nghiệp vụ, quét lại từ đầu chỉ
// CẬP NHẬT (ghi đè đủ cột, gồm cả SoLuongBanLe mới) các dòng đã có.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ XEM TRƯỚC, KHÔNG đổi gì
// (dry-run). Truyền đúng --confirm mới thực sự reset watermark:
//   node scripts/resyncDoanhThuSkuNganhHangWatermark.js           (xem trước)
//   node scripts/resyncDoanhThuSkuNganhHangWatermark.js --confirm (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'doanhthu_sku_nganhhang';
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
    console.error(`⛔ Không tìm thấy job đồng bộ nào trỏ domain "${DOMAIN}" — kiểm tra lại tên job/TargetDomain trước khi chạy.`);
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
    console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp (theo lịch, hoặc bấm "Chạy thử" ngay) sẽ tự quét lại TOÀN BỘ nguồn, backfill cột SoLuongBanLe cho dữ liệu lịch sử.`);
  }

  console.log('\nXong. Domain này ra ~1 dòng/(siêu thị, MÃ HÀNG, ngày) — có thể nhiều dòng, quét lại toàn bộ có thể mất vài chục phút tuỳ khối lượng — theo dõi qua etl-admin → Log.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
