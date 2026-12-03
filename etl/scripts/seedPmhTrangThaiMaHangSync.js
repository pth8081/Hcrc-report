// scripts/seedPmhTrangThaiMaHangSync.js — Tạo/CẬP NHẬT idempotent job đồng
// bộ "PMH - Trạng thái mã hàng theo kho" (bản 11.59, theo yêu cầu người
// dùng — "Bạn xử lý báo cáo mã hàng luôn nhé", dựa trên sheet "Báo cáo
// trạng thái mã hàng (theo điểm)" của file mẫu "Mẫu Báo Cáo PMH.xlsx") —
// đọc VIEW `vw_PMH_TrangThaiMaHangTheoKho` (xem "deploy/VIEW DSMART16
// (trung tâm)/Thiết lập VIEW PMH Trạng thái mã hàng theo kho (DSMART16
// trung tâm).sql"), ghi vào domain MỚI `pmh_trangthai_makho`.
//
// KeepHistory=0 (snapshot, không giữ lịch sử — ĐÚNG mẫu
// seedTonKhoChiTietSync.js/seedPmhFullBarcodeSync.js, "trạng thái/giá hiện
// tại luôn ghi đè, không cần lịch sử").
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live").
//   2. Đã tạo xong VIEW `vw_PMH_TrangThaiMaHangTheoKho` trên CSDL
//      `DSMART16`.
//
// Cách dùng:
//   node scripts/seedPmhTrangThaiMaHangSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_PMH_TrangThaiMaHangTheoKho';
const DOMAIN = 'pmh_trangthai_makho';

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
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước rồi chạy lại script (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Trạng thái mã hàng theo kho (DSMART16 trung tâm).sql").`);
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
      .input('forceLongTimeout', sql.Bit, job.forceLongTimeout ? 1 : 0)
      .input('forceSinglePassExtract', sql.Bit, job.forceSinglePassExtract ? 1 : 0)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 0,
          BranchCodeMapType = NULL, IsActive = 1, ForceLongTimeout = @forceLongTimeout,
          ForceSinglePassExtract = @forceSinglePassExtract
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
    .input('forceLongTimeout', sql.Bit, job.forceLongTimeout ? 1 : 0)
    .input('forceSinglePassExtract', sql.Bit, job.forceSinglePassExtract ? 1 : 0)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, ForceLongTimeout,
        ForceSinglePassExtract
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 0, @forceLongTimeout,
        @forceSinglePassExtract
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
    name: 'PMH - Trạng thái mã hàng theo kho - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
    sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'EventDate',
    // ThueNhap (bản 11.60, theo yêu cầu người dùng — "Bảng spprice có thuế
    // nhập nhé bạn"/"Tax_code đây nhé") — thêm vào dimensionColumns.
    // BỎ TenNhom (bản 11.63, BUG THẬT — VIEW nguồn đã bỏ cột này vì
    // GRP_NAME không Unicode, lỗi font trên production — xem VIEW).
    dimensionColumns: [
      'MaKho', 'TenKhoHang', 'MaHangHienThi', 'TenHang', 'MaNhom', 'MaNCC', 'TenNCC', 'DonVi',
      'TrangThai', 'TrangThaiLabel', 'NgayMoMa', 'ThueNhap'
    ],
    measureColumns: ['GiaNhapTheoNCC', 'GiaBanLe', 'GiaVonChiDinh'],
    targetDomain: DOMAIN, cronExpression: '0 */4 * * *', // 4 giờ/lần — danh mục/trạng thái/giá không cần cập nhật theo phút, giảm tải nguồn.
    // forceLongTimeout (bản 11.81, LỖI THẬT production — báo cáo chỉ ra
    // đúng 2/97 kho dù job không lỗi lần nào) — VIEW nguồn (`EventDate =
    // CAST(GETDATE() AS DATE)` cho MỌI dòng, xem VIEW .sql) khiến job NÀY
    // KHÔNG BAO GIỜ thực sự "incremental" — MỖI lượt chạy đều phải quét
    // lại TOÀN BỘ 841.671+ dòng (2 lần OUTER APPLY/dòng, rất nặng), nhưng
    // requestTimeoutFor() (jobs/runSync.js) chỉ cấp timeout dài cho lượt
    // "đầu tiên" (watermark > 365 ngày) — watermark của job này LUÔN =
    // "hôm nay", không bao giờ bị coi là "cũ" — mọi lượt SAU lượt đầu chỉ
    // có 90 giây, không đủ quét hết, job dừng ngang mỗi lượt sau khi ghi
    // được vài kho đầu (theo ORDER BY). forceLongTimeout=1 dùng timeout
    // dài (10 phút) cho MỌI lượt chạy — xem etl-db/schema.sql cột
    // ForceLongTimeout.
    forceLongTimeout: true,
    // forceSinglePassExtract (bản 11.95, LỖI THẬT production SAU bản
    // 11.81 — "chỉ ra đúng 5/97 kho sau thời gian dài" dù không còn báo
    // lỗi timeout nào) — ForceLongTimeout chỉ giúp job KHÔNG BỊ TIMEOUT
    // giữa chừng, KHÔNG giúp từng lô nhanh hơn: job đọc theo lô bằng
    // OFFSET/FETCH, mà khoá sắp xếp phụ `MaThucThe` là BIỂU THỨC TÍNH RA
    // (không có index), nên SQL Server phải sắp lại TOÀN BỘ ~841.671+
    // dòng (2 OUTER APPLY/dòng) cho MỖI LÔ MỚI — tổng chi phí ETL ≈ (số
    // lô) × (chi phí quét+sắp 1 lần), gấp hàng trăm lần so với 1 câu
    // SELECT không phân lô. forceSinglePassExtract=1 đọc nguồn 1 LẦN DUY
    // NHẤT (không OFFSET/FETCH), chỉ chia lô ở phía Node khi ghi — xem
    // etl-db/schema.sql cột ForceSinglePassExtract.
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
  console.log('✅ Xong — job đồng bộ (pmh_trangthai_makho) đã sẵn sàng.');
  console.log('   Tiếp theo: node rp-server/scripts/seedPmhTrangThaiMaHangReport.js để đăng ký báo cáo "Trạng thái mã hàng theo kho".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
