// lib/dataFreshness.js — Số liệu trong kho dữ liệu lấy từ DSMART lúc nào, và có từ ngày nào (bản 14.97).
//
// Báo cáo tồn kho, danh mục trước đây ghi "lấy lúc" là giờ mở báo cáo: đồng bộ hỏng 2 ngày vẫn ghi giờ hiện tại.
const { sql } = require('../db');
const { MARKER_DOMAIN } = require('./snapshotDay');
const { formatDateVN, nowLabelVN, dateTimeLabelVN, READ_TIME_PREFIX } = require('./reportTitleDate');

const STALE_AFTER_HOURS = 24; // các job tồn kho, danh mục chạy từ 15 phút tới 4 giờ 1 lần
const SAMPLE_ROWS = 200;
const CACHE_TTL_MS = 30 * 1000; // xuất file gọi lại cho từng đợt
const cache = new WeakMap(); // pool -> Map(khoá -> { expiresAt, value })

async function cached(pool, key, load) {
  if (!cache.has(pool)) cache.set(pool, new Map());
  const entries = cache.get(pool);
  const hit = entries.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.value;
  const value = await load();
  entries.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, value });
  return value;
}

// Job ghi mốc sau mỗi lượt (etl/lib/snapshotDay.js, salesDayReconcile.js) thì đọc mốc. Domain không có mốc thì mỗi lượt ghi lại mọi dòng của
// ngày mới nhất, nên chỉ cần xem vài dòng của ngày đó (đọc theo chỉ mục Domain + EventDate), không quét cả domain hàng triệu dòng.
function loadDomainSyncedAt(pool, domain) {
  return cached(pool, `sync|${domain}`, async () => {
    const result = await pool.request()
      .input('domain', sql.VarChar(50), domain)
      .input('markerDomain', sql.VarChar(50), MARKER_DOMAIN)
      .input('entity', sql.NVarChar(100), domain)
      .query(`
        SELECT (SELECT MAX(SyncedAt) FROM dwh.ReportFacts WHERE Domain = @markerDomain AND EntityCode = @entity) AS MarkedAt,
               (SELECT MAX(SyncedAt) FROM (
                  SELECT TOP (${SAMPLE_ROWS}) SyncedAt FROM dwh.ReportFacts WHERE Domain = @domain ORDER BY EventDate DESC
               ) newest) AS WrittenAt
      `);
    const { MarkedAt, WrittenAt } = result.recordset[0];
    return [MarkedAt, WrittenAt].filter(Boolean).sort((a, b) => b - a)[0] || null;
  });
}

/**
 * Trả { label, warnings } cho dòng thời gian của báo cáo. Báo cáo đọc nhiều nguồn thì lấy nguồn CŨ nhất.
 * Không biết giờ đồng bộ thì ghi giờ mở báo cáo như trước, không làm hỏng báo cáo.
 */
async function describeFreshness(pool, domains, subject = 'Số liệu') {
  let times = [];
  try {
    times = (await Promise.all(domains.filter(Boolean).map(d => loadDomainSyncedAt(pool, d)))).filter(Boolean);
  } catch (err) {
    console.warn(`⚠️  [dataFreshness] Không đọc được giờ đồng bộ của ${domains.join(', ')}: ${err.message}`);
  }
  if (!times.length) return { label: `${subject} lấy lúc ${nowLabelVN()}`, warnings: [] };
  const oldest = new Date(Math.min(...times));
  const at = dateTimeLabelVN(oldest);
  if (Date.now() - oldest.getTime() <= STALE_AFTER_HOURS * 3600 * 1000) return { label: `${subject} lấy từ DSMART lúc ${at}`, warnings: [] };
  return {
    label: `${subject} lấy từ DSMART lúc ${at}, ĐÃ QUÁ ${STALE_AFTER_HOURS} GIỜ CHƯA CẬP NHẬT`,
    warnings: [`${subject} đồng bộ từ DSMART lần cuối lúc ${at}, đã quá ${STALE_AFTER_HOURS} giờ nên có thể không còn đúng. Báo quản trị kiểm tra job đồng bộ ở trang ETL.`]
  };
}

/**
 * "Số liệu cập nhật lúc ..." cho báo cáo có số bán trong ngày (bản 16.6): giờ ETL bắt đầu đọc DSMART ở lượt gần nhất (etl/lib/salesDayReconcile.js).
 * Lượt nào cũng đọc lại hôm đó và hôm trước, nên ngày cuối đang chọn (`to`, trống = tới hôm nay) cũ hơn 2 ngày đó thì không cần ghi. So với ngày của lượt đọc,
 * không so với hôm nay: đồng bộ dừng mấy ngày thì ngày thiếu số vẫn phải có giờ cập nhật và câu nhắc.
 * Phải gọi TRƯỚC khi đọc số liệu, để giờ ghi ra không mới hơn số liệu.
 */
async function describeReadTime(pool, domain, to) {
  const none = { label: null, warnings: undefined };
  let readAt = null;
  try {
    readAt = await cached(pool, `read|${domain}`, async () => {
      const result = await pool.request()
        .input('markerDomain', sql.VarChar(50), MARKER_DOMAIN)
        .input('entity', sql.NVarChar(100), domain)
        .query('SELECT TOP 1 Dimensions FROM dwh.ReportFacts WHERE Domain = @markerDomain AND EntityCode = @entity ORDER BY EventDate DESC');
      return result.recordset.length ? JSON.parse(result.recordset[0].Dimensions).docLuc || null : null;
    });
  } catch (err) {
    console.warn(`⚠️  [dataFreshness] Không đọc được giờ cập nhật của ${domain}: ${err.message}`);
  }
  const time = readAt ? new Date(readAt) : null;
  if (!time || Number.isNaN(time.getTime())) return none;
  const dayBeforeRead = new Date(time.getTime() + (7 - 24) * 3600 * 1000).toISOString().slice(0, 10); // giờ Việt Nam
  if (to && isoDate(to) < dayBeforeRead) return none;
  const label = `${READ_TIME_PREFIX} ${dateTimeLabelVN(time)}`;
  if (Date.now() - time.getTime() <= STALE_AFTER_HOURS * 3600 * 1000) return { label, warnings: undefined };
  return {
    label: `${label}, ĐÃ QUÁ ${STALE_AFTER_HOURS} GIỜ CHƯA CẬP NHẬT`,
    warnings: [`${label}, đã quá ${STALE_AFTER_HOURS} giờ nên có thể thiếu số các ngày gần đây. Báo quản trị kiểm tra job đồng bộ ở trang "Log" của ETL.`]
  };
}

const isoDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

// Nguồn chỉ có job Live thì chỉ có số từ ngày bắt đầu đồng bộ. Người xem chọn khoảng ngày sớm hơn thì nhắc, để không hiểu nhầm là không phát sinh.
async function describeFirstDate(pool, domain, from, subject = 'Báo cáo này') {
  if (!from) return { label: null, warnings: [] };
  const first = await cached(pool, `first|${domain}`, async () => {
    const result = await pool.request().input('domain', sql.VarChar(50), domain)
      .query('SELECT MIN(EventDate) AS FirstDate FROM dwh.ReportFacts WHERE Domain = @domain');
    return result.recordset[0].FirstDate;
  });
  if (!first || isoDate(from) >= isoDate(first)) return { label: null, warnings: [] };
  const day = formatDateVN(isoDate(first), '/');
  return {
    label: `${subject === 'Báo cáo này' ? 'Có' : `${subject} có`} số từ ngày ${day}`,
    warnings: [`${subject} chỉ có số từ ngày ${day}, là ngày bắt đầu đồng bộ. Các ngày trước đó trong khoảng bạn chọn không có số, không phải là không phát sinh.`]
  };
}

module.exports = { describeFreshness, describeReadTime, describeFirstDate, STALE_AFTER_HOURS };
