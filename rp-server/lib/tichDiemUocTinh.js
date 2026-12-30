// lib/tichDiemUocTinh.js — "Chương trình tặng voucher - tích điểm khách hàng" khi chọn khoảng ngày TRƯỚC ngày bắt đầu chương trình (bản 15.2, bc-tich-diem.md mục 1.8): áp điều kiện của
// chương trình vào bill cũ trong kho dữ liệu để ước tính. Không đọc, không ghi sổ điểm thật dwh.LoyaltyLedger.
// Công thức phải giống etl/lib/loyaltyCalc.js (tích thật) và etl/lib/loyaltyPreview.js (tính thử ở trang ETL): sửa thì sửa cả 3.
const { sql, getPool } = require('../db');
const { estimateVoucher, isVoucher } = require('./tichDiemVoucher');
const { describeUpdatedTo } = require('./dataFreshness');

const HISTORY_DOMAIN = 'khach_hang_giao_dich'; // mỗi dòng 1 bill bán lẻ hoặc trả hàng bán lẻ, đã loại bill huỷ
const ASSUMED_DSMART_PERCENT = 1; // kho dữ liệu không có điểm DSMART thật của từng bill
const MAX_DAYS = 31; // web chỉ chờ 65 giây (nginx.conf), xem nhiều tháng một lần có thể không kịp
const MAX_BILLS = 400000; // bill quẹt thẻ
const MAX_RETAIL_BILLS = 800000; // mọi bill bán lẻ, chỉ đọc khi chương trình tặng voucher cho cả khách không có thẻ
const CHUNK_DAYS = 8;
const PARALLEL = 2;
const HEAVY_POOL = { requestTimeoutMs: 9 * 60 * 1000, poolMax: 4 }; // cùng pool với customerProfileCore.js
const CACHE_MS = 5 * 60 * 1000; // đổi sheet, đổi bộ lọc, xuất file không phải đọc lại bill
const CACHE_MAX = 2;

const fail = (message) => { throw Object.assign(new Error(message), { userMessage: message }); };
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const countDays = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
const percentOf = (amount, percent) => Math.floor((amount * Math.round(percent * 100)) / 10000);

/** Chỉ ước tính khi cả khoảng ngày nằm trước ngày bắt đầu và người xem tự chọn "Đến ngày". */
const isEstimate = (program, eventDate, range) => !!(eventDate && eventDate.to) && range.to < program.tuNgay;

/** Điểm của 1 bill, hoặc null nếu không đạt điều kiện nào. cardPercent = % riêng của thẻ, khi đó dieuKien = 0. */
function estimatePoints(program, amount, cardPercent = null) {
  const index = cardPercent === null ? program.dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den)) : -1;
  if (index < 0 && cardPercent === null) return null;
  const phanTram = cardPercent ?? program.dieuKien[index].phanTram;
  const declared = program.phanTramDsmart !== null;
  const dsmartPercent = declared ? program.phanTramDsmart : ASSUMED_DSMART_PERCENT;
  const dsmart = percentOf(amount, dsmartPercent);
  const level = percentOf(amount, phanTram);
  if (level <= 0) return null;
  let extra = declared ? percentOf(amount, phanTram - dsmartPercent) : level - dsmart;
  if (program.diemToiDa) extra = Math.min(extra, program.diemToiDa - dsmart);
  extra = Math.max(0, extra);
  return { dieuKien: index + 1, phanTram, dsmart, congThem: extra, diem: dsmart + extra };
}

/** mã kho -> mã điểm của các siêu thị chương trình áp dụng. Mã kho mới được ưu tiên hơn mã kho cũ. Không có Kho. */
function storesOfProgram(program, mapping) {
  if (!mapping.size) fail('Không đọc được danh sách siêu thị ở trang "Ánh xạ Điểm - STK_ID". Thử lại sau ít phút.');
  const owner = new Map();
  for (const field of ['maStkMoi', 'maStkCu']) for (const [maDiem, info] of mapping) for (const stk of info[field]) if (!owner.has(stk)) owner.set(stk, maDiem);
  const chosen = new Set(program.phamVi === 'STORES' ? program.maDiemList.split(',').map(s => s.trim()).filter(Boolean) : []);
  return new Map([...owner].filter(([, maDiem]) => {
    const chuoi = String(mapping.get(maDiem).loaiChuoi || '').trim().toUpperCase();
    if (chuoi === 'KHO') return false;
    if (program.phamVi === 'STORES') return chosen.has(maDiem);
    return program.phamVi === 'ALL' || chuoi === program.phamVi;
  }));
}

// Bill có 2 dòng (job Live và job Lịch sử) thì lấy dòng đồng bộ sau cùng. Đánh số bằng ROW_NUMBER, không dùng NOT EXISTS: thống kê của bảng cũ thì
// SQL Server chọn cách dò từng bill, 250.000 bill chạy vài phút. Lọc mã thẻ SAU khi chọn dòng, vì dòng sau cùng có thể không còn mã thẻ.
const billSql = (tatCa) => `
  SELECT EntityCode AS TransNum, CardId, CAST(JSON_VALUE(Dimensions, '$.StkId') AS VARCHAR(50)) AS StkId, CONVERT(CHAR(10), EventDate, 120) AS Ngay,
    CAST(ROUND(TRY_CAST(JSON_VALUE(Measures, '$.DoanhSo') AS FLOAT), 0) AS BIGINT) AS GiaTri
  FROM (
    SELECT EntityCode, EventDate, CardId, Dimensions, Measures, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS Rn
    FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate <= @to
  ) x WHERE Rn = 1${tatCa ? '' : " AND ISNULL(CardId, '') <> ''"}`;

/** Mọi bill quẹt thẻ (tatCa: cả bill không quẹt thẻ) của khoảng ngày, chưa áp chương trình nào và chưa giới hạn siêu thị, kèm giờ của số liệu (đọc trước bill). */
async function readBills(range, tatCa) {
  const pool = await getPool('DWH', HEAVY_POOL);
  const updated = await describeUpdatedTo(pool, [HISTORY_DOMAIN]);
  const chunks = [];
  for (let from = range.from; from <= range.to; from = addDays(from, CHUNK_DAYS)) {
    const end = addDays(from, CHUNK_DAYS - 1);
    chunks.push({ from, to: end < range.to ? end : range.to });
  }
  const bills = [];
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const results = await Promise.all(chunks.slice(i, i + PARALLEL).map(c => pool.request()
      .input('domain', sql.VarChar(50), HISTORY_DOMAIN).input('from', sql.Date, c.from).input('to', sql.Date, c.to).query(billSql(tatCa))));
    for (const r of results) for (const b of r.recordset) if (Number(b.GiaTri)) bills.push({ transNum: b.TransNum, cardId: b.CardId || '', stkId: String(b.StkId || '').trim(), ngay: b.Ngay, giaTri: Number(b.GiaTri) });
    const max = tatCa ? MAX_RETAIL_BILLS : MAX_BILLS;
    if (bills.length > max) fail(`Khoảng ngày này có hơn ${max.toLocaleString('vi-VN')} bill. Chọn khoảng ngày ngắn hơn.`);
  }
  return { bills, updated };
}

const cache = new Map(); // "từ|đến|cả bill không quẹt thẻ" -> { id, promise }. Tự xoá sau CACHE_MS để trả lại bộ nhớ
function cachedBills(range, tatCa) {
  const key = `${range.from}|${range.to}|${tatCa ? 1 : 0}`;
  if (!cache.has(key)) {
    while (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    const promise = readBills(range, tatCa);
    const id = Symbol(key); // hẹn giờ chỉ giữ id, không giữ promise, để khoảng ngày bị đẩy ra trả lại bộ nhớ ngay
    cache.set(key, { id, promise });
    const drop = () => { if ((cache.get(key) || {}).id === id) cache.delete(key); };
    promise.then(() => setTimeout(drop, CACHE_MS).unref(), drop);
  }
  return cache.get(key).promise;
}

/** Thẻ đang áp dụng của chương trình theo danh sách: Map mã thẻ -> % riêng (mệnh giá riêng nếu là chương trình voucher) hoặc null. Áp cả danh sách cho mọi ngày của khoảng ước tính. */
async function loadProgramCards(program) {
  if (!program.theoDanhSach) return null;
  const { recordset } = await (await getPool('DWH')).request().input('id', sql.Int, program.id)
    .query('SELECT CardId, PhanTram, MenhGia FROM dwh.LoyaltyProgramCards WHERE ProgramId = @id AND DenNgay IS NULL');
  const field = isVoucher(program) ? 'MenhGia' : 'PhanTram';
  return new Map(recordset.map(r => [r.CardId.trim().toUpperCase(), r[field] === null ? null : Number(r[field])]));
}

function missingDays(range, days) {
  const out = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) if (!days.has(d)) out.push(d);
  return out;
}

/**
 * filter = { scope, maDiems, maThe }: scope là quyền xem theo siêu thị (loadStoreScope), BẮT BUỘC áp dụng.
 * Trả { rows: bill đạt điều kiện, tyLeTra, soBillTra, giaTriTra, soNgay, ngayThieu }.
 */
async function loadEstimate(program, range, mapping, { scope, maDiems, maThe }) {
  if (countDays(range.from, range.to) > MAX_DAYS) fail(`Ước tính theo ngày quá khứ xem tối đa ${MAX_DAYS} ngày một lần. Cần dải dài hơn thì dùng "Tính thử" ở trang ETL "Chương trình tích điểm".`);
  const stores = storesOfProgram(program, mapping);
  const wanted = new Set(maDiems);
  const cards = await loadProgramCards(program);
  const days = new Set();
  const rows = [];
  let giaTriMua = 0;
  let giaTriTra = 0;
  let soBillTra = 0;
  const { bills, updated } = await cachedBills(range, isVoucher(program) && !cards);
  for (const b of bills) {
    days.add(b.ngay);
    const maDiem = stores.get(b.stkId);
    if (!maDiem || (scope && !scope.stkIds.has(b.stkId)) || (wanted.size && !wanted.has(maDiem)) || (maThe && b.cardId !== maThe)) continue;
    const cardKey = cards && String(b.cardId).trim().toUpperCase();
    if (cards && !cards.has(cardKey)) continue;
    if (b.giaTri < 0) { soBillTra += 1; giaTriTra -= b.giaTri; continue; }
    giaTriMua += b.giaTri;
    const p = (isVoucher(program) ? estimateVoucher : estimatePoints)(program, b.giaTri, cards ? cards.get(cardKey) : null);
    if (p) rows.push({ ...b, maDiem, ...p });
  }
  rows.sort((a, b) => (a.ngay < b.ngay ? -1 : a.ngay > b.ngay ? 1 : a.transNum < b.transNum ? -1 : 1));
  return { rows, updated, soBillTra, giaTriTra, tyLeTra: giaTriMua ? Math.min(1, giaTriTra / giaTriMua) : 0, soNgay: days.size, ngayThieu: missingDays(range, days) };
}

module.exports = { ASSUMED_DSMART_PERCENT, isEstimate, estimatePoints, loadEstimate };
