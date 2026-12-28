// lib/topTileTitle.js — Tiêu đề ô xếp hạng ở Dashboard "Top 5 chi nhánh" (bản 16.1): nói rõ chuỗi, chỉ tiêu và kỳ là ngày hay tháng,
// vd "Top 5 MART có doanh thu tháng cao nhất". Tên lưu trong CSDL giữ nguyên ("Top 5 MART — Doanh thu cao nhất"), chỉ đổi lúc hiện
// nên không phải chạy lại script tạo báo cáo. Ô có tên khác khuôn này (admin tự đặt) thì giữ đúng tên đó.
// MIRROR: rp-user/src/lib/topTileTitle.js — sửa thì sửa cả 2.
const TOP_TITLE_RE = /^Top (\d+) (\S+) — (Doanh thu|Giao dịch) (cao nhất|thấp nhất)$/i;
const METRIC_TEXT = { 'doanh thu': 'doanh thu', 'giao dịch': 'số giao dịch' };

// "ngày" chỉ dùng khi xem đúng 1 ngày; xem nhiều ngày thì khoảng ngày trong ngoặc đã nói rõ.
function periodWord(dateMode, fromDate, toDate) {
  if (dateMode === 'month') return ' tháng';
  return dateMode === 'day' && fromDate === toDate ? ' ngày' : '';
}

function topTileTitle(title, dateMode, fromDate, toDate) {
  const m = TOP_TITLE_RE.exec(title || '');
  if (!m) return title;
  return `Top ${m[1]} ${m[2]} có ${METRIC_TEXT[m[3].toLowerCase()]}${periodWord(dateMode, fromDate, toDate)} ${m[4].toLowerCase()}`;
}

module.exports = { topTileTitle };
