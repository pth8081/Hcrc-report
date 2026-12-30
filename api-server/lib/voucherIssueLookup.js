// lib/voucherIssueLookup.js — Voucher tiêu qua app của đối tác, cho phần đối soát phát voucher của hệ thống báo cáo (bản 17.0, bc-tich-diem.md mục 1.13).
// Chỉ đọc bảng của HCRC_API, không tra DSMART: trang "Phát voucher" có tài khoản DSMART riêng ở rp-server (bản 17.1, rp-server/lib/voucherIssueDsmart.js).
const { sql, getPool } = require('../db');

const text = (v) => String(v ?? '').trim();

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

module.exports = { listAppRedeemed };
