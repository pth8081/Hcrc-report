// routes/users.js — Trang "Phân quyền" > danh sách người dùng. Không có route
// XOÁ người dùng — chỉ khoá (IsActive=0) — vì app.AuditLog tham chiếu UserId,
// xoá cứng sẽ mất dấu vết nhật ký của chính người đó đã từng làm gì.
const express = require('express');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { sql, getPool } = require('../db');
const { requireAuth, requireMenuAccess, requireSystemRoleActor, requireAccountManagerActor } = require('../lib/auth');
const { invalidateUser, getUserContext } = require('../lib/permissions');
const { revokeSessions, invalidateSessionState } = require('../lib/sessionRevocation');
const { logAction } = require('../lib/auditLog');
const { fetchDirectory } = require('../lib/hcrcWorkspaceClient');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { resolveScopeForDepartment, isStoreStaff } = require('../lib/departmentStoreMapping');
const { hasZipSignature } = require('../lib/fileSignature');
const { buildAccessMatrixExportFile, parseAccessMatrixImportFile, findDuplicateTitles } = require('../lib/accessMatrixImport');
const { parseUsernameListFile } = require('../lib/usernameListImport');
const { parseRoleAssignmentFile, buildRoleAssignmentTemplateFile, findDuplicateRoleNames, MAX_IMPORT_ROWS: ROLE_ASSIGN_MAX_ROWS } = require('../lib/roleAssignmentImport');

const router = express.Router();
router.use(requireAuth, requireMenuAccess('system-permissions'));

// upload — dùng chung cho MỌI route nhận file .xlsx ở file này (ma trận
// quyền báo cáo riêng + kích hoạt hàng loạt) — mirror ĐÚNG cấu hình multer
// của routes/stockAlertThresholdsUpload.js (memoryStorage, 10MB, chỉ .xlsx —
// fileFilter chỉ soi đuôi file, lớp kiểm tra chữ ký ZIP thật nằm ở
// hasZipSignature() trong từng route bên dưới — guardZipBombSize() đã
// chạy trong lib/accessMatrixImport.js và lib/usernameListImport.js, không
// gọi trùng ở route nữa, xem chú thích tại 2 route import-preview).
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

// replaceUserReportAccess() — tách ra từ PUT /:id/report-access (bản dưới)
// để dùng LẠI ở POST /access-matrix/import-apply (nhập hàng loạt từ Excel) —
// ĐÚNG 1 giao dịch DELETE-rồi-INSERT, không viết lại logic 2 lần.
async function replaceUserReportAccess(pool, userId, reportIds) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx).input('id', sql.Int, userId).query('DELETE FROM app.UserReportAccess WHERE UserId = @id');
    for (const reportId of reportIds) {
      await new sql.Request(tx)
        .input('id', sql.Int, userId)
        .input('reportId', sql.VarChar(80), reportId)
        .query('INSERT INTO app.UserReportAccess (UserId, ReportId) VALUES (@id, @reportId)');
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// loadAccessMatrixData() — tách ra từ GET /access-matrix (bản dưới) để dùng
// LẠI ở POST /access-matrix/export (xuất file Excel đúng ma trận hiện có) —
// 1 nguồn dữ liệu duy nhất, tránh lặp lại 3 câu SQL ở 2 nơi rồi lệch nhau
// dần theo thời gian.
async function loadAccessMatrixData(pool) {
  const users = await pool.request().query('SELECT Id, Username, FullName FROM app.Users ORDER BY FullName');
  const reports = await pool.request().query('SELECT ReportId, Title, Domain FROM app.ReportCatalog ORDER BY Domain, Title');
  const access = await pool.request().query('SELECT UserId, ReportId FROM app.UserReportAccess');
  return { users: users.recordset, reports: reports.recordset, access: access.recordset };
}

// requireSystemRoleActor (lib/auth.js) CHẶT hơn requireMenuAccess
// ('system-permissions') ở trên (menu đó có thể được cấp cho user KHÔNG
// phải Admin hệ thống, qua RoleMenuAccess) — dùng cho MỌI thao tác nhạy
// cảm bên dưới: /:id/reset-2fa (gỡ 2FA người khác), /:id/auth-source (đổi
// nguồn xác thực), /sync (đồng bộ tài khoản), và /:id/roles (gán vai trò —
// nếu không chặn, 1 user chỉ có menu 'system-permissions' có thể tự gán
// mình vai trò có menu 'system-*' khác, leo thang toàn quyền hệ thống mà
// không qua 2FA — xem chú thích đầy đủ trong lib/auth.js).

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const users = await pool.request().query(`
      SELECT Id, Username, FullName, Email, Phone, Department, Position, WorkLocation, AuthSource, LastSyncedAt,
             IsActive, TwoFactorEnabled, CreatedAt, LastLoginAt, CachedPasswordHashAt, AllowMultipleSessions, StoreScopeManuallySet
      FROM app.Users ORDER BY Username
    `);
    const roles = await pool.request().query(`
      SELECT ur.UserId, r.Id AS RoleId, r.Code, r.Name, r.IsSystemRole
      FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id
    `);
    const rolesByUser = new Map();
    for (const r of roles.recordset) {
      if (!rolesByUser.has(r.UserId)) rolesByUser.set(r.UserId, []);
      rolesByUser.get(r.UserId).push({ id: r.RoleId, code: r.Code, name: r.Name, isSystemRole: !!r.IsSystemRole });
    }
    // storeAccess (bản 8.50) — hiện cột "Phạm vi dữ liệu" (bao nhiêu siêu thị
    // đã gán, [] = "Toàn bộ" NẾU admin chưa tự tay gán gì — xem
    // app.UserStoreAccess). Từ bản 12.25: lib/permissions.js ĐÃ đọc bảng
    // này để lọc dữ liệu thật (không còn "CHƯA có tầng nào đọc" như trước).
    const storeAccess = await pool.request().query('SELECT UserId, MaDiem FROM app.UserStoreAccess');
    const storeAccessByUser = new Map();
    for (const r of storeAccess.recordset) {
      if (!storeAccessByUser.has(r.UserId)) storeAccessByUser.set(r.UserId, []);
      storeAccessByUser.get(r.UserId).push(r.MaDiem);
    }
    // autoStoreAccess (bản 12.25) — mảng Mã Điểm ĐANG ĐƯỢC TỰ ÁP DỤNG theo
    // Department (xem lib/permissions.js:loadContext()), CHỈ tính cho user
    // thực sự rơi vào nhánh tự suy (storeAccess rỗng + WorkLocation="Siêu
    // Thị" + CHƯA từng được admin tự tay lưu màn "Phạm vi dữ liệu" + KHÔNG
    // có vai trò hệ thống — mirror ĐÚNG điều kiện `!isSystemRole` ở
    // lib/permissions.js, thiếu điều kiện này sẽ hiện SAI "Giới hạn..."
    // cho 1 tài khoản Admin thực ra vẫn xem được Toàn bộ, SỬA LỖI THẬT
    // phát hiện qua review độc lập) — KHÁC `suggestedMaDiem` ở GET
    // /:id/store-access (đó CHỈ là gợi ý lúc admin đang MỞ màn sửa cho 1
    // người, đây là trạng thái ĐANG ÁP DỤNG THẬT cho CẢ danh sách, để cột
    // "Phạm vi dữ liệu" không hiện SAI "Toàn bộ" cho user đang thực sự bị
    // giới hạn tự động — tránh admin hiểu nhầm).
    const users_ = users.recordset;
    const autoStoreAccessByUser = new Map();
    for (const u of users_) {
      const isSystemRole = (rolesByUser.get(u.Id) || []).some(r => r.isSystemRole);
      if (storeAccessByUser.has(u.Id) || u.StoreScopeManuallySet || !isStoreStaff(u.WorkLocation) || isSystemRole) continue;
      autoStoreAccessByUser.set(u.Id, await resolveScopeForDepartment(u.Department));
    }
    res.json(users_.map(u => ({
      ...u, roles: rolesByUser.get(u.Id) || [], storeAccess: storeAccessByUser.get(u.Id) || [],
      autoStoreAccess: autoStoreAccessByUser.get(u.Id) || [],
      storeScopeMissing: autoStoreAccessByUser.has(u.Id) && !autoStoreAccessByUser.get(u.Id).length // đang không xem được số nào
    })));
  } catch (err) { next(err); }
});

// Danh mục Mã Điểm + tên hiển thị (Ánh xạ Điểm - STK_ID, CSDL ETL) — dùng
// để tick chọn ở khung "Phạm vi dữ liệu" bên dưới, KHÔNG lặp lại dữ liệu
// (đọc thẳng qua lib/diemStkMapping.js đã có cache sẵn).
router.get('/store-catalog', async (req, res, next) => {
  try {
    const diemMapping = await loadDiemStkMapping();
    // Chưa khai "Tên siêu thị" (bản 10.36, cùng lý do sửa ở
    // routes/reports.js:optionsSource.storeCatalog) — ghi chú rõ thay vì
    // hiện mã Điểm trần.
    const list = [...diemMapping.entries()].map(([maDiem, info]) => ({ maDiem, tenSieuThi: info.tenSieuThi || `${maDiem} (chưa khai tên)` }));
    list.sort((a, b) => a.tenSieuThi.localeCompare(b.tenSieuThi, 'vi'));
    res.json(list);
  } catch (err) { next(err); }
});

// Phạm vi dữ liệu hiện có CỦA 1 người + gợi ý tự động (bản 8.50) — gợi ý
// CHỈ hiện khi WorkLocation="Siêu Thị" VÀ hiện CHƯA gán siêu thị nào (đã
// gán rồi thì giữ nguyên lựa chọn admin, không gợi ý đè lên).
//
// autoMaDiems (bản 12.25) — phạm vi ĐANG THỰC SỰ áp dụng tự động cho
// user này (ĐÚNG điều kiện lib/permissions.js dùng để lọc dữ liệu thật:
// CHƯA có dòng app.UserStoreAccess nào + CHƯA từng được admin tự tay lưu
// màn này (StoreScopeManuallySet=0) + KHÔNG có vai trò hệ thống). rp-user
// dùng giá trị này để TỰ ĐỘNG TICK SẴN đúng lựa chọn khi mở màn sửa — SỬA
// LỖI THẬT phát hiện qua review độc lập: KHÔNG làm vậy thì Admin chỉ mở
// xem rồi bấm "Lưu" (không đổi gì) sẽ VÔ TÌNH ghi "Toàn bộ" tường minh,
// XOÁ MẤT giới hạn đang áp dụng thật — lặp lại ĐÚNG lỗi gốc đã sửa.
router.get('/:id/store-access', async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const pool = await getPool('RP');
    const userResult = await pool.request().input('id', sql.Int, targetId)
      .query('SELECT Department, WorkLocation, StoreScopeManuallySet FROM app.Users WHERE Id = @id');
    if (!userResult.recordset.length) return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    const { Department, WorkLocation, StoreScopeManuallySet } = userResult.recordset[0];

    const accessResult = await pool.request().input('id', sql.Int, targetId)
      .query('SELECT MaDiem FROM app.UserStoreAccess WHERE UserId = @id');
    const maDiems = accessResult.recordset.map(r => r.MaDiem);

    const roleResult = await pool.request().input('id', sql.Int, targetId)
      .query('SELECT TOP (1) 1 AS x FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id WHERE ur.UserId = @id AND r.IsSystemRole = 1');
    const isSystemRole = roleResult.recordset.length > 0;

    let suggestedMaDiem = null;
    let autoMaDiems = [];
    let storeScopeMissing = false;
    if (!maDiems.length && isStoreStaff(WorkLocation)) {
      const resolved = await resolveScopeForDepartment(Department);
      suggestedMaDiem = resolved.join(',') || null;
      if (!StoreScopeManuallySet && !isSystemRole) {
        autoMaDiems = resolved;
        storeScopeMissing = !resolved.length;
      }
    }
    res.json({ maDiems, suggestedMaDiem, autoMaDiems, storeScopeMissing });
  } catch (err) { next(err); }
});

// Gán phạm vi dữ liệu — THAO TÁC NHẠY CẢM (quyết định người này thấy đúng
// dữ liệu siêu thị nào), chỉ Admin hệ thống thật, cùng mức requireSystemRoleActor
// với /:id/roles. maDiems=[] = "Toàn bộ" (xoá hết giới hạn).
//
// StoreScopeManuallySet (bản 12.25) — BẬT LUÔN ở lượt gọi NÀY, BẤT KỂ
// maDiems rỗng hay không — đánh dấu "Admin ĐÃ CHỦ ĐỘNG quyết định" (kể cả
// quyết định đó là "Toàn bộ" tường minh), PHÂN BIỆT với "Admin CHƯA BAO
// GIỜ đụng tới" (cờ vẫn 0, mặc định lúc tạo tài khoản) — lib/permissions.js
// CHỈ tự suy phạm vi từ Department khi cờ này = 0, xem chú thích đầy đủ ở
// rp-db/schema.sql. KHÔNG bật cờ này sẽ khiến Admin bỏ tick hết để trả về
// "Toàn bộ" tường minh cho 1 tài khoản "Siêu Thị" bị ÂM THẦM suy ngược lại
// về đúng siêu thị cũ ở lượt tải quyền kế tiếp — SỬA LỖI THẬT phát hiện
// qua review độc lập.
router.put('/:id/store-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { maDiems = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.UserStoreAccess WHERE UserId = @id');
      for (const maDiem of maDiems) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('maDiem', sql.NVarChar(50), maDiem)
          .query('INSERT INTO app.UserStoreAccess (UserId, MaDiem) VALUES (@id, @maDiem)');
      }
      await new sql.Request(tx).input('id', sql.Int, req.params.id)
        .query('UPDATE app.Users SET StoreScopeManuallySet = 1 WHERE Id = @id');
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateUser(parseInt(req.params.id, 10));
    await logAction(req, {
      module: 'Phân quyền', actionType: 'GAN_PHAM_VI_DU_LIEU', targetObject: req.params.id,
      description: maDiems.length ? `Giới hạn phạm vi dữ liệu người dùng #${req.params.id}: [${maDiems.join(', ')}]` : `Bỏ giới hạn phạm vi dữ liệu người dùng #${req.params.id} (Toàn bộ)`
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Tạo tay LUÔN là AuthSource='local' (cần password ngay) — account
// AuthSource='hcrcWorkspace' chỉ tạo qua "Đồng bộ tài khoản" (POST /sync).
router.post('/', async (req, res, next) => {
  try {
    const { username, password, fullName, email } = req.body || {};
    if (!username || !password || !fullName) {
      return res.status(400).json({ error: 'Thiếu username/password/fullName' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const pool = await getPool('RP');
    const result = await pool.request()
      .input('username', sql.NVarChar(50), username)
      .input('passwordHash', sql.NVarChar(200), passwordHash)
      .input('fullName', sql.NVarChar(200), fullName)
      .input('email', sql.NVarChar(200), email || null)
      .query(`
        INSERT INTO app.Users (Username, PasswordHash, FullName, Email, AuthSource)
        OUTPUT INSERTED.Id
        VALUES (@username, @passwordHash, @fullName, @email, 'local')
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Phân quyền', actionType: 'TAO_USER', targetObject: username, description: `Tạo người dùng "${username}"` });
    res.status(201).json({ id });
  } catch (err) {
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Username đã tồn tại' });
    next(err);
  }
});

// requireSystemRoleActor — thao tác này có thể khoá/mở khoá BẤT KỲ tài
// khoản nào kể cả Admin hệ thống khác, và có thể vô hiệu hoá cơ chế tự khoá
// tài khoản hcrcWorkspace (xem POST /sync bên dưới) bằng cách bật lại
// isActive thủ công — chỉ Admin hệ thống thật mới được làm việc này.
router.put('/:id', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { fullName, email, phone, department, position, workLocation, isActive, allowMultipleSessions } = req.body || {};
    const pool = await getPool('RP');
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('fullName', sql.NVarChar(200), fullName)
      .input('email', sql.NVarChar(200), email || null)
      .input('phone', sql.NVarChar(50), phone || null)
      .input('department', sql.NVarChar(200), department || null)
      .input('position', sql.NVarChar(200), position || null)
      .input('workLocation', sql.NVarChar(50), workLocation || null)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .input('allowMultipleSessions', sql.Bit, allowMultipleSessions ? 1 : 0)
      .query('UPDATE app.Users SET FullName = @fullName, Email = @email, Phone = @phone, Department = @department, Position = @position, WorkLocation = @workLocation, IsActive = @isActive, AllowMultipleSessions = @allowMultipleSessions WHERE Id = @id');
    invalidateUser(parseInt(req.params.id, 10));
    // Khoá tài khoản (isActive=false) — thu hồi NGAY phiên đăng nhập đang có
    // (nếu có), không đợi token tự hết hạn (xem lib/sessionRevocation.js).
    if (!isActive) await revokeSessions(parseInt(req.params.id, 10));
    // AllowMultipleSessions (bản 11.54) — xoá cache phiên để có hiệu lực
    // NGAY (xem lib/sessionRevocation.js:invalidateSessionState()).
    invalidateSessionState(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'SUA_USER', targetObject: req.params.id, description: `Cập nhật người dùng #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Quyền hẹp" (bản 12.29, theo yêu cầu người dùng 06/12/2026) — route RIÊNG,
// phạm vi HẸP HƠN PUT /:id ở trên: CHỈ bật/tắt IsActive, KHÔNG đụng trường
// nào khác (FullName/Email/Department/...) — để requireAccountManagerActor
// (vai trò CÓ CanManageUserAccounts, KHÔNG phải Admin hệ thống thật) gọi
// được route này mà không thể lợi dụng để sửa thông tin khác của người
// khác (chỉ PUT /:id mới sửa được, vẫn requireSystemRoleActor nguyên trạng).
//
// SỬA LỖI THẬT phát hiện qua review độc lập — bản ĐẦU chỉ kiểm tra ACTOR
// (requireAccountManagerActor) có quyền gọi route KHÔNG, KHÔNG kiểm tra
// MỤC TIÊU (:id) có phải Admin hệ thống thật hay không — 1 actor chỉ có
// CanManageUserAccounts (không phải Admin thật) có thể KHOÁ (IsActive=0)
// BẤT KỲ tài khoản Admin hệ thống nào, kèm `revokeSessions()` đăng xuất
// ngay lập tức — quyền hẹp (hạn chế) lại khoá được chính những người có
// toàn quyền giám sát mình. Chặn: actor không phải Admin thật TUYỆT ĐỐI
// không được đổi `IsActive` của 1 tài khoản đang giữ bất kỳ vai trò
// IsSystemRole=1 nào (dù đang kích hoạt hay khoá — không phân biệt chiều,
// vì "mở khoá nhầm" 1 tài khoản Admin bị khoá cũng là hành vi ngoài phạm
// vi quyền hẹp này).
router.put('/:id/active', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { isActive } = req.body || {};
    if (typeof isActive !== 'boolean') return res.status(400).json({ error: 'Thiếu isActive (boolean)' });
    const pool = await getPool('RP');

    if (!req.userContext.isSystemRole) {
      const targetSystemResult = await pool.request().input('id', sql.Int, req.params.id).query(`
        SELECT COUNT(*) AS Cnt FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id
        WHERE ur.UserId = @id AND r.IsSystemRole = 1
      `);
      if (targetSystemResult.recordset[0].Cnt > 0) {
        return res.status(403).json({ error: 'Chỉ vai trò Admin (hệ thống) mới đổi được trạng thái tài khoản Admin (hệ thống)' });
      }
    }

    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .query('UPDATE app.Users SET IsActive = @isActive WHERE Id = @id');
    invalidateUser(parseInt(req.params.id, 10));
    // Khoá tài khoản -> thu hồi NGAY phiên đăng nhập đang có, mirror ĐÚNG
    // PUT /:id ở trên (không revoke khi MỞ khoá, cùng lý do).
    if (!isActive) await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'KICH_HOAT_TAI_KHOAN', targetObject: req.params.id, description: `${isActive ? 'Kích hoạt' : 'Khoá'} tài khoản #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Thao tác NHẠY CẢM — requireSystemRoleActor, không phải chỉ menu
// 'system-permissions' (menu đó có thể giao cho 1 user không phải Admin hệ
// thống): nếu không chặn riêng, 1 user như vậy có thể đặt lại mật khẩu của
// CHÍNH tài khoản Admin hệ thống rồi tự đăng ký 2FA (nếu nạn nhân chưa bật)
// để chiếm quyền — xem chú thích đầu file.
router.post('/:id/reset-password', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { password } = req.body || {};
    if (!password || password.length < 8) return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 8 ký tự' });
    const passwordHash = await bcrypt.hash(password, 10);
    const pool = await getPool('RP');
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('passwordHash', sql.NVarChar(200), passwordHash)
      .query('UPDATE app.Users SET PasswordHash = @passwordHash WHERE Id = @id');
    // Đổi mật khẩu -> thu hồi NGAY phiên đăng nhập cũ (nếu tài khoản đó bị
    // chiếm, kẻ tấn công vẫn giữ cookie phiên cũ dùng được tới hết TTL nếu
    // không thu hồi — xem lib/sessionRevocation.js).
    await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'DAT_LAI_MK', targetObject: req.params.id, description: `Đặt lại mật khẩu người dùng #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Vai trò Admin (IsSystemRole=1) BẮT BUỘC AuthSource='local' (xem
// lib/auth.js) — chặn gán ở đây, không đợi tới lúc đăng nhập mới phát hiện
// account "Admin" không đăng nhập được vì HCRC Workspace không xác thực
// được vai trò Admin/không phụ thuộc uptime hệ thống ngoài.
// requireAccountManagerActor (bản 12.29, THAY requireSystemRoleActor cũ) —
// cho qua CẢ Admin hệ thống thật LẪN vai trò có CanManageUserAccounts, vì
// quyền hẹp này ĐƯỢC gán vai trò THƯỜNG cho người khác (xem lib/auth.js).
// NHƯNG actor không phải isSystemRole thật TUYỆT ĐỐI không được THAY ĐỔI
// (THÊM MỚI hoặc GỠ BỎ) bất kỳ vai trò IsSystemRole=1 nào của người khác —
// kiểm tra NGAY dưới đây, TRƯỚC khi đụng tới DB.
//
// SỬA LỖI THẬT phát hiện qua review độc lập — bản ĐẦU chỉ soi vai trò hệ
// thống NẰM TRONG `roleIds` MỚI GỬI LÊN (SELECT ... WHERE Id IN (roleIds)
// AND IsSystemRole=1), KHÔNG so với vai trò hệ thống NGƯỜI ĐÓ ĐANG CÓ SẴN —
// route này DELETE-rồi-INSERT TOÀN BỘ vai trò (xem transaction bên dưới),
// nên 1 actor chỉ có CanManageUserAccounts có thể GỠ vai trò Admin có sẵn
// của 1 người khác chỉ bằng cách gửi `roleIds` KHÔNG CÒN chứa vai trò đó —
// `systemRoleCheck` đếm 0 (vì vai trò Admin không nằm trong danh sách MỚI),
// guard không chạy, DELETE+INSERT âm thầm hạ quyền người đó — ĐÚNG lỗ hổng
// leo thang mà comment phía trên tuyên bố đã chặn "TUYỆT ĐỐI". Sửa bằng
// cách SO SÁNH tập vai trò hệ thống HIỆN TẠI của người đó với tập vai trò
// hệ thống sẽ có SAU khi lưu — actor không phải Admin thật CHỈ được lưu
// nếu 2 tập đó GIỐNG HỆT NHAU (không thêm, không bớt) — vẫn tự do thêm/bớt
// vai trò THƯỜNG khác. Cách này cũng sửa luôn 1 lỗi phụ: form "Gán vai
// trò" ở frontend LUÔN gửi lại NGUYÊN `roleIds` đang chọn (kể cả ô vai trò
// Admin đã bị ẨN khỏi giao diện với actor này) — bản ĐẦU vẫn báo lỗi 403
// SAI dù actor không hề đụng tới phần vai trò Admin, chỉ thêm/bớt vai trò
// thường của người đó.
router.put('/:id/roles', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { roleIds = [] } = req.body || {};
    const pool = await getPool('RP');

    let newSystemRoleIds = [];
    if (roleIds.length) {
      const checkReq = pool.request();
      const inClause = roleIds.map((id, i) => { checkReq.input(`r${i}`, sql.Int, id); return `@r${i}`; }).join(', ');
      const systemRoleResult = await checkReq.query(`SELECT Id FROM app.Roles WHERE Id IN (${inClause}) AND IsSystemRole = 1`);
      newSystemRoleIds = systemRoleResult.recordset.map(r => r.Id);
    }

    if (!req.userContext.isSystemRole) {
      const currentSystemResult = await pool.request().input('id', sql.Int, req.params.id).query(`
        SELECT r.Id FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id
        WHERE ur.UserId = @id AND r.IsSystemRole = 1
      `);
      const currentSystemRoleIds = currentSystemResult.recordset.map(r => r.Id);
      const sameSystemRoles = currentSystemRoleIds.length === newSystemRoleIds.length
        && currentSystemRoleIds.every(id => newSystemRoleIds.includes(id));
      if (!sameSystemRoles) {
        return res.status(403).json({ error: 'Chỉ vai trò Admin (hệ thống) mới thêm/bớt được vai trò Quản trị hệ thống' });
      }
    } else if (newSystemRoleIds.length) {
      const authSourceCheck = await pool.request().input('id', sql.Int, req.params.id)
        .query('SELECT AuthSource FROM app.Users WHERE Id = @id');
      if (authSourceCheck.recordset[0]?.AuthSource !== 'local') {
        return res.status(400).json({ error: 'Vai trò Admin (hệ thống) chỉ gán được cho tài khoản xác thực local — đổi "Nguồn xác thực" sang Local (kèm đặt mật khẩu) trước' });
      }
    }

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id)
        .query('DELETE FROM app.UserRoles WHERE UserId = @id');
      for (const roleId of roleIds) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('roleId', sql.Int, roleId)
          .query('INSERT INTO app.UserRoles (UserId, RoleId) VALUES (@id, @roleId)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateUser(parseInt(req.params.id, 10));
    // Đổi vai trò -> thu hồi phiên cũ (JWT rp-server KHÔNG nhúng quyền, nhưng
    // vẫn thu hồi để nhất quán với ý định "hạ quyền có hiệu lực ngay", và
    // phòng trường hợp route nào đó chỉ check requireAuth mà quên gọi
    // getUserContext — xem lib/sessionRevocation.js).
    await revokeSessions(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_VAI_TRO', targetObject: req.params.id, description: `Gán vai trò cho người dùng #${req.params.id}: [${roleIds.join(', ')}]` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Quyền báo cáo/Dashboard CỘNG DỒN riêng của 1 người (bản 8.48, theo yêu
// cầu người dùng — xem rp-db/schema.sql app.UserReportAccess/
// app.UserDashboardGroupAccess) — CỘNG THÊM vào quyền theo Vai trò, KHÔNG
// thay thế (xem lib/permissions.js). Danh mục báo cáo/nhóm Dashboard để
// tick chọn DÙNG CHUNG với trang "Vai trò" (GET /system/roles/report-catalog,
// /system/roles/dashboard-groups-catalog — không lặp lại ở đây).
router.get('/:id/access', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const reports = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT ReportId FROM app.UserReportAccess WHERE UserId = @id');
    const dashboardGroups = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT DashboardId, GroupKey, CanView, CanExport FROM app.UserDashboardGroupAccess WHERE UserId = @id');
    res.json({
      reportIds: reports.recordset.map(r => r.ReportId),
      dashboardGroupAccess: dashboardGroups.recordset.map(r => ({
        dashboardId: r.DashboardId, groupKey: r.GroupKey, canView: !!r.CanView, canExport: !!r.CanExport
      }))
    });
  } catch (err) { next(err); }
});

// Ma trận phân quyền báo cáo THEO NGƯỜI DÙNG (bản 8.94, mirror
// routes/roles.js GET /access-matrix) — TOÀN BỘ Người dùng × Báo cáo +
// quyền RIÊNG hiện có (app.UserReportAccess, CỘNG DỒN vào quyền theo Vai
// trò, KHÔNG thay thế) trong 1 lần gọi, cho giao diện "Ma trận phân quyền"
// > tab "Theo Người dùng". Lưu vẫn dùng LẠI PUT /:id/report-access đã có.
router.get('/access-matrix', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const { users, reports, access } = await loadAccessMatrixData(pool);
    const accessByUser = {};
    for (const row of access) {
      (accessByUser[row.UserId] ||= []).push(row.ReportId);
    }
    res.json({
      users: users.map(u => ({ id: u.Id, username: u.Username, fullName: u.FullName })),
      reports: reports.map(r => ({ reportId: r.ReportId, title: r.Title, domain: r.Domain || '' })),
      access: accessByUser
    });
  } catch (err) { next(err); }
});

// Xuất Excel ma trận quyền báo cáo riêng (bản mới, theo yêu cầu người dùng —
// tab "Theo Người dùng (quyền riêng)" ở PermissionMatrixPage.jsx) — file này
// CŨNG CHÍNH LÀ file mẫu nhập lại (đã điền sẵn trạng thái hiện tại), không
// có endpoint mẫu trống riêng. Chỉ cần quyền xem menu 'system-permissions'
// (giống GET /access-matrix ở trên — thao tác ĐỌC, không ghi gì).
//
// POST (không phải GET dù đây là đọc thuần) — rp-user/src/lib/api.js:
// downloadFile() luôn gửi POST (khớp quy ước các trang xuất file khác của
// rp-user, vd routes/departmentStoreMapping.js:/export) — ĐÂY LÀ ĐIỂM KHÁC
// SO VỚI SPEC BAN ĐẦU (ghi "GET /system/users/access-matrix/export"), đổi
// sang POST để tái dùng ĐÚNG helper downloadFile() đã có sẵn ở frontend
// thay vì viết thêm 1 cơ chế tải file khác chỉ cho riêng route này.
router.post('/access-matrix/export', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const { users, reports, access } = await loadAccessMatrixData(pool);

    // 2 báo cáo trùng Title -> không phân biệt được cột nào ứng với báo cáo
    // nào khi NHẬP LẠI (import-preview khớp theo đúng Title, cũng tự chặn
    // lại bằng ĐÚNG hàm findDuplicateTitles() này — xem lib/accessMatrixImport.js)
    // — chặn sớm ở đây, báo rõ tên trùng, không âm thầm sinh file mẫu không
    // dùng lại được.
    const duplicateTitles = findDuplicateTitles(reports.map(r => ({ title: r.Title })));
    if (duplicateTitles.length) {
      return res.status(400).json({
        error: `Có báo cáo trùng tên trong danh mục, không xuất được file ma trận (trùng tên gây nhầm lẫn khi nhập lại): ${duplicateTitles.join(', ')}`
      });
    }

    const accessByUserId = {};
    for (const row of access) (accessByUserId[row.UserId] ||= new Set()).add(row.ReportId);

    const buffer = await buildAccessMatrixExportFile(users, reports, accessByUserId);
    res.attachment('ma-tran-phan-quyen-bao-cao.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (err) { next(err); }
});

// Xem trước file nhập lại (KHÔNG ghi DB) — chỉ cần quyền xem menu
// 'system-permissions', giống route export ở trên (đọc thuần/parse file,
// chưa đụng gì tới quyền thật của ai).
router.post('/access-matrix/import-preview', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    // guardZipBombSize() đã chạy LẠI ngay trong parseAccessMatrixImportFile()
    // (lib/accessMatrixImport.js) — không cần gọi trùng ở đây, try/catch
    // dưới khi gọi hàm đó đã bắt đúng lỗi này rồi (review phát hiện: gọi 2
    // lần cùng 1 buffer/cùng ngưỡng chỉ tốn CPU quét ZIP vô ích).

    const pool = await getPool('RP');
    const reportsResult = await pool.request().query('SELECT ReportId, Title FROM app.ReportCatalog');
    const reportCatalog = reportsResult.recordset.map(r => ({ reportId: r.ReportId, title: r.Title }));

    let parsed;
    try {
      parsed = await parseAccessMatrixImportFile(req.file.buffer, reportCatalog);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rows, unknownColumns, rowErrors } = parsed;

    // FullName TRONG FILE chỉ mang tính thông tin (cột "Họ tên") — khớp
    // người dùng LUÔN theo Username, FullName hiển thị lại ở đây LÀ GIÁ TRỊ
    // THẬT đang có trong app.Users (không phải giá trị đọc từ file), theo
    // đúng yêu cầu "Họ tên NEVER used for matching".
    const usersResult = await pool.request().query('SELECT Id, Username, FullName FROM app.Users');
    const userByUsername = new Map(usersResult.recordset.map(u => [u.Username, u]));

    const resultRows = rows.map(row => {
      const user = userByUsername.get(row.username);
      return {
        username: row.username,
        fullName: user ? user.FullName : null,
        matched: !!user,
        reportIds: row.reportIds,
        userId: user ? user.Id : null
      };
    });

    res.json({ reportColumns: reportCatalog, unknownColumns, rowErrors, rows: resultRows });
  } catch (err) { next(err); }
});

// Áp dụng thật (ghi DB) — bản hàng loạt của ĐÚNG PUT /:id/report-access ở
// dưới, CÙNG mức requireAccountManagerActor (bản 12.31, THAY
// requireSystemRoleActor cũ). CÙNG kiểu chặn "không cho cái mình không
// sở hữu" — xem lý do đầy đủ ở chú thích PUT /:id/report-access, không
// lặp lại ở đây — nhưng ở ĐÂY lọc ÂM THẦM bớt `reportIds` KHÔNG thuộc
// quyền của actor (thay vì chặn hẳn cả dòng) — mirror đúng tinh thần
// "tốt nhất có thể" đã dùng ở các route hàng loạt khác trong file này
// (vd bulk-activate/apply lọc bớt Id thay vì chặn cả lượt).
router.post('/access-matrix/import-apply', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { entries = [] } = req.body || {};
    const pool = await getPool('RP');
    const actorReportIds = req.userContext.isSystemRole ? null : req.userContext.reportIds;
    let applied = 0;
    const failed = [];

    const candidateIds = entries
      .map(entry => parseInt(entry?.userId, 10))
      .filter(id => Number.isInteger(id));
    // Re-check NGAY TẠI LÚC ÁP DỤNG — không tin nguyên trạng thái "matched"
    // client gửi lên (có thể user đã bị xoá/đổi giữa lúc xem preview và lúc
    // bấm xác nhận) — gom 1 câu SELECT ... WHERE Id IN (...) thay vì 1 lượt
    // riêng cho từng entry (review phát hiện: tới MAX_IMPORT_ROWS=2000 lượt
    // round-trip riêng lẻ chỉ để kiểm tra tồn tại, trong khi mỗi người dùng
    // vẫn cần 1 giao dịch replaceUserReportAccess() RIÊNG ở dưới vì dữ liệu
    // reportIds khác nhau theo từng người — không gộp được phần ghi, chỉ gộp
    // được phần kiểm tra tồn tại).
    const existingIds = new Set();
    if (candidateIds.length) {
      const checkReq = pool.request();
      const inClause = candidateIds.map((id, i) => { checkReq.input(`id${i}`, sql.Int, id); return `@id${i}`; }).join(', ');
      const existingResult = await checkReq.query(`SELECT Id FROM app.Users WHERE Id IN (${inClause})`);
      for (const row of existingResult.recordset) existingIds.add(row.Id);
    }

    // SỬA LỖI THẬT phát hiện qua review độc lập — bản ĐẦU LỌC ÂM THẦM bớt
    // `reportIds` không thuộc quyền actor trước khi REPLACE toàn bộ (giống
    // hệt cách bulk-activate lọc bớt Id ở trên) — NHƯNG route này là THAY
    // THẾ TOÀN BỘ danh sách (DELETE-rồi-INSERT, xem replaceUserReportAccess()),
    // KHÁC bulk-activate chỉ SET IsActive=1: nếu file Excel xuất ra từ
    // /access-matrix/export (liệt kê MỌI báo cáo, không lọc theo quyền
    // actor) vẫn còn tick sẵn 1 báo cáo người dùng ĐÃ ĐƯỢC Admin thật cấp
    // từ trước (actor không hề đụng tới, chỉ sửa báo cáo khác), lọc bớt sẽ
    // ÂM THẦM THU HỒI đúng báo cáo đó — actor không hề biết mình vừa xoá
    // mất quyền của người khác. Sửa ĐÚNG, mirror PUT /:id/report-access ở
    // trên: so ĐÚNG phần THAY ĐỔI (thêm/bớt) so với báo cáo người dùng
    // ĐANG CÓ SẴN trong CSDL — nếu phần thay đổi đó KHÔNG thuộc quyền
    // actor, BỎ QUA HẲN dòng đó (không áp dụng gì, báo lỗi rõ trong
    // `failed`) thay vì áp dụng 1 phần sai ý.
    let currentByUserId = new Map();
    if (existingIds.size && !req.userContext.isSystemRole) {
      const curReq = pool.request();
      const curInClause = [...existingIds].map((id, i) => { curReq.input(`cu${i}`, sql.Int, id); return `@cu${i}`; }).join(', ');
      const curResult = await curReq.query(`SELECT UserId, ReportId FROM app.UserReportAccess WHERE UserId IN (${curInClause})`);
      for (const row of curResult.recordset) {
        if (!currentByUserId.has(row.UserId)) currentByUserId.set(row.UserId, new Set());
        currentByUserId.get(row.UserId).add(row.ReportId);
      }
    }

    for (const entry of entries) {
      const userId = parseInt(entry?.userId, 10);
      if (!Number.isInteger(userId)) { failed.push({ userId: entry?.userId ?? null, error: 'userId không hợp lệ' }); continue; }
      if (!existingIds.has(userId)) { failed.push({ userId, error: 'Người dùng không còn tồn tại' }); continue; }
      const reportIds = Array.isArray(entry.reportIds) ? entry.reportIds : [];
      if (actorReportIds) {
        const currentIds = currentByUserId.get(userId) || new Set();
        const newIds = new Set(reportIds);
        const changed = [...currentIds].filter(id => !newIds.has(id))
          .concat([...newIds].filter(id => !currentIds.has(id)));
        const notOwned = changed.filter(id => !actorReportIds.has(id));
        if (notOwned.length) {
          failed.push({ userId, error: `Chỉ thêm/bớt được báo cáo thuộc quyền của bạn — không có quyền với: ${notOwned.join(', ')}` });
          continue;
        }
      }
      try {
        await replaceUserReportAccess(pool, userId, reportIds);
        invalidateUser(userId);
        applied++;
      } catch (err) {
        failed.push({ userId, error: err.message });
      }
    }
    await logAction(req, {
      module: 'Phân quyền', actionType: 'NHAP_MA_TRAN_QUYEN_BAO_CAO',
      description: `Nhập Excel ma trận quyền báo cáo riêng: áp dụng cho ${applied} người dùng`
    });
    res.json({ applied, failed });
  } catch (err) { next(err); }
});

// Cấp quyền riêng (vượt qua giới hạn vai trò của chính người đó) —
// requireAccountManagerActor (bản 12.31, THAY requireSystemRoleActor cũ,
// theo yêu cầu người dùng: mở rộng "quyền hẹp" CanManageUserAccounts sang
// CHO PHÉP gán quyền XEM BÁO CÁO riêng từng người).
//
// SỬA LỖI THẬT phát hiện qua review độc lập (2 VÒNG):
//   Vòng 1: route này KHÔNG giới hạn `reportIds` theo BẤT KỲ điều kiện nào
//     (mirror ĐÚNG hành vi gốc, đặc tả ngay tên route "vượt qua giới hạn
//     vai trò" — Admin hệ thống thật ĐƯỢC PHÉP cấp MỌI báo cáo). Mở route
//     này cho actor KHÔNG phải Admin thật mà không giới hạn gì sẽ phá vỡ
//     đúng tinh thần "hẹp" — actor có thể tự cấp cho MÌNH (hoặc ai đó)
//     quyền xem BẤT KỲ báo cáo nhạy cảm nào (vd báo cáo riêng Lãnh đạo Tập
//     đoàn), dù actor CHƯA từng được cấp xem báo cáo đó.
//   Vòng 2: bản sửa lần 1 so SAI đối tượng — kiểm tra TOÀN BỘ `reportIds`
//     GỬI LÊN (gồm cả báo cáo đã có sẵn, KHÔNG đổi) phải nằm trong quyền
//     actor, trong khi form "Gán quyền riêng" ở frontend LUÔN gửi lại
//     NGUYÊN danh sách đang chọn (kể cả báo cáo người dùng này ĐÃ ĐƯỢC
//     Admin thật cấp từ trước, actor không hề đụng tới) — route CHẶN NHẦM
//     toàn bộ lượt lưu dù actor chỉ thêm 1 báo cáo THUỘC quyền mình, hệt
//     lỗi đã sửa ở PUT /:id/roles phía trên. Sửa ĐÚNG: so sánh phần THAY
//     ĐỔI THẬT SỰ (thêm MỚI hoặc GỠ BỎ so với báo cáo người dùng ĐANG CÓ
//     SẴN trong CSDL) — actor không phải Admin thật CHỈ cần phần THAY ĐỔI
//     đó nằm trong quyền xem của CHÍNH actor, báo cáo khác GIỮ NGUYÊN
//     (không đổi) được phép đi qua dù actor không sở hữu.
router.put('/:id/report-access', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { reportIds = [] } = req.body || {};
    const pool = await getPool('RP');

    if (!req.userContext.isSystemRole) {
      const currentResult = await pool.request().input('id', sql.Int, req.params.id)
        .query('SELECT ReportId FROM app.UserReportAccess WHERE UserId = @id');
      const currentIds = new Set(currentResult.recordset.map(r => r.ReportId));
      const newIds = new Set(reportIds);
      const changed = [...currentIds].filter(id => !newIds.has(id))
        .concat([...newIds].filter(id => !currentIds.has(id)));
      const notOwned = changed.filter(id => !req.userContext.reportIds.has(id));
      if (notOwned.length) {
        return res.status(403).json({ error: `Bạn chỉ thêm/bớt được báo cáo mà chính mình đang có quyền xem — không có quyền với: ${notOwned.join(', ')}` });
      }
    }

    await replaceUserReportAccess(pool, req.params.id, reportIds);
    invalidateUser(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_BAO_CAO_CA_NHAN', targetObject: req.params.id, description: `Cập nhật quyền báo cáo riêng của người dùng #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.put('/:id/dashboard-group-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { entries = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.UserDashboardGroupAccess WHERE UserId = @id');
      for (const entry of entries) {
        if (!entry?.dashboardId || !entry?.groupKey || (!entry.canView && !entry.canExport)) continue;
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('dashboardId', sql.VarChar(80), entry.dashboardId)
          .input('groupKey', sql.VarChar(80), entry.groupKey)
          .input('canView', sql.Bit, entry.canView ? 1 : 0)
          .input('canExport', sql.Bit, entry.canExport ? 1 : 0)
          .query(`
            INSERT INTO app.UserDashboardGroupAccess (UserId, DashboardId, GroupKey, CanView, CanExport)
            VALUES (@id, @dashboardId, @groupKey, @canView, @canExport)
          `);
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateUser(parseInt(req.params.id, 10));
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_DASHBOARD_CA_NHAN', targetObject: req.params.id, description: `Cập nhật quyền Dashboard riêng của người dùng #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Đặt lại 2FA" — 1 Admin gỡ 2FA giúp Admin KHÁC bị mất thiết bị/cần khôi
// phục (xem lib/twoFactor.js). Xoá sạch secret + mã khôi phục cũ — lần đăng
// nhập kế tiếp của tài khoản đó bị bắt đăng ký 2FA lại từ đầu trước khi vào
// được gì khác (2FA vẫn BẮT BUỘC, không phải "tắt hẳn"). Thao tác NHẠY CẢM
// (bỏ lớp bảo vệ thứ 2 của người khác) — LUÔN ghi audit log rõ ai gỡ cho ai.
router.post('/:id/reset-2fa', requireSystemRoleActor, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const targetContext = await getUserContext(targetId);
    if (!targetContext) return res.status(404).json({ error: 'Không tìm thấy người dùng' });
    if (!targetContext.isSystemRole) return res.status(400).json({ error: '2FA chỉ áp dụng cho vai trò Admin' });

    const pool = await getPool('RP');
    await pool.request().input('id', sql.Int, targetId)
      .query('UPDATE app.Users SET TwoFactorEnabled = 0, TwoFactorSecretEncrypted = NULL, TwoFactorEnrolledAt = NULL WHERE Id = @id');
    await pool.request().input('id', sql.Int, targetId)
      .query('DELETE FROM app.UserTwoFactorRecoveryCodes WHERE UserId = @id');
    // Gỡ 2FA -> thu hồi NGAY phiên đăng nhập cũ (xem lib/sessionRevocation.js).
    await revokeSessions(targetId);

    await logAction(req, {
      module: 'Phân quyền', actionType: 'DAT_LAI_2FA', targetObject: req.params.id,
      description: `Đặt lại 2FA cho người dùng "${targetContext.username}" (#${targetId}) — lần đăng nhập kế tiếp phải đăng ký lại`
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Đổi "Nguồn xác thực" của MỘT tài khoản — THAO TÁC NHẠY CẢM (quyết định
// mật khẩu của account đó do ai xác thực), chỉ Admin hệ thống thật (không
// phải chỉ có menu 'system-permissions' qua RoleMenuAccess) mới làm được,
// giống reset-2fa. 'hcrcWorkspace' -> 'local': password BẮT BUỘC nếu account
// chưa có PasswordHash nào (account tạo qua "Đồng bộ tài khoản" luôn NULL) —
// không thì đổi xong không đăng nhập được bằng cách nào. Chặn đổi sang
// 'hcrcWorkspace' nếu account đang giữ vai trò Admin (xem lib/auth.js).
router.put('/:id/auth-source', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { authSource, password } = req.body || {};
    if (!['local', 'hcrcWorkspace'].includes(authSource)) {
      return res.status(400).json({ error: 'authSource phải là "local" hoặc "hcrcWorkspace"' });
    }
    const targetId = parseInt(req.params.id, 10);
    const pool = await getPool('RP');
    const existing = await pool.request().input('id', sql.Int, targetId)
      .query('SELECT PasswordHash FROM app.Users WHERE Id = @id');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy người dùng' });

    if (authSource === 'hcrcWorkspace') {
      // Tra TRỰC TIẾP vai trò đang giữ (KHÔNG qua getUserContext()) — hàm đó
      // trả về null cho tài khoản ĐANG BỊ KHOÁ (IsActive=0, xem
      // lib/permissions.js), nên nếu dùng ở đây, 1 tài khoản Admin (hệ
      // thống) đang bị khoá TẠM THỜI sẽ lọt qua guard này (review phát hiện
      // khi mirror sang etl) — đổi AuthSource sang hcrcWorkspace ngay cả khi
      // đang giữ vai trò Admin, tới lúc mở khoá lại sẽ không đăng nhập được
      // nếu username không khớp/không có trong HCRC Workspace, vi phạm đúng
      // bất biến "vai trò Admin luôn AuthSource='local'".
      const systemRoleCheck = await pool.request().input('id', sql.Int, targetId).query(`
        SELECT COUNT(*) AS Cnt FROM app.UserRoles ur JOIN app.Roles r ON r.Id = ur.RoleId
        WHERE ur.UserId = @id AND r.IsSystemRole = 1
      `);
      if (systemRoleCheck.recordset[0].Cnt > 0) {
        return res.status(400).json({ error: 'Tài khoản đang giữ vai trò Admin (hệ thống) — gỡ vai trò Admin trước khi chuyển sang xác thực HCRC Workspace' });
      }
      await pool.request().input('id', sql.Int, targetId)
        .query("UPDATE app.Users SET AuthSource = 'hcrcWorkspace' WHERE Id = @id");
    } else {
      if (!password && !existing.recordset[0].PasswordHash) {
        return res.status(400).json({ error: 'Tài khoản chưa có mật khẩu local nào — nhập mật khẩu khi chuyển sang xác thực Local' });
      }
      const request = pool.request().input('id', sql.Int, targetId);
      if (password) {
        request.input('passwordHash', sql.NVarChar(200), await bcrypt.hash(password, 10));
        await request.query("UPDATE app.Users SET AuthSource = 'local', PasswordHash = @passwordHash WHERE Id = @id");
      } else {
        await request.query("UPDATE app.Users SET AuthSource = 'local' WHERE Id = @id");
      }
    }

    invalidateUser(targetId);
    // Đổi nguồn xác thực (đổi luôn mật khẩu local nếu có) -> thu hồi phiên cũ
    // (xem lib/sessionRevocation.js).
    await revokeSessions(targetId);
    await logAction(req, { module: 'Phân quyền', actionType: 'DOI_NGUON_XAC_THUC', targetObject: req.params.id, description: `Đổi nguồn xác thực người dùng #${targetId} sang "${authSource}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Xoá mật khẩu dự phòng cục bộ (bản 8.47) — thu hồi NGAY khả năng đăng nhập
// qua fallback (xem lib/auth.js:verifyCredentials()) mà KHÔNG cần đợi hết
// hạn FallbackMaxAgeDays — dùng khi 1 nhân viên nghỉ việc/bị thu hồi quyền
// ĐỘT XUẤT đúng lúc HCRC Workspace đang sập, không tin tưởng được đồng bộ
// tài khoản (POST /sync bên dưới) sẽ tự khoá kịp vì nó cũng gọi HCRC
// Workspace. requireSystemRoleActor — cùng mức nhạy cảm với reset-password.
router.post('/:id/clear-fallback-password', requireSystemRoleActor, async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    const pool = await getPool('RP');
    await pool.request().input('id', sql.Int, targetId)
      .query('UPDATE app.Users SET CachedPasswordHash = NULL, CachedPasswordHashAt = NULL WHERE Id = @id');
    await logAction(req, { module: 'Phân quyền', actionType: 'XOA_MK_DU_PHONG', targetObject: req.params.id, description: `Xoá mật khẩu dự phòng cục bộ của người dùng #${targetId}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// "Đồng bộ tài khoản" — bấm tay, KHÔNG tự chạy theo giờ (khác
// jobs/reportEmailScheduler.js) vì đây là thao tác cấp phát/thu hồi quyền
// TRUY CẬP, muốn admin chủ động biết mỗi lần có gì thay đổi (xem tổng kết
// trả về). API thật HCRC Workspace (GET /api/external/users) chỉ có
// "username" (chính là mã nhân viên — định danh duy nhất/không đổi, theo
// tài liệu HCRC Workspace) -> khớp trực tiếp theo Username trong tập
// account AuthSource='hcrcWorkspace'. Username trùng với 1 account KHÁC đã
// có (vd account AuthSource='local' như Admin) -> BỎ QUA, không tự gộp —
// admin tự xử lý tay nếu đúng là cùng 1 người. ĐỒNG BỘ CẢ Email (bản
// 10.32, theo yêu cầu người dùng — API HCRC Workspace ĐÃ bổ sung field
// "email", xem lib/hcrcWorkspaceClient.js) — giống cách xử lý fullName ở
// dưới (`item.fullName || existing.Username`), CHỈ ghi đè khi API trả về
// email KHÁC RỖNG (`item.email || existing.Email` khi cập nhật), KHÔNG tự
// xoá email admin đã nhập tay nếu lần đồng bộ này API trả rỗng/thiếu field
// cho đúng người đó. Tài khoản MỚI:
// AuthSource='hcrcWorkspace', PasswordHash=NULL, IsActive=0 (CHƯA cho phép
// kết nối — admin phải bấm "Mở khoá" tay). Tài khoản ĐÃ đồng bộ trước đó
// cập nhật FullName/Department/Position/WorkLocation/Phone/Email — KHÔNG
// đụng AuthSource/IsActive/PasswordHash (giữ nguyên lựa chọn admin đã đổi
// tay, vd đã chuyển sang local). Tài khoản đã đồng bộ trước nhưng
// LẦN NÀY không còn thấy trong danh bạ (nghỉ việc/đổi username) -> tự khoá
// (IsActive=0) — API không có field trạng thái hoạt động riêng, chỉ dựa
// vào "còn xuất hiện trong danh bạ hay không" — an toàn hơn để hở quyền
// truy cập của người đã nghỉ, ghi audit log rõ từng account bị khoá.
router.post('/sync', requireSystemRoleActor, async (req, res, next) => {
  try {
    const directory = await fetchDirectory();
    const activeItems = directory.filter(item => item && item.username);
    const seenUsernames = new Set(activeItems.map(item => item.username));

    const pool = await getPool('RP');
    const existingResult = await pool.request().query(`
      SELECT Id, Username, IsActive, FullName, Department, Position, WorkLocation, Phone, Email FROM app.Users WHERE AuthSource = 'hcrcWorkspace'
    `);
    // Danh bạ trả về RỖNG (0 người) trong khi ĐANG có tài khoản hoạt động từ
    // lần đồng bộ trước — fetchDirectory() CHỈ ném lỗi khi response không
    // phải mảng (lib/hcrcWorkspaceClient.js), KHÔNG coi mảng rỗng là lỗi
    // (review phát hiện khi mirror sang etl: 1 lần API chập chờn trả 200 kèm
    // [] thay vì lỗi thật sẽ bị vòng lặp tự khoá bên dưới hiểu nhầm là "TOÀN
    // BỘ nhân viên đã nghỉ việc", khoá hàng loạt NGAY mọi tài khoản
    // AuthSource='hcrcWorkspace' đang hoạt động trong 1 lần bấm) — từ chối
    // hẳn, không tự khoá ai, yêu cầu kiểm tra lại kết nối/cấu hình rồi thử lại.
    if (!activeItems.length && existingResult.recordset.some(r => r.IsActive)) {
      return res.status(502).json({
        error: 'Danh bạ HCRC Workspace trả về RỖNG (0 người) trong khi đang có tài khoản hoạt động từ lần đồng bộ trước — nhiều khả năng do lỗi tạm thời phía HWS, KHÔNG tự khoá hàng loạt tài khoản. Kiểm tra lại kết nối/cấu hình rồi thử lại.'
      });
    }

    const byUsername = new Map(existingResult.recordset.map(r => [r.Username, r]));
    // preExistingNonHwsUsernames — CHỈ username đã có sẵn TRƯỚC lượt đồng bộ
    // này mà KHÔNG phải AuthSource='hcrcWorkspace' (vd tài khoản local
    // "admin") — tách riêng khỏi insertedThisRun bên dưới (phát hiện qua
    // review khi mirror cơ chế này sang etl: trước đây gộp chung 1 Set
    // "usernamesInUse", khiến 2 dòng TRÙNG NHAU NGAY TRONG CHÍNH danh bạ
    // HWS vừa lấy về (không phải trùng với tài khoản local) vẫn bị báo nhầm
    // là "trùng với tài khoản đã có sẵn không phải từ HCRC Workspace" — sai
    // nguyên nhân, dễ khiến admin đi tìm nhầm hướng khi debug).
    const allUsernames = await pool.request().query('SELECT Username FROM app.Users');
    const preExistingNonHwsUsernames = new Set();
    for (const r of allUsernames.recordset) {
      if (!byUsername.has(r.Username)) preExistingNonHwsUsernames.add(r.Username);
    }
    const insertedThisRun = new Set();
    // Chỉ báo "bỏ qua" 1 LẦN cho mỗi username, dù username đó lặp lại NHIỀU
    // lần trong activeItems (review phát hiện khi mirror sang etl: không có
    // Set này, mỗi lần lặp lại đều rơi lại đúng nhánh
    // preExistingNonHwsUsernames, đẩy nhiều dòng "bỏ qua" TRÙNG Ý vào
    // `skipped`/Audit Log cho đúng 1 xung đột duy nhất).
    const reportedSkipUsernames = new Set();

    let added = 0, updated = 0;
    const skipped = [];
    for (const item of activeItems) {
      const existing = byUsername.get(item.username);
      if (existing) {
        // Giữ nguyên giá trị CŨ nếu lần đồng bộ này API trả rỗng/thiếu field
        // cho đúng người đó (review phát hiện khi mirror sang etl: trước đây
        // CHỈ Email được bảo vệ kiểu này, FullName/Department/Position/
        // WorkLocation/Phone bị XOÁ TRẮNG/thay bằng mã nhân viên trần ngay
        // khi HWS trả rỗng 1 lần — dữ liệu thật đã đồng bộ đúng trước đó mất
        // oan vì 1 lần API chập chờn) — mirror ĐÚNG cách Email đã làm. FullName
        // fallback cuối cùng là Username — CHỈ khi CẢ 2 đều rỗng (tài khoản
        // rất cũ chưa từng có FullName thật nào).
        await pool.request()
          .input('id', sql.Int, existing.Id)
          .input('fullName', sql.NVarChar(200), item.fullName || existing.FullName || existing.Username)
          .input('department', sql.NVarChar(200), item.department || existing.Department || null)
          .input('position', sql.NVarChar(200), item.position || existing.Position || null)
          .input('workLocation', sql.NVarChar(50), item.workLocation || existing.WorkLocation || null)
          .input('phone', sql.NVarChar(50), item.phone || existing.Phone || null)
          .input('email', sql.NVarChar(200), item.email || existing.Email || null)
          .query('UPDATE app.Users SET FullName = @fullName, Department = @department, Position = @position, WorkLocation = @workLocation, Phone = @phone, Email = @email, LastSyncedAt = SYSUTCDATETIME() WHERE Id = @id');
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
            INSERT INTO app.Users (Username, PasswordHash, FullName, Department, Position, WorkLocation, Phone, Email, AuthSource, IsActive, LastSyncedAt)
            VALUES (@username, NULL, @fullName, @department, @position, @workLocation, @phone, @email, 'hcrcWorkspace', 0, SYSUTCDATETIME())
          `);
        insertedThisRun.add(item.username);
        added++;
      }
    }

    const autoLocked = [];
    for (const row of existingResult.recordset) {
      if (row.IsActive && !seenUsernames.has(row.Username)) {
        await pool.request().input('id', sql.Int, row.Id).query('UPDATE app.Users SET IsActive = 0 WHERE Id = @id');
        invalidateUser(row.Id);
        autoLocked.push(row.Username);
      }
    }

    await pool.request()
      .input('added', sql.Int, added).input('updated', sql.Int, updated).input('autoLocked', sql.Int, autoLocked.length)
      .query(`
        UPDATE app.HcrcWorkspaceSettings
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
      const pool = await getPool('RP');
      await pool.request().input('error', sql.NVarChar(1000), err.message)
        .query("UPDATE app.HcrcWorkspaceSettings SET LastSyncAt = SYSUTCDATETIME(), LastSyncStatus = 'FAILED', LastSyncError = @error WHERE Id = 1")
        .catch(() => {});
      return res.status(503).json({ error: err.message });
    }
    next(err);
  }
});

// "Kích hoạt hàng loạt (Excel)" (bản mới, theo yêu cầu người dùng) — bật
// IsActive=1 cho nhiều tài khoản cùng lúc từ 1 file Excel 1 cột Username,
// chủ yếu dùng NGAY SAU "Đồng bộ tài khoản" (POST /sync ở trên — tài khoản
// mới luôn IsActive=0). Xem trước (đọc thuần, menu-access only).
router.post('/bulk-activate/preview', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    // guardZipBombSize() đã chạy LẠI ngay trong parseUsernameListFile() (lib/
    // usernameListImport.js) — không gọi trùng ở đây, xem chú thích tương tự
    // ở route /access-matrix/import-preview phía trên.

    let parsed;
    try {
      parsed = await parseUsernameListFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    const pool = await getPool('RP');
    const usersResult = await pool.request().query('SELECT Id, Username, FullName, IsActive FROM app.Users');
    const userByUsername = new Map(usersResult.recordset.map(u => [u.Username, u]));

    const rows = parsed.usernames.map(username => {
      const user = userByUsername.get(username);
      return {
        username,
        fullName: user ? user.FullName : null,
        currentlyActive: user ? !!user.IsActive : null,
        matched: !!user,
        userId: user ? user.Id : null
      };
    });
    res.json({ rows });
  } catch (err) { next(err); }
});

// Áp dụng thật — THAO TÁC NHẠY CẢM (mở quyền kết nối cho nhiều tài khoản
// cùng lúc), cùng mức requireAccountManagerActor với PUT /:id/active (bản
// 12.29 — route đơn thực sự lật IsActive hôm nay, mở rộng CHO CẢ
// CanManageUserAccounts). CHỈ set IsActive=1, KHÔNG gọi revokeSessions
// (mirror đúng toggleActive()/PUT /:id/active ở trên — revoke chỉ cần khi
// KHOÁ, không cần khi MỞ KHOÁ).
//
// SỬA LỖI THẬT phát hiện qua review độc lập (cùng lớp lỗi với PUT
// /:id/active) — actor chỉ có CanManageUserAccounts (không phải Admin
// thật) không được đụng tới trạng thái của tài khoản ĐANG GIỮ vai trò hệ
// thống, kể cả chiều MỞ (reactivate) — lọc BỎ ÂM THẦM các Id đó khỏi
// `validIds` TRƯỚC khi UPDATE (không hard-reject cả lượt — route này vốn
// đã "tốt nhất có thể" với từng dòng, giống cách Username không khớp vẫn
// bị bỏ qua, không làm hỏng cả file).
router.post('/bulk-activate/apply', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { userIds = [] } = req.body || {};
    let validIds = userIds.map(id => parseInt(id, 10)).filter(id => Number.isInteger(id));
    if (!validIds.length) return res.json({ count: 0 });

    const pool = await getPool('RP');

    if (!req.userContext.isSystemRole && validIds.length) {
      const sysReq = pool.request();
      const sysInClause = validIds.map((id, i) => { sysReq.input(`s${i}`, sql.Int, id); return `@s${i}`; }).join(', ');
      const systemUserIds = await sysReq.query(`
        SELECT DISTINCT ur.UserId FROM app.UserRoles ur JOIN app.Roles r ON ur.RoleId = r.Id
        WHERE ur.UserId IN (${sysInClause}) AND r.IsSystemRole = 1
      `);
      const excluded = new Set(systemUserIds.recordset.map(r => r.UserId));
      if (excluded.size) validIds = validIds.filter(id => !excluded.has(id));
      if (!validIds.length) return res.json({ count: 0 });
    }

    // 1 câu UPDATE ... WHERE Id IN (...) thay vì lặp UPDATE từng dòng một
    // (review phát hiện khi mirror sang etl: lặp round-trip riêng cho mỗi
    // Id, có thể lên tới MAX_IMPORT_ROWS=2000 lượt/yêu cầu, giữ slot pool
    // kết nối lâu không cần thiết) — mirror đúng mẫu inClause đã dùng ở
    // PUT /:id/roles phía trên trong CHÍNH file này.
    const request = pool.request();
    const inClause = validIds.map((id, i) => { request.input(`id${i}`, sql.Int, id); return `@id${i}`; }).join(', ');
    const result = await request.query(`UPDATE app.Users SET IsActive = 1 OUTPUT INSERTED.Id WHERE Id IN (${inClause})`);
    const count = result.recordset.length;
    for (const row of result.recordset) invalidateUser(row.Id);

    await logAction(req, { module: 'Phân quyền', actionType: 'KICH_HOAT_HANG_LOAT', description: `Kích hoạt hàng loạt qua Excel: ${count} tài khoản` });
    res.json({ count });
  } catch (err) { next(err); }
});

// "Import gán vai trò hàng loạt" (theo yêu cầu người dùng, đã yêu cầu file
// mẫu/upload cho tính năng này từ trước) — xem lib/roleAssignmentImport.js
// cho khuôn file. POST (không phải GET) để tái dùng ĐÚNG helper
// downloadFile() có sẵn ở frontend (mirror /access-matrix/export ở trên).
router.post('/bulk-assign-roles/template', async (req, res, next) => {
  try {
    const buffer = await buildRoleAssignmentTemplateFile();
    res.attachment('mau-gan-vai-tro-hang-loat.xlsx');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (err) { next(err); }
});

// Xem trước (đọc thuần, chưa ghi gì) — so khớp Username với app.Users VÀ
// Vai trò (theo Name, không phân biệt hoa/thường — người nhập có thể gõ
// khác hoa/thường so với tên lưu ở trang "Vai trò") với app.Roles, đánh dấu
// rõ dòng nào ĐÃ có sẵn vai trò đó (sẽ bỏ qua, KHÔNG gán lại) và dòng nào bị
// chặn vì vai trò hệ thống yêu cầu tài khoản Local (ĐÚNG quy tắc ở PUT
// /:id/roles phía trên — không lặp logic khác đi giữa gán lẻ và gán hàng
// loạt).
router.post('/bulk-assign-roles/preview', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    let parsed;
    try {
      parsed = await parseRoleAssignmentFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!parsed.rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file (thiếu Username hoặc Vai trò)' });

    const pool = await getPool('RP');
    const usersResult = await pool.request().query('SELECT Id, Username, FullName, AuthSource FROM app.Users');
    const userByUsername = new Map(usersResult.recordset.map(u => [u.Username, u]));
    const rolesResult = await pool.request().query('SELECT Id, Name, IsSystemRole FROM app.Roles');
    // 2 vai trò trùng Name (chỉ khác hoa/thường) -> không phân biệt được khớp
    // vào vai trò nào khi tra theo roleByNameLower bên dưới — chặn sớm, báo
    // rõ tên trùng, mirror findDuplicateTitles() ở /access-matrix/export.
    const duplicateRoleNames = findDuplicateRoleNames(rolesResult.recordset.map(r => r.Name));
    if (duplicateRoleNames.length) {
      return res.status(400).json({
        error: `Có vai trò trùng tên (không phân biệt hoa/thường), không import được an toàn — đổi tên cho khác nhau trước: ${duplicateRoleNames.join(', ')}`
      });
    }
    const roleByNameLower = new Map(rolesResult.recordset.map(r => [r.Name.toLowerCase(), r]));

    // Chỉ tra UserRoles của ĐÚNG những user có trong file (không kéo toàn bộ
    // bảng — review phát hiện, bảng này có thể rất lớn so với 1 lượt import).
    const matchedUserIds = [...new Set(parsed.rows.map(r => userByUsername.get(r.username)?.Id).filter(Boolean))];
    let currentRoleKeys = new Set();
    if (matchedUserIds.length) {
      const currentRolesReq = pool.request();
      const userInClause = matchedUserIds.map((id, i) => { currentRolesReq.input(`cu${i}`, sql.Int, id); return `@cu${i}`; }).join(', ');
      const currentRoles = await currentRolesReq.query(`SELECT UserId, RoleId FROM app.UserRoles WHERE UserId IN (${userInClause})`);
      currentRoleKeys = new Set(currentRoles.recordset.map(r => `${r.UserId}:${r.RoleId}`));
    }

    // seenInFile — cặp (userId, roleId) ĐÃ gặp ở 1 dòng TRƯỚC đó trong CHÍNH
    // file này (vd admin dán trùng 1 dòng) — route /apply đã tự khử trùng
    // loại này (seenKeys), nhưng /preview trước đây KHÔNG đánh dấu, nên số
    // "Sẽ gán thêm" hiện ở preview CAO HƠN số thật sự được áp dụng sau khi
    // bấm "Xác nhận gán" (review phát hiện) — đánh dấu NGAY ở đây để preview
    // khớp đúng với kết quả apply.
    const seenInFile = new Set();
    const rows = parsed.rows.map(({ username, roleName }) => {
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

// Áp dụng thật — THAO TÁC NHẠY CẢM (gán vai trò), CÙNG mức
// requireAccountManagerActor với PUT /:id/roles ở trên (bản 12.29, bản hàng
// loạt của CHÍNH route đó không được lỏng hơn — CÙNG kiểm tra riêng ngăn
// leo thang quyền bên dưới, xem isSystemRoleByRoleId). CỘNG DỒN (chỉ INSERT
// cặp CHƯA có, KHÔNG DELETE/thay thế vai trò cũ — khác hẳn PUT /:id/roles,
// theo đúng yêu cầu người dùng cho tính năng import này). Re-kiểm tra MỌI
// điều kiện ở server (không tin dữ liệu "willAssign" client gửi lên — phòng
// client cũ/bị sửa).
router.post('/bulk-assign-roles/apply', requireAccountManagerActor, async (req, res, next) => {
  try {
    const { pairs = [] } = req.body || {};
    // Giới hạn CÙNG mức với file upload (MAX_IMPORT_ROWS) — pairs đến từ JSON
    // thẳng từ client, không qua multer/giới hạn kích thước file như
    // /preview, nên phải tự chặn ở đây (review phát hiện: body JSON lớn vẫn
    // lọt qua giới hạn 2MB chung của express.json(), đủ chứa hàng chục nghìn
    // cặp, có thể làm câu IN (...) bên dưới vượt giới hạn tham số của SQL
    // Server).
    if (pairs.length > ROLE_ASSIGN_MAX_ROWS) {
      return res.status(400).json({ error: `Danh sách vượt giới hạn ${ROLE_ASSIGN_MAX_ROWS} cặp/lượt áp dụng — chia nhỏ rồi áp dụng nhiều lượt` });
    }
    // Number.isSafeInteger + giới hạn INT của SQL Server — parseInt() đơn
    // thuần vẫn nhận "5abc" (cắt phần rác) và số vượt phạm vi INT (tràn khi
    // bind @userId/@roleId, ném lỗi driver khó hiểu thay vì bỏ qua gọn cặp
    // đó) — review phát hiện.
    const SQL_INT_MAX = 2147483647;
    const validPairs = pairs
      .map(p => ({ userId: parseInt(p?.userId, 10), roleId: parseInt(p?.roleId, 10) }))
      .filter(p => Number.isInteger(p.userId) && Number.isInteger(p.roleId)
        && p.userId > 0 && p.userId <= SQL_INT_MAX && p.roleId > 0 && p.roleId <= SQL_INT_MAX);
    if (!validPairs.length) return res.json({ count: 0 });

    const pool = await getPool('RP');
    const userIds = [...new Set(validPairs.map(p => p.userId))];
    const usersReq = pool.request();
    const userInClause = userIds.map((id, i) => { usersReq.input(`u${i}`, sql.Int, id); return `@u${i}`; }).join(', ');
    const usersResult = await usersReq.query(`SELECT Id, AuthSource FROM app.Users WHERE Id IN (${userInClause})`);
    const authSourceByUserId = new Map(usersResult.recordset.map(u => [u.Id, u.AuthSource]));

    const roleIds = [...new Set(validPairs.map(p => p.roleId))];
    const rolesReq = pool.request();
    const roleInClause = roleIds.map((id, i) => { rolesReq.input(`r${i}`, sql.Int, id); return `@r${i}`; }).join(', ');
    const rolesResult = await rolesReq.query(`SELECT Id, IsSystemRole FROM app.Roles WHERE Id IN (${roleInClause})`);
    const isSystemRoleByRoleId = new Map(rolesResult.recordset.map(r => [r.Id, !!r.IsSystemRole]));

    // Ngăn leo thang quyền (bản 12.29, theo yêu cầu người dùng) — actor CHỈ
    // có CanManageUserAccounts (không phải Admin hệ thống thật,
    // req.userContext do requireMenuAccess ở đầu file set sẵn) TUYỆT ĐỐI
    // không gán được vai trò Admin hệ thống qua import hàng loạt — chặn
    // TOÀN BỘ lượt áp dụng NGAY ở đây, TRƯỚC khi ghi bất kỳ cặp nào trong
    // file (không áp dụng 1 phần rồi mới phát hiện phần còn lại bị chặn).
    if (!req.userContext.isSystemRole && validPairs.some(p => isSystemRoleByRoleId.get(p.roleId))) {
      return res.status(403).json({ error: 'Chỉ vai trò Admin (hệ thống) mới gán được vai trò Quản trị hệ thống' });
    }

    // Chỉ tra UserRoles của ĐÚNG userIds liên quan (không kéo toàn bộ bảng —
    // review phát hiện, mirror tối ưu tương tự ở /preview phía trên).
    const existingReq = pool.request();
    const existingInClause = userIds.map((id, i) => { existingReq.input(`eu${i}`, sql.Int, id); return `@eu${i}`; }).join(', ');
    const existingResult = await existingReq.query(`SELECT UserId, RoleId FROM app.UserRoles WHERE UserId IN (${existingInClause})`);

    // seenKeys bắt đầu từ các cặp ĐÃ có sẵn trong DB, rồi CẬP NHẬT DẦN ngay
    // trong lúc duyệt validPairs — chặn CẢ 2 trường hợp trùng: (1) cặp đã có
    // sẵn trong DB (existingResult), VÀ (2) file/client gửi TRÙNG LẶP cùng 1
    // cặp nhiều lần trong CHÍNH lượt này (review phát hiện lỗi thật: thiếu vế
    // (2) trước đây khiến INSERT thứ 2 của cùng 1 cặp đụng UNIQUE constraint
    // PK_UserRoles, ném lỗi giữa transaction, làm ROLLBACK TOÀN BỘ lượt kể cả
    // các cặp hợp lệ khác — "mỗi dòng 1 username" của file gốc không hề loại
    // trùng, xem lib/roleAssignmentImport.js).
    const seenKeys = new Set(existingResult.recordset.map(r => `${r.UserId}:${r.RoleId}`));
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
          .query('INSERT INTO app.UserRoles (UserId, RoleId) VALUES (@userId, @roleId)');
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
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_VAI_TRO_HANG_LOAT', description: `Gán vai trò hàng loạt qua Excel: ${toInsert.length} cặp người dùng-vai trò` });
    res.json({ count: toInsert.length });
  } catch (err) { next(err); }
});

module.exports = router;
