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
  addDaysISO, periodDayCount, toISODate,
  loadCampaign, listCampaigns, loadTargets, loadPricing,
  fetchRawDailyRows, fetchPromoDatesByMaHang, buildDailySeriesByMaHang,
  sumScopedPeriod, topDaysAverage, average15DaysAnnualized, fetchSupplierInfoByMaHang,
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
  return `Ngày lấy báo cáo: ${formatDateVN(baseDate, '/')} (Kỳ trước liền kề/TB 15 ngày đều tính lùi từ đúng ngày này)`;
}

// loadForecastPostData — tải + ghép dữ liệu cần cho 1 LƯỢT CHẠY báo cáo
// (`runForecastPostMaHang()`/`runForecastPostPricing()` mỗi hàm gọi ĐÚNG 1
// lần, KHÔNG dùng chung request/cache giữa 2 sheet — đổi qua lại 2 sheet
// trên web là 2 lượt gọi `/run` riêng, mỗi lượt tự tải lại từ đầu, giống
// ĐÚNG mọi SourceType multi-sheet khác trong hệ thống, vd lib/pushSaleRunner.js).
// Hàm gộp chung chỉ để 2 hàm run* KHÔNG viết trùng logic tải/ghép dữ liệu.
async function loadForecastPostData(campaignId, baseDate, campaign, needsKyLienKeData) {
  const pool = await getPool('DWH');

  const [targets, pricing] = await Promise.all([loadTargets(pool, campaignId), loadPricing(pool, campaignId)]);

  // dayCount — ĐỘ DÀI "Kỳ trước liền kề"/"Kỳ trước nữa" vẫn lấy từ
  // StartDate/EndDate của CHIẾN DỊCH (độ dài kỳ đang lập kế hoạch — KHÔNG
  // đổi theo bản 12.72), nhưng MỐC NEO ("từ ngày nào lùi lại") giờ là
  // `baseDate` (Ngày lấy báo cáo), KHÔNG còn campaign.startDate như trước.
  const dayCount = periodDayCount(campaign.startDate, campaign.endDate);
  const kyLienKe = { from: addDaysISO(baseDate, -dayCount), to: addDaysISO(baseDate, -1) };
  const kyTruocNua = { from: addDaysISO(kyLienKe.from, -dayCount), to: addDaysISO(kyLienKe.from, -1) };
  // avgFrom/avgTo — cửa sổ AVERAGE_LOOKBACK_DAYS (365) ngày lùi từ
  // `baseDate`, dùng cho TB 15 ngày/TB 15 ngày cao nhất (avgTo luôn TRÙNG
  // kyLienKe.to = addDaysISO(baseDate,-1) — cùng 1 mốc neo cho toàn báo cáo).
  const avgFrom = addDaysISO(baseDate, -AVERAGE_LOOKBACK_DAYS);
  const avgTo = addDaysISO(baseDate, -1);
  // overallFrom — CHỈ mở rộng về phía "Kỳ trước nữa" khi sheet đang chạy
  // THẬT SỰ cần dữ liệu đó (sheet "Ma hang" — runForecastPostMaHang) —
  // sheet "Chi tiết theo siêu thị" chỉ đọc avgFrom..avgTo, mở rộng thêm
  // cho sheet đó là phí công quét (SỬA theo review độc lập, cùng tinh
  // thần với promoDatesByMaHang bên dưới).
  const overallFrom = needsKyLienKeData && kyTruocNua.from < avgFrom ? kyTruocNua.from : avgFrom;
  const overallTo = avgTo;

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
  // promoDatesByMaHang (bản 12.72) — CHỈ còn cần cho sumScopedPeriod() ("Kỳ
  // trước liền kề"/"Kỳ trước nữa" — 2 cột DUY NHẤT còn loại trừ ngày KM
  // khác, xem chú thích công thức mới ở đầu forecastPostCore.js) — thu hẹp
  // phạm vi quét về đúng [kyTruocNua.from, kyLienKe.to], KHÔNG còn quét hết
  // 365 ngày như trước (TB 15 ngày/TB 15 ngày cao nhất không còn dùng biến
  // này nữa). Sheet "Chi tiết theo siêu thị" (runForecastPostPricing)
  // KHÔNG dùng sumScopedPeriod() nào cả — truyền needsKyLienKeData=false để
  // bỏ hẳn truy vấn này (SỬA theo review độc lập: bản trước vẫn gọi query
  // này cho CẢ 2 sheet rồi bỏ phí kết quả ở sheet "Chi tiết theo siêu thị").
  const promoDatesByMaHang = needsKyLienKeData
    ? await fetchPromoDatesByMaHang(pool, allMaHang, kyTruocNua.from, kyLienKe.to, stkIdLookup)
    : new Map();
  const { byMaHang: dailyByMaHang, namesByMaHang } = buildDailySeriesByMaHang(rawRows, stkIdLookup);

  function tenSieuThi(maDiem) {
    if (maDiem === ALL_STORES_SENTINEL) return 'Tất cả siêu thị';
    const info = diemMapping.get(maDiem);
    return info ? (info.tenSieuThi || `${maDiem} (chưa khai tên)`) : `${maDiem} (chưa khai tên)`;
  }

  return {
    campaign, targets, pricing, dayCount, kyLienKe, kyTruocNua, avgFrom, avgTo,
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
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostData(campaignId, baseDate, loadedCampaign, true);
  const { campaign, targets, kyLienKe, kyTruocNua, avgFrom, avgTo, dailyByMaHang, namesByMaHang, promoDatesByMaHang } = data;

  const columns = maHangColumns();
  const rows = targets.map((target) => {
    const entries = dailyByMaHang.get(target.maHang) || [];
    const promoDates = promoDatesByMaHang.get(target.maHang) || new Map();
    const names = namesByMaHang.get(target.maHang) || {};
    const lienKe = sumScopedPeriod(entries, target, kyLienKe.from, kyLienKe.to, promoDates);
    const truocNua = sumScopedPeriod(entries, target, kyTruocNua.from, kyTruocNua.to, promoDates);
    const doanhThuCaoNhat = topDaysAverage(entries, target, avgFrom, avgTo);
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
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostData(campaignId, baseDate, loadedCampaign, false);
  const { campaign, pricing, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, tenSieuThi } = data;

  const columns = pricingColumns();
  const rows = pricing.map((p) => {
    const entries = dailyByMaHang.get(p.maHang) || [];
    const names = namesByMaHang.get(p.maHang) || {};
    const supplier = supplierByMaHang.get(p.maHang) || {};
    const avg = average15DaysAnnualized(entries, p.maDiem, avgFrom, avgTo);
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

  const windowLabel = `TB ${TOP_DAYS_COUNT} ngày (= tổng ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')} ÷ ${AVERAGE_LOOKBACK_DAYS} × ${TOP_DAYS_COUNT}, tự động)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: pricingColumnGroups(windowLabel),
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
