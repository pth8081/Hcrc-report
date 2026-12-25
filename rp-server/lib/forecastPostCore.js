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
const { fetchSupplierInfoByMaHang } = require('./supplierLookup');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
// STOCK_DOMAIN (bản 12.85) — ĐÃ dùng cho bc-top-200-sale (xem
// lib/top200SaleRunner.js). Dimensions domain này CHỈ có `MaChiNhanh`
// (= STK_ID)/`TenChiNhanh`/`MaHangHienThi` (= SKU_CODE hiển thị)/`TenHang`
// (xem `etl/scripts/seedZeroStockSkuSync.js`) — KHÔNG có `STK_ID`/`MaHang`
// (mã nội bộ) như domain `doanhthu_sku_nganhhang`. fetchStockMap() bên
// dưới PHẢI lọc đúng `MaChiNhanh`/`MaHangHienThi` (2 lần SỬA LỖI THẬT phát
// hiện qua review độc lập — xem chú thích đầy đủ ở fetchStockMap()), KHÔNG
// được tự ghép EntityCode thẳng bằng mã người dùng gõ, cũng KHÔNG được lọc
// theo `StkId`/`MaHang` (2 computed column CHỈ đúng cho
// `doanhthu_sku_nganhhang`) — cả 2 cách sai đó đều khiến "Tồn kho ngày
// TODAY" ÂM THẦM luôn ra "—" dù dữ liệu tồn kho THẬT SỰ CÓ.
const STOCK_DOMAIN = 'tonkho_sku';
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

// diffDaysISO(a, b) — số ngày a − b (a SAU b -> dương).
function diffDaysISO(a, b) {
  const da = new Date(`${a}T00:00:00Z`);
  const db = new Date(`${b}T00:00:00Z`);
  return Math.round((da.getTime() - db.getTime()) / 86400000);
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
  // ORDER BY MaHang, Id (thêm `, Id` qua review độc lập, bản 14.45) — từ
  // khi 1 mã hàng CÓ THỂ có NHIỀU dòng Target (xem findTargetsForStore() ở
  // rp-server/lib/forecastPostRunner.js), nếu admin lỡ khai 2 dòng CHỒNG
  // LẤN phạm vi (cùng khớp 1 Mã Điểm — hiếm, coi là lỗi nhập liệu của
  // admin), "dòng nào thắng" PHẢI ổn định giữa các lần chạy báo cáo (chỉ
  // `ORDER BY MaHang` không đảm bảo thứ tự khi nhiều dòng trùng MaHang).
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT Id, MaHang, SkuName, MaDiemApDung, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, GiaBan, GiaKM, SchemeKM, MaHangTangKem, Hot, DonViSanPham
    FROM dwh.ForecastPostTargets WHERE CampaignId = @campaignId ORDER BY MaHang, Id
  `);
  return result.recordset.map(r => {
    const apDungRaw = (r.MaDiemApDung || '').trim();
    const isAll = apDungRaw.toUpperCase() === ALL_STORES_SENTINEL;
    return {
      maHang: r.MaHang,
      skuName: r.SkuName || null,
      maDiemApDung: isAll ? ALL_STORES_SENTINEL : parseMaDiemList(apDungRaw),
      maDiemLoaiTru: parseMaDiemList(r.MaDiemLoaiTru),
      // apDungMart/apDungMinimart/maDiemLoaiTruMart/maDiemLoaiTruMinimart
      // (bản mới 16/12/2026) — xem matchesChainTypeScope() bên dưới.
      apDungMart: (r.ApDungMart || '').trim().toUpperCase() === ALL_STORES_SENTINEL,
      maDiemLoaiTruMart: parseMaDiemList(r.MaDiemLoaiTruMart),
      apDungMinimart: (r.ApDungMinimart || '').trim().toUpperCase() === ALL_STORES_SENTINEL,
      maDiemLoaiTruMinimart: parseMaDiemList(r.MaDiemLoaiTruMinimart),
      // giaBan/giaKM/schemeKM/maHangTangKem/hot/donViSanPham (bản 12.85,
      // theo yêu cầu người dùng — file mẫu "Demo-Forecast-Post-2-sheet")
      // — THAY HẲN soLuongKeHoach/doanhThuKeHoach/loiNhuanKeHoach cũ (xem
      // dwh/schema.sql) — nhập tay ĐỘC LẬP với dwh.ForecastPostPricing
      // (sheet "Chi tiết theo siêu thị"), CẤP CẢ chiến dịch (không theo
      // từng siêu thị).
      giaBan: r.GiaBan,
      giaKM: r.GiaKM,
      schemeKM: r.SchemeKM,
      maHangTangKem: r.MaHangTangKem,
      // hot (bản mới 21/12/2026, theo yêu cầu người dùng) — LƯU NGUYÊN
      // VĂN chuỗi đã nhập (TRƯỚC ĐÂY chỉ là cờ boolean `!!r.Hot`) — xem
      // dwh.ForecastPostTargets.Hot (đổi từ BIT sang NVARCHAR(50)).
      hot: r.Hot || null,
      donViSanPham: r.DonViSanPham
    };
  });
}

function matchesScope(target, maDiem) {
  if (!target || !maDiem) return false;
  if (target.maDiemApDung === ALL_STORES_SENTINEL) return !target.maDiemLoaiTru.has(maDiem);
  return target.maDiemApDung.has(maDiem);
}

// matchesChainTypeScope — LỚP LỌC THÊM theo LOẠI CHUỖI (bản mới 16/12/2026):
// 2 việc GỘP LÀM 1 (cả 2 đều dựa vào `diemMapping.get(maDiem).loaiChuoi` —
// etl.DiemStkMapping.LoaiChuoi, "MART"/"MINIMART"/"KHO"):
// 1. LOẠI TRỪ KHO VÔ ĐIỀU KIỆN (theo yêu cầu người dùng 16/12/2026: "báo
//    cáo forecast post chỉ lấy số liệu của mart và mini mart, không lấy
//    kho... loại trừ kho đã được định nghĩa ở chỉ tiêu ánh xạ mã STK rồi")
//    — ÁP DỤNG LUÔN, KHÔNG phụ thuộc "Áp dụng Mart/Minimart" có được điền
//    hay không (khác hẳn lớp lọc #2 bên dưới, CHỈ kích hoạt khi có điền) —
//    mirror ĐÚNG lib/top200SaleRunner.js:buildActiveStores() (cùng 1 quy
//    tắc "Kho không phải điểm bán lẻ", áp dụng cho MỌI báo cáo trừ "Báo
//    cáo tổng hợp doanh thu siêu thị (HCRC và LDTD)" — báo cáo DUY NHẤT
//    được phép tính cả doanh thu Kho, KHÔNG áp dụng ở đây).
// 2. LỚP LỌC THÊM (TUỲ CHỌN) theo "Áp dụng Mart"/"Áp dụng Minimart" — GIAO
//    (AND) với scope cũ (matchesScope()/matchesMaDiemFilter()), người dùng
//    xác nhận qua AskUserQuestion: "Lớp LỌC THÊM, giao (AND)...". CHỈ kích
//    hoạt (thu hẹp thêm) khi record có điền ÍT NHẤT 1 trong 2
//    apDungMart/apDungMinimart — để trống CẢ 2 (mặc định) = KHÔNG thu hẹp
//    thêm gì NGOÀI việc loại Kho ở mục 1.
// maDiem=null (STK_ID không khớp Mã Điểm nào đang hoạt động, xem
// buildDailySeriesByMaHang()) -> diemMapping.get(null) = undefined ->
// loaiChuoi='' -> KHÔNG PHẢI 'KHO' nên KHÔNG bị loại ở mục 1 (giữ nguyên
// hành vi cũ — matchesScope()/matchesMaDiemFilter() đã tự xử lý null phù
// hợp ở từng sheet), nhưng bị loại ở mục 2 nếu trục Mart/Minimart đang
// kích hoạt (không thể phân loại Mart/Minimart cho 1 STK_ID không rõ Mã
// Điểm).
function matchesChainTypeScope(record, maDiem, diemMapping) {
  const info = diemMapping ? diemMapping.get(maDiem) : null;
  const loaiChuoi = info ? (info.loaiChuoi || '').toUpperCase() : '';
  if (loaiChuoi === 'KHO') return false;
  const engaged = record.apDungMart || record.apDungMinimart;
  if (!engaged) return true;
  if (loaiChuoi === 'MART') return record.apDungMart && !record.maDiemLoaiTruMart.has(maDiem);
  if (loaiChuoi === 'MINIMART') return record.apDungMinimart && !record.maDiemLoaiTruMinimart.has(maDiem);
  return false;
}

// ============================================================================
// Chỉ tiêu cấp MÃ ĐIỂM + MÃ HÀNG (Pricing)
// ============================================================================
async function loadPricing(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaDiem, MaDiemLoaiTru, ApDungMart, MaDiemLoaiTruMart, ApDungMinimart, MaDiemLoaiTruMinimart, MaHang, GiaBan, GiaKM, SchemeKM, MaHangTangKem
    FROM dwh.ForecastPostPricing WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
  `);
  return result.recordset.map(r => ({
    maDiem: r.MaDiem,
    // maDiemLoaiTru (bản mới) — CHỈ có ý nghĩa khi maDiem=ALL_STORES_SENTINEL
    // (xem matchesMaDiemFilter()/stkIdsForMaDiem() bên dưới) — parseMaDiemList()
    // trả về Set rỗng khi NULL/trống, mirror ĐÚNG cách Targets.maDiemLoaiTru
    // đã làm ở loadTargets() phía trên.
    maDiemLoaiTru: parseMaDiemList(r.MaDiemLoaiTru),
    // apDungMart/apDungMinimart/maDiemLoaiTruMart/maDiemLoaiTruMinimart
    // (bản mới 16/12/2026) — mirror ĐÚNG loadTargets() ở trên, xem
    // matchesChainTypeScope().
    apDungMart: (r.ApDungMart || '').trim().toUpperCase() === ALL_STORES_SENTINEL,
    maDiemLoaiTruMart: parseMaDiemList(r.MaDiemLoaiTruMart),
    apDungMinimart: (r.ApDungMinimart || '').trim().toUpperCase() === ALL_STORES_SENTINEL,
    maDiemLoaiTruMinimart: parseMaDiemList(r.MaDiemLoaiTruMinimart),
    maHang: r.MaHang, giaBan: r.GiaBan, giaKM: r.GiaKM,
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

  // SỬA LỖI HIỆU NĂNG THẬT (bản 13.6, theo yêu cầu người dùng — Forecast
  // Post VẪN 504 ở ĐÚNG mốc ~10 phút dù đã nới timeout (bản 13.3) VÀ đã
  // chạy bảo trì index (REORGANIZE/REBUILD) — nghĩa là đây KHÔNG còn là
  // vấn đề timeout hay fragmentation, mà là TRUY VẤN THẬT SỰ quá chậm).
  // Bản 13.0 từng gộp 2 câu `WHERE MaHang IN (...)`/`WHERE MaHangHienThi
  // IN (...)` thành 1 câu `(MaHang IN (...) OR MaHangHienThi IN (...))`
  // để giảm 2 round-trip CSDL xuống 1 — nhưng ĐÂY LÀ ANTI-PATTERN kinh
  // điển của SQL Server: `(A IN (list lớn) OR B IN (list lớn))` khi A/B
  // là 2 CỘT KHÁC NHAU, MỖI cột có 1 index RIÊNG (IX_ReportFacts_MaHang,
  // IX_ReportFacts_MaHangHienThi — xem dwh/schema.sql) khiến optimizer
  // RẤT KHÓ dùng index seek cho cả 2 nhánh OR cùng lúc — thường quay về
  // SCAN TOÀN BỘ bảng cho khoảng `EventDate` đang lọc (ở đây là 365 ngày
  // — AVERAGE_LOOKBACK_DAYS) thay vì seek đúng SKU_BATCH_SIZE=400 mã
  // hàng cần — CHẬM HƠN HẲN so với 2 câu tách riêng dù tốn thêm 1 round-
  // trip. TÁCH LẠI thành 2 câu (mỗi câu CHỈ IN theo ĐÚNG 1 cột, seek được
  // đúng 1 index), chạy SONG SONG (Promise.all, không phải tuần tự) để
  // không mất thời gian chờ thêm so với bản gộp — vẫn giữ collectRow() để
  // khử trùng theo Id như cũ (1 dòng có thể khớp CẢ 2 câu nếu MaHang và
  // MaHangHienThi trùng giá trị nhập vào, hiếm nhưng không sai nếu có).
  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    const buildRequest = () => {
      const request = dwhPool.request();
      request.input('domain', sql.VarChar(50), SALES_DOMAIN);
      request.input('from', sql.Date, from);
      request.input('to', sql.Date, to);
      const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
      return { request, placeholders };
    };
    const byMaHang = buildRequest();
    const byMaHangHienThi = buildRequest();
    const [resultByMaHang, resultByMaHangHienThi] = await Promise.all([
      byMaHang.request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND MaHang IN (${byMaHang.placeholders.join(',')})
      `),
      byMaHangHienThi.request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND MaHangHienThi IN (${byMaHangHienThi.placeholders.join(',')})
      `)
    ]);
    for (const row of resultByMaHang.recordset) collectRow(row);
    for (const row of resultByMaHangHienThi.recordset) collectRow(row);
  }

  const out = [];
  for (const row of dedupeRowsByEntityDate(rawRows)) {
    const maHang = candidateToMaHang.get(row.MaHang) || candidateToMaHang.get(row.MaHangHienThi);
    if (!maHang) continue;
    const dims = JSON.parse(row.Dimensions || '{}');
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    out.push({
      maHang,
      // .trim() BẮT BUỘC (SỬA LỖI THẬT, phát hiện 15/12/2026 qua Top 200
      // Sale — cùng domain doanhthu_sku_nganhhang — xem chú thích đầy đủ ở
      // lib/top200SaleRunner.js:buildChainTotals()/lib/doanhThuTongHopHcrcRunner.js
      // bản 10.89) — cột STK_ID trong Dimensions KHÔNG được VIEW nguồn
      // RTRIM (CHAR đệm khoảng trắng, vd "12171       ") — KHÔNG trim ở
      // đây khiến buildStkIdLookup() (lib/diemStkMapping.js, key đã gọn)
      // KHÔNG BAO GIỜ khớp được, TB 15 ngày/TB 15 ngày cao nhất ra rỗng dù
      // dữ liệu doanh thu thật tồn tại.
      stkId: (dims.STK_ID || '').trim() || null,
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
// gom raw rows thành Map<maHang, Map<maDiem, Array<{date, qty, revenue,
// profit}>>> (dịch stkId -> maDiem qua buildStkIdLookup() — xem
// lib/diemStkMapping.js).
//
// TỐI ƯU HIỆU NĂNG (theo báo cáo người dùng 15/12/2026 — sheet "Chi tiết
// theo siêu thị" có thể lên tới hàng nghìn dòng, vd 200 mã hàng x 19 siêu
// thị = 3800 dòng): TRƯỚC ĐÂY byMaHang.get(maHang) trả về 1 MẢNG PHẲNG gồm
// MỌI siêu thị gộp chung — mỗi dòng Pricing (1 mã hàng + 1 siêu thị cụ
// thể) phải QUÉT LẠI TOÀN BỘ mảng đó (gồm dữ liệu của TẤT CẢ siêu thị khác
// của mã hàng này trong 365 ngày) rồi mới lọc đúng 1 siêu thị cần — với N
// siêu thị bán cùng 1 mã hàng, mảng đó bị quét lại N LẦN thay vì 1 lần,
// chính là nguyên nhân chậm thật sự (không phải do truy vấn SQL, xem lại
// fetchRawDailyRows() — vẫn 1 truy vấn DUY NHẤT, có chỉ mục). Giờ NHÓM
// SẴN theo maDiem (kể cả maDiem=null — STK_ID không còn hiện hành, xem
// chú thích ở vòng lặp bên dưới) NGAY tại đây, 1 LẦN DUY NHẤT — mỗi dòng
// Pricing giờ chỉ cần lặp qua SỐ SIÊU THỊ THẬT của đúng mã hàng đó (xem
// topDaysAverage()/average15DaysAnnualized() bên dưới), KHÔNG đổi công
// thức/kết quả hiển thị, chỉ đổi cách tính cho nhanh hơn.
// ============================================================================
function buildDailySeriesByMaHang(rawRows, stkIdLookup) {
  const byMaHang = new Map(); // maHang -> Map<maDiem, Array<{date,qty,revenue,profit}>>
  const namesByMaHang = new Map();
  for (const row of rawRows) {
    const stkInfo = row.stkId ? stkIdLookup.get(row.stkId) : null;
    // maDiem=null (STK_ID không còn hiện hành, không khớp Mã Điểm nào) —
    // GIỮ NGUYÊN làm 1 "nhóm" riêng (key null trong Map con) thay vì bỏ
    // qua — matchesMaDiemFilter()/matchesScope() tự quyết định dòng null
    // này có tính vào phạm vi "All" hay không, KHÔNG đổi hành vi cũ (mảng
    // phẳng trước đây vẫn đưa MỌI dòng, kể cả maDiem=null, vào isInScope()).
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    if (!byMaHang.has(row.maHang)) byMaHang.set(row.maHang, new Map());
    const byMaDiem = byMaHang.get(row.maHang);
    if (!byMaDiem.has(maDiem)) byMaDiem.set(maDiem, []);
    byMaDiem.get(maDiem).push({ date: row.date, qty: row.qty, revenue: row.revenue, profit: row.profit });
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
// maDiemLoaiTru (bản mới, tham số thứ 2) — Set<string>, CHỈ có ý nghĩa khi
// maDiemFilter=ALL_STORES_SENTINEL (mirror ĐÚNG matchesScope() của Targets
// — "All trừ 1 vài điểm") — truyền `null`/Set rỗng khi dòng Pricing đang
// khớp 1 Mã Điểm cụ thể (không áp dụng loại trừ).
function matchesMaDiemFilter(maDiemFilter, maDiemLoaiTru, maDiem) {
  if (maDiemFilter === ALL_STORES_SENTINEL) return !maDiemLoaiTru || !maDiemLoaiTru.has(maDiem);
  return maDiem === maDiemFilter;
}

// topDaysAverage — "TỔNG 15 NGÀY CAO NHẤT" (ĐÍNH CHÍNH 16/12/2026, theo
// yêu cầu người dùng — trước đó hàm này SAI khi còn chia tổng cho 15,
// hiển thị nhãn "TB 15 ngày cao nhất" — sinh ra nghịch lý SAI thấy rõ: 1
// bình quân/NGÀY của 15 ngày bán tốt nhất lại hiện thấp hơn cả "TB 15
// ngày" vốn đã là TỔNG của cả 15 ngày — 2 cột hiện cạnh nhau nhưng khác
// hẳn ĐƠN VỊ. Người dùng xác nhận: "tính lại là Tổng 15 ngày cao nhất
// không phải TB 15 ngày cao nhất" — ĐÚNG đơn vị với "TB 15 ngày" (vốn
// cũng là 1 TỔNG 15-ngày-quy-đổi, xem average15DaysAnnualized() bên
// dưới) VÀ đúng ý nghĩa dùng làm "nền" đặt hàng ở resolveOrderBaseline()/
// computeSoLuongDuKienDatHang() (phải là lượng CẦN CÓ cho CẢ 15 ngày bán
// tốt nhất, không phải lượng bán/1-ngày).
// Trong [scanFrom,scanTo] (= AVERAGE_LOOKBACK_DAYS ngày lùi từ "ngày lấy
// báo cáo"), cộng dồn SL/Doanh số/Lợi nhuận CẢ chuỗi NGÀY đó (mọi siêu thị
// khớp `isInScope`, KHÔNG loại trừ ngày KM) thành 1 bộ {qty,revenue,profit}
// /NGÀY, chọn ĐÚNG TOP_DAYS_COUNT (15) NGÀY có DOANH SỐ cao nhất (theo yêu
// cầu người dùng 14/12/2026: "SL/Lợi nhuận lấy của ĐÚNG 15 ngày đã chọn
// theo doanh số", KHÔNG chọn top-15 riêng cho từng chỉ số) rồi TRẢ VỀ
// TỔNG (KHÔNG chia cho 15) CẢ 3 chỉ số trên ĐÚNG 15 ngày đó — những ngày
// KHÔNG có dữ liệu trong cửa sổ coi là 0 (vẫn tính vào 365 ngày, chỉ
// không lọt vào top-15 trừ khi mã hàng CHƯA đủ 15 ngày có doanh số). Trả
// `{qty:null,revenue:null,profit:null}` nếu KHÔNG siêu thị nào khớp
// `isInScope` TRONG ĐÚNG [scanFrom,scanTo] (chưa từng bán trong kỳ
// này, "—" đúng nghĩa KHÔNG CÓ DỮ LIỆU để so sánh — khác 0đ THẬT).
function topDaysAverage(groupedByMaDiem, isInScope, scanFrom, scanTo) {
  const empty = { qty: null, revenue: null, profit: null };
  if (!groupedByMaDiem || !groupedByMaDiem.size) return empty;
  let hasMatch = false;
  const byDate = new Map(); // ngày -> {qty,revenue,profit}
  // Lặp qua TỪNG NHÓM siêu thị (xem buildDailySeriesByMaHang() — thường
  // chỉ vài chục nhóm/mã hàng) thay vì MỌI dòng — isInScope() chỉ cần gọi
  // 1 LẦN/nhóm, bỏ hẳn nhóm không khớp mà KHÔNG phải duyệt từng dòng bên
  // trong nhóm đó (tối ưu hiệu năng, xem chú thích buildDailySeriesByMaHang()).
  for (const [maDiem, rows] of groupedByMaDiem) {
    if (!isInScope(maDiem)) continue;
    for (const e of rows) {
      if (e.date < scanFrom || e.date > scanTo) continue;
      hasMatch = true;
      let acc = byDate.get(e.date);
      if (!acc) { acc = { qty: 0, revenue: 0, profit: 0 }; byDate.set(e.date, acc); }
      acc.qty += e.qty; acc.revenue += e.revenue; acc.profit += e.profit;
    }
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
  // TRẢ VỀ TỔNG (KHÔNG chia cho top.length) — xem chú thích đầy đủ ở đầu
  // hàm (ĐÍNH CHÍNH 16/12/2026).
  return {
    qty: top.reduce((sum, v) => sum + v.qty, 0),
    revenue: top.reduce((sum, v) => sum + v.revenue, 0),
    profit: top.reduce((sum, v) => sum + v.profit, 0)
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
function average15DaysAnnualized(groupedByMaDiem, isInScope, from, to) {
  let hasMatch = false;
  let sumQty = 0, sumRevenue = 0, sumProfit = 0;
  // Lặp qua TỪNG NHÓM siêu thị trước (xem chú thích topDaysAverage() ở
  // trên — cùng tối ưu, isInScope() chỉ gọi 1 lần/nhóm thay vì 1 lần/dòng).
  for (const [maDiem, rows] of groupedByMaDiem || []) {
    if (!isInScope(maDiem)) continue;
    for (const e of rows) {
      if (e.date < from || e.date > to) continue;
      hasMatch = true;
      sumQty += e.qty; sumRevenue += e.revenue; sumProfit += e.profit;
    }
  }
  if (!hasMatch) return { qty: null, revenue: null, profit: null };
  return {
    qty: (sumQty / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT,
    revenue: (sumRevenue / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT,
    profit: (sumProfit / AVERAGE_LOOKBACK_DAYS) * TOP_DAYS_COUNT
  };
}

// Mã NCC/Tên NCC — tra qua lib/supplierLookup.js (tách ra bản 12.99, dùng
// CHUNG với lib/stockAlertRunner.js). CHƯA tra được "ĐVT" (không có domain
// nào phơi sẵn cột này) — để trống ở bản đầu, xem ghi chú trong
// bc-forecast-post.md.

// ============================================================================
// Tồn kho + "Số lượng dự kiến phải đặt hàng" (sheet "Chi tiết theo siêu
// thị", bản 12.85, theo yêu cầu người dùng — file mẫu
// "Demo-Forecast-Post-2-sheet") — xem STOCK_DOMAIN ở đầu file.
// ============================================================================

// allStkIdsAcrossChain — DANH SÁCH mã kho HIỆN TẠI (MaStkMoi) của MỌI
// siêu thị đang hoạt động trong diemMapping — dùng khi Pricing.MaDiem =
// ALL_STORES_SENTINEL (giá/scheme giống nhau TOÀN CHUỖI — người dùng xác
// nhận Tồn kho TODAY khi đó = TỔNG tồn kho toàn chuỗi, ĐÚNG tinh thần
// "ALL khớp MỌI siêu thị" đã dùng cho TB 15 ngày ở matchesMaDiemFilter()).
function allStkIdsAcrossChain(diemMapping) {
  const out = [];
  for (const info of diemMapping.values()) {
    for (const stk of info.maStkMoi || []) out.push(stk);
  }
  return out;
}

// maDiemLoaiTru (bản mới) — Set<string>, CHỈ áp dụng khi maDiem=ALL_STORES_SENTINEL
// (mirror ĐÚNG matchesMaDiemFilter() ở trên) — loại các Mã Điểm trong tập
// này khỏi tổng tồn kho "Tất cả siêu thị trừ...".
function stkIdsForMaDiem(diemMapping, maDiem, maDiemLoaiTru) {
  if (maDiem === ALL_STORES_SENTINEL) {
    if (!maDiemLoaiTru || !maDiemLoaiTru.size) return allStkIdsAcrossChain(diemMapping);
    const out = [];
    for (const [code, info] of diemMapping.entries()) {
      if (maDiemLoaiTru.has(code)) continue;
      for (const stk of info.maStkMoi || []) out.push(stk);
    }
    return out;
  }
  const info = diemMapping.get(maDiem);
  return info ? (info.maStkMoi || []) : [];
}

// fetchStockMap — Tồn kho GẦN NHẤT tính đến LÚC CHẠY BÁO CÁO (bao gồm cả
// đồng bộ HÔM NAY nếu đã chạy — mirror ĐÚNG quy ước
// lib/top200SaleRunner.js:fetchStockMap(), KHÁC bc-ton-kho-0 cố ý lùi 1
// ngày) cho TOÀN BỘ (STK_ID hiện tại × Mã hàng cần) — quét 1 LẦN DUY NHẤT
// cho mọi dòng Pricing (kể cả dòng "ALL"), sumStockForPricingRow() bên
// dưới tự cộng dồn ĐÚNG phạm vi của TỪNG dòng từ map chung này.
//
// 2 LẦN SỬA LỖI THẬT qua review độc lập (cả 2 đều khiến "Tồn kho ngày
// TODAY" ÂM THẦM ra "—" dù dữ liệu tồn kho THẬT SỰ CÓ):
// 1. Bản ĐẦU khớp thẳng EntityCode = STK_ID + '_' + Mã hàng NGƯỜI DÙNG GÕ
//    (`loadLatestMeasureBefore()`) — nhưng `bc-forecast-post.md` dặn admin
//    gõ "Mã hàng = SKU_CODE trên DSMART16" (mã HIỂN THỊ), trong khi
//    EntityCode thật của `tonkho_sku` dùng SKU_ID (mã NỘI BỘ) — khác mã
//    hiển thị với rất nhiều mã hàng.
// 2. SỬA LẦN 1 đổi sang lọc theo `StkId`/`MaHang` (2 computed column trích
//    `$.STK_ID`/`$.MaHang` từ Dimensions) — ĐÚNG cho domain
//    `doanhthu_sku_nganhhang`, NHƯNG `tonkho_sku` KHÔNG CÓ 2 key đó trong
//    Dimensions — xem `etl/scripts/seedZeroStockSkuSync.js`
//    (`dimensionColumns: ['MaChiNhanh', 'TenChiNhanh', 'MaHangHienThi',
//    'TenHang']`) — mã kho nằm ở key `MaChiNhanh`, và domain này KHÔNG có
//    mã hàng nội bộ riêng, CHỈ có `MaHangHienThi` (mã hiển thị/SKU_CODE —
//    ĐÚNG NGAY mã admin đã gõ, không cần khớp 2 cột như
//    `fetchRawDailyRows()` ở trên).
// ĐANG DÙNG (đúng): lọc `MaChiNhanh IN (...) AND MaHangHienThi IN (...)`,
// map ngược kết quả về ĐÚNG mã NGƯỜI DÙNG đã gõ qua `candidateToMaHang` —
// `sumStockForPricingRow()` bên dưới vẫn tra cứu bằng `maHangInternal` =
// CHÍNH mã người dùng gõ (Targets/Pricing.MaHang), không đổi.
// { day: '2026-12-25', time: '09:15' } theo giờ Việt Nam.
function vietnamDateTime(date) {
  const vn = new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return { day: vn.slice(0, 10), time: vn.slice(11, 16) };
}

// Kết quả có thêm `syncedAt`: lần đồng bộ gần nhất trong các dòng tồn đã lấy, để báo cáo ghi đúng ngày giờ của tồn kho (bản 14.97).
async function fetchStockMap(dwhPool, diemMapping, maHangList) {
  if (!maHangList.length) return new Map();
  const allStkIds = allStkIdsAcrossChain(diemMapping);
  if (!allStkIds.length) return new Map();

  const candidateToMaHang = new Map();
  for (const m of maHangList) candidateToMaHang.set(m, m);
  const candidates = [...candidateToMaHang.keys()];
  const tomorrow = addDaysISO(vietnamDateTime(new Date()).day, 1); // theo giờ Việt Nam: trước 7 giờ sáng ngày UTC vẫn là hôm qua, sẽ bỏ sót tồn kho hôm nay

  const out = new Map();
  for (const skuBatch of chunk(candidates, SKU_BATCH_SIZE)) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), STOCK_DOMAIN);
    request.input('beforeDate', sql.Date, tomorrow);
    const stkPlaceholders = allStkIds.map((s, i) => { request.input(`stk${i}`, sql.NVarChar(50), s); return `@stk${i}`; });
    const skuPlaceholders = skuBatch.map((c, i) => { request.input(`sku${i}`, sql.NVarChar(50), c); return `@sku${i}`; });
    const result = await request.query(`
      SELECT MaChiNhanh, MaHangHienThi, Value, SyncedAt FROM (
        SELECT
          MaChiNhanh, MaHangHienThi, SyncedAt,
          CAST(JSON_VALUE(Measures, '$.SoLuongTon') AS DECIMAL(18,4)) AS Value,
          ROW_NUMBER() OVER (PARTITION BY EntityCode ORDER BY EventDate DESC) AS rn
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate < @beforeDate
          AND MaChiNhanh IN (${stkPlaceholders.join(',')})
          AND MaHangHienThi IN (${skuPlaceholders.join(',')})
      ) t WHERE rn = 1
    `);
    // .trim() BẮT BUỘC (SỬA LỖI THẬT 16/12/2026, phát hiện qua mã hàng
    // 1001254473 ra "Tồn kho ngày TODAY" trống dù dữ liệu tonkho_sku THẬT
    // SỰ CÓ — cùng lớp lỗi vừa sửa ở lib/top200SaleRunner.js:
    // fetchStockMap()) — `MaChiNhanh`/`MaHangHienThi` SQL Server trả về có
    // thể kèm khoảng trắng đệm (so khớp `IN (...)` bỏ qua khoảng trắng
    // CUỐI nên vẫn lọc đúng, nhưng dùng THẲNG giá trị trả về làm khoá Map
    // là so sánh CHÍNH XÁC — không bỏ qua khoảng trắng) — trong khi
    // sumStockForScope()/sumStockForPricingRow() tra bằng `stkId` SẠCH (từ
    // etl.DiemStkMapping) KHÔNG BAO GIỜ khớp nếu thiếu .trim() ở đây.
    for (const row of result.recordset) {
      const maHang = candidateToMaHang.get((row.MaHangHienThi || '').trim());
      if (!maHang) continue;
      const stk = (row.MaChiNhanh || '').trim();
      out.set(`${stk}_${maHang}`, row.Value);
      if (!out.syncedAt || row.SyncedAt > out.syncedAt) out.syncedAt = row.SyncedAt;
    }
  }
  return out;
}

// sumStockForPricingRow — tồn kho CỦA ĐÚNG 1 dòng Pricing (maDiem cụ thể
// hoặc ALL), cộng dồn mọi STK_ID hiện tại thuộc phạm vi đó. Trả `null`
// nếu KHÔNG có dòng tồn kho nào (khác 0 THẬT — xem quy ước chung của báo
// cáo này, "—" = chưa có dữ liệu).
function sumStockForPricingRow(stockMap, diemMapping, maDiem, maHangInternal, maDiemLoaiTru) {
  const stkIds = stkIdsForMaDiem(diemMapping, maDiem, maDiemLoaiTru);
  let found = false, sum = 0;
  for (const stkId of stkIds) {
    const val = stockMap.get(`${stkId}_${maHangInternal}`);
    if (val !== undefined && val !== null) { found = true; sum += val; }
  }
  return found ? sum : null;
}

// sumStockForScope — bản mới 16/12/2026 (theo yêu cầu người dùng — sheet
// "Ma hang" cũng cần "Tồn kho ngày TODAY", nhưng ở ĐÂY là TỔNG TOÀN CHUỖI
// theo ĐÚNG phạm vi của Target đó, "ở sheet mã hàng thì hiển thị tồn kho
// tổng, ở sheet siêu thị thì hiển thị tồn kho của từng siêu thị") — khác
// sumStockForPricingRow() ở chỗ KHÔNG nhận 1 `maDiem` cụ thể/ALL, mà cộng
// dồn qua MỌI Mã Điểm trong `diemMapping` mà `isInScope(maDiem)` (CÙNG
// hàm đã dùng để tính TB 15 ngày/TB 15 ngày cao nhất của ĐÚNG Target đó —
// matchesScope() + matchesChainTypeScope(), xem runForecastPostMaHang() ở
// lib/forecastPostRunner.js) trả về true — tự động tôn trọng CẢ "Mã điểm
// áp dụng/loại trừ" LẪN "Áp dụng Mart/Minimart" LẪN loại trừ Kho, không
// cần biết Target đang dùng cơ chế scope nào.
function sumStockForScope(stockMap, diemMapping, maHang, isInScope) {
  let found = false, sum = 0;
  for (const [maDiem, info] of diemMapping) {
    if (!isInScope(maDiem)) continue;
    for (const stkId of info.maStkMoi || []) {
      const val = stockMap.get(`${stkId}_${maHang}`);
      if (val !== undefined && val !== null) { found = true; sum += val; }
    }
  }
  return found ? sum : null;
}

// computeSanLuongBanDenNgayKM — "Sản lượng bán đến ngày khuyến mại" (xem
// công thức xác nhận 14/12/2026 ở đầu file): SL bán tự nhiên MỖI NGÀY
// (= soLuongTB15Ngay ÷ TOP_DAYS_COUNT, quy TB15Ngày — vốn là TỔNG 15
// ngày — về đúng 1 ngày) × số ngày còn lại từ `baseDate` (ngày lấy báo
// cáo) tới `startDate` (ngày bắt đầu chiến dịch = "ngày khuyến mại") —
// ĐÃ QUA startDate (âm) -> 0 ngày còn lại (không lùi).
function computeSanLuongBanDenNgayKM(soLuongTB15Ngay, baseDate, startDate) {
  if (soLuongTB15Ngay === null || soLuongTB15Ngay === undefined) return null;
  const daysRemaining = Math.max(0, diffDaysISO(startDate, baseDate));
  return (soLuongTB15Ngay / TOP_DAYS_COUNT) * daysRemaining;
}

// resolveOrderBaseline — "nền" dùng cho computeSoLuongDuKienDatHang() bên
// dưới: CHÍNH "Tổng 15 ngày cao nhất" (xem topDaysAverage(), ĐÍNH CHÍNH
// 16/12/2026) của ĐÚNG dòng đó. ĐÍNH CHÍNH 17/12/2026, theo yêu cầu người
// dùng — BỎ HẲN cơ chế fallback ×1.5-trung-bình-các-mã-khác đã làm
// trước đó: nguyên văn người dùng "mình không cần phải lấy theo kiểu là
// nếu nó không có thì thôi. Đừng lấy theo kiểu như vậy. Cái này do công
// thức của bên nghiệp vụ đưa vào, nếu họ không đưa vào thì thôi." — mã
// hàng CHƯA CÓ lịch sử bán (null) thì "nền" cũng là `null`, KHÔNG tự ý
// suy ra số từ các mã hàng khác nữa -> "Số lượng dự kiến phải đặt hàng"
// hiện "—" cho dòng đó, chờ bên nghiệp vụ tự nhập/xác nhận.
function resolveOrderBaseline(soLuongTB15NgayCaoNhat) {
  return soLuongTB15NgayCaoNhat === undefined ? null : soLuongTB15NgayCaoNhat;
}

// computeSoLuongDuKienDatHang — ĐÍNH CHÍNH 16/12/2026, theo yêu cầu người
// dùng — THAY HẲN công thức cũ (nền − (Tồn kho TODAY − Sản lượng bán đến
// ngày KM)) bằng công thức MỚI, không còn dùng "Sản lượng bán đến ngày
// KM" nữa (cột đó VẪN hiển thị riêng, chỉ không còn là input của công
// thức này). Nguyên văn người dùng:
// "Điều kiện áp dụng là phải hiển thị ngay cột Tồn kho ngày TODAY vì
// đang chưa có" — tonKhoToday=null (chưa có dữ liệu tồn kho) -> "—"
// (null), KHÔNG tính tiếp.
// TH1: Tồn kho ngày TODAY < 15 -> = nền (Tổng 15 ngày cao nhất, xem
// resolveOrderBaseline() ở trên), KHÔNG trừ gì — vẫn tối thiểu 0 (SỬA LỖI
// THẬT qua review độc lập — `nen` lý thuyết có thể âm nếu ngày doanh số
// cao nhất lại có SL NET âm do hoàn/trả hàng, tránh hiện số ÂM vô nghĩa).
// TH2: Tồn kho ngày TODAY >= 15 (gộp luôn mốc đúng 15 vào TH2 — người
// dùng chỉ nêu "<15"/">15", không nói rõ đúng 15 thuộc TH nào, chọn TH2
// để không bỏ sót mốc này) -> = nền − Tồn kho ngày TODAY, tối thiểu 0 (âm
// -> không cần đặt thêm, giữ nguyên quy ước "không cần đặt thêm" của công
// thức cũ).
function computeSoLuongDuKienDatHang(nen, tonKhoToday) {
  if (nen === null || nen === undefined) return null;
  if (tonKhoToday === null || tonKhoToday === undefined) return null;
  // Math.max(0, ...) Ở CẢ 2 NHÁNH (SỬA LỖI THẬT phát hiện qua review độc
  // lập) — công thức CŨ luôn bọc Math.max(0, ...) quanh TOÀN BỘ kết quả;
  // nếu `nen` (Tổng 15 ngày cao nhất) hiếm khi âm (vd ngày doanh số cao
  // nhất lại có SL NET âm do hoàn/trả hàng trong VIEW nguồn), nhánh TH1
  // (<15) trước đây trả thẳng `nen` không qua Math.max() sẽ hiện SỐ ÂM
  // vô nghĩa cho "Số lượng dự kiến phải đặt hàng".
  if (tonKhoToday < 15) return Math.max(0, nen);
  return Math.max(0, nen - tonKhoToday);
}

module.exports = {
  AVERAGE_LOOKBACK_DAYS, TOP_DAYS_COUNT, ALL_STORES_SENTINEL,
  addDaysISO, toISODate, diffDaysISO,
  loadCampaign, listCampaigns,
  loadTargets, matchesScope, matchesChainTypeScope, matchesMaDiemFilter, loadPricing,
  fetchRawDailyRows, buildDailySeriesByMaHang,
  topDaysAverage, average15DaysAnnualized, fetchSupplierInfoByMaHang,
  loadDiemStkMapping, buildStkIdLookup,
  fetchStockMap, vietnamDateTime, sumStockForPricingRow, sumStockForScope,
  computeSanLuongBanDenNgayKM, resolveOrderBaseline, computeSoLuongDuKienDatHang
};
