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
  parseAsmTonMinTargetsFile, lookupCoreList, writeAsmTonMin,
  distinctMaDiems, distinctMaDiemsFromNhom, rejectKhoMaDiems,
  buildAsmTonMinTargetsTemplate, buildAsmTonMinTargetsExport
} = require('../../lib/asmTonMinTargetsImport');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute, storeScopeLimit } = require('../../lib/bulkDelete');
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
      SELECT Id, MaDiem, MaHang, TenChungTPTS, TonMin, DS2026DuKien, LaMaCore, ImportedAt, ImportedBy
      FROM etl.AsmTonMinTargets
      ORDER BY MaDiem, MaHang
    `);
    const rows = result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, maHang: r.MaHang, tenChungTPTS: r.TenChungTPTS,
      tonMin: r.TonMin, ds2026DuKien: r.DS2026DuKien, laMaCore: !!r.LaMaCore,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    }));
    res.json(filterByScope(rows, req.adminContext.storeScope, r => r.maDiem));
  } catch (err) { next(err); }
});

// GET /nhom-nganh-hang — danh sách "Nhóm ngành hàng" (sheet "Recap 2" mới,
// 19/12/2026) — CHỈ XEM/XOÁ qua trang admin, sửa/thêm mới qua upload file
// (đúng tinh thần route chính ở trên, KHÔNG làm form nhập tay riêng).
router.get('/nhom-nganh-hang', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const result = await pool.request().query(`
      SELECT Id, MaDiem, MaNganhHang, NhomLon, ImportedAt, ImportedBy
      FROM etl.AsmNganhHangNhom
      ORDER BY MaDiem, MaNganhHang
    `);
    const rows = result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, maNganhHang: r.MaNganhHang, nhomLon: r.NhomLon,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    }));
    res.json(filterByScope(rows, req.adminContext.storeScope, r => r.maDiem));
  } catch (err) { next(err); }
});

router.post('/nhom-nganh-hang/bulk-delete', requireMenuEdit('asm-ton-min-targets'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.AsmNganhHangNhom', label: "DELETED.MaDiem, '/', DELETED.MaNganhHang", module: 'Tồn min ASM', actionType: 'XOA_NHOM_NGANH_HANG_ASM', what: 'dòng nhóm ngành hàng', scope: storeScopeLimit
}));
router.post('/bulk-delete', requireMenuEdit('asm-ton-min-targets'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.AsmTonMinTargets', label: "DELETED.MaHang, '/', DELETED.MaDiem", module: 'Tồn min ASM', actionType: 'XOA_TON_MIN_ASM', what: 'mã hàng Tồn min ASM', scope: storeScopeLimit
}));

router.delete('/nhom-nganh-hang/:id', requireMenuEdit('asm-ton-min-targets'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const { storeScope } = req.adminContext;

    const existing = await pool.request().input('id', sql.Int, req.params.id)
      .query('SELECT MaNganhHang, MaDiem FROM etl.AsmNganhHangNhom WHERE Id = @id');
    if (!existing.recordset.length) return res.status(404).json({ error: 'Không tìm thấy Nhóm ngành hàng' });
    const { MaNganhHang, MaDiem } = existing.recordset[0];
    if (storeScope && !storeScope.includes(MaDiem)) return res.status(404).json({ error: 'Không tìm thấy Nhóm ngành hàng' });

    await pool.request().input('id', sql.Int, req.params.id).query('DELETE FROM etl.AsmNganhHangNhom WHERE Id = @id');
    await logAction(req, { module: 'Tồn min ASM', actionType: 'XOA_NHOM_NGANH_HANG_ASM', targetObject: `${MaNganhHang}/${MaDiem}`, description: `Xoá Nhóm ngành hàng ASM "${MaNganhHang}" tại siêu thị "${MaDiem}"` });
    res.json({ ok: true });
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
      SELECT MaDiem, MaHang, TenChungTPTS, TonMin, LaMaCoreNhapTay FROM etl.AsmTonMinTargets ORDER BY MaDiem, MaHang
    `);
    const rows = result.recordset.map(r => ({
      maDiem: r.MaDiem, maHang: r.MaHang, tenChungTPTS: r.TenChungTPTS, tonMin: r.TonMin,
      laMaCoreNhapTay: r.LaMaCoreNhapTay
    }));
    const scoped = filterByScope(rows, req.adminContext.storeScope, r => r.maDiem);

    const nhomResult = await pool.request().query(`
      SELECT MaDiem, MaNganhHang, NhomLon FROM etl.AsmNganhHangNhom ORDER BY MaDiem, MaNganhHang
    `);
    const nhomRows = nhomResult.recordset.map(r => ({ maDiem: r.MaDiem, maNganhHang: r.MaNganhHang, nhomLon: r.NhomLon }));
    const nhomScoped = filterByScope(nhomRows, req.adminContext.storeScope, r => r.maDiem);

    const buffer = await buildAsmTonMinTargetsExport(scoped, nhomScoped);
    sendXlsx(res, buffer, 'ton-min-asm.xlsx');
  } catch (err) { next(err); }
});

router.post('/import', requireMenuEdit('asm-ton-min-targets'), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseAsmTonMinTargetsFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { missing, rowErrors, nhomRowErrors } = parsed;
    const keyOf = r => makeKey(r.maDiem, r.maHang);
    const nhomKeyOf = r => makeKey(r.maDiem, r.maNganhHang);
    let rows = duplicates.drop(parsed.rows, keyOf, r => `Mã hàng "${r.maHang}" siêu thị "${r.maDiem}"`, rowErrors);
    const nhomRows = duplicates.drop(parsed.nhomRows, nhomKeyOf, r => `Ngành hàng "${r.maNganhHang}" siêu thị "${r.maDiem}"`, nhomRowErrors);
    if (!rows.length && !nhomRows.length) {
      return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors: [...rowErrors, ...nhomRowErrors] });
    }
    const pool = await getPool('ADMIN');

    // Chặn Kho NGAY LÚC NHẬP (theo quy tắc CLAUDE.md "LOẠI TRỪ Kho" — ASM
    // không nằm trong ngoại lệ "Báo cáo tổng hợp doanh thu siêu thị") —
    // TỪ CHỐI CẢ FILE (không ghi gì), rõ ràng hơn lọc âm thầm lúc chạy báo
    // cáo (admin dễ hiểu nhầm "đã khai mà sao không thấy trong báo cáo").
    // Kiểm tra CẢ 2 sheet (Ton min ASM + Nhom nganh hang, bản mới
    // 19/12/2026) — mỗi sheet đều khoá theo MaDiem riêng.
    const allMaDiems = [...new Set([...distinctMaDiems(rows), ...distinctMaDiemsFromNhom(nhomRows)])];
    const khoMaDiems = await rejectKhoMaDiems(pool, allMaDiems);
    if (khoMaDiems.length) {
      return res.status(400).json({
        error: `File có dòng thuộc Kho (không phải Mart/Minimart), ASM KHÔNG áp dụng cho Kho: ${khoMaDiems.join(', ')} — xoá các dòng này khỏi file rồi nhập lại`
      });
    }

    // Người bị giới hạn phạm vi siêu thị (bản 8.69) — TỪ CHỐI HẲN (không ghi
    // gì) nếu file có dòng thuộc siêu thị NGOÀI phạm vi của mình (CẢ 2
    // sheet).
    const { storeScope } = req.adminContext;
    if (storeScope) {
      const scopeSet = new Set(storeScope);
      const outsideScope = allMaDiems.filter(maDiem => !scopeSet.has(maDiem));
      if (outsideScope.length) {
        return res.status(400).json({
          error: `File có dòng thuộc siêu thị ngoài phạm vi được giao của bạn: ${outsideScope.join(', ')} — chỉ được nhập đúng siêu thị mình quản lý`
        });
      }
    }

    // "Thay toàn bộ" thay cả danh sách của sheet (bản 16.9), kể cả siêu thị không có trong file; người bị giới hạn phạm vi thì chỉ các siêu thị được giao.
    const replaceAll = wantsReplaceAll(req.body);
    const loadByStore = async (columns, table, maDiems) => {
      if (!maDiems.length) return [];
      const stores = replaceAll ? storeScope : maDiems;
      const where = stores ? `WHERE MaDiem IN (${stores.map(m => `N'${m.replace(/'/g, "''")}'`).join(', ')})` : '';
      return (await pool.request().query(`SELECT Id AS id, MaDiem AS maDiem, ${columns} FROM ${table} ${where}`)).recordset;
    };
    const existing = await loadByStore(
      'MaHang AS maHang, TenChungTPTS AS tenChungTPTS, TonMin AS tonMin, DS2026DuKien AS ds2026DuKien, LaMaCore AS laMaCore, LaMaCoreNhapTay AS laMaCoreNhapTay',
      'etl.AsmTonMinTargets', distinctMaDiems(rows)
    );
    const existingNhom = await loadByStore('MaNganhHang AS maNganhHang, NhomLon AS nhomLon', 'etl.AsmNganhHangNhom', distinctMaDiemsFromNhom(nhomRows));
    const oldByKey = new Map(existing.map(r => [keyOf(r), r]));

    if (missing.some(m => m.field === 'tonMin')) {
      rows = rows.filter(r => {
        if (!oldByKey.has(keyOf(r))) rowErrors.push(`Mã hàng "${r.maHang}" siêu thị "${r.maDiem}" là mã mới nên phải có TonMin, nhưng file không có cột này`);
        return oldByKey.has(keyOf(r));
      });
      if (!rows.length && !nhomRows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });
    }
    const blocked = replaceBlockedByErrors(req.body, [...rowErrors, ...nhomRowErrors]);
    if (blocked) return res.status(400).json(blocked);
    const question = duplicates.question();
    if (question) return res.json(question);

    const makePlan = () => planImport({
      rows, existing, missing, keyOf, fields: ['tenChungTPTS', 'tonMin', 'ds2026DuKien', 'laMaCore', 'laMaCoreNhapTay'], replaceAll
    });
    let plan = makePlan();
    const nhomPlan = planImport({
      rows: nhomRows, existing: existingNhom, keyOf: nhomKeyOf, fields: ['nhomLon'], replaceAll
    });
    const scopeText = storeScope ? `của siêu thị ${storeScope.join(', ')}` : 'của tất cả siêu thị';
    const confirm = askReplaceConfirm(req.body, [
      { label: `Tồn min ${scopeText}`, plan, describe: r => `${r.maHang} (${r.maDiem})` },
      { label: `Nhóm ngành hàng ${scopeText}`, plan: nhomPlan, describe: r => `${r.maNganhHang} (${r.maDiem})` }
    ]);
    if (confirm) return res.json(confirm);

    // Mã nào đã nhập LaMaCore (ở file này, hoặc lần trước nếu file không có cột) thì theo đúng giá trị đó.
    // Mã chưa nhập: hỏi có điền theo "Danh sách hàng Core" không; không đồng ý thì để nguyên giá trị cũ.
    const blankCoreRows = rows.filter(r => r.laMaCoreNhapTay === null);
    const { isCore, storesWithoutCoreList } = await lookupCoreList(pool, blankCoreRows);
    const lookupRows = blankCoreRows.filter(r => isCore(r) !== null);
    const { fillCore } = req.body;
    if (lookupRows.length && fillCore !== 'true' && fillCore !== 'false') {
      return res.json({
        needsConfirm: 'core', blankCount: lookupRows.length, coreCount: lookupRows.filter(isCore).length,
        stores: distinctMaDiems(lookupRows)
      });
    }
    let autoCoreCount = 0;
    for (const r of rows) {
      const old = oldByKey.get(keyOf(r));
      if (r.laMaCoreNhapTay !== null) r.laMaCore = r.laMaCoreNhapTay;
      else if (fillCore === 'true' && isCore(r) !== null) {
        r.laMaCore = isCore(r);
        if (r.laMaCore) autoCoreCount++;
      } else {
        r.laMaCore = old ? old.laMaCore : false;
        r.laMaCoreNhapTay = old ? old.laMaCoreNhapTay : null;
      }
    }
    plan = makePlan(); // đếm lại sau khi đã chốt mã Core

    await writeAsmTonMin(pool, {
      rows, oldRows: [...plan.matched, ...plan.toDelete], nhomRows, oldNhomRows: [...nhomPlan.matched, ...nhomPlan.toDelete]
    }, req.admin.username);
    const coreFill = lookupRows.length ? fillCore === 'true' : null; // null = không có gì để hỏi
    await logAction(req, { module: 'Tồn min ASM', actionType: 'NHAP_TON_MIN_ASM', targetObject: 'AsmTonMinTargets', description: `Nhập file Tồn min ASM (file có siêu thị ${allMaDiems.join(', ')}): Tồn min ${planText(plan)}; Nhóm ngành hàng ${planText(nhomPlan)}${coreFill ? `; điền ${autoCoreCount} mã Core theo danh sách` : ''}` });
    // DS2026DuKien: file mẫu mới không còn cột này nên không báo thiếu. LaMaCore: đã báo riêng ở coreFill.
    plan.missingColumns = plan.missingColumns.filter(c => c !== 'DS2026DuKien' && (coreFill === null || c !== 'LaMaCore'));
    res.json({
      parts: [{ label: 'Tồn min', ...planSummary(plan) }, ...(nhomRows.length ? [{ label: 'Nhóm ngành hàng', ...planSummary(nhomPlan) }] : [])],
      rowErrors, nhomRowErrors, coreFill, autoCoreCount, storesWithoutCoreList
    });
  } catch (err) { next(err); }
});

module.exports = router;
