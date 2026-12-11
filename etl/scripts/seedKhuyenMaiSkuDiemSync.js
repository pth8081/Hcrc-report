// scripts/seedKhuyenMaiSkuDiemSync.js — Tạo/CẬP NHẬT idempotent job đồng bộ
// domain MỚI `khuyenmai_sku_diem` (SỬA LỖI THẬT — xem chú thích đầy đủ ở
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại SKU theo điểm
// (DSMART16).sql": cột "Bán khuyến mại" của Push Sale luôn ra 0% vì VIEW cũ
// `vw_ThayDoiGiaBanKhuyenMai` lọc theo `RTPRPRG.DESCRIPT LIKE '%KM%'` đã
// KHÔNG còn khớp dữ liệu thật từ 2024 — thay bằng nguồn ĐÚNG `dbo.RDISCINF`,
// đã DÃN SẴN theo từng siêu thị trong VIEW mới).
//
// KHÔNG đụng job/domain `thaydoigia_bankhuyenmai` cũ (bản 11.67) — để
// nguyên, chỉ thêm job MỚI, domain MỚI.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live").
//   2. Đã tạo xong VIEW `vw_KhuyenMaiSkuDiem` trên CSDL `DSMART16` (chạy
//      file SQL nêu trên — VIEW này JOIN `dbo.vw_VungGiaTheoSieuThi` đã có
//      sẵn từ bản 10.73, không cần tạo gì thêm cho phần đó).
//
// Cách dùng:
//   node scripts/seedKhuyenMaiSkuDiemSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_KhuyenMaiSkuDiem';
const TARGET_DOMAIN = 'khuyenmai_sku_diem';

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
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql") rồi chạy lại script.`);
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
      .input('rescanLookbackDays', sql.Int, job.rescanLookbackDays)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 1, IsActive = 1,
          RescanLookbackDays = @rescanLookbackDays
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
    .input('rescanLookbackDays', sql.Int, job.rescanLookbackDays)
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory, RescanLookbackDays
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 1, @rescanLookbackDays
      )
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

// DIMENSION_COLUMNS/MEASURE_COLUMNS — đúng cột VIEW `vw_KhuyenMaiSkuDiem`
// đã SELECT (xem file SQL) — không có Measures thật (chỉ dùng để ĐẾM NGÀY
// áp dụng, không cộng dồn tiền/số lượng), nhưng tableSyncEngine.js yêu cầu
// ÍT NHẤT xử lý được measureColumns rỗng — mirror đúng cách các domain
// "chỉ đếm/liệt kê" khác xử lý (mảng rỗng là hợp lệ).
const DIMENSION_COLUMNS = ['MaHangHienThi', 'TenHang', 'MaDiem', 'NgayBatDau', 'NgayKetThuc', 'MaChuongTrinh', 'TrangThai'];
const MEASURE_COLUMNS = [];

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');

  const job = {
    name: 'Khuyến mại SKU theo điểm - Live (DSMART16)', dataSourceId: liveId,
    sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'EventDate',
    dimensionColumns: DIMENSION_COLUMNS, measureColumns: MEASURE_COLUMNS,
    targetDomain: TARGET_DOMAIN, cronExpression: '*/15 * * * *',
    // rescanLookbackDays=45 (RỘNG HƠN các domain thường dùng 7 — bảng
    // RDISCINF KHÔNG CÓ cột "cập nhật lúc" thật, xem chú thích đầy đủ ở
    // VIEW nguồn: DateColumn=UpdatedAtColumn=FR_DATE, nên 1 chương trình bị
    // SỬA/HUỶ nhưng FR_DATE không đổi chỉ được bắt lại nếu FR_DATE còn nằm
    // trong cửa sổ quét lùi này) — giới hạn ĐÃ BIẾT, chấp nhận được, xem
    // tài liệu bc-push-sale.md.
    rescanLookbackDays: 45
  };

  const requiredColumns = [job.keyColumn, job.dateColumn, ...job.dimensionColumns, ...job.measureColumns];
  try {
    await assertViewReady(job.dataSourceId, 'DSMART16 - Live', job.sourceTable, requiredColumns);
  } catch (err) {
    console.error(`⛔ ${err.message}`);
    process.exit(1);
    return;
  }
  await upsertSyncJob(pool, job);

  console.log('');
  console.log('✅ Xong — job đồng bộ "Khuyến mại SKU theo điểm" đã sẵn sàng.');
  console.log('   Không cần tạo báo cáo riêng — domain này CHỈ dùng làm nguồn tra cứu');
  console.log('   nội bộ cho "Báo cáo Push Sale" (lib/pushSaleCore.js), không hiện báo');
  console.log('   cáo riêng nào.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
