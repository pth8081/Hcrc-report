// scripts/doiSoatDoanhThuNganhHang.js — So doanh thu theo ngành hàng (domain `doanhthu_nganhhang`, nguồn của "Báo cáo tổng hợp doanh thu siêu thị") với nguồn
// của 4 báo cáo "Doanh thu cuối ngày" (`doanhthu_chinhanh`) theo từng tháng, và sửa lại đúng 1 tháng đã chốt bị lệch (bản 15.8).
// CHỈ ĐỌC domain `doanhthu_chinhanh`, không bao giờ ghi hay xoá: số của 4 báo cáo "Doanh thu cuối ngày" không đổi.
//
//   node scripts/doiSoatDoanhThuNganhHang.js                              so từng tháng năm nay, không đổi gì
//   node scripts/doiSoatDoanhThuNganhHang.js --nam 2025                   so từng tháng năm khác, không đổi gì
//   node scripts/doiSoatDoanhThuNganhHang.js --thang 2026-09              đọc lại tháng đó từ DSMART16_EOM, cho xem trước, không đổi gì
//   node scripts/doiSoatDoanhThuNganhHang.js --thang 2026-09 --confirm    sửa tháng đó
//
// Không xoá trước rồi đọc lại: chỉ sửa dòng khác, bỏ dòng DSMART không có, nên báo cáo không bị trống lúc chạy.
// Số đọc từ DSMART phải khớp với "Doanh thu cuối ngày" ở TỪNG KHO, TỪNG NGÀY thì mới cho sửa. Tháng vừa hết phải đợi tới ngày 11, sau khi DSMART chốt sổ.
require('dotenv').config();
process.env.DWH_REQUEST_TIMEOUT_MS = String(30 * 60 * 1000); // cộng cả năm lâu hơn mức 30 giây mặc định; phải đặt trước khi nạp db.js
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { extractTable, transformRow } = require('../lib/tableSyncEngine');
const { reconcileDay } = require('../lib/salesDayReconcile');

const DOMAIN = 'doanhthu_nganhhang';
const CHECK_DOMAIN = 'doanhthu_chinhanh';
const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSING_ENDS_DAY = 10; // DSMART chốt sổ tháng trước xong trước ngày 11, như job Lịch sử (lib/tableSyncEngine.js)
const MONTH_TOLERANCE = 1000000; // so tháng: chênh dưới 1 triệu coi là khớp
const STORE_DAY_TOLERANCE = 1000; // so từng kho từng ngày trước khi sửa
const DELETE_CHUNK = 500;
let fixing = false; // đang ghi dở

const money = (n) => Math.round(n).toLocaleString('vi-VN');
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (code) => String(code).trim().toUpperCase();
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
const nextMonth = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };

function parseArgs(argv, today) {
  const thisMonth = today.slice(0, 7);
  const opts = { nam: thisMonth.slice(0, 4), thang: null, confirm: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--confirm') opts.confirm = true;
    else if (argv[i] === '--nam' && /^20\d\d$/.test(argv[i + 1] || '')) { opts.nam = argv[i + 1]; i += 1; }
    else if (argv[i] === '--thang' && /^20\d\d-(0[1-9]|1[0-2])$/.test(argv[i + 1] || '')) { opts.thang = argv[i + 1]; i += 1; }
    else throw new Error('Chỉ nhận --nam YYYY, --thang YYYY-MM và --confirm.');
  }
  if (opts.confirm && !opts.thang) throw new Error('--confirm phải đi cùng --thang YYYY-MM.');
  if (opts.thang && opts.thang >= thisMonth) throw new Error('Chỉ sửa được tháng đã qua. Tháng này do job Live tự đối soát.');
  if (opts.thang && nextMonth(opts.thang).slice(0, 7) === thisMonth && Number(today.slice(8)) <= CLOSING_ENDS_DAY) {
    throw new Error(`DSMART có thể chưa chốt sổ tháng ${opts.thang}. Từ ngày ${CLOSING_ENDS_DAY + 1} hãy chạy lại.`);
  }
  return opts;
}

const amount = (measure) => `ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.${measure}') AS FLOAT), 0)`;
const REPORT = { domain: DOMAIN, dt: `${amount('DoanhThuBanLe')} + ${amount('DoanhThuBanBuon')}`, all: amount('DoanhThu'), thieu: "CASE WHEN JSON_VALUE(Measures, '$.DoanhThuBanLe') IS NULL THEN 1 ELSE 0 END" }; // dt: cột "Tổng cộng" của báo cáo tổng hợp
const DAILY = { domain: CHECK_DOMAIN, dt: amount('doanhThu'), all: amount('doanhThu'), thieu: '0' };

/** Doanh thu từng tháng [from, to) đúng như báo cáo đang tính: mỗi mã mỗi ngày lấy dòng ghi mới nhất. */
async function monthlyTotals(pool, { domain, dt, all, thieu }, from, to) {
  const result = await pool.request().input('domain', sql.VarChar(50), domain).input('from', sql.Date, from).input('to', sql.Date, to).query(`
    SELECT CONVERT(CHAR(7), EventDate, 120) AS Thang, SUM(DT) AS DT, SUM(TatCa) AS TatCa, SUM(CASE WHEN TatCa <> 0 THEN Thieu ELSE 0 END) AS Thieu, COUNT(DISTINCT EventDate) AS SoNgay
    FROM (SELECT EventDate, ${dt} AS DT, ${all} AS TatCa, ${thieu} AS Thieu, ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode + N'|' ORDER BY SyncedAt DESC) AS Moi
      FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to) x
    WHERE Moi = 1 GROUP BY CONVERT(CHAR(7), EventDate, 120)`);
  return new Map(result.recordset.map(r => [r.Thang, { dt: Number(r.DT) || 0, all: Number(r.TatCa) || 0, thieu: r.Thieu, soNgay: r.SoNgay }]));
}
const reportTotal = async (pool, thang) => ((await monthlyTotals(pool, REPORT, `${thang}-01`, nextMonth(thang))).get(thang) || { dt: 0 }).dt;

async function compareYear(dwhPool, year, thisMonth) {
  const range = [`${year}-01-01`, `${Number(year) + 1}-01-01`];
  const report = await monthlyTotals(dwhPool, REPORT, ...range), daily = await monthlyTotals(dwhPool, DAILY, ...range);
  const none = { dt: 0, all: 0, thieu: 0, soNgay: 0 }, wrong = [];
  for (const thang of [...new Set([...report.keys(), ...daily.keys()])].sort()) {
    const a = report.get(thang) || none, b = daily.get(thang) || none;
    const tolerance = thang === thisMonth ? Math.max(MONTH_TOLERANCE, b.dt * 0.001) : MONTH_TOLERANCE; // tháng đang chạy: 2 nguồn đọc lệch nhau vài phút
    const ok = near(a.dt, b.dt, tolerance), only232 = !ok && !a.thieu && near(a.all, b.dt, tolerance);
    if (!ok && !only232) wrong.push(thang);
    console.log(`${ok || only232 ? '  ' : '⚠️'} ${thang}: tổng hợp ${money(a.dt)} (${a.soNgay} ngày) | cuối ngày ${money(b.dt)} (${b.soNgay} ngày) | lệch ${money(a.dt - b.dt)}${
      only232 ? ' (là giao dịch mã 232, không thuộc bán lẻ hay bán buôn, không phải lỗi)' : ''}${a.thieu ? `, ${a.thieu} dòng cũ chưa tách bán lẻ, bán buôn` : ''}`);
  }
  if (!wrong.length) { console.log('✅ Mọi tháng 2 nguồn khớp nhau.'); return; }
  const past = wrong.filter(t => t < thisMonth);
  console.log(`\n⚠️  Lệch ${wrong.length} tháng: ${wrong.join(', ')}.${past.length ? ` Xem trước từng tháng: node scripts/doiSoatDoanhThuNganhHang.js --thang ${past[0]}` : ''}`);
}

/** "Doanh thu cuối ngày" từng kho từng ngày của tháng: "ngày|kho" -> doanh thu. */
async function dailyByStore(dwhPool, from, to) {
  const { recordset } = await dwhPool.request().input('domain', sql.VarChar(50), CHECK_DOMAIN).input('from', sql.Date, from).input('to', sql.Date, to).query(`
    SELECT EntityCode, EventDate, DT FROM (SELECT EntityCode, EventDate, ${DAILY.dt} AS DT, ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode + N'|' ORDER BY SyncedAt DESC) AS Moi
      FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to) x WHERE Moi = 1`);
  const totals = new Map();
  for (const r of recordset) { const k = `${isoDay(r.EventDate)}|${keyOf(r.EntityCode)}`; totals.set(k, (totals.get(k) || 0) + Number(r.DT)); }
  return totals;
}

/**
 * Dòng thừa của tháng: mã mà DSMART16_EOM không có (đổi ngành hàng, giao dịch đã huỷ), và dòng của job Live khác số đã chốt. Để lại thì báo cáo cộng thừa hoặc lấy nhầm.
 * Chỉ gọi sau khi đã khớp từng kho từng ngày với "Doanh thu cuối ngày", nên mã không có ở DSMART chắc chắn là thừa.
 */
async function findStaleRows(dwhPool, sourceSystem, from, to, factsByDay) {
  const { recordset } = await dwhPool.request().input('domain', sql.VarChar(50), DOMAIN).input('from', sql.Date, from).input('to', sql.Date, to).query(`
    SELECT Id, SourceSystem, EntityCode, EventDate, Measures FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to`);
  return recordset.filter((r) => {
    const fact = (factsByDay.get(isoDay(r.EventDate)) || new Map()).get(keyOf(r.EntityCode));
    if (!fact) return true;
    if (r.SourceSystem === sourceSystem) return false; // số khác thì reconcileDay() sửa
    const old = JSON.parse(r.Measures || '{}');
    return !['DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon'].every(k => near(Number(old[k]) || 0, Number(fact.measures[k]) || 0, 1));
  });
}

async function fixMonth(dwhPool, thang, confirmed) {
  const from = `${thang}-01`, to = nextMonth(thang);
  const admin = await getPool('ADMIN');
  const jobs = (await admin.request().input('domain', sql.VarChar(50), DOMAIN)
    .query("SELECT * FROM etl.SyncJobs WHERE TargetDomain = @domain AND Type = 'table' AND ExcludeCurrentMonth = 1")).recordset;
  if (jobs.length !== 1) throw new Error(`Cần đúng 1 job Lịch sử (DSMART16_EOM) của domain "${DOMAIN}", đang có ${jobs.length}.`);
  const job = jobs[0];
  const before = await reportTotal(dwhPool, thang), daily = await dailyByStore(dwhPool, from, to);

  console.log(`Đang đọc lại tháng ${thang} từ DSMART16_EOM, có thể mất vài phút...`);
  const conn = await getConnection(job.DataSourceId, { requestTimeout: 60 * 60 * 1000 });
  const { rows, ...meta } = await extractTable(conn, { ...job, UpdatedAtColumn: job.DateColumn }, from, null, to);
  if (!rows.length) throw new Error('DSMART16_EOM không có dòng nào của tháng này, không sửa gì.');
  const rowsByDay = new Map(), factsByDay = new Map(), sourceByStore = new Map();
  let total = 0, split = 0;
  for (const row of rows) {
    const fact = transformRow(job, meta, row), day = isoDay(fact.eventDate), dt = Number(fact.measures.DoanhThu) || 0;
    if (!rowsByDay.has(day)) { rowsByDay.set(day, []); factsByDay.set(day, new Map()); }
    rowsByDay.get(day).push(row);
    factsByDay.get(day).set(keyOf(fact.entityCode), fact);
    const k = `${day}|${keyOf(fact.dimensions.STK_ID)}`;
    sourceByStore.set(k, (sourceByStore.get(k) || 0) + dt);
    total += dt;
    split += (Number(fact.measures.DoanhThuBanLe) || 0) + (Number(fact.measures.DoanhThuBanBuon) || 0);
  }
  console.log(`Tháng ${thang}:\n   Báo cáo tổng hợp đang tính: ${money(before)}\n   DSMART16_EOM:               ${money(split)}${
    near(total, split, 1) ? '' : `, thêm ${money(total - split)} mã 232 không thuộc bán lẻ hay bán buôn`}\n   Doanh thu cuối ngày:        ${money([...daily.values()].reduce((a, b) => a + b, 0))}`);

  const off = [...new Set([...daily.keys(), ...sourceByStore.keys()])].sort()
    .filter(k => !near(sourceByStore.get(k) || 0, daily.get(k) || 0, STORE_DAY_TOLERANCE));
  if (off.length) {
    off.slice(0, 20).forEach((k) => { const [day, stk] = k.split('|'); console.log(`   ${day} kho ${stk}: DSMART ${money(sourceByStore.get(k) || 0)} | cuối ngày ${money(daily.get(k) || 0)}`); });
    throw new Error(`Số đọc từ DSMART16_EOM khác "Doanh thu cuối ngày" ở ${off.length} kho-ngày${off.length > 20 ? ' (ở trên là 20 dòng đầu)' : ''} nên KHÔNG sửa gì. Gửi lại các dòng trên để kiểm tra.`);
  }

  const stale = await findStaleRows(dwhPool, `ds${job.DataSourceId}`, from, to, factsByDay);
  const staleTotal = stale.reduce((sum, row) => sum + (Number(JSON.parse(row.Measures || '{}').DoanhThu) || 0), 0);
  let fixed = 0;
  fixing = confirmed;
  for (const [label, dayRows] of rowsByDay) {
    const r = await reconcileDay({
      readSource: async () => ({ rows: dayRows, ...meta }),
      job, dwhPool, day: new Date(`${label}T00:00:00Z`), now: new Date(), trustSource: true, dryRun: !confirmed, onWarn: () => {}
    });
    fixed += r.added + r.updated;
  }
  if (confirmed) {
    for (let i = 0; i < stale.length; i += DELETE_CHUNK) {
      await dwhPool.request().query(`DELETE FROM dwh.ReportFacts WHERE Domain = '${DOMAIN}' AND Id IN (${stale.slice(i, i + DELETE_CHUNK).map(r => Number(r.Id)).join(', ')})`);
    }
  }
  console.log(`${confirmed ? '✅ Đã' : 'Sẽ'} thêm hoặc sửa ${fixed} dòng, bỏ ${stale.length} dòng thừa (doanh thu ${money(staleTotal)}).`);
  if (!confirmed) stale.slice(0, 5).forEach(row => console.log(`   dòng thừa: ${isoDay(row.EventDate)} mã ${row.EntityCode}, doanh thu ${money(Number(JSON.parse(row.Measures || '{}').DoanhThu) || 0)}`));
  if (!confirmed) { console.log(`Sau khi sửa, báo cáo tổng hợp tháng ${thang} sẽ là ${money(split)}. Đây là xem trước, chưa đổi gì. Thêm --confirm để thực hiện.`); return; }
  fixing = false;
  const after = await reportTotal(dwhPool, thang);
  console.log(`Báo cáo tổng hợp tháng ${thang} sau khi sửa: ${money(after)}${near(after, split, STORE_DAY_TOLERANCE) ? ', khớp DSMART.' : '. ⚠️ CHƯA khớp DSMART, gửi lại toàn bộ các dòng này để kiểm tra.'}`);
}

async function main() {
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const opts = parseArgs(process.argv.slice(2), today);
  const dwhPool = await getPool('DWH');
  if (opts.thang) await fixMonth(dwhPool, opts.thang, opts.confirm);
  else await compareYear(dwhPool, opts.nam, today.slice(0, 7));
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  if (fixing) console.error('⚠️  Tháng này có thể đang sửa dở. Chạy lại đúng lệnh vừa rồi cho tới khi báo "khớp DSMART".');
  process.exit(1);
});
