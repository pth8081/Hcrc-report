// scripts/seedTheKhachHangSync.js — Tạo/CẬP NHẬT idempotent job đồng bộ
// "Thẻ khách hàng - Live (DSMART16)" (bản 12.8, theo yêu cầu người dùng —
// "Báo cáo chân dung khách hàng", NỀN TẢNG tra cứu Mã thẻ -> Mã khách
// hàng/Tên/SĐT) — đọc VIEW `vw_TheKhachHang` (xem "deploy/VIEW DSMART16
// (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql"),
// ghi vào domain MỚI `the_khach_hang`.
//
// SNAPSHOT (EventDate = GETDATE() cho MỌI dòng, KeepHistory=0) — mirror
// ĐÚNG mẫu seedPmhTrangThaiMaHangSync.js (domain pmh_trangthai_makho).
//
// ForceSinglePassExtract=true (BẮT BUỘC — domain pmh_trangthai_makho đã
// gặp lỗi THẬT nếu thiếu cờ này ở quy mô tương tự, xem chú thích đầy đủ ở
// seedPmhTrangThaiMaHangSync.js/etl/jobs/runSync.js): VIEW ~1 triệu+ dòng,
// OFFSET/FETCH phân lô sẽ phải SẮP LẠI TOÀN BỘ kết quả mỗi lô — cực chậm.
// ForceSinglePassExtract đọc nguồn 1 LẦN DUY NHẤT, chỉ chia lô ở Node lúc
// ghi.
//
// CRON HÀNG TUẦN (KHÁC "4 giờ/lần" của pmh_trangthai_makho) — quy mô ~1
// triệu dòng LỚN HƠN HẲN mức "vài trăm nghìn" mà ForceSinglePassExtract
// vốn nhắm tới (xem chú thích đầu hàm trong etl/jobs/runSync.js) — quét
// lại MỖI 4 GIỜ sẽ tốn tải nguồn không cần thiết, trong khi ánh xạ Mã thẻ
// -> Mã khách hàng/Tên/SĐT RẤT ÍT ĐỔI (chỉ đổi khi có thẻ/khách hàng mới
// hoặc admin sửa thông tin liên hệ) — hàng tuần là đủ, báo cáo "Chân dung
// khách hàng" không cần dữ liệu khách hàng mới trong vòng vài giờ.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live").
//   2. Đã tạo xong VIEW `vw_TheKhachHang` trên CSDL `DSMART16`.
//
// Cách dùng:
//   node scripts/seedTheKhachHangSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_TheKhachHang';
const DOMAIN = 'the_khach_hang';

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
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước rồi chạy lại script (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql").`);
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
      .input('forceSinglePassExtract', sql.Bit, job.forceSinglePassExtract ? 1 : 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 0,
          BranchCodeMapType = NULL, IsActive = 1, ForceSinglePassExtract = @forceSinglePassExtract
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
    .input('forceSinglePassExtract', sql.Bit, job.forceSinglePassExtract ? 1 : 0)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, ForceSinglePassExtract
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 0, @forceSinglePassExtract
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');

  const job = {
    name: 'Thẻ khách hàng - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
    sourceTable: VIEW_NAME, keyColumn: 'CardId', dateColumn: 'EventDate',
    dimensionColumns: ['CustId', 'TenKhachHang', 'SoDienThoai'],
    measureColumns: [],
    targetDomain: DOMAIN,
    // '20 4 * * 0' — Chủ nhật 4h20 sáng, 1 lần/tuần — xem chú thích đầu
    // file lý do KHÔNG dùng "4 giờ/lần" như domain pmh_trangthai_makho.
    cronExpression: '20 4 * * 0',
    forceSinglePassExtract: true
  };

  const requiredColumns = [job.keyColumn, job.dateColumn, ...job.dimensionColumns, ...job.measureColumns];
  try {
    await assertViewReady(job.dataSourceId, job.sourceName, job.sourceTable, requiredColumns);
  } catch (err) {
    console.error(`⛔ ${err.message}`);
    process.exit(1);
    return;
  }
  await upsertSyncJob(pool, job);

  console.log('');
  console.log('✅ Xong — job đồng bộ (the_khach_hang) đã sẵn sàng.');
  console.log('   Lần chạy ĐẦU TIÊN quét ~500 nghìn+ dòng CRD_INFO/CUSTOMER — có thể mất');
  console.log('   vài phút, theo dõi ở etl-admin → Đồng bộ.');
  console.log('   Tiếp theo: node scripts/seedKhachHangGiaoDichSync.js (etl/scripts/).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
