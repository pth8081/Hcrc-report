// lib/scheduleOwner.js — Lịch email và cảnh báo bất thường chạy theo phạm vi siêu thị của người tạo (bản 14.97).
// Người tạo bị khoá thì dừng lịch và báo quản trị, không gửi tiếp với phạm vi cả chuỗi.
const { sql, getPool } = require('../db');
const { getUserContext } = require('./permissions');
const { sendMail } = require('./mailer');
const { logWarn } = require('./systemLog');

class OwnerLockedError extends Error {}

/** Phạm vi siêu thị của người tạo. createdBy trống (lịch rất cũ) = không giới hạn như trước. */
async function ownerStoreScope(createdBy) {
  if (!createdBy) return null;
  const context = await getUserContext(createdBy);
  if (!context) throw new OwnerLockedError('Tài khoản tạo lịch đã bị khoá nên hệ thống dừng lịch này. Quản trị mở lịch, kiểm tra rồi lưu lại: từ đó lịch chạy theo phạm vi của người lưu.');
  return context.storeScope;
}

/** Bỏ địa chỉ của tài khoản đã dùng hệ thống mà nay bị khoá. Địa chỉ không gắn tài khoản nào thì giữ. */
async function activeRecipients(raw) {
  const all = String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
  const pool = await getPool('RP');
  const result = await pool.request().query(`
    SELECT DISTINCT LOWER(LTRIM(RTRIM(u.Email))) AS Email FROM app.Users u
    WHERE u.IsActive = 0 AND u.LastLoginAt IS NOT NULL AND u.Email IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM app.Users a WHERE a.IsActive = 1 AND LOWER(LTRIM(RTRIM(a.Email))) = LOWER(LTRIM(RTRIM(u.Email))))
  `);
  const locked = new Set(result.recordset.map(r => r.Email));
  const recipients = all.filter(email => !locked.has(email.toLowerCase()));
  if (!recipients.length) throw new Error('Không còn người nhận nào: mọi địa chỉ đều thuộc tài khoản đã khoá.');
  return recipients;
}

/** Tắt lịch (table: bảng của lịch hoặc cảnh báo) và gửi thư cho các quản trị đang hoạt động. */
async function stopForLockedOwner(table, id, label, reason) {
  const pool = await getPool('RP');
  await pool.request().input('id', sql.Int, id).query(`UPDATE ${table} SET IsActive = 0 WHERE Id = @id`);
  const admins = await pool.request().query(`
    SELECT DISTINCT u.Email FROM app.Users u JOIN app.UserRoles ur ON ur.UserId = u.Id JOIN app.Roles r ON r.Id = ur.RoleId
    WHERE u.IsActive = 1 AND r.IsSystemRole = 1 AND u.Email LIKE '%@%'
  `);
  const to = admins.recordset.map(r => r.Email.trim());
  logWarn(`⚠️ [${label}] ${reason}`);
  if (!to.length) return;
  await sendMail({ to: to.join(','), subject: `[HCRC] Đã dừng ${label}`, text: `${label} đã dừng.\n${reason}` })
    .catch(err => logWarn(`⚠️ [${label}] Không gửi được thư báo quản trị: ${err.message}`));
}

module.exports = { ownerStoreScope, activeRecipients, stopForLockedOwner, OwnerLockedError };
