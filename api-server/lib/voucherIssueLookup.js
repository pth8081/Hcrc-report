// lib/voucherIssueLookup.js — Tra voucher và bill trên DSMART16 (Live) cho trang "Phát voucher" của hệ thống báo cáo (bản 17.0, bc-tich-diem.md mục 1.13).
// CHỈ ĐỌC. rp-server gọi qua routes/internal/voucherIssue.js, tự kiểm tra quyền và siêu thị của người dùng trước khi gọi.
const { sql, getPool } = require('../db');
const { getVoucherPool, fetchByCardId, blockReason, normalizeCardId } = require('./voucherRedeemService');
const { expiryMoment } = require('./voucherExpiry');

const MAX_BILLS = 20;
const FULL_NUMBER = 18; // số bill đủ, vd 001002212612000101
const text = (v) => String(v ?? '').trim();
const bind = (request, prefix, values) => values.map((v, i) => { request.input(`${prefix}${i}`, sql.VarChar(40), v); return `@${prefix}${i}`; }).join(', ');

/** exact: mã đã lấy từ CSDL, không phải mã máy quét nên không có chữ C thừa để bỏ. Trả { found, maVoucher, menhGia, chan: null | 'USED' | 'NOT_ACTIVE' | 'EXPIRED', hanDung }. */
async function lookupVoucher(code, exact = false) {
  const maVoucher = exact ? text(code).toUpperCase() : normalizeCardId(text(code).toUpperCase());
  const row = await fetchByCardId(await getVoucherPool(), maVoucher);
  if (!row) return { found: false, maVoucher };
  const han = expiryMoment(row.DUE_DATE);
  return { found: true, maVoucher: text(row.CARD_ID).toUpperCase(), menhGia: Math.round(Number(row.VALUE_AMT) || 0), chan: blockReason(row), hanDung: han ? new Date(han.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10) : null };
}

// Tiền của bill: bill có trong sổ điểm (CRDTRANS) thì lấy số đó, còn lại cộng dòng hàng chưa huỷ. Phải giống etl/jobs/loyaltyPoints.js và
// etl/lib/loyaltyRetailBills.js, nếu không thì quầy phát 1 mệnh giá mà báo cáo tính ra mệnh giá khác.
const AMOUNT_SQL = `
  CROSS APPLY (
    SELECT MAX(RTRIM(STK_ID)) AS StkId, MAX(RTRIM(ISNULL(CARD_ID, ''))) AS CardId, COUNT(*) AS SoDong, SUM(CASE WHEN STATUS = 'D' THEN 1 ELSE 0 END) AS SoDongHuy,
      SUM(CASE WHEN STATUS = 'D' THEN 0 ELSE AMOUNT + SURPLUS + VAT_AMT END) AS Tien
    FROM dbo.STRANS WITH (NOLOCK) WHERE TRANS_NUM = h.TRANS_NUM AND TRANS_CODE = @ma
  ) s
  OUTER APPLY (SELECT MAX(ABS(AMOUNT)) AS Tien FROM dbo.CRDTRANS WITH (NOLOCK) WHERE TRANS_NUM = h.TRANS_NUM AND TRANS_CODE = @ma AND RTRIM(ISNULL(CARD_ID, '')) <> '') c`;
const COLUMNS = `RTRIM(h.TRANS_NUM) AS TransNum, CONVERT(CHAR(10), h.TRAN_DATE, 120) AS Ngay, LEFT(LTRIM(h.TRAN_TIME), 5) AS Gio, h.STATUS AS TrangThai,
  s.StkId, s.CardId, s.SoDong, s.SoDongHuy, ISNULL(c.Tien, s.Tien) AS GiaTri`;

const toBill = (r) => ({
  transNum: r.TransNum, ngay: r.Ngay, gio: text(r.Gio).padEnd(5, '0').slice(0, 5), stkId: r.StkId, cardId: r.CardId, giaTri: Math.round(Number(r.GiaTri) || 0),
  daHuy: text(r.TrangThai) === 'D' || r.SoDong === r.SoDongHuy
});

/**
 * Bill bán lẻ của các mã kho này, mua từ ngày `from`, có số bill đúng bằng hoặc kết thúc bằng `so`. Mới nhất trước, kèm các bill trả hàng trỏ về nó.
 */
async function lookupBills({ so, stkIds, from }) {
  const pool = await getVoucherPool();
  // Đủ cả số bill (lúc lưu) thì tìm đúng số để dùng được index; chỉ có số cuối thì phải quét bill từ ngày `from`.
  const match = so.length >= FULL_NUMBER ? 'TRANS_NUM = @so' : 'RIGHT(RTRIM(TRANS_NUM), LEN(@so)) = @so';
  const request = pool.request().input('so', sql.VarChar(40), so).input('from', sql.Date, from).input('ma', sql.Char(3), '221');
  const { recordset } = await request.query(`
    SELECT TOP ${MAX_BILLS} ${COLUMNS}
    FROM (
      SELECT TRANS_NUM, TRAN_DATE, TRAN_TIME, STATUS, ROW_NUMBER() OVER (PARTITION BY TRANS_NUM ORDER BY IDX) AS Rn
      FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRAN_DATE >= @from AND TRANS_CODE = '221' AND ${match}
    ) h ${AMOUNT_SQL}
    WHERE h.Rn = 1 AND s.StkId IN (${bind(request, 'stk', stkIds)}) ORDER BY h.TRAN_DATE DESC, h.TRAN_TIME DESC`);
  const bills = recordset.map(toBill);
  if (!bills.length) return bills;
  const returns = pool.request().input('from', sql.Date, from).input('ma', sql.Char(3), '222');
  const { recordset: rows } = await returns.query(`
    SELECT ${COLUMNS}, h.Goc
    FROM (
      SELECT TRANS_NUM, TRAN_DATE, TRAN_TIME, STATUS, RTRIM(SUBSTRING(REF, CHARINDEX('-', REF) + 1, 40)) AS Goc, ROW_NUMBER() OVER (PARTITION BY TRANS_NUM ORDER BY IDX) AS Rn
      FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRAN_DATE >= @from AND TRANS_CODE = '222'
    ) h ${AMOUNT_SQL}
    WHERE h.Rn = 1 AND h.Goc IN (${bind(returns, 'goc', bills.map(b => b.transNum))})`);
  for (const b of bills) b.traHang = rows.filter(r => r.Goc === b.transNum).map(toBill).filter(r => !r.daHuy).map(r => ({ transNum: r.transNum, ngay: r.ngay, gio: r.gio, giaTri: Math.abs(r.giaTri) }));
  return bills;
}

/** Voucher trong các dải đã bị tiêu qua app của đối tác: đường này chỉ đổi trạng thái voucher, không có dòng PMCRDRCV nên kho dữ liệu không biết. Giờ UTC. */
async function listAppRedeemed({ ranges, from }) {
  if (!ranges.length) return [];
  const request = (await getPool('ADMIN')).request().input('from', sql.DateTime2, new Date(`${from}T00:00:00Z`));
  const where = ranges.map((r, i) => {
    request.input(`tu${i}`, sql.VarChar(24), r.tu).input(`den${i}`, sql.VarChar(24), r.den);
    return `(LEN(Barcode) = ${r.tu.length} AND Barcode >= @tu${i} AND Barcode <= @den${i})`;
  });
  const { recordset } = await request.query(`
    SELECT Barcode, MIN(RedeemedAt) AS Luc, MAX(ValueAmt) AS MenhGia FROM api.VoucherRedemptions WHERE RedeemedAt >= @from AND ISNULL(ConfigKey, 'default') = 'default' AND (${where.join(' OR ')}) GROUP BY Barcode`);
  return recordset.map(r => ({ maVoucher: text(r.Barcode).toUpperCase(), luc: r.Luc, menhGia: Math.round(Number(r.MenhGia) || 0) }));
}

module.exports = { lookupVoucher, lookupBills, listAppRedeemed };
