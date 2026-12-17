// scripts/seedNhapHangSkuNganhHangSync.js — Tạo/CẬP NHẬT idempotent job đồng
// bộ (Nhập hàng theo Mã hàng-Ngành hàng, Live DSMART16) cho báo cáo MỚI
// "Báo cáo nhập hàng theo ngành hàng - theo mã hàng" (bản 11.66, theo yêu
// cầu người dùng — "Bc nhập theo ngành hàng cần thêm siêu thị nhập và mã
// ncc và mã hàng... có lọc theo mã ncc và mã hàng theo kiểu copy nhiều mã
// để tìm kiếm" — báo cáo "Nhập hàng theo ngành hàng" hiện có KHÔNG lọc
// được theo Mã hàng/NCC vì VIEW nguồn CỘNG GỘP SẴN theo (siêu thị, ngành
// hàng, ngày) — tạo domain/VIEW MỚI HOÀN TOÀN, giữ lại TỪNG MÃ HÀNG + NCC
// 1 dòng riêng, KHÔNG đụng domain/VIEW `nhaphang_nganhhang` đã có, zero
// rủi ro cho báo cáo hiện tại — mirror ĐÚNG mẫu seedDoanhThuSkuNganhHangSync.js).
//
// Tái dùng NGUYÊN VẸN "Nguồn dữ liệu" "DSMART16 - Live" đã có sẵn từ
// seedLdtdHcrcSync.js — KHÔNG tạo nguồn dữ liệu mới.
//
// ⚠️ CHỈ "Phase 1 — hệ gốc/trung tâm" (domain mới `nhaphang_sku_nganhhang`,
// đọc DSMART16 trung tâm). CHƯA làm bản "Lịch sử (DSMART16_EOM)" — có thể
// thêm sau nếu cần.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live" — script này DỪNG LẠI báo lỗi rõ ràng nếu
//      chưa có).
//   2. Đã tạo xong VIEW `V_HCRC_NHAPHANG_SKU_NGANHHANG` trên CSDL
//      `DSMART16` — xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
//      Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql".
//
// Cách dùng:
//   node scripts/seedNhapHangSkuNganhHangSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'V_HCRC_NHAPHANG_SKU_NGANHHANG';
const TARGET_DOMAIN = 'nhaphang_sku_nganhhang';

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — chạy "node scripts/seedLdtdHcrcSync.js" trước (tạo sẵn Nguồn dữ liệu DSMART16 Live).`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

// Đối chiếu VIEW + cột cần dùng với schema THẬT của nguồn — mirror
// seedDoanhThuSkuNganhHangSync.js:assertViewReady().
async function assertViewReady(dataSourceId, sourceName, tableName, requiredColumns) {
  const tables = await schemaBrowser.listTables(dataSourceId);
  const exists = tables.some(t => t.schemaName === 'dbo' && t.tableName === tableName);
  if (!exists) {
    throw new Error(`Không tìm thấy VIEW "dbo.${tableName}" trên nguồn "${sourceName}" — tạo VIEW này trước (xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung tâm).sql") rồi chạy lại script.`);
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
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'table', DataSourceId = @dataSourceId, SourceSchema = @sourceSchema, SourceTable = @sourceTable,
          KeyColumn = @keyColumn, DateColumn = @dateColumn, UpdatedAtColumn = @updatedAtColumn,
          DimensionColumnsJson = @dimensionColumnsJson, MeasureColumnsJson = @measureColumnsJson,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          TargetDomain = @targetDomain, CronExpression = @cronExpression, KeepHistory = 1, IsActive = 1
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
    .query(`
      INSERT INTO etl.SyncJobs (
        Name, Type, DataSourceId, SourceSchema, SourceTable, KeyColumn, DateColumn, UpdatedAtColumn,
        DimensionColumnsJson, MeasureColumnsJson, TargetDomain, CronExpression, KeepHistory
      )
      OUTPUT INSERTED.Id
      VALUES (
        @name, 'table', @dataSourceId, @sourceSchema, @sourceTable, @keyColumn, @dateColumn, @updatedAtColumn,
        @dimensionColumnsJson, @measureColumnsJson, @targetDomain, @cronExpression, 1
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
    name: 'Nhập hàng theo Mã hàng-Ngành hàng - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
    sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'WORK_DATE',
    // LoaiGiaoDich (bản 11.74, theo yêu cầu người dùng — "nghiệp vụ báo bị
    // lệch số" — VIEW mở rộng TRANS_CODE IN ('133','333'), trước đó chỉ
    // '333' — thêm cột này để lọc/hiện riêng từng kênh) — DÙNG LẠI ĐÚNG
    // TÊN dimension "LoaiGiaoDich" đã có cột computed+index CHUNG sẵn ở
    // dwh.ReportFacts (xem dwh/schema.sql, domain don_dat_hang đã dùng
    // tên này từ bản 11.51) — KHÔNG cần thêm cột/index mới.
    dimensionColumns: ['STK_ID', 'MaHang', 'MaHangHienThi', 'TenHang', 'MaNganhHang', 'TenNganhHang', 'MaNCC', 'TenNCC', 'LoaiGiaoDich'],
    // GiaVonDonVi (bản 14.11, theo yêu cầu người dùng — "cột giá vốn lấy
    // từ dsmart") — Giá trị nhập / Số lượng nhập của ĐÚNG dòng đó (đơn
    // giá nhập THẬT), VIEW nguồn đã tự tính sẵn — xem chú thích đầy đủ ở
    // VIEW SQL + "bc-nhap-hang-sku-nganhhang.md".
    measureColumns: ['SoLuongNhap', 'GiaTriNhap', 'GiaVonDonVi'],
    targetDomain: TARGET_DOMAIN, cronExpression: '*/15 * * * *'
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
  console.log('✅ Xong — job đồng bộ "Nhập hàng theo Mã hàng-Ngành hàng" đã sẵn sàng.');
  console.log('   Chạy tiếp "node scripts/seedNhapHangSkuNganhHangReport.js" (thư mục rp-server/) để tạo báo cáo.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
