// lib/forecastPostCore.js — Lõi dùng CHUNG cho báo cáo "Forecast Post" (xem
// "bc-forecast-post.md" cho đầy đủ nghiệp vụ). Ghép "Chỉ tiêu" của 1 chiến
// dịch (dwh.ForecastPostCampaigns/Targets/Pricing — admin tự upload, xem
// etl/lib/forecastPostImport.js) VỚI số liệu THỰC TẾ LỊCH SỬ đọc từ 2 domain
// ĐÃ CÓ SẴN:
//   - `doanhthu_sku_nganhhang` (SALES_DOMAIN) — grain (STK_ID, SKU_ID, ngày)
//     — mirror ĐÚNG kỹ thuật khớp CẢ 2 cột MaHang/MaHangHienThi của
//     lib/pushSaleCore.js:fetchActuals(), nhưng KHÔNG gộp theo (from,to) ở
//     tầng SQL — giữ RAW từng ngày để tính "Doanh số TB 15 ngày cao nhất".
//   - `khuyenmai_sku_diem` (PROMO_DOMAIN) — khoảng ngày hiệu lực khuyến mãi
//     THẬT (NgayBatDau/NgayKetThuc), dùng để LOẠI TRỪ các ngày mã hàng đó
//     ĐANG có khuyến mãi KHÁC ra khỏi số liệu nền ("đã trừ Post" — theo
//     đúng xác nhận người dùng 12/12/2026: "Loại bỏ NHỮNG NGÀY mã hàng đó
//     ĐÃ đang khuyến mãi... lấy đúng mức bán THƯỜNG làm nền").
//   - `nhaphang_sku_nganhhang` (PURCHASE_DOMAIN) — CHỈ dùng để tra Mã NCC/
//     Tên NCC theo mã hàng (domain nhập hàng CÓ SẴN SUPP_ID/SUPP_NAME_U qua
//     JOIN dbo.SUPPLIER — xem "Thiết lập VIEW Nhập hàng theo Mã hàng-Ngành
//     hàng (DSMART16 trung tâm).sql" — tránh phải viết VIEW mới).
//
// LƯU Ý QUAN TRỌNG VỀ GIẢ ĐỊNH "Doanh số TB 15 ngày cao nhất" (CHƯA xác
// nhận công thức chính xác với người dùng — file mẫu gốc "HOT_KY_2.xlsx"
// cột này là GIÁ TRỊ TĨNH, không phải công thức Excel, không suy ngược
// được) — người dùng xác nhận "Lấy 15 ngày cao nhất trong kỳ" (12/12/2026),
// hiểu là: quét NHIỀU cửa sổ 15-NGÀY-LIÊN-TIẾP trong SCAN_LOOKBACK_DAYS
// ngày gần nhất TRƯỚC ngày bắt đầu chiến dịch, mỗi cửa sổ tính TB doanh số/
// NGÀY KHÔNG PHẢI ngày khuyến mãi (loại bỏ ngày KM khỏi cả tử số lẫn mẫu
// số), lấy cửa sổ có TB CAO NHẤT. Đây là DIỄN GIẢI HỢP LÝ NHẤT từ câu trả
// lời ngắn gọn của người dùng — NẾU SAU KHI DÙNG THỬ thấy không khớp kỳ
// vọng, sửa lại CHỈ 2 hàm bestWindowAverage()/SCAN_LOOKBACK_DAYS bên dưới,
// không ảnh hưởng phần còn lại của báo cáo.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const PROMO_DOMAIN = 'khuyenmai_sku_diem';
const PURCHASE_DOMAIN = 'nhaphang_sku_nganhhang';
const ALL_STORES_SENTINEL = 'ALL';
const SKU_BATCH_SIZE = 400;
// SCAN_LOOKBACK_DAYS/BEST_WINDOW_DAYS — xem chú thích đầy đủ ở đầu file.
const SCAN_LOOKBACK_DAYS = 90;
const BEST_WINDOW_DAYS = 15;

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

function periodDayCount(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  return Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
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

// fetchPromoDatesByMaHang — mirror ĐÚNG lib/pushSaleCore.js:fetchPromoDayCounts()
// (xem chú thích đầy đủ tại đó) — NHƯNG trả về Set<ngày ISO> THEO TỪNG
// SIÊU THỊ (Map<maHang, Map<maDiem, Set<ngày>>>), KHÔNG national — SỬA LỖI
// THẬT phát hiện qua review độc lập: domain `khuyenmai_sku_diem` VỐN ĐÃ
// dãn sẵn theo từng siêu thị (cột computed `MaDiem` = STK_ID, cùng mẫu
// `StkId` — xem dwh/schema.sql), bản đầu gộp phẳng thành 1 Set<ngày>/mã
// hàng (coi 1 mã hàng đang KM ở BẤT KỲ đâu là "đang Post" cho MỌI siêu
// thị) — SAI với sheet "Chi tiết theo siêu thị" (TB 15 ngày của ĐÚNG 1
// siêu thị cụ thể bị loại NHẦM ngày siêu thị KHÁC đang KM) và với Target
// có phạm vi chỉ 1 vài siêu thị. Dùng CHUNG với isPromoForEntry()/
// dayIsFullyPromo() bên dưới — mỗi dòng dữ liệu bán hàng (`entries`) đã
// có sẵn `maDiem` riêng (xem buildDailySeriesByMaHang()), kiểm tra ĐÚNG
// siêu thị của dòng đó thay vì 1 cờ chung cho cả mã hàng.
//
// LỖI THẬT KHÁC phát hiện qua review độc lập (vòng 4): cột `MaDiem` của
// domain `khuyenmai_sku_diem` LƯU NGUYÊN `STK_ID` (xem VIEW
// "Thiết lập VIEW Khuyến mại SKU theo điểm (DSMART16).sql": `z.STK_ID AS
// MaDiem`) — trong khi `entries`/Target scope ở đây dùng Mã Điểm CHUẨN
// (đã dịch qua `stkIdLookup`/`etl.DiemStkMapping`, xem
// buildDailySeriesByMaHang()/resolveScopeList()). 2 "mã điểm" này là 2
// không gian mã KHÁC NHAU (chính vì khác nhau mới cần bảng ánh xạ) — PHẢI
// dịch STK_ID sang Mã Điểm chuẩn qua `stkIdLookup` NGAY khi đọc, nếu không
// isPromoForEntry() sẽ KHÔNG BAO GIỜ khớp được (so sánh nhầm 2 không gian
// mã), coi như không có ngày nào bị loại trừ.
async function fetchPromoDatesByMaHang(dwhPool, maHangList, from, to, stkIdLookup) {
  const byMaHang = new Map();
  if (!maHangList.length) return byMaHang;

  const intervalsByMaHang = new Map(); // Map<maHang, Map<maDiem chuẩn, [[start,end],...]>>
  for (const batch of chunk(maHangList, SKU_BATCH_SIZE)) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), PROMO_DOMAIN);
    request.input('from', sql.Date, from);
    request.input('to', sql.Date, to);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaHangHienThi, MaDiem, NgayBatDau, NgayKetThuc
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND MaHangHienThi IN (${placeholders.join(',')})
        AND TrangThai = '1' AND NgayBatDau <= @to AND NgayKetThuc >= @from
    `);
    for (const row of result.recordset) {
      if (!row.MaDiem) continue; // phòng hờ dòng cũ/thiếu MaDiem — bỏ qua, an toàn hơn đoán
      // row.MaDiem ở đây là STK_ID thô — dịch sang Mã Điểm chuẩn để khớp
      // ĐÚNG không gian mã với entries/Target scope (xem chú thích trên).
      const stkInfo = stkIdLookup.get(row.MaDiem);
      if (!stkInfo) continue; // STK_ID chưa khai trong Ánh xạ Điểm - STK_ID — bỏ qua, an toàn hơn đoán
      const maDiemChuan = stkInfo.maDiem;
      if (!intervalsByMaHang.has(row.MaHangHienThi)) intervalsByMaHang.set(row.MaHangHienThi, new Map());
      const byMaDiem = intervalsByMaHang.get(row.MaHangHienThi);
      if (!byMaDiem.has(maDiemChuan)) byMaDiem.set(maDiemChuan, []);
      byMaDiem.get(maDiemChuan).push([toISODate(row.NgayBatDau), toISODate(row.NgayKetThuc)]);
    }
  }
  for (const [maHang, byMaDiemIntervals] of intervalsByMaHang) {
    const byMaDiemDates = new Map();
    for (const [maDiem, intervals] of byMaDiemIntervals) {
      const dates = new Set();
      for (const [s, e] of intervals) {
        const start = s < from ? from : s;
        const end = e > to ? to : e;
        if (start > end) continue;
        let cur = start;
        while (cur <= end) { dates.add(cur); cur = addDaysISO(cur, 1); }
      }
      byMaDiemDates.set(maDiem, dates);
    }
    byMaHang.set(maHang, byMaDiemDates);
  }
  return byMaHang;
}

// isPromoForEntry — `promoByMaDiem` = 1 giá trị của Map trả về ở
// fetchPromoDatesByMaHang() (Map<maDiem, Set<ngày>>) — true nếu ĐÚNG siêu
// thị `maDiem` đang có khuyến mãi khác vào ĐÚNG ngày `date`.
function isPromoForEntry(promoByMaDiem, maDiem, date) {
  const set = promoByMaDiem && maDiem ? promoByMaDiem.get(maDiem) : null;
  return !!(set && set.has(date));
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

// sumScopedPeriod — cộng dồn qty/revenue/profit trong [from,to], CHỈ các
// dòng khớp matchesScope(target, maDiem) VÀ ĐÚNG siêu thị đó KHÔNG đang có
// KM khác vào ĐÚNG ngày đó (isPromoForEntry — loại "đã trừ Post" TỪNG siêu
// thị, KHÔNG national — xem chú thích đầy đủ ở fetchPromoDatesByMaHang()).
// Trả {qty,revenue,profit} (LUÔN trả số, KHÔNG null — kỳ lịch sử không có
// khái niệm "chưa có dữ liệu nguồn" như Chỉ tiêu nhập tay, 0 là giá trị
// THẬT hợp lệ).
function sumScopedPeriod(entries, target, from, to, promoByMaDiem) {
  const acc = { qty: 0, revenue: 0, profit: 0 };
  if (!entries) return acc;
  for (const e of entries) {
    if (e.date < from || e.date > to) continue;
    if (!matchesScope(target, e.maDiem)) continue;
    if (isPromoForEntry(promoByMaDiem, e.maDiem, e.date)) continue;
    acc.qty += e.qty; acc.revenue += e.revenue; acc.profit += e.profit;
  }
  return acc;
}

// bestWindowAverage — quét cửa sổ BEST_WINDOW_DAYS ngày LIÊN TIẾP (lịch,
// không phải "15 ngày có dữ liệu") trong [scanFrom,scanTo], mỗi cửa sổ tính
// TB doanh số/NGÀY — tử số CHỈ cộng doanh số của các siêu thị trong phạm vi
// KHÔNG đang KM ngày đó (per-store, xem isPromoForEntry()); mẫu số (số
// ngày tính) LOẠI ngày đó CHỈ KHI TẤT CẢ siêu thị trong phạm vi (xác định
// qua `matchingStores` — các Mã Điểm từng xuất hiện trong `entries` VÀ
// khớp scope) đều đang KM ngày đó (dayIsFullyPromo) — còn ngày nào có ÍT
// NHẤT 1 siêu thị bán bình thường vẫn TÍNH vào mẫu số (chỉ cộng đúng phần
// doanh số của (các) siêu thị KHÔNG KM ngày đó). Trả giá trị TB CAO NHẤT
// tìm được, hoặc `null` nếu KHÔNG cửa sổ nào có dù chỉ 1 ngày đạt. Xem chú
// thích đầy đủ ở đầu file.
function bestWindowAverage(entries, target, scanFrom, scanTo, promoByMaDiem) {
  if (!entries || !entries.length) return null;
  const matchingStores = new Set();
  for (const e of entries) { if (matchesScope(target, e.maDiem)) matchingStores.add(e.maDiem); }
  if (!matchingStores.size) return null;

  const revenueByDate = new Map();
  for (const e of entries) {
    if (e.date < scanFrom || e.date > scanTo) continue;
    if (!matchesScope(target, e.maDiem)) continue;
    if (isPromoForEntry(promoByMaDiem, e.maDiem, e.date)) continue;
    revenueByDate.set(e.date, (revenueByDate.get(e.date) || 0) + e.revenue);
  }
  function dayIsFullyPromo(date) {
    for (const maDiem of matchingStores) {
      if (!isPromoForEntry(promoByMaDiem, maDiem, date)) return false;
    }
    return true;
  }

  let best = null;
  let windowStart = scanFrom;
  while (windowStart <= scanTo) {
    const windowEnd = addDaysISO(windowStart, BEST_WINDOW_DAYS - 1);
    if (windowEnd > scanTo) break;
    let sum = 0, nonPromoDays = 0;
    let cur = windowStart;
    while (cur <= windowEnd) {
      if (!dayIsFullyPromo(cur)) {
        sum += revenueByDate.get(cur) || 0;
        nonPromoDays++;
      }
      cur = addDaysISO(cur, 1);
    }
    if (nonPromoDays > 0) {
      const avg = sum / nonPromoDays;
      if (best === null || avg > best) best = avg;
    }
    windowStart = addDaysISO(windowStart, 1);
  }
  return best;
}

// averageOverFixedWindow — dùng cho sheet "Chi tiết theo siêu thị" (TB 15
// ngày THẬT, KHÔNG quét nhiều cửa sổ như bestWindowAverage() — khác hẳn
// mục đích, mirror đúng tên cột file mẫu gốc "Số lượng/Doanh số trung bình
// 15 ngày (đã trừ đi Post)"). `maDiemFilter` = 1 Mã Điểm cụ thể (trường
// hợp phổ biến — loại ngày ĐÚNG theo promo của CHÍNH siêu thị đó), hoặc
// ALL_STORES_SENTINEL (cộng dồn CẢ CHUỖI khi dòng Giá/Scheme KM khai "Mã
// ST" = "All" — loại 1 ngày CHỈ KHI MỌI siêu thị từng bán mã này đều đang
// KM ngày đó, mirror đúng dayIsFullyPromo() ở bestWindowAverage()). Trả
// {qty:null,revenue:null} nếu MỌI ngày trong [from,to] đều bị loại.
function averageOverFixedWindow(entries, maDiemFilter, from, to, promoByMaDiem) {
  const matchingStores = new Set();
  for (const e of entries || []) {
    if (maDiemFilter === ALL_STORES_SENTINEL || e.maDiem === maDiemFilter) matchingStores.add(e.maDiem);
  }
  const byDate = new Map();
  for (const e of entries || []) {
    if (e.date < from || e.date > to) continue;
    if (maDiemFilter !== ALL_STORES_SENTINEL && e.maDiem !== maDiemFilter) continue;
    if (isPromoForEntry(promoByMaDiem, e.maDiem, e.date)) continue;
    if (!byDate.has(e.date)) byDate.set(e.date, { qty: 0, revenue: 0 });
    const d = byDate.get(e.date);
    d.qty += e.qty; d.revenue += e.revenue;
  }
  function dayIsFullyPromo(date) {
    if (!matchingStores.size) return false; // không có siêu thị nào khớp -> không loại ngày nào (an toàn, tránh chia hết về null oan)
    for (const maDiem of matchingStores) {
      if (!isPromoForEntry(promoByMaDiem, maDiem, date)) return false;
    }
    return true;
  }
  let sumQty = 0, sumRevenue = 0, nonPromoDays = 0;
  let cur = from;
  while (cur <= to) {
    if (!dayIsFullyPromo(cur)) {
      nonPromoDays++;
      const d = byDate.get(cur);
      if (d) { sumQty += d.qty; sumRevenue += d.revenue; }
    }
    cur = addDaysISO(cur, 1);
  }
  if (!nonPromoDays) return { qty: null, revenue: null };
  return { qty: sumQty / nonPromoDays, revenue: sumRevenue / nonPromoDays };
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
  SCAN_LOOKBACK_DAYS, BEST_WINDOW_DAYS, ALL_STORES_SENTINEL,
  addDaysISO, periodDayCount, toISODate,
  loadCampaign, listCampaigns,
  loadTargets, matchesScope, loadPricing,
  fetchRawDailyRows, fetchPromoDatesByMaHang, buildDailySeriesByMaHang,
  sumScopedPeriod, bestWindowAverage, averageOverFixedWindow, fetchSupplierInfoByMaHang,
  loadDiemStkMapping, buildStkIdLookup
};
