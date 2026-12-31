// scripts/seedDonHangSkuCaoGiaTriSync.js — Tạo/CẬP NHẬT idempotent job đồng
// bộ domain `donhang_sku_caogiatri` (Live DSMART16 + tuỳ chọn Lịch sử
// DSMART16_EOM) — nguồn dữ liệu cho tính năng "B2B trong lẻ" của báo cáo
// "Doanh thu MTD theo kế hoạch" (bản mới, theo yêu cầu người dùng — xem
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
// cao (Script A+B, DSMART16 + DSMART16_EOM).sql" và
// rp-server/lib/b2bTrongLeSkus.js).
//
// ĐÚNG mẫu scripts/seedDoanhThuSkuNganhHangSync.js (--with-history) —
// KeyColumn='MaThucThe' (= STK_ID + '_' + SKU_ID + '_' + NGÀY + '_' +
// TRANS_NUM, VIEW tự tính sẵn — CẢ NGÀY, không chỉ TRANS_NUM, xem chú
// thích đầy đủ ở VIEW nguồn).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong scripts/seedLdtdHcrcSync.js ít nhất 1 lần (cần sẵn
//      Nguồn dữ liệu "DSMART16 - Live"/"DSMART16 - Lịch sử").
//   2. Đã chạy Script A (VIEW Live) trong file SQL nêu trên.
//   3. (TUỲ CHỌN, cho "Cùng kỳ năm trước"/M-1) — đã chạy Script B (VIEW
//      Lịch sử, CÙNG file) — chưa có thì chỉ tạo job Live, chạy lại kèm
//      --with-history sau khi có Script B.
//
// Cách dùng:
//   node scripts/seedDonHangSkuCaoGiaTriSync.js
//   node scripts/seedDonHangSkuCaoGiaTriSync.js --with-history   (khi ĐÃ có VIEW Lịch sử)
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'V_HCRC_DONHANG_SKU_CAOGIATRI';
const TARGET_DOMAIN = 'donhang_sku_caogiatri';
const WITH_HISTORY = process.argv.includes('--with-history');

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — chạy "node scripts/seedLdtdHcrcSync.js" trước.`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

async function assertViewReady(dataSourceId, sourceName, tableName, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some(t => t.schemaName === 'dbo' && t.tableName === tableName);
  if (!exists) {
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị cao (Script A+B, DSMART16 + DSMART16_EOM).sql") rồi chạy lại script.`);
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
      .input('excludeCurrentMonth', sql.Bit, job.excludeCurrentMonth ? 1 : 0)
      .input('strictClosingLag', sql.Bit, job.strictClosingLag ? 1 : 0)
      .input('chunkWindowDays', sql.Int, job.chunkWindowDays || 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 1, IsActive = 1,
          RescanLookbackDays = @rescanLookbackDays, ExcludeCurrentMonth = @excludeCurrentMonth,
          StrictClosingLag = @strictClosingLag, ChunkWindowDays = @chunkWindowDays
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
    .input('chunkWindowDays', sql.Int, job.chunkWindowDays || 0)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, RescanLookbackDays,
        ExcludeCurrentMonth, StrictClosingLag, ChunkWindowDays
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 1, @rescanLookbackDays,
        @excludeCurrentMonth, @strictClosingLag, @chunkWindowDays
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

// MaHangHienThi (SỬA LỖI THẬT bản mới — VIEW gốc thiếu cột này, xem chú
// thích đầy đủ ở "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn
// hàng SKU giá trị cao...sql") = SKU_CODE, KHÁC HẲN MaHang (=SKU_ID) —
// etl.B2BTrongLeSkus.MaHang (66 mã người dùng khai) là SKU_CODE, PHẢI
// khớp qua cột NÀY (xem rp-server/lib/doanhThuMtdKeHoachRunner.js:fetchB2BTrongLeByMaDiem()).
// TenHang/SoBill (bản 14.6, phục vụ sheet "Mã hàng B2B trong bán lẻ" mới
// — xem bc-doanhthu-mtd-ke-hoach.md) = FULL_NAME_U/TRANS_NUM, ĐÃ THÊM
// vào VIEW gốc ở cùng bản — xem file VIEW trên.
const DIMENSION_COLUMNS = ['STK_ID', 'MaHang', 'MaHangHienThi', 'TenHang', 'SoBill'];
// AmountSoNguong (bản mới) = AMOUNT CHƯA gồm SURPLUS — ĐỂ RIÊNG dùng so
// với GiaTriDieuKien (etl.B2BTrongLeSkus, ngưỡng RIÊNG từng mã hàng) ở
// tầng rp-server — xem lib/doanhThuMtdKeHoachRunner.js:fetchB2BTrongLeByMaDiem().
// SoLuong (bản 14.6) = SUM(QTY) của đúng đơn hàng đó — phục vụ sheet
// "Mã hàng B2B trong bán lẻ" mới.
// LaiGop (bản 18.0) = SURPLUS, cho cột "Lãi gộp B2B trong bán lẻ" của 4 báo cáo doanh thu theo ngành hàng.
const MEASURE_COLUMNS = ['GiaTriDonHang', 'AmountSoNguong', 'SoLuong', 'LaiGop'];

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');

  const jobs = [
    {
      name: 'Đơn hàng SKU giá trị cao - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
      sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: DIMENSION_COLUMNS, measureColumns: MEASURE_COLUMNS,
      targetDomain: TARGET_DOMAIN, cronExpression: '*/15 * * * *',
      // rescanLookbackDays=7 (bản mới — xem chú thích đầy đủ ở
      // etl-db/schema.sql cột ExcludeCurrentMonth) — job "Lịch sử" bên
      // dưới KHÔNG còn được sửa dữ liệu tháng đang mở nữa.
      rescanLookbackDays: 7
    }
  ];

  if (WITH_HISTORY) {
    const eomId = await findDataSourceId(pool, 'DSMART16 - Lịch sử');
    jobs.push({
      name: 'Đơn hàng SKU giá trị cao - Lịch sử (DSMART16_EOM)', dataSourceId: eomId, sourceName: 'DSMART16 - Lịch sử',
      sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
      dimensionColumns: DIMENSION_COLUMNS, measureColumns: MEASURE_COLUMNS,
      targetDomain: TARGET_DOMAIN, cronExpression: '0 3 * * *',
      // rescanLookbackDays=40 — mirror đúng job "Lịch sử" của
      // seedDoanhThuSkuNganhHangSync.js.
      // excludeCurrentMonth=true (bản mới) — job "Live" ở trên
      // (rescanLookbackDays=7) giờ lo phần tháng đang mở.
      // chunkWindowDays=7 (SỬA LỖI THẬT production, bản mới — job này bị
      // BỎ SÓT khi tạo, khác hẳn job "Lịch sử" tương đương của
      // seedDoanhThuSkuNganhHangSync.js đã có ChunkWindowDays=7 từ trước)
      // — xem chú thích đầy đủ ở etl/jobs/runSync.js:stillDeepInHistory.
      // THIẾU cột này khiến job coi MỖI lượt chạy là 1 cửa sổ KHÔNG GIỚI
      // HẠN TRÊN (quét thẳng từ watermark tới đầu tháng hiện tại, có thể
      // là TOÀN BỘ hàng chục năm lịch sử) — watermark CHỈ tiến đúng bằng
      // max(UpdatedAtColumn) THẬT SỰ tìm thấy trong dữ liệu nguồn của lượt
      // chạy đó, nên nếu nguồn không có dữ liệu rải đều/liên tục (hoặc lượt
      // chạy bị ngắt giữa chừng trước khi quét hết cửa sổ khổng lồ) thì
      // watermark không tiến được đúng như kỳ vọng. ChunkWindowDays=7 giúp
      // job tiến đều từng cửa sổ 7 ngày/lượt, mirror đúng domain
      // doanhthu_sku_nganhhang.
      rescanLookbackDays: 40, excludeCurrentMonth: true, chunkWindowDays: 7
    });
  }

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
  console.log(`✅ Xong — ${jobs.length} job đồng bộ "Đơn hàng SKU giá trị cao" đã sẵn sàng.`);
  if (!WITH_HISTORY) {
    console.log('ℹ️  Chưa tạo job Lịch sử (DSMART16_EOM) — "(M-1)"/"(Y-1)" của khối B2B trong lẻ tạm trống. Tạo xong Script B rồi chạy lại: node scripts/seedDonHangSkuCaoGiaTriSync.js --with-history');
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
