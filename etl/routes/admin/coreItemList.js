// routes/admin/coreItemList.js — Trang "Danh sách hàng Core": upload file
// Excel (2 sheet cố định "Core Mart"/"Core Minimart") ghi vào
// etl.CoreItemList — xem chú thích đầy đủ tại CREATE TABLE trong
// etl-db/schema.sql. Dùng cho báo cáo "Core stock = 0"
// (rp-server/lib/coreZeroStockRunner.js). Dùng pool "ADMIN" chung.
//
// Quyền: requireMenuEdit('core-item-list') CHO MỌI THAO TÁC KỂ CẢ XEM —
// giống diem-stk-mapping, ảnh hưởng trực tiếp danh sách mặt hàng hiện trên
// báo cáo cảnh báo hết hàng, không có mức "chỉ xem" riêng.
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseCoreItemListFile, writeCoreItemList,
  buildCoreItemListTemplate, buildCoreItemListExport, LOAI_DIEM_TO_SHEET
} = require('../../lib/coreItemListImport');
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

router.get('/', requireMenuEdit('core-item-list'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, LoaiDiem, MaKho, MaDiem, MaHang, MH, TenHang, Dvt, MaNganh, TenNganh, MaNCC, TenNCC, LuongGiaoHang, ImportedAt, ImportedBy
      FROM etl.CoreItemList
      ORDER BY LoaiDiem, MaKho, MaHang
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, loaiDiem: r.LoaiDiem, maKho: r.MaKho, maDiem: r.MaDiem, maHang: r.MaHang, mh: r.MH,
      tenHang: r.TenHang, dvt: r.Dvt, maNganh: r.MaNganh, tenNganh: r.TenNganh,
      maNCC: r.MaNCC, tenNCC: r.TenNCC, luongGiaoHang: r.LuongGiaoHang,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.post('/bulk-delete', requireMenuEdit('core-item-list'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.CoreItemList', label: "DELETED.MaHang, '/', DELETED.MaKho", module: 'Danh sách hàng Core', actionType: 'XOA_HANG_CORE', what: 'mã hàng Core'
}));

router.delete('/:id', requireMenuEdit('core-item-list'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM etl.CoreItemList OUTPUT DELETED.MaHang, DELETED.LoaiDiem, DELETED.MaKho WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng hàng Core' });
    const { MaHang, LoaiDiem, MaKho } = result.recordset[0];
    await logAction(req, { module: 'Danh sách hàng Core', actionType: 'XOA_HANG_CORE', targetObject: `${LoaiDiem}/${MaKho}/${MaHang}`, description: `Xoá mã hàng Core "${MaHang}" (kho ${MaKho}, ${LoaiDiem})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Tải "file mẫu" đúng khuôn 2 sheet — điền rồi nhập lại được luôn qua POST
// /import bên dưới.
router.get('/template', requireMenuEdit('core-item-list'), async (req, res, next) => {
  try {
    const buffer = await buildCoreItemListTemplate();
    sendXlsx(res, buffer, 'mau-danh-sach-hang-core.xlsx');
  } catch (err) { next(err); }
});

// Xuất TOÀN BỘ danh sách Core đang lưu ra Excel (2 sheet) — đúng khuôn cột
// file mẫu.
router.get('/export', requireMenuEdit('core-item-list'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT LoaiDiem, MaKho, MaDiem, MaHang, MH, TenHang, Dvt, MaNganh, TenNganh, MaNCC, TenNCC, LuongGiaoHang
      FROM etl.CoreItemList ORDER BY LoaiDiem, MaKho, MaHang
    `);
    const rowsByLoaiDiem = {};
    for (const loaiDiem of Object.keys(LOAI_DIEM_TO_SHEET)) rowsByLoaiDiem[loaiDiem] = [];
    for (const r of result.recordset) {
      rowsByLoaiDiem[r.LoaiDiem].push({
        maKho: r.MaKho, maDiem: r.MaDiem, maHang: r.MaHang, mh: r.MH, tenHang: r.TenHang, dvt: r.Dvt,
        maNganh: r.MaNganh, tenNganh: r.TenNganh, maNCC: r.MaNCC, tenNCC: r.TenNCC, luongGiaoHang: r.LuongGiaoHang
      });
    }
    const buffer = await buildCoreItemListExport(rowsByLoaiDiem);
    sendXlsx(res, buffer, 'danh-sach-hang-core.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('core-item-list'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseCoreItemListFile(req.file.buffer, duplicates);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { sheets, rowErrors } = parsed;
    const loaiDiems = Object.keys(sheets).filter(loaiDiem => sheets[loaiDiem].rows.length);
    if (!loaiDiems.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);
    const question = duplicates.question();
    if (question) return res.json(question);

    const pool = await getPool('ADMIN');
    const existing = (await pool.request().query(`
      SELECT Id AS id, LoaiDiem AS loaiDiem, MaKho AS maKho, MaDiem AS maDiem, MaHang AS maHang, MH AS mh, TenHang AS tenHang, Dvt AS dvt,
        MaNganh AS maNganh, TenNganh AS tenNganh, MaNCC AS maNCC, TenNCC AS tenNCC, LuongGiaoHang AS luongGiaoHang
      FROM etl.CoreItemList
    `)).recordset;
    // Mã có ở sheet kia thì đã được thay ở sheet kia, không tính là dòng bị xoá.
    const keyOf = r => makeKey(r.maKho, r.maHang);
    const sheetByKey = new Map(loaiDiems.flatMap(loaiDiem => sheets[loaiDiem].rows.map(r => [keyOf(r), loaiDiem])));
    const parts = loaiDiems.map(loaiDiem => ({
      label: LOAI_DIEM_TO_SHEET[loaiDiem],
      loaiDiem,
      describe: r => `${r.maHang} (kho ${r.maKho})`,
      plan: planImport({
        rows: sheets[loaiDiem].rows, existing, missing: sheets[loaiDiem].missing, keyOf,
        fields: ['loaiDiem', 'maDiem', 'mh', 'tenHang', 'dvt', 'maNganh', 'tenNganh', 'maNCC', 'tenNCC', 'luongGiaoHang'],
        replaceAll: wantsReplaceAll(req.body),
        inReplaceScope: r => r.loaiDiem === loaiDiem && (sheetByKey.get(keyOf(r)) || loaiDiem) === loaiDiem
      })
    }));
    const confirm = askReplaceConfirm(req.body, parts);
    if (confirm) return res.json(confirm);

    await writeCoreItemList(pool, parts.flatMap(p => sheets[p.loaiDiem].rows), parts.flatMap(p => [...p.plan.matched, ...p.plan.toDelete]), req.admin.username);
    await logAction(req, { module: 'Danh sách hàng Core', actionType: 'NHAP_DANH_SACH_HANG_CORE', targetObject: 'CoreItemList', description: `Nhập file danh sách hàng Core: ${parts.map(p => `${p.label}: ${planText(p.plan)}`).join('; ')}` });
    res.json({ parts: parts.map(p => ({ label: p.label, ...planSummary(p.plan) })), rowErrors });
  } catch (err) { next(err); }
});

module.exports = router;
