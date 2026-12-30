// lib/loyaltyRetailBills.js — Mọi bill bán lẻ của DSMART, kể cả bill không quẹt thẻ (bản 17.0). Chỉ dùng cho chương trình TẶNG VOUCHER áp dụng cho tất cả khách
// (quy tắc A18). Chương trình tích điểm vẫn chỉ đọc sổ điểm CRDTRANS vì không có thẻ thì không có chỗ cộng điểm (quy tắc A14).
// Giá trị bill = AMOUNT + SURPLUS + VAT_AMT của các dòng hàng chưa huỷ, cùng công thức với domain khach_hang_giao_dich ("Báo cáo chân dung khách hàng").
const { sql } = require('../db');
const { addDays } = require('./loyaltyCalc');

const CHUNK_DAYS = 4; // STRANS có hàng triệu dòng 1 tháng, đọc từng đoạn
const READ_TIMEOUT_MS = 120000;
const text = (v) => String(v ?? '').trim();

const BILL_SQL = `
  SELECT RTRIM(s.TRANS_NUM) AS TransNum, s.Ma, s.CardId, s.StkId, CONVERT(CHAR(10), s.Ngay, 120) AS Ngay, LEFT(LTRIM(h.TRAN_TIME), 5) AS Gio,
    CASE WHEN s.SoDong > s.SoDongHuy THEN s.Tien ELSE s.TienHuy END AS GiaTri, CASE WHEN h.STATUS = 'D' OR s.SoDong = s.SoDongHuy THEN 1 ELSE 0 END AS DaHuy, h.REF AS Ref
  FROM (
    SELECT TRANS_NUM, TRANS_CODE AS Ma, MAX(RTRIM(ISNULL(CARD_ID, ''))) AS CardId, MAX(RTRIM(STK_ID)) AS StkId, MIN(TRAN_DATE) AS Ngay, COUNT(*) AS SoDong,
      SUM(CASE WHEN STATUS = 'D' THEN 1 ELSE 0 END) AS SoDongHuy,
      SUM(CASE WHEN STATUS = 'D' THEN 0 ELSE AMOUNT + SURPLUS + VAT_AMT END) AS Tien, SUM(AMOUNT + SURPLUS + VAT_AMT) AS TienHuy
    FROM dbo.STRANS WITH (NOLOCK) WHERE TRAN_DATE >= @from AND TRAN_DATE < @to AND TRANS_CODE IN ('221', '222') GROUP BY TRANS_NUM, TRANS_CODE
  ) s OUTER APPLY (SELECT TOP 1 STATUS, REF, TRAN_TIME FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRANS_NUM = s.TRANS_NUM ORDER BY IDX) h`;

/** Số bill -> bill, cùng khuôn với loyaltyPoints.js:fetchBills(). */
async function fetchRetailBills(srcPool, fromDay, toDay) {
  const bills = new Map();
  for (let from = fromDay; from <= toDay; from = addDays(from, CHUNK_DAYS)) {
    const end = addDays(from, CHUNK_DAYS);
    const limit = addDays(toDay, 1);
    const { recordset } = await srcPool.request().input('from', sql.Date, from).input('to', sql.Date, end < limit ? end : limit).query(BILL_SQL);
    for (const r of recordset) {
      const laTra = text(r.Ma) === '222';
      const giaTri = Math.round(Number(r.GiaTri) || 0);
      bills.set(r.TransNum, {
        transNum: r.TransNum, loai: laTra ? 'R' : 'T', cardId: r.CardId, custId: null, stkId: r.StkId, ngay: r.Ngay, gio: text(r.Gio).padEnd(5, '0').slice(0, 5),
        giaTri: laTra ? -Math.abs(giaTri) : giaTri, diemDsmart: 0, daHuy: !!r.DaHuy, billGoc: text(r.Ref).replace(/^\d+-/, '') || null
      });
    }
  }
  return bills;
}

/** Bill bán lẻ đã huỷ, kể cả bill không quẹt thẻ. */
async function fetchCancelledRetail(srcPool, fromDay) {
  const { recordset } = await srcPool.request().input('from', sql.Date, fromDay)
    .query("SELECT RTRIM(TRANS_NUM) AS TransNum FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRAN_DATE >= @from AND TRANS_CODE = '221' AND STATUS = 'D'");
  return new Set(recordset.map(r => r.TransNum));
}

/** Bill có trong sổ điểm thì giữ số của sổ điểm (tiền khách trả, giờ, số điểm); còn lại lấy từ dòng hàng. */
const mergeBills = (cardBills, retailBills) => new Map([...retailBills, ...cardBills]);

/** Chương trình này tặng cả bill không quẹt thẻ. Khai theo danh sách thẻ thì không, nhưng vẫn phải đọc bill trả không quẹt thẻ của các bill đã tặng. */
const countsAllBills = (program) => program.hinhThuc === 'VOUCHER' && !program.theoDanhSach;

module.exports = { READ_TIMEOUT_MS, fetchRetailBills, fetchCancelledRetail, mergeBills, countsAllBills };
