// lib/forecastPostCore.js — Lõi dùng CHUNG cho báo cáo "Forecast Post" (xem
// "bc-forecast-post.md" cho đầy đủ nghiệp vụ). Ghép "Chỉ tiêu" của 1 chiến
// dịch (dwh.ForecastPostCampaigns/Targets/Pricing — admin tự upload, xem
// etl/lib/forecastPostImport.js) VỚI số liệu THỰC TẾ LỊCH SỬ đọc từ 2 domain
// ĐÃ CÓ SẴN:
//   - `doanhthu_sku_nganhhang` (SALES_DOMAIN) — grain (STK_ID, SKU_ID, ngày)
//     — mirror ĐÚNG kỹ thuật khớp CẢ 2 cột MaHang/MaHangHienThi của
//     lib/pushSaleCore.js:fetchActuals(), nhưng KHÔNG gộp theo (from,to) ở
//     tầng SQL — giữ RAW từng ngày để tính "Doanh số TB 15 ngày cao nhất".
//   - `nhaphang_sku_nganhhang` (PURCHASE_DOMAIN) — CHỈ dùng để tra Mã NCC/
//     Tên NCC theo mã hàng (domain nhập hàng CÓ SẴN SUPP_ID/SUPP_NAME_U qua
//     JOIN dbo.SUPPLIER — xem "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành
//     hàng (DSMART16 trung tâm).sql" — tránh phải viết VIEW mới).
//
// CÔNG THỨC "TB 15 ngày"/"TB 15 ngày cao nhất" (bản 12.72, người dùng xác
// nhận CHÍNH XÁC 14/12/2026, THAY THẾ HẲN giả định bản 12.65 cũ) — nguyên
// văn người dùng: "15 ngày trung bình sẽ tính là từ ngày lấy báo cáo lùi
// lại 365 ngày, chia trung bình cho 365 và nhân với 15" (TB 15 ngày) —
// và "15 ngày trung bình cao nhất thì lùi từ ngày lấy báo cáo, lấy 365
// ngày quá khứ và lấy 15 ngày mà ngày bán hàng cao nhất" (TB 15 ngày CAO
// NHẤT). CẢ 2 công thức KHÔNG loại trừ "ngày đang có KM khác" (khác
// `thaydoigia_bankhuyenmai`/`khuyenmai_sku_diem` đã dùng ở Push Sale).
//
// Bản 12.77 (theo yêu cầu người dùng) — BỎ HẲN "Kỳ trước liền kề"/"Kỳ
// trước nữa" (so sánh theo ĐÚNG kỳ lịch sử, có trừ ngày KM) từng dùng ở
// sheet "Ma hang" — THAY bằng CHÍNH 2 cột thống kê TB 15 ngày/TB 15 ngày
// cao nhất (đủ 3 cột con SL bán/Doanh số/Lợi nhuận, trước đó "TB 15 ngày
// cao nhất" chỉ có 1 cột Doanh số) — ĐỒNG THỜI thêm "TB 15 ngày cao nhất"
// (2 cột SL bán/Doanh số, không có Lợi nhuận) vào sheet "Chi tiết theo
// siêu thị" cho khớp với "TB 15 ngày" đã có. average15DaysAnnualized()/
// topDaysAverage() nay dùng CHUNG 1 tham số `isInScope(maDiem)` (hàm kiểm
// tra) thay vì 2 kiểu tham số khác nhau trước đây (Target scope ở Ma hang
// dùng matchesScope(), còn Pricing dùng so khớp Mã Điểm trực tiếp) — mỗi
// sheet tự truyền ĐÚNG hàm kiểm tra phù hợp (xem lib/forecastPostRunner.js).
// `fetchPromoDatesByMaHang()`/`sumScopedPeriod()` (chỉ phục vụ "Kỳ trước
// liền kề"/"Kỳ trước nữa") ĐÃ XOÁ vì không còn nơi nào gọi.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const PURCHASE_DOMAIN = 'nhaphang_sku_nganhhang';
const ALL_STORES_SENTINEL = 'ALL';
const SKU_BATCH_SIZE = 400;
// AVERAGE_LOOKBACK_DAYS/TOP_DAYS_COUNT — xem chú thích đầy đủ ở đầu file.
const AVERAGE_LOOKBACK_DAYS = 365;
const TOP_DAYS_COUNT = 15;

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

function toISODate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

// ============================================================================
// Chiến dịch
// ============================================================================
async function loadCampaign(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query(`
    SELECT Id, Name, IsActive, StartDate, EndDate FROM dwh.ForecastPostCampaigns WHERE Id = @id
  `);
  if (!result.recordset.length) return null;
  const r = result.recordset[0];
  return { id: r.Id, name: r.Name, isActive: !!r.IsActive, startDate: toISODate(r.StartDate), endDate: toISODate(r.EndDate) };
}

async function listCampaigns(pool) {
  const result = await pool.request().query(`
    SELECT Id, Name, IsActive, StartDate, EndDate FROM dwh.ForecastPostCampaigns ORDER BY CreatedAt DESC
  `);
  return result.recordset.map(r => ({
    id: r.Id, name: r.Name, isActive: !!r.IsActive, startDate: toISODate(r.StartDate), endDate: toISODate(r.EndDate)
  }));
}

// ============================================================================
// Chỉ tiêu cấp MÃ HÀNG (Targets) — "Mã điểm áp dụng/loại trừ" mirror ĐÚNG
// etl/lib/b2bTrongLeSkus.js:matchesScope() (xem chú thích đầy đủ tại đó).
// ============================================================================
function parseMaDiemList(raw) {
  if (!raw) return new Set();
  return new Set(String(raw).split(',').map(s => s.trim()).filter(Boolean));
}

async function loadTargets(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach
    FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang
  `);
  return result.recordset.map(r => {
    const apDungRaw = (r.MaDiemApDung || '').trim();
    const isAll = apDungRaw.toUpperCase() === ALL_STORES_SENTINEL;
    return {
      maHang: r.MaHang,
      skuName: r.SkuName || null,
      maDiemApDung: isAll ? ALL_STORES_SENTINEL : parseMaDiemList(apDungRaw),
      maDiemLoaiTru: parseMaDiemList(r.MaDiemLoaiTru),
      soLuongKeHoach: r.SoLuongKeHoach,
      doanhThuKeHoach: r.DoanhThuKeHoach,
      loiNhuanKeHoach: r.LoiNhuanKeHoach
    };
  });
}

function matchesScope(target, maDiem) {
  if (!target || !maDiem) return false;
  if (target.maDiemApDung === ALL_STORES_SENTINEL) return !target.maDiemLoaiTru.has(maDiem);
  return target.maDiemApDung.has(maDiem);
}

// ============================================================================
// Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Pricing)
// ============================================================================
async function loadPricing(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaDiem, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem
    FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
  `);
  return result.recordset.map(r => ({
    maDiem: r.MaDiem, maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM,
    schemeKM: r.SchemeKM, maHangTangKem: r.MaHangTangKem
  }));
}

// ============================================================================
// Số liệu THỰC TẾ lịch sử (daily, KHÔNG gộp theo kỳ ở tầng SQL)
// ============================================================================

// fetchRawDailyRows — mirror kỹ thuật khớp CẢ 2 cột MaHang/MaHangHienThi
// của lib/pushSaleCore.js:fetchActuals(), KHÔNG lọc stkIds ở SQL (lấy TOÀN
// BỘ siêu thị — lọc phạm vi áp dụng/loại trừ RIÊNG từng mã hàng ở tầng JS,
// vì mỗi Target có thể có phạm vi KHÁC NHAU — xem buildDailySeriesByMaHang()).
async function fetchRawDailyRows(dwhPool, maHangList, from, to) {
  if (!maHangList.length) return [];
  const candidateToMaHang = new Map();
  for (const m of maHangList) candidateToMaHang.set(m, m);
  const candidates = [...candidateToMaHang.keys()];

  const seenIds = new Set();
  const rawRows = [];
  function collectRow(row) {
    if (seenIds.has(row.Id)) return;
    seenIds.add(row.Id);
    rawRows.push(row);
  }

  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    for (const column of ['MaHang', 'MaHangHienThi']) {
      const request = dwhPool.request();
      request.input('domain', sql.VarChar(50), SALES_DOMAIN);
      request.input('from', sql.Date, from);
      request.input('to', sql.Date, to);
      const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
      const result = await request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND ${column} IN (${placeholders.join(',')})
      `);
      for (const row of result.recordset) collectRow(row);
    }
  }

  const out = [];
  for (const row of dedupeRowsByEntityDate(rawRows)) {
    const maHang = candidateToMaHang.get(row.MaHang) || candidateToMaHang.get(row.MaHangHienThi);
    if (!maHang) continue;
    const dims = JSON.parse(row.Dimensions || '{}');
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    out.push({
      maHang,
      stkId: dims.STK_ID || null,
      date: toISODate(row.EventDate),
      qty: measures.SoLuongBanLe || 0,
      revenue: measures.DoanhThuBanLe || 0,
      profit: measures.LaiGopBanLe || 0,
      tenHang: dims.TenHang || null,
      tenNganhHang: dims.TenNganhHang || null
    });
  }
  return out;
}

// ============================================================================
// Tổng hợp theo phạm vi (scope) của TỪNG Target — buildDailySeriesByMaHang()
// gom raw rows thành Map<maHang, Array<{date, maDiem, qty, revenue, profit}>>
// (dịch stkId -> maDiem qua buildStkIdLookup() — xem lib/diemStkMapping.js).
// ============================================================================
function buildDailySeriesByMaHang(rawRows, stkIdLookup) {
  const byMaHang = new Map();
  const namesByMaHang = new Map();
  for (const row of rawRows) {
    const stkInfo = row.stkId ? stkIdLookup.get(row.stkId) : null;
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    if (!byMaHang.has(row.maHang)) byMaHang.set(row.maHang, []);
    byMaHang.get(row.maHang).push({ date: row.date, maDiem, qty: row.qty, revenue: row.revenue, profit: row.profit });
    if (!namesByMaHang.has(row.maHang)) namesByMaHang.set(row.maHang, {});
    const names = namesByMaHang.get(row.maHang);
    if (!names.tenHang && row.tenHang) names.tenHang = row.tenHang;
    if (!names.tenNganhHang && row.tenNganhHang) names.tenNganhHang = row.tenNganhHang;
  }
  return { byMaHang, namesByMaHang };
}

// matchesMaDiemFilter — cách khớp Mã Điểm ĐƠN GIẢN dùng ở sheet "Chi tiết
// theo siêu thị" (1 dòng Pricing = ĐÚNG 1 Mã Điểm cụ thể, hoặc
// ALL_STORES_SENTINEL khi dòng Giá/Scheme KM khai "Mã ST" = "All") — khác
// matchesScope(target, maDiem) (Target của sheet "Ma hang" có TẬP Mã Điểm
// áp dụng/loại trừ, không phải 1 giá trị đơn). Cả 2 cách khớp đều được
// bọc thành 1 hàm `isInScope(maDiem)` truyền vào topDaysAverage()/
// average15DaysAnnualized() bên dưới — mỗi sheet tự chọn đúng cách khớp
// của mình (xem lib/forecastPostRunner.js).
function matchesMaDiemFilter(maDiemFilter, maDiem) {
  return maDiemFilter === ALL_STORES_SENTINEL || maDiem === maDiemFilter;
}

// topDaysAverage — "TB 15 ngày CAO NHẤT" — xem công thức xác nhận
// 14/12/2026 ở đầu file. Trong [scanFrom,scanTo] (= AVERAGE_LOOKBACK_DAYS
// ngày lùi từ "ngày lấy báo cáo"), cộng dồn SL/Doanh số/Lợi nhuận CẢ chuỗi
// NGÀY đó (mọi siêu thị khớp `isInScope`, KHÔNG loại trừ ngày KM) thành 1
// bộ {qty,revenue,profit}/NGÀY, chọn ĐÚNG TOP_DAYS_COUNT (15) NGÀY có
// DOANH SỐ cao nhất (theo yêu cầu người dùng 14/12/2026: "SL/Lợi nhuận lấy
// của ĐÚNG 15 ngày đã chọn theo doanh số", KHÔNG chọn top-15 riêng cho
// từng chỉ số) rồi tính trung bình CẢ 3 chỉ số trên ĐÚNG 15 ngày đó (tổng ÷
// 15) — những ngày KHÔNG có dữ liệu trong cửa sổ coi là 0 (vẫn tính vào
// 365 ngày, chỉ không lọt vào top-15 trừ khi mã hàng CHƯA đủ 15 ngày có
// doanh số). Trả `{qty:null,revenue:null,profit:null}` nếu KHÔNG siêu thị
// nào khớp `isInScope` TRONG ĐÚNG [scanFrom,scanTo] (chưa từng bán trong kỳ
// này, "—" đúng nghĩa KHÔNG CÓ DỮ LIỆU để so sánh — khác 0đ THẬT).
function topDaysAverage(entries, isInScope, scanFrom, scanTo) {
  const empty = { qty: null, revenue: null, profit: null };
  if (!entries || !entries.length) return empty;
  let hasMatch = false;
  const byDate = new Map(); // ngày -> {qty,revenue,profit}
  for (const e of entries) {
    if (!isInScope(e.maDiem)) continue;
    if (e.date < scanFrom || e.date > scanTo) continue;
    hasMatch = true;
    let acc = byDate.get(e.date);
    if (!acc) { acc = { qty: 0, revenue: 0, profit: 0 }; byDate.set(e.date, acc); }
    acc.qty += e.qty; acc.revenue += e.revenue; acc.profit += e.profit;
  }
  if (!hasMatch) return empty;

  const dailyValues = [];
  let cur = scanFrom;
  while (cur <= scanTo) {
    dailyValues.push(byDate.get(cur) || { qty: 0, revenue: 0, profit: 0 });
    cur = addDaysISO(cur, 1);
  }
  dailyValues.sort((a, b) => b.revenue - a.revenue);
  const top = dailyValues.slice(0, TOP_DAYS_COUNT);
  if (!top.length) return empty;
  const n = top.length;
  return {
    qty: top.reduce((sum, v) => sum + v.qty, 0) / n,
    revenue: top.reduce((sum, v) => sum + v.revenue, 0) / n,
    profit: top.reduce((sum, v) => sum + v.profit, 0) / n
  };
}

// average15DaysAnnualized — "TB 15 ngày" — xem công thức xác nhận
// 14/12/2026 ở đầu file: (tổng SL/Doanh số/Lợi nhuận trong
// AVERAGE_LOOKBACK_DAYS=365 ngày lùi từ "ngày lấy báo cáo" ÷ 365) ×
// TOP_DAYS_COUNT(15) — chia CỐ ĐỊNH cho 365 (KHÔNG phải số ngày thực có dữ
// liệu — mã hàng mới bán vài tháng sẽ tự nhiên ra TB thấp hơn, đúng ý "pha
// loãng" theo cả năm). `isInScope(maDiem)` — xem matchesMaDiemFilter()/
// matchesScope() ở trên, mỗi sheet tự truyền đúng cách khớp. Trả
// `{qty:null,revenue:null,profit:null}` nếu KHÔNG siêu thị nào khớp
// `isInScope` TRONG ĐÚNG [from,to] (chưa từng bán — "—" đúng nghĩa KHÔNG
// CÓ DỮ LIỆU, khác 0 THẬT).
function average15DaysAnnualized(entries, isInScope, from, to) {
  let hasMatch = false;
  let sumQty = 0, sumRevenue = 0, sumProfit = 0;
  for (const e of entries || []) {
    if (!isInScope(e.maDiem)) continue;
    if (e.date < from || e.date > to) continue;
    hasMatch = true;
    sumQty += e.qty; sumRevenue += e.revenue; sumProfit += e.profit;
  }
  if (!hasMatch) return { qty: null, revenue: null, profit: null };
  return {
    qty: (sumQty / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT,
    revenue: (sumRevenue / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT,
    profit: (sumProfit / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT
  };
}

// ============================================================================
// Mã NCC/Tên NCC (tra cứu qua domain `nhaphang_nganhhang`, lấy dòng GẦN NHẤT
// theo từng mã hàng — domain này vốn có sẵn SUPP_ID/SUPP_NAME_U qua JOIN
// dbo.SUPPLIER, xem VIEW nguồn "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành
// hàng (DSMART16 trung tâm).sql" — tránh phải viết VIEW mới chỉ để lấy tên
// NCC). CHƯA tra được "ĐVT" (không có domain nào phơi sẵn cột này) — để
// trống ở bản đầu, xem ghi chú trong bc-forecast-post.md.
// ============================================================================
// SUPPLIER_LOOKBACK_DAYS — giới hạn quét (SỬA theo review độc lập: bản
// đầu KHÔNG lọc ngày, quét TOÀN BỘ lịch sử nhập hàng của mỗi mã hàng —
// nặng/chậm dần khi domain `nhaphang_sku_nganhhang` tích luỹ nhiều năm dữ
// liệu). Mã hàng KHÔNG nhập hàng trong 2 năm gần nhất coi như "chưa rõ
// NCC" (hợp lý — NCC hiện tại của mã hàng đó, nếu có, gần như chắc chắn đã
// nhập lại trong 2 năm).
const SUPPLIER_LOOKBACK_DAYS = 730;

async function fetchSupplierInfoByMaHang(dwhPool, maHangList) {
  const byMaHang = new Map();
  if (!maHangList.length) return byMaHang;
  const sinceDate = addDaysISO(new Date().toISOString().slice(0, 10), -SUPPLIER_LOOKBACK_DAYS);
  for (const batch of chunk(maHangList, SKU_BATCH_SIZE)) {
    const batchSet = new Set(batch); // tránh batch.includes() O(n) mỗi dòng — mirror fetchRawDailyRows()
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), PURCHASE_DOMAIN);
    request.input('since', sql.Date, sinceDate);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaHang, MaHangHienThi, EventDate, Dimensions
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND EventDate >= @since
        AND (MaHang IN (${placeholders.join(',')}) OR MaHangHienThi IN (${placeholders.join(',')}))
      ORDER BY EventDate DESC
    `);
    for (const row of result.recordset) {
      const key = batchSet.has(row.MaHangHienThi) ? row.MaHangHienThi : row.MaHang;
      if (byMaHang.has(key)) continue; // dòng ĐẦU TIÊN gặp = EventDate mới nhất (đã ORDER BY DESC)
      const dims = JSON.parse(row.Dimensions || '{}');
      if (dims.MaNCC || dims.TenNCC) byMaHang.set(key, { maNcc: dims.MaNCC || null, tenNcc: dims.TenNCC || null });
    }
  }
  return byMaHang;
}

module.exports = {
  AVERAGE_LOOKBACK_DAYS, TOP_DAYS_COUNT, ALL_STORES_SENTINEL,
  addDaysISO, toISODate,
  loadCampaign, listCampaigns,
  loadTargets, matchesScope, matchesMaDiemFilter, loadPricing,
  fetchRawDailyRows, buildDailySeriesByMaHang,
  topDaysAverage, average15DaysAnnualized, fetchSupplierInfoByMaHang,
  loadDiemStkMapping, buildStkIdLookup
};
