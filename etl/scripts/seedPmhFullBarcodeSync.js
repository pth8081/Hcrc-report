// scripts/seedPmhFullBarcodeSync.js — Tạo/CẬP NHẬT idempotent job đồng bộ
// "PMH - Full Barcode" (bản 11.57, theo yêu cầu người dùng, dựa trên file
// mẫu "Mẫu Báo Cáo PMH.xlsx" — Phòng Mua Hàng, sheet "Full Barcode"; SỬA
// bản 11.58 — "Full Barcode" là báo cáo RIÊNG `bc-pmh-full-barcode`, xem
// rp-server/scripts/seedPmhFullBarcodeReport.js, KHÔNG còn gộp nhiều sheet
// trong 1 báo cáo "PMH" như bản 11.57) — đọc VIEW `vw_PMH_FullBarcode`
// (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode
// (DSMART16 trung tâm).sql"), ghi vào domain MỚI `pmh_full_barcode`.
//
// Bảng nguồn `dbo.BARCODE` KHÔNG có cột ngày giờ nào (giống domain
// `mavach_mahang` đã có, xem seedMaVachSync.js) — quét lại TOÀN BỘ mỗi
// lượt, dùng `EventDate = CAST(GETDATE() AS DATE)` làm CẢ DateColumn lẫn
// UpdatedAtColumn, KeepHistory=0 (snapshot, không giữ lịch sử).
//
// SỬA bản 11.59 (theo yêu cầu người dùng — "Bạn xử lý báo cáo mã hàng
// luôn nhé", sau khi DBA xác nhận cột `SKU_DEF.STATUS`/`OPEN_DATE` bằng
// dữ liệu thật) — thêm 3 cột `TrangThai`/`TrangThaiLabel`/`NgayMoMa` vào
// `dimensionColumns` (VIEW đã tự thêm, xem file VIEW ở trên).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live").
//   2. Đã tạo xong VIEW `vw_PMH_FullBarcode` trên CSDL `DSMART16` (bản
//      11.59 trở lên, có đủ cột TrangThai/TrangThaiLabel/NgayMoMa).
//
// Cách dùng:
//   node scripts/seedPmhFullBarcodeSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_PMH_FullBarcode';
const DOMAIN = 'pmh_full_barcode';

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
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước rồi chạy lại script (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Full Barcode (DSMART16 trung tâm).sql").`);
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
    name: 'PMH - Full Barcode - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
    sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'EventDate',
    // TrangThai/TrangThaiLabel/NgayMoMa (bản 11.59, theo yêu cầu người
    // dùng, DBA xác nhận cột SKU_DEF.STATUS/OPEN_DATE bằng dữ liệu thật) —
    // thêm vào dimensionColumns (không phải số, không gộp/tính toán).
    // ThueNhap (bản 11.60, theo yêu cầu người dùng — "Bảng spprice có thuế
    // nhập nhé bạn"/"Tax_code đây nhé") — thêm vào dimensionColumns.
    // BỎ TenNhom (bản 11.63, BUG THẬT — VIEW nguồn đã bỏ cột này vì
    // GRP_NAME không Unicode, lỗi font trên production — xem VIEW).
    dimensionColumns: [
      'MaVach', 'SkuId', 'MaHangHienThi', 'TenHang', 'MaNhom', 'MaNCC', 'TenNCC', 'DonVi',
      'TrangThai', 'TrangThaiLabel', 'NgayMoMa', 'ThueNhap'
    ],
    measureColumns: ['GiaNhapTheoNCC', 'GiaBanLe', 'GiaVonChiDinh'],
    targetDomain: DOMAIN, cronExpression: '0 */4 * * *', // 4 giờ/lần — danh mục/giá không cần cập nhật theo phút, giảm tải nguồn (OUTER APPLY chạy trên STRANS cả chuỗi, xem lưu ý hiệu năng ở VIEW).
    // forceLongTimeout/forceSinglePassExtract (bản 14.33, rà soát toàn bộ
    // job cùng lỗi kiến trúc sau sự cố `tonkho_chitiet_sku`, xem chú thích
    // đầy đủ ở seedTonKhoChiTietSync.js) — VIEW này CÓ OUTER APPLY tìm
    // giao dịch gần nhất chạy 1 lần/dòng `dbo.BARCODE` (91.260 dòng, xem
    // "LƯU Ý HIỆU NĂNG" ở "Thiết lập VIEW PMH Full Barcode (DSMART16
    // trung tâm).sql") — CÙNG kiểu nặng/dòng như pmh_trangthai_makho dù
    // quy mô nhỏ hơn hẳn (91K so với ~841K dòng), và cron đã thưa (4
    // giờ/lần) nên CHƯA có sự cố thật được báo — bật cả 2 cờ để PHÒNG XA/
    // nhất quán trước khi bảng BARCODE lớn dần theo thời gian, không phải
    // đang sửa lỗi đang xảy ra ở domain này.
    forceLongTimeout: true,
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
  console.log('✅ Xong — job đồng bộ (pmh_full_barcode) đã sẵn sàng.');
  console.log('   Tiếp theo: node rp-server/scripts/seedPmhFullBarcodeReport.js để đăng ký báo cáo "Full Barcode".');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
