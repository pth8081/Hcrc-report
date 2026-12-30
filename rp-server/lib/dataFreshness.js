// lib/dataFreshness.js — Số liệu trong kho dữ liệu cập nhật đến giờ nào, và có từ ngày nào (bản 14.97, 16.7).
//
// Báo cáo tồn kho, danh mục trước đây ghi "lấy lúc" là giờ mở báo cáo: đồng bộ hỏng 2 ngày vẫn ghi giờ hiện tại.
const { sql } = require('../db');
const { MARKER_DOMAIN } = require('./snapshotDay');
const { READ_TIME_DOMAIN, sourceName } = require('./reportDataSources');
const { formatDateVN, dateTimeLabelVN } = require('./reportTitleDate');

const STALE_AFTER_HOURS = 24; // các job chạy từ 2 phút tới 4 giờ 1 lần
const WEEKLY_DOMAINS = new Set(['the_khach_hang', 'the_khach_hang_so_du_diem']); // job chạy Chủ nhật hàng tuần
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

// etl/lib/readTime.js ghi (Domain = READ_TIME_DOMAIN): mỗi job 1 dòng, EntityCode = bộ dữ liệu, `docLuc` = giờ bắt đầu đọc DSMART ở lượt gần nhất đọc xong.
const SAME_ROUND_MS = 30 * 60 * 1000; // các job cùng bộ dữ liệu chạy lệch nhau vài phút
const NOTICEABLE_MS = 5 * 60 * 1000;
const ASK_ADMIN = 'Báo quản trị kiểm tra job đồng bộ ở trang "Log" của ETL.';
const staleWarning = (subject, time) => `${subject} cập nhật lần cuối lúc ${dateTimeLabelVN(time)}, đã lâu nên có thể không còn đúng. ${ASK_ADMIN}`;

const isPerStore = (domain) => /_thanhvien$/.test(domain); // mỗi siêu thị Thành viên 1 job, đọc máy chủ của siêu thị đó

/** Map bộ dữ liệu -> { time, late }. `late` = các siêu thị (nguồn) cập nhật chậm hơn hẳn: [{ source, time }], chỉ có ở bộ dữ liệu Thành viên. */
function loadReadTimes(pool) {
  return cached(pool, 'readTimes', async () => {
    // Trước lượt chạy đầu tiên của bản 16.7 thì dùng mốc cũ (bản 16.6) nếu có.
    const { recordset } = await pool.request().query(`
      SELECT Domain, EntityCode, SourceSystem, JSON_VALUE(Dimensions, '$.docLuc') AS DocLuc, JSON_VALUE(Dimensions, '$.nguon') AS Nguon
      FROM dwh.ReportFacts WHERE Domain IN ('${READ_TIME_DOMAIN}', '${MARKER_DOMAIN}')
    `);
    const byDomain = new Map();
    for (const fromJobs of [true, false]) {
      for (const r of recordset.filter(x => (x.Domain === READ_TIME_DOMAIN) === fromJobs)) {
        const time = Date.parse(r.DocLuc);
        if (Number.isNaN(time) || (!fromJobs && byDomain.has(r.EntityCode))) continue;
        byDomain.set(r.EntityCode, [...(byDomain.get(r.EntityCode) || []), { time, source: r.Nguon || r.SourceSystem }]);
      }
    }
    return new Map([...byDomain].map(([domain, marks]) => {
      const newest = Math.max(...marks.map(m => m.time));
      // Nguồn trung tâm: có 2 dòng chỉ khi job vừa được tạo lại, lấy dòng mới nhất.
      if (!isPerStore(domain)) return [domain, { time: new Date(newest), late: [] }];
      return [domain, {
        time: new Date(Math.min(...marks.map(m => m.time).filter(t => newest - t <= SAME_ROUND_MS))),
        late: marks.filter(m => newest - m.time > SAME_ROUND_MS)
      }];
    }));
  });
}

/**
 * "Số liệu cập nhật đến HH:mm dd/mm/yyyy" của mọi báo cáo (bản 16.7). `domains[0]` là nguồn chính; nguồn khác cũ hơn từ 5 phút thì ghi thêm trong ngoặc.
 * Phải gọi TRƯỚC khi đọc số liệu, để giờ ghi ra không mới hơn số liệu. Không biết giờ thì label = null, tiêu đề ghi giờ lấy báo cáo.
 */
async function describeUpdatedTo(pool, domains) {
  let times;
  try {
    times = await loadReadTimes(pool);
  } catch (err) {
    console.warn(`⚠️  [dataFreshness] Không đọc được giờ cập nhật số liệu: ${err.message}`);
    return { label: null, warnings: [] };
  }
  const main = times.get(domains[0]);
  if (!main) return { label: null, warnings: [] };
  const mainText = dateTimeLabelVN(main.time);
  const short = (time) => { const text = dateTimeLabelVN(time); return text.slice(6) === mainText.slice(6) ? text.slice(0, 5) : text; };
  const known = domains.map(domain => ({ domain, ...times.get(domain) })).filter(s => s.time);
  const notes = [];
  const lateStores = new Map(); // siêu thị -> giờ cũ nhất trong các nguồn của báo cáo
  for (const m of known.flatMap(s => s.late)) lateStores.set(m.source, Math.min(m.time, lateStores.get(m.source) ?? Infinity));
  if (lateStores.size) notes.push(`cả chuỗi có ${lateStores.size} siêu thị cập nhật chậm, cũ nhất đến ${short(new Date(Math.min(...lateStores.values())))}`);
  const older = new Map(); // giờ -> tên các nguồn, để nguồn cùng giờ chỉ ghi giờ 1 lần
  for (const s of known.slice(1)) {
    if (main.time - s.time > NOTICEABLE_MS) older.set(short(s.time), [...(older.get(short(s.time)) || []), sourceName(s.domain)]);
  }
  for (const [time, names] of older) notes.push(`${names.join(', ')} đến ${time}`);
  const maxHours = (domain) => (WEEKLY_DOMAINS.has(domain) ? 8 * 24 : STALE_AFTER_HOURS);
  const stale = known.filter(s => Date.now() - s.time.getTime() > maxHours(s.domain) * 3600 * 1000);
  const tooOld = stale.some(s => s.domain === domains[0]) ? `, ĐÃ QUÁ ${WEEKLY_DOMAINS.has(domains[0]) ? '8 NGÀY' : `${STALE_AFTER_HOURS} GIỜ`} CHƯA CẬP NHẬT` : '';
  const stoppedStores = [...lateStores.values()].filter(t => Date.now() - t > STALE_AFTER_HOURS * 3600 * 1000);
  return {
    label: `Số liệu cập nhật đến ${mainText}${notes.length ? ` (${notes.join('; ')})` : ''}${tooOld}`,
    warnings: [
      ...stale.map(s => staleWarning(s.domain === domains[0] ? 'Số liệu' : `Phần ${sourceName(s.domain)}`, s.time)),
      ...(stoppedStores.length ? [`Cả chuỗi có ${stoppedStores.length} siêu thị chưa cập nhật quá ${STALE_AFTER_HOURS} giờ, cũ nhất từ ${dateTimeLabelVN(new Date(Math.min(...stoppedStores)))}, nên số của siêu thị đó có thể thiếu. ${ASK_ADMIN}`] : [])
    ]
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

module.exports = { describeUpdatedTo, describeFirstDate, staleWarning, STALE_AFTER_HOURS };
