// routes/admin/promoCampaigns.js — Trang "Chiến dịch khuyến mãi (BRG
// Weekly Post)": quản lý "dữ liệu gốc" từng chiến dịch khuyến mãi (Báo cáo
// 3 MKT) — tạo chiến dịch, upload file SKU + file trọng số siêu thị, ghi
// vào dwh.PromoCampaigns/PromoCampaignSkus/PromoCampaignStoreWeights (xem
// chú thích đầy đủ tại CREATE TABLE trong dwh/schema.sql +
// "bc-brg-weekly-post.md"). Dùng RIÊNG pool "DWH_PROMO_IMPORTER" (KHÔNG
// dùng pool "DWH"/etl_writer quyền rộng hơn — cùng tinh thần phòng thủ
// chiều sâu như routes/admin/salesTargets.js:DWH_TARGET_IMPORTER, xem
// dwh/grants.sql).
//
// Quyền: requireMenuEdit('promo-campaigns') CHO MỌI THAO TÁC KỂ CẢ XEM —
// ảnh hưởng trực tiếp số liệu báo cáo khuyến mãi, không có mức "chỉ xem".
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const {
  parsePromoCampaignCombinedFile, buildSkuRows,
  savePromoCampaignSkus, upsertPromoCampaignStoreWeights,
  buildPromoCampaignCombinedTemplate, buildPromoCampaignCombinedExport,
  computeStoreRevenueByMaDiem
} = require('../../lib/promoCampaignImport');
const { describeMissingWeights } = require('../../lib/promoWeightCheck');
const { logAction } = require('../../lib/auditLog');
const { bulkDeleteRoute, campaignLimit } = require('../../lib/bulkDelete');
const {
  planImport, duplicateChecker, duplicateQuestion, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey
} = require('../../lib/importPlan');
const { capList } = require('../../lib/forecastPostRows');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const POOL = 'DWH_PROMO_IMPORTER';

// sanitizeFileNamePart (bản 11.39) — tên chiến dịch do admin tự gõ tự do,
// có thể lỡ chứa ký tự Windows/Excel CẤM trong tên file (vd "/" nếu ghi
// kiểu "T6/K2") — thay bằng "-" trước khi ghép vào tên file tải về.
function sanitizeFileNamePart(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '-');
}

// loadCampaignActiveStatus (bản 11.40, theo yêu cầu người dùng — "đóng
// chiến dịch thì có xem báo cáo được không?") — TRƯỚC ĐÂY campaign không
// có cách nào ĐÓNG thật sự (form sửa không có ô "Trạng thái", cột hiển thị
// luôn là "Đang hoạt động") — thêm nút Đóng/Mở lại THẬT (route
// PUT /:id/status bên dưới), kèm CHẶN sửa/nhập thêm dữ liệu khi đã đóng
// (idempotent, tránh sửa nhầm chiến dịch tưởng đã kết thúc) — xem các route
// dùng hàm này. Trả về `null` nếu không tìm thấy chiến dịch, ngược lại
// true/false theo đúng IsActive hiện tại.
async function loadCampaignActiveStatus(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query('SELECT IsActive FROM dwh.PromoCampaigns WHERE Id = @id');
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
router.use(requireMenuEdit('promo-campaigns'));

// ---- Chiến dịch ----
// DataUpdatedThrough (bản 14.27, theo yêu cầu người dùng — "báo cáo
// weekly post theo ngày bắt đầu và ngày kết thúc nhập theo chiến dịch
// giống push sale") — KHÔNG còn đọc/ghi cột này nữa (mirror Push Sale,
// không có ô này) — chính cột này gây ra sự cố thật (đặt sớm hơn
// StartDate khiến "Doanh số thực tế" luôn = 0, xem
// rp-server/lib/brgWeeklyPostCore.js:loadCampaign()). Cột VẪN CÒN trong
// CSDL (không ALTER TABLE DROP COLUMN — tránh thay đổi schema không cần
// thiết) nhưng route này không SELECT/INSERT/UPDATE nữa — coi như cột
// chết, giá trị cũ (nếu có) không còn ảnh hưởng gì.
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().query(`
      SELECT c.Id, c.Name, c.StartDate, c.EndDate, c.IsActive, c.CreatedAt, c.CreatedBy,
        (SELECT COUNT(*) FROM dwh.PromoCampaignSkus s WHERE s.CampaignId = c.Id) AS SkuCount,
        (SELECT COUNT(*) FROM dwh.PromoCampaignStoreWeights w WHERE w.CampaignId = c.Id) AS StoreWeightCount
      FROM dwh.PromoCampaigns c
      ORDER BY c.StartDate DESC
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, name: r.Name, startDate: r.StartDate, endDate: r.EndDate,
      isActive: !!r.IsActive,
      createdAt: r.CreatedAt, createdBy: r.CreatedBy,
      skuCount: r.SkuCount, storeWeightCount: r.StoreWeightCount
    })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });
    if (!startDate || !endDate) return res.status(400).json({ error: 'Thiếu ngày bắt đầu/kết thúc' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, startDate)
      .input('endDate', sql.Date, endDate)
      .input('createdBy', sql.NVarChar(50), req.admin.username)
      .query(`
        INSERT INTO dwh.PromoCampaigns (Name, StartDate, EndDate, CreatedBy)
        OUTPUT INSERTED.Id
        VALUES (@name, @startDate, @endDate, @createdBy)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Chiến dịch khuyến mãi', actionType: 'TAO_CHIEN_DICH_KM', targetObject: name, description: `Tạo chiến dịch "${name}" (Id ${id})` });
    res.status(201).json({ id });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name, startDate, endDate } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });
    if (!startDate || !endDate) return res.status(400).json({ error: 'Thiếu ngày bắt đầu/kết thúc' });

    const pool = await getPool(POOL);
    // CHẶN sửa thông tin (tên/ngày) khi chiến dịch ĐÃ ĐÓNG (bản 11.40) —
    // "Trạng thái" (IsActive) đổi RIÊNG qua PUT /:id/status, KHÔNG còn nhận
    // ở route này nữa (tách hẳn 2 việc: sửa nội dung vs đóng/mở).
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('startDate', sql.Date, startDate)
      .input('endDate', sql.Date, endDate)
      .query(`
        UPDATE dwh.PromoCampaigns SET
          Name = @name, StartDate = @startDate, EndDate = @endDate
        OUTPUT INSERTED.Id
        WHERE Id = @id
      `);
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    await logAction(req, { module: 'Chiến dịch khuyến mãi', actionType: 'SUA_CHIEN_DICH_KM', targetObject: name, description: `Sửa chiến dịch "${name}" (Id ${req.params.id})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// Đóng/Mở lại chiến dịch (bản 11.40, theo yêu cầu người dùng — tách RIÊNG
// khỏi PUT /:id ở trên: đóng/mở là 1 THAO TÁC, không phải "sửa nội dung",
// và PHẢI làm được ngay cả khi chiến dịch đang đóng (để MỞ LẠI). Đóng
// chiến dịch KHÔNG xoá/ẩn dữ liệu báo cáo — xem lib/brgWeeklyPostCore.js:
// listCampaigns() vẫn liệt kê ĐỦ cả chiến dịch đã đóng trong bộ lọc báo
// cáo "BRG Weekly Post", CHỈ chặn sửa/nhập thêm dữ liệu ở các route khác.
router.put('/:id/status', async (req, res, next) => {
  try {
    const { isActive } = req.body || {};
    if (typeof isActive !== 'boolean') return res.status(400).json({ error: 'Thiếu isActive (true/false)' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('isActive', sql.Bit, isActive ? 1 : 0)
      .query('UPDATE dwh.PromoCampaigns SET IsActive = @isActive OUTPUT INSERTED.Name WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    const name = result.recordset[0].Name;
    await logAction(req, {
      module: 'Chiến dịch khuyến mãi', actionType: isActive ? 'MO_LAI_CHIEN_DICH_KM' : 'DONG_CHIEN_DICH_KM',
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
      await idReq().query('DELETE FROM dwh.PromoCampaignSkus WHERE CampaignId = @id');
      await idReq().query('DELETE FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @id');
      const result = await idReq().query('DELETE FROM dwh.PromoCampaigns OUTPUT DELETED.Name WHERE Id = @id');
      await tx.commit();
      if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
      await logAction(req, { module: 'Chiến dịch khuyến mãi', actionType: 'XOA_CHIEN_DICH_KM', targetObject: result.recordset[0].Name, description: `Xoá chiến dịch "${result.recordset[0].Name}" (Id ${req.params.id}) — kèm toàn bộ SKU/trọng số siêu thị` });
      res.json({ ok: true });
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    }
  } catch (err) { next(err); }
});

// ---- SKU (chỉ tiêu cả chuỗi) ----
router.get('/:id/skus', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id, MaHang, SkuCode, SkuName, DeptName, GiaBanLe, GiaKmMart, GiaKmMini, PromoNote,
        PercentKm, TaxRate, ApplyScope,
        SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini,
        SoLuongKeHoachTotal, DoanhThuKeHoachTotal, ImportedAt, ImportedBy
      FROM dwh.PromoCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, Id
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuCode: r.SkuCode, skuName: r.SkuName, deptName: r.DeptName,
      giaBanLe: r.GiaBanLe, giaKmMart: r.GiaKmMart, giaKmMini: r.GiaKmMini, promoNote: r.PromoNote,
      percentKm: r.PercentKm, taxRate: r.TaxRate, applyScope: r.ApplyScope,
      soLuongKeHoachMart: r.SoLuongKeHoachMart, doanhThuKeHoachMart: r.DoanhThuKeHoachMart,
      soLuongKeHoachMini: r.SoLuongKeHoachMini, doanhThuKeHoachMini: r.DoanhThuKeHoachMini,
      soLuongKeHoachTotal: r.SoLuongKeHoachTotal, doanhThuKeHoachTotal: r.DoanhThuKeHoachTotal,
      importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

router.post('/:id/skus/bulk-delete', bulkDeleteRoute({
  pool: POOL, table: 'dwh.PromoCampaignSkus', label: 'DELETED.MaHang', module: 'Chiến dịch khuyến mãi', actionType: 'XOA_SKU_CHIEN_DICH_KM', what: 'mã hàng',
  scope: campaignLimit(loadCampaignActiveStatus, CAMPAIGN_CLOSED_MESSAGE)
}));
router.post('/:id/store-weights/bulk-delete', bulkDeleteRoute({
  pool: POOL, table: 'dwh.PromoCampaignStoreWeights', label: 'DELETED.MaDiem', module: 'Chiến dịch khuyến mãi', actionType: 'XOA_TRONG_SO_CHIEN_DICH_KM', what: 'dòng trọng số',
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
      .query('DELETE FROM dwh.PromoCampaignSkus OUTPUT DELETED.MaHang WHERE Id = @id AND CampaignId = @campaignId');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng SKU' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ---- Trọng số siêu thị ----
router.get('/:id/store-weights', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id, MaDiem, StoreWeight, ImportedAt, ImportedBy
      FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @campaignId ORDER BY MaDiem
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maDiem: r.MaDiem, storeWeight: r.StoreWeight, importedAt: r.ImportedAt, importedBy: r.ImportedBy
    })));
  } catch (err) { next(err); }
});

// Câu nhắc siêu thị thiếu trọng số (bản 14.97), hiện ở bảng "Trọng số siêu thị".
router.get('/:id/weight-check', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const request = () => pool.request().input('campaignId', sql.Int, req.params.id);
    const [skus, weightRows, stores] = await Promise.all([
      request().query(`
        SELECT MaHang, ApplyScope, SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini, SoLuongKeHoachTotal, DoanhThuKeHoachTotal
        FROM dwh.PromoCampaignSkus WHERE CampaignId = @campaignId`),
      request().query('SELECT MaDiem, StoreWeight FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @campaignId'),
      (await getPool('ADMIN')).request().query('SELECT MaDiem, TenSieuThi, LoaiChuoi FROM etl.DiemStkMapping WHERE IsActive = 1')
    ]);
    res.json({
      warnings: describeMissingWeights({
        skus: skus.recordset,
        weights: new Map(weightRows.recordset.map(r => [r.MaDiem, Number(r.StoreWeight)])),
        stores: stores.recordset.map(r => ({ maDiem: r.MaDiem, tenSieuThi: r.TenSieuThi, loaiChuoi: r.LoaiChuoi }))
      })
    });
  } catch (err) { next(err); }
});

// ---- SKU + Trọng số GỘP (bản 14.25, theo yêu cầu người dùng — "nhập
// file của weekly post phải nhập 2 file bạn cho gộp vào nhập 1 file được
// không?") — THAY THẾ HOÀN TOÀN 6 route riêng cũ (skus/export|template,
// skus/import, store-weights/export|template, store-weights/import) —
// giờ CHỈ 3 route, đọc/ghi CẢ 2 sheet "Ma hang"/"Trong so sieu thi" trong
// CÙNG 1 file .xlsx mỗi lượt (KHÔNG đổi schema CSDL — vẫn 2 bảng
// dwh.PromoCampaignSkus/PromoCampaignStoreWeights riêng, chỉ gộp bước
// đóng gói file).
router.get('/sku-store-weights/template', async (req, res, next) => {
  try {
    const buffer = await buildPromoCampaignCombinedTemplate();
    sendXlsx(res, buffer, 'mau-sku-trongso-chien-dich-km.xlsx');
  } catch (err) { next(err); }
});

async function loadSkuRows(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT Id, ImportedAt, MaHang, SkuCode, SkuName, DeptName, GiaBanLe, GiaKmMart, GiaKmMini, PromoNote,
      PercentKm, TaxRate, ApplyScope,
      SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini,
      SoLuongKeHoachTotal, DoanhThuKeHoachTotal
    FROM dwh.PromoCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, Id
  `);
  return result.recordset.map(r => ({
    id: r.Id, importedAt: r.ImportedAt, maHang: r.MaHang, skuCode: r.SkuCode, skuName: r.SkuName, deptName: r.DeptName,
    giaBanLe: r.GiaBanLe, giaKmMart: r.GiaKmMart, giaKmMini: r.GiaKmMini, promoNote: r.PromoNote,
    percentKm: r.PercentKm, taxRate: r.TaxRate, applyScope: r.ApplyScope,
    soLuongKeHoachMart: r.SoLuongKeHoachMart, doanhThuKeHoachMart: r.DoanhThuKeHoachMart,
    soLuongKeHoachMini: r.SoLuongKeHoachMini, doanhThuKeHoachMini: r.DoanhThuKeHoachMini,
    soLuongKeHoachTotal: r.SoLuongKeHoachTotal, doanhThuKeHoachTotal: r.DoanhThuKeHoachTotal
  }));
}

// Mã có nhiều dòng thì nêu thêm phạm vi và giá để biết là dòng nào.
function describeSkuRow(r, all) {
  if (all.filter(x => makeKey(x.maHang) === makeKey(r.maHang)).length < 2) return r.maHang;
  return `${r.maHang} (${r.applyScope}, Giá KM ${r.applyScope === 'MiniMart' ? r.giaKmMini ?? r.giaKmMart : r.giaKmMart})`;
}

async function loadStoreWeightRows(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT Id, MaDiem, StoreWeight FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @campaignId ORDER BY MaDiem
  `);
  return result.recordset.map(r => ({ id: r.Id, maDiem: r.MaDiem, storeWeight: r.StoreWeight }));
}

// "Xuất file" gộp — xuất ĐÚNG danh sách SKU + Trọng số ĐANG LƯU của chiến
// dịch này, CÙNG KHUÔN CỘT file mẫu/file nhập (có thể nhập lại thẳng nếu
// cần sửa) — KHÁC "/sku-store-weights/template" (2 dòng ví dụ cố định,
// không phải dữ liệu thật).
router.get('/:id/sku-store-weights/export', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const campaign = await pool.request().input('id', sql.Int, req.params.id).query('SELECT Name FROM dwh.PromoCampaigns WHERE Id = @id');
    if (!campaign.recordset.length) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });

    const skuRows = await loadSkuRows(pool, req.params.id);

    const storeWeightRows = await loadStoreWeightRows(pool, req.params.id);

    const buffer = await buildPromoCampaignCombinedExport(skuRows, storeWeightRows);
    sendXlsx(res, buffer, `sku-trongso-${sanitizeFileNamePart(campaign.recordset[0].Name)}.xlsx`);
  } catch (err) { next(err); }
});

// "Nhập file" gộp — đọc CẢ 2 sheet trong CÙNG 1 file, ghi vào 2 bảng
// RIÊNG (upsert ĐỘC LẬP, không atomic xuyên suốt cả 2 bước — ĐÚNG mức độ
// đã có từ trước khi gộp: mỗi bảng vẫn tự chia transaction theo
// ROWS_PER_TRANSACTION, xem lib/promoCampaignImport.js:upsertChunked()).
// TỰ ĐỘNG kích hoạt "Tính tự động" trọng số NGAY sau khi nhập xong (mirror
// ĐÚNG hành vi cũ ở route store-weights/import trước khi gộp, bản 11.45 —
// xem chú thích đầy đủ ở router.post('/:id/store-weights/auto-calculate')
// bên dưới) — dùng `autoDays` đối tác gửi lên (mặc định 90 nếu không gửi).
router.post('/:id/sku-store-weights/import', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Thiếu file (.xlsx)' });
    if (!hasZipSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'File không đúng định dạng .xlsx (sai chữ ký file)' });
    }
    let parsed;
    try {
      parsed = await parsePromoCampaignCombinedFile(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    let { sku } = parsed;
    const { storeWeightRowErrors } = parsed;
    if (!sku.entriesByMaHang.size && !parsed.storeWeightRows.length) {
      return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong CẢ 2 sheet', rowErrors: [...sku.rowErrors, ...storeWeightRowErrors] });
    }

    const weightDuplicates = duplicateChecker(req.body);
    const storeWeightRows = weightDuplicates.drop(parsed.storeWeightRows, r => makeKey(r.maDiem), r => `Sheet "Trong so sieu thi" mã điểm "${r.maDiem}"`, storeWeightRowErrors);

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const campaignId = Number(req.params.id);
    const replaceAll = wantsReplaceAll(req.body);
    const existingSkus = await loadSkuRows(pool, campaignId);
    let built = buildSkuRows(sku, existingSkus, replaceAll); // đã ghép giá trị cũ của các cột file không có
    // Dòng trùng khác nội dung: hỏi người nhập loại trừ hay nhập hết (quy tắc C4, bản 14.81). Trọng số thì mỗi siêu thị chỉ có 1 số.
    const { conflicts, pairs } = built.duplicates;
    const answer = req.body && req.body.excludeDuplicates;
    const isExcluding = conflicts.length > 0 && answer === 'true';
    if (isExcluding) {
      ({ sku } = await parsePromoCampaignCombinedFile(req.file.buffer)); // đọc lại: buildSkuRows đã ghi ghi chú vào sku lần trước
      built = buildSkuRows(sku, existingSkus, replaceAll, pairs);
    }
    const { rows: skuRows, droppedScopes, obsolete, oldRows, sharedWarnings, excludedOldRows } = built;
    const { rowErrors: skuRowErrors, rowWarnings: skuRowWarnings } = sku;
    const blocked = replaceBlockedByErrors(req.body, [...skuRowErrors, ...storeWeightRowErrors]);
    if (blocked) return res.status(400).json(blocked);
    if (conflicts.length && !['true', 'false'].includes(answer)) {
      return res.json({
        ...duplicateQuestion(conflicts, { canImportAll: true }),
        importAllNote: 'Báo cáo cộng chỉ tiêu của các dòng này, hàng bán và tồn kho tính 1 lần, giá trị tồn theo giá thấp nhất.'
      });
    }
    const weightQuestion = weightDuplicates.question();
    if (weightQuestion) return res.json(weightQuestion);

    const skuPlan = planImport({
      rows: skuRows, existing: existingSkus.filter(r => !obsolete.includes(r)), replaceAll,
      keyOf: r => (r.id ? `old:${r.id}` : r), // ghép theo Id, dòng mới chưa có Id thì tự nó là khoá
      fields: ['skuCode', 'skuName', 'deptName', 'giaBanLe', 'giaKmMart', 'giaKmMini', 'promoNote', 'percentKm', 'taxRate', 'applyScope',
        'soLuongKeHoachMart', 'doanhThuKeHoachMart', 'soLuongKeHoachMini', 'doanhThuKeHoachMini', 'soLuongKeHoachTotal', 'doanhThuKeHoachTotal']
    });
    skuPlan.missingColumns = sku.missing.map(m => m.label);
    const weightPlan = planImport({
      rows: storeWeightRows, existing: await loadStoreWeightRows(pool, campaignId), keyOf: r => makeKey(r.maDiem), fields: ['storeWeight'], replaceAll
    });
    const confirm = askReplaceConfirm(req.body, [
      {
        label: 'Sheet "Ma hang"',
        plan: { ...skuPlan, toDelete: [...skuPlan.toDelete, ...droppedScopes], deleted: skuPlan.deleted + droppedScopes.length },
        describe: r => (droppedScopes.includes(r) ? `${r.maHang} (chỉ tiêu ${r.applyScope})` : describeSkuRow(r, existingSkus))
      },
      { label: 'Sheet "Trong so sieu thi"', plan: weightPlan, describe: r => r.maDiem }
    ]);
    if (confirm) return res.json(confirm);

    // 3 bước (SKU → Trọng số → Tính tự động) KHÔNG atomic xuyên suốt — mỗi
    // upsert tự commit transaction RIÊNG (xem upsertChunked()). SỬA lỗi
    // review (bản 14.25): TRƯỚC ĐÂY nếu 1 bước SAU khi bước TRƯỚC đã
    // commit xong bị lỗi (vd mất kết nối CSDL giữa chừng), lỗi đó rơi
    // thẳng ra `next(err)` → admin thấy 1 thông báo lỗi CHUNG CHUNG, ngỡ
    // KHÔNG có gì được lưu — trong khi SKU/Trọng số của bước đã xong ĐÃ
    // NẰM THẬT trong CSDL. Giờ bắt riêng lỗi ở ĐÂY, trả 207 kèm RÕ bước
    // nào đã xong/bước nào chưa chạy, để frontend vẫn load lại đúng bảng
    // đã đổi thay vì chỉ báo "lỗi" mơ hồ (xem CombinedImportPanel ở
    // etl-admin/src/pages/PromoCampaignsPage.jsx).
    let skuResult = null;
    let storeWeightResult = null;
    let autoCalcResult = null;
    try {
      await savePromoCampaignSkus(pool, campaignId, skuRows, req.admin.username, { stored: existingSkus, toDelete: [...skuPlan.toDelete, ...obsolete] });
      skuResult = {
        ...planSummary(skuPlan), deleted: skuPlan.deleted + droppedScopes.length,
        sameStoreWarnings: capList(sharedWarnings), sameStoreWarningCount: sharedWarnings.length,
        oldScopeRows: capList(oldRows), oldScopeRowCount: oldRows.length,
        ...(isExcluding && { excludedDuplicates: capList(conflicts), excludedDuplicateCount: conflicts.length, excludedOldRows: capList(excludedOldRows) })
      };
      await upsertPromoCampaignStoreWeights(pool, campaignId, storeWeightRows, req.admin.username);
      await deleteByIds(() => pool.request(), 'dwh.PromoCampaignStoreWeights', weightPlan.toDelete);
      storeWeightResult = planSummary(weightPlan);

      // autoDays (tuỳ chọn, mặc định 90 — ĐÚNG mặc định `autoDays` cũ ở
      // etl-admin/src/pages/PromoCampaignsPage.jsx) — validate LỎNG hơn
      // route /auto-calculate riêng bên dưới (route đó validate NGHIÊM vì
      // người dùng tự gõ số; ở đây autoDays chỉ là tham số phụ đi kèm
      // file, sai định dạng KHÔNG nên làm hỏng cả lượt nhập file — rơi về
      // mặc định 90 thay vì báo lỗi 400).
      let autoDays = Number(req.body && req.body.autoDays);
      if (!Number.isFinite(autoDays) || autoDays < 1 || autoDays > 366) autoDays = 90;
      autoCalcResult = await runStoreWeightAutoCalculate(pool, campaignId, autoDays);
    } catch (err) {
      if (err.isImportConflict && !skuResult) throw err; // chưa ghi gì, chỉ cần nhập lại
      await logAction(req, {
        module: 'Chiến dịch khuyến mãi', actionType: 'NHAP_SKU_TRONGSO_CHIEN_DICH_KM', targetObject: `Campaign ${campaignId}`,
        description: `Nhập file gộp SKU+Trọng số LỖI GIỮA CHỪNG (SKU ${skuResult ? 'đã lưu' : 'CHƯA chạy'}, Trọng số ${storeWeightResult ? 'đã lưu' : 'CHƯA chạy'}): ${err.message}`
      });
      return res.status(207).json({
        error: `Lỗi giữa chừng khi nhập file: ${err.message}${(skuResult || storeWeightResult) ? ' — phần ĐÃ XONG bên dưới ĐÃ ĐƯỢC LƯU, chỉ cần nhập lại phần còn thiếu.' : ''}`,
        sku: skuResult ? { ...skuResult, rowErrors: skuRowErrors, rowWarnings: skuRowWarnings } : null,
        storeWeight: storeWeightResult ? { ...storeWeightResult, rowErrors: storeWeightRowErrors } : null,
        autoCalculate: null,
        partial: true
      });
    }

    await logAction(req, {
      module: 'Chiến dịch khuyến mãi', actionType: 'NHAP_SKU_TRONGSO_CHIEN_DICH_KM', targetObject: `Campaign ${campaignId}`,
      description: `Nhập file gộp SKU+Trọng số: SKU ${planText(skuPlan)}${isExcluding ? `, loại trừ ${conflicts.length} dòng trùng` : ''}; Trọng số ${planText(weightPlan)}`
    });

    res.json({
      sku: { ...skuResult, rowErrors: skuRowErrors, rowWarnings: skuRowWarnings },
      storeWeight: { ...storeWeightResult, rowErrors: storeWeightRowErrors },
      autoCalculate: autoCalcResult
    });
  } catch (err) { next(err); }
});

router.delete('/:id/store-weights/:weightRowId', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.weightRowId)
      .input('campaignId', sql.Int, req.params.id)
      .query('DELETE FROM dwh.PromoCampaignStoreWeights OUTPUT DELETED.MaDiem WHERE Id = @id AND CampaignId = @campaignId');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy dòng trọng số' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// runStoreWeightAutoCalculate(pool, campaignId, days) -> {updated, from, to}
// (bản 11.44, TÁCH thành hàm dùng chung ở bản 14.25 — gọi được từ CẢ route
// "Tính tự động" bấm tay bên dưới LẪN route "Nhập file" gộp ở trên, ngay
// sau khi nhập xong, KHÔNG lặp lại code) — tính lại StoreWeight của MỌI mã
// Điểm ĐANG CÓ trong danh sách trọng số của chiến dịch (phải có SẴN ít
// nhất 1 dòng "Mã điểm" trong CSDL — cột "Trọng số" lúc trước đó điền tạm
// số nào cũng được, sẽ bị GHI ĐÈ ở đây), lấy TỔNG doanh thu CẢ SIÊU THỊ
// trong `days` ngày gần nhất tính tới HÔM NAY làm trọng số — đúng khuyến
// nghị đã tư vấn người dùng (dùng doanh thu TUYỆT ĐỐI gần đây, KHÔNG phải
// tỉ lệ đạt kế hoạch; khoảng ngày KHÔNG cần khớp đúng số ngày chiến dịch).
// Trả về `null` nếu CHƯA có dòng trọng số nào (caller tự quyết định báo
// lỗi hay bỏ qua lặng lẽ — xem 2 cách dùng khác nhau bên dưới).
//
// etl.DiemStkMapping nằm ở CSDL HCRC_ETL (CSDL riêng của chính app này) —
// đọc qua pool 'ADMIN' như mọi route etl khác, KHÔNG qua pool POOL (CSDL
// HCRC_DWH). dwh.ReportFacts đọc qua ĐÚNG pool POOL (SELECT-ONLY, xem
// dwh/grants.sql) — KHÔNG mượn pool 'DWH'/etl_writer quyền rộng hơn, giữ
// đúng tinh thần phòng thủ chiều sâu của cả file này.
async function runStoreWeightAutoCalculate(pool, campaignId, days) {
  const existing = await pool.request().input('campaignId', sql.Int, campaignId)
    .query('SELECT MaDiem FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @campaignId');
  if (!existing.recordset.length) return null;

  const adminPool = await getPool('ADMIN');
  const diemRows = await adminPool.request().query('SELECT MaDiem, MaStkMoi FROM etl.DiemStkMapping WHERE IsActive = 1');
  const stkToMaDiem = new Map();
  for (const r of diemRows.recordset) {
    for (const stk of String(r.MaStkMoi || '').split(',').map((s) => s.trim()).filter(Boolean)) {
      stkToMaDiem.set(stk, r.MaDiem);
    }
  }

  const toDate = new Date();
  const toISO = toDate.toISOString().slice(0, 10);
  const fromDate = new Date(toDate.getTime() - (days - 1) * 86400000);
  const fromISO = fromDate.toISOString().slice(0, 10);

  const revenueByMaDiem = await computeStoreRevenueByMaDiem(pool, stkToMaDiem, fromISO, toISO);

  for (const row of existing.recordset) {
    const weight = revenueByMaDiem.get(row.MaDiem) || 0;
    await pool.request()
      .input('campaignId', sql.Int, campaignId)
      .input('maDiem', sql.NVarChar(50), row.MaDiem)
      .input('weight', sql.Decimal(18, 2), weight)
      .query('UPDATE dwh.PromoCampaignStoreWeights SET StoreWeight = @weight, ImportedAt = SYSUTCDATETIME() WHERE CampaignId = @campaignId AND MaDiem = @maDiem');
  }

  return { updated: existing.recordset.length, from: fromISO, to: toISO };
}

// "Tính tự động" trọng số theo doanh thu (bản 11.44, theo yêu cầu người
// dùng — "nhập tay Trọng số mất thời gian, hệ thống có sẵn doanh thu rồi,
// tự tính giúp được không?") — nút bấm TAY, dùng CHUNG logic
// runStoreWeightAutoCalculate() ở trên.
router.post('/:id/store-weights/auto-calculate', async (req, res, next) => {
  try {
    const campaignId = Number(req.params.id);
    const days = Number(req.body && req.body.days);
    if (!Number.isFinite(days) || days < 1 || days > 366) {
      return res.status(400).json({ error: 'Thiếu/sai "days" (số ngày gần nhất, số nguyên 1-366)' });
    }

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, campaignId);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await runStoreWeightAutoCalculate(pool, campaignId, days);
    if (!result) {
      return res.status(400).json({
        error: 'Chưa có siêu thị nào trong danh sách trọng số — nhập file "Mã điểm" trước (cột "Trọng số" điền tạm số bất kỳ, sẽ được tính lại ở đây), rồi bấm "Tính tự động".'
      });
    }

    await logAction(req, {
      module: 'Chiến dịch khuyến mãi', actionType: 'TU_DONG_TINH_TRONGSO_CHIEN_DICH_KM',
      targetObject: `Campaign ${campaignId}`,
      description: `Tính tự động trọng số theo doanh thu ${days} ngày gần nhất (${result.from} - ${result.to}) cho ${result.updated} siêu thị`
    });
    res.json(result);
  } catch (err) { next(err); }
});

module.exports = router;
