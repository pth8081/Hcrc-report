// lib/dailyStoreReport.js — Đọc báo cáo "mỗi dòng = 1 mã hàng, 1 siêu thị, 1 ngày"
// (definition.dailyByStore, bản 14.63, hiện chỉ dùng cho "san-luong-ban-sku").
//
// Vì sao không dùng runReport(): câu đó lọc siêu thị bằng JSON_VALUE và sắp xếp lại
// TOÀN BỘ khoảng ngày ở mỗi trang, nên khoảng ngày rộng là quá 15 giây -> đối tác nhận
// lỗi 500. Domain này còn có 2 job cùng ghi (Live + Lịch sử) nên ngày cũ ra 2 dòng trùng.
//
// Cách làm ở đây:
//   1. Đếm số dòng từng ngày trên index (Domain, EventDate) INCLUDE EntityCode, nhớ lại vài phút.
//   2. Từ số trang suy ra đúng (các) ngày cần đọc, chỉ đọc ngày đó.
//   3. Mỗi (EntityCode, ngày) lấy 1 dòng mới đồng bộ nhất — cùng tiêu chí khử trùng với
//      rp-server/lib/reportEngine.js (dedupeOverlapSync).
// Mã kho lấy từ đầu EntityCode ("<STK_ID>_<SKU_ID>", xem VIEW V_HCRC_DOANHTHU_SKU_NGANHHANG).
//
// Thứ tự: ngày cũ trước, hôm nay ở cuối; trong 1 ngày xếp theo Id nhỏ nhất của mã (dòng đồng bộ
// trước đứng trước). Job đồng bộ chạy giữa lúc đối tác đang lấy nhiều trang thì mã mới vào CUỐI
// ngày, không làm xê dịch các trang đã lấy. Ngày cuối của khoảng không bị chặn bởi số đếm đã nhớ
// nên mã mới thêm vẫn lấy được. Còn 1 trường hợp có thể lệch: ngày KHÔNG phải ngày cuối có thêm mã
// giữa chừng — vì vậy tài liệu đối tác khuyên lấy từng ngày một (from = to).
const { sql } = require('../db');
const { parseRow } = require('./reportEngine');
const { MARKER_DOMAIN } = require('./snapshotDay');

const MAX_DAYS = 31;
const COUNT_CHUNK_DAYS = 7;
const MAX_SQL_INT = 2147483647;
const COUNT_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const countCache = new Map(); // khoá -> { expiresAt, days: Promise<[{ date, count }]> }

const HOW_TO = 'Ví dụ đúng: ?from=2026-12-01&to=2026-12-18 (định dạng YYYY-MM-DD).';

function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return s >= '2000-01-01' && !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const todayVn = () => new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Nhận from/to, eventDate[from]/eventDate[to], hoặc eventDate=<1 ngày>.
// Trả { from, to } hoặc { error } — KHÔNG âm thầm bỏ qua tham số sai rồi quét cả lịch sử.
function parseRange(query) {
  const nested = query.eventDate;
  let from = query.from;
  let to = query.to;
  if (typeof nested === 'string') { from = from || nested; to = to || nested; }
  else if (nested && typeof nested === 'object') { from = from || nested.from; to = to || nested.to; }

  if (!from) return { error: `Thiếu ngày bắt đầu "from". ${HOW_TO}` };
  if (!to) to = todayVn();
  for (const [name, value] of [['from', from], ['to', to]]) {
    if (!isValidDate(value)) return { error: `Ngày "${name}" không đúng: "${String(value).slice(0, 30)}". ${HOW_TO}` };
  }
  if (from > to) return { error: `Ngày bắt đầu ${from} sau ngày kết thúc ${to}. ${HOW_TO}` };
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days > MAX_DAYS) return { error: `Khoảng ${days} ngày quá rộng, mỗi lần gọi tối đa ${MAX_DAYS} ngày. Hãy chia thành nhiều lần gọi.` };
  return { from, to };
}

function newRequest(pool, domain, stkIds, maHang) {
  const request = pool.request().input('domain', sql.VarChar(50), domain);
  stkIds.forEach((stk, i) => request.input(`stk${i}`, sql.NVarChar(50), stk));
  (maHang || []).forEach((code, i) => request.input(`mh${i}`, sql.NVarChar(50), code));
  return request;
}

// maHang: danh sách mã hàng cần lấy, null = mọi mã (bản 14.68).
const whereMaHang = (maHang) => (maHang ? `AND f.MaHangHienThi IN (${maHang.map((_, i) => `@mh${i}`).join(', ')})` : '');

const joinStores = (stkIds) => `
  JOIN (VALUES ${stkIds.map((_, i) => `(@stk${i})`).join(', ')}) s(Stk)
    ON s.Stk = CAST(RTRIM(LEFT(f.EntityCode, CHARINDEX('_', f.EntityCode + '_') - 1)) AS NVARCHAR(50))`;

// Đếm từng đoạn 7 ngày: khoảng 31 ngày mà đếm 1 câu thì có thể chạm giới hạn 15 giây của 1 câu SQL.
async function queryDayCounts(pool, domain, { from, to }, stkIds, maHang) {
  const days = [];
  for (let start = Date.parse(from); start <= Date.parse(to); start += COUNT_CHUNK_DAYS * DAY_MS) {
    const end = Math.min(start + (COUNT_CHUNK_DAYS - 1) * DAY_MS, Date.parse(to));
    const result = await newRequest(pool, domain, stkIds, maHang)
      .input('from', sql.Date, new Date(start).toISOString().slice(0, 10))
      .input('to', sql.Date, new Date(end).toISOString().slice(0, 10))
      .query(`
        SELECT f.EventDate, COUNT(DISTINCT f.EntityCode) AS SoDong
        FROM dwh.ReportFacts f ${joinStores(stkIds)}
        WHERE f.Domain = @domain AND f.EventDate BETWEEN @from AND @to ${whereMaHang(maHang)}
        GROUP BY f.EventDate ORDER BY f.EventDate
      `);
    for (const r of result.recordset) days.push({ date: r.EventDate.toISOString().slice(0, 10), count: r.SoDong });
  }
  return days;
}

// Nhớ cả lượt đang chạy (promise): đối tác gọi nhiều trang cùng lúc thì chỉ đếm 1 lần.
function loadDayCounts(pool, domain, range, stkIds, maHang) {
  const now = Date.now();
  for (const [k, v] of countCache) if (v.expiresAt <= now) countCache.delete(k);
  const key = JSON.stringify([domain, range.from, range.to, stkIds, maHang]);
  if (!countCache.has(key)) {
    const days = queryDayCounts(pool, domain, range, stkIds, maHang);
    countCache.set(key, { expiresAt: now + COUNT_TTL_MS, days });
    days.catch(() => countCache.delete(key)); // lỗi thì lần gọi sau đếm lại
  }
  return countCache.get(key).days;
}

// 1 dòng/mã/ngày trong [from, to], bản đồng bộ mới nhất, theo thứ tự nêu ở đầu file.
async function fetchRows(pool, domain, { from, to }, { skip, take }, stkIds, maHang) {
  const result = await newRequest(pool, domain, stkIds, maHang)
    .input('from', sql.Date, from).input('to', sql.Date, to).input('skip', sql.Int, skip).input('take', sql.Int, take)
    .query(`
      SELECT r.*
      FROM (
        SELECT f.EventDate, f.EntityCode, MIN(f.Id) AS FirstId
        FROM dwh.ReportFacts f ${joinStores(stkIds)}
        WHERE f.Domain = @domain AND f.EventDate BETWEEN @from AND @to ${whereMaHang(maHang)}
        GROUP BY f.EventDate, f.EntityCode ORDER BY f.EventDate, MIN(f.Id)
        OFFSET @skip ROWS FETCH NEXT @take ROWS ONLY
      ) k
      CROSS APPLY (
        SELECT TOP 1 x.Id, x.SourceSystem, x.EntityCode, x.EventDate, x.Dimensions, x.Measures, x.SyncedAt
        FROM dwh.ReportFacts x
        WHERE x.Domain = @domain AND x.EntityCode = k.EntityCode AND x.EventDate = k.EventDate
        ORDER BY x.SyncedAt DESC, x.Id DESC
      ) r
      ORDER BY k.EventDate, k.FirstId
    `);
  return result.recordset.map(r => ({ ...parseRow(r), eventDate: r.EventDate.toISOString().slice(0, 10) }));
}

// Số của hôm nay tính tới lúc nào (bản 14.90): giờ ETL bắt đầu đọc DSMART ở lượt đối soát gần nhất, xem etl/lib/salesDayReconcile.js.
// null = ETL chưa chạy bản 14.90.
async function loadReadTime(pool, domain) {
  const result = await pool.request()
    .input('marker', sql.VarChar(50), MARKER_DOMAIN).input('entity', sql.NVarChar(100), domain)
    .query('SELECT TOP 1 Dimensions FROM dwh.ReportFacts WHERE Domain = @marker AND EntityCode = @entity ORDER BY EventDate DESC');
  return (result.recordset.length && JSON.parse(result.recordset[0].Dimensions).docLuc) || null;
}

// stkIds: danh sách mã kho ĐƯỢC PHÉP (đã bỏ Kho, đã giao với phạm vi siêu thị của đối tác và ?maDiem=).
// maHang: các mã hàng cần lấy (?maHang=), null = mọi mã.
// Trả { totalRows, capNhatLuc, rows } — rows cùng hình dạng với runReport(), eventDate là chuỗi YYYY-MM-DD.
async function runDailyStoreReport(pool, definition, range, { page, pageSize }, stkIds, maHang = null) {
  const stores = [...new Set(stkIds)].sort();
  const capNhatLuc = await loadReadTime(pool, definition.domain); // đọc trước số liệu: thà báo sớm hơn, không báo muộn hơn thật
  const days = await loadDayCounts(pool, definition.domain, range, stores, maHang);
  const totalRows = days.reduce((sum, d) => sum + d.count, 0);
  let skip = (page - 1) * pageSize;

  // Lọc theo mã hàng thì ít dòng: đọc cả khoảng ngày trong 1 câu, không phải mỗi ngày 1 câu.
  if (maHang) {
    const rows = skip > MAX_SQL_INT ? [] : await fetchRows(pool, definition.domain, range, { skip, take: pageSize }, stores, maHang);
    return { totalRows, capNhatLuc, rows };
  }

  const rows = [];
  for (const day of days) {
    if (rows.length >= pageSize) break;
    const isLastDay = day === days[days.length - 1];
    if (skip >= day.count && !isLastDay) { skip -= day.count; continue; }
    if (skip > MAX_SQL_INT) break; // số trang vô lý: coi như hết dữ liệu
    const need = pageSize - rows.length;
    const take = isLastDay ? need : Math.min(need, day.count - skip);
    rows.push(...await fetchRows(pool, definition.domain, { from: day.date, to: day.date }, { skip, take }, stores, null));
    skip = 0;
  }
  return { totalRows, capNhatLuc, rows };
}

module.exports = { parseRange, runDailyStoreReport, MAX_DAYS };
