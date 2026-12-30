// routes/admin/diemStkMapping.js — Trang "Ánh xạ Điểm - STK_ID": upload file
// Excel (hoặc sửa từng dòng) ghi vào etl.DiemStkMapping — xem chú thích đầy
// đủ tại CREATE TABLE trong etl-db/schema.sql. Dùng pool "ADMIN" chung.
//
// Quyền: requireMenuEdit('diem-stk-mapping') CHO MỌI THAO TÁC KỂ CẢ XEM —
// ảnh hưởng trực tiếp số liệu báo cáo doanh thu/giao dịch, không có mức
// "chỉ xem" riêng.
//
// KHÔNG còn đồng bộ sang etl.BranchCodeMap (bỏ hẳn ở đây từ bản gỡ tính
// năng "Ánh xạ mã chi nhánh" — xem VERSION.md) — domain giaodich_chinhanh
// giữ nguyên EntityCode = BU_ID gốc lúc đồng bộ (không dịch mã lúc đồng
// bộ). BU_ID KHÔNG PHẢI mã Điểm (đã sửa hiểu nhầm cũ, xác nhận bằng dữ
// liệu thật — xem VERSION.md) — rp-server tự dịch BU_ID -> mã Điểm lúc
// CHẠY BÁO CÁO qua cột BuId bên dưới (lib/diemStkMapping.js phía
// rp-server:buildBuIdLookup()).
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseDiemStkMappingFile, findDuplicateStkIds, upsertDiemStkMapping, parseStkList,
  buildDiemStkMappingTemplate, buildDiemStkMappingExport, normalizeLoaiChuoi, normalizeMaQLKV,
  normalizeMien, normalizeVungQL
} = require('../../lib/diemStkMappingImport');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute } = require('../../lib/bulkDelete');
const {
  planImport, dropDuplicateRows, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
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

router.get('/', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaDiem, MaStkCu, MaStkMoi, TenSieuThi, BuId, LoaiChuoi, MaQLKV, Mien, VungQL, IsActive, ImportedAt, ImportedBy
      FROM etl.DiemStkMapping
      ORDER BY MaDiem
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, maStkCu: parseStkList(r.MaStkCu), maStkMoi: parseStkList(r.MaStkMoi),
      tenSieuThi: r.TenSieuThi, buId: r.BuId, loaiChuoi: r.LoaiChuoi, maQLKV: r.MaQLKV,
      mien: r.Mien, vungQL: r.VungQL, isActive: !!r.IsActive,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

// Khoá/Kích hoạt 1 dòng — KHÔNG xoá dữ liệu, chỉ bật/tắt IsActive. Khi
// khoá, rp-server bỏ qua hẳn dòng này (lib/diemStkMapping.js), tương đương
// hiệu ứng xoá với báo cáo nhưng vẫn giữ cấu hình để kích hoạt lại sau.
router.put('/:id/active', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const isActive = !!(req.body || {}).isActive;
    const pool = await getPool('ADMIN');
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('isActive', sql.Bit, isActive)
      .query('UPDATE etl.DiemStkMapping SET IsActive = @isActive OUTPUT INSERTED.MaDiem WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng ánh xạ' });
    const { MaDiem } = result.recordset[0];
    await logAction(req, {
      module: 'Ánh xạ Điểm - STK_ID',
      actionType: isActive ? 'KICH_HOAT_ANH_XA_DIEM_STK' : 'KHOA_ANH_XA_DIEM_STK',
      targetObject: MaDiem,
      description: `${isActive ? 'Kích hoạt' : 'Khoá'} ánh xạ mã Điểm "${MaDiem}"`
    });
    res.json({ ok: true, isActive });
  } catch (err) { next(err); }
});

async function loadMappingRows(pool) {
  const result = await pool.request().query('SELECT Id, MaDiem, MaStkCu, MaStkMoi, TenSieuThi, BuId, LoaiChuoi, MaQLKV, Mien, VungQL FROM etl.DiemStkMapping');
  return result.recordset.map(r => ({
    id: r.Id, maDiem: r.MaDiem, maStkCu: parseStkList(r.MaStkCu), maStkMoi: parseStkList(r.MaStkMoi), tenSieuThi: r.TenSieuThi,
    buId: r.BuId, loaiChuoi: r.LoaiChuoi, maQLKV: r.MaQLKV, mien: r.Mien, vungQL: r.VungQL
  }));
}

// Sửa/thêm ĐÚNG 1 dòng — dùng khi 1 mã Điểm đổi giữa chừng, không cần chuẩn
// bị lại cả file Excel (cùng tinh thần routes/admin/branchCodeMap.js PUT /one).
router.put('/one', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const { maDiem, maStkCu, maStkMoi, tenSieuThi, buId, loaiChuoi, maQLKV, mien, vungQL } = req.body || {};
    if (!maDiem || !String(maDiem).trim()) return res.status(400).json({ error: 'Thiếu maDiem' });

    const { value: loaiChuoiValue, error: loaiChuoiError } = normalizeLoaiChuoi(loaiChuoi);
    if (loaiChuoiError) return res.status(400).json({ error: loaiChuoiError });
    const { value: maQLKVValue } = normalizeMaQLKV(maQLKV);
    const { value: mienValue } = normalizeMien(mien);
    const { value: vungQLValue } = normalizeVungQL(vungQL);

    const row = {
      maDiem: String(maDiem).trim(),
      maStkCu: Array.isArray(maStkCu) ? maStkCu.map(s => String(s).trim()).filter(Boolean) : parseStkList(maStkCu),
      maStkMoi: Array.isArray(maStkMoi) ? maStkMoi.map(s => String(s).trim()).filter(Boolean) : parseStkList(maStkMoi),
      tenSieuThi: tenSieuThi ? String(tenSieuThi).trim() : null,
      buId: buId ? String(buId).trim() : null,
      loaiChuoi: loaiChuoiValue,
      maQLKV: maQLKVValue,
      mien: mienValue,
      vungQL: vungQLValue
    };

    const pool = await getPool('ADMIN');
    const others = (await loadMappingRows(pool)).filter(r => makeKey(r.maDiem) !== makeKey(row.maDiem));
    const conflicts = findDuplicateStkIds([row], others);
    if (conflicts.length) return res.status(400).json({ error: 'Phát hiện mã STK_ID trùng với mã Điểm khác — không lưu', conflicts });

    const result = await upsertDiemStkMapping(pool, [row], req.admin.username);
    await logAction(req, { module: 'Ánh xạ Điểm - STK_ID', actionType: 'SUA_ANH_XA_DIEM_STK', targetObject: row.maDiem, description: `Sửa ánh xạ mã Điểm "${row.maDiem}"` });
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/bulk-delete', requireMenuEdit('diem-stk-mapping'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.DiemStkMapping', label: 'DELETED.MaDiem', module: 'Ánh xạ Điểm - STK_ID', actionType: 'XOA_ANH_XA_DIEM_STK', what: 'ánh xạ mã Điểm'
}));

router.delete('/:id', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM etl.DiemStkMapping OUTPUT DELETED.MaDiem WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng ánh xạ' });
    const { MaDiem } = result.recordset[0];
    await logAction(req, { module: 'Ánh xạ Điểm - STK_ID', actionType: 'XOA_ANH_XA_DIEM_STK', targetObject: MaDiem, description: `Xoá ánh xạ mã Điểm "${MaDiem}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Tải "file mẫu" đúng khuôn cột — điền rồi nhập lại được luôn qua POST
// /import bên dưới.
router.get('/template', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const buffer = await buildDiemStkMappingTemplate();
    sendXlsx(res, buffer, 'mau-anh-xa-diem-stk.xlsx');
  } catch (err) { next(err); }
});

// Xuất TOÀN BỘ ánh xạ đang lưu ra Excel — đúng khuôn cột file mẫu.
router.get('/export', requireMenuEdit('diem-stk-mapping'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi, BuId, LoaiChuoi, MaQLKV, Mien, VungQL
      FROM etl.DiemStkMapping
      ORDER BY MaDiem
    `);
    const rows = result.recordset.map(r => ({
      maDiem: r.MaDiem, maStkCu: parseStkList(r.MaStkCu), maStkMoi: parseStkList(r.MaStkMoi), tenSieuThi: r.TenSieuThi,
      buId: r.BuId, loaiChuoi: r.LoaiChuoi, maQLKV: r.MaQLKV, mien: r.Mien, vungQL: r.VungQL
    }));
    const buffer = await buildDiemStkMappingExport(rows);
    sendXlsx(res, buffer, 'anh-xa-diem-stk.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('diem-stk-mapping'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    let parsed;
    try {
      parsed = await parseDiemStkMappingFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing } = parsed;
    const rows = dropDuplicateRows(parsed.rows, r => makeKey(r.maDiem), r => `Mã Điểm "${r.maDiem}"`, rowErrors);
    if (!rows.length) {
      return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    }
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);

    const pool = await getPool('ADMIN');
    const existing = await loadMappingRows(pool);
    const plan = planImport({
      rows, existing, missing, keyOf: r => makeKey(r.maDiem),
      fields: ['maStkCu', 'maStkMoi', 'tenSieuThi', 'buId', 'loaiChuoi', 'maQLKV', 'mien', 'vungQL'], replaceAll: wantsReplaceAll(req.body)
    });
    // CHẶN HẲN toàn bộ file nếu phát hiện trùng mã STK_ID giữa 2 mã Điểm
    // khác nhau — xem chú thích lib/diemStkMappingImport.js: đây là lỗi cấu
    // hình nghiêm trọng (cộng trùng doanh thu), KHÔNG chỉ bỏ qua đúng dòng
    // lỗi như các file import khác trong repo.
    const conflicts = findDuplicateStkIds(rows, plan.notInFile.filter(r => !plan.toDelete.includes(r)));
    if (conflicts.length) {
      return res.status(400).json({
        error: `Phát hiện ${conflicts.length} mã STK_ID trùng giữa các mã Điểm khác nhau — ĐÃ HUỶ TOÀN BỘ lượt nhập (không có dòng nào được lưu), sửa lại file rồi nhập lại`,
        conflicts
      });
    }

    const confirm = askReplaceConfirm(req.body, [{ label: 'Ánh xạ Điểm - STK_ID', plan, describe: r => `${r.maDiem} ${r.tenSieuThi || ''}`.trim() }]);
    if (confirm) return res.json(confirm);

    await upsertDiemStkMapping(pool, rows, req.admin.username);
    await deleteByIds(() => pool.request(), 'etl.DiemStkMapping', plan.toDelete);
    await logAction(req, { module: 'Ánh xạ Điểm - STK_ID', actionType: 'NHAP_ANH_XA_DIEM_STK', targetObject: 'DiemStkMapping', description: `Nhập file ánh xạ Điểm-STK_ID: ${planText(plan)}` });
    res.json({ ...planSummary(plan), rowErrors });
  } catch (err) { next(err); }
});

module.exports = router;
