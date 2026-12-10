// lib/customComparisonHelper.js — Hạ tầng DÙNG CHUNG cho tính năng "So
// sánh tuỳ chỉnh" (theo yêu cầu người dùng, bản 12.46) — áp dụng cho MỌI
// báo cáo đang có cột so sánh kỳ CỐ ĐỊNH (W-1/M-1/Y-1/LFL...): thêm 1 bộ
// lọc `dateRange` TUỲ CHỌN "So sánh tuỳ chỉnh" — KHÔNG chọn thì báo cáo
// chạy ĐÚNG như trước (không đổi cột/số nào); CÓ chọn thì tự thêm 2 cột
// so sánh MỚI (Thực đạt kỳ so sánh/% so kỳ so sánh) ĐẶT CẠNH nhóm cột so
// sánh cố định đã có, tô màu ĐẬM HƠN 1 chút so với màu nhóm liền kề, và
// thêm 1 dòng giải thích vào tiêu đề/periodLabel.
//
// Độ dài kỳ so sánh KHÔNG bắt buộc bằng độ dài kỳ đang xem (đã chốt với
// người dùng) — % chênh lệch vẫn tính bình thường (Thực đạt kỳ hiện tại
// so Thực đạt kỳ đã chọn), người xem tự hiểu đây là so 2 TỔNG, không phải
// so theo đúng từng ngày tương ứng.
//
// MỖI runner áp dụng tính năng này (nganhHangBrgRunner.js,
// doanhThuMtdKeHoachRunner.js, doanhThuNganhHangMtdKeHoachRunner.js,
// kinhDoanhTuanRunner.js, pushSaleRunner.js, customerProfileRunner.js,
// phuHangCoreRunner.js) tự quyết định CÁCH TÍNH 2 cột mới (tái dùng đúng
// hàm tổng hợp đã có sẵn của domain đó, chỉ đổi khoảng ngày truyền vào) —
// file này CHỈ cung cấp phần DÙNG CHUNG: đọc bộ lọc, tính màu, ghép cột,
// ghép tiêu đề. KHÔNG tự động hoá việc TRUY VẤN (mỗi domain/runner có
// cách tổng hợp khác nhau, không gộp được về 1 hàm chung).
//
// CHƯA áp dụng cho 4 báo cáo "Doanh thu cuối ngày" (domain
// doanhthu_chinhanh/giaodich_chinhanh(_thanhvien) — dữ liệu NHẠY CẢM theo
// CLAUDE.md) — người dùng yêu cầu làm riêng đợt sau, cần kiểm tra kỹ dữ
// liệu lịch sử trước.
const { resolveGroupColor, GROUP_COLORS_CORPORATE } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');

// Field CHUNG cho MỌI báo cáo áp dụng tính năng này — seed script khai
// definition.filters thêm đúng field này (type: 'dateRange'), filterValues
// client gửi lên sẽ có khoá này (hoặc rỗng nếu người dùng không chọn).
const CUSTOM_COMPARISON_FIELD = 'soSanhTuyChinh';

const CUSTOM_COMPARISON_FILTER_DEF = {
  field: CUSTOM_COMPARISON_FIELD,
  type: 'dateRange',
  label: 'So sánh tuỳ chỉnh (tuỳ chọn — để trống dùng mặc định)',
  quickPresets: false,
};

// getCustomComparisonRange — đọc {from,to} từ filterValues, trả về null
// nếu người dùng KHÔNG chọn (thiếu 1 trong 2 ngày coi như chưa chọn, an
// toàn hơn là chạy so sánh nửa vời với 1 đầu trống).
function getCustomComparisonRange(filterValues) {
  const value = (filterValues || {})[CUSTOM_COMPARISON_FIELD];
  if (!value || !value.from || !value.to) return null;
  return { from: value.from, to: value.to };
}

// darkenGroupColor — resolve tên màu có sẵn ("blue"/"green"...) hoặc mã
// hex 6 ký tự sang ĐÚNG mã màu CORPORATE (bảng web/Excel đang dùng), rồi
// giảm mỗi kênh RGB theo `amount` (mặc định 15%) để ra màu ĐẬM HƠN 1 CHÚT
// cùng tông — trả về hex 6 ký tự KHÔNG dấu "#" (đúng định dạng
// columnGroups[].color mà DataTable.jsx/exportExcel.js/exportPdf.js đang
// đọc qua resolveGroupColor()).
function darkenGroupColor(nameOrHex, amount = 0.15) {
  const base = resolveGroupColor(nameOrHex, GROUP_COLORS_CORPORATE);
  const r = parseInt(base.slice(0, 2), 16);
  const g = parseInt(base.slice(2, 4), 16);
  const b = parseInt(base.slice(4, 6), 16);
  const toHex = (c) => Math.max(0, Math.min(255, Math.round(c * (1 - amount))))
    .toString(16).padStart(2, '0').toUpperCase();
  return `${toHex(r)}${toHex(g)}${toHex(b)}`;
}

// buildCustomComparisonColumns — 2 cột chuẩn dùng ở MỌI báo cáo áp dụng
// tính năng này — `valueLabel` mô tả đúng đại lượng của báo cáo đó (vd
// "Doanh thu"/"Thực đạt"/"SL bán") để người xem hiểu rõ đang so cái gì,
// KHÔNG dùng nhãn chung chung "Giá trị".
function buildCustomComparisonColumns({ valueKey, percentKey, valueLabel, width = 1.1 }) {
  return [
    { key: valueKey, label: `${valueLabel} kỳ so sánh`, width },
    { key: percentKey, label: '% so kỳ so sánh', width: 1, format: 'percent' },
  ];
}

// buildCustomComparisonGroup — columnGroups entry cho 2 cột trên, màu
// ĐẬM HƠN màu nhóm cột liền kề (`baseColor` — truyền tên/hex của nhóm
// "gần nhất về nghĩa" trong báo cáo đó, vd nhóm "Doanh thu"/"Thực đạt").
function buildCustomComparisonGroup({ keys, baseColor, label = 'So sánh tuỳ chỉnh' }) {
  return { label, color: darkenGroupColor(baseColor), keys };
}

// appendCustomComparisonNote — nối thêm dòng giải thích vào periodLabel
// (tự động hiện trên tiêu đề web/Excel/PDF — xem routes/reports.js) khi
// có chọn so sánh tuỳ chỉnh; giữ nguyên periodLabel gốc nếu KHÔNG chọn.
function appendCustomComparisonNote(periodLabel, range) {
  if (!range) return periodLabel;
  const note = `Đã thêm cột so sánh theo yêu cầu: ${formatDateVN(range.from, '/')} – ${formatDateVN(range.to, '/')}`;
  return periodLabel ? `${periodLabel} · ${note}` : note;
}

module.exports = {
  CUSTOM_COMPARISON_FIELD,
  CUSTOM_COMPARISON_FILTER_DEF,
  getCustomComparisonRange,
  darkenGroupColor,
  buildCustomComparisonColumns,
  buildCustomComparisonGroup,
  appendCustomComparisonNote,
};
