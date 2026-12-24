// routes/roles.js — Trang "Phân quyền" > vai trò: CRUD Roles + gán 2 lớp
// quyền (RoleMenuAccess, RoleReportAccess — xem tài liệu kiến trúc, mục 03).
// Vai trò IsSystemRole=1 (Admin) không sửa/xoá được qua route này — luôn đủ
// quyền theo thiết kế, không cần và không nên chỉnh tay.
const express = require('express');
const { sql, getPool } = require('../db');
const { requireAuth, requireMenuAccess, requireSystemRoleActor } = require('../lib/auth');
const { invalidateAll } = require('../lib/permissions');
const { logAction } = require('../lib/auditLog');
const { MARKER_DOMAIN } = require('../lib/snapshotDay');

const router = express.Router();
router.use(requireAuth, requireMenuAccess('system-permissions'));

async function assertNotSystemRole(pool, roleId, res) {
  const result = await pool.request().input('id', sql.Int, roleId).query('SELECT IsSystemRole FROM app.Roles WHERE Id = @id');
  if (!result.recordset.length) {
    res.status(404).json({ error: 'Không tìm thấy vai trò' });
    return false;
  }
  if (result.recordset[0].IsSystemRole) {
    res.status(400).json({ error: 'Không thể sửa vai trò hệ thống' });
    return false;
  }
  return true;
}

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query('SELECT Id, Code, Name, IsSystemRole, CanManageUserAccounts FROM app.Roles ORDER BY Name');
    // CanManageUserAccounts (bản 12.29) — map thành field camelCase riêng,
    // GIỮ NGUYÊN các cột PascalCase khác (mirror cách FE đang đọc r.IsSystemRole
    // thẳng trực tiếp ở RolesPage.jsx) để không phải sửa lại mọi chỗ FE đang
    // đọc theo PascalCase hiện có.
    res.json(result.recordset.map(r => ({ ...r, canManageUserAccounts: !!r.CanManageUserAccounts })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { code, name } = req.body || {};
    if (!code || !name) return res.status(400).json({ error: 'Thiếu code/name' });
    const pool = await getPool('RP');
    const result = await pool.request()
      // sql.NVarChar (bản 11.85, LỖI THẬT — "Mã" vai trò cho nhập tự do,
      // có thể chứa chữ có dấu tiếng Việt, bị VarChar cắt thành "?") — cột
      // app.Roles.Code cũng đã đổi NVARCHAR (rp-db/schema.sql).
      .input('code', sql.NVarChar(50), code)
      .input('name', sql.NVarChar(200), name)
      .query('INSERT INTO app.Roles (Code, Name) OUTPUT INSERTED.Id VALUES (@code, @name)');
    await logAction(req, { module: 'Phân quyền', actionType: 'TAO_VAI_TRO', targetObject: code, description: `Tạo vai trò "${name}" (${code})` });
    res.status(201).json({ id: result.recordset[0].Id });
  } catch (err) {
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Mã vai trò đã tồn tại' });
    next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    if (!(await assertNotSystemRole(pool, req.params.id, res))) return;
    const { name } = req.body || {};
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), name)
      .query('UPDATE app.Roles SET Name = @name WHERE Id = @id');
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'SUA_VAI_TRO', targetObject: req.params.id, description: `Cập nhật vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    if (!(await assertNotSystemRole(pool, req.params.id, res))) return;
    await pool.request().input('id', sql.Int, req.params.id).query('DELETE FROM app.Roles WHERE Id = @id');
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'XOA_VAI_TRO', targetObject: req.params.id, description: `Xoá vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Cấp/thu "quyền hẹp" CanManageUserAccounts cho 1 vai trò (bản 12.29, theo
// yêu cầu người dùng 06/12/2026) — CHỈ Admin hệ thống thật mới CẤP quyền
// này cho vai trò khác (requireSystemRoleActor, không phải
// requireAccountManagerActor — quyền này KHÔNG được tự cấp/lan truyền cho
// nhau, ngăn leo thang quyền NGAY TỪ BƯỚC cấp quyền, trước cả khi dùng
// quyền). assertNotSystemRole() chặn bật/tắt cờ này trên CHÍNH vai trò Admin
// hệ thống — vô nghĩa, vai trò đó đã có mọi quyền (mirror các route
// menu-access/report-access/... khác trong file).
router.put('/:id/account-manager', requireSystemRoleActor, async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    if (!(await assertNotSystemRole(pool, req.params.id, res))) return;
    const { canManageUserAccounts } = req.body || {};
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('v', sql.Bit, canManageUserAccounts ? 1 : 0)
      .query('UPDATE app.Roles SET CanManageUserAccounts = @v WHERE Id = @id');
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_QUAN_LY_TAI_KHOAN', targetObject: req.params.id, description: `${canManageUserAccounts ? 'Cấp' : 'Thu'} quyền kích hoạt tài khoản + gán vai trò thường cho vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Quyền hiện có của một vai trò — dùng để tô sẵn checkbox trên giao diện.
router.get('/:id/access', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const menu = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT MenuItemId FROM app.RoleMenuAccess WHERE RoleId = @id');
    const reports = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT ReportId FROM app.RoleReportAccess WHERE RoleId = @id');
    const domains = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT Domain FROM app.RoleDomainAccess WHERE RoleId = @id');
    const dashboardGroups = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT DashboardId, GroupKey, CanView, CanExport FROM app.RoleDashboardGroupAccess WHERE RoleId = @id');
    res.json({
      menuItemIds: menu.recordset.map(r => r.MenuItemId),
      reportIds: reports.recordset.map(r => r.ReportId),
      domains: domains.recordset.map(r => r.Domain),
      dashboardGroupAccess: dashboardGroups.recordset.map(r => ({
        dashboardId: r.DashboardId, groupKey: r.GroupKey, canView: !!r.CanView, canExport: !!r.CanExport
      }))
    });
  } catch (err) { next(err); }
});

// Toàn bộ "nhóm" (tile.group/groupLabel/groupIcon, bản 8.42) đang có trên
// MỌI dashboard — nguồn liệt kê cho checkbox "Dashboard được xem (theo
// nhóm)" bên dưới. Nhóm sống trong DefinitionJson.tiles (không phải bảng
// danh mục riêng) nên phải ĐỌC + QUÉT JSON của từng dashboard ở đây, không
// SELECT thẳng được như report-catalog/domains-catalog bên dưới.
router.get('/dashboard-groups-catalog', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query('SELECT DashboardId, Title, DefinitionJson FROM app.Dashboards WHERE IsActive = 1');
    const groups = [];
    const seen = new Set();
    for (const row of result.recordset) {
      let definition;
      try { definition = JSON.parse(row.DefinitionJson); } catch { continue; }
      for (const tile of definition.tiles || []) {
        if (!tile.group) continue;
        const dedupeKey = `${row.DashboardId}::${tile.group}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        groups.push({
          dashboardId: row.DashboardId, dashboardTitle: row.Title,
          groupKey: tile.group, groupLabel: tile.groupLabel || tile.group, groupIcon: tile.groupIcon || ''
        });
      }
    }
    res.json(groups);
  } catch (err) { next(err); }
});

// Danh sách báo cáo (chỉ ReportId+Title) CHO MỤC ĐÍCH TICK CHỌN ở màn "Gán
// quyền" bên dưới — route RIÊNG, chỉ cần menu 'system-permissions' (đang bảo
// vệ chính trang Vai trò), KHÔNG dùng chung GET /system/report-catalog
// (routes/reportCatalog.js — đòi thêm menu 'system-report-catalog' để quản
// trị danh mục báo cáo, mục đích khác hẳn). Thiếu route riêng này trước đây
// khiến 1 vai trò được giao đúng CHỦ ĐÍCH "chỉ quản lý Phân quyền, không cần
// là Admin hệ thống" (xem lib/auth.js:264-274) không tải được danh sách báo
// cáo để tick — mirror đúng cách domains-catalog bên dưới đã làm.
// THÊM MenuCode/MenuLabel/MenuSortOrder (bản 11.53, theo yêu cầu người
// dùng — "trong phần quyền bc này chia ra các bc đúng như trong các mục bc
// hiện có") — JOIN app.MenuItems (CÙNG bảng/cấu trúc đang dùng để vẽ tab
// "Báo cáo kinh doanh"/"Báo cáo vận hành"/"Báo cáo Mua hàng"/"Báo cáo
// MKT" ở rp-user:ReportsPage.jsx + routes/reports.js) để FE nhóm checkbox
// "Báo cáo được chạy" theo ĐÚNG mục báo cáo thật (KHÔNG hardcode tên nhóm
// ở FE — group theo MenuLabel thật, tự động đúng cả khi thêm mục menu mới
// sau này, kể cả nhóm "Hệ thống"/Quản trị nếu sau này có báo cáo gán vào
// đó). Sắp xếp theo SortOrder của menu rồi mới tới Title — ĐÚNG thứ tự tab
// thật đang hiển thị cho người dùng cuối.
router.get('/report-catalog', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query(`
      SELECT c.ReportId, c.Title, m.Code AS MenuCode, m.Label AS MenuLabel, m.SortOrder AS MenuSortOrder
      FROM app.ReportCatalog c
      JOIN app.MenuItems m ON c.MenuItemId = m.Id
      ORDER BY m.SortOrder, c.Title
    `);
    res.json(result.recordset);
  } catch (err) { next(err); }
});

// Toàn bộ Domain THẬT đang có trong Data Warehouse — nguồn liệt kê cho
// checkbox "Báo cáo tự do" bên dưới (KHÁC app.ReportCatalog.Domain, chỉ là
// nhãn mô tả — đây đọc thẳng dwh.ReportFacts, đúng Domain có thể tự khám
// phá được).
router.get('/domains-catalog', async (req, res, next) => {
  try {
    const dwhPool = await getPool('DWH');
    const result = await dwhPool.request().query('SELECT DISTINCT Domain FROM dwh.ReportFacts ORDER BY Domain');
    res.json(result.recordset.map(r => r.Domain).filter(d => d !== MARKER_DOMAIN)); // mốc nội bộ, không phải số liệu
  } catch (err) { next(err); }
});

// Cấp quyền MENU tuỳ ý (kể cả menu 'system-*' khác) — chỉ Admin hệ thống
// thật mới làm được, xem chú thích requireSystemRoleActor trong lib/auth.js
// (chặn đường leo thang qua chính route này).
router.put('/:id/menu-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { menuItemIds = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.RoleMenuAccess WHERE RoleId = @id');
      for (const menuItemId of menuItemIds) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('menuItemId', sql.Int, menuItemId)
          .query('INSERT INTO app.RoleMenuAccess (RoleId, MenuItemId) VALUES (@id, @menuItemId)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_MENU', targetObject: req.params.id, description: `Cập nhật quyền menu vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Ma trận phân quyền báo cáo (bản 8.94, theo yêu cầu người dùng) — TOÀN BỘ
// Vai trò × Báo cáo + quyền hiện có trong 1 lần gọi, thay vì phải mở từng
// Vai trò một (GET /:id/access ở trên) mới thấy được quyền của riêng vai
// trò đó. Dùng để vẽ bảng lưới (hàng=Vai trò, cột=Báo cáo) ở giao diện
// "Ma trận phân quyền". KHÔNG thêm route ghi riêng — lưu vẫn dùng LẠI
// PUT /:id/report-access đã có (gửi nguyên mảng reportIds đầy đủ của đúng
// 1 hàng vừa đổi), tránh viết trùng logic transaction DELETE+INSERT.
router.get('/access-matrix', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const roles = await pool.request().query('SELECT Id, Code, Name, IsSystemRole, CanManageUserAccounts FROM app.Roles ORDER BY Name');
    const reports = await pool.request().query('SELECT ReportId, Title, Domain FROM app.ReportCatalog ORDER BY Domain, Title');
    const access = await pool.request().query('SELECT RoleId, ReportId FROM app.RoleReportAccess');
    const accessByRole = {};
    for (const row of access.recordset) {
      (accessByRole[row.RoleId] ||= []).push(row.ReportId);
    }
    res.json({
      roles: roles.recordset.map(r => ({ id: r.Id, code: r.Code, name: r.Name, isSystemRole: !!r.IsSystemRole, canManageUserAccounts: !!r.CanManageUserAccounts })),
      reports: reports.recordset.map(r => ({ reportId: r.ReportId, title: r.Title, domain: r.Domain || '' })),
      access: accessByRole
    });
  } catch (err) { next(err); }
});

// Mirror access-matrix ở trên nhưng cho Dashboard (theo nhóm, bản 8.42) —
// dùng chung dashboard-groups-catalog đã có, chỉ thêm phần quyền hiện có
// của MỌI vai trò trong 1 lần gọi. Lưu vẫn dùng LẠI
// PUT /:id/dashboard-group-access đã có.
router.get('/dashboard-access-matrix', async (req, res, next) => {
  try {
    const pool = await getPool('RP');
    const roles = await pool.request().query('SELECT Id, Code, Name, IsSystemRole, CanManageUserAccounts FROM app.Roles ORDER BY Name');
    const access = await pool.request().query('SELECT RoleId, DashboardId, GroupKey, CanView, CanExport FROM app.RoleDashboardGroupAccess');
    const accessByRole = {};
    for (const row of access.recordset) {
      const key = `${row.DashboardId}::${row.GroupKey}`;
      (accessByRole[row.RoleId] ||= {})[key] = { canView: !!row.CanView, canExport: !!row.CanExport };
    }
    res.json({
      roles: roles.recordset.map(r => ({ id: r.Id, code: r.Code, name: r.Name, isSystemRole: !!r.IsSystemRole, canManageUserAccounts: !!r.CanManageUserAccounts })),
      access: accessByRole
    });
  } catch (err) { next(err); }
});

// Cùng lý do — chỉ Admin hệ thống thật mới cấp quyền BÁO CÁO cho 1 vai trò.
router.put('/:id/report-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { reportIds = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.RoleReportAccess WHERE RoleId = @id');
      for (const reportId of reportIds) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('reportId', sql.VarChar(80), reportId)
          .query('INSERT INTO app.RoleReportAccess (RoleId, ReportId) VALUES (@id, @reportId)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_BAO_CAO', targetObject: req.params.id, description: `Cập nhật quyền báo cáo vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Cùng lý do — chỉ Admin hệ thống thật mới cấp quyền tự khám phá DOMAIN cho
// 1 vai trò (Báo cáo tự do, xem routes/adhocReports.js).
router.put('/:id/domain-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { domains = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.RoleDomainAccess WHERE RoleId = @id');
      for (const domain of domains) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('domain', sql.VarChar(50), domain)
          .query('INSERT INTO app.RoleDomainAccess (RoleId, Domain) VALUES (@id, @domain)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_DOMAIN', targetObject: req.params.id, description: `Cập nhật quyền Domain (Báo cáo tự do) vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Cùng lý do — chỉ Admin hệ thống thật mới cấp quyền Dashboard THEO NHÓM
// cho 1 vai trò (bản 8.43). entries: [{dashboardId, groupKey, canView, canExport}].
// Xoá-ghi-lại TOÀN BỘ (giống 3 route quyền khác ở trên) — chỉ ghi dòng có
// canView HOẶC canExport (bỏ dòng cả 2 đều false, tương đương "không cấp",
// tránh rác vô nghĩa trong bảng).
router.put('/:id/dashboard-group-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { entries = [] } = req.body || {};
    const pool = await getPool('RP');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM app.RoleDashboardGroupAccess WHERE RoleId = @id');
      for (const entry of entries) {
        if (!entry?.dashboardId || !entry?.groupKey || (!entry.canView && !entry.canExport)) continue;
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('dashboardId', sql.VarChar(80), entry.dashboardId)
          .input('groupKey', sql.VarChar(80), entry.groupKey)
          .input('canView', sql.Bit, entry.canView ? 1 : 0)
          .input('canExport', sql.Bit, entry.canExport ? 1 : 0)
          .query(`
            INSERT INTO app.RoleDashboardGroupAccess (RoleId, DashboardId, GroupKey, CanView, CanExport)
            VALUES (@id, @dashboardId, @groupKey, @canView, @canExport)
          `);
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateAll();
    await logAction(req, { module: 'Phân quyền', actionType: 'GAN_QUYEN_DASHBOARD', targetObject: req.params.id, description: `Cập nhật quyền Dashboard theo nhóm vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
