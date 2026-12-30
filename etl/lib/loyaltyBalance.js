// lib/loyaltyBalance.js — Số dư thẻ ngay trước khi tích và số điểm khách tiêu ở từng bill, cho 3 cột "Điểm khách tiêu", "Điểm trước khi tích", "Điểm sau khi tích" của
// "Chương trình tặng voucher - tích điểm khách hàng" (bản 15.3, bc-tich-diem.md mục 1.9). CHỈ ĐỌC DSMART.
// DSMART chỉ có số dư hiện tại, nên số dư lúc mua = số dư hiện tại trừ ngược các bill sau đó. Lấy 1 lần lúc job thấy bill lần đầu rồi giữ nguyên.
const { sql } = require('../db');
const { addDays } = require('./loyaltyCalc');

const CARD_BATCH = 1000;
const MAX_CARDS_PER_RUN = 3000; // không dồn việc vào máy chủ bán hàng: nhiều hơn thì các lượt sau đọc tiếp, bill mới đọc trước
const RETRY_DAYS = 2;
const text = (v) => String(v ?? '').trim();
const round = (v) => Math.round(Number(v) || 0);

async function readBalances(srcPool, cardIds) {
  const request = srcPool.request();
  const names = cardIds.map((c, i) => { request.input(`c${i}`, sql.VarChar(20), c); return `@c${i}`; });
  const result = await request.query(`SELECT RTRIM(CARD_ID) AS CardId, SUM(RFN_AMT) AS SoDu FROM dbo.CRD_INFO WITH (NOLOCK) WHERE CARD_ID IN (${names.join(', ')}) GROUP BY RTRIM(CARD_ID)`);
  return new Map(result.recordset.map(r => [r.CardId, round(r.SoDu)]));
}

/** Mọi lần cộng, tiêu điểm của các thẻ từ fromDay. RFN_AMT = điểm được tích, RBT_AMT = điểm khách tiêu ở bill đó. */
async function readMoves(srcPool, cardIds, fromDay) {
  const request = srcPool.request().input('from', sql.Date, fromDay);
  const names = cardIds.map((c, i) => { request.input(`c${i}`, sql.VarChar(20), c); return `@c${i}`; });
  const result = await request.query(`
    SELECT RTRIM(c.CARD_ID) AS CardId, RTRIM(c.TRANS_NUM) AS TransNum, c.TRANS_CODE AS Ma, CONVERT(CHAR(10), c.TRAN_DATE, 120) AS Ngay, LEFT(LTRIM(c.TRAN_TIME), 5) AS Gio,
      c.RFN_AMT AS Tich, c.RBT_AMT AS Tieu, h.STATUS AS TrangThai
    FROM dbo.CRDTRANS c WITH (NOLOCK)
    OUTER APPLY (SELECT TOP 1 STATUS FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRANS_NUM = c.TRANS_NUM ORDER BY IDX) h
    WHERE c.TRAN_DATE >= @from AND c.CARD_ID IN (${names.join(', ')})`);
  return result.recordset;
}

/** mã thẻ -> [{ transNum, luc, tich, tieu, daHuy }] theo thứ tự thời gian. Bill có 2 dòng điểm thì gộp lại. */
function groupMoves(records) {
  const byCard = new Map();
  for (const r of records) {
    if (!byCard.has(r.CardId)) byCard.set(r.CardId, new Map());
    const bills = byCard.get(r.CardId);
    const laTra = text(r.Ma) === '222'; // trả hàng: điểm tích bị trừ, điểm đã tiêu được hoàn, nên cả 2 số đều không dương
    const tich = laTra ? -Math.abs(round(r.Tich)) : round(r.Tich);
    const tieu = laTra ? -Math.abs(round(r.Tieu)) || 0 : round(r.Tieu);
    const seen = bills.get(r.TransNum);
    if (seen) { seen.tich += tich; seen.tieu += tieu; continue; }
    bills.set(r.TransNum, { transNum: r.TransNum, luc: `${r.Ngay} ${text(r.Gio).padEnd(5, '0').slice(0, 5)}`, tich, tieu, daHuy: text(r.TrangThai) === 'D' });
  }
  return new Map([...byCard].map(([card, bills]) => [card, [...bills.values()].sort((a, b) => `${a.luc} ${a.transNum}`.localeCompare(`${b.luc} ${b.transNum}`))]));
}

const sumChange = (moves) => moves.reduce((t, m) => t + (m.daHuy ? 0 : m.tich - m.tieu), 0); // bill huỷ: DSMART đã trả lại điểm nên không còn trong số dư

/** { soDuTruoc, diemTieu } của 1 dòng sổ điểm. soDuTruoc: số dư sau khi trừ điểm tiêu, trước khi DSMART cộng (hoặc trừ) điểm của dòng này. */
function balanceOf(row, balance, moves) {
  if (row.loai === 'H') { // huỷ cả bill: DSMART trừ lại điểm đã tích, tính tại lúc job thấy bill huỷ
    const after = moves.filter(m => m.luc > `${row.ngay} ${row.gio}`);
    return { soDuTruoc: balance === undefined ? null : balance - sumChange(after) - row.diemDsmart, diemTieu: 0 };
  }
  const index = moves.findIndex(m => m.transNum === row.transNum);
  if (index < 0) return { soDuTruoc: null, diemTieu: null };
  const own = moves[index];
  if (balance === undefined) return { soDuTruoc: null, diemTieu: own.tieu };
  const after = balance - sumChange(moves.slice(index + 1));
  return { soDuTruoc: after - (own.daHuy ? own.tieu : own.tich), diemTieu: own.tieu };
}

/** Bản sao của các dòng sổ điểm, mang theo số dư đã lưu từ lượt trước. */
function keepBalances(rows, oldRows) { // chỉ dòng tích điểm; dòng voucher không có số dư
  const keyOf = (r) => `${r.loai}|${r.transNum}`;
  const oldByKey = new Map(oldRows.filter(r => r.hinhThuc !== 'VOUCHER').map(r => [keyOf(r), r]));
  return rows.map(r => { const old = oldByKey.get(keyOf(r)) || {}; return { ...r, soDuTruoc: old.soDuTruoc ?? null, diemTieu: old.diemTieu ?? null }; });
}

/**
 * Trả bản sao của rows có thêm soDuTruoc, diemTieu; phải là bản sao vì nơi gọi so với oldRows để biết dòng nào cần lưu. Dòng đã có số trong oldRows thì giữ nguyên.
 * DSMART chỉ còn bill từ firstDay, dòng cũ hơn mà chưa có số thì để trống. Thẻ đang có bill mới đúng lúc đọc, hoặc không có số dư, thì để trống và đọc lại trong RETRY_DAYS ngày.
 * postedOf(danh sách thẻ) -> Map(thẻ -> điểm chương trình đã ghi vào DSMART): trừ ra, để soDuTruoc luôn là số dư KHÔNG gồm điểm chương trình; báo cáo tự cộng nối tiếp phần đó.
 */
async function attachBalances(srcPool, ledgerRows, oldRows, firstDay, today, postedOf = async () => new Map()) {
  const rows = keepBalances(ledgerRows, oldRows);
  const needed = [];
  for (const r of rows) {
    if (r.soDuTruoc === null && r.ngay >= firstDay && (r.diemTieu === null || r.ngay >= addDays(today, -RETRY_DAYS))) needed.push(r);
  }
  needed.sort((a, b) => (a.ngay < b.ngay ? 1 : a.ngay > b.ngay ? -1 : 0));
  const cards = [...new Set(needed.map(r => r.cardId))].slice(0, MAX_CARDS_PER_RUN);
  const fromDay = needed.reduce((min, r) => (r.ngay < min ? r.ngay : min), '9999-12-31');
  for (let i = 0; i < cards.length; i += CARD_BATCH) {
    const batch = cards.slice(i, i + CARD_BATCH);
    const before = await readBalances(srcPool, batch);
    const moves = groupMoves(await readMoves(srcPool, batch, fromDay));
    const after = await readBalances(srcPool, batch);
    const posted = await postedOf(batch);
    const inBatch = new Set(batch);
    for (const r of needed) {
      if (!inBatch.has(r.cardId)) continue;
      const stable = after.has(r.cardId) && before.get(r.cardId) === after.get(r.cardId) ? after.get(r.cardId) - (posted.get(r.cardId) || 0) : undefined;
      const found = balanceOf(r, stable, moves.get(r.cardId) || []);
      r.soDuTruoc = found.soDuTruoc;
      r.diemTieu = found.diemTieu ?? r.diemTieu;
    }
  }
  return rows;
}

module.exports = { attachBalances, keepBalances, balanceOf, groupMoves };
