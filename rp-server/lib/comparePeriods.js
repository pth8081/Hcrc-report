// lib/comparePeriods.js — Kỳ so sánh theo lịch (bản 14.97, người dùng chốt 25/12/2026): "tháng trước" là CÙNG NGÀY của tháng trước, "năm trước" là cùng ngày năm trước.
// Ngày không có ở tháng đích thì lấy ngày cuối của tháng đó: 31/12 -> 30/11, 30/03 -> 28/02, 29/02/2028 -> 28/02/2027.
// Push Sale so với khoảng liền trước cùng số ngày, 4 báo cáo "Doanh thu cuối ngày" có hàm riêng: không dùng phần tháng trước ở đây.
const pad = (n) => String(n).padStart(2, '0');
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month: 1-12

function shiftMonths(dateStr, months) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12), month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

const monthBefore = (dateStr) => shiftMonths(dateStr, -1);
const yearBefore = (dateStr) => shiftMonths(dateStr, -12);
const lastMonthOf = ({ from, to }) => ({ from: monthBefore(from), to: monthBefore(to) });
const lastYearOf = ({ from, to }) => ({ from: yearBefore(from), to: yearBefore(to) });

module.exports = { monthBefore, yearBefore, lastMonthOf, lastYearOf };
