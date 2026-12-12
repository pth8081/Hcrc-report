// routes/admin/forecastPostCampaigns.js — Trang "Chiến dịch Forecast Post":
// quản lý Chỉ tiêu cấp MÃ HÀNG (dwh.ForecastPostTargets) + Chỉ tiêu cấp MÃ
// ĐIỂM + MÃ HÀNG (dwh.ForecastPostPricing) của từng chiến dịch (xem
// "bc-forecast-post.md" + CREATE TABLE trong dwh/schema.sql). Mirror ĐÚNG
// routes/admin/pushSaleCampaigns.js — TÁI DÙNG pool "DWH_PROMO_IMPORTER"
// (cùng login dwh_promo_importer, xem dwh/grants.sql), KHÔNG tạo pool riêng.
//
// Quyền: requireMenuEdit('forecast-post-campaigns') CHO MỌI THAO TÁC KỂ CẢ
// XEM — cùng tinh thần push-sale-campaigns (ảnh hưởng trực tiếp số liệu báo
// cáo, không có mức "chỉ xem").
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parseForecastPostTargetFile, upsertForecastPostTargets,
  buildForecastPostTargetTemplate, buildForecastPostTargetExport,
  parseForecastPostPricingFile, upsertForecastPostPricing,
  buildForecastPostPricingTemplate, buildForecastPostPricingExport,
  ALL_STORES_SENTINEL
} = require('../../lib/forecastPostImport');
const { parseStkList } = require('../../lib/diemStkMappingImport');
const { logAction } = require('../../lib/auditLog');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const POOL = 'DWH_PROMO_IMPORTER';

function sanitizeFileNamePart(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '-');
}

// AMBIGUOUS_STK/loadDiemStkLookup/resolveMaDiemRows — mirror ĐÚNG
// routes/admin/pushSaleCampaigns.js (xem chú thích đầy đủ tại đó) — dùng
// RIÊNG cho Pricing ("Mã ST" = khoá thật của từng dòng, cần dịch/validate
// đúng Mã Điểm chuẩn). Targets KHÔNG cần hàm này — "Mã điểm áp dụng/loại
// trừ" chỉ là 1 CỜ phạm vi lưu nguyên văn, mirror etl.B2BTrongLeSkus (xem
// routes/admin/b2bTrongLeSkus.js — cũng KHÔNG validate khớp etl.DiemStkMapping).
const AMBIGUOUS_STK = Symbol('ambiguous-stk');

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

// resolveScopeList — "Mã điểm áp dụng"/"Mã điểm loại trừ" (Targets, danh
// sách cách nhau dấu phẩy) — SỬA LỖI THẬT phát hiện qua review độc lập:
// bản đầu lưu NGUYÊN VĂN không validate/nội suy, trong khi Pricing ("Mã
// ST") NGAY TRANG BÊN CẠNH đã validate + tự nội suy mã kho -> Mã Điểm (xem
// resolveMaDiemRows() trên) — gõ nhầm mã kho vào Targets trước đây bị
// matchesScope() âm thầm không khớp gì (ra 0 cho mọi kỳ), không báo lỗi gì.
// Trả chuỗi ĐÃ DỊCH (hoặc nguyên văn nếu KHÔNG khớp — để hiện lại trong
// thông báo lỗi cho dễ đối chiếu) — đẩy lỗi vào `invalid`/ghi chú vào
// `autoMapped` (tham chiếu, SỬA TRỰC TIẾP — mirror kiểu side-effect đã
// dùng ở resolveMaDiemRows()).
function resolveScopeList(raw, diemLookup, maHang, fieldLabel, invalid, autoMapped) {
  if (!raw || raw.toUpperCase() === ALL_STORES_SENTINEL) return raw;
  const codes = raw.split(',').map(s => s.trim()).filter(Boolean);
  const resolved = codes.map((code) => {
    const upper = code.toUpperCase();
    const byDiem = diemLookup.byMaDiem.get(upper);
    if (byDiem) return byDiem.maDiem;
    const byStk = diemLookup.byStk.get(upper);
    if (byStk && byStk !== AMBIGUOUS_STK) {
      autoMapped.push(`Mã hàng "${maHang}" (${fieldLabel}): mã kho "${code}" -> Mã Điểm "${byStk.maDiem}"${byStk.tenSieuThi ? ` (${byStk.tenSieuThi})` : ''}`);
      return byStk.maDiem;
    }
    invalid.push(`${fieldLabel} mã hàng "${maHang}": "${code}"`);
    return code;
  });
  return resolved.join(', ');
}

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
router.use(requireMenuEdit('forecast-post-campaigns'));

// ---- Chiến dịch ----
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().query(`
      SELECT c.Id, c.Name, c.IsActive, c.StartDate, c.EndDate, c.CreatedAt, c.CreatedBy,
        (SELECT COUNT(*) FROM dwh.ForecastPostTargets t WHERE t.CampaignId = c.Id) AS TargetCount,
        (SELECT COUNT(*) FROM dwh.ForecastPostPricing p WHERE p.CampaignId = c.Id) AS PricingCount
      FROM dwh.ForecastPostCampaigns c
      ORDER BY c.CreatedAt DESC
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, name: r.Name, isActive: !!r.IsActive,
      startDate: r.StartDate, endDate: r.EndDate,
      createdAt: r.CreatedAt, createdBy: r.CreatedBy,
      targetCount: r.TargetCount, pricingCount: r.PricingCount
    })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });
    if (!startDate || !endDate) return res.status(400).json({ error: 'Thiếu Ngày bắt đầu/Ngày kết thúc kỳ' });
    if (startDate > endDate) return res.status(400).json({ error: 'Ngày bắt đầu phải TRƯỚC hoặc BẰNG Ngày kết thúc' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, startDate)
      .input('endDate', sql.Date, endDate)
      .input('createdBy', sql.NVarChar(50), req.admin.username)
      .query(`
        INSERT INTO dwh.ForecastPostCampaigns (Name, StartDate, EndDate, CreatedBy)
        OUTPUT INSERTED.Id
        VALUES (@name, @startDate, @endDate, @createdBy)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Chiến dịch Forecast Post', actionType: 'TAO_CHIEN_DICH_FORECAST_POST', targetObject: name, description: `Tạo chiến dịch "${name}" (Id ${id})` });
    res.status(201).json({ id });
  } catch (err) { next(err); }
});

async function loadCampaignActiveStatus(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query('SELECT IsActive FROM dwh.ForecastPostCampaigns WHERE Id = @id');
  if (!result.recordset.length) return null;
  return !!result.recordset[0].IsActive;
}
const CAMPAIGN_CLOSED_MESSAGE = 'Chiến dịch đã đóng — bấm "Mở lại" ở danh sách chiến dịch trước khi sửa/nhập thêm dữ liệu.';

router.put('/:id', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });
    if (!startDate || !endDate) return res.status(400).json({ error: 'Thiếu Ngày bắt đầu/Ngày kết thúc kỳ' });
    if (startDate > endDate) return res.status(400).json({ error: 'Ngày bắt đầu phải TRƯỚC hoặc BẰNG Ngày kết thúc' });

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, startDate)
      .input('endDate', sql.Date, endDate)
      .query('UPDATE dwh.ForecastPostCampaigns SET Name = @name, StartDate = @startDate, EndDate = @endDate OUTPUT INSERTED.Id WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    await logAction(req, { module: 'Chiến dịch Forecast Post', actionType: 'SUA_CHIEN_DICH_FORECAST_POST', targetObject: name, description: `Sửa chiến dịch "${name}" (Id ${req.params.id})` });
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
      .query('UPDATE dwh.ForecastPostCampaigns SET IsActive = @isActive OUTPUT INSERTED.Name WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const name = result.recordset[0].Name;
    await logAction(req, {
      module: 'Chiến dịch Forecast Post', actionType: isActive ? 'MO_LAI_CHIEN_DICH_FORECAST_POST' : 'DONG_CHIEN_DICH_FORECAST_POST',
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
      await idReq().query('DELETE FROM dwh.ForecastPostTargets WHERE CampaignId = @id');
      await idReq().query('DELETE FROM dwh.ForecastPostPricing WHERE CampaignId = @id');
      const result = await idReq().query('DELETE FROM dwh.ForecastPostCampaigns OUTPUT DELETED.Name WHERE Id = @id');
      await tx.commit();
      if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
      await logAction(req, { module: 'Chiến dịch Forecast Post', actionType: 'XOA_CHIEN_DICH_FORECAST_POST', targetObject: result.recordset[0].Name, description: `Xoá chiến dịch "${result.recordset[0].Name}" (Id ${req.params.id}) — kèm toàn bộ Chỉ tiêu` });
      res.json({ ok: true });
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  } catch (err) { next(err); }
});

// ---- Chỉ tiêu cấp MÃ HÀNG (Targets) ----
router.get('/:id/targets', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, ImportedAt, ImportedBy
      FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuName: r.SkuName,
      maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru,
      soLuongKeHoach: r.SoLuongKeHoach, doanhThuKeHoach: r.DoanhThuKeHoach, loiNhuanKeHoach: r.LoiNhuanKeHoach,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.get('/:id/targets/export', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const campaign = await pool.request().input('id', sql.Int, req.params.id).query('SELECT Name FROM dwh.ForecastPostCampaigns WHERE Id = @id');
    if (!campaign.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach
      FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang
    `);
    const buffer = await buildForecastPostTargetExport(result.recordset.map(r => ({
      maHang: r.MaHang, skuName: r.SkuName, maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru,
      soLuongKeHoach: r.SoLuongKeHoach, doanhThuKeHoach: r.DoanhThuKeHoach, loiNhuanKeHoach: r.LoiNhuanKeHoach
    })));
    sendXlsx(res, buffer, `ma-hang-${sanitizeFileNamePart(campaign.recordset[0].Name)}.xlsx`);
  } catch (err) { next(err); }
});

router.get('/targets/template', async (req, res, next) => {
  try {
    const buffer = await buildForecastPostTargetTemplate();
    sendXlsx(res, buffer, 'mau-ma-hang-forecast-post.xlsx');
  } catch (err) { next(err); }
});

router.post('/:id/targets/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsed;
    try {
      parsed = await parseForecastPostTargetFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rows, rowErrors } = parsed;
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });

    // Validate + TỰ NỘI SUY "Mã điểm áp dụng"/"Mã điểm loại trừ" — mirror
    // ĐÚNG cách Pricing xử lý "Mã ST" (resolveMaDiemRows()), xem chú thích
    // đầy đủ ở resolveScopeList().
    const diemLookup = await loadDiemStkLookup();
    const invalidScope = [];
    const autoMappedScope = [];
    for (const r of rows) {
      r.maDiemApDung = resolveScopeList(r.maDiemApDung, diemLookup, r.maHang, 'Mã điểm áp dụng', invalidScope, autoMappedScope);
      r.maDiemLoaiTru = resolveScopeList(r.maDiemLoaiTru, diemLookup, r.maHang, 'Mã điểm loại trừ', invalidScope, autoMappedScope);
    }
    if (invalidScope.length) {
      return res.status(400).json({
        error: `"Mã điểm áp dụng"/"Mã điểm loại trừ" không hợp lệ: ${invalidScope.join('; ')} — mỗi mã phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID"`,
        rowErrors
      });
    }

    // Không được vừa điền "Mã điểm áp dụng" cụ thể (khác All) vừa điền "Mã
    // điểm loại trừ" trong CÙNG 1 dòng — mirror ĐÚNG matchesScope() ở
    // lib/b2bTrongLeSkus.js (maDiemLoaiTru chỉ có ý nghĩa khi apDung="All").
    const mixErrors = rows
      .filter(r => r.maDiemApDung.toUpperCase() !== ALL_STORES_SENTINEL && r.maDiemLoaiTru)
      .map(r => `Mã hàng "${r.maHang}": không được vừa điền "Mã điểm áp dụng" cụ thể vừa điền "Mã điểm loại trừ" — "Mã điểm loại trừ" chỉ dùng khi "Mã điểm áp dụng" là "All".`);
    if (mixErrors.length) return res.status(400).json({ error: mixErrors.join(' \n'), rowErrors });

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await upsertForecastPostTargets(pool, Number(req.params.id), rows, req.admin.username);
    await logAction(req, {
      module: 'Chiến dịch Forecast Post', actionType: 'NHAP_MA_HANG_FORECAST_POST', targetObject: `Campaign ${req.params.id}`,
      description: `Nhập file Chỉ tiêu Mã hàng Forecast Post: thêm mới ${result.inserted}, cập nhật ${result.updated} dòng${autoMappedScope.length ? `; tự nội suy ${autoMappedScope.length} mã kho sang Mã Điểm` : ''}`
    });
    res.json({ ...result, rowErrors, autoMapped: autoMappedScope });
  } catch (err) { next(err); }
});

router.delete('/:id/targets/:targetId', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.targetId)
      .input('campaignId', sql.Int, req.params.id)
      .query('DELETE FROM dwh.ForecastPostTargets OUTPUT DELETED.MaHang WHERE Id = @id AND CampaignId = @campaignId');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng Mã hàng' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---- Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Pricing) ----
router.get('/:id/pricing', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const [result, { byMaDiem }] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT Id, MaDiem, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedAt, ImportedBy
        FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
      `),
      loadDiemStkLookup()
    ]);
    res.json(result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL ? 'Tất cả siêu thị' : (byMaDiem.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
      maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.get('/:id/pricing/export', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const campaign = await pool.request().input('id', sql.Int, req.params.id).query('SELECT Name FROM dwh.ForecastPostCampaigns WHERE Id = @id');
    if (!campaign.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT MaDiem, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem
      FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
    `);
    const buffer = await buildForecastPostPricingExport(result.recordset.map(r => ({
      maDiem: r.MaDiem, maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem
    })));
    sendXlsx(res, buffer, `gia-km-${sanitizeFileNamePart(campaign.recordset[0].Name)}.xlsx`);
  } catch (err) { next(err); }
});

router.get('/pricing/template', async (req, res, next) => {
  try {
    const buffer = await buildForecastPostPricingTemplate();
    sendXlsx(res, buffer, 'mau-gia-km-forecast-post.xlsx');
  } catch (err) { next(err); }
});

router.post('/:id/pricing/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsed;
    try {
      parsed = await parseForecastPostPricingFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { rows, rowErrors } = parsed;
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });

    // Validate + TỰ NỘI SUY "Mã ST" — mirror ĐÚNG routes/admin/pushSaleCampaigns.js.
    const diemLookup = await loadDiemStkLookup();
    const { invalid: invalidMaDiem, autoMapped } = resolveMaDiemRows(rows, diemLookup);
    if (invalidMaDiem.length) {
      return res.status(400).json({
        error: `"Mã ST" không hợp lệ: ${invalidMaDiem.join(', ')} — phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID", hoặc chữ "All"`,
        rowErrors
      });
    }
    const seenAfterResolve = new Map();
    const dupeAfterResolve = [];
    for (const r of rows) {
      const key = `${r.maHang}\u0000${r.maDiem}`;
      if (seenAfterResolve.has(key)) dupeAfterResolve.push(`${r.maHang} / ${r.maDiem}`);
      seenAfterResolve.set(key, true);
    }
    if (dupeAfterResolve.length) {
      return res.status(400).json({
        error: `Trùng Mã hàng + Mã ST sau khi quy về đúng Mã Điểm (có thể do 1 dòng gõ Mã Điểm, 1 dòng khác gõ mã kho của CHÍNH siêu thị đó): ${[...new Set(dupeAfterResolve)].join(', ')}`,
        rowErrors
      });
    }

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await upsertForecastPostPricing(pool, Number(req.params.id), rows, req.admin.username);
    await logAction(req, {
      module: 'Chiến dịch Forecast Post', actionType: 'NHAP_GIA_KM_FORECAST_POST', targetObject: `Campaign ${req.params.id}`,
      description: `Nhập file Giá/Scheme KM Forecast Post: thêm mới ${result.inserted}, cập nhật ${result.updated} dòng${autoMapped.length ? `; tự nội suy ${autoMapped.length} dòng từ mã kho sang Mã Điểm` : ''}`
    });
    res.json({ ...result, rowErrors, autoMapped });
  } catch (err) { next(err); }
});

router.delete('/:id/pricing/:pricingId', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.pricingId)
      .input('campaignId', sql.Int, req.params.id)
      .query('DELETE FROM dwh.ForecastPostPricing OUTPUT DELETED.MaHang WHERE Id = @id AND CampaignId = @campaignId');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng Giá/Scheme' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
