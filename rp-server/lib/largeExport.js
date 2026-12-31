// lib/largeExport.js — Xuất Excel cho báo cáo đọc thẳng CSDL có rất nhiều dòng (bản 16.4). Trước đây bị cắt ở 200.000 dòng.
//
// Đọc CSDL tới đâu ghi file tới đó, chạy ở luồng riêng, nên vài triệu dòng vẫn chỉ tốn ít bộ nhớ. Excel chứa tối đa 1.048.576 dòng 1 sheet nên cứ
// 1.000.000 dòng sang 1 sheet mới ("Phần 1", "Phần 2"...), sheet nào cũng có tiêu đề kèm thời gian và dòng tên cột.
//
// Tiêu đề, màu, phông, định dạng số lấy từ 1 file mẫu do lib/exportExcel.js dựng (vài dòng), rồi thay phần dòng dữ liệu. Nhờ vậy file nhìn giống hệt file
// xuất thường. Ghi thẳng XML thay vì qua ExcelJS vì nhanh hơn nhiều lần.
const fs = require('fs');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const archiver = require('archiver');
const JSZip = require('jszip');
const { exportMultiSheetExcel, measureColumnWidths, rawValue, sanitizeFormulaValue } = require('./exportExcel');
const { openDirectDbExport } = require('./reportRunner');
const { resolveReportHeading } = require('./reportTitleDate');
const { filterColumns, filterGroups, asDateOnly, vnNumber } = require('./reportCellFormat');

const LARGE_EXPORT_ROWS = 50000; // từ chừng này dòng thì dùng cách này
const MAX_EXPORT_ROWS = 5000000; // quá mức này thì báo người dùng chia nhỏ, không cắt bớt dòng
const ROWS_PER_SHEET = 1000000;
const EXCEL_MAX_ROWS = 1048576;
const WIDTH_SAMPLE_ROWS = 5000;
const XML_CHUNK_CHARS = 1 << 18;

function assertExportRowLimit(total) {
  if (total <= MAX_EXPORT_ROWS) return;
  const message = `Báo cáo có ${vnNumber(total)} dòng, quá lớn để xuất trong 1 file (tối đa ${vnNumber(MAX_EXPORT_ROWS)} dòng). Hãy chọn ít ngày, ít siêu thị hoặc ít mã hàng hơn rồi xuất thành nhiều file.`;
  throw Object.assign(new Error(message), { userMessage: message });
}

const XML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
// Ký tự điều khiển không được phép có trong XML, Excel sẽ báo file hỏng.
// eslint-disable-next-line no-control-regex
const escapeXml = (text) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/[&<>]/g, c => XML_ESCAPES[c]);

const columnLetter = (n) => (n > 26 ? columnLetter(Math.floor((n - 1) / 26)) : '') + String.fromCharCode(65 + ((n - 1) % 26));
const excelDate = (date) => date.getTime() / 86400000 + 25569;

// 4 dòng mẫu: cột nào cũng có kiểu dáng của ô số, ô chữ, ô ngày và ô dòng tổng.
function sampleRows(columns) {
  const fill = (value, extra) => ({ ...Object.fromEntries(columns.map(c => [c.key, value])), ...extra });
  const total = { __isSubtotal: true, __isGrandTotal: true };
  return [fill(1), fill('x'), fill(new Date(0)), fill(1, total), fill('x', total)];
}

/** Dựng file mẫu có đủ số sheet; mỗi sheet trả về phần XML trước và sau các dòng dữ liệu, cùng mã kiểu dáng của từng cột. */
async function buildTemplate(definition, sheetNames) {
  const samples = sampleRows(definition.columns);
  const buffer = await exportMultiSheetExcel(sheetNames.map((sheetName, i) => ({
    definition: sheetNames.length > 1 ? { ...definition, title: `${definition.title} — Phần ${i + 1}/${sheetNames.length}` } : definition,
    rows: samples, sheetName
  })));
  const zip = await JSZip.loadAsync(buffer);
  const files = [];
  const sheets = new Map(); // thứ tự sheet -> { name, before, after, firstRow, styles }
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const match = /^xl\/worksheets\/sheet(\d+)\.xml$/.exec(entry.name);
    if (!match) { files.push({ name: entry.name, content: await entry.async('nodebuffer') }); continue; }
    const xml = await entry.async('string');
    const rows = [...xml.matchAll(/<row r="(\d+)"[^>]*>.*?<\/row>/gs)].slice(-samples.length);
    const styles = rows.map(row => [...row[0].matchAll(/<c r="[A-Z]+\d+"(?: s="(\d+)")?/g)].map(cell => cell[1] || '0'));
    sheets.set(Number(match[1]), {
      name: entry.name, before: xml.slice(0, rows[0].index), after: xml.slice(xml.indexOf('</sheetData>')), firstRow: Number(rows[0][1]),
      styles: { number: styles[0], text: styles[1], date: styles[2], totalNumber: styles[3], totalText: styles[4] }
    });
  }
  return { files, sheets: [...sheets.entries()].sort((a, b) => a[0] - b[0]).map(([, sheet]) => sheet) };
}

function rowXml(row, columns, letters, styles, rowNumber, stt) {
  const isTotal = !!row.__isGrandTotal;
  let xml = `<row r="${rowNumber}">`;
  for (let i = 0; i < columns.length; i += 1) {
    const raw = rawValue(row, columns[i], columns[i].key === 'stt', stt);
    const ref = `<c r="${letters[i]}${rowNumber}" s="`;
    if (typeof raw === 'number' && Number.isFinite(raw)) xml += `${ref}${(isTotal ? styles.totalNumber : styles.number)[i]}"><v>${raw}</v></c>`;
    else if (raw === null || raw === undefined || raw === '' || typeof raw === 'number') xml += `${ref}${(isTotal ? styles.totalText : styles.text)[i]}"/>`;
    else {
      const day = asDateOnly(raw);
      if (day) xml += `${ref}${styles.date[i]}"><v>${excelDate(day)}</v></c>`;
      else {
        const text = raw instanceof Date ? raw.toISOString() : String(raw);
        xml += `${ref}${(isTotal ? styles.totalText : styles.text)[i]}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(sanitizeFormulaValue(text))}</t></is></c>`;
      }
    }
  }
  return `${xml}</row>`;
}

/** Dòng "Tổng" cộng dần từ chính các dòng ghi ra file, khỏi phải chạy thêm câu cộng hàng triệu dòng. null nếu báo cáo không có dòng này. */
function createGrandTotal(definition, blankTotals = []) {
  if (!definition.showGrandTotal) return null;
  const { sumColumns = [], labelColumn, label } = definition.showGrandTotal;
  const isMeasure = (key) => definition.columns.some(c => c.key === key && String(c.formula || '').startsWith('measures.')); // như fetchGrandTotal()
  const keys = sumColumns.filter(isMeasure);
  if (!keys.length) return null;
  const sums = Object.fromEntries(keys.map(key => [key, 0]));
  return {
    add(row) { for (const key of keys) { const n = Number(row[key]); if (Number.isFinite(n)) sums[key] += n; } },
    toRow(scale = 1) {
      const row = Object.fromEntries(keys.map(key => [key, blankTotals.includes(key) ? null : Math.round(sums[key] * scale * 10000) / 10000]));
      if (labelColumn) row[labelColumn] = label || 'Tổng';
      return { ...row, __isSubtotal: true, __isGrandTotal: true };
    }
  };
}

/** Ghi báo cáo ra `filePath`. Trả { fileTitle, documentTitle, rowCount }. */
async function writeLargeExport({ definition: source, filters, days, total, visibleColumnKeys, filePath }) {
  const report = await openDirectDbExport(source, filters, days);
  const columns = visibleColumnKeys ? filterColumns(report.columns, visibleColumnKeys) : report.columns;
  const columnGroups = visibleColumnKeys && report.columnGroups ? filterGroups(report.columnGroups, columns) : report.columnGroups;
  const heading = resolveReportHeading(source, filters, { periodLabel: report.periodLabel, updatedLabel: report.updatedLabel });
  const definition = { ...source, columns, columnGroups, standaloneColumnColors: report.standaloneColumnColors, title: heading.documentTitle, sheetName: heading.title };

  const sheetCount = Math.max(1, Math.ceil(total / ROWS_PER_SHEET));
  const template = await buildTemplate(definition, Array.from({ length: sheetCount }, (_, i) => (sheetCount > 1 ? `Phần ${i + 1}` : null)));
  const letters = columns.map((_, i) => columnLetter(i + 1));

  const rows = report.readRows()[Symbol.asyncIterator]();
  const waiting = []; // dòng đã đọc để đo bề rộng cột, ghi ra trước
  for (let next; waiting.length < WIDTH_SAMPLE_ROWS && !(next = await rows.next()).done;) waiting.push(next.value);
  const grandTotal = createGrandTotal(source, report.blankTotals);
  const sampleTotal = createGrandTotal(source); // ước lượng dòng Tổng từ các dòng đầu để cột đủ rộng
  if (sampleTotal) waiting.forEach(sampleTotal.add);
  const measured = sampleTotal && waiting.length ? [...waiting, sampleTotal.toRow(total / waiting.length)] : waiting;
  const widths = measureColumnWidths(definition, measured, (row, rIdx, col) => rawValue(row, col, col.key === 'stt', total));
  const colsXml = `<cols>${widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`;

  let rowCount = 0;
  let taken = 0;
  async function nextRow() {
    if (taken < waiting.length) return waiting[taken++];
    if (waiting.length) { waiting.length = 0; taken = 0; }
    const next = await rows.next();
    return next.done ? null : next.value;
  }

  async function* sheetXml(sheet, isLast) {
    yield sheet.before.replace(/<dimension [^>]*\/>/, '').replace(/<cols>.*?<\/cols>/s, colsXml);
    // Sheet cuối nhận nốt các dòng phát sinh thêm trong lúc xuất (job đồng bộ đang chạy).
    const limit = isLast ? EXCEL_MAX_ROWS - sheet.firstRow : ROWS_PER_SHEET;
    let rowNumber = sheet.firstRow;
    let xml = '';
    for (let n = 0; n < limit; n += 1) {
      const row = await nextRow();
      if (!row) break;
      rowCount += 1;
      if (grandTotal) grandTotal.add(row);
      xml += rowXml(row, columns, letters, sheet.styles, rowNumber, rowCount);
      rowNumber += 1;
      if (xml.length >= XML_CHUNK_CHARS) { yield xml; xml = ''; }
    }
    if (isLast && await nextRow()) throw new Error('Số dòng tăng trong lúc xuất, vượt sức chứa của sheet cuối. Hãy xuất lại.');
    if (isLast && grandTotal && rowCount) xml += rowXml(grandTotal.toRow(), columns, letters, sheet.styles, rowNumber, null);
    yield xml + sheet.after;
  }

  const zip = archiver('zip', { zlib: { level: 1 } });
  const saved = pipeline(zip, fs.createWriteStream(filePath, { mode: 0o600 }));
  const failed = new Promise((_, reject) => { zip.on('error', reject); });
  failed.catch(() => {});
  for (const file of template.files) zip.append(file.content, { name: file.name });
  template.sheets.forEach((sheet, i) => {
    const stream = Readable.from(sheetXml(sheet, i === template.sheets.length - 1), { objectMode: false });
    stream.on('error', err => zip.destroy(err));
    zip.append(stream, { name: sheet.name });
  });
  await Promise.race([Promise.all([zip.finalize(), saved]), failed, saved]);
  await saved;
  return { fileTitle: heading.fileTitle, documentTitle: heading.documentTitle, rowCount };
}

module.exports = { writeLargeExport, assertExportRowLimit, LARGE_EXPORT_ROWS };
