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
    choGiao: r.choGiao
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

  const { rows: cappedRows, warnings } = applyDisplayCap(visibleRows, pagination);
  if (visibleRows.length) {
    cappedRows.push({
      tenSieuThi: `Tổng (${visibleRows.length.toLocaleString('en-US')} siêu thị)`,
      keHoach: sumNumericField(visibleRows, 'keHoach'),
      daNhapNcc: sumNumericField(visibleRows, 'daNhapNcc'),
      nhanTuHub: sumNumericField(visibleRows, 'nhanTuHub'),
      choGiao: sumNumericField(visibleRows, 'choGiao'),
      __isSubtotal: true,
      __isGrandTotal: true
    });
  }
  assignSttIfPresent(cappedRows, columns);
  return { columns, rows: cappedRows, warnings, periodLabel: buildDateRangeFilterPeriodLabel(definition, filterValues) };
}

module.exports = { runKeHoachNhapHangReport };
