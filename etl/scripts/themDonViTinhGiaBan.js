// scripts/themDonViTinhGiaBan.js — Thêm cột DonViTinh (đơn vị tính) vào job "Giá bán theo SKU" đang có (bản 14.78). Chỉ sửa danh sách
// cột của job. KHÔNG dùng seedGiaBanSync.js cho việc này: script đó đặt lại vị trí đọc, làm ghi lại mọi dòng giá và đổi mốc
// "giá thay đổi lần cuối" (capNhatLuc) trả cho đối tác. Đơn vị của các giá đã có được lượt so toàn bộ của job tự điền.
//
// PHẢI khởi động lại hcrc-etl SAU khi chạy: ETL đang chạy giữ danh sách cột cũ trong bộ nhớ, không tự đọc lại. Quên bước này thì
// donViTinh trống mà không có lỗi nào báo.
//
// Trước khi chạy: đã chạy lại VIEW "Thiết lập VIEW Giá bán theo SKU (DSMART16).sql" bản có cột DonViTinh.
// Cách dùng: node scripts/themDonViTinhGiaBan.js — chạy lại nhiều lần không sao.
require('dotenv').config();
const { sql, getPool } = require('../db');
const schemaBrowser = require('../lib/schemaBrowser');

const COLUMN = 'DonViTinh';

async function main() {
  const pool = await getPool('ADMIN');
  const { recordset: jobs } = await pool.request().query(`
    SELECT Id, Name, DataSourceId, SourceSchema, SourceTable, DimensionColumnsJson
    FROM etl.SyncJobs WHERE TargetDomain = 'giaban_zone_sku' AND Type = 'table'
  `);
  if (!jobs.length) throw new Error('Không tìm thấy job giá bán nào (domain giaban_zone_sku).');

  for (const job of jobs) {
    const columns = await schemaBrowser.listColumns(job.DataSourceId, job.SourceSchema, job.SourceTable);
    if (!columns.some(c => c.columnName === COLUMN)) {
      throw new Error(`VIEW ${job.SourceSchema}.${job.SourceTable} chưa có cột ${COLUMN}: chạy lại file VIEW giá bán trên DSMART16 trước. Chưa sửa gì.`);
    }
    const dimensions = JSON.parse(job.DimensionColumnsJson || '[]');
    if (dimensions.includes(COLUMN)) { console.log(`Job "${job.Name}" đã có cột ${COLUMN}, không cần sửa.`); continue; }
    await pool.request().input('id', sql.Int, job.Id)
      .input('dimensions', sql.NVarChar(sql.MAX), JSON.stringify([...dimensions, COLUMN]))
      .query('UPDATE etl.SyncJobs SET DimensionColumnsJson = @dimensions WHERE Id = @id');
    console.log(`✅ Đã thêm cột ${COLUMN} vào job "${job.Name}".`);
  }
  console.log('👉 PHẢI khởi động lại ETL ngay sau bước này: sudo -u hcrc -H pm2 restart hcrc-etl (không làm thì đơn vị tính vẫn trống).');
  process.exit(0);
}

main().catch((err) => { console.error('⛔ Lỗi:', err.message); process.exit(1); });
