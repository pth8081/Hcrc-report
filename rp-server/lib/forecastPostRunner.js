// lib/forecastPostRunner.js — SourceType='forecastPost' (bản 12.65, theo
// yêu cầu người dùng 12/12/2026 — "báo cáo Forecast Post") — 2 sheet chọn
// qua bộ lọc nội bộ `sheet`. BẢN 12.72 (theo yêu cầu người dùng
// 14/12/2026) ĐÃ BỎ dual filter "Theo chiến dịch"/"Theo dải ngày" (mirror
// Push Sale cũ) — giờ CHỈ còn 1 "Ngày lấy báo cáo" DUY NHẤT (mặc định hôm
// nay), xem resolveCampaignAndBaseDate() bên dưới. Xem "bc-forecast-post.md"
// + lib/forecastPostCore.js cho đầy đủ công thức/nguồn dữ liệu.
// getHeavyDwhPool() (bản 13.3) — pool DWH riêng, timeout 10 phút — xem
// lib/heavyDwhPool.js (cùng lớp lỗi, cùng cách sửa với top200SaleRunner.js)
// — báo cáo này quét cả 365 ngày x nhiều mã hàng, thường vượt xa 90s mặc định.
const { getHeavyDwhPool } = require('./heavyDwhPool');
const {
  AVERAGE_LOOKBACK_DAYS, TOP_DAYS_COUNT, ALL_STORES_SENTINEL,
  addDaysISO, toISODate,
  loadCampaign, listCampaigns, loadTargets, loadPricing,
  fetchRawDailyRows, buildDailySeriesByMaHang,
  matchesScope, matchesChainTypeScope, matchesMaDiemFilter, topDaysAverage, average15DaysAnnualized, fetchSupplierInfoByMaHang,
  loadDiemStkMapping, buildStkIdLookup,
  fetchStockMap, vietnamDateTime, sumStockForPricingRow, sumStockForScope,
  computeSanLuongBanDenNgayKM, resolveOrderBaseline, computeSoLuongDuKienDatHang
} = require('./forecastPostCore');
const { loadStoreScope, scopedMapping } = require('./storeScope');
const { formatDateVN } = require('./reportTitleDate');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { withRequestCache } = require('./reportHeavyDataCache');

// LOAI_LABEL — mirror ĐÚNG quy ước hiển thị LoaiChuoi đã dùng ở
// brgPostByStoreRunner.js/khachHangTuanRunner.js/kinhDoanhTuanRunner.js
// (cột "Loại chuỗi" mới ở sheet "Chi tiết theo siêu thị", bản 21/12/2026).
const LOAI_LABEL = { MART: 'Mart', MINIMART: 'Mini Mart', KHO: 'Kho' };

// pctOrNull — trả `null` (KHÔNG phải 0%) khi tử số HOẶC mẫu số là null/
// undefined (SỬA LỖI THẬT phát hiện qua review độc lập — bản trước chỉ
// gate mẫu số, `null / số thật` tự ép về 0 trong JS, khiến "% LN dự kiến"
// hiện "0%" — đọc như "cố ý đặt lợi nhuận bằng 0" — khi THỰC RA chỉ là
// CHƯA ai nhập "Lợi nhuận dự kiến", đúng ý nghĩa "—" phải hiện).
function pctOrNull(numerator, denominator) {
  if (numerator === null || numerator === undefined || !denominator) return null;
  return (numerator / denominator) * 100;
}

// describeScopeLabel()/describeScopeExclude() — "Mã điểm áp dụng/loại
// trừ" + "Áp dụng Mart/Minimart" + "Mã điểm loại trừ Mart/Minimart" (xem
// lib/forecastPostCore.js:matchesScope()/matchesChainTypeScope()) -> 2
// cột dễ đọc cho sheet "Ma hang": "Phạm vi siêu thị" (nhãn tóm tắt) +
// "Siêu thị loại trừ" (danh sách mã bị loại). ĐÍNH CHÍNH LẦN 2
// (21/12/2026, theo đúng file mẫu người dùng gửi) — thay thế hẳn 1 thiết
// kế trung gian (tách thành 2 cột riêng "Áp dụng Mart"/"Áp dụng
// Minimart") đã dùng tạm trước đó, quay về ĐÚNG 2 cột như file mẫu ban
// đầu.
//
// "Mã điểm áp dụng" cụ thể (khác All) KHÔNG THỂ đi kèm "Áp dụng Mart/
// Minimart" (route admin chặn — xem validateChainTypeColumns():
// isOuterScopeAll), nên nhánh "Áp dụng: ..." dưới đây không cần xét
// thêm Mart/Minimart.
function describeScopeLabel(target) {
  if (target.maDiemApDung !== ALL_STORES_SENTINEL) {
    return `Áp dụng: ${[...target.maDiemApDung].join(', ')}`;
  }
  if (target.apDungMart && !target.apDungMinimart) return 'ALL Mart';
  if (target.apDungMinimart && !target.apDungMart) return 'ALL Mini Mart';
  // Cả 2 trục CÙNG bật (= không thu hẹp gì thêm so với không trục nào
  // bật, xem matchesChainTypeScope() — vẫn loại Kho vô điều kiện) HOẶC
  // không trục nào bật -> không giới hạn theo loại chuỗi.
  return 'ALL siêu thị';
}

// SỬA LỖI THẬT qua review độc lập (21/12/2026) — "Mã điểm loại trừ"
// (chung) và "Áp dụng Mart/Minimart" KHÔNG loại trừ lẫn nhau ở tầng
// validate (etl/routes/admin/forecastPostCampaigns.js:mixErrors chỉ yêu
// cầu "Mã điểm loại trừ" cần "Mã điểm áp dụng"=All, HOÀN TOÀN không xét
// "Áp dụng Mart/Minimart" — 2 nhóm cột này nằm CẠNH NHAU ngay trong cùng
// 1 file mẫu, xem etl/lib/forecastPostImport.js dòng 93-97), nên 1 Target
// CÓ THỂ VỪA khai "Mã điểm loại trừ" chung VỪA bật đúng 1 trục Mart/
// Minimart. Ở lib/forecastPostCore.js, isInScope = matchesScope(target,
// maDiem) && matchesChainTypeScope(target, maDiem, diemMapping) — CẢ 2
// lớp loại trừ LUÔN GIAO (AND) với nhau khi tính số liệu thật, nên hàm
// này PHẢI LUÔN gộp target.maDiemLoaiTru vào MỌI nhánh (kể cả nhánh chỉ
// bật đúng 1 trục) — bản TRƯỚC chỉ trả maDiemLoaiTruMart/Minimart ở 2
// nhánh 1-trục, ÂM THẦM BỎ SÓT "Mã điểm loại trừ" chung nếu nó ĐÃ có
// giá trị, khiến cột hiện trống dù số liệu thật vẫn bị loại trừ đúng.
function describeScopeExclude(target) {
  if (target.maDiemApDung !== ALL_STORES_SENTINEL) return null;
  if (target.apDungMart && !target.apDungMinimart) {
    const combined = new Set([...target.maDiemLoaiTru, ...target.maDiemLoaiTruMart]);
    return combined.size ? [...combined].join(', ') : null;
  }
  if (target.apDungMinimart && !target.apDungMart) {
    const combined = new Set([...target.maDiemLoaiTru, ...target.maDiemLoaiTruMinimart]);
    return combined.size ? [...combined].join(', ') : null;
  }
  // Không giới hạn theo trục (hoặc CẢ 2 trục cùng bật, hiếm) -> gộp
  // chung CẢ 3 nguồn loại trừ có thể có (maDiemLoaiTru dùng khi không
  // giới hạn trục nào; maDiemLoaiTruMart/Minimart hiếm khi cả 2 trục
  // cùng bật nhưng vẫn khai loại trừ riêng từng trục) — tránh mất thông
  // tin đã cấu hình.
  const combined = new Set([...target.maDiemLoaiTru, ...target.maDiemLoaiTruMart, ...target.maDiemLoaiTruMinimart]);
  return combined.size ? [...combined].join(', ') : null;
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

  const dwhPool = await getHeavyDwhPool();
  const campaign = await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Forecast Post Id=${campaignId}`);
  return { campaignId, baseDate, campaign };
}

// stockSyncedAt (bản 14.97): tồn kho luôn là số mới nhất lúc mở báo cáo, không phải tồn của ngày cũ đang xem. Ngày của tồn kho khác ngày lấy báo cáo thì ghi rõ.
function stockNote(baseDate, stockSyncedAt) {
  if (!stockSyncedAt) return null;
  const { day, time } = vietnamDateTime(stockSyncedAt);
  return day === baseDate ? null : `${time} ${formatDateVN(day, '/')}`;
}

function buildPeriodLabel(baseDate, stockSyncedAt) {
  const note = stockNote(baseDate, stockSyncedAt);
  const stock = note ? ` · Tồn kho và số lượng dự kiến đặt hàng tính theo tồn lúc ${note}` : '';
  return `Ngày lấy báo cáo: ${formatDateVN(baseDate, '/')} (TB 15 ngày/TB 15 ngày cao nhất đều tính lùi từ đúng ngày này)${stock}`;
}

// buildStockColumnLabels — bản mới 16/12/2026, theo yêu cầu người dùng
// ("lấy ngày để insert thêm vào các trường cho rõ") — gắn ĐÚNG ngày vào
// tiêu đề 3 cột "Tồn kho ngày TODAY"/"Sản lượng bán đến ngày khuyến
// mại"/"Số lượng dự kiến phải đặt hàng trước ngày khuyến mại", dùng
// CHUNG cho CẢ 2 sheet (mirror cách tb15Label/windowLabelCaoNhat đã gắn
// ngày vào tiêu đề):
// - Tồn kho ngày TODAY        = ngày lấy báo cáo (baseDate); tồn không phải của ngày đó thì ghi ngày giờ thật, xem stockNote().
// - Sản lượng bán đến ngày KM = ngày bắt đầu chiến dịch (campaign.startDate).
// - Số lượng dự kiến đặt hàng = ngày bắt đầu chiến dịch TRỪ 1 ngày.
function buildStockColumnLabels(baseDate, startDate, stockSyncedAt) {
  const note = stockNote(baseDate, stockSyncedAt);
  const ngayDatHang = addDaysISO(startDate, -1);
  return {
    tonKhoLabel: note ? `Tồn kho lúc ${note}` : `Tồn kho ngày TODAY (${formatDateVN(baseDate, '/')})`,
    sanLuongLabel: `Sản lượng bán đến ngày khuyến mại (${formatDateVN(startDate, '/')})`,
    duKienLabel: `Số lượng dự kiến phải đặt hàng trước ngày khuyến mại (${formatDateVN(ngayDatHang, '/')})`
  };
}

// loadForecastPostData — tải + ghép dữ liệu cần cho 1 LƯỢT CHẠY báo cáo
// (`runForecastPostMaHang()`/`runForecastPostPricing()` mỗi hàm gọi ĐÚNG 1
// lần). Hàm gộp chung chỉ để 2 hàm run* KHÔNG viết trùng logic tải/ghép
// dữ liệu. BẢN 14.10 — gọi qua `loadForecastPostDataCached()` (xem bên
// dưới hàm này): route /export-sheets (routes/reports.js) chạy TUẦN TỰ 2
// sheet trong CÙNG 1 request — sheet ĐẦU đã quét xong thì sheet SAU tái
// sử dụng NGAY phần dữ liệu NẶNG nhất (365 ngày x nhiều mã hàng), không
// quét lại lần 2 — nguyên nhân chính khiến "Xuất gộp tất cả sheet" timeout
// ở 600000ms dù "Lọc" 1 sheet vẫn chạy được (xem VERSION.md bản 14.10).
// Cache này CHỈ sống trong ĐÚNG 1 request /export-sheets (xem
// lib/reportHeavyDataCache.js) — "Lọc" 1 sheet bình thường trên web KHÔNG
// đi qua cache này, luôn tự tải lại MỚI NHẤT như trước bản 14.10.
//
// Bản 12.77 — BỎ HẲN "Kỳ trước liền kề"/"Kỳ trước nữa" (cả 2 sheet giờ
// CHỈ còn cần avgFrom..avgTo, 365 ngày lùi từ `baseDate`) nên KHÔNG còn
// tham số `needsKyLienKeData`, KHÔNG còn `dayCount`/`kyLienKe`/`kyTruocNua`/
// `promoDatesByMaHang`/truy vấn fetchPromoDatesByMaHang() — giảm hẳn phạm
// vi quét/số truy vấn so với trước (cũng giúp giảm rủi ro "Failed to
// fetch"/504 ở nút "Lọc"/"Xuất Excel" đã gặp — xem VERSION.md bản 12.74).
async function loadForecastPostData(campaignId, baseDate, campaign, scope) {
  const pool = await getHeavyDwhPool();

  let [targets, pricing] = await Promise.all([loadTargets(pool, campaignId), loadPricing(pool, campaignId)]);

  // avgFrom/avgTo — cửa sổ AVERAGE_LOOKBACK_DAYS (365) ngày lùi từ
  // `baseDate`, dùng cho TB 15 ngày/TB 15 ngày cao nhất ở CẢ 2 sheet.
  const avgFrom = addDaysISO(baseDate, -AVERAGE_LOOKBACK_DAYS);
  const avgTo = addDaysISO(baseDate, -1);

  const allMaHang = [...new Set([...targets.map(t => t.maHang), ...pricing.map(p => p.maHang)])];

  // fetchSupplierInfoByMaHang(..., allMaHang) — SỬA bản 17/12/2026, theo
  // yêu cầu người dùng "thêm mã/tên NCC ở CẢ 2 sheet mã hàng và chi tiết
  // siêu thị" — TRƯỚC ĐÂY chỉ tra theo `pricing.map(p => p.maHang)` (đủ
  // cho sheet "Chi tiết theo siêu thị", vì đó là sheet DUY NHẤT từng cần
  // NCC) — SAI phạm vi cho sheet "Ma hang" (dùng `targets`): 1 mã hàng
  // CHỈ khai ở Targets, KHÔNG có dòng Pricing nào, sẽ bị LỌT khỏi
  // `supplierByMaHang`, hiện trống "Mã NCC"/"Tên NCC" dù lẽ ra tra được.
  // Dùng `allMaHang` (ĐÃ gộp cả targets lẫn pricing ở trên) để ĐỦ cho
  // CẢ 2 sheet.
  const [rawRows, allStores, supplierByMaHang] = await Promise.all([
    fetchRawDailyRows(pool, allMaHang, avgFrom, avgTo),
    loadDiemStkMapping(),
    fetchSupplierInfoByMaHang(pool, allMaHang)
  ]);
  const diemMapping = scopedMapping(allStores, scope);
  if (scope) { // chỉ giữ dòng chiến dịch có áp dụng cho siêu thị người xem được cấp
    const keys = [...diemMapping.keys()];
    targets = targets.filter(t => keys.some(maDiem => matchesScope(t, maDiem) && matchesChainTypeScope(t, maDiem, diemMapping)));
    pricing = pricing.filter(p => (p.maDiem === ALL_STORES_SENTINEL ? keys.length : diemMapping.has(p.maDiem)));
  }
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const { byMaHang: dailyByMaHang, namesByMaHang } = buildDailySeriesByMaHang(rawRows, stkIdLookup);

  // targetsByMaHang (bản mới 21/12/2026, SỬA LỖI THẬT — xem
  // findTargetsForStore() ở runForecastPostPricing() bên dưới) — TRƯỚC ĐÂY
  // dùng 2 Map 1-mã-hàng-1-giá-trị (hotByMaHang/skuNameByMaHang) để tra
  // "HOT"/"Tên hàng" cho sheet "Chi tiết theo siêu thị" — ĐÚNG khi 1 mã
  // hàng CHỈ có ĐÚNG 1 dòng Target/chiến dịch (ràng buộc CŨ của
  // dwh.ForecastPostTargets). Từ bản 14.45 (theo yêu cầu người dùng — "mã
  // trùng nhau nhưng áp dụng Mart/Minimart khác nhau phải giữ nguyên, chỉ
  // loại trừ khi 1 dòng giống hệt nhau"), 1 mã hàng CÓ THỂ có NHIỀU dòng
  // Target khác PHẠM VI (vd 1 dòng chỉ Mart giá/HOT khác, 1 dòng chỉ
  // Minimart) — Map cũ chỉ giữ được ĐÚNG 1 giá trị/mã hàng (dòng nào xuất
  // hiện SAU CÙNG trong mảng `targets` "thắng", ÂM THẦM bỏ qua các dòng
  // Target khác của cùng mã hàng) — SAI khi 1 siêu thị Pricing cụ thể lẽ
  // ra phải khớp đúng dòng Target phạm vi KHÁC. Đổi sang nhóm theo mã
  // hàng (1 mã hàng -> MẢNG các dòng Target của nó), rồi tra ĐÚNG dòng
  // khớp phạm vi (Mã điểm áp dụng/loại trừ + Mart/Minimart) với ĐÚNG Mã
  // Điểm của dòng Pricing đang xét — xem findTargetsForStore().
  const targetsByMaHang = new Map();
  for (const t of targets) {
    if (!targetsByMaHang.has(t.maHang)) targetsByMaHang.set(t.maHang, []);
    targetsByMaHang.get(t.maHang).push(t);
  }

  // maDiemLoaiTru (bản mới, tham số thứ 2, tuỳ chọn) — Set<string>, CHỈ áp
  // dụng khi maDiem=ALL_STORES_SENTINEL — hiện rõ "Tất cả siêu thị (trừ
  // ...)" thay vì chỉ "Tất cả siêu thị" trơn, để người xem báo cáo biết
  // ĐÚNG phạm vi dòng Pricing đó áp dụng (mirror describeScopeLabel() của Targets).
  function tenSieuThi(maDiem, maDiemLoaiTru) {
    if (maDiem === ALL_STORES_SENTINEL) {
      if (maDiemLoaiTru && maDiemLoaiTru.size) {
        const excludedNames = [...maDiemLoaiTru].map((code) => {
          const info = diemMapping.get(code);
          return info ? (info.tenSieuThi || code) : code;
        });
        return `Tất cả siêu thị (trừ ${excludedNames.join(', ')})`;
      }
      return 'Tất cả siêu thị';
    }
    const info = diemMapping.get(maDiem);
    return info ? (info.tenSieuThi || `${maDiem} (chưa khai tên)`) : `${maDiem} (chưa khai tên)`;
  }

  return { campaign, targets, pricing, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, targetsByMaHang, tenSieuThi, diemMapping };
}

// loadForecastPostDataCached — bọc loadForecastPostData() qua
// `requestCache` (bản 14.10, `null`/`undefined` khi gọi từ "Lọc" 1 sheet
// bình thường -> `withRequestCache()` tự bỏ qua cache, luôn tải mới), key
// = `${campaignId}:${baseDate}` (2 tham số DUY NHẤT quyết định toàn bộ
// dữ liệu BÊN TRONG). CHỦ Ý KHÔNG đưa `campaign` vào trong phần được
// cache — loadForecastPostData() chỉ gắn LẠI NGUYÊN object `campaign`
// được truyền vào, không tự đọc/tính gì từ nó — nên ở ĐÂY luôn trả về
// `campaign` THEO ĐÚNG object người gọi VỪA tự load (resolveCampaignAndBaseDate()
// đọc `dwh.ForecastPostCampaigns` MỖI LẦN gọi), KHÔNG dùng lại object đã
// cache từ lượt gọi trước — tránh sheet sau hiện StartDate/Tên chiến dịch
// CŨ nếu admin vừa sửa chiến dịch giữa 2 sheet trong cùng 1 lượt xuất
// (phát hiện qua review độc lập). LƯU Ý CÒN LẠI (chấp nhận được, không
// sửa thêm): phần targets/pricing/dailyByMaHang VẪN dùng chung 1 snapshot
// cho CẢ request /export-sheets (có thể chạy vài phút) — nếu admin sửa
// Giá bán/Giá KM ở etl-admin ĐÚNG lúc file đang xuất, cả 2 sheet sẽ cùng
// hiện số CŨ (không phải sheet sau tự thấy số mới) — đổi lại tốc độ xuất
// nhanh hơn hẳn, chấp nhận được vì "Lọc" lại 1 lần sau khi xuất xong vẫn
// luôn ra đúng số mới nhất (không đi qua cache này).
async function loadForecastPostDataCached(campaignId, baseDate, campaign, requestCache, scope) {
  const cached = await withRequestCache(requestCache, `${campaignId}:${baseDate}`,
    () => loadForecastPostData(campaignId, baseDate, campaign, scope));
  return { ...cached, campaign };
}

// fetchStockMapCached — bọc fetchStockMap() (lib/forecastPostCore.js) qua
// `requestCache` (bản 14.10), key = danh sách mã hàng ĐÃ SẮP XẾP (sheet
// "Ma hang" dùng maHang của Targets, sheet "Chi tiết theo siêu thị" dùng
// maHang của Pricing — 2 danh sách này THƯỜNG trùng nhau trong cùng 1
// chiến dịch, nên cache THƯỜNG sẽ trúng cho sheet thứ 2; nếu khác nhau,
// chỉ đơn giản là cache KHÔNG trúng, vẫn tự quét lại đúng như trước,
// KHÔNG sai kết quả). Key CHỦ Ý KHÔNG gồm `dwhPool`/`diemMapping` — cả 2
// LUÔN giống hệt nhau giữa 2 sheet trong CÙNG 1 request (cùng lấy từ
// `loadForecastPostDataCached()` ở trên); nếu sau này có chỗ gọi hàm này
// với `diemMapping` KHÁC nhưng CÙNG danh sách mã hàng trong CÙNG 1
// request, cần đưa `diemMapping` vào key.
async function fetchStockMapCached(dwhPool, diemMapping, maHangList, requestCache) {
  const key = [...maHangList].sort().join(',');
  return withRequestCache(requestCache, key, () => fetchStockMap(dwhPool, diemMapping, maHangList));
}

// ============================================================================
// Sheet "Ma hang"
// ============================================================================
function maHangColumns(stockLabels) {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    // maNcc/tenNcc (bản mới, 17/12/2026, theo yêu cầu người dùng "thêm mã
    // nhà cung cấp, tên nhà cung cấp ở cả 2 sheet mã hàng và chi tiết siêu
    // thị") — TRƯỚC ĐÂY chỉ có ở pricingColumns() bên dưới — mirror ĐÚNG
    // cách tra/hiển thị (supplierByMaHang, xem loadForecastPostData() +
    // runForecastPostMaHang() bên dưới). Mã hàng CHƯA từng nhập hàng trong
    // 730 ngày gần nhất (SUPPLIER_LOOKBACK_DAYS, xem lib/supplierLookup.js)
    // hiện trống — KHÔNG phải lỗi, chỉ là chưa tra được NCC.
    { key: 'maNcc', label: 'Mã NCC' },
    { key: 'tenNcc', label: 'Tên NCC' },
    { key: 'phamViSieuThi', label: 'Phạm vi siêu thị' },
    // sieuThiLoaiTru (ĐÍNH CHÍNH LẦN 2, 21/12/2026, đúng file mẫu người
    // dùng gửi) — danh sách Mã Điểm bị loại (dù loại trừ đó đến từ "Mã
    // điểm loại trừ" chung hay "Mã điểm loại trừ Mart/Minimart" riêng
    // theo trục — xem describeScopeLabel()/describeScopeExclude() phía
    // trên), tách RIÊNG khỏi "Phạm vi siêu thị" thành 1 CỘT MỚI.
    { key: 'sieuThiLoaiTru', label: 'Siêu thị loại trừ' },
    // giaBan..donViSanPham (bản 12.85, theo yêu cầu người dùng — file mẫu
    // "Demo-Forecast-Post-2-sheet") — THAY HẲN soLuongKeHoach/doanhThuKeHoach/
    // loiNhuanKeHoach/phanTramLoiNhuanKeHoach cũ (ước lượng tay, đã dư thừa
    // từ khi có TB 15 ngày/TB 15 ngày cao nhất tự tính ở bản 12.77) — mirror
    // Y HỆT nhóm "Chỉ tiêu" của pricingColumns() bên dưới nhưng ở CẤP MÃ
    // HÀNG (xem dwh/schema.sql:dwh.ForecastPostTargets).
    { key: 'giaBan', label: 'Giá bán' },
    { key: 'giaKM', label: 'Giá KM' },
    { key: 'schemeKM', label: 'Scheme KM' },
    { key: 'maHangTangKem', label: 'Mã hàng tặng kèm' },
    { key: 'hot', label: 'HOT' },
    { key: 'donViSanPham', label: 'Đơn vị sản phẩm' },
    // phanTramKM ĐỨNG SAU toàn bộ cột của nhóm "Chỉ tiêu" (SỬA LỖI THẬT
    // phát hiện qua review độc lập — xếp XEN GIỮA các cột của nhóm sẽ làm
    // DataTable.jsx:buildGroupedHeader() CẮT ĐÔI tiêu đề nhóm thành 2 ô
    // trùng chữ vì nó không nằm trong columnGroups().keys, chỉ ghép được
    // các cột LIÊN TIẾP cùng nhóm — mirror đúng vị trí "cột lẻ đứng cuối"
    // đã dùng ở phanTramLoiNhuanKeHoach cũ).
    { key: 'phanTramKM', label: '%KM', format: 'percent' },
    // format: 'truncate' (bản mới, 19/12/2026, theo yêu cầu người dùng — "cứ
    // dưới 1 [đơn vị]... cũng bằng [số nguyên dưới], làm tròn xuống") — CHỈ
    // 6 cột SL bán/Doanh số/Lợi nhuận của TB 15 ngày/Tổng 15 ngày cao nhất
    // ĐỔI từ Math.round (nửa-lên) sang luôn cắt bỏ phần thập phân, xem
    // lib/reportCellFormat.js:formatCellText() — KHÔNG đổi quy tắc làm
    // tròn của mọi cột khác trong hệ thống.
    { key: 'soLuongTB15Ngay', label: 'SL bán', format: 'truncate' },
    { key: 'doanhThuTB15Ngay', label: 'Doanh số', format: 'truncate' },
    { key: 'loiNhuanTB15Ngay', label: 'Lợi nhuận', format: 'truncate' },
    { key: 'soLuongTB15NgayCaoNhat', label: 'SL bán', format: 'truncate' },
    { key: 'doanhThuTB15NgayCaoNhat', label: 'Doanh số', format: 'truncate' },
    { key: 'loiNhuanTB15NgayCaoNhat', label: 'Lợi nhuận', format: 'truncate' },
    // 3 cột cuối (bản mới 16/12/2026, theo yêu cầu người dùng — "ở sheet
    // mã hàng thì hiển thị tồn kho tổng") — mirror ĐÚNG 3 cột cuối của
    // pricingColumns() bên dưới, NHƯNG "Tồn kho ngày TODAY" ở ĐÂY là TỔNG
    // TOÀN CHUỖI theo ĐÚNG phạm vi của Target đó (xem
    // lib/forecastPostCore.js:sumStockForScope()), không phải theo từng
    // siêu thị. KHÔNG thuộc nhóm cột nào (đứng riêng, không merge tiêu đề).
    { key: 'tonKhoToday', label: stockLabels.tonKhoLabel },
    { key: 'sanLuongBanDenNgayKM', label: stockLabels.sanLuongLabel },
    { key: 'soLuongDuKienDatHang', label: stockLabels.duKienLabel }
  ];
}

function maHangColumnGroups(tb15Label, tb15CaoNhatLabel) {
  return [
    {
      label: 'Chỉ tiêu (nhập tay — trước khi IT cài KM thật lên DSMART16)', color: 'yellow',
      keys: ['giaBan', 'giaKM', 'schemeKM', 'maHangTangKem', 'hot', 'donViSanPham']
    },
    { label: tb15Label, color: 'blue', keys: ['soLuongTB15Ngay', 'doanhThuTB15Ngay', 'loiNhuanTB15Ngay'] },
    { label: tb15CaoNhatLabel, color: 'gray', keys: ['soLuongTB15NgayCaoNhat', 'doanhThuTB15NgayCaoNhat', 'loiNhuanTB15NgayCaoNhat'] }
  ];
}

async function runForecastPostMaHang(definition, filterValues, pagination) {
  // requestCache (bản 14.10) — CHỈ CÓ khi gọi qua route /export-sheets
  // (routes/reports.js truyền `__heavyDataCache` qua filterValues, mirror
  // `__storeScope`) — "Lọc" 1 sheet bình thường trên web KHÔNG có field
  // này, withRequestCache() tự bỏ qua cache ở mọi lời gọi bên dưới.
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostDataCached(campaignId, baseDate, loadedCampaign, requestCache, await loadStoreScope(filterValues));
  const { campaign, targets, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, diemMapping } = data;

  // Tính isInScope/tb15/tb15CaoNhat + Tồn kho TODAY (TỔNG TOÀN CHUỖI theo
  // ĐÚNG phạm vi của từng Target, xem sumStockForScope() ở
  // lib/forecastPostCore.js) cho TỪNG Target.
  const dwhPool = await getHeavyDwhPool();
  const neededMaHang = [...new Set(targets.map(t => t.maHang))];
  const stockMap = await fetchStockMapCached(dwhPool, diemMapping, neededMaHang, requestCache);
  const enriched = targets.map((target) => {
    const entries = dailyByMaHang.get(target.maHang) || new Map();
    const names = namesByMaHang.get(target.maHang) || {};
    const supplier = supplierByMaHang.get(target.maHang) || {};
    // matchesChainTypeScope() (bản mới 16/12/2026) — LUÔN loại Kho (dù
    // "Áp dụng Mart/Minimart" có điền hay không) + lọc thêm theo Mart/
    // Minimart khi có điền — xem chú thích đầy đủ ở lib/forecastPostCore.js.
    const isInScope = (maDiem) => matchesScope(target, maDiem) && matchesChainTypeScope(target, maDiem, diemMapping);
    const tb15 = average15DaysAnnualized(entries, isInScope, avgFrom, avgTo);
    const tb15CaoNhat = topDaysAverage(entries, isInScope, avgFrom, avgTo);
    const tonKhoToday = sumStockForScope(stockMap, diemMapping, target.maHang, isInScope);
    return { target, names, supplier, tb15, tb15CaoNhat, tonKhoToday };
  });

  const columns = maHangColumns(buildStockColumnLabels(baseDate, campaign.startDate, stockMap.syncedAt));
  const rows = enriched.map(({ target, names, supplier, tb15, tb15CaoNhat, tonKhoToday }) => {
    const hasHistory = tb15CaoNhat.qty !== null && tb15CaoNhat.qty !== undefined;
    const sanLuongBanDenNgayKM = hasHistory ? computeSanLuongBanDenNgayKM(tb15.qty, baseDate, campaign.startDate) : 0;
    const nen = resolveOrderBaseline(tb15CaoNhat.qty);
    const soLuongDuKienDatHang = computeSoLuongDuKienDatHang(nen, tonKhoToday);
    return {
      maHang: target.maHang,
      tenHang: names.tenHang || target.skuName || null,
      maNcc: supplier.maNcc || null,
      tenNcc: supplier.tenNcc || null,
      phamViSieuThi: describeScopeLabel(target),
      sieuThiLoaiTru: describeScopeExclude(target),
      giaBan: target.giaBan,
      giaKM: target.giaKM,
      schemeKM: target.schemeKM,
      phanTramKM: pctOrNull((target.giaKM === null || target.giaKM === undefined) ? null : target.giaKM - target.giaBan, target.giaBan),
      maHangTangKem: target.maHangTangKem,
      hot: target.hot || null,
      donViSanPham: target.donViSanPham,
      soLuongTB15Ngay: tb15.qty, doanhThuTB15Ngay: tb15.revenue, loiNhuanTB15Ngay: tb15.profit,
      soLuongTB15NgayCaoNhat: tb15CaoNhat.qty, doanhThuTB15NgayCaoNhat: tb15CaoNhat.revenue, loiNhuanTB15NgayCaoNhat: tb15CaoNhat.profit,
      tonKhoToday, sanLuongBanDenNgayKM, soLuongDuKienDatHang
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });

  const tb15Label = `TB ${TOP_DAYS_COUNT} ngày (= tổng ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')} ÷ ${AVERAGE_LOOKBACK_DAYS} × ${TOP_DAYS_COUNT}, tự động)`;
  // "Tổng" (KHÔNG phải "TB") — ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người
  // dùng: đây là TỔNG của 15 ngày doanh số cao nhất (xem topDaysAverage()
  // ở lib/forecastPostCore.js), không phải bình quân/ngày.
  const tb15CaoNhatLabel = `Tổng ${TOP_DAYS_COUNT} ngày cao nhất (chọn ${TOP_DAYS_COUNT} ngày doanh số cao nhất trong ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')}, tự động)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: maHangColumnGroups(tb15Label, tb15CaoNhatLabel),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name}`,
    periodLabel: buildPeriodLabel(baseDate, stockMap.syncedAt)
  };
}

// ============================================================================
// Sheet "Chi tiết theo siêu thị"
// ============================================================================
function pricingColumns(stockLabels) {
  return [
    { key: 'maDiem', label: 'Mã ST' },
    { key: 'tenSieuThi', label: 'Tên ST' },
    // loaiChuoi (bản mới 21/12/2026, SỬA LỖI THẬT — người dùng báo cáo
    // sheet này "không phân biệt Mart/Minimart": số liệu (Giá KM/HOT)
    // ĐÃ ĐÚNG, tách riêng theo đúng phạm vi Mart/Minimart của Target/
    // Pricing (xem expandAllScopePricingRows()/findTargetsForStore()
    // không đổi) — NHƯNG không có CỘT NÀO hiện rõ loại chuỗi của từng
    // dòng, người xem phải tự tra cứu Mã ST mới biết dòng nào Mart/
    // Minimart. Thêm cột hiện thẳng etl.DiemStkMapping.LoaiChuoi của
    // ĐÚNG Mã Điểm dòng đó.
    { key: 'loaiChuoi', label: 'Loại siêu thị' },
    { key: 'maNcc', label: 'Mã NCC' },
    { key: 'tenNcc', label: 'Tên NCC' },
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    { key: 'giaBan', label: 'Giá bán' },
    { key: 'giaKM', label: 'Giá KM' },
    { key: 'schemeKM', label: 'Scheme KM' },
    { key: 'maHangTangKem', label: 'Mã hàng tặng kèm' },
    // hot (bản mới, 17/12/2026, theo yêu cầu người dùng "thêm cột HOT bên
    // sheet chi tiết siêu thị như sheet mã hàng") — TRA LẠI từ Targets
    // theo mã hàng + ĐÚNG phạm vi khớp Mã Điểm của dòng này (xem
    // findTargetsForStore()/targetsByMaHang) — mã hàng CHỈ khai ở
    // Pricing, KHÔNG có Target tương ứng, sẽ hiện trống (chưa khai).
    { key: 'hot', label: 'HOT' },
    // phanTramKM ĐỨNG SAU toàn bộ cột của nhóm "Chỉ tiêu" — SỬA LỖI THẬT
    // (có từ trước bản 12.85, phát hiện cùng lúc qua review độc lập khi
    // sửa sheet "Ma hang" — xem chú thích đầy đủ ở maHangColumns() phía
    // trên) — xếp xen giữa các cột cùng nhóm làm DataTable.jsx:
    // buildGroupedHeader() cắt đôi tiêu đề nhóm "Chỉ tiêu..." thành 2 ô
    // trùng chữ trên web (Excel không lộ vì gộp theo min..max index).
    { key: 'phanTramKM', label: '%KM', format: 'percent' },
    // format: 'truncate' — xem chú thích đầy đủ ở maHangColumns() phía trên
    // (bản mới 19/12/2026, "làm tròn xuống" cho 4 cột TB 15 ngày/Tổng 15
    // ngày cao nhất).
    { key: 'soLuongTB15Ngay', label: 'SL bán', format: 'truncate' },
    { key: 'doanhThuTB15Ngay', label: 'Doanh số', format: 'truncate' },
    // soLuongTB15NgayCaoNhat/doanhThuTB15NgayCaoNhat (bản 12.77, theo yêu
    // cầu người dùng — "Doanh số siêu thị thêm 15 ngày trung bình cao
    // nhất giống trung bình 15 ngày, cũng có 2 cột số lượng và doanh thu")
    // — mirror ĐÚNG 2 cột TB 15 ngày ở trên, KHÔNG có cột Lợi nhuận (sheet
    // này vốn không có khái niệm Lợi nhuận, chỉ có ở sheet "Ma hang").
    { key: 'soLuongTB15NgayCaoNhat', label: 'SL bán', format: 'truncate' },
    { key: 'doanhThuTB15NgayCaoNhat', label: 'Doanh số', format: 'truncate' },
    // 3 cột cuối (bản 12.85, theo yêu cầu người dùng — file mẫu
    // "Demo-Forecast-Post-2-sheet") — KHÔNG thuộc nhóm cột nào (đứng
    // riêng, không merge tiêu đề — xem lib/forecastPostCore.js mục "Tồn
    // kho + Số lượng dự kiến phải đặt hàng" cho đầy đủ công thức).
    { key: 'tonKhoToday', label: stockLabels.tonKhoLabel },
    { key: 'sanLuongBanDenNgayKM', label: stockLabels.sanLuongLabel },
    { key: 'soLuongDuKienDatHang', label: stockLabels.duKienLabel }
  ];
}

function pricingColumnGroups(windowLabel, windowLabelCaoNhat) {
  return [
    { label: 'Chỉ tiêu (nhập tay — trước khi IT cài KM thật lên DSMART16)', color: 'yellow', keys: ['giaBan', 'giaKM', 'schemeKM', 'maHangTangKem', 'hot'] },
    { label: windowLabel, color: 'blue', keys: ['soLuongTB15Ngay', 'doanhThuTB15Ngay'] },
    { label: windowLabelCaoNhat, color: 'gray', keys: ['soLuongTB15NgayCaoNhat', 'doanhThuTB15NgayCaoNhat'] }
  ];
}

// expandAllScopePricingRows — ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người
// dùng: trước đây 1 dòng Pricing khai "Mã ST = ALL (trừ ...)" chỉ sinh ra
// ĐÚNG 1 dòng trong sheet "Chi tiết theo siêu thị" với cột "Mã ST"/"Tên
// ST" hiện literal "ALL"/"Tất cả siêu thị (trừ ...)" — SAI tinh thần "1
// dòng = 1 (mã hàng, siêu thị)" của chính sheet này (xem chú thích đầu
// file lib/forecastPostCore.js — "19 siêu thị bán 200 sản phẩm thì bảng
// chi tiết có 3800 dòng"). Nguyên văn người dùng: "Mã siêu thị phải liệt
// kê ra mã từng siêu thị và tên siêu thị có mã hàng này... Loại trừ là
// không tính các siêu thị loại trừ thôi và số siêu thị còn lại thì bạn
// liệt kê ra (tất cả dựa vào file ánh xạ mã STK)". Bung mỗi dòng Pricing
// có `maDiem=ALL_STORES_SENTINEL` thành N dòng — 1 dòng/Mã Điểm ĐANG HOẠT
// ĐỘNG trong `diemMapping` (= etl.DiemStkMapping, IsActive=1 — "file ánh
// xạ mã STK" người dùng nhắc tới), BỎ các mã nằm trong `maDiemLoaiTru` —
// giữ NGUYÊN giá/KM/scheme của dòng Pricing gốc cho MỌI dòng bung ra (đây
// là 1 CẤU HÌNH giá áp dụng chung, không đổi theo siêu thị), nhưng mỗi
// dòng giờ có `maDiem` CỤ THỂ nên matchesMaDiemFilter()/stkIdsForMaDiem()
// tự tính TB 15 ngày/Tổng 15 ngày cao nhất/Tồn kho TODAY RIÊNG cho ĐÚNG 1
// siêu thị đó (không còn cộng dồn cả chuỗi như dòng "ALL" cũ). Dòng
// Pricing khai sẵn 1 Mã Điểm cụ thể (không phải ALL) giữ nguyên, không đổi.
//
// `diemMapping` RỖNG (SỬA LỖI THẬT phát hiện qua review độc lập — xem
// lib/diemStkMapping.js:loadDiemStkMapping() catch block) — CSDL
// ETL_DIEM_STK đang lỗi/quá tải (đã có log riêng "⚠️ [diemStkMapping]
// Không đọc được...", KHÔNG phải trường hợp hiếm trên hệ thống này) trả
// về Map rỗng thay vì throw — nếu để vòng lặp dưới chạy bình thường, MỌI
// dòng Pricing "ALL" sẽ BIẾN MẤT HOÀN TOÀN (0 dòng) đúng lúc hạ tầng đang
// sự cố, kém hơn HẲN hành vi cũ (vẫn hiện 1 dòng kèm Giá/KM/Scheme, chỉ
// TB15/Tồn kho hiện "—") — GIỮ NGUYÊN dòng gốc (không bung) trong trường
// hợp này để không mất thông tin Giá/KM đã cấu hình.
function expandAllScopePricingRows(pricingRows, diemMapping) {
  const out = [];
  for (const p of pricingRows) {
    if (p.maDiem !== ALL_STORES_SENTINEL || !diemMapping.size) {
      // Loại Kho VÔ ĐIỀU KIỆN (SỬA LỖI THẬT phát hiện 21/12/2026, qua
      // review độc lập khi thêm cột "Loại chuỗi" ở sheet "Chi tiết theo
      // siêu thị" — cột mới làm LỘ RÕ 1 lỗ hổng CÓ TỪ TRƯỚC: dòng
      // Pricing khai THẲNG 1 Mã Điểm cụ thể (không phải "All") CHƯA BAO
      // GIỜ bị lọc theo loại chuỗi ở bước này — nhánh "bung ALL" ngay
      // dưới ĐÃ loại Kho đúng qua matchesChainTypeScope(), nhưng nhánh
      // "giữ nguyên dòng khai sẵn 1 điểm cụ thể" này thì KHÔNG — nếu
      // admin lỡ gõ thẳng mã 1 Mã Điểm loại KHO vào "Mã ST", dòng đó vẫn
      // lọt qua nguyên vẹn vào báo cáo (Giá/KM/Scheme vẫn hiện, dù TB15/
      // doanh số tính ra 0/trống vì isInScope() ở runForecastPostPricing()
      // đã lọc đúng) — VI PHẠM quy định CLAUDE.md "mọi báo cáo PHẢI LOẠI
      // TRỪ Kho" (Forecast Post không nằm trong ngoại lệ duy nhất "Báo
      // cáo tổng hợp doanh thu siêu thị"). ĐÍNH CHÍNH qua review độc lập:
      // điều kiện ngoài là OR (`p.maDiem !== ALL_STORES_SENTINEL ||
      // !diemMapping.size`) — nhánh này CŨNG chạy khi `diemMapping` RỖNG
      // (hạ tầng lỗi, maDiem có thể vẫn là 'ALL' thô) — lúc đó
      // `diemMapping.get(...)` trả `undefined`, `info &&` bên dưới tự
      // bảo vệ (bỏ qua lọc Kho, giữ nguyên dòng — mirror tinh thần "best
      // effort khi hạ tầng lỗi" đã dùng ở findTargetsForStore()) — KHÔNG
      // được bỏ `info &&` dù `p.maDiem !== ALL_STORES_SENTINEL` (chỉ
      // đúng 1 nửa điều kiện OR) có vẻ đảm bảo `diemMapping` luôn tra
      // được.
      const info = diemMapping.get(p.maDiem);
      if (info && (info.loaiChuoi || '').toUpperCase() === 'KHO') continue;
      out.push(p);
      continue;
    }
    for (const maDiem of diemMapping.keys()) {
      if (p.maDiemLoaiTru && p.maDiemLoaiTru.has(maDiem)) continue;
      // matchesChainTypeScope() (bản mới 16/12/2026) — KHÔNG bung ra dòng
      // nào cho Kho (LUÔN) hoặc cho Mã Điểm bị lọc bởi "Áp dụng
      // Mart/Minimart" (nếu có điền) — tránh sinh ra hàng loạt dòng
      // "—" vô nghĩa trong sheet, mirror ĐÚNG tinh thần loại trừ qua
      // maDiemLoaiTru ở trên (loại NGAY từ bước bung, không chỉ lọc ở
      // isInScope khi tính TB15 — xem chú thích đầy đủ ở
      // lib/forecastPostCore.js:matchesChainTypeScope()).
      if (!matchesChainTypeScope(p, maDiem, diemMapping)) continue;
      out.push({ ...p, maDiem });
    }
  }
  return out;
}

// findTargetsForStore (bản mới 21/12/2026, SỬA LỖI THẬT — thay cho
// hotByMaHang/skuNameByMaHang 1-mã-hàng-1-giá-trị cũ, xem chú thích đầy
// đủ ở targetsByMaHang trong loadForecastPostData()) — 1 mã hàng CÓ THỂ
// có NHIỀU dòng Target khác PHẠM VI (vd 1 dòng chỉ Mart, 1 dòng chỉ
// Minimart, mỗi dòng Giá/HOT RIÊNG) — tra ĐÚNG dòng Target có phạm vi
// KHỚP với ĐÚNG Mã Điểm của dòng Pricing đang xét (mirror ĐÚNG cách
// `isInScope`/matchesScope() đã dùng ở runForecastPostMaHang()), KHÔNG
// lấy đại 1 dòng bất kỳ. Mã hàng CÓ NHIỀU dòng Target CÙNG khớp 1 Mã
// Điểm -> trả đủ theo thứ tự `ORDER BY MaHang, Id` (ổn định giữa các lần chạy), findTargetsForPricing() bên dưới chọn tiếp.
// matchesMartMinimartForDisplay — mirror ĐÚNG phần "Áp dụng Mart/Minimart"
// của matchesChainTypeScope() (lib/forecastPostCore.js) NHƯNG KHÔNG áp
// dụng lớp loại trừ Kho VÔ ĐIỀU KIỆN của hàm đó (SỬA LỖI THẬT qua review
// độc lập) — hàm gốc dùng cho TÍNH TOÁN chỉ số (TB15/doanh thu/tồn kho ở
// runForecastPostMaHang()/runForecastPostPricing()), ở đó Kho LUÔN phải
// loại dù Target có giới hạn Mart/Minimart hay không (đúng quy định
// CLAUDE.md — Kho không phải điểm bán lẻ, không được tính vào BẤT KỲ
// báo cáo nào xếp hạng/tổng hợp theo siêu thị). Ở ĐÂY
// (findTargetsForStore(), chỉ TRA CỨU HIỂN THỊ HOT/Tên hàng cho 1 dòng
// Pricing admin ĐÃ CHỦ ĐỘNG khai, kể cả ở 1 Mã Điểm Kho) — loại Kho vô
// điều kiện là SAI: 1 Target KHÔNG hề giới hạn Mart/Minimart (để trống
// cả 2 ô) vẫn phải hiện đúng HOT/Tên hàng cho dòng Pricing của Kho đó.
// CHỈ loại khi Target THẬT SỰ giới hạn Mart/Minimart (engaged) — lúc đó
// Kho tự nhiên KHÔNG khớp MART lẫn MINIMART nên vẫn bị loại, giống Y HỆT
// hàm gốc. NGOẠI LỆ NÀY KHÔNG VI PHẠM quy định CLAUDE.md nói trên: quy
// định đó nhằm tránh Kho làm SAI LỆCH SỐ LIỆU tổng hợp/xếp hạng (TB15,
// doanh số, tồn kho) — các phép tính đó vẫn dùng ĐÚNG matchesChainTypeScope()
// KHÔNG ĐỔI (loại Kho vô điều kiện, xem các `isInScope` closure ở
// runForecastPostMaHang()/runForecastPostPricing() bên dưới). Hàm này
// CHỈ ảnh hưởng 1 Ô VĂN BẢN tĩnh (HOT/Tên hàng) của 1 dòng Pricing đã
// tồn tại sẵn — không tạo ra, không cộng dồn, không xếp hạng số liệu
// nào của Kho.
function matchesMartMinimartForDisplay(target, maDiem, diemMapping) {
  const engaged = target.apDungMart || target.apDungMinimart;
  if (!engaged) return true;
  const info = diemMapping ? diemMapping.get(maDiem) : null;
  const loaiChuoi = info ? (info.loaiChuoi || '').toUpperCase() : '';
  if (loaiChuoi === 'MART') return target.apDungMart && !target.maDiemLoaiTruMart.has(maDiem);
  if (loaiChuoi === 'MINIMART') return target.apDungMinimart && !target.maDiemLoaiTruMinimart.has(maDiem);
  return false;
}

// Các dòng Target ứng với 1 dòng giá (bản 14.79): 1 mã + 1 siêu thị có thể có nhiều dòng Target (mã tạm "Hàng mới" dùng cho nhiều
// mặt hàng, 1 mã bán cả lon lẫn thùng), nên chọn dòng cùng Giá bán + Giá KM, rồi cùng Scheme + mã tặng kèm.
// Mã chưa có tên trên hệ thống thì tên lấy ở Target: nhiều mặt hàng cùng giá thì mỗi mặt hàng 1 dòng báo cáo; không khớp giá mà có
// nhiều tên khác nhau thì trả null, không đoán tên.
// samePriceRows: mọi dòng giá cùng mã, cùng siêu thị, cùng giá, xét chung 1 lần để mỗi dòng giá và mỗi mặt hàng đều hiện, không nhân
// thành số dòng giá x số mặt hàng: khớp scheme trước, còn lại ghép lần lượt, dòng giá cuối nhận hết các mặt hàng dư.
// Trả Map: dòng giá -> mảng Target (null: không rõ tên).
const pricingText = (v) => String(v ?? '').trim().toUpperCase();
const pricingKey = (p) => [p.maHang, p.maDiem, p.giaBan, p.giaKM].map(pricingText).join('|');
function findTargetsForPricing(targetsByMaHang, samePriceRows, diemMapping, hasSystemName) {
  const [{ maHang, maDiem }] = samePriceRows;
  const inScope = findTargetsForStore(targetsByMaHang, maHang, maDiem, diemMapping);
  const same = (list, p, fields) => list.filter(t => fields.every(f => pricingText(t[f]) === pricingText(p[f])));
  const samePrice = same(inScope, samePriceRows[0], ['giaBan', 'giaKM']);
  const sameScheme = (p, list) => same(list, p, ['schemeKM', 'maHangTangKem']);
  if (hasSystemName) return new Map(samePriceRows.map(p => [p, [sameScheme(p, samePrice)[0] || samePrice[0] || inScope[0] || null]]));
  // Mỗi mặt hàng 1 dòng: bỏ dòng trùng tên, bỏ dòng không có tên khi đã có dòng có tên.
  const products = (list) => {
    const named = list.filter(t => pricingText(t.skuName));
    return named.filter((t, i) => named.findIndex(x => pricingText(x.skuName) === pricingText(t.skuName)) === i);
  };
  const names = products(samePrice);
  if (!names.length) {
    const all = products(inScope);
    const only = samePrice[0] || (all.length > 1 ? null : all[0] || inScope[0] || null);
    return new Map(samePriceRows.map(p => [p, [only]]));
  }
  if (names.length === 1) return new Map(samePriceRows.map(p => [p, [sameScheme(p, samePrice)[0] || names[0]]]));

  const out = new Map();
  const used = new Set();
  for (const p of samePriceRows) {
    const found = products(sameScheme(p, samePrice));
    if (found.length !== 1) continue;
    used.add(pricingText(found[0].skuName));
    out.set(p, found);
  }
  const restNames = names.filter(t => !used.has(pricingText(t.skuName)));
  const restRows = samePriceRows.filter(p => !out.has(p));
  restRows.forEach((p, i) => {
    const isLast = i === restRows.length - 1;
    const list = isLast ? restNames.slice(i) : restNames.slice(i, i + 1);
    out.set(p, list.length ? list : [null]);
  });
  // Mọi dòng giá đã khớp scheme mà vẫn còn mặt hàng chưa hiện: cho hiện cùng dòng giá cuối, vì cùng giá.
  if (!restRows.length && restNames.length) out.get(samePriceRows[samePriceRows.length - 1]).push(...restNames);
  return out;
}

function findTargetsForStore(targetsByMaHang, maHang, maDiem, diemMapping) {
  const candidates = targetsByMaHang.get(maHang);
  if (!candidates) return [];
  // maDiem vẫn là sentinel 'ALL' THÔ (SỬA LỖI THẬT qua review độc lập) —
  // KHÔNG phải 1 Mã Điểm cụ thể — xảy ra khi `etl.DiemStkMapping` lỗi/rỗng
  // lúc chạy báo cáo (xem chú thích đầy đủ ở expandAllScopePricingRows()):
  // dòng Pricing "ALL" KHÔNG bung được thành từng Mã Điểm thật, giữ nguyên
  // maDiem='ALL' — KHÔNG tra được loaiChuoi của 1 sentinel không phải Mã
  // Điểm thật, NÊN CŨNG KHÔNG lọc được theo scope cụ thể của Target (SỬA
  // LỖI THẬT qua review độc lập vòng 10 — bản TRƯỚC vẫn gọi
  // `matchesScope(t, 'ALL')`, nhưng hàm đó kiểm tra
  // `target.maDiemApDung.has('ALL')`: CHỈ \`true\` khi Target chính nó
  // KHÔNG giới hạn phạm vi (apDung='All' sentinel); 1 Target giới hạn
  // đúng 1 vài Mã Điểm cụ thể (Set các mã thật, không chứa chuỗi 'ALL')
  // sẽ LUÔN khớp `false` — khiến HOT/Tên hàng biến mất đúng lúc hạ tầng
  // sự cố, ngược hẳn mục đích hàm này sinh ra). TRẢ MỌI dòng
  // khớp maHang (đã lọc sẵn ở `candidates = targetsByMaHang.get(maHang)`
  // phía trên, theo thứ tự `ORDER BY MaHang, Id` ỔN ĐỊNH của
  // loadTargets()) — KHÔNG lọc thêm theo scope/Mart/Minimart trong đúng
  // cửa sổ hạ tầng đang lỗi này, mirror tinh thần "KHÔNG mất thông tin đã
  // cấu hình" của expandAllScopePricingRows(). LƯU Ý (giới hạn đã biết,
  // chấp nhận được — chỉ xảy ra trong ĐÚNG cửa sổ hạ tầng lỗi này): nếu 1
  // Mã hàng có NHIỀU dòng Target khác phạm vi (vd 1 dòng chỉ Mart, 1 dòng
  // chỉ Minimart, hoặc khác Mã Điểm cụ thể), ở đây KHÔNG thể phân biệt
  // được dòng nào đúng cho đúng siêu thị đó (vì chính maDiem cũng chưa
  // xác định được) — luôn lấy dòng ĐẦU TIÊN, có thể SAI phạm vi với 1 số
  // siêu thị — chấp nhận đánh đổi này để "hiện thông tin tạm, có thể
  // chưa chuẩn" còn hơn "mất trắng thông tin", đúng tinh thần "best
  // effort khi hạ tầng lỗi" đã áp dụng ở expandAllScopePricingRows().
  if (maDiem === ALL_STORES_SENTINEL) return candidates;
  return candidates.filter((t) => matchesScope(t, maDiem) && matchesMartMinimartForDisplay(t, maDiem, diemMapping));
}

async function runForecastPostPricing(definition, filterValues, pagination) {
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const { campaignId, baseDate, campaign: loadedCampaign } = await resolveCampaignAndBaseDate(filterValues);
  const data = await loadForecastPostDataCached(campaignId, baseDate, loadedCampaign, requestCache, await loadStoreScope(filterValues));
  const { campaign, pricing, avgFrom, avgTo, dailyByMaHang, namesByMaHang, supplierByMaHang, targetsByMaHang, tenSieuThi, diemMapping } = data;
  const expandedPricing = expandAllScopePricingRows(pricing, diemMapping);

  // Tính avg/avgCaoNhat + Tồn kho TODAY cho TỪNG dòng Pricing ĐÃ BUNG
  // (expandedPricing — mỗi dòng giờ luôn là 1 Mã Điểm cụ thể).
  const dwhPool = await getHeavyDwhPool();
  const neededMaHang = [...new Set(expandedPricing.map(p => p.maHang))];
  const stockMap = await fetchStockMapCached(dwhPool, diemMapping, neededMaHang, requestCache);
  const samePriceRows = new Map();
  for (const p of expandedPricing) {
    const key = pricingKey(p);
    if (!samePriceRows.has(key)) samePriceRows.set(key, []);
    samePriceRows.get(key).push(p);
  }
  const matchedTargets = new Map([...samePriceRows.values()].flatMap(list => (
    [...findTargetsForPricing(targetsByMaHang, list, diemMapping, !!(namesByMaHang.get(list[0].maHang) || {}).tenHang)]
  )));
  const enriched = expandedPricing.flatMap((p) => {
    const entries = dailyByMaHang.get(p.maHang) || new Map();
    const names = namesByMaHang.get(p.maHang) || {};
    const supplier = supplierByMaHang.get(p.maHang) || {};
    // matchesChainTypeScope() (bản mới 16/12/2026) — mirror ĐÚNG
    // runForecastPostMaHang() ở trên (xem chú thích đầy đủ ở
    // lib/forecastPostCore.js) — với dòng ĐÃ BUNG (maDiem cụ thể), vế này
    // chủ yếu là lớp bảo vệ THỨ 2 (expandAllScopePricingRows() đã lọc từ
    // bước bung), vẫn cần giữ cho dòng "ALL" fallback khi diemMapping rỗng.
    const isInScope = (maDiem) => matchesMaDiemFilter(p.maDiem, p.maDiemLoaiTru, maDiem) && matchesChainTypeScope(p, maDiem, diemMapping);
    const avg = average15DaysAnnualized(entries, isInScope, avgFrom, avgTo);
    const avgCaoNhat = topDaysAverage(entries, isInScope, avgFrom, avgTo);
    const tonKhoToday = sumStockForPricingRow(stockMap, diemMapping, p.maDiem, p.maHang, p.maDiemLoaiTru);
    return matchedTargets.get(p)
      .map(matchedTarget => ({ p, names, supplier, matchedTarget, avg, avgCaoNhat, tonKhoToday }));
  });

  // Ghép đủ dữ liệu từng dòng + tính 3 cột cuối.
  const columns = pricingColumns(buildStockColumnLabels(baseDate, campaign.startDate, stockMap.syncedAt));
  const rows = enriched.map(({ p, names, supplier, matchedTarget, avg, avgCaoNhat, tonKhoToday }) => {
    const hasHistory = avgCaoNhat.qty !== null && avgCaoNhat.qty !== undefined;
    // Chưa có lịch sử bán -> không có mức bán tự nhiên nào để chiếu
    // trước ngày KM, coi "Sản lượng bán đến ngày KM" = 0 (KHÔNG để trống
    // — khác avg.qty/avgCaoNhat.qty vẫn giữ nguyên `null`="—" ở 2 nhóm
    // TB 15 ngày phía trên, đúng quy ước "chưa có dữ liệu" của 2 cột đó).
    const sanLuongBanDenNgayKM = hasHistory ? computeSanLuongBanDenNgayKM(avg.qty, baseDate, campaign.startDate) : 0;
    const nen = resolveOrderBaseline(avgCaoNhat.qty);
    // computeSoLuongDuKienDatHang() (ĐÍNH CHÍNH 16/12/2026) — KHÔNG còn
    // nhận sanLuongBanDenNgayKM (xem chú thích đầy đủ ở
    // lib/forecastPostCore.js) — cột "Sản lượng bán đến ngày khuyến mại"
    // VẪN hiển thị riêng như cũ, chỉ không còn là input của công thức này.
    const soLuongDuKienDatHang = computeSoLuongDuKienDatHang(nen, tonKhoToday);
    // loaiChuoi — xem chú thích đầy đủ ở pricingColumns() phía trên.
    // p.maDiem vẫn có thể là sentinel 'ALL' THÔ (hạ tầng diemMapping lỗi/
    // rỗng, xem expandAllScopePricingRows()) — không tra được loại chuỗi
    // của 1 sentinel không phải Mã Điểm thật, hiện "—".
    const diemInfo = p.maDiem !== ALL_STORES_SENTINEL ? diemMapping.get(p.maDiem) : null;
    // "(chưa khai)" khi maDiem THẬT (không phải sentinel 'ALL') nhưng
    // KHÔNG tra được trong diemMapping (SỬA LỖI THẬT qua review độc lập)
    // — mirror ĐÚNG tiện để phân biệt với "—" của nhánh maDiem='ALL' (hạ
    // tầng lỗi, không áp dụng khái niệm loại chuỗi) ngay bên trên — khác
    // nhau, KHÔNG dùng chung 1 ký hiệu "—" dễ gây hiểu nhầm giống nhau,
    // mirror ĐÚNG tinh thần "<mã> (chưa khai tên)" đã dùng ở tenSieuThi().
    const loaiChuoi = p.maDiem === ALL_STORES_SENTINEL
      ? '—'
      : (diemInfo ? (LOAI_LABEL[(diemInfo.loaiChuoi || '').toUpperCase()] || diemInfo.loaiChuoi || '(chưa khai)') : '(chưa khai)');
    return {
      maDiem: p.maDiem,
      tenSieuThi: tenSieuThi(p.maDiem, p.maDiemLoaiTru),
      loaiChuoi,
      maNcc: supplier.maNcc || null,
      tenNcc: supplier.tenNcc || null,
      maHang: p.maHang,
      // SỬA (theo yêu cầu người dùng 17/12/2026, phát hiện lỗi thật — gửi
      // kèm file Excel thật cho thấy cột "Mã hàng"/"Tên hàng" GIỐNG HỆT
      // nhau) — TRƯỚC ĐÂY fallback CUỐI là `p.maHang` (mã hàng thô, hiện
      // Y HỆT 1 Tên hàng thật, không ai nhận ra đây là CHƯA tra được tên)
      // — ĐỔI 2 CHỖ: (1) thêm fallback TRUNG GIAN `matchedTarget.skuName`
      // (Tên hàng admin tự khai ở ĐÚNG dòng Target khớp phạm vi, mirror
      // ĐÚNG chuỗi fallback đã dùng ở sheet "Ma hang" — xem `tenHang:
      // names.tenHang || target.skuName || null` phía trên) cho mã hàng CÓ
      // Target nhưng CHƯA có doanh thu bán trong kỳ quét; (2) fallback CUỐI
      // (mã hàng CHỈ có ở Pricing,
      // không có Target nào, và CHƯA từng bán) đổi sang đúng câu người
      // dùng yêu cầu "Không có tên hàng trên hệ thống" (KHÔNG lặp lại mã
      // hàng — cột "Mã hàng" ngay bên cạnh đã hiện mã rồi).
      tenHang: names.tenHang || (matchedTarget && matchedTarget.skuName) || 'Không có tên hàng trên hệ thống',
      giaBan: p.giaBan,
      giaKM: p.giaKM,
      schemeKM: p.schemeKM,
      phanTramKM: pctOrNull((p.giaKM === null || p.giaKM === undefined) ? null : p.giaKM - p.giaBan, p.giaBan),
      maHangTangKem: p.maHangTangKem,
      hot: (matchedTarget && matchedTarget.hot) || null,
      soLuongTB15Ngay: avg.qty,
      doanhThuTB15Ngay: avg.revenue,
      soLuongTB15NgayCaoNhat: avgCaoNhat.qty,
      doanhThuTB15NgayCaoNhat: avgCaoNhat.revenue,
      tonKhoToday,
      sanLuongBanDenNgayKM,
      soLuongDuKienDatHang
    };
  });

  rows.sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi') || a.maDiem.localeCompare(b.maDiem, 'vi'));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });

  const windowLabel = `TB ${TOP_DAYS_COUNT} ngày (= tổng ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')} ÷ ${AVERAGE_LOOKBACK_DAYS} × ${TOP_DAYS_COUNT}, tự động)`;
  // "Tổng" (KHÔNG phải "TB") — ĐÍNH CHÍNH 16/12/2026, xem chú thích ở
  // runForecastPostMaHang() phía trên.
  const windowLabelCaoNhat = `Tổng ${TOP_DAYS_COUNT} ngày cao nhất (chọn ${TOP_DAYS_COUNT} ngày doanh số cao nhất trong ${AVERAGE_LOOKBACK_DAYS} ngày trước ${formatDateVN(baseDate, '/')}, tự động)`;

  return {
    columns,
    rows: cappedRows,
    warnings,
    columnGroups: pricingColumnGroups(windowLabel, windowLabelCaoNhat),
    displayTitle: `Báo cáo Forecast Post — Chiến dịch: ${campaign.name} — Chi tiết theo siêu thị`,
    periodLabel: buildPeriodLabel(baseDate, stockMap.syncedAt)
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
  const pool = await getHeavyDwhPool();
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
