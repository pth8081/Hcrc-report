const express = require('express');
const bcrypt = require('bcryptjs');
const { sql, getPool } = require('../../db');
const {
  verifyCredentials, issueToken, requireAdminAuth, COOKIE_NAME, setSessionCookie,
  issuePending2FAToken, issueSetupRequiredToken, SessionConflictError, issueSessionOverrideToken,
  requireSessionOverrideToken
} = require('../../lib/adminAuth');
const { getAdminContext, isSystemRoleForRateLimit } = require('../../lib/adminPermissions');
const { isBlocked, recordFailure, recordSuccess, DEFAULT_PROFILE, ADMIN_PROFILE } = require('../../lib/loginRateLimit');
const { revokeSessions } = require('../../lib/sessionRevocation');
const { logAction } = require('../../lib/auditLog');
const { createCaptcha, verifyCaptcha } = require('../../lib/captcha');

const router = express.Router();

// GET /admin/auth/captcha — ảnh mã xác nhận (4 chữ số, bản 8.39) cho form
// đăng nhập, xem lib/captcha.js. KHÔNG cần đăng nhập.
router.get('/captcha', (req, res) => {
  res.json(createCaptcha());
});

router.post('/login', async (req, res, next) => {
  try {
    const { username, password, captchaToken, captchaAnswer } = req.body || {};

    // Kiểm tra CAPTCHA TRƯỚC TIÊN (bản 8.39) — rẻ (không đụng CSDL), chặn
    // sớm trước khi tốn 1 lượt tra vai trò/kiểm tra rate-limit bên dưới.
    if (!verifyCaptcha(captchaToken, captchaAnswer)) {
      return res.status(400).json({ error: 'Mã xác nhận không đúng hoặc đã hết hạn' });
    }

    // Tra "có vai trò hệ thống không" TRƯỚC (không so mật khẩu) để chọn đúng
    // ngưỡng — vai trò hệ thống dùng ADMIN_PROFILE (nới lỏng hơn, xem chú
    // thích lib/loginRateLimit.js), username không tồn tại/vai trò khác dùng
    // DEFAULT_PROFILE (ngưỡng chặt như cũ).
    const isSystemRole = await isSystemRoleForRateLimit(username);
    const profile = isSystemRole ? ADMIN_PROFILE : DEFAULT_PROFILE;

    const retryAfter = isBlocked(req.ip, username, profile);
    if (retryAfter) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: 'Đăng nhập sai quá nhiều lần, thử lại sau ít phút' });
    }

    const admin = await verifyCredentials(username, password);
    if (!admin) {
      recordFailure(req.ip, username, profile);
      // req.admin chưa có (chưa xác thực) -> tự ghép object tối thiểu cho logAction
      // (chỉ đọc req.ip + req.admin.username), giữ đúng tên ĐÃ GÕ dù sai/không tồn tại.
      await logAction({ ip: req.ip, admin: { username: username || 'unknown' } }, {
        module: 'Đăng nhập', actionType: 'DANG_NHAP_THAT_BAI', description: `Đăng nhập thất bại: "${username || ''}"`, status: 'FAILED'
      });
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' });
    }
    recordSuccess(req.ip, username);

    // viaFallback — đăng nhập qua mật khẩu DỰ PHÒNG cục bộ vì HCRC Workspace
    // không gọi được (xem lib/adminAuth.js:verifyCredentials()) — ghi rõ vào
    // mô tả Audit Log để tài khoản hệ thống biết đang có sự cố, không lẫn
    // với đăng nhập bình thường (mirror rp-server/server.js).
    const fallbackNote = admin.viaFallback ? ' (dùng mật khẩu dự phòng — HCRC Workspace tạm không gọi được)' : '';

    // 2FA BẮT BUỘC cho vai trò HỆ THỐNG (IsSystemRole, xem lib/adminPermissions.js
    // — thay kiểm tra Role='admin' cố định trước đây) — vai trò khác KHÔNG
    // áp dụng, đăng nhập xong ngay như trước đây. Đúng mật khẩu nhưng CHƯA
    // qua đủ 2 yếu tố -> KHÔNG đặt cookie phiên đầy đủ, chỉ trả token trung gian.
    const context = await getAdminContext(admin.id);
    if (context?.isSystemRole) {
      await logAction({ ip: req.ip, admin: { sub: admin.id, username: admin.username } }, {
        module: 'Đăng nhập', actionType: 'DANG_NHAP_CHO_2FA',
        description: (admin.twoFactorEnabled ? 'Đúng mật khẩu, chờ xác thực hai yếu tố' : 'Đúng mật khẩu, chưa bật 2FA — bắt buộc đăng ký trước khi vào hệ thống') + fallbackNote
      });
      if (admin.twoFactorEnabled) {
        return res.json({ twofa: 'pending', token: issuePending2FAToken(admin) });
      }
      return res.json({ twofa: 'setupRequired', token: issueSetupRequiredToken(admin) });
    }

    await logAction({ ip: req.ip, admin: { sub: admin.id, username: admin.username } }, {
      module: 'Đăng nhập', actionType: 'DANG_NHAP', description: 'Đăng nhập thành công' + fallbackNote
    });
    try {
      setSessionCookie(res, await issueToken(admin, { checkConflict: true }));
      res.json({ ok: true });
    } catch (conflictErr) {
      if (!(conflictErr instanceof SessionConflictError)) throw conflictErr;
      res.status(409).json({ error: conflictErr.message, sessionConflict: true, overrideToken: issueSessionOverrideToken(admin) });
    }
  } catch (err) {
    // Tài khoản AuthSource='hcrcWorkspace' nhưng dịch vụ ngoài không phản
    // hồi được (mạng/timeout/HTTP lỗi, xem lib/hcrcWorkspaceClient.js) —
    // KHÁC "sai mật khẩu" (401 ở trên), không tính vào brute-force, không
    // ghi log "đăng nhập thất bại" (không phải người dùng gõ sai) — mirror
    // rp-server/server.js.
    if (err.isServiceUnavailable) {
      return res.status(503).json({ error: 'Hệ thống xác thực HCRC Workspace tạm thời không khả dụng, vui lòng thử lại sau' });
    }
    next(err);
  }
});

// POST /admin/auth/confirm-session (bản 10.68) — mirror rp-server/server.js,
// xem chú thích đầy đủ ở đó.
router.post('/confirm-session', requireSessionOverrideToken, async (req, res, next) => {
  try {
    const { sub: adminId, username } = req.sessionOverridePayload;
    await logAction({ ip: req.ip, admin: { sub: adminId, username } }, {
      module: 'Đăng nhập', actionType: 'DANG_NHAP', description: 'Đăng nhập thành công (đã xác nhận ghi đè phiên cũ)'
    });
    setSessionCookie(res, await issueToken({ id: adminId, username }, { force: true }));
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

router.get('/me', requireAdminAuth, async (req, res, next) => {
  try {
    const context = await getAdminContext(req.admin.sub);
    if (!context) return res.status(401).json({ error: 'Tài khoản không còn hoạt động' });
    res.json({
      username: req.admin.username,
      isSystemRole: context.isSystemRole,
      menuAccess: Object.fromEntries(context.menuAccess)
    });
  } catch (err) { next(err); }
});

// Tự đổi mật khẩu CỦA CHÍNH MÌNH (trang "Tài khoản của tôi") — KHÁC hẳn
// POST /admin/users/:id/reset-password (admin đặt lại cho NGƯỜI KHÁC, không
// cần biết mật khẩu cũ, chỉ isSystemRole thật mới gọi được). Route này bất
// kỳ ai đã đăng nhập cũng gọi được cho CHÍNH tài khoản mình (req.admin.sub,
// không nhận :id) — bắt buộc đúng mật khẩu HIỆN TẠI mới cho đổi, chặn 1
// phiên bị chiếm (vd XSS) tự ý đổi mật khẩu mà không biết mật khẩu thật.
// Đổi xong THU HỒI mọi phiên (kể cả phiên hiện tại) rồi xoá cookie — bắt
// đăng nhập lại bằng mật khẩu mới ngay, không cố giữ phiên hiện tại sống
// tiếp (tránh lệch múi giờ SQL Server/Node quanh mốc thu hồi).
router.post('/me/change-password', requireAdminAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Thiếu mật khẩu hiện tại/mật khẩu mới' });
    if (newPassword.length < 8) return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 8 ký tự' });

    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.admin.sub)
      .query('SELECT PasswordHash, AuthSource FROM admin.AdminUsers WHERE Id = @id');
    const row = result.recordset[0];
    if (!row) return res.status(404).json({ error: 'Không tìm thấy tài khoản' });
    // Tài khoản AuthSource='hcrcWorkspace' (đồng bộ từ HCRC Workspace) có
    // PasswordHash=NULL — bcrypt.compare() ném lỗi "Illegal arguments" (KHÔNG
    // trả về false) khi so với NULL, vỡ thành lỗi 500 khó hiểu thay vì thông
    // báo rõ ràng (review phát hiện: mirror thiếu đúng guard đã có ở
    // rp-server/routes/me.js:POST /change-password cho CÙNG tình huống —
    // diff này vừa làm PasswordHash nullable được, phải chặn đúng chỗ).
    if (row.AuthSource !== 'local' || !row.PasswordHash) {
      return res.status(400).json({ error: 'Tài khoản xác thực qua HCRC Workspace — đổi mật khẩu ở đó, không đổi được ở đây' });
    }
    if (!(await bcrypt.compare(currentPassword, row.PasswordHash))) {
      return res.status(400).json({ error: 'Mật khẩu hiện tại không đúng' });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await pool.request().input('id', sql.Int, req.admin.sub).input('passwordHash', sql.NVarChar(200), passwordHash)
      .query('UPDATE admin.AdminUsers SET PasswordHash = @passwordHash WHERE Id = @id');
    await revokeSessions(req.admin.sub);
    res.clearCookie(COOKIE_NAME);
    await logAction(req, { module: 'Tài khoản', actionType: 'TU_DOI_MAT_KHAU', targetObject: String(req.admin.sub), description: 'Tự đổi mật khẩu' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
