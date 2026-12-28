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
// Số đọc từ DSMART phải khớp với "Doanh thu cuối ngày" của tháng đó thì mới cho sửa.
require('dotenv').config();
process.env.DWH_REQUEST_TIMEOUT_MS = String(30 * 60 * 1000); // cộng cả năm lâu hơn mức 30 giây mặc định; phải đặt trước khi nạp db.js
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { extractTable, transformRow } = require('../lib/tableSyncEngine');
const { reconcileDay } = require('../lib/salesDayReconcile');

const DOMAIN = 'doanhthu_nganhhang';
const CHECK_DOMAIN = 'doanhthu_chinhanh';
const DAY_MS = 24 * 60 * 60 * 1000;
const TOLERANCE = 0.001; // lệch tới 0,1% vẫn coi là khớp
const DELETE_CHUNK = 500;

const money = (n) => Math.round(n).toLocaleString('vi-VN');
const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (code) => String(code).trim().toUpperCase();
const matches = (a, b) => Math.abs(a - b) <= Math.abs(b) * TOLERANCE + 1;
const nextMonth = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };

function parseArgs(argv, thisMonth) {
  const opts = { nam: thisMonth.slice(0, 4), thang: null, confirm: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--confirm') opts.confirm = true;
    else if (argv[i] === '--nam' && /^20\d\d$/.test(argv[i + 1] || '')) { opts.nam = argv[i + 1]; i += 1; }
    else if (argv[i] === '--thang' && /^20\d\d-(0[1-9]|1[0-2])$/.test(argv[i + 1] || '')) { opts.thang = argv[i + 1]; i += 1; }
    else throw new Error('Chỉ nhận --nam YYYY, --thang YYYY-MM và --confirm.');
  }
  if (opts.confirm && !opts.thang) throw new Error('--confirm phải đi cùng --thang YYYY-MM.');
  if (opts.thang && opts.thang >= thisMonth) throw new Error('Chỉ sửa được tháng đã qua. Tháng này do job Live tự đối soát.');
  return opts;
}

/** Doanh thu từng tháng [from, to) đúng như báo cáo đang tính: mỗi mã mỗi ngày lấy dòng ghi mới nhất. */
async function monthlyTotals(pool, domain, measures, from, to) {
  const value = measures.map(m => `ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.${m}') AS FLOAT), 0)`).join(' + ');
  const result = await pool.request().input('domain', sql.VarChar(50), domain).input('from', sql.Date, from).input('to', sql.Date, to).query(`
    SELECT CONVERT(CHAR(7), EventDate, 120) AS Thang, SUM(DT) AS DT, COUNT(DISTINCT EventDate) AS SoNgay
    FROM (SELECT EventDate, ${value} AS DT, ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode + N'|' ORDER BY SyncedAt DESC) AS Moi
      FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to) x
    WHERE Moi = 1 GROUP BY CONVERT(CHAR(7), EventDate, 120)`);
  return new Map(result.recordset.map(r => [r.Thang, { dt: Number(r.DT) || 0, soNgay: r.SoNgay }]));
}

async function compareYear(dwhPool, year) {
  const range = [`${year}-01-01`, `${Number(year) + 1}-01-01`];
  const report = await monthlyTotals(dwhPool, DOMAIN, ['DoanhThuBanLe', 'DoanhThuBanBuon'], ...range);
  const daily = await monthlyTotals(dwhPool, CHECK_DOMAIN, ['doanhThu'], ...range);
  const wrong = [];
  for (const thang of [...new Set([...report.keys(), ...daily.keys()])].sort()) {
    const a = report.get(thang) || { dt: 0, soNgay: 0 }, b = daily.get(thang) || { dt: 0, soNgay: 0 };
    const ok = matches(a.dt, b.dt);
    if (!ok) wrong.push(thang);
    console.log(`${ok ? '  ' : '⚠️'} ${thang}: tổng hợp ${money(a.dt)} (${a.soNgay} ngày) | cuối ngày ${money(b.dt)} (${b.soNgay} ngày) | lệch ${money(a.dt - b.dt)}`);
  }
  if (!wrong.length) console.log('✅ Mọi tháng khớp nhau.');
  else console.log(`\n${wrong.length} tháng lệch. Tháng đã qua thì xem trước từng tháng: node scripts/doiSoatDoanhThuNganhHang.js --thang ${wrong[0]}`);
}

/** Dòng của nguồn khác (job Live) trong 1 tháng đã chốt mà khác số DSMART16_EOM: để lại thì báo cáo cộng thừa hoặc lấy nhầm. */
async function otherSourceRows(dwhPool, sourceSystem, from, to, factsByDay) {
  const { recordset } = await dwhPool.request().input('domain', sql.VarChar(50), DOMAIN).input('source', sql.VarChar(50), sourceSystem)
    .input('from', sql.Date, from).input('to', sql.Date, to).query(`
      SELECT Id, EntityCode, EventDate, Measures FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to AND SourceSystem <> @source`);
  return recordset.filter((r) => {
    const facts = factsByDay.get(isoDay(r.EventDate));
    if (!facts) return false; // ngày DSMART16_EOM không có gì: giữ
    const fact = facts.get(keyOf(r.EntityCode));
    const old = JSON.parse(r.Measures || '{}');
    return !fact || !['DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon'].every(k => Math.abs((Number(old[k]) || 0) - (Number(fact.measures[k]) || 0)) < 1);
  });
}

async function fixMonth(dwhPool, thang, confirmed) {
  const from = `${thang}-01`, to = nextMonth(thang);
  const admin = await getPool('ADMIN');
  const jobs = (await admin.request().input('domain', sql.VarChar(50), DOMAIN)
    .query("SELECT * FROM etl.SyncJobs WHERE TargetDomain = @domain AND Type = 'table' AND ExcludeCurrentMonth = 1")).recordset;
  if (jobs.length !== 1) throw new Error(`Cần đúng 1 job Lịch sử (DSMART16_EOM) của domain "${DOMAIN}", đang có ${jobs.length}.`);
  const job = jobs[0], sourceSystem = `ds${job.DataSourceId}`;

  const before = ((await monthlyTotals(dwhPool, DOMAIN, ['DoanhThuBanLe', 'DoanhThuBanBuon'], from, to)).get(thang) || { dt: 0 }).dt;
  const daily = (await monthlyTotals(dwhPool, CHECK_DOMAIN, ['doanhThu'], from, to)).get(thang) || { dt: 0, soNgay: 0 };

  console.log(`Đang đọc lại tháng ${thang} từ DSMART16_EOM, có thể mất vài phút...`);
  const conn = await getConnection(job.DataSourceId, { requestTimeout: 60 * 60 * 1000 });
  const { rows, ...meta } = await extractTable(conn, { ...job, UpdatedAtColumn: job.DateColumn }, from, null, to);
  const rowsByDay = new Map(), factsByDay = new Map();
  let source = 0, sourceSplit = 0;
  for (const row of rows) {
    const fact = transformRow(job, meta, row), day = isoDay(fact.eventDate);
    if (!rowsByDay.has(day)) { rowsByDay.set(day, []); factsByDay.set(day, new Map()); }
    rowsByDay.get(day).push(row);
    factsByDay.get(day).set(keyOf(fact.entityCode), fact);
    source += Number(fact.measures.DoanhThu) || 0;
    sourceSplit += (Number(fact.measures.DoanhThuBanLe) || 0) + (Number(fact.measures.DoanhThuBanBuon) || 0);
  }
  console.log(`Tháng ${thang}:\n   Báo cáo tổng hợp đang tính: ${money(before)}\n   DSMART16_EOM:               ${money(sourceSplit)} (${rowsByDay.size} ngày)\n   Doanh thu cuối ngày:        ${money(daily.dt)} (${daily.soNgay} ngày)`);
  if (!rows.length) throw new Error('DSMART16_EOM không có dòng nào của tháng này, không sửa gì.');
  if (!matches(source, daily.dt) || rowsByDay.size < daily.soNgay) {
    throw new Error('Số đọc từ DSMART16_EOM không khớp với "Doanh thu cuối ngày" nên KHÔNG sửa gì. Gửi lại các dòng trên để kiểm tra.');
  }

  let fixed = 0, removed = 0;
  const kept = [];
  for (let ms = Date.parse(from); ms < Date.parse(to); ms += DAY_MS) {
    const day = new Date(ms), label = isoDay(day);
    if (!rowsByDay.has(label)) continue;
    const r = await reconcileDay({
      readSource: async () => ({ rows: rowsByDay.get(label), ...meta }),
      job, dwhPool, day, now: new Date(), trustSource: true, dryRun: !confirmed, onWarn: () => {}
    });
    fixed += r.added + r.updated;
    removed += r.cleared;
    if (r.held.length) kept.push(`${label}: ${r.held[0]}`);
  }
  const others = await otherSourceRows(dwhPool, sourceSystem, from, to, factsByDay);
  if (confirmed) {
    for (let i = 0; i < others.length; i += DELETE_CHUNK) {
      await dwhPool.request().query(`DELETE FROM dwh.ReportFacts WHERE Id IN (${others.slice(i, i + DELETE_CHUNK).map(r => Number(r.Id)).join(', ')})`);
    }
  }
  kept.forEach(line => console.log(`⚠️  ${line} đang có mà DSMART16_EOM không có, giữ nguyên.`));
  console.log(`${confirmed ? '✅ Đã' : 'Sẽ'} thêm hoặc sửa ${fixed} dòng, bỏ ${removed} dòng DSMART không có, bỏ ${others.length} dòng cũ của job Live khác số đã chốt.`);
  if (!confirmed) { console.log('Đây là xem trước, chưa đổi gì. Thêm --confirm để thực hiện.'); return; }
  const after = ((await monthlyTotals(dwhPool, DOMAIN, ['DoanhThuBanLe', 'DoanhThuBanBuon'], from, to)).get(thang) || { dt: 0 }).dt;
  console.log(`Báo cáo tổng hợp tháng ${thang} sau khi sửa: ${money(after)}${matches(after, sourceSplit) ? ', khớp DSMART.' : '. ⚠️ VẪN CHƯA khớp DSMART, gửi lại toàn bộ các dòng này để kiểm tra.'}`);
}

async function main() {
  const thisMonth = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 7);
  const opts = parseArgs(process.argv.slice(2), thisMonth);
  const dwhPool = await getPool('DWH');
  if (opts.thang) await fixMonth(dwhPool, opts.thang, opts.confirm);
  else await compareYear(dwhPool, opts.nam);
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
