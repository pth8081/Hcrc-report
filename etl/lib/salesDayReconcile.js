// lib/salesDayReconcile.js — Đồng bộ bằng cách ĐỐI SOÁT TỪNG NGÀY với DSMART, thay cho cách quét lại vài ngày rồi ghi đè. Bản 14.90 làm cho số bán
// theo mã hàng (API "Số lượng bán" của đối tác), 14.91 thêm bán buôn, 14.93 thêm mọi nguồn theo phiếu và theo mã hàng để đơn đã huỷ không còn sót.
//
// Cách cũ có 3 chỗ làm số chưa đúng:
//   1. Đọc từ ngày cũ tới ngày mới, nên số HÔM NAY được ghi sau cùng, cả lượt chạy xong mới có. Lỗi giữa chừng thì hôm nay không cập nhật.
//   2. Mã hàng đã bán rồi bị huỷ hết giao dịch thì biến mất khỏi VIEW, nhưng dòng cũ trong kho dữ liệu vẫn còn số bán.
//   3. Đọc theo trang (OFFSET) trong lúc quầy vẫn bán: có dòng mất đi thì các dòng sau dồn lên, sót dòng ở chỗ nối 2 trang.
//
// Cách mới: hôm nay trước, rồi hôm qua, rồi các ngày cũ hơn. Mỗi ngày đọc 1 câu, so với kho dữ liệu, chỉ ghi dòng khác, và đưa dòng không
// còn trên DSMART về 0. Không xoá dòng: đối tác đang lấy từng trang sẽ bị nhảy trang, và cần thấy số 0 để sửa lại số đã lấy trước đó.
const { sql } = require('../db');
const { extractTable, transformRow, liveMonthFloor, parseColumnList } = require('./tableSyncEngine');
const { upsertReportFacts } = require('./upsert');
const { MARKER_DOMAIN } = require('./snapshotDay');

// matDong: dòng không còn trên DSMART thì 've0' = đưa mọi số về 0 (API đối tác đọc theo trang, cần thấy số 0), 'xoa' = xoá hẳn (báo cáo liệt kê từng dòng).
// kho: cột mã kho trong Dimensions; không khai thì lấy phần đầu của mã thực thể (KHO_..., hoặc chính là mã kho).
// itDong: mỗi ngày chỉ vài chục tới vài trăm dòng, xem holdTimes().
// motDong: mỗi siêu thị mỗi ngày chỉ 1 hoặc vài dòng tổng. Mất dòng tổng thường do DSMART đang thiếu số của siêu thị, nên chờ 24 giờ.
// ngayTrong: có ngày chỉ có 1, 2 phiếu, huỷ hết là cả ngày trống. Các ngày khác vẫn đọc được thì sau 24 giờ coi là huỷ thật.
// trongLaDung: VIEW chỉ trả dòng đang có lỗi, sửa hết thì trống là đúng. Ngày trống của tháng đang mở luôn được xoá sau 24 giờ.
// ngayToi: chứng từ có thể ghi ngày sau hôm nay, đọc thêm phần đó khoảng 1 giờ 1 lần (chỉ thêm và sửa).
// thua: có ngày (chủ nhật, lễ) chỉ vài kho có phiếu, xem isBeingPurged().
// theoNgay: job khai cột "cập nhật lúc" khác cột ngày (giờ bán cuối trong ngày), khi đối soát thì đọc nguồn theo cột ngày, xem dayJob().
// KHÔNG thêm domain của 4 báo cáo "Doanh thu cuối ngày" vào đây khi chưa hỏi người dùng.
const SALES_DAY_DOMAINS = new Map([
  ['doanhthu_sku_nganhhang', { matDong: 've0' }],
  ['banhang_sku', { matDong: 'xoa', theoNgay: true }],
  ['banbuon_chitiet', { matDong: 'xoa', itDong: true, ngayTrong: true }],
  ['khach_hang_giao_dich', { matDong: 'xoa', kho: 'StkId' }],
  ['khach_hang_nganh_hang', { matDong: 'xoa', kho: 'StkId' }],
  ['voucher_thu_hoi', { matDong: 'xoa', kho: 'StkId', ngayTrong: true }],
  ['donhang_sku_caogiatri', { matDong: 'xoa', ngayTrong: true }],
  ['hoadon_khoanggia_chinhanh', { matDong: 'xoa', motDong: true }],
  ['pmh_gianhap_thuong', { matDong: 'xoa', ngayTrong: true }],
  ['pmh_gianhap_km', { matDong: 'xoa', ngayTrong: true }],
  ['nhaphang_sku_nganhhang', { matDong: 'xoa', thua: true }],
  ['nhaphang_nganhhang', { matDong: 'xoa', motDong: true, thua: true }],
  ['doanhthu_nganhhang', { matDong: 'xoa', motDong: true }],    // 2 nguồn doanh thu thêm ở bản 14.97, để có chốt chặn isBeingPurged() lúc DSMART dọn tháng cũ
  ['doanhthu_the_chinhanh', { matDong: 'xoa', motDong: true }],
  ['nhaphang_chinhanh', { matDong: 'xoa', motDong: true, thua: true }],
  ['check_lech_thue_rvorder', { matDong: 'xoa', trongLaDung: true }], // mã thực thể bắt đầu bằng số chứng từ, coi mỗi chứng từ như 1 kho
  ['don_dat_hang', { matDong: 'xoa', kho: 'MaKho', ngayToi: true }]
]);
const MIN_LOOKBACK_DAYS = 7;
const DELETE_CHUNK = 500;
const DAY_MS = 24 * 60 * 60 * 1000;
const OLDER_DAYS_INTERVAL_MS = 55 * 60 * 1000; // các ngày cũ: khoảng 1 giờ đối soát 1 lần
const NIGHT_HOURS = [1, 5];                    // từ 1 giờ tới trước 5 giờ sáng: 1 lần đối soát cả tháng đang mở
// Khi nào thì tin là mã đã hết số bán thật, xem splitMissing().
const CONFIRM_RUNS = 2;
const MIN_MISSING = 5, MAX_MISSING_RATIO = 0.3;            // thiếu cả loạt ở 1 kho
const MIN_DAY_MISSING = 10, MAX_DAY_MISSING_RATIO = 0.05;  // thiếu rải ở nhiều kho, tính trên cả ngày
const FEW_HOLD_MS = 10 * 60 * 1000; // để bấm "Chạy thử" ngay sau lượt tự động không bị tính là 2 lượt
const PENDING_MAX_MS = 10 * DAY_MS; // ngày có mã chờ xác nhận được đọc tiếp tối đa bấy lâu
const SHORT_HOLD_MS = 55 * 60 * 1000, LONG_HOLD_MS = 24 * 60 * 60 * 1000; // 55 phút: các lượt đọc cách nhau đúng 1 giờ không bị hụt vài giây
const missingState = new Map(); // "job.Id|ngày" -> Map(mã thực thể -> { mode, since, runs }); khởi động lại ETL thì đếm lại
// DSMART chốt sổ là dọn tháng trước khỏi DSMART16. Lỡ dọn sớm, lúc hệ thống còn đang đọc lại các ngày cuối tháng trước, thì không được hiểu nhầm là huỷ:
// tính gộp mọi ngày của tháng trước ở lượt đọc gần nhất, thiếu quá mức này thì giữ nguyên hết (bản 14.97).
const CLOSING_MIN_MISSING = 5, CLOSING_MISSING_RATIO = 0.1;
const lastMonthMissing = new Map(); // job.Id -> { missing, rows }
const isBeingClosed = (jobId) => {
  const m = lastMonthMissing.get(jobId);
  return !!m && m.missing > CLOSING_MIN_MISSING && m.missing > m.rows * CLOSING_MISSING_RATIO;
};
const ALIVE_MS = 2 * 60 * 60 * 1000;
const lastAliveAt = new Map(); // job.Id -> lần gần nhất DSMART có dòng của tháng đang mở
const lastOlderAt = new Map(), lastNight = new Map(); // job.Id -> lần gần nhất; khởi động lại ETL thì làm lại

const utcDay = (ms) => new Date(Math.floor(ms / DAY_MS) * DAY_MS);
const isoDay = (date) => date.toISOString().slice(0, 10);
const vnNow = (now) => new Date(now.getTime() + 7 * 60 * 60 * 1000);

function usesSalesDayReconcile(job) {
  const config = SALES_DAY_DOMAINS.get(job.TargetDomain);
  return job.Type === 'table' && !!config && !!job.KeepHistory && !job.ExcludeCurrentMonth
    && (job.UpdatedAtColumn === job.DateColumn || !!config.theoNgay);
}

// extractTable() lọc theo UpdatedAtColumn, còn đối soát cần đủ dòng của 1 ngày.
const dayJob = (job) => ({ ...job, UpdatedAtColumn: job.DateColumn });

const daysAgo = (now, n) => new Date(utcDay(vnNow(now).getTime()).getTime() - n * DAY_MS);
const lookbackDays = (job) => Math.max(MIN_LOOKBACK_DAYS, Number(job.RescanLookbackDays) || 0);
const later = (a, b) => (a > b ? a : b);
const earlier = (a, b) => (a < b ? a : b);

// Mốc đồng bộ cũ hơn khoảng đối soát (vừa tạo job, vừa đặt lại mốc, ETL tắt lâu): phải quét theo cách cũ 1 lượt cho đủ các ngày trước.
// Không được chặn ở đầu tháng: sáng mùng 1 mốc vẫn ở ngày cuối tháng trước, chặn thì job rơi về cách cũ.
const needsBackfill = (job, lastSyncedAt, now = new Date()) => lastSyncedAt < daysAgo(now, lookbackDays(job));

// Ngày có mã đang chờ xác nhận đã hết số bán: phải đọc tiếp dù đã ra khỏi khoảng đối soát (ngày cũ hơn 7 ngày, ngày của tháng trước), không thì
// số cũ kẹt lại mãi. Bỏ qua ngày mà nguồn không có dòng nào: tháng đã chuyển sang DSMART16_EOM thì DSMART16 trống là đúng.
function pendingDays(job, now) {
  const days = [];
  for (const [key, codes] of missingState) {
    if (!key.startsWith(`${job.Id}|`)) continue;
    if ([...codes.values()].some(c => c.mode !== 'rong' && now.getTime() - c.since < PENDING_MAX_MS)) days.push(new Date(`${key.slice(-10)}T00:00:00Z`));
  }
  return days.sort((a, b) => b - a);
}

function planDays(job, now, lastSyncedAt = now) {
  const today = daysAgo(now, 0), yesterday = daysAgo(now, 1);
  const month = liveMonthFloor(job, now); // mùng 1 đến mùng 5 là đầu tháng trước, sau đó là đầu tháng này
  const hour = vnNow(now).getUTCHours();
  const night = hour >= NIGHT_HOURS[0] && hour < NIGHT_HOURS[1] && lastNight.get(job.Id) !== isoDay(today);
  const older = night || now.getTime() - (lastOlderAt.get(job.Id) || 0) >= OLDER_DAYS_INTERVAL_MS;
  const regular = night ? month : older ? later(daysAgo(now, lookbackDays(job)), month) : yesterday;
  // Luôn gồm hôm qua, kể cả mùng 1: bill cuối ngày cuối tháng có thể về trung tâm muộn, mà job Lịch sử tới đêm hôm sau mới đọc.
  // Luôn gồm mọi ngày từ lần đồng bộ thành công gần nhất: ETL tắt vài ngày thì bù đủ.
  const floor = earlier(earlier(yesterday, regular), utcDay(vnNow(lastSyncedAt).getTime()));
  const days = [];
  for (let d = today; d >= floor; d = new Date(d.getTime() - DAY_MS)) days.push(d);
  if (older) days.push(...pendingDays(job, now).filter(d => d < floor && d >= month)); // từ mùng 6 không đụng tháng trước nữa
  return { days, older, night, today };
}

const keyOf = (code) => String(code).trim().toUpperCase();
const isZero = (measures) => Object.values(measures).every(v => !v);
function sameMeasures(stored, current) {
  return Object.keys({ ...stored, ...current }).every(k => (stored[k] ?? null) === (current[k] ?? null));
}

// Dòng còn số trong kho dữ liệu mà DSMART không còn. Có thể bill bị huỷ thật, cũng có thể DSMART trung tâm đang nạp lại, bảo trì. Chỉ đưa về 0
// khi vắng mặt ở CONFIRM_RUNS lượt liên tiếp. Thiếu cả loạt thì chờ lâu hơn: 1 kho phải thiếu suốt 1 giờ (vd huỷ 1 bill bán buôn nhiều mã),
// nhiều kho cùng thiếu phải suốt 24 giờ (bán buôn: xem holdTimes()), áp dụng cho mọi kho của ngày đó. Đổi từ kiểu thiếu này sang kiểu khác thì đếm lại từ đầu. Nguồn không có dòng nào thì không bao giờ về 0.
// Thiếu cả loạt thì chờ bao lâu mới tin là huỷ thật, theo kiểu dữ liệu. Bán buôn mỗi ngày chỉ vài chục tới vài trăm dòng, huỷ 1 phiếu đã là "thiếu
// cả loạt", nên trong tháng đang mở chỉ chờ ngắn: lỡ xoá lúc DSMART đang thiếu số thì lượt sau tự thêm lại. Ngày của tháng trước không được đọc
// lại thường xuyên, có domain không có job Lịch sử bù, nên trước khi xoá hẳn phải chờ đủ lâu.
function holdTimes(domain, day, now) {
  const { matDong, itDong, motDong } = SALES_DAY_DOMAINS.get(domain);
  const openMonth = isoDay(day).slice(0, 7) === isoDay(vnNow(now)).slice(0, 7);
  return {
    ...(motDong && { it: LONG_HOLD_MS }),
    'mot-kho': !motDong && (matDong !== 'xoa' || openMonth) ? SHORT_HOLD_MS : LONG_HOLD_MS,
    'nhieu-kho': itDong && openMonth ? SHORT_HOLD_MS : LONG_HOLD_MS
  };
}

function storeOf(domain, key, stored) {
  const { kho } = SALES_DAY_DOMAINS.get(domain) || {};
  return String((kho && JSON.parse(stored.Dimensions || '{}')[kho]) || key.split('_')[0]).trim();
}

// Dòng đang có số 0: domain 've0' coi như đã mất rồi. Domain 'xoa' thì vẫn là 1 dòng thật của báo cáo (bill 0 đồng), huỷ cũng phải xoá.
const isLive = (domain, stored) => (SALES_DAY_DOMAINS.get(domain) || {}).matDong !== 've0' || !isZero(JSON.parse(stored.Measures || '{}'));

function splitMissing({ domain, stored, source, sourceEmpty = !source.size, sourceAlive = false, stateKey, now, holds }) {
  const byStore = new Map(); // kho -> { total, missing: [[key, dòng cũ]] }
  for (const [key, old] of stored) {
    if (!isLive(domain, old)) continue;
    const store = storeOf(domain, key, old);
    if (!byStore.has(store)) byStore.set(store, { total: 0, missing: [] });
    const s = byStore.get(store);
    s.total += 1;
    if (!source.has(key)) s.missing.push([key, old]);
  }
  const isMass = (s) => s.missing.length > MIN_MISSING && s.missing.length > s.total * MAX_MISSING_RATIO;
  const stores = [...byStore.values()];
  const missingInDay = stores.reduce((sum, s) => sum + s.missing.length, 0), rowsInDay = stores.reduce((sum, s) => sum + s.total, 0);
  const manyStores = stores.filter(isMass).length > 1 || (stores.filter(s => s.missing.length).length > 1
    && missingInDay > MIN_DAY_MISSING && missingInDay > rowsInDay * MAX_DAY_MISSING_RATIO);
  const seen = missingState.get(stateKey) || new Map(), next = new Map();
  const gone = [], held = [];
  for (const [store, s] of byStore) {
    const mode = sourceEmpty ? (sourceAlive ? 'ngay-trong' : 'rong') : manyStores ? 'nhieu-kho' : isMass(s) ? 'mot-kho' : 'it';
    const holdMs = { rong: Infinity, 'ngay-trong': LONG_HOLD_MS, it: FEW_HOLD_MS, ...holds }[mode];
    let waiting = 0;
    for (const [key, old] of s.missing) {
      const before = seen.get(key);
      const state = before && before.mode === mode ? { ...before, runs: before.runs + 1 } : { mode, since: now.getTime(), runs: 1 };
      if (state.runs >= CONFIRM_RUNS && now.getTime() - state.since >= holdMs) { gone.push(old); continue; }
      next.set(key, state);
      waiting += 1;
    }
    if (waiting && mode !== 'it') held.push(`${store} (${waiting}/${s.total} mã)`);
  }
  if (next.size) missingState.set(stateKey, next); else missingState.delete(stateKey);
  return { gone, held, missing: missingInDay, rows: rowsInDay };
}

// Ngày của tháng trước (mùng 1 đến mùng 5): huỷ phiếu chỉ làm giảm số ở 1, 2 kho; từ 3 kho và quá 20% số kho cùng mất trên 30%
// là DSMART dọn tháng cũ sớm hơn mọi khi, đọc vào là ghi đè số thiếu. Đã thấy ở 1 ngày, 1 nguồn thì ngừng đọc cả tháng trước trong 24 giờ, cho mọi job
// của CSDL đó: nguồn ít dòng (doanh thu theo ngành hàng...) có ngày không đủ dấu hiệu để tự nhận ra. Job Lịch sử lấy lại số đúng từ mùng 11.
// Chỉ nguồn có số của mọi siêu thị mỗi ngày mới được báo dấu hiệu cho nguồn khác. Nguồn thưa (nhập hàng, bán buôn, voucher, giá nhập, đơn hàng) vài phiếu bị huỷ, sửa
// đã đủ tụt mạnh nên chỉ tự giữ số của nó, khi quá nửa số kho cùng tụt. Check lệch thuế: chứng từ sửa đúng thì biến mất là bình thường, không xét.
const PURGE_MIN_STORES = 3, PURGE_STORE_RATIO = 0.2, PURGE_SPARSE_STORE_RATIO = 0.5, PURGE_DROP_RATIO = 0.3;
const isSparse = (domain) => { const c = SALES_DAY_DOMAINS.get(domain) || {}; return !!(c.thua || c.itDong || c.ngayTrong || c.ngayToi || c.trongLaDung); };
const purgeSeenAt = new Map(); // DataSourceId -> lần gần nhất thấy dấu hiệu dọn
const isPurging = (job, now) => now.getTime() - (purgeSeenAt.get(job.DataSourceId) ?? -Infinity) < DAY_MS;
function isBeingPurged(domain, stored, source) {
  if ((SALES_DAY_DOMAINS.get(domain) || {}).trongLaDung) return false;
  const totals = new Map(); // kho -> [số đang có, số ở DSMART]
  const add = (key, row, measures, side) => {
    const store = storeOf(domain, key, row);
    if (!totals.has(store)) totals.set(store, [0, 0]);
    totals.get(store)[side] += Object.values(measures).reduce((sum, v) => sum + Math.abs(Number(v) || 0), 0);
  };
  for (const [key, old] of stored) add(key, old, JSON.parse(old.Measures || '{}'), 0);
  for (const [key, fact] of source) add(key, { Dimensions: JSON.stringify(fact.dimensions) }, fact.measures || {}, 1);
  const stores = [...totals.values()].filter(([had]) => had > 0);
  const dropped = stores.filter(([had, now]) => now < had * (1 - PURGE_DROP_RATIO)).length;
  return dropped >= PURGE_MIN_STORES && dropped > stores.length * (isSparse(domain) ? PURGE_SPARSE_STORE_RATIO : PURGE_STORE_RATIO);
}

function trustMissing(domain, stored, source) {
  const live = [...stored].filter(([, old]) => isLive(domain, old));
  const missing = live.filter(([key]) => !source.has(key));
  if (missing.length > live.length / 2) return { gone: [], held: [`${missing.length}/${live.length} mã của ngày`] };
  return { gone: missing.map(([, old]) => old), held: [] };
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

// Không dùng OPENJSON: cần compatibility level 130, HCRC_DWH production đang ở mức cũ hơn (xem rp-server/lib/asmRunner.js).
async function deleteFacts(dwhPool, sourceSystem, domain, day, codes) {
  for (let i = 0; i < codes.length; i += DELETE_CHUNK) {
    const chunk = codes.slice(i, i + DELETE_CHUNK);
    const request = dwhPool.request()
      .input('source', sql.VarChar(50), sourceSystem).input('domain', sql.VarChar(50), domain).input('day', sql.Date, isoDay(day));
    chunk.forEach((code, n) => request.input(`c${n}`, sql.NVarChar(100), code));
    await request.query(`
      DELETE FROM dwh.ReportFacts
      WHERE Domain = @domain AND EventDate = @day AND SourceSystem = @source AND EntityCode IN (${chunk.map((_, n) => `@c${n}`).join(', ')})
    `);
  }
}

// trustSource: tin nguồn ngay, không chờ xác nhận qua nhiều lượt. Chỉ dùng cho script chạy tay, vẫn giữ số cũ khi nguồn thiếu quá nửa ngày.
// sourceAlive: DSMART vẫn có dòng ở ngày khác của tháng đang mở, xem `ngayTrong`.
async function reconcileDay({ readSource, job, dwhPool, day, now, onWarn, trustSource = false, dryRun = false, sourceAlive = false, lastMonth = false, beingClosed = false }) {
  // Đọc kho dữ liệu TRƯỚC, nguồn SAU: phiếu vừa phát sinh giữa 2 lần đọc không bị hiểu nhầm là đã mất khỏi nguồn.
  const stored = await readStoredDay(dwhPool, `ds${job.DataSourceId}`, job.TargetDomain, day);
  // Ngày dạng chuỗi YYYY-MM-DD: cột ngày của VIEW kiểu DATE, không dính giờ và múi giờ.
  const { rows, ...meta } = await readSource(isoDay(day), isoDay(new Date(day.getTime() + DAY_MS)));
  const source = new Map(rows.map(r => transformRow(job, meta, r)).map(f => [keyOf(f.entityCode), f]));

  if (lastMonth && (isPurging(job, now) || isBeingPurged(job.TargetDomain, stored, source))) {
    if (!isPurging(job, now) && !isSparse(job.TargetDomain)) purgeSeenAt.set(job.DataSourceId, now.getTime());
    onWarn(`Ngày ${isoDay(day)}: số ở DSMART của nhiều kho cùng tụt hẳn so với số đang có, nghi DSMART đang dọn tháng cũ nên giữ số cũ.`);
    const live = [...stored].filter(([, old]) => isLive(job.TargetDomain, old));
    return { read: rows.length, added: 0, updated: 0, cleared: 0, gone: [], held: [], missing: live.filter(([key]) => !source.has(key)).length, storedRows: live.length };
  }

  const changed = [];
  for (const [key, fact] of source) {
    const old = stored.get(key);
    if (!old || old.Dimensions !== JSON.stringify(fact.dimensions) || !sameMeasures(JSON.parse(old.Measures || '{}'), fact.measures)) changed.push(fact);
  }
  const added = changed.filter(f => !stored.has(keyOf(f.entityCode))).length;

  const { gone, held, missing, rows: storedRows } = trustSource ? trustMissing(job.TargetDomain, stored, source) : splitMissing({
    domain: job.TargetDomain, stored, source, sourceAlive, stateKey: `${job.Id}|${isoDay(day)}`, now,
    holds: beingClosed ? { it: Infinity, 'mot-kho': Infinity, 'nhieu-kho': Infinity } : holdTimes(job.TargetDomain, day, now)
  });
  if (held.length) onWarn(`Ngày ${isoDay(day)}: DSMART thiếu nhiều mã đang có trong kho dữ liệu, nghi nguồn chưa đủ nên tạm giữ số cũ ở kho ${held.slice(0, 8).join(', ')}${held.length > 8 ? ` và ${held.length - 8} kho khác` : ''}.`);
  const result = { read: rows.length, added, updated: changed.length - added, cleared: gone.length, gone, held, missing, storedRows };
  if (dryRun) return result;
  const sourceSystem = `ds${job.DataSourceId}`;
  if (SALES_DAY_DOMAINS.get(job.TargetDomain).matDong === 'xoa') {
    await upsertReportFacts(dwhPool, changed, { keepHistory: true });
    await deleteFacts(dwhPool, sourceSystem, job.TargetDomain, day, gone.map(old => old.EntityCode));
  } else {
    const zero = Object.fromEntries(parseColumnList(job.MeasureColumnsJson).map(c => [c, 0]));
    const cleared = gone.map(old => ({
      sourceSystem, domain: job.TargetDomain, entityCode: old.EntityCode, eventDate: day, dimensions: JSON.parse(old.Dimensions), measures: zero
    }));
    await upsertReportFacts(dwhPool, [...changed, ...cleared], { keepHistory: true });
  }
  return result;
}

// Trả { rawCount, inserted, updated, cleared, days }. `readSource(từ, tới)` do runSync.js đưa vào, đã có thử lại khi lỗi mạng.
async function reconcileSalesDays({ readSource, job, dwhPool, lastSyncedAt, now = new Date(), onWarn = () => {} }) {
  const plan = planDays(job, now, lastSyncedAt);
  for (const key of missingState.keys()) if (key.startsWith(`${job.Id}|`) && key.slice(-10) < isoDay(daysAgo(now, 62))) missingState.delete(key);
  const total = { rawCount: 0, inserted: 0, updated: 0, cleared: 0, days: plan.days.length };
  const { ngayTrong, trongLaDung, ngayToi } = SALES_DAY_DOMAINS.get(job.TargetDomain);
  const openMonth = isoDay(plan.today).slice(0, 7);
  const alive = (day) => isoDay(day).startsWith(openMonth)
    && (!!trongLaDung || (!!ngayTrong && now.getTime() - (lastAliveAt.get(job.Id) || 0) <= ALIVE_MS));
  const closed = { missing: 0, rows: 0 };
  for (const day of plan.days) {
    const startedAt = new Date();
    const inLastMonth = !isoDay(day).startsWith(openMonth);
    const r = await reconcileDay({ readSource, job, dwhPool, day, now, onWarn, sourceAlive: alive(day), lastMonth: inLastMonth, beingClosed: inLastMonth && isBeingClosed(job.Id) });
    if (inLastMonth) { closed.missing += r.missing; closed.rows += r.storedRows; }
    if (r.read && isoDay(day).startsWith(openMonth)) lastAliveAt.set(job.Id, now.getTime());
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
  if (closed.rows && plan.older) lastMonthMissing.set(job.Id, closed); // lượt chỉ đọc hôm qua không đủ ngày để tính tỉ lệ
  if (ngayToi && plan.older) {
    const { rows, ...meta } = await readSource(isoDay(new Date(plan.today.getTime() + DAY_MS)));
    const ahead = await upsertReportFacts(dwhPool, rows.map(r => transformRow(job, meta, r)), { keepHistory: true });
    total.rawCount += rows.length;
    total.inserted += ahead.inserted;
    total.updated += ahead.updated;
  }
  if (plan.older) lastOlderAt.set(job.Id, now.getTime());
  if (plan.night) lastNight.set(job.Id, isoDay(plan.today));
  return total;
}

// Dùng cho connector riêng (etl/sources/) tự đọc nguồn cả đoạn ngày rồi ghi đè, vd "Truy xuất hàng hoá": xoá dòng không còn trên
// DSMART, sau khi vắng mặt ở 2 lượt liên tiếp. `facts` = mọi dòng vừa đọc, `from`/`to` = đoạn ngày đã đọc (không gồm `to`), `belongs(dimensions)` = dòng cũ có thuộc
// phạm vi vừa đọc không. Chỉ xét tháng đang mở, thêm tháng trước trong mùng 1 đến mùng 5: tháng đã đóng chuyển sang DSMART16_EOM. TUYỆT ĐỐI không gọi cho job đọc DSMART16_EOM: CSDL đó có số tháng đang mở
// nhưng thiếu, sẽ xoá nhầm bill thật mà job Live đã ghi (2 job chung SourceSystem).
async function dropMissingFacts({ job, dwhPool, sourceSystem, domain, facts, from, to, belongs, now = new Date(), onWarn = () => {} }) {
  const first = later(utcDay(from.getTime()), liveMonthFloor({ TargetDomain: domain }, now));
  const byDay = new Map();
  for (const f of facts) {
    const day = isoDay(new Date(f.eventDate));
    if (day < isoDay(first)) continue;
    if (!byDay.has(day)) byDay.set(day, new Map());
    byDay.get(day).set(keyOf(f.entityCode), f);
  }
  if (!byDay.size) return 0;
  const storedDays = [];
  let total = 0, missing = 0;
  for (let day = first; day < utcDay(to.getTime()); day = new Date(day.getTime() + DAY_MS)) {
    const all = await readStoredDay(dwhPool, sourceSystem, domain, day);
    const stored = new Map([...all].filter(([, old]) => belongs(JSON.parse(old.Dimensions || '{}'))));
    storedDays.push([day, stored]);
    total += stored.size;
    missing += [...stored.keys()].filter(key => !(byDay.get(isoDay(day)) || new Map()).has(key)).length;
  }
  // Mỗi ngày chỉ vài dòng nên phải nhìn cả đoạn ngày mới biết DSMART đang thiếu số.
  if (missing > MIN_DAY_MISSING && missing > total * MAX_MISSING_RATIO) {
    onWarn(`DSMART thiếu ${missing}/${total} dòng đang có trong kho dữ liệu, nghi nguồn chưa đủ nên chưa xoá dòng nào.`);
    return 0;
  }
  let dropped = 0;
  for (const [day, stored] of storedDays) {
    const { gone, held } = splitMissing({
      domain, stored, source: byDay.get(isoDay(day)) || new Map(), sourceEmpty: false, stateKey: `${job.Id}|${isoDay(day)}`, now,
      holds: { 'mot-kho': SHORT_HOLD_MS, 'nhieu-kho': LONG_HOLD_MS }
    });
    if (held.length) onWarn(`Ngày ${isoDay(day)}: DSMART thiếu nhiều dòng đang có trong kho dữ liệu, tạm giữ ở kho ${held.slice(0, 8).join(', ')}.`);
    await deleteFacts(dwhPool, sourceSystem, domain, day, gone.map(old => old.EntityCode));
    dropped += gone.length;
  }
  return dropped;
}

module.exports = { SALES_DAY_DOMAINS, storeOf, usesSalesDayReconcile, dayJob, needsBackfill, planDays, reconcileDay, reconcileSalesDays, dropMissingFacts };
