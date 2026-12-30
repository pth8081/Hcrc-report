// routes/admin/b2bTrongLeSkus.js — Trang "Danh sách B2B trong lẻ": upload
// file Excel ghi vào etl.B2BTrongLeSkus (xem chú thích đầy đủ tại CREATE
// TABLE trong etl-db/schema.sql). Dùng cho báo cáo "Doanh thu MTD theo kế
// hoạch" (rp-server/lib/doanhThuMtdKeHoachRunner.js, qua
// rp-server/lib/b2bTrongLeSkus.js). Dùng pool "ADMIN" chung.
//
// KHÁC coreItemList.js — import ở ĐÂY là UPSERT cộng dồn theo MaHang
// (KHÔNG thay hẳn toàn bộ danh sách), đúng yêu cầu người dùng ("cho up để
// bổ sung thêm" — danh sách mã hàng có thể tăng dần theo thời gian, không
// phải danh sách cố định định nghĩa lại từ đầu mỗi lần).
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseB2BTrongLeSkusFile, upsertB2BTrongLeSkus,
  buildB2BTrongLeSkusTemplate, buildB2BTrongLeSkusExport
} = require('../../lib/b2bTrongLeSkusImport');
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
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

router.get('/', requireMenuEdit('b2b-trongle-skus'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaHang, TenHang, MaDiemApDung, MaDiemLoaiTru, GiaTriDieuKien, ImportedAt, ImportedBy
      FROM etl.B2BTrongLeSkus ORDER BY MaHang
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, tenHang: r.TenHang, maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru,
      giaTriDieuKien: r.GiaTriDieuKien, importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.post('/bulk-delete', requireMenuEdit('b2b-trongle-skus'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.B2BTrongLeSkus', label: 'DELETED.MaHang', module: 'Danh sách B2B trong lẻ', actionType: 'XOA_B2B_TRONGLE_SKU', what: 'mã hàng B2B trong lẻ'
}));

router.delete('/:id', requireMenuEdit('b2b-trongle-skus'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM etl.B2BTrongLeSkus OUTPUT DELETED.MaHang WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy mã hàng' });
    const { MaHang } = result.recordset[0];
    await logAction(req, { module: 'Danh sách B2B trong lẻ', actionType: 'XOA_B2B_TRONGLE_SKU', targetObject: MaHang, description: `Xoá mã hàng B2B trong lẻ "${MaHang}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/template', requireMenuEdit('b2b-trongle-skus'), async (req, res, next) => {
  try {
    const buffer = await buildB2BTrongLeSkusTemplate();
    sendXlsx(res, buffer, 'mau-danh-sach-b2b-trongle.xlsx');
  } catch (err) { next(err); }
});

router.get('/export', requireMenuEdit('b2b-trongle-skus'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT MaHang, TenHang, MaDiemApDung, MaDiemLoaiTru, GiaTriDieuKien FROM etl.B2BTrongLeSkus ORDER BY MaHang
    `);
    const buffer = await buildB2BTrongLeSkusExport(result.recordset.map(r => ({
      maHang: r.MaHang, tenHang: r.TenHang, maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru, giaTriDieuKien: r.GiaTriDieuKien
    })));
    sendXlsx(res, buffer, 'danh-sach-b2b-trongle.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('b2b-trongle-skus'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseB2BTrongLeSkusFile(req.file.buffer, duplicates);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing, mergedNotes } = parsed;
    const rows = duplicates.drop(parsed.rows, r => makeKey(r.maHang), r => `Mã hàng "${r.maHang}"`, rowErrors);
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng dữ liệu hợp lệ nào trong file', rowErrors });
    if (parsed.priceConflicts.length) {
      return res.status(400).json({
        error: `Chưa nhập gì: có ${parsed.priceConflicts.length} mã hàng khai nhiều dòng không gộp được, sửa rồi nhập lại.`,
        rowErrors: [...parsed.priceConflicts, ...rowErrors]
      });
    }
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);
    const question = duplicates.question();
    if (question) return res.json(question);

    const pool = await getPool('ADMIN');
    const existing = (await pool.request().query(`
      SELECT Id AS id, MaHang AS maHang, TenHang AS tenHang, MaDiemApDung AS maDiemApDung, MaDiemLoaiTru AS maDiemLoaiTru, GiaTriDieuKien AS giaTriDieuKien
      FROM etl.B2BTrongLeSkus
    `)).recordset;
    const plan = planImport({
      rows, existing, missing, keyOf: r => makeKey(r.maHang),
      fields: ['tenHang', 'maDiemApDung', 'maDiemLoaiTru', 'giaTriDieuKien'], keepBlank: ['giaTriDieuKien'],
      replaceAll: wantsReplaceAll(req.body)
    });
    const confirm = askReplaceConfirm(req.body, [{ label: 'Danh sách B2B trong lẻ', plan, describe: r => r.maHang }]);
    if (confirm) return res.json(confirm);

    await upsertB2BTrongLeSkus(pool, rows, req.admin.username);
    await deleteByIds(() => pool.request(), 'etl.B2BTrongLeSkus', plan.toDelete);
    await logAction(req, { module: 'Danh sách B2B trong lẻ', actionType: 'NHAP_B2B_TRONGLE_SKU', targetObject: 'B2BTrongLeSkus', description: `Nhập file danh sách B2B trong lẻ: ${planText(plan)}` });
    res.json({ ...planSummary(plan), rowErrors: [...rowErrors, ...mergedNotes] });
  } catch (err) { next(err); }
});

module.exports = router;
