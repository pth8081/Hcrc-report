// lib/doanhThuNganhHangMtdKeHoachRunner.js — SourceType='doanhThuMtdNHang'
// (ban đầu đặt 'doanhThuNganhHangMtdKeHoach' — 27 ký tự, vượt
// app.ReportCatalog.SourceType VARCHAR(20), gây lỗi truncate thật trên
// production, đã đổi ngắn lại — xem rp-db/schema.sql):
// báo cáo "Doanh thu ngành hàng theo MTD" (bản 11.72, nhóm "Báo cáo vận
// hành", theo yêu cầu người dùng — "Thêm phần báo cáo doanh thu ngành hàng
// theo TMD của vận hành") — xem bc-doanhthu-nganhhang-mtd.md.
//
// MIRROR CẤU TRÚC "Theo dõi doanh thu MTD theo kế hoạch"
// (lib/doanhThuMtdKeHoachRunner.js, xem file đó cho bối cảnh đầy đủ) —
// CHỈ ĐỔI TRỤC từ SIÊU THỊ sang NGÀNH HÀNG:
//   - Mỗi dòng = 1 NGÀNH HÀNG (DEPT_ID), CỘNG DỒN Thực đạt/Chỉ tiêu qua
//     MỌI siêu thị (không phải 1 dòng/siêu thị như báo cáo gốc).
//   - 1 dòng tổng hợp "Tổng toàn ngành hàng" (= tổng mọi ngành hàng) —
//     KHÔNG có NSO/LFL (khái niệm phân loại SIÊU THỊ, không áp dụng cho
//     trục ngành hàng). ĐẶT Ở CUỐI bảng (bản 11.72 ban đầu đặt ĐẦU bảng
//     mirror báo cáo gốc; bản 12.16 đổi xuống CUỐI theo yêu cầu người
//     dùng, mirror đúng doanhThuMtdKeHoachRunner.js).
//   - BỎ "Bill"/CTTV/Horeca/Khách buôn — "Bill" (số giao dịch) không có ý
//     nghĩa theo ngành hàng (1 giao dịch có thể gồm NHIỀU ngành hàng khác
//     nhau, domain `giaodich_chinhanh` cũng không có Dimension ngành
//     hàng); CTTV/Horeca/Khách buôn là 3 thành phần B2B riêng của báo cáo
//     theo siêu thị (file mẫu gốc), không có khái niệm tương đương theo
//     ngành hàng — báo lại nếu sau này cần.
//
// NGUỒN DỮ LIỆU — PHẦN TỰ ĐỘNG:
//   - "Thực đạt" (Tổng/Bán lẻ/Bán buôn) — domain ĐÃ CÓ `doanhthu_nganhhang`
//     (1 dòng/siêu thị/NGÀNH HÀNG/ngày, measure DoanhThuBanLe/
//     DoanhThuBanBuon — xem lib/doanhThuMtdKeHoachRunner.js mục 2b) — CỘNG
//     DỒN theo DEPT_ID (bỏ STK_ID, NGƯỢC chiều cộng dồn của báo cáo gốc).
//     "Tổng" = Bán lẻ + Bán buôn (KHÔNG có nguồn "Tổng" riêng như
//     `doanhthu_chinhanh` ở báo cáo gốc — domain đó khoá BU_ID/mã Điểm,
//     không có Dimension ngành hàng nên KHÔNG dùng được ở đây).
//   - So (M-1)/(N-1) — CÙNG domain `doanhthu_nganhhang`, dịch khoảng ngày
//     lùi 1 tháng/1 năm, CỘNG DỒN theo DEPT_ID giống "Thực đạt" hiện tại.
//
// NGUỒN DỮ LIỆU — PHẦN NHẬP TAY: domain MỚI
// `sales-targets-doanhthu-nganhhang-mtd` (etl-admin → "Chỉ tiêu Doanh thu
// ngành hàng theo MTD", ĐỊNH DẠNG "generic" ĐÃ CÓ SẴN cơ chế — xem
// etl/lib/salesTargetsImport.js:parseGenericShape() — 3 cột bắt buộc
// "MaSieuThi"+"Thang"+"MaNganhHang" — THEO YÊU CẦU NGƯỜI DÙNG (bản 11.72,
// trả lời câu hỏi xác nhận — "theo siêu thị thôi nhé"): Chỉ tiêu nhập
// THEO TỪNG SIÊU THỊ + ngành hàng (KHÔNG phải company-wide như domain
// `sales-targets-nganhhang-dt`), rồi CỘNG DỒN mọi siêu thị về 1 dòng/ngành
// hàng khi hiển thị báo cáo này — giống hệt cách báo cáo gốc cộng dồn
// NSO/LFL từ các dòng siêu thị). 4 cột chỉ tiêu: `ChiTieuBanLe`/
// `ChiTieuBanBuon` (BẮT BUỘC nếu muốn có %hoàn thành/GAP — CHỈ 2 chỉ tiêu,
// "Tổng" KHÔNG nhập tay, LUÔN tự cộng = Bán lẻ + Bán buôn, theo đúng yêu
// cầu người dùng), `UocThucHienBanLe`/`UocThucHienBanBuon` (TUỲ CHỌN,
// "Ước thực hiện cuối tháng" QLKV tự ước — mirror báo cáo gốc).
// parseGenericShape() TỰ GHÉP EntityCode = "<MaSieuThi>_<MaNganhHang>" VÀ
// tự ghi THÊM field `MaNganhHang` (+ `MaSieuThi` nếu có) NGUYÊN VẸN vào
// TargetsJson — đọc thẳng `target.MaNganhHang` để gộp theo ngành hàng ở
// đây, KHÔNG cần tự tách chuỗi EntityCode.
const { getPool } = require('../db');
const { fetchAllReportRows, aggregateDailyRowsByEntity, resolveRequestedRange } = require('./compositeReportRunner');
const { fetchTargetRows, aggregateTargetRowsByEntity } = require('./salesTargetsReader');
const { buildKhoStkIdSet, buildKhoMaDiemSet } = require('./diemStkMapping');
const { loadRevenueStores, addClosedStoresNote, earliestFrom } = require('./closedStores');
const { loadStoreScope } = require('./storeScope');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

const NGANHHANG_DOMAIN = 'doanhthu_nganhhang';
const TARGET_DOMAIN = 'sales-targets-doanhthu-nganhhang-mtd';

function firstOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
}

// vietnamTodayISO/shiftYearISO/addDaysISO/periodDayCount/formatDateVN/
// resolveMtdRange/pctOrNull/num — ĐÚNG Y HỆT lib/doanhThuMtdKeHoachRunner.js
// (viết lại ở đây, không import — mỗi runner tự chứa logic riêng, ĐÚNG quy ước đang
// dùng khắp rp-server/lib/*.js, xem chú thích đầu file đó).
function vietnamTodayISO() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function shiftYearISO(dateStr, years) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

// addDaysISO/periodDayCount — THAY `shiftMonthISO()` cũ (CÙNG LỖI THẬT đã
// sửa ở lib/doanhThuMtdKeHoachRunner.js, xem chú thích đầy đủ ở đó): lùi
// THÁNG theo lịch (Date.UTC(y, m-1-1, d)) thay vì ĐÚNG SỐ NGÀY đã chọn —
// chọn dải ngày 31 ngày (vd 01-31/12) ra M-1 lấn 1 ngày sang tháng hiện
// tại khi tháng trước ngắn hơn (vd tháng 11 chỉ 30 ngày). ĐÚNG mẫu
// `computePeriods()` ở lib/pushSaleCore.js — M-1 LUÔN cùng SỐ NGÀY với M.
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

// sumNganhHangByDept — ĐÚNG mẫu sumNganhHangByStk() ở báo cáo gốc, nhưng
// cộng dồn theo DEPT_ID (bỏ STK_ID) — NGƯỢC trục. Giữ lại TenNganhHang (1
// dòng Dimensions bất kỳ cùng DEPT_ID — tên không đổi theo siêu thị).
// Kho không tính (quy tắc A1): loại theo excludedStkIds, gồm cả mã kho cũ nên đúng cho số tháng trước/năm trước.
// excludedStkIds còn gồm cửa hàng đã đóng cửa, trừ khi người xem chọn tính cả (lib/closedStores.js).
function sumNganhHangByDept(rows, excludedStkIds) {
  const byDept = new Map();
  for (const row of rows) {
    const dims = row.dimensions || {};
    if (dims.STK_ID && excludedStkIds.has(String(dims.STK_ID).trim())) continue;
    const deptId = dims.DEPT_ID && String(dims.DEPT_ID).trim();
    if (!deptId) continue;
    let acc = byDept.get(deptId);
    if (!acc) { acc = { tenNganhHang: dims.TenNganhHang || null, DoanhThuBanLe: 0, DoanhThuBanBuon: 0 }; byDept.set(deptId, acc); }
    if (!acc.tenNganhHang && dims.TenNganhHang) acc.tenNganhHang = dims.TenNganhHang;
    const m = row.measures || {};
    acc.DoanhThuBanLe += (m.DoanhThuBanLe || 0);
    acc.DoanhThuBanBuon += (m.DoanhThuBanBuon || 0);
  }
  return byDept;
}

// sumTargetsByNganhHang — gộp CÁC DÒNG CHỈ TIÊU theo (siêu thị, ngành
// hàng) ĐÃ CỘNG DỒN THEO KỲ (aggregateTargetRowsByEntity() trả về 1 dòng/
// entityCode "<MaSieuThi>_<MaNganhHang>") THÀNH 1 dòng/ngành hàng — cộng
// dồn MỌI siêu thị đã nhập chỉ tiêu cho đúng ngành hàng đó. target.TrangThai
// (nếu CẢ kỳ đã đóng cho 1 siêu thị) đã được xử lý SẴN ở
// aggregateTargetRowsByEntity() (lib/salesTargetsReader.js — field số của
// entity đó = 0, không cần xử lý lại ở đây).
function sumTargetsByNganhHang(targetRows, khoMaDiem) {
  const byDept = new Map();
  for (const row of targetRows) {
    const deptId = row.MaNganhHang && String(row.MaNganhHang).trim();
    if (khoMaDiem.has(String(row.MaSieuThi || '').trim())) continue; // chỉ tiêu khai cho Kho cũng không tính
    if (!deptId) continue; // dòng chỉ tiêu thiếu MaNganhHang (lỗi nhập liệu) — bỏ qua, không đoán bừa
    let acc = byDept.get(deptId);
    if (!acc) { acc = { ChiTieuBanLe: 0, ChiTieuBanBuon: 0, UocThucHienBanLe: 0, UocThucHienBanBuon: 0, hasChiTieu: false, hasUocThucHien: false }; byDept.set(deptId, acc); }
    if (typeof row.ChiTieuBanLe === 'number') { acc.ChiTieuBanLe += row.ChiTieuBanLe; acc.hasChiTieu = true; }
    if (typeof row.ChiTieuBanBuon === 'number') { acc.ChiTieuBanBuon += row.ChiTieuBanBuon; acc.hasChiTieu = true; }
    if (typeof row.UocThucHienBanLe === 'number') { acc.UocThucHienBanLe += row.UocThucHienBanLe; acc.hasUocThucHien = true; }
    if (typeof row.UocThucHienBanBuon === 'number') { acc.UocThucHienBanBuon += row.UocThucHienBanBuon; acc.hasUocThucHien = true; }
  }
  return byDept;
}

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maNganhHang', label: 'Mã ngành hàng', width: 0.8 },
    { key: 'tenNganhHang', label: 'Tên ngành hàng', width: 1.8 },
    { key: 'chiTieuTong', label: 'Chỉ tiêu — Tổng', width: 1.1 },
    { key: 'chiTieuBanLe', label: 'Chỉ tiêu — Bán lẻ', width: 1.1 },
    { key: 'chiTieuBanBuon', label: 'Chỉ tiêu — Bán buôn', width: 1.1 },
    { key: 'thucDatTong', label: 'Thực đạt (MTD) — Tổng', width: 1.1 },
    { key: 'thucDatBanLe', label: 'Thực đạt (MTD) — Bán lẻ', width: 1.1 },
    { key: 'thucDatBanBuon', label: 'Thực đạt (MTD) — Bán buôn', width: 1.1 },
    { key: 'tyLeDat', label: '% hoàn thành', width: 1, format: 'percent' },
    { key: 'gap80', label: 'GAP 80% (Thực đạt − Chỉ tiêu×80%)', width: 1.2 },
    { key: 'uocThucHienBanLe', label: 'Ước thực hiện cuối tháng — Bán lẻ', width: 1.2 },
    { key: 'uocThucHienBanBuon', label: 'Ước thực hiện cuối tháng — Bán buôn', width: 1.2 },
    { key: 'uocThucHienTong', label: 'Ước thực hiện cuối tháng — Tổng', width: 1.2 },
    { key: 'gapVsUth', label: 'GAP vs Ước thực hiện', width: 1.1 },
    { key: 'thucDatThangTruoc', label: '(M-1) Thực hiện', width: 1.1 },
    { key: 'tySoThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    // M = Month, Y = Year (bản 12.18, theo yêu cầu người dùng — mirror
    // doanhThuMtdKeHoachRunner.js, xem chú thích đầy đủ ở đó).
    { key: 'thucDatCungKyNamTruoc', label: '(Y-1) Thực hiện cùng kỳ', width: 1.1 },
    { key: 'tySoCungKyNamTruoc', label: '% +/- (Y-1) cùng kỳ', width: 1, format: 'percent' }
  ];
}

// buildSummaryRow — ĐÚNG mẫu buildGroupRow() ở báo cáo gốc (cộng dồn từng
// field số, % tính lại từ tử/mẫu đã cộng dồn) — CHỈ 1 dòng tổng hợp duy
// nhất ("Tổng toàn ngành hàng", không có NSO/LFL).
function buildSummaryRow(rows) {
  const sum = (key) => rows.reduce((acc, r) => acc + (num(r[key]) || 0), 0);
  const anyNonNull = (key) => rows.some(r => r[key] !== null && r[key] !== undefined);
  const chiTieuTong = anyNonNull('chiTieuTong') ? sum('chiTieuTong') : null;
  const thucDatTong = anyNonNull('thucDatTong') ? sum('thucDatTong') : null;
  const uocThucHienTong = anyNonNull('uocThucHienTong') ? sum('uocThucHienTong') : null;
  const thucDatThangTruoc = anyNonNull('thucDatThangTruoc') ? sum('thucDatThangTruoc') : null;
  const thucDatCungKyNamTruoc = anyNonNull('thucDatCungKyNamTruoc') ? sum('thucDatCungKyNamTruoc') : null;
  const thucDatSoSanh = anyNonNull('thucDatSoSanh') ? sum('thucDatSoSanh') : null;
  return {
    maNganhHang: '',
    tenNganhHang: 'Tổng toàn ngành hàng',
    chiTieuTong,
    chiTieuBanLe: anyNonNull('chiTieuBanLe') ? sum('chiTieuBanLe') : null,
    chiTieuBanBuon: anyNonNull('chiTieuBanBuon') ? sum('chiTieuBanBuon') : null,
    thucDatTong,
    thucDatBanLe: anyNonNull('thucDatBanLe') ? sum('thucDatBanLe') : null,
    thucDatBanBuon: anyNonNull('thucDatBanBuon') ? sum('thucDatBanBuon') : null,
    tyLeDat: (thucDatTong !== null && chiTieuTong) ? pctOrNull(thucDatTong, chiTieuTong) : null,
    gap80: (thucDatTong !== null && chiTieuTong !== null) ? thucDatTong - chiTieuTong * 0.8 : null,
    uocThucHienBanLe: anyNonNull('uocThucHienBanLe') ? sum('uocThucHienBanLe') : null,
    uocThucHienBanBuon: anyNonNull('uocThucHienBanBuon') ? sum('uocThucHienBanBuon') : null,
    uocThucHienTong,
    gapVsUth: (thucDatTong !== null && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
    thucDatThangTruoc,
    tySoThangTruoc: (thucDatTong !== null && thucDatThangTruoc) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
    thucDatCungKyNamTruoc,
    tySoCungKyNamTruoc: (thucDatTong !== null && thucDatCungKyNamTruoc) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
    thucDatSoSanh,
    tySoSoSanh: (thucDatTong !== null && thucDatSoSanh) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null
  };
}

// Dòng "Trong đó: cửa hàng đã đóng cửa" dưới dòng tổng, khi người xem chọn tính cả các cửa hàng này. Báo cáo này mỗi
// dòng là 1 ngành hàng nên không tách được thành nhóm siêu thị như báo cáo khác. Chỉ cộng các ngành hàng đang hiện
// (shownDepts), đúng các dòng mà dòng tổng cộng lại.
function buildClosedStoresRow(stores, excludedStkIds, shownDepts, [now, lastMonth, lastYear, custom]) {
  const closedStkIds = new Set([...stores.closedStkIds].filter(stk => !excludedStkIds.has(stk))); // Kho đã đóng không nằm trong tổng
  if (!closedStkIds.size) return null;
  const total = (rawRows, field) => aggregateDailyRowsByEntity(rawRows)
    .filter(({ dimensions: d = {} }) => closedStkIds.has(String(d.STK_ID || '').trim()) && shownDepts.has(String(d.DEPT_ID || '').trim()))
    .reduce((sum, r) => sum + ((r.measures || {})[field] || 0), 0);
  const both = (rawRows) => total(rawRows, 'DoanhThuBanLe') + total(rawRows, 'DoanhThuBanBuon');
  const row = {
    maNganhHang: '', tenNganhHang: 'Trong đó: cửa hàng đã đóng cửa',
    thucDatTong: both(now), thucDatBanLe: total(now, 'DoanhThuBanLe'), thucDatBanBuon: total(now, 'DoanhThuBanBuon'),
    thucDatThangTruoc: both(lastMonth), thucDatCungKyNamTruoc: both(lastYear), thucDatSoSanh: both(custom)
  };
  return Object.values(row).some(v => typeof v === 'number' && v !== 0) ? { ...row, __isSubtotal: true } : null;
}

async function runDoanhThuNganhHangMtdKeHoachReport(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');
  const range = resolveMtdRange(filterValues);
  const fromPeriod = firstOfMonth(range.from);
  const toPeriod = firstOfMonth(range.to);
  const lastYearRange = { from: shiftYearISO(range.from, -1), to: shiftYearISO(range.to, -1) };
  const mtdDayCount = periodDayCount(range.from, range.to);
  const lastMonthEnd = addDaysISO(range.from, -1);
  const lastMonthRange = { from: addDaysISO(lastMonthEnd, -(mtdDayCount - 1)), to: lastMonthEnd };
  // customRange (bản 12.46, "So sánh tuỳ chỉnh" — xem
  // lib/customComparisonHelper.js) — null nếu người xem KHÔNG chọn bộ lọc,
  // báo cáo chạy ĐÚNG như trước, không thêm cột/truy vấn gì.
  const customRange = getCustomComparisonRange(filterValues);

  const [nganhHangRaw, lastYearRaw, lastMonthRaw, customRaw, targetRows, stores] = await Promise.all([
    fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }),
    fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastYearRange }),
    fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastMonthRange }),
    customRange ? fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: customRange }) : Promise.resolve([]),
    fetchTargetRows(pool, TARGET_DOMAIN, fromPeriod, toPeriod),
    loadRevenueStores(filterValues, range.to)
  ]);
  const scope = await loadStoreScope(filterValues);
  const notCounted = new Set([...buildKhoStkIdSet(stores.mapping), ...stores.excludedStkIds]);
  const excludedStkIds = scope ? { has: (stk) => notCounted.has(stk) || !scope.hasStk(stk) } : notCounted;

  // aggregateDailyRowsByEntity() trước (ĐÚNG mẫu báo cáo gốc — khử trùng
  // (entity, ngày) theo syncedAt mới nhất TRƯỚC KHI cộng dồn cả khoảng
  // ngày, xem lib/compositeReportRunner.js:aggregateDailyRowsByEntity()).
  const byDeptNow = sumNganhHangByDept(aggregateDailyRowsByEntity(nganhHangRaw), excludedStkIds);
  const byDeptLastYear = sumNganhHangByDept(aggregateDailyRowsByEntity(lastYearRaw), excludedStkIds);
  const byDeptLastMonth = sumNganhHangByDept(aggregateDailyRowsByEntity(lastMonthRaw), excludedStkIds);
  const byDeptCustom = customRange ? sumNganhHangByDept(aggregateDailyRowsByEntity(customRaw), excludedStkIds) : new Map();
  // Chỉ tiêu của cửa hàng đã đóng cửa cũng bị loại cùng doanh thu của nó.
  const ownTarget = (entityCode, period, row) => {
    if (scope && !scope.hasMaDiem(row.MaSieuThi)) return null; // gồm cả chỉ tiêu khai chung không ghi siêu thị
    return !row.MaSieuThi || stores.monthTargetOn(String(row.MaSieuThi).trim(), period) ? entityCode : null;
  };
  const targetByDept = sumTargetsByNganhHang(aggregateTargetRowsByEntity(targetRows, ownTarget), buildKhoMaDiemSet(stores.mapping));

  const deptIds = new Set([byDeptNow, targetByDept, byDeptLastMonth, byDeptLastYear, byDeptCustom].flatMap(m => [...m.keys()]));

  const rows = [];
  for (const deptId of deptIds) {
    const actual = byDeptNow.get(deptId);
    const target = targetByDept.get(deptId);
    const lastYear = byDeptLastYear.get(deptId);
    const lastMonth = byDeptLastMonth.get(deptId);

    const hasThucDat = !!actual;
    const thucDatBanLe = hasThucDat ? actual.DoanhThuBanLe : null;
    const thucDatBanBuon = hasThucDat ? actual.DoanhThuBanBuon : null;
    const thucDatTong = hasThucDat ? thucDatBanLe + thucDatBanBuon : null;
    const hasChiTieu = !!target && target.hasChiTieu;
    const chiTieuBanLe = hasChiTieu ? target.ChiTieuBanLe : null;
    const chiTieuBanBuon = hasChiTieu ? target.ChiTieuBanBuon : null;
    const chiTieuTong = hasChiTieu ? (chiTieuBanLe || 0) + (chiTieuBanBuon || 0) : null;
    const hasLastYear = !!lastYear;
    const thucDatCungKyNamTruoc = hasLastYear ? lastYear.DoanhThuBanLe + lastYear.DoanhThuBanBuon : null;
    const hasLastMonth = !!lastMonth;
    const thucDatThangTruoc = hasLastMonth ? lastMonth.DoanhThuBanLe + lastMonth.DoanhThuBanBuon : null;
    const custom = customRange ? byDeptCustom.get(deptId) : null;
    const hasCustom = !!custom;
    const thucDatSoSanh = hasCustom ? custom.DoanhThuBanLe + custom.DoanhThuBanBuon : null;

    // Ngành hàng không có số kỳ này nhưng có số kỳ so sánh vẫn hiện, để tổng tháng trước/năm trước cộng đủ (bản 14.73).
    if (!hasThucDat && !hasChiTieu && !thucDatThangTruoc && !thucDatCungKyNamTruoc && !thucDatSoSanh) continue;

    // Dòng chỉ có số kỳ so sánh thì mọi cột kỳ này để trống, để tổng kỳ này không đổi vì dòng đó.
    const hasUocThucHien = (hasThucDat || hasChiTieu) && !!target && target.hasUocThucHien;
    const uocThucHienBanLe = hasUocThucHien ? num(target.UocThucHienBanLe) : null;
    const uocThucHienBanBuon = hasUocThucHien ? num(target.UocThucHienBanBuon) : null;
    const uocThucHienTong = (uocThucHienBanLe !== null || uocThucHienBanBuon !== null)
      ? (uocThucHienBanLe || 0) + (uocThucHienBanBuon || 0) : null;

    rows.push({
      maNganhHang: deptId,
      tenNganhHang: [actual, lastMonth, lastYear, custom].find(x => x?.tenNganhHang)?.tenNganhHang || `${deptId} (chưa khai tên)`,
      chiTieuTong,
      chiTieuBanLe,
      chiTieuBanBuon,
      thucDatTong,
      thucDatBanLe,
      thucDatBanBuon,
      tyLeDat: (hasThucDat && hasChiTieu) ? pctOrNull(thucDatTong, chiTieuTong) : null,
      gap80: (hasThucDat && hasChiTieu) ? thucDatTong - chiTieuTong * 0.8 : null,
      uocThucHienBanLe,
      uocThucHienBanBuon,
      uocThucHienTong,
      gapVsUth: (hasThucDat && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
      thucDatThangTruoc,
      tySoThangTruoc: (hasThucDat && hasLastMonth && thucDatThangTruoc) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
      thucDatCungKyNamTruoc,
      tySoCungKyNamTruoc: (hasThucDat && hasLastYear && thucDatCungKyNamTruoc) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
      thucDatSoSanh,
      tySoSoSanh: (hasThucDat && hasCustom && thucDatSoSanh) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null
    });
  }

  rows.sort((a, b) => (a.tenNganhHang || '').localeCompare(b.tenNganhHang || '', 'vi'));

  // __isSubtotal/__isGrandTotal — mirror doanhThuMtdKeHoachRunner.js (xem
  // chú thích đầy đủ ở đó) — ĐÚNG field name quy ước chung
  // lib/compositeReportRunner.js/lib/reportCellFormat.js.
  const summaryRow = { ...buildSummaryRow(rows), __isSubtotal: true, __isGrandTotal: true };
  // customColumns (bản 12.46) — CHỈ thêm khi customRange có giá trị; KHÔNG
  // chọn bộ lọc thì columns giữ NGUYÊN describeColumns().
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'thucDatSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Thực đạt (MTD)' })
    : [];
  const columns = [...describeColumns(), ...customColumns];
  // SỬA bản 12.16 (theo yêu cầu người dùng — "nên cho xuống cuối chứ") —
  // dòng "Tổng toàn ngành hàng" ĐỔI sang CUỐI bảng thay vì ĐẦU — mirror
  // ĐÚNG doanhThuMtdKeHoachRunner.js (xem chú thích đầy đủ ở đó): đánh STT
  // trên thứ tự CUỐI CÙNG trước khi cắt trang, applyDisplayCap() CHỈ cắt
  // `rows` (dữ liệu từng ngành hàng) rồi MỚI nối dòng tổng hợp vào SAU —
  // đảm bảo dòng này LUÔN hiện đủ trên web dù bị cắt trang.
  const closedRow = buildClosedStoresRow(stores, excludedStkIds, new Set(rows.map(r => r.maNganhHang)), [nganhHangRaw, lastMonthRaw, lastYearRaw, customRaw]);
  const summaryRows = closedRow ? [summaryRow, closedRow] : [summaryRow];
  assignSttIfPresent([...rows, ...summaryRows], columns);
  const { rows: cappedDataRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  const cappedRows = [...cappedDataRows, ...summaryRows];

  const periodLabel = appendCustomComparisonNote(
    `MTD: ${formatDateVN(range.from)} – ${formatDateVN(range.to)}`
      + ` · So tháng trước: ${formatDateVN(lastMonthRange.from)} – ${formatDateVN(lastMonthRange.to)}`
      + ` · So cùng kỳ năm trước: ${formatDateVN(lastYearRange.from)} – ${formatDateVN(lastYearRange.to)}`,
    customRange,
  );
  const columnGroups = customRange
    ? [buildCustomComparisonGroup({ keys: ['thucDatSoSanh', 'tySoSoSanh'], baseColor: 'blue' })]
    : null;
  const comparedFrom = earliestFrom(range, lastMonthRange, lastYearRange, customRange);
  return addClosedStoresNote(
    { columns, rows: cappedRows, warnings, columnGroups, standaloneColumnColors: null, periodLabel, dataRange: range },
    stores, comparedFrom, { shown: stores.closedInPeriod(comparedFrom).length }
  );
}

module.exports = { runDoanhThuNganhHangMtdKeHoachReport, describeColumns };
