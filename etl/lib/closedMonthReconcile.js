// lib/closedMonthReconcile.js — Soát tháng VỪA CHỐT SỔ (bản 16.8): bỏ số của phiếu đã huỷ mà job Live không kịp thấy.
//
// Job Lịch sử (DSMART16_EOM) quét lại 40 ngày mỗi đêm nhưng chỉ ghi đè dòng CÒN ở nguồn. Mã của phiếu đã huỷ biến mất khỏi nguồn nên số cũ nằm lại mãi
// (tháng 11/2026: 24 dòng, 87,7 triệu ở báo cáo theo mã hàng). Từ ngày 11 DSMART đã chốt xong tháng trước, DSMART16_EOM có đủ số nên mới so được.
//
// Không đọc nguồn thêm lần nào: dùng chính các dòng job vừa đọc. Dòng trong kho dữ liệu (của cả job Live lẫn job Lịch sử) mà nguồn không có thì:
//   - Nguồn doanh thu theo mã hàng, ngành hàng: chỉ bỏ khi tổng của kho, ngày đó ở DSMART16_EOM bằng "Doanh thu cuối ngày". Lệch thì giữ và báo.
//   - Nguồn khác: vắng mặt ở 2 lượt chạy liên tiếp mới bỏ. Thiếu cả loạt ở 1 kho, 1 ngày hoặc cả tháng thì giữ và báo, vì có thể nguồn chưa đủ.
// Chỉ ĐỌC nguồn của "Doanh thu cuối ngày", không bao giờ ghi.
const { sql } = require('../db');
const { SALES_DAY_DOMAINS, storeOf } = require('./salesDayReconcile');

const DAILY_DOMAIN = 'doanhthu_chinhanh';
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_DAY = 11; // DSMART chốt sổ mùng 6 đến mùng 10, xem CLOSING_ENDS_DAY ở tableSyncEngine.js
const RECEIPTS = new Set(['133', '333']);

// doanhThu: cột so được với "Doanh thu cuối ngày". xet: chỉ xét dòng thoả điều kiện.
// Đơn đặt hàng: chỉ xét phiếu NHẬP. Đơn ĐẶT (130, 330) còn dở thì chưa sang bảng lưu trữ, vắng mặt không có nghĩa là huỷ.
// Không có ở đây: voucher (bảng lưu trữ riêng, chưa biết khi nào chuyển đủ), doanh thu theo thẻ (mỗi kho 1 dòng tổng, luôn được ghi đè),
// và các nguồn không có job Lịch sử.
const CLOSED_MONTH_DOMAINS = new Map([
  ['doanhthu_sku_nganhhang', { doanhThu: 'DoanhThu' }],
  ['doanhthu_nganhhang', { doanhThu: 'DoanhThu' }],
  ['donhang_sku_caogiatri', {}],
  ['khach_hang_giao_dich', {}],
  ['khach_hang_nganh_hang', {}],
  ['nhaphang_nganhhang', {}],
  ['don_dat_hang', { xet: (dims) => RECEIPTS.has(String(dims.LoaiGiaoDich || '').trim()) }],
  ['truy_xuat_hang_hoa', {}]
]);
const REVENUE_TOLERANCE = 1000;
const MASS_MIN = 5, MASS_RATIO = 0.3;    // 1 kho trong 1 ngày
const MONTH_MIN = 20, MONTH_RATIO = 0.02; // cả tháng
const CHUNK = 500;
const seenMissing = new Map(); // domain -> { month, ids } của lượt trước; khởi động lại ETL thì chờ thêm 1 đêm

const isoDay = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (code) => String(code).replace(/\s+/g, '').toUpperCase(); // bỏ cả khoảng trắng đệm ở giữa: "10011       _2001"

/** Tháng vừa chốt { from, to } (không gồm `to`), null khi chưa tới ngày 11 giờ Việt Nam. */
function justClosedMonth(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  if (vn.getUTCDate() < FIRST_DAY) return null;
  return { from: new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth() - 1, 1)), to: new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), 1)) };
}

/** Bắt đầu ghi nhớ các dòng đọc được. null = lượt này không soát được: chưa tới ngày, nguồn không cần, hoặc đoạn đọc không phủ hết tháng. */
function startCollecting({ domain, readFrom, readTo, now, onWarn = () => {} }) {
  const month = CLOSED_MONTH_DOMAINS.has(domain) ? justClosedMonth(now) : null;
  if (!month || readTo < month.to) return null;
  if (readFrom > month.from) {
    onWarn(`Lượt này chỉ đọc lại từ ${isoDay(readFrom)} nên chưa soát được phiếu huỷ của cả tháng ${isoDay(month.from).slice(0, 7)}. "Quét lại N ngày" của job Lịch sử phải từ 40 trở lên.`);
    return null;
  }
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
 * Bỏ dòng của tháng vừa chốt không còn ở DSMART. Trả số dòng đã bỏ. Gọi sau khi job đã đọc và ghi xong cả lượt.
 * belongs(dimensions): dòng nào thuộc phạm vi vừa đọc (Truy xuất hàng hoá chỉ đọc các mã đang theo dõi).
 */
async function cleanClosedMonth({ state, dwhPool, measureColumns = [], belongs = () => true, onWarn = () => {} }) {
  const { domain, from, to } = state;
  const { doanhThu, xet = () => true } = CLOSED_MONTH_DOMAINS.get(domain);
  const label = isoDay(from).slice(0, 7);
  if (!state.rows) { onWarn(`DSMART16_EOM chưa có dòng nào của tháng ${label}, chưa soát được phiếu huỷ của tháng này. Kiểm tra VIEW lịch sử đã có tháng đó chưa.`); return 0; }

  const zeroOut = (SALES_DAY_DOMAINS.get(domain) || {}).matDong === 've0';
  const daily = doanhThu ? await readDailyRevenue(dwhPool, state) : null;
  const drop = [], waiting = [], held = [];
  let total = 0, missingTotal = 0;
  for (let ms = from.getTime(); ms < to.getTime(); ms += DAY_MS) {
    const day = isoDay(ms), source = state.keys.get(day) || new Set(), stores = new Map();
    for (const row of await readDay(dwhPool, domain, day)) {
      const dims = JSON.parse(row.Dimensions || '{}');
      if (!xet(dims) || !belongs(dims)) continue;
      if (zeroOut && Object.values(JSON.parse(row.Measures || '{}')).every(v => !v)) continue; // đã là 0
      const store = storeOf(domain, String(row.EntityCode), row);
      if (!stores.has(store)) stores.set(store, { total: 0, missing: [] });
      const s = stores.get(store);
      s.total += 1;
      if (!source.has(keyOf(row.EntityCode))) s.missing.push(row.Id);
    }
    for (const [store, s] of stores) {
      total += s.total;
      if (!s.missing.length) continue;
      missingTotal += s.missing.length;
      const k = `${day}|${keyOf(store)}`;
      if (daily) {
        if (Math.abs((state.revenue.get(k) || 0) - (daily.get(k) || 0)) < REVENUE_TOLERANCE) drop.push(...s.missing);
        else held.push(`${store} ngày ${day}`);
      } else if (!source.size || (s.missing.length > MASS_MIN && s.missing.length > s.total * MASS_RATIO)) held.push(`${store} ngày ${day} (${s.missing.length}/${s.total} dòng)`);
      else waiting.push(...s.missing);
    }
  }

  if (!daily) {
    if (missingTotal > MONTH_MIN && missingTotal > total * MONTH_RATIO) {
      seenMissing.delete(domain);
      onWarn(`Tháng ${label}: DSMART16_EOM thiếu ${missingTotal}/${total} dòng đang có trong kho dữ liệu, nghi chưa đủ số nên giữ nguyên.`);
      return 0;
    }
    const before = seenMissing.get(domain);
    const confirmed = before && before.month === label ? before.ids : new Set();
    drop.push(...waiting.filter(id => confirmed.has(String(id))));
    seenMissing.set(domain, { month: label, ids: new Set(waiting.map(String)) });
  }
  if (held.length) {
    onWarn(`Tháng ${label}: có dòng không còn ở DSMART16_EOM nhưng ${daily ? 'tổng của kho khác "Doanh thu cuối ngày"' : 'thiếu cả loạt'} nên giữ nguyên, cần kiểm tra: kho ${
      held.slice(0, 8).join(', ')}${held.length > 8 ? ` và ${held.length - 8} chỗ khác` : ''}.`);
  }
  await dropRows(dwhPool, domain, drop, zeroOut ? JSON.stringify(Object.fromEntries(measureColumns.map(c => [c, 0]))) : null);
  return drop.length;
}

module.exports = { CLOSED_MONTH_DOMAINS, justClosedMonth, startCollecting, collect, cleanClosedMonth };
