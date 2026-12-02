// lib/vnDateRange.js — Chuyển chuỗi ngày (YYYY-MM-DD, không giờ) người dùng
// chọn trên bộ lọc "Khoảng thời gian" (trang Log/Nhật ký thao tác) thành
// ranh giới UTC ĐÚNG theo NGÀY LỊCH VIỆT NAM (UTC+7, không có giờ mùa hè)
// — CreatedAt của các bảng log lưu UTC (SYSUTCDATETIME()).
//
// LỖI THẬT (bản 11.82, phát hiện qua báo cáo người dùng — lọc "hôm nay"
// ở trang Log ra "Không có dữ liệu" dù log vừa ghi vài phút trước):
// `new Date("2026-12-02")` luôn được JS hiểu là mốc UTC
// 2026-12-02T00:00:00.000Z — dùng THẲNG làm ranh giới "to" (CreatedAt <=
// to) sẽ loại mất GẦN TRỌN NGÀY (giờ Việt Nam 07:00-23:59 cùng ngày đó
// map sang UTC VẪN CÙNG NGÀY nhưng giờ > 00:00, tức LỚN HƠN mốc "to" sai
// này); dùng THẲNG làm ranh giới "from" (CreatedAt >= from) lại MUỘN HƠN
// thật 7 tiếng (loại mất đúng khung giờ Việt Nam 00:00-06:59 của ngày
// bắt đầu). Lỗi này có ở 7 trang Log/Nhật ký thao tác/Lịch sử (etl/
// rp-server/api-server, mỗi service tự chứa code riêng — xem tài liệu
// kiến trúc; api-server còn thêm trang "Lịch sử" api.RequestLog) — sửa
// ĐỒNG THỜI cả 7 nơi dùng CHUNG helper này (1 bản/service).
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// Ranh giới ĐẦU ngày lịch Việt Nam của dateStr, quy đổi sang UTC để so
// sánh với CreatedAt (UTC). Trả về `null` nếu dateStr không parse được
// (nơi gọi tự quyết định trả lỗi 400).
function parseVnDayStart(dateStr) {
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return null;
  return new Date(parsed.getTime() - VN_OFFSET_MS);
}

// Ranh giới CUỐI ngày lịch Việt Nam (23:59:59.999 giờ VN) của dateStr,
// quy đổi sang UTC.
function parseVnDayEnd(dateStr) {
  const parsed = new Date(dateStr);
  if (isNaN(parsed.getTime())) return null;
  return new Date(parsed.getTime() + DAY_MS - VN_OFFSET_MS - 1);
}

module.exports = { parseVnDayStart, parseVnDayEnd };
