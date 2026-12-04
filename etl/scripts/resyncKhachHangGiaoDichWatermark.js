// scripts/resyncKhachHangGiaoDichWatermark.js — CHẠY 1 LẦN sau bản 12.12
// (thêm measure `LoiNhuan` vào VIEW `vw_KhachHangGiaoDich`, Live + Lịch sử
// — xem VERSION.md mục 12.12 và bc-chan-dung-khach-hang.md mục 3.1): 2 job
// đồng bộ domain `khach_hang_giao_dich` ("Live" DSMART16 trung tâm LẪN
// "Lịch sử" DSMART16_EOM) đã chạy qua rất nhiều mốc thời gian TRƯỚC KHI
// VIEW được thêm cột `LoiNhuan` — watermark (etl.SyncState.LastSyncedAt)
// hiện đã vượt xa thời điểm của MỌI bill ĐÃ đồng bộ trước đó, nên dù đã
// chạy lại seedKhachHangGiaoDichSync.js/...HistorySync.js (bước 16/17) để
// job ĐỌC THÊM cột `LoiNhuan` từ VIEW, lượt chạy định kỳ tiếp theo CHỈ lấy
// dòng MỚI PHÁT SINH (WHERE UpdatedAt >= watermark) — KHÔNG tự quay lại
// lấy bù `LoiNhuan` cho các bill ĐÃ nằm sẵn trong dwh.ReportFacts từ trước
// (Measures JSON của các dòng đó mãi mãi THIẾU key "LoiNhuan" ->
// `measures.LoiNhuan || 0` ở lib/customerProfileCore.js:parseTransactionRow
// đọc ra 0 VĨNH VIỄN cho khoảng ngày đó) — CÙNG LỚP lỗi đã gặp THẬT ở bản
// 9.96 (xem scripts/resyncDoanhThuNganhHangLichSu.js, dòng chú thích đầu
// file đó) khi thêm số đo mới vào 1 domain ĐANG SỐNG mà không reset lại
// watermark. Cần reset watermark về EPOCH để job tự quét lại TOÀN BỘ nguồn
// 1 lần nữa, lấy bù đúng `LoiNhuan` cho dữ liệu đã có.
//
// KHÁC resyncGiaodichChinhanh.js (đổi Ý NGHĨA EntityCode, dữ liệu cũ SAI
// hẳn, bắt buộc xoá): lần này dữ liệu `DoanhSo` đã đồng bộ TRƯỚC ĐÓ vẫn
// ĐÚNG nguyên — chỉ THIẾU thêm `LoiNhuan`, nên KHÔNG xoá dữ liệu cũ.
// upsertReportFacts() (etl/lib/upsert.js) dùng MERGE theo khoá nghiệp vụ
// (SourceSystem|Domain|EntityCode|EventDate) — quét lại từ đầu chỉ CẬP
// NHẬT (ghi đè đúng Measures, gồm cả LoiNhuan) các dòng đã có, KHÔNG tạo
// trùng dòng mới.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY: đã làm xong bước 14-17 (mục 3.1,
// bc-chan-dung-khach-hang.md) — VIEW đã có cột LoiNhuan VÀ 2 job đồng bộ
// đã được chạy lại để đọc đủ measureColumns `["DoanhSo","LoiNhuan"]`. Chạy
// script NÀY trước khi làm bước đó chỉ lãng phí 1 lượt quét lại toàn bộ mà
// vẫn không lấy được LoiNhuan (job vẫn đang cấu hình CŨ, chỉ đọc DoanhSo).
//
// ‼️ CẢNH BÁO — job "Lịch sử" (DSMART16_EOM) quét ~93 bảng
// STRANS_YYYYMM/STRANS_EOM, có thể mất NHIỀU GIỜ (tuỳ quy mô dữ liệu, xem
// cùng cảnh báo ở seedKhachHangGiaoDichHistorySync.js) — job "Live" nhanh
// hơn nhiều (chỉ vài tháng gần đây). Trong lúc "Lịch sử" đang resync lại,
// domain `khach_hang_giao_dich` KHÔNG mất dữ liệu (MERGE idempotent, số
// liệu Doanh số/ngày giao dịch vẫn đúng như trước) — CHỈ "Lợi nhuận trong
// kỳ"/"%Tỷ lệ lợi nhuận" của những khoảng ngày CHƯA quét lại tới sẽ tạm
// hiện 0 cho tới khi job quét TỚI ĐÚNG ngày đó. KHÔNG BẮT BUỘC chạy ngay —
// cân nhắc thời điểm ít ảnh hưởng (ngoài giờ cao điểm xem báo cáo MKT), và
// BÁO TRƯỚC cho người xem "Báo cáo chân dung khách hàng" nếu chạy giờ hành
// chính.
//
// AN TOÀN: mặc định (không truyền cờ) chỉ XEM TRƯỚC, KHÔNG đổi gì
// (dry-run). Truyền đúng --confirm mới thực sự reset watermark:
//   node scripts/resyncKhachHangGiaoDichWatermark.js           (xem trước)
//   node scripts/resyncKhachHangGiaoDichWatermark.js --confirm (thực sự chạy)
require('dotenv').config();
const { sql, getPool } = require('../db');

const DOMAIN = 'khach_hang_giao_dich';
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
    console.error(`⛔ Không tìm thấy job đồng bộ nào trỏ domain "${DOMAIN}" — kiểm tra lại tên job/TargetDomain trước khi chạy (có thể chưa chạy seedKhachHangGiaoDichSync.js).`);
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
    console.log(`✅ Đã reset mốc đồng bộ của job "${job.Name}" — lượt chạy kế tiếp (theo lịch, hoặc bấm "Chạy thử" ngay) sẽ tự quét lại TOÀN BỘ nguồn, bù "Lợi nhuận trong kỳ" cho dữ liệu đã đồng bộ trước đó.`);
  }

  console.log('\nXong. Job "Lịch sử" quét lại toàn bộ có thể mất VÀI GIỜ tuỳ khối lượng — theo dõi qua etl-admin → Log.');
  process.exit(0);
}

main().catch(err => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
