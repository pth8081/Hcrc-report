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
const { fetchSupplierInfoByMaHang } = require('../../lib/supplierLookupEtl');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute } = require('../../lib/bulkDelete');
const {
  planImport, duplicateChecker, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
} = require('../../lib/importPlan');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');
const { runJobIfNotAlreadyRunning } = require('../../jobs/scheduler');
const { resetSyncState } = require('../../lib/syncStateReset');
const { logError } = require('../../lib/systemLog');

const TRUYXUAT_DOMAIN = 'truy_xuat_hang_hoa';

// Có mã hàng MỚI thì tự lấy lại toàn bộ bill cũ (bản 14.22, viết lại ở bản 16.1): đặt lại mốc của cả 2 job (Live + Lịch sử) rồi chạy ngay ở nền, vì job Lịch
// sử có thể mất vài chục phút tới vài giờ. Lỗi lúc chạy chỉ ghi log, lượt theo lịch sau đó chạy tiếp từ mốc đã lưu.
// - Chỉ job đang BẬT: admin đã chủ ý tắt thì không ép chạy.
// - Job đang chạy dở vẫn đặt lại mốc được: lượt đó tự nhận ra và đọc lại từ đầu với danh sách mã mới, xem lib/syncStateReset.js.
// - Đặt lại mốc CẢ 2 job trước, rồi mới chạy TUẦN TỰ: 2 job chung 1 khoá, gọi song song thì tranh nhau.
async function triggerAutoBackfill(pool) {
  const jobsResult = await pool.request()
    .input('domain', sql.VarChar(50), TRUYXUAT_DOMAIN)
    .query('SELECT * FROM etl.SyncJobs WHERE TargetDomain = @domain AND IsActive = 1');
  const jobs = jobsResult.recordset;
  if (!jobs.length) {
    throw new Error(`Không tìm thấy job đồng bộ ĐANG BẬT nào trỏ domain "${TRUYXUAT_DOMAIN}" — chạy scripts/seedTruyXuatHangHoaSync.js hoặc kiểm tra lại trạng thái Bật/Tắt của 2 job.`);
  }
  for (const job of jobs) await resetSyncState(pool, job.Id);
  (async () => {
    for (const job of jobs) {
      try {
        await runJobIfNotAlreadyRunning(job, { waitForLock: true });
      } catch (err) {
        logError(`⛔ [${job.Name}] Lỗi khi tự động lấy lịch sử cho mã hàng mới (trang "Truy xuất hàng hoá — Mã hàng theo dõi"): ${err.message}`);
      }
    }
  })();
}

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
    // Tự điền Mã NCC/Tên NCC (bản 14.21, theo yêu cầu người dùng — thấy
    // NGAY ở đây, không chỉ ở sheet "Mã hàng theo dõi" của báo cáo) — tra
    // qua domain `nhaphang_sku_nganhhang`, rồi `don_dat_hang` cho phiếu nhập
    // cũ (bản 16.0), trên CSDL DWH, GIỐNG hệt cách báo cáo đang làm (xem lib/supplierLookupEtl.js). Mã hàng chưa từng
    // nhập trong 730 ngày gần nhất → để TRỐNG, không phải lỗi.
    let supplierMap = new Map();
    try {
      const dwhPool = await getPool('DWH');
      supplierMap = await fetchSupplierInfoByMaHang(dwhPool, result.recordset.map(r => r.MaHang));
    } catch (lookupErr) {
      // KHÔNG để lỗi tra NCC làm hỏng cả danh sách (vd DWH tạm mất kết
      // nối) — vẫn trả về danh sách Mã hàng, chỉ thiếu cột NCC lượt này.
      console.error('⚠️  Không tra được Mã NCC/Tên NCC (Truy xuất hàng hoá - Mã hàng theo dõi):', lookupErr.message);
    }
    res.json(result.recordset.map(r => {
      const info = supplierMap.get(String(r.MaHang || '').trim());
      return {
        id: r.Id, maHang: r.MaHang, ghiChu: r.GhiChu, importedAt: r.ImportedAt, importedBy: r.ImportedBy,
        maNcc: info?.maNcc || null, tenNcc: info?.tenNcc || null
      };
    }));
  } catch (err) { next(err); }
});

router.post('/bulk-delete', requireMenuEdit('truy-xuat-hang-hoa-targets'), bulkDeleteRoute({
  pool: 'ADMIN', table: 'etl.TruyXuatHangHoaTargets', label: 'DELETED.MaHang', module: 'Truy xuất hàng hoá - Mã hàng theo dõi', actionType: 'XOA_TRUYXUAT_HANGHOA_TARGET', what: 'mã hàng theo dõi'
}));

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

    const duplicates = duplicateChecker(req.body);
    let parsed;
    try {
      parsed = await parseTruyXuatHangHoaTargetsFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing } = parsed;
    const rows = duplicates.drop(parsed.rows, r => makeKey(r.maHang), r => `Mã hàng "${r.maHang}"`, rowErrors);
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng dữ liệu hợp lệ nào trong file', rowErrors });
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);
    const question = duplicates.question();
    if (question) return res.json(question);

    const pool = await getPool('ADMIN');
    const existing = (await pool.request().query('SELECT Id AS id, MaHang AS maHang, GhiChu AS ghiChu FROM etl.TruyXuatHangHoaTargets')).recordset;
    const plan = planImport({
      rows, existing, missing, keyOf: r => makeKey(r.maHang), fields: ['ghiChu'], keepBlank: ['ghiChu'], replaceAll: wantsReplaceAll(req.body)
    });
    const confirm = askReplaceConfirm(req.body, [{ label: 'Mã hàng theo dõi', plan, describe: r => r.maHang }]);
    if (confirm) return res.json(confirm);

    const { inserted } = await upsertTruyXuatHangHoaTargets(pool, rows, req.admin.username);
    await deleteByIds(() => pool.request(), 'etl.TruyXuatHangHoaTargets', plan.toDelete);
    await logAction(req, { module: 'Truy xuất hàng hoá - Mã hàng theo dõi', actionType: 'NHAP_TRUYXUAT_HANGHOA_TARGET', targetObject: 'TruyXuatHangHoaTargets', description: `Nhập file mã hàng theo dõi: ${planText(plan)}` });

    // TỰ ĐỘNG backfill (bản 14.22) — chỉ khi THỰC SỰ có mã hàng MỚI (cập
    // nhật Ghi chú cho mã đã có sẵn KHÔNG cần quét lại gì).
    let autoBackfillTriggered = false;
    let autoBackfillFailed = false;
    if (inserted > 0) {
      try {
        await triggerAutoBackfill(pool);
        autoBackfillTriggered = true;
      } catch (err) {
        autoBackfillFailed = true;
        logError(`⛔ Lỗi khi tự động lấy lịch sử "Truy xuất hàng hoá - Mã hàng theo dõi" sau khi nhập file: ${err.message}`);
      }
    }
    res.json({ ...planSummary(plan), rowErrors, autoBackfillTriggered, autoBackfillFailed });
  } catch (err) { next(err); }
});

module.exports = router;
