// scripts/seedDoanhThuSkuNganhHangSync.js — Tạo/CẬP NHẬT idempotent job đồng
// bộ (Doanh thu theo Mã hàng-Ngành hàng, Live DSMART16) cho báo cáo MỚI
// "Doanh thu theo ngành hàng (HCRC) - theo mã hàng"/"(LDTD) - theo mã hàng"
// (bản 10.41, theo yêu cầu người dùng — 2 báo cáo "Doanh thu theo ngành
// hàng" hiện có KHÔNG lọc được theo Mã hàng vì VIEW nguồn CỘNG GỘP SẴN
// theo (siêu thị, ngành hàng, ngày) — tạo domain/VIEW MỚI HOÀN TOÀN, giữ
// lại TỪNG MÃ HÀNG 1 dòng riêng, KHÔNG đụng domain/VIEW `doanhthu_nganhhang`
// đã có, zero rủi ro cho 2 báo cáo hiện tại).
//
// Tái dùng NGUYÊN VẸN "Nguồn dữ liệu" "DSMART16 - Live" đã có sẵn từ
// seedLdtdHcrcSync.js — KHÔNG tạo nguồn dữ liệu mới.
//
// Bản 10.40/10.41 CHỈ làm "Phase 1 — hệ gốc/trung tâm" (domain
// `doanhthu_sku_nganhhang`, đọc DSMART16 trung tâm) — CHƯA làm bản "Lịch
// sử (DSMART16_EOM)" ở bản đó.
//
// SỬA bản 12.27 (theo yêu cầu người dùng, phát hiện qua Push Sale — cột
// "Y-1" trống hoàn toàn) — THÊM cờ `--with-history`, mirror ĐÚNG
// seedNganhHangSync.js --with-history: tạo THÊM 1 job đọc "DSMART16 -
// Lịch sử" (VIEW tương đương trên DSMART16_EOM — xem Script B ở file SQL
// dưới đây), CÙNG TargetDomain `doanhthu_sku_nganhhang` với job Live (dữ
// liệu gộp chung vào CÙNG domain, job Live lo gần đây, job Lịch sử lo xa
// — không đụng gì tới job Live đã có). "(Thành viên)" vẫn CHƯA làm ở bản
// này.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live"/"DSMART16 - Lịch sử" — script này DỪNG LẠI
//      báo lỗi rõ ràng nếu chưa có).
//   2. Đã tạo xong VIEW `V_HCRC_DOANHTHU_SKU_NGANHHANG` trên CSDL
//      `DSMART16` — xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
//      Doanh thu theo Mã hàng-Ngành hàng (Script A+B, DSMART16 +
//      DSMART16_EOM).sql" (Script A).
//   3. (TUỲ CHỌN, cho "Cùng kỳ năm trước") — đã chạy Script B (CÙNG file
//      trên) trên CSDL `DSMART16_EOM` — chưa có thì chỉ tạo job Live,
//      "Cùng kỳ năm trước" tạm trống cho tới khi chạy lại script này kèm
//      `--with-history`.
//
// Cách dùng:
//   node scripts/seedDoanhThuSkuNganhHangSync.js
//   node scripts/seedDoanhThuSkuNganhHangSync.js --with-history   (khi ĐÃ có VIEW Lịch sử)
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'V_HCRC_DOANHTHU_SKU_NGANHHANG';
const TARGET_DOMAIN = 'doanhthu_sku_nganhhang';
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

// Đối chiếu VIEW + cột cần dùng với schema THẬT của nguồn — mirror
// seedNganhHangSync.js:assertViewReady().
async function assertViewReady(dataSourceId, sourceName, tableName, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some(t => t.schemaName === 'dbo' && t.tableName === tableName);
  if (!exists) {
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng (Script A+B, DSMART16 + DSMART16_EOM).sql") rồi chạy lại script.`);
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
  const dimensionColumnsJson = JSON.stringify(job.dimensionColumns);
  const measureColumnsJson = JSON.stringify(job.measureColumns);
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
      .input('chunkWindowDays', sql.Int, job.chunkWindowDays || 0)
      .input('excludeCurrentMonth', sql.Bit, job.excludeCurrentMonth ? 1 : 0)
      .input('strictClosingLag', sql.Bit, job.strictClosingLag ? 1 : 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 1, IsActive = 1,
          RescanLookbackDays = @rescanLookbackDays, ChunkWindowDays = @chunkWindowDays,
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
    .input('chunkWindowDays', sql.Int, job.chunkWindowDays || 0)
    .input('excludeCurrentMonth', sql.Bit, job.excludeCurrentMonth ? 1 : 0)
    .input('strictClosingLag', sql.Bit, job.strictClosingLag ? 1 : 0)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, RescanLookbackDays, ChunkWindowDays,
        ExcludeCurrentMonth, StrictClosingLag
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 1, @rescanLookbackDays, @chunkWindowDays,
        @excludeCurrentMonth, @strictClosingLag
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

const DIMENSION_COLUMNS = ['STK_ID', 'MaHang', 'MaHangHienThi', 'TenHang', 'MaNganhHang', 'TenNganhHang'];
// SoLuongBanLe (bản 11.65, theo yêu cầu người dùng — "mẫu báo cáo
// marketing loại trừ bán buôn, chỉ bán lẻ") — thêm vào measureColumns,
// dùng cho "BRG Weekly Post" (xem lib/brgWeeklyPostCore.js:fetchActualSales()).
const MEASURE_COLUMNS = ['SoLuongBan', 'SoLuongBanLe', 'DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon', 'LaiGop', 'LaiGopBanLe', 'LaiGopBanBuon', 'GiaTriHongHuy'];

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');

  const jobs = [
    {
      name: 'Doanh thu theo Mã hàng-Ngành hàng - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
      sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: DIMENSION_COLUMNS, measureColumns: MEASURE_COLUMNS,
      targetDomain: TARGET_DOMAIN, cronExpression: '*/15 * * * *',
      // rescanLookbackDays=7 (bản mới — mirror seedNganhHangSync.js, xem
      // chú thích đầy đủ ở etl-db/schema.sql cột ExcludeCurrentMonth) —
      // job "Lịch sử" bên dưới KHÔNG còn được sửa dữ liệu tháng đang mở
      // nữa, job Live phải tự quét lại vài ngày gần nhất để bắt điều
      // chỉnh/huỷ giao dịch muộn (nguồn Push Sale đọc domain này).
      rescanLookbackDays: 7
    }
  ];

  if (WITH_HISTORY) {
    const eomId = await findDataSourceId(pool, 'DSMART16 - Lịch sử');
    jobs.push({
      name: 'Doanh thu theo Mã hàng-Ngành hàng - Lịch sử (DSMART16_EOM)', dataSourceId: eomId, sourceName: 'DSMART16 - Lịch sử',
      sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: DIMENSION_COLUMNS, measureColumns: MEASURE_COLUMNS,
      targetDomain: TARGET_DOMAIN, cronExpression: '0 3 * * *',
      // RescanLookbackDays=40 — mirror ĐÚNG job "Lịch sử" của
      // seedNganhHangSync.js (xem chú thích đầy đủ ở đó): dữ liệu đã
      // chuyển sang DSMART16_EOM cuối tháng vẫn có thể bị sửa sau đó, quét
      // lại ~40 ngày gần nhất mỗi đêm để tự bắt kịp dần.
      rescanLookbackDays: 40,
      // ChunkWindowDays=30 (bản mới — SỬA LỖI THẬT, xem chú thích đầy đủ ở
      // etl-db/schema.sql) — job NÀY cụ thể là job đã gặp sự cố thật đứng
      // yên ở watermark 2020-04-02 nhiều ngày liền, KHÔNG job "Lịch sử"
      // nào khác (seedNganhHangSync.js không đổi, vẫn ChunkWindowDays=0
      // mặc định) — chia việc quét ~93 tháng còn lại thành nhiều khung
      // ngày để mỗi câu truy vấn chỉ cần sắp xếp 1 khoảng ngày hẹp, thay
      // vì "từ watermark tới vô hạn" quá nặng không hoàn thành nổi dù 1 lô.
      //
      // chunkWindowDays=7 (GIẢM từ 30 — SỬA LỖI THẬT production cùng
      // ngày: domain NÀY có khối lượng dòng/ngày lớn hơn hẳn các domain
      // "Lịch sử" khác — vd theo MÃ HÀNG + ngành hàng, không chỉ ngành
      // hàng — nên dù đã chunking, khung 30 ngày vẫn liên tục gặp
      // ECONNRESET ở offset cao trước khi hoàn thành 1 khung; 7 ngày đủ
      // nhỏ để luôn hoàn thành) — ĐÃ áp dụng trực tiếp trên production qua
      // `UPDATE etl.SyncJobs SET ChunkWindowDays = 7 WHERE Id = 115`, SỬA
      // LẠI Ở ĐÂY cho khớp (seed script trước đó CHƯA cập nhật theo, dù
      // production đã đổi — chạy lại script này trên 1 server MỚI sẽ ra
      // đúng giá trị đã xác nhận hoạt động tốt, không phải giá trị 30 cũ
      // từng gây lỗi).
      chunkWindowDays: 7,
      // excludeCurrentMonth=true (bản mới — xem chú thích đầy đủ ở
      // etl-db/schema.sql cột này) — job này KHÔNG BAO GIỜ được ghi dữ
      // liệu của THÁNG ĐANG MỞ nữa (job Live ở trên, rescanLookbackDays=7,
      // giờ lo phần này) — KHÔNG ảnh hưởng mục đích chính của job (bắt
      // kịp LỊCH SỬ nhiều năm cho "Cùng kỳ năm trước"/"M-1") — tự dừng
      // đúng ở đầu tháng hiện tại, tự tiếp tục khi tháng đó đóng sổ.
      excludeCurrentMonth: true
    });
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
  console.log(`✅ Xong — ${jobs.length} job đồng bộ "Doanh thu theo Mã hàng-Ngành hàng" đã sẵn sàng.`);
  if (!WITH_HISTORY) {
    console.log('ℹ️  Chưa tạo job Lịch sử (DSMART16_EOM) — "Cùng kỳ năm trước" (Y-1) tạm trống. Tạo xong Script B rồi chạy lại: node scripts/seedDoanhThuSkuNganhHangSync.js --with-history');
  }
  console.log('   Chạy tiếp "node scripts/seedDoanhThuSkuNganhHangReports.js" (thư mục rp-server/) để tạo 2 báo cáo.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
