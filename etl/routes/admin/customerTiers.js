// routes/admin/customerTiers.js — Trang "Hạng khách hàng" (menu "Báo cáo
// MKT", phục vụ báo cáo "Chân dung khách hàng" — runner/đăng ký báo cáo làm
// ở lần khác, xem dwh.CustomerTiers ở dwh/schema.sql): CRUD phẳng danh sách
// hạng phân khúc khách hàng DO ADMIN TỰ ĐỊNH NGHĨA (tên + ngưỡng Doanh số/Số
// bill) — KHÔNG có upload Excel (khác promoCampaigns.js/pushSaleCampaigns.js
// — bảng này chỉ vài dòng, nhập tay là đủ). TÁI DÙNG pool "DWH_PROMO_IMPORTER"
// (cùng login dwh_promo_importer, xem dwh/grants.sql), KHÔNG tạo pool riêng.
//
// Quyền: requireMenuEdit('customer-tiers') CHO MỌI THAO TÁC KỂ CẢ XEM — cùng
// tinh thần promo-campaigns/push-sale-campaigns (ảnh hưởng trực tiếp số liệu
// báo cáo, không có mức "chỉ xem").
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const { logAction } = require('../../lib/auditLog');

const POOL = 'DWH_PROMO_IMPORTER';

// Ít nhất 1 trong 4 ngưỡng HOẶC kênh phải khai (bản 12.35 — trước đây BẮT
// BUỘC ít nhất 1 trong 4 ngưỡng, giờ cho phép 1 hạng CHỈ lọc theo Kênh,
// không kèm ngưỡng nào) — tránh lưu nhầm 1 "hạng" không có điều kiện nào
// (khớp MỌI khách hàng), và Min phải <= Max khi cả 2 cùng khai cho đúng 1
// cặp (LƯU Ý: Min/Max BAO GỒM đúng giá trị biên — "từ X đến Y", xem
// rp-server/lib/customerProfileRunner.js:matchesTier()) — báo lỗi rõ ràng
// thay vì lưu 1 hạng không bao giờ khớp được dòng nào (Min > Max => khoảng
// rỗng).
function validateTierBody(body) {
  const name = String(body?.name ?? '').trim();
  if (!name) return { error: 'Thiếu tên hạng' };

  const toNumOrNull = (v) => (v === null || v === undefined || v === '' ? null : Number(v));
  const doanhSoMin = toNumOrNull(body.doanhSoMin);
  const doanhSoMax = toNumOrNull(body.doanhSoMax);
  const soBillMin = toNumOrNull(body.soBillMin);
  const soBillMax = toNumOrNull(body.soBillMax);
  // kenh (bản 12.35) — 'App'/'The'/rỗng (= không giới hạn, lưu NULL).
  // 'VangLai' (bản 12.51, theo yêu cầu người dùng — "chân dung khách hàng
  // vãng lai thực sự") — xem chú thích đầy đủ ở dwh/schema.sql.
  const KENH_VALUES = ['App', 'The', 'VangLai'];
  const kenhRaw = body.kenh;
  const kenh = KENH_VALUES.includes(kenhRaw) ? kenhRaw : null;
  if (kenhRaw && !KENH_VALUES.includes(kenhRaw)) {
    return { error: 'Kênh không hợp lệ — chỉ nhận "App"/"The"/"VangLai"/để trống' };
  }
  for (const [label, v] of [['Doanh số min', doanhSoMin], ['Doanh số max', doanhSoMax], ['Số bill min', soBillMin], ['Số bill max', soBillMax]]) {
    if (v !== null && !Number.isFinite(v)) return { error: `${label} không phải số hợp lệ` };
  }

  // "Số bill" KHÔNG áp dụng cho Kenh='VangLai' (mỗi dòng báo cáo LUÔN là 1
  // bill, xem runCustomerProfileVangLaiTier() ở lib/customerProfileRunner.js) — ép về
  // NULL NGAY TỪ ĐÂY (TRƯỚC các kiểm tra validate bên dưới dùng giá trị
  // này — SỬA theo review độc lập: đặt SAU kiểm tra "từ phải <= đến" trước
  // đây khiến etl-admin NGĂN NHẦM lưu 1 hạng vãng lai chỉ vì 2 ô Số bill
  // bị khoá trên UI còn giữ giá trị lỗi thứ tự cũ) để etl-admin không hiện
  // nhầm giá trị "tưởng có áp dụng" cho 1 hạng vãng lai (phòng thủ ở tầng
  // lưu, không chỉ tầng hiển thị — xem thêm formatTierCriteria()).
  const effectiveSoBillMin = kenh === 'VangLai' ? null : soBillMin;
  const effectiveSoBillMax = kenh === 'VangLai' ? null : soBillMax;

  if (doanhSoMin === null && doanhSoMax === null && effectiveSoBillMin === null && effectiveSoBillMax === null && kenh === null) {
    return { error: 'Phải khai ít nhất 1 điều kiện (Doanh số, Số bill, hoặc Kênh) — hạng không có điều kiện nào sẽ khớp mọi khách hàng' };
  }
  if (doanhSoMin !== null && doanhSoMax !== null && doanhSoMin > doanhSoMax) {
    return { error: 'Doanh số: giá trị "từ" phải nhỏ hơn hoặc bằng giá trị "đến"' };
  }
  if (effectiveSoBillMin !== null && effectiveSoBillMax !== null && effectiveSoBillMin > effectiveSoBillMax) {
    return { error: 'Số bill: giá trị "từ" phải nhỏ hơn hoặc bằng giá trị "đến"' };
  }

  return {
    value: {
      name, doanhSoMin, doanhSoMax,
      soBillMin: effectiveSoBillMin === null ? null : Math.trunc(effectiveSoBillMin),
      soBillMax: effectiveSoBillMax === null ? null : Math.trunc(effectiveSoBillMax),
      kenh,
      sortOrder: Number.isFinite(Number(body.sortOrder)) ? Math.trunc(Number(body.sortOrder)) : 0
    }
  };
}

const router = express.Router();
router.use(requireAdminAuth);
router.use(requireMenuEdit('customer-tiers'));

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().query(`
      SELECT Id, Name, DoanhSoMin, DoanhSoMax, SoBillMin, SoBillMax, Kenh, SortOrder, IsActive,
        CreatedAt, CreatedBy, UpdatedAt, UpdatedBy
      FROM dwh.CustomerTiers
      ORDER BY SortOrder, Name
    `);
    res.json(result.recordset.map(r => ({
      id: r.Id, name: r.Name, doanhSoMin: r.DoanhSoMin, doanhSoMax: r.DoanhSoMax,
      soBillMin: r.SoBillMin, soBillMax: r.SoBillMax, kenh: r.Kenh, sortOrder: r.SortOrder, isActive: !!r.IsActive,
      createdAt: r.CreatedAt, createdBy: r.CreatedBy, updatedAt: r.UpdatedAt, updatedBy: r.UpdatedBy
    })));
  } catch (err) { next(err); }
});

router.post('/', async (req, res, next) => {
  try {
    const { error, value } = validateTierBody(req.body);
    if (error) return res.status(400).json({ error });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('name', sql.NVarChar(100), value.name)
      .input('doanhSoMin', sql.Decimal(18, 2), value.doanhSoMin)
      .input('doanhSoMax', sql.Decimal(18, 2), value.doanhSoMax)
      .input('soBillMin', sql.Int, value.soBillMin)
      .input('soBillMax', sql.Int, value.soBillMax)
      .input('kenh', sql.NVarChar(10), value.kenh)
      .input('sortOrder', sql.Int, value.sortOrder)
      .input('createdBy', sql.NVarChar(50), req.admin.username)
      .query(`
        INSERT INTO dwh.CustomerTiers (Name, DoanhSoMin, DoanhSoMax, SoBillMin, SoBillMax, Kenh, SortOrder, CreatedBy)
        OUTPUT INSERTED.Id
        VALUES (@name, @doanhSoMin, @doanhSoMax, @soBillMin, @soBillMax, @kenh, @sortOrder, @createdBy)
      `);
    const id = result.recordset[0].Id;
    await logAction(req, { module: 'Hạng khách hàng', actionType: 'TAO_HANG_KHACH_HANG', targetObject: value.name, description: `Tạo hạng khách hàng "${value.name}" (Id ${id})` });
    res.status(201).json({ id });
  } catch (err) { next(err); }
});

router.put('/:id', async (req, res, next) => {
  try {
    const { error, value } = validateTierBody(req.body);
    if (error) return res.status(400).json({ error });

    const pool = await getPool(POOL);
    const result = await pool.request()
      .input('id', sql.Int, req.params.id)
      .input('name', sql.NVarChar(100), value.name)
      .input('doanhSoMin', sql.Decimal(18, 2), value.doanhSoMin)
      .input('doanhSoMax', sql.Decimal(18, 2), value.doanhSoMax)
      .input('soBillMin', sql.Int, value.soBillMin)
      .input('soBillMax', sql.Int, value.soBillMax)
      .input('kenh', sql.NVarChar(10), value.kenh)
      .input('sortOrder', sql.Int, value.sortOrder)
      .input('updatedBy', sql.NVarChar(50), req.admin.username)
      .query(`
        UPDATE dwh.CustomerTiers SET
          Name = @name, DoanhSoMin = @doanhSoMin, DoanhSoMax = @doanhSoMax,
          SoBillMin = @soBillMin, SoBillMax = @soBillMax, Kenh = @kenh, SortOrder = @sortOrder,
          UpdatedAt = SYSUTCDATETIME(), UpdatedBy = @updatedBy
        OUTPUT INSERTED.Id
        WHERE Id = @id
      `);
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy hạng khách hàng' });
    await logAction(req, { module: 'Hạng khách hàng', actionType: 'SUA_HANG_KHACH_HANG', targetObject: value.name, description: `Sửa hạng khách hàng "${value.name}" (Id ${req.params.id})` });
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
      .query('UPDATE dwh.CustomerTiers SET IsActive = @isActive OUTPUT INSERTED.Name WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy hạng khách hàng' });
    const name = result.recordset[0].Name;
    await logAction(req, {
      module: 'Hạng khách hàng', actionType: isActive ? 'KICH_HOAT_HANG_KHACH_HANG' : 'KHOA_HANG_KHACH_HANG',
      targetObject: name, description: `${isActive ? 'Kích hoạt' : 'Khoá'} hạng khách hàng "${name}" (Id ${req.params.id})`
    });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const pool = await getPool(POOL);
    const result = await pool.request().input('id', sql.Int, req.params.id)
      .query('DELETE FROM dwh.CustomerTiers OUTPUT DELETED.Name WHERE Id = @id');
    if (!result.recordset.length) return res.status(404).json({ error: 'Không tìm thấy hạng khách hàng' });
    await logAction(req, { module: 'Hạng khách hàng', actionType: 'XOA_HANG_KHACH_HANG', targetObject: result.recordset[0].Name, description: `Xoá hạng khách hàng "${result.recordset[0].Name}" (Id ${req.params.id})` });
    res.json({ ok: true });
  } catch (err) { next(err); }
});

module.exports = router;
