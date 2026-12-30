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
const { runReport, fetchGrandTotal, streamRowsBetween } = require('./reportEngine');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadAppUsageFlagByCardIds } = require('./customerProfileCore');
const { applyDisplayCap, assignSttIfPresent, sumNumericField, rowCapWarning, REPORT_WEB_DISPLAY_CAP } = require('./reportCellFormat');
const { describeDateFilters, nowLabelVN } = require('./reportTitleDate');

const DOMAIN = 'the_khach_hang_so_du_diem';
// Không lọc gì thì danh sách có hơn 537.000 thẻ. Trần riêng 1.000.000 thẻ (bản 16.4) để xuất Excel luôn đủ.
const CARD_CAP = 1000000;
const CARD_BATCH = 20000;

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

// Tra tên, số điện thoại, kênh rồi đổi sang dòng báo cáo.
async function toCardRows(pool, cards, kenhFilter) {
  const cardIds = cards.map(r => r.entityCode);
  const [customerInfo, appUsage] = await Promise.all([
    loadCustomerInfoByCardIds(pool, cardIds),
    loadAppUsageFlagByCardIds(pool, cardIds)
  ]);
  const rows = [];
  for (const r of cards) {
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
  return rows;
}

async function runTheKhachHangReport(definition, filterValues = {}, pagination) {
  const columns = describeColumns();
  // Người chỉ được cấp vài siêu thị: câu lọc phải đọc hàng triệu bill nên dùng nhóm kết nối chờ lâu. Tra tên, kênh thì dùng nhóm thường: đang giữ 1 kết nối
  // của nhóm chờ lâu mà chờ thêm kết nối nữa cùng nhóm thì nhiều người xuất cùng lúc sẽ kẹt.
  const scope = await loadStoreScope(filterValues);
  const lookupPool = await getPool('DWH');
  const pool = scope ? await getHeavyDwhPool() : lookupPool;
  const reportDefinition = { domain: DOMAIN, filters: FILTER_DEFS };
  // Thẻ không ghi thuộc siêu thị nào: người chỉ được cấp vài siêu thị thì thấy thẻ đã mua hàng ở các siêu thị đó.
  if (scope) {
    reportDefinition.extraCondition = (request) => `EntityCode IN (
      SELECT CardId FROM dwh.ReportFacts WHERE Domain = '${PURCHASE_DOMAIN}' AND ${inClause(request, "JSON_VALUE(Dimensions, '$.StkId')", scope.stkIds, 'scopeStk')})`;
  }

  // kenhFilter: lọc "App"/"Thẻ" chỉ làm được sau khi tra kênh, vì nguồn nằm ở CSDL khác (Loyalty_SYNC), không đưa vào câu SQL được.
  const kenhFilter = filterValues.kenh === 'app' ? true : filterValues.kenh === 'the' ? false : null;

  let rows; // các dòng trả về
  let total; // số thẻ của cả danh sách
  let tongSoDuDiem;
  let capHit = false;
  let warnings = [];
  if (pagination?.capForDisplay && kenhFilter === null) {
    // Xem trên web (bản 16.4): chỉ tải các thẻ đang hiện, tổng số thẻ và tổng điểm do SQL tính.
    const sumDefinition = { ...reportDefinition, columns: [{ key: 'soDuDiem', formula: 'measures.SoDuDiem' }] };
    const [page, sum] = await Promise.all([
      runReport(pool, reportDefinition, filterValues, { page: pagination.page || 1, pageSize: REPORT_WEB_DISPLAY_CAP }),
      fetchGrandTotal(pool, sumDefinition, filterValues, ['soDuDiem'])
    ]);
    rows = await toCardRows(lookupPool, page, null);
    total = sum ? sum.rowCount : rows.length;
    tongSoDuDiem = sum ? sum.totals.soDuDiem : 0;
    if (total > rows.length) warnings.push(rowCapWarning(rows.length, total));
  } else {
    // Đọc tới đâu đổi sang dòng báo cáo tới đó: danh sách có hơn 537.000 thẻ, giữ cả dữ liệu thô thì tốn gấp mấy lần bộ nhớ.
    const all = [];
    let batch = [];
    let read = 0;
    for await (const card of streamRowsBetween(await getHeavyDwhPool(), reportDefinition, filterValues)) {
      if (read >= CARD_CAP) { capHit = true; break; }
      read += 1;
      batch.push(card);
      if (batch.length >= CARD_BATCH) {
        for (const row of await toCardRows(lookupPool, batch, kenhFilter)) all.push(row);
        batch = [];
      }
    }
    for (const row of await toCardRows(lookupPool, batch, kenhFilter)) all.push(row);
    total = all.length;
    tongSoDuDiem = sumNumericField(all, 'soDuDiem');
    ({ rows, warnings } = applyDisplayCap(all, pagination));
  }
  if (total) {
    rows.push({
      maThe: `Tổng cộng (${total.toLocaleString('vi-VN')} thẻ)`,
      soDuDiem: tongSoDuDiem,
      __isSubtotal: true,
      __isGrandTotal: true
    });
  }
  assignSttIfPresent(rows, columns);

  const periodLabel = [...describeDateFilters(definition, filterValues), `Danh sách thẻ lấy lúc ${nowLabelVN()} (đồng bộ hàng tuần)`].join(' · ');

  return { columns, rows, warnings, periodLabel, rowLimit: capHit ? CARD_CAP : null };
}

module.exports = { runTheKhachHangReport, describeColumns, DOMAIN, FILTER_DEFS };
