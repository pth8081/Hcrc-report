// lib/voucherExpiry.js — Hạn dùng voucher theo giờ Việt Nam (bản 14.97). DSMART lưu PMCRDINF.DUE_DATE là ngày giờ Việt Nam không kèm múi
// giờ, nơi thì 00:00, nơi thì 23:59. Thư viện đọc ra coi như giờ UTC, nên chỉ lấy phần NGÀY: voucher dùng được tới 23:59:59 ngày đó.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const NO_EXPIRY_BEFORE_YEAR = 1901; // SQL Server ghi 1900-01-01 khi ô ngày bị để trống

// Lúc hết hạn thật (23:59:59 ngày hết hạn, giờ Việt Nam), null nếu voucher không có hạn.
function expiryMoment(dueDate) {
  if (!(dueDate instanceof Date) || dueDate.getUTCFullYear() < NO_EXPIRY_BEFORE_YEAR) return null;
  return new Date(Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate(), 23, 59, 59) - VN_OFFSET_MS);
}

const vnToday = (now) => new Date(now.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10).replace(/-/g, '');

function isExpired(dueDate, now = new Date()) {
  const moment = expiryMoment(dueDate);
  return !!moment && now.getTime() >= moment.getTime() + 1000;
}

// Cùng điều kiện với isExpired() nhưng viết bằng SQL, để kiểm tra ngay trong câu UPDATE thu hồi. Tham số @vnToday = vnToday(), dạng YYYYMMDD.
const NOT_EXPIRED_SQL = `(DUE_DATE IS NULL OR DUE_DATE < '${NO_EXPIRY_BEFORE_YEAR}0101' OR DUE_DATE >= @vnToday)`;

module.exports = { expiryMoment, isExpired, vnToday, NOT_EXPIRED_SQL };
