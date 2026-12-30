// lib/tichDiemVoucher.js — Phần riêng của chương trình TẶNG VOUCHER trong "Chương trình tặng voucher - tích điểm khách hàng" (bản 15.9, bc-tich-diem.md mục 1.12).
// Dòng sổ điểm của voucher: VoucherTruoc -> VoucherSau là mệnh giá trước và sau dòng đó. Chênh lệch = tiền voucher tặng (dương) hoặc giảm do khách trả hàng (âm). Không thu lại tờ voucher nào, nên không ghi "thu hồi" (người dùng chốt 30/12/2026).
const { DETAIL_COLUMNS: PHAT_COLUMNS } = require('./tichDiemPhatVoucher');

const MAX_VALUE_COLUMNS = 12; // quá chừng này mệnh giá khác nhau (thẻ khai riêng) thì gộp vào cột "mệnh giá khác"
const NOTE = 'Chương trình tặng voucher, không đồng bộ sang DSMART';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const isVoucher = (program) => program.hinhThuc === 'VOUCHER';
const labelOf = (dieuKien) => (dieuKien ? `Điều kiện ${dieuKien}` : 'Mệnh giá riêng của thẻ');
const conditionValues = (program) => program.dieuKien.map(c => c.menhGia);

const VOUCHER_SQL = `
  SUM(CASE WHEN Loai = 'T' THEN VoucherSau - VoucherTruoc ELSE 0 END) AS voucherTang, SUM(CASE WHEN Loai <> 'T' THEN VoucherSau - VoucherTruoc ELSE 0 END) AS voucherThu,
  SUM(VoucherSau - VoucherTruoc) AS voucherCon, SUM(CASE WHEN VoucherSau > 0 THEN 1 ELSE 0 END - CASE WHEN VoucherTruoc > 0 THEN 1 ELSE 0 END) AS soVoucher`;
const VOUCHER_KEYS = ['voucherTang', 'voucherThu', 'voucherCon', 'soVoucher'];

const DETAIL_KEYS = ['stt', 'ngay', 'gio', 'maDiem', 'tenSieuThi', 'soBill', 'maThe', 'tenKhachHang', 'billThu', 'giaTri', 'dieuKien', 'menhGia', 'trangThai', 'billGoc'];
const ESTIMATE_DETAIL_KEYS = ['stt', 'ngay', 'maDiem', 'tenSieuThi', 'soBill', 'maThe', 'tenKhachHang', 'giaTri', 'dieuKien', 'menhGia'];
const VALUE_COLUMN = { key: 'menhGia', label: 'Mệnh giá voucher được tặng', width: 1.1 };
/** Cột của sheet chi tiết: lấy lại định nghĩa cột dùng chung, chèn cột mệnh giá. */
const detailColumns = (common, keys = DETAIL_KEYS, extra = PHAT_COLUMNS) => [...keys.map(k => (k === 'menhGia' ? VALUE_COLUMN : common.find(c => c.key === k))), ...extra];
const estimateDetailColumns = (common) => detailColumns(common, ESTIMATE_DETAIL_KEYS, []);

/** Mỗi mệnh giá 1 cột đếm. found: các mệnh giá có thật trong số liệu. Trả { values, gop }: gop = còn mệnh giá không có cột riêng. */
function valueList(program, found) {
  const common = [...new Set(conditionValues(program))];
  const all = [...new Set([...common, ...found])];
  const values = (all.length > MAX_VALUE_COLUMNS ? common : all).sort((a, b) => a - b);
  return { values, gop: values.length < all.length };
}
const countKey = (value) => `v${value}`;
/** Số voucher từng mệnh giá = số dòng lên mệnh giá đó trừ số dòng rời mệnh giá đó. values là số nguyên lấy từ CSDL. */
const countSql = (values) => values.map(v => `, SUM(CASE WHEN VoucherSau = ${Number(v)} THEN 1 ELSE 0 END - CASE WHEN VoucherTruoc = ${Number(v)} THEN 1 ELSE 0 END) AS ${countKey(v)}`).join('');
function countColumns({ values, gop }) {
  return [
    ...values.map(v => ({ key: countKey(v), label: `Số voucher ${vn(v)}`, width: 0.9 })),
    ...(!gop ? [] : [{ key: 'vKhac', label: 'Số voucher mệnh giá khác', width: 0.9 }]),
    { key: 'soVoucher', label: 'Tổng số voucher', width: 0.9 }
  ];
}
const withOther = (values, row) => ({ ...row, vKhac: row.soVoucher - values.reduce((n, v) => n + Number(row[countKey(v)] || 0), 0) });

const summaryColumns = (list) => [
  { key: 'soBillDat', label: 'Số bill đạt', width: 0.8 },
  { key: 'soBillTra', label: 'Số bill trả, huỷ', width: 0.8 },
  { key: 'giaTriMua', label: 'Giá trị mua', width: 1.2 },
  { key: 'giaTriTra', label: 'Giá trị trả lại', width: 1.2 },
  { key: 'voucherTang', label: 'Tiền voucher tặng', width: 1.1 },
  { key: 'voucherThu', label: 'Tiền voucher tặng thay đổi', width: 1.1 },
  { key: 'voucherCon', label: 'Tiền voucher tặng còn lại', width: 1.1 },
  ...countColumns(list)
];

const conditionText = (c) => `${!c.tu && c.den === null ? 'Mọi giá trị bill' : `Bill từ ${vn(c.tu)} ${c.den === null ? 'trở lên' : `đến dưới ${vn(c.den)}`}`}: tặng 1 voucher ${vn(c.menhGia)} đồng`;

/** Ước tính cho khoảng ngày cũ: mỗi bill đạt được 1 voucher. */
function estimateVoucher(program, amount, cardValue = null) {
  const index = cardValue === null ? program.dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den)) : -1;
  if (index < 0 && cardValue === null) return null;
  return { dieuKien: index + 1, phanTram: 0, dsmart: 0, congThem: 0, diem: 0, menhGia: cardValue ?? program.dieuKien[index].menhGia };
}
function sumEstimate(rows, values, labels) {
  const out = { ...labels, soBillDat: rows.length, giaTri: 0, menhGia: 0, soVoucher: rows.length };
  for (const v of values) out[countKey(v)] = 0;
  for (const r of rows) { out.giaTri += r.giaTri; out.menhGia += r.menhGia; if (countKey(r.menhGia) in out) out[countKey(r.menhGia)] += 1; }
  return withOther(values, out);
}
const estimateSummaryColumns = (list) => [
  { key: 'soBillDat', label: 'Số bill đạt', width: 0.8 }, { key: 'giaTri', label: 'Giá trị bill', width: 1.2 }, { key: 'menhGia', label: 'Tiền voucher tặng', width: 1.1 }, ...countColumns(list)
];

module.exports = {
  NOTE, VOUCHER_SQL, VOUCHER_KEYS, isVoucher, labelOf, conditionText, detailColumns, estimateDetailColumns, valueList, countKey, countSql, withOther, summaryColumns,
  estimateVoucher, sumEstimate, estimateSummaryColumns
};
