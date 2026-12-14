// lib/forecastPostRunner.js — SourceType='forecastPost' (bản 12.65, theo
// yêu cầu người dùng 12/12/2026 — "báo cáo Forecast Post") — 2 sheet chọn
// qua bộ lọc nội bộ `sheet`. BẢN 12.72 (theo yêu cầu người dùng
// 14/12/2026) ĐÃ BỎ dual filter "Theo chiến dịch"/"Theo dải ngày" (mirror
// Push Sale cũ) — giờ CHỈ còn 1 "Ngày lấy báo cáo" DUY NHẤT (mặc định hôm
// nay), xem resolveCampaignAndBaseDate() bên dưới. Xem "bc-forecast-post.md"
// + lib/forecastPostCore.js cho đầy đủ công thức/nguồn dữ liệu.
const { getPool } = require('../db');
const {
  AVERAGE_LOOKBACK_DAYS, TOP_DAYS_COUNT, ALL_STORES_SENTINEL,
  addDaysISO, toISODate,
  loadCampaign, listCampaigns, loadTargets, loadPricing,
  fetchRawDailyRows, buildDailySeriesByMaHang,
  matchesScope, matchesMaDiemFilter, topDaysAverage, average15DaysAnnualized, fetchSupplierInfoByMaHang,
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

// vietnamTodayISO — mirror ĐÚNG tiện ích đã dùng ở phuHangCoreRunner.js/
// doanhThuTongHopHcrcRunner.js (mỗi runner tự có 1 bản, KHÔNG dùng chung 1
// lib — xem quy ước đã có trong dự án).
function vietnamTodayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}

// resolveCampaignAndBaseDate (bản 12.72, THAY HẲN resolveCampaignAndRange()
// — theo yêu cầu người dùng 14/12/2026: "mặc định báo cáo forecast sẽ là
// ngày Today lùi 365 ngày, nếu lấy ngày quá khứ thì cũng tính lùi nên
// không cần dải ngày, chỉ cần chọn ngày thôi nhé, không cần tháng áp dụng
// nhé vì báo cáo này đặc thù") — BỎ HẲN bộ lọc "Chọn khoảng ngày theo"
// (Theo chiến dịch/Theo dải ngày, mirror Push Sale cũ) — giờ CHỈ còn 1
// "Ngày lấy báo cáo" DUY NHẤT (mặc định hôm nay, mirror đúng mẫu
// "bỏ trống = hôm nay" của seedPhuHangCoreReports.js), dùng làm MỐC NEO
// ("from") cho TOÀN BỘ báo cáo — cả "Kỳ trước liền kề"/"Kỳ trước nữa" (độ
// DÀI vẫn lấy từ StartDate/EndDate của chiến dịch, xem loadForecastPostData())
// lẫn 2 cột TB 15 ngày/TB 15 ngày cao nhất (lùi AVERAGE_LOOKBACK_DAYS=365
// ngày từ CHÍNH mốc neo này).
async function resolveCampaignAndBaseDate(filterValues) {
  const campaignId = Number(filterValues && filterValues.campaignId);
  if (!campaignId) throw new Error('Thiếu "Chiến dịch Forecast Post"');
  const baseDate = (typeof filterValues.eventDate === 'string' && filterValues.eventDate) || vietnamTodayISO();

  const dwhPool = await getPool('DWH');
  const campaign = await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Forecast Post Id=${campaignId}`);
  return { campaignId, baseDate, campaign };
}

function buildPeriodLabel(baseDate) {
  return `Ngày lấy báo cáo: ${formatDateVN(baseDate, '/')} (TB 15 ngày/TB 15 ngày cao nhất đều tính lùi từ đúng ngày này)`;
}

// loadForecastPostData — tải + ghép dữ liệu cần cho 1 LƯỢT CHẠY báo cáo
// (`runForecastPostMaHang()`/`runForecastPostPricing()` mỗi hàm gọi ĐÚNG 1
// lần, KHÔNG dùng chung request/cache giữa 2 sheet — đổi qua lại 2 sheet
// trên web là 2 lượt gọi `/run` riêng, mỗi lượt tự tải lại từ đầu, giống
// ĐÚNG mọi SourceType multi-sheet khác trong hệ thống, vd lib/pushSaleRunner.js).
// Hàm gộp chung chỉ để 2 hàm run* KHÔNG viết trùng logic tải/ghép dữ liệu.
//
// Bản 12.77 — BỎ HẲN "Kỳ trước liền kề"/"Kỳ trước nữa" (cả 2 sheet giờ
// CHỈ còn cần avgFrom..avgTo, 365 ngày lùi từ `baseDate`) nên KHÔNG còn
// tham số `needsKyLienKeData`, KHÔNG còn `dayCount`/`kyLienKe`/`kyTruocNua`/
// `promoDatesByMaHang`/truy vấn fetchPromoDatesByMaHang() — giảm hẳn phạm
// vi quét/số truy vấn so với trước (cũng giúp giảm rủi ro "Failed to
// fetch"/504 ở nút "Lọc"/"Xuất Excel" đã gặp — xem VERSION.md bản 12.74).
async function loadForecastPostData(campaignId, baseDate, campaign) {
  const pool = await getPool('DWH');

  const [targets, pricing] = await Promise.all([loadTargets(pool, campaignId), loadPricing(pool, campaignId)]);

  // avgFrom/avgTo — cửa sổ AVERAGE_LOOKBACK_DAYS (365) ngày lùi từ
  // `baseDate`, dùng cho TB 15 ngày/TB 15 ngày cao nhất ở CẢ 2 sheet.
  const avgFrom = addDaysISO(baseDate, -AVERAGE_LOOKBACK_DAYS);
  const avgTo = addDaysISO(baseDate, -1);

  const allMaHang = [...new Set([...targets.map(t => t.maHang), ...pricing.map(p => p.maHang)])];

  const [rawRows, diemMapping, supplierByMaHang] = await Promise.all([
    fetchRawDailyRows(pool, allMaHang, avgFrom, avgTo),
    loadDiemStkMapping(),
    fetchSupplierInfoByMaHang(pool, [...new Set(pricing.map(p => p.maHang))])
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const { byMaHang: dailyByMaHang, namesByMaHang } = buildDailySeriesByMaHang(rawRows, stkIdLookup);

  function tenSieuThi(maDiem) {
    if (maDiem === ALL_STORES_SENTINEL) return 'Tất cả siêu thị';
    const info = diemMapping.get(maDiem);
    return info ? (info.tenSieuThi || `${maDiem} (chưa khai tên)`) : `${maDiem} (chưa khai tên)`;
  }

  return { campaign, targets, pricing, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, tenSieuThi };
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
    { key: 'soLuongTB15Ngay', label: 'SL bán' },
    { key: 'doanhThuTB15Ngay', label: 'Doanh số' },
    { key: 'loiNhuanTB15Ngay', label: 'Lợi nhuận' },
    { key: 'soLuongTB15NgayCaoNhat', label: 'SL bán' },
    { key: 'doanhThuTB15NgayCaoNhat', label: 'Doanh số' },
    { key: 'loiNhuanTB15NgayCaoNhat', label: 'Lợi nhuận' }
  ];
}

function maHangColumnGroups(tb15Label, tb15CaoNhatLabel) {
  return [
    { label: 'Chỉ tiêu (nhập tay — etl-admin)', color: 'yellow', keys: ['soLuongKeHoach', 'doanhThuKeHoach', 'loiNhuanKeHoach'] },
    { label: tb15Label, color: 'blue', keys: ['soLuongTB15Ngay', 'doanhThuTB15Ngay', 'loiNhuanTB15Ngay'] },
    { label: tb15CaoNhatLabel, color: 'gray', keys: ['soLuongTB15NgayCaoNhat', 'doanhThuTB15NgayCaoNhat', 'loiNhuanTB15NgayCaoNhat'] }
  ];
}

async function runForecastPostMaHang(definition, filterValues, pagination) {
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostData(campaignId, baseDate, loadedCampaign);
  const { campaign, targets, avgFrom, avgTo, dailyByMaHang, namesByMaHang } = data;

  const columns = maHangColumns();
  const rows = targets.map((target) => {
    const entries = dailyByMaHang.get(target.maHang) || [];
    const names = namesByMaHang.get(target.maHang) || {};
    const isInScope = (maDiem) => matchesScope(target, maDiem);
    const tb15 = average15DaysAnnualized(entries, isInScope, avgFrom, avgTo);
    const tb15CaoNhat = topDaysAverage(entries, isInScope, avgFrom, avgTo);
    return {
      maHang: target.maHang,
      tenHang: names.tenHang || target.skuName || null,
      phamViSieuThi: describeScope(target),
      soLuongKeHoach: target.soLuongKeHoach,
      doanhThuKeHoach: target.doanhThuKeHoach,
      loiNhuanKeHoach: target.loiNhuanKeHoach,
      phanTramLoiNhuanKeHoach: pctOrNull(target.loiNhuanKeHoach, target.doanhThuKeHoach),
      soLuongTB15Ngay: tb15.qty, doanhThuTB15Ngay: tb15.revenue, loiNhuanTB15Ngay: tb15.profit,
      soLuongTB15NgayCaoNhat: tb15CaoNhat.qty, doanhThuTB15NgayCaoNhat: tb15CaoNhat.revenue, loiNhuanTB15NgayCaoNhat: tb15CaoNhat.profit
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });

  const tb15Label = `TB ${TOP_DAYS_COUNT} ngày (= tổng ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')} ÷ ${AVERAGE_LOOKBACK_DAYS} × ${TOP_DAYS_COUNT}, tự động)`;
  const tb15CaoNhatLabel = `TB ${TOP_DAYS_COUNT} ngày cao nhất (chọn ${TOP_DAYS_COUNT} ngày doanh số cao nhất trong ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')}, tự động)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: maHangColumnGroups(tb15Label, tb15CaoNhatLabel),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name}`,
    periodLabel: buildPeriodLabel(baseDate)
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
    { key: 'doanhThuTB15Ngay', label: 'Doanh số' },
    // soLuongTB15NgayCaoNhat/doanhThuTB15NgayCaoNhat (bản 12.77, theo yêu
    // cầu người dùng — "Doanh số siêu thị thêm 15 ngày trung bình cao
    // nhất giống trung bình 15 ngày, cũng có 2 cột số lượng và doanh thu")
    // — mirror ĐÚNG 2 cột TB 15 ngày ở trên, KHÔNG có cột Lợi nhuận (sheet
    // này vốn không có khái niệm Lợi nhuận, chỉ có ở sheet "Ma hang").
    { key: 'soLuongTB15NgayCaoNhat', label: 'SL bán' },
    { key: 'doanhThuTB15NgayCaoNhat', label: 'Doanh số' }
  ];
}

function pricingColumnGroups(windowLabel, windowLabelCaoNhat) {
  return [
    { label: 'Chỉ tiêu (nhập tay — trước khi IT cài KM thật lên DSMART16)', color: 'yellow', keys: ['giaBan', 'giaKM', 'schemeKM', 'maHangTangKem'] },
    { label: windowLabel, color: 'blue', keys: ['soLuongTB15Ngay', 'doanhThuTB15Ngay'] },
    { label: windowLabelCaoNhat, color: 'gray', keys: ['soLuongTB15NgayCaoNhat', 'doanhThuTB15NgayCaoNhat'] }
  ];
}

async function runForecastPostPricing(definition, filterValues, pagination) {
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostData(campaignId, baseDate, loadedCampaign);
  const { campaign, pricing, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, tenSieuThi } = data;

  const columns = pricingColumns();
  const rows = pricing.map((p) => {
    const entries = dailyByMaHang.get(p.maHang) || [];
    const names = namesByMaHang.get(p.maHang) || {};
    const supplier = supplierByMaHang.get(p.maHang) || {};
    const isInScope = (maDiem) => matchesMaDiemFilter(p.maDiem, maDiem);
    const avg = average15DaysAnnualized(entries, isInScope, avgFrom, avgTo);
    const avgCaoNhat = topDaysAverage(entries, isInScope, avgFrom, avgTo);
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
      doanhThuTB15Ngay: avg.revenue,
      soLuongTB15NgayCaoNhat: avgCaoNhat.qty,
      doanhThuTB15NgayCaoNhat: avgCaoNhat.revenue
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi') || a.maDiem.localeCompare(b.maDiem, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });

  const windowLabel = `TB ${TOP_DAYS_COUNT} ngày (= tổng ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')} ÷ ${AVERAGE_LOOKBACK_DAYS} × ${TOP_DAYS_COUNT}, tự động)`;
  const windowLabelCaoNhat = `TB ${TOP_DAYS_COUNT} ngày cao nhất (chọn ${TOP_DAYS_COUNT} ngày doanh số cao nhất trong ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')}, tự động)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: pricingColumnGroups(windowLabel, windowLabelCaoNhat),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name} — Chi tiết theo siêu thị`,
    periodLabel: buildPeriodLabel(baseDate)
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
