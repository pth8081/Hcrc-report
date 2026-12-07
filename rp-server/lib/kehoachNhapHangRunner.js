// lib/kehoachNhapHangRunner.js — SourceType='kehoachNhapHang': báo cáo "Kế
// hoạch nhập hàng" (bản 12.28, theo yêu cầu người dùng — xem
// "bc-ke-hoach-nhap-hang.md"). Ghép dữ liệu qua lib/kehoachNhapHangCore.js,
// tầng NÀY chỉ lo hình thức hiển thị (cột/dòng Tổng/STT/periodLabel) —
// mirror cấu trúc lib/voucherThuHoiRunner.js (báo cáo PHẲNG tương tự quy
// mô, 1 dòng/siêu thị).
//
// KHÔNG dùng SourceType='directDb' — vì dữ liệu phải GHÉP TỪ 3 NGUỒN khác
// nhau (dwh.SalesTargets + 2 domain dwh.ReportFacts khác domain báo cáo),
// hệ thống cột/công thức chung của 'directDb' chỉ đọc ĐÚNG 1 domain.
const { applyDisplayCap, sumNumericField, assignSttIfPresent } = require('./reportCellFormat');
const { buildDateRangeFilterPeriodLabel } = require('./reportTitleDate');
const { loadKeHoachNhapHangData } = require('./kehoachNhapHangCore');

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maDiem', label: 'Mã điểm', width: 0.8 },
    { key: 'tenSieuThi', label: 'Tên siêu thị', width: 1.8 },
    { key: 'laKhoHub', label: 'Là kho HUB', width: 0.8 },
    { key: 'keHoach', label: 'Kế hoạch', width: 1.2 },
    { key: 'daNhapNcc', label: 'Đã nhập NCC', width: 1.2 },
    { key: 'nhanTuHub', label: 'Nhận từ HUB', width: 1.2 },
    { key: 'choGiao', label: 'GT chờ giao (7 ngày qua)', width: 1.4 }
  ];
}

// filterValues.eventDate = {from,to} (dateRange, BẮT BUỘC — khác
// 'directDb'/voucherThuHoi — "Kế hoạch" và "Đã nhập NCC"/"Nhận từ HUB"
// CỘNG DỒN đúng khoảng ngày này, "Chờ giao" lấy "đến ngày" làm mốc trừ 7
// ngày — xem lib/kehoachNhapHangCore.js:loadKeHoachNhapHangData()).
async function runKeHoachNhapHangReport(definition, filterValues = {}, pagination) {
  const columns = describeColumns();
  const eventDate = filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) {
    return { columns, rows: [], periodLabel: buildDateRangeFilterPeriodLabel(definition, filterValues), warnings: ['Chọn đủ "Khoảng ngày báo cáo" (từ ngày - đến ngày) trước khi xem báo cáo này.'] };
  }

  const { getPool } = require('../db');
  const dwhPool = await getPool('DWH');
  const rawRows = await loadKeHoachNhapHangData(dwhPool, filterValues);

  const rows = rawRows.map(r => ({
    maDiem: r.maDiem,
    tenSieuThi: r.tenSieuThi,
    laKhoHub: r.laKhoHub ? 'Có' : 'Không',
    keHoach: r.keHoach,
    daNhapNcc: r.daNhapNcc,
    nhanTuHub: r.nhanTuHub,
    choGiao: r.choGiao,
    // __loaiChuoi/__isNso — CHỈ để gộp nhóm/tính "Tổng LFL" bên dưới,
    // XOÁ khỏi row trước khi trả về (KHÔNG khai trong describeColumns()).
    __loaiChuoi: r.loaiChuoi,
    __isNso: r.isNso
  }));
  // Chỉ hiện siêu thị CÓ ít nhất 1 trong 4 cột có số liệu — tránh bảng dài
  // dằng dặc toàn dòng trống cho mã Điểm đã đóng cửa/chưa từng phát sinh gì
  // trong khoảng ngày đang xem (mirror tinh thần "không có dữ liệu" của
  // các báo cáo khác, KHÁC "có dữ liệu nhưng = 0" — ở đây 0/null thật ở cả
  // 4 cột nghĩa là siêu thị đó không có gì để báo cáo trong kỳ này).
  const visibleRows = rows.filter(r => (
    (typeof r.keHoach === 'number' && r.keHoach !== 0) ||
    r.daNhapNcc || r.nhanTuHub || r.choGiao
  ));

  const finalRows = buildGroupedAndSummaryRows(visibleRows, pagination);
  const { rows: cappedRows, warnings } = finalRows;
  assignSttIfPresent(cappedRows, columns);
  return { columns, rows: cappedRows, warnings, periodLabel: buildDateRangeFilterPeriodLabel(definition, filterValues) };
}

// buildGroupedAndSummaryRows — nhóm chi tiết theo "Mart"/"Minimart"
// (`loaiChuoi`, admin tự khai ở "Ánh xạ Điểm - STK_ID" — mirror ĐÚNG cách
// gộp nhóm của lib/kinhDoanhTuanRunner.js:groupRowsByChain(), KHÔNG dùng
// lại thẳng hàm đó vì công thức subtotal ở đó gắn CỨNG với bộ chỉ số
// doanh thu/bill/AOV của báo cáo kia, không hợp hình dạng 4 cột ở đây) +
// 2 dòng tổng hợp CUỐI BẢNG "TỔNG LFL"/"Tổng chuỗi" (bản 12.32, theo yêu
// cầu người dùng — gửi kèm file mẫu "Báo cáo nhập hàng" có cấu trúc Vùng
// QL > Mart/Minimart > siêu thị; NGƯỜI DÙNG XÁC NHẬN qua AskUserQuestion:
// CHỈ cần 2 cấp Mart/Minimart, BỎ cấp Vùng QL). "Tổng LFL" dùng ĐÚNG quy
// ước "LFL" đã có sẵn trong hệ thống (Tổng chuỗi TRỪ siêu thị nằm trong
// "Siêu thị NSO", `isNso` — xem lib/nsoStores.js, mirror
// lib/doanhThuMtdKeHoachRunner.js/lib/nganhHangBrgRunner.js). 2 dòng tổng
// hợp đặt Ở CUỐI (không phải đầu như file mẫu gốc) — theo ĐÚNG quyết định
// đã chốt trước đó cho báo cáo khác (lib/doanhThuMtdKeHoachRunner.js bản
// 12.16: "người dùng xem trên web dễ tưởng... nên cho xuống cuối chứ").
const LOAI_CHUOI_GROUP_ORDER = ['MART', 'MINIMART'];
const LOAI_CHUOI_LABEL = { MART: 'MART', MINIMART: 'MINIMART' };

function groupRowsByLoaiChuoi(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.__loaiChuoi && LOAI_CHUOI_GROUP_ORDER.includes(row.__loaiChuoi) ? row.__loaiChuoi : '__other';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const orderedKeys = [...LOAI_CHUOI_GROUP_ORDER.filter(k => groups.has(k)), ...(groups.has('__other') ? ['__other'] : [])];
  return orderedKeys.map(key => ({ key, rows: groups.get(key) }));
}

function buildSummaryRow(groupRows, label, extra = {}) {
  return {
    tenSieuThi: label,
    keHoach: sumNumericField(groupRows, 'keHoach'),
    daNhapNcc: sumNumericField(groupRows, 'daNhapNcc'),
    nhanTuHub: sumNumericField(groupRows, 'nhanTuHub'),
    choGiao: sumNumericField(groupRows, 'choGiao'),
    __isSubtotal: true,
    ...extra
  };
}

function stripInternalFields(rows) {
  for (const r of rows) { delete r.__loaiChuoi; delete r.__isNso; }
  return rows;
}

function buildGroupedAndSummaryRows(visibleRows, pagination) {
  if (!visibleRows.length) return { rows: [], warnings: [] };

  // applyDisplayCap() giới hạn SỐ SIÊU THỊ hiện trên web (như bản cũ) —
  // nhóm/thêm dòng tiêu đề+tổng nhóm SAU KHI cắt, 2 dòng tổng hợp cuối
  // bảng ("TỔNG LFL"/"Tổng chuỗi") LUÔN tính từ `visibleRows` ĐẦY ĐỦ
  // (không bị cắt) — mirror đúng cách dòng "Tổng" cũ đã làm trước bản này
  // (sum từ visibleRows, không phải cappedRows).
  const { rows: cappedStoreRows, warnings } = applyDisplayCap(visibleRows, pagination);

  const detailRows = [];
  for (const g of groupRowsByLoaiChuoi(cappedStoreRows)) {
    const isOther = g.key === '__other';
    const label = isOther ? 'CHƯA PHÂN LOẠI MART/MINIMART' : LOAI_CHUOI_LABEL[g.key];
    detailRows.push({ __isSectionHeader: true, __sectionLabel: label });
    detailRows.push(...g.rows);
    detailRows.push(buildSummaryRow(g.rows, `TỔNG ${label}`));
  }

  const lflRows = visibleRows.filter(r => !r.__isNso);
  detailRows.push(buildSummaryRow(lflRows, 'TỔNG LFL'));
  detailRows.push(buildSummaryRow(visibleRows, `Tổng chuỗi (${visibleRows.length.toLocaleString('en-US')} siêu thị)`, { __isGrandTotal: true }));

  return { rows: stripInternalFields(detailRows), warnings };
}

module.exports = { runKeHoachNhapHangReport };
