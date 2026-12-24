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
const MIN_MISSING = 20, MAX_MISSING_RATIO = 0.3; // xét theo từng kho, xem splitMissing()
const lastOlderAt = new Map(), lastNight = new Map(); // job.Id -> lần gần nhất; khởi động lại ETL thì làm lại

const utcDay = (ms) => new Date(Math.floor(ms / DAY_MS) * DAY_MS);
const isoDay = (date) => date.toISOString().slice(0, 10);
const vnNow = (now) => new Date(now.getTime() + 7 * 60 * 60 * 1000);

function usesSalesDayReconcile(job) {
  return job.Type === 'table' && SALES_DAY_DOMAINS.has(job.TargetDomain) && !!job.KeepHistory && !job.ExcludeCurrentMonth;
}

// Ngày xa nhất được đối soát thường xuyên. Không lùi quá đầu tháng đang mở: tháng trước do job Lịch sử lo (xem computeScanFrom()).
function recentFloor(job, now) {
  const month = startOfCurrentMonthUTC(now, !!job.StrictClosingLag);
  const recent = new Date(utcDay(vnNow(now).getTime()).getTime() - Math.max(1, Number(job.RescanLookbackDays) || 0) * DAY_MS);
  return recent > month ? recent : month;
}

// Mốc đồng bộ cũ hơn khoảng đối soát (vừa tạo job, vừa đặt lại mốc, ETL tắt lâu): phải quét theo cách cũ 1 lượt cho đủ các ngày trước.
const needsBackfill = (job, lastSyncedAt, now = new Date()) => lastSyncedAt < recentFloor(job, now);

function planDays(job, now) {
  const vn = vnNow(now), today = utcDay(vn.getTime());
  const month = startOfCurrentMonthUTC(now, !!job.StrictClosingLag);
  const hour = vn.getUTCHours();
  const night = hour >= NIGHT_HOURS[0] && hour < NIGHT_HOURS[1] && lastNight.get(job.Id) !== isoDay(today);
  const older = night || now.getTime() - (lastOlderAt.get(job.Id) || 0) >= OLDER_DAYS_INTERVAL_MS;
  const yesterday = new Date(today.getTime() - DAY_MS);
  // Hôm qua luôn được đối soát, kể cả mùng 1: bill cuối ngày cuối tháng có thể về trung tâm muộn, mà job Lịch sử tới đêm hôm sau mới đọc.
  const floor = new Date(Math.min(yesterday, night ? month : older ? recentFloor(job, now) : yesterday));
  const days = [];
  for (let d = today; d >= floor; d = new Date(d.getTime() - DAY_MS)) days.push(d);
  return { days, older, night, today };
}

const keyOf = (code) => String(code).trim().toUpperCase();
const isZero = (measures) => Object.values(measures).every(v => !v);
function sameMeasures(stored, current) {
  return Object.keys({ ...stored, ...current }).every(k => (stored[k] ?? null) === (current[k] ?? null));
}

// Dòng có số bán trong kho dữ liệu mà DSMART không còn. Bill bị huỷ thì chỉ mất vài mã; 1 kho mất cả loạt là DSMART trung tâm đang nạp lại
// hoặc bảo trì, không được đưa số bán về 0 vì lý do đó.
function splitMissing(stored, source) {
  const byStore = new Map(); // kho -> { total, gone: [] }
  for (const [key, old] of stored) {
    if (isZero(JSON.parse(old.Measures || '{}'))) continue;
    const store = key.split('_')[0].trim();
    if (!byStore.has(store)) byStore.set(store, { total: 0, gone: [] });
    const s = byStore.get(store);
    s.total += 1;
    if (!source.has(key)) s.gone.push(old);
  }
  const gone = [], kept = [];
  for (const [store, s] of byStore) {
    if (s.gone.length > MIN_MISSING && s.gone.length > s.total * MAX_MISSING_RATIO) kept.push(`${store} (${s.gone.length}/${s.total} mã)`);
    else gone.push(...s.gone);
  }
  return { gone, kept };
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

async function reconcileDay({ readSource, job, dwhPool, day, onWarn }) {
  const { rows, ...meta } = await readSource(day, new Date(day.getTime() + DAY_MS));
  const source = new Map(rows.map(r => transformRow(job, meta, r)).map(f => [keyOf(f.entityCode), f]));
  const stored = await readStoredDay(dwhPool, `ds${job.DataSourceId}`, job.TargetDomain, day);

  const changed = [];
  for (const [key, fact] of source) {
    const old = stored.get(key);
    if (!old || old.Dimensions !== JSON.stringify(fact.dimensions) || !sameMeasures(JSON.parse(old.Measures || '{}'), fact.measures)) changed.push(fact);
  }
  const added = changed.filter(f => !stored.has(keyOf(f.entityCode))).length;

  const { gone, kept } = splitMissing(stored, source);
  if (kept.length) onWarn(`Ngày ${isoDay(day)}: DSMART thiếu nhiều mã đang có trong kho dữ liệu, nghi nguồn chưa đủ nên giữ số cũ ở kho ${kept.join(', ')}.`);
  const zero = Object.fromEntries(parseColumnList(job.MeasureColumnsJson).map(c => [c, 0]));
  const cleared = gone.map(old => ({
    sourceSystem: `ds${job.DataSourceId}`, domain: job.TargetDomain, entityCode: old.EntityCode, eventDate: day,
    dimensions: JSON.parse(old.Dimensions), measures: zero
  }));

  await upsertReportFacts(dwhPool, [...changed, ...cleared], { keepHistory: true });
  return { read: rows.length, added, updated: changed.length - added, cleared: cleared.length };
}

// Trả { rawCount, inserted, updated, cleared, days }. `readSource(từ, tới)` do runSync.js đưa vào, đã có thử lại khi lỗi mạng.
async function reconcileSalesDays({ readSource, job, dwhPool, now = new Date(), onWarn = () => {} }) {
  const plan = planDays(job, now);
  const total = { rawCount: 0, inserted: 0, updated: 0, cleared: 0, days: plan.days.length };
  for (const day of plan.days) {
    const startedAt = new Date();
    const r = await reconcileDay({ readSource, job, dwhPool, day, onWarn });
    total.rawCount += r.read;
    total.inserted += r.added;
    total.updated += r.updated + r.cleared;
    total.cleared += r.cleared;
    // Mốc cho API báo đối tác "số hôm nay tính tới lúc nào": giờ BẮT ĐẦU đọc DSMART, không phải giờ ghi xong.
    if (day === plan.today || day.getTime() === plan.today.getTime()) {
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
