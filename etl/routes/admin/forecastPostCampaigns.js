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
  parseForecastPostFile,
  upsertForecastPostBoth,
  buildForecastPostTemplate, buildForecastPostExport,
  ALL_STORES_SENTINEL, TARGET_SHEET_NAME, PRICING_SHEET_NAME,
  canonicalizeScopeListForStorage, PRICE_LABELS, TARGET_CONTENT_LABELS, PRICING_CONTENT_LABELS
} = require('../../lib/forecastPostImport');
const { parseStkList } = require('../../lib/diemStkMappingImport');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute, campaignLimit } = require('../../lib/bulkDelete');
const {
  planImport, duplicateQuestion, makeKey, askReplaceConfirm, wantsReplaceAll, planSummary, planText
} = require('../../lib/importPlan');
const {
  capList, sameFields, matchTargets, matchPricing, oneProductCheck, sameProduct, sameStoreWarnings, pairConflict, findFileDuplicates, withoutDuplicates, leftoverRows
} = require('../../lib/forecastPostRows');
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
  const result = await adminPool.request().query('SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi, LoaiChuoi FROM etl.DiemStkMapping WHERE IsActive = 1');
  const byMaDiem = new Map();
  const byStk = new Map();
  for (const r of result.recordset) {
    const maDiem = String(r.MaDiem).trim();
    const info = { maDiem, tenSieuThi: r.TenSieuThi, loaiChuoi: String(r.LoaiChuoi || '').trim().toUpperCase() };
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

// Các Mã Điểm mà 1 dòng áp dụng, đúng cách báo cáo khớp phạm vi (rp-server/lib/forecastPostCore.js:
// matchesScope + matchesChainTypeScope). Gọi SAU khi mã đã được quy về Mã Điểm. scope: Mã điểm áp dụng / Mã ST.
function storesOfRow(row, diemLookup) {
  const listOf = (v) => new Set(String(v || '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean));
  const scope = row.maDiemApDung || row.maDiem;
  if (String(scope).toUpperCase() !== ALL_STORES_SENTINEL) {
    return [...listOf(scope)].filter(code => diemLookup.byMaDiem.get(code)?.loaiChuoi !== 'KHO');
  }
  const excluded = listOf(row.maDiemLoaiTru);
  const excludedMart = listOf(row.maDiemLoaiTruMart);
  const excludedMini = listOf(row.maDiemLoaiTruMinimart);
  return [...diemLookup.byMaDiem].filter(([code, info]) => {
    if (info.loaiChuoi === 'KHO' || excluded.has(code)) return false;
    if (!row.apDungMart && !row.apDungMinimart) return true;
    if (info.loaiChuoi === 'MART') return !!row.apDungMart && !excludedMart.has(code);
    if (info.loaiChuoi === 'MINIMART') return !!row.apDungMinimart && !excludedMini.has(code);
    return false;
  }).map(([code]) => code);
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

// normalizeChainFlag/validateChainTypeColumns — "Áp dụng Mart"/"Áp dụng
// Minimart" + "Mã điểm/ST loại trừ Mart"/"Minimart" (bản mới 16/12/2026,
// theo yêu cầu người dùng — "thêm các cột áp dụng mini mart, loại trừ
// mini mart, áp dụng mart, loại trừ mart") — LỚP LỌC THÊM theo LOẠI CHUỖI
// (etl.DiemStkMapping.LoaiChuoi), GIAO (AND) với "Mã điểm/ST áp dụng/loại
// trừ" đã có (người dùng xác nhận qua AskUserQuestion: "Lớp LỌC THÊM, giao
// (AND)..."). KHÔNG validate khớp LoaiChuoi ở ĐÂY (route này không có
// LoaiChuoi trong diemLookup, chỉ cần biết Mã Điểm có TỒN TẠI — matching
// theo LoaiChuoi thật làm ở lib/forecastPostCore.js:matchesChainTypeScope()
// lúc CHẠY báo cáo) — ở đây CHỈ validate (a) "Áp dụng Mart/Minimart" chỉ
// được để trống hoặc "All" (không có khái niệm danh sách cụ thể, chỉ lọc
// theo LOẠI CHUỖI), (b) "Mã điểm/ST loại trừ Mart/Minimart" là Mã Điểm/mã
// kho hợp lệ (dùng chung resolveScopeList()), (c) 2 nhóm cột này CHỈ dùng
// khi scope CŨ (Mã điểm áp dụng/Mã ST) đang "All" — dùng CHUNG CHO CẢ
// Targets lẫn Pricing (chỉ khác `sheetLabel`/`scopeLabel` hiện trong lỗi).
function normalizeChainFlag(raw) {
  if (!raw) return { ok: true, value: null };
  return raw.toUpperCase() === ALL_STORES_SENTINEL ? { ok: true, value: ALL_STORES_SENTINEL } : { ok: false, value: raw };
}

// scopeNoun — "Mã điểm"/"Mã ST" (dùng làm tiền tố cho "<scopeNoun> loại
// trừ Mart/Minimart"). outerFieldLabel — tên ĐÚNG của cột scope CŨ hiện
// trong thông báo lỗi ("Mã điểm áp dụng" cho Targets, "Mã ST" cho Pricing
// — Pricing KHÔNG có cột "Mã ST áp dụng" riêng, chính "Mã ST" đã làm vai
// trò đó).
function validateChainTypeColumns(rows, diemLookup, sheetLabel, scopeNoun, outerFieldLabel, isOuterScopeAll, autoMapped) {
  const errors = [];
  for (const r of rows) {
    for (const [flagKey, excludeKey, chainLabel] of [
      ['apDungMart', 'maDiemLoaiTruMart', 'Mart'],
      ['apDungMinimart', 'maDiemLoaiTruMinimart', 'Minimart']
    ]) {
      const flag = normalizeChainFlag(r[flagKey]);
      if (!flag.ok) {
        errors.push(`Sheet "${sheetLabel}" — Mã hàng "${r.maHang}": "Áp dụng ${chainLabel}" chỉ chấp nhận để trống hoặc "All", đang gõ "${flag.value}"`);
      } else {
        r[flagKey] = flag.value;
      }
      r[excludeKey] = resolveScopeList(r[excludeKey], diemLookup, r.maHang, `${scopeNoun} loại trừ ${chainLabel}`, errors, autoMapped);
      // CHỈ báo lỗi mix này khi "Áp dụng ${chainLabel}" ĐÃ HỢP LỆ (flag.ok)
      // nhưng không phải "All" (SỬA LỖI THẬT phát hiện qua review độc
      // lập) — nếu flag KHÔNG hợp lệ (đã báo lỗi riêng ở trên), không báo
      // THÊM lỗi mix gây hiểu nhầm là 2 vấn đề khác nhau trên cùng 1 ô.
      if (r[excludeKey] && flag.ok && r[flagKey] !== ALL_STORES_SENTINEL) {
        errors.push(`Sheet "${sheetLabel}" — Mã hàng "${r.maHang}": "${scopeNoun} loại trừ ${chainLabel}" chỉ dùng khi "Áp dụng ${chainLabel}" là "All".`);
      }
    }
    if ((r.apDungMart || r.maDiemLoaiTruMart || r.apDungMinimart || r.maDiemLoaiTruMinimart) && !isOuterScopeAll(r)) {
      errors.push(`Sheet "${sheetLabel}" — Mã hàng "${r.maHang}": "Áp dụng Mart"/"Áp dụng Minimart" chỉ dùng khi "${outerFieldLabel}" là "All".`);
    }
  }
  return errors;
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

// ---- File GỘP 1 (template/export/import — theo yêu cầu người dùng "gộp 2
// file mẫu thành 1 file cho tiện") — 2 sheet "Ma hang"/"Chi tiet sieu thi"
// trong CÙNG 1 workbook, ghi vào 2 BẢNG RIÊNG (xem chú thích đầu
// lib/forecastPostImport.js) ----
router.get('/template', async (req, res, next) => {
  try {
    const buffer = await buildForecastPostTemplate();
    sendXlsx(res, buffer, 'mau-forecast-post.xlsx');
  } catch (err) { next(err); }
});

router.get('/:id/export', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const campaign = await pool.request().input('id', sql.Int, req.params.id).query('SELECT Name FROM dwh.ForecastPostCampaigns WHERE Id = @id');
    if (!campaign.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const [targetResult, pricingResult] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem, Hot, DonViSanPham
        FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang, Id
      `),
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT MaDiem, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem
        FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
      `)
    ]);
    const buffer = await buildForecastPostExport(
      targetResult.recordset.map(r => ({
        maHang: r.MaHang, skuName: r.SkuName, maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru,
        apDungMart: r.ApDungMart, maDiemLoaiTruMart: r.MaDiemLoaiTruMart,
        apDungMinimart: r.ApDungMinimart, maDiemLoaiTruMinimart: r.MaDiemLoaiTruMinimart,
        giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem,
        hot: r.Hot || null, donViSanPham: r.DonViSanPham
      })),
      pricingResult.recordset.map(r => ({
        maDiem: r.MaDiem, maDiemLoaiTru: r.MaDiemLoaiTru,
        apDungMart: r.ApDungMart, maDiemLoaiTruMart: r.MaDiemLoaiTruMart,
        apDungMinimart: r.ApDungMinimart, maDiemLoaiTruMinimart: r.MaDiemLoaiTruMinimart,
        maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem
      }))
    );
    sendXlsx(res, buffer, `forecast-post-${sanitizeFileNamePart(campaign.recordset[0].Name)}.xlsx`);
  } catch (err) { next(err); }
});

router.post('/:id/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsed;
    try {
      parsed = await parseForecastPostFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const { targets, pricing } = parsed;
    if (!targets.rows.length && !pricing.rows.length) {
      return res.status(400).json({
        error: `Không có dòng hợp lệ nào trong cả 2 sheet "${TARGET_SHEET_NAME}"/"${PRICING_SHEET_NAME}"`
      });
    }

    const diemLookup = await loadDiemStkLookup();

    // Validate + TỰ NỘI SUY "Mã điểm áp dụng"/"Mã điểm loại trừ" (Targets) —
    // mirror ĐÚNG cách Pricing xử lý "Mã ST" (resolveMaDiemRows()), xem chú
    // thích đầy đủ ở resolveScopeList().
    const invalidScope = [];
    const autoMappedTargets = [];
    for (const r of targets.rows) {
      r.maDiemApDung = resolveScopeList(r.maDiemApDung, diemLookup, r.maHang, 'Mã điểm áp dụng', invalidScope, autoMappedTargets);
      r.maDiemLoaiTru = resolveScopeList(r.maDiemLoaiTru, diemLookup, r.maHang, 'Mã điểm loại trừ', invalidScope, autoMappedTargets);
    }
    // Không được vừa điền "Mã điểm áp dụng" cụ thể (khác All) vừa điền "Mã
    // điểm loại trừ" trong CÙNG 1 dòng — mirror ĐÚNG matchesScope() ở
    // lib/b2bTrongLeSkus.js (maDiemLoaiTru chỉ có ý nghĩa khi apDung="All").
    const mixErrors = targets.rows
      .filter(r => r.maDiemApDung.toUpperCase() !== ALL_STORES_SENTINEL && r.maDiemLoaiTru)
      .map(r => `Sheet "${TARGET_SHEET_NAME}" — Mã hàng "${r.maHang}": không được vừa điền "Mã điểm áp dụng" cụ thể vừa điền "Mã điểm loại trừ" — "Mã điểm loại trừ" chỉ dùng khi "Mã điểm áp dụng" là "All".`);

    // Validate 4 cột Mart/Minimart (Targets, bản mới 16/12/2026) — xem
    // validateChainTypeColumns() ở đầu file.
    const chainTypeErrorsTargets = validateChainTypeColumns(
      targets.rows, diemLookup, TARGET_SHEET_NAME, 'Mã điểm', 'Mã điểm áp dụng',
      (r) => r.maDiemApDung.toUpperCase() === ALL_STORES_SENTINEL, autoMappedTargets
    );

    // Sắp xếp lại danh sách mã trước khi so và lưu: "004, 001" và "001, 004" là cùng 1 phạm vi.
    for (const r of targets.rows) {
      r.maDiemApDung = canonicalizeScopeListForStorage(r.maDiemApDung);
      r.maDiemLoaiTru = canonicalizeScopeListForStorage(r.maDiemLoaiTru);
      r.maDiemLoaiTruMart = canonicalizeScopeListForStorage(r.maDiemLoaiTruMart);
      r.maDiemLoaiTruMinimart = canonicalizeScopeListForStorage(r.maDiemLoaiTruMinimart);
    }

    // Validate + TỰ NỘI SUY "Mã ST" (Pricing) — mirror ĐÚNG
    // routes/admin/pushSaleCampaigns.js.
    const { invalid: invalidMaDiem, autoMapped: autoMappedPricing } = resolveMaDiemRows(pricing.rows, diemLookup);
    const invalidMaDiemSet = new Set(invalidMaDiem);

    // Validate + TỰ NỘI SUY "Mã ST loại trừ" (Pricing, bản mới) — mirror
    // ĐÚNG cách Targets.maDiemLoaiTru xử lý ở trên (dùng chung resolveScopeList()).
    const invalidPricingScope = [];
    for (const r of pricing.rows) {
      r.maDiemLoaiTru = resolveScopeList(r.maDiemLoaiTru, diemLookup, r.maHang, 'Mã ST loại trừ', invalidPricingScope, autoMappedPricing);
    }
    // "Mã ST loại trừ" chỉ có ý nghĩa khi "Mã ST" đang là "All" — mirror
    // ĐÚNG mixErrors của Targets ở trên. BỎ QUA dòng có "Mã ST" đã bị báo
    // KHÔNG HỢP LỆ ở trên (invalidMaDiem) — SỬA LỖI THẬT phát hiện qua
    // review độc lập: không lọc trường hợp này sẽ báo THÊM 1 lỗi "vừa điền
    // Mã ST cụ thể vừa điền Mã ST loại trừ" gây hiểu nhầm, trong khi vấn
    // đề THẬT chỉ là "Mã ST" gõ sai/không tồn tại (resolveMaDiemRows() giữ
    // NGUYÊN giá trị thô chưa resolve được cho dòng không hợp lệ).
    const pricingMixErrors = pricing.rows
      .filter(r => r.maDiem.toUpperCase() !== ALL_STORES_SENTINEL && r.maDiemLoaiTru && !invalidMaDiemSet.has(r.maDiem))
      .map(r => `Sheet "${PRICING_SHEET_NAME}" — Mã hàng "${r.maHang}" + Mã ST "${r.maDiem}": không được vừa điền "Mã ST" cụ thể vừa điền "Mã ST loại trừ" — "Mã ST loại trừ" chỉ dùng khi "Mã ST" là "All".`);

    // Validate 4 cột Mart/Minimart (Pricing, bản mới 16/12/2026) — mirror
    // ĐÚNG Targets ở trên (xem validateChainTypeColumns()) — BỎ QUA dòng
    // "Mã ST" đã bị báo KHÔNG HỢP LỆ ở trên (invalidMaDiemSet, cùng lý do
    // đã giải thích ở pricingMixErrors ngay trên).
    const chainTypeErrorsPricing = validateChainTypeColumns(
      pricing.rows, diemLookup, PRICING_SHEET_NAME, 'Mã ST', 'Mã ST',
      (r) => r.maDiem.toUpperCase() === ALL_STORES_SENTINEL || invalidMaDiemSet.has(r.maDiem), autoMappedPricing
    );

    for (const r of pricing.rows) {
      r.maDiemLoaiTru = canonicalizeScopeListForStorage(r.maDiemLoaiTru);
      r.maDiemLoaiTruMart = canonicalizeScopeListForStorage(r.maDiemLoaiTruMart);
      r.maDiemLoaiTruMinimart = canonicalizeScopeListForStorage(r.maDiemLoaiTruMinimart);
    }

    // GỘP TẤT CẢ lỗi validate (cả 2 sheet) — KHÔNG ghi gì (cả Targets lẫn
    // Pricing) nếu CÒN BẤT KỲ lỗi nào, tránh nhập "nửa chừng" (1 sheet
    // đúng, 1 sheet sai) gây khó hiểu admin đã lưu được tới đâu — sửa hết
    // lỗi rồi nhập lại CẢ file 1 lần.
    const allErrors = [];
    const numberErrors = [...targets.numberErrors, ...pricing.numberErrors]; // ô giá không đọc được là số (bản 14.97), trước đây lưu trống mà không báo
    if (numberErrors.length) allErrors.push(...numberErrors.slice(0, 20), ...(numberErrors.length > 20 ? [`... và ${numberErrors.length - 20} dòng khác có ô giá không đọc được`] : []));
    if (invalidScope.length) allErrors.push(`Sheet "${TARGET_SHEET_NAME}" — "Mã điểm áp dụng"/"Mã điểm loại trừ" không hợp lệ: ${invalidScope.join('; ')} — mỗi mã phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID"`);
    if (mixErrors.length) allErrors.push(...mixErrors);
    if (invalidMaDiem.length) allErrors.push(`Sheet "${PRICING_SHEET_NAME}" — "Mã ST" không hợp lệ: ${invalidMaDiem.join(', ')} — phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID", hoặc chữ "All"`);
    // SỬA LỖI THẬT phát hiện qua review độc lập: 2 mảng lỗi này đã tính
    // (resolveScopeList()/mix-check ở trên) nhưng CHƯA TỪNG được đẩy vào
    // allErrors — admin gõ "Mã ST loại trừ" sai/không hợp lệ, hoặc vừa
    // điền "Mã ST" cụ thể vừa điền "Mã ST loại trừ" cùng 1 dòng, vẫn được
    // nhập thành công KHÔNG báo lỗi gì (loại trừ không khớp gì, không có
    // tác dụng thật, âm thầm sai mà admin không biết).
    if (invalidPricingScope.length) allErrors.push(`Sheet "${PRICING_SHEET_NAME}" — "Mã ST loại trừ" không hợp lệ: ${invalidPricingScope.join('; ')} — mỗi mã phải là 1 Mã Điểm hoặc mã kho (STK_ID) ĐANG BẬT trong "Ánh xạ Điểm - STK_ID"`);
    if (pricingMixErrors.length) allErrors.push(...pricingMixErrors);
    if (chainTypeErrorsTargets.length) allErrors.push(...chainTypeErrorsTargets);
    if (chainTypeErrorsPricing.length) allErrors.push(...chainTypeErrorsPricing);
    if (allErrors.length) {
      return res.status(400).json({ error: allErrors.join(' \n') });
    }

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const loadExisting = async (table, columns) => (await pool.request().input('campaignId', sql.Int, req.params.id)
      .query(`SELECT Id, ImportedAt, ${columns} FROM ${table} WHERE CampaignId = @campaignId ORDER BY Id`)).recordset
      .map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k[0].toLowerCase() + k.slice(1), v])));
    const scopeText = r => [
      r.maDiemApDung || r.maDiem, r.maDiemLoaiTru && `trừ ${r.maDiemLoaiTru}`,
      r.apDungMart && `Mart${r.maDiemLoaiTruMart ? ` trừ ${r.maDiemLoaiTruMart}` : ''}`,
      r.apDungMinimart && `Minimart${r.maDiemLoaiTruMinimart ? ` trừ ${r.maDiemLoaiTruMinimart}` : ''}`
    ].filter(Boolean).join(', ');
    const priceText = v => (v === null || v === undefined || v === '' ? 'trống' : Number(v).toLocaleString('vi-VN'));
    const describe = r => `${r.maHang}${r.skuName ? ` ${r.skuName}` : ''} (${scopeText(r)}; Giá bán ${priceText(r.giaBan)}, Giá KM ${priceText(r.giaKM)})`;
    const scopeColumns = 'MaHang, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem';
    const replaceAll = wantsReplaceAll(req.body);
    // Chỉ bỏ dòng giống hệt 100%, dòng khác nhau thì nhập đủ (quy tắc C4, xem lib/forecastPostRows.js).
    const planSheet = (sheet, match, existing, labels, extra) => {
      const fields = Object.keys(labels);
      const { rows, keyOf, notes, guessed } = match(sheet.rows, existing, { fields, missing: sheet.missing, ...extra });
      return { rows, notes, guessed, missing: sheet.missing, plan: planImport({ rows, existing, missing: sheet.missing, fields, replaceAll, keyOf }) };
    };
    const keptRows = (plan) => { const deleted = new Set(plan.toDelete); return plan.notInFile.filter(r => !deleted.has(r)); };
    const storedTargets = await loadExisting('dwh.ForecastPostTargets', `${scopeColumns}, MaDiemApDung, SkuName, Hot, DonViSanPham`);
    const storedPricing = await loadExisting('dwh.ForecastPostPricing', `${scopeColumns}, MaDiem`);
    const warningOptions = {
      priceLabels: PRICE_LABELS, storesOf: r => storesOfRow(r, diemLookup),
      nameOf: (r, isOld) => (isOld ? `dòng đang lưu (${scopeText(r)})` : `dòng ${r.rowNumber} (${scopeText(r)})`)
    };
    // Đồng ý loại trừ thì dòng đang lưu trùng với dòng được giữ của chính các cặp đã hỏi cũng bị bỏ. Dòng khác của cùng mã thì giữ.
    const dropStoredDuplicates = ({ plan }, pairs, isSame, labels) => {
      const stored = new Map();
      for (const o of keptRows(plan)) stored.set(makeKey(o.maHang), [...(stored.get(makeKey(o.maHang)) || []), o]);
      const dropped = new Set(pairs.flatMap(([first]) => (stored.get(makeKey(first.maHang)) || [])
        .filter(o => isSame(first, o) && pairConflict(first, o, { ...warningOptions, labels }))));
      plan.toDelete.push(...dropped);
      return [...dropped];
    };
    const planBoth = (targetRows, pricingRows, targetPairs = [], pricingPairs = []) => {
      const copy = rows => rows.map(r => ({ ...r })); // ghép dòng sửa thẳng vào dòng, mà có thể phải ghép lại lần 2
      const targetSheet = planSheet({ ...targets, rows: copy(targetRows) }, matchTargets, storedTargets, TARGET_CONTENT_LABELS);
      targetSheet.excludedOld = dropStoredDuplicates(targetSheet, targetPairs, sameProduct, TARGET_CONTENT_LABELS);
      const targetsAfter = [...targetSheet.rows, ...keptRows(targetSheet.plan)];
      const pricingSheet = planSheet({ ...pricing, rows: copy(pricingRows) }, matchPricing, storedPricing, PRICING_CONTENT_LABELS, { targets: targetsAfter, storedTargets });
      pricingSheet.excludedOld = dropStoredDuplicates(pricingSheet, pricingPairs, oneProductCheck(targetsAfter), PRICING_CONTENT_LABELS);
      return { targetSheet, pricingSheet, targetsAfter };
    };
    let planned = planBoth(targets.rows, pricing.rows);

    // Dòng trùng khác nội dung: hỏi người nhập loại trừ hay nhập hết (quy tắc C4, bản 14.81). Tìm sau khi đã lấy giá trị cũ của cột file
    // không có, để không hỏi oan 2 mặt hàng khác đơn vị.
    const targetDuplicates = findFileDuplicates({ ...warningOptions, rows: planned.targetSheet.rows, labels: TARGET_CONTENT_LABELS, isSame: sameProduct });
    // Sheet giá: ưu tiên giữ dòng có giá đúng với dòng được giữ ở sheet "Ma hang", để 2 sheet không giữ 2 giá khác nhau.
    // Có dòng trùng thì tính theo kết quả SAU khi loại trừ: dòng đang lưu bị bỏ cùng thì giá của nó không còn được giữ.
    const scopeFields = ['maDiemApDung', 'maDiem', 'maDiemLoaiTru', 'apDungMart', 'maDiemLoaiTruMart', 'apDungMinimart', 'maDiemLoaiTruMinimart'];
    const keptTargetRows = notes => withoutDuplicates(targets.rows, targetDuplicates.pairs, [...scopeFields, ...Object.keys(TARGET_CONTENT_LABELS)], notes);
    const keptTargets = targetDuplicates.pairs.length ? planBoth(keptTargetRows([]), [], targetDuplicates.pairs).targetsAfter : planned.targetsAfter;
    const pricesByCode = new Map();
    for (const t of keptTargets) pricesByCode.set(makeKey(t.maHang), [...(pricesByCode.get(makeKey(t.maHang)) || []), t]);
    const hasKeptPrice = r => (pricesByCode.get(makeKey(r.maHang)) || []).some(t => sameFields(t, r, ['giaBan', 'giaKM']));
    const withKeptPrice = new Set(planned.pricingSheet.rows.filter(hasKeptPrice));
    const pricingDuplicates = findFileDuplicates({
      ...warningOptions, labels: PRICING_CONTENT_LABELS, isSame: oneProductCheck(planned.targetsAfter),
      rows: [...withKeptPrice, ...planned.pricingSheet.rows.filter(r => !withKeptPrice.has(r))]
    });
    const conflicts = [
      ...targetDuplicates.conflicts.map(c => `Sheet "${TARGET_SHEET_NAME}": ${c}`), ...pricingDuplicates.conflicts.map(c => `Sheet "${PRICING_SHEET_NAME}": ${c}`)
    ];
    const answer = req.body && req.body.excludeDuplicates;
    if (conflicts.length && !['true', 'false'].includes(answer)) {
      return res.json({ ...duplicateQuestion(conflicts, { canImportAll: true }), importAllNote: 'Báo cáo hiện đủ từng dòng.' });
    }
    const isExcluding = conflicts.length > 0 && answer === 'true';
    const priceMismatches = [];
    if (isExcluding) {
      const [targetNotes, pricingNotes] = [[], []];
      planned = planBoth(
        keptTargetRows(targetNotes),
        withoutDuplicates(pricing.rows, pricingDuplicates.pairs, [...scopeFields, ...Object.keys(PRICING_CONTENT_LABELS)], pricingNotes),
        targetDuplicates.pairs, pricingDuplicates.pairs
      );
      planned.targetSheet.notes.push(...targetNotes);
      planned.pricingSheet.notes.push(...pricingNotes);
      const asked = new Set(targetDuplicates.pairs.map(([first]) => makeKey(first.maHang)));
      priceMismatches.push(...[...planned.pricingSheet.rows, ...keptRows(planned.pricingSheet.plan)].filter(r => asked.has(makeKey(r.maHang)) && !hasKeptPrice(r))
        .map(r => `Mã hàng "${r.maHang}": dòng ${r.rowNumber || 'đang lưu'} ghi Giá bán ${priceText(r.giaBan)}, Giá KM ${priceText(r.giaKM)}, sheet "${TARGET_SHEET_NAME}" giữ giá khác`));
    }
    const { targetSheet, pricingSheet, targetsAfter } = planned;
    const targetPlan = targetSheet.plan;
    const pricingPlan = pricingSheet.plan;

    const confirm = askReplaceConfirm(req.body, [
      { label: `Sheet "${TARGET_SHEET_NAME}"`, plan: targetPlan, describe },
      { label: `Sheet "${PRICING_SHEET_NAME}"`, plan: pricingPlan, describe }
    ]);
    if (confirm) return res.json(confirm);

    // upsertForecastPostBoth — 1 TRANSACTION DUY NHẤT bọc CẢ 2 bảng (SỬA
    // LỖI THẬT phát hiện qua review độc lập: 2 upsert() RIÊNG qua
    // Promise.all trước đây là 2 transaction ĐỘC LẬP — Targets có thể
    // COMMIT xong trước khi biết Pricing lỗi hay không, trái với đúng ý đồ
    // "không ghi gì nếu còn lỗi" — xem chú thích đầy đủ ở
    // lib/forecastPostImport.js:writeTargetBatches()).
    await upsertForecastPostBoth(pool, Number(req.params.id), targetSheet.rows, pricingSheet.rows, req.admin.username, {
      oldTargets: targetPlan.toDelete, oldPricing: pricingPlan.toDelete, storedTargets, storedPricing
    });

    // Cảnh báo cùng mặt hàng, cùng siêu thị mà khai khác nhau, tính cả dòng đang lưu còn lại.
    const resultOf = ({ rows, plan, notes, guessed, missing, excludedOld }, labels, isSame, autoMapped, duplicates) => {
      const warnings = sameStoreWarnings({
        ...warningOptions, rows, oldRows: keptRows(plan), labels, isSame
      });
      const leftovers = leftoverRows(plan, rows).filter(r => !excludedOld.includes(r)).map(describe);
      return {
        ...planSummary(plan), rowErrors: notes, autoMapped,
        guessedRows: capList(guessed.map(code => `Mã hàng "${code}" (file thiếu cột ${missing.map(m => `"${m.label}"`).join(', ')})`)), guessedRowCount: guessed.length,
        sameStoreWarnings: capList(warnings), sameStoreWarningCount: warnings.length,
        oldScopeRows: capList(leftovers), oldScopeRowCount: leftovers.length,
        ...(isExcluding && { excludedDuplicates: capList(duplicates.conflicts), excludedDuplicateCount: duplicates.conflicts.length, excludedOldRows: capList(excludedOld.map(describe)) })
      };
    };
    await logAction(req, {
      module: 'Chiến dịch Forecast Post', actionType: 'NHAP_FILE_FORECAST_POST', targetObject: `Campaign ${req.params.id}`,
      description: `Nhập file Forecast Post gộp: sheet "Ma hang" ${planText(targetPlan)}; sheet "Chi tiet sieu thi" ${planText(pricingPlan)}${isExcluding ? `; loại trừ ${conflicts.length} dòng trùng` : ''}`
        + (autoMappedTargets.length || autoMappedPricing.length ? `; tự nội suy ${autoMappedTargets.length + autoMappedPricing.length} mã kho sang Mã Điểm` : '')
    });
    res.json({
      priceMismatches: capList(priceMismatches),
      targets: resultOf(targetSheet, TARGET_CONTENT_LABELS, sameProduct, autoMappedTargets, targetDuplicates),
      pricing: resultOf(pricingSheet, PRICING_CONTENT_LABELS, oneProductCheck(targetsAfter), autoMappedPricing, pricingDuplicates)
    });
  } catch (err) { next(err); }
});

// ---- Chỉ tiêu cấp MÃ HÀNG (Targets) ----
router.get('/:id/targets', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem, Hot, DonViSanPham, ImportedAt, ImportedBy
      FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang, Id
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuName: r.SkuName,
      maDiemApDung: r.MaDiemApDung, maDiemLoaiTru: r.MaDiemLoaiTru,
      apDungMart: r.ApDungMart, maDiemLoaiTruMart: r.MaDiemLoaiTruMart,
      apDungMinimart: r.ApDungMinimart, maDiemLoaiTruMinimart: r.MaDiemLoaiTruMinimart,
      giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem,
      hot: r.Hot || null, donViSanPham: r.DonViSanPham,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.post('/:id/targets/bulk-delete', bulkDeleteRoute({
  pool: POOL, table: 'dwh.ForecastPostTargets', label: 'DELETED.MaHang', module: 'Chiến dịch Forecast Post', actionType: 'XOA_MA_HANG_FORECAST_POST', what: 'mã hàng',
  scope: campaignLimit(loadCampaignActiveStatus, CAMPAIGN_CLOSED_MESSAGE)
}));
router.post('/:id/pricing/bulk-delete', bulkDeleteRoute({
  pool: POOL, table: 'dwh.ForecastPostPricing', label: 'DELETED.MaHang', module: 'Chiến dịch Forecast Post', actionType: 'XOA_GIA_FORECAST_POST', what: 'dòng giá',
  scope: campaignLimit(loadCampaignActiveStatus, CAMPAIGN_CLOSED_MESSAGE)
}));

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
        SELECT Id, MaDiem, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem, ImportedAt, ImportedBy
        FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
      `),
      loadDiemStkLookup()
    ]);
    res.json(result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem,
      // maDiemLoaiTru — trả THÔ (chuỗi Mã Điểm cách nhau dấu phẩy, mirror
      // ĐÚNG cách GET /:id/targets trả maDiemApDung/maDiemLoaiTru ở trên,
      // KHÔNG dịch sang tên — admin sửa/kiểm tra theo đúng mã đã gõ).
      maDiemLoaiTru: r.MaDiemLoaiTru,
      apDungMart: r.ApDungMart, maDiemLoaiTruMart: r.MaDiemLoaiTruMart,
      apDungMinimart: r.ApDungMinimart, maDiemLoaiTruMinimart: r.MaDiemLoaiTruMinimart,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL
        ? (r.MaDiemLoaiTru ? `Tất cả siêu thị (trừ ${r.MaDiemLoaiTru})` : 'Tất cả siêu thị')
        : (byMaDiem.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
      maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM, schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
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
