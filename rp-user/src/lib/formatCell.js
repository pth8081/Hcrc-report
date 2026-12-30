// lib/formatCell.js — Định dạng hiển thị 1 ô số trên bảng web (ReportBody.jsx)
// — MIRROR đúng rp-server/lib/reportCellFormat.js:formatCellText() để bảng
// web khớp hệt bảng Excel/PDF đã xuất (làm tròn + dấu phẩy ngăn cách hàng
// nghìn), không rẽ 2 cách tính khác nhau. Math.round() của JS làm tròn NỬA
// LÊN với số dương (2.5 -> 3), đúng quy tắc đã chốt với người dùng ("dưới 5
// làm tròn xuống, trên 5 làm tròn lên").
// col.format === 'truncate' (bản mới, 19/12/2026 — xem chú thích đầy đủ ở
// rp-server/lib/reportCellFormat.js:formatCellText(), MIRROR Y HỆT ở đây —
// CHỈ áp dụng 6 cột TB 15 ngày/Tổng 15 ngày cao nhất của Forecast Post,
// KHÔNG đổi mọi cột khác) — luôn cắt bỏ phần thập phân VỀ PHÍA 0
// (Math.trunc), không phải Math.round.
// col.decimals: xem rp-server/lib/reportCellFormat.js:roundPercent().
function roundPercent(value, col) {
  if (!col.decimals) return Math.round(value);
  const scale = 10 ** col.decimals;
  return (Math.round(value * scale) / scale + 0).toFixed(col.decimals);
}

// Ô ngày đọc từ CSDL (bản 16.4) hiện dd/mm/yyyy — mirror lib/reportCellFormat.js:asDateOnly() ở rp-server.
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/;

export function formatCellValue(value, col) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string' && DATE_ONLY_RE.test(value)) return value.slice(0, 10).split('-').reverse().join('/');
  if (typeof value !== 'number') return String(value);
  if (col?.format === 'percent') return `${roundPercent(value, col)}%`;
  const round = col?.format === 'truncate' ? Math.trunc : Math.round;
  const rounded = round(value);
  // SỬA LỖI THẬT (review độc lập) — PHẢI lấy sign từ `rounded` (giá trị
  // ĐÃ làm tròn/cắt), KHÔNG lấy từ `value` GỐC — nếu lấy từ `value` gốc,
  // 1 giá trị âm NHỎ bị cắt về đúng 0 (vd Lợi nhuận lỗ -0,4,
  // Math.trunc(-0.4) === -0) vẫn giữ sign "-" từ `value` ban đầu, in ra
  // "-0" xấu. `rounded < 0` tự ra `false` khi `rounded` = -0 (trong JS,
  // `-0 < 0` là `false`) nên luôn in "0" sạch.
  const sign = rounded < 0 ? '-' : '';
  return sign + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
