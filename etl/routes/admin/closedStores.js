// routes/admin/closedStores.js — Trang "Cửa hàng đóng cửa" (bản 14.71), ghi etl.ClosedStores. Khoá là mã kho.
// Xem cũng cần quyền Sửa, như "Siêu thị NSO": danh sách này đổi thẳng số liệu mọi báo cáo doanh thu.
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseClosedStoresFile, buildClosedStoreRow, saveClosedStores, describeMapping, buildClosedStoresTemplate, buildClosedStoresExport
} = require('../../lib/closedStoresImport');
const { logAction } = require('../../lib/auditLog');
const {
  planImport, dropDuplicateRows, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, makeKey
} = require('../../lib/importPlan');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const MODULE = 'Cửa hàng đóng cửa';
const router = express.Router();
router.use(requireAdminAuth, requireMenuEdit('closed-stores'));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

async function listClosedStores(pool) {
  const result = await pool.request().query(`
    SELECT Id AS id, MaKho AS maKho, TenCuaHang AS tenCuaHang, LoaiChuoi AS loaiChuoi, CONVERT(char(10), NgayDongCua, 23) AS ngayDongCua,
           IsActive AS isActive, ImportedAt AS importedAt, ImportedBy AS importedBy
    FROM etl.ClosedStores ORDER BY NgayDongCua DESC, MaKho
  `);
  return result.recordset;
}

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const [rows, mapping] = await Promise.all([
      listClosedStores(pool),
      pool.request().query('SELECT MaDiem, TenSieuThi, MaStkCu, MaStkMoi, IsActive FROM etl.DiemStkMapping')
    ]);
    res.json(rows.map(r => ({ ...r, anhXa: describeMapping(r.maKho, mapping.recordset) })));
  } catch (err) { next(err); }
});

router.get('/template', async (req, res, next) => {
  try { sendXlsx(res, await buildClosedStoresTemplate(), 'mau-cua-hang-dong-cua.xlsx'); } catch (err) { next(err); }
});

router.get('/export', async (req, res, next) => {
  try { sendXlsx(res, await buildClosedStoresExport(await listClosedStores(await getPool('ADMIN'))), 'cua-hang-dong-cua.xlsx'); } catch (err) { next(err); }
});

// Thêm hoặc sửa 1 dòng theo mã kho.
router.put('/one', async (req, res, next) => {
  try {
    const { row, error } = buildClosedStoreRow(req.body || {});
    if (error) return res.status(400).json({ error: error[0].toUpperCase() + error.slice(1) });
    await saveClosedStores(await getPool('ADMIN'), [row], req.admin.username);
    await logAction(req, { module: MODULE, actionType: 'SUA_CUA_HANG_DONG_CUA', targetObject: row.maKho, description: `Khai mã kho "${row.maKho}" đóng cửa ngày ${row.ngayDongCua}` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Khoá = báo cáo coi như chưa khai, cửa hàng tính lại theo trang Ánh xạ.
router.put('/:id/active', async (req, res, next) => {
  try {
    const isActive = !!(req.body || {}).isActive;
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id).input('isActive', sql.Bit, isActive)
      .query('UPDATE etl.ClosedStores SET IsActive = @isActive OUTPUT INSERTED.MaKho WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng' });
    const { MaKho } = result.recordset[0];
    await logAction(req, { module: MODULE, actionType: isActive ? 'KICH_HOAT_CUA_HANG_DONG_CUA' : 'KHOA_CUA_HANG_DONG_CUA', targetObject: MaKho, description: `${isActive ? 'Kích hoạt' : 'Khoá'} dòng cửa hàng đóng cửa, mã kho "${MaKho}"` });
    res.json({ ok: true, isActive });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id).query('DELETE FROM etl.ClosedStores OUTPUT DELETED.MaKho WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng' });
    const { MaKho } = result.recordset[0];
    await logAction(req, { module: MODULE, actionType: 'XOA_CUA_HANG_DONG_CUA', targetObject: MaKho, description: `Xoá dòng cửa hàng đóng cửa, mã kho "${MaKho}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.post('/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    let parsed;
    try {
      parsed = await parseClosedStoresFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing } = parsed;
    const rows = dropDuplicateRows(parsed.rows, r => makeKey(r.maKho), r => `Mã kho "${r.maKho}"`, rowErrors);
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);

    const pool = await getPool('ADMIN');
    for (const r of rows) r.isActive = true; // nhập lại dòng đang khoá = mở lại
    const plan = planImport({
      rows, existing: await listClosedStores(pool), missing, keyOf: r => makeKey(r.maKho),
      fields: ['tenCuaHang', 'loaiChuoi', 'ngayDongCua', 'isActive'], replaceAll: wantsReplaceAll(req.body)
    });
    const confirm = askReplaceConfirm(req.body, [{ label: MODULE, plan, describe: r => `${r.maKho} ${r.tenCuaHang || ''}`.trim() }]);
    if (confirm) return res.json(confirm);

    await saveClosedStores(pool, rows, req.admin.username, plan.toDelete);
    await logAction(req, { module: MODULE, actionType: 'NHAP_CUA_HANG_DONG_CUA', targetObject: 'ClosedStores', description: `Nhập file Cửa hàng đóng cửa: ${planText(plan)}` });
    res.json({ ...planSummary(plan), rowErrors });
  } catch (err) { next(err); }
});

module.exports = router;
