// Dựng file Excel/PDF. File nhiều dòng (dựng mất từ vài giây tới vài phút, không
// nhường CPU) chạy ở luồng riêng để không treo web và không làm lỡ giờ gửi của
// lịch email khác; file nhỏ dựng ngay tại chỗ. Nơi gọi dùng file này, KHÔNG gọi
// thẳng lib/exportExcel.js / lib/exportPdf.js.
const { Worker, isMainThread, parentPort } = require('worker_threads');
const excel = require('./exportExcel');
const pdf = require('./exportPdf');

const BUILDERS = {
  exportExcel: excel.exportExcel,
  exportMultiSheetExcel: excel.exportMultiSheetExcel,
  exportExcelWithChartSheet: excel.exportExcelWithChartSheet,
  exportPdf: pdf.exportPdf
};
// PDF dựng chậm hơn Excel nhiều (khoảng 3-4 ms/dòng) nên chuyển sang luồng riêng sớm hơn.
const WORKER_ROW_THRESHOLD = 1000;
const WORKER_ROW_THRESHOLD_PDF = 200;
// PDF tốn khoảng 3,5 ms và 70 KB bộ nhớ mỗi dòng: vượt mức này thì dựng nhiều phút rồi hết bộ nhớ (bản 14.95).
const PDF_ROW_LIMIT = 50000;
// Vượt thì chỉ file đó báo lỗi, không kéo sập server.
const WORKER_LIMITS = { maxOldGenerationSizeMb: 3072 };
const MAX_WORKERS = 2; // file lớn tốn nhiều bộ nhớ -> phần còn lại xếp hàng chờ

let running = 0;
const waiting = [];
async function acquireSlot() {
  if (running < MAX_WORKERS) { running += 1; return; }
  await new Promise(resolve => waiting.push(resolve)); // nhận lại đúng chỗ của file vừa xong
}
function releaseSlot() {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

function runInWorker(name, args) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(__filename, { resourceLimits: WORKER_LIMITS });
    worker.once('message', ({ file, error }) => {
      worker.terminate();
      if (error) reject(new Error(error));
      else resolve(Buffer.from(file));
    });
    worker.once('error', reject);
    worker.once('exit', code => reject(new Error(`Luồng dựng file dừng đột ngột (mã ${code})`))); // vô hại nếu đã có kết quả
    try {
      worker.postMessage({ name, args });
    } catch (err) {
      worker.terminate();
      reject(err);
    }
  });
}

// Gọi trước khi dựng PDF. userMessage được server.js trả thẳng cho người dùng.
function assertPdfRowLimit(rowCount) {
  if (rowCount <= PDF_ROW_LIMIT) return;
  const vn = n => n.toLocaleString('vi-VN');
  const message = `Báo cáo có ${vn(rowCount)} dòng, quá lớn để xuất PDF (tối đa ${vn(PDF_ROW_LIMIT)} dòng). Hãy xuất Excel, hoặc chọn ít ngày hay ít siêu thị hơn.`;
  throw Object.assign(new Error(message), { userMessage: message });
}

async function build(name, args, rowCount) {
  if (rowCount <= (name === 'exportPdf' ? WORKER_ROW_THRESHOLD_PDF : WORKER_ROW_THRESHOLD)) return BUILDERS[name](...args);
  await acquireSlot();
  try {
    return await runInWorker(name, args);
  } finally {
    releaseSlot();
  }
}

const exportExcel = (definition, rows) => build('exportExcel', [definition, rows], rows.length);
const exportPdf = async (definition, rows) => {
  assertPdfRowLimit(rows.length);
  return build('exportPdf', [definition, rows], rows.length);
};
const exportMultiSheetExcel = sheets => build('exportMultiSheetExcel', [sheets], sheets.reduce((sum, s) => sum + s.rows.length, 0));
const exportExcelWithChartSheet = (definition, rows, ...charts) => build('exportExcelWithChartSheet', [definition, rows, ...charts], rows.length);

// Buffer (ảnh biểu đồ) qua postMessage thành Uint8Array — ExcelJS cần Buffer.
function restoreBuffers(value) {
  if (value instanceof Uint8Array) return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return value.map(restoreBuffers);
  if (value && value.buffer instanceof Uint8Array) return { ...value, buffer: restoreBuffers(value.buffer) };
  if (value && value.images) return { ...value, images: restoreBuffers(value.images) };
  return value;
}

if (!isMainThread) {
  parentPort.once('message', async ({ name, args }) => {
    try {
      if (name === 'exportExcelWithChartSheet') args = [args[0], args[1], ...args.slice(2).map(restoreBuffers)];
      if (name === 'exportMultiSheetExcel') args = [args[0].map(s => (s.chartImages ? { ...s, chartImages: restoreBuffers(s.chartImages) } : s))];
      const file = new Uint8Array(await BUILDERS[name](...args));
      parentPort.postMessage({ file }, [file.buffer]);
    } catch (err) {
      parentPort.postMessage({ error: err.message || String(err) });
    }
  });
}

module.exports = { exportExcel, exportMultiSheetExcel, exportExcelWithChartSheet, exportPdf, assertPdfRowLimit, PDF_ROW_LIMIT, mergePdfBuffers: pdf.mergePdfBuffers };
