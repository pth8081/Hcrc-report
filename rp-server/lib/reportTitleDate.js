// lib/reportTitleDate.js — definition.title CÓ THỂ chứa token "{ngayBaoCao}"
// (vd "Hệ thống siêu thị BRGMART - Báo cáo nhanh doanh thu ngày {ngayBaoCao}",
// xem scripts/seedLdtdHcrcReports.js) — thay bằng ngày báo cáo THẬT (lấy từ
// filterValues.eventDate người dùng đã chọn/lịch đã cấu hình), dùng CHUNG 1
// hàm chuẩn hoá resolveRequestedRange() với lib/compositeReportRunner.js để
// khớp đúng mặc định "ngày hiện tại của máy chủ" khi không chọn gì. Dùng
// chung cho cả lúc bấm "Xuất" (routes/reports.js) lẫn lịch gửi email tự động
// (jobs/reportEmailScheduler.js) — KHÁC token "{ngay}" đã có sẵn ở subject
// email (dùng NGÀY GỬI thật, không phải ngày dữ liệu báo cáo).
//
// Báo cáo KHÔNG khai token này (đa số báo cáo khác) thì trả nguyên title,
// không đổi hành vi cũ.
const { resolveRequestedRange } = require('./compositeReportRunner');

const TITLE_DATE_TOKEN = '{ngayBaoCao}';

// separator="/" dùng để HIỆN trong file (dd/mm/yyyy); separator="-" dùng để
// ghép vào TÊN FILE tải xuống ("/" không hợp lệ trong tên file).
function formatDateVN(isoDate, separator) {
  const [y, m, d] = String(isoDate).split('-');
  return [d, m, y].join(separator);
}

function resolveTitleWithDate(title, filterValues, separator) {
  if (!title.includes(TITLE_DATE_TOKEN)) return title;
  const { from, to } = resolveRequestedRange(filterValues || {});
  const display = from === to
    ? formatDateVN(from, separator)
    : `${formatDateVN(from, separator)} - ${formatDateVN(to, separator)}`;
  return title.split(TITLE_DATE_TOKEN).join(display);
}

// Ngày trong TÊN FILE luôn là dd.mm.yyyy (quy tắc người dùng 22/12/2026), khác
// dd/mm/yyyy hiện trong tài liệu ("/" không hợp lệ trong tên file).
function fileDateLabel(from, to) {
  return from === to ? formatDateVN(from, '.') : `${formatDateVN(from, '.')} - ${formatDateVN(to, '.')}`;
}

// Ngày trong tên file: dataRange runner trả (khoảng ngày THẬT đã dùng, vd ngày
// chiến dịch, tuần, MTD) > bộ lọc ngày đang chọn > ngày xuất file.
function resolveFileDate(definition, filterValues, dataRange) {
  if (dataRange) return fileDateLabel(dataRange.from, dataRange.to);
  const value = (definition.filters || [])
    .filter(f => (f.type === 'dateRange' || f.type === 'date') && !COMPARISON_DATE_FIELDS.has(f.field))
    .map(f => (filterValues || {})[f.field])
    .find(v => v && (typeof v !== 'object' || v.from || v.to));
  if (!value) return nowLabelVN().slice(6).replace(/\//g, '.');
  if (typeof value !== 'object') return formatDateVN(value, '.');
  if (BLANK_DATE_MEANS_ALL.has(definition.sourceType || 'directDb')) {
    if (!value.to) return `từ ${formatDateVN(value.from, '.')}`;
    if (!value.from) return `đến ${formatDateVN(value.to, '.')}`;
    return fileDateLabel(value.from, value.to);
  }
  const { from, to } = resolveRequestedRange({ eventDate: value });
  return fileDateLabel(from, to);
}

function toFileName(text) {
  return text.replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/[/\\]/g, '-').replace(/[:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
}

// buildDateRangeFilterPeriodLabel (bản 12.22, theo yêu cầu người dùng —
// "tiêu đề các báo cáo đều phải thể hiện khoảng thời gian") — DÙNG CHUNG
// cho BẤT KỲ runner nào lọc theo 1 field kiểu "dateRange" khai trong
// `definition.filters` và coi "bỏ trống bộ lọc" = "không lọc theo ngày,
// hiện mọi dữ liệu" (KHÁC resolveRequestedRange() ở trên, dùng cho token
// "{ngayBaoCao}", LUÔN mặc định "hôm nay" khi bỏ trống — 2 Ý NGHĨA KHÁC
// HẲN NHAU, không dùng lẫn). Tách ra từ lib/reportRunner.js (bản 12.19,
// nhánh 'directDb') sau khi review độc lập bản 12.21 phát hiện
// lib/purchaseOrderRunner.js chép lại NGUYÊN VĂN đúng hàm này — gộp về 1
// nơi DUY NHẤT, dùng chung cho CẢ 2 (và bất kỳ runner tương tự nào sau
// này), tránh sửa 1 nơi quên sửa nơi kia.
//
// BỎ QUA nếu `exportTitle` (hoặc `title` nếu không có exportTitle) đã dùng
// token "{ngayBaoCao}" — tiêu đề xuất Excel/PDF của báo cáo đó đã tự hiện
// đúng ngày qua token rồi, thêm periodLabel sẽ LẶP LẠI ngày 2 LẦN, 2 ĐỊNH
// DẠNG khác nhau.
function buildDateRangeFilterPeriodLabel(definition, filterValues) {
  const titleWithToken = definition.exportTitle || definition.title;
  if (titleWithToken?.includes(TITLE_DATE_TOKEN)) return null;
  const dateRangeFilter = (definition.filters || []).find(f => f.type === 'dateRange');
  if (!dateRangeFilter) return null;
  const value = filterValues[dateRangeFilter.field];
  if (!value || typeof value !== 'object' || (!value.from && !value.to)) return null;
  if (value.from && value.to) {
    return value.from === value.to ? `Dữ liệu ngày ${formatDateVN(value.from, '/')}` : `Dữ liệu từ ${formatDateVN(value.from, '/')} đến ${formatDateVN(value.to, '/')}`;
  }
  return value.from ? `Dữ liệu từ ${formatDateVN(value.from, '/')}` : `Dữ liệu đến ${formatDateVN(value.to, '/')}`;
}

// Bộ lọc ngày bỏ trống mang nghĩa KHÁC NHAU theo loại báo cáo: "hôm nay"
// (resolveRequestedRange()) hoặc KHÔNG lọc ngày, lấy toàn bộ dữ liệu. Loại
// không nằm trong 2 danh sách tự trả periodLabel riêng.
const BLANK_DATE_MEANS_ALL = new Set(['directDb', 'purchaseOrder', 'voucherThuHoi', 'theKhachHang']);
const BLANK_DATE_MEANS_TODAY = new Set(['composite', 'nganhHangBrg', 'doanhThuTongHopHcrc']);

// Khoảng so sánh / khoảng tuỳ chỉnh do runner tự diễn giải trong periodLabel.
const COMPARISON_DATE_FIELDS = new Set(['soSanhTuyChinh', 'customRange']);

function dateTimeLabelVN(date) {
  const iso = new Date(date.getTime() + 7 * 3600 * 1000).toISOString();
  return `${iso.slice(11, 16)} ${formatDateVN(iso.slice(0, 10), '/')}`;
}
const nowLabelVN = () => dateTimeLabelVN(new Date());

// Báo cáo directDb đọc số hiện tại (tồn kho, danh mục): runner trả giờ đồng bộ trong periodLabel (lib/dataFreshness.js), tiêu đề không ghi
// thêm giờ mở báo cáo.
const SNAPSHOT_DIRECT_DOMAINS = new Set(['tonkho_chitiet_sku', 'pmh_full_barcode', 'pmh_trangthai_makho']);

// Đầu câu giờ cập nhật của báo cáo có số bán trong ngày, xem lib/dataFreshness.js:describeReadTime() (bản 16.6).
const READ_TIME_PREFIX = 'Số liệu cập nhật lúc';

function snapshotPeriodLabel() {
  return `Số liệu mới nhất lấy lúc ${nowLabelVN()}`;
}

function describeRangeValue(value) {
  if (!value) return null;
  if (typeof value !== 'object') return `ngày ${formatDateVN(value, '/')}`;
  const { from, to } = value;
  if (from && to) return from === to ? `ngày ${formatDateVN(from, '/')}` : `từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`;
  if (from) return `từ ${formatDateVN(from, '/')}`;
  return to ? `đến ${formatDateVN(to, '/')}` : null;
}

// Mô tả mọi bộ lọc ngày ĐANG CÓ giá trị, vd ["Dữ liệu từ ... đến ...",
// "Ngày kết thúc: từ ..."]. Rỗng = không bộ lọc ngày nào được chọn.
function describeDateFilters(definition, filterValues) {
  return (definition.filters || [])
    .filter(f => ['dateRange', 'date', 'onlyFutureDate'].includes(f.type) && !COMPARISON_DATE_FIELDS.has(f.field))
    .map(f => {
      const value = (filterValues || {})[f.field];
      if (f.type === 'onlyFutureDate') {
        return value === true || value === 'true' ? `${f.label || f.field} (từ ${nowLabelVN().slice(6)})` : null;
      }
      const text = describeRangeValue(value);
      if (!text) return null;
      return f.field === 'eventDate' ? `Dữ liệu ${text}` : `${f.label || f.field}: ${text}`;
    })
    .filter(Boolean);
}

function describePeriod(definition, filterValues, hasSyncLabel) {
  if (BLANK_DATE_MEANS_TODAY.has(definition.sourceType)) {
    return [`Dữ liệu ${describeRangeValue(resolveRequestedRange(filterValues || {}))}`];
  }
  const selected = describeDateFilters(definition, filterValues);
  if (selected.length) return selected;
  const hasDateFilter = (definition.filters || []).some(f => (f.type === 'dateRange' || f.type === 'date') && !COMPARISON_DATE_FIELDS.has(f.field));
  if (hasSyncLabel) return hasDateFilter ? ['Không giới hạn ngày'] : [];
  if (!hasDateFilter) return [snapshotPeriodLabel()];
  if (definition.sourceType === 'kehoachNhapHang') return ['Chưa chọn khoảng ngày'];
  return [BLANK_DATE_MEANS_ALL.has(definition.sourceType || 'directDb')
    ? `Không giới hạn ngày, lấy lúc ${nowLabelVN()}`
    : `Thời điểm lấy báo cáo: ${nowLabelVN()}`];
}

function rowLimitLabel(rowLimit) {
  return rowLimit ? `CHỈ LẤY ${rowLimit.toLocaleString('vi-VN')} dòng dữ liệu đầu tiên` : null;
}

// resolveReportHeading() — NƠI DUY NHẤT quyết định tiêu đề + thời gian số
// liệu của 1 báo cáo, dùng chung cho web, Excel/PDF, xuất gộp, email và
// dashboard. LUÔN có thời gian, kể cả khi runner không trả periodLabel.
//   title        — tiêu đề (đã thay token "{ngayBaoCao}" nếu có)
//   titleSuffix  — phần thời gian CHƯA nằm trong title ('' nếu title đã đủ)
//   documentTitle — title + titleSuffix, dùng cho file 1 sheet/email
//   periodLabel  — thời gian đầy đủ, dùng hiện dưới tiêu đề trên web
//   fileTitle    — tên file (chưa có đuôi), LUÔN kèm ngày dd.mm.yyyy
// result.rowLimit — có giá trị KHI dữ liệu chạm trần an toàn và bị cắt (xem
// runDefinitionForExport()), để tiêu đề không ngầm hứa là đủ dữ liệu.
function resolveReportHeading(definition, filterValues, result = {}) {
  const source = result.displayTitle || definition.exportTitle || definition.title || '';
  const isDirectDb = !definition.sourceType || definition.sourceType === 'directDb';
  const hasSyncLabel = isDirectDb && !!result.periodLabel && SNAPSHOT_DIRECT_DOMAINS.has(definition.domain) && !source.includes(TITLE_DATE_TOKEN);
  const hasReadTime = String(result.periodLabel || '').startsWith(READ_TIME_PREFIX); // đã có giờ cập nhật thì không ghi thêm giờ mở báo cáo
  const period = describePeriod(definition, filterValues, hasSyncLabel || hasReadTime);
  // Runner riêng trả periodLabel đủ thời gian. directDb chỉ trả ghi chú thêm (vd "Không gồm 3 cửa hàng đã đóng cửa").
  const runnerLabel = result.periodLabel || null;
  const limitLabel = rowLimitLabel(result.rowLimit);
  let title = source;
  let suffixParts;
  let periodParts;
  if (source.includes(TITLE_DATE_TOKEN)) {
    const [main, ...others] = period;
    const value = (filterValues || {}).eventDate;
    const isExactDate = BLANK_DATE_MEANS_TODAY.has(definition.sourceType)
      || (value && (typeof value !== 'object' || (value.from && value.to && value.from <= value.to)));
    title = isExactDate
      ? resolveTitleWithDate(source, filterValues, '/')
      : source.split(TITLE_DATE_TOKEN).join(main.replace(/^Dữ liệu /, '').replace(/^(Không|Số|Chưa|Thời)/, c => c.toLowerCase()));
    suffixParts = [...others, runnerLabel, limitLabel];
    periodParts = [main, ...others, runnerLabel, limitLabel];
  } else {
    suffixParts = [...(runnerLabel && !isDirectDb ? [] : period), runnerLabel, limitLabel];
    periodParts = suffixParts;
  }
  const join = parts => parts.filter(Boolean).join(' · ');
  const titleSuffix = join(suffixParts);
  const fileBase = source.replace(/\s*\(\{ngayBaoCao\}\)|\s*ngày \{ngayBaoCao\}|\{ngayBaoCao\}/g, '');
  const fileDate = resolveFileDate(definition, filterValues, result.dataRange);
  return {
    title, titleSuffix,
    documentTitle: titleSuffix ? `${title} — ${titleSuffix}` : title,
    periodLabel: join(periodParts),
    // exportFileCode (vd "BCDTHCRC") — báo cáo dùng mã file cố định thay cho tiêu đề.
    fileTitle: definition.exportFileCode ? `${definition.exportFileCode}-${fileDate}` : `${toFileName(fileBase)} ${fileDate}`
  };
}

module.exports = {
  resolveTitleWithDate, fileDateLabel, toFileName, formatDateVN, buildDateRangeFilterPeriodLabel,
  describeDateFilters, snapshotPeriodLabel, nowLabelVN, dateTimeLabelVN, resolveReportHeading, rowLimitLabel, SNAPSHOT_DIRECT_DOMAINS, READ_TIME_PREFIX
};
