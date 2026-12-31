// lib/anomalyAlertRunner.js — 2 CHẾ ĐỘ (alert.AlertMode), theo từng "thực
// thể" (EntityColumnKey) trên 1 cột số (MetricColumnKey) của MỘT báo cáo đã
// có (app.ReportCatalog) — xem chú thích CREATE TABLE app.AnomalyAlerts
// trong rp-db/schema.sql:
//   'periodComparison' — so kỳ hiện tại vs kỳ so sánh (liền trước/cùng kỳ
//     năm trước), lệch quá ThresholdPercent thì coi là bất thường. Chạy LẠI
//     đúng báo cáo đó 2 LẦN (lib/reportRunner.js — dùng chung logic với
//     rp-user/lịch gửi email, không viết lại), chỉ khác {from,to} của ĐÚNG 1
//     field lọc kiểu 'dateRangePreset' trong FilterValuesJson (xem
//     lib/reportEmailFilters.js) — các field lọc khác (cố định) giữ nguyên
//     cho cả 2 lần chạy.
//   'absoluteThreshold' — so TRỰC TIẾP với ThresholdValue, chạy báo cáo
//     ĐÚNG 1 LẦN (không cần field 'dateRangePreset' — dùng thẳng
//     resolveFilterValues() cho MỌI field lọc, kể cả không có field nào).
const { loadDefinition, runDefinitionForExport } = require('./reportRunner');
const { resolvePreset, resolveFilterValues } = require('./reportEmailFilters');
const { ownerStoreScope } = require('./scheduleOwner');
const { resolveReportHeading, updatedText, formatDateVN } = require('./reportTitleDate');
const { lastYearOf } = require('./comparePeriods');

function pad(n) { return String(n).padStart(2, '0'); }
function toDateStr(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

// Kỳ so sánh TỪ kỳ hiện tại đã tính (không tính lại preset gốc).
// 'previousPeriod' — cùng ĐỘ DÀI ngày, liền ngay TRƯỚC kỳ hiện tại.
// 'samePeriodLastYear' — lùi đúng 1 năm dương lịch (giữ nguyên ngày/tháng).
function resolveComparisonRange(range, mode) {
  if (mode === 'samePeriodLastYear') return lastYearOf(range); // 29/02 -> 28/02, quy tắc A13 (bản 14.99)
  const from = new Date(`${range.from}T00:00:00`);
  const to = new Date(`${range.to}T00:00:00`);
  const lengthDays = Math.round((to - from) / 86400000) + 1;
  const newTo = new Date(from); newTo.setDate(newTo.getDate() - 1);
  const newFrom = new Date(newTo); newFrom.setDate(newFrom.getDate() - lengthDays + 1);
  return { from: toDateStr(newFrom), to: toDateStr(newTo) };
}

// filterValuesJson: CHUỖI JSON đúng khuôn app.ReportEmailSchedules.FilterValuesJson
// { field: {kind:'dateRangePreset',preset} | {kind:'fixed',value} } — TÌM
// đúng 1 field 'dateRangePreset' làm "kỳ hiện tại", còn lại (nếu có) coi là
// lọc cố định, áp y hệt cho cả 2 lần chạy. KHÔNG có field nào -> lỗi rõ ràng
// (báo cáo phải có đúng 1 bộ lọc khoảng ngày mới dùng được tính năng này).
function resolvePeriods(filterValuesJson, filters) {
  const config = filterValuesJson ? JSON.parse(filterValuesJson) : {};
  const dateField = Object.keys(config).find(k => config[k]?.kind === 'dateRangePreset');
  if (!dateField) {
    throw new Error('Cảnh báo bất thường cần đúng 1 bộ lọc khoảng ngày dùng preset tương đối (vd "Hôm qua"/"7 ngày gần nhất") — chưa cấu hình');
  }
  const currentRange = resolvePreset(config[dateField].preset);

  const fixedValues = {};
  for (const filterDef of filters) {
    const entry = config[filterDef.field];
    if (!entry || filterDef.field === dateField) continue;
    if (entry.kind === 'fixed' && entry.value !== '' && entry.value != null) {
      fixedValues[filterDef.field] = filterDef.type === 'multiSelect'
        ? String(entry.value).split(',').map(v => v.trim()).filter(Boolean)
        : entry.value;
    }
  }
  return { dateField, currentRange, fixedValues };
}

function numberOf(value) {
  if (value === null || value === undefined || value === '') return null; // Number(null) ra 0
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

// AlertMode='absoluteThreshold' — chạy báo cáo ĐÚNG 1 LẦN, so trực tiếp
// MetricColumnKey với ThresholdValue theo ThresholdDirection. Trả
// { definitionTitle, mode:'absoluteThreshold', compared, anomalies }.
// compared: [{Entity, GiaTri}] mọi thực thể (trừ dòng "Tổng cộng",
// row.__isSubtotal — không phải 1 thực thể thật). anomalies: lọc lại,
// 'below' giữ GiaTri < ThresholdValue (vd sắp hết hàng), 'above' giữ
// GiaTri > ThresholdValue (vd tồn kho ứ đọng) — sắp xếp CÀNG LỆCH XA
// ngưỡng lên đầu.
const rangeText = ({ from, to }) => (from === to ? formatDateVN(from, '/') : `${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`);

// Báo cáo chọn được sheet: mỗi sheet có bộ cột riêng, cột đang theo dõi không có ở sheet này thì mọi dòng đều trống, phải báo.
function assertHasColumns({ columns = [] }, definition, alert) {
  if (!definition.sheetSource) return;
  const missing = [alert.EntityColumnKey, alert.MetricColumnKey].filter(key => !columns.some(c => c.key === key));
  if (missing.length) throw new Error(`Sheet đang chọn của báo cáo không có cột "${missing.join('", "')}". Sửa cảnh báo: chọn lại cột hoặc chọn sheet khác.`);
}

// Không có số để so thì phải báo, không ghi "0 bất thường".
function assertHasStore({ noStoreReason }) {
  if (noStoreReason) throw new Error(`Người tạo cảnh báo chưa có siêu thị nào để xem số. ${noStoreReason}`);
}

// [thực thể, dòng] của mọi dòng số liệu, bỏ dòng tổng và dòng không có tên thực thể.
const entityRows = (rows, alert) => rows
  .filter(r => !r.__isSubtotal && !r.__isGrandTotal && !r.__isSectionHeader)
  .filter(r => ![null, undefined, ''].includes(r[alert.EntityColumnKey]))
  .map(r => [String(r[alert.EntityColumnKey]), r]);

// So 2 kỳ: mỗi thực thể 1 dòng. Báo cáo có nhiều dòng cho 1 thực thể (nhiều ngày, nhiều nhóm) thì không so được, báo lỗi rõ.
function rowsByEntity(rows, alert) {
  const map = new Map();
  for (const [entity, r] of entityRows(rows, alert)) {
    if (map.has(entity)) {
      throw new Error(`Báo cáo có nhiều dòng cho cùng "${entity}" nên không so được. Chọn cột thực thể khác, thu hẹp bộ lọc, hoặc dùng báo cáo mỗi thực thể 1 dòng.`);
    }
    map.set(entity, r);
  }
  return map;
}

async function runAbsoluteThresholdCheck(alert, definition, storeScope) {
  const filterValues = resolveFilterValues(alert.FilterValuesJson, definition.filters || []);
  filterValues.__storeScope = storeScope;
  const result = await runDefinitionForExport(definition, filterValues);
  assertHasStore(result);
  assertHasColumns(result, definition, alert);

  // So ngưỡng xét từng dòng: báo cáo tồn kho có nhiều dòng cho 1 mã hàng, mỗi siêu thị 1 dòng. Ô trống là chưa có số, không phải 0, nên không đem so.
  const compared = entityRows(result.rows, alert)
    .map(([entity, r]) => ({ Entity: entity, GiaTri: numberOf(r[alert.MetricColumnKey]) }))
    .filter(r => r.GiaTri !== null);

  const threshold = Number(alert.ThresholdValue);
  const isBelow = alert.ThresholdDirection === 'below';
  const anomalies = compared
    .filter(r => (isBelow ? r.GiaTri < threshold : r.GiaTri > threshold))
    .sort((a, b) => (isBelow ? a.GiaTri - b.GiaTri : b.GiaTri - a.GiaTri));

  return { definitionTitle: definition.title, mode: 'absoluteThreshold', compared, anomalies, periodText: resolveReportHeading(definition, filterValues, result).periodLabel };
}

// AlertMode='periodComparison' (mặc định) — trả
// { definitionTitle, mode:'periodComparison', currentRange, baselineRange,
// compared, anomalies }. compared: MỌI thực thể xuất hiện ở ít nhất 1 trong
// 2 kỳ, dạng {Entity, GiaTriKyNay, GiaTriKySoSanh, ChenhLechPhanTram,
// GhiChu}. Thực thể không có ở 1 trong 2 kỳ -> coi giá trị bên thiếu là 0
// (mới phát sinh/mất hẳn), ChenhLechPhanTram cố định ±100 (luôn vượt ngưỡng
// — không tính % thật với mẫu số 0), có GhiChu giải thích. anomalies: lọc
// lại compared, CHỈ dòng |ChenhLechPhanTram| >= ThresholdPercent, sắp xếp
// lệch nhiều nhất lên đầu. Dòng "Tổng cộng" (composite report,
// row.__isSubtotal) bị loại — không phải 1 thực thể thật, so sánh sẽ sai
// nghĩa.
async function runPeriodComparisonCheck(alert, definition, storeScope) {
  const { dateField, currentRange, fixedValues } = resolvePeriods(alert.FilterValuesJson, definition.filters || []);
  const baselineRange = resolveComparisonRange(currentRange, alert.CompareMode);

  const currentValues = { ...fixedValues, [dateField]: currentRange, __storeScope: storeScope };
  const baselineValues = { ...fixedValues, [dateField]: baselineRange, __storeScope: storeScope };

  const [current, baseline] = await Promise.all([
    runDefinitionForExport(definition, currentValues),
    runDefinitionForExport(definition, baselineValues)
  ]);
  assertHasStore(current);
  assertHasColumns(current, definition, alert);

  const currentByEntity = rowsByEntity(current.rows, alert);
  const baselineByEntity = rowsByEntity(baseline.rows, alert);
  const allEntities = new Set([...currentByEntity.keys(), ...baselineByEntity.keys()]);

  const compared = [];
  for (const entity of allEntities) {
    const currentVal = numberOf(currentByEntity.get(entity)?.[alert.MetricColumnKey]) ?? 0;
    const baselineVal = numberOf(baselineByEntity.get(entity)?.[alert.MetricColumnKey]) ?? 0;

    let deltaPercent, note;
    if (baselineVal === 0 && currentVal === 0) {
      continue; // cả 2 kỳ đều 0 -> không có tín hiệu gì, bỏ qua
    } else if (baselineVal === 0) {
      deltaPercent = 100; note = 'Mới phát sinh (không có ở kỳ so sánh)';
    } else if (currentVal === 0) {
      deltaPercent = -100; note = 'Kỳ này bằng 0 hoặc chưa có số (có ở kỳ so sánh)';
    } else {
      deltaPercent = ((currentVal - baselineVal) / Math.abs(baselineVal)) * 100;
      note = '';
    }

    compared.push({
      Entity: entity,
      GiaTriKyNay: currentVal,
      GiaTriKySoSanh: baselineVal,
      ChenhLechPhanTram: Math.round(deltaPercent * 10) / 10,
      GhiChu: note
    });
  }

  const anomalies = compared
    .filter(r => Math.abs(r.ChenhLechPhanTram) >= Number(alert.ThresholdPercent))
    .sort((a, b) => Math.abs(b.ChenhLechPhanTram) - Math.abs(a.ChenhLechPhanTram));

  return { definitionTitle: definition.title, mode: 'periodComparison', currentRange, baselineRange, compared, anomalies,
    periodText: `Kỳ này: ${rangeText(currentRange)} · Kỳ so sánh: ${rangeText(baselineRange)} · ${updatedText(current.updatedLabel)}` };
}

// __storeScope (bản 8.51, sửa lỗi rà soát bản 8.31-8.51) — ép theo phạm vi
// dữ liệu của NGƯỜI TẠO cảnh báo (CreatedBy), KHÔNG chạy báo cáo "trần" theo
// FilterValuesJson đã lưu: menu 'system-anomaly-alerts' coi là đủ quyền
// chọn BẤT KỲ báo cáo nào (xem routes/anomalyAlerts.js) — thiếu bước này, 1
// người bị giới hạn 1 siêu thị nhưng được giao menu này vẫn tạo được cảnh
// báo trên 1 báo cáo composite đang bị giới hạn và nhận email so sánh TOÀN
// BỘ siêu thị, không lọc gì. CreatedBy=NULL (cảnh báo tạo trước khi có cột
// này, hoặc tài khoản tạo đã bị xoá/khoá) -> không ép gì, giữ hành vi cũ
// (không tự ý chặn đứng cảnh báo đang chạy tốt).
async function runAnomalyCheck(alert) {
  const definition = await loadDefinition(alert.ReportId);
  if (!definition || !definition.isActive) {
    throw new Error(`Báo cáo "${alert.ReportId}" không còn tồn tại hoặc đã tắt`);
  }
  const storeScope = await ownerStoreScope(alert.CreatedBy);
  return alert.AlertMode === 'absoluteThreshold'
    ? runAbsoluteThresholdCheck(alert, definition, storeScope)
    : runPeriodComparisonCheck(alert, definition, storeScope);
}

module.exports = { resolveComparisonRange, resolvePeriods, runAnomalyCheck };
