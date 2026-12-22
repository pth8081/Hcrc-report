// lib/stockAlertThresholdsUpload.js — Đọc file Excel "Cảnh báo hàng tồn" do
// NGƯỜI DÙNG BÁO CÁO (siêu thị) upload ngay trên rp-user (bản 8.70, theo
// yêu cầu người dùng — khác đường cũ: admin upload qua etl-admin, xem bản
// 8.68/8.69) — ĐÚNG cùng định dạng file với etl/lib/
// stockAlertThresholdsImport.js:parseStockAlertThresholdsFile() (2 codebase
// tách biệt, không require chéo được, lặp lại logic parse ở đây).
//
// Luồng: rp-user upload -> rp-server (file này parse + kiểm tra storeScope
// của người đăng nhập) -> rp-server gọi API nội bộ sang api-server (lib/
// internalApiClient.js) -> api-server ghi thẳng vào etl.StockAlertThresholds
// (CSDL HCRC_ETL) — xem routes/stockAlertThresholdsUpload.js.
const ExcelJS = require('exceljs');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 20000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const SHEET_NAME = 'Cảnh báo hàng tồn';

function parseSheet(sheet) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.value ?? '').trim();
  });
  for (const required of ['MaHang', 'MaDiem', 'NguongCanhBao']) {
    if (!headers.includes(required)) throw new Error(`File thiếu cột bắt buộc "${required}"`);
  }
  const col = {};
  for (const name of ['MaHang', 'MaDiem', 'NguongCanhBao', 'TenHang', 'NhaCungCap']) {
    col[name] = headers.indexOf(name);
  }

  const rows = [];
  const rowErrors = [];
  const seen = new Map();
  const conflicts = []; // cùng mã + siêu thị mà khác nhau: không nhập cả file (quy tắc C4), giống etl/lib/importPlan.js
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : row.getCell(colIndex).value);
    const str = (v) => (v != null ? String(v).trim() : '');

    const maHang = str(cell(col.MaHang));
    const maDiem = str(cell(col.MaDiem));
    const nguongRaw = cell(col.NguongCanhBao);
    const tenHang = str(cell(col.TenHang));
    const nhaCungCap = str(cell(col.NhaCungCap));
    if (!maHang && !maDiem && (nguongRaw === null || nguongRaw === undefined || nguongRaw === '') && !tenHang && !nhaCungCap) return; // dòng trống bỏ qua

    if (!maHang) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaHang`); return; }
    if (!maDiem) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaDiem`); return; }
    if (str(nguongRaw) === '') { rowErrors.push(`Dòng ${rowNumber}: thiếu NguongCanhBao (mã hàng "${maHang}")`); return; }
    const nguongCanhBao = Number(nguongRaw);
    if (!Number.isFinite(nguongCanhBao)) { rowErrors.push(`Dòng ${rowNumber}: NguongCanhBao "${nguongRaw}" không phải số hợp lệ`); return; }
    const key = `${maHang}\u0000${maDiem}`.toUpperCase();
    const content = [nguongCanhBao, tenHang, nhaCungCap];
    const first = seen.get(key);
    if (first) {
      const diffs = content.map((v, i) => [first.content[i], v]).filter(([a, b]) => String(a).toUpperCase() !== String(b).toUpperCase());
      if (diffs.length) conflicts.push(`Mã hàng "${maHang}" siêu thị "${maDiem}": dòng ${first.rowNumber} và dòng ${rowNumber} khác nhau (${diffs.map(([a, b]) => `${a === '' ? 'trống' : a} và ${b === '' ? 'trống' : b}`).join('; ')})`);
      else rowErrors.push(`Mã hàng "${maHang}" siêu thị "${maDiem}": dòng ${rowNumber} giống hệt dòng ${first.rowNumber}, bỏ bớt 1 dòng`);
      return;
    }
    seen.set(key, { rowNumber, content });

    rows.push({ maHang, maDiem, nguongCanhBao, tenHang: tenHang || null, nhaCungCap: nhaCungCap || null });
  });

  if (conflicts.length) {
    throw new Error(`Chưa nhập gì: có ${conflicts.length} dòng khai trùng nhưng nội dung khác nhau, giữ lại 1 dòng cho mỗi trường hợp rồi nhập lại. ${conflicts.slice(0, 20).join('; ')}${conflicts.length > 20 ? '; ...' : ''}`);
  }
  const optional = { tenHang: 'TenHang', nhaCungCap: 'NhaCungCap' };
  const missing = Object.keys(optional).filter(field => col[optional[field]] === -1);
  return { rows, rowErrors, missing };
}

async function parseStockAlertThresholdsUploadFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }
  return parseSheet(sheet);
}

function distinctMaDiems(rows) {
  return [...new Set(rows.map(r => r.maDiem))];
}

async function buildStockAlertThresholdsUploadTemplate() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  const headerRow = sheet.addRow(['MaHang', 'TenHang', 'MaDiem', 'NguongCanhBao', 'NhaCungCap']);
  headerRow.font = { bold: true };
  // NhaCungCap để TRỐNG trong mẫu (bản 12.99) — báo cáo tự tra Nhà cung
  // cấp thật, admin không cần gõ tay (xem lib/supplierLookup.js).
  sheet.addRow(['SKU0001', 'Tên hàng ví dụ - XOÁ dòng này trước khi nhập', 'DIEM-001', 10, '']);
  sheet.columns.forEach((col) => { col.width = 22; });
  return workbook.xlsx.writeBuffer();
}

module.exports = { parseStockAlertThresholdsUploadFile, distinctMaDiems, buildStockAlertThresholdsUploadTemplate };
