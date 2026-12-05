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
  buildPushSaleSkuTemplate, buildPushSaleSkuExport,
  validateNoMixedMaDiem, ALL_STORES_SENTINEL
} = require('../../lib/pushSaleImport');
const { logAction } = require('../../lib/auditLog');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');

const POOL = 'DWH_PROMO_IMPORTER';

function sanitizeFileNamePart(name) {
  return String(name).replace(/[\\/:*?"<>|]/g, '-');
}

// loadActiveDiemMap — ĐÚNG pool 'ADMIN' (etl.DiemStkMapping KHÔNG nằm trong
// DWH_PROMO_IMPORTER — xem routes/admin/diemStkMapping.js). Trả về
// Map<maDiem viết HOA (khoá tra cứu, không phân biệt hoa/thường), {maDiem,
// tenSieuThi}> CHỈ gồm mã Điểm ĐANG BẬT (IsActive=1) — validate "Mã ST"
// lúc nhập file PHẢI là 1 trong các mã này (hoặc "All"), KHÔNG BAO GIỜ
// nhận mã kho/STK_ID thô (xem chú thích lib/pushSaleImport.js). `maDiem`
// trong VALUE giữ ĐÚNG case THẬT đang lưu trong etl.DiemStkMapping (khoá
// trong Map chỉ dùng để TRA CỨU không phân biệt hoa/thường, KHÔNG dùng để
// lưu DB) — canonicalizeMaDiem() bên dưới dùng giá trị NÀY để ghi đè lại
// "Mã ST" admin gõ về ĐÚNG case chuẩn TRƯỚC khi lưu
// dwh.PushSaleCampaignSkus, đảm bảo LUÔN khớp case với
// etl.DiemStkMapping.MaDiem — rp-server/lib/pushSaleCore.js lọc báo cáo
// theo "Siêu thị" so sánh CHUỖI THƯỜNG (không tự uppercase lại) với cột
// MaDiem này, lệch case sẽ làm bộ lọc bỏ sót mã hàng mà KHÔNG báo lỗi gì
// (SỬA LỖI THẬT phát hiện qua review độc lập bản 12.23).
async function loadActiveDiemMap() {
  const adminPool = await getPool('ADMIN');
  const result = await adminPool.request().query('SELECT MaDiem, TenSieuThi FROM etl.DiemStkMapping WHERE IsActive = 1');
  const map = new Map();
  for (const r of result.recordset) {
    const maDiem = String(r.MaDiem).trim();
    map.set(maDiem.toUpperCase(), { maDiem, tenSieuThi: r.TenSieuThi });
  }
  return map;
}

// canonicalizeMaDiem — ghi đè r.maDiem (case admin gõ, đã trim) về ĐÚNG
// case chuẩn trong etl.DiemStkMapping (qua diemMap, tra theo UPPER) — mã
// 'ALL' giữ nguyên (không phải mã Điểm thật). KHÔNG đổi nếu không tìm
// thấy (để invalidMaDiem ở nơi gọi tự phát hiện/báo lỗi).
function canonicalizeMaDiem(rows, diemMap) {
  for (const r of rows) {
    if (r.maDiem === ALL_STORES_SENTINEL) continue;
    const found = diemMap.get(r.maDiem.toUpperCase());
    if (found) r.maDiem = found.maDiem;
  }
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
    const [result, diemMap] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT Id, MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc, ImportedAt, ImportedBy
        FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
      `),
      loadActiveDiemMap()
    ]);
    res.json(result.recordset.map(r => ({
      id: r.Id, maHang: r.MaHang, skuName: r.SkuName,
      maDiem: r.MaDiem,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL ? 'Tất cả siêu thị' : (diemMap.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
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
    const [result, diemMap] = await Promise.all([
      pool.request().input('campaignId', sql.Int, req.params.id).query(`
        SELECT MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc
        FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
      `),
      loadActiveDiemMap()
    ]);
    const rows = result.recordset.map(r => ({
      maHang: r.MaHang, maDiem: r.MaDiem,
      tenSieuThi: r.MaDiem === ALL_STORES_SENTINEL ? '' : (diemMap.get(r.MaDiem.toUpperCase())?.tenSieuThi || `${r.MaDiem} (chưa khai tên)`),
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
    const { rows, rowErrors } = parsed;
    if (!rows.length) return res.status(400).json({ error: 'Không có dòng hợp lệ nào trong file', rowErrors });

    // Validate "Mã ST" — PHẢI là 1 mã Điểm ĐANG BẬT trong "Ánh xạ Điểm -
    // STK_ID" (hoặc "All") — KHÔNG BAO GIỜ chấp nhận mã kho/STK_ID thô (xem
    // chú thích lib/pushSaleImport.js). Chặn HẲN toàn bộ file nếu có dòng
    // sai, cùng tinh thần diemStkMapping.js (lỗi cấu hình nghiêm trọng, dễ
    // cộng nhầm/thiếu doanh thu nếu chỉ bỏ qua đúng dòng lỗi).
    const diemMap = await loadActiveDiemMap();
    const invalidMaDiem = [...new Set(rows.filter(r => r.maDiem !== ALL_STORES_SENTINEL && !diemMap.has(r.maDiem.toUpperCase())).map(r => r.maDiem))];
    if (invalidMaDiem.length) {
      return res.status(400).json({
        error: `"Mã ST" không hợp lệ: ${invalidMaDiem.join(', ')} — phải là 1 Mã Điểm ĐANG BẬT trong "Ánh xạ Điểm - STK_ID" hoặc chữ "All" (KHÔNG phải mã kho/STK_ID)`,
        rowErrors
      });
    }
    // Dịch "Mã ST" admin gõ về ĐÚNG case chuẩn đang lưu trong
    // etl.DiemStkMapping (admin có thể gõ case khác, vd "hcrc1" trong khi
    // bảng ánh xạ lưu "Hcrc1") — BẮT BUỘC làm TRƯỚC khi lưu DB, xem chú
    // thích đầy đủ ở loadActiveDiemMap()/canonicalizeMaDiem() — tránh lệch
    // case giữa dwh.PushSaleCampaignSkus.MaDiem và etl.DiemStkMapping.MaDiem
    // làm bộ lọc "Siêu thị" của báo cáo (rp-server/lib/pushSaleCore.js) bỏ
    // sót mã hàng mà không báo lỗi gì.
    canonicalizeMaDiem(rows, diemMap);
    // Sau khi dịch về case chuẩn, 2 dòng case-khác-nhau-nhưng-cùng-1-mã-Điểm
    // (vd "hcrc1" và "HCRC1" cùng trỏ về "Hcrc1") sẽ TRÙNG NHAU — chặn HẲN
    // (không chỉ bỏ qua 1 dòng) vì không rõ dòng nào mới đúng ý admin.
    const dedupAfterCanonicalize = new Map();
    const dupeMaHangMaDiem = [];
    for (const r of rows) {
      const key = `${r.maHang}\u0000${r.maDiem}`;
      if (dedupAfterCanonicalize.has(key)) dupeMaHangMaDiem.push(`${r.maHang} / ${r.maDiem}`);
      dedupAfterCanonicalize.set(key, true);
    }
    if (dupeMaHangMaDiem.length) {
      return res.status(400).json({
        error: `Trùng Mã hàng + Mã ST sau khi quy về đúng case chuẩn (có thể do gõ hoa/thường khác nhau cho CÙNG 1 Mã Điểm): ${[...new Set(dupeMaHangMaDiem)].join(', ')}`,
        rowErrors
      });
    }

    const pool = await getPool(POOL);
    const isActive = await loadCampaignActiveStatus(pool, req.params.id);
    if (isActive === null) return res.status(404).json({ error: 'Không tìm thấy chiến dịch' });
    if (!isActive) return res.status(400).json({ error: CAMPAIGN_CLOSED_MESSAGE });

    // Quy tắc KHÔNG TRỘN: ghép trạng thái Mã ST ĐANG CÓ trong DB của đúng
    // các Mã hàng xuất hiện trong file mới + Mã ST sắp nhập — không được
    // vừa có "All" vừa có Mã ST cụ thể cho CÙNG 1 Mã hàng (xem chú thích
    // đầy đủ lib/pushSaleImport.js:validateNoMixedMaDiem).
    const maHangList = [...new Set(rows.map(r => r.maHang))];
    const existingRows = maHangList.length
      ? await pool.request().input('campaignId', sql.Int, req.params.id).query(`
          SELECT MaHang, MaDiem FROM dwh.PushSaleCampaignSkus
          WHERE CampaignId = @campaignId AND MaHang IN (${maHangList.map(m => `N'${String(m).replace(/'/g, "''")}'`).join(',')})
        `)
      : { recordset: [] };
    const existingMaDiemByMaHang = new Map();
    for (const r of existingRows.recordset) {
      if (!existingMaDiemByMaHang.has(r.MaHang)) existingMaDiemByMaHang.set(r.MaHang, new Set());
      existingMaDiemByMaHang.get(r.MaHang).add(r.MaDiem);
    }
    const mixErrors = validateNoMixedMaDiem(rows, existingMaDiemByMaHang);
    if (mixErrors.length) {
      return res.status(400).json({ error: mixErrors.join(' \n'), rowErrors });
    }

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
