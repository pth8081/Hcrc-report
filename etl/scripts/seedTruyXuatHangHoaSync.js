// scripts/seedTruyXuatHangHoaSync.js — Tạo/CẬP NHẬT idempotent 2 job đồng
// bộ "Truy xuất hàng hoá - Live (DSMART16)"/"... - Lịch sử (DSMART16_EOM)"
// (Type='custom', connector `etl/sources/truyXuatHangHoa.js`) — xem đầy đủ
// bối cảnh/công thức ở "bc-truy-xuat-hang-hoa.md" và
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Truy xuất hàng hoá -
// Chi tiết bán lẻ (Script A+B, DSMART16 + DSMART16_EOM).sql".
//
// ĐIỀU KIỆN TRƯỚC KHI CHẠY:
//   1. Đã chạy xong `etl-db/schema.sql` (bảng etl.TruyXuatHangHoaTargets).
//   2. Đã chạy xong Script A+B của VIEW `V_HCRC_TRUYXUAT_HANGHOA` trên CẢ
//      `DSMART16` LẪN `DSMART16_EOM`.
//   3. Nguồn dữ liệu "DSMART16 - Live"/"DSMART16 - Lịch sử" đã có sẵn
//      (dùng chung mọi job đọc DSMART16 khác).
//
// KeepHistory=1 BẮT BUỘC (SỬA LỖI THẬT phát hiện lúc viết script này — xem
// etl/lib/upsert.js: `keepHistory=false` sẽ XOÁ mọi dòng KHÔNG xuất hiện
// trong lượt quét HIỆN TẠI của cùng EntityCode — domain này CHỈ quét lại
// ĐÚNG 1 cửa sổ ~7 ngày gần nhất mỗi lượt (xem RESCAN_LOOKBACK_DAYS ở
// connector), nếu KeepHistory=0 thì MỌI bill CŨ hơn cửa sổ đó sẽ bị XOÁ
// NGAY lượt chạy kế tiếp — mất sạch dữ liệu truy xuất lịch sử, đúng lớp
// lỗi nghiêm trọng nhất báo cáo này cần tránh).
//
// Cách dùng:
//   node scripts/seedTruyXuatHangHoaSync.js
require('dotenv').config();
const { sql, getPool } = require('../db');

const CONNECTOR_KEY = 'truyXuatHangHoa';
const TARGET_DOMAIN = 'truy_xuat_hang_hoa';

async function findDataSourceId(pool, name) {
  const result = await pool.request().input('name', sql.NVarChar(200), name)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name');
  if (!result.recordset.length) {
    console.error(`⛔ Chưa có Nguồn dữ liệu "${name}" — kiểm tra lại tên trên etl-admin → "Nguồn dữ liệu" rồi chạy lại script.`);
    process.exit(1);
  }
  return result.recordset[0].Id;
}

async function upsertSyncJob(pool, job) {
  const existing = await pool.request().input('name', sql.NVarChar(200), job.name)
    .query('SELECT Id FROM etl.SyncJobs WHERE Name = @name');

  if (existing.recordset.length) {
    const id = existing.recordset[0].Id;
    await pool.request()
      .input('id', sql.Int, id)
      .input('dataSourceId', sql.Int, job.dataSourceId)
      .input('customConnectorKey', sql.VarChar(50), CONNECTOR_KEY)
      .input('targetDomain', sql.VarChar(50), TARGET_DOMAIN)
      .input('cronExpression', sql.VarChar(50), job.cronExpression)
      .query(`
        UPDATE etl.SyncJobs SET
          Type = 'custom', DataSourceId = @dataSourceId, SourceSchema = NULL, SourceTable = NULL,
          KeyColumn = NULL, DateColumn = NULL, UpdatedAtColumn = NULL,
          DimensionColumnsJson = NULL, MeasureColumnsJson = NULL,
          JoinSchema = NULL, JoinTable = NULL, JoinType = NULL, MainJoinColumn = NULL, LookupJoinColumn = NULL,
          CustomConnectorKey = @customConnectorKey, TargetDomain = @targetDomain, CronExpression = @cronExpression,
          KeepHistory = 1, IsActive = 1
        WHERE Id = @id
      `);
    console.log(`↻ Đã cập nhật job "${job.name}" (Id ${id}).`);
    return id;
  }

  const result = await pool.request()
    .input('name', sql.NVarChar(200), job.name)
    .input('dataSourceId', sql.Int, job.dataSourceId)
    .input('customConnectorKey', sql.VarChar(50), CONNECTOR_KEY)
    .input('targetDomain', sql.VarChar(50), TARGET_DOMAIN)
    .input('cronExpression', sql.VarChar(50), job.cronExpression)
    .query(`
      INSERT INTO etl.SyncJobs (Name, Type, DataSourceId, CustomConnectorKey, TargetDomain, CronExpression, KeepHistory, IsActive)
      OUTPUT INSERTED.Id
      VALUES (@name, 'custom', @dataSourceId, @customConnectorKey, @targetDomain, @cronExpression, 1, 1)
    `);
  const id = result.recordset[0].Id;
  console.log(`✅ Đã tạo job "${job.name}" (Id ${id}) — scheduler nạp lại trong tối đa 60 giây, không cần khởi động lại ETL.`);
  return id;
}

async function main() {
  const pool = await getPool('ADMIN');
  const liveId = await findDataSourceId(pool, 'DSMART16 - Live');
  const eomId = await findDataSourceId(pool, 'DSMART16 - Lịch sử');

  await upsertSyncJob(pool, {
    name: 'Truy xuất hàng hoá - Live (DSMART16)', dataSourceId: liveId,
    cronExpression: '*/15 * * * *', // 15 phút/lần — mirror khach_hang_giao_dich (nhật ký giao dịch thật).
  });
  await upsertSyncJob(pool, {
    name: 'Truy xuất hàng hoá - Lịch sử (DSMART16_EOM)', dataSourceId: eomId,
    cronExpression: '0 3 * * *', // 1 lần/đêm — mirror mọi job "Lịch sử (EOM)" khác, dữ liệu cũ ít thay đổi.
  });

  console.log('');
  console.log('✅ Xong — nhớ vào etl-admin → "Truy xuất hàng hoá" (trang Chỉ tiêu) khai');
  console.log('   ÍT NHẤT 1 mã hàng trước khi chờ job chạy — watchlist RỖNG thì job tự');
  console.log('   bỏ qua, không quét gì (xem etl/sources/truyXuatHangHoa.js).');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
