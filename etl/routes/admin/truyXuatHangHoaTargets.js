// routes/admin/truyXuatHangHoaTargets.js — Trang "Truy xuất hàng hoá —
// Mã hàng theo dõi": upload file Excel ghi vào etl.TruyXuatHangHoaTargets
// (xem chú thích đầy đủ tại CREATE TABLE trong etl-db/schema.sql). Dùng
// cho báo cáo "Báo cáo truy xuất hàng hoá"
// (rp-server/lib/truyXuatHangHoaRunner.js). Mirror ĐÚNG
// routes/admin/b2bTrongLeSkus.js (cùng kiểu "danh sách bổ sung thêm dần").
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseTruyXuatHangHoaTargetsFile, upsertTruyXuatHangHoaTargets,
  buildTruyXuatHangHoaTargetsTemplate, buildTruyXuatHangHoaTargetsExport
} = require('../../lib/truyXuatHangHoaTargetsImport');
const { logAction } = require('../../lib/auditLog');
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

router.get('/', requireMenuEdit('truy-xuat-hang-hoa-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaHang, GhiChu, ImportedAt, ImportedBy
      FROM etl.TruyXuatHangHoaTargets ORDER BY MaHang
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, ghiChu: r.GhiChu, importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.delete('/:id', requireMenuEdit('truy-xuat-hang-hoa-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM etl.TruyXuatHangHoaTargets OUTPUT DELETED.MaHang WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy mã hàng' });
    const { MaHang } = result.recordset[0];
    await logAction(req, { module: 'Truy xuất hàng hoá - Mã hàng theo dõi', actionType: 'XOA_TRUYXUAT_HANGHOA_TARGET', targetObject: MaHang, description: `Xoá mã hàng theo dõi "${MaHang}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/template', requireMenuEdit('truy-xuat-hang-hoa-targets'), async (req, res, next) => {
  try {
    const buffer = await buildTruyXuatHangHoaTargetsTemplate();
    sendXlsx(res, buffer, 'mau-ma-hang-theo-doi-truy-xuat-hang-hoa.xlsx');
  } catch (err) { next(err); }
});

router.get('/export', requireMenuEdit('truy-xuat-hang-hoa-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query('SELECT MaHang, GhiChu FROM etl.TruyXuatHangHoaTargets ORDER BY MaHang');
    const buffer = await buildTruyXuatHangHoaTargetsExport(result.recordset.map(r => ({ maHang: r.MaHang, ghiChu: r.GhiChu })));
    sendXlsx(res, buffer, 'ma-hang-theo-doi-truy-xuat-hang-hoa.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('truy-xuat-hang-hoa-targets'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    let parsed;
    try {
      parsed = await parseTruyXuatHangHoaTargetsFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rows, rowErrors } = parsed;
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng dữ liệu hợp lệ nào trong file', rowErrors });

    const pool = await getPool('ADMIN');
    const { inserted, updated } = await upsertTruyXuatHangHoaTargets(pool, rows, req.admin.username);
    await logAction(req, { module: 'Truy xuất hàng hoá - Mã hàng theo dõi', actionType: 'NHAP_TRUYXUAT_HANGHOA_TARGET', targetObject: 'TruyXuatHangHoaTargets', description: `Nhập file mã hàng theo dõi (bổ sung/cập nhật): thêm mới ${inserted}, cập nhật ${updated}` });
    res.json({ inserted, updated, rowErrors, needsResync: inserted > 0 });
  } catch (err) { next(err); }
});

module.exports = router;
