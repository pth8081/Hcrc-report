// lib/uocThang.js — Ước doanh thu cả tháng (bản 18.0, người dùng chốt 31/12/2026): số từ ngày 1 của tháng đến hết HÔM QUA, chia số ngày đó, nhân số
// ngày của tháng. Không tính hôm nay vì chưa bán hết ngày. Tháng lấy theo ngày cuối đang chọn; ngày cuối trước hôm qua thì tính đến ngày cuối đó.
const { formatDateVN } = require('./reportTitleDate');

const shiftDay = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

/** Trả { range, days, monthDays, thang, header, note, ratio }. range = null khi tháng chưa có ngày nào bán trọn. */
function describeForecast(to, today) {
  const yesterday = shiftDay(today, -1);
  const from = `${to.slice(0, 7)}-01`;
  const monthDays = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
  const thang = `${to.slice(5, 7)}/${to.slice(0, 4)}`;
  const end = to < yesterday ? to : yesterday;
  if (end < from) {
    const text = `Ước tháng ${thang}: chưa có số vì chỉ tính đến hết hôm qua, tháng này chưa có ngày nào bán trọn`;
    return { range: null, days: 0, monthDays, thang, ratio: null, header: text, note: text };
  }
  const days = Number(end.slice(8));
  const den = end === yesterday ? `hết hôm qua ${formatDateVN(end, '/')}` : `hết ngày ${formatDateVN(end, '/')}`;
  return {
    range: { from, to: end }, days, monthDays, thang, ratio: monthDays / days,
    header: `Ước tháng ${thang} (chỉ tính số bán đến ${den}: trung bình ${days} ngày × ${monthDays} ngày)`,
    note: `Ước tháng ${thang} chỉ tính số bán từ 01/${thang} đến ${den}, trung bình ${days} ngày × ${monthDays} ngày`
  };
}

module.exports = { describeForecast };
