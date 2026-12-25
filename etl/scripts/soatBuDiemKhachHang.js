// scripts/soatBuDiemKhachHang.js — Soát lại điểm khách hàng đã đẩy sang đối tác CRM và đẩy bù khách bị sót (bản 14.97).
//
// VÌ SAO: trước bản 14.97, khách đổi điểm sau lượt chạy cuối cùng của ngày không được đẩy (xem jobs/pushCsPointSync.js:fetchChangedCardIdsLive()), CRM giữ điểm cũ
// tới khi khách có giao dịch mới. Bản 14.97 chỉ hết sót từ lúc triển khai, khách đã sót trước đó phải soát bằng script này.
//
// CÁCH SOÁT: cộng điểm hiện tại của từng khách trên DSMART16 (đúng công thức job đang dùng), so với điểm lần cuối đã đẩy ở etl.CsPointLastPushed. Khách cần đẩy bù:
//   1. Đã từng đẩy, nay điểm khác.
//   2. Chưa từng đẩy, nhưng có giao dịch điểm từ ngày 17/12/2026 (ngày bắt đầu ghi nhận ở etl.CsPointLastPushed), đáng lẽ job đã phải đẩy. Đổi ngày bằng --tu-ngay=YYYY-MM-DD.
// Khách chưa từng đẩy và không có giao dịch từ ngày đó chỉ được đếm. Thêm --tat-ca mới đẩy nhóm này (có thể hàng trăm nghìn khách, hỏi đối tác trước).
//
// AN TOÀN: chạy lại bao nhiêu lần cũng được, khách đã khớp điểm thì bỏ qua. Mỗi lần chạy đẩy tối đa --gioi-han khách (mặc định 1000), chạy lại để đẩy tiếp.
// Bảng đích chỉ thêm dòng mới, đúng cách job đang làm. Không đụng mốc đồng bộ của job.
//
// Cách dùng (trong thư mục etl):
//   node scripts/soatBuDiemKhachHang.js                              (chỉ xem, không đẩy)
//   node scripts/soatBuDiemKhachHang.js --confirm                    (đẩy tối đa 1000 khách)
//   node scripts/soatBuDiemKhachHang.js --confirm --gioi-han=5000
require('dotenv').config();
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { fetchTotalsByCustId, pushToLoyaltySync, POINT_EPSILON } = require('../jobs/pushCsPointSync');

const DEFAULT_LIMIT = 1000;
const BATCH_SIZE = 200;
const FIRST_DAY = '2026-12-17';

async function findCustomersToFix({ srcPool, adminPool, firstDay = FIRST_DAY, includeNeverPushed = false }) {
  const pushedRows = (await adminPool.request().query('SELECT RTRIM(CustId) AS CustId, Point FROM etl.CsPointLastPushed')).recordset;
  const pushed = new Map(pushedRows.map(r => [r.CustId, Number(r.Point)]));

  const current = (await srcPool.request().query(`
    SELECT RTRIM(CUST_ID) AS CustId, SUM(RFN_AMT) AS Point, MAX(LAST_DATE) AS LastDate
    FROM dbo.CRD_INFO WHERE RTRIM(CUST_ID) <> '' GROUP BY RTRIM(CUST_ID)
  `)).recordset;

  const changed = [], missed = [], neverPushed = [];
  for (const row of current) {
    const point = Number(row.Point) || 0;
    if (pushed.has(row.CustId)) {
      if (Math.abs(pushed.get(row.CustId) - point) >= POINT_EPSILON) changed.push({ custId: row.CustId, old: pushed.get(row.CustId), point });
    } else if (row.LastDate && row.LastDate.toISOString().slice(0, 10) >= firstDay) missed.push({ custId: row.CustId, old: null, point });
    else neverPushed.push({ custId: row.CustId, old: null, point });
  }
  return { total: current.length, changed, missed, neverPushed, todo: [...changed, ...missed, ...(includeNeverPushed ? neverPushed : [])] };
}

async function pushCustomers({ srcPool, destPool, adminPool, custIds, onProgress = () => {} }) {
  let pushedCount = 0;
  for (let i = 0; i < custIds.length; i += BATCH_SIZE) {
    // Đọc lại điểm ngay trước khi đẩy: từ lúc soát tới giờ khách có thể đã đổi điểm, hoặc job tự động đã đẩy rồi (pushToLoyaltySync() tự bỏ qua).
    const totals = await fetchTotalsByCustId(srcPool, custIds.slice(i, i + BATCH_SIZE));
    pushedCount += await pushToLoyaltySync(destPool, adminPool, totals);
    onProgress(Math.min(i + BATCH_SIZE, custIds.length), pushedCount);
  }
  return pushedCount;
}

async function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes('--confirm');
  const limitArg = args.find(a => a.startsWith('--gioi-han='));
  const limit = limitArg ? Number(limitArg.split('=')[1]) : DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit <= 0) throw new Error('--gioi-han phải là số nguyên lớn hơn 0');

  const dayArg = args.find(a => a.startsWith('--tu-ngay='));
  const firstDay = dayArg ? dayArg.split('=')[1] : FIRST_DAY;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDay)) throw new Error('--tu-ngay phải có dạng YYYY-MM-DD');

  const adminPool = await getPool('ADMIN');
  const jobs = (await adminPool.request().query("SELECT Id, Name, DataSourceId, DestinationDataSourceId FROM etl.SyncJobs WHERE Type = 'push'")).recordset;
  if (jobs.length !== 1) throw new Error(`Cần đúng 1 job loại "Đẩy ra ngoài", đang có ${jobs.length}.`);
  const { pool: srcPool } = await getConnection(jobs[0].DataSourceId, { requestTimeout: 10 * 60 * 1000 });

  const found = await findCustomersToFix({ srcPool, adminPool, firstDay, includeNeverPushed: args.includes('--tat-ca') });
  console.log(`Tổng số khách trên DSMART: ${found.total}. Xét giao dịch từ ngày ${firstDay}.`);
  console.log(`  Đã đẩy nhưng điểm đang khác:                      ${found.changed.length} khách`);
  console.log(`  Có giao dịch từ ngày đó mà chưa từng đẩy:         ${found.missed.length} khách`);
  console.log(`  Chưa từng đẩy, không có giao dịch từ ngày đó:     ${found.neverPushed.length} khách${args.includes('--tat-ca') ? '' : ' (không đẩy, trừ khi thêm --tat-ca)'}`);
  for (const c of found.todo.slice(0, 10)) console.log(`    ví dụ: khách ${c.custId}, CRM đang giữ ${c.old ?? '(chưa có)'}, điểm thật ${c.point}`);

  if (!confirmed) {
    console.log('\n(Chưa đẩy gì — đây là xem trước. Thêm --confirm để đẩy bù.)');
    process.exit(0);
  }
  const { pool: destPool } = await getConnection(jobs[0].DestinationDataSourceId);
  const custIds = found.todo.slice(0, limit).map(c => c.custId);
  const count = await pushCustomers({ srcPool, destPool, adminPool, custIds, onProgress: (done, n) => console.log(`  ${done}/${custIds.length} khách, đã đẩy ${n}`) });
  const left = found.todo.length - custIds.length;
  console.log(`✅ Đã đẩy bù ${count} khách.${left ? ` Còn ${left} khách, chạy lại lệnh này để đẩy tiếp.` : ''}`);
  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('⛔ Lỗi:', err.message);
    process.exit(1);
  });
}

module.exports = { findCustomersToFix, pushCustomers };
