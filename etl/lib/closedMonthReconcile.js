// lib/closedMonthReconcile.js — Soát tháng ĐÃ CHỐT SỔ gần nhất (bản 16.8): bỏ số của phiếu đã huỷ mà job Live không kịp thấy.
//
// Job Lịch sử (DSMART16_EOM) quét lại 40 ngày mỗi đêm nhưng chỉ ghi đè dòng CÒN ở nguồn. Mã của phiếu đã huỷ biến mất khỏi nguồn nên số cũ nằm lại mãi
// (tháng 11/2026: 87,7 triệu ở báo cáo theo mã hàng). Từ ngày 11 DSMART đã chốt xong tháng trước, DSMART16_EOM có đủ số nên mới so được.
// Mùng 1 đến mùng 10 thì soát tiếp tháng trước đó nữa: VIEW lịch sử có nơi chỉ được tạo lại vào mùng 2 nên tới lúc này mới thấy tháng đó.
//
// Dùng chính các dòng job vừa đọc. Dòng trong kho dữ liệu (của cả job Live lẫn job Lịch sử) mà nguồn không có chỉ được bỏ khi:
//   - vắng mặt ở mọi lượt chạy trong ít nhất 12 giờ (thường là 2 đêm liền), và
//   - không phải thiếu cả loạt ở 1 kho, 1 ngày hoặc cả tháng, vì khi đó có thể nguồn chưa đủ, và
//   - riêng nguồn doanh thu: tổng của kho, ngày đó ở DSMART16_EOM bằng "Doanh thu cuối ngày". Chỉ điều kiện này là chưa đủ: từ ngày 12 "Doanh thu cuối
//     ngày" cũng lấy từ DSMART16_EOM, bản lưu thiếu số thì 2 bên thiếu giống nhau.
// Không đủ điều kiện thì giữ và báo.
// Chỉ ĐỌC nguồn của "Doanh thu cuối ngày", không bao giờ ghi.
const { sql } = require('../db');
const { SALES_DAY_DOMAINS, storeOf } = require('./salesDayReconcile');

const DAILY_DOMAIN = 'doanhthu_chinhanh';
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_DAY = 11; // DSMART chốt sổ mùng 6 đến mùng 10, xem CLOSING_ENDS_DAY ở tableSyncEngine.js
const RECEIPTS = new Set(['133', '333']);

// doanhThu: cột so được với "Doanh thu cuối ngày". xet: chỉ xét dòng thoả điều kiện. thua: có ngày chỉ 1, 2 phiếu, huỷ hết là cả ngày trống.
// Đơn đặt hàng: chỉ xét phiếu NHẬP. Đơn ĐẶT (130, 330) còn dở thì chưa sang bảng lưu trữ, vắng mặt không có nghĩa là huỷ.
// Không có ở đây: voucher (bảng lưu trữ riêng, chưa biết khi nào chuyển đủ), doanh thu theo thẻ (mỗi kho 1 dòng tổng, luôn được ghi đè),
// và các nguồn không có job Lịch sử.
const CLOSED_MONTH_DOMAINS = new Map([
  ['doanhthu_sku_nganhhang', { doanhThu: 'DoanhThu' }],
  ['doanhthu_nganhhang', { doanhThu: 'DoanhThu' }],
  ['donhang_sku_caogiatri', { thua: true }],
  ['khach_hang_giao_dich', {}],
  ['khach_hang_nganh_hang', {}],
  ['nhaphang_nganhhang', { thua: true }],
  ['don_dat_hang', { xet: (dims) => RECEIPTS.has(String(dims.LoaiGiaoDich || '').trim()) }],
  ['truy_xuat_hang_hoa', { thua: true }]
]);
const REVENUE_TOLERANCE = 1000;
const MASS_MIN = 5, MASS_RATIO = 0.3;    // 1 kho trong 1 ngày
const MONTH_MIN = 20, MONTH_RATIO = 0.02; // cả tháng
const CHUNK = 500;
const CONFIRM_MS = 12 * 60 * 60 * 1000; // bấm "Chạy thử" ngay sau lượt đêm không được tính là lần 2
const seenMissing = new Map(); // domain -> { month, since: Map(Id -> lần đầu thấy vắng) }; khởi động lại ETL thì chờ thêm 1 đêm

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (code) => String(code).replace(/\s+/g, '').toUpperCase(); // bỏ cả khoảng trắng đệm ở giữa: "10011       _2001"

/** Tháng gần nhất chắc chắn đã chốt sổ { from, to } (không gồm `to`): từ ngày 11 là tháng trước, mùng 1 đến mùng 10 là tháng trước nữa. */
function lastClosedMonth(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const back = vn.getUTCDate() >= FIRST_DAY ? 1 : 2;
  return { from: new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - back, 1)), to: new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - back + 1, 1)) };
}

/** Bắt đầu ghi nhớ các dòng đọc được. null = lượt này không soát được: nguồn không cần, hoặc đoạn đọc không phủ hết tháng. */
function startCollecting({ domain, readFrom, readTo, now }) {
  if (!CLOSED_MONTH_DOMAINS.has(domain)) return null;
  const month = lastClosedMonth(now);
  if (readFrom > month.from || readTo < month.to) return null;
  return { ...month, domain, rows: 0, keys: new Map(), revenue: new Map() };
}

function collect(state, facts) {
  const { doanhThu } = CLOSED_MONTH_DOMAINS.get(state.domain);
  for (const f of facts) {
    const at = new Date(f.eventDate);
    if (at < state.from || at >= state.to) continue;
    const day = isoDay(at);
    if (!state.keys.has(day)) state.keys.set(day, new Set());
    state.keys.get(day).add(keyOf(f.entityCode));
    state.rows += 1;
    if (doanhThu) {
      const store = `${day}|${keyOf(f.entityCode).split('_')[0]}`;
      state.revenue.set(store, (state.revenue.get(store) || 0) + (Number(f.measures[doanhThu]) || 0));
    }
  }
}

/** "Doanh thu cuối ngày" từng kho từng ngày: "ngày|kho" -> doanh thu. */
async function readDailyRevenue(dwhPool, { from, to }) {
  const { recordset } = await dwhPool.request()
    .input('domain', sql.VarChar(50), DAILY_DOMAIN).input('from', sql.Date, isoDay(from)).input('to', sql.Date, isoDay(to))
    .query(`
      SELECT EntityCode, EventDate, DT FROM (
        SELECT EntityCode, EventDate, ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.doanhThu') AS FLOAT), 0) AS DT,
          ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode ORDER BY SyncedAt DESC) AS Moi
        FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate < @to
      ) x WHERE Moi = 1
    `);
  const totals = new Map();
  for (const r of recordset) {
    const k = `${isoDay(r.EventDate)}|${keyOf(r.EntityCode)}`;
    totals.set(k, (totals.get(k) || 0) + Number(r.DT));
  }
  return totals;
}

async function readDay(dwhPool, domain, day) {
  const { recordset } = await dwhPool.request().input('domain', sql.VarChar(50), domain).input('day', sql.Date, day).query(`
    SELECT Id, EntityCode, Dimensions, Measures FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate = @day
  `);
  return recordset;
}

async function dropRows(dwhPool, domain, ids, zeroMeasures) {
  for (let i = 0; i < ids.length; i += CHUNK) {
    const request = dwhPool.request().input('domain', sql.VarChar(50), domain);
    const where = `Domain = @domain AND Id IN (${ids.slice(i, i + CHUNK).map(Number).join(', ')})`;
    if (zeroMeasures) {
      await request.input('zero', sql.NVarChar(sql.MAX), zeroMeasures)
        .query(`UPDATE dwh.ReportFacts SET Measures = @zero, SyncedAt = SYSUTCDATETIME() WHERE ${where}`);
    } else await request.query(`DELETE FROM dwh.ReportFacts WHERE ${where}`);
  }
}

/**
 * Bỏ dòng của tháng đã chốt không còn ở DSMART. Trả { dropped, waiting }: số dòng đã bỏ, số dòng chờ xác nhận. Gọi sau khi job đã đọc và ghi xong cả lượt.
 * belongs(dimensions): dòng nào thuộc phạm vi vừa đọc (Truy xuất hàng hoá chỉ đọc các mã đang theo dõi).
 */
async function cleanClosedMonth({ state, dwhPool, measureColumns = [], belongs = () => true, now = new Date(), onWarn = () => {} }) {
  const { domain, from, to } = state;
  const { doanhThu, thua, xet = () => true } = CLOSED_MONTH_DOMAINS.get(domain);
  const label = isoDay(from).slice(0, 7);
  const zeroOut = (SALES_DAY_DOMAINS.get(domain) || {}).matDong === 've0';
  const daily = doanhThu ? await readDailyRevenue(dwhPool, state) : null;
  const waiting = [], held = [];
  let total = 0, missingTotal = 0;
  for (let ms = from.getTime(); ms < to.getTime(); ms += DAY_MS) {
    const day = isoDay(ms), source = state.keys.get(day) || new Set(), stores = new Map();
    for (const row of await readDay(dwhPool, domain, day)) {
      const dims = JSON.parse(row.Dimensions || '{}');
      if (!xet(dims) || !belongs(dims)) continue;
      if (zeroOut && Object.values(JSON.parse(row.Measures || '{}')).every(v => !v)) continue; // đã là 0
      const store = storeOf(domain, String(row.EntityCode), row);
      if (!stores.has(store)) stores.set(store, { keys: new Set(), missingKeys: new Set(), missing: [] });
      const s = stores.get(store);
      const key = keyOf(row.EntityCode); // đếm theo mã, không theo dòng: 1 mã có thể có cả dòng của job Live lẫn job Lịch sử
      s.keys.add(key);
      if (!source.has(key)) { s.missing.push(row.Id); s.missingKeys.add(key); }
    }
    // Cả ngày trống ở DSMART16_EOM: nguồn thưa chỉ tin là phiếu huỷ khi cả ngày đó có vài mã.
    const dayKeys = [...stores.values()].reduce((n, s) => n + s.keys.size, 0);
    const isDayMissing = !source.size && (!thua || dayKeys > MASS_MIN);
    for (const [store, s] of stores) {
      const missing = s.missingKeys.size;
      total += s.keys.size;
      if (!missing) continue;
      missingTotal += missing;
      const k = `${day}|${keyOf(store)}`;
      if (isDayMissing || (missing > MASS_MIN && missing > s.keys.size * MASS_RATIO)) held.push(`${store} ngày ${day} (thiếu ${missing}/${s.keys.size} dòng)`);
      else if (daily && Math.abs((state.revenue.get(k) || 0) - (daily.get(k) || 0)) >= REVENUE_TOLERANCE) held.push(`${store} ngày ${day} (tổng khác "Doanh thu cuối ngày")`);
      else waiting.push(...s.missing);
    }
  }

  if (!state.rows) {
    if (total) onWarn(`DSMART16_EOM chưa có dòng nào của tháng ${label}, chưa soát được phiếu huỷ của tháng này. Kiểm tra VIEW lịch sử đã có tháng đó chưa.`);
    return { dropped: 0, waiting: 0 };
  }
  const tooMany = (min, ratio) => missingTotal > min && missingTotal > total * ratio;
  if (tooMany(MONTH_MIN, MONTH_RATIO) || tooMany(MASS_MIN, MASS_RATIO)) { // vế sau cho nguồn thưa, cả tháng chỉ vài chục dòng
    seenMissing.delete(domain);
    onWarn(`Tháng ${label}: DSMART16_EOM thiếu ${missingTotal}/${total} dòng đang có trong kho dữ liệu, nghi chưa đủ số nên giữ nguyên.`);
    return { dropped: 0, waiting: 0 };
  }
  if (held.length) {
    onWarn(`Tháng ${label}: có dòng không còn ở DSMART16_EOM nhưng chưa chắc là phiếu huỷ nên giữ nguyên, cần kiểm tra: kho ${
      held.slice(0, 8).join(', ')}${held.length > 8 ? ` và ${held.length - 8} chỗ khác` : ''}.`);
  }
  const before = seenMissing.get(domain), since = new Map(), drop = [];
  for (const id of waiting) {
    const first = (before && before.month === label && before.since.get(String(id))) || now.getTime();
    if (now.getTime() - first >= CONFIRM_MS) drop.push(id); else since.set(String(id), first);
  }
  await dropRows(dwhPool, domain, drop, zeroOut ? JSON.stringify(Object.fromEntries(measureColumns.map(c => [c, 0]))) : null);
  seenMissing.set(domain, { month: label, since }); // sau khi bỏ xong: bỏ lỗi thì lượt sau làm lại
  return { dropped: drop.length, waiting: since.size };
}

module.exports = { CLOSED_MONTH_DOMAINS, lastClosedMonth, startCollecting, collect, cleanClosedMonth };
