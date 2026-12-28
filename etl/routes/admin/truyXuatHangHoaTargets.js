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
const {
  planImport, duplicateChecker, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
} = require('../../lib/importPlan');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');
const { runJobIfNotAlreadyRunning } = require('../../jobs/scheduler');
const { effectiveSourceSystem } = require('../../jobs/runSync');
const { logError } = require('../../lib/systemLog');

const TRUYXUAT_DOMAIN = 'truy_xuat_hang_hoa';
const EPOCH = new Date('1970-01-01T00:00:00.000Z');

// triggerAutoBackfill (bản 14.22, theo yêu cầu người dùng — "tự động hoá
// bước backfill") — TỰ ĐỘNG làm thay 2 việc trước đây PHẢI nhờ IT/Dev
// chạy tay `node scripts/resyncTruyXuatHangHoaWatermark.js --confirm`
// mỗi khi thêm mã hàng MỚI vào watchlist: (1) reset watermark CẢ 2 job
// (Live + Lịch sử) về EPOCH — mirror đúng logic script đó (vẫn GIỮ LẠI
// file script để dùng tay khi cần, vd tự động lỗi/bị bỏ lỡ); (2) "Chạy
// thử" CẢ 2 job NGAY (không chờ tới lượt cron kế tiếp) — CHẠY NỀN (không
// `await`), vì job "Lịch sử" (DSMART16_EOM) có thể mất vài chục phút tới
// vài giờ — `await` ở ĐÂY sẽ treo luôn request HTTP `POST /import` của
// admin. Lỗi (nếu có) CHỈ ghi log server, KHÔNG làm hỏng response đã trả
// về admin (đã báo "đã nhập file" thành công).
//
// CHỈ lấy job `IsActive = 1` (mirror đúng `loadActiveJobs()` của
// scheduler) — admin có thể đã CHỦ Ý tắt 1 job (vd đang có sự cố nguồn),
// hành động "upload watchlist" của 1 admin KHÁC không được ép job đó
// chạy lại ngoài ý muốn.
//
// RESET TRƯỚC, CHẠY SAU — 2 BƯỚC TÁCH RIÊNG (phát hiện qua review độc
// lập) — Live và Lịch sử CÙNG `CustomConnectorKey`/`TargetDomain` (xem
// `seedTruyXuatHangHoaSync.js`) nên DÙNG CHUNG 1 resource
// `sp_getapplock` (cố ý, theo đúng thiết kế `effectiveSourceSystem()` ở
// `jobs/runSync.js` — 2 job ghi CÙNG domain không được chạy chồng nhau).
// Nếu reset-rồi-chạy-ngay TỪNG job một trong 1 vòng lặp, "Chạy thử" của
// job ĐẦU có thể bắt đầu giữ khoá đó TRƯỚC khi vòng lặp kịp xin khoá cho
// job THỨ HAI — khiến job thứ hai bị coi nhầm là "đang chạy dở" (bị
// CHÍNH job đầu mới được kích hoạt bởi ĐÚNG lượt gọi này chặn), dù trước
// đó KHÔNG có gì chạy cả. SỬA: xin khoá + reset watermark CHO CẢ job
// TRƯỚC (giữ khoá đủ ngắn — xin rồi nhả ngay qua commit), CHỈ SAU KHI đã
// làm xong ở vòng 1 cho MỌI job mới bắt đầu gọi "Chạy thử" nền ở vòng 2.
//
// BỎ QUA (không reset watermark) nếu job ĐANG CHẠY DỞ TỪ TRƯỚC — kiểm
// tra qua ĐÚNG khoá `sp_getapplock` CẤP CSDL mà `runWithCrossProcessLock()`
// (`jobs/runSync.js`) dùng để tự chặn chạy chồng, KHÔNG dùng `runningJobs`
// Set trong bộ nhớ của `jobs/scheduler.js` (SAI khi PM2 chạy cluster
// nhiều tiến trình, `deploy/ecosystem.config.js` — request `POST /import`
// này có thể rơi vào tiến trình KHÁC tiến trình đang thực sự chạy job).
// Khoá CẤP CSDL hoạt động ĐÚNG bất kể tiến trình/worker nào gọi.
// Xếp job bị khoá vào `skippedRunningJobNames` (KHÔNG phải lỗi thật) —
// nhưng LƯU Ý: job "Truy xuất hàng hoá" không dùng `ChunkWindowDays`,
// connector CHỈ đọc watchlist 1 LẦN DUY NHẤT lúc BẮT ĐẦU chạy
// (`etl/sources/truyXuatHangHoa.js:loadWatchlist()`) — lượt ĐANG CHẠY DỞ
// TỪ TRƯỚC chắc chắn KHÔNG thể đã gồm mã hàng VỪA thêm — PHẢI báo rõ cho
// admin biết CẦN chạy lại SAU KHI lượt hiện tại xong.
//
// `allowConnectRetry: true` (mặc định của `runJobObject`, KHÔNG truyền
// `false` như nút "Chạy thử" đồng bộ) — phát hiện qua review độc lập:
// `false` chỉ hợp lý khi ADMIN ĐANG CHỜ TRỰC TIẾP trên trình duyệt (nút
// "Chạy thử"); ở ĐÂY response đã trả về admin TRƯỚC khi lệnh này chạy
// (chạy nền, fire-and-forget) — không ai chờ cả, nên GIỮ retry 10 phút
// mặc định để tự phục hồi qua các lần mất kết nối DSMART16 tạm thời
// (lỗi đã biết, xem comment ở `getConnectionWithRetry()`), đúng tinh
// thần "tự động, không cần ai can thiệp" mà tính năng này hướng tới.
//
// ⚠️ KHÔNG trì hoãn sang giờ thấp điểm (cân nhắc rồi KHÔNG áp dụng) —
// script tay cũ chỉ GHI CHÚ "nên chạy ngoài giờ cao điểm", không có cơ
// chế ép buộc nào, và cơ chế slot/chunk sẵn có (`acquireSlot()`, xem
// `jobs/scheduler.js`) đã nhường chỗ cho job khác giữa các chunk — admin
// đã có thể tự bấm "Chạy thử" bất kỳ lúc nào từ trước, tính năng này
// không làm xấu đi rủi ro đó, chỉ bớt 1 bước bấm.
//
// Trả về `{ triggeredJobNames, skippedRunningJobNames, failedJobNames }` —
// 3 danh sách TÁCH RIÊNG vì khác hẳn nghĩa: "skipped" KHÔNG phải lỗi
// (đang chạy ở nơi khác, cần backfill lại SAU), "failed" MỚI là lỗi
// thật. KHÔNG ném lỗi khi 1 trong nhiều job lỗi (job KHÁC có thể đã reset
// + chạy nền thành công). NÉM LỖI THẬT SỰ chỉ khi KHÔNG CÒN job BẬT nào
// cho domain.
async function triggerAutoBackfill(pool) {
  const jobsResult = await pool.request()
    .input('domain', sql.VarChar(50), TRUYXUAT_DOMAIN)
    .query('SELECT * FROM etl.SyncJobs WHERE TargetDomain = @domain AND IsActive = 1');
  const jobs = jobsResult.recordset;
  if (!jobs.length) {
    throw new Error(`Không tìm thấy job đồng bộ ĐANG BẬT nào trỏ domain "${TRUYXUAT_DOMAIN}" — chạy scripts/seedTruyXuatHangHoaSync.js hoặc kiểm tra lại trạng thái Bật/Tắt của 2 job.`);
  }
  const skippedRunningJobNames = [];
  const failedJobNames = [];
  const jobsToRun = []; // Vòng 1: job đã reset watermark thành công, CHƯA chạy

  // Vòng 1 — xin khoá + reset watermark cho TỪNG job, KHÔNG chạy gì cả.
  for (const job of jobs) {
    let transaction;
    try {
      transaction = new sql.Transaction(pool);
      await transaction.begin();
      const lockRequest = new sql.Request(transaction);
      const lockResult = await lockRequest
        .input('resource', sql.NVarChar(255), `etl_domain_${effectiveSourceSystem(job)}_${job.TargetDomain}`)
        .query(`
          DECLARE @res INT;
          EXEC @res = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 0;
          SELECT @res AS LockResult;
        `);
      if (lockResult.recordset[0].LockResult < 0) {
        // Job đang chạy TỪ TRƯỚC (tiến trình này, tiến trình/worker khác,
        // HOẶC job "anh em" cùng khoá đã xử lý ở lượt trước trong CHÍNH
        // vòng 1 này) — BỎ QUA, không reset.
        await transaction.rollback().catch(() => {});
        logError(`⚠️  [${job.Name}] đang chạy dở (1 tiến trình khác, hoặc chính job này) — BỎ QUA reset watermark tự động lúc này — cần tự chạy lại sau khi lượt hiện tại xong (watchlist đọc 1 lần lúc BẮT ĐẦU, lượt đang chạy CHẮC CHẮN chưa gồm mã mới vừa thêm).`);
        skippedRunningJobNames.push(job.Name);
        continue;
      }
      const resetRequest = new sql.Request(transaction);
      await resetRequest
        .input('id', sql.Int, job.Id)
        .input('ts', sql.DateTime2, EPOCH)
        .query(`
          MERGE etl.SyncState AS target
          USING (SELECT @id AS SyncJobId) AS src ON target.SyncJobId = src.SyncJobId
          WHEN MATCHED THEN UPDATE SET LastSyncedAt = @ts
          WHEN NOT MATCHED THEN INSERT (SyncJobId, LastSyncedAt) VALUES (@id, @ts);
        `);
      await transaction.commit(); // Nhả khoá NGAY — job 2 trong vòng này không bị job 1 chặn oan.
      jobsToRun.push(job);
    } catch (err) {
      await transaction?.rollback().catch(() => {});
      failedJobNames.push(job.Name);
      logError(`⛔ Lỗi reset watermark job "${job.Name}" lúc tự động backfill: ${err.message}`);
    }
  }

  // Vòng 2 — CHỈ SAU KHI vòng 1 đã xử lý xong MỌI job mới bắt đầu "Chạy
  // thử" nền — tránh job vừa reset ở vòng 1 giữ khoá sớm, khiến job
  // "anh em" còn lại trong CHÍNH vòng 1 bị coi nhầm là "đang chạy dở".
  //
  // CHẠY TUẦN TỰ (await TỪNG job, KHÔNG gọi song song — phát hiện qua
  // review độc lập) — Live và Lịch sử DÙNG CHUNG đúng 1 resource
  // `sp_getapplock` (cố ý, xem chú thích đầu hàm). Gọi cả 2
  // `runJobIfNotAlreadyRunning()` CÙNG LÚC (không `await` lẫn nhau) sẽ
  // khiến 2 job TRANH NHAU đúng khoá đó ngay lập tức — job THUA tự coi
  // như "có người khác đang chạy" rồi IM LẶNG bỏ qua lượt này (hành vi
  // gốc của `runWithCrossProcessLock()`, không phải lỗi) — nhưng vì job
  // nhẹ (Live) hầu như LUÔN thắng job nặng (Lịch sử, chậm khởi động
  // hơn), job "Lịch sử" — đúng job cần cho việc backfill LỊCH SỬ — có
  // thể bị bỏ lỡ hoàn toàn dù response đã báo "đã tự động" thành công.
  // CHẠY TUẦN TỰ (`await` xong job này mới gọi job kế) loại hẳn race
  // này — không có 2 job nào tranh khoá CÙNG LÚC nữa. Toàn bộ vòng này
  // vẫn chạy NỀN (hàm `triggerAutoBackfill()` được gọi KHÔNG `await`
  // bởi route, xem bên dưới), không treo response HTTP.
  (async () => {
    for (const job of jobsToRun) {
      try {
        await runJobIfNotAlreadyRunning(job);
      } catch (err) {
        logError(`⛔ [${job.Name}] Lỗi khi tự động backfill (sau khi thêm mã hàng mới ở "Truy xuất hàng hoá — Mã hàng theo dõi"): ${err.message}`);
      }
    }
  })();

  return { triggeredJobNames: jobsToRun.map(j => j.Name), skippedRunningJobNames, failedJobNames };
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
    let autoBackfillSkippedRunning = false;
    let autoBackfillFailed = false;
    if (inserted > 0) {
      try {
        const { triggeredJobNames, skippedRunningJobNames, failedJobNames } = await triggerAutoBackfill(pool);
        // CHỈ báo "đã tự động" khi THẬT SỰ có ít nhất 1 job reset + chạy
        // được (phát hiện qua review độc lập — tránh báo nhầm "đã tự động"
        // khi toàn bộ job đều lỗi reset watermark, dù hàm không ném lỗi).
        autoBackfillTriggered = triggeredJobNames.length > 0;
        // skippedRunning TÁCH RIÊNG failed (phát hiện qua review độc lập) —
        // KHÔNG phải lỗi thật (job đang chạy dở, tự xong), không nên hiện
        // như "bị lỗi" khiến admin tưởng cần can thiệp ngay.
        autoBackfillSkippedRunning = skippedRunningJobNames.length > 0;
        autoBackfillFailed = failedJobNames.length > 0;
      } catch (err) {
        // KHÔNG để lỗi backfill làm hỏng response "đã nhập file thành
        // công" — admin vẫn cần biết đã nhập xong, chỉ là backfill lỗi,
        // có thể tự chạy tay script cũ để khắc phục.
        autoBackfillFailed = true;
        logError(`⛔ Lỗi khi tự động backfill "Truy xuất hàng hoá - Mã hàng theo dõi" sau import: ${err.message}`);
      }
    }
    res.json({ ...planSummary(plan), rowErrors, autoBackfillTriggered, autoBackfillSkippedRunning, autoBackfillFailed });
  } catch (err) { next(err); }
});

module.exports = router;
