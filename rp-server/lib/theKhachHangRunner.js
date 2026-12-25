// lib/theKhachHangRunner.js — "Báo cáo thẻ khách hàng" (theo yêu cầu
// người dùng, 13-14/12/2026, menu "Báo cáo MKT") — danh sách phẳng 1
// dòng/THẺ (CardId), đọc domain MỚI `the_khach_hang_so_du_diem` (xem
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng - Số dư
// điểm (DSMART16 trung tâm).sql" + "bc-the-khach-hang.md").
//
// TÁI DÙNG reportEngine.js:runReport() cho phần lọc SQL CHUẨN đã có sẵn
// (dateRange/numberMin/numberMax/khớp đúng — xem buildFilterConditions())
// — KHÔNG viết lại logic dựng WHERE từ đầu. CHỈ viết thêm riêng ở ĐÂY 2
// việc reportEngine.js không làm được:
//   1. Enrich Tên/SĐT — qua domain `the_khach_hang` đã có (customerLookup.js).
//   2. Enrich + lọc "Kênh" (App/Thẻ) — qua domain `the_su_dung_app` đã có
//      (CSDL Loyalty_SYNC, máy chủ BRSERV-DBTG KHÁC HẲN DSMART16 — không
//      JOIN được bằng 1 câu SQL/VIEW, PHẢI tra ở tầng JS, tái dùng ĐÚNG
//      loadAppUsageFlagByCardIds() đã viết cho "Chân dung khách hàng",
//      KHÔNG viết lại).
const { loadStoreScope, inClause } = require('./storeScope');
const { getPool } = require('../db');
const { getHeavyDwhPool } = require('./heavyDwhPool');
const { runReport, describeColumns: describeEngineColumns } = require('./reportEngine');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadAppUsageFlagByCardIds } = require('./customerProfileCore');
const { applyDisplayCap, assignSttIfPresent, sumNumericField, REPORT_ROW_SAFETY_CAP: SAFETY_CAP } = require('./reportCellFormat');
const { describeDateFilters, nowLabelVN } = require('./reportTitleDate');

const DOMAIN = 'the_khach_hang_so_du_diem';
// SAFETY_CAP (mirror customerProfileCore.js) — báo cáo này KHÔNG có
// "Khoảng ngày báo cáo" bắt buộc (là danh sách SNAPSHOT thẻ, không phải
// giao dịch theo ngày) — nếu người dùng không lọc gì, domain có thể tới
// ~537.000+ thẻ. Trần an toàn tránh kéo cả bảng vào bộ nhớ nếu quên lọc.
const FETCH_BATCH_SIZE = 5000;

// FILTER_DEFS — field = khoá filterValues trên UI (đặt tên dễ hiểu cho
// người dùng); column = cột THẬT dùng cho reportEngine.js:resolveColumn()
// (xem chú thích filterDef.column ở reportEngine.js). 2 ô "Số dư điểm"
// dùng CHUNG 1 column (measures.SoDuDiem) nhưng 2 field riêng
// (soDuDiemMin/soDuDiemMax) — ĐÚNG mẫu đã có ở báo cáo Tồn kho (bản 9.43).
const FILTER_DEFS = [
  { field: 'maThe', column: 'entityCode', label: 'Mã thẻ' },
  { field: 'maKhachHang', column: 'CustId', label: 'Mã khách hàng' },
  { field: 'ngayDangKy', type: 'dateRange', column: 'NgayDangKy', label: 'Ngày đăng ký thẻ' },
  { field: 'ngayTichDiemGanNhat', type: 'dateRange', column: 'NgayTichDiemGanNhat', label: 'Ngày tích điểm gần nhất' },
  { field: 'soDuDiemMin', type: 'numberMin', column: 'measures.SoDuDiem', label: 'Số dư điểm — lớn hơn' },
  { field: 'soDuDiemMax', type: 'numberMax', column: 'measures.SoDuDiem', label: 'Số dư điểm — nhỏ hơn' }
];

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maThe', label: 'Mã thẻ', width: 1.2 },
    { key: 'maKhachHang', label: 'Mã khách hàng', width: 1.2 },
    { key: 'tenKhachHang', label: 'Tên khách hàng', width: 1.8 },
    { key: 'soDienThoai', label: 'Số điện thoại', width: 1.2 },
    { key: 'kenh', label: 'Kênh', width: 1 },
    { key: 'ngayDangKy', label: 'Ngày đăng ký thẻ', width: 1.2 },
    { key: 'ngayHetHan', label: 'Ngày hết hạn', width: 1.2 },
    { key: 'ngayTichDiemGanNhat', label: 'Ngày tích điểm gần nhất', width: 1.4 },
    { key: 'soDuDiem', label: 'Số dư điểm', width: 1.2 }
  ];
}

function formatDateOnly(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

// UNKNOWN_LABEL — mirror ĐÚNG customerProfileCore.js (CÙNG lý do: tránh
// hiểu nhầm "ô trống = lỗi hiển thị" khi thẻ MỚI chưa kịp đồng bộ snapshot
// tuần, hoặc khách hàng không có Tên/SĐT trong CUSTOMER).
const UNKNOWN_LABEL = '(Chưa xác định)';
const PURCHASE_DOMAIN = 'khach_hang_giao_dich';

// Đọc 1 lần cho cả báo cáo. Nguồn là hàng triệu bill nên dùng nhóm kết nối chờ lâu, giống "Chân dung khách hàng".
async function loadCardsOfStores(stkIds) {
  const request = (await getHeavyDwhPool()).request();
  const result = await request.query(`
    SELECT DISTINCT CardId FROM dwh.ReportFacts
    WHERE Domain = '${PURCHASE_DOMAIN}' AND ${inClause(request, "JSON_VALUE(Dimensions, '$.StkId')", stkIds, 'scopeStk')}`);
  return new Set(result.recordset.map(r => String(r.CardId).trim()));
}

async function runTheKhachHangReport(definition, filterValues = {}, pagination) {
  const columns = describeColumns();
  const pool = await getPool('DWH');
  const reportDefinition = { domain: DOMAIN, filters: FILTER_DEFS };
  // Thẻ không ghi thuộc siêu thị nào: người chỉ được cấp vài siêu thị thì thấy thẻ đã mua hàng ở các siêu thị đó.
  const scope = await loadStoreScope(filterValues);
  const allowedCards = scope ? await loadCardsOfStores(scope.stkIds) : null;

  // Tải TOÀN BỘ dòng khớp bộ lọc SQL (tối đa SAFETY_CAP) — PHẢI tải hết
  // trước khi lọc "Kênh" (chỉ làm được ở tầng JS, không đẩy xuống SQL),
  // không thể dùng phân trang SQL trực tiếp như báo cáo có "Khoảng ngày
  // báo cáo" làm biên tự nhiên.
  const rawRows = [];
  let page = 1;
  let capHit = false;
  for (;;) {
    const pageRows = await runReport(pool, reportDefinition, filterValues, { page, pageSize: FETCH_BATCH_SIZE });
    for (const r of pageRows) if (!allowedCards || allowedCards.has(String(r.entityCode).trim())) rawRows.push(r);
    if (pageRows.length < FETCH_BATCH_SIZE) break;
    if (rawRows.length >= SAFETY_CAP) { capHit = true; break; }
    page += 1;
  }

  const cardIds = rawRows.map(r => r.entityCode);
  const [customerInfo, appUsage] = await Promise.all([
    loadCustomerInfoByCardIds(pool, cardIds),
    loadAppUsageFlagByCardIds(pool, cardIds)
  ]);

  // kenhFilter (theo yêu cầu người dùng — lọc "App"/"Thẻ") — CHỈ lọc được
  // ở đây (sau khi đã tra loadAppUsageFlagByCardIds ở trên), KHÔNG đẩy
  // xuống SQL được vì nguồn nằm ở CSDL khác (Loyalty_SYNC).
  const kenhFilter = filterValues.kenh === 'app' ? true : filterValues.kenh === 'the' ? false : null;

  const rows = [];
  for (const r of rawRows) {
    const usesApp = appUsage.get(r.entityCode) || false;
    if (kenhFilter !== null && usesApp !== kenhFilter) continue;
    const info = customerInfo.get(r.entityCode) || null;
    rows.push({
      maThe: r.entityCode,
      maKhachHang: r.dimensions.CustId || null,
      tenKhachHang: info?.tenKhachHang || UNKNOWN_LABEL,
      soDienThoai: info?.soDienThoai || UNKNOWN_LABEL,
      kenh: usesApp ? 'Dùng App' : 'Dùng Thẻ',
      ngayDangKy: formatDateOnly(r.dimensions.NgayDangKy),
      ngayHetHan: formatDateOnly(r.dimensions.NgayHetHan),
      ngayTichDiemGanNhat: formatDateOnly(r.dimensions.NgayTichDiemGanNhat),
      soDuDiem: r.measures.SoDuDiem || 0
    });
  }

  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination);
  if (rows.length) {
    const tongSoDuDiem = sumNumericField(rows, 'soDuDiem');
    cappedRows.push({
      maThe: `Tổng cộng (${rows.length.toLocaleString('vi-VN')} thẻ)`,
      soDuDiem: tongSoDuDiem,
      __isSubtotal: true,
      __isGrandTotal: true
    });
  }
  assignSttIfPresent(cappedRows, columns);

  const periodLabel = [...describeDateFilters(definition, filterValues), `Danh sách thẻ lấy lúc ${nowLabelVN()} (đồng bộ hàng tuần)`].join(' · ');
  if (capHit) warnings.push('Danh sách quá dài — thu hẹp bộ lọc (Mã thẻ/Mã khách hàng/Ngày/Số dư điểm) để lấy đủ thẻ.');

  return { columns, rows: cappedRows, warnings, periodLabel, rowLimit: capHit ? SAFETY_CAP : null };
}

module.exports = { runTheKhachHangReport, describeColumns, DOMAIN, FILTER_DEFS };
