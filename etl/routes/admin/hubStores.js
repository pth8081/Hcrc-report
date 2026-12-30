// routes/admin/hubStores.js — Trang "Siêu thị HUB": upload file Excel (hoặc
// sửa từng dòng) ghi vào etl.HubStores — xem chú thích đầy đủ tại CREATE
// TABLE trong etl-db/schema.sql. Mirror Y HỆT routes/admin/nsoStores.js.
//
// Quyền: requireMenuEdit('hub-stores') CHO MỌI THAO TÁC KỂ CẢ XEM — ảnh
// hưởng trực tiếp báo cáo "Kế hoạch nhập hàng" (cột "Là kho HUB"), không
// có mức "chỉ xem" riêng — cùng quy ước nso-stores/diem-stk-mapping.
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseHubStoresFile, upsertHubStores, buildHubStoresTemplate, buildHubStoresExport
} = require('../../lib/hubStoresImport');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute } = require('../../lib/bulkDelete');
const {
  planImport, duplicateChecker, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
} = require('../../lib/importPlan');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const router = express.Router();
router.use(requireAdminAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

router.get('/', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaDiem, TenSieuThi, IsActive, ImportedAt, ImportedBy
      FROM etl.HubStores
      ORDER BY MaDiem
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, tenSieuThi: r.TenSieuThi, isActive: !!r.IsActive,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

// Khoá/Kích hoạt 1 dòng — KHÔNG xoá dữ liệu, chỉ bật/tắt IsActive. Khi
// khoá, mã Điểm đó coi như KHÔNG CÓ trong danh sách HUB.
router.put('/:id/active', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const isActive = !!(req.body || {}).isActive;
    const pool = await getPool('ADMIN');
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('isActive', sql.Bit, isActive)
      .query('UPDATE etl.HubStores SET IsActive = @isActive OUTPUT INSERTED.MaDiem WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng' });
    const { MaDiem } = result.recordset[0];
    await logAction(req, {
      module: 'Siêu thị HUB',
      actionType: isActive ? 'KICH_HOAT_HUB' : 'KHOA_HUB',
      targetObject: MaDiem,
      description: `${isActive ? 'Kích hoạt' : 'Khoá'} siêu thị HUB "${MaDiem}"`
    });
    res.json({ ok: true, isActive });
  } catch (err) { next(err); }
});

// Sửa/thêm ĐÚNG 1 dòng.
router.put('/one', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const { maDiem, tenSieuThi } = req.body || {};
    if (!maDiem || !String(maDiem).trim()) return res.status(400).json({ error: 'Thiếu maDiem' });

    const row = { maDiem: String(maDiem).trim(), tenSieuThi: tenSieuThi ? String(tenSieuThi).trim() : null };

    const pool = await getPool('ADMIN');
    const result = await upsertHubStores(pool, [row], req.admin.username);
    await logAction(req, { module: 'Siêu thị HUB', actionType: 'SUA_HUB', targetObject: row.maDiem, description: `Sửa siêu thị HUB "${row.maDiem}"` });
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/bulk-delete', requireMenuEdit('hub-stores'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.HubStores', label: 'DELETED.MaDiem', module: 'Siêu thị HUB', actionType: 'XOA_HUB', what: 'siêu thị HUB'
}));

router.delete('/:id', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM etl.HubStores OUTPUT DELETED.MaDiem WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng' });
    const { MaDiem } = result.recordset[0];
    await logAction(req, { module: 'Siêu thị HUB', actionType: 'XOA_HUB', targetObject: MaDiem, description: `Xoá siêu thị HUB "${MaDiem}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/template', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const buffer = await buildHubStoresTemplate();
    sendXlsx(res, buffer, 'mau-sieu-thi-hub.xlsx');
  } catch (err) { next(err); }
});

router.get('/export', requireMenuEdit('hub-stores'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query('SELECT MaDiem, TenSieuThi FROM etl.HubStores ORDER BY MaDiem');
    const rows = result.recordset.map(r => ({ maDiem: r.MaDiem, tenSieuThi: r.TenSieuThi }));
    const buffer = await buildHubStoresExport(rows);
    sendXlsx(res, buffer, 'sieu-thi-hub.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('hub-stores'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseHubStoresFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing } = parsed;
    const rows = duplicates.drop(parsed.rows, r => makeKey(r.maDiem), r => `Siêu thị "${r.maDiem}"`, rowErrors);
    if (!rows.length) {
      return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    }
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);
    const question = duplicates.question();
    if (question) return res.json(question);

    const pool = await getPool('ADMIN');
    const existing = (await pool.request().query('SELECT Id AS id, MaDiem AS maDiem, TenSieuThi AS tenSieuThi, IsActive AS isActive FROM etl.HubStores')).recordset;
    for (const r of rows) r.isActive = true; // nhập lại siêu thị đang khoá = mở lại
    const plan = planImport({
      rows, existing, missing, keyOf: r => makeKey(r.maDiem), fields: ['tenSieuThi', 'isActive'], replaceAll: wantsReplaceAll(req.body)
    });
    const confirm = askReplaceConfirm(req.body, [{ label: 'Siêu thị HUB', plan, describe: r => `${r.maDiem} ${r.tenSieuThi || ''}`.trim() }]);
    if (confirm) return res.json(confirm);

    await upsertHubStores(pool, rows, req.admin.username);
    await deleteByIds(() => pool.request(), 'etl.HubStores', plan.toDelete);
    await logAction(req, { module: 'Siêu thị HUB', actionType: 'NHAP_HUB', targetObject: 'HubStores', description: `Nhập file Siêu thị HUB: ${planText(plan)}` });
    res.json({ ...planSummary(plan), rowErrors });
  } catch (err) { next(err); }
});

module.exports = router;
