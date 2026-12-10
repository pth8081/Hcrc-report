// scripts/seedKhachHangGiaoDichHistorySync.js — Tạo/CẬP NHẬT idempotent
// "Nguồn dữ liệu" DSMART16_EOM (dùng lại nếu đã có) + job đồng bộ "Lịch
// sử" (domain `khach_hang_giao_dich`, CÙNG TargetDomain với job "Live" của
// scripts/seedKhachHangGiaoDichSync.js) — bản 12.8, theo yêu cầu người
// dùng ("Báo cáo chân dung khách hàng") — mirror ĐÚNG mẫu
// seedVoucherThuHoiHistorySync.js (CÙNG lớp vấn đề: STRANS Live chỉ giữ
// giao dịch gần đây, dữ liệu cũ hơn nằm ở DSMART16_EOM qua các bảng
// STRANS_YYYYMM/STRANS_EOM).
//
// ⚠️ LẦN CHẠY ĐẦU TIÊN SẼ QUÉT TOÀN BỘ LỊCH SỬ GIAO DỊCH GẮN THẺ THÀNH
// VIÊN — có thể mất NHIỀU GIỜ tuỳ quy mô ~93 bảng STRANS_YYYYMM/STRANS_EOM
// (mirror đúng cảnh báo seedVoucherThuHoiHistorySync.js — theo dõi tiến độ
// ở etl-admin → Đồng bộ → "Lịch sử", KHÔNG tự tiện chạy lại nhiều lần nếu
// thấy chạy lâu, cứ để chạy hết).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY: đã chạy xong file SQL trên để tạo VIEW trên
// DSMART16_EOM. Script TỰ KIỂM TRA lại bằng cách duyệt schema thật, báo
// lỗi rõ ràng và DỪNG LẠI nếu thiếu VIEW/cột, không tạo job nửa vời.
//
// Cách dùng — điền .env (DÙNG CHUNG tên biến với seedLdtdHcrcSync.js/
// seedDonDatHangHistorySync.js/seedVoucherThuHoiHistorySync.js — script
// này tự dùng lại "Nguồn dữ liệu" tên "DSMART16 - Lịch sử" đã có nếu
// trước đó đã chạy 1 trong các script kia, không hỏi lại/không tạo trùng), rồi:
//   node scripts/seedKhachHangGiaoDichHistorySync.js
//
// Bắt buộc (nếu CHƯA từng chạy script tạo Nguồn dữ liệu Lịch sử nào khác):
//   DSMART16_SERVER / DSMART16_USER / DSMART16_PASSWORD
// Tuỳ chọn (ghi đè riêng cho CSDL Lịch sử, mặc định = giá trị DSMART16_* ở trên):
//   DSMART16_EOM_SERVER / DSMART16_EOM_PORT / DSMART16_EOM_DB (mặc định "DSMART16_EOM")
//   DSMART16_EOM_USER / DSMART16_EOM_PASSWORD
//   DSMART16_ENCRYPT / DSMART16_TRUST_CERT
require('dotenv').config();
const { sql, getPool } = require('../db');
const { encrypt } = require('../lib/crypto');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_KhachHangGiaoDich';
const EOM_DATASOURCE_NAME = 'DSMART16 - Lịch sử'; // ĐÚNG tên dùng ở các script Lịch sử khác — khớp để dùng lại, không tạo trùng.
const JOB_NAME = 'Khách hàng giao dịch - Lịch sử (DSMART16_EOM)';
const TARGET_DOMAIN = 'khach_hang_giao_dich'; // CÙNG domain với job "Live" — 2 job cùng ghi dwh.ReportFacts, phân biệt theo SourceSystem (khác DataSourceId), không đè lên nhau.

function readConfig() {
  const server = process.env.DSMART16_SERVER;
  const user = process.env.DSMART16_USER;
  const password = process.env.DSMART16_PASSWORD;
  if (!server || !user || !password) {
    console.error('⛔ Thiếu DSMART16_SERVER/DSMART16_USER/DSMART16_PASSWORD trong .env — xem hướng dẫn ở đầu file này.');
    process.exit(1);
  }
  return {
    name: EOM_DATASOURCE_NAME,
    server: process.env.DSMART16_EOM_SERVER || server,
    port: parseInt(process.env.DSMART16_EOM_PORT || process.env.DSMART16_PORT || '1433', 10),
    databaseName: process.env.DSMART16_EOM_DB || 'DSMART16_EOM',
    username: process.env.DSMART16_EOM_USER || user,
    password: process.env.DSMART16_EOM_PASSWORD || password,
    encryptConn: process.env.DSMART16_ENCRYPT !== 'false',
    trustServerCert: process.env.DSMART16_TRUST_CERT === 'true'
  };
}

async function resolveDataSourceId(pool, cfg) {
  const existing = await pool.request().input('name', sql.NVarChar(200), cfg.name)
    .query('SELECT Id, Server, Port, DatabaseName FROM etl.DataSources WHERE Name = @name');
  if (existing.recordset.length) {
    const row = existing.recordset[0];
    console.log(`↻ Dùng lại Nguồn dữ liệu "${cfg.name}" đã có (Id ${row.Id}) — đang trỏ tới Server="${row.Server}" Port=${row.Port} DatabaseName="${row.DatabaseName}".`);
    if (row.Server !== cfg.server || String(row.Port) !== String(cfg.port) || row.DatabaseName !== cfg.databaseName) {
      console.warn(`⚠️  Nguồn dữ liệu đã có KHÔNG khớp với .env hiện tại (.env đang khai Server="${cfg.server}" Port=${cfg.port} DatabaseName="${cfg.databaseName}") — script KHÔNG tự sửa bản ghi cũ để tránh ảnh hưởng báo cáo khác đang dùng chung nguồn này.`);
    }
    return row.Id;
  }
  const passwordEncrypted = encrypt(cfg.password);
  const result = await pool.request()
    .input('name', sql.NVarChar(200), cfg.name)
    .input('server', sql.NVarChar(200), cfg.server)
    .input('port', sql.Int, cfg.port)
    .input('databaseName', sql.NVarChar(100), cfg.databaseName)
    .input('username', sql.NVarChar(100), cfg.username)
    .input('passwordEncrypted', sql.NVarChar(500), passwordEncrypted)
    .input('encryptConn', sql.Bit, cfg.encryptConn ? 1 : 0)
    .input('trustServerCert', sql.Bit, cfg.trustServerCert ? 1 : 0)
    .query(`
      INSERT INTO etl.DataSources (Name, Server, Port, DatabaseName, Username, PasswordEncrypted, Encrypt, TrustServerCert)
      OUTPUT INSERTED.Id
      VALUES (@name, @server, @port, @databaseName, @username, @passwordEncrypted, @encryptConn, @trustServerCert)
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo Nguồn dữ liệu "${cfg.name}" (Id ${id}).`);
  return id;
}

async function assertViewReady(dataSourceId, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some((t) => t.schemaName === 'dbo' && t.tableName === VIEW_NAME);
  if (!exists) {
    throw new Error(
      `Không tìm thấy VIEW "dbo.${VIEW_NAME}" trên nguồn "${EOM_DATASOURCE_NAME}" — chạy file ` +
      `"deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql" trước rồi chạy lại script này.`
    );
  }
  const cols = await schemaBrowser.listColumns(dataSourceId, 'dbo', VIEW_NAME);
  const colNames = new Set(cols.map((c) => c.columnName));
  const missing = requiredColumns.filter((c) => !colNames.has(c));
  if (missing.length) {
    throw new Error(`VIEW "dbo.${VIEW_NAME}" trên nguồn "${EOM_DATASOURCE_NAME}" thiếu cột: ${missing.join(', ')} — đối chiếu lại câu CREATE VIEW ở file .sql nói trên.`);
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
  const config = readConfig();
  const pool = await getPool('ADMIN');
  const dataSourceId = await resolveDataSourceId(pool, config);

  const dimensionColumns = ['CardId', 'StkId'];
  const measureColumns = ['DoanhSo', 'LoiNhuan']; // LoiNhuan (bản 12.12) — mirror Live, xem seedKhachHangGiaoDichSync.js.
  const job = {
    name: JOB_NAME, sourceTable: VIEW_NAME,
    keyColumn: 'TransNum', dateColumn: 'TranDate',
    dimensionColumns, measureColumns, targetDomain: TARGET_DOMAIN,
    // '10 3 * * *' — 1 lần/ngày lúc 3h10 sáng — lệch phút với các job
    // "Lịch sử" khác chạy cùng giờ 3h sáng (0 3/5 3/...) để tránh dồn tải
    // cùng lúc, mirror đúng kiểu lệch giờ đã dùng ở seedVoucherThuHoiHistorySync.js.
    cronExpression: '10 3 * * *',
    // RescanLookbackDays=40 — mirror seedVoucherThuHoiHistorySync.js/
    // seedDonDatHangHistorySync.js (quét lại ~40 ngày gần nhất mỗi đêm,
    // phòng dữ liệu vừa chuyển sang DSMART16_EOM còn bị điều chỉnh thêm).
    rescanLookbackDays: 40,
    // excludeCurrentMonth=true (bản mới — xem chú thích đầy đủ ở
    // etl-db/schema.sql cột này) — job này KHÔNG BAO GIỜ được ghi dữ liệu
    // của THÁNG ĐANG MỞ nữa (job "Khách hàng giao dịch - Live" giờ tự
    // rescan 7 ngày để lo phần này).
    excludeCurrentMonth: true
  };

  const requiredColumns = [job.keyColumn, job.dateColumn, ...job.dimensionColumns, ...job.measureColumns];
  try {
    await assertViewReady(dataSourceId, requiredColumns);
  } catch (err) {
    console.error(`⛔ ${err.message}`);
    process.exit(1);
    return;
  }
  await upsertSyncJob(pool, { ...job, dataSourceId });

  console.log('');
  console.log('✅ Xong — job đồng bộ "Lịch sử" cho domain "khach_hang_giao_dich" đã sẵn sàng.');
  console.log('   Lần chạy ĐẦU TIÊN sẽ quét TOÀN BỘ dữ liệu lưu trữ — có thể mất khá lâu tuỳ');
  console.log('   quy mô ~93 bảng STRANS_YYYYMM/STRANS_EOM. Theo dõi tiến độ ở etl-admin →');
  console.log('   Đồng bộ → "Lịch sử".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
