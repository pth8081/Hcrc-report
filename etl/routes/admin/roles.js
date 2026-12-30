// routes/admin/roles.js — Trang "Vai trò": CRUD admin.Roles + gán quyền
// menu (admin.RoleMenuAccess, kèm cờ CanEdit — xem etl-db/schema.sql) mirror
// rp-server/routes/roles.js. Vai trò IsSystemRole=1 (admin) không sửa/xoá/
// gán lại quyền được qua route này — luôn đủ mọi quyền theo thiết kế.
// MenuCode ở etl là danh sách CỐ ĐỊNH khai trong code (không có bảng
// MenuItems riêng như rp-db — số trang ít, không có CRUD thêm trang mới).
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess, requireMenuEdit, requireSystemRoleActor, invalidateAll } = require('../../lib/adminPermissions');
const { logAction } = require('../../lib/auditLog');

const router = express.Router();
router.use(requireAdminAuth, requireMenuAccess('roles'));

// Danh sách MenuCode hợp lệ — dùng để giao diện tự vẽ checkbox, không cần
// gõ tay. CHỈ liệt kê đúng các trang đã gắn requireMenuAccess/requireMenuEdit
// thật trong routes/admin/*.js (xem báo cáo khảo sát khi xây tính năng này).
const MENU_CATALOG = [
  { code: 'dashboard', label: 'Bảng điều khiển' },
  { code: 'data-sources', label: 'Nguồn dữ liệu' },
  { code: 'connection-status', label: 'Trạng thái kết nối' },
  { code: 'log-space-status', label: 'Giám sát Log CSDL' },
  { code: 'dwh-maintenance', label: 'Bảo trì DWH' },
  { code: 'sync-jobs', label: 'Đồng bộ dữ liệu' },
  { code: 'schema-monitor', label: 'Giám sát cấu trúc CSDL' },
  { code: 'diem-stk-mapping', label: 'Ánh xạ Điểm - STK_ID' },
  { code: 'promo-campaigns', label: 'Chiến dịch khuyến mãi (BRG Weekly Post)' },
  // Bản 12.4, theo yêu cầu người dùng — thiếu dòng này khiến trang "Vai
  // trò" không vẽ được checkbox "Chiến dịch Push Sale", nên 1 vai trò
  // THƯỜNG (không phải IsSystemRole) không thể được gán quyền
  // requireMenuEdit('push-sale-campaigns') dù route/trang đã yêu cầu đúng
  // quyền này (xem routes/admin/pushSaleCampaigns.js) — phát hiện qua
  // review độc lập cho bản 12.4.
  { code: 'push-sale-campaigns', label: 'Chiến dịch Push Sale' },
  // forecast-post-campaigns (bản 12.65) — khai NGAY từ đầu, ĐÚNG lớp lỗi
  // đã ghi chú ở 'push-sale-campaigns' ngay trên (thiếu dòng này khiến
  // trang "Vai trò" không vẽ được checkbox, vai trò THƯỜNG không gán được
  // quyền requireMenuEdit('forecast-post-campaigns') dù route đã yêu cầu
  // đúng quyền này — xem routes/admin/forecastPostCampaigns.js).
  { code: 'forecast-post-campaigns', label: 'Chiến dịch Forecast Post' },
  // truy-xuat-hang-hoa-targets (bản mới) — khai NGAY từ đầu, ĐÚNG lớp lỗi
  // đã ghi chú ở 'push-sale-campaigns'/'forecast-post-campaigns' ngay
  // trên — route requireMenuEdit('truy-xuat-hang-hoa-targets') (xem
  // routes/admin/truyXuatHangHoaTargets.js) cần menu này tồn tại ở đây
  // để trang "Vai trò" vẽ được checkbox.
  { code: 'truy-xuat-hang-hoa-targets', label: 'Truy xuất hàng hoá — Mã hàng theo dõi' },
  // customer-tiers (bản 12.6) — khai NGAY từ đầu, tránh đúng lỗi thiếu
  // MENU_CATALOG đã gặp ở 'push-sale-campaigns' (bản 12.4, phát hiện qua
  // review độc lập — xem chú thích ngay trên) cho ĐÚNG lớp lỗi: route
  // requireMenuEdit('customer-tiers') (etl/routes/admin/customerTiers.js)
  // cần menu này tồn tại ở đây để trang "Vai trò" vẽ được checkbox.
  { code: 'customer-tiers', label: 'Hạng khách hàng' },
  { code: 'loyalty-programs', label: 'Chương trình tích điểm' },
  // Quyền riêng của IT (bản 17.9, quy tắc A15): có quyền sửa chương trình KHÔNG có nghĩa là được bật ghi điểm. Không phải 1 trang.
  { code: 'loyalty-dsmart-post', label: 'Chương trình tích điểm: bật ghi điểm sang DSMART (chỉ IT)' },
  { code: 'nso-stores', label: 'Siêu thị NSO' },
  { code: 'closed-stores', label: 'Cửa hàng đóng cửa' },
  { code: 'hub-stores', label: 'Siêu thị HUB' },
  { code: 'core-item-list', label: 'Danh sách hàng Core' },
  // Bản 12.67 — trang này nay hiện CHUNG 1 trang etl-admin với
  // 'sales-targets-doanhthu-mtd' (xem etl-admin/src/pages/MtdKeHoachChiTieuPage.jsx)
  // — vẫn giữ 2 MenuCode TÁCH BIỆT ở đây (2 ô checkbox riêng trên trang
  // "Vai trò") vì 2 bảng đích/2 pool CSDL khác nhau — cấp quyền này KHÔNG
  // tự cấp kèm quyền kia.
  { code: 'b2b-trongle-skus', label: 'Danh sách B2B trong lẻ (chung trang với Chỉ tiêu MTD kế hoạch)' },
  { code: 'stock-alert-thresholds', label: 'Cảnh báo hàng tồn' },
  { code: 'asm-ton-min-targets', label: 'Tồn min ASM' },
  // Trước là 1 trang "sales-targets" chung, đổi thành 2 trang ĐỘC LẬP theo
  // đúng 2 báo cáo tiêu thụ chỉ tiêu (Lãnh đạo Tập đoàn / HCRC) — 2 nhóm
  // khác nhau quản lý/nhập liệu, cần 2 MenuCode riêng để giao quyền tách
  // bạch (xem etl-db/schema.sql phần migrate + routes/admin/salesTargets.js).
  { code: 'sales-targets-corp', label: 'Chỉ tiêu Lãnh đạo Tập đoàn' },
  { code: 'sales-targets-hcrc', label: 'Chỉ tiêu HCRC' },
  { code: 'sales-targets-nganhhang-dt', label: 'Chỉ tiêu Doanh thu theo ngành hàng' },
  { code: 'sales-targets-nganhhang-nh', label: 'Chỉ tiêu Nhập hàng theo ngành hàng' },
  { code: 'sales-targets-nganhhang-dt-ldtd', label: 'Chỉ tiêu Doanh thu theo ngành hàng (LDTD)' },
  { code: 'sales-targets-doanhthu-mtd', label: 'Chỉ tiêu Doanh thu MTD theo kế hoạch' },
  { code: 'sales-targets-doanhthu-nganhhang-mtd', label: 'Chỉ tiêu Doanh thu ngành hàng theo MTD' },
  { code: 'sales-targets-kehoach-nhap-hang', label: 'Kế hoạch nhập hàng' },
  { code: 'log', label: 'Nhật ký đồng bộ' },
  { code: 'audit-log', label: 'Nhật ký thao tác' },
  { code: 'users', label: 'Phân quyền' },
  { code: 'roles', label: 'Vai trò' },
  // system-hcrc-workspace (xem routes/admin/hcrcWorkspaceSettings.js) —
  // thiếu dòng này khiến trang "Vai trò" không vẽ được checkbox "Xác thực
  // HCRC Workspace", nên 1 vai trò THƯỜNG (không phải IsSystemRole) không
  // thể được gán quyền requireMenuAccess('system-hcrc-workspace') dù
  // route/trang đã yêu cầu đúng quyền này — cùng đúng lớp lỗi đã gặp ở
  // 'push-sale-campaigns'/'customer-tiers' phía trên.
  { code: 'system-hcrc-workspace', label: 'Xác thực HCRC Workspace' },
  { code: 'huong-dan', label: 'Hướng dẫn nghiệp vụ' }
];

async function assertNotSystemRole(pool, roleId, res) {
  const result = await pool.request().input('id', sql.Int, roleId).query('SELECT IsSystemRole FROM admin.Roles WHERE Id = @id');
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

router.get('/menu-catalog', (req, res) => res.json(MENU_CATALOG));

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query('SELECT Id, Code, Name, IsSystemRole FROM admin.Roles ORDER BY Name');
    res.json(result.recordset);
  } catch (err) { next(err); }
});

// requireMenuEdit('roles') — router.use() ở trên chỉ đòi requireMenuAccess
// (XEM), nên nếu không thêm riêng ở đây thì 1 admin cấp "chỉ xem trang Vai
// trò" cho ai đó vô tình cấp luôn CRUD đầy đủ (tạo/sửa/xoá vai trò không
// phải hệ thống) — khác mọi route ghi khác trong toàn bộ etl/api-server.
router.post('/', requireMenuEdit('roles'), async (req, res, next) => {
  try {
    const { code, name } = req.body || {};
    if (!code || !name) return res.status(400).json({ error: 'Thiếu code/name' });
    const pool = await getPool('ADMIN');
    const result = await pool.request()
      // sql.NVarChar (bản 11.85, LỖI THẬT — "Mã" vai trò cho nhập tự do,
      // có thể chứa chữ có dấu tiếng Việt, bị VarChar cắt thành "?") — cột
      // admin.Roles.Code cũng đã đổi NVARCHAR (etl-db/schema.sql).
      .input('code', sql.NVarChar(50), code)
      .input('name', sql.NVarChar(200), name)
      .query('INSERT INTO admin.Roles (Code, Name) OUTPUT INSERTED.Id VALUES (@code, @name)');
    await logAction(req, { module: 'Vai trò', actionType: 'TAO_VAI_TRO', targetObject: code, description: `Tạo vai trò "${name}" (${code})` });
    res.status(201).json({ id: result.recordset[0].Id });
  } catch (err) {
    if (err.number === 2627 || err.number === 2601) return res.status(409).json({ error: 'Mã vai trò đã tồn tại' });
    next(err);
  }
});

router.put('/:id', requireMenuEdit('roles'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    if (!(await assertNotSystemRole(pool, req.params.id, res))) return;
    const { name } = req.body || {};
    await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), name)
      .query('UPDATE admin.Roles SET Name = @name WHERE Id = @id');
    invalidateAll();
    await logAction(req, { module: 'Vai trò', actionType: 'SUA_VAI_TRO', targetObject: req.params.id, description: `Cập nhật vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/:id', requireMenuEdit('roles'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    if (!(await assertNotSystemRole(pool, req.params.id, res))) return;
    await pool.request().input('id', sql.Int, req.params.id).query('DELETE FROM admin.Roles WHERE Id = @id');
    invalidateAll();
    await logAction(req, { module: 'Vai trò', actionType: 'XOA_VAI_TRO', targetObject: req.params.id, description: `Xoá vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Quyền hiện có của một vai trò — dùng để tô sẵn checkbox trên giao diện.
router.get('/:id/access', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT MenuCode, CanEdit FROM admin.RoleMenuAccess WHERE RoleId = @id');
    res.json({ menuAccess: result.recordset.map(r => ({ menuCode: r.MenuCode, canEdit: !!r.CanEdit })) });
  } catch (err) { next(err); }
});

// Cấp quyền MENU (kèm CanEdit) tuỳ ý cho 1 vai trò — chỉ vai trò hệ thống
// thật mới làm được, chặn đường leo thang: 1 tài khoản chỉ có menu 'roles'
// không thể tự cấp thêm quyền cho vai trò của chính mình (mirror
// rp-server/routes/roles.js, requireSystemRoleActor).
router.put('/:id/menu-access', requireSystemRoleActor, async (req, res, next) => {
  try {
    const { menuAccess = [] } = req.body || {};
    const pool = await getPool('ADMIN');
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input('id', sql.Int, req.params.id).query('DELETE FROM admin.RoleMenuAccess WHERE RoleId = @id');
      for (const entry of menuAccess) {
        await new sql.Request(tx)
          .input('id', sql.Int, req.params.id)
          .input('menuCode', sql.VarChar(50), entry.menuCode)
          .input('canEdit', sql.Bit, entry.canEdit ? 1 : 0)
          .query('INSERT INTO admin.RoleMenuAccess (RoleId, MenuCode, CanEdit) VALUES (@id, @menuCode, @canEdit)');
      }
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
    invalidateAll();
    await logAction(req, { module: 'Vai trò', actionType: 'GAN_QUYEN_MENU', targetObject: req.params.id, description: `Cập nhật quyền menu vai trò #${req.params.id}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
module.exports.MENU_CATALOG = MENU_CATALOG;
