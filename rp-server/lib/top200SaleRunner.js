// lib/top200SaleRunner.js — Báo cáo MỚI "Top 200 sale" (bc-top-200-sale,
// SourceType='top200Sale', bản 12.80, theo yêu cầu người dùng 14/12/2026):
// 4 sheet "Top 200 doanh thu cao nhất — Mart/Minimart"/"Top số 200 SL cao
// nhất — Mart/Minimart" (SỬA bản 17/12/2026, theo yêu cầu người dùng —
// TRƯỚC ĐÓ chỉ 2 sheet, xếp hạng GỘP CHUNG Mart+Minimart; nay xếp hạng
// RIÊNG cho từng loại chuỗi, KHÔNG gộp chung nữa) — xếp hạng TOÀN CHUỖI
// ĐÚNG LOẠI CHUỖI đang xem (cộng dồn mọi siêu thị CÙNG LOẠI theo Mã hàng,
// giống đúng cách đã sửa ở bc-ton-kho-0 bản 12.78 — KHÔNG xếp hạng riêng
// từng siêu thị), mỗi Mã hàng lọt top hiện 1 cột/siêu thị = TỒN KHO hiện
// tại (tô đỏ nếu <= 0).
//
// Xem đầy đủ nghiệp vụ + Hỏi&đáp ở bc-top-200-sale.md.
//
// Nguồn dữ liệu (TÁI SỬ DỤNG, KHÔNG tạo VIEW mới):
//   - Doanh thu/Số lượng: domain `doanhthu_sku_nganhhang` (ĐÃ dùng cho
//     Push Sale/Forecast Post) — Dimensions.STK_ID/MaHang/MaHangHienThi/
//     TenHang, Measures.SoLuongBanLe/DoanhThuBanLe. Domain này có 2 job đồng bộ
//     chồng lắp (Live + Lịch sử DSMART16_EOM, xem bc-doanh-thu-sku-
//     nganhhang.md) → BẮT BUỘC khử trùng theo (EntityCode, EventDate) ưu
//     tiên SyncedAt mới nhất TRƯỚC khi SUM (giống kỹ thuật
//     lib/reportFactsHelpers.js:loadSumOverRange(), và ĐÚNG lớp lỗi "double
//     voucher" đã sửa ở lib/voucherThuHoiRunner.js bản 12.75) — KHÔNG được
//     bỏ qua bước này, 2 job cộng dồn sẽ ra số gấp đôi.
//   - Tồn kho: domain `tonkho_sku` (ĐÃ dùng cho bc-ton-kho-0) — Dimensions.
//     MaChiNhanh/TenChiNhanh/MaHangHienThi/TenHang, Measures.SoLuongTon —
//     lấy dòng GẦN NHẤT tính đến lúc chạy báo cáo (KHÔNG trừ lùi 1 ngày
//     như bc-ton-kho-0 — báo cáo đó cố ý lấy "tồn hôm qua", báo cáo NÀY
//     người dùng xác nhận muốn đúng "tồn tại thời điểm lấy báo cáo", kể cả
//     khi job đồng bộ hôm nay đã chạy).
//
// Cột "siêu thị" — DÙNG etl.DiemStkMapping (QUY ĐỊNH bắt buộc ở CLAUDE.md
// — "Tên hiển thị PHẢI lấy từ đúng bảng danh mục nguồn"), CHỈ lấy
// `MaStkMoi` (mã kho HIỆN TẠI — xem lib/diemStkMapping.js:buildStkIdLookup(),
// người dùng xác nhận rõ "chỉ lấy kho hiện tại trong mã STK" sau khi thấy
// ảnh chụp 1 Mã Điểm có thể ánh xạ NHIỀU STK_ID cùng lúc, vd "10011,20011,
// 20012,20013") — 1 CỘT/1 MÃ ĐIỂM (không phải 1 cột/1 STK_ID — 1 siêu thị
// có nhiều kho thì CỘNG DỒN tồn kho các kho đó lại thành đúng 1 số/1 cột),
// tiêu đề cột = Tên siêu thị + Mã Điểm (KHÔNG hiện STK_ID thô, theo đúng
// yêu cầu người dùng). Thứ tự cột theo Mã Điểm tăng dần.
const { sql } = require('../db');
const { getHeavyDwhPool } = require('./heavyDwhPool');
const { resolveRequestedRange } = require('./compositeReportRunner');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { loadStoreScope, scopedMapping } = require('./storeScope');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { withRequestCache } = require('./reportHeavyDataCache');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const STOCK_DOMAIN = 'tonkho_sku';
const TOP_N = 200;
// DEFAULT_MIN_STORES_WITH_SALE (bản 12.84, theo yêu cầu người dùng
// 14/12/2026 — sau khi báo cáo lên production ra "Không có dữ liệu",
// không rõ ngay 8 có phải nguyên nhân không) — ĐỔI từ hằng số CỐ ĐỊNH
// sang GIÁ TRỊ MẶC ĐỊNH, cho phép người dùng tự hạ xuống qua bộ lọc
// `soSieuThiToiThieu` (xem resolveMinStores() bên dưới, FILTERS ở
// scripts/seedTop200SaleReport.js) để tự kiểm tra/đối chiếu ngay trên
// web, không phải nhờ sửa code mỗi lần muốn thử ngưỡng khác.
const DEFAULT_MIN_STORES_WITH_SALE = 8;
// displayTitle dùng CHUNG cho cả 2 sheet — KHÔNG kèm tên sheet (xem
// runTop200SaleSheet() bên dưới) — PHẢI khớp đúng TITLE ở
// scripts/seedTop200SaleReport.js (không import được, 2 file KHÔNG require
// lẫn nhau — sửa 1 bên nhớ sửa bên kia, giống quy ước pushSale/forecastPost).
const TITLE = 'Báo cáo Top 200 sale';

// formatDateVN — bản copy cục bộ (KHÔNG import từ lib/reportTitleDate.js)
// — TRÁNH vòng lặp require, ĐÚNG quy ước đã dùng ở doanhThuMtdKeHoachRunner.js/
// kinhDoanhTuanRunner.js (xem chú thích đầy đủ ở
// lib/compositeReportRunner.js:formatDateVN()).
function formatDateVN(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function buildPeriodLabel(from, to, minStores) {
  const base = from === to ? `Dữ liệu ngày ${formatDateVN(from)}` : `Dữ liệu từ ${formatDateVN(from)} đến ${formatDateVN(to)}`;
  // Ghi rõ NGAY trong tiêu đề (web lẫn Excel/PDF) ngưỡng ĐANG ÁP DỤNG —
  // người xem biết ngay đang xem Top 200 với điều kiện "tối thiểu X siêu
  // thị", không phải đoán/hỏi lại, nhất là khi X khác mặc định 8.
  return `${base} — Tối thiểu ${minStores} siêu thị có bán`;
}

// getHeavyDwhPool() (bản 13.3, theo yêu cầu người dùng — VẪN gặp "Timeout:
// Request failed to complete in 90000ms" dù đã từng được hướng dẫn nới
// DWH_REQUEST_TIMEOUT_MS qua .env ở bản trước — cách đó phụ thuộc operator
// tự sửa + restart ĐÚNG mọi tiến trình pm2 cluster, dễ quên/lệch). Pool
// RIÊNG (timeout 10 phút), xem lib/heavyDwhPool.js — không đụng gì tới
// pool 'DWH' dùng chung (30s mặc định) cho báo cáo khác.
async function resolvePool() {
  return getHeavyDwhPool();
}

// Hôm nay theo giờ Việt Nam: trước 7 giờ sáng ngày UTC vẫn là hôm qua, sẽ bỏ sót tồn kho của hôm nay.
function todayVn() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// CHAIN_TYPE_MART/CHAIN_TYPE_MINIMART (bản mới, 17/12/2026) — 2 giá trị
// hợp lệ DUY NHẤT của `chainType` truyền vào buildActiveStores()/
// runTop200SaleSheet() bên dưới, khớp ĐÚNG giá trị etl.DiemStkMapping.LoaiChuoi
// (sau khi .toUpperCase()) — KHÔNG có giá trị thứ 3 "gộp chung" nữa (4
// sheet giờ LUÔN tách riêng đúng 1 trong 2 loại này).
const CHAIN_TYPE_MART = 'MART';
const CHAIN_TYPE_MINIMART = 'MINIMART';

// buildActiveStores(chainType) — danh sách siêu thị ĐANG HOẠT ĐỘNG
// (IsActive=1 VÀ có khai MaStkMoi) từ etl.DiemStkMapping, ĐÚNG LOẠI CHUỖI
// `chainType` (bắt buộc truyền, 'MART' hoặc 'MINIMART' — bản mới, theo
// yêu cầu người dùng 17/12/2026: "chia làm 4 [sheet] cho mart, mini mart
// riêng" — TRƯỚC ĐÂY hàm này không lọc theo loại chuỗi, trả về CẢ Mart
// lẫn Minimart gộp chung 1 danh sách), sắp theo Mã Điểm tăng dần — LUÔN
// đủ MỌI siêu thị ĐÚNG LOẠI (không phụ thuộc mã hàng nào có bán ở đó hay
// không — yêu cầu người dùng: "chiếu theo hàng ngang... hiện ra tồn kho
// của TỪNG siêu thị").
async function buildActiveStores(chainType, filterValues) {
  const diemMapping = scopedMapping(await loadDiemStkMapping(), await loadStoreScope(filterValues));
  const stores = [];
  for (const [maDiem, info] of diemMapping) {
    if (!info.maStkMoi || !info.maStkMoi.length) continue;
    // Loại KHO khỏi báo cáo (theo yêu cầu người dùng 15/12/2026 — "siêu
    // thị chỉ có 34 thôi, stk chỉ ra là mart, mini mart, kho. Nên chỉ
    // tính mart và mini mart") — etl.DiemStkMapping.LoaiChuoi đã khai
    // ĐẦY ĐỦ, SẠCH cho cả 36 mã Điểm đang hoạt động (MART/MINIMART/KHO,
    // không dòng nào NULL — đã xác nhận qua SQL thật), đúng 2 mã Kho
    // ("Kho Trung tâm BRG"/"BRG Retail Center") — KHÔNG phải siêu thị bán
    // lẻ thật, không nên có cột riêng lẫn tính vào "số siêu thị có bán".
    // Loại NGAY ở bước dựng activeStores này -> STK_ID của Kho sẽ KHÔNG
    // khớp được trong buildStkIdToDiemLookup() bên dưới -> dòng doanh thu/
    // SL ghi nhận dưới STK_ID của Kho (nếu có) tự động bị LOẠI khỏi CẢ
    // tổng doanh thu/SL xếp hạng LẪN số siêu thị có bán — Kho không phải
    // điểm bán lẻ, không nên tính vào xếp hạng "Top 200 sale" theo đúng ý
    // người dùng, không chỉ ẩn cột hiển thị.
    const loaiChuoi = (info.loaiChuoi || '').toUpperCase();
    if (loaiChuoi === 'KHO') continue;
    // Lọc ĐÚNG loại chuỗi đang xem (bản mới) — vì `chainType` chỉ nhận
    // đúng 'MART'/'MINIMART' (xem CHAIN_TYPE_MART/CHAIN_TYPE_MINIMART ở
    // trên), điều kiện này tự loại cả Kho (đã loại ở trên) lẫn loại chuỗi
    // CÒN LẠI không được yêu cầu.
    if (loaiChuoi !== chainType) continue;
    stores.push({ maDiem, tenSieuThi: info.tenSieuThi || null, stkIds: info.maStkMoi });
  }
  stores.sort((a, b) => {
    const na = Number(a.maDiem), nb = Number(b.maDiem);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.maDiem.localeCompare(b.maDiem);
  });
  return stores;
}

// buildStkIdToDiemLookup() — chiều ngược: STK_ID (kho HIỆN TẠI) -> maDiem
// — CHỈ khớp STK_ID nằm trong MaStkMoi của MỘT Mã Điểm nào đó; STK_ID cũ/
// đã nghỉ hoạt động (chỉ còn trong MaStkCu lịch sử, hoặc IsActive=0) KHÔNG
// khớp -> dòng doanh thu/SL của STK_ID đó bị LOẠI khỏi báo cáo (đúng yêu
// cầu người dùng "chỉ lấy kho hiện tại").
function buildStkIdToDiemLookup(activeStores) {
  const lookup = new Map();
  for (const store of activeStores) {
    for (const stk of store.stkIds) lookup.set(stk, store.maDiem);
  }
  return lookup;
}

// fetchChainSalesAggregate() — QUÉT TOÀN BỘ domain doanh thu trong khoảng
// ngày đang lọc, KHỬ TRÙNG (EntityCode, EventDate) ưu tiên SyncedAt mới
// nhất (xem chú thích đầu file — 2 job Live/Lịch sử chồng lắp), rồi CỘNG
// DỒN theo EntityCode (= 1 (STK_ID, Mã hàng) tại 1 siêu thị gốc, CHƯA quy
// đổi qua Mã Điểm — quy đổi ở bước gọi sau, xem buildChainTotals()).
// Chỉ lấy bán lẻ (bản 14.97, người dùng chốt 25/12/2026), giống Forecast Post, Weekly Post, Push Sale. Trước đó gồm cả bán buôn.
async function fetchChainSalesAggregate(pool, from, to) {
  const request = pool.request();
  request.input('domain', sql.VarChar(50), SALES_DOMAIN);
  request.input('dateFrom', sql.Date, from);
  request.input('dateTo', sql.Date, to);
  const result = await request.query(`
    SELECT
      EntityCode,
      MAX(StkId) AS StkId,
      MAX(MaHangInternal) AS MaHangInternal,
      MAX(SkuCode) AS SkuCode,
      MAX(ItemName) AS ItemName,
      SUM(Qty) AS QtySold,
      SUM(Rev) AS Revenue
    FROM (
      SELECT
        EntityCode,
        JSON_VALUE(Dimensions, '$.STK_ID') AS StkId,
        JSON_VALUE(Dimensions, '$.MaHang') AS MaHangInternal,
        JSON_VALUE(Dimensions, '$.MaHangHienThi') AS SkuCode,
        JSON_VALUE(Dimensions, '$.TenHang') AS ItemName,
        CAST(JSON_VALUE(Measures, '$.SoLuongBanLe') AS DECIMAL(18,4)) AS Qty,
        CAST(JSON_VALUE(Measures, '$.DoanhThuBanLe') AS DECIMAL(18,4)) AS Rev,
        ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate BETWEEN @dateFrom AND @dateTo
    ) Deduped
    WHERE __rn = 1
    GROUP BY EntityCode
  `);
  return result.recordset;
}

// buildChainTotals() — quy đổi mỗi dòng (STK_ID gốc, Mã hàng) sang ĐÚNG
// Mã Điểm hiện tại (bỏ dòng STK_ID không còn hiện hành), rồi cộng dồn
// TOÀN CHUỖI theo Mã hàng: tổng SL/Doanh thu + tập hợp Mã Điểm CÓ BÁN
// (SL>0) — dùng để xếp hạng VÀ để lọc "dưới 8 siêu thị" (người dùng xác
// nhận: đếm số siêu thị CÓ BÁN SL>0 trong khoảng ngày đang lọc).
function buildChainTotals(salesRows, stkIdToDiem) {
  const bySku = new Map();
  for (const row of salesRows) {
    // .trim() BẮT BUỘC (SỬA LỖI THẬT, phát hiện 15/12/2026 qua log chẩn
    // đoán TẠM THỜI bản 12.95 — cùng lớp lỗi ĐÃ GẶP VÀ ĐÃ SỬA ở bản 10.89
    // cho lib/doanhThuTongHopHcrcRunner.js:sumNganhHangByStk(), xem chú
    // thích đầy đủ ở đó) — cột STK_ID trong `Dimensions` của domain
    // `doanhthu_sku_nganhhang` KHÔNG được VIEW nguồn RTRIM (lưu nguyên
    // dạng CHAR có đệm khoảng trắng, vd "12171       "), khác hẳn
    // etl.DiemStkMapping.MaStkMoi (đã gọn sẵn, admin tự nhập/parseStkList()
    // đã .trim()) — KHÔNG trim ở đây khiến stkIdToDiem.get() KHÔNG BAO GIỜ
    // khớp được, toàn bộ báo cáo ra "Không có dữ liệu" dù cả danh sách
    // siêu thị LẪN dữ liệu doanh thu đều đúng khi kiểm tra riêng lẻ qua SQL.
    const maDiem = stkIdToDiem.get((row.StkId || '').trim());
    if (!maDiem) continue; // STK_ID không còn hiện hành -> bỏ qua
    const skuCode = row.SkuCode;
    if (!skuCode) continue;
    let entry = bySku.get(skuCode);
    if (!entry) {
      entry = { itemName: row.ItemName, totalQty: 0, totalRevenue: 0, storesWithSale: new Set() };
      bySku.set(skuCode, entry);
    }
    const qty = Number(row.QtySold) || 0;
    const revenue = Number(row.Revenue) || 0;
    entry.totalQty += qty;
    entry.totalRevenue += revenue;
    if (qty > 0) entry.storesWithSale.add(maDiem);
  }
  return bySku;
}

// resolveMinStores() — đọc filterValues.soSieuThiToiThieu (ô nhập số tự
// do, type 'numberMin' — xem FilterForm.jsx), BỎ TRỐNG/NHẬP SAI (không
// phải số, hoặc số ÂM) -> dùng mặc định DEFAULT_MIN_STORES_WITH_SALE (8).
// CHO PHÉP 0 (= không lọc gì theo số siêu thị, mọi mã hàng có SL>0 ở ÍT
// NHẤT 1 siêu thị đều coi là đạt) — hữu ích để đối chiếu xem đúng là
// ngưỡng gây ra "Không có dữ liệu" hay do nguyên nhân khác.
function resolveMinStores(filterValues) {
  const raw = filterValues && filterValues.soSieuThiToiThieu;
  if (raw === '' || raw === null || raw === undefined) return DEFAULT_MIN_STORES_WITH_SALE;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_MIN_STORES_WITH_SALE;
  return Math.floor(n);
}

function rankTop(bySku, sortKey, minStores) {
  const threshold = Number.isFinite(minStores) ? minStores : DEFAULT_MIN_STORES_WITH_SALE;
  const eligible = [...bySku.entries()].filter(([, v]) => v.storesWithSale.size >= threshold);
  eligible.sort((a, b) => (b[1][sortKey] - a[1][sortKey]) || a[0].localeCompare(b[0]));
  return eligible.slice(0, TOP_N);
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
const SKU_BATCH_SIZE = 400;

// fetchStockMap() — tồn kho GẦN NHẤT tính đến lúc chạy báo cáo (bao gồm cả
// dữ liệu HÔM NAY nếu job đồng bộ đã chạy — KHÁC bc-ton-kho-0 cố ý lùi 1
// ngày, xem chú thích đầu file) cho ĐÚNG tập (STK_ID hiện tại x Mã hàng
// HIỂN THỊ) cần hiển thị — chỉ query những Mã hàng ĐÃ lọt 1 trong 2 Top 200
// (tránh quét thừa toàn bộ domain tồn kho).
//
// ĐÍNH CHÍNH LẦN 2 (16/12/2026, xác nhận BẰNG SQL THẬT trên production,
// mã hàng 2007318758) — 2 bản "sửa"/"đính chính" TRƯỚC ĐÓ đều SAI, vì cả
// 2 đều mắc đúng 1 lỗi kiến trúc: GHÉP CHUỖI `<STK_ID>_<mã hàng>` rồi so
// khớp THẲNG bằng `EntityCode = ...` (qua loadLatestMeasureBefore()).
// Dữ liệu THẬT xác nhận:
//   - `EntityCode` thật = `"12201       _293187580000"` (STK_ID bên
//     trong EntityCode bị ĐỆM KHOẢNG TRẮNG CHAR, vd "12201" + 7 dấu cách =
//     đủ 12 ký tự, rồi mới nối "_" + mã hàng NỘI BỘ) — khớp THẲNG bằng với
//     STK_ID SẠCH (không đệm, từ etl.DiemStkMapping) KHÔNG BAO GIỜ đúng, vì
//     khoảng trắng đệm nằm GIỮA chuỗi (SQL Server chỉ bỏ qua khoảng trắng
//     THỪA Ở CUỐI khi so sánh `=`, không bỏ qua khoảng trắng ở giữa).
//   - Cột `MaChiNhanh` (dimension RIÊNG, KHÔNG phải phần ghép trong
//     EntityCode) lại HOÀN TOÀN SẠCH — "12201", đúng 5 ký tự, khớp thẳng
//     STK_ID trong etl.DiemStkMapping không cần xử lý gì thêm.
//   - Cột `MaHangHienThi` (dimension RIÊNG) = "2007318758" (ĐÚNG mã HIỂN
//     THỊ 10 chữ số) — KHÔNG PHẢI mã nội bộ 12 chữ số (ĐÍNH CHÍNH LẦN 1
//     ngày 16/12/2026 ở trên đã SAI khi kết luận ngược lại — mã nội bộ chỉ
//     nằm BÊN TRONG cách VIEW nguồn tự ghép EntityCode, KHÔNG được expose
//     ra như 1 dimension riêng để lọc).
// => Cách ĐÚNG (giống hệt lib/forecastPostCore.js:fetchStockMap(), ĐÃ xác
// nhận đúng từ trước): KHÔNG BAO GIỜ ghép chuỗi EntityCode để so khớp —
// luôn lọc qua 2 cột dimension THẬT `MaChiNhanh IN (...) AND
// MaHangHienThi IN (...)`, dùng mã HIỂN THỊ (skuCode, map key của
// `bySku`/`ranked` — ĐÃ CÓ SẴN, không cần tra thêm) thay cho
// `maHangInternal`.
async function fetchStockMap(dwhPool, activeStores, neededSkuCodes) {
  const codes = [...neededSkuCodes].filter(Boolean);
  if (!codes.length) return new Map();
  const allStkIds = [...new Set(activeStores.flatMap(s => s.stkIds))];
  if (!allStkIds.length) return new Map();

  const tomorrowISO = new Date(todayVn().getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const out = new Map();
  for (const skuBatch of chunk(codes, SKU_BATCH_SIZE)) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), STOCK_DOMAIN);
    request.input('beforeDate', sql.Date, tomorrowISO);
    const stkPlaceholders = allStkIds.map((s, i) => { request.input(`stk${i}`, sql.NVarChar(50), s); return `@stk${i}`; });
    const skuPlaceholders = skuBatch.map((c, i) => { request.input(`sku${i}`, sql.NVarChar(50), c); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaChiNhanh, MaHangHienThi, Value FROM (
        SELECT
          MaChiNhanh, MaHangHienThi,
          CAST(JSON_VALUE(Measures, '$.SoLuongTon') AS DECIMAL(18,4)) AS Value,
          ROW_NUMBER() OVER (PARTITION BY EntityCode ORDER BY EventDate DESC) AS rn
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate < @beforeDate
          AND MaChiNhanh IN (${stkPlaceholders.join(',')})
          AND MaHangHienThi IN (${skuPlaceholders.join(',')})
      ) t WHERE rn = 1
    `);
    // .trim() PHÒNG XA (xem review độc lập bản sửa này) — IN (...) của SQL
    // Server bỏ qua khoảng trắng THỪA Ở CUỐI khi so khớp, nên vẫn khớp
    // đúng candidate dù giá trị lưu có đệm; nhưng khi DÙNG LẠI giá trị SQL
    // TRẢ VỀ làm khoá Map (so sánh CHÍNH XÁC, không bỏ qua khoảng trắng),
    // phải .trim() để khoá luôn khớp đúng candidate sạch mà buildRows()
    // tra cứu, tránh lặp lại đúng lớp lỗi "đệm khoảng trắng" vừa sửa.
    for (const row of result.recordset) {
      const stk = (row.MaChiNhanh || '').trim();
      const sku = (row.MaHangHienThi || '').trim();
      out.set(`${stk}_${sku}`, row.Value);
    }
  }
  return out;
}

// fetchStockMapCached — bọc fetchStockMap() qua `requestCache` (bản
// 14.10, mirror ĐÚNG tên/cách dùng fetchStockMapCached() ở
// lib/forecastPostRunner.js), key = `chainType` + danh sách mã hàng ĐÃ
// SẮP XẾP. SỬA bản 17/12/2026 — THÊM `chainType` vào key (TRƯỚC ĐÓ key
// CHỈ có danh sách mã hàng, dựa trên giả định "activeStores luôn giống
// hệt nhau giữa mọi sheet trong CÙNG 1 request" — giả định đó ĐÃ SAI từ
// khi 4 sheet dùng 4 `activeStores` KHÁC NHAU theo `chainType`: nếu giữ
// nguyên key cũ, sheet Mart và sheet Minimart có thể TRÙNG key (cùng tập
// mã hàng lọt top) nhưng `activeStores`/`stkIds` bên trong mỗi lần gọi
// lại KHÁC NHAU — sheet chạy SAU sẽ ăn NHẦM kết quả tồn kho đã cache của
// sheet chạy TRƯỚC, tính theo đúng STK_ID của loại chuỗi KIA, ra tồn kho
// SAI cho mọi cột siêu thị).
async function fetchStockMapCached(dwhPool, activeStores, neededSkuCodes, requestCache, chainType) {
  const key = `${chainType}:${[...neededSkuCodes].sort().join(',')}`;
  return withRequestCache(requestCache, key, () => fetchStockMap(dwhPool, activeStores, neededSkuCodes));
}

// OTHER_METRIC_BY_SORT_KEY (bản mới 16/12/2026, theo file demo người
// dùng gửi) — mỗi sheet xếp hạng theo 1 chỉ số (doanh thu/số lượng),
// THÊM 1 cột ngay sau "Tên mặt hàng" hiện CHỈ SỐ ĐỐI NGƯỢC toàn chuỗi
// (sheet xếp theo doanh thu -> thêm cột số lượng; sheet xếp theo số
// lượng -> thêm cột doanh thu) — lấy thẳng từ `entry.totalQty`/
// `entry.totalRevenue` đã tính sẵn ở buildChainTotals(), không cần
// truy vấn thêm.
const OTHER_METRIC_BY_SORT_KEY = {
  totalRevenue: { key: 'totalQty', label: 'Số lượng bán lẻ toàn chuỗi' },
  totalQty: { key: 'totalRevenue', label: 'Doanh thu bán lẻ toàn chuỗi' }
};

// MAIN_METRIC_LABEL_BY_SORT_KEY (bản mới, SỬA LỖI THẬT theo báo cáo người
// dùng 21/12/2026 — "top 200 doanh thu mart lại lấy thành số lượng") —
// TRƯỚC bản này, mỗi sheet CHỈ có đúng 1 cột số liệu (chainOtherMetric,
// xem OTHER_METRIC_BY_SORT_KEY ở trên) hiện chỉ số ĐỐI NGƯỢC với sortKey
// đang xếp hạng — KHÔNG CÓ cột nào hiện chính chỉ số đang dùng để xếp
// hạng: sheet "Top 200 doanh thu cao nhất" chỉ thấy cột "Số lượng bán
// toàn chuỗi", không hề thấy cột doanh thu nào — đúng triệu chứng người
// dùng mô tả ("lại lấy thành số lượng"), dù việc XẾP HẠNG (rankTop() ở
// trên) vẫn đúng theo đúng sortKey, không cần sửa. Thêm cột MỚI
// `chainMainMetric` (đặt TRƯỚC `chainOtherMetric`, giữ nguyên cột đối
// chiếu cũ) hiện đúng chỉ số CHÍNH — LUÔN tra nhãn trực tiếp theo
// `sortKey` ở bảng này, KHÔNG suy luận qua OTHER_METRIC_BY_SORT_KEY (lồng
// 2 lớp tra cứu dễ đọc nhầm/gõ sai).
const MAIN_METRIC_LABEL_BY_SORT_KEY = {
  totalRevenue: 'Doanh thu bán lẻ toàn chuỗi',
  totalQty: 'Số lượng bán lẻ toàn chuỗi'
};

function buildColumns(activeStores, sortKey) {
  const other = OTHER_METRIC_BY_SORT_KEY[sortKey];
  const columns = [
    { key: 'stt', label: 'STT', width: 0.6 },
    { key: 'maHang', label: 'Mã hàng', width: 1.3 },
    { key: 'tenHang', label: 'Tên mặt hàng', width: 3.2 },
    { key: 'chainMainMetric', label: MAIN_METRIC_LABEL_BY_SORT_KEY[sortKey], width: 1.6 },
    { key: 'chainOtherMetric', label: other.label, width: 1.6 }
  ];
  for (const store of activeStores) {
    columns.push({
      key: `store_${store.maDiem}`,
      // Tên siêu thị + Mã Điểm trên CÙNG 1 DÒNG (KHÔNG hiện STK_ID thô —
      // theo đúng yêu cầu người dùng, 1 siêu thị có thể gộp nhiều STK_ID).
      // ĐÃ THỬ dùng ký tự xuống dòng (\n) để tách 2 dòng như demo ban đầu —
      // kiểm tra bằng file Excel/PDF xuất THẬT thì PHÁT HIỆN LỖI: cả 2 nơi
      // (lib/exportExcel.js nhánh tiêu đề PHẲNG, lib/exportPdf.js:wrapLines())
      // đều KHÔNG xử lý \n như 1 dấu xuống dòng — PDF còn làm MẤT HẲN phần
      // Mã Điểm sau \n (chỉ còn tên siêu thị), Excel thì dính liền không
      // dấu cách ("Trống(001)"). Dùng 1 dòng + dấu cách là cách AN TOÀN
      // DUY NHẤT với cả 3 nơi hiển thị (web/Excel/PDF) hiện có — không sửa
      // lại 2 hàm dùng chung đó (rủi ro ảnh hưởng mọi báo cáo khác).
      label: store.tenSieuThi ? `${store.tenSieuThi} (${store.maDiem})` : `(Mã Điểm ${store.maDiem})`,
      width: 1.4,
      highlightNonPositive: true
    });
  }
  return columns;
}

function buildRows(rankedList, activeStores, stockMap, sortKey) {
  const other = OTHER_METRIC_BY_SORT_KEY[sortKey];
  return rankedList.map(([skuCode, entry]) => {
    const row = {
      maHang: skuCode,
      tenHang: entry.itemName,
      chainMainMetric: entry[sortKey],
      chainOtherMetric: entry[other.key]
    };
    for (const store of activeStores) {
      let found = false;
      let sum = 0;
      for (const stkId of store.stkIds) {
        const val = stockMap.get(`${stkId}_${skuCode}`);
        if (val !== undefined && val !== null) { found = true; sum += val; }
      }
      row[`store_${store.maDiem}`] = found ? sum : null;
    }
    return row;
  });
}

// runTop200SaleSheet(..., chainType) — SỬA bản 17/12/2026 (theo yêu cầu
// người dùng "chia làm 4 [sheet] cho mart, mini mart riêng và sắp xếp
// theo số lượng cao đến thấp và doanh thu cao đến thấp") — thêm tham số
// `chainType` ('MART'/'MINIMART', xem CHAIN_TYPE_MART/CHAIN_TYPE_MINIMART
// ở trên) truyền THẲNG vào buildActiveStores() — mỗi sheet giờ chỉ xếp
// hạng + hiện cột tồn kho cho ĐÚNG 1 loại chuỗi, KHÔNG gộp chung Mart +
// Minimart vào 1 bảng xếp hạng như TRƯỚC bản này. Thứ tự sắp xếp CAO ĐẾN
// THẤP (theo đúng `sortKey`) giữ NGUYÊN không đổi (đã đúng từ trước, xem
// rankTop() ở trên: `eligible.sort((a, b) => (b[1][sortKey] -
// a[1][sortKey]) ...)`), KHÔNG cần sửa gì thêm cho phần sắp xếp.
//
// "Số siêu thị tối thiểu" (minStores, mặc định 8) GIỜ ĐẾM RIÊNG trong
// ĐÚNG tập activeStores của chainType đang xem (xác nhận người dùng) — KHÔNG
// còn đếm trên gộp cả 34 siêu thị như trước. Nếu 1 loại chuỗi có TỔNG SỐ
// siêu thị ÍT HƠN ngưỡng đang chọn, sheet đó sẽ ra rỗng — người dùng tự
// hạ ngưỡng qua bộ lọc "Số siêu thị tối thiểu" trên web nếu cần, KHÔNG
// phải lỗi code.
async function runTop200SaleSheet(definition, filterValues, pagination, sortKey, chainType) {
  const { from, to } = resolveRequestedRange(filterValues || {});
  let minStores = resolveMinStores(filterValues || {});
  const pool = await resolvePool();
  // requestCache (bản 14.10) — CHỈ CÓ khi gọi qua route /export-sheets
  // (routes/reports.js truyền `__heavyDataCache` qua filterValues, mirror
  // `__storeScope`) — "Lọc" 1 sheet bình thường trên web KHÔNG có field
  // này, withRequestCache() tự bỏ qua cache, luôn tải mới.
  //
  // fetchChainSalesAggregate() quét TOÀN BỘ domain `doanhthu_sku_nganhhang`
  // trong khoảng [from, to] — ĐỘC LẬP với `sortKey`/`chainType` (CẢ 4
  // sheet đọc CHUNG đúng 1 bộ dữ liệu THÔ này — việc lọc theo loại chuỗi
  // chỉ xảy ra SAU đó, ở bước buildChainTotals()/stkIdToDiem bên dưới,
  // dựa trên activeStores ĐÃ lọc đúng chainType — nên cache theo
  // `${from}:${to}` vẫn AN TOÀN dùng chung cho cả 4 sheet, không cần
  // thêm chainType vào key này) — bọc qua `requestCache` để các sheet
  // còn lại trong CÙNG 1 lượt "Xuất gộp" tái sử dụng NGAY, không quét lại
  // domain NẶNG NHẤT của báo cáo này nhiều lần (xem VERSION.md bản
  // 14.10). buildActiveStores() KHÔNG cần cache riêng — chỉ lặp qua
  // diemMapping đã tự có cache ở lib/diemStkMapping.js, không tự truy
  // vấn gì.
  const requestCache = filterValues && filterValues.__heavyDataCache;
  const [activeStores, salesRows] = await Promise.all([
    buildActiveStores(chainType, filterValues),
    withRequestCache(requestCache, `${from}:${to}`, () => fetchChainSalesAggregate(pool, from, to))
  ]);
  // Người chỉ được cấp vài siêu thị: không đòi mã hàng bán ở nhiều siêu thị hơn số được cấp.
  if (Array.isArray((filterValues || {}).__storeScope)) minStores = Math.min(minStores, activeStores.length);
  const stkIdToDiem = buildStkIdToDiemLookup(activeStores);
  const bySku = buildChainTotals(salesRows, stkIdToDiem);
  const ranked = rankTop(bySku, sortKey, minStores);
  const neededSkuCodes = new Set(ranked.map(([skuCode]) => skuCode).filter(Boolean));
  // fetchStockMapCached() — truyền `chainType` vào key (xem chú thích đầy
  // đủ ở hàm đó) để KHÔNG lẫn tồn kho giữa 2 loại chuỗi khi "Xuất gộp" cả
  // 4 sheet trong CÙNG 1 request.
  const stockMap = await fetchStockMapCached(pool, activeStores, neededSkuCodes, requestCache, chainType);

  const columns = buildColumns(activeStores, sortKey);
  const rows = buildRows(ranked, activeStores, stockMap, sortKey);
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });

  // displayTitle KHÔNG kèm tên sheet (titleSuffix) — route
  // /:reportId/export-sheets (routes/reports.js) TỰ nối thêm
  // "— ${opt.label}" vào đúng chỗ, giống ĐÚNG quy ước pushSale/forecastPost
  // (displayTitle của 2 báo cáo đó cũng chỉ ghi tên chiến dịch, không kèm
  // tên sheet) — nối cả 2 ở đây sẽ LẶP tên sheet 2 LẦN trong tiêu đề xuất.
  return {
    columns,
    rows: cappedRows,
    warnings,
    displayTitle: TITLE,
    periodLabel: buildPeriodLabel(from, to, minStores)
  };
}

async function runTop200SaleByRevenueMart(definition, filterValues, pagination) {
  return runTop200SaleSheet(definition, filterValues, pagination, 'totalRevenue', CHAIN_TYPE_MART);
}

async function runTop200SaleByRevenueMinimart(definition, filterValues, pagination) {
  return runTop200SaleSheet(definition, filterValues, pagination, 'totalRevenue', CHAIN_TYPE_MINIMART);
}

async function runTop200SaleByQtyMart(definition, filterValues, pagination) {
  return runTop200SaleSheet(definition, filterValues, pagination, 'totalQty', CHAIN_TYPE_MART);
}

async function runTop200SaleByQtyMinimart(definition, filterValues, pagination) {
  return runTop200SaleSheet(definition, filterValues, pagination, 'totalQty', CHAIN_TYPE_MINIMART);
}

// TOP200_SALE_SHEET_OPTIONS (SỬA bản 17/12/2026) — 4 sheet thay cho 2
// sheet cũ (gộp Mart+Minimart) — thứ tự: doanh thu Mart/Minimart trước,
// số lượng Mart/Minimart sau, GIỮ y hệt thứ tự ưu tiên "doanh thu trước
// số lượng" đã có từ TRƯỚC bản này (TOP200_SALE_DEFAULT_SHEET vẫn là
// sheet ĐẦU TIÊN của mảng — nay là "doanh thu — Mart").
const TOP200_SALE_SHEET_OPTIONS = [
  { value: 'doanhThuMart', label: 'Top 200 doanh thu cao nhất — Mart', runFn: runTop200SaleByRevenueMart },
  { value: 'doanhThuMinimart', label: 'Top 200 doanh thu cao nhất — Minimart', runFn: runTop200SaleByRevenueMinimart },
  { value: 'soLuongMart', label: 'Top số 200 SL cao nhất — Mart', runFn: runTop200SaleByQtyMart },
  { value: 'soLuongMinimart', label: 'Top số 200 SL cao nhất — Minimart', runFn: runTop200SaleByQtyMinimart }
];
const TOP200_SALE_SHEET_RUNNERS = Object.fromEntries(TOP200_SALE_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const TOP200_SALE_DEFAULT_SHEET = TOP200_SALE_SHEET_OPTIONS[0].value;

async function runTop200SaleReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || TOP200_SALE_DEFAULT_SHEET;
  const runFn = TOP200_SALE_SHEET_RUNNERS[sheet] || TOP200_SALE_SHEET_RUNNERS[TOP200_SALE_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

module.exports = {
  runTop200SaleReport, TOP200_SALE_SHEET_OPTIONS, TOP200_SALE_SHEET_RUNNERS, TOP200_SALE_DEFAULT_SHEET,
  runTop200SaleByRevenueMart, runTop200SaleByRevenueMinimart, runTop200SaleByQtyMart, runTop200SaleByQtyMinimart,
  // exports phục vụ test thủ công/kịch bản đối chiếu — KHÔNG dùng ở nơi khác.
  buildActiveStores, buildStkIdToDiemLookup, buildChainTotals, rankTop, resolveMinStores
};
