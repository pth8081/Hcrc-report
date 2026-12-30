// lib/truyXuatHangHoaRunner.js — Báo cáo MỚI "Báo cáo truy xuất hàng hoá"
// (bc-truy-xuat-hang-hoa, SourceType='truyXuatHangHoa', theo yêu cầu người
// dùng 17/12/2026, phòng MKT): với 1 danh sách MÃ HÀNG MKT tự khai (xem
// lib/truyXuatHangHoaTargets.js — etl.TruyXuatHangHoaTargets, quản lý qua
// etl-admin), truy ngược lại TỪNG BILL đã bán lẻ đúng mã hàng đó — mua ở
// đâu (siêu thị), giá trị bill, khách hàng nào (Thẻ/App/vãng lai), ngành
// hàng, NCC nào.
//
// 3 sheet (ĐÚNG xác nhận người dùng):
//   1. "Ma hang theo doi" — danh sách mã hàng đang theo dõi + Mã/Tên NCC +
//      Tên hàng/Ngành hàng (tra TỰ ĐỘNG, KHÔNG lưu trong watchlist — tránh
//      2 nguồn sự thật, xem lib/truyXuatHangHoaTargets.js).
//   2. "Chi tiet truy xuat" — 1 dòng/(bill, mã hàng), lọc theo dải ngày
//      [from,to] người dùng chọn (mặc định HÔM NAY nếu bỏ trống, ĐÚNG quy
//      ước resolveRequestedRange() — KHÁC quy ước "bỏ trống = không lọc"
//      của directDb thường, vì đây là domain BILL-LEVEL không giới hạn độ
//      lớn theo thời gian như Forecast Post/Top 200 Sale).
//   3. "Top khach theo ma hang" — gộp Sheet 2 theo (Mã hàng, Mã thẻ), loại
//      KHÁCH VÃNG LAI (không có CardId) — sắp xếp theo Mã hàng rồi Doanh
//      thu giảm dần TRONG ĐÚNG mã hàng đó, KHÔNG cộng dồn nhiều mã hàng
//      cho 1 khách hàng (xác nhận người dùng — cộng dồn sẽ không ra được
//      đúng 1 Ngành hàng/NCC cho dòng đó).
//
// Nguồn dữ liệu (TÁI SỬ DỤNG, KHÔNG tạo helper mới):
//   - Bill-level: domain `truy_xuat_hang_hoa` (MỚI, xem "deploy/VIEW
//     DSMART16 (trung tâm)/Thiết lập VIEW Truy xuất hàng hoá - Chi tiết
//     bán lẻ (Script A+B, DSMART16 + DSMART16_EOM).sql" +
//     etl/sources/truyXuatHangHoa.js) — Dimensions.STK_ID/MaHang/
//     MaHangHienThi/TenHang/MaNganhHang/TenNganhHang/SoBill/TransCode/
//     CardId, Measures.SoLuong/GiaTri. EntityCode (=MaThucThe) đã DUY NHẤT
//     theo (STK_ID,SKU_ID,ngày,TRANS_NUM,CardId) VÀ cùng 1 SourceSystem
//     cho CẢ job Live lẫn Lịch sử (EOM) -> KHÔNG cần khử trùng theo
//     SyncedAt như domain `doanhthu_sku_nganhhang` (UNIQUE constraint của
//     dwh.ReportFacts tự đảm bảo 1 bill-line chỉ có ĐÚNG 1 dòng).
//   - Siêu thị: etl.DiemStkMapping (lib/diemStkMapping.js:buildStkIdLookup()).
//   - Mã/Tên NCC: domain `nhaphang_sku_nganhhang` (lib/supplierLookup.js,
//     ĐÃ dùng cho Forecast Post/bc-canh-bao-ton).
//   - Khách hàng (CustId/Tên/SĐT): domain `the_khach_hang`
//     (lib/customerLookup.js, ĐÃ dùng cho Chân dung khách hàng).
//   - Đã dùng App chưa: domain `the_su_dung_app` (Loyalty_SYNC,
//     lib/customerProfileCore.js:loadAppUsageFlagByCardIds(), ĐÃ dùng cho
//     Chân dung khách hàng).
//
// BÁO CÁO CHỨA DỮ LIỆU KHÁCH HÀNG CÁ NHÂN (CardId/CustId/Tên/SĐT) — theo
// CLAUDE.md "Mọi domain MỚI có dữ liệu KHÁCH HÀNG CÁ NHÂN PHẢI thêm NGAY
// vào PII_EXCLUDED_DOMAINS" — xem lib/aiReportKnowledge.js. Đồng thời báo
// cáo này KHÔNG được cấp quyền mặc định cho bất kỳ vai trò nào khi seed
// (xem scripts/seedTruyXuatHangHoaReport.js) — admin tự cấp quyền xem cho
// đúng người cần, giống "Chân dung khách hàng"/"Báo cáo thẻ khách hàng".
const { sql } = require('../db');
const { getHeavyDwhPool } = require('./heavyDwhPool');
const { resolveRequestedRange } = require('./compositeReportRunner');
const { vietnamTodayISO } = require('./doanhThuTongHopHcrcRunner');
const { loadDiemStkMapping, buildStkIdLookup, buildKhoStkIdSet } = require('./diemStkMapping');
const { loadStoreScope } = require('./storeScope');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadAppUsageFlagByCardIds } = require('./customerProfileCore');
const { fetchSupplierInfoByMaHang } = require('./supplierLookup');
const { loadTruyXuatHangHoaTargets } = require('./truyXuatHangHoaTargets');
const { assignSttIfPresent, applyDisplayCap, sumNumericField, REPORT_ROW_SAFETY_CAP: SAFETY_CAP } = require('./reportCellFormat');
const { withRequestCache } = require('./reportHeavyDataCache');
const { nowLabelVN } = require('./reportTitleDate');

const TITLE = 'Báo cáo truy xuất hàng hoá';
const DOMAIN = 'truy_xuat_hang_hoa';

// formatDateVN — BẢN COPY CỤC BỘ (không import lib/reportTitleDate.js) —
// ĐÚNG lý do/quy ước đã giải thích ở lib/compositeReportRunner.js (tránh
// vòng lặp require) và lib/top200SaleRunner.js (file khác ĐANG dùng đúng
// quy ước này).
function formatDateVN(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}/${m}/${y}`;
}

function buildPeriodLabel(from, to) {
  return from === to ? `Dữ liệu ngày ${formatDateVN(from)}` : `Dữ liệu từ ${formatDateVN(from)} đến ${formatDateVN(to)}`;
}

function deriveLoaiGiaoDich(transCode) {
  return String(transCode) === '222' ? 'Trả hàng bán lẻ' : 'Bán lẻ';
}

function deriveLoaiKhach(cardId, appUsageMap) {
  if (!cardId) return 'Khách vãng lai';
  return appUsageMap.get(cardId) ? 'Khách lẻ — App' : 'Khách lẻ — Thẻ';
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

// toSelectedSet(filterValues, field) -> Set<string> các giá trị người
// dùng đã chọn ở bộ lọc multiSelect "Mã hàng"/"Mã NCC" (bản 14.23), hoặc
// null nếu KHÔNG chọn gì (= không lọc, giữ ĐÚNG quy ước multiSelect
// "bỏ trống = tất cả" dùng chung toàn hệ thống).
function toSelectedSet(filterValues, field) {
  const raw = filterValues && filterValues[field];
  if (!Array.isArray(raw) || !raw.length) return null;
  const set = new Set(raw.map(v => String(v).trim()).filter(Boolean));
  return set.size ? set : null;
}

// filterTargetMaHangList(targets, filterValues) -> mảng mã hàng đã lọc
// theo bộ lọc "Mã hàng" (bỏ trống = toàn bộ watchlist) — DÙNG CHUNG cho
// Sheet 2/3 (narrow TRƯỚC khi quét bill-level, giảm tải SQL thay vì lọc
// sau khi đã kéo về hết). filterValues GIỐNG HỆT nhau giữa 2 lần gọi
// Sheet 2/3 trong CÙNG 1 request (xem routes/reports.js:
// POST /:reportId/export-sheets — baseFilters dựng 1 LẦN, dùng lại cho
// MỌI sheet), nên kết quả hàm này cũng GIỐNG HỆT -> loadSharedEnrichedRows()
// vẫn cache-hit đúng theo key `enriched:${from}:${to}` hiện có, KHÔNG cần
// đổi key cache theo danh sách mã hàng.
function filterTargetMaHangList(targets, filterValues) {
  const maHangSet = toSelectedSet(filterValues, 'maHang');
  const list = maHangSet ? targets.filter(t => maHangSet.has(String(t.maHang).trim())) : targets;
  return list.map(t => t.maHang);
}

const SKU_BATCH_SIZE = 200;

// fetchLatestSkuCatalogInfo(pool, maHangList) -> Map<maHangHienThi,
// {tenHang, maNganhHang, tenNganhHang}> — lấy Tên hàng/Ngành hàng từ
// DÒNG GẦN NHẤT (EventDate mới nhất) của ĐÚNG domain `truy_xuat_hang_hoa`
// cho mỗi mã hàng — dùng cho Sheet 1 (hiện được dù KHÔNG chạy Sheet 2/3).
// Mã hàng MỚI thêm vào watchlist, CHƯA từng có bill nào đồng bộ -> KHÔNG
// có trong Map, nơi gọi tự hiện "—" (KHÔNG suy đoán/bịa tên).
async function fetchLatestSkuCatalogInfo(pool, maHangList) {
  const map = new Map();
  const clean = [...new Set(maHangList.map(v => String(v || '').trim()).filter(Boolean))];
  if (!clean.length) return map;

  for (const batch of chunk(clean, SKU_BATCH_SIZE)) {
    const request = pool.request().input('domain', sql.VarChar(50), DOMAIN);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const inClause = placeholders.join(',');
    const result = await request.query(`
      SELECT x.MaHangHienThi, f.Dimensions
      FROM (
        SELECT Id, MaHangHienThi, ROW_NUMBER() OVER (PARTITION BY MaHangHienThi ORDER BY EventDate DESC, Id DESC) AS rn
        FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND MaHangHienThi IN (${inClause})
      ) x JOIN dwh.ReportFacts f ON f.Id = x.Id
      WHERE x.rn = 1
    `);
    for (const row of result.recordset) {
      const key = String(row.MaHangHienThi || '').trim();
      const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
      map.set(key, {
        tenHang: dims.TenHang || null,
        maNganhHang: dims.MaNganhHang || null,
        tenNganhHang: dims.TenNganhHang || null
      });
    }
  }
  return map;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_IMPORT_MS = 3 * DAY_MS;
const listCodes = (codes) => `${codes.slice(0, 5).join(', ')}${codes.length > 5 ? '...' : ''}`;

// Câu nhắc cho mã chưa có bill nào trong kho dữ liệu (bản 16.1): mã mới thêm phải chờ hệ thống lấy xong bill cũ, không phải "chưa từng bán".
function noBillWarning(maHangList, catalogInfo) {
  const missing = maHangList.map(v => String(v || '').trim()).filter(code => code && !catalogInfo.has(code));
  if (!missing.length) return null;
  return `${missing.length}/${maHangList.length} mã hàng chưa có bill bán lẻ nào trong hệ thống báo cáo (${listCodes(missing)}). Mã mới thêm thì chờ hệ thống lấy xong bill cũ, có thể mất vài giờ. Đã chờ qua đêm mà vẫn còn câu này thì mã chưa từng bán lẻ, hoặc báo IT kiểm tra job "Truy xuất hàng hoá - Lịch sử".`;
}

// Mã vừa nhập danh sách mà bill cũ chưa lấy xong. Hệ thống lấy năm gần nhất trước rồi lùi dần về năm cũ (bản 16.5), nên bill cũ nhất đang có cho biết đã lấy
// tới đâu. Xét chung các mã nhập cùng 1 lần (cùng phút) để mã bán chậm không gây nhắc sai. Trả về { text: câu nhắc trên web, short: ghi trên tiêu đề file }.
async function stillLoading(pool, targets, from) {
  const monthStart = `${vietnamTodayISO().slice(0, 7)}-01`;
  if (from >= monthStart) return null;
  const batches = new Map(); // phút nhập -> [mã hàng]
  for (const t of targets) {
    const at = t.importedAt ? new Date(t.importedAt).getTime() : 0;
    if (Date.now() - at >= RECENT_IMPORT_MS) continue;
    const minute = Math.floor(at / 60000);
    if (!batches.has(minute)) batches.set(minute, []);
    batches.get(minute).push(String(t.maHang).trim());
  }
  if (!batches.size) return null;
  const oldest = new Map();
  for (const batch of chunk([...batches.values()].flat(), SKU_BATCH_SIZE)) {
    const request = pool.request().input('domain', sql.VarChar(50), DOMAIN).input('monthStart', sql.Date, monthStart);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaHangHienThi, CONVERT(CHAR(10), MIN(EventDate), 120) AS Ngay FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND MaHangHienThi IN (${placeholders.join(',')}) AND EventDate < @monthStart
      GROUP BY MaHangHienThi
    `);
    for (const row of result.recordset) oldest.set(String(row.MaHangHienThi || '').trim(), row.Ngay);
  }
  const waiting = 'Hệ thống lấy năm gần nhất trước rồi lùi dần về năm cũ, có thể mất vài chục phút tới vài giờ: xem lại báo cáo sau.';
  const none = [...batches.values()].flat().filter(code => !oldest.has(code));
  if (none.length) {
    return {
      text: `${none.length} mã hàng vừa nhập danh sách trong 3 ngày qua chưa có bill của các tháng đã qua (${listCodes(none)}). ${waiting}`,
      short: `Lưu ý: ${none.length} mã mới chưa có bill các tháng đã qua`
    };
  }
  const loadedFrom = [...batches.values()].map(codes => ({ codes, day: codes.map(code => oldest.get(code)).sort()[0] }));
  const late = loadedFrom.filter(b => Date.parse(b.day) - Date.parse(from) > 14 * DAY_MS);
  if (!late.length) return null;
  const count = late.reduce((n, b) => n + b.codes.length, 0);
  const day = formatDateVN(late.map(b => b.day).sort().pop());
  return {
    text: `${count} mã hàng vừa nhập danh sách trong 3 ngày qua mới có bill từ ${day} tới nay, số trước ngày đó có thể còn thiếu. ${waiting}`,
    short: `Lưu ý: ${count} mã mới chỉ có bill từ ${day}`
  };
}

async function billCoverage(pool, targets, filterValues, from, hasRows) {
  const maHangSet = toSelectedSet(filterValues, 'maHang');
  const maNccSet = toSelectedSet(filterValues, 'maNcc');
  let viewed = maHangSet ? targets.filter(t => maHangSet.has(String(t.maHang).trim())) : targets;
  if (maNccSet) {
    const suppliers = await fetchSupplierInfoByMaHang(pool, viewed.map(t => t.maHang));
    viewed = viewed.filter(t => maNccSet.has(String(suppliers.get(String(t.maHang).trim())?.maNcc || '').trim()));
  }
  const loading = await stillLoading(pool, viewed, from);
  if (loading) return loading;
  if (hasRows) return null;
  const codes = viewed.map(t => t.maHang);
  const noBill = noBillWarning(codes, await fetchLatestSkuCatalogInfo(pool, codes));
  return noBill ? { text: noBill, short: null } : null;
}

// fetchBillLevelRows(pool, maHangList, from, to) -> mảng dòng THÔ (chưa
// JOIN gì) — KHOÁ an toàn: TOP (SAFETY_CAP), lọc ĐÚNG watchlist + dải
// ngày, ORDER BY EventDate DESC, Id DESC (mirror customerProfileCore.js).
//
// watchlist > SKU_BATCH_SIZE (200) -> chia nhiều lô, MỖI lô tự `TOP
// (@cap)` RIÊNG (giới hạn của IN (...) — không gộp hàng nghìn tham số vào
// 1 câu lệnh) — SAFETY_CAP vì vậy KHÔNG tự động là giới hạn TOÀN CỤC nếu
// dừng ở đây (vd 3 lô = gấp 3 lần trần, trong khi
// `etl/lib/truyXuatHangHoaTargetsImport.js:MAX_IMPORT_ROWS=2000` CHO PHÉP
// watchlist tới 2000 mã hàng, tức tới 10 lô) — BẮT BUỘC sắp xếp lại CẢ
// TẬP đã gộp rồi cắt đúng SAFETY_CAP ở ĐÂY, không chỉ dựa vào TOP của
// từng lô, để lời cam kết "SAFETY_CAP" là giới hạn cứng, đúng thật.
function cutWarning(rowLimit) {
  return `Dải ngày/danh sách mã hàng đang chọn trả về quá nhiều dòng — chỉ lấy ${rowLimit.toLocaleString('vi-VN')} dòng bán mới nhất. Thu hẹp dải ngày để xem đầy đủ.`;
}

async function fetchBillLevelRows(pool, maHangList, from, to) {
  const clean = [...new Set(maHangList.map(v => String(v || '').trim()).filter(Boolean))];
  if (!clean.length) return [];

  const out = [];
  for (const batch of chunk(clean, SKU_BATCH_SIZE)) {
    const request = pool.request();
    request.input('domain', sql.VarChar(50), DOMAIN);
    request.input('from', sql.Date, from);
    request.input('to', sql.Date, to);
    request.input('cap', sql.Int, SAFETY_CAP + 1); // dư 1 dòng để biết chắc có bị cắt hay không
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT TOP (@cap) Id, EventDate, StkId, MaHangHienThi, Dimensions, Measures
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND MaHangHienThi IN (${placeholders.join(',')})
        AND EventDate BETWEEN @from AND @to
      ORDER BY EventDate DESC, Id DESC
    `);
    out.push(...result.recordset);
  }
  if (out.length <= SAFETY_CAP) return out;
  out.sort((a, b) => (b.EventDate - a.EventDate) || (b.Id - a.Id));
  const cut = out.slice(0, SAFETY_CAP);
  cut.rowLimit = SAFETY_CAP; // báo cho nơi gọi biết dữ liệu bị cắt
  return cut;
}

// enrichBillRows(rawRows, context) -> mảng object đã JOIN đủ Siêu thị/
// NCC/Khách hàng/App — DÙNG CHUNG cho cả Sheet 2 lẫn Sheet 3 (Sheet 3 gộp
// TRÊN kết quả hàm này, không tự JOIN lại).
function enrichBillRows(rawRows, { stkIdLookup, supplierMap, customerMap, appUsageMap }) {
  return rawRows.map(row => {
    const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    const maHangHienThi = String(row.MaHangHienThi || dims.MaHangHienThi || '').trim();
    const stkId = String(row.StkId || dims.STK_ID || '').trim();
    const cardId = dims.CardId ? String(dims.CardId).trim() : null;
    const store = stkIdLookup.get(stkId) || null;
    const supplier = supplierMap.get(maHangHienThi) || null;
    const customer = cardId ? (customerMap.get(cardId) || null) : null;
    return {
      eventDate: row.EventDate,
      maHang: maHangHienThi,
      tenHang: dims.TenHang || null,
      maNganhHang: dims.MaNganhHang || null,
      tenNganhHang: dims.TenNganhHang || null,
      maNcc: supplier?.maNcc || null,
      tenNcc: supplier?.tenNcc || null,
      maDiem: store?.maDiem || null,
      tenSieuThi: store?.tenSieuThi || null,
      soBill: dims.SoBill || null,
      loaiGiaoDich: deriveLoaiGiaoDich(dims.TransCode),
      cardId,
      custId: customer?.custId || null,
      tenKhachHang: customer?.tenKhachHang || null,
      soDienThoai: customer?.soDienThoai || null,
      loaiKhachHang: deriveLoaiKhach(cardId, appUsageMap),
      soLuong: Number(measures.SoLuong) || 0,
      giaTri: Number(measures.GiaTri) || 0
    };
  });
}

// loadSharedEnrichedRows(pool, requestCache, maHangList, from, to) — tải
// bill-level rows ĐÃ JOIN đủ Siêu thị/NCC/Khách hàng/App, CHUNG 1 LẦN cho
// CẢ Sheet 2 lẫn Sheet 3 — bọc qua withRequestCache (lib/
// reportHeavyDataCache.js) để "Xuất gộp tất cả sheet" KHÔNG quét lại domain
// bill-level NẶNG NHẤT của báo cáo này nhiều lần (mirror ĐÚNG lý do
// requestCache ở lib/top200SaleRunner.js/lib/forecastPostRunner.js) — 1
// KEY DUY NHẤT (`enriched:from:to`) bọc toàn bộ pipeline enrich là đủ,
// KHÔNG cần bọc riêng từng lookup phụ bên trong (diemMapping/NCC/khách
// hàng) vì chúng chỉ được gọi ĐÚNG 1 LẦN bên trong key ngoài này.
async function loadSharedEnrichedRows(pool, requestCache, maHangList, from, to, scope) {
  return withRequestCache(requestCache, `enriched:${from}:${to}`, async () => {
    const allRawRows = await fetchBillLevelRows(pool, maHangList, from, to);
    // Loại Kho VÔ ĐIỀU KIỆN (xem buildKhoStkIdSet() — CLAUDE.md "Mọi báo
    // cáo TRỪ Báo cáo tổng hợp doanh thu siêu thị PHẢI LOẠI TRỪ Kho") —
    // lọc NGAY ở bill-level, TRƯỚC khi tính uniqueSkus/uniqueCardIds, để
    // không tốn lookup NCC/khách hàng cho các dòng sẽ bị bỏ.
    const diemMapping = await loadDiemStkMapping();
    const khoStkIds = buildKhoStkIdSet(diemMapping);
    const rawRows = allRawRows.filter(r => !khoStkIds.has(String(r.StkId || '').trim()) && (!scope || scope.hasStk(r.StkId)));

    const uniqueSkus = [...new Set(rawRows.map(r => String(r.MaHangHienThi || '').trim()).filter(Boolean))];
    const uniqueCardIds = [...new Set(rawRows.map(r => {
      const dims = r.Dimensions ? JSON.parse(r.Dimensions) : {};
      return dims.CardId ? String(dims.CardId).trim() : null;
    }).filter(Boolean))];

    const [supplierMap, customerMap, appUsageMap] = await Promise.all([
      fetchSupplierInfoByMaHang(pool, uniqueSkus),
      loadCustomerInfoByCardIds(pool, uniqueCardIds),
      loadAppUsageFlagByCardIds(pool, uniqueCardIds)
    ]);
    const stkIdLookup = buildStkIdLookup(diemMapping);
    return { rows: enrichBillRows(rawRows, { stkIdLookup, supplierMap, customerMap, appUsageMap }), rowLimit: allRawRows.rowLimit || null };
  });
}

function buildMaHangSheetColumns() {
  return [
    { key: 'stt', label: 'STT', width: 0.6 },
    { key: 'maHang', label: 'Mã hàng', width: 1.3 },
    { key: 'tenHang', label: 'Tên hàng', width: 3.2 },
    { key: 'maNcc', label: 'Mã NCC', width: 1.2 },
    { key: 'tenNcc', label: 'Tên NCC', width: 2.6 },
    { key: 'ghiChu', label: 'Ghi chú', width: 2.6 },
    { key: 'ngayThem', label: 'Ngày thêm vào danh sách', width: 1.8 }
  ];
}

// runTruyXuatHangHoaMaHang — Sheet 1, KHÔNG phụ thuộc dải ngày (luôn hiện
// TOÀN BỘ watchlist hiện có, KHÔNG lọc theo filterValues.eventDate). Bộ
// lọc "Mã hàng"/"Mã NCC" (bản 14.23) ÁP DỤNG cho sheet này — CHỈ hiện
// đúng mã hàng/NCC đã chọn, bỏ trống = hiện toàn bộ như trước.
async function runTruyXuatHangHoaMaHang(definition, filterValues, pagination) {
  const pool = await getHeavyDwhPool();
  const allTargets = await loadTruyXuatHangHoaTargets();
  const maHangSet = toSelectedSet(filterValues, 'maHang');
  const targets = maHangSet ? allTargets.filter(t => maHangSet.has(String(t.maHang).trim())) : allTargets;
  const catalogInfo = await fetchLatestSkuCatalogInfo(pool, targets.map(t => t.maHang));
  const supplierMap = await fetchSupplierInfoByMaHang(pool, targets.map(t => t.maHang));

  const columns = buildMaHangSheetColumns();
  const maNccSet = toSelectedSet(filterValues, 'maNcc');
  const rows = targets
    .map(t => {
      const info = catalogInfo.get(String(t.maHang).trim()) || null;
      const supplier = supplierMap.get(String(t.maHang).trim()) || null;
      return {
        maHang: t.maHang,
        tenHang: info?.tenHang || null,
        maNcc: supplier?.maNcc || null,
        tenNcc: supplier?.tenNcc || null,
        ghiChu: t.ghiChu || null,
        ngayThem: t.importedAt ? new Date(t.importedAt).toISOString().slice(0, 10) : null
      };
    })
    // maNccSet lọc SAU khi đã tra supplier (maNcc chỉ có được sau JOIN) —
    // mã hàng CHƯA tra được NCC (supplier null) sẽ bị loại khi có chọn
    // maNcc, vì không thể biết nó CÓ thuộc NCC đang lọc hay không.
    .filter(r => !maNccSet || maNccSet.has(String(r.maNcc || '').trim()));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  const noBill = noBillWarning(rows.map(r => r.maHang), catalogInfo);
  if (noBill) warnings.push(noBill);

  return { columns, rows: cappedRows, warnings, displayTitle: TITLE, periodLabel: `Danh sách mã hàng theo dõi lấy lúc ${nowLabelVN()}` };
}

function buildChiTietSheetColumns() {
  return [
    { key: 'stt', label: 'STT', width: 0.6 },
    { key: 'ngay', label: 'Ngày', width: 1.1 },
    { key: 'maHang', label: 'Mã hàng', width: 1.3 },
    { key: 'tenHang', label: 'Tên hàng', width: 3.0 },
    { key: 'maNganhHang', label: 'Mã ngành hàng', width: 1.3 },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', width: 2.2 },
    { key: 'maNcc', label: 'Mã NCC', width: 1.2 },
    { key: 'tenNcc', label: 'Tên NCC', width: 2.4 },
    { key: 'maDiem', label: 'Mã điểm', width: 1.0 },
    { key: 'tenSieuThi', label: 'Siêu thị', width: 2.6 },
    { key: 'soBill', label: 'Số bill', width: 1.4 },
    { key: 'loaiGiaoDich', label: 'Loại giao dịch', width: 1.4 },
    { key: 'cardId', label: 'Mã thẻ', width: 1.6 },
    { key: 'custId', label: 'Mã khách hàng', width: 1.6 },
    { key: 'tenKhachHang', label: 'Tên khách hàng', width: 2.4 },
    { key: 'soDienThoai', label: 'Số điện thoại', width: 1.6 },
    { key: 'loaiKhachHang', label: 'Loại khách hàng', width: 1.6 },
    { key: 'soLuong', label: 'Số lượng', width: 1.2 },
    { key: 'giaTri', label: 'Giá trị', width: 1.6 }
  ];
}

// runTruyXuatHangHoaChiTiet — Sheet 2, 1 dòng/(bill, mã hàng) trong dải
// ngày đã chọn (mặc định HÔM NAY nếu bỏ trống bộ lọc — xem chú thích đầu
// file: domain BILL-LEVEL, KHÔNG áp dụng quy ước "bỏ trống = không lọc"
// của directDb thường, để tránh quét vô hạn dữ liệu). Bộ lọc "Mã hàng"
// (bản 14.23) narrow TRƯỚC khi quét SQL; "Mã NCC" lọc SAU (NCC chỉ có
// được sau JOIN enrichBillRows(), không có ở bill-level thô).
async function runTruyXuatHangHoaChiTiet(definition, filterValues, pagination) {
  const { from, to } = resolveRequestedRange(filterValues || {});
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const maHangList = filterTargetMaHangList(targets, filterValues);
  const maNccSet = toSelectedSet(filterValues, 'maNcc');
  const { rows: allEnrichedRows, rowLimit } = await loadSharedEnrichedRows(pool, requestCache, maHangList, from, to, await loadStoreScope(filterValues));
  const enrichedRows = maNccSet ? allEnrichedRows.filter(r => maNccSet.has(String(r.maNcc || '').trim())) : allEnrichedRows;

  const columns = buildChiTietSheetColumns();
  const rows = enrichedRows.map(r => ({
    ngay: r.eventDate instanceof Date ? r.eventDate.toISOString().slice(0, 10) : r.eventDate,
    maHang: r.maHang,
    tenHang: r.tenHang,
    maNganhHang: r.maNganhHang,
    tenNganhHang: r.tenNganhHang,
    maNcc: r.maNcc,
    tenNcc: r.tenNcc,
    maDiem: r.maDiem,
    tenSieuThi: r.tenSieuThi,
    soBill: r.soBill,
    loaiGiaoDich: r.loaiGiaoDich,
    cardId: r.cardId,
    custId: r.custId,
    tenKhachHang: r.tenKhachHang,
    soDienThoai: r.soDienThoai,
    loaiKhachHang: r.loaiKhachHang,
    soLuong: r.soLuong,
    giaTri: r.giaTri
  }));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  if (rowLimit) warnings.push(cutWarning(rowLimit));
  const coverage = await billCoverage(pool, targets, filterValues, from, rows.length > 0);
  if (coverage) warnings.push(coverage.text);

  // Dòng "Tổng cộng" (bản mới, theo yêu cầu người dùng 18/12/2026) — ĐÚNG
  // mẫu `runPushSaleRecap()`/`runPushSaleByItem()` (lib/pushSaleRunner.js)/
  // `lib/phuHangCoreRunner.js` (`sumNumericField()` dùng CHUNG, tránh viết
  // lại `.reduce()` mỗi nơi): `__isSubtotal`/`__isGrandTotal` —
  // DataTable.jsx/exportExcel.js/exportPdf.js tự nhận diện 2 cờ này để tô
  // đậm, KHÔNG cần đổi gì thêm ở tầng hiển thị/xuất file. Tính TRÊN `rows`
  // ĐẦY ĐỦ (TRƯỚC applyDisplayCap()) để dòng Tổng LUÔN đúng dù bị cắt theo
  // SAFETY_CAP/phân trang — KHÔNG cộng dồn `soBill` (là CHUỖI "Số bill"
  // của từng dòng, không phải số).
  let grandTotalRow = null;
  if (rows.length) {
    const sumKey = (key) => sumNumericField(rows, key);
    grandTotalRow = {
      ngay: null, maHang: null, tenHang: 'Tổng cộng', maNganhHang: null, tenNganhHang: null,
      maNcc: null, tenNcc: null, maDiem: null, tenSieuThi: null, soBill: null, loaiGiaoDich: null,
      cardId: null, custId: null, tenKhachHang: null, soDienThoai: null, loaiKhachHang: null,
      soLuong: sumKey('soLuong'), giaTri: sumKey('giaTri'),
      __isSubtotal: true, __isGrandTotal: true
    };
  }

  return {
    columns,
    rows: grandTotalRow ? [...cappedRows, grandTotalRow] : cappedRows,
    warnings, displayTitle: TITLE, periodLabel: [buildPeriodLabel(from, to), coverage?.short].filter(Boolean).join(' — '), rowLimit
  };
}

function buildTopKhachSheetColumns() {
  return [
    { key: 'stt', label: 'STT', width: 0.6 },
    { key: 'maHang', label: 'Mã hàng', width: 1.3 },
    { key: 'tenHang', label: 'Tên hàng', width: 2.8 },
    { key: 'maNganhHang', label: 'Mã ngành hàng', width: 1.3 },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', width: 2.2 },
    { key: 'maNcc', label: 'Mã NCC', width: 1.2 },
    { key: 'tenNcc', label: 'Tên NCC', width: 2.4 },
    { key: 'cardId', label: 'Mã thẻ', width: 1.6 },
    { key: 'custId', label: 'Mã khách hàng', width: 1.6 },
    { key: 'tenKhachHang', label: 'Tên khách hàng', width: 2.4 },
    { key: 'soDienThoai', label: 'Số điện thoại', width: 1.6 },
    { key: 'loaiKhachHang', label: 'Loại khách hàng', width: 1.6 },
    { key: 'soBill', label: 'Số bill', width: 1.2 },
    { key: 'soLuong', label: 'Số lượng', width: 1.2 },
    { key: 'giaTri', label: 'Giá trị', width: 1.6 }
  ];
}

// runTruyXuatHangHoaTopKhach — Sheet 3, gộp Sheet 2 theo (Mã hàng, Mã
// thẻ) — LOẠI dòng không có CardId (khách vãng lai, không nhận diện được
// để xếp "mua nhiều" — xác nhận người dùng CHỈ cần khách có Thẻ/App).
// Sắp xếp theo Mã hàng TĂNG dần, rồi Giá trị GIẢM dần TRONG ĐÚNG mã hàng
// đó — KHÔNG cộng dồn nhiều mã hàng cho 1 khách (giữ đúng Ngành hàng/NCC
// riêng từng mã hàng, xác nhận người dùng).
async function runTruyXuatHangHoaTopKhach(definition, filterValues, pagination) {
  const { from, to } = resolveRequestedRange(filterValues || {});
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const maHangList = filterTargetMaHangList(targets, filterValues);
  const maNccSet = toSelectedSet(filterValues, 'maNcc');
  const { rows: allEnrichedRows, rowLimit } = await loadSharedEnrichedRows(pool, requestCache, maHangList, from, to, await loadStoreScope(filterValues));
  const enrichedRows = maNccSet ? allEnrichedRows.filter(r => maNccSet.has(String(r.maNcc || '').trim())) : allEnrichedRows;

  const groups = new Map(); // key = `${maHang}::${cardId}` -> row tổng hợp
  for (const r of enrichedRows) {
    if (!r.cardId) continue;
    const key = `${r.maHang}::${r.cardId}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        maHang: r.maHang, tenHang: r.tenHang, maNganhHang: r.maNganhHang, tenNganhHang: r.tenNganhHang,
        maNcc: r.maNcc, tenNcc: r.tenNcc, cardId: r.cardId, custId: r.custId, tenKhachHang: r.tenKhachHang,
        soDienThoai: r.soDienThoai, loaiKhachHang: r.loaiKhachHang,
        soBillSet: new Set(), soLuong: 0, giaTri: 0
      };
      groups.set(key, g);
    }
    if (r.soBill) g.soBillSet.add(r.soBill);
    g.soLuong += r.soLuong;
    g.giaTri += r.giaTri;
  }

  const rows = [...groups.values()]
    .map(g => ({
      maHang: g.maHang, tenHang: g.tenHang, maNganhHang: g.maNganhHang, tenNganhHang: g.tenNganhHang,
      maNcc: g.maNcc, tenNcc: g.tenNcc, cardId: g.cardId, custId: g.custId, tenKhachHang: g.tenKhachHang,
      soDienThoai: g.soDienThoai, loaiKhachHang: g.loaiKhachHang,
      soBill: g.soBillSet.size, soLuong: g.soLuong, giaTri: g.giaTri
    }))
    .sort((a, b) => (a.maHang < b.maHang ? -1 : a.maHang > b.maHang ? 1 : b.giaTri - a.giaTri));

  const columns = buildTopKhachSheetColumns();
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  if (rowLimit) warnings.push(cutWarning(rowLimit));
  const coverage = await billCoverage(pool, targets, filterValues, from, rows.length > 0);
  if (coverage) warnings.push(coverage.text);

  // Dòng "Tổng cộng" (bản mới, theo yêu cầu người dùng 18/12/2026) — ĐÚNG
  // mẫu `runPushSaleRecap()`/`runPushSaleByItem()` (lib/pushSaleRunner.js) —
  // xem chú thích đầy đủ ở `runTruyXuatHangHoaChiTiet()` phía trên (cùng
  // file). `soBill` ở sheet NÀY là SỐ (= số bill PHÂN BIỆT của ĐÚNG 1 cặp
  // Mã hàng-Khách hàng, xem `groups`) — cộng dồn được, nhưng LƯU Ý tổng
  // này là tổng SỐ LƯỢT xuất hiện theo từng nhóm (Mã hàng, Khách hàng),
  // KHÔNG phải số bill PHÂN BIỆT toàn báo cáo (1 bill có nhiều mã hàng
  // theo dõi sẽ được đếm lại ở MỖI nhóm Mã hàng khác nhau — đúng tinh
  // thần "không cộng dồn nhiều mã hàng cho 1 khách hàng" đã xác nhận).
  let grandTotalRow = null;
  if (rows.length) {
    const sumKey = (key) => sumNumericField(rows, key);
    grandTotalRow = {
      maHang: null, tenHang: 'Tổng cộng', maNganhHang: null, tenNganhHang: null,
      maNcc: null, tenNcc: null, cardId: null, custId: null, tenKhachHang: null,
      soDienThoai: null, loaiKhachHang: null,
      soBill: sumKey('soBill'), soLuong: sumKey('soLuong'), giaTri: sumKey('giaTri'),
      __isSubtotal: true, __isGrandTotal: true
    };
  }

  return {
    columns,
    rows: grandTotalRow ? [...cappedRows, grandTotalRow] : cappedRows,
    warnings, displayTitle: TITLE, periodLabel: [buildPeriodLabel(from, to), coverage?.short].filter(Boolean).join(' — '), rowLimit
  };
}

const TRUY_XUAT_HANG_HOA_SHEET_OPTIONS = [
  { value: 'maHang', label: 'Mã hàng theo dõi', runFn: runTruyXuatHangHoaMaHang },
  { value: 'chiTiet', label: 'Chi tiết truy xuất', runFn: runTruyXuatHangHoaChiTiet },
  { value: 'topKhach', label: 'Top khách theo mã hàng', runFn: runTruyXuatHangHoaTopKhach }
];
const TRUY_XUAT_HANG_HOA_SHEET_RUNNERS = Object.fromEntries(TRUY_XUAT_HANG_HOA_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const TRUY_XUAT_HANG_HOA_DEFAULT_SHEET = TRUY_XUAT_HANG_HOA_SHEET_OPTIONS[0].value;

// listTruyXuatHangHoaMaHangOptions() -> [{value, label}] cho dropdown bộ
// lọc "Mã hàng" (bản 14.23, theo yêu cầu người dùng 18/12/2026) — đọc
// THẲNG watchlist etl.TruyXuatHangHoaTargets (KHÔNG đọc domain bill-level
// `truy_xuat_hang_hoa`) — ĐÚNG lý do đã áp dụng cho Sheet 1 (bản 14.22):
// mã hàng MỚI thêm vào watchlist, CHƯA từng có bill nào đồng bộ, vẫn PHẢI
// hiện trong danh sách lựa chọn (đọc domain bill-level sẽ BỎ SÓT đúng các
// mã hàng này, vì chưa có dòng nào trong dwh.ReportFacts).
async function listTruyXuatHangHoaMaHangOptions() {
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const catalogInfo = await fetchLatestSkuCatalogInfo(pool, targets.map(t => t.maHang));
  return targets
    .map(t => {
      const info = catalogInfo.get(String(t.maHang).trim()) || null;
      // "(chưa khai tên)" — dùng ĐÚNG chuỗi quy ước chung "chưa tra được
      // tên" của hệ thống (xem lib/coreZeroStockRunner.js/
      // lib/nganhHangBrgRunner.js), nhất quán cách hiển thị — KHÔNG liên
      // quan gì tới cache: nhánh optionsSource.truyXuatHangHoaMaHang ở
      // routes/reports.js KHÔNG dùng cacheFilterOptionsUnlessSuspicious()/
      // reportResultCache (xem chú thích ở đó), nên đổi chuỗi này không
      // ảnh hưởng tới cache.
      return { value: t.maHang, label: info?.tenHang ? `${t.maHang} — ${info.tenHang}` : `${t.maHang} (chưa khai tên)` };
    })
    .sort((a, b) => a.value.localeCompare(b.value));
}

// listTruyXuatHangHoaSupplierOptions() -> [{value, label}] cho dropdown bộ
// lọc "Mã nhà cung cấp" — CHỈ trả về NCC của ĐÚNG các mã hàng đang có
// trong watchlist (KHÔNG dùng optionsSource.domain='nhaphang_sku_nganhhang'
// chung — domain đó liệt kê NCC của TOÀN BỘ danh mục công ty, không liên
// quan gì tới watchlist hẹp của báo cáo này, sẽ khiến danh sách lựa chọn
// dài vô ích và dễ chọn nhầm NCC không áp dụng cho báo cáo này).
async function listTruyXuatHangHoaSupplierOptions() {
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const supplierMap = await fetchSupplierInfoByMaHang(pool, targets.map(t => t.maHang));
  const byNcc = new Map();
  for (const supplier of supplierMap.values()) {
    if (!supplier || !supplier.maNcc) continue;
    // .trim() — đúng kỷ luật trim mọi nơi khác trong file này
    // (toSelectedSet()/bộ lọc maNcc) — dữ liệu nguồn từng gặp đúng
    // lỗi này (STK_ID đệm khoảng trắng, bản 12.96), không trim sẽ ra 2
    // dòng dropdown trùng NCC chỉ khác khoảng trắng thừa.
    const maNcc = String(supplier.maNcc).trim();
    if (!maNcc) continue;
    const tenNcc = supplier.tenNcc ? String(supplier.tenNcc).trim() : null;
    // Backfill tên NẾU dòng gặp TRƯỚC đó (mã hàng khác, cùng NCC) chưa có
    // tên — fetchSupplierInfoByMaHang() có thể trả 1 dòng có MaNCC nhưng
    // TenNCC rỗng cho mã hàng NÀY, trong khi mã hàng KHÁC cùng NCC lại có
    // tên — không backfill sẽ hiện mã NCC trần dù tên đã có sẵn trong
    // CÙNG 1 lượt tra.
    if (!byNcc.has(maNcc) || (!byNcc.get(maNcc) && tenNcc)) byNcc.set(maNcc, tenNcc);
  }
  return [...byNcc.entries()]
    .map(([maNcc, tenNcc]) => ({ value: maNcc, label: tenNcc ? `${maNcc} — ${tenNcc}` : maNcc }))
    .sort((a, b) => a.value.localeCompare(b.value));
}

async function runTruyXuatHangHoaReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || TRUY_XUAT_HANG_HOA_DEFAULT_SHEET;
  const runFn = TRUY_XUAT_HANG_HOA_SHEET_RUNNERS[sheet] || TRUY_XUAT_HANG_HOA_SHEET_RUNNERS[TRUY_XUAT_HANG_HOA_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

module.exports = {
  runTruyXuatHangHoaReport,
  TRUY_XUAT_HANG_HOA_SHEET_OPTIONS,
  TRUY_XUAT_HANG_HOA_SHEET_RUNNERS,
  TRUY_XUAT_HANG_HOA_DEFAULT_SHEET,
  runTruyXuatHangHoaMaHang,
  runTruyXuatHangHoaChiTiet,
  runTruyXuatHangHoaTopKhach,
  listTruyXuatHangHoaMaHangOptions,
  listTruyXuatHangHoaSupplierOptions
};
