// lib/pushSaleRunner.js — SourceType='pushSale' (bản 12.4, theo yêu cầu
// người dùng — "Báo cáo Push Sale", menu "Báo cáo Mua hàng") — 2 sheet chọn
// qua bộ lọc nội bộ `sheet`, mirror ĐÚNG cơ chế lib/brgWeeklyPostRunner.js.
// filterValues.campaignId (bắt buộc) + filterValues.eventDate (dateRange —
// khoảng ngày áp dụng "M", xem lib/pushSaleCore.js:computePeriods).
const { getPool } = require('../db');
const { loadPushSaleData, listCampaigns, divOrNull } = require('./pushSaleCore');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');

function requireCampaignAndRange(filterValues) {
  const campaignId = Number(filterValues && filterValues.campaignId);
  if (!campaignId) throw new Error('Thiếu "Chiến dịch Push Sale"');
  const eventDate = filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) throw new Error('Thiếu "Khoảng ngày áp dụng (M)"');
  return { campaignId, from: eventDate.from, to: eventDate.to };
}

function recapColumns() {
  return [
    { key: 'stt', label: 'STT' },
    { key: 'nganhHang', label: 'Ngành hàng' },
    { key: 'doanhSoDuKien', label: 'Doanh số dự kiến' },
    { key: 'loiNhuanDuKien', label: 'Lợi nhuận dự kiến' },
    { key: 'phanTramLoiNhuanDuKien', label: '% Lợi nhuận dự kiến', format: 'percent' },
    { key: 'tongDauTu', label: 'Tổng đầu tư' },
    { key: 'dauTuNcc', label: 'Đầu tư NCC' },
    { key: 'tyLeDauTuNcc', label: 'Tỷ lệ đầu tư NCC', format: 'percent' },
    { key: 'doanhSoM', label: 'Doanh số M' },
    { key: 'doanhSoM1', label: 'Doanh số M-1' },
    { key: 'doanhSoN1', label: 'Doanh số N-1' },
    { key: 'loiNhuanM', label: 'Lợi nhuận M' },
    { key: 'loiNhuanM1', label: 'Lợi nhuận M-1' },
    { key: 'loiNhuanN1', label: 'Lợi nhuận N-1' },
    { key: 'phanTramDoanhSoSoM1', label: '%Doanh số so M-1', format: 'percent' },
    { key: 'phanTramDoanhSoSoN1', label: '%Doanh số so N-1', format: 'percent' },
    { key: 'phanTramLoiNhuanSoM1', label: '%Lợi nhuận so M-1', format: 'percent' },
    { key: 'phanTramLoiNhuanSoN1', label: '%Lợi nhuận so N-1', format: 'percent' }
  ];
}

// runPushSaleRecap — gộp SKU theo Ngành hàng (tenNganhHang, tự suy ra ở
// loadPushSaleData() — KHÔNG nhập tay, xem lib/pushSaleCore.js).
async function runPushSaleRecap(definition, filterValues) {
  const columns = recapColumns();
  const { campaignId, from, to } = requireCampaignAndRange(filterValues);
  const { skuRows } = await loadPushSaleData(campaignId, from, to);

  const byDept = new Map();
  function getAcc(dept) {
    let acc = byDept.get(dept);
    if (!acc) {
      acc = {
        nganhHang: dept, doanhSoDuKien: 0, loiNhuanDuKien: 0, tongDauTu: 0, dauTuNcc: 0,
        doanhSoM: 0, doanhSoM1: 0, doanhSoN1: 0, loiNhuanM: 0, loiNhuanM1: 0, loiNhuanN1: 0
      };
      byDept.set(dept, acc);
    }
    return acc;
  }
  for (const sku of skuRows) {
    const acc = getAcc(sku.tenNganhHang);
    acc.doanhSoDuKien += sku.doanhThuKeHoach;
    acc.loiNhuanDuKien += sku.loiNhuanKeHoach;
    acc.tongDauTu += sku.tongDauTu;
    acc.dauTuNcc += sku.dauTuNcc;
    acc.doanhSoM += sku.doanhThuM; acc.doanhSoM1 += sku.doanhThuM1; acc.doanhSoN1 += sku.doanhThuN1;
    acc.loiNhuanM += sku.loiNhuanM; acc.loiNhuanM1 += sku.loiNhuanM1; acc.loiNhuanN1 += sku.loiNhuanN1;
  }

  const rows = [...byDept.values()]
    .sort((a, b) => a.nganhHang.localeCompare(b.nganhHang, 'vi'))
    .map(acc => ({
      ...acc,
      phanTramLoiNhuanDuKien: divOrNull(acc.loiNhuanDuKien, acc.doanhSoDuKien),
      tyLeDauTuNcc: divOrNull(acc.dauTuNcc, acc.tongDauTu),
      phanTramDoanhSoSoM1: divOrNull(acc.doanhSoM - acc.doanhSoM1, acc.doanhSoM1),
      phanTramDoanhSoSoN1: divOrNull(acc.doanhSoM - acc.doanhSoN1, acc.doanhSoN1),
      phanTramLoiNhuanSoM1: divOrNull(acc.loiNhuanM - acc.loiNhuanM1, acc.loiNhuanM1),
      phanTramLoiNhuanSoN1: divOrNull(acc.loiNhuanM - acc.loiNhuanN1, acc.loiNhuanN1)
    }));

  // Dòng "Tổng" — cộng dồn mọi ngành hàng (__isSubtotal/__isGrandTotal mirror
  // quy ước chung đã dùng ở lib/compositeReportRunner.js/lib/reportRunner.js:
  // buildGrandTotalRow — DataTable.jsx/exportExcel.js/exportPdf.js tự nhận
  // diện 2 cờ này để tô đậm, không cần đổi gì thêm ở tầng hiển thị).
  if (rows.length) {
    const total = rows.reduce((t, r) => {
      for (const k of ['doanhSoDuKien', 'loiNhuanDuKien', 'tongDauTu', 'dauTuNcc', 'doanhSoM', 'doanhSoM1', 'doanhSoN1', 'loiNhuanM', 'loiNhuanM1', 'loiNhuanN1']) {
        t[k] = (t[k] || 0) + r[k];
      }
      return t;
    }, {});
    rows.push({
      nganhHang: 'Tổng', ...total,
      phanTramLoiNhuanDuKien: divOrNull(total.loiNhuanDuKien, total.doanhSoDuKien),
      tyLeDauTuNcc: divOrNull(total.dauTuNcc, total.tongDauTu),
      phanTramDoanhSoSoM1: divOrNull(total.doanhSoM - total.doanhSoM1, total.doanhSoM1),
      phanTramDoanhSoSoN1: divOrNull(total.doanhSoM - total.doanhSoN1, total.doanhSoN1),
      phanTramLoiNhuanSoM1: divOrNull(total.loiNhuanM - total.loiNhuanM1, total.loiNhuanM1),
      phanTramLoiNhuanSoN1: divOrNull(total.loiNhuanM - total.loiNhuanN1, total.loiNhuanN1),
      __isSubtotal: true, __isGrandTotal: true
    });
  }

  assignSttIfPresent(rows, columns);
  return { columns, rows };
}

function byItemColumns() {
  return [
    { key: 'maHang', label: 'Mã hàng' },
    { key: 'tenHang', label: 'Tên hàng' },
    { key: 'tenNganhHang', label: 'Ngành hàng' },
    { key: 'soLuongKeHoach', label: 'SL dự kiến bán' },
    { key: 'doanhThuKeHoach', label: 'Doanh số dự kiến' },
    { key: 'loiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
    { key: 'tongDauTu', label: 'Tổng đầu tư' },
    { key: 'dauTuNcc', label: 'Đầu tư NCC' },
    { key: 'soLuongM', label: 'Số lượng M' },
    { key: 'doanhThuM', label: 'Doanh số M' },
    { key: 'loiNhuanM', label: 'Lợi nhuận M' },
    { key: 'soLuongM1', label: 'Số lượng M-1' },
    { key: 'doanhThuM1', label: 'Doanh số M-1' },
    { key: 'loiNhuanM1', label: 'Lợi nhuận M-1' },
    { key: 'soLuongN1', label: 'Số lượng N-1' },
    { key: 'doanhThuN1', label: 'Doanh số N-1' },
    { key: 'loiNhuanN1', label: 'Lợi nhuận N-1' },
    { key: 'phanTramSlThucHien', label: '%SL Thực hiện/KH', format: 'percent' },
    { key: 'chenhLechDoanhSoM1', label: 'Chênh lệch Doanh số (so M-1)' },
    { key: 'chenhLechLoiNhuanM1', label: 'Chênh lệch Lợi nhuận (so M-1)' },
    { key: 'chenhLechDoanhSoN1', label: 'Chênh lệch Doanh số (so N-1)' },
    { key: 'chenhLechLoiNhuanN1', label: 'Chênh lệch Lợi nhuận (so N-1)' }
  ];
}

// applyDisplayCap (bản 12.7, theo yêu cầu người dùng — mọi báo cáo PHẲNG
// nhiều dòng phải giới hạn hiển thị web (mặc định ~200 dòng), Excel xuất
// ĐỦ — xem lib/reportCellFormat.js:applyDisplayCap(), mirror ĐÚNG mẫu
// lib/dioNganhHangRunner.js). Sheet "Theo mã hàng" PHẲNG (1 dòng/SKU,
// KHÔNG nhóm/subtotal — an toàn để cắt đơn giản), KHÁC sheet "Recap"
// (CÓ dòng __isSubtotal/__isGrandTotal — KHÔNG được applyDisplayCap, xem
// chú thích đầy đủ ở applyDisplayCap()).
async function runPushSaleByItem(definition, filterValues, pagination) {
  const columns = byItemColumns();
  const { campaignId, from, to } = requireCampaignAndRange(filterValues);
  const { skuRows } = await loadPushSaleData(campaignId, from, to);

  const rows = skuRows.map(sku => ({
    maHang: sku.maHang, tenHang: sku.tenHang, tenNganhHang: sku.tenNganhHang,
    soLuongKeHoach: sku.soLuongKeHoach, doanhThuKeHoach: sku.doanhThuKeHoach, loiNhuanKeHoach: sku.loiNhuanKeHoach,
    tongDauTu: sku.tongDauTu, dauTuNcc: sku.dauTuNcc,
    soLuongM: sku.soLuongM, doanhThuM: sku.doanhThuM, loiNhuanM: sku.loiNhuanM,
    soLuongM1: sku.soLuongM1, doanhThuM1: sku.doanhThuM1, loiNhuanM1: sku.loiNhuanM1,
    soLuongN1: sku.soLuongN1, doanhThuN1: sku.doanhThuN1, loiNhuanN1: sku.loiNhuanN1,
    phanTramSlThucHien: divOrNull(sku.soLuongM, sku.soLuongKeHoach),
    chenhLechDoanhSoM1: sku.doanhThuM - sku.doanhThuM1,
    chenhLechLoiNhuanM1: sku.loiNhuanM - sku.loiNhuanM1,
    chenhLechDoanhSoN1: sku.doanhThuM - sku.doanhThuN1,
    chenhLechLoiNhuanN1: sku.loiNhuanM - sku.loiNhuanN1
  })).sort((a, b) => a.maHang.localeCompare(b.maHang, 'vi'));

  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'mã hàng' });
  return { columns, rows: cappedRows, warnings };
}

const PUSH_SALE_SHEET_OPTIONS = [
  { value: 'recap', label: 'Recap (theo Ngành hàng)', runFn: runPushSaleRecap },
  { value: 'byItem', label: 'Theo mã hàng', runFn: runPushSaleByItem }
];
const PUSH_SALE_SHEET_RUNNERS = Object.fromEntries(PUSH_SALE_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const PUSH_SALE_DEFAULT_SHEET = PUSH_SALE_SHEET_OPTIONS[0].value;

// pagination truyền NGUYÊN VẸN xuống sheet đang chọn — CHỈ sheet "byItem"
// (runPushSaleByItem, PHẲNG) thực sự đọc tham số này; sheet "recap" (CÓ
// nhóm/dòng Tổng) nhận thêm tham số thứ 3 nhưng bỏ qua, mirror ĐÚNG mẫu
// lib/brgWeeklyPostRunner.js.
async function runPushSaleReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || PUSH_SALE_DEFAULT_SHEET;
  const runFn = PUSH_SALE_SHEET_RUNNERS[sheet] || PUSH_SALE_SHEET_RUNNERS[PUSH_SALE_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

// listPushSaleCampaigns — dùng cho optionsSource.pushSaleCampaigns (xem
// routes/reports.js) — mirror brgWeeklyPostCore.js's listCampaigns nhưng
// tách riêng ở đây để routes/reports.js không cần import thêm
// lib/pushSaleCore.js chỉ để gọi 1 hàm (đã có sẵn require('./pushSaleCore')
// trong file này).
async function listPushSaleCampaignsForFilter() {
  const dwhPool = await getPool('DWH');
  const list = await listCampaigns(dwhPool);
  return list.map(c => ({ value: String(c.id), label: `${c.name}${c.isActive ? '' : ' — Đã đóng'}` }));
}

module.exports = {
  runPushSaleReport, PUSH_SALE_SHEET_RUNNERS, PUSH_SALE_SHEET_OPTIONS, PUSH_SALE_DEFAULT_SHEET,
  runPushSaleRecap, runPushSaleByItem, listPushSaleCampaignsForFilter
};
