// lib/loyaltyPreview.js — "Tính thử, dự phóng" của trang "Chương trình tích điểm" (bản 15.1, bc-tich-diem.md mục 1.7): chia dải ngày theo tháng, cộng kết quả.
const DAY = 86400000;
export const MAX_PREVIEW_DAYS = 366;

export const todayVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const countDays = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;

/** [{ from, to }], mỗi phần nằm trọn trong 1 tháng. */
export function splitByMonth(from, to) {
  const parts = [];
  for (let start = from; start <= to;) {
    const [y, m] = start.split('-').map(Number);
    const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const end = monthEnd < to ? monthEnd : to;
    parts.push({ from: start, to: end });
    start = addDays(end, 1);
  }
  return parts;
}

/** Các ngày không có bill nào, gom thành từng đoạn [{ from, to }]. */
function missingRanges(from, to, days) {
  const have = new Set(days);
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    if (have.has(d)) continue;
    const last = out[out.length - 1];
    if (last && addDays(last.to, 1) === d) last.to = d; else out.push({ from: d, to: d });
  }
  return out;
}

/** Cộng các tháng. planDays = số ngày của chương trình đang khai, hoặc null. */
export function mergePreview(parts, range, planDays) {
  const sum = (key) => parts.reduce((s, p) => s + p[key], 0);
  const byCondition = parts[0].byCondition.map((c, i) => {
    const total = (key) => parts.reduce((s, p) => s + p.byCondition[i][key], 0);
    return { ...c, soBill: total('soBill'), giaTri: total('giaTri'), diem: total('diem'), congThem: total('congThem') };
  });
  const totalOf = (key) => byCondition.reduce((s, c) => s + c[key], 0);
  const days = parts.flatMap(p => p.ngayCo);
  const giaTri = sum('giaTri');
  const giaTriTra = sum('giaTriTra');
  const tyLeTra = giaTri ? Math.min(1, giaTriTra / giaTri) : 0;
  const congThem = totalOf('congThem');
  const truTraHang = Math.round(congThem * tyLeTra);
  const conLai = congThem - truTraHang;
  const moiNgay = days.length ? conLai / days.length : 0;
  const thucTe = parts.map(p => p.dsmartThucTe).filter(d => d && d.giaTri);
  const thucTeGiaTri = thucTe.reduce((s, d) => s + d.giaTri, 0);
  return {
    ...range, byCondition, soBillDat: totalOf('soBill'), giaTriDat: totalOf('giaTri'), diem: totalOf('diem'), congThem,
    soBill: sum('soBill'), chamTran: sum('chamTran'), soBillTra: sum('soBillTra'), tyLeTra, truTraHang, conLai,
    soNgay: days.length, ngayThieu: missingRanges(range.from, range.to, days), moiNgay: Math.round(moiNgay),
    planDays, duPhong: planDays && days.length ? Math.round(moiNgay * planDays) : null,
    dsmart: thucTeGiaTri ? {
      phanTram: Math.round((thucTe.reduce((s, d) => s + d.diem, 0) / thucTeGiaTri) * 10000) / 100, billLech: thucTe.reduce((s, d) => s + d.lech, 0)
    } : null,
    giaDinhDsmart: parts.map(p => p.giaDinhDsmart).find(v => v !== null) ?? null
  };
}
