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
const RECEIPT_HISTORY_DOMAIN = 'don_dat_hang'; // có phiếu nhập các tháng cũ, đồng bộ từ DSMART16_EOM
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

function supplierOf(row) {
  const dims = JSON.parse(row.Dimensions || '{}');
  const maNcc = String(dims.MaNCC || '').trim() || null, tenNcc = String(dims.TenNCC || '').trim() || null; // nguồn đơn đặt hàng để dấu cách thừa ở cuối mã
  return maNcc || tenNcc ? { maNcc, tenNcc } : null;
}

/** Mỗi mã 1 dòng: phiếu nhập gần nhất có nhà cung cấp trong nguồn "Đơn đặt hàng, nhập hàng" (có đủ các tháng cũ). */
async function fetchFromOldReceipts(dwhPool, codes, sinceDate) {
  const request = dwhPool.request();
  request.input('domain', sql.VarChar(50), RECEIPT_HISTORY_DOMAIN);
  request.input('since', sql.Date, sinceDate);
  const values = codes.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `(@sku${i})`; });
  // Chỉ lấy phiếu nhập (133, 333), không lấy đơn đặt (130, 330). Phiếu huỷ đã bị loại ngay từ VIEW nguồn.
  const receipts = column => `SELECT Id, EventDate FROM dwh.ReportFacts WITH (FORCESEEK)
          WHERE ${column} = c.Code AND Domain = @domain AND EventDate >= @since AND LoaiGiaoDich IN ('133', '333') AND MaNCC <> ''`;
  const { recordset } = await request.query(`
    SELECT c.Code, f.Dimensions
    FROM (VALUES ${values.join(', ')}) c(Code)
    CROSS APPLY (SELECT TOP 1 x.Id FROM (
          ${receipts('MaHangHienThi')}
          UNION ALL
          ${receipts('MaHang')}
        ) x ORDER BY x.EventDate DESC, x.Id DESC) newest
    INNER LOOP JOIN dwh.ReportFacts f ON f.Id = newest.Id
    OPTION (RECOMPILE)`);
  return recordset;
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
      SELECT f.MaHang, f.MaHangHienThi, f.EventDate, f.Dimensions
      -- 2 nhánh riêng (bản 15.6), mỗi nhánh dò đúng chỉ mục của mã hàng. Viết "mã này HOẶC mã kia" trong 1 điều kiện thì SQL Server quét cả nguồn nhập hàng, hơn 40 giây.
      FROM (
        SELECT Id FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @since AND MaHang IN (${placeholders.join(',')})
        UNION
        SELECT Id FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @since AND MaHangHienThi IN (${placeholders.join(',')})
      ) i INNER LOOP JOIN dwh.ReportFacts f ON f.Id = i.Id
      WHERE f.Domain = @domain
        -- Loại dòng 317 (nhập khuyến mại giá 0 đồng), giữ dòng cũ chưa có LoaiGiaoDich — xem rp-server/lib/supplierLookup.js.
        AND ISNULL(f.LoaiGiaoDich, '') <> '317'
      ORDER BY f.EventDate DESC, f.Id DESC
    `);
    for (const row of result.recordset) {
      const rowMaHangHienThi = String(row.MaHangHienThi || '').trim();
      const rowMaHang = String(row.MaHang || '').trim();
      // Nơi gọi có thể truyền cả 2 loại mã của cùng 1 mặt hàng: ghi đủ cả 2, để phần tra phiếu cũ bên dưới không lấy nhà cung cấp cũ hơn cho mã còn lại.
      const keys = [rowMaHangHienThi, rowMaHang].filter(k => batchSet.has(k) && !byMaHang.has(k));
      if (!keys.length) continue;
      const supplier = supplierOf(row);
      if (supplier) keys.forEach(k => byMaHang.set(k, supplier));
    }
  }
  // Nguồn nhập hàng ở trên chỉ có từ ngày hệ thống bắt đầu đồng bộ. Mã nhập trước đó thì tra tiếp phiếu nhập cũ (bản 16.0).
  const missing = [...new Set(cleanList)].filter(code => !byMaHang.has(code));
  try {
    for (const batch of chunk(missing, SKU_BATCH_SIZE)) {
      for (const row of await fetchFromOldReceipts(dwhPool, batch, sinceDate)) {
        const supplier = supplierOf(row);
        if (supplier) byMaHang.set(row.Code, supplier);
      }
    }
  } catch (err) { // chỉ thiếu nhà cung cấp của mã nhập lâu, không để hỏng cả báo cáo
    console.error('⚠️  Không tra được nhà cung cấp từ phiếu nhập cũ:', err.message);
  }
  return byMaHang;
}

module.exports = { fetchSupplierInfoByMaHang, PURCHASE_DOMAIN, SUPPLIER_LOOKBACK_DAYS };
