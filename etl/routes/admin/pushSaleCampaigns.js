// routes/admin/pushSaleCampaigns.js — Trang "Chiến dịch Push Sale": quản lý
// chỉ tiêu theo mã hàng của từng chiến dịch Push Sale (menu "Báo cáo Mua
// hàng") — tạo chiến dịch, upload file mã hàng + chỉ tiêu, ghi vào
// dwh.PushSaleCampaigns/PushSaleCampaignSkus (xem chú thích đầy đủ tại
// CREATE TABLE trong dwh/schema.sql + "bc-push-sale.md"). Mirror ĐÚNG
// routes/admin/promoCampaigns.js — TÁI DÙNG pool "DWH_PROMO_IMPORTER" (cùng
// login dwh_promo_importer, xem dwh/grants.sql), KHÔNG tạo pool riêng.
//
// Quyền: requireMenuEdit('push-sale-campaigns') CHO MỌI THAO TÁC KỂ CẢ XEM —
// cùng tinh thần promo-campaigns (ảnh hưởng trực tiếp số liệu báo cáo, không
// có mức "chỉ xem").
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parsePushSaleSkuFile, savePushSaleSkus, findDuplicateSkus, matchPushSaleRows, leftoverSkus,
  buildPushSaleSkuTemplate, buildPushSaleSkuExport,
  validateNoMixedMaDiem, ALL_STORES_SENTINEL
} = require('../../lib/pushSaleImport');
const { parseStkList } = require('../../lib/diemStkMappingImport');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute, campaignLimit } = require('../../lib/bulkDelete');
const {
  planImport, duplicateQuestion, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText
} = require('../../lib/importPlan');
const { capList } = require('../../lib/forecastPostRows');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const POOL = 'DWH_PROMO_IMPORTER';

function sanitizeFileNamePart(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '-');
}

// AMBIGUOUS_STK — sentinel đánh dấu 1 mã kho (so KHÔNG phân biệt hoa/
// thường) trỏ về >1 mã Điểm KHÁC NHAU — xem loadDiemStkLookup() bên dưới.
const AMBIGUOUS_STK = Symbol('ambiguous-stk');

// loadDiemStkLookup — ĐÚNG pool 'ADMIN' (etl.DiemStkMapping KHÔNG nằm trong
// DWH_PROMO_IMPORTER — xem routes/admin/diemStkMapping.js). Trả về
// { byMaDiem, byStk } — 2 Map tra cứu KHÔNG phân biệt hoa/thường, value
// LUÔN giữ case THẬT {maDiem, tenSieuThi} đang lưu trong "Ánh xạ Điểm -
// STK_ID":
//   - byMaDiem: khoá = Mã Điểm viết HOA.
//   - byStk: khoá = mã kho (STK_ID, CẢ MaStkCu VÀ MaStkMoi) viết HOA — bản
//     12.24, theo yêu cầu người dùng: "tất cả match với mã STK, kể cả họ
//     gửi mã kho thì bạn match luôn vào, tự động match vào mã điểm" — admin
//     nghiệp vụ gửi file đôi khi dán NHẦM mã kho (STK_ID) thay vì Mã Điểm
//     vào cột "Mã ST" (xem resolveMaDiemRows() bên dưới) — hệ thống TỰ
//     NỘI SUY về đúng Mã Điểm của siêu thị đó thay vì chặn hẳn, SỬA LỖI
//     THAY người dùng. Mã kho trùng ở 2 mã Điểm khác nhau SAU KHI quy về
//     HOA (vd "abc1" ở mã Điểm A, "ABC1" ở mã Điểm B — hiếm, lỗi khai tay)
//     KHÔNG được `findDuplicateStkIds` ở routes/admin/diemStkMapping.js
//     bắt (hàm đó so khớp PHÂN BIỆT hoa/thường — SỬA LỖI THẬT phát hiện
//     qua review độc lập: comment bản đầu ghi NHẦM là "đã bị chặn" rồi
//     ghi đè im lặng, có thể gán NHẦM mã hàng sang siêu thị khác mà không
//     ai biết) — đánh dấu AMBIGUOUS_STK, resolveMaDiemRows() coi như
//     KHÔNG khớp (an toàn hơn đoán sai 1 trong 2 mã Điểm).
async function loadDiemStkLookup() {
  const adminPool = await getPool('ADMIN');
  const result = await adminPool.request().query('SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi FROM etl.DiemStkMapping WHERE IsActive = 1');
  const byMaDiem = new Map();
  const byStk = new Map();
  for (const r of result.recordset) {
    const maDiem = String(r.MaDiem).trim();
    const info = { maDiem, tenSieuThi: r.TenSieuThi };
    byMaDiem.set(maDiem.toUpperCase(), info);
    for (const stkRaw of [...parseStkList(r.MaStkCu), ...parseStkList(r.MaStkMoi)]) {
      const stk = stkRaw.toUpperCase();
      const existing = byStk.get(stk);
      if (existing === undefined) byStk.set(stk, info);
      else if (existing !== AMBIGUOUS_STK && existing.maDiem !== maDiem) byStk.set(stk, AMBIGUOUS_STK);
    }
  }
  return { byMaDiem, byStk };
}

// resolveMaDiemRows — với MỖI dòng (trừ 'ALL', giữ nguyên): thử khớp "Mã
// ST" như 1 MÃ ĐIỂM trước (ghi đè về ĐÚNG case chuẩn); KHÔNG khớp -> thử
// khớp như 1 MÃ KHO (STK_ID, bản 12.24 — xem chú thích loadDiemStkLookup())
// và TỰ NỘI SUY về đúng Mã Điểm của siêu thị đó (ghi đè LUÔN, không chỉ
// báo lỗi); KHÔNG khớp CẢ 2 kiểu, HOẶC khớp mã kho nhưng AMBIGUOUS_STK ->
// đẩy vào danh sách `invalid` (so khớp/dedup KHÔNG phân biệt hoa/thường,
// giữ case gốc admin gõ để hiện lại cho dễ đối chiếu), nơi gọi tự chặn.
// `autoMapped` — mô tả CÁC dòng đã tự nội suy từ mã kho, trả về cho admin
// biết hệ thống đã tự sửa gì (minh bạch, không âm thầm đổi dữ liệu mà
// không ai biết).
function resolveMaDiemRows(rows, diemLookup) {
  const invalid = [];
  const seenInvalid = new Set();
  const autoMapped = [];
  for (const r of rows) {
    if (r.maDiem === ALL_STORES_SENTINEL) continue;
    const upper = r.maDiem.toUpperCase();
    const byDiem = diemLookup.byMaDiem.get(upper);
    if (byDiem) { r.maDiem = byDiem.maDiem; continue; }
    const byStk = diemLookup.byStk.get(upper);
    if (byStk && byStk !== AMBIGUOUS_STK) {
      autoMapped.push(`Mã hàng "${r.maHang}": mã kho "${r.maDiem}" -> Mã Điểm "${byStk.maDiem}"${byStk.tenSieuThi ? ` (${byStk.tenSieuThi})` : ''}`);
      r.maDiem = byStk.maDiem;
      continue;
    }
    if (!seenInvalid.has(upper)) { invalid.push(r.maDiem); seenInvalid.add(upper); }
  }
  return { invalid, autoMapped };
}

async function loadCampaignActiveStatus(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query('SELECT IsActive FROM dwh.PushSaleCampaigns WHERE Id = @id');
  if (!result.recordset.length) return null;
  return !!result.recordset[0].IsActive;
}
const CAMPAIGN_CLOSED_MESSAGE = 'Chiến dịch đã đóng — bấm "Mở lại" ở danh sách chiến dịch trước khi sửa/nhập thêm dữ liệu.';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ok = /\.xlsx$/i.test(file.originalname);
    cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok);
  }
});

const router = express.Router();
router.use(requireAdminAuth);
router.use(requireMenuEdit('push-sale-campaigns'));

// ---- Chiến dịch ----
// parseOptionalDate (bản 12.48, theo yêu cầu người dùng — StartDate/EndDate
// TUỲ CHỌN) — '' hoặc thiếu -> null (KHÁC yêu cầu BẮT BUỘC của
// routes/admin/promoCampaigns.js). KHÔNG validate định dạng chi tiết —
// sql.Date tự báo lỗi SQL rõ ràng nếu chuỗi không parse được, đủ an toàn
// cho input từ <input type="date"> (luôn đúng "YYYY-MM-DD" hoặc rỗng).
function parseOptionalDate(value) {
  return value ? value : null;
}

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().query(`
      SELECT c.Id, c.Name, c.IsActive, c.StartDate, c.EndDate, c.CreatedAt, c.CreatedBy,
        (SELECT COUNT(*) FROM dwh.PushSaleCampaignSkus s WHERE s.CampaignId = c.Id) AS SkuCount
      FROM dwh.PushSaleCampaigns c
      ORDER BY c.CreatedAt DESC
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, name: r.Name, isActive: !!r.IsActive,
      startDate: r.StartDate, endDate: r.EndDate,
      createdAt: r.CreatedAt, createdBy: r.CreatedBy, skuCount: r.SkuCount
    })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, parseOptionalDate(startDate))
      .input('endDate', sql.Date, parseOptionalDate(endDate))
      .input('createdBy', sql.NVarChar(50), req.admin.username)
      .query(`
        INSERT INTO dwh.PushSaleCampaigns (Name, StartDate, EndDate, CreatedBy)
        OUTPUT INSERTED.Id
        VALUES (@name, @startDate, @endDate, @createdBy)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Chiến dịch Push Sale', actionType: 'TAO_CHIEN_DICH_PUSHSALE', targetObject: name, description: `Tạo chiến dịch "${name}" (Id ${id})` });
    res.status(201).json({ id });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, parseOptionalDate(startDate))
      .input('endDate', sql.Date, parseOptionalDate(endDate))
      .query('UPDATE dwh.PushSaleCampaigns SET Name = @name, StartDate = @startDate, EndDate = @endDate OUTPUT INSERTED.Id WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    await logAction(req, { module: 'Chiến dịch Push Sale', actionType: 'SUA_CHIEN_DICH_PUSHSALE', targetObject: name, description: `Sửa chiến dịch "${name}" (Id ${req.params.id})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.put('/:id/status', async (req, res, next) => {
  try {
    const { isActive } = req.body || {};
    if (typeof isActive !== 'boolean') return res.status(400).json({ error: 'Thiếu isActive (true/false)' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .query('UPDATE dwh.PushSaleCampaigns SET IsActive = @isActive OUTPUT INSERTED.Name WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const name = result.recordset[0].Name;
    await logAction(req, {
      module: 'Chiến dịch Push Sale', actionType: isActive ? 'MO_LAI_CHIEN_DICH_PUSHSALE' : 'DONG_CHIEN_DICH_PUSHSALE',
      targetObject: name, description: `${isActive ? 'Mở lại' : 'Đóng'} chiến dịch "${name}" (Id ${req.params.id})`
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const idReq = () => new sql.Request(tx).input('id', sql.Int, req.params.id);
      await idReq().query('DELETE FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @id');
      const result = await idReq().query('DELETE FROM dwh.PushSaleCampaigns OUTPUT DELETED.Name WHERE Id = @id');
      await tx.commit();
      if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
      await logAction(req, { module: 'Chiến dịch Push Sale', actionType: 'XOA_CHIEN_DICH_PUSHSALE', targetObject: result.recordset[0].Name, description: `Xoá chiến dịch "${result.recordset[0].Name}" (Id ${req.params.id}) — kèm toàn bộ mã hàng/chỉ tiêu` });
      res.json({ ok: true });
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  } catch (err) { next(err); }
});

// ---- SKU (chỉ tiêu) ----
router.get('/:id/skus', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const [result, { byMaDiem }] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT Id, MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedAt, ImportedBy
        FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
      `),
      loadDiemStkLookup()
    ]);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuName: r.SkuName,
      maDiem: r.MaDiem,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL ? 'Tất cả siêu thị' : (byMaDiem.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
      soLuongKeHoach: r.SoLuongKeHoach, doanhThuKeHoach: r.DoanhThuKeHoach, loiNhuanKeHoach: r.LoiNhuanKeHoach,
      tongDauTu: r.TongDauTu, dauTuNcc: r.DauTuNcc,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.get('/:id/skus/export', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const campaign = await pool.request().input('id', sql.Int, req.params.id).query('SELECT Name FROM dwh.PushSaleCampaigns WHERE Id = @id');
    if (!campaign.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const [result, { byMaDiem }] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc
        FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
      `),
      loadDiemStkLookup()
    ]);
    const rows = result.recordset.map(r => ({
      maHang: r.MaHang, maDiem: r.MaDiem,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL ? '' : (byMaDiem.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
      skuName: r.SkuName, soLuongKeHoach: r.SoLuongKeHoach,
      doanhThuKeHoach: r.DoanhThuKeHoach, loiNhuanKeHoach: r.LoiNhuanKeHoach,
      tongDauTu: r.TongDauTu, dauTuNcc: r.DauTuNcc
    }));
    const buffer = await buildPushSaleSkuExport(rows);
    sendXlsx(res, buffer, `sku-${sanitizeFileNamePart(campaign.recordset[0].Name)}.xlsx`);
  } catch (err) { next(err); }
});

router.get('/skus/template', async (req, res, next) => {
  try {
    const buffer = await buildPushSaleSkuTemplate();
    sendXlsx(res, buffer, 'mau-sku-push-sale.xlsx');
  } catch (err) { next(err); }
});

router.post('/:id/skus/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsed;
    try {
      parsed = await parsePushSaleSkuFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rowErrors, missing } = parsed;
    if (!parsed.rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });

    // Validate + TỰ NỘI SUY "Mã ST" (bản 12.24, theo yêu cầu người dùng) —
    // khớp như Mã Điểm trước; KHÔNG khớp thì thử khớp như MÃ KHO (STK_ID)
    // và TỰ dịch về đúng Mã Điểm của siêu thị đó (xem chú thích đầy đủ
    // resolveMaDiemRows()/loadDiemStkLookup()) — KHÔNG khớp CẢ 2 kiểu mới
    // chặn hẳn (lỗi cấu hình thật, cùng tinh thần diemStkMapping.js: dễ
    // cộng nhầm/thiếu doanh thu nếu chỉ bỏ qua đúng dòng lỗi).
    const diemLookup = await loadDiemStkLookup();
    const { invalid: invalidMaDiem, autoMapped } = resolveMaDiemRows(parsed.rows, diemLookup);
    if (invalidMaDiem.length) {
      return res.status(400).json({
        error: `"Mã ST" không hợp lệ: ${invalidMaDiem.join(', ')} — phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID", hoặc chữ "All"`,
        rowErrors
      });
    }
    const blocked = replaceBlockedByErrors(req.body, rowErrors);
    if (blocked) return res.status(400).json(blocked);

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    // Tìm dòng trùng SAU khi quy về Mã Điểm: 1 dòng gõ Mã Điểm, 1 dòng gõ mã kho của chính siêu thị đó là cùng 1 siêu thị.
    // Khác nội dung thì không tự quyết: hỏi người dùng loại trừ hay nhập hết (người dùng chốt 23/12/2026).
    const { conflicts, extra } = findDuplicateSkus(parsed.rows);
    const answer = req.body && req.body.excludeDuplicates;
    if (conflicts.length && !['true', 'false'].includes(answer)) {
      return res.json({ ...duplicateQuestion(conflicts, { canImportAll: true }), importAllNote: 'Báo cáo cộng chỉ tiêu của các dòng này.' });
    }
    const isExcluding = conflicts.length > 0 && answer === 'true';

    const existing = (await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id AS id, ImportedAt AS importedAt, MaHang AS maHang, MaDiem AS maDiem, SkuName AS skuName, SoLuongKeHoach AS soLuongKeHoach, DoanhThuKeHoach AS doanhThuKeHoach,
        LoiNhuanKeHoach AS loiNhuanKeHoach, TongDauTu AS tongDauTu, DauTuNcc AS dauTuNcc
      FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
    `)).recordset;
    const { rows, keyOf, notes, guessed } = matchPushSaleRows(isExcluding ? parsed.rows.filter(r => !extra.has(r)) : parsed.rows, existing, missing);
    rowErrors.push(...notes);
    const plan = planImport({
      rows, existing, missing, keyOf,
      fields: ['skuName', 'soLuongKeHoach', 'doanhThuKeHoach', 'loiNhuanKeHoach', 'tongDauTu', 'dauTuNcc'], replaceAll: wantsReplaceAll(req.body)
    });

    // Dòng đang lưu cùng mã + siêu thị mà file không nhắc tới: đồng ý loại trừ thì bỏ luôn (chỉ các mã vừa hỏi), không thì giữ và báo.
    const leftovers = plan.replaceAll ? [] : leftoverSkus(plan.notInFile, rows);
    const excluded = isExcluding ? leftoverSkus(leftovers, [...extra]) : [];
    const oldRows = leftovers.filter(r => !excluded.includes(r));
    plan.toDelete.push(...excluded);
    const describeSku = r => `${r.maHang} (${r.maDiem}, SL ${r.soLuongKeHoach ?? 'trống'}, Doanh số ${r.doanhThuKeHoach ?? 'trống'})`;

    // Quy tắc KHÔNG TRỘN: 1 Mã hàng không được vừa có "All" vừa có Mã ST cụ thể, tính cả các dòng cũ
    // còn lại sau khi nhập (xem lib/pushSaleImport.js:validateNoMixedMaDiem).
    const deletedRows = new Set(plan.toDelete);
    const existingMaDiemByMaHang = new Map();
    for (const r of plan.notInFile) {
      if (deletedRows.has(r)) continue;
      if (!existingMaDiemByMaHang.has(r.maHang)) existingMaDiemByMaHang.set(r.maHang, new Set());
      existingMaDiemByMaHang.get(r.maHang).add(r.maDiem);
    }
    const mixErrors = validateNoMixedMaDiem(rows, existingMaDiemByMaHang);
    if (mixErrors.length) {
      return res.status(400).json({ error: mixErrors.join(' \n'), rowErrors });
    }

    const confirm = askReplaceConfirm(req.body, [{ label: 'Mã hàng của chiến dịch này', plan, describe: r => `${r.maHang} (${r.maDiem})` }]);
    if (confirm) return res.json(confirm);

    await savePushSaleSkus(pool, Number(req.params.id), rows, req.admin.username, { stored: existing, toDelete: plan.toDelete });
    await logAction(req, {
      module: 'Chiến dịch Push Sale', actionType: 'NHAP_SKU_PUSHSALE', targetObject: `Campaign ${req.params.id}`,
      description: `Nhập file mã hàng Push Sale: ${planText(plan)}${conflicts.length ? `; ${isExcluding ? 'loại trừ' : 'nhập cả'} ${conflicts.length} dòng khai trùng khác nội dung` : ''}${autoMapped.length ? `; tự nội suy ${autoMapped.length} dòng từ mã kho sang Mã Điểm` : ''}`
    });
    // autoMapped (bản 12.24) — trả về cho admin biết RÕ hệ thống đã tự sửa
    // gì (minh bạch, không âm thầm đổi "Mã ST" admin gõ mà không ai biết) —
    // etl-admin hiện cảnh báo riêng, KHÁC `rowErrors` (đây KHÔNG phải lỗi).
    res.json({
      ...planSummary(plan), rowErrors, autoMapped,
      ...(isExcluding
        ? { excludedDuplicates: capList(conflicts), excludedDuplicateCount: conflicts.length, excludedOldRows: capList(excluded.map(describeSku)) }
        : { duplicates: capList(conflicts), duplicateCount: conflicts.length }),
      oldScopeRows: capList(oldRows.map(describeSku)), oldScopeRowCount: oldRows.length,
      guessedRows: missing.length ? capList(guessed) : []
    });
  } catch (err) { next(err); }
});

router.post('/:id/skus/bulk-delete', bulkDeleteRoute({
  pool: POOL, table: 'dwh.PushSaleCampaignSkus', label: 'DELETED.MaHang', module: 'Chiến dịch Push Sale', actionType: 'XOA_SKU_CHIEN_DICH_PUSHSALE', what: 'mã hàng',
  scope: campaignLimit(loadCampaignActiveStatus, CAMPAIGN_CLOSED_MESSAGE)
}));

router.delete('/:id/skus/:skuRowId', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.skuRowId)
      .input('campaignId', sql.Int, req.params.id)
      .query('DELETE FROM dwh.PushSaleCampaignSkus OUTPUT DELETED.MaHang WHERE Id = @id AND CampaignId = @campaignId');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng SKU' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
