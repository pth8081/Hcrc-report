// routes/admin/hcrcWorkspaceSettings.js — Trang "Xác thực HCRC Workspace":
// cấu hình DUY NHẤT (Id=1, xem etl-db/schema.sql admin.HcrcWorkspaceSettings)
// cho lib/hcrcWorkspaceClient.js — BaseUrl + khoá API (mã hoá) dùng cho MỌI
// lần đăng nhập của tài khoản AuthSource='hcrcWorkspace' VÀ mỗi lần "Đồng bộ
// tài khoản" (routes/admin/users.js POST /sync) — mirror NGUYÊN
// rp-server/routes/hcrcWorkspaceSettings.js, chỉ đổi middleware/bảng/pool
// sang của etl. GET / KHÔNG trả khoá nguyên văn — chỉ báo hasApiKey. Khoá
// THẬT chỉ lộ ra qua GET /api-key riêng, cùng mức bảo vệ requireSystemRoleActor
// + có ghi Audit Log mỗi lần xem.
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess, requireSystemRoleActor } = require('../../lib/adminPermissions');
const { encrypt, decrypt } = require('../../lib/crypto');
const { logAction } = require('../../lib/auditLog');
const { fetchDirectory } = require('../../lib/hcrcWorkspaceClient');

const router = express.Router();
router.use(requireAdminAuth, requireMenuAccess('system-hcrc-workspace'));

// Sửa cấu hình/chạy thử = quyết định hệ thống nào xác thực được đăng nhập
// của người khác — THAO TÁC NHẠY CẢM, chỉ tài khoản vai trò hệ thống thật
// (không phải chỉ có menu qua RoleMenuAccess), cùng mức với routes/admin/
// users.js auth-source/sync. requireSystemRoleActor dùng chung, xem
// lib/adminPermissions.js.

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT BaseUrl, ApiKeyEncrypted, VerifyPath, DirectoryPath, IsEnabled, LastSyncAt, LastSyncStatus, LastSyncError, FallbackMaxAgeDays
      FROM admin.HcrcWorkspaceSettings WHERE Id = 1
    `);
    if (!result.recordset.length) return res.json(null);
    const row = result.recordset[0];
    res.json({
      baseUrl: row.BaseUrl,
      hasApiKey: !!row.ApiKeyEncrypted,
      verifyPath: row.VerifyPath,
      directoryPath: row.DirectoryPath,
      isEnabled: !!row.IsEnabled,
      lastSyncAt: row.LastSyncAt,
      lastSyncStatus: row.LastSyncStatus,
      lastSyncError: row.LastSyncError,
      fallbackMaxAgeDays: row.FallbackMaxAgeDays
    });
  } catch (err) { next(err); }
});

// Xem lại khoá THẬT (đã mã hoá 2 chiều, giải mã được) — cùng mức nhạy cảm
// như sửa cấu hình, dùng chung requireSystemRoleActor, và ghi Audit Log vì
// đây là hành động XEM bí mật, không phải chỉ sửa.
router.get('/api-key', requireSystemRoleActor, async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query('SELECT ApiKeyEncrypted FROM admin.HcrcWorkspaceSettings WHERE Id = 1');
    const encrypted = result.recordset[0]?.ApiKeyEncrypted;
    if (!encrypted) return res.status(404).json({ error: 'Chưa cấu hình khoá API' });
    await logAction(req, { module: 'Xác thực HCRC Workspace', actionType: 'XEM_KHOA_API', description: 'Xem lại khoá API HCRC Workspace' });
    res.json({ apiKey: decrypt(encrypted) });
  } catch (err) { next(err); }
});

// lib/hcrcWorkspaceClient.js ghép chuỗi thẳng baseUrl + path (không dùng
// new URL(base, path)) — path bắt đầu bằng "/" và có KÝ TỰ "@" (vd
// "@evil.com/x") sẽ bị trình phân tích URL coi "@" là ranh giới userinfo,
// biến phần domain SAU "@" thành host thật, "@" trước đó vô nghĩa — admin
// gõ nhầm/tài khoản admin bị chiếm có thể âm thầm đổi hướng cả BaseUrl hợp
// lệ sang máy chủ khác. Validate ở đây (path phải bắt đầu "/", không chứa
// khoảng trắng/"@") để chặn sớm, không đợi lỗi khó hiểu lúc gọi thật.
function isSafeApiPath(p) {
  return typeof p === 'string' && p.startsWith('/') && !/[\s@]/.test(p);
}

router.put('/', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { baseUrl, apiKey, verifyPath, directoryPath, isEnabled, fallbackMaxAgeDays } = req.body || {};
    if (!baseUrl) return res.status(400).json({ error: 'Thiếu baseUrl' });
    // fallbackMaxAgeDays — số ngày tối đa mật khẩu dự phòng cục bộ còn dùng
    // được (xem lib/adminAuth.js:verifyCredentials()) — 0 hợp lệ (tắt hẳn
    // dự phòng, không bao giờ dùng cache dù mới cache ngay trước đó), số âm/
    // không phải số thì KHÔNG hợp lệ.
    const parsedFallbackMaxAgeDays = fallbackMaxAgeDays === undefined || fallbackMaxAgeDays === null || fallbackMaxAgeDays === ''
      ? 14 : Number(fallbackMaxAgeDays);
    if (!Number.isInteger(parsedFallbackMaxAgeDays) || parsedFallbackMaxAgeDays < 0) {
      return res.status(400).json({ error: 'fallbackMaxAgeDays phải là số nguyên >= 0' });
    }
    // BẮT BUỘC https — POST /verify-credentials gửi MẬT KHẨU THẬT của
    // người dùng trong body, http:// sẽ truyền plaintext qua mạng.
    if (!/^https:\/\//i.test(baseUrl)) {
      return res.status(400).json({ error: 'baseUrl phải bắt đầu bằng "https://" — endpoint xác thực gửi mật khẩu thật trong body, không dùng http://' });
    }
    try { new URL(baseUrl); } catch { return res.status(400).json({ error: 'baseUrl không phải URL hợp lệ' }); }
    if (verifyPath && !isSafeApiPath(verifyPath)) {
      return res.status(400).json({ error: 'verifyPath phải bắt đầu bằng "/", không chứa khoảng trắng hay ký tự "@"' });
    }
    if (directoryPath && !isSafeApiPath(directoryPath)) {
      return res.status(400).json({ error: 'directoryPath phải bắt đầu bằng "/", không chứa khoảng trắng hay ký tự "@"' });
    }

    const pool = await getPool('ADMIN');
    let apiKeyEncrypted;
    if (apiKey) {
      apiKeyEncrypted = encrypt(apiKey);
    } else {
      const existing = await pool.request().query('SELECT ApiKeyEncrypted FROM admin.HcrcWorkspaceSettings WHERE Id = 1');
      apiKeyEncrypted = existing.recordset[0]?.ApiKeyEncrypted || null;
    }
    if (!apiKeyEncrypted) return res.status(400).json({ error: 'Thiếu apiKey' });

    await pool.request()
      .input('baseUrl', sql.NVarChar(300), baseUrl)
      .input('apiKeyEncrypted', sql.NVarChar(500), apiKeyEncrypted)
      .input('verifyPath', sql.NVarChar(200), verifyPath || '/api/external/verify-credentials')
      .input('directoryPath', sql.NVarChar(200), directoryPath || '/api/external/users')
      .input('isEnabled', sql.Bit, isEnabled ? 1 : 0)
      .input('fallbackMaxAgeDays', sql.Int, parsedFallbackMaxAgeDays)
      .query(`
        MERGE admin.HcrcWorkspaceSettings AS target
        USING (SELECT 1 AS Id) AS src ON target.Id = src.Id
        WHEN MATCHED THEN UPDATE SET
          BaseUrl = @baseUrl, ApiKeyEncrypted = @apiKeyEncrypted, VerifyPath = @verifyPath,
          DirectoryPath = @directoryPath, IsEnabled = @isEnabled, FallbackMaxAgeDays = @fallbackMaxAgeDays,
          UpdatedAt = SYSUTCDATETIME()
        WHEN NOT MATCHED THEN INSERT (Id, BaseUrl, ApiKeyEncrypted, VerifyPath, DirectoryPath, IsEnabled, FallbackMaxAgeDays)
          VALUES (1, @baseUrl, @apiKeyEncrypted, @verifyPath, @directoryPath, @isEnabled, @fallbackMaxAgeDays);
      `);

    await logAction(req, { module: 'Xác thực HCRC Workspace', actionType: 'CAP_NHAT', description: `Cập nhật cấu hình HCRC Workspace (${isEnabled ? 'đang bật' : 'đang tắt'})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Kiểm tra kết nối" — gọi thật GET {baseUrl}{directoryPath}, chỉ báo số bản
// ghi lấy được (KHÔNG lộ nội dung danh bạ ra ngoài log/response ở đây,
// "Đồng bộ tài khoản" thật mới ghi vào admin.AdminUsers — xem routes/admin/users.js).
router.post('/test-connection', requireSystemRoleActor, async (req, res, next) => {
  try {
    const directory = await fetchDirectory();
    res.json({ ok: true, count: directory.length });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
