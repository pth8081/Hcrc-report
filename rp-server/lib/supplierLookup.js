// lib/supplierLookup.js — Tra Mã NCC/Tên NCC THẬT theo mã hàng, dùng CHUNG
// cho mọi báo cáo cần hiển thị Nhà cung cấp (bản 12.72 — viết lần đầu bên
// trong lib/forecastPostCore.js; tách ra đây bản 12.99 để lib/
// stockAlertRunner.js cũng dùng lại được, KHÔNG viết lại logic/VIEW mới).
//
// Tra qua domain `nhaphang_sku_nganhhang` (ETL đồng bộ sẵn, mỗi dòng là 1
// lần nhập hàng), lấy dòng GẦN NHẤT theo từng mã hàng — domain này vốn có
// sẵn SUPP_ID/SUPP_NAME_U qua JOIN dbo.SUPPLIER ngay trong VIEW nguồn (xem
// "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành hàng (DSMART16 trung
// tâm).sql") — tránh phải viết VIEW mới/đọc trực tiếp DSMART chỉ để lấy
// tên NCC. Domain này chỉ có từ ngày bắt đầu đồng bộ (không có job Lịch
// sử), nên mã nhập trước đó tra tiếp phiếu nhập cũ ở domain `don_dat_hang`.
const { sql } = require('../db');

const PURCHASE_DOMAIN = 'nhaphang_sku_nganhhang';
const RECEIPT_HISTORY_DOMAIN = 'don_dat_hang'; // có phiếu nhập các tháng cũ, đồng bộ từ DSMART16_EOM
const SKU_BATCH_SIZE = 400;

// SUPPLIER_LOOKBACK_DAYS — giới hạn quét (quét TOÀN BỘ lịch sử nhập hàng
// của mỗi mã hàng nặng/chậm dần khi domain tích luỹ nhiều năm dữ liệu). Mã
// hàng KHÔNG nhập hàng trong 2 năm gần nhất coi như "chưa rõ NCC" (hợp lý —
// NCC hiện tại của mã hàng đó, nếu có, gần như chắc chắn đã nhập lại trong
// 2 năm).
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
// (mã nội bộ) HOẶC MaHangHienThi (SKU hiển thị), key trả về khớp ĐÚNG
// giá trị đã truyền vào (xem batchSet.has() bên dưới).
async function fetchSupplierInfoByMaHang(dwhPool, maHangList) {
  const byMaHang = new Map();
  // .trim() BẮT BUỘC ở CẢ 2 đầu (input lẫn giá trị đọc lại từ CSDL) —
  // cùng lớp lỗi "đệm khoảng trắng" đã gặp ở STK_ID (bản 12.96, xem
  // lib/top200SaleRunner.js:buildChainTotals()) — phòng hờ trường hợp
  // MaHang/MaHangHienThi ở 1 trong 2 domain (ngồn gọi hàm này lẫn
  // `nhaphang_sku_nganhhang`) bị đệm khoảng trắng mà không trim trước khi
  // so khớp sẽ khiến lookup câm lặng không khớp được, không báo lỗi gì.
  const cleanList = maHangList.map(v => String(v || '').trim()).filter(Boolean);
  if (!cleanList.length) return byMaHang;
  const sinceDate = addDaysISO(new Date().toISOString().slice(0, 10), -SUPPLIER_LOOKBACK_DAYS);
  for (const batch of chunk(cleanList, SKU_BATCH_SIZE)) {
    const batchSet = new Set(batch); // tránh batch.includes() O(n) mỗi dòng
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
        -- SỬA (bản 14.20, phát hiện qua review độc lập) — LOẠI dòng
        -- LoaiGiaoDich='317' (nhập khuyến mại giá 0 đồng) khỏi NGUỒN TRA
        -- NCC "THẬT" này. VIEW nguồn bắt đầu điền Mã NCC/Tên NCC SUY ĐOÁN
        -- (từ lần nhập 133/333 gần nhất) cho dòng 317 kể từ bản 14.20
        -- (trước đó LUÔN NULL) — hàm này ("Tra Mã NCC/Tên NCC THẬT",
        -- dùng chung cho Forecast Post/stockAlertRunner/truyXuatHangHoaRunner,
        -- đều hiển thị như NCC CONFIRMED, không có chú thích "suy đoán")
        -- PHẢI tiếp tục chỉ coi 133/333/4 mã trả lại là nguồn ĐÁNG TIN —
        -- không làm vậy, dòng 317 MỚI NHẤT (nếu có) sẽ bị hiểu nhầm là
        -- NCC hiện tại thật, có thể CŨ hơn 1 lần nhập 133/333 thật gần
        -- đây mà hàm đã lỡ bỏ qua (vì ORDER BY EventDate DESC chỉ lấy
        -- dòng ĐẦU TIÊN có NCC non-null).
        -- Dùng ISNULL(...,'') <> '317' thay vì LoaiGiaoDich <> '317' trần
        -- (phát hiện qua review độc lập, vòng 2) — NULL <> '317' trong SQL
        -- là UNKNOWN (logic 3 giá trị), KHÔNG PHẢI TRUE, nên so sánh trần
        -- sẽ ÂM THẦM LOẠI LUÔN cả các dòng LoaiGiaoDich NULL (domain này
        -- đồng bộ từ trước bản 11.74 khi dimension LoaiGiaoDich chưa tồn
        -- tại) ra khỏi kết quả — không chỉ đúng dòng 317 cần loại, làm
        -- giảm tỷ lệ tra được NCC cho các mã hàng cũ.
        AND ISNULL(f.LoaiGiaoDich, '') <> '317'
      ORDER BY f.EventDate DESC, f.Id DESC
    `);
    for (const row of result.recordset) {
      const rowMaHangHienThi = String(row.MaHangHienThi || '').trim();
      const rowMaHang = String(row.MaHang || '').trim();
      // Nơi gọi có thể truyền cả 2 loại mã của cùng 1 mặt hàng: ghi đủ cả 2, để phần tra phiếu cũ bên dưới không lấy nhà cung cấp cũ hơn cho mã còn lại.
      const keys = [rowMaHangHienThi, rowMaHang].filter(k => batchSet.has(k) && !byMaHang.has(k));
      if (!keys.length) continue; // dòng ĐẦU TIÊN gặp = EventDate mới nhất (đã ORDER BY DESC)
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
