// scripts/seedLoyaltyPointsJob.js — Tạo job "Tích điểm theo chương trình" (bản 15.0, bc-tich-diem.md). Chạy lại được, không đổi trạng thái bật/tắt.
// Job tạo ở trạng thái TẮT: hệ thống tự bật lúc 5h sáng ngày bắt đầu của chương trình (lib/loyaltyStore.js).
// Cách dùng: node scripts/seedLoyaltyPointsJob.js
require('dotenv').config();
const { sql, getPool } = require('../db');
const { LOYALTY_JOB_TYPE } = require('../lib/loyaltyStore');

const JOB_NAME = 'Tích điểm theo chương trình (tính thử)';
const DATA_SOURCE_NAME = 'DSMART16 - Live';
const CRON = '*/5 * * * *';

(async () => {
  const pool = await getPool('ADMIN');
  const source = await pool.request().input('name', sql.NVarChar(200), DATA_SOURCE_NAME).query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!source.recordset.length) throw new Error(`Chưa có Nguồn dữ liệu "${DATA_SOURCE_NAME}" ở trang "Nguồn dữ liệu".`);
  const bind = (req) => req.input('name', sql.NVarChar(200), JOB_NAME).input('type', sql.VarChar(10), LOYALTY_JOB_TYPE).input('ds', sql.Int, source.recordset[0].Id).input('cron', sql.VarChar(50), CRON);
  const existing = await pool.request().input('type', sql.VarChar(10), LOYALTY_JOB_TYPE).query('SELECT TOP 1 Id FROM etl.SyncJobs WHERE Type = @type ORDER BY Id');
  if (existing.recordset.length) {
    await bind(pool.request().input('id', sql.Int, existing.recordset[0].Id)).query('UPDATE etl.SyncJobs SET Name = @name, DataSourceId = @ds, CronExpression = @cron WHERE Id = @id');
    console.log(`↻ Đã cập nhật job "${JOB_NAME}" (Id ${existing.recordset[0].Id}).`);
  } else {
    const result = await bind(pool.request()).query(`INSERT INTO etl.SyncJobs (Name, Type, DataSourceId, TargetDomain, CronExpression, IsActive) OUTPUT INSERTED.Id VALUES (@name, @type, @ds, 'tich_diem', @cron, 0)`);
    console.log(`✅ Đã tạo job "${JOB_NAME}" (Id ${result.recordset[0].Id}), đang tắt. Hệ thống tự bật khi có chương trình tới ngày bắt đầu.`);
  }
  process.exit(0);
})().catch((err) => { console.error('⛔ Lỗi:', err.message); process.exit(1); });
