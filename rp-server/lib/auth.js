// lib/auth.js — Xác thực JWT qua cookie httpOnly, đối chiếu app.Users (bcrypt).
// JWT CHỈ chứa { sub: userId, username } — KHÔNG nhúng quyền vào token, vì
// nhúng sẵn quyền chỉ có hiệu lực đổi sau khi đăng nhập lại (xem tài liệu
// kiến trúc, mục 07). requireAuth() chỉ xác thực danh tính; kiểm tra menu/
// báo cáo do requireMenuAccess()/lib/permissions.js đảm nhiệm riêng.
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { sql, getPool } = require('../db');
const { getUserContext } = require('./permissions');
const { verifyPassword: verifyHcrcWorkspacePassword, getFallbackMaxAgeDays } = require('./hcrcWorkspaceClient');
const { isSessionRevoked, setCurrentSession, wasRecentlyLoggedIn } = require('./sessionRevocation');

const COOKIE_NAME = 'hcrc_rp_token';
const TOKEN_TTL = '2h';
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

// "Trượt phiên" (sliding session): còn dưới 30 phút là hết hạn thì tự phát
// hành token MỚI (TTL lại đủ 2h) ngay trong requireAuth() — admin còn thao
// tác (còn gọi API) thì không bao giờ bị văng ra giữa chừng, nhưng NGỪNG
// thao tác quá 2h liên tục (không request nào lọt threshold này) thì token
// cũ tự hết hạn như bình thường, phải đăng nhập lại — cách này đổi
// "TTL tuyệt đối tính từ lúc đăng nhập" (rủi ro: đang làm việc bị văng giữa
// chừng) thành "TTL tính từ lần hoạt động GẦN NHẤT" mà KHÔNG cần thêm cơ chế
// refresh-token/endpoint riêng — mọi route đã đi qua requireAuth() đều tự
// động được hưởng.
const REFRESH_THRESHOLD_SECONDS = 30 * 60;

// iss/aud RIÊNG cho token rp-server — jwt.verify() dưới đây đòi khớp CẢ 2,
// nên dù RP_JWT_SECRET có VÔ TÌNH trùng giá trị với secret của etl/api-server
// (vd operator copy nhầm .env), token phát hành bởi dịch vụ kia vẫn bị từ
// chối vì sai issuer/audience — lớp phòng thủ CHIỀU SÂU, không thay thế
// việc mỗi service PHẢI có secret ngẫu nhiên riêng.
const ISSUER = 'hcrc-rp';

// Giá trị mẫu y hệt trong .env.example — chặn khởi động nếu operator quên
// đổi, thay vì chạy "được" với 1 secret ai cũng biết (đọc thẳng từ repo).
const PLACEHOLDER_SECRETS = new Set([
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai-cho-rp',
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai',
  'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai-khac'
]);

// Hash bcrypt "giả" — không ứng với mật khẩu thật nào, chỉ dùng để CHẠY
// bcrypt.compare() ngay cả khi username không tồn tại, giữ thời gian phản
// hồi gần như nhau giữa 2 trường hợp "sai username" và "đúng username sai
// mật khẩu" — nếu không, thời gian phản hồi khác nhau đủ để dò được username
// hợp lệ từ xa (bcrypt.compare cố ý chậm, chỉ chạy khi user tồn tại).
const DUMMY_HASH = '$2a$10$CwTycUXWue0Thq9StjUM0uJ8Q0DKvSPBFEqz6GqUEmMFY6BVtR1e';

// Độ dài tối thiểu 32 ký tự — mirror ràng buộc APP_ENCRYPTION_KEY (đúng 32
// byte, xem lib/crypto.js) — trước đây chỉ kiểm tra có đặt/không phải giá
// trị mẫu, một secret ngắn (vd "x") vẫn khởi động được, dễ bị dò/brute-force
// chữ ký JWT (rà soát an ninh, mục Low).
const MIN_SECRET_LENGTH = 32;

function getSecret() {
  const secret = process.env.RP_JWT_SECRET;
  if (!secret) throw new Error('Thiếu RP_JWT_SECRET trong .env');
  if (PLACEHOLDER_SECRETS.has(secret)) {
    throw new Error('RP_JWT_SECRET vẫn là giá trị mẫu trong .env.example — đổi thành chuỗi ngẫu nhiên thật trước khi chạy');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`RP_JWT_SECRET quá ngắn (${secret.length} ký tự) — cần tối thiểu ${MIN_SECRET_LENGTH} ký tự ngẫu nhiên`);
  }
  return secret;
}

// AuthSource='local' (mặc định, hành vi cũ) -> so PasswordHash tại đây.
// AuthSource='hcrcWorkspace' -> KHÔNG có PasswordHash local, gọi
// lib/hcrcWorkspaceClient.js MỖI LẦN đăng nhập — lỗi mạng/timeout/HTTP lỗi
// từ đó ném err.isServiceUnavailable=true. Vai trò Admin (IsSystemRole)
// LUÔN bị ép AuthSource='local' lúc gán vai trò (xem routes/users.js) —
// không phụ thuộc uptime HCRC Workspace để đăng nhập được admin.
//
// Mật khẩu DỰ PHÒNG (bản 8.47, theo yêu cầu người dùng) — khi dịch vụ KHÔNG
// GỌI ĐƯỢC (isServiceUnavailable, KHÁC "sai mật khẩu" — trường hợp đó HCRC
// Workspace vẫn trả 200 kèm success:false, không rơi vào nhánh catch này),
// thử so với CachedPasswordHash đã băm sẵn từ LẦN XÁC THỰC ONLINE THÀNH
// CÔNG GẦN NHẤT — chỉ dùng được trong hạn FallbackMaxAgeDays kể từ
// CachedPasswordHashAt (xem lib/hcrcWorkspaceClient.js:getFallbackMaxAgeDays()
// — null/chưa cấu hình gì = không cho dùng dự phòng). Không có/hết hạn cache
// -> NÉM TIẾP lỗi isServiceUnavailable như hành vi gốc (server.js trả 503
// riêng, không lẫn với "sai mật khẩu" — tránh gây hiểu lầm đổi mật khẩu vô
// ích khi lỗi thật ở dịch vụ ngoài).
async function verifyCredentials(username, password) {
  if (!username || !password) return null;
  const pool = await getPool('RP');
  const result = await pool.request()
    .input('username', sql.NVarChar(50), username)
    .query(`
      SELECT Id, Username, PasswordHash, AuthSource, IsActive, TwoFactorEnabled,
             CachedPasswordHash, CachedPasswordHashAt
      FROM app.Users WHERE Username = @username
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
        // nhập (fire-and-forget), lỗi ghi cache ở đây (hiếm, CSDL RP đang
        // trục trặc) không được làm hỏng 1 lượt đăng nhập vốn đã đúng.
        bcrypt.hash(password, 10)
          .then(hash => pool.request().input('id', sql.Int, user.Id).input('hash', sql.NVarChar(200), hash)
            .query('UPDATE app.Users SET CachedPasswordHash = @hash, CachedPasswordHashAt = SYSUTCDATETIME() WHERE Id = @id'))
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

  await pool.request()
    .input('id', sql.Int, user.Id)
    .query('UPDATE app.Users SET LastLoginAt = SYSUTCDATETIME() WHERE Id = @id');

  return { id: user.Id, username: user.Username, twoFactorEnabled: !!user.TwoFactorEnabled, viaFallback };
}

// Tra xem 1 username có vai trò IsSystemRole=1 hay không, TRƯỚC khi kiểm
// tra/ghi nhận giới hạn đăng nhập sai liên tiếp (xem lib/loginRateLimit.js)
// — để chọn đúng "profile" ngưỡng (tài khoản hệ thống được nới lỏng hơn
// user thường). CHỈ đọc vai trò, KHÔNG so mật khẩu — không phải bước xác
// thực, chỉ để phân loại ngưỡng. Trả về false nếu username không tồn tại
// (rơi vào profile ngưỡng CHẶT mặc định, đúng ý).
async function isSystemRoleForRateLimit(username) {
  if (!username) return false;
  const pool = await getPool('RP');
  const result = await pool.request().input('username', sql.NVarChar(50), username).query(`
    SELECT TOP 1 r.IsSystemRole
    FROM app.Users u
    JOIN app.UserRoles ur ON ur.UserId = u.Id
    JOIN app.Roles r ON r.Id = ur.RoleId
    WHERE u.Username = @username AND r.IsSystemRole = 1
  `);
  return result.recordset.length > 0;
}

// Token phiên ĐẦY ĐỦ (đặt vào cookie, xem requireAuth) — KHÔNG bao giờ mang
// claim "twofa": chỉ token loại này mới qua được requireAuth, xem 3 hàm
// issue*2FA*Token bên dưới cho các bước TRUNG GIAN trước khi tới đây.
//
// "sid" (bản 10.6, theo yêu cầu người dùng — "chỉ 1 phiên đăng nhập, phiên
// muộn hơn giữ lại, phiên cũ tự động bị vô hiệu") — mã ngẫu nhiên MỚI mỗi
// lần gọi, ghi đè app.Users.CurrentSessionId NGAY LẬP TỨC (await, TRƯỚC khi
// ký token) — mọi token CŨ của cùng tài khoản (mang "sid" khác) sẽ bị
// requireAuth() từ chối ở lượt gọi API kế tiếp của chúng, xem
// lib/sessionRevocation.js. Đổi hẳn từ hàm ĐỒNG BỘ sang BẤT ĐỒNG BỘ — MỌI
// nơi gọi issueToken() phải thêm `await` (xem server.js, routes/twoFactor.js,
// routes/webauthn.js).
// SessionConflictError (bản 10.68) — issueToken() ném lỗi này THAY VÌ cấp
// phiên khi checkConflict=true VÀ tài khoản vừa phát hành phiên đầy đủ
// trong 8 giờ gần đây (xem lib/sessionRevocation.js:wasRecentlyLoggedIn())
// — route gọi tự bắt lỗi này, trả 409 kèm overrideToken (xem
// issueSessionOverrideToken() bên dưới) thay vì đăng nhập luôn, để
// frontend hỏi xác nhận TRƯỚC khi ghi đè phiên cũ (giống HCRC Workspace).
class SessionConflictError extends Error {
  constructor(user) {
    super('Tài khoản này có thể đang đăng nhập ở nơi khác');
    this.user = user;
  }
}

// checkConflict (bản 10.68, mặc định false — KHÔNG đổi hành vi
// maybeSlideSession() bên dưới, hàm đó gọi issueToken() để "trượt phiên"
// CHO CHÍNH phiên đang hoạt động, không phải 1 lượt đăng nhập mới, không
// bao giờ cần hỏi xác nhận) — CHỈ 1 trong 5 điểm gọi/app (routes
// đăng nhập mật khẩu/2FA xác thực/vân tay) truyền true. force=true bỏ qua
// hẳn bước kiểm tra — dùng SAU KHI người dùng đã xác nhận "đồng ý ghi đè"
// qua route /auth/confirm-session (xem server.js).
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

// issueSessionOverrideToken (bản 10.68) — cấp SAU KHI đã xác thực ĐÚNG mật
// khẩu/2FA/vân tay (SessionConflictError chỉ ném RA ở bước issueToken(),
// LUÔN sau khi mọi yếu tố xác thực đã đúng) — token NGẮN HẠN (5 phút,
// KHÔNG đặt vào cookie, trả trong JSON y hệt issuePending2FAToken() ở
// dưới) để route /auth/confirm-session (server.js) cấp phiên thật mà
// KHÔNG bắt người dùng nhập lại mật khẩu/mã 2FA/quét vân tay lần nữa.
function issueSessionOverrideToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, sessionOverride: true }, getSecret(), {
    expiresIn: SESSION_OVERRIDE_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

// Dùng ở route /auth/confirm-session (server.js) — mirror đúng khuôn
// requireTwoFactorToken() bên dưới.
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

// Sau khi ĐÚNG mật khẩu, tài khoản có vai trò IsSystemRole=1 ("Admin") ĐÃ bật
// 2FA — token này KHÔNG đặt vào cookie (trả trong JSON, xem server.js), client
// tự giữ tạm và gửi lại ở body khi gọi POST /api/2fa/verify. Không dùng được
// cho bất kỳ route /api/* nào khác — xem requireAuth chặn claim "twofa".
function issuePending2FAToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'pending' }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

// Sau khi ĐÚNG mật khẩu nhưng tài khoản Admin CHƯA bật 2FA (bắt buộc) — chỉ
// đủ để gọi POST /api/2fa/setup + /api/2fa/confirm, không vào được route
// nào khác cho tới khi hoàn tất đăng ký.
function issueSetupRequiredToken(user) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'setupRequired' }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

// Mang SECRET (đã mã hoá) trong lúc admin quét QR nhưng CHƯA xác nhận mã đầu
// tiên — tránh phải ghi secret CHƯA XÁC NHẬN vào CSDL (bỏ dở giữa chừng sẽ để
// lại rác); POST /api/2fa/confirm đọc lại secret từ CHÍNH token này.
function issueEnrollToken(user, secretEncrypted) {
  return jwt.sign({ sub: user.id, username: user.username, twofa: 'enroll', secretEncrypted }, getSecret(), {
    expiresIn: TWOFA_TOKEN_TTL, algorithm: 'HS256', issuer: ISSUER, audience: ISSUER
  });
}

function verifyToken(token) {
  return jwt.verify(token, getSecret(), { algorithms: ['HS256'], issuer: ISSUER, audience: ISSUER });
}

// Gọi SAU khi payload đã qua verify chữ ký + isSessionRevoked (không trượt
// phiên cho token sắp bị coi là thu hồi) — payload.role không tồn tại ở
// service này (rp-server không nhúng role vào token, xem đầu file), issueToken
// chỉ đọc id/username nên bỏ qua an toàn.
//
// LƯU Ý (bản 10.6) — issueToken() giờ TỰ GHI ĐÈ CurrentSessionId mỗi lần
// gọi (kể cả gọi ở ĐÂY, lúc trượt phiên) — "sid" của phiên đang trượt vẫn
// LÀ sid mới ghi, nên chính phiên này KHÔNG tự thu hồi chính nó; nhưng nếu
// có phiên KHÁC cùng tài khoản cũng đang trượt gần cùng lúc, phiên trượt
// SAU sẽ thắng (đúng ý "chỉ 1 phiên") — chấp nhận được, hiếm khi xảy ra
// (chỉ 2 tab cùng 1 phiên đã hết hạn gần giống nhau cùng request đồng thời).
async function maybeSlideSession(payload, res) {
  if (typeof payload.exp !== 'number') return;
  const secondsLeft = payload.exp - Math.floor(Date.now() / 1000);
  if (secondsLeft > REFRESH_THRESHOLD_SECONDS) return;
  const fresh = await issueToken({ id: payload.sub, username: payload.username });
  setSessionCookie(res, fresh);
}

async function requireAuth(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Chưa đăng nhập' });
  let payload;
  try {
    payload = verifyToken(token);
  } catch {
    return res.status(401).json({ error: 'Phiên đăng nhập hết hạn hoặc không hợp lệ' });
  }
  // Phòng thủ chiều sâu: cookie phiên ĐẦY ĐỦ không bao giờ được gán 1
  // token có claim "twofa" (server.js chỉ res.cookie() sau khi qua đủ 2
  // yếu tố) — dòng này chỉ chặn trường hợp lỗi logic lỡ gán nhầm.
  if (payload.twofa) return res.status(401).json({ error: 'Phiên chưa hoàn tất xác thực hai yếu tố' });
  try {
    // Thu hồi phiên khi đổi mật khẩu/gỡ 2FA/đổi vai trò/khoá tài khoản, HOẶC
    // khi tài khoản đã đăng nhập ở nơi khác (bản 10.6, "chỉ 1 phiên đăng
    // nhập" — payload.sid khác CurrentSessionId hiện tại) — JWT verify chữ
    // ký xong không tự biết những thay đổi này, xem lib/sessionRevocation.js.
    if (await isSessionRevoked(payload.sub, payload.iat, payload.sid)) {
      return res.status(401).json({ error: 'Phiên đăng nhập đã bị thu hồi (đổi mật khẩu/2FA/vai trò, tài khoản bị khoá, hoặc đã đăng nhập ở nơi khác) — đăng nhập lại' });
    }
  } catch (err) { return next(err); }
  await maybeSlideSession(payload, res);
  req.user = payload;
  next();
}

// Đặt cookie phiên ĐẦY ĐỦ — dùng chung ở server.js (đăng nhập không cần
// 2FA) VÀ routes/twoFactor.js (sau khi qua đủ 2 yếu tố), tránh lặp lại cấu
// hình cookie ở 2 nơi dễ lệch nhau.
//
// COOKIE_FORCE_INSECURE — ĐÚNG 1 TRƯỜNG HỢP dùng: triển khai "PM2-only"
// (deploy/Hướng dẫn triển khai PM2.md) — KHÔNG có Nginx/TLS ở BẤT KỲ đâu
// (tài liệu đó nói rõ chỉ chạy http://), nhưng deploy/ecosystem.config.js
// vẫn đặt NODE_ENV=production cho mọi app (đúng cho các mục đích khác — vd
// React/Express tối ưu production) — nếu không có cờ này, "secure" LUÔN bật
// (OR ưu tiên NODE_ENV, xem dưới) khiến trình duyệt TỪ CHỐI lưu cookie phiên
// khi trang chỉ phục vụ qua http:// (Set-Cookie có Secure không được chấp
// nhận trên kết nối không mã hoá) — đăng nhập sẽ không giữ được phiên,
// không phải lỗ hổng rò rỉ (rà soát an ninh, mục Medium). CHỈ đặt biến này
// khi CHẮC CHẮN không có Nginx/TLS nào phía trước (mạng nội bộ/VPN đã kiểm
// soát truy cập) — nếu có Nginx/TLS thật, để mặc định (không đặt biến này).
const FORCE_INSECURE = process.env.COOKIE_FORCE_INSECURE === 'true';
function setSessionCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: !FORCE_INSECURE && (process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true'),
    maxAge: TOKEN_TTL_MS
  });
}

// Dùng cho routes/twoFactor.js: đọc token TRUNG GIAN từ BODY (không phải
// cookie — chưa đủ tin cậy để đặt vào cookie phiên), chỉ chấp nhận ĐÚNG loại
// "twofa" mong muốn (pending | setupRequired | enroll).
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

// Dùng SAU requireAuth trên route cần đúng 1 mã menu (vd requireMenuAccess
// ('system-permissions')). Vai trò Admin (IsSystemRole) luôn qua được mọi
// kiểm tra — xem lib/permissions.js.
function requireMenuAccess(menuCode) {
  return async (req, res, next) => {
    try {
      const context = await getUserContext(req.user.sub);
      if (!context) return res.status(401).json({ error: 'Tài khoản không còn hoạt động' });
      if (!context.menuCodes.has(menuCode)) {
        return res.status(403).json({ error: 'Bạn không có quyền truy cập mục này' });
      }
      req.userContext = context;
      next();
    } catch (err) { next(err); }
  };
}

// Dùng SAU requireAuth trên thao tác NHẠY CẢM — chặt hơn requireMenuAccess:
// menu 'system-permissions' có thể được cấp cho vai trò KHÔNG phải Admin
// (delegation hợp lệ, vd để 1 người quản lý gán quyền BÁO CÁO cho nhóm mình
// mà không cần là Admin hệ thống). Nhưng cấp quyền MENU/VAI TRÒ tuỳ ý (kể cả
// menu 'system-*' khác) lại chính là con đường leo thang: 1 tài khoản chỉ có
// menu 'system-permissions' (không IsSystemRole, KHÔNG bị bắt buộc 2FA — xem
// server.js) có thể tự tạo vai trò, tự gán menu nhạy cảm cho vai trò đó, rồi
// tự gán vai trò đó cho chính mình — coi như chiếm toàn quyền hệ thống mà
// không bao giờ qua 2FA. requireSystemRoleActor CHỈ cho phép vai trò
// IsSystemRole=1 thật sự thực hiện — dùng cho PUT :id/menu-access,
// PUT :id/report-access (routes/roles.js) và PUT :id/roles (routes/users.js).
function requireSystemRoleActor(req, res, next) {
  getUserContext(req.user.sub)
    .then(context => {
      if (!context?.isSystemRole) return res.status(403).json({ error: 'Chỉ vai trò Admin (hệ thống) mới thực hiện được thao tác này' });
      next();
    })
    .catch(next);
}

// Dùng cho CÁC thao tác HẸP (bản 12.29 + mở rộng bản 12.31, theo yêu cầu
// người dùng) — kích hoạt/khoá tài khoản (PUT /:id/active, CHỈ cột
// IsActive), gán vai trò THƯỜNG (PUT /:id/roles, bulk-assign-roles/apply),
// và gán quyền XEM BÁO CÁO riêng (PUT /:id/report-access,
// access-matrix/import-apply) — KHÁC requireSystemRoleActor (chỉ cho
// isSystemRole): ở đây cho qua CẢ isSystemRole LẪN canManageUserAccounts
// (vai trò được cấp cờ app.Roles.CanManageUserAccounts, xem
// lib/permissions.js). Bản thân middleware này CHỈ kiểm tra ACTOR có
// quyền GỌI route không — KHÔNG giới hạn NỘI DUNG actor được phép gán
// (vai trò nào, báo cáo nào) — mỗi route gọi nó TỰ kiểm tra THÊM đúng
// giới hạn của riêng mình (routes/users.js): PUT /:id/roles chặn gán vai
// trò IsSystemRole=1; PUT /:id/report-access/access-matrix/import-apply
// chặn cấp báo cáo actor CHÍNH MÌNH chưa có quyền xem — ngăn leo thang
// quyền theo cả 2 hướng (vai trò LẪN dữ liệu báo cáo).
function requireAccountManagerActor(req, res, next) {
  getUserContext(req.user.sub)
    .then(context => {
      if (!context?.isSystemRole && !context?.canManageUserAccounts) {
        return res.status(403).json({ error: 'Bạn không có quyền thực hiện thao tác này' });
      }
      next();
    })
    .catch(next);
}

module.exports = {
  COOKIE_NAME,
  TOKEN_TTL,
  verifyCredentials,
  isSystemRoleForRateLimit,
  issueToken,
  SessionConflictError,
  issueSessionOverrideToken,
  requireSessionOverrideToken,
  verifyToken,
  requireSystemRoleActor,
  requireAccountManagerActor,
  requireAuth,
  requireMenuAccess,
  issuePending2FAToken,
  issueSetupRequiredToken,
  issueEnrollToken,
  requireTwoFactorToken,
  setSessionCookie,
  // Xuất thêm CHỈ để server.js gọi 1 LẦN lúc khởi động (kiểm tra secret
  // không còn là giá trị mẫu) — "LỖI NGAY lúc khởi động" thay vì chỉ lộ ra
  // ở lượt đăng nhập/xác thực JWT đầu tiên, xem chú thích trong server.js.
  getSecret
};
