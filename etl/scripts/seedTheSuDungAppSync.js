// scripts/seedTheSuDungAppSync.js — Tạo/CẬP NHẬT idempotent job đồng bộ
// "Thẻ sử dụng App - Live (Loyalty_SYNC)" (bản 12.34, theo yêu cầu người
// dùng — sheet "So sánh Thẻ/App/Vãng lai" của "Báo cáo chân dung khách
// hàng") — đọc VIEW `vw_HCRC_TheSuDungApp` (xem "deploy/VIEW BRSERV-DBTG
// (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql"), ghi
// vào domain MỚI `the_su_dung_app` — mirror ĐÚNG mẫu seedTheKhachHangSync.js
// (cùng kiểu SNAPSHOT/ForceSinglePassExtract).
//
// KHÁC seedTheKhachHangSync.js — nguồn là MÁY CHỦ KHÁC HẲN DSMART16 (xem
// chú thích đầu file VIEW) — ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã tạo VIEW `vw_HCRC_TheSuDungApp` trên CSDL `Loyalty_SYNC`
//      (`BRSERV-DBTG`) — xem file .sql nói trên.
//   2. Đã tạo SẴN 1 "Nguồn dữ liệu" tên ĐÚNG (xem DATA_SOURCE_NAME bên
//      dưới) ở etl-admin → "Nguồn dữ liệu" → "Thêm" → trỏ máy chủ
//      `BRSERV-DBTG`, CSDL `Loyalty_SYNC` (tài khoản chỉ cần quyền SELECT)
//      — script này KHÔNG tự tạo Nguồn dữ liệu (cần thông tin kết nối thật
//      do người quản trị nhập qua giao diện, không có trong code).
//
// Cách dùng:
//   node scripts/seedTheSuDungAppSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_HCRC_TheSuDungApp';
const DOMAIN = 'the_su_dung_app';
// Tên Nguồn dữ liệu ĐÚNG như bc-chan-dung-khach-hang.md hướng dẫn tạo ở
// etl-admin — đổi ở ĐÂY nếu người quản trị đặt tên khác lúc tạo.
const DATA_SOURCE_NAME = 'BRSERV-DBTG - Loyalty_SYNC';

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — vào etl-admin → "Nguồn dữ liệu" → "Thêm" tạo trước (trỏ máy chủ BRSERV-DBTG, CSDL Loyalty_SYNC), đúng TÊN này, rồi chạy lại script.`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

async function assertViewReady(dataSourceId, sourceName, tableName, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some(t => t.schemaName === 'dbo' && t.tableName === tableName);
  if (!exists) {
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước (xem "deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql") rồi chạy lại script.`);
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
      .input('targetDomain', sql.VarChar(50), job.targetDomain)
      .input('cronExpression', sql.VarChar(50), job.cronExpression)
      .input('forceSinglePassExtract', sql.Bit, job.forceSinglePassExtract ? 1 : 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = '[]',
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
        @dimensionColumnsJson, '[]', @targetDomain, @cronExpression, 0, @forceSinglePassExtract
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

async function main() {
  const pool = await getPool('ADMIN');
  const dataSourceId = await findDataSourceId(pool, DATA_SOURCE_NAME);

  const job = {
    name: 'Thẻ sử dụng App - Live (Loyalty_SYNC)', dataSourceId, sourceName: DATA_SOURCE_NAME,
    sourceTable: VIEW_NAME, keyColumn: 'CardId', dateColumn: 'EventDate',
    dimensionColumns: ['DaSuDungApp'],
    targetDomain: DOMAIN,
    // Hàng giờ — bảng nguồn CRM_CSCARD ghi sự kiện gần-thực-thời
    // (new_card/confirm_card lúc khách đăng ký app), không cần nhanh như domain giao
    // dịch (*/15 phút) nhưng cũng không nên để hàng tuần như the_khach_hang
    // (đăng ký app là hành động người dùng chủ động, muốn thấy phản ánh
    // vào báo cáo tương đối sớm).
    cronExpression: '0 * * * *',
    forceSinglePassExtract: true
  };

  const requiredColumns = [job.keyColumn, job.dateColumn, ...job.dimensionColumns];
  try {
    await assertViewReady(job.dataSourceId, job.sourceName, job.sourceTable, requiredColumns);
  } catch (err) {
    console.error(`⛔ ${err.message}`);
    process.exit(1);
    return;
  }
  await upsertSyncJob(pool, job);

  console.log('');
  console.log('✅ Xong — job đồng bộ "Thẻ sử dụng App" đã sẵn sàng.');
  console.log('   Sheet "So sánh Thẻ/App/Vãng lai" (báo cáo "Chân dung khách hàng") sẽ');
  console.log('   tự đọc được nhóm "Dùng App" sau lượt đồng bộ ĐẦU TIÊN của job này.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
