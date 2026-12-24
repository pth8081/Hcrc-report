// scripts/doiSoatBanBuonChiTiet.js — CHẠY 1 LẦN sau khi tạo lại VIEW vw_BanBuonChiTiet ở bản 14.91 (bỏ giao dịch đã huỷ).
// So từng ngày bán buôn trong kho dữ liệu với DSMART16, sửa dòng khác và xoá dòng không còn trên DSMART16, không phải chờ job tự làm dần.
// Chỉ đụng domain `banbuon_chitiet` (CTTV/Horeca/Khách buôn ở báo cáo MTD theo kế hoạch, báo cáo Bán buôn chi tiết theo khách hàng).
//
//   node scripts/doiSoatBanBuonChiTiet.js                              xem trước tháng này, không đổi gì
//   node scripts/doiSoatBanBuonChiTiet.js --confirm                    thực hiện
//   node scripts/doiSoatBanBuonChiTiet.js --tu 2026-11-01 --confirm    từ ngày khác
//
// Ngày mà DSMART16 không có dòng nào, hoặc thiếu quá nửa số dòng, thì giữ nguyên và báo ra.
require('dotenv').config();
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { extractTable } = require('../lib/tableSyncEngine');
const { reconcileDay } = require('../lib/salesDayReconcile');

const DOMAIN = 'banbuon_chitiet';
const DAY_MS = 24 * 60 * 60 * 1000;
const money = (n) => Math.round(n).toLocaleString('vi-VN');

async function main() {
  const confirmed = process.argv.includes('--confirm');
  const now = new Date();
  const today = new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const args = process.argv.slice(2).filter(a => a !== '--confirm');
  if (args.length && !(args.length === 2 && args[0] === '--tu')) throw new Error('Chỉ nhận --confirm và --tu YYYY-MM-DD.');
  const from = args.length ? args[1] : `${today.slice(0, 7)}-01`;
  const parsed = new Date(`${from}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== from || from > today) {
    throw new Error('Ngày sau --tu phải dạng YYYY-MM-DD và không sau hôm nay.');
  }

  const admin = await getPool('ADMIN'), dwhPool = await getPool('DWH');
  const jobs = (await admin.request().input('domain', sql.VarChar(50), DOMAIN)
    .query("SELECT * FROM etl.SyncJobs WHERE TargetDomain = @domain AND Type = 'table'")).recordset;
  if (jobs.length !== 1) throw new Error(`Cần đúng 1 job đồng bộ domain "${DOMAIN}", đang có ${jobs.length}.`);
  const job = jobs[0];
  const conn = await getConnection(job.DataSourceId, { requestTimeout: 10 * 60 * 1000 });

  const view = await conn.adapter.query(conn.pool, `SELECT OBJECT_DEFINITION(OBJECT_ID('${job.SourceSchema}.${job.SourceTable}')) AS d`, {});
  if (!view[0] || !view[0].d) console.log('⚠️  Không đọc được nội dung VIEW nên không kiểm tra được đã chạy lại file VIEW (bước 1) chưa. Bạn tự kiểm tra giúp.');
  else if (!/STATUS\s*<>\s*'D'/i.test(view[0].d)) {
    throw new Error(`VIEW ${job.SourceTable} trên DSMART16 còn bản cũ, chưa bỏ phiếu đã huỷ. Chạy lại file VIEW trước (bước 1).`);
  }

  let removed = 0, removedAmount = 0, changed = 0;
  for (let ms = Date.parse(from); ms <= Date.parse(today); ms += DAY_MS) {
    const day = new Date(ms), label = day.toISOString().slice(0, 10);
    const r = await reconcileDay({
      readSource: (a, b) => extractTable(conn, job, a, null, b),
      job, dwhPool, day, now, trustSource: true, dryRun: !confirmed, onWarn: () => {}
    });
    const amount = r.gone.reduce((sum, old) => sum + (JSON.parse(old.Measures || '{}').DoanhThu || 0), 0);
    removed += r.cleared; removedAmount += amount; changed += r.added + r.updated;
    if (r.held.length) console.log(`⚠️  ${label}: DSMART16 thiếu ${r.held[0]}, giữ nguyên số cũ.`);
    else if (r.cleared || r.added || r.updated) console.log(`   ${label}: bỏ ${r.cleared} dòng (doanh thu ${money(amount)}đ), thêm ${r.added}, sửa ${r.updated}.`);
  }
  console.log(`${confirmed ? '✅ Đã' : 'Sẽ'} bỏ ${removed} dòng, doanh thu ${money(removedAmount)}đ; thêm hoặc sửa ${changed} dòng. Từ ${from} tới ${today}.`);
  if (!confirmed) console.log('Đây là xem trước, chưa đổi gì. Thêm --confirm để thực hiện.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
