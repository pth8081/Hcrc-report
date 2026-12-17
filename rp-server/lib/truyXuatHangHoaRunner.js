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
const { loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadAppUsageFlagByCardIds } = require('./customerProfileCore');
const { fetchSupplierInfoByMaHang } = require('./supplierLookup');
const { loadTruyXuatHangHoaTargets } = require('./truyXuatHangHoaTargets');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { withRequestCache } = require('./reportHeavyDataCache');

const TITLE = 'Báo cáo truy xuất hàng hoá';
const DOMAIN = 'truy_xuat_hang_hoa';

// SAFETY_CAP (bản 12.60, mirror lib/customerProfileCore.js) — chặn 1 mã
// hàng cực kỳ phổ biến + dải ngày quá rộng kéo về HÀNG TRIỆU dòng làm
// crash bộ nhớ Node — 100.000 dòng/lượt đủ cho MỌI trường hợp thực tế
// (danh sách mã hàng theo dõi vốn đã NHỎ, có chủ đích — xem chú thích đầy
// đủ ở etl/sources/truyXuatHangHoa.js), KHÔNG hẹp hơn applyDisplayCap() ở
// dưới (cap hiển thị WEB, khác hẳn cap AN TOÀN SQL này).
const SAFETY_CAP = 100000;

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
      SELECT t.MaHangHienThi, t.Dimensions
      FROM dwh.ReportFacts t
      INNER JOIN (
        SELECT MaHangHienThi, MAX(EventDate) AS MaxDate
        FROM dwh.ReportFacts
        WHERE Domain = @domain AND MaHangHienThi IN (${inClause})
        GROUP BY MaHangHienThi
      ) latest ON latest.MaHangHienThi = t.MaHangHienThi AND latest.MaxDate = t.EventDate
      WHERE t.Domain = @domain AND t.MaHangHienThi IN (${inClause})
    `);
    for (const row of result.recordset) {
      const key = String(row.MaHangHienThi || '').trim();
      if (map.has(key)) continue; // nhiều dòng CÙNG ngày (khác siêu thị/bill) -> lấy dòng ĐẦU gặp, đều cùng Tên hàng/Ngành hàng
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

// fetchBillLevelRows(pool, maHangList, from, to) -> mảng dòng THÔ (chưa
// JOIN gì) — KHOÁ an toàn: TOP (SAFETY_CAP), lọc ĐÚNG watchlist + dải
// ngày, ORDER BY EventDate DESC, Id DESC (mirror customerProfileCore.js).
//
// watchlist > SKU_BATCH_SIZE (200) -> chia nhiều lô, MỖI lô tự `TOP
// (@cap)` RIÊNG (giới hạn của IN (...) — không gộp hàng nghìn tham số vào
// 1 câu lệnh) — SAFETY_CAP vì vậy KHÔNG tự động là giới hạn TOÀN CỤC nếu
// dừng ở đây (vd 3 lô x 100.000 dòng = 300.000 dòng, trong khi
// `etl/lib/truyXuatHangHoaTargetsImport.js:MAX_IMPORT_ROWS=2000` CHO PHÉP
// watchlist tới 2000 mã hàng, tức tới 10 lô) — BẮT BUỘC sắp xếp lại CẢ
// TẬP đã gộp rồi cắt đúng SAFETY_CAP ở ĐÂY, không chỉ dựa vào TOP của
// từng lô, để lời cam kết "SAFETY_CAP" là giới hạn cứng, đúng thật.
async function fetchBillLevelRows(pool, maHangList, from, to) {
  const clean = [...new Set(maHangList.map(v => String(v || '').trim()).filter(Boolean))];
  if (!clean.length) return [];

  const out = [];
  for (const batch of chunk(clean, SKU_BATCH_SIZE)) {
    const request = pool.request();
    request.input('domain', sql.VarChar(50), DOMAIN);
    request.input('from', sql.Date, from);
    request.input('to', sql.Date, to);
    request.input('cap', sql.Int, SAFETY_CAP);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT TOP (@cap) Id, EventDate, StkId, MaHangHienThi, Dimensions, Measures
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND MaHangHienThi IN (${placeholders.join(',')})
        AND EventDate BETWEEN @from AND @to
      ORDER BY EventDate DESC, Id DESC
    `);
    out.push(...result.recordset);
  }
  if (out.length <= SAFETY_CAP) return out;
  out.sort((a, b) => (b.EventDate - a.EventDate) || (b.Id - a.Id));
  return out.slice(0, SAFETY_CAP);
}

// buildKhoStkIdSet(diemMapping) -> Set<STK_ID> của MỌI mã Điểm LoaiChuoi
// = 'KHO' — mirror ĐÚNG lib/top200SaleRunner.js:buildActiveStores() +
// lib/forecastPostCore.js:matchesChainTypeScope() (theo CLAUDE.md: "Mọi
// báo cáo (TRỪ Báo cáo tổng hợp doanh thu siêu thị HCRC/LĐTĐ) PHẢI LOẠI
// TRỪ Kho — chỉ tính Mart/Minimart"). Loại VÔ ĐIỀU KIỆN, độc lập với mọi
// lớp lọc khác của báo cáo này — Kho không phải điểm bán lẻ thật, dù về
// lý thuyết Kho khó phát sinh TRANS_CODE 221/222 (bán lẻ), vẫn lọc phòng
// thủ ở tầng ứng dụng thay vì tin tưởng ngầm vào dữ liệu nguồn.
function buildKhoStkIdSet(diemMapping) {
  const khoStkIds = new Set();
  for (const [, info] of diemMapping) {
    if ((info.loaiChuoi || '').toUpperCase() === 'KHO') {
      for (const stk of info.maStkMoi) khoStkIds.add(stk);
    }
  }
  return khoStkIds;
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
async function loadSharedEnrichedRows(pool, requestCache, maHangList, from, to) {
  return withRequestCache(requestCache, `enriched:${from}:${to}`, async () => {
    const allRawRows = await fetchBillLevelRows(pool, maHangList, from, to);
    // Loại Kho VÔ ĐIỀU KIỆN (xem buildKhoStkIdSet() — CLAUDE.md "Mọi báo
    // cáo TRỪ Báo cáo tổng hợp doanh thu siêu thị PHẢI LOẠI TRỪ Kho") —
    // lọc NGAY ở bill-level, TRƯỚC khi tính uniqueSkus/uniqueCardIds, để
    // không tốn lookup NCC/khách hàng cho các dòng sẽ bị bỏ.
    const diemMapping = await loadDiemStkMapping();
    const khoStkIds = buildKhoStkIdSet(diemMapping);
    const rawRows = allRawRows.filter(r => !khoStkIds.has(String(r.StkId || '').trim()));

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
    return enrichBillRows(rawRows, { stkIdLookup, supplierMap, customerMap, appUsageMap });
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
// TOÀN BỘ watchlist hiện có, KHÔNG lọc theo filterValues.eventDate).
async function runTruyXuatHangHoaMaHang(definition, filterValues, pagination) {
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const catalogInfo = await fetchLatestSkuCatalogInfo(pool, targets.map(t => t.maHang));
  const supplierMap = await fetchSupplierInfoByMaHang(pool, targets.map(t => t.maHang));

  const columns = buildMaHangSheetColumns();
  const rows = targets.map(t => {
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
  });
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });

  return { columns, rows: cappedRows, warnings, displayTitle: TITLE, periodLabel: null };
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
// của directDb thường, để tránh quét vô hạn dữ liệu).
async function runTruyXuatHangHoaChiTiet(definition, filterValues, pagination) {
  const { from, to } = resolveRequestedRange(filterValues || {});
  const pool = await getHeavyDwhPool();
  const targets = await loadTruyXuatHangHoaTargets();
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const enrichedRows = await loadSharedEnrichedRows(pool, requestCache, targets.map(t => t.maHang), from, to);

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
  if (rows.length >= SAFETY_CAP) {
    warnings.push(`Dải ngày/danh sách mã hàng đang chọn trả về quá nhiều dòng — chỉ lấy ${SAFETY_CAP} dòng mới nhất. Thu hẹp dải ngày để xem đầy đủ.`);
  }

  return { columns, rows: cappedRows, warnings, displayTitle: TITLE, periodLabel: buildPeriodLabel(from, to) };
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
  const enrichedRows = await loadSharedEnrichedRows(pool, requestCache, targets.map(t => t.maHang), from, to);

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

  return { columns, rows: cappedRows, warnings, displayTitle: TITLE, periodLabel: buildPeriodLabel(from, to) };
}

const TRUY_XUAT_HANG_HOA_SHEET_OPTIONS = [
  { value: 'maHang', label: 'Mã hàng theo dõi', runFn: runTruyXuatHangHoaMaHang },
  { value: 'chiTiet', label: 'Chi tiết truy xuất', runFn: runTruyXuatHangHoaChiTiet },
  { value: 'topKhach', label: 'Top khách theo mã hàng', runFn: runTruyXuatHangHoaTopKhach }
];
const TRUY_XUAT_HANG_HOA_SHEET_RUNNERS = Object.fromEntries(TRUY_XUAT_HANG_HOA_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const TRUY_XUAT_HANG_HOA_DEFAULT_SHEET = TRUY_XUAT_HANG_HOA_SHEET_OPTIONS[0].value;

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
  runTruyXuatHangHoaTopKhach
};
