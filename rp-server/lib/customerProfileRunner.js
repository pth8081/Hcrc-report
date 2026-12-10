// lib/customerProfileRunner.js — SourceType='khachHangChanDung': "Báo cáo
// chân dung khách hàng" (bản 12.8, theo yêu cầu người dùng) — 3 LOẠI sheet
// chọn qua bộ lọc nội bộ `sheet`:
//   'chiTiet' — Chi tiết TỪNG BILL (PHẲNG, có thể NHIỀU dòng).
//   'tongHop' — Tổng hợp THEO KHÁCH HÀNG (RFM-ish: Recency/Frequency/
//     Monetary + AOV + siêu thị chính + xu hướng + dùng voucher).
//   'hang_<Id>' — ĐỘNG theo `dwh.CustomerTiers` ĐANG BẬT (etl-admin →
//     "Hạng khách hàng") — CÙNG cột/số liệu với "tongHop", CHỈ lọc thêm
//     theo ngưỡng Doanh số/Số bill của đúng hạng đó. Tra lại hạng MỖI LẦN
//     gọi (KHÔNG cache module-level như Push Sale/BRG — hạng có thể đổi
//     bất kỳ lúc nào qua etl-admin).
const { sql, getPool } = require('../db');
const { resolveStoreScopeStkIds, loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const {
  loadTransactionsInRange, loadCustomerSummary, resolveCustomerIdentity, loadAppUsageFlagByCardIds,
  KENH_VANG_LAI, KENH_APP, KENH_THE, classifyKenh, appendSafetyCapWarning
} = require('./customerProfileCore');
const { assignSttIfPresent, applyDisplayCap, sumNumericField } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

// CHAN_DUNG_KH_DISPLAY_TITLE (bản 12.45, SỬA LỖI THẬT phát hiện khi rà
// soát toàn bộ báo cáo — theo yêu cầu người dùng) — route xuất gộp nhiều
// sheet (routes/reports.js:/export-sheets, dùng CHUNG cho MỌI SourceType
// trong MULTI_SHEET_SOURCE_TYPES, gồm cả báo cáo này) chỉ hiện `periodLabel`
// khi runner CÓ trả thêm `displayTitle` đi kèm (`sheetTitle = displayTitle
// ? ... : opt.label` — THIẾU displayTitle thì periodLabel bị ÂM THẦM BỎ
// QUA, dù runner vẫn tính đúng). CẢ 4 sheet của báo cáo này (Chi tiết/Tổng
// hợp/So sánh Thẻ-App-Vãng lai/Hạng-X) TRƯỚC ĐÂY đều THIẾU field này —
// nghĩa là trên FILE EXCEL THẬT, không sheet nào hiện được khoảng thời
// gian dữ liệu, dù code đã tính periodLabel đầy đủ từ lâu (bản 12.21).
// Thêm `displayTitle` TĨNH (không theo chiến dịch như Push Sale/BRG Weekly
// Post — báo cáo này không có khái niệm "chiến dịch") cho cả 4 sheet để
// periodLabel THỰC SỰ hiện ra trên file xuất.
const CHAN_DUNG_KH_DISPLAY_TITLE = 'Báo cáo chân dung khách hàng';

function requireRange(filterValues) {
  const eventDate = filterValues && filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) throw new Error('Thiếu "Khoảng ngày báo cáo"');
  return { from: eventDate.from, to: eventDate.to };
}

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian", xuất phát TRỰC TIẾP từ báo cáo
// NÀY — người dùng lọc 01/08-04/12/2026 nhưng chỉ thấy dữ liệu tháng
// 12/2026, cần tiêu đề hiện RÕ khoảng ngày ĐANG XEM để không hiểu nhầm là
// lỗi) — "Khoảng ngày báo cáo" LUÔN bắt buộc (requireRange() ném lỗi nếu
// thiếu), không cần kiểm tra "có lọc không" như báo cáo 'directDb' thường.
// Không trùng token "{ngayBaoCao}" nào (báo cáo này không khai exportTitle).
function buildPeriodLabel(from, to) {
  return from === to ? `Dữ liệu ngày ${formatDateVN(from, '/')}` : `Dữ liệu từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`;
}

function formatDateOnly(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

// resolveSieuThiLabel (bản 12.51, SỬA theo review độc lập — tách thành
// helper DÙNG CHUNG thay vì chép y nguyên ở cả runCustomerProfileChiTiet()
// VÀ runCustomerProfileVangLaiTier(), tránh về sau sửa 1 chỗ quên sửa chỗ
// kia) — trả tên siêu thị nếu stkIdLookup đã khai, hoặc `"<mã> (chưa khai
// tên)"` nếu CÓ stkId nhưng CHƯA khai tên (bản 10.36, xem CLAUDE.md), hoặc
// `null` nếu bill không có stkId.
function resolveSieuThiLabel(stkId, stkIdLookup) {
  if (!stkId) return null;
  const stkInfo = stkIdLookup.get(stkId);
  return (stkInfo && stkInfo.tenSieuThi) || `${stkId} (chưa khai tên)`;
}

function stkFilterOf(filterValues) {
  return Array.isArray(filterValues && filterValues.stkId) && filterValues.stkId.length ? filterValues.stkId : null;
}

// ---- Sheet "Chi tiết" (từng bill, PHẲNG) ----
// Cột "Kênh" (bản 12.35, theo yêu cầu người dùng — xem báo cáo xuất Excel
// sheet "So sánh Thẻ/App/Vãng lai" chỉ có số TỔNG HỢP theo tuần, không
// biết ĐƯỢC TỪNG bill/khách hàng cụ thể nào thuộc nhóm nào) — thêm cột
// "Kênh" (Dùng thẻ/Dùng App/Khách vãng lai, xem classifyKenh() ở
// customerProfileCore.js) VÀO ĐÚNG sheet "Chi tiết" đã có (không tạo sheet
// mới) + GIỮ LẠI bill "Khách vãng lai" (TRƯỚC ĐÂY sheet này dùng
// requireCardId=true mặc định, loại hẳn bill không gắn thẻ — nay truyền
// false để hiện ĐỦ cả 3 nhóm, khớp đúng nhu cầu "biết được" của người
// dùng).
function chiTietColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'kenh', label: 'Kênh' },
    { key: 'maKhachHang', label: 'Mã khách hàng' },
    { key: 'maThe', label: 'Mã thẻ' },
    { key: 'tenKhachHang', label: 'Tên khách hàng' },
    { key: 'soDienThoai', label: 'Số điện thoại' },
    { key: 'sieuThi', label: 'Siêu thị' },
    { key: 'ngayGiaoDich', label: 'Ngày giao dịch' },
    { key: 'soChungTu', label: 'Số chứng từ' },
    { key: 'doanhSo', label: 'Doanh số' }
  ];
}

async function runCustomerProfileChiTiet(definition, filterValues, pagination) {
  const columns = chiTietColumns();
  const { from, to } = requireRange(filterValues);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel: buildPeriodLabel(from, to) };

  const dwhPool = await getPool('DWH');
  // requireCardId=false (tham số thứ 6, bản 12.35) — GIỮ LẠI bill "Khách
  // vãng lai" (CardId rỗng) để cột "Kênh" hiện ĐỦ cả 3 nhóm — xem chú thích
  // loadTransactionsInRange() ở customerProfileCore.js.
  const [transactions, diemMapping] = await Promise.all([
    loadTransactionsInRange(dwhPool, from, to, scopeStkIds, stkFilterOf(filterValues), false),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const cardIds = transactions.map(t => t.cardId).filter(Boolean);
  const [customerInfoMap, appFlagMap] = await Promise.all([
    loadCustomerInfoByCardIds(dwhPool, cardIds),
    loadAppUsageFlagByCardIds(dwhPool, cardIds)
  ]);

  const rows = transactions.map(t => {
    // Bill "Khách vãng lai" (t.cardId rỗng) — KHÔNG qua resolveCustomerIdentity()
    // (hàm đó dành cho "CÓ thẻ nhưng chưa tra được danh tính", fallback ra
    // UNKNOWN_LABEL "(Chưa xác định)" — DÙNG NHẦM cho vãng lai sẽ lẫn lộn 2
    // lý do trống khác hẳn nhau: "chưa đồng bộ xong" vs "vốn dĩ không có
    // thẻ") — gán thẳng nhãn "Khách vãng lai" riêng, rõ ràng không nhầm.
    // "Tên khách hàng" dòng vãng lai — CHUỖI LITERAL RIÊNG (KHÔNG dùng lại
    // KENH_VANG_LAI, SỬA theo review độc lập: hằng số đó đúng nghĩa cho cột
    // "Kênh", dùng CHUNG cho cả "Tên khách hàng" sẽ vô tình ghép chung 2
    // cột khác hẳn nhau — đổi câu chữ cột Kênh sau này sẽ âm thầm đổi luôn
    // "Tên khách hàng" dù không ai đụng tới logic tên).
    const identity = t.cardId
      ? resolveCustomerIdentity(customerInfoMap.get(t.cardId), t.cardId)
      : { custId: null, tenKhachHang: 'Khách vãng lai', soDienThoai: null };
    return {
      kenh: classifyKenh(t.cardId, appFlagMap),
      maKhachHang: identity.custId,
      maThe: t.cardId,
      tenKhachHang: identity.tenKhachHang,
      soDienThoai: identity.soDienThoai,
      sieuThi: resolveSieuThiLabel(t.stkId, stkIdLookup),
      ngayGiaoDich: formatDateOnly(t.eventDate),
      soChungTu: t.transNum,
      doanhSo: t.doanhSo
    };
  });

  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'bill' });
  // appendSafetyCapWarning() (bản 12.47) — đọc cờ NGAY TRÊN `transactions`
  // (mảng gốc loadTransactionsInRange() trả về), KHÔNG đọc trên `rows`
  // (mảng MỚI tạo ra từ .map(), không mang theo cờ __safetyCapHit).
  const periodLabel = appendSafetyCapWarning(buildPeriodLabel(from, to), transactions.__safetyCapHit);
  return { columns, rows: cappedRows, warnings, displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel };
}

// ---- Sheet "Tổng hợp" / "Hạng - X" (theo khách hàng) ----
function tongHopColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maKhachHang', label: 'Mã khách hàng' },
    { key: 'maThe', label: 'Mã thẻ' },
    { key: 'tenKhachHang', label: 'Tên khách hàng' },
    { key: 'soDienThoai', label: 'Số điện thoại' },
    // "Kênh" (bản 12.35) — Dùng App/Dùng thẻ, xem customerProfileCore.js:
    // loadCustomerSummary() — sheet "Tổng hợp"/"Hạng - X" chỉ gồm khách CÓ
    // thẻ (requireCardId mặc định true), KHÔNG có giá trị "Khách vãng lai"
    // ở cột này (khác sheet "Chi tiết").
    { key: 'kenh', label: 'Kênh' },
    { key: 'sieuThiChinh', label: 'Siêu thị mua chính' },
    { key: 'soSieuThiDaMua', label: 'Số siêu thị đã mua' },
    { key: 'nganhHangMuaNhieuNhat', label: 'Ngành hàng mua nhiều nhất' },
    { key: 'ngayGiaoDichDauTien', label: 'Ngày giao dịch đầu tiên' },
    { key: 'ngayGiaoDichGanNhat', label: 'Ngày giao dịch gần nhất' },
    { key: 'soBill', label: 'Số bill trong kỳ' },
    { key: 'doanhSo', label: 'Doanh số trong kỳ' },
    { key: 'loiNhuanTrongKy', label: 'Lợi nhuận trong kỳ' },
    { key: 'tyLeLoiNhuan', label: '%Tỷ lệ lợi nhuận', format: 'percent' },
    { key: 'giaTriBillTrungBinh', label: 'Giá trị bill trung bình' },
    { key: 'doanhSoKyTruoc', label: 'Doanh số kỳ trước' },
    { key: 'phanTramTangGiam', label: '%Tăng/giảm so kỳ trước', format: 'percent' },
    { key: 'soLanDungVoucher', label: 'Số lần dùng voucher trong kỳ' }
  ];
}

async function runCustomerProfileTongHop(definition, filterValues, pagination) {
  // customRange (bản 12.46, "So sánh tuỳ chỉnh") — null nếu người xem KHÔNG
  // chọn bộ lọc, sheet chạy ĐÚNG như trước, không thêm cột/truy vấn gì.
  const customRange = getCustomComparisonRange(filterValues);
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'doanhSoSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Doanh số' })
    : [];
  const columns = [...tongHopColumns(), ...customColumns];
  const { from, to } = requireRange(filterValues);
  const basePeriodLabel = appendCustomComparisonNote(buildPeriodLabel(from, to), customRange);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel: basePeriodLabel };

  const rows = await loadCustomerSummary(from, to, scopeStkIds, stkFilterOf(filterValues), customRange);
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'khách hàng' });
  // appendSafetyCapWarning() (bản 12.47) — đọc cờ trên `rows` (mảng
  // loadCustomerSummary() trả về, ĐÃ cộng dồn __safetyCapHit từ cả 3 khối
  // fetch bên trong), KHÔNG đọc trên `cappedRows` (.slice() ở applyDisplayCap()
  // tạo mảng MỚI, không mang theo cờ).
  const periodLabel = appendSafetyCapWarning(basePeriodLabel, rows.__safetyCapHit);
  const columnGroups = customRange
    ? [buildCustomComparisonGroup({ keys: ['doanhSoSoSanh', 'tySoSoSanh'], baseColor: 'blue' })]
    : undefined;
  return { columns, rows: cappedRows, warnings, columnGroups, displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel };
}

// ---- Sheet "So sánh Thẻ/App/Vãng lai" (bản 12.34, theo yêu cầu người
// dùng — xu hướng doanh số theo TUẦN, 3 nhóm LOẠI TRỪ LẪN NHAU trên MỖI
// BILL: không có CardId -> "Khách vãng lai" (không dùng thẻ); có CardId VÀ
// được đánh dấu "Có" ở domain `the_su_dung_app` -> "Dùng App"; có CardId
// còn lại -> "Dùng thẻ" (có thẻ, chưa ghi nhận dùng app) — xem
// lib/customerProfileCore.js:APP_USAGE_DOMAIN cho nguồn "Dùng App". Tuần
// Thứ 2 - Chủ nhật (ISO-ish, không dùng DATEPART(WEEK) của SQL Server vì
// tuỳ thuộc @@DATEFIRST server, tính thẳng ở Node cho NHẤT QUÁN mọi môi
// trường). "Số khách hàng" đếm distinct CardId — nhóm "Vãng lai" KHÔNG có
// cột này (không có CardId = không có danh tính để đếm, xem
// soSanhColumns() bên dưới). ----
// SO_SANH_REVENUE_FIELDS — 3 field key cột doanh số của sheet "So sánh
// Thẻ/App/Vãng lai" (bản 12.34) — export để
// rp-server/scripts/seedKhachHangChanDungReport.js dùng CHUNG đúng tên
// field này khi khai `visualizationBySheet.soSanhTheApp.valueFields`
// (SỬA theo review độc lập — trước đó seed script tự gõ lại y hệt 3 tên
// field bằng chuỗi literal, đổi tên cột ở soSanhColumns() mà quên sửa
// VALUE_FIELDS bên seed script sẽ khiến biểu đồ vẽ THIẾU/SAI chuỗi mà
// không có lỗi nào báo).
const SO_SANH_REVENUE_FIELDS = Object.freeze(['doanhSoThe', 'doanhSoApp', 'doanhSoVangLai']);

function soSanhColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'tuan', label: 'Tuần', width: 1.6 },
    { key: 'doanhSoThe', label: 'Doanh số - Dùng thẻ', width: 1.4 },
    { key: 'doanhSoApp', label: 'Doanh số - Dùng App', width: 1.4 },
    { key: 'doanhSoVangLai', label: 'Doanh số - Khách vãng lai', width: 1.4 },
    { key: 'soBillThe', label: 'Số bill - Dùng thẻ', width: 1 },
    { key: 'soBillApp', label: 'Số bill - Dùng App', width: 1 },
    { key: 'soBillVangLai', label: 'Số bill - Khách vãng lai', width: 1 },
    { key: 'soKhachHangThe', label: 'Số khách hàng - Dùng thẻ', width: 1.2 },
    { key: 'soKhachHangApp', label: 'Số khách hàng - Dùng App', width: 1.2 }
  ];
}

// mondayOfWeek(dateStr) — "dateStr" dạng "YYYY-MM-DD" (xem formatDateOnly()
// đầu file) -> Date tại 00:00 UTC của NGÀY THỨ 2 cùng tuần (tự lùi về nếu
// dateStr không phải Thứ 2) — tính qua số NGUYÊN năm/tháng/ngày (KHÔNG qua
// `new Date(dateStr)` parse chuỗi trực tiếp) để tránh lệch múi giờ của môi
// trường chạy Node.
function mondayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dow = date.getUTCDay(); // 0=CN..6=T7
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  date.setUTCDate(date.getUTCDate() + diffToMonday);
  return date;
}

// weekLabel — LUÔN kèm năm ở CẢ 2 đầu (SỬA LỖI THẬT phát hiện qua review
// độc lập: bản đầu chỉ ghi "dd/mm", 2 tuần CÁCH NHAU ĐÚNG 1 NĂM nhưng cùng
// ngày/tháng — vd "29/12" của cuối 2025 và cuối 2026 — hiện TRÙNG NHÃN
// "Tuần 29/12-04/01", không phân biệt được năm nào khi "Khoảng ngày báo
// cáo" trải dài hơn 12 tháng, dễ xảy ra với sheet XU HƯỚNG này).
function weekLabel(monday) {
  const sunday = new Date(monday);
  sunday.setUTCDate(sunday.getUTCDate() + 6);
  const fmt = (d) => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  return `Tuần ${fmt(monday)}-${fmt(sunday)}`;
}

async function runCustomerProfileSoSanh(definition, filterValues, pagination) {
  const columns = soSanhColumns();
  const { from, to } = requireRange(filterValues);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel: buildPeriodLabel(from, to) };

  const dwhPool = await getPool('DWH');
  // requireCardId=false (tham số thứ 6, bản 12.34) — GIỮ LẠI giao dịch
  // "khách vãng lai" (CardId rỗng) thay vì bị loại như 3 sheet kia — xem
  // chú thích loadTransactionsInRange() ở customerProfileCore.js.
  const transactions = await loadTransactionsInRange(dwhPool, from, to, scopeStkIds, stkFilterOf(filterValues), false);
  const cardIds = transactions.map(t => t.cardId).filter(Boolean);
  const appFlagMap = await loadAppUsageFlagByCardIds(dwhPool, cardIds);

  const weekBuckets = new Map(); // weekKey (ISO ngày Thứ 2) -> số liệu tuần đó

  for (const t of transactions) {
    const dateStr = formatDateOnly(t.eventDate);
    if (!dateStr || typeof dateStr !== 'string') continue;
    const monday = mondayOfWeek(dateStr);
    const weekKey = monday.toISOString().slice(0, 10);
    if (!weekBuckets.has(weekKey)) {
      weekBuckets.set(weekKey, {
        monday, doanhSoThe: 0, doanhSoApp: 0, doanhSoVangLai: 0,
        soBillThe: 0, soBillApp: 0, soBillVangLai: 0,
        custThe: new Set(), custApp: new Set()
      });
    }
    const bucket = weekBuckets.get(weekKey);
    if (!t.cardId) {
      bucket.doanhSoVangLai += t.doanhSo;
      bucket.soBillVangLai += 1;
    } else if (appFlagMap.get(t.cardId)) {
      bucket.doanhSoApp += t.doanhSo;
      bucket.soBillApp += 1;
      bucket.custApp.add(t.cardId);
    } else {
      bucket.doanhSoThe += t.doanhSo;
      bucket.soBillThe += 1;
      bucket.custThe.add(t.cardId);
    }
  }

  const sortedWeeks = [...weekBuckets.values()].sort((a, b) => a.monday - b.monday);
  const rows = sortedWeeks.map(w => ({
    tuan: weekLabel(w.monday),
    doanhSoThe: w.doanhSoThe, doanhSoApp: w.doanhSoApp, doanhSoVangLai: w.doanhSoVangLai,
    soBillThe: w.soBillThe, soBillApp: w.soBillApp, soBillVangLai: w.soBillVangLai,
    soKhachHangThe: w.custThe.size, soKhachHangApp: w.custApp.size
  }));

  // Dòng "Tổng" — doanh số/số bill CỘNG DỒN được qua các tuần (sumNumericField),
  // RIÊNG "Số khách hàng" KHÔNG được cộng dồn số tuần lại (1 khách hàng mua
  // nhiều tuần sẽ bị đếm trùng) — HỢP (union) lại từ ĐÚNG các Set đã đếm
  // riêng từng tuần ở trên (custThe/custApp), KHÔNG duy trì thêm 1 cặp Set
  // "global" cập nhật song song trong vòng lặp chính (SỬA ĐƠN GIẢN HOÁ theo
  // review độc lập — 2 cấu trúc cùng ghi 1 lúc dễ lệch nhau nếu sau này có
  // thêm nhóm thứ 4 mà quên cập nhật ĐỦ CẢ 2 nơi).
  if (rows.length) {
    const globalCustThe = new Set();
    const globalCustApp = new Set();
    for (const w of sortedWeeks) {
      for (const cardId of w.custThe) globalCustThe.add(cardId);
      for (const cardId of w.custApp) globalCustApp.add(cardId);
    }
    rows.push({
      tuan: 'Tổng',
      doanhSoThe: sumNumericField(rows, 'doanhSoThe'),
      doanhSoApp: sumNumericField(rows, 'doanhSoApp'),
      doanhSoVangLai: sumNumericField(rows, 'doanhSoVangLai'),
      soBillThe: sumNumericField(rows, 'soBillThe'),
      soBillApp: sumNumericField(rows, 'soBillApp'),
      soBillVangLai: sumNumericField(rows, 'soBillVangLai'),
      soKhachHangThe: globalCustThe.size,
      soKhachHangApp: globalCustApp.size,
      __isSubtotal: true
    });
  }

  assignSttIfPresent(rows, columns);
  // appendSafetyCapWarning() (bản 12.47) — đọc cờ trên `transactions` (mảng
  // gốc loadTransactionsInRange() trả về), xem chú thích ở runCustomerProfileChiTiet().
  const periodLabel = appendSafetyCapWarning(buildPeriodLabel(from, to), transactions.__safetyCapHit);
  return { columns, rows, displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel };
}

// ---- Sheet động "Hạng - <Id>" ----
// Kenh (bản 12.35, theo yêu cầu người dùng — thêm điều kiện lọc Hạng theo
// "Dùng App"/"Chỉ dùng thẻ") — 'App' chỉ khớp row.kenh === KENH_APP, 'The'
// chỉ khớp row.kenh === KENH_THE, NULL = không giới hạn (hành vi CŨ, mọi
// Hạng đã tạo trước bản 12.35 đều có Kenh=NULL, không đổi gì). KHÔNG có
// giá trị khớp KENH_VANG_LAI — sheet "Tổng hợp"/"Hạng-X" vốn đã loại bỏ
// khách vãng lai từ khi tải dữ liệu (xem loadCustomerSummary()), "row.kenh"
// không bao giờ là KENH_VANG_LAI ở đây.
// vangLaiColumns (bản 12.51, theo yêu cầu người dùng — "thêm Hạng Khách
// vãng lai, cho tôi chân dung khách hàng vãng lai thực sự") — KHÁC HẲN
// tongHopColumns() (gộp THEO KHÁCH HÀNG, cần CardId): khách vãng lai KHÔNG
// có mã thẻ nên KHÔNG gộp được nhiều bill thành 1 "khách hàng" — mỗi DÒNG
// ở đây là 1 BILL vãng lai riêng lẻ (mirror cấu trúc chiTietColumns(),
// BỎ các cột gắn danh tính khách hàng — Kênh/Mã khách hàng/Mã thẻ/Tên
// khách hàng/Số điện thoại — vì vốn không có thẻ nên không có gì để hiện).
function vangLaiColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'sieuThi', label: 'Siêu thị' },
    { key: 'ngayGiaoDich', label: 'Ngày giao dịch' },
    { key: 'soChungTu', label: 'Số chứng từ' },
    { key: 'doanhSo', label: 'Doanh số' },
    { key: 'loiNhuan', label: 'Lợi nhuận' }
  ];
}

// matchesVangLaiTier (bản 12.51) — CHỈ xét Doanh số (mirror ĐÚNG phần
// Doanh số của matchesTier() ở dưới) — "Số bill" KHÔNG áp dụng cho loại
// Hạng này (mỗi dòng LUÔN là 1 bill, etl-admin đã khoá/ẩn 2 ô Số bill
// từ/đến khi chọn Kênh="Khách vãng lai", nhưng vẫn PHÒNG THỦ bỏ qua ở đây
// nếu 1 Hạng cũ lỡ có sẵn giá trị Số bill trước khi đổi Kênh sang VangLai).
function matchesVangLaiTier(row, tier) {
  if (tier.DoanhSoMin !== null && row.doanhSo < tier.DoanhSoMin) return false;
  if (tier.DoanhSoMax !== null && row.doanhSo > tier.DoanhSoMax) return false;
  return true;
}

function matchesTier(row, tier) {
  if (tier.DoanhSoMin !== null && row.doanhSo < tier.DoanhSoMin) return false;
  if (tier.DoanhSoMax !== null && row.doanhSo > tier.DoanhSoMax) return false;
  if (tier.SoBillMin !== null && row.soBill < tier.SoBillMin) return false;
  if (tier.SoBillMax !== null && row.soBill > tier.SoBillMax) return false;
  if (tier.Kenh === 'App' && row.kenh !== KENH_APP) return false;
  if (tier.Kenh === 'The' && row.kenh !== KENH_THE) return false;
  return true;
}

// formatTierCriteria (bản 12.45, theo yêu cầu người dùng — "sheet Hạng-X
// phải hiện rõ tiêu chí xếp hạng, để người lấy báo cáo biết đây là lấy
// theo tiêu chí gì") — liệt kê ĐÚNG các điều kiện CÓ GIÁ TRỊ (khác NULL)
// của 1 Hạng, mirror ĐÚNG 6 điều kiện matchesTier() xét ở trên (chỉ hiện
// chữ, không tự suy luận gì thêm — field nào NULL ở etl-admin thì KHÔNG
// hiện, giữ đúng tinh thần "NULL = không giới hạn"). Trả về `null` nếu
// Hạng không có điều kiện nào (hiếm, nhưng về lý thuyết 1 Hạng có thể để
// trống hết — khi đó không có gì để hiện thêm).
function formatTierCriteria(tier) {
  const parts = [];
  if (tier.DoanhSoMin !== null && tier.DoanhSoMax !== null) {
    parts.push(`Doanh số ${tier.DoanhSoMin.toLocaleString('vi-VN')}đ - ${tier.DoanhSoMax.toLocaleString('vi-VN')}đ`);
  } else if (tier.DoanhSoMin !== null) {
    parts.push(`Doanh số ≥ ${tier.DoanhSoMin.toLocaleString('vi-VN')}đ`);
  } else if (tier.DoanhSoMax !== null) {
    parts.push(`Doanh số ≤ ${tier.DoanhSoMax.toLocaleString('vi-VN')}đ`);
  }
  // "Số bill" KHÔNG hiện cho Kenh='VangLai' (bản 12.51) — DÙ 1 Hạng cũ lỡ
  // có sẵn giá trị Số bill trước khi đổi Kênh sang VangLai, điều kiện đó
  // KHÔNG được matchesVangLaiTier() xét tới (xem chú thích ở hàm đó) nên
  // KHÔNG hiện ra đây để tránh gây hiểu nhầm "có áp dụng Số bill".
  if (tier.Kenh !== 'VangLai') {
    if (tier.SoBillMin !== null && tier.SoBillMax !== null) {
      parts.push(`Số bill ${tier.SoBillMin} - ${tier.SoBillMax}`);
    } else if (tier.SoBillMin !== null) {
      parts.push(`Số bill ≥ ${tier.SoBillMin}`);
    } else if (tier.SoBillMax !== null) {
      parts.push(`Số bill ≤ ${tier.SoBillMax}`);
    }
  }
  if (tier.Kenh === 'App') parts.push('Kênh: Dùng App');
  else if (tier.Kenh === 'The') parts.push('Kênh: Chỉ dùng thẻ');
  else if (tier.Kenh === 'VangLai') parts.push('Kênh: Khách vãng lai');
  return parts.length ? `Tiêu chí: ${parts.join(' · ')}` : null;
}

async function loadTierById(tierId) {
  const pool = await getPool('DWH');
  const result = await pool.request().input('id', sql.Int, tierId)
    .query('SELECT Id, Name, DoanhSoMin, DoanhSoMax, SoBillMin, SoBillMax, Kenh FROM dwh.CustomerTiers WHERE Id = @id AND IsActive = 1');
  return result.recordset[0] || null;
}

async function runCustomerProfileTier(tierId, definition, filterValues, pagination) {
  const tier = await loadTierById(tierId);
  if (!tier) {
    // Hạng đã bị xoá/tắt sau khi người xem mở báo cáo (vd admin vừa sửa ở
    // etl-admin) — trả rỗng kèm cảnh báo rõ ràng, KHÔNG báo lỗi 500 (mirror
    // tinh thần "1 nguồn phụ lỗi không chặn đứng cả báo cáo" ở lib/diemStkMapping.js).
    // tongHopColumns() làm cột mặc định — rows rỗng nên không quan trọng
    // đúng cấu trúc cột của loại Hạng nào, chỉ cần route render được.
    return { columns: tongHopColumns(), rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, warnings: [`Hạng #${tierId} không còn tồn tại hoặc đã tắt — vào "Hạng khách hàng" (etl-admin) kiểm tra lại.`] };
  }

  // Kenh='VangLai' (bản 12.51, theo yêu cầu người dùng — "chân dung khách
  // hàng vãng lai thực sự") — NHÁNH RIÊNG HẲN: dữ liệu per-BILL (không
  // phải per-KHÁCH HÀNG như nhánh dưới — khách vãng lai KHÔNG có mã thẻ
  // nên KHÔNG gộp được nhiều bill thành 1 "khách hàng"). CHƯA hỗ trợ "So
  // sánh tuỳ chỉnh" ở nhánh này (khái niệm "cùng 1 khách hàng ở 2 kỳ"
  // không áp dụng được cho bill vãng lai rời rạc, không có danh tính để
  // đối chiếu qua 2 kỳ).
  if (tier.Kenh === 'VangLai') {
    return runCustomerProfileVangLaiTier(tier, filterValues, pagination);
  }

  // customRange (bản 12.46, "So sánh tuỳ chỉnh") — xem runCustomerProfileTongHop().
  const customRange = getCustomComparisonRange(filterValues);
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'doanhSoSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Doanh số' })
    : [];
  const columns = [...tongHopColumns(), ...customColumns];
  const { from, to } = requireRange(filterValues);
  // periodLabel ghép thêm tiêu chí xếp hạng (bản 12.45) — CHỈ sheet
  // "Hạng-X" này (lọc theo ĐÚNG 1 Hạng cụ thể) mới cần, KHÔNG áp dụng cho
  // sheet "Chi tiết"/"Tổng hợp" (hiện MỌI khách hàng, không theo 1 Hạng
  // nào) — xem formatTierCriteria(). appendCustomComparisonNote() nối
  // THÊM vào SAU CÙNG (bản 12.46), không phá vỡ cách ghép tiêu chí hạng cũ.
  const basePeriodLabel = appendCustomComparisonNote(
    [buildPeriodLabel(from, to), formatTierCriteria(tier)].filter(Boolean).join(' · '),
    customRange,
  );
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel: basePeriodLabel };

  const allRows = await loadCustomerSummary(from, to, scopeStkIds, stkFilterOf(filterValues), customRange);
  // appendSafetyCapWarning() (bản 12.47) — đọc cờ NGAY TRÊN `allRows`
  // (TRƯỚC .filter() theo Hạng — .filter() tạo mảng MỚI, không mang theo
  // cờ __safetyCapHit).
  const periodLabel = appendSafetyCapWarning(basePeriodLabel, allRows.__safetyCapHit);
  const rows = allRows.filter(r => matchesTier(r, tier));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'khách hàng' });
  const columnGroups = customRange
    ? [buildCustomComparisonGroup({ keys: ['doanhSoSoSanh', 'tySoSoSanh'], baseColor: 'blue' })]
    : undefined;
  return { columns, rows: cappedRows, warnings, columnGroups, displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel };
}

// runCustomerProfileVangLaiTier (bản 12.51) — sheet "Hạng - <Tên>" riêng
// cho Hạng có Kenh='VangLai', gọi TỪ runCustomerProfileTier() ở trên khi
// phát hiện đúng Kênh này. Mirror cấu trúc runCustomerProfileChiTiet()
// (per-BILL, loadTransactionsInRange(requireCardId=false) + resolve tên
// siêu thị qua buildStkIdLookup()), BỎ các cột gắn danh tính khách hàng
// (vốn không có ở bill vãng lai) + lọc thêm theo matchesVangLaiTier().
async function runCustomerProfileVangLaiTier(tier, filterValues, pagination) {
  const columns = vangLaiColumns();
  const { from, to } = requireRange(filterValues);
  const basePeriodLabel = [buildPeriodLabel(from, to), formatTierCriteria(tier)].filter(Boolean).join(' · ');
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel: basePeriodLabel };

  const dwhPool = await getPool('DWH');
  // requireCardId=false (tham số thứ 6) — GIỮ LẠI bill "Khách vãng lai"
  // (CardId rỗng) — xem chú thích loadTransactionsInRange() ở
  // customerProfileCore.js. .filter(t => !t.cardId) NGAY SAU đó loại bỏ
  // NGƯỢC LẠI mọi bill CÓ thẻ (hàm này CHỈ dành cho bill vãng lai).
  const [transactions, diemMapping] = await Promise.all([
    loadTransactionsInRange(dwhPool, from, to, scopeStkIds, stkFilterOf(filterValues), false),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  // appendSafetyCapWarning() đọc cờ NGAY TRÊN `transactions` (mảng gốc
  // loadTransactionsInRange() trả về, TRƯỚC .filter()/.map() — mirror
  // ĐÚNG runCustomerProfileChiTiet()/runCustomerProfileTier() ở trên,
  // .filter()/.map() tạo mảng MỚI không mang theo cờ __safetyCapHit).
  const periodLabel = appendSafetyCapWarning(basePeriodLabel, transactions.__safetyCapHit);

  const rows = transactions
    .filter(t => !t.cardId)
    .map(t => {
      return {
        sieuThi: resolveSieuThiLabel(t.stkId, stkIdLookup),
        ngayGiaoDich: formatDateOnly(t.eventDate),
        soChungTu: t.transNum,
        doanhSo: t.doanhSo,
        loiNhuan: t.loiNhuan
      };
    })
    .filter(r => matchesVangLaiTier(r, tier));

  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'bill' });
  return { columns, rows: cappedRows, warnings, displayTitle: CHAN_DUNG_KH_DISPLAY_TITLE, periodLabel };
}

// listCustomerProfileSheetOptions — DANH SÁCH ĐỘNG (KHÁC mảng TĨNH
// PUSH_SALE_SHEET_OPTIONS/SHEET_OPTIONS — hạng có thể thêm/sửa/xoá bất kỳ
// lúc nào qua etl-admin) — dùng CHUNG cho optionsSource bộ lọc `sheet` lẫn
// route /:reportId/export-sheets (xem routes/reports.js).
async function listCustomerProfileSheetOptions() {
  const pool = await getPool('DWH');
  const result = await pool.request()
    .query('SELECT Id, Name FROM dwh.CustomerTiers WHERE IsActive = 1 ORDER BY SortOrder, Name');
  const tierOptions = result.recordset.map(r => ({ value: `hang_${r.Id}`, label: `Hạng - ${r.Name}` }));
  return [
    { value: 'chiTiet', label: 'Chi tiết' },
    { value: 'tongHop', label: 'Tổng hợp' },
    ...tierOptions,
    // 'soSanhTheApp' (bản 12.34) — CỐ Ý đặt SAU danh sách hạng động (không
    // xen giữa) để danh sách hạng không bị "nhảy vị trí" nếu admin thêm
    // bớt hạng — mirror thói quen "thêm ở cuối" của dự án khi mở rộng 1
    // danh sách optionsSource đã có.
    { value: 'soSanhTheApp', label: 'So sánh Thẻ/App/Vãng lai' }
  ];
}

const CUSTOMER_PROFILE_DEFAULT_SHEET = 'chiTiet';

async function runCustomerProfileReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || CUSTOMER_PROFILE_DEFAULT_SHEET;
  if (sheet === 'chiTiet') return runCustomerProfileChiTiet(definition, filterValues, pagination);
  if (sheet === 'tongHop') return runCustomerProfileTongHop(definition, filterValues, pagination);
  if (sheet === 'soSanhTheApp') return runCustomerProfileSoSanh(definition, filterValues, pagination);
  if (sheet.startsWith('hang_')) {
    const tierId = Number(sheet.slice('hang_'.length));
    if (Number.isFinite(tierId)) return runCustomerProfileTier(tierId, definition, filterValues, pagination);
  }
  return runCustomerProfileChiTiet(definition, filterValues, pagination);
}

// buildSoSanhTheAppChartImages (bản 12.35, theo yêu cầu người dùng — biểu
// đồ trên web (visualizationBySheet, bản 12.34) KHÔNG tự nhúng vào file
// Excel xuất ra, "Xuất Excel gộp tất cả sheet" chỉ có bảng số) — mirror
// ĐÚNG cơ chế ảnh tĩnh đã có ở lib/khachHangTuanRunner.js:buildChartImages()
// (xem lib/chartImage.js) — KHÔNG có hàm vẽ biểu đồ ĐƯỜNG sẵn, dùng TẠM
// biểu đồ CỘT NHÓM (renderGroupedBarChart, cùng 1 hàm vẽ) thay cho đường —
// mỗi TUẦN 1 nhóm cột, 3 cột con Thẻ/App/Vãng lai — đủ thể hiện đúng số
// liệu so sánh, không cần viết thêm 1 hàm vẽ đường riêng cho đúng 1 chỗ
// dùng. Bỏ qua dòng "Tổng" (__isSubtotal, mirror cách ReportChart.jsx bỏ
// qua dòng này trên web — lẫn vào biểu đồ sẽ làm méo trục).
function buildSoSanhTheAppChartImages(rows) {
  const { renderGroupedBarChart } = require('./chartImage');
  const weekRows = (rows || []).filter(r => !r.__isSubtotal);
  if (!weekRows.length) return [];
  const seriesDef = [
    { key: 'the', label: 'Dùng thẻ', color: '#1c7566' },
    { key: 'app', label: 'Dùng App', color: '#c0622a' },
    { key: 'vangLai', label: 'Khách vãng lai', color: '#3a6ea5' }
  ];
  const categories = weekRows.map(r => ({
    label: r.tuan,
    values: { the: r.doanhSoThe, app: r.doanhSoApp, vangLai: r.doanhSoVangLai }
  }));
  return [{
    name: 'Biểu đồ',
    buffer: renderGroupedBarChart({ title: 'Doanh số theo Thẻ/App/Vãng lai (theo tuần)', categories, series: seriesDef, width: 1100 })
  }];
}

module.exports = {
  runCustomerProfileReport, listCustomerProfileSheetOptions, CUSTOMER_PROFILE_DEFAULT_SHEET,
  runCustomerProfileChiTiet, runCustomerProfileTongHop, runCustomerProfileTier, runCustomerProfileSoSanh,
  SO_SANH_REVENUE_FIELDS, buildSoSanhTheAppChartImages
};
