// scripts/seedPushCsPointSync.js — Tạo/CẬP NHẬT idempotent job đồng bộ
// "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)" (bản mới, theo yêu cầu
// người dùng) — job Type='push' ĐẦU TIÊN của hệ thống, xem đầy đủ bối
// cảnh/công thức/thiết kế ở
// "deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng - Push (Loyalty_SYNC).md"
// và etl/jobs/pushCsPointSync.js.
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã có "Nguồn dữ liệu" tên "DSMART16 - Live" (đã có sẵn, dùng chung
//      cho mọi job đọc DSMART16 Live khác).
//   2. Đã có "Nguồn dữ liệu" tên "BRSERV-DBTG - Loyalty_SYNC" (đã có sẵn,
//      dùng chung với job "Thẻ sử dụng App") — tài khoản đang dùng PHẢI
//      được DBA cấp THÊM quyền INSERT trên bảng `dbo.HCRC_CSPOINT` (trước
//      đây chỉ cần SELECT để đọc `CRM_CSCARD`; bản 17/12/2026 đổi job này
//      sang CHỈ INSERT theo yêu cầu đối tác CRM — KHÔNG còn cần quyền
//      DELETE nữa).
//   3. Bảng `dbo.HCRC_CSPOINT` đã có sẵn trên `Loyalty_SYNC` (do bên CRM/
//      đối tác tạo sẵn, KHÔNG phải do HCRC-report tạo).
//
// Cách dùng:
//   node scripts/seedPushCsPointSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');

const JOB_NAME = 'Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)';
const SOURCE_DATA_SOURCE_NAME = 'DSMART16 - Live';
const DEST_DATA_SOURCE_NAME = 'BRSERV-DBTG - Loyalty_SYNC';
// TargetDomain (bản mới) — job 'push' KHÔNG ghi vào dwh.ReportFacts (cột
// NOT NULL trên etl.SyncJobs chỉ để HIỂN THỊ/phân biệt trên etl-admin,
// KHÔNG tương ứng domain THẬT nào trong dwh.ReportFacts.Domain).
const TARGET_DOMAIN_LABEL = 'push_cspoint_loyalty_sync';
// Mỗi 2 phút (theo yêu cầu người dùng — "gần thời gian thực", ĐÚNG tần
// suất job "Live" của báo cáo doanh thu) — AN TOÀN vì job incremental theo
// CRD_INFO.LAST_DATE (xem pushCsPointSync.js), KHÔNG quét lại toàn bộ.
const CRON_EXPRESSION = '*/2 * * * *';

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — vào etl-admin → "Nguồn dữ liệu" → "Thêm" tạo trước, đúng TÊN này, rồi chạy lại script.`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

async function upsertSyncJob(pool, { sourceDataSourceId, destDataSourceId }) {
  const existing = await pool.request().input('name', sql.NVarChar(200), JOB_NAME)
    .query('SELECT Id FROM etl.SyncJobs WHERE Name = @name');
  const common = (req) => req
    .input('dataSourceId', sql.Int, sourceDataSourceId)
    .input('destDataSourceId', sql.Int, destDataSourceId)
    .input('targetDomain', sql.VarChar(50), TARGET_DOMAIN_LABEL)
    .input('cronExpression', sql.VarChar(50), CRON_EXPRESSION);

  if (existing.recordset.length) {
    const id = existing.recordset[0].Id;
    await common(pool.request().input('id', sql.Int, id)).query(`
      UPDATE etl.SyncJobs SET
        Type = 'push', DataSourceId = @dataSourceId, DestinationDataSourceId = @destDataSourceId,
        TargetDomain = @targetDomain, CronExpression = @cronExpression
      WHERE Id = @id
    `);
    console.log(`↻ Đã cập nhật job "${JOB_NAME}" (Id ${id}).`);
    return id;
  }

  const result = await common(pool.request()).input('name', sql.NVarChar(200), JOB_NAME).query(`
    INSERT INTO etl.SyncJobs (Name, Type, DataSourceId, DestinationDataSourceId, TargetDomain, CronExpression, IsActive)
    OUTPUT INSERTED.Id
    VALUES (@name, 'push', @dataSourceId, @destDataSourceId, @targetDomain, @cronExpression, 1)
  `);
  const id = result.recordset[0].Id;
  // Watermark BAN ĐẦU = NGAY LÚC TẠO job (SỬA theo review độc lập) —
  // KHÔNG để mặc định EPOCH (1970) như mọi job 'table'/'custom' khác: lượt
  // chạy ĐẦU TIÊN của job 'push' này sẽ khớp GẦN NHƯ TOÀN BỘ ~537.000 thẻ
  // (mọi thẻ CÓ giao dịch điểm TỪ TRƯỚC TỚI GIỜ), tạo 1 lượt backfill rất
  // nặng ngay lúc kích hoạt (dù đã an toàn về mặt kỹ thuật nhờ CHUNK_SIZE
  // ở pushCsPointSync.js, vẫn hàng trăm lượt query liên tiếp, không cần
  // thiết — CRM chỉ cần điểm THEO DÕI TỪ NAY VỀ SAU, không cần backfill
  // lịch sử). Cần backfill lại từ đầu thì tự tay UPDATE
  // etl.SyncState.LastSyncedAt của job này về ngày xa trong quá khứ rồi
  // chạy lại (AN TOÀN làm vậy, chỉ chạy nhiều lượt liên tiếp hơn).
  await pool.request().input('id', sql.Int, id).query(`
    MERGE etl.SyncState AS target
    USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
    WHEN MATCHED THEN UPDATE SET LastSyncedAt = GETUTCDATE()
    WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, GETUTCDATE());
  `);
  console.log(`✅ Đã tạo job "${JOB_NAME}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

async function main() {
  const pool = await getPool('ADMIN');
  const sourceDataSourceId = await findDataSourceId(pool, SOURCE_DATA_SOURCE_NAME);
  const destDataSourceId = await findDataSourceId(pool, DEST_DATA_SOURCE_NAME);

  await upsertSyncJob(pool, { sourceDataSourceId, destDataSourceId });

  console.log('');
  console.log('✅ Xong — job đồng bộ Điểm khách hàng đã sẵn sàng (chạy mỗi 2 phút).');
  console.log('   ⚠️  NHỚ nhờ DBA cấp quyền INSERT trên dbo.HCRC_CSPOINT cho');
  console.log(`   tài khoản của Nguồn dữ liệu "${DEST_DATA_SOURCE_NAME}" nếu chưa có —`);
  console.log('   job sẽ báo lỗi ngay lượt chạy đầu tiên nếu thiếu quyền này.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
