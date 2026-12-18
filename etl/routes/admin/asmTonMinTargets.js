// routes/admin/asmTonMinTargets.js — Trang "Tồn min ASM": upload file Excel
// (1 sheet) ghi vào etl.AsmTonMinTargets — xem chú thích đầy đủ tại CREATE
// TABLE trong etl-db/schema.sql. Dùng cho báo cáo "ASM"
// (rp-server/lib/asmRunner.js). Dùng pool "ADMIN" chung. Mirror ĐÚNG mẫu
// routes/admin/stockAlertThresholds.js (storeScope, filterByScope) — KHÁC
// Ở CHỖ import CHẶN NGAY (các) MaDiem là Kho (xem rejectKhoMaDiems()).
//
// Quyền: requireMenuEdit('asm-ton-min-targets') CHO MỌI THAO TÁC KỂ CẢ
// XEM — giống stock-alert-thresholds, ảnh hưởng trực tiếp báo cáo cảnh báo
// tồn/trạng thái mã quy hoạch, không có mức "chỉ xem" riêng.
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseAsmTonMinTargetsFile, replaceAsmTonMinTargets, distinctMaDiems, rejectKhoMaDiems,
  buildAsmTonMinTargetsTemplate, buildAsmTonMinTargetsExport
} = require('../../lib/asmTonMinTargetsImport');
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

// Dòng ngoài phạm vi (nếu storeScope !== null) bị LỌC BỎ hoàn toàn khỏi kết
// quả trả về — không phải chỉ ẩn trên UI, để người bị giới hạn không biết cả
// việc dòng đó tồn tại ở siêu thị khác.
function filterByScope(rows, storeScope, maDiemOf) {
  if (!storeScope) return rows;
  const scopeSet = new Set(storeScope);
  return rows.filter(r => scopeSet.has(maDiemOf(r)));
}

router.get('/', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaDiem, MaHang, TenChungTPTS, TonMin, ImportedAt, ImportedBy
      FROM etl.AsmTonMinTargets
      ORDER BY MaDiem, MaHang
    `);
    const rows = result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, maHang: r.MaHang, tenChungTPTS: r.TenChungTPTS,
      tonMin: r.TonMin, importedAt: r.ImportedAt, importedBy: r.ImportedBy
    }));
    res.json(filterByScope(rows, req.adminContext.storeScope, r => r.maDiem));
  } catch (err) { next(err); }
});

router.delete('/:id', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const { storeScope } = req.adminContext;

    const existing = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT MaHang, MaDiem FROM etl.AsmTonMinTargets WHERE Id = @id');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy Tồn min ASM' });
    const { MaHang, MaDiem } = existing.recordset[0];
    if (storeScope && !storeScope.includes(MaDiem)) return res.status(404).json({ error: 'Không tìm thấy Tồn min ASM' });

    await pool.request().input('id', sql.Int, req.params.id).query('DELETE FROM etl.AsmTonMinTargets WHERE Id = @id');
    await logAction(req, { module: 'Tồn min ASM', actionType: 'XOA_TON_MIN_ASM', targetObject: `${MaHang}/${MaDiem}`, description: `Xoá Tồn min ASM mã hàng "${MaHang}" tại siêu thị "${MaDiem}"` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.get('/template', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const buffer = await buildAsmTonMinTargetsTemplate();
    sendXlsx(res, buffer, 'mau-ton-min-asm.xlsx');
  } catch (err) { next(err); }
});

router.get('/export', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT MaDiem, MaHang, TenChungTPTS, TonMin FROM etl.AsmTonMinTargets ORDER BY MaDiem, MaHang
    `);
    const rows = result.recordset.map(r => ({ maDiem: r.MaDiem, maHang: r.MaHang, tenChungTPTS: r.TenChungTPTS, tonMin: r.TonMin }));
    const scoped = filterByScope(rows, req.adminContext.storeScope, r => r.maDiem);
    const buffer = await buildAsmTonMinTargetsExport(scoped);
    sendXlsx(res, buffer, 'ton-min-asm.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('asm-ton-min-targets'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    let parsed;
    try {
      parsed = await parseAsmTonMinTargetsFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rows, rowErrors } = parsed;
    const pool = await getPool('ADMIN');

    // Chặn Kho NGAY LÚC NHẬP (theo quy tắc CLAUDE.md "LOẠI TRỪ Kho" — ASM
    // không nằm trong ngoại lệ "Báo cáo tổng hợp doanh thu siêu thị") —
    // TỪ CHỐI CẢ FILE (không ghi gì), rõ ràng hơn lọc âm thầm lúc chạy báo
    // cáo (admin dễ hiểu nhầm "đã khai mà sao không thấy trong báo cáo").
    const khoMaDiems = await rejectKhoMaDiems(pool, distinctMaDiems(rows));
    if (khoMaDiems.length) {
      return res.status(400).json({
        error: `File có dòng thuộc Kho (không phải Mart/Minimart), ASM KHÔNG áp dụng cho Kho: ${khoMaDiems.join(', ')} — xoá các dòng này khỏi file rồi nhập lại`
      });
    }

    // Người bị giới hạn phạm vi siêu thị (bản 8.69) — TỪ CHỐI HẲN (không ghi
    // gì) nếu file có dòng thuộc siêu thị NGOÀI phạm vi của mình.
    const { storeScope } = req.adminContext;
    if (storeScope) {
      const scopeSet = new Set(storeScope);
      const outsideScope = distinctMaDiems(rows).filter(maDiem => !scopeSet.has(maDiem));
      if (outsideScope.length) {
        return res.status(400).json({
          error: `File có dòng thuộc siêu thị ngoài phạm vi được giao của bạn: ${outsideScope.join(', ')} — chỉ được nhập đúng siêu thị mình quản lý`
        });
      }
    }

    const count = await replaceAsmTonMinTargets(pool, rows, req.admin.username);
    await logAction(req, { module: 'Tồn min ASM', actionType: 'NHAP_TON_MIN_ASM', targetObject: 'AsmTonMinTargets', description: `Nhập file Tồn min ASM (thay ĐÚNG các siêu thị có trong file: ${distinctMaDiems(rows).join(', ') || '(không có dòng nào)'}): ${count} dòng` });
    res.json({ count, rowErrors });
  } catch (err) { next(err); }
});

module.exports = router;
