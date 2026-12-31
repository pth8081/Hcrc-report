// lib/reportSheets.js — Báo cáo "Doanh thu theo ngành hàng - theo mã hàng" (bản 18.0) có 4 sheet: 3 sheet tổng hợp chạy bằng runner riêng, sheet
// "Chi tiết từng ngày" vẫn là báo cáo đọc thẳng CSDL (directDb) như cũ để xuất được hàng triệu dòng. Báo cáo khai `sheetSource` trong DefinitionJson;
// activeDefinition() trả định nghĩa đúng với sheet đang chọn.
const DAILY_SHEET = 'ngay';
const SKU_SHEET_SOURCE = 'nganhHangSku';
const SKU_SHEET_OPTIONS = [
  { value: 'maHang', label: 'Theo mã hàng' },
  { value: 'mch3', label: 'MCH3' },
  { value: 'mch5', label: 'MCH5' },
  { value: DAILY_SHEET, label: 'Chi tiết từng ngày' }
];

function activeDefinition(definition, filterValues) {
  if (!definition || !definition.sheetSource || definition.activeSheet) return definition;
  const wanted = (filterValues || {}).sheet;
  const sheet = SKU_SHEET_OPTIONS.find(s => s.value === wanted) || SKU_SHEET_OPTIONS[0];
  const exportTitle = (definition.exportTitle || definition.title).replace(' ({ngayBaoCao})', ` — ${sheet.label} ({ngayBaoCao})`);
  if (sheet.value !== DAILY_SHEET) return { ...definition, sourceType: definition.sheetSource, activeSheet: sheet, exportTitle };
  return { ...definition, activeSheet: sheet, b2bTrongLe: true, exportTitle, filters: (definition.filters || []).filter(f => f.field !== 'sheet') };
}

module.exports = { activeDefinition, DAILY_SHEET, SKU_SHEET_SOURCE, SKU_SHEET_OPTIONS };
