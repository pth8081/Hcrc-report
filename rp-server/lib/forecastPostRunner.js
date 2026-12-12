// lib/forecastPostRunner.js — SourceType='forecastPost' (bản 12.65, theo
// yêu cầu người dùng 12/12/2026 — "báo cáo Forecast Post") — 2 sheet chọn
// qua bộ lọc nội bộ `sheet`, mirror ĐÚNG cơ chế lib/pushSaleRunner.js (dual
// filter "Theo chiến dịch"/"Theo dải ngày"). Xem "bc-forecast-post.md" +
// lib/forecastPostCore.js cho đầy đủ công thức/nguồn dữ liệu.
const { getPool } = require('../db');
const {
  SCAN_LOOKBACK_DAYS, BEST_WINDOW_DAYS, ALL_STORES_SENTINEL,
  addDaysISO, periodDayCount, toISODate,
  loadCampaign, listCampaigns, loadTargets, loadPricing,
  fetchRawDailyRows, fetchPromoDatesByMaHang, buildDailySeriesByMaHang,
  sumScopedPeriod, bestWindowAverage, averageOverFixedWindow, fetchSupplierInfoByMaHang,
  loadDiemStkMapping, buildStkIdLookup
} = require('./forecastPostCore');
const { formatDateVN } = require('./reportTitleDate');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');

// pctOrNull — trả `null` (KHÔNG phải 0%) khi tử số HOẶC mẫu số là null/
// undefined (SỬA LỖI THẬT phát hiện qua review độc lập — bản trước chỉ
// gate mẫu số, `null / số thật` tự ép về 0 trong JS, khiến "% LN dự kiến"
// hiện "0%" — đọc như "cố ý đặt lợi nhuận bằng 0" — khi THỰC RA chỉ là
// CHƯA ai nhập "Lợi nhuận dự kiến", đúng ý nghĩa "—" phải hiện).
function pctOrNull(numerator, denominator) {
  if (numerator === null || numerator === undefined || !denominator) return null;
  return (numerator / denominator) * 100;
}

// describeScope — "Mã điểm áp dụng"/"Mã điểm loại trừ" (xem
// lib/forecastPostCore.js:matchesScope()) -> 1 chuỗi dễ đọc cho cột "Phạm
// vi siêu thị" (sheet "Ma hang").
function describeScope(target) {
  if (target.maDiemApDung === ALL_STORES_SENTINEL) {
    return target.maDiemLoaiTru.size ? `Loại trừ: ${[...target.maDiemLoaiTru].join(', ')}` : 'ALL';
  }
  return `Áp dụng: ${[...target.maDiemApDung].join(', ')}`;
}

// resolveCampaignAndRange — mirror ĐÚNG lib/pushSaleRunner.js (xem chú
// thích đầy đủ tại đó) — KHÁC Push Sale ở chỗ StartDate/EndDate của
// dwh.ForecastPostCampaigns LUÔN BẮT BUỘC (xem dwh/schema.sql), nên nhánh
// 'campaign' KHÔNG cần kiểm tra null.
async function resolveCampaignAndRange(filterValues) {
  const campaignId = Number(filterValues && filterValues.campaignId);
  if (!campaignId) throw new Error('Thiếu "Chiến dịch Forecast Post"');

  if (filterValues.periodMode === 'campaign') {
    const dwhPool = await getPool('DWH');
    const campaign = await loadCampaign(dwhPool, campaignId);
    if (!campaign) throw new Error(`Không tìm thấy chiến dịch Forecast Post Id=${campaignId}`);
    return {
      campaignId, from: campaign.startDate, to: campaign.endDate,
      periodModeLabel: 'theo khoảng ngày chiến dịch', preloadedCampaign: campaign
    };
  }

  const eventDate = filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) throw new Error('Thiếu "Khoảng ngày áp dụng (kỳ)"');
  return { campaignId, from: eventDate.from, to: eventDate.to, periodModeLabel: null, preloadedCampaign: null };
}

function buildPeriodLabel(from, to, periodModeLabel) {
  const base = `Dữ liệu kỳ từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`;
  return periodModeLabel ? `${base} (${periodModeLabel})` : base;
}

// loadForecastPostData — tải + ghép dữ liệu cần cho 1 LƯỢT CHẠY báo cáo
// (`runForecastPostMaHang()`/`runForecastPostPricing()` mỗi hàm gọi ĐÚNG 1
// lần, KHÔNG dùng chung request/cache giữa 2 sheet — đổi qua lại 2 sheet
// trên web là 2 lượt gọi `/run` riêng, mỗi lượt tự tải lại từ đầu, giống
// ĐÚNG mọi SourceType multi-sheet khác trong hệ thống, vd lib/pushSaleRunner.js).
// Hàm gộp chung chỉ để 2 hàm run* KHÔNG viết trùng logic tải/ghép dữ liệu.
async function loadForecastPostData(campaignId, from, to, preloadedCampaign) {
  const pool = await getPool('DWH');
  const campaign = preloadedCampaign || await loadCampaign(pool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Forecast Post Id=${campaignId}`);

  const [targets, pricing] = await Promise.all([loadTargets(pool, campaignId), loadPricing(pool, campaignId)]);

  const dayCount = periodDayCount(from, to);
  const kyLienKe = { from: addDaysISO(from, -dayCount), to: addDaysISO(from, -1) };
  const kyTruocNua = { from: addDaysISO(kyLienKe.from, -dayCount), to: addDaysISO(kyLienKe.from, -1) };
  const scanTo = addDaysISO(from, -1);
  const scanFrom = addDaysISO(from, -SCAN_LOOKBACK_DAYS);
  const fixedWindow = { from: addDaysISO(from, -BEST_WINDOW_DAYS), to: addDaysISO(from, -1) };
  const overallFrom = scanFrom < kyTruocNua.from ? scanFrom : kyTruocNua.from;
  const overallTo = scanTo;

  const allMaHang = [...new Set([...targets.map(t => t.maHang), ...pricing.map(p => p.maHang)])];

  // diemMapping/stkIdLookup phải có TRƯỚC khi gọi fetchPromoDatesByMaHang —
  // hàm đó cần dịch STK_ID thô (cột MaDiem của domain khuyenmai_sku_diem)
  // sang Mã Điểm chuẩn mới khớp đúng không gian mã với entries/Target scope
  // (xem chú thích đầy đủ ở fetchPromoDatesByMaHang(), lỗi thật phát hiện
  // qua review độc lập vòng 4) — nên KHÔNG thể gộp vào 1 Promise.all duy
  // nhất với fetchRawDailyRows/fetchSupplierInfoByMaHang như trước.
  const [rawRows, diemMapping, supplierByMaHang] = await Promise.all([
    fetchRawDailyRows(pool, allMaHang, overallFrom, overallTo),
    loadDiemStkMapping(),
    fetchSupplierInfoByMaHang(pool, [...new Set(pricing.map(p => p.maHang))])
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const promoDatesByMaHang = await fetchPromoDatesByMaHang(pool, allMaHang, overallFrom, overallTo, stkIdLookup);
  const { byMaHang: dailyByMaHang, namesByMaHang } = buildDailySeriesByMaHang(rawRows, stkIdLookup);

  function tenSieuThi(maDiem) {
    if (maDiem === ALL_STORES_SENTINEL) return 'Tất cả siêu thị';
    const info = diemMapping.get(maDiem);
    return info ? (info.tenSieuThi || `${maDiem} (chưa khai tên)`) : `${maDiem} (chưa khai tên)`;
  }

  return {
    campaign, targets, pricing, dayCount, kyLienKe, kyTruocNua, scanFrom, scanTo, fixedWindow,
    dailyByMaHang, namesByMaHang, promoDatesByMaHang, supplierByMaHang, tenSieuThi
  };
}

// ============================================================================
// Sheet "Ma hang"
// ============================================================================
function maHangColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    { key: 'phamViSieuThi', label: 'Phạm vi siêu thị' },
    { key: 'soLuongKeHoach', label: 'SL dự kiến bán' },
    { key: 'doanhThuKeHoach', label: 'Doanh số dự kiến' },
    { key: 'loiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
    { key: 'phanTramLoiNhuanKeHoach', label: '% LN dự kiến', format: 'percent' },
    { key: 'soLuongKyLienKe', label: 'SL bán' },
    { key: 'doanhThuKyLienKe', label: 'Doanh số' },
    { key: 'loiNhuanKyLienKe', label: 'Lợi nhuận' },
    { key: 'soLuongKyTruocNua', label: 'SL bán' },
    { key: 'doanhThuKyTruocNua', label: 'Doanh số' },
    { key: 'loiNhuanKyTruocNua', label: 'Lợi nhuận' },
    { key: 'doanhThuCaoNhat', label: 'Doanh số TB 15 ngày cao nhất' }
  ];
}

function maHangColumnGroups(kyLienKeLabel, kyTruocNuaLabel) {
  return [
    { label: 'Chỉ tiêu (nhập tay — etl-admin)', color: 'yellow', keys: ['soLuongKeHoach', 'doanhThuKeHoach', 'loiNhuanKeHoach'] },
    { label: kyLienKeLabel, color: 'blue', keys: ['soLuongKyLienKe', 'doanhThuKyLienKe', 'loiNhuanKyLienKe'] },
    { label: kyTruocNuaLabel, color: 'gray', keys: ['soLuongKyTruocNua', 'doanhThuKyTruocNua', 'loiNhuanKyTruocNua'] }
  ];
}

async function runForecastPostMaHang(definition, filterValues, pagination) {
  const { campaignId, from, to, periodModeLabel, preloadedCampaign } = await resolveCampaignAndRange(filterValues);
  const data = await loadForecastPostData(campaignId, from, to, preloadedCampaign);
  const { campaign, targets, kyLienKe, kyTruocNua, scanFrom, scanTo, dailyByMaHang, namesByMaHang, promoDatesByMaHang } = data;

  const columns = maHangColumns();
  const rows = targets.map((target) => {
    const entries = dailyByMaHang.get(target.maHang) || [];
    const promoDates = promoDatesByMaHang.get(target.maHang) || new Map();
    const names = namesByMaHang.get(target.maHang) || {};
    const lienKe = sumScopedPeriod(entries, target, kyLienKe.from, kyLienKe.to, promoDates);
    const truocNua = sumScopedPeriod(entries, target, kyTruocNua.from, kyTruocNua.to, promoDates);
    const doanhThuCaoNhat = bestWindowAverage(entries, target, scanFrom, scanTo, promoDates);
    return {
      maHang: target.maHang,
      tenHang: names.tenHang || target.skuName || null,
      phamViSieuThi: describeScope(target),
      soLuongKeHoach: target.soLuongKeHoach,
      doanhThuKeHoach: target.doanhThuKeHoach,
      loiNhuanKeHoach: target.loiNhuanKeHoach,
      phanTramLoiNhuanKeHoach: pctOrNull(target.loiNhuanKeHoach, target.doanhThuKeHoach),
      soLuongKyLienKe: lienKe.qty, doanhThuKyLienKe: lienKe.revenue, loiNhuanKyLienKe: lienKe.profit,
      soLuongKyTruocNua: truocNua.qty, doanhThuKyTruocNua: truocNua.revenue, loiNhuanKyTruocNua: truocNua.profit,
      doanhThuCaoNhat
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });

  const kyLienKeLabel = `Kỳ trước liền kề (${formatDateVN(kyLienKe.from, '/')} - ${formatDateVN(kyLienKe.to, '/')}, tự động, đã trừ ngày KM khác)`;
  const kyTruocNuaLabel = `Kỳ trước nữa (${formatDateVN(kyTruocNua.from, '/')} - ${formatDateVN(kyTruocNua.to, '/')}, tự động, đã trừ ngày KM khác)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: maHangColumnGroups(kyLienKeLabel, kyTruocNuaLabel),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name}`,
    periodLabel: buildPeriodLabel(from, to, periodModeLabel)
  };
}

// ============================================================================
// Sheet "Chi tiết theo siêu thị"
// ============================================================================
function pricingColumns() {
  return [
    { key: 'maDiem', label: 'Mã ST' },
    { key: 'tenSieuThi', label: 'Tên ST' },
    { key: 'maNcc', label: 'Mã NCC' },
    { key: 'tenNcc', label: 'Tên NCC' },
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    { key: 'giaBan', label: 'Giá bán' },
    { key: 'giaKM', label: 'Giá KM' },
    { key: 'schemeKM', label: 'Scheme KM' },
    { key: 'phanTramKM', label: '%KM', format: 'percent' },
    { key: 'maHangTangKem', label: 'Mã hàng tặng kèm' },
    { key: 'soLuongTB15Ngay', label: 'SL bán' },
    { key: 'doanhThuTB15Ngay', label: 'Doanh số' }
  ];
}

function pricingColumnGroups(windowLabel) {
  return [
    { label: 'Chỉ tiêu (nhập tay — trước khi IT cài KM thật lên DSMART16)', color: 'yellow', keys: ['giaBan', 'giaKM', 'schemeKM', 'maHangTangKem'] },
    { label: windowLabel, color: 'blue', keys: ['soLuongTB15Ngay', 'doanhThuTB15Ngay'] }
  ];
}

async function runForecastPostPricing(definition, filterValues, pagination) {
  const { campaignId, from, to, periodModeLabel, preloadedCampaign } = await resolveCampaignAndRange(filterValues);
  const data = await loadForecastPostData(campaignId, from, to, preloadedCampaign);
  const { campaign, pricing, fixedWindow, dailyByMaHang, namesByMaHang, promoDatesByMaHang, supplierByMaHang, tenSieuThi } = data;

  const columns = pricingColumns();
  const rows = pricing.map((p) => {
    const entries = dailyByMaHang.get(p.maHang) || [];
    const promoDates = promoDatesByMaHang.get(p.maHang) || new Map();
    const names = namesByMaHang.get(p.maHang) || {};
    const supplier = supplierByMaHang.get(p.maHang) || {};
    const avg = averageOverFixedWindow(entries, p.maDiem, fixedWindow.from, fixedWindow.to, promoDates);
    return {
      maDiem: p.maDiem,
      tenSieuThi: tenSieuThi(p.maDiem),
      maNcc: supplier.maNcc || null,
      tenNcc: supplier.tenNcc || null,
      maHang: p.maHang,
      // Mã hàng chỉ có trong Pricing (không nằm trong Targets, chưa có
      // doanh thu bán trong kỳ quét) sẽ không có tên từ namesByMaHang —
      // fallback về mã hàng để không hiện ô trống gây hiểu nhầm là lỗi.
      tenHang: names.tenHang || p.maHang,
      giaBan: p.giaBan,
      giaKM: p.giaKM,
      schemeKM: p.schemeKM,
      phanTramKM: pctOrNull((p.giaKM === null || p.giaKM === undefined) ? null : p.giaKM - p.giaBan, p.giaBan),
      maHangTangKem: p.maHangTangKem,
      soLuongTB15Ngay: avg.qty,
      doanhThuTB15Ngay: avg.revenue
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi') || a.maDiem.localeCompare(b.maDiem, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });

  const windowLabel = `Thực tế TB ${BEST_WINDOW_DAYS} ngày (${formatDateVN(fixedWindow.from, '/')} - ${formatDateVN(fixedWindow.to, '/')}, tự động, đã trừ ngày KM khác)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: pricingColumnGroups(windowLabel),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name} — Chi tiết theo siêu thị`,
    periodLabel: buildPeriodLabel(from, to, periodModeLabel)
  };
}

const FORECAST_POST_SHEET_OPTIONS = [
  { value: 'maHang', label: 'Ma hang', runFn: runForecastPostMaHang },
  { value: 'pricing', label: 'Chi tiết theo siêu thị', runFn: runForecastPostPricing }
];
const FORECAST_POST_SHEET_RUNNERS = Object.fromEntries(FORECAST_POST_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const FORECAST_POST_DEFAULT_SHEET = FORECAST_POST_SHEET_OPTIONS[0].value;

async function runForecastPostReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || FORECAST_POST_DEFAULT_SHEET;
  const runFn = FORECAST_POST_SHEET_RUNNERS[sheet] || FORECAST_POST_SHEET_RUNNERS[FORECAST_POST_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

async function listForecastPostCampaignsForFilter() {
  const pool = await getPool('DWH');
  const list = await listCampaigns(pool);
  return list.map(c => ({
    value: String(c.id),
    label: `${c.name} (${toISODate(c.startDate)} - ${toISODate(c.endDate)})${c.isActive ? '' : ' — Đã đóng'}`
  }));
}

module.exports = {
  runForecastPostReport, FORECAST_POST_SHEET_RUNNERS, FORECAST_POST_SHEET_OPTIONS, FORECAST_POST_DEFAULT_SHEET,
  runForecastPostMaHang, runForecastPostPricing, listForecastPostCampaignsForFilter
};
