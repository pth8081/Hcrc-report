// lib/supplierLookupEtl.js — Tra Mã NCC/Tên NCC THẬT theo mã hàng, bản
// RIÊNG cho service `etl` (bản 14.21, theo yêu cầu người dùng — "khi up
// file có mã hàng" ở trang etl-admin "Truy xuất hàng hoá — Mã hàng theo
// dõi" phải THẤY NGAY Mã NCC/Tên NCC tự điền, không chỉ ở sheet riêng của
// báo cáo rp-user).
//
// MIRROR 100% logic `rp-server/lib/supplierLookup.js:fetchSupplierInfoByMaHang()`
// — KHÔNG dùng chung file được vì `etl` và `rp-server` là 2 service Node
// RIÊNG BIỆT (package.json/node_modules khác nhau, không import chéo thư
// mục được). Sửa 1 bên (vd ngưỡng lookback, điều kiện loại trừ 317) PHẢI
// sửa ĐỒNG THỜI bên kia — xem chú thích đầy đủ ở bản gốc rp-server.
const { sql } = require('../db');

const PURCHASE_DOMAIN = 'nhaphang_sku_nganhhang';
const SKU_BATCH_SIZE = 400;
const SUPPLIER_LOOKBACK_DAYS = 730;

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Trả về Map maHang -> { maNcc, tenNcc } — maHangList có thể là MaHang
// (mã nội bộ) HOẶC MaHangHienThi (SKU hiển thị), key trả về khớp ĐÚNG giá
// trị đã truyền vào.
async function fetchSupplierInfoByMaHang(dwhPool, maHangList) {
  const byMaHang = new Map();
  const cleanList = maHangList.map(v => String(v || '').trim()).filter(Boolean);
  if (!cleanList.length) return byMaHang;
  const sinceDate = addDaysISO(new Date().toISOString().slice(0, 10), -SUPPLIER_LOOKBACK_DAYS);
  for (const batch of chunk(cleanList, SKU_BATCH_SIZE)) {
    const batchSet = new Set(batch);
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), PURCHASE_DOMAIN);
    request.input('since', sql.Date, sinceDate);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaHang, MaHangHienThi, EventDate, Dimensions
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND EventDate >= @since
        AND (MaHang IN (${placeholders.join(',')}) OR MaHangHienThi IN (${placeholders.join(',')}))
        -- Loại dòng LoaiGiaoDich='317' (nhập khuyến mại giá 0 đồng, NCC chỉ
        -- là SUY ĐOÁN từ bản 14.20) khỏi nguồn tra NCC "THẬT" này — ISNULL
        -- thay vì so sánh trần để không loại nhầm dòng LoaiGiaoDich NULL
        -- (dữ liệu cũ trước bản 11.74) — xem rp-server/lib/supplierLookup.js.
        AND ISNULL(LoaiGiaoDich, '') <> '317'
      ORDER BY EventDate DESC
    `);
    for (const row of result.recordset) {
      const rowMaHangHienThi = String(row.MaHangHienThi || '').trim();
      const rowMaHang = String(row.MaHang || '').trim();
      const key = batchSet.has(rowMaHangHienThi) ? rowMaHangHienThi : rowMaHang;
      if (byMaHang.has(key)) continue;
      const dims = JSON.parse(row.Dimensions || '{}');
      if (dims.MaNCC || dims.TenNCC) byMaHang.set(key, { maNcc: dims.MaNCC || null, tenNcc: dims.TenNCC || null });
    }
  }
  return byMaHang;
}

module.exports = { fetchSupplierInfoByMaHang, PURCHASE_DOMAIN, SUPPLIER_LOOKBACK_DAYS };
