// lib/salesDayReconcile.js — Đồng bộ số bán theo mã hàng bằng cách ĐỐI SOÁT TỪNG NGÀY với DSMART (bản 14.90), thay cho cách quét lại cả
// 7 ngày rồi ghi đè. Domain này cấp số cho API "Số lượng bán" của đối tác và các báo cáo theo mã hàng.
//
// Cách cũ có 3 chỗ làm số chưa đúng:
//   1. Đọc từ ngày cũ tới ngày mới, nên số HÔM NAY được ghi sau cùng, cả lượt chạy xong mới có. Lỗi giữa chừng thì hôm nay không cập nhật.
//   2. Mã hàng đã bán rồi bị huỷ hết giao dịch thì biến mất khỏi VIEW, nhưng dòng cũ trong kho dữ liệu vẫn còn số bán.
//   3. Đọc theo trang (OFFSET) trong lúc quầy vẫn bán: có dòng mất đi thì các dòng sau dồn lên, sót dòng ở chỗ nối 2 trang.
//
// Cách mới: hôm nay trước, rồi hôm qua, rồi các ngày cũ hơn. Mỗi ngày đọc 1 câu, so với kho dữ liệu, chỉ ghi dòng khác, và đưa dòng không
// còn trên DSMART về 0. Không xoá dòng: đối tác đang lấy từng trang sẽ bị nhảy trang, và cần thấy số 0 để sửa lại số đã lấy trước đó.
const { sql } = require('../db');
const { extractTable, transformRow, startOfCurrentMonthUTC, parseColumnList } = require('./tableSyncEngine');
const { upsertReportFacts } = require('./upsert');
const { MARKER_DOMAIN } = require('./snapshotDay');

const SALES_DAY_DOMAINS = new Set(['doanhthu_sku_nganhhang']);
const DAY_MS = 24 * 60 * 60 * 1000;
const OLDER_DAYS_INTERVAL_MS = 55 * 60 * 1000; // các ngày cũ: khoảng 1 giờ đối soát 1 lần
const NIGHT_HOURS = [1, 5];                    // từ 1 giờ tới trước 5 giờ sáng: 1 lần đối soát cả tháng đang mở
// Khi nào thì tin là mã đã hết số bán thật, xem splitMissing().
const CONFIRM_RUNS = 2;
const MIN_MISSING = 5, MAX_MISSING_RATIO = 0.3;
const ONE_STORE_HOLD_MS = 60 * 60 * 1000, MANY_STORES_HOLD_MS = 24 * 60 * 60 * 1000;
const missingState = new Map(); // "job.Id|ngày" -> Map(mã thực thể -> { mode, since, runs }); khởi động lại ETL thì đếm lại
const lastOlderAt = new Map(), lastNight = new Map(); // job.Id -> lần gần nhất; khởi động lại ETL thì làm lại

const utcDay = (ms) => new Date(Math.floor(ms / DAY_MS) * DAY_MS);
const isoDay = (date) => date.toISOString().slice(0, 10);
const vnNow = (now) => new Date(now.getTime() + 7 * 60 * 60 * 1000);

function usesSalesDayReconcile(job) {
  return job.Type === 'table' && SALES_DAY_DOMAINS.has(job.TargetDomain) && !!job.KeepHistory && !job.ExcludeCurrentMonth
    && job.UpdatedAtColumn === job.DateColumn; // mỗi ngày được lọc theo UpdatedAtColumn
}

const daysAgo = (now, n) => new Date(utcDay(vnNow(now).getTime()).getTime() - n * DAY_MS);
const lookbackDays = (job) => Math.max(1, Number(job.RescanLookbackDays) || 0);
const later = (a, b) => (a > b ? a : b);
const earlier = (a, b) => (a < b ? a : b);

// Mốc đồng bộ cũ hơn khoảng đối soát (vừa tạo job, vừa đặt lại mốc, ETL tắt lâu): phải quét theo cách cũ 1 lượt cho đủ các ngày trước.
// Không được chặn ở đầu tháng: sáng mùng 1 mốc vẫn ở ngày cuối tháng trước, chặn thì job rơi về cách cũ.
const needsBackfill = (job, lastSyncedAt, now = new Date()) => lastSyncedAt < daysAgo(now, lookbackDays(job));

function planDays(job, now, lastSyncedAt = now) {
  const today = daysAgo(now, 0), yesterday = daysAgo(now, 1);
  const month = startOfCurrentMonthUTC(now, !!job.StrictClosingLag); // giờ UTC: đêm rạng sáng mùng 1 vẫn đối soát trọn tháng vừa qua
  const hour = vnNow(now).getUTCHours();
  const night = hour >= NIGHT_HOURS[0] && hour < NIGHT_HOURS[1] && lastNight.get(job.Id) !== isoDay(today);
  const older = night || now.getTime() - (lastOlderAt.get(job.Id) || 0) >= OLDER_DAYS_INTERVAL_MS;
  const regular = night ? month : older ? later(daysAgo(now, lookbackDays(job)), month) : yesterday;
  // Luôn gồm hôm qua, kể cả mùng 1: bill cuối ngày cuối tháng có thể về trung tâm muộn, mà job Lịch sử tới đêm hôm sau mới đọc.
  // Luôn gồm mọi ngày từ lần đồng bộ thành công gần nhất: ETL tắt vài ngày thì bù đủ.
  const floor = earlier(earlier(yesterday, regular), utcDay(vnNow(lastSyncedAt).getTime()));
  const days = [];
  for (let d = today; d >= floor; d = new Date(d.getTime() - DAY_MS)) days.push(d);
  return { days, older, night, today };
}

const keyOf = (code) => String(code).trim().toUpperCase();
const isZero = (measures) => Object.values(measures).every(v => !v);
function sameMeasures(stored, current) {
  return Object.keys({ ...stored, ...current }).every(k => (stored[k] ?? null) === (current[k] ?? null));
}

// Dòng còn số trong kho dữ liệu mà DSMART không còn. Có thể bill bị huỷ thật, cũng có thể DSMART trung tâm đang nạp lại, bảo trì. Chỉ đưa về 0
// khi vắng mặt ở CONFIRM_RUNS lượt liên tiếp. Thiếu cả loạt thì chờ lâu hơn: 1 kho phải thiếu suốt 1 giờ (vd huỷ 1 bill bán buôn nhiều mã),
// từ 2 kho cùng lúc phải suốt 24 giờ, áp dụng cho mọi kho của ngày đó. Đổi từ kiểu thiếu này sang kiểu khác thì đếm lại từ đầu. Nguồn không có dòng nào thì không bao giờ về 0.
function splitMissing(stored, source, stateKey, now) {
  const byStore = new Map(); // kho -> { total, missing: [[key, dòng cũ]] }
  for (const [key, old] of stored) {
    if (isZero(JSON.parse(old.Measures || '{}'))) continue;
    const store = key.split('_')[0].trim();
    if (!byStore.has(store)) byStore.set(store, { total: 0, missing: [] });
    const s = byStore.get(store);
    s.total += 1;
    if (!source.has(key)) s.missing.push([key, old]);
  }
  const isMass = (s) => s.missing.length > MIN_MISSING && s.missing.length > s.total * MAX_MISSING_RATIO;
  const massStores = [...byStore.values()].filter(isMass).length;
  const seen = missingState.get(stateKey) || new Map(), next = new Map();
  const gone = [], held = [];
  for (const [store, s] of byStore) {
    const mode = !source.size ? 'rong' : massStores > 1 ? 'nhieu-kho' : isMass(s) ? 'mot-kho' : 'it';
    const holdMs = { rong: Infinity, it: 0, 'mot-kho': ONE_STORE_HOLD_MS, 'nhieu-kho': MANY_STORES_HOLD_MS }[mode];
    let waiting = 0;
    for (const [key, old] of s.missing) {
      const before = seen.get(key);
      const state = before && before.mode === mode ? { ...before, runs: before.runs + 1 } : { mode, since: now.getTime(), runs: 1 };
      if (state.runs >= CONFIRM_RUNS && now.getTime() - state.since >= holdMs) { gone.push(old); continue; }
      next.set(key, state);
      waiting += 1;
    }
    if (waiting && (isMass(s) || mode === 'rong')) held.push(`${store} (${waiting}/${s.total} mã)`);
  }
  if (next.size) missingState.set(stateKey, next); else missingState.delete(stateKey);
  return { gone, held };
}

async function readStoredDay(dwhPool, sourceSystem, domain, day) {
  // FORCESEEK: bảng chung hàng chục triệu dòng, không có gợi ý này SQL Server có lúc chọn quét cả bảng.
  const result = await dwhPool.request()
    .input('source', sql.VarChar(50), sourceSystem).input('domain', sql.VarChar(50), domain).input('day', sql.Date, isoDay(day))
    .query(`
      SELECT EntityCode, Dimensions, Measures FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate = @day AND SourceSystem = @source
    `);
  return new Map(result.recordset.map(r => [keyOf(r.EntityCode), r]));
}

async function reconcileDay({ readSource, job, dwhPool, day, now, onWarn }) {
  // Ngày dạng chuỗi YYYY-MM-DD: cột ngày của VIEW kiểu DATE, không dính giờ và múi giờ.
  const { rows, ...meta } = await readSource(isoDay(day), isoDay(new Date(day.getTime() + DAY_MS)));
  const source = new Map(rows.map(r => transformRow(job, meta, r)).map(f => [keyOf(f.entityCode), f]));
  const stored = await readStoredDay(dwhPool, `ds${job.DataSourceId}`, job.TargetDomain, day);

  const changed = [];
  for (const [key, fact] of source) {
    const old = stored.get(key);
    if (!old || old.Dimensions !== JSON.stringify(fact.dimensions) || !sameMeasures(JSON.parse(old.Measures || '{}'), fact.measures)) changed.push(fact);
  }
  const added = changed.filter(f => !stored.has(keyOf(f.entityCode))).length;

  const { gone, held } = splitMissing(stored, source, `${job.Id}|${isoDay(day)}`, now);
  if (held.length) onWarn(`Ngày ${isoDay(day)}: DSMART thiếu nhiều mã đang có trong kho dữ liệu, nghi nguồn chưa đủ nên tạm giữ số cũ ở kho ${held.join(', ')}.`);
  const zero = Object.fromEntries(parseColumnList(job.MeasureColumnsJson).map(c => [c, 0]));
  const cleared = gone.map(old => ({
    sourceSystem: `ds${job.DataSourceId}`, domain: job.TargetDomain, entityCode: old.EntityCode, eventDate: day,
    dimensions: JSON.parse(old.Dimensions), measures: zero
  }));

  await upsertReportFacts(dwhPool, [...changed, ...cleared], { keepHistory: true });
  return { read: rows.length, added, updated: changed.length - added, cleared: cleared.length };
}

// Trả { rawCount, inserted, updated, cleared, days }. `readSource(từ, tới)` do runSync.js đưa vào, đã có thử lại khi lỗi mạng.
async function reconcileSalesDays({ readSource, job, dwhPool, lastSyncedAt, now = new Date(), onWarn = () => {} }) {
  const plan = planDays(job, now, lastSyncedAt);
  for (const key of missingState.keys()) if (key.startsWith(`${job.Id}|`) && key.slice(-10) < isoDay(daysAgo(now, 62))) missingState.delete(key);
  const total = { rawCount: 0, inserted: 0, updated: 0, cleared: 0, days: plan.days.length };
  for (const day of plan.days) {
    const startedAt = new Date();
    const r = await reconcileDay({ readSource, job, dwhPool, day, now, onWarn });
    total.rawCount += r.read;
    total.inserted += r.added;
    total.updated += r.updated + r.cleared;
    total.cleared += r.cleared;
    // Mốc cho API báo đối tác "số hôm nay tính tới lúc nào": giờ BẮT ĐẦU đọc DSMART, không phải giờ ghi xong.
    if (day.getTime() === plan.today.getTime()) {
      await upsertReportFacts(dwhPool, [{
        sourceSystem: 'etl', domain: MARKER_DOMAIN, entityCode: job.TargetDomain, eventDate: day,
        dimensions: { docLuc: startedAt.toISOString() }, measures: null
      }]);
    }
  }
  if (plan.older) lastOlderAt.set(job.Id, now.getTime());
  if (plan.night) lastNight.set(job.Id, isoDay(plan.today));
  return total;
}

module.exports = { SALES_DAY_DOMAINS, usesSalesDayReconcile, needsBackfill, planDays, reconcileSalesDays };
