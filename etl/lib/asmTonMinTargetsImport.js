// lib/asmTonMinTargetsImport.js — Đọc file Excel "Tồn min ASM" và ghi vào
// etl.AsmTonMinTargets (xem chú thích đầy đủ tại CREATE TABLE trong
// etl-db/schema.sql). Dùng cho báo cáo "ASM" (rp-server/lib/asmRunner.js).
// Mirror ĐÚNG mẫu lib/stockAlertThresholdsImport.js (REPLACE theo từng
// MaDiem có trong file, storeScope kiểm tra ở route) — KHÁC Ở CHỖ: (1) có
// thêm cột TenChungTPTS (tuỳ chọn, gõ tay); (2) CHẶN NGAY lúc nhập nếu
// MaDiem là Kho (etl.DiemStkMapping.LoaiChuoi = 'KHO') — theo đúng quy tắc
// CLAUDE.md "Mọi báo cáo (TRỪ Báo cáo tổng hợp doanh thu siêu thị) PHẢI
// LOẠI TRỪ Kho" — ASM không nằm trong ngoại lệ đó, nên chặn AI NGAY TỪ LÚC
// NHẬP (rõ ràng hơn hẳn so với lặng lẽ loại bỏ lúc chạy báo cáo).
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');

const MAX_IMPORT_ROWS = 20000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const SHEET_NAME = 'Ton min ASM';

function parseSheet(sheet) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.value ?? '').trim();
  });
  for (const required of ['MaDiem', 'MaHang', 'TonMin']) {
    if (!headers.includes(required)) throw new Error(`File thiếu cột bắt buộc "${required}"`);
  }
  const col = {};
  for (const name of ['MaDiem', 'MaHang', 'TenChungTPTS', 'TonMin']) {
    col[name] = headers.indexOf(name);
  }

  const rows = [];
  const rowErrors = [];
  const seen = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : row.getCell(colIndex).value);
    const str = (v) => (v != null ? String(v).trim() : '');

    const maDiem = str(cell(col.MaDiem));
    const maHang = str(cell(col.MaHang));
    const tenChungTPTS = str(cell(col.TenChungTPTS));
    const tonMinRaw = cell(col.TonMin);
    if (!maDiem && !maHang && !tenChungTPTS && (tonMinRaw === null || tonMinRaw === undefined || tonMinRaw === '')) return; // dòng trống bỏ qua

    if (!maDiem) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaDiem`); return; }
    if (!maHang) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaHang`); return; }
    const tonMin = Number(tonMinRaw);
    if (!Number.isFinite(tonMin)) { rowErrors.push(`Dòng ${rowNumber}: TonMin "${tonMinRaw}" không phải số hợp lệ`); return; }
    const key = `${maDiem}\u0000${maHang}`;
    if (seen.has(key)) { rowErrors.push(`Dòng ${rowNumber}: cặp (MaDiem, MaHang) "${maDiem}"/"${maHang}" đã xuất hiện ở dòng khác trong file`); return; }
    seen.add(key);

    rows.push({ maDiem, maHang, tenChungTPTS: tenChungTPTS || null, tonMin });
  });

  return { rows, rowErrors };
}

// { rows: [...], rowErrors: string[] }
async function parseAsmTonMinTargetsFile(buffer) {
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

// rejectKhoMaDiems(pool, maDiems) — đối chiếu (các) MaDiem có trong file với
// etl.DiemStkMapping.LoaiChuoi, trả về mảng (các) MaDiem là Kho (LoaiChuoi
// = 'KHO', so sánh KHÔNG phân biệt hoa/thường — xem normalizeLoaiChuoi() ở
// lib/diemStkMappingImport.js lưu HOA sẵn, nhưng so sánh an toàn 2 lớp).
// MaDiem CHƯA khai ở "Ánh xạ Điểm - STK_ID" KHÔNG bị chặn ở đây (sẽ tự
// không có số liệu khi chạy báo cáo, không phải lỗi nhập liệu).
async function rejectKhoMaDiems(pool, maDiems) {
  if (!maDiems.length) return [];
  const request = pool.request();
  const params = maDiems.map((m, i) => {
    const p = `md${i}`;
    request.input(p, sql.NVarChar(50), m);
    return `@${p}`;
  });
  const result = await request.query(`
    SELECT MaDiem FROM etl.DiemStkMapping
    WHERE MaDiem IN (${params.join(', ')}) AND UPPER(LTRIM(RTRIM(LoaiChuoi))) = 'KHO'
  `);
  return result.recordset.map(r => r.MaDiem);
}

// ---- Ghi vào CSDL — REPLACE THEO TỪNG MaDiem có trong `rows` (xem chú
// thích lib/stockAlertThresholdsImport.js, Y HỆT cơ chế).
const INSERT_BATCH_SIZE = 500;

function sqlNStr(value) {
  return `N'${String(value).replace(/'/g, "''")}'`;
}
function sqlNStrOrNull(value) {
  return value === null || value === undefined || value === '' ? 'NULL' : sqlNStr(value);
}

async function replaceAsmTonMinTargets(pool, rows, importedBy) {
  const rowsByMaDiem = new Map();
  for (const r of rows) {
    if (!rowsByMaDiem.has(r.maDiem)) rowsByMaDiem.set(r.maDiem, []);
    rowsByMaDiem.get(r.maDiem).push(r);
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [maDiem, chunkRows] of rowsByMaDiem) {
      await new sql.Request(tx).input('maDiem', sql.NVarChar(50), maDiem)
        .query('DELETE FROM etl.AsmTonMinTargets WHERE MaDiem = @maDiem');
      for (let i = 0; i < chunkRows.length; i += INSERT_BATCH_SIZE) {
        const chunk = chunkRows.slice(i, i + INSERT_BATCH_SIZE);
        if (!chunk.length) continue;
        const values = chunk.map(r => `(${sqlNStr(r.maDiem)}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.tenChungTPTS)}, ${Number(r.tonMin)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
        await new sql.Request(tx).query(`
          INSERT INTO etl.AsmTonMinTargets (MaDiem, MaHang, TenChungTPTS, TonMin, ImportedBy)
          VALUES ${values};
        `);
      }
    }
    await tx.commit();
    return rows.length;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// ---- File mẫu + xuất dữ liệu hiện có.
async function buildWorkbook(dataRows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  const headerRow = sheet.addRow(['MaDiem', 'MaHang', 'TenChungTPTS', 'TonMin']);
  headerRow.font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((col) => { col.width = 22; });
  return workbook.xlsx.writeBuffer();
}

function buildAsmTonMinTargetsTemplate() {
  return buildWorkbook([['001', 'SKU0001', 'Tên chung TPTS ví dụ - XOÁ dòng này trước khi nhập', 10]]);
}

function buildAsmTonMinTargetsExport(rows) {
  return buildWorkbook(rows.map(r => [r.maDiem, r.maHang, r.tenChungTPTS || '', r.tonMin]));
}

module.exports = {
  parseAsmTonMinTargetsFile, replaceAsmTonMinTargets, distinctMaDiems, rejectKhoMaDiems,
  buildAsmTonMinTargetsTemplate, buildAsmTonMinTargetsExport
};
