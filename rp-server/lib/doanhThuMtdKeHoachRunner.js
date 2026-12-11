// lib/doanhThuMtdKeHoachRunner.js — SourceType='doanhThuMtdKeHoach': báo
// cáo "Theo dõi doanh thu MTD theo kế hoạch" — GỘP 3 ReportId cũ (Toàn
// chuỗi/LFL/NSO) THÀNH 1 (bản 11.52, theo yêu cầu người dùng — đối chiếu
// file mẫu thật "0_Thực đạt MTD..." đơn vị gửi) — xem
// bc-doanhthu-mtd-ke-hoach.md. 3 dòng tổng hợp (Tổng toàn chuỗi/NSO/LFL)
// LUÔN hiện CÙNG 1 báo cáo (KHÔNG còn cần chọn riêng từng ReportId theo
// loaiSieuThi như trước — 2 ReportId cũ `bc-doanhthu-mtd-lfl`/
// `bc-doanhthu-mtd-nso` đã chuyển IsActive=0, xem
// scripts/seedDoanhThuMtdKeHoachReports.js) — ĐẶT Ở CUỐI bảng (bản 11.52
// ban đầu đặt ĐẦU bảng theo đúng bố cục file mẫu gốc; bản 12.16 đổi xuống
// CUỐI theo yêu cầu người dùng — xem chú thích chi tiết tại nơi ráp
// `cappedRows` bên dưới).
//
// NGUỒN DỮ LIỆU — PHẦN TỰ ĐỘNG (không cần nhập tay gì thêm):
//   - "Thực đạt" TỔNG — domain ĐÃ CÓ `doanhthu_chinhanh` (dùng CHUNG 4 báo
//     cáo "Doanh thu cuối ngày" LDTD/HCRC) — xem CHÚ THÍCH CŨ bên dưới cho
//     lý do CỘNG DỒN/remap qua lib/diemStkMapping.js.
//   - "Thực đạt" TÁCH Bán lẻ/B2B — domain ĐÃ CÓ `doanhthu_nganhhang`
//     (1 dòng/siêu thị/NGÀNH HÀNG/ngày, có sẵn 2 measure DoanhThuBanLe/
//     DoanhThuBanBuon — xem VIEW "Doanh thu tổng hợp theo siêu thị HCRC") —
//     CỘNG DỒN theo STK_ID (bỏ DEPT_ID) rồi remap về mã Điểm, ĐÚNG mẫu
//     lib/doanhThuTongHopHcrcRunner.js:sumNganhHangByStk()/
//     remapStkMeasuresToMaDiem() (viết lại ở đây thay vì import — mỗi
//     runner tự chứa logic riêng, ĐÚNG quy ước đang dùng khắp
//     rp-server/lib/*.js, xem brgWeeklyPostCore.js/khachHangTuanRunner.js).
//     ⚠️ LƯU Ý: "Thực đạt TỔNG" (cột I) LUÔN lấy từ `doanhthu_chinhanh`
//     (nguồn ĐÃ qua kiểm chứng từ 4 báo cáo Doanh thu cuối ngày) làm SỐ
//     GỐC — "Bán lẻ"/"B2B" (cột J/K) lấy từ `doanhthu_nganhhang` CHỈ để
//     HIỂN THỊ chi tiết, có thể lệch vài đồng so với J+K=I do 2 VIEW nguồn
//     khác nhau (làm tròn/thời điểm đồng bộ) — KHÔNG coi J+K phải khớp
//     tuyệt đối I.
//   - "Bill" (số giao dịch) — domain ĐÃ CÓ `giaodich_chinhanh` (khoá BU_ID
//     = mã Điểm gốc, dịch tay qua buildBuIdLookup() — KHÔNG qua
//     remapRowsToDiem(), đúng mẫu doanhThuTongHopHcrcRunner.js:
//     sumTransactionsByBuId()/remapBuToMaDiem()).
//   - So tháng trước (M-1)/So cùng kỳ năm trước (N-1) — CÙNG domain
//     `doanhthu_chinhanh`, dịch khoảng ngày lùi 1 tháng/1 năm.
//   - LFL/NSO — `etl.NsoStores` (lib/nsoStores.js:loadNsoMaDiemSet(), ĐÃ CÓ
//     SẴN, dùng CHUNG với 2 báo cáo "Doanh thu theo ngành hàng").
//
// NGUỒN DỮ LIỆU — PHẦN NHẬP TAY (bản 11.52, theo xác nhận người dùng — up
// file Excel mỗi kỳ, KHÔNG có ở DSMART16): TÁI DÙNG NGUYÊN domain/cơ chế
// `sales-targets-doanhthu-mtd` đã có (dwh.SalesTargets, định dạng "generic"
// — xem etl/lib/salesTargetsImport.js:parseGenericShape(), 2 cột bắt buộc
// "MaSieuThi"+"Thang", CÁC CỘT SAU TUỲ Ý — KHÔNG cần sửa code import, chỉ
// cần thêm cột vào file Excel upload) — các cột MỚI (TUỲ CHỌN, để trống
// vẫn chạy được, hiện "—"):
//   - ChiTieuBanLe/ChiTieuB2B — tách Chỉ tiêu Bán lẻ/B2B (ChiTieuDoanhThu
//     cũ vẫn là Chỉ tiêu TỔNG, giữ nguyên bắt buộc như trước).
//   - CTTV/Horeca/KhachBuon — 3 THÀNH PHẦN của B2B thực đạt (KHÔNG có
//     nguồn DSMART16 nào tách được — xác nhận qua đối chiếu file mẫu thật,
//     xem VERSION.md bản 11.52).
//   - UocThucHienBanLe/UocThucHienBanBuon — "Ước thực hiện cuối tháng" do
//     QLKV tự ước tính mỗi kỳ (KHÔNG tính tự động được — số liệu NHẬN ĐỊNH
//     kinh doanh, không phải số liệu phát sinh trên DSMART16).
//
// ⚠️ CHƯA LÀM (phạm vi v1, theo đúng những gì đã xác nhận có nguồn/ cơ chế
// nhập — xem VERSION.md bản 11.52 cho lý do): "Ước thực hiện theo trend"
// (khác "Ước thực hiện cuối tháng" ở trên — trend tính theo trung bình
// ngày thực hiện x30, cần thêm "Buôn trong lẻ" + số ngày thực hiện thực
// tế), "Buôn trong lẻ", "Sữa 3A đợt 1" (theo dõi RIÊNG 1 đợt khuyến mãi cụ
// thể, không phải khái niệm chung của báo cáo MTD) — báo lại nếu cần làm
// thêm.
const { getPool } = require('../db');
const { fetchAllReportRows, aggregateDailyRowsByEntity, resolveRequestedRange } = require('./compositeReportRunner');
const { runSalesTargetsBlockRange } = require('./salesTargetsReader');
const { loadDiemStkMapping, remapRowsToDiem, buildBuIdLookup, buildStkIdLookup } = require('./diemStkMapping');
const { loadNsoMaDiemSet } = require('./nsoStores');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { loadB2BTrongLeSkus, matchesScope, getLastLoadError: getB2BTrongLeLoadError } = require('./b2bTrongLeSkus');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

const ACTUAL_DOMAIN = 'doanhthu_chinhanh';
const NGANHHANG_DOMAIN = 'doanhthu_nganhhang';
const TRANSACTION_DOMAIN = 'giaodich_chinhanh';
const TARGET_DOMAIN = 'sales-targets-doanhthu-mtd';
// B2B_DOMAIN (bản mới, theo yêu cầu người dùng — tách doanh thu "B2B trong
// lẻ" khỏi "Bán lẻ") — xem rp-server/lib/b2bTrongLeSkus.js +
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
// cao (Script A+B, DSMART16 + DSMART16_EOM).sql".
const B2B_DOMAIN = 'donhang_sku_caogiatri';
const NGANHHANG_MEASURE_KEYS = ['DoanhThuBanLe', 'DoanhThuBanBuon'];

function firstOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
}

// Giờ Việt Nam (UTC+7) — mirror compositeReportRunner.js:vietnamTodayISO()
// (hàm đó KHÔNG được export, viết lại y hệt — đủ đơn giản để không cần sửa
// file dùng chung chỉ để lộ thêm 1 hàm ngày tháng).
function vietnamTodayISO() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function shiftYearISO(dateStr, years) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

// addDaysISO/periodDayCount (bản mới, theo yêu cầu người dùng — "M-1 và
// Y-1 phải so sánh với dải ngày đã chọn, không phải cả năm hoặc cả tháng,
// quy tắc như các báo cáo khác") — THAY `shiftMonthISO()` cũ (SỬA LỖI
// THẬT, phát hiện qua báo cáo người dùng: chọn dải ngày 01/12-31/12/2026
// (31 ngày) ra tiêu đề "So tháng trước: 01/11/2026 – 01/12/2026" — SAI,
// lấn 1 ngày sang tháng 12 vì `shiftMonthISO()` lùi THÁNG theo lịch
// (Date.UTC(y, m-1-1, 31)) chứ không lùi ĐÚNG SỐ NGÀY đã chọn — tháng 11
// chỉ có 30 ngày nên "31/11" tự đẩy thành "01/12", khiến M-1 THỪA 1 ngày
// và LẤN vào đúng ngày đầu của M, gây trùng/lệch số khi so sánh) — ĐÚNG
// mẫu `computePeriods()` đã dùng ở `lib/pushSaleCore.js` (bản 12.17): M-1
// LUÔN cùng SỐ NGÀY với M, lùi liền kề ngay trước `range.from` — không còn
// phụ thuộc độ dài tháng dương lịch. Y-1 (shiftYearISO(), giữ nguyên
// KHÔNG đổi) không gặp lỗi này vì cùng tháng/ngày 2 năm hầu như luôn cùng
// số ngày (trừ 29/2 năm nhuận — rủi ro biên đã CHẤP NHẬN từ trước).
function addDaysISO(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function periodDayCount(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  return Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
}

// formatDateVN (bản 11.35, theo yêu cầu người dùng — rà soát hiển thị
// khoảng ngày đang xem) — cơ chế token "{ngayBaoCao}" (lib/reportTitleDate.js)
// KHÔNG áp dụng đúng được ở đây vì mặc định khi KHÔNG chọn bộ lọc là MTD
// (đầu tháng → hôm nay, xem resolveMtdRange()), KHÁC mặc định "hôm nay" 1
// ngày của resolveRequestedRange() dùng cho token đó.
function formatDateVN(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function resolveMtdRange(filterValues) {
  if (filterValues.eventDate && (filterValues.eventDate.from || filterValues.eventDate.to)) {
    return resolveRequestedRange(filterValues);
  }
  const today = vietnamTodayISO();
  return { from: firstOfMonth(today), to: today };
}

function pctOrNull(numerator, denominator) {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// sumNganhHangByStk/remapStkMeasuresToMaDiem (bản 11.52) — ĐÚNG mẫu
// lib/doanhThuTongHopHcrcRunner.js (viết lại ở đây, không import — xem chú
// thích đầu file). domain `doanhthu_nganhhang` khoá (STK_ID, DEPT_ID, ngày)
// — PHẢI cộng dồn bỏ DEPT_ID mới ra đúng 1 dòng/siêu thị.
function sumNganhHangByStk(rows) {
  const byStk = new Map();
  for (const row of rows) {
    const stkId = row.dimensions && row.dimensions.STK_ID && row.dimensions.STK_ID.trim();
    if (!stkId) continue;
    let acc = byStk.get(stkId);
    if (!acc) { acc = {}; byStk.set(stkId, acc); }
    const m = row.measures || {};
    for (const key of NGANHHANG_MEASURE_KEYS) acc[key] = (acc[key] || 0) + (m[key] || 0);
  }
  return byStk;
}
function remapStkMeasuresToMaDiem(byStk, diemMapping) {
  const rowsForRemap = [...byStk.entries()].map(([stkId, measures]) => ({ entityCode: stkId, dimensions: {}, measures }));
  const diemRows = remapRowsToDiem(rowsForRemap, diemMapping, false);
  const out = new Map();
  for (const r of diemRows) out.set(r.entityCode, r.measures || {});
  return out;
}

// sumTransactionsByBuId/remapBuToMaDiem (bản 11.52) — ĐÚNG mẫu
// lib/doanhThuTongHopHcrcRunner.js — domain `giaodich_chinhanh` khoá BU_ID
// (= mã Điểm gốc) THẲNG, không qua remapRowsToDiem().
function sumTransactionsByBuId(rows) {
  const byBu = new Map();
  for (const row of rows) {
    const buId = row.entityCode;
    if (!buId) continue;
    byBu.set(buId, (byBu.get(buId) || 0) + ((row.measures && row.measures.SoGiaoDich) || 0));
  }
  return byBu;
}
function remapBuToMaDiem(byBu, buIdLookup) {
  const out = new Map();
  for (const [buId, soGiaoDich] of byBu) {
    const maDiem = buIdLookup.get(buId);
    if (!maDiem) continue;
    out.set(maDiem, (out.get(maDiem) || 0) + soGiaoDich);
  }
  return out;
}

async function fetchActualTotalMap(pool, diemMapping, range) {
  const raw = await fetchAllReportRows(pool, { domain: ACTUAL_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  return new Map(remapRowsToDiem(aggregateDailyRowsByEntity(raw), diemMapping, false).map(r => [r.entityCode, r]));
}

// fetchB2BTrongLeByMaDiem (SỬA bản 12.37, theo yêu cầu người dùng — ngưỡng
// kinh doanh "5 triệu"/"6 triệu" không còn cố định trong VIEW nữa, chuyển
// hẳn sang cột GiaTriDieuKien RIÊNG từng mã hàng trong etl.B2BTrongLeSkus,
// đổi được qua etl-admin KHÔNG cần sửa/chạy lại VIEW — xem chú thích đầu
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
// cao...sql"). domain `donhang_sku_caogiatri` giờ khoá "STK_ID_MaHang_
// NGÀY_TRANS_NUM" (CẢ NGÀY — thiếu ngày sẽ bị cộng gộp SAI 2 đơn hàng
// khác ngày trùng TRANS_NUM, xem chú thích đầy đủ ở VIEW nguồn) — MỖI ĐƠN
// HÀNG 1 dòng riêng (KHÔNG gộp theo ngày như trước) để so ĐÚNG giá trị
// TỪNG đơn với GiaTriDieuKien của ĐÚNG mã hàng đó — VIEW
// nguồn chỉ còn lọc 1 "sàn kỹ thuật" 1.000.000đ cố định (thấp hơn MỌI
// ngưỡng kinh doanh hợp lệ), KHÔNG phải ngưỡng thật. Dịch STK_ID -> mã
// Điểm qua buildStkIdLookup() (ĐÚNG mẫu dùng cho dữ liệu "vận hành" không
// có khái niệm cùng kỳ năm trước riêng — xem chú thích hàm đó ở
// diemStkMapping.js; báo cáo NÀY cũng dùng `useCu=false` thống nhất cho CẢ
// 3 kỳ hiện tại/M-1/Y-1, giống actualByDiem/lastYearMap/lastMonthMap ở
// trên, KHÔNG áp dụng kiểm tra "đổi mã kho" riêng cho Y-1).
// b2bSkuMap = kết quả loadB2BTrongLeSkus() (Map<maHang, {maDiemApDung,
// maDiemLoaiTru, nguongGiaTri}>) — mã hàng KHÔNG nằm trong danh sách này,
// không áp dụng đúng mã Điểm, HOẶC giá trị đơn hàng KHÔNG vượt
// nguongGiaTri của đúng mã hàng đó, bị loại khỏi tổng (CHƯA phải B2B
// trong lẻ, vẫn tính nguyên vào Bán lẻ như cũ).
async function fetchB2BTrongLeByMaDiem(pool, range, stkIdLookup, b2bSkuMap) {
  const raw = await fetchAllReportRows(pool, { domain: B2B_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  const aggregated = aggregateDailyRowsByEntity(raw);
  const byMaDiem = new Map();
  for (const row of aggregated) {
    const stkId = row.dimensions && row.dimensions.STK_ID;
    // maHang/maHangHienThi (SỬA LỖI THẬT bản mới, phát hiện qua người dùng
    // báo cáo nghiệp vụ thấy nhiều B2B trong lẻ mỗi tháng nhưng báo cáo ra
    // 0, xác nhận bằng SQL thật đối chiếu SKU_DEF) — VIEW nguồn xuất CẢ 2:
    // `MaHang` = SKU_ID (mã nội bộ DSMART, vd "292163670000"), `MaHangHienThi`
    // = SKU_CODE (ĐÃ RTRIM, vd "2002216367" — mirror đúng tên cột đã dùng ở
    // domain `doanhthu_sku_nganhhang`). etl.B2BTrongLeSkus.MaHang (66 mã
    // người dùng khai) LUÔN là SKU_CODE — khớp qua CẢ 2 cột, ưu tiên
    // MaHangHienThi trước (đúng ý nghĩa thật), rơi về MaHang nếu thiếu
    // (dòng dữ liệu CŨ đồng bộ TRƯỚC khi sửa lỗi này, chưa resync lại).
    const maHang = (row.dimensions && row.dimensions.MaHangHienThi) || (row.dimensions && row.dimensions.MaHang);
    const stkInfo = stkId ? stkIdLookup.get(stkId) : null;
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    if (!maDiem || !maHang) continue;
    const skuInfo = b2bSkuMap.get(maHang);
    if (!skuInfo || !matchesScope(skuInfo, maDiem)) continue;
    // So ngưỡng với AmountSoNguong (= AMOUNT CHƯA gồm SURPLUS, ĐÚNG đơn vị
    // người dùng xác nhận) — KHÁC value cộng dồn vào tổng (= GiaTriDonHang
    // = AMOUNT+SURPLUS, ĐÚNG công thức "doanhThu" để cộng/trừ thẳng với cột
    // "Thực đạt — Bán lẻ"/"Thực đạt — B2B"). 1 dòng/1 đơn hàng (xem VIEW
    // nguồn) — so ĐÚNG giá trị đơn này với ngưỡng RIÊNG của mã hàng.
    const amountSoSanh = (row.measures && row.measures.AmountSoNguong) || 0;
    if (amountSoSanh <= skuInfo.nguongGiaTri) continue;
    const value = (row.measures && row.measures.GiaTriDonHang) || 0;
    byMaDiem.set(maDiem, (byMaDiem.get(maDiem) || 0) + value);
  }
  return byMaDiem;
}

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maDiem', label: 'Mã điểm', width: 0.8 },
    { key: 'tenDiem', label: 'Tên điểm', width: 1.8 },
    { key: 'chiTieuTong', label: 'Chỉ tiêu — Tổng', width: 1.1 },
    { key: 'chiTieuBanLe', label: 'Chỉ tiêu — Bán lẻ', width: 1.1 },
    { key: 'chiTieuB2B', label: 'Chỉ tiêu — B2B', width: 1.1 },
    { key: 'thucDatTong', label: 'Thực đạt (MTD) — Tổng', width: 1.1 },
    { key: 'thucDatBanLe', label: 'Thực đạt (MTD) — Bán lẻ', width: 1.1 },
    { key: 'thucDatB2B', label: 'Thực đạt (MTD) — B2B', width: 1.1 },
    // CTTV/Horeca/Khách buôn (bản mới) — GIỮ NGUYÊN cả 3 cột này (người xem
    // vẫn thấy đủ cấu trúc bảng như trước, KHÔNG hiểu nhầm là báo cáo MẤT
    // hẳn 3 chỉ số) — CHỈ đổi GIÁ TRỊ bên trong LUÔN là `null` (hiện "—")
    // thay vì đọc `target.CTTV`/`.Horeca`/`.KhachBuon` như cũ (xem chú
    // thích đầy đủ ở chỗ gán `cttv`/`horeca`/`khachBuon` bên dưới) — theo
    // yêu cầu người dùng (hôm nay, sau khi phát hiện 3 số nhập tay KHÔNG
    // còn liên hệ đáng tin cậy với dữ liệu DSMART16 thật, sự cố đã gặp: 1
    // mã Điểm B2B tính được 610tr nhưng CTTV+Horeca nhập tay tới 5,5 tỷ):
    // "Không phải tạm ẩn mà vẫn để 3 cột đó nhưng dữ liệu để trống nhé, ko
    // người dùng lại tưởng mấy thông tin báo cáo [bị mất]". TẠM THỜI —
    // chờ người dùng cung cấp điều kiện CSDL đúng để tính tự động.
    { key: 'cttv', label: 'Thực đạt (MTD) — CTTV', width: 1.1 },
    { key: 'horeca', label: 'Thực đạt (MTD) — Horeca', width: 1.1 },
    { key: 'khachBuon', label: 'Thực đạt (MTD) — Khách buôn', width: 1.1 },
    { key: 'bill', label: 'Bill', width: 0.8 },
    { key: 'tyLeDat', label: '% hoàn thành', width: 1, format: 'percent' },
    { key: 'gap80', label: 'GAP 80% (Thực đạt − Chỉ tiêu×80%)', width: 1.2 },
    { key: 'uocThucHienBanLe', label: 'Ước thực hiện cuối tháng — Bán lẻ', width: 1.2 },
    { key: 'uocThucHienBanBuon', label: 'Ước thực hiện cuối tháng — Bán buôn', width: 1.2 },
    { key: 'uocThucHienTong', label: 'Ước thực hiện cuối tháng — Tổng', width: 1.2 },
    { key: 'gapVsUth', label: 'GAP vs Ước thực hiện', width: 1.1 },
    // (M-1)/(Y-1) — M = Month, Y = Year (bản 12.18, theo yêu cầu người
    // dùng — ĐÚNG chuẩn tiếng Anh, trước đó dùng "N" (viết tắt tiếng Việt
    // "Năm") không nhất quán với "M" (Month) đã dùng ngay cột trước).
    { key: 'thucDatThangTruoc', label: '(M-1) Thực hiện', width: 1.1 },
    { key: 'tySoThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    // "Thực hiện - bill" M-1/Y-1 (bản mới, theo yêu cầu người dùng — "thêm
    // cột thực hiện bill") — ĐẾM GIAO DỊCH (không phải doanh thu), CÙNG
    // nguồn/cách tính với cột "Bill" hiện tại (billByMaDiem, domain
    // `giaodich_chinhanh`) chỉ khác khoảng ngày — xem billByMaDiemThangTruoc/
    // billByMaDiemNamTruoc nơi gọi báo cáo.
    { key: 'billThangTruoc', label: '(M-1) Thực hiện - bill', width: 1.1 },
    { key: 'tySoBillThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'thucDatCungKyNamTruoc', label: '(Y-1) Thực hiện cùng kỳ', width: 1.1 },
    { key: 'tySoCungKyNamTruoc', label: '% +/- (Y-1) cùng kỳ', width: 1, format: 'percent' },
    { key: 'billCungKyNamTruoc', label: '(Y-1) Thực hiện - bill', width: 1.1 },
    { key: 'tySoBillCungKyNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' },
    // Khối "So sánh sau khi lọc B2B trong lẻ" (bản mới) — THEO DÕI RIÊNG độ
    // lớn/xu hướng của phần doanh thu B2B ẩn trong Bán lẻ qua các kỳ (xem
    // B2B_DOMAIN_GROUP bên dưới) — KHÔNG phải "Bán lẻ đã trừ B2B" (cột
    // thucDatBanLe ở TRÊN đã tự trừ phần này rồi, xem vòng lặp chính).
    { key: 'b2bTrongLeHienTai', label: 'Thực đạt M', width: 1.1 },
    { key: 'b2bTrongLeThangTruoc', label: 'Thực đạt M-1', width: 1.1 },
    { key: 'b2bTrongLeNamTruoc', label: 'Thực đạt Y-1', width: 1.1 },
    { key: 'tySoB2BTrongLeThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'tySoB2BTrongLeNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' },
    // Khối "Thực đạt bán lẻ khi trừ B2B trong lẻ" (bản mới, theo yêu cầu
    // người dùng — xem BAN_LE_TRU_B2B_GROUP bên dưới) — cột M (= chính
    // `thucDatBanLe` ở TRÊN, đã trừ B2B trong lẻ sẵn) đặt LẠI ở đây để
    // người xem so sánh M/M-1/Y-1 cùng 1 chỗ, không phải tra ngược lên cột
    // "Thực đạt (MTD) — Bán lẻ" ở đầu bảng. M-1/Y-1 = (T)"(M-1) Thực
    // hiện"/(X)"(Y-1) Thực hiện cùng kỳ" (Tổng, domain `doanhthu_chinhanh`)
    // TRỪ ĐÚNG "Thực đạt M-1"/"Thực đạt Y-1" của khối B2B trong lẻ ngay
    // trên — domain `doanhthu_chinhanh` của 2 báo cáo "Doanh thu cuối
    // ngày" KHÔNG tách Bán lẻ/B2B theo kỳ quá khứ (chỉ tách được ở kỳ
    // HIỆN TẠI qua domain `doanhthu_nganhhang`, xem `nganhHangByMaDiem`),
    // nhưng B2B qua kênh "chính thức" (Bán buôn khai báo, cột F/Chỉ tiêu —
    // B2B) ở các siêu thị bán lẻ gần như LUÔN bằng 0 (mọi B2B thật đều ẩn
    // trong Bán lẻ — đúng lý do domain `donhang_sku_caogiatri` ra đời) nên
    // Tổng(kỳ) − B2BTrongLẻ(kỳ) ≈ BánLẻ(kỳ) − B2BTrongLẻ(kỳ) trong THỰC TẾ
    // vận hành hiện tại.
    { key: 'banLeTruB2BHienTai', label: 'Thực đạt M', width: 1.1 },
    { key: 'banLeTruB2BThangTruoc', label: 'Thực đạt M-1', width: 1.1 },
    { key: 'banLeTruB2BNamTruoc', label: 'Thực đạt Y-1', width: 1.1 },
    { key: 'tySoBanLeTruB2BThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'tySoBanLeTruB2BNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' }
  ];
}

// B2B_DOMAIN_GROUP — columnGroups CHỈ gắn 5 cột mới ở trên vào 1 banner
// riêng "So sánh sau khi lọc B2B trong lẻ" (ĐÚNG mẫu DataTable.jsx: cột
// KHÔNG thuộc nhóm nào tự gộp dọc, không cần khai MỌI cột — xem
// rp-user/src/components/DataTable.jsx:buildGroupedHeader()) — mọi cột cũ
// (TT/Mã điểm/Chỉ tiêu.../(M-1)/(Y-1)) GIỮ NGUYÊN hiển thị phẳng như
// trước, không đổi gì.
const B2B_DOMAIN_GROUP = {
  // color: tên có sẵn trong GROUP_COLORS (lib/reportCellFormat.js:resolveGroupColor())
  // — 'green'/'yellow'/'orange'/'blue'/'red'/'gray'/'purple' — KHÔNG truyền
  // mã HEX có dấu "#" (regex ở đó chỉ nhận ĐÚNG 6 ký tự hex KHÔNG dấu "#",
  // có "#" sẽ rơi về "gray" lặng lẽ, không lỗi nhưng sai màu mong muốn).
  label: 'Doanh số B2B trong lẻ', color: 'green',
  keys: ['b2bTrongLeHienTai', 'b2bTrongLeThangTruoc', 'b2bTrongLeNamTruoc', 'tySoB2BTrongLeThangTruoc', 'tySoB2BTrongLeNamTruoc']
};

// BAN_LE_TRU_B2B_GROUP — 5 cột "Thực đạt bán lẻ khi trừ B2B trong lẻ" (xem
// chú thích đầy đủ ở describeColumns()) — màu RIÊNG ('red', khác 'green'
// của B2B_DOMAIN_GROUP) để người xem phân biệt ngay 2 khối cạnh nhau.
const BAN_LE_TRU_B2B_GROUP = {
  label: 'Thực đạt bán lẻ khi trừ B2B trong lẻ', color: 'red',
  keys: ['banLeTruB2BHienTai', 'banLeTruB2BThangTruoc', 'banLeTruB2BNamTruoc', 'tySoBanLeTruB2BThangTruoc', 'tySoBanLeTruB2BNamTruoc']
};

// buildGroupRow (bản 11.52) — gộp NHIỀU dòng siêu thị thành 1 dòng tổng
// hợp (Tổng toàn chuỗi/NSO/LFL, xem file mẫu "0_Thực đạt MTD..." sheet
// "Tháng 11.2026" dòng "Grand Total"/"Phố Nối..."/"LFL") — CỘNG DỒN từng
// field số (null coi như 0, ĐÚNG tinh thần Excel SUM() bỏ qua ô trống),
// % TÍNH LẠI từ tử/mẫu đã cộng dồn (KHÔNG lấy trung bình cộng % từng dòng
// — sai về mặt toán học khi các siêu thị có quy mô khác nhau).
function buildGroupRow(label, rows) {
  const sum = (key) => rows.reduce((acc, r) => acc + (num(r[key]) || 0), 0);
  const anyNonNull = (key) => rows.some(r => r[key] !== null && r[key] !== undefined);
  const chiTieuTong = anyNonNull('chiTieuTong') ? sum('chiTieuTong') : null;
  const thucDatTong = anyNonNull('thucDatTong') ? sum('thucDatTong') : null;
  const uocThucHienTong = anyNonNull('uocThucHienTong') ? sum('uocThucHienTong') : null;
  const thucDatThangTruoc = anyNonNull('thucDatThangTruoc') ? sum('thucDatThangTruoc') : null;
  const thucDatCungKyNamTruoc = anyNonNull('thucDatCungKyNamTruoc') ? sum('thucDatCungKyNamTruoc') : null;
  const bill = anyNonNull('bill') ? sum('bill') : null;
  const billThangTruoc = anyNonNull('billThangTruoc') ? sum('billThangTruoc') : null;
  const billCungKyNamTruoc = anyNonNull('billCungKyNamTruoc') ? sum('billCungKyNamTruoc') : null;
  const thucDatSoSanh = anyNonNull('thucDatSoSanh') ? sum('thucDatSoSanh') : null;
  const b2bTrongLeHienTai = anyNonNull('b2bTrongLeHienTai') ? sum('b2bTrongLeHienTai') : null;
  const b2bTrongLeThangTruoc = anyNonNull('b2bTrongLeThangTruoc') ? sum('b2bTrongLeThangTruoc') : null;
  const b2bTrongLeNamTruoc = anyNonNull('b2bTrongLeNamTruoc') ? sum('b2bTrongLeNamTruoc') : null;
  const banLeTruB2BHienTai = anyNonNull('banLeTruB2BHienTai') ? sum('banLeTruB2BHienTai') : null;
  const banLeTruB2BThangTruoc = anyNonNull('banLeTruB2BThangTruoc') ? sum('banLeTruB2BThangTruoc') : null;
  const banLeTruB2BNamTruoc = anyNonNull('banLeTruB2BNamTruoc') ? sum('banLeTruB2BNamTruoc') : null;
  return {
    maDiem: '',
    tenDiem: label,
    chiTieuTong,
    chiTieuBanLe: anyNonNull('chiTieuBanLe') ? sum('chiTieuBanLe') : null,
    chiTieuB2B: anyNonNull('chiTieuB2B') ? sum('chiTieuB2B') : null,
    thucDatTong,
    thucDatBanLe: anyNonNull('thucDatBanLe') ? sum('thucDatBanLe') : null,
    thucDatB2B: anyNonNull('thucDatB2B') ? sum('thucDatB2B') : null,
    // cttv/horeca/khachBuon — mỗi dòng đều `null` (xem chú thích ở
    // describeColumns()/chỗ gán giá trị trong vòng lặp chính), nên 3 dòng
    // tổng hợp cũng tự ra `null` qua đúng công thức cộng dồn GIỮ NGUYÊN
    // như trước (KHÔNG hardcode null riêng ở đây — giữ code đồng nhất,
    // bật lại tính năng sau này không cần sửa chỗ này).
    cttv: anyNonNull('cttv') ? sum('cttv') : null,
    horeca: anyNonNull('horeca') ? sum('horeca') : null,
    khachBuon: anyNonNull('khachBuon') ? sum('khachBuon') : null,
    bill,
    tyLeDat: (thucDatTong !== null && chiTieuTong) ? pctOrNull(thucDatTong, chiTieuTong) : null,
    gap80: (thucDatTong !== null && chiTieuTong !== null) ? thucDatTong - chiTieuTong * 0.8 : null,
    uocThucHienBanLe: anyNonNull('uocThucHienBanLe') ? sum('uocThucHienBanLe') : null,
    uocThucHienBanBuon: anyNonNull('uocThucHienBanBuon') ? sum('uocThucHienBanBuon') : null,
    uocThucHienTong,
    gapVsUth: (thucDatTong !== null && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
    thucDatThangTruoc,
    tySoThangTruoc: (thucDatTong !== null && thucDatThangTruoc) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
    billThangTruoc,
    tySoBillThangTruoc: (bill !== null && billThangTruoc) ? pctOrNull(bill - billThangTruoc, billThangTruoc) : null,
    thucDatCungKyNamTruoc,
    tySoCungKyNamTruoc: (thucDatTong !== null && thucDatCungKyNamTruoc) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
    billCungKyNamTruoc,
    tySoBillCungKyNamTruoc: (bill !== null && billCungKyNamTruoc) ? pctOrNull(bill - billCungKyNamTruoc, billCungKyNamTruoc) : null,
    thucDatSoSanh,
    tySoSoSanh: (thucDatTong !== null && thucDatSoSanh) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null,
    b2bTrongLeHienTai,
    b2bTrongLeThangTruoc,
    b2bTrongLeNamTruoc,
    tySoB2BTrongLeThangTruoc: (b2bTrongLeHienTai !== null && b2bTrongLeThangTruoc) ? pctOrNull(b2bTrongLeHienTai - b2bTrongLeThangTruoc, b2bTrongLeThangTruoc) : null,
    tySoB2BTrongLeNamTruoc: (b2bTrongLeHienTai !== null && b2bTrongLeNamTruoc) ? pctOrNull(b2bTrongLeHienTai - b2bTrongLeNamTruoc, b2bTrongLeNamTruoc) : null,
    banLeTruB2BHienTai,
    banLeTruB2BThangTruoc,
    banLeTruB2BNamTruoc,
    tySoBanLeTruB2BThangTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BThangTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BThangTruoc, banLeTruB2BThangTruoc) : null,
    tySoBanLeTruB2BNamTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BNamTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BNamTruoc, banLeTruB2BNamTruoc) : null
  };
}

async function runDoanhThuMtdKeHoachReport(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');
  const range = resolveMtdRange(filterValues);
  const fromPeriod = firstOfMonth(range.from);
  const toPeriod = firstOfMonth(range.to);
  const lastYearRange = { from: shiftYearISO(range.from, -1), to: shiftYearISO(range.to, -1) };
  const mtdDayCount = periodDayCount(range.from, range.to);
  const lastMonthEnd = addDaysISO(range.from, -1);
  const lastMonthRange = { from: addDaysISO(lastMonthEnd, -(mtdDayCount - 1)), to: lastMonthEnd };
  // customRange (bản 12.46, theo yêu cầu người dùng — "So sánh tuỳ chỉnh",
  // xem lib/customComparisonHelper.js) — null nếu người xem KHÔNG chọn bộ
  // lọc, báo cáo chạy ĐÚNG như trước, không thêm cột/truy vấn gì.
  const customRange = getCustomComparisonRange(filterValues);

  const [diemMapping, nsoSet, nganhHangRaw, giaoDichRaw, giaoDichRawThangTruoc, giaoDichRawNamTruoc, targetRows, b2bSkuMap] = await Promise.all([
    loadDiemStkMapping(),
    loadNsoMaDiemSet(),
    fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }),
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }),
    // giaoDichRawThangTruoc/giaoDichRawNamTruoc (bản mới) — "Bill" M-1/Y-1,
    // CÙNG domain TRANSACTION_DOMAIN, chỉ khác khoảng ngày — ĐÚNG mẫu đã
    // dùng cho ACTUAL_DOMAIN (actualByDiem/lastYearMap/lastMonthMap bên
    // dưới), viết riêng thay vì tái dùng hàm đó vì khác domain/cách remap
    // (buildBuIdLookup, không qua remapRowsToDiem) — xem chú thích đầu file.
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastMonthRange }),
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastYearRange }),
    runSalesTargetsBlockRange(pool, TARGET_DOMAIN, fromPeriod, toPeriod),
    loadB2BTrongLeSkus()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  // b2bSkuMap rỗng có thể là THẬT (chưa upload danh sách B2B trong lẻ,
  // bình thường) HOẶC do đọc lỗi (pool ETL_DIEM_STK tạm mất kết nối) —
  // getB2BTrongLeLoadError() phân biệt rõ 2 trường hợp (cùng mẫu đã dùng ở
  // lib/coreItemList.js/coreZeroStockRunner.js), tránh báo cáo "lặng lẽ" về
  // lại số liệu CHƯA tách B2B trong lẻ mà không ai biết đang thiếu dữ liệu.
  const b2bLoadErr = b2bSkuMap.size === 0 ? getB2BTrongLeLoadError() : null;

  // diemMapping PHẢI có trước mới remap đúng — 3 khối "Thực đạt" (hiện tại/
  // M-1/N-1) cùng gọi domain `doanhthu_chinhanh`, chỉ khác khoảng ngày. 3
  // khối "B2B trong lẻ" (bản mới) tương tự — cùng domain `donhang_sku_caogiatri`,
  // chỉ khác khoảng ngày, dùng CHUNG stkIdLookup/b2bSkuMap vừa tải.
  const [actualByDiem, lastYearMap, lastMonthMap, customMap, b2bByMaDiem, b2bByMaDiemThangTruoc, b2bByMaDiemNamTruoc] = await Promise.all([
    fetchActualTotalMap(pool, diemMapping, range),
    fetchActualTotalMap(pool, diemMapping, lastYearRange),
    fetchActualTotalMap(pool, diemMapping, lastMonthRange),
    customRange ? fetchActualTotalMap(pool, diemMapping, customRange) : Promise.resolve(new Map()),
    fetchB2BTrongLeByMaDiem(pool, range, stkIdLookup, b2bSkuMap),
    fetchB2BTrongLeByMaDiem(pool, lastMonthRange, stkIdLookup, b2bSkuMap),
    fetchB2BTrongLeByMaDiem(pool, lastYearRange, stkIdLookup, b2bSkuMap)
  ]);

  // aggregateDailyRowsByEntity() trước (bản 11.52, SỬA ĐÚNG mẫu đã dùng
  // cho ACTUAL_DOMAIN ở fetchActualTotalMap()) — khử trùng (entity, ngày)
  // theo syncedAt mới nhất RỒI MỚI cộng dồn cả khoảng ngày; THIẾU bước này
  // sẽ đếm TRÙNG nếu 1 ngày đồng bộ lại nhiều lần (xem
  // lib/compositeReportRunner.js:aggregateDailyRowsByEntity()). entityCode
  // của `doanhthu_nganhhang` là "STK_ID_DEPT_ID" (gộp theo NGÀY xong vẫn
  // còn tách theo NGÀNH HÀNG) — sumNganhHangByStk() cộng dồn TIẾP bỏ
  // DEPT_ID mới ra đúng 1 dòng/siêu thị.
  const buIdLookup = buildBuIdLookup(diemMapping);
  const nganhHangByMaDiem = remapStkMeasuresToMaDiem(sumNganhHangByStk(aggregateDailyRowsByEntity(nganhHangRaw)), diemMapping);
  const billByMaDiem = remapBuToMaDiem(sumTransactionsByBuId(aggregateDailyRowsByEntity(giaoDichRaw)), buIdLookup);
  const billByMaDiemThangTruoc = remapBuToMaDiem(sumTransactionsByBuId(aggregateDailyRowsByEntity(giaoDichRawThangTruoc)), buIdLookup);
  const billByMaDiemNamTruoc = remapBuToMaDiem(sumTransactionsByBuId(aggregateDailyRowsByEntity(giaoDichRawNamTruoc)), buIdLookup);
  const targetMap = new Map(targetRows.map(r => [r.entityCode, r]));

  // actualByDiem (bản 11.52): fetchActualTotalMap() trả về Map (để
  // lastYearMap/lastMonthMap tra cứu .get(maDiem) được) — SỬA LỖI THẬT:
  // duyệt .values() để lấy ĐÚNG object dòng, KHÔNG duyệt thẳng Map (sẽ cho
  // ra cặp [entityCode, row] thay vì row, gây "Cannot convert undefined or
  // null to object" ở actualRow.measures ngay dòng dưới — lỗi "Lỗi máy
  // chủ" người dùng báo cáo thật trên báo cáo này).
  //
  // GIỚI HẠN ĐÃ BIẾT (bản mới, review phát hiện) — vòng lặp CHỈ duyệt mã
  // Điểm có mặt trong actualByDiem (domain `doanhthu_chinhanh`) — mã Điểm
  // CHƯA CÓ dữ liệu domain đó (VÀ chưa có Chỉ tiêu) trong kỳ KHÔNG ra dòng
  // nào (xem `if (!hasThucDat && !hasChiTieu) continue;` dưới — quy ước
  // ĐÃ CÓ TỪ TRƯỚC, không phải do B2B trong lẻ), DÙ mã Điểm đó CÓ đơn hàng
  // B2B trong lẻ đủ điều kiện (domain `donhang_sku_caogiatri`, đồng bộ
  // ĐỘC LẬP) — hiếm (cần mã Điểm hoàn toàn chưa có Thực đạt/Chỉ tiêu
  // NHƯNG đã có đơn B2B trong lẻ), tự hết khi domain `doanhthu_chinhanh`
  // đồng bộ xong cho mã Điểm đó. KHÔNG sửa bằng cách đổi vòng lặp chính
  // sang mã Điểm trong CẢ 4 domain — thay đổi cấu trúc dòng CHÍNH của báo
  // cáo đã ổn định nhiều bản, rủi ro cao hơn lợi ích cho 1 trường hợp
  // hiếm/tự hết.
  const rows = [];
  for (const actualRow of actualByDiem.values()) {
    const maDiem = actualRow.entityCode;

    const target = targetMap.get(maDiem);
    const lastYear = lastYearMap.get(maDiem);
    const lastMonth = lastMonthMap.get(maDiem);
    const nganhHang = nganhHangByMaDiem.get(maDiem);

    // SỬA LỖI THẬT (bản 12.22, phát hiện qua báo cáo người dùng — "Thực
    // đạt (MTD) — Tổng"/"(M-1)"/"(Y-1)" trống hoàn toàn dù domain
    // `doanhthu_chinhanh` ĐÃ CÓ dữ liệu, xác nhận qua đối chiếu trực tiếp
    // với 4 báo cáo "Doanh thu cuối ngày" — CÙNG domain, CÙNG ngày, vẫn ra
    // số bình thường) — measure thật của domain `doanhthu_chinhanh` tên
    // `doanhThu` (chữ thường, xem etl/scripts/seedLdtdHcrcSync.js:
    // measureColumns), KHÔNG PHẢI `DoanhThu` (chữ hoa, đúng quy ước của
    // domain KHÁC `doanhthu_nganhhang` — xem NGANHHANG_MEASURE_KEYS/
    // nganhHang.DoanhThuBanLe bên dưới, ĐÚNG, không đổi) — 2 domain dùng 2
    // quy ước viết hoa measure KHÁC NHAU, dễ nhầm lẫn. `hasOwnProperty`
    // kiểm tra SAI TÊN KHOÁ nên LUÔN trả `false`, khiến 3 cột này trống ở
    // MỌI báo cáo/MỌI kỳ, không phải lỗi dữ liệu/ETL.
    const hasThucDat = Object.prototype.hasOwnProperty.call(actualRow.measures, 'doanhThu');
    const thucDatTong = hasThucDat ? actualRow.measures.doanhThu : null;
    const dangDong = !!target && target.TrangThai === 'DaDong';
    const hasChiTieu = !!target && !dangDong && target.ChiTieuDoanhThu !== undefined;
    const chiTieuTong = hasChiTieu ? target.ChiTieuDoanhThu : null;
    const hasLastYear = !!lastYear && Object.prototype.hasOwnProperty.call(lastYear.measures, 'doanhThu');
    const thucDatCungKyNamTruoc = hasLastYear ? lastYear.measures.doanhThu : null;
    const hasLastMonth = !!lastMonth && Object.prototype.hasOwnProperty.call(lastMonth.measures, 'doanhThu');
    const thucDatThangTruoc = hasLastMonth ? lastMonth.measures.doanhThu : null;
    // thucDatSoSanh/tySoSoSanh (bản 12.46, "So sánh tuỳ chỉnh") — CÙNG
    // measure/domain với thucDatTong, chỉ khác khoảng ngày (customRange) —
    // giữ `null` nguyên như mọi trường hợp "chưa chọn bộ lọc" khi
    // customRange không có, KHÔNG rẽ nhánh riêng trong vòng lặp này (chỉ
    // columns/columnGroups bên dưới quyết định có HIỆN cột hay không).
    const customRow = customRange ? customMap.get(maDiem) : null;
    const hasCustom = !!customRow && Object.prototype.hasOwnProperty.call(customRow.measures, 'doanhThu');
    const thucDatSoSanh = hasCustom ? customRow.measures.doanhThu : null;

    if (!hasThucDat && !hasChiTieu) continue; // mã Điểm chưa có dữ liệu Thực đạt lẫn Chỉ tiêu trong kỳ này -- bỏ qua, không hiện dòng trống.

    const chiTieuBanLe = target ? num(target.ChiTieuBanLe) : null;
    const chiTieuB2B = target ? num(target.ChiTieuB2B) : null;
    // B2B trong lẻ (bản mới) — TRỪ khỏi Bán lẻ, CỘNG vào B2B (theo đúng xác
    // nhận người dùng) — b2bTrongLeHienTai mặc định 0 (KHÔNG null) khi mã
    // Điểm này không có đơn hàng nào đủ điều kiện trong kỳ, vì đây là sự
    // kiện HIẾM/bình thường (không phải tín hiệu "thiếu dữ liệu nguồn" như
    // các trường hợp null khác trong file này).
    const banLeGoc = nganhHang ? num(nganhHang.DoanhThuBanLe) : null;
    const b2bGoc = nganhHang ? num(nganhHang.DoanhThuBanBuon) : null;
    const b2bTrongLeHienTai = b2bByMaDiem.get(maDiem) || 0;
    const b2bTrongLeThangTruoc = b2bByMaDiemThangTruoc.get(maDiem) || 0;
    const b2bTrongLeNamTruoc = b2bByMaDiemNamTruoc.get(maDiem) || 0;
    // banLeGoc === null nghĩa là domain `doanhthu_nganhhang` CHƯA CÓ dữ
    // liệu cho mã Điểm/kỳ này (đúng ý nghĩa "—" đã dùng trước khi có B2B
    // trong lẻ) — PHẢI giữ null, KHÔNG suy ra số (dù có/không có
    // b2bTrongLeHienTai) — SỬA LỖI do review phát hiện: bản trước lỡ trả
    // 0 (qua Math.max(0,...) kẹp số âm) khi banLeGoc null mà
    // b2bTrongLeHienTai > 0, hiện NHẦM thành "Bán lẻ = 0đ" (coi như ĐÃ CÓ
    // dữ liệu, bằng 0) thay vì "chưa có dữ liệu". 2 domain đồng bộ ĐỘC LẬP
    // (doanhthu_nganhhang vs donhang_sku_caogiatri), có thể lệch nhịp
    // trong chốc lát (domain B2B mới hơn domain Bán lẻ gốc) khiến phép trừ
    // ra ÂM dù về nghiệp vụ B2B trong lẻ luôn là 1 PHẦN của Bán lẻ gốc —
    // kẹp về 0 để KHÔNG hiện số âm gây hiểu nhầm cho người xem (Lãnh đạo
    // Tập đoàn), tự hết lệch ở lần đồng bộ kế tiếp — SỬA LỖI do review
    // phát hiện: CHỈ kẹp khi banLeGoc (gốc, TRƯỚC khi trừ) KHÔNG âm —
    // domain `doanhthu_nganhhang` VỐN CÓ THỂ ra số âm THẬT (ngày hoàn trả
    // nhiều hơn bán, xem rp-server/lib/doanhThuNganhHangMtdKeHoachRunner.js
    // dòng trả thẳng `actual.DoanhThuBanLe` KHÔNG kẹp) — kẹp VÔ ĐIỀU KIỆN
    // (bản trước) sẽ ẩn mất số âm THẬT đó, hiện SAI thành 0đ dù KHÔNG liên
    // quan gì tới lệch nhịp B2B trong lẻ.
    const thucDatBanLeRaw = banLeGoc !== null ? banLeGoc - b2bTrongLeHienTai : null;
    const thucDatBanLe = thucDatBanLeRaw !== null && banLeGoc >= 0 ? Math.max(0, thucDatBanLeRaw) : thucDatBanLeRaw;
    // banLeTruB2B(M-1)/(Y-1) (bản mới — xem chú thích đầy đủ ở
    // describeColumns()) — KHÔNG kẹp âm như thucDatBanLe ở trên (kẹp đó chỉ
    // để che lệch nhịp đồng bộ TẠM THỜI của kỳ HIỆN TẠI đang chạy — M-1/Y-1
    // là kỳ ĐÃ ĐÓNG SỔ, 2 domain đã ổn định, số âm (nếu có) là THẬT, không
    // kẹp để không che mất).
    const banLeTruB2BThangTruoc = hasLastMonth ? thucDatThangTruoc - b2bTrongLeThangTruoc : null;
    const banLeTruB2BNamTruoc = hasLastYear ? thucDatCungKyNamTruoc - b2bTrongLeNamTruoc : null;
    // Gate ĐÚNG như thucDatBanLe ở trên (SỬA LỖI do review phát hiện) —
    // b2bGoc === null nghĩa là domain `doanhthu_nganhhang` CHƯA CÓ dữ liệu
    // cho mã Điểm/kỳ này, PHẢI giữ null dù b2bTrongLeHienTai (domain KHÁC,
    // đồng bộ ĐỘC LẬP) đã có số — bản trước coi b2bTrongLeHienTai > 0 là
    // đủ để suy ra B2B "có dữ liệu", gây lệch: "Bán lẻ" hiện "—" (chưa có
    // dữ liệu) nhưng "B2B" lại hiện SỐ cho CÙNG mã Điểm/kỳ đó.
    const thucDatB2B = b2bGoc !== null ? b2bGoc + b2bTrongLeHienTai : null;
    // cttv/horeca/khachBuon (bản mới) — TẠM LUÔN `null` (hiện "—"), KHÔNG
    // còn đọc `target.CTTV`/`.Horeca`/`.KhachBuon` (nhập tay qua Excel,
    // domain `sales-targets-doanhthu-mtd` — hạ tầng nhập/lưu KHÔNG đổi,
    // vẫn còn nguyên trong `target` nếu sau này cần đọc lại) — theo yêu cầu
    // người dùng (hôm nay, phát hiện sự cố THẬT: 1 mã Điểm có B2B tính
    // được 610tr nhưng CTTV+Horeca nhập tay tới 5,5 tỷ — 2 bên hoàn toàn
    // độc lập, không có cách đối chiếu đáng tin cậy): "Không phải tạm ẩn mà
    // vẫn để 3 cột đó nhưng dữ liệu để trống nhé, ko người dùng lại tưởng
    // mấy thông tin báo cáo [bị mất]" — GIỮ NGUYÊN 3 cột trong báo cáo
    // (describeColumns() không đổi) để người xem không hiểu nhầm là MẤT
    // hẳn 3 chỉ số, chỉ TẠM để trống cho tới khi có điều kiện CSDL đúng để
    // tính tự động đáng tin cậy. Bật lại CHỈ cần đổi 3 dòng dưới đây về lại
    // `target ? num(target.CTTV) : null` (và tương tự Horeca/KhachBuon).
    const cttv = null;
    const horeca = null;
    const khachBuon = null;
    const bill = billByMaDiem.has(maDiem) ? billByMaDiem.get(maDiem) : null;
    const billThangTruoc = billByMaDiemThangTruoc.has(maDiem) ? billByMaDiemThangTruoc.get(maDiem) : null;
    const billCungKyNamTruoc = billByMaDiemNamTruoc.has(maDiem) ? billByMaDiemNamTruoc.get(maDiem) : null;
    const uocThucHienBanLe = target ? num(target.UocThucHienBanLe) : null;
    const uocThucHienBanBuon = target ? num(target.UocThucHienBanBuon) : null;
    const uocThucHienTong = (uocThucHienBanLe !== null || uocThucHienBanBuon !== null)
      ? (uocThucHienBanLe || 0) + (uocThucHienBanBuon || 0) : null;

    rows.push({
      maDiem,
      isNso: nsoSet.has(maDiem),
      tenDiem: actualRow.dimensions.tenSieuThi || `${maDiem} (chưa khai tên)`,
      chiTieuTong,
      chiTieuBanLe,
      chiTieuB2B,
      thucDatTong,
      thucDatBanLe,
      thucDatB2B,
      cttv,
      horeca,
      khachBuon,
      bill,
      tyLeDat: (hasThucDat && hasChiTieu) ? pctOrNull(thucDatTong, chiTieuTong) : null,
      gap80: (hasThucDat && hasChiTieu) ? thucDatTong - chiTieuTong * 0.8 : null,
      uocThucHienBanLe,
      uocThucHienBanBuon,
      uocThucHienTong,
      gapVsUth: (hasThucDat && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
      thucDatThangTruoc,
      tySoThangTruoc: (hasThucDat && hasLastMonth) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
      billThangTruoc,
      tySoBillThangTruoc: (bill !== null && billThangTruoc) ? pctOrNull(bill - billThangTruoc, billThangTruoc) : null,
      thucDatCungKyNamTruoc,
      tySoCungKyNamTruoc: (hasThucDat && hasLastYear) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
      billCungKyNamTruoc,
      tySoBillCungKyNamTruoc: (bill !== null && billCungKyNamTruoc) ? pctOrNull(bill - billCungKyNamTruoc, billCungKyNamTruoc) : null,
      thucDatSoSanh,
      tySoSoSanh: (hasThucDat && hasCustom) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null,
      b2bTrongLeHienTai,
      b2bTrongLeThangTruoc,
      b2bTrongLeNamTruoc,
      tySoB2BTrongLeThangTruoc: pctOrNull(b2bTrongLeHienTai - b2bTrongLeThangTruoc, b2bTrongLeThangTruoc),
      tySoB2BTrongLeNamTruoc: pctOrNull(b2bTrongLeHienTai - b2bTrongLeNamTruoc, b2bTrongLeNamTruoc),
      banLeTruB2BHienTai: thucDatBanLe,
      banLeTruB2BThangTruoc,
      banLeTruB2BNamTruoc,
      tySoBanLeTruB2BThangTruoc: (thucDatBanLe !== null && banLeTruB2BThangTruoc) ? pctOrNull(thucDatBanLe - banLeTruB2BThangTruoc, banLeTruB2BThangTruoc) : null,
      tySoBanLeTruB2BNamTruoc: (thucDatBanLe !== null && banLeTruB2BNamTruoc) ? pctOrNull(thucDatBanLe - banLeTruB2BNamTruoc, banLeTruB2BNamTruoc) : null
    });
  }

  rows.sort((a, b) => (a.tenDiem || '').localeCompare(b.tenDiem || '', 'vi'));

  // 3 dòng tổng hợp "Tổng toàn chuỗi"/"NSO"/"LFL" (bản 11.52 — ban đầu đặt
  // ĐẦU BẢNG theo ĐÚNG bố cục file mẫu gốc, bản 12.16 đổi xuống CUỐI BẢNG
  // theo yêu cầu người dùng, xem chú thích ở chỗ ráp `cappedRows` bên
  // dưới). Luôn hiện cả 3, KHÔNG phụ thuộc bộ lọc nào — đây CHÍNH LÀ lý do
  // gộp 3 ReportId cũ (loaiSieuThi='ALL'/'LFL'/'NSO') thành 1: người xem
  // thấy CẢ 3 góc nhìn cùng lúc thay vì phải đổi báo cáo.
  const nsoRows = rows.filter(r => r.isNso);
  const lflRows = rows.filter(r => !r.isNso);
  // __isSubtotal/__isGrandTotal — ĐÚNG field name quy ước chung đã dùng ở
  // lib/compositeReportRunner.js (xem lib/reportCellFormat.js:
  // resolveRowFillColor/computeSttValues) để Xuất Excel/PDF tô màu dòng
  // Tổng + để trống cột TT đúng dòng này, dù báo cáo này KHÔNG qua
  // compositeReportRunner.js (tự xây 3 dòng tổng hợp riêng) — vẫn gắn ĐÚNG
  // 2 field đó để hưởng chung hạ tầng tô màu/đánh STT, không viết lại.
  const summaryRows = [
    { ...buildGroupRow('Tổng toàn chuỗi', rows), __isSubtotal: true, __isGrandTotal: true },
    { ...buildGroupRow('NSO', nsoRows), __isSubtotal: true },
    { ...buildGroupRow('LFL', lflRows), __isSubtotal: true }
  ];
  for (const r of rows) delete r.isNso; // field nội bộ, không thuộc describeColumns()

  // customColumns/customGroup (bản 12.46) — CHỈ thêm vào columns/columnGroups
  // khi customRange có giá trị; KHÔNG chọn bộ lọc thì columns giữ NGUYÊN
  // describeColumns(), các field thucDatSoSanh/tySoSoSanh vẫn nằm sẵn trên
  // row (luôn null) nhưng KHÔNG hiện cột nào cho chúng — vô hại.
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'thucDatSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Thực đạt (MTD)' })
    : [];
  const columns = [...describeColumns(), ...customColumns];
  // SỬA bản 12.16 (theo yêu cầu người dùng — "nên cho xuống cuối chứ") —
  // 3 dòng tổng hợp ĐỔI sang CUỐI bảng thay vì ĐẦU (bản 11.52 đặt ở đầu
  // theo ĐÚNG bố cục file mẫu gốc, nhưng người dùng xem trên web dễ tưởng
  // "báo cáo không có Tổng" khi cuộn qua mất 3 dòng đầu — xem
  // VERSION.md bản 12.16). Đánh STT trên ĐÚNG thứ tự cuối cùng (data rồi
  // mới tới 3 dòng tổng hợp) TRƯỚC KHI cắt trang — giữ ĐÚNG STT liên tục
  // qua nhiều trang như trước (bản 11.55), chỉ đổi VỊ TRÍ hiển thị. Sau đó
  // applyDisplayCap() CHỈ cắt `rows` (dữ liệu từng siêu thị, đã có .stt
  // sẵn) rồi MỚI nối 3 dòng tổng hợp (cũng đã có .stt sẵn) vào SAU — đảm
  // bảo 3 dòng này LUÔN hiện đủ trên web dù bộ lọc quá rộng bị cắt trang
  // (giữ ĐÚNG ý đảm bảo hiển thị của bản 11.55, chỉ đổi ĐẦU → CUỐI).
  assignSttIfPresent([...rows, ...summaryRows], columns);
  const { rows: cappedDataRows, warnings: capWarnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  const cappedRows = [...cappedDataRows, ...summaryRows];
  const warnings = b2bLoadErr
    ? [...capWarnings, `KHÔNG đọc được danh sách B2B trong lẻ (lỗi kết nối CSDL riêng cho báo cáo này — "${b2bLoadErr.message}") — các cột "Doanh số B2B trong lẻ"/"Thực đạt bán lẻ khi trừ B2B trong lẻ" và việc trừ/cộng B2B trong lẻ vào Bán lẻ/B2B tạm thời KHÔNG áp dụng, số liệu đang hiện như CHƯA tách B2B trong lẻ. Kiểm tra cấu hình ETL_DIEM_STK_* trong .env của rp-server.`]
    : capWarnings;

  const periodLabel = appendCustomComparisonNote(
    `MTD: ${formatDateVN(range.from)} – ${formatDateVN(range.to)}`
      + ` · So tháng trước: ${formatDateVN(lastMonthRange.from)} – ${formatDateVN(lastMonthRange.to)}`
      + ` · So cùng kỳ năm trước: ${formatDateVN(lastYearRange.from)} – ${formatDateVN(lastYearRange.to)}`,
    customRange,
  );
  const columnGroups = customRange
    ? [B2B_DOMAIN_GROUP, BAN_LE_TRU_B2B_GROUP, buildCustomComparisonGroup({ keys: ['thucDatSoSanh', 'tySoSoSanh'], baseColor: 'blue' })]
    : [B2B_DOMAIN_GROUP, BAN_LE_TRU_B2B_GROUP];
  return { columns, rows: cappedRows, warnings, columnGroups, standaloneColumnColors: null, periodLabel };
}

module.exports = { runDoanhThuMtdKeHoachReport, describeColumns };
