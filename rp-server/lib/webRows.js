// lib/webRows.js — Quy tắc 200 dòng trên web cho MỌI báo cáo (bản 16.4): luôn cho người xem biết báo cáo có bao nhiêu dòng, đang hiện bao nhiêu, và phải
// xuất Excel để lấy đủ. Chỉ route /run gọi; file xuất và email luôn lấy đủ dòng.
const { REPORT_WEB_DISPLAY_CAP, isRowCapWarning, rowCapWarning, vnNumber } = require('./reportCellFormat');

const isTotalRow = (row) => !!(row.__isSubtotal || row.__isSectionHeader || row.__isGrandTotal);

/** Báo cáo có dòng nhóm: giữ 200 dòng đầu và dòng Tổng cộng cuối báo cáo. Không để lại tiêu đề nhóm trống ở cuối. */
function cutRows(rows) {
  const shown = rows.slice(0, REPORT_WEB_DISPLAY_CAP);
  while (shown.length && shown[shown.length - 1].__isSectionHeader) shown.pop();
  return [...shown, ...rows.slice(REPORT_WEB_DISPLAY_CAP).filter(row => row.__isGrandTotal)];
}

/**
 * Trả lại kết quả kèm rowNotice = { capped, text }. Runner đã tự cắt thì câu nhắc nằm sẵn trong `warnings` (applyDisplayCap); báo cáo đọc thẳng CSDL trả
 * `totalRows` (null = chưa đếm được); còn lại thì cắt ở đây. Báo cáo vẽ biểu đồ thì không cắt, vì biểu đồ cần đủ dòng.
 */
function limitForWeb(definition, result, { pageSize = REPORT_WEB_DISPLAY_CAP } = {}) {
  const { totalRows, ...rest } = result;
  const rows = result.rows || [];
  const fromRunner = (result.warnings || []).filter(isRowCapWarning);
  const { rowLimit } = result;
  if (rowLimit) { // dữ liệu quá lớn, runner dừng ở trần: file Excel cũng chưa đủ nên không được bảo "xuất Excel để lấy đủ"
    const shown = cutRows(rows);
    const text = `Đang hiện ${vnNumber(shown.filter(row => !isTotalRow(row)).length)} dòng đầu. Dữ liệu quá lớn nên báo cáo và file Excel chỉ lấy ${vnNumber(rowLimit)} dòng, chưa đủ. Hãy chọn ít ngày hơn hoặc thu hẹp bộ lọc.`;
    return { ...rest, rows: shown, warnings: (result.warnings || []).filter(w => !isRowCapWarning(w)), rowNotice: { capped: true, text } };
  }
  if (fromRunner.length) {
    return { ...rest, warnings: result.warnings.filter(w => !isRowCapWarning(w)), rowNotice: { capped: true, text: fromRunner.join(' ') } };
  }
  const dataRows = rows.filter(row => !isTotalRow(row)).length;
  const isApi = definition.sourceType === 'apiReport' || definition.sourceType === 'apiRealtime';
  if (totalRows === null || (isApi && dataRows >= pageSize)) {
    return { ...rest, rowNotice: { capped: true, text: rowCapWarning(dataRows, null) } };
  }
  if (totalRows > dataRows) return { ...rest, rowNotice: { capped: true, text: rowCapWarning(dataRows, totalRows) } };

  // summaryCards: 4 báo cáo "Doanh thu cuối ngày", thẻ tổng tính từ chính các dòng này nên giữ nguyên.
  const keepAll = !!(definition.visualization || definition.visualizationBySheet || definition.summaryCards);
  const countable = rows.filter(row => !row.__isGrandTotal).length;
  if (countable > REPORT_WEB_DISPLAY_CAP && !keepAll) {
    const shown = cutRows(rows);
    const note = countable === dataRows ? '' : ', kể cả dòng tổng của nhóm';
    return { ...rest, rows: shown, rowNotice: { capped: true, text: rowCapWarning(shown.filter(row => !row.__isGrandTotal).length, countable, 'dòng', note) } };
  }
  return dataRows && !definition.summaryCards ? { ...rest, rowNotice: { capped: false, text: `Có ${vnNumber(dataRows)} dòng, đã hiện đủ.` } } : rest;
}

module.exports = { limitForWeb };
