// lib/loyaltyPreview.js — "Tính thử, dự phóng" của trang "Chương trình tích điểm" (bản 15.1, bc-tich-diem.md mục 1.7). Chỉ đọc, chỉ trả số cộng.
// Mỗi lượt gọi tính trong 1 tháng, trang tự gọi lần lượt từng tháng rồi cộng lại, nên dải ngày dài không quá giờ của Nginx (65 giây).
// Tháng này: đọc bill thật trên DSMART16 như job tích điểm. Tháng cũ: DSMART16 không còn bill, đọc kho dữ liệu, domain khach_hang_giao_dich (mỗi bill 1 dòng).
const { sql, getPool } = require('../db');
const { getConnection } = require('./dataSourcePool');
const { fetchBills } = require('../jobs/loyaltyPoints');
const { loadStoreLookup } = require('./loyaltyStore');
const { listCards } = require('./loyaltyCards');
const { addDays, cardRule, earnRow, isIsoDate, isVoucher, normalizeCardId, percentOf, storeInScope } = require('./loyaltyCalc');
const { fetchRetailBills, mergeBills, countsAllBills } = require('./loyaltyRetailBills');
const { logWarn } = require('./systemLog');

const HISTORY_DOMAIN = 'khach_hang_giao_dich';
const ASSUMED_DSMART_PERCENT = 1; // tháng cũ không có điểm DSMART thật của từng bill
const CHUNK_DAYS = 8; // mỗi câu lệnh đọc chừng này ngày, để không chạm giới hạn 30 giây của kết nối
const PARALLEL = 2;
const OWN_PERCENT = 99; // số hiệu trong câu SQL của "% riêng của thẻ"; điều kiện thường là 1 đến 10

const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };

function readRange(body, today) {
  const { from, to } = body;
  if (!isIsoDate(from) || !isIsoDate(to)) fail('Chưa chọn đủ dải ngày tính thử.');
  if (from > to) fail('Dải ngày tính thử: từ ngày phải trước hoặc bằng đến ngày.');
  if (to > today) fail('Dải ngày tính thử chỉ chọn tới hôm nay.');
  if (from.slice(0, 7) !== to.slice(0, 7)) fail('Mỗi lượt chỉ tính trong 1 tháng.');
  return { from, to };
}

// dieuKien 0 = thẻ có % riêng (hoặc mệnh giá riêng) trong danh sách thẻ. Chương trình voucher: diem và congThem là tiền voucher.
const emptyResult = (rules) => ({
  byCondition: [...rules.dieuKien.map((c, i) => ({ ...c, dieuKien: i + 1 })), ...(rules.theoDanhSach ? [{ dieuKien: 0 }] : [])].map(c => ({ ...c, soBill: 0, giaTri: 0, diem: 0, congThem: 0 })),
  soBill: 0, giaTri: 0, chamTran: 0, soBillTra: 0, giaTriTra: 0, dsmartThucTe: null, ngayCo: []
});

async function previewCurrentMonth(rules, range, job, poolName) {
  const { pool } = await getConnection(job.DataSourceId);
  const program = { id: 0, tuNgay: addDays(range.from, -1), denNgay: range.to, ketThucLuc: null, ...rules, maDiems: new Set(rules.maDiems) };
  const [cardBills, retail, stores, cards] = await Promise.all([fetchBills(pool, range.from), countsAllBills(rules) ? fetchRetailBills(pool, range.from, range.to) : null, loadStoreLookup(), rules.theoDanhSach ? listCards(await getPool(poolName), rules.programId) : []]);
  const bills = retail ? mergeBills(cardBills, retail) : cardBills;
  program.cards = new Map(cards.map(c => [normalizeCardId(c.maThe), [{ tu: null, den: null, phanTram: c.phanTram, menhGia: c.menhGia }]])); // tính thử thì áp cả danh sách cho mọi ngày
  const out = emptyResult(rules);
  const dsmart = { diem: 0, giaTri: 0, lech: 0 };
  const days = new Set();
  for (const bill of bills.values()) {
    if (bill.daHuy || bill.ngay > range.to) continue;
    days.add(bill.ngay);
    const store = stores.get(bill.stkId);
    if (!storeInScope(program, store) || !cardRule(program, bill.cardId, bill.ngay)) continue;
    if (bill.loai === 'R') { out.soBillTra += 1; out.giaTriTra += Math.abs(bill.giaTri); continue; }
    if (!(bill.giaTri > 0)) continue;
    out.soBill += 1; out.giaTri += bill.giaTri;
    dsmart.giaTri += bill.giaTri; dsmart.diem += bill.diemDsmart;
    if (rules.phanTramDsmart !== null && Math.abs(bill.diemDsmart - percentOf(bill.giaTri, rules.phanTramDsmart)) > 1) dsmart.lech += 1;
    const row = earnRow([program], bill, store);
    if (!row) continue;
    const c = out.byCondition.find(x => x.dieuKien === row.dieuKien);
    c.soBill += 1; c.giaTri += row.giaTri; c.diem += row.voucherSau ?? row.diemChuongTrinh; c.congThem += row.voucherSau ?? row.diemCongThem;
    if (rules.diemToiDa && percentOf(row.giaTri, row.phanTram) > rules.diemToiDa) out.chamTran += 1;
  }
  return { ...out, dsmartThucTe: isVoucher(rules) ? null : dsmart, ngayCo: [...days].sort() };
}

/** Cùng công thức với loyaltyCalc.js:programPoints(), viết bằng SQL để cộng ngay trong kho dữ liệu. Mọi số ghép vào câu lệnh đã qua kiểm tra là số nguyên.
 * Bill có 2 dòng (job Live và job Lịch sử) thì lấy dòng đồng bộ sau cùng, bằng ROW_NUMBER vì NOT EXISTS có lúc chạy vài phút (xem tichDiemUocTinh.js). FORCESEEK: bảng hàng chục triệu dòng, thiếu gợi ý thì SQL Server có lúc quét cả bảng. */
function historySql(rules, dsmartPercent) {
  const voucher = isVoucher(rules); // mỗi bill đạt được 1 voucher: Cong = mệnh giá, Ds = Muc = 0
  const bp = (percent) => Math.round(percent * 100);
  const level = (c) => (voucher ? '0' : `V * ${bp(c.phanTram)} / 10000`);
  // Không khai % DSMART: cộng cho đủ mức khách được hưởng, làm tròn như loyaltyCalc.js.
  const extra = (c) => (voucher ? `CAST(${c.menhGia} AS BIGINT)` : rules.phanTramDsmart === null ? `CASE WHEN ${level(c)} > Ds THEN ${level(c)} - Ds ELSE 0 END` : `V * ${bp(c.phanTram - dsmartPercent)} / 10000`);
  const list = rules.theoDanhSach; // Bp = % riêng của thẻ x 100, hoặc mệnh giá riêng của thẻ
  const own = voucher ? { level: '0', extra: 'Bp' } : {
    level: 'V * Bp / 10000',
    extra: rules.phanTramDsmart === null ? 'CASE WHEN V * Bp / 10000 > Ds THEN V * Bp / 10000 - Ds ELSE 0 END' : `CASE WHEN Bp > ${bp(dsmartPercent)} THEN V * (Bp - ${bp(dsmartPercent)}) / 10000 ELSE 0 END`
  };
  const cases = (pick, ownText) => rules.dieuKien.map((c, i) => `WHEN ${i + 1} THEN ${pick(c)}`).join(' ') + (list ? ` WHEN ${OWN_PERCENT} THEN ${ownText}` : '');
  const match = rules.dieuKien.map((c, i) => `WHEN V >= ${c.tu}${c.den === null ? '' : ` AND V < ${c.den}`}${voucher ? '' : ` AND V * ${bp(c.phanTram)} >= 10000`} THEN ${i + 1}`).join(' ');
  const cap = rules.diemToiDa;
  return `
    WITH b AS (
      SELECT x.EventDate, CAST(JSON_VALUE(x.Dimensions, '$.StkId') AS VARCHAR(50)) AS Stk, CAST(ROUND(TRY_CAST(JSON_VALUE(x.Measures, '$.DoanhSo') AS FLOAT), 0) AS BIGINT) AS V${list ? `, CAST(${voucher ? 'pc.MenhGia' : 'pc.PhanTram * 100'} AS BIGINT) AS Bp` : ''}
      FROM (
        SELECT EventDate, CardId, Dimensions, Measures, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS Rn
        FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND EventDate <= @to
      ) x${list ? ' JOIN dwh.LoyaltyProgramCards pc ON pc.ProgramId = @programId AND pc.DenNgay IS NULL AND pc.CardId = x.CardId' : ''}
      WHERE x.Rn = 1${countsAllBills(rules) ? '' : " AND ISNULL(x.CardId, '') <> ''"}
    ), k AS (
      SELECT EventDate, Stk, V${list ? ', Bp' : ''}, CASE WHEN V < 0 THEN -1${list ? ` WHEN Bp IS NOT NULL THEN CASE WHEN ${voucher ? 'Bp > 0' : 'V * Bp >= 10000'} THEN ${OWN_PERCENT} ELSE 0 END` : ''} ${match} ELSE 0 END AS K, V * ${bp(dsmartPercent)} / 10000 AS Ds FROM b WHERE V <> 0
    ), t AS (
      SELECT *, CASE K ${cases(extra, own.extra)} ELSE 0 END AS Cong, CASE K ${cases(level, own.level)} ELSE 0 END AS Muc FROM k
    )
    SELECT CONVERT(CHAR(10), EventDate, 120) AS Ngay, RTRIM(Stk) AS Stk, K, COUNT(*) AS SoBill, SUM(V) AS GiaTri, SUM(CASE WHEN K > 0 THEN Ds ELSE 0 END) AS Ds,
      SUM(${cap ? `CASE WHEN Cong > ${cap} - Ds THEN CASE WHEN ${cap} > Ds THEN ${cap} - Ds ELSE 0 END ELSE Cong END` : 'Cong'}) AS Cong, SUM(${cap ? `CASE WHEN Muc > ${cap} THEN 1 ELSE 0 END` : '0'}) AS ChamTran
    FROM t GROUP BY EventDate, RTRIM(Stk), K`;
}

async function previewOldMonth(rules, range, poolName) {
  const [pool, stores] = await Promise.all([getPool(poolName), loadStoreLookup()]);
  const text = historySql(rules, isVoucher(rules) ? 0 : rules.phanTramDsmart ?? ASSUMED_DSMART_PERCENT);
  const chunks = [];
  for (let from = range.from; from <= range.to; from = addDays(from, CHUNK_DAYS)) {
    const end = addDays(from, CHUNK_DAYS - 1);
    chunks.push({ from, to: end < range.to ? end : range.to });
  }
  const rows = [];
  for (let i = 0; i < chunks.length; i += PARALLEL) {
    const results = await Promise.all(chunks.slice(i, i + PARALLEL).map(c => pool.request()
      .input('domain', sql.VarChar(50), HISTORY_DOMAIN).input('from', sql.Date, c.from).input('to', sql.Date, c.to).input('programId', sql.Int, rules.programId || 0).query(text)));
    results.forEach(r => rows.push(...r.recordset));
  }
  const scope = { phamVi: rules.phamVi, maDiems: new Set(rules.maDiems) };
  const out = emptyResult(rules);
  const days = new Set();
  for (const r of rows) {
    days.add(r.Ngay);
    if (!storeInScope(scope, stores.get(r.Stk))) continue;
    const soBill = Number(r.SoBill);
    const giaTri = Number(r.GiaTri);
    if (r.K < 0) { out.soBillTra += soBill; out.giaTriTra += Math.abs(giaTri); continue; }
    out.soBill += soBill; out.giaTri += giaTri;
    if (!r.K) continue;
    const c = out.byCondition.find(x => x.dieuKien === (r.K === OWN_PERCENT ? 0 : r.K));
    c.soBill += soBill; c.giaTri += giaTri; c.congThem += Number(r.Cong); c.diem += Number(r.Cong) + Number(r.Ds);
    out.chamTran += Number(r.ChamTran);
  }
  return { ...out, ngayCo: [...days].sort() };
}

/** rules: kết quả readRules() của trang. now: giờ Việt Nam. Trả số cộng của 1 tháng. */
async function previewMonth({ rules, body, now, job, poolName }) {
  const today = now.slice(0, 10);
  const range = readRange(body, today);
  const thangNay = range.from.slice(0, 7) === today.slice(0, 7);
  if (thangNay && !job) fail('Chưa tạo job tích điểm. Chạy script seedLoyaltyPointsJob.js trên máy chủ ETL trước.');
  let result;
  try {
    result = thangNay ? await previewCurrentMonth(rules, range, job, poolName) : await previewOldMonth(rules, range, poolName);
  } catch (err) {
    if (err.code !== 'ETIMEOUT') throw err;
    logWarn(`⚠️  [Tích điểm] Tính thử ${range.from} đến ${range.to} bị quá giờ: ${err.message}`);
    fail('CSDL đọc quá lâu. Bấm "Tính thử" lại, hoặc chọn dải ngày ngắn hơn.');
  }
  return { ...range, ...result, giaDinhDsmart: !thangNay && !isVoucher(rules) && rules.phanTramDsmart === null ? ASSUMED_DSMART_PERCENT : null };
}

module.exports = { previewMonth, historySql };
