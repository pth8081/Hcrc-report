// lib/doanhThuTongHopHcrcMonthlyExport.js — Xuất Excel 1 SHEET/NGÀY cho CẢ
// THÁNG của báo cáo "Báo cáo tổng hợp doanh thu siêu thị hàng ngày" (Phase
// 2, bản 10.87, theo yêu cầu người dùng — đúng layout mẫu gốc
// "Bao_cao_ban_Doanh_thu_hang_ngay_he_thong_HCRC_T11.2026.xlsx": mỗi sheet
// tên "DD.MM", nhóm "I. CHUỖI MART"/"II. CHUỖI MINIMART" + dòng "TỔNG
// MART"/"TỔNG MINIMART"/"TỔNG HCRC").
//
// SỐ SHEET = đúng số ngày ĐÃ QUA trong tháng tính tới "ngày neo"
// (anchorDate, CÙNG field `eventDate` Phase 1 đang dùng) — vd neo 17/11 ->
// 17 sheet (01.11 tới 17.11); neo = ngày CUỐI tháng -> đủ số ngày thật của
// tháng đó (28/29/30/31). THEO ĐÚNG yêu cầu người dùng — KHÔNG cố định 31
// sheet như file mẫu gốc (file mẫu có sheet "31.11" dù tháng 11 chỉ 30
// ngày — số 0 toàn bộ, là phần DƯ của file mẫu người dùng tự giữ lại khi
// copy từ tháng 31 ngày trước đó, không phải dữ liệu thật).
//
// KHÔNG lặp lại hàng chục lượt gọi DWH riêng (1 lượt/ngày) — fetchAllReportRows()
// domain Doanh thu ngành hàng/Giao dịch CHỈ 1 LẦN (khoảng rộng nhất: đầu
// năm -> ngày neo), rồi GOM NHÓM THEO NGÀY trong bộ nhớ (bucketByDay), mỗi
// ngày trong vòng lặp CHỈ lọc lại mảng đã có sẵn.
//
// 3 dòng "KHO INTIMEX"/"KHO ĐTT"/"TỔNG KHO" ở file mẫu gốc LUÔN =0 ở bản
// 10.87 (file mẫu người dùng gửi lúc đó CHƯA khai LoaiChuoi='KHO' cho 2 mã
// Điểm này, nên rơi vào nhóm "CHƯA PHÂN NHÓM", KHÔNG hiện section "KHO"
// riêng) — ĐÃ XÁC NHẬN LẠI với người dùng (bản 10.99): 2 kho NÀY CÓ Mã
// Điểm/STK_ID thật trong DSMART16 (chỉ chưa khai LoaiChuoi) — sửa
// GROUP_ORDER thêm 'KHO' (xem dưới), tự động có section "CHUỖI KHO" +
// "TỔNG KHO" NGAY KHI admin khai LoaiChuoi='KHO' cho đúng mã Điểm ở
// etl-admin → "Ánh xạ Điểm - STK_ID" — KHÔNG cần đổi gì thêm ở file này.
const { getPool } = require('../db');
const { loadRevenueStores, INCLUDE_CLOSED_FIELD, describeClosedStores, GRAND_TOTAL_WITH_CLOSED } = require('./closedStores');
const { describeColumns } = require('./reportEngine');
const { assignSttIfPresent } = require('./reportCellFormat');
const { exportMultiSheetExcel } = require('./exportFile');
// Đọc số liệu, tính từng dòng siêu thị và dòng tổng đều ở lib/doanhThuTongHopHcrcRunner.js, KHÔNG chép lại ở đây.
const {
  vietnamTodayISO, daysInMonth, dayOfMonth, buildColumns, buildColumnGroups,
  loadStoreRowSources, buildStoreRows, ROMAN, groupRowsByChain, buildSubtotalRow, buildGroupTotal
} = require('./doanhThuTongHopHcrcRunner');

function pad2(n) { return String(n).padStart(2, '0'); }

// Nhãn NGẮN cho khối "Tổng hợp theo loại hình" cuối sheet (bản 11.0,
// theo yêu cầu người dùng — "làm phần tổng cộng theo hàng ngày mart, mini
// mart, kho, tổng là được", thêm vào CUỐI mỗi sheet đang có, KHÔNG tạo báo
// cáo riêng) — khác chữ "TỔNG MART"/"TỔNG MINIMART"/"TỔNG KHO" đã dùng cho
// dòng tổng NGAY SAU từng nhóm (để phân biệt 2 vị trí, dù CÙNG 1 số liệu).
const RECAP_LABELS = { MART: 'Mart', MINIMART: 'Mini Mart', KHO: 'Kho', __other: 'Khác', __closed: 'Cửa hàng đã đóng cửa' };
const RECAP_SECTION_COLOR = '5C5C5C';

function buildGroupedSheetRows(storeRows, elapsedDays, totalDaysInMonth) {
  const groups = groupRowsByChain(storeRows);
  const out = [];
  // recapRows — GIỮ LẠI đúng các dòng tổng đã tính cho từng nhóm (không
  // tính lại) để dựng khối tóm tắt cuối sheet bên dưới.
  const recapRows = [];
  groups.forEach((g, idx) => {
    out.push({ __isSectionHeader: true, __sectionLabel: `${ROMAN[idx] || String(idx + 1)}. ${g.label}`, __sectionColor: g.color });
    const subtotal = buildGroupTotal(g, elapsedDays, totalDaysInMonth);
    out.push(...g.rows, subtotal);
    recapRows.push({ ...subtotal, tenSieuThi: RECAP_LABELS[g.key] || g.key });
  });
  const hasClosed = storeRows.some(r => r.__dongCua);
  const grandTotal = buildSubtotalRow(storeRows, hasClosed ? 'TỔNG HCRC (gồm cửa hàng đã đóng)' : 'TỔNG HCRC', true, elapsedDays, totalDaysInMonth);
  out.push(grandTotal);

  // Khối "TỔNG HỢP THEO LOẠI HÌNH" — nhắc lại ĐÚNG các dòng tổng ở trên,
  // gộp liền nhau ở CUỐI sheet (sau toàn bộ danh sách từng siêu thị) để dễ
  // xem nhanh Mart/Mini Mart/Kho/Tổng cộng mà không phải cuộn tìm rải rác
  // theo từng nhóm — KHÔNG tính lại gì (tenSieuThi đổi nhãn, mọi số liệu
  // khác giữ NGUYÊN object đã tính ở trên, tránh lệch số giữa 2 chỗ).
  out.push({
    __isSectionHeader: true,
    __sectionLabel: 'TỔNG HỢP THEO LOẠI HÌNH',
    __sectionColor: RECAP_SECTION_COLOR
  });
  out.push(...recapRows);
  out.push({ ...grandTotal, tenSieuThi: hasClosed ? GRAND_TOTAL_WITH_CLOSED : 'Tổng cộng' });

  return out;
}

// anchorDate ('YYYY-MM-DD') — "ngày neo", xác định CẢ tháng xuất (tháng
// chứa anchorDate) LẪN số sheet (= dayOfMonth(anchorDate), xem ghi chú đầu
// file). storeScope — Set<MaDiem> hoặc null (= toàn bộ, admin/không giới
// hạn theo chi nhánh).
// targetDomain (bản 10.90, theo yêu cầu người dùng) — truyền
// 'sales-targets-ldtd' từ route export-month của báo cáo
// bc-doanh-thu-tong-hop-ldtd; không truyền thì mặc định HCRC.
// Bản 10.94 (SỬA bản 10.92, theo yêu cầu người dùng — xem chú thích đầy
// đủ ở doanhThuTongHopHcrcRunner.js) — BỎ domain Chỉ tiêu CẢ NĂM riêng,
// "KH doanh thu" (khối năm) giờ CỘNG DỒN Chỉ tiêu THÁNG đã có (đúng
// targetDomain) từ đầu năm tới ĐÚNG THÁNG của anchorDate (mọi sheet
// trong 1 lần xuất luôn CÙNG 1 tháng, nên chỉ cần tính 1 lần ở đây).
async function buildDoanhThuTongHopHcrcMonthlyWorkbook({ anchorDate, storeScope, targetDomain, titlePrefix, includeClosed }) {
  const reportTitle = (titlePrefix || 'BÁO CÁO TỔNG HỢP DOANH THU SIÊU THỊ HÀNG NGÀY').toUpperCase();
  const anchor = anchorDate || vietnamTodayISO();
  const month = anchor.slice(0, 7);
  const sources = await loadStoreRowSources(await getPool('DWH'), anchor, targetDomain);
  const storeFilter = { __storeScope: storeScope ? [...storeScope] : null, [INCLUDE_CLOSED_FIELD]: includeClosed };

  const sheets = [];
  for (let d = 1; d <= dayOfMonth(anchor); d++) {
    const dayDate = `${month}-${pad2(d)}`;
    // Tính lại theo từng ngày: cửa hàng đóng ngày 15 vẫn là cửa hàng đang mở ở sheet ngày 10.
    const stores = await loadRevenueStores(storeFilter, dayDate, { withKho: true });
    const storeRows = buildStoreRows(stores, sources, dayDate);
    const closedLabel = describeClosedStores(stores, `${dayDate.slice(0, 4)}-01-01`, { shown: storeRows.filter(r => r.__dongCua).length }).label;

    const labels = { day: dayDate, month: dayDate.slice(0, 7), year: dayDate.slice(0, 4) };
    const columns = describeColumns(buildColumns(labels));
    const groupedRows = buildGroupedSheetRows(storeRows, d, daysInMonth(dayDate));
    assignSttIfPresent(groupedRows, columns);

    const [y, m, dd] = dayDate.split('-');
    sheets.push({
      definition: {
        title: `${reportTitle} — ${dd}/${m}/${y}${closedLabel ? ` · ${closedLabel}` : ''}`,
        columns, columnGroups: buildColumnGroups(labels)
      },
      rows: groupedRows,
      sheetName: `${dd}.${m}`
    });
  }

  return exportMultiSheetExcel(sheets);
}

module.exports = { buildDoanhThuTongHopHcrcMonthlyWorkbook };
