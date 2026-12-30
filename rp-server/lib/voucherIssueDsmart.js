// lib/voucherIssueDsmart.js — Tra voucher và bill trên DSMART16 (Live) cho trang "Phát voucher" (bản 17.0, bc-tich-diem.md mục 1.13). CHỈ ĐỌC.
// Bản 17.1: report tự kết nối bằng tài khoản riêng DSMART_VOUCHER_* trong .env, không qua api-server (người dùng yêu cầu 30/12/2026: "phát voucher này
// đang ở report bạn nên sử dụng account nào đó khác"). Tạo tài khoản: deploy/tai-khoan-doc-dsmart16-cho-report.sql.
const { sql, getPool } = require('../db');
const { normalizeVoucherCode } = require('./voucherIssueRules');

const PREFIX = 'DSMART_VOUCHER';
const MAX_BILLS = 20;
const FULL_NUMBER = 18; // số bill đủ, vd 001002212612000101
const text = (v) => String(v ?? '').trim();
const bind = (request, prefix, values) => values.map((v, i) => { request.input(`${prefix}${i}`, sql.VarChar(40), v); return `@${prefix}${i}`; }).join(', ');

const isConfigured = () => ['SERVER', 'DATABASE', 'USER', 'PASSWORD'].every(k => text(process.env[`${PREFIX}_${k}`]));
const dsmartPool = () => getPool(PREFIX, { requestTimeoutMs: 15000, poolMax: 5 });

/** Lỗi khi tra DSMART (chưa khai tài khoản, sai mật khẩu, thiếu quyền, mất mạng) thì trang báo "chưa tra được", nguyên nhân thật nằm ở log. */
const readOnly = (fn) => async (...args) => {
  if (!isConfigured()) {
    throw Object.assign(new Error(`Chưa khai ${PREFIX}_SERVER, _DATABASE, _USER, _PASSWORD trong rp-server/.env`), {
      isServiceUnavailable: true, userMessage: 'Trang này chưa được khai tài khoản đọc DSMART. Báo IT.'
    });
  }
  try { return await fn(...args); } catch (err) { throw Object.assign(new Error(`Không tra được DSMART: ${err.message}`), { isServiceUnavailable: true }); }
};

// Hạn dùng lưu theo giờ Việt Nam, không kèm múi giờ, nên chỉ lấy phần NGÀY: dùng được tới hết ngày đó. Năm 1900 là ô trống, không có hạn.
// Điều kiện dùng được phải giống api-server/lib/voucherRedeemService.js:blockReason(): sửa thì sửa cả 2.
const dueDay = (d) => (d instanceof Date && d.getUTCFullYear() >= 1901 ? d.toISOString().slice(0, 10) : null);
function blockReason(status, hanDung) {
  if (status === null || Number(status) !== 1) return status !== null && Number(status) === 0 ? 'USED' : 'NOT_ACTIVE';
  return hanDung && new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10) > hanDung ? 'EXPIRED' : null;
}

/** Trả { found, maVoucher, menhGia, chan: null | 'USED' | 'NOT_ACTIVE' | 'EXPIRED', hanDung }. */
async function lookupVoucher(code) {
  const maVoucher = normalizeVoucherCode(code);
  const { recordset: [row] } = await (await dsmartPool()).request().input('ma', sql.NVarChar(24), maVoucher)
    .query('SELECT TOP 1 CARD_ID, VALUE_AMT, STATUS, DUE_DATE FROM dbo.PMCRDINF WHERE CARD_ID = @ma');
  if (!row) return { found: false, maVoucher };
  const hanDung = dueDay(row.DUE_DATE);
  return { found: true, maVoucher: text(row.CARD_ID).toUpperCase(), menhGia: Math.round(Number(row.VALUE_AMT) || 0), chan: blockReason(row.STATUS, hanDung), hanDung };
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

/** Đủ số bill mà không nằm trong các bill được xét: có thật trên DSMART không (bán buôn, siêu thị khác, mua trước chương trình). */
async function billExists(so) {
  const { recordset } = await (await dsmartPool()).request().input('so', sql.VarChar(40), so).query(`
    SELECT TOP 1 h.TRANS_NUM FROM dbo.TRANSHDR h WITH (NOLOCK) WHERE h.TRANS_NUM = @so AND EXISTS (SELECT 1 FROM dbo.STRANS s WITH (NOLOCK) WHERE s.TRANS_NUM = h.TRANS_NUM)`); // mới có đầu bill, chưa có dòng hàng thì coi như chưa về
  return recordset.length > 0;
}

/**
 * Bill bán lẻ của các mã kho này, mua từ ngày `from`, có số bill đúng bằng hoặc kết thúc bằng `so`. Mới nhất trước, kèm các bill trả hàng trỏ về nó.
 */
async function lookupBills({ so, stkIds, from }) {
  const pool = await dsmartPool();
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

module.exports = { lookupVoucher: readOnly(lookupVoucher), lookupBills: readOnly(lookupBills), billExists: readOnly(billExists) };
