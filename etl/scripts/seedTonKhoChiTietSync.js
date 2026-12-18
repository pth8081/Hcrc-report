// scripts/seedTonKhoChiTietSync.js — Tạo/CẬP NHẬT idempotent 1 job đồng bộ
// (Tồn kho Chi tiết theo SKU, Live DSMART16) cho báo cáo mới "Tồn kho"
// (nhóm Mua hàng) — tái dùng NGUYÊN VẸN "Nguồn dữ liệu" đã có sẵn từ
// seedLdtdHcrcSync.js ("DSMART16 - Live"), KHÔNG tạo nguồn dữ liệu mới.
// Domain MỚI hoàn toàn (`tonkho_chitiet_sku`), độc lập với domain
// `tonkho_sku` đã có (báo cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)"/"Tồn kho
// theo ngưỡng" không bị đụng tới).
//
// SỬA bản 10.61 — KeepHistory 1 -> 0 (theo yêu cầu người dùng: "hàng tồn
// thì tính tại thời điểm, nó phải luôn luôn ghi đè, không cần lịch sử").
// Domain này VỐN bị khai SAI `KeepHistory = 1` (giữ lịch sử MỖI NGÀY) từ
// lúc tạo job — không có báo cáo nào (cả nội bộ "Tồn kho chi tiết" lẫn API
// đối tác "ton-kho") thực sự cần xem lịch sử nhiều ngày, nghiệp vụ CHỈ cần
// "tồn kho hiện tại". Đây chính là lý do domain phình lên 5-11 TRIỆU dòng
// và gây chậm (sự cố thật sửa ở bản 10.60 — thêm `latestEventDateOnly` chỉ
// là giảm nhẹ triệu chứng, KHÔNG sửa tận gốc việc dữ liệu cứ tích luỹ mãi).
// `KeepHistory = 0` (mặc định hệ thống, xem etl/lib/upsert.js) để lần đồng
// bộ TIẾP THEO tự GHI ĐÈ đúng — mỗi mã hàng/chi nhánh chỉ còn 1 dòng. CHẠY
// LẠI script này KHÔNG tự xoá dữ liệu lịch sử CŨ đã tích luỹ trước đó (chỉ
// đổi cấu hình cho LẦN SAU) — chạy thêm
// `node scripts/cleanupTonKhoChiTietHistory.js --confirm` MỘT LẦN để dọn
// sạch phần lịch sử cũ đã tích luỹ (xem file đó).
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `seedLdtdHcrcSync.js` ít nhất 1 lần (cần sẵn Nguồn dữ
//      liệu "DSMART16 - Live" — script này DỪNG LẠI báo lỗi rõ ràng nếu
//      chưa có).
//   2. Đã tạo xong VIEW `vw_TonKhoChiTietTheoSKU` trên CSDL `DSMART16` —
//      xem `deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql`.
//
// Cách dùng:
//   node scripts/seedTonKhoChiTietSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const VIEW_NAME = 'vw_TonKhoChiTietTheoSKU';
const DOMAIN = 'tonkho_chitiet_sku';

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — chạy "node scripts/seedLdtdHcrcSync.js" trước (tạo sẵn Nguồn dữ liệu DSMART16 Live).`);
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
    name: 'Tồn kho Chi tiết theo SKU - Live (DSMART16)', dataSourceId: liveId, sourceName: 'DSMART16 - Live',
    sourceTable: VIEW_NAME, keyColumn: 'MaThucThe', dateColumn: 'EventDate',
    // NgayNhapGanNhat (bản 10.46)/MaVach (bản 10.50) — theo yêu cầu người
    // dùng, API "Tồn kho" cho đối tác cần "ngày nhập hàng gần nhất" và mã
    // vạch — cả 2 cột MỚI thêm vào VIEW, xem "deploy/VIEW DSMART16 (trung
    // tâm)/Thiết lập VIEW Tồn kho Chi tiết theo SKU (DSMART16).sql".
    dimensionColumns: ['MaChiNhanh', 'TenChiNhanh', 'MaHangHienThi', 'TenHang', 'MaNganhHang', 'TenNganhHang', 'MaNCC', 'TenNCC', 'KenhMua', 'NgayNhapGanNhat', 'MaVach'],
    measureColumns: ['SoLuongTon'],
    targetDomain: DOMAIN, cronExpression: '*/15 * * * *',
    // forceLongTimeout/forceSinglePassExtract (bản 14.33, SỬA LỖI THẬT
    // production — API đối tác "ton-kho" timeout 15s liên tục nhiều giờ
    // 18/12/2026, điều tra ra job NÀY chạy 50-95 PHÚT/lượt dù lịch cron
    // mỗi 15 phút — gần như chạy LIÊN TỤC cả ngày, nghẽn tài nguyên cho
    // mọi truy vấn khác) — THIẾU ĐÚNG 2 CỜ ĐÃ CÓ SẴN, ĐÃ CHỨNG MINH SỬA
    // ĐÚNG lỗi Y HỆT này cho domain `pmh_trangthai_makho` (bản 11.81/
    // 11.95, xem seedPmhTrangThaiMaHangSync.js) — domain ĐÓ cũng đọc
    // STK_INFO (~841.671+ dòng, 2 OUTER APPLY/dòng) qua VIEW "snapshot"
    // (EventDate = CAST(GETDATE() AS DATE) cho MỌI dòng — xem VIEW .sql),
    // ĐÚNG NGUYÊN NHÂN KÉP đã xác định cho domain đó:
    //   1. Watermark LUÔN = "hôm nay", KHÔNG BAO GIỜ bị coi "cũ" (xem
    //      needsLongRequestTimeout()/requestTimeoutFor() ở
    //      jobs/runSync.js) — mọi lượt chạy chỉ có 90 giây (timeout
    //      incremental ngắn), không đủ quét hết ~1 TRIỆU dòng (xem
    //      RowsProcessed thật trong etl.SyncLog), job dừng ngang/FAILED
    //      giữa chừng. forceLongTimeout=1 dùng timeout dài (10 phút) cho
    //      MỌI lượt, bất kể watermark.
    //   2. Job đọc theo lô bằng OFFSET/FETCH, khoá sắp xếp phụ
    //      `MaThucThe` là BIỂU THỨC TÍNH RA (`STK_ID + '_' + SKU_ID`,
    //      không có index hỗ trợ) — SQL Server phải SẮP LẠI TOÀN BỘ kết
    //      quả MỖI LÔ MỚI (watermark không lọc bớt được gì giữa các lô) —
    //      tổng chi phí ≈ (số lô) × (chi phí quét+sắp 1 lần), gấp hàng
    //      trăm lần 1 câu SELECT không phân lô — ĐÚNG lý do thật của 50-95
    //      phút/lượt. forceSinglePassExtract=1 đọc nguồn 1 LẦN DUY NHẤT
    //      (không OFFSET/FETCH), chỉ chia lô ở Node khi ghi — xem
    //      etl-db/schema.sql cột ForceLongTimeout/ForceSinglePassExtract,
    //      và domain `the_khach_hang` (seedTheKhachHangSync.js) đã dùng
    //      ỔN ĐỊNH ở quy mô ~1 TRIỆU dòng với CHỈ forceSinglePassExtract
    //      (không cần forceLongTimeout vì VIEW đó không có OUTER APPLY) —
    //      domain NÀY cần CẢ 2 cờ vì CÓ 2 OUTER APPLY/dòng như
    //      pmh_trangthai_makho.
    // GIỮ NGUYÊN cron 15 phút (KHÔNG giảm tần suất như đã cân nhắc ban
    // đầu) — "tồn kho" cần số liệu LIVE hơn hẳn danh mục/thẻ khách hàng,
    // và với CẢ 2 cờ trên, 1 lượt chạy dự kiến còn VÀI PHÚT (giống thực tế
    // đã thấy ở pmh_trangthai_makho sau khi sửa), không còn gần như chạy
    // liên tục nữa — theo dõi lại `etl.SyncLog` sau khi deploy, CHỈ giảm
    // thêm tần suất nếu vẫn còn chạy quá lâu.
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
  console.log('✅ Xong — job đồng bộ "Tồn kho Chi tiết theo SKU" đã sẵn sàng.');
  console.log('   Tiếp theo: node rp-server/scripts/seedTonKhoChiTietReport.js');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
