// scripts/backfillHoaDonKhoangGiaHistory.js — Lấy bù số hoá đơn theo khoảng giá trị của các tháng đã đóng (bản 14.98).
//
// VÌ SAO: job "Hoá đơn theo khoảng giá trị - Live (DSMART16)" chỉ đọc DSMART16, CSDL này chỉ có tháng đang mở. Xem "Báo cáo khách hàng theo tuần" với ngày
// cũ thì 2 nhóm cột "Giá trị hoá đơn" ra 0. Script này đọc các tháng đã đóng từ DSMART16_EOM, chạy 1 lần là đủ: job Live giữ số của các tháng về sau.
//
// TRƯỚC KHI CHẠY: tạo VIEW bằng file "deploy/VIEW DSMART16_EOM/Thiết lập VIEW Hoá đơn theo khoảng giá trị Lịch sử (DSMART16_EOM).sql".
//
// AN TOÀN: chỉ ghi domain hoadon_khoanggia_chinhanh, không xoá gì, không đụng nguồn của báo cáo khác. Chạy lại bao nhiêu lần cũng được.
// Đi từ tháng mới về tháng cũ. Lỗi giữa chừng thì chạy lại với --den-thang là tháng bị lỗi.
//
// Cách dùng (trong thư mục etl):
//   node scripts/backfillHoaDonKhoangGiaHistory.js                                (xem thử 1 tháng, không ghi)
//   node scripts/backfillHoaDonKhoangGiaHistory.js --confirm                      (từ 01/2025 tới tháng đã đóng gần nhất)
//   node scripts/backfillHoaDonKhoangGiaHistory.js --confirm --tu-thang=2024-01 --den-thang=2024-12
require('dotenv').config();
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { normalizeEventDate } = require('../lib/tableSyncEngine');
const { upsertReportFacts } = require('../lib/upsert');

const VIEW_NAME = 'V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU';
const VIEW_FILE = 'deploy/VIEW DSMART16_EOM/Thiết lập VIEW Hoá đơn theo khoảng giá trị Lịch sử (DSMART16_EOM).sql';
const SOURCE_NAME = 'DSMART16 - Lịch sử';
const LIVE_JOB_NAME = 'Hoá đơn theo khoảng giá trị - Live (DSMART16)';
const FIRST_MONTH = '2025-01';
const CLOSING_ENDS_DAY = 10; // DSMART chốt sổ tháng trước trong khoảng mùng 1 tới mùng 10

const monthIndex = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthFromIndex = (i) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

// Tháng gần nhất chắc chắn DSMART đã chốt xong, tính theo giờ Việt Nam.
function lastClosedMonth(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const current = vn.getUTCFullYear() * 12 + vn.getUTCMonth();
  return monthFromIndex(current - (vn.getUTCDate() > CLOSING_ENDS_DAY ? 1 : 2));
}

function monthArg(args, name, fallback) {
  const arg = args.filter(a => a.startsWith(`--${name}=`)).pop(); // gõ thêm vào cuối lệnh cũ thì lấy cái sau
  if (!arg) return fallback;
  const value = arg.slice(name.length + 3);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) throw new Error(`--${name} phải có dạng YYYY-MM`);
  return value;
}

async function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes('--confirm');
  const lastMonth = lastClosedMonth();
  const from = monthArg(args, 'tu-thang', FIRST_MONTH);
  const to = monthArg(args, 'den-thang', lastMonth);
  if (monthIndex(to) > monthIndex(lastMonth)) throw new Error(`Tháng ${to} chưa chốt sổ xong, chỉ lấy được tới tháng ${lastMonth}.`);
  if (monthIndex(from) > monthIndex(to)) throw new Error(`--tu-thang (${from}) phải trước hoặc bằng --den-thang (${to})`);

  const adminPool = await getPool('ADMIN');
  const liveJob = (await adminPool.request().input('name', sql.NVarChar(200), LIVE_JOB_NAME)
    .query('SELECT TargetDomain, MeasureColumnsJson FROM etl.SyncJobs WHERE Name = @name')).recordset[0];
  if (!liveJob) throw new Error(`Chưa có job "${LIVE_JOB_NAME}", chạy scripts/seedHoaDonKhoangGiaSync.js trước.`);
  const source = (await adminPool.request().input('name', sql.NVarChar(200), SOURCE_NAME)
    .query('SELECT Id FROM etl.DataSources WHERE Name = @name')).recordset[0];
  if (!source) throw new Error(`Chưa có Nguồn dữ liệu "${SOURCE_NAME}" ở trang ETL.`);

  const measureColumns = JSON.parse(liveJob.MeasureColumnsJson);
  const { pool: srcPool, engine } = await getConnection(source.Id, {}); // không khai requestTimeout: dùng mức chờ dài của job Lịch sử
  const exists = (await srcPool.request().query(`SELECT OBJECT_ID('dbo.${VIEW_NAME}') AS Id`)).recordset[0].Id;
  if (!exists) throw new Error(`Chưa có VIEW dbo.${VIEW_NAME} trên nguồn "${SOURCE_NAME}". Chạy file "${VIEW_FILE}" trước.`);
  const dwhPool = await getPool('DWH');

  let total = 0;
  const emptyMonths = [];
  // Tháng gần nhất trước: hay xem nhất, và nếu dừng giữa chừng thì phần thiếu là các tháng xa.
  for (let i = monthIndex(to); i >= monthIndex(from); i--) {
    const month = monthFromIndex(i);
    const startedAt = Date.now();
    let rows;
    try {
      rows = (await srcPool.request().input('thang', sql.VarChar(6), month.replace('-', ''))
        .query(`SELECT * FROM dbo.${VIEW_NAME} WHERE THANG = @thang`)).recordset;
      if (confirmed && rows.length) {
        await upsertReportFacts(dwhPool, rows.map(row => ({
          sourceSystem: `ds${source.Id}`,
          domain: liveJob.TargetDomain,
          entityCode: String(row.STK_ID).trim(),
          eventDate: normalizeEventDate(row.WORK_DATE, engine),
          dimensions: {},
          measures: Object.fromEntries(measureColumns.map(c => [c, row[c]]))
        })), { keepHistory: true });
      }
    } catch (err) {
      throw new Error(`Tháng ${month}: ${err.message}\n   Các tháng sau ${month} đã xong. Chạy lại lệnh cũ, thêm vào cuối --den-thang=${month} để làm tiếp.`);
    }
    const bills = rows.reduce((sum, r) => sum + measureColumns.filter(c => c.endsWith('TotalSL')).reduce((s, c) => s + Number(r[c] || 0), 0), 0);
    if (!rows.length) emptyMonths.push(month);
    total += rows.length;
    console.log(`  ${month}: ${rows.length} dòng, ${bills.toLocaleString('vi-VN')} hoá đơn (${Math.round((Date.now() - startedAt) / 1000)} giây)`);
    if (!confirmed) {
      console.log('\n(Chưa ghi gì, mới xem thử 1 tháng. Thêm --confirm để lấy hết.)');
      process.exit(0);
    }
  }
  if (emptyMonths.length) console.log(`ℹ️  Không có số trên DSMART16_EOM: ${emptyMonths.join(', ')}. Tháng đóng sau ngày tạo VIEW thì chạy lại file VIEW rồi chạy lại lệnh này.`);
  console.log(`✅ Xong, đã ghi ${total} dòng từ tháng ${from} tới tháng ${to}.`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('⛔ Lỗi:', err.message);
    process.exit(1);
  });
}

module.exports = { lastClosedMonth };
