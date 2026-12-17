// scripts/seedNganhHangSync.js — Tạo/CẬP NHẬT idempotent 2 job đồng bộ
// (Doanh thu/Nhập hàng theo Ngành hàng, Live DSMART16) cho 2 báo cáo mới
// "Doanh thu theo ngành hàng"/"Nhập hàng theo ngành hàng" — tái dùng
// NGUYÊN VẸN 2 "Nguồn dữ liệu" đã có sẵn từ seedLdtdHcrcSync.js ("DSMART16
// - Live"/"DSMART16 - Lịch sử"), KHÔNG tạo nguồn dữ liệu mới. Domain MỚI
// hoàn toàn (`doanhthu_nganhhang`/`nhaphang_nganhhang`), độc lập với domain
// `doanhthu_chinhanh` đã có — không đụng tới báo cáo doanh thu cuối ngày
// hiện tại.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn 2 Nguồn
//      dữ liệu "DSMART16 - Live"/"DSMART16 - Lịch sử" — script này DỪNG
//      LẠI báo lỗi rõ ràng nếu chưa có).
//   2. Đã tạo xong VIEW `V_HCRC_DOANHTHU_NGANHHANG`/`V_HCRC_NHAPHANG_NGANHHANG`
//      trên CSDL `DSMART16` (Live) — xem SQL mẫu đã gửi kèm, hoặc tài liệu
//      báo cáo riêng khi hoàn thiện. Bản 9.68 (theo yêu cầu người dùng —
//      Bán lẻ/Bán buôn + hàng hỏng hủy) — VIEW `V_HCRC_DOANHTHU_NGANHHANG`
//      THÊM 5 cột `DoanhThuBanLe`/`DoanhThuBanBuon`/`LaiGopBanLe`/
//      `LaiGopBanBuon`/`GiaTriHongHuy` (TRANS_CODE 211/212/221/222/318) —
//      GỘP LUÔN hàng hỏng hủy vào domain `doanhthu_nganhhang` này, KHÔNG
//      còn domain `hanghonghuy_nganhhang`/`seedHangHongHuySync.js` riêng
//      nữa (đã xoá file đó — xem "báo cáo doanh thu-nhập hàng theo ngành
//      hàng.md" mục 2/3).
//   3. (TUỲ CHỌN, cho "Cùng kỳ năm trước") — nếu đã có VIEW tương ứng trên
//      `DSMART16_EOM`, script này CŨNG tạo job Lịch sử đọc nguồn đó; CHƯA
//      có thì chỉ tạo 2 job Live, "Cùng kỳ năm trước" tạm trống cho tới
//      khi job Lịch sử được tạo sau (chạy lại script này, không cần sửa gì
//      2 job Live đã có).
//
// Cách dùng:
//   node scripts/seedNganhHangSync.js
//   node scripts/seedNganhHangSync.js --with-history   (khi ĐÃ có VIEW Lịch sử)
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const DOANHTHU_VIEW = 'V_HCRC_DOANHTHU_NGANHHANG';
const NHAPHANG_VIEW = 'V_HCRC_NHAPHANG_NGANHHANG';
const WITH_HISTORY = process.argv.includes('--with-history');

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — chạy "node scripts/seedLdtdHcrcSync.js" trước (tạo sẵn 2 Nguồn dữ liệu DSMART16 Live/Lịch sử).`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

// Đối chiếu VIEW + cột cần dùng với schema THẬT của nguồn — xem chú thích
// đầy đủ ở seedLdtdHcrcSync.js:assertViewReady() (mirror y hệt).
async function assertViewReady(dataSourceId, sourceName, tableName, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some(t => t.schemaName === 'dbo' && t.tableName === tableName);
  if (!exists) {
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước rồi chạy lại script.`);
  }
  const cols = await schemaBrowser.listColumns(dataSourceId, 'dbo', tableName);
  const colNames = new Set(cols.map(c => c.columnName));
  const missing = requiredColumns.filter(c => !colNames.has(c));
  if (missing.length) {
    throw new Error(`VIEW "dbo.${tableName}" trên nguồn "${sourceName}" thiếu cột: ${missing.join(', ')} — đối chiếu lại câu CREATE VIEW.`);
  }
}

async function upsertSyncJob(pool, job) {
  const existing = await pool.request().input('name', sql.NVarChar(200), job.name)
    .query('SELECT Id FROM etl.SyncJobs WHERE Name = @name');
  const dimensionColumnsJson = JSON.stringify(job.dimensionColumns || []);
  const measureColumnsJson = JSON.stringify(job.measureColumns || []);
  if (existing.recordset.length) {
    const id = existing.recordset[0].Id;
    await pool.request()
      .input('id', sql.Int, id)
      .input('dataSourceId', sql.Int, job.dataSourceId)
      .input('sourceSchema', sql.NVarChar(100), 'dbo')
      .input('sourceTable', sql.NVarChar(100), job.sourceTable)
      .input('keyColumn', sql.NVarChar(100), job.keyColumn)
      .input('dateColumn', sql.NVarChar(100), job.dateColumn)
      .input('updatedAtColumn', sql.NVarChar(100), job.dateColumn)
      .input('dimensionColumnsJson', sql.NVarChar(sql.MAX), dimensionColumnsJson)
      .input('measureColumnsJson', sql.NVarChar(sql.MAX), measureColumnsJson)
      .input('targetDomain', sql.VarChar(50), job.targetDomain)
      .input('cronExpression', sql.VarChar(50), job.cronExpression)
      .input('rescanLookbackDays', sql.Int, job.rescanLookbackDays || 0)
      // excludeCurrentMonth (bản mới, xem etl-db/schema.sql cột
      // ExcludeCurrentMonth) — CHỈ job "Lịch sử (DSMART16_EOM)" khai
      // true, job "Live" giữ mặc định false.
      .input('excludeCurrentMonth', sql.Bit, job.excludeCurrentMonth ? 1 : 0)
      .input('strictClosingLag', sql.Bit, job.strictClosingLag ? 1 : 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 1,
          BranchCodeMapType = NULL, IsActive = 1, RescanLookbackDays = @rescanLookbackDays,
          ExcludeCurrentMonth = @excludeCurrentMonth, StrictClosingLag = @strictClosingLag
        WHERE Id = @id
      `);
    console.log(`↻ Đã cập nhật job "${job.name}" (Id ${id}).`);
    return id;
  }
  const result = await pool.request()
    .input('name', sql.NVarChar(200), job.name)
    .input('dataSourceId', sql.Int, job.dataSourceId)
    .input('sourceSchema', sql.NVarChar(100), 'dbo')
    .input('sourceTable', sql.NVarChar(100), job.sourceTable)
    .input('keyColumn', sql.NVarChar(100), job.keyColumn)
    .input('dateColumn', sql.NVarChar(100), job.dateColumn)
    .input('updatedAtColumn', sql.NVarChar(100), job.dateColumn)
    .input('dimensionColumnsJson', sql.NVarChar(sql.MAX), dimensionColumnsJson)
    .input('measureColumnsJson', sql.NVarChar(sql.MAX), measureColumnsJson)
    .input('targetDomain', sql.VarChar(50), job.targetDomain)
    .input('cronExpression', sql.VarChar(50), job.cronExpression)
    .input('rescanLookbackDays', sql.Int, job.rescanLookbackDays || 0)
    .input('excludeCurrentMonth', sql.Bit, job.excludeCurrentMonth ? 1 : 0)
    .input('strictClosingLag', sql.Bit, job.strictClosingLag ? 1 : 0)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, RescanLookbackDays,
        ExcludeCurrentMonth, StrictClosingLag
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 1, @rescanLookbackDays,
        @excludeCurrentMonth, @strictClosingLag
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');

  const jobs = [
    {
      name: 'Doanh thu theo ngành hàng - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
      sourceTable: DOANHTHU_VIEW, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: ['STK_ID', 'DEPT_ID', 'TenNganhHang'],
      // Bản 9.68 (theo yêu cầu người dùng — Bán lẻ/Bán buôn + hàng hỏng
      // hủy) — thêm 5 cột MỚI vào VIEW (xem "báo cáo doanh thu-nhập hàng
      // theo ngành hàng.md" mục 2), GỘP LUÔN vào domain doanhthu_nganhhang
      // đã có — KHÔNG tạo domain/job riêng nữa (loại bỏ domain
      // hanghonghuy_nganhhang/seedHangHongHuySync.js cũ, vì hàng hỏng hủy
      // giờ CÙNG nguồn STRANS/STK_ID với doanh thu, không cần tách job).
      measureColumns: ['SoLuongBan', 'DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon', 'LaiGop', 'LaiGopBanLe', 'LaiGopBanBuon', 'GiaTriHongHuy'],
      targetDomain: 'doanhthu_nganhhang', cronExpression: '*/15 * * * *',
      // rescanLookbackDays=7 (bản mới, mirror seedLdtdHcrcSync.js —
      // doanhthu_chinhanh — xem chú thích đầy đủ ở etl-db/schema.sql cột
      // ExcludeCurrentMonth) — job Live cũng cần TỰ quét lại vài ngày gần
      // nhất, vì giờ job "Lịch sử" KHÔNG còn được phép sửa dữ liệu tháng
      // đang mở nữa (ExcludeCurrentMonth bên dưới) — thiếu cờ này job
      // Live sẽ KHÔNG BAO GIỜ bắt được điều chỉnh/huỷ giao dịch muộn cho
      // ngày vừa qua (xác nhận LỖI THẬT — ngày 8/12/2026 chỉ được ghi
      // ĐÚNG 1 LẦN lúc 00:52 ngày 9, không bao giờ cập nhật lại).
      rescanLookbackDays: 7
    },
    {
      name: 'Nhập hàng theo ngành hàng - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
      sourceTable: NHAPHANG_VIEW, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: ['STK_ID', 'DEPT_ID', 'TenNganhHang'],
      // SoLuongNhap133/GiaTriNhap133/SoLuongNhap333/GiaTriNhap333 (bản
      // 11.74, theo yêu cầu người dùng — "nghiệp vụ báo bị lệch số",
      // "có cột thể hiện giao dịch 133 và 333") — VIEW nguồn mở rộng
      // TRANS_CODE IN ('133','333') (trước đó chỉ '333') + thêm 4 measure
      // tách riêng, xem "báo cáo doanh thu-nhập hàng theo ngành hàng.md".
      // SoLuongTraMuaRieng/GiaTriTraMuaRieng/SoLuongTraMuaChung/
      // GiaTriTraMuaChung (bản 11.88, theo yêu cầu người dùng — "tổng giá
      // trị bạn lấy hai giao dịch (133+333) - (114,115,314,315)") — VIEW
      // nguồn mở rộng thêm 4 mã trả lại, TRỪ TRỰC TIẾP vào
      // SoLuongNhap/GiaTriNhap + thêm 4 measure breakdown mới.
      // SoLuongNhap317/GiaTriNhap317 (bản 14.11, theo yêu cầu người dùng
      // — "cho thêm giao dịch 317 là lấy các mã hàng có giá khuyến mại 0
      // đồng") — VIEW nguồn mở rộng TRANS_CODE IN (...,'317'), CỘNG DƯƠNG
      // vào SoLuongNhap/GiaTriNhap giống 133/333 (không có mã trả lại
      // riêng cho 317).
      measureColumns: ['SoLuongNhap', 'GiaTriNhap', 'SoLuongNhap133', 'GiaTriNhap133', 'SoLuongNhap333', 'GiaTriNhap333', 'SoLuongNhap317', 'GiaTriNhap317', 'SoLuongTraMuaRieng', 'GiaTriTraMuaRieng', 'SoLuongTraMuaChung', 'GiaTriTraMuaChung'],
      targetDomain: 'nhaphang_nganhhang', cronExpression: '*/15 * * * *',
      // rescanLookbackDays=7 (bản mới) — xem chú thích ở job "Doanh thu
      // theo ngành hàng - Live" phía trên, cùng lý do.
      rescanLookbackDays: 7
    }
  ];

  if (WITH_HISTORY) {
    const eomId = await findDataSourceId(pool, 'DSMART16 - Lịch sử');
    jobs.push(
      {
        name: 'Doanh thu theo ngành hàng - Lịch sử (DSMART16_EOM)', dataSourceId: eomId, sourceName: 'DSMART16 - Lịch sử',
        sourceTable: DOANHTHU_VIEW, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
        dimensionColumns: ['STK_ID', 'DEPT_ID', 'TenNganhHang'],
        measureColumns: ['SoLuongBan', 'DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon', 'LaiGop', 'LaiGopBanLe', 'LaiGopBanBuon', 'GiaTriHongHuy'],
        targetDomain: 'doanhthu_nganhhang', cronExpression: '0 3 * * *',
        // RescanLookbackDays=40 (bản 10.38, theo yêu cầu người dùng — dữ
        // liệu đã chuyển sang DSMART16_EOM cuối tháng VẪN có thể bị sửa
        // sau đó — sửa ngày quá khứ/sửa đơn/huỷ đơn — xem chú thích đầy
        // đủ ở seedLdtdHcrcSync.js) — quét lại ~40 ngày gần nhất MỖI ĐÊM
        // (job này đã chạy sẵn 1 lần/ngày lúc 3h sáng), đủ phủ TRỌN tháng
        // vừa đóng + vài ngày đầu tháng mới, không cần chờ tới đầu tháng
        // mới "nhớ" chạy tay — tự động bắt kịp dần theo thời gian.
        //
        // excludeCurrentMonth=true (bản mới — xem chú thích đầy đủ ở
        // etl-db/schema.sql cột ExcludeCurrentMonth) — job này KHÔNG BAO
        // GIỜ được ghi dữ liệu của THÁNG ĐANG MỞ nữa (CSDL DSMART16_EOM
        // chưa chắc mirror đầy đủ cho tháng chưa đóng sổ — LỖI THẬT xác
        // nhận qua SQL thật, thiếu ~1,35 tỷ cho 3 ngày đầu tháng 12/2026)
        // — job "Live" ở trên (rescanLookbackDays=7) giờ lo phần này.
        rescanLookbackDays: 40, excludeCurrentMonth: true
      },
      {
        name: 'Nhập hàng theo ngành hàng - Lịch sử (DSMART16_EOM)', dataSourceId: eomId, sourceName: 'DSMART16 - Lịch sử',
        sourceTable: NHAPHANG_VIEW, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
        dimensionColumns: ['STK_ID', 'DEPT_ID', 'TenNganhHang'],
        // Measure mới bản 11.74/11.88 — xem chú thích đầy đủ ở job "Live" trên.
        measureColumns: ['SoLuongNhap', 'GiaTriNhap', 'SoLuongNhap133', 'GiaTriNhap133', 'SoLuongNhap333', 'GiaTriNhap333', 'SoLuongNhap317', 'GiaTriNhap317', 'SoLuongTraMuaRieng', 'GiaTriTraMuaRieng', 'SoLuongTraMuaChung', 'GiaTriTraMuaChung'],
        targetDomain: 'nhaphang_nganhhang', cronExpression: '0 3 * * *', rescanLookbackDays: 40,
        // excludeCurrentMonth=true — cùng lý do job "Doanh thu theo ngành
        // hàng - Lịch sử" phía trên.
        excludeCurrentMonth: true
      }
    );
  }

  // Kiểm tra ĐỦ mọi job trước khi ghi bất kỳ job nào — không lỡ tạo nửa vời.
  for (const job of jobs) {
    const requiredColumns = [job.keyColumn, job.dateColumn, ...job.dimensionColumns, ...job.measureColumns];
    try {
      await assertViewReady(job.dataSourceId, job.sourceName, job.sourceTable, requiredColumns);
    } catch (err) {
      console.error(`⛔ ${err.message}`);
      process.exit(1);
      return;
    }
  }
  for (const job of jobs) {
    await upsertSyncJob(pool, job);
  }

  console.log('');
  console.log(`✅ Xong — ${jobs.length} job đồng bộ "theo ngành hàng" đã sẵn sàng.`);
  if (!WITH_HISTORY) {
    console.log('ℹ️  Chưa tạo job Lịch sử (DSMART16_EOM) — "Cùng kỳ năm trước" tạm trống. Tạo xong VIEW Lịch sử rồi chạy lại: node scripts/seedNganhHangSync.js --with-history');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
