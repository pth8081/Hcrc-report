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
  parsePushSaleSkuFile, upsertPushSaleSkus,
  buildPushSaleSkuTemplate, buildPushSaleSkuExport
} = require('../../lib/pushSaleImport');
const { logAction } = require('../../lib/auditLog');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const POOL = 'DWH_PROMO_IMPORTER';

function sanitizeFileNamePart(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '-');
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
router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().query(`
      SELECT c.Id, c.Name, c.IsActive, c.CreatedAt, c.CreatedBy,
        (SELECT COUNT(*) FROM dwh.PushSaleCampaignSkus s WHERE s.CampaignId = c.Id) AS SkuCount
      FROM dwh.PushSaleCampaigns c
      ORDER BY c.CreatedAt DESC
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, name: r.Name, isActive: !!r.IsActive,
      createdAt: r.CreatedAt, createdBy: r.CreatedBy, skuCount: r.SkuCount
    })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('name', sql.NVarChar(200), String(name).trim())
      .input('createdBy', sql.NVarChar(50), req.admin.username)
      .query(`
        INSERT INTO dwh.PushSaleCampaigns (Name, CreatedBy)
        OUTPUT INSERTED.Id
        VALUES (@name, @createdBy)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Chiến dịch Push Sale', actionType: 'TAO_CHIEN_DICH_PUSHSALE', targetObject: name, description: `Tạo chiến dịch "${name}" (Id ${id})` });
    res.status(201).json({ id });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'Thiếu tên chiến dịch' });

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(200), String(name).trim())
      .query('UPDATE dwh.PushSaleCampaigns SET Name = @name OUTPUT INSERTED.Id WHERE Id = @id');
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
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT Id, MaHang, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedAt, ImportedBy
      FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuName: r.SkuName,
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
    const result = await pool.request().input('campaignId', sql.Int, req.params.id).query(`
      SELECT MaHang, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc
      FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang
    `);
    const rows = result.recordset.map(r => ({
      maHang: r.MaHang, skuName: r.SkuName, soLuongKeHoach: r.SoLuongKeHoach,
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
    const { rows, rowErrors } = parsed;
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    const result = await upsertPushSaleSkus(pool, Number(req.params.id), rows, req.admin.username);
    await logAction(req, { module: 'Chiến dịch Push Sale', actionType: 'NHAP_SKU_PUSHSALE', targetObject: `Campaign ${req.params.id}`, description: `Nhập file mã hàng Push Sale: thêm mới ${result.inserted}, cập nhật ${result.updated} dòng` });
    res.json({ ...result, rowErrors });
  } catch (err) { next(err); }
});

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
