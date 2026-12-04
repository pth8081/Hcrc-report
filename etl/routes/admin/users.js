// routes/admin/users.js — Trang "Phân quyền": CRUD admin.AdminUsers + gán
// nhóm quyền (admin.AdminUserRoles, xem routes/admin/roles.js) — thay mô
// hình 3 Role cố định cũ. requireMenuEdit('users') cho các thao tác tài
// khoản THÔNG THƯỜNG (tạo/sửa/khoá/đặt lại mật khẩu — CÓ THỂ giao cho 1 tài
// khoản không phải vai trò hệ thống, vd 1 người chỉ quản lý tài khoản);
// requireSystemRoleActor CHẶT hơn cho thao tác NHẠY CẢM (gán vai trò, đặt
// lại 2FA) — chặn đường leo thang: 1 tài khoản chỉ có menu 'users' có thể
// tự tạo vai trò hệ thống rồi gán cho chính mình nếu không chặn riêng (mirror
// rp-server/routes/users.js).
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess, requireMenuEdit, requireSystemRoleActor, getAdminContext, invalidateUser } = require('../../lib/adminPermissions');
const { revokeSessions } = require('../../lib/sessionRevocation');
const { logAction } = require('../../lib/auditLog');
const { fetchDirectory } = require('../../lib/hcrcWorkspaceClient');
const { hasZipSignature } = require('../../lib/fileSignature');
const { parseUsernameListFile } = require('../../lib/usernameListImport');
const { parseRoleAssignmentFile, buildRoleAssignmentTemplateFile, findDuplicateRoleNames, MAX_IMPORT_ROWS: ROLE_ASSIGN_MAX_ROWS } = require('../../lib/roleAssignmentImport');
const { sendXlsx } = require('../../lib/xlsxResponse');

const router = express.Router();
router.use(requireAdminAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

router.get('/', requireMenuAccess('users'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const users = await pool.request().query(`
      SELECT Id, Username, FullName, Email, Phone, Department, Position, WorkLocation, AuthSource, LastSyncedAt,
             IsActive, TwoFactorEnabled, CreatedAt, LastLoginAt, CachedPasswordHashAt
      FROM admin.AdminUsers ORDER BY Username
    `);
    const roles = await pool.request().query(`
      SELECT aur.AdminUserId, r.Id AS RoleId, r.Code, r.Name, r.IsSystemRole
      FROM admin.AdminUserRoles aur JOIN admin.Roles r ON aur.RoleId = r.Id
    `);
    const rolesByUser = new Map();
    for (const r of roles.recordset) {
      if (!rolesByUser.has(r.AdminUserId)) rolesByUser.set(r.AdminUserId, []);
      rolesByUser.get(r.AdminUserId).push({ id: r.RoleId, code: r.Code, name: r.Name, isSystemRole: !!r.IsSystemRole });
    }
    // Phạm vi siêu thị (bản 8.69) — [] = "Toàn bộ" (không có dòng nào gán,
    // xem lib/adminPermissions.js), KHÔNG liên quan IsSystemRole ở đây (chỉ
    // là HIỂN THỊ dòng đã gán, loadContext() mới là nơi quyết định có áp
    // dụng hay không).
    const stores = await pool.request().query(`
      SELECT AdminUserId, MaDiem FROM admin.AdminUserStoreAccess
    `);
    const storesByUser = new Map();
    for (const s of stores.recordset) {
      if (!storesByUser.has(s.AdminUserId)) storesByUser.set(s.AdminUserId, []);
      storesByUser.get(s.AdminUserId).push(s.MaDiem);
    }
    res.json(users.recordset.map(u => ({ ...u, roles: rolesByUser.get(u.Id) || [], stores: storesByUser.get(u.Id) || [] })));
  } catch (err) { next(err); }
});

// Danh sách mã Điểm để chọn khi gán phạm vi siêu thị (PUT /:id/stores bên
// dưới) — đọc THẲNG etl.DiemStkMapping (ánh xạ Điểm - STK_ID, cùng pool
// 'ADMIN'), không cần requireMenuEdit('diem-stk-mapping') vì đây chỉ là
// danh sách lựa chọn, không phải sửa/xem bảng ánh xạ.
router.get('/store-options', requireMenuAccess('users'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT MaDiem, TenSieuThi FROM etl.DiemStkMapping ORDER BY MaDiem
    `);
    res.json(result.recordset.map(r => ({ maDiem: r.MaDiem, tenSieuThi: r.TenSieuThi })));
  } catch (err) { next(err); }
});

// Tạo tài khoản CHƯA gán vai trò nào (không thấy trang nào cho tới khi được
// gán qua PUT /:id/roles bên dưới) — bỏ hẳn dropdown Role cố định cũ, cột
// AdminUsers.Role giữ giá trị DEFAULT ('viewer') chỉ để hiển thị/lịch sử,
// không còn quyết định quyền (xem etl-db/schema.sql).
router.post('/', requireMenuEdit('users'), async (req, res, next) => {
  try {
    const { username, password, fullName } = req.body || {};
    if (!username || !password || !fullName) return res.status(400).json({ error: 'Thiếu username/password/fullName' });

    const passwordHash = await bcrypt.hash(password, 10);
    const pool = await getPool('ADMIN');
    const result = await pool.request()
      .input('username', sql.NVarChar(50), username)
      .input('passwordHash', sql.NVarChar(200), passwordHash)
      .input('fullName', sql.NVarChar(200), fullName)
      .query(`
        INSERT INTO admin.AdminUsers (Username, PasswordHash, FullName)
        OUTPUT INSERTED.Id
        VALUES (@username, @passwordHash, @fullName)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Phân quyền', actionType: 'TAO_USER', targetObject: String(id), description: `Tạo tài khoản "${username}" (chưa gán vai trò)` });
    res.status(201).json({ id });
  } catch (err) {
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Username đã tồn tại' });
    next(err);
  }
});

router.put('/:id', requireMenuEdit('users'), async (req, res, next) => {
  try {
    const { fullName, email, isActive } = req.body || {};
    const pool = await getPool('ADMIN');
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('fullName', sql.NVarChar(200), fullName)
      .input('email', sql.NVarChar(200), email || null)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .query('UPDATE admin.AdminUsers SET FullName = @fullName, Email = @email, IsActive = @isActive WHERE Id = @id');
    invalidateUser(parseInt(req.params.id, 10));
    // Khoá tài khoản (isActive=false) — thu hồi NGAY phiên đăng nhập đang có
    // (nếu có), không đợi token tự hết hạn — xem lib/sessionRevocation.js.
    if (!isActive) await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'SUA_USER', targetObject: req.params.id, description: `Cập nhật tài khoản #${req.params.id} (${isActive ? 'hoạt động' : 'khoá'})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Gán/đổi vai trò của 1 tài khoản — thao tác NHẠY CẢM, xem chú thích đầu
// file (requireSystemRoleActor, không phải chỉ requireMenuEdit('users')).
// Vai trò IsSystemRole=1 BẮT BUỘC AuthSource='local' (mirror
// rp-server/routes/users.js) — chặn gán ở đây, không đợi tới lúc đăng nhập
// mới phát hiện tài khoản vừa lên vai trò hệ thống nhưng AuthSource vẫn
// 'hcrcWorkspace' (PasswordHash=NULL nếu tài khoản tạo qua "Đồng bộ tài
// khoản") KHÔNG BAO GIỜ đăng nhập được (không phụ thuộc uptime hệ thống
// ngoài để vào được tài khoản hệ thống) — LỖI THẬT thiếu guard này sẽ khiến
// tài khoản đó bị khoá truy cập vĩnh viễn cho tới khi 1 tài khoản hệ thống
// KHÁC vào đổi lại "Nguồn xác thực" giúp.
router.put('/:id/roles', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { roleIds = [] } = req.body || {};
    const pool = await getPool('ADMIN');

    if (roleIds.length) {
      const checkReq = pool.request();
      const inClause = roleIds.map((id, i) => { checkReq.input(`r${i}`, sql.Int, id); return `@r${i}`; }).join(', ');
      const systemRoleCheck = await checkReq.query(`SELECT COUNT(*) AS Cnt FROM admin.Roles WHERE Id IN (${inClause}) AND IsSystemRole = 1`);
      if (systemRoleCheck.recordset[0].Cnt > 0) {
        const authSourceCheck = await pool.request().input('id', sql.Int, req.params.id)
          .query('SELECT AuthSource FROM admin.AdminUsers WHERE Id = @id');
        if (authSourceCheck.recordset[0]?.AuthSource !== 'local') {
          return res.status(400).json({ error: 'Vai trò hệ thống chỉ gán được cho tài khoản xác thực local — đổi "Nguồn xác thực" sang Local (kèm đặt mật khẩu) trước' });
        }
      }
    }

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM admin.AdminUserRoles WHERE AdminUserId = @id');
      for (const roleId of roleIds) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('roleId', sql.Int, roleId)
          .query('INSERT INTO admin.AdminUserRoles (AdminUserId, RoleId) VALUES (@id, @roleId)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateUser(parseInt(req.params.id, 10));
    // Luôn thu hồi phiên hiện có của tài khoản bị đổi vai trò (mirror
    // rp-server/routes/users.js) — phòng thủ chiều sâu: (1) tránh 1 tài khoản
    // vừa được nâng lên vai trò hệ thống nhưng CHƯA bật 2FA giữ nguyên phiên
    // cũ vô thời hạn (2FA bắt buộc chỉ ép lúc đăng nhập, không tự tái kiểm
    // tra mỗi request); (2) không phụ thuộc riêng cache 60s của
    // lib/adminPermissions.js trong trường hợp 1 route tương lai lỡ quên
    // kiểm tra quyền tươi.
    await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_VAI_TRO', targetObject: req.params.id, description: `Cập nhật vai trò tài khoản #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Gán phạm vi siêu thị của 1 tài khoản (bản 8.69, theo yêu cầu người dùng)
// — [] = "Toàn bộ" (không giới hạn), mảng MaDiem = CHỈ thấy/sửa đúng (các)
// siêu thị đó (áp dụng ở etl/routes/admin/stockAlertThresholds.js — xem
// lib/adminPermissions.js:loadContext(), KHÔNG áp dụng cho IsSystemRole).
// Thao tác NHẠY CẢM — requireSystemRoleActor giống /:id/roles ở trên: nếu
// chỉ chặn bằng requireMenuEdit('users') thì 1 tài khoản "quản lý tài
// khoản thông thường" có thể tự mở rộng phạm vi của CHÍNH MÌNH (gán
// ngược [] = Toàn bộ cho bản thân) để bỏ hẳn giới hạn đang bị áp.
router.put('/:id/stores', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { maDiems = [] } = req.body || {};
    const pool = await getPool('ADMIN');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM admin.AdminUserStoreAccess WHERE AdminUserId = @id');
      for (const maDiem of maDiems) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('maDiem', sql.NVarChar(50), maDiem)
          .query('INSERT INTO admin.AdminUserStoreAccess (AdminUserId, MaDiem) VALUES (@id, @maDiem)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateUser(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_SIEU_THI', targetObject: req.params.id, description: `Cập nhật phạm vi siêu thị tài khoản #${req.params.id} (${maDiems.length ? maDiems.join(', ') : 'Toàn bộ'})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Thao tác NHẠY CẢM — requireSystemRoleActor, không phải chỉ
// requireMenuEdit('users'): nếu chỉ chặn bằng menu 'users' thì 1 tài khoản
// chỉ được giao "quản lý tài khoản thông thường" (không phải vai trò hệ
// thống) có thể đặt lại mật khẩu của CHÍNH tài khoản hệ thống, rồi tự đăng
// ký 2FA (nếu nạn nhân chưa bật) để chiếm quyền — xem chú thích đầu file.
router.post('/:id/reset-password', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { password } = req.body || {};
    if (!password || password.length < 8) return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 8 ký tự' });
    const passwordHash = await bcrypt.hash(password, 10);
    const pool = await getPool('ADMIN');
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('passwordHash', sql.NVarChar(200), passwordHash)
      .query('UPDATE admin.AdminUsers SET PasswordHash = @passwordHash WHERE Id = @id');
    // Đổi mật khẩu -> thu hồi NGAY phiên đăng nhập cũ (xem lib/sessionRevocation.js).
    await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'DAT_LAI_MAT_KHAU', targetObject: req.params.id, description: `Đặt lại mật khẩu tài khoản #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Đặt lại 2FA" — 1 admin gỡ 2FA giúp admin KHÁC bị mất thiết bị/cần khôi
// phục (xem lib/twoFactor.js). Xoá sạch secret + mã khôi phục cũ — lần đăng
// nhập kế tiếp của tài khoản đó bị bắt đăng ký 2FA lại từ đầu trước khi vào
// được gì khác (2FA vẫn BẮT BUỘC, không phải "tắt hẳn"). Thao tác NHẠY CẢM
// (bỏ lớp bảo vệ thứ 2 của người khác) — LUÔN ghi audit log rõ ai gỡ cho ai.
router.post('/:id/reset-2fa', requireSystemRoleActor, async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const targetResult = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT Username FROM admin.AdminUsers WHERE Id = @id');
    const target = targetResult.recordset[0];
    if (!target) return res.status(404).json({ error: 'Không tìm thấy tài khoản' });
    const targetContext = await getAdminContext(parseInt(req.params.id, 10));
    if (!targetContext?.isSystemRole) return res.status(400).json({ error: '2FA chỉ áp dụng cho vai trò hệ thống' });

    await pool.request().input('id', sql.Int, req.params.id)
      .query('UPDATE admin.AdminUsers SET TwoFactorEnabled = 0, TwoFactorSecretEncrypted = NULL, TwoFactorEnrolledAt = NULL WHERE Id = @id');
    await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM admin.AdminTwoFactorRecoveryCodes WHERE AdminUserId = @id');
    // Gỡ 2FA -> thu hồi NGAY phiên đăng nhập cũ (xem lib/sessionRevocation.js).
    await revokeSessions(parseInt(req.params.id, 10));

    await logAction(req, {
      module: 'Phân quyền', actionType: 'DAT_LAI_2FA', targetObject: req.params.id,
      description: `Đặt lại 2FA cho tài khoản "${target.Username}" (#${req.params.id}) — lần đăng nhập kế tiếp phải đăng ký lại`
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Đổi "Nguồn xác thực" của MỘT tài khoản — THAO TÁC NHẠY CẢM (quyết định
// mật khẩu của account đó do ai xác thực), chỉ tài khoản vai trò hệ thống
// thật mới làm được, giống reset-2fa. 'hcrcWorkspace' -> 'local': password
// BẮT BUỘC nếu account chưa có PasswordHash nào (account tạo qua "Đồng bộ
// tài khoản" luôn NULL) — không thì đổi xong không đăng nhập được bằng cách
// nào. Chặn đổi sang 'hcrcWorkspace' nếu account đang giữ vai trò hệ thống
// (mirror rp-server/routes/users.js).
router.put('/:id/auth-source', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { authSource, password } = req.body || {};
    if (!['local', 'hcrcWorkspace'].includes(authSource)) {
      return res.status(400).json({ error: 'authSource phải là "local" hoặc "hcrcWorkspace"' });
    }
    const targetId = parseInt(req.params.id, 10);
    const pool = await getPool('ADMIN');
    const existing = await pool.request().input('id', sql.Int, targetId)
      .query('SELECT PasswordHash FROM admin.AdminUsers WHERE Id = @id');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy tài khoản' });

    if (authSource === 'hcrcWorkspace') {
      // Tra TRỰC TIẾP vai trò đang giữ (KHÔNG qua getAdminContext()) — hàm đó
      // trả về null cho tài khoản ĐANG BỊ KHOÁ (IsActive=0, xem
      // lib/adminPermissions.js:loadContext()), nên nếu dùng ở đây, 1 tài
      // khoản vai trò hệ thống đang bị khoá TẠM THỜI sẽ lọt qua guard này
      // (review phát hiện) — đổi AuthSource sang hcrcWorkspace ngay cả khi
      // đang giữ vai trò hệ thống, tới lúc mở khoá lại sẽ không đăng nhập
      // được nếu username không khớp/không có trong HCRC Workspace, vi phạm
      // đúng bất biến "vai trò hệ thống luôn AuthSource='local'".
      const systemRoleCheck = await pool.request().input('id', sql.Int, targetId).query(`
        SELECT COUNT(*) AS Cnt FROM admin.AdminUserRoles aur JOIN admin.Roles r ON r.Id = aur.RoleId
        WHERE aur.AdminUserId = @id AND r.IsSystemRole = 1
      `);
      if (systemRoleCheck.recordset[0].Cnt > 0) {
        return res.status(400).json({ error: 'Tài khoản đang giữ vai trò hệ thống — gỡ vai trò hệ thống trước khi chuyển sang xác thực HCRC Workspace' });
      }
      await pool.request().input('id', sql.Int, targetId)
        .query("UPDATE admin.AdminUsers SET AuthSource = 'hcrcWorkspace' WHERE Id = @id");
    } else {
      if (!password && !existing.recordset[0].PasswordHash) {
        return res.status(400).json({ error: 'Tài khoản chưa có mật khẩu local nào — nhập mật khẩu khi chuyển sang xác thực Local' });
      }
      const request = pool.request().input('id', sql.Int, targetId);
      if (password) {
        request.input('passwordHash', sql.NVarChar(200), await bcrypt.hash(password, 10));
        await request.query("UPDATE admin.AdminUsers SET AuthSource = 'local', PasswordHash = @passwordHash WHERE Id = @id");
      } else {
        await request.query("UPDATE admin.AdminUsers SET AuthSource = 'local' WHERE Id = @id");
      }
    }

    invalidateUser(targetId);
    // Đổi nguồn xác thực (đổi luôn mật khẩu local nếu có) -> thu hồi phiên cũ
    // (xem lib/sessionRevocation.js).
    await revokeSessions(targetId);
    await logAction(req, { module: 'Phân quyền', actionType: 'DOI_NGUON_XAC_THUC', targetObject: req.params.id, description: `Đổi nguồn xác thực tài khoản #${targetId} sang "${authSource}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Xoá mật khẩu dự phòng cục bộ — thu hồi NGAY khả năng đăng nhập qua
// fallback (xem lib/adminAuth.js:verifyCredentials()) mà KHÔNG cần đợi hết
// hạn FallbackMaxAgeDays — dùng khi 1 nhân viên nghỉ việc/bị thu hồi quyền
// ĐỘT XUẤT đúng lúc HCRC Workspace đang sập, không tin tưởng được đồng bộ
// tài khoản (POST /sync bên dưới) sẽ tự khoá kịp vì nó cũng gọi HCRC
// Workspace. requireSystemRoleActor — cùng mức nhạy cảm với reset-password.
router.post('/:id/clear-fallback-password', requireSystemRoleActor, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const pool = await getPool('ADMIN');
    await pool.request().input('id', sql.Int, targetId)
      .query('UPDATE admin.AdminUsers SET CachedPasswordHash = NULL, CachedPasswordHashAt = NULL WHERE Id = @id');
    await logAction(req, { module: 'Phân quyền', actionType: 'XOA_MK_DU_PHONG', targetObject: req.params.id, description: `Xoá mật khẩu dự phòng cục bộ của tài khoản #${targetId}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Đồng bộ tài khoản" — bấm tay, KHÔNG tự chạy theo giờ (khác job đồng bộ
// dữ liệu nghiệp vụ) vì đây là thao tác cấp phát/thu hồi quyền TRUY CẬP,
// muốn tài khoản hệ thống chủ động biết mỗi lần có gì thay đổi (xem tổng
// kết trả về). API thật HCRC Workspace (GET /api/external/users) chỉ có
// "username" (chính là mã nhân viên — định danh duy nhất/không đổi, theo
// tài liệu HCRC Workspace) -> khớp trực tiếp theo Username trong tập tài
// khoản AuthSource='hcrcWorkspace'. Username trùng với 1 tài khoản KHÁC đã
// có (vd tài khoản AuthSource='local' như admin) -> BỎ QUA, không tự gộp —
// tài khoản hệ thống tự xử lý tay nếu đúng là cùng 1 người. Tài khoản MỚI:
// AuthSource='hcrcWorkspace', PasswordHash=NULL, IsActive=0 (CHƯA cho phép
// kết nối — admin phải bấm "Mở khoá" tay). Tài khoản ĐÃ đồng bộ trước đó
// cập nhật FullName/Department/Position/WorkLocation/Phone/Email — KHÔNG
// đụng AuthSource/IsActive/PasswordHash (giữ nguyên lựa chọn admin đã đổi
// tay, vd đã chuyển sang local). Tài khoản đã đồng bộ trước nhưng LẦN NÀY
// không còn thấy trong danh bạ (nghỉ việc/đổi username) -> tự khoá
// (IsActive=0) — API không có field trạng thái hoạt động riêng, chỉ dựa
// vào "còn xuất hiện trong danh bạ hay không" — an toàn hơn để hở quyền
// truy cập của người đã nghỉ, ghi audit log rõ từng tài khoản bị khoá.
// Mirror NGUYÊN rp-server/routes/users.js POST /sync.
router.post('/sync', requireSystemRoleActor, async (req, res, next) => {
  try {
    const directory = await fetchDirectory();
    const activeItems = directory.filter(item => item && item.username);
    const seenUsernames = new Set(activeItems.map(item => item.username));

    const pool = await getPool('ADMIN');
    const existingResult = await pool.request().query(`
      SELECT Id, Username, IsActive, FullName, Department, Position, WorkLocation, Phone, Email FROM admin.AdminUsers WHERE AuthSource = 'hcrcWorkspace'
    `);
    // Danh bạ trả về RỖNG (0 người) trong khi ĐANG có tài khoản hoạt động từ
    // lần đồng bộ trước — fetchDirectory() CHỈ ném lỗi khi response không
    // phải mảng (etl/lib/hcrcWorkspaceClient.js), KHÔNG coi mảng rỗng là lỗi
    // (review phát hiện: 1 lần API chập chờn trả 200 kèm [] thay vì lỗi thật
    // sẽ bị vòng lặp tự khoá bên dưới hiểu nhầm là "TOÀN BỘ nhân viên đã
    // nghỉ việc", khoá hàng loạt NGAY mọi tài khoản AuthSource='hcrcWorkspace'
    // đang hoạt động trong 1 lần bấm) — từ chối hẳn, không tự khoá ai, yêu
    // cầu kiểm tra lại kết nối/cấu hình HWS rồi thử lại.
    if (!activeItems.length && existingResult.recordset.some(r => r.IsActive)) {
      return res.status(502).json({
        error: 'Danh bạ HCRC Workspace trả về RỖNG (0 người) trong khi đang có tài khoản hoạt động từ lần đồng bộ trước — nhiều khả năng do lỗi tạm thời phía HWS, KHÔNG tự khoá hàng loạt tài khoản. Kiểm tra lại kết nối/cấu hình rồi thử lại.'
      });
    }

    const byUsername = new Map(existingResult.recordset.map(r => [r.Username, r]));
    // preExistingNonHwsUsernames — CHỈ username đã có sẵn TRƯỚC lượt đồng bộ
    // này mà KHÔNG phải AuthSource='hcrcWorkspace' (vd tài khoản local
    // "admin") — tách riêng khỏi insertedThisRun bên dưới (review phát
    // hiện: trước đây gộp chung 1 Set "usernamesInUse", khiến 2 dòng TRÙNG
    // NHAU NGAY TRONG CHÍNH danh bạ HWS vừa lấy về (không phải trùng với
    // tài khoản local) vẫn bị báo nhầm là "trùng với tài khoản đã có sẵn
    // không phải từ HCRC Workspace" — sai nguyên nhân, dễ khiến admin đi
    // tìm nhầm hướng khi debug).
    const allUsernames = await pool.request().query('SELECT Username FROM admin.AdminUsers');
    const preExistingNonHwsUsernames = new Set();
    for (const r of allUsernames.recordset) {
      if (!byUsername.has(r.Username)) preExistingNonHwsUsernames.add(r.Username);
    }
    const insertedThisRun = new Set();
    // Chỉ báo "bỏ qua" 1 LẦN cho mỗi username, dù username đó lặp lại NHIỀU
    // lần trong activeItems (vd trùng tài khoản local + xuất hiện 3 lần
    // trong chính danh bạ HWS) — review phát hiện: không có Set này, mỗi lần
    // lặp lại đều rơi lại đúng nhánh preExistingNonHwsUsernames (vì không
    // bao giờ được thêm vào insertedThisRun), đẩy nhiều dòng "bỏ qua" TRÙNG
    // Ý vào `skipped`/Audit Log cho đúng 1 xung đột duy nhất.
    const reportedSkipUsernames = new Set();

    let added = 0, updated = 0;
    const skipped = [];
    for (const item of activeItems) {
      const existing = byUsername.get(item.username);
      if (existing) {
        // Giữ nguyên giá trị CŨ nếu lần đồng bộ này API trả rỗng/thiếu field
        // cho đúng người đó (review phát hiện: trước đây CHỈ Email được bảo
        // vệ kiểu này, FullName/Department/Position/WorkLocation bị XOÁ
        // TRẮNG/thay bằng mã nhân viên trần ngay khi HWS trả rỗng 1 lần —
        // dữ liệu thật đã đồng bộ đúng trước đó mất oan vì 1 lần API chập
        // chờn) — mirror ĐÚNG cách Email đã làm, áp dụng thêm cho 4 field còn
        // lại. FullName fallback cuối cùng là Username — CHỈ khi CẢ 2 đều
        // rỗng (tài khoản rất cũ chưa từng có FullName thật nào).
        await pool.request()
          .input('id', sql.Int, existing.Id)
          .input('fullName', sql.NVarChar(200), item.fullName || existing.FullName || existing.Username)
          .input('department', sql.NVarChar(200), item.department || existing.Department || null)
          .input('position', sql.NVarChar(200), item.position || existing.Position || null)
          .input('workLocation', sql.NVarChar(50), item.workLocation || existing.WorkLocation || null)
          .input('phone', sql.NVarChar(50), item.phone || existing.Phone || null)
          .input('email', sql.NVarChar(200), item.email || existing.Email || null)
          .query('UPDATE admin.AdminUsers SET FullName = @fullName, Department = @department, Position = @position, WorkLocation = @workLocation, Phone = @phone, Email = @email, LastSyncedAt = SYSUTCDATETIME() WHERE Id = @id');
        invalidateUser(existing.Id);
        updated++;
      } else if (preExistingNonHwsUsernames.has(item.username)) {
        if (!reportedSkipUsernames.has(item.username)) {
          reportedSkipUsernames.add(item.username);
          skipped.push(`${item.username} (trùng username với tài khoản đã có sẵn không phải từ HCRC Workspace)`);
        }
      } else if (insertedThisRun.has(item.username)) {
        if (!reportedSkipUsernames.has(item.username)) {
          reportedSkipUsernames.add(item.username);
          skipped.push(`${item.username} (trùng username xuất hiện nhiều lần trong danh bạ HCRC Workspace vừa lấy về — chỉ thêm 1 lần)`);
        }
      } else {
        await pool.request()
          .input('username', sql.NVarChar(50), item.username)
          .input('fullName', sql.NVarChar(200), item.fullName || item.username)
          .input('department', sql.NVarChar(200), item.department || null)
          .input('position', sql.NVarChar(200), item.position || null)
          .input('workLocation', sql.NVarChar(50), item.workLocation || null)
          .input('phone', sql.NVarChar(50), item.phone || null)
          .input('email', sql.NVarChar(200), item.email || null)
          .query(`
            INSERT INTO admin.AdminUsers (Username, PasswordHash, FullName, Department, Position, WorkLocation, Phone, Email, AuthSource, IsActive, LastSyncedAt)
            VALUES (@username, NULL, @fullName, @department, @position, @workLocation, @phone, @email, 'hcrcWorkspace', 0, SYSUTCDATETIME())
          `);
        insertedThisRun.add(item.username);
        added++;
      }
    }

    const autoLocked = [];
    for (const row of existingResult.recordset) {
      if (row.IsActive && !seenUsernames.has(row.Username)) {
        await pool.request().input('id', sql.Int, row.Id).query('UPDATE admin.AdminUsers SET IsActive = 0 WHERE Id = @id');
        invalidateUser(row.Id);
        autoLocked.push(row.Username);
      }
    }

    await pool.request()
      .input('added', sql.Int, added).input('updated', sql.Int, updated).input('autoLocked', sql.Int, autoLocked.length)
      .query(`
        UPDATE admin.HcrcWorkspaceSettings
        SET LastSyncAt = SYSUTCDATETIME(), LastSyncStatus = 'SUCCESS', LastSyncError = NULL
        WHERE Id = 1
      `);

    await logAction(req, {
      module: 'Phân quyền', actionType: 'DONG_BO_TAI_KHOAN',
      description: `Đồng bộ tài khoản HCRC Workspace: thêm ${added}, cập nhật ${updated}, tự khoá ${autoLocked.length}${skipped.length ? `, bỏ qua ${skipped.length} (trùng username)` : ''}`
    });
    res.json({ added, updated, autoLocked, skipped });
  } catch (err) {
    if (err.isServiceUnavailable) {
      const pool = await getPool('ADMIN');
      await pool.request().input('error', sql.NVarChar(1000), err.message)
        .query("UPDATE admin.HcrcWorkspaceSettings SET LastSyncAt = SYSUTCDATETIME(), LastSyncStatus = 'FAILED', LastSyncError = @error WHERE Id = 1")
        .catch(() => {});
      return res.status(503).json({ error: err.message });
    }
    next(err);
  }
});

// "Kích hoạt hàng loạt (Excel)" — danh sách Username (1 cột, header
// "Username") -> xem trước khớp đúng (các) tài khoản nào trước khi bật
// IsActive=1 thật, tránh gõ/chọn sai hàng loạt. CÙNG mức nhạy cảm với nút
// "Sửa" từng dòng đã có của trang này (requireMenuEdit('users'), KHÔNG
// "nâng cấp" lên requireSystemRoleActor — chỉ bật IsActive, không đụng
// AuthSource/PasswordHash/vai trò, đúng mức rủi ro PUT /:id hiện có).
router.post('/bulk-activate/preview', requireMenuEdit('users'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let usernames;
    try {
      usernames = await parseUsernameListFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!usernames.length) return res.status(400).json({ error: 'Không có Username hợp lệ nào trong file' });

    const pool = await getPool('ADMIN');
    const req2 = pool.request();
    const inClause = usernames.map((u, i) => { req2.input(`u${i}`, sql.NVarChar(50), u); return `@u${i}`; }).join(', ');
    const result = await req2.query(`
      SELECT Id, Username, FullName, IsActive FROM admin.AdminUsers WHERE Username IN (${inClause})
    `);
    const byUsername = new Map(result.recordset.map(r => [r.Username, r]));

    const rows = usernames.map(username => {
      const match = byUsername.get(username);
      return {
        username,
        fullName: match?.FullName || null,
        currentlyActive: match ? !!match.IsActive : null,
        matched: !!match,
        userId: match?.Id || null
      };
    });
    res.json({ rows });
  } catch (err) { next(err); }
});

router.post('/bulk-activate/apply', requireMenuEdit('users'), async (req, res, next) => {
  try {
    const { ids = [] } = req.body || {};
    // Lọc Id không phải số nguyên hợp lệ TRƯỚC khi vào SQL — tránh 1 phần
    // tử lạ (vd client gửi nhầm "abc") làm NÉM LỖI giữa chừng (review phát
    // hiện: trước đây không lọc, 1 Id hỏng làm hỏng NGUYÊN batch dù các Id
    // khác hợp lệ, trong khi bản rp-server song song đã lọc đúng).
    const validIds = ids.map(id => parseInt(id, 10)).filter(id => Number.isInteger(id));
    if (!validIds.length) return res.status(400).json({ error: 'Thiếu ids (danh sách Id tài khoản cần kích hoạt)' });

    // 1 câu UPDATE ... WHERE Id IN (...) thay vì lặp UPDATE từng dòng một
    // (review phát hiện: lặp round-trip riêng cho mỗi Id, có thể lên tới
    // MAX_IMPORT_ROWS=2000 lượt/yêu cầu, giữ slot pool kết nối lâu không
    // cần thiết) — mirror đúng mẫu inClause đã dùng ở PUT /:id/roles phía
    // trên trong CHÍNH file này.
    const pool = await getPool('ADMIN');
    const request = pool.request();
    const inClause = validIds.map((id, i) => { request.input(`id${i}`, sql.Int, id); return `@id${i}`; }).join(', ');
    const result = await request.query(`UPDATE admin.AdminUsers SET IsActive = 1 OUTPUT INSERTED.Id WHERE Id IN (${inClause})`);
    const count = result.recordset.length;
    for (const row of result.recordset) invalidateUser(row.Id);

    await logAction(req, { module: 'Phân quyền', actionType: 'KICH_HOAT_HANG_LOAT', description: `Kích hoạt hàng loạt ${count} tài khoản (từ danh sách Excel)` });
    res.json({ count });
  } catch (err) { next(err); }
});

// "Import gán vai trò hàng loạt" (mirror rp-server/routes/users.js, xem chú
// thích đầy đủ ở đó + lib/roleAssignmentImport.js cho khuôn file).
router.get('/bulk-assign-roles/template', requireMenuAccess('users'), async (req, res, next) => {
  try {
    const buffer = await buildRoleAssignmentTemplateFile();
    sendXlsx(res, buffer, 'mau-gan-vai-tro-hang-loat.xlsx');
  } catch (err) { next(err); }
});

router.post('/bulk-assign-roles/preview', requireMenuEdit('users'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsedRows;
    try {
      parsedRows = await parseRoleAssignmentFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!parsedRows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file (thiếu Username hoặc Vai trò)' });

    const pool = await getPool('ADMIN');
    const usersResult = await pool.request().query('SELECT Id, Username, FullName, AuthSource FROM admin.AdminUsers');
    const userByUsername = new Map(usersResult.recordset.map(u => [u.Username, u]));
    const rolesResult = await pool.request().query('SELECT Id, Name, IsSystemRole FROM admin.Roles');
    // 2 vai trò trùng Name (chỉ khác hoa/thường) -> không phân biệt được khớp
    // vào vai trò nào khi tra theo roleByNameLower bên dưới — chặn sớm, mirror
    // rp-server (xem chú thích đầy đủ ở đó).
    const duplicateRoleNames = findDuplicateRoleNames(rolesResult.recordset.map(r => r.Name));
    if (duplicateRoleNames.length) {
      return res.status(400).json({
        error: `Có vai trò trùng tên (không phân biệt hoa/thường), không import được an toàn — đổi tên cho khác nhau trước: ${duplicateRoleNames.join(', ')}`
      });
    }
    const roleByNameLower = new Map(rolesResult.recordset.map(r => [r.Name.toLowerCase(), r]));

    // Chỉ tra AdminUserRoles của ĐÚNG những user có trong file — mirror
    // rp-server (xem chú thích đầy đủ ở đó).
    const matchedUserIds = [...new Set(parsedRows.map(r => userByUsername.get(r.username)?.Id).filter(Boolean))];
    let currentRoleKeys = new Set();
    if (matchedUserIds.length) {
      const currentRolesReq = pool.request();
      const userInClause = matchedUserIds.map((id, i) => { currentRolesReq.input(`cu${i}`, sql.Int, id); return `@cu${i}`; }).join(', ');
      const currentRoles = await currentRolesReq.query(`SELECT AdminUserId, RoleId FROM admin.AdminUserRoles WHERE AdminUserId IN (${userInClause})`);
      currentRoleKeys = new Set(currentRoles.recordset.map(r => `${r.AdminUserId}:${r.RoleId}`));
    }

    // seenInFile — mirror rp-server (xem chú thích đầy đủ ở đó) — review phát
    // hiện: số "Sẽ gán thêm" ở preview trước đây CAO HƠN số thật sự được áp
    // dụng sau khi bấm "Xác nhận gán" nếu file có dòng trùng.
    const seenInFile = new Set();
    const rows = parsedRows.map(({ username, roleName }) => {
      const user = userByUsername.get(username);
      const role = roleByNameLower.get(roleName.toLowerCase());
      const alreadyAssigned = !!(user && role && currentRoleKeys.has(`${user.Id}:${role.Id}`));
      const key = user && role ? `${user.Id}:${role.Id}` : null;
      const duplicateInFile = !!(key && !alreadyAssigned && seenInFile.has(key));
      let blockedReason = null;
      if (user && role && !alreadyAssigned && !duplicateInFile && role.IsSystemRole && user.AuthSource !== 'local') {
        blockedReason = 'Vai trò hệ thống chỉ gán được cho tài khoản xác thực Local';
      }
      const willAssign = !!(user && role && !alreadyAssigned && !duplicateInFile && !blockedReason);
      if (willAssign) seenInFile.add(key);
      return {
        username, fullName: user ? user.FullName : null, userMatched: !!user, userId: user ? user.Id : null,
        roleName, roleMatched: !!role, roleId: role ? role.Id : null,
        alreadyAssigned, duplicateInFile, blockedReason,
        willAssign
      };
    });
    res.json({ rows });
  } catch (err) { next(err); }
});

// Thao tác NHẠY CẢM — requireSystemRoleActor giống /:id/roles ở trên. CỘNG
// DỒN (chỉ INSERT cặp CHƯA có, KHÔNG xoá vai trò cũ — khác /:id/roles).
router.post('/bulk-assign-roles/apply', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { pairs = [] } = req.body || {};
    // Giới hạn CÙNG mức với file upload — mirror rp-server (xem chú thích
    // đầy đủ ở đó).
    if (pairs.length > ROLE_ASSIGN_MAX_ROWS) {
      return res.status(400).json({ error: `Danh sách vượt giới hạn ${ROLE_ASSIGN_MAX_ROWS} cặp/lượt áp dụng — chia nhỏ rồi áp dụng nhiều lượt` });
    }
    const SQL_INT_MAX = 2147483647;
    const validPairs = pairs
      .map(p => ({ userId: parseInt(p?.userId, 10), roleId: parseInt(p?.roleId, 10) }))
      .filter(p => Number.isInteger(p.userId) && Number.isInteger(p.roleId)
        && p.userId > 0 && p.userId <= SQL_INT_MAX && p.roleId > 0 && p.roleId <= SQL_INT_MAX);
    if (!validPairs.length) return res.json({ count: 0 });

    const pool = await getPool('ADMIN');
    const userIds = [...new Set(validPairs.map(p => p.userId))];
    const usersReq = pool.request();
    const userInClause = userIds.map((id, i) => { usersReq.input(`u${i}`, sql.Int, id); return `@u${i}`; }).join(', ');
    const usersResult = await usersReq.query(`SELECT Id, AuthSource FROM admin.AdminUsers WHERE Id IN (${userInClause})`);
    const authSourceByUserId = new Map(usersResult.recordset.map(u => [u.Id, u.AuthSource]));

    const roleIds = [...new Set(validPairs.map(p => p.roleId))];
    const rolesReq = pool.request();
    const roleInClause = roleIds.map((id, i) => { rolesReq.input(`r${i}`, sql.Int, id); return `@r${i}`; }).join(', ');
    const rolesResult = await rolesReq.query(`SELECT Id, IsSystemRole FROM admin.Roles WHERE Id IN (${roleInClause})`);
    const isSystemRoleByRoleId = new Map(rolesResult.recordset.map(r => [r.Id, !!r.IsSystemRole]));

    // Chỉ tra AdminUserRoles của ĐÚNG userIds liên quan — mirror rp-server
    // (xem chú thích đầy đủ ở đó).
    const existingReq = pool.request();
    const existingInClause = userIds.map((id, i) => { existingReq.input(`eu${i}`, sql.Int, id); return `@eu${i}`; }).join(', ');
    const existingResult = await existingReq.query(`SELECT AdminUserId, RoleId FROM admin.AdminUserRoles WHERE AdminUserId IN (${existingInClause})`);

    // seenKeys chặn CẢ cặp đã có sẵn trong DB LẪN cặp trùng lặp NGAY trong
    // lượt này — mirror rp-server (xem chú thích đầy đủ ở đó, lỗi thật phát
    // hiện qua review: thiếu vế sau làm PK_AdminUserRoles ném lỗi giữa
    // transaction, ROLLBACK TOÀN BỘ lượt).
    const seenKeys = new Set(existingResult.recordset.map(r => `${r.AdminUserId}:${r.RoleId}`));
    const toInsert = [];
    for (const p of validPairs) {
      if (!authSourceByUserId.has(p.userId) || !isSystemRoleByRoleId.has(p.roleId)) continue;
      const key = `${p.userId}:${p.roleId}`;
      if (seenKeys.has(key)) continue;
      if (isSystemRoleByRoleId.get(p.roleId) && authSourceByUserId.get(p.userId) !== 'local') continue;
      seenKeys.add(key);
      toInsert.push(p);
    }
    if (!toInsert.length) return res.json({ count: 0 });

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      for (const { userId, roleId } of toInsert) {
        await new sql.Request(tx).input('userId', sql.Int, userId).input('roleId', sql.Int, roleId)
          .query('INSERT INTO admin.AdminUserRoles (AdminUserId, RoleId) VALUES (@userId, @roleId)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }

    const affectedUserIds = [...new Set(toInsert.map(p => p.userId))];
    for (const userId of affectedUserIds) {
      invalidateUser(userId);
      await revokeSessions(userId);
    }
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_VAI_TRO_HANG_LOAT', description: `Gán vai trò hàng loạt qua Excel: ${toInsert.length} cặp tài khoản-vai trò` });
    res.json({ count: toInsert.length });
  } catch (err) { next(err); }
});

module.exports = router;
