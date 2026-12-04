// lib/adminAuth.js — Xác thực JWT qua cookie cho etl-admin/ (đối chiếu
// admin.AdminUsers, bcrypt) — TÁCH HOÀN TOÀN khỏi rp-server và
// api-server: khoá bí mật riêng, cookie riêng, CSDL riêng (HCRC_ETL).
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { sql, getPool } = require('../db');
const { isSessionRevoked, setCurrentSession, wasRecentlyLoggedIn } = require('./sessionRevocation');
const { verifyPassword: verifyHcrcWorkspacePassword, getFallbackMaxAgeDays } = require('./hcrcWorkspaceClient');

const COOKIE_NAME = 'hcrc_etl_admin_token';
const TOKEN_TTL = '2h';
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

// "Trượt phiên" (sliding session) — xem chú thích cùng tên trong
// rp-server/lib/auth.js: còn dưới 30 phút là hết hạn thì tự phát hành token
// MỚI (TTL lại đủ 2h) ngay trong requireAdminAuth(), admin còn thao tác thì
// không bị văng ra giữa chừng; ngừng thao tác quá 2h thì phải đăng nhập lại.
const REFRESH_THRESHOLD_SECONDS = 30 * 60;

// iss/aud RIÊNG cho token etl-admin — jwt.verify() dưới đây đòi khớp CẢ 2,
// nên dù ETL_ADMIN_JWT_SECRET có VÔ TÌNH trùng giá trị với secret của
// api-server/rp-server (vd operator copy nhầm .env), token phát hành bởi
// dịch vụ kia vẫn bị từ chối vì sai issuer/audience — lớp phòng thủ CHIỀU
// SÂU, không thay thế việc mỗi service PHẢI có secret ngẫu nhiên riêng.
const ISSUER = 'hcrc-etl-admin';

// Giá trị mẫu y hệt trong .env.example — chặn khởi động nếu operator quên
// đổi, thay vì chạy "được" với 1 secret ai cũng biết (đọc thẳng từ repo).
const PLACEHOLDER_SECRETS = new Set([
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai-cho-etl',
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai',
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai-khac'
]);

// Hash bcrypt "giả" — chạy bcrypt.compare() ngay cả khi username không tồn
// tại, giữ thời gian phản hồi ổn định giữa "sai username" và "đúng username
// sai mật khẩu", chống dò username hợp lệ qua chênh lệch thời gian phản hồi.
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8Q0DKvSPBFEqz6GqUEmMFY6BVtR1e';

// Độ dài tối thiểu 32 ký tự — mirror ràng buộc APP_ENCRYPTION_KEY (đúng 32
// byte, xem lib/crypto.js) — trước đây chỉ kiểm tra có đặt/không phải giá
// trị mẫu, một secret ngắn (vd "x") vẫn khởi động được, dễ bị dò/brute-force
// chữ ký JWT (rà soát an ninh, mục Low).
const MIN_SECRET_LENGTH = 32;

function getSecret() {
  const secret = process.env.ETL_ADMIN_JWT_SECRET;
  if (!secret) throw new Error('Thiếu ETL_ADMIN_JWT_SECRET trong .env');
  if (PLACEHOLDER_SECRETS.has(secret)) {
    throw new Error('ETL_ADMIN_JWT_SECRET vẫn là giá trị mẫu trong .env.example — đổi thành chuỗi ngẫu nhiên thật trước khi chạy');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`ETL_ADMIN_JWT_SECRET quá ngắn (${secret.length} ký tự) — cần tối thiểu ${MIN_SECRET_LENGTH} ký tự ngẫu nhiên`);
  }
  return secret;
}

// AuthSource='local' (mặc định, hành vi cũ) -> so PasswordHash tại đây.
// AuthSource='hcrcWorkspace' -> KHÔNG có PasswordHash local, gọi
// lib/hcrcWorkspaceClient.js MỖI LẦN đăng nhập — lỗi mạng/timeout/HTTP lỗi
// từ đó ném err.isServiceUnavailable=true. Vai trò hệ thống (IsSystemRole)
// LUÔN bị ép AuthSource='local' lúc gán vai trò (xem routes/admin/users.js)
// — không phụ thuộc uptime HCRC Workspace để đăng nhập được tài khoản hệ
// thống. Mirror NGUYÊN rp-server/lib/auth.js:verifyCredentials() — xem chú
// thích đầy đủ ở đó cho cơ chế mật khẩu DỰ PHÒNG (CachedPasswordHash/
// CachedPasswordHashAt, chỉ dùng được trong hạn FallbackMaxAgeDays kể từ
// lần xác thực ONLINE thành công gần nhất, xem
// lib/hcrcWorkspaceClient.js:getFallbackMaxAgeDays()).
async function verifyCredentials(username, password) {
  if (!username || !password) return null;
  const pool = await getPool('ADMIN');
  const result = await pool.request()
    .input('username', sql.NVarChar(50), username)
    .query(`
      SELECT Id, Username, PasswordHash, AuthSource, IsActive, TwoFactorEnabled,
             CachedPasswordHash, CachedPasswordHashAt
      FROM admin.AdminUsers WHERE Username = @username
    `);
  const user = result.recordset[0];
  if (!user || !user.IsActive) {
    await bcrypt.compare(password, DUMMY_HASH);
    return null;
  }

  let ok;
  let viaFallback = false;
  if (user.AuthSource === 'hcrcWorkspace') {
    try {
      ok = await verifyHcrcWorkspacePassword(user.Username, password);
      if (ok) {
        // Cache lại NGAY mật khẩu vừa xác thực đúng qua mạng, dùng dần cho
        // lần dịch vụ sập sau này — không chờ ghi xong mới trả kết quả đăng
        // nhập (fire-and-forget), lỗi ghi cache ở đây (hiếm, CSDL ADMIN
        // đang trục trặc) không được làm hỏng 1 lượt đăng nhập vốn đã đúng.
        bcrypt.hash(password, 10)
          .then(hash => pool.request().input('id', sql.Int, user.Id).input('hash', sql.NVarChar(200), hash)
            .query('UPDATE admin.AdminUsers SET CachedPasswordHash = @hash, CachedPasswordHashAt = SYSUTCDATETIME() WHERE Id = @id'))
          .catch(() => {});
      }
    } catch (err) {
      if (!err.isServiceUnavailable) throw err;
      const maxAgeDays = await getFallbackMaxAgeDays();
      const cacheAgeDays = user.CachedPasswordHashAt ? (Date.now() - new Date(user.CachedPasswordHashAt).getTime()) / 86400000 : Infinity;
      if (user.CachedPasswordHash && maxAgeDays != null && cacheAgeDays <= maxAgeDays) {
        ok = await bcrypt.compare(password, user.CachedPasswordHash);
        viaFallback = ok;
      } else {
        throw err;
      }
    }
  } else {
    ok = await bcrypt.compare(password, user.PasswordHash || DUMMY_HASH);
  }
  if (!ok) return null;

  await pool.request().input('id', sql.Int, user.Id)
    .query('UPDATE admin.AdminUsers SET LastLoginAt = SYSUTCDATETIME() WHERE Id = @id');

  return { id: user.Id, username: user.Username, twoFactorEnabled: !!user.TwoFactorEnabled, viaFallback };
}

// Token phiên ĐẦY ĐỦ (đặt vào cookie, xem requireAdminAuth) — KHÔNG bao giờ
// mang claim "twofa": chỉ token loại này mới qua được requireAdminAuth, xem
// 3 hàm issue*2FA*Token bên dưới cho các bước TRUNG GIAN trước khi tới đây.
// KHÔNG nhúng vai trò/quyền vào đây (khác bản trước đây nhúng thẳng "role")
// — quyền tra TƯƠI mỗi request qua lib/adminPermissions.js (cache 60s), nên
// đổi nhóm quyền/vai trò của 1 tài khoản có hiệu lực gần như ngay, không cần
// đợi token cũ hết hạn hay gọi revokeSessions() riêng cho trường hợp này
// (xem chú thích isSessionRevoked bên dưới).
// "sid" (bản 10.6, theo yêu cầu người dùng — "chỉ 1 phiên đăng nhập, phiên
// muộn hơn giữ lại, phiên cũ tự động bị vô hiệu") — mã ngẫu nhiên MỚI mỗi
// lần gọi, ghi đè admin.AdminUsers.CurrentSessionId NGAY LẬP TỨC (await,
// TRƯỚC khi ký token) — mọi token CŨ của cùng tài khoản (mang "sid" khác)
// sẽ bị requireAdminAuth() từ chối ở lượt gọi API kế tiếp của chúng, xem
// lib/sessionRevocation.js. Đổi hẳn từ hàm ĐỒNG BỘ sang BẤT ĐỒNG BỘ — MỌI
// nơi gọi issueToken() phải thêm `await` (xem routes/admin/auth.js,
// routes/admin/twoFactor.js, routes/admin/webauthn.js).
// SessionConflictError/checkConflict/issueSessionOverrideToken/
// requireSessionOverrideToken (bản 10.68) — mirror rp-server/lib/auth.js,
// xem chú thích đầy đủ ở đó.
class SessionConflictError extends Error {
  constructor(user) {
    super('Tài khoản này có thể đang đăng nhập ở nơi khác');
    this.user = user;
  }
}

async function issueToken(user, { force = false, checkConflict = false } = {}) {
  if (checkConflict && !force && await wasRecentlyLoggedIn(user.id)) {
    throw new SessionConflictError(user);
  }
  const sid = crypto.randomUUID();
  await setCurrentSession(user.id, sid);
  return jwt.sign({ sub: user.id, username: user.username, sid }, getSecret(), {
    expiresIn: TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

const TWOFA_TOKEN_TTL = '10m';
const SESSION_OVERRIDE_TOKEN_TTL = '5m';

function issueSessionOverrideToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, sessionOverride: true }, getSecret(), {
    expiresIn: SESSION_OVERRIDE_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

function requireSessionOverrideToken(req, res, next) {
  const token = req.body?.overrideToken;
  if (!token) return res.status(401).json({ error: 'Thiếu overrideToken' });
  try {
    const payload = verifyToken(token);
    if (payload.sessionOverride !== true) return res.status(401).json({ error: 'Token không đúng loại hoặc đã hết hạn' });
    req.sessionOverridePayload = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Token hết hạn hoặc không hợp lệ — tải lại trang và đăng nhập lại' });
  }
}

// Sau khi ĐÚNG mật khẩu, tài khoản Role='admin' ĐÃ bật 2FA — token này KHÔNG
// đặt vào cookie (trả trong JSON, xem routes/admin/auth.js), client tự giữ
// tạm và gửi lại ở body khi gọi POST /admin/2fa/verify. Không dùng được cho
// bất kỳ route /admin/* nào khác — xem requireAdminAuth chặn claim "twofa".
function issuePending2FAToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'pending' }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

// Sau khi ĐÚNG mật khẩu nhưng tài khoản Role='admin' CHƯA bật 2FA (bắt buộc)
// — chỉ đủ để gọi POST /admin/2fa/setup + /admin/2fa/confirm, không vào
// được route nào khác cho tới khi hoàn tất đăng ký.
function issueSetupRequiredToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'setupRequired' }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

// Mang SECRET (đã mã hoá) trong lúc admin quét QR nhưng CHƯA xác nhận mã đầu
// tiên — tránh phải ghi secret CHƯA XÁC NHẬN vào CSDL (bỏ dở giữa chừng sẽ để
// lại rác); POST /admin/2fa/confirm đọc lại secret từ CHÍNH token này.
function issueEnrollToken(user, secretEncrypted) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'enroll', secretEncrypted }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

function verifyToken(token) {
  return jwt.verify(token, getSecret(), { algorithms: ['HS256'], issuer: ISSUER, audience: ISSUER });
}

// Gọi SAU khi payload đã qua verify chữ ký + isSessionRevoked — token không
// còn mang role/quyền gì để giữ nguyên, chỉ cần phát hành lại đúng
// sub/username với TTL mới.
async function maybeSlideSession(payload, res) {
  if (typeof payload.exp !== 'number') return;
  const secondsLeft = payload.exp - Math.floor(Date.now() / 1000);
  if (secondsLeft > REFRESH_THRESHOLD_SECONDS) return;
  const fresh = await issueToken({ id: payload.sub, username: payload.username });
  setSessionCookie(res, fresh);
}

async function requireAdminAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Chưa đăng nhập' });
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Phiên đăng nhập hết hạn hoặc không hợp lệ' });
  }
  // Phòng thủ chiều sâu: cookie phiên ĐẦY ĐỦ không bao giờ được gán 1
  // token có claim "twofa" (routes/admin/auth.js chỉ res.cookie() sau khi
  // qua đủ 2 yếu tố) — dòng này chỉ chặn trường hợp lỗi logic lỡ gán nhầm.
  if (payload.twofa) return res.status(401).json({ error: 'Phiên chưa hoàn tất xác thực hai yếu tố' });
  try {
    // Thu hồi phiên khi đổi mật khẩu/gỡ 2FA/khoá tài khoản — ĐỔI VAI TRÒ/
    // NHÓM QUYỀN không còn cần cơ chế này nữa (JWT không nhúng quyền, tự tra
    // tươi mỗi request qua lib/adminPermissions.js, cache tối đa 60s) — vẫn
    // giữ nguyên cho các lý do khác, xem lib/sessionRevocation.js.
    if (await isSessionRevoked(payload.sub, payload.iat, payload.sid)) {
      return res.status(401).json({ error: 'Phiên đăng nhập đã bị thu hồi (đổi mật khẩu/2FA/vai trò, tài khoản bị khoá, hoặc đã đăng nhập ở nơi khác) — đăng nhập lại' });
    }
  } catch (err) { return next(err); }
  await maybeSlideSession(payload, res);
  req.admin = payload;
  next();
}

// Đặt cookie phiên ĐẦY ĐỦ — dùng chung ở routes/admin/auth.js (đăng nhập
// không cần 2FA) VÀ routes/admin/twoFactor.js (sau khi qua đủ 2 yếu tố),
// tránh lặp lại cấu hình cookie ở 2 nơi dễ lệch nhau.
// ADMIN_COOKIE_FORCE_INSECURE — ĐÚNG 1 TRƯỜNG HỢP dùng: triển khai
// "PM2-only" (deploy/Hướng dẫn triển khai PM2.md) — KHÔNG có Nginx/TLS ở
// BẤT KỲ đâu (tài liệu đó nói rõ chỉ chạy http://), nhưng
// deploy/ecosystem.config.js vẫn đặt NODE_ENV=production cho mọi app (đúng
// cho các mục đích khác) — nếu không có cờ này, "secure" LUÔN bật (OR ưu
// tiên NODE_ENV, xem dưới) khiến trình duyệt TỪ CHỐI lưu cookie phiên khi
// trang chỉ phục vụ qua http:// (Set-Cookie có Secure không được chấp nhận
// trên kết nối không mã hoá) — đăng nhập không giữ được phiên, không phải
// lỗ hổng rò rỉ (rà soát an ninh, mục Medium). CHỈ đặt biến này khi CHẮC
// CHẮN không có Nginx/TLS nào phía trước (mạng nội bộ/VPN đã kiểm soát truy
// cập) — nếu có Nginx/TLS thật, để mặc định (không đặt biến này).
const FORCE_INSECURE = process.env.ADMIN_COOKIE_FORCE_INSECURE === 'true';
function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: !FORCE_INSECURE && (process.env.NODE_ENV === 'production' || process.env.ADMIN_COOKIE_SECURE === 'true'),
    maxAge: TOKEN_TTL_MS
  });
}

// Dùng cho routes/admin/twoFactor.js: đọc token TRUNG GIAN từ BODY (không
// phải cookie — chưa đủ tin cậy để đặt vào cookie phiên), chỉ chấp nhận ĐÚNG
// loại "twofa" mong muốn (pending | setupRequired | enroll).
function requireTwoFactorToken(expectedPurpose) {
  return (req, res, next) => {
    const token = req.body?.token;
    if (!token) return res.status(401).json({ error: 'Thiếu token' });
    try {
      const payload = verifyToken(token);
      if (payload.twofa !== expectedPurpose) return res.status(401).json({ error: 'Token không đúng loại hoặc đã hết hạn' });
      req.twoFactorPayload = payload;
      next();
    } catch {
      res.status(401).json({ error: 'Token hết hạn hoặc không hợp lệ' });
    }
  };
}

// requireAdminRole/requireTargetImporterRole/blockTargetImporter/
// getRoleForRateLimit (kiểm tra role='admin'/'viewer'/'target_importer' cố
// định) ĐÃ CHUYỂN sang lib/adminPermissions.js — requireMenuAccess(menuCode)/
// requireMenuEdit(menuCode)/isSystemRoleForRateLimit(), tra theo nhóm quyền
// admin tự tạo (admin.Roles/RoleMenuAccess) thay vì 3 giá trị cứng.

// getSecret xuất thêm CHỈ để server.js gọi 1 LẦN lúc khởi động — xem
// chú thích tương tự trong rp-server/lib/auth.js.
module.exports = {
  COOKIE_NAME, verifyCredentials, issueToken, verifyToken,
  requireAdminAuth, getSecret,
  issuePending2FAToken, issueSetupRequiredToken, issueEnrollToken, requireTwoFactorToken, setSessionCookie,
  SessionConflictError, issueSessionOverrideToken, requireSessionOverrideToken
};
