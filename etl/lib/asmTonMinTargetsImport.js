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
const { parseStkList } = require('./diemStkMappingImport');

const MAX_IMPORT_ROWS = 20000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const SHEET_NAME = 'Ton min ASM';
const SHEET_NAME_NHOM = 'Nhom nganh hang';

// parseBool() — đọc cờ "LaMaCore" (bản mới, 19/12/2026, sheet "Recap 2") —
// CHẤP NHẬN nhiều cách gõ tay thường gặp (1/x/X/có/Có/true), rỗng/0/false
// = không phải Core. KHÔNG phân biệt hoa/thường, tự trim khoảng trắng.
function parseBool(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return false;
  return ['1', 'x', 'có', 'co', 'true', 'yes', 'y'].includes(s);
}

// Ô công thức (vd VLOOKUP sang file khác) -> lấy KẾT QUẢ; công thức lỗi -> chữ "#N/A"...
const EXCEL_ERROR = /^#(N\/A|REF!|NAME\?|VALUE!|DIV\/0!|NUM!|NULL!)$/;
function resolveCellValue(v) {
  if (v && typeof v === 'object') {
    if ('result' in v) return resolveCellValue(v.result);
    if ('error' in v) return v.error;
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('text' in v) return v.text;
    if ('formula' in v || 'sharedFormula' in v) return null; // công thức chưa có kết quả
  }
  return v;
}

function parseSheet(sheet) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.value ?? '').trim();
  });
  for (const required of ['MaDiem', 'MaHang', 'TonMin']) {
    if (!headers.includes(required)) throw new Error(`File thiếu cột bắt buộc "${required}"`);
  }
  const col = {};
  for (const name of ['MaDiem', 'MaHang', 'TenChungTPTS', 'TonMin', 'DS2026DuKien', 'LaMaCore']) {
    col[name] = headers.indexOf(name);
  }

  const rows = [];
  const rowErrors = [];
  const seen = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maDiem = str(cell(col.MaDiem));
    const maHang = str(cell(col.MaHang));
    const tenChungTPTS = str(cell(col.TenChungTPTS));
    const tonMinRaw = cell(col.TonMin);
    const ds2026Raw = col.DS2026DuKien === -1 ? null : cell(col.DS2026DuKien);
    const laMaCoreRaw = col.LaMaCore === -1 ? null : cell(col.LaMaCore);
    if (!maDiem && !maHang && !tenChungTPTS && (tonMinRaw === null || tonMinRaw === undefined || tonMinRaw === '')) return; // dòng trống bỏ qua

    if (EXCEL_ERROR.test(maDiem) || EXCEL_ERROR.test(maHang)) { rowErrors.push(`Dòng ${rowNumber}: công thức ở MaDiem/MaHang bị lỗi`); return; }
    if (!maDiem) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaDiem`); return; }
    if (!maHang) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaHang`); return; }
    const tonMin = Number(tonMinRaw);
    if (!Number.isFinite(tonMin)) { rowErrors.push(`Dòng ${rowNumber}: TonMin "${tonMinRaw}" không phải số hợp lệ`); return; }
    // DS2026DuKien — TUỲ CHỌN (bản mới, 19/12/2026) — để trống = mã đó
    // KHÔNG tính vào các cột doanh số/Pareto 80% của Recap 2, KHÔNG báo
    // lỗi. Có điền thì PHẢI là số hợp lệ (báo lỗi rõ nếu gõ nhầm chữ).
    let ds2026DuKien = null;
    if (ds2026Raw !== null && ds2026Raw !== undefined && ds2026Raw !== '') {
      const n = Number(ds2026Raw);
      if (!Number.isFinite(n)) { rowErrors.push(`Dòng ${rowNumber}: DS2026DuKien "${ds2026Raw}" không phải số hợp lệ`); return; }
      ds2026DuKien = n;
    }
    // null = không nhập -> fillCoreFromList() tra "Danh sách hàng Core" lúc upload.
    const laMaCoreText = str(laMaCoreRaw);
    const laMaCoreNhapTay = laMaCoreText && !EXCEL_ERROR.test(laMaCoreText) ? parseBool(laMaCoreText) : null;
    const key = `${maDiem}\u0000${maHang}`;
    if (seen.has(key)) { rowErrors.push(`Dòng ${rowNumber}: cặp (MaDiem, MaHang) "${maDiem}"/"${maHang}" đã xuất hiện ở dòng khác trong file`); return; }
    seen.add(key);

    rows.push({ maDiem, maHang, tenChungTPTS: EXCEL_ERROR.test(tenChungTPTS) ? null : tenChungTPTS || null, tonMin, ds2026DuKien, laMaCoreNhapTay, laMaCore: laMaCoreNhapTay });
  });

  return { rows, rowErrors };
}

// parseNhomSheet() — sheet MỚI "Nhom nganh hang" (bản mới, 19/12/2026,
// "Recap 2") — TUỲ CHỌN (sheet không tồn tại trong file = KHÔNG đổi gì ở
// etl.AsmNganhHangNhom, không báo lỗi — admin có thể nhập "Ton min ASM"
// trước, bổ sung nhóm ngành hàng sau).
function parseNhomSheet(sheet) {
  const headers = [];
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.value ?? '').trim();
  });
  for (const required of ['MaDiem', 'MaNganhHang', 'NhomLon']) {
    if (!headers.includes(required)) throw new Error(`Sheet "${SHEET_NAME_NHOM}" thiếu cột bắt buộc "${required}"`);
  }
  const col = {};
  for (const name of ['MaDiem', 'MaNganhHang', 'NhomLon']) col[name] = headers.indexOf(name);

  const rows = [];
  const rowErrors = [];
  const seen = new Set();
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (colIndex) => (colIndex === -1 ? null : resolveCellValue(row.getCell(colIndex).value));
    const str = (v) => (v != null ? String(v).trim() : '');

    const maDiem = str(cell(col.MaDiem));
    const maNganhHang = str(cell(col.MaNganhHang));
    const nhomLon = str(cell(col.NhomLon));
    if (!maDiem && !maNganhHang && !nhomLon) return; // dòng trống bỏ qua

    if ([maDiem, maNganhHang, nhomLon].some(v => EXCEL_ERROR.test(v))) { rowErrors.push(`Sheet "${SHEET_NAME_NHOM}" dòng ${rowNumber}: có công thức bị lỗi`); return; }
    if (!maDiem) { rowErrors.push(`Sheet "${SHEET_NAME_NHOM}" dòng ${rowNumber}: thiếu MaDiem`); return; }
    if (!maNganhHang) { rowErrors.push(`Sheet "${SHEET_NAME_NHOM}" dòng ${rowNumber}: thiếu MaNganhHang`); return; }
    if (!nhomLon) { rowErrors.push(`Sheet "${SHEET_NAME_NHOM}" dòng ${rowNumber}: thiếu NhomLon`); return; }
    const key = `${maDiem}\u0000${maNganhHang}`;
    if (seen.has(key)) { rowErrors.push(`Sheet "${SHEET_NAME_NHOM}" dòng ${rowNumber}: cặp (MaDiem, MaNganhHang) "${maDiem}"/"${maNganhHang}" đã xuất hiện ở dòng khác trong sheet`); return; }
    seen.add(key);

    rows.push({ maDiem, maNganhHang, nhomLon });
  });

  return { rows, rowErrors };
}

// { rows: [...], rowErrors: string[], nhomRows: [...], nhomRowErrors: string[] }
// nhomRows/nhomRowErrors RỖNG nếu file không có sheet "Nhom nganh hang"
// (TUỲ CHỌN — xem parseNhomSheet()).
async function parseAsmTonMinTargetsFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }
  const { rows, rowErrors } = parseSheet(sheet);

  const nhomSheet = workbook.getWorksheet(SHEET_NAME_NHOM);
  let nhomRows = [];
  let nhomRowErrors = [];
  if (nhomSheet) {
    if (nhomSheet.rowCount > MAX_IMPORT_ROWS) {
      throw new Error(`Sheet "${SHEET_NAME_NHOM}" có ${nhomSheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập`);
    }
    ({ rows: nhomRows, rowErrors: nhomRowErrors } = parseNhomSheet(nhomSheet));
  }

  return { rows, rowErrors, nhomRows, nhomRowErrors };
}

function distinctMaDiems(rows) {
  return [...new Set(rows.map(r => r.maDiem))];
}

// distinctMaDiemsFromNhom() — dùng RIÊNG cho nhomRows (field khác tên,
// `maDiem` giống nhau nhưng tách hàm cho rõ ý, mirror distinctMaDiems()).
function distinctMaDiemsFromNhom(nhomRows) {
  return [...new Set(nhomRows.map(r => r.maDiem))];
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

// Dòng nào KHÔNG nhập LaMaCore thì tự điền từ "Danh sách hàng Core" (etl.CoreItemList,
// bản 14.61, yêu cầu người dùng). Danh sách đó khai theo Mã kho nên tra qua các mã STK
// (mới + cũ) của siêu thị; bỏ mã STK cũ nay đã là mã mới của siêu thị khác.
// Trả { autoCoreCount, storesWithoutCoreList } để trang báo lại cho người nhập.
async function fillCoreFromList(pool, rows) {
  const blankRows = rows.filter(r => r.laMaCore === null);
  if (!blankRows.length) return { autoCoreCount: 0, storesWithoutCoreList: [] };

  const mapping = (await pool.request().query('SELECT MaDiem, MaStkCu, MaStkMoi FROM etl.DiemStkMapping WHERE IsActive = 1')).recordset;
  const currentOwner = new Map(mapping.flatMap(m => parseStkList(m.MaStkMoi).map(stk => [stk, m.MaDiem])));
  const maDiemByStk = new Map(); // Mã kho -> [Mã điểm] có trong file
  const maDiems = new Set(blankRows.map(r => r.maDiem));
  for (const m of mapping) {
    if (!maDiems.has(m.MaDiem)) continue;
    const oldStks = parseStkList(m.MaStkCu).filter(stk => !currentOwner.has(stk) || currentOwner.get(stk) === m.MaDiem);
    for (const stk of new Set([...parseStkList(m.MaStkMoi), ...oldStks])) {
      maDiemByStk.set(stk, [...(maDiemByStk.get(stk) || []), m.MaDiem]);
    }
  }

  const coreByMaDiem = new Map();
  for (const c of (await pool.request().query('SELECT MaKho, MaHang FROM etl.CoreItemList')).recordset) {
    for (const maDiem of maDiemByStk.get(c.MaKho.trim()) || []) {
      if (!coreByMaDiem.has(maDiem)) coreByMaDiem.set(maDiem, new Set());
      coreByMaDiem.get(maDiem).add(c.MaHang.trim());
    }
  }

  let autoCoreCount = 0;
  for (const r of blankRows) {
    r.laMaCore = !!coreByMaDiem.get(r.maDiem)?.has(r.maHang);
    if (r.laMaCore) autoCoreCount++;
  }
  return { autoCoreCount, storesWithoutCoreList: [...maDiems].filter(maDiem => !coreByMaDiem.has(maDiem)) };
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
        const values = chunk.map(r => `(${sqlNStr(r.maDiem)}, ${sqlNStr(r.maHang)}, ${sqlNStrOrNull(r.tenChungTPTS)}, ${Number(r.tonMin)}, ${r.ds2026DuKien === null || r.ds2026DuKien === undefined ? 'NULL' : Number(r.ds2026DuKien)}, ${r.laMaCore ? 1 : 0}, ${r.laMaCoreNhapTay === null ? 'NULL' : Number(r.laMaCoreNhapTay)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
        await new sql.Request(tx).query(`
          INSERT INTO etl.AsmTonMinTargets (MaDiem, MaHang, TenChungTPTS, TonMin, DS2026DuKien, LaMaCore, LaMaCoreNhapTay, ImportedBy)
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

// replaceAsmNganhHangNhom() — REPLACE THEO TỪNG MaDiem có trong `nhomRows`
// (ĐỘC LẬP với replaceAsmTonMinTargets() — 2 bảng khác nhau, 2 transaction
// riêng, lỗi 1 bên không rollback bên kia vì route gọi tuần tự, không bọc
// chung 1 transaction). KHÔNG XOÁ gì nếu nhomRows RỖNG (sheet "Nhom nganh
// hang" không có trong file — xem parseAsmTonMinTargetsFile()).
async function replaceAsmNganhHangNhom(pool, nhomRows, importedBy) {
  if (!nhomRows.length) return 0;
  const rowsByMaDiem = new Map();
  for (const r of nhomRows) {
    if (!rowsByMaDiem.has(r.maDiem)) rowsByMaDiem.set(r.maDiem, []);
    rowsByMaDiem.get(r.maDiem).push(r);
  }

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const [maDiem, chunkRows] of rowsByMaDiem) {
      await new sql.Request(tx).input('maDiem', sql.NVarChar(50), maDiem)
        .query('DELETE FROM etl.AsmNganhHangNhom WHERE MaDiem = @maDiem');
      for (let i = 0; i < chunkRows.length; i += INSERT_BATCH_SIZE) {
        const chunk = chunkRows.slice(i, i + INSERT_BATCH_SIZE);
        if (!chunk.length) continue;
        const values = chunk.map(r => `(${sqlNStr(r.maDiem)}, ${sqlNStr(r.maNganhHang)}, ${sqlNStr(r.nhomLon)}, ${importedBy ? sqlNStr(importedBy) : 'NULL'})`).join(',\n');
        await new sql.Request(tx).query(`
          INSERT INTO etl.AsmNganhHangNhom (MaDiem, MaNganhHang, NhomLon, ImportedBy)
          VALUES ${values};
        `);
      }
    }
    await tx.commit();
    return nhomRows.length;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// ---- File mẫu + xuất dữ liệu hiện có — 2 SHEET (bản mới, 19/12/2026):
// "Ton min ASM" (6 cột — 2 cột MỚI DS2026DuKien/LaMaCore) + "Nhom nganh
// hang" (MỚI HOÀN TOÀN). Mirror đúng tinh thần "1 file nhiều sheet, 1 nút
// nhập/xuất" đã làm cho BRG Weekly Post (SKU + Trọng số siêu thị).
async function buildWorkbook(dataRows, nhomRows = []) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(SHEET_NAME);
  const headerRow = sheet.addRow(['MaDiem', 'MaHang', 'TenChungTPTS', 'TonMin', 'DS2026DuKien', 'LaMaCore']);
  headerRow.font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((col) => { col.width = 22; });

  const nhomSheet = workbook.addWorksheet(SHEET_NAME_NHOM);
  const nhomHeaderRow = nhomSheet.addRow(['MaDiem', 'MaNganhHang', 'NhomLon']);
  nhomHeaderRow.font = { bold: true };
  for (const row of nhomRows) nhomSheet.addRow(row);
  nhomSheet.columns.forEach((col) => { col.width = 22; });

  return workbook.xlsx.writeBuffer();
}

function buildAsmTonMinTargetsTemplate() {
  return buildWorkbook(
    [['001', 'SKU0001', 'Tên chung TPTS ví dụ - XOÁ dòng này trước khi nhập', 10, 2800000, 1]],
    [['001', '1001', 'Tươi sống - XOÁ dòng này trước khi nhập']]
  );
}

function buildAsmTonMinTargetsExport(rows, nhomRows = []) {
  return buildWorkbook(
    rows.map(r => [r.maDiem, r.maHang, r.tenChungTPTS || '', r.tonMin, r.ds2026DuKien, r.laMaCoreNhapTay === null ? null : Number(r.laMaCoreNhapTay)]),
    nhomRows.map(r => [r.maDiem, r.maNganhHang, r.nhomLon])
  );
}

module.exports = {
  parseAsmTonMinTargetsFile, fillCoreFromList, replaceAsmTonMinTargets, replaceAsmNganhHangNhom,
  distinctMaDiems, distinctMaDiemsFromNhom, rejectKhoMaDiems,
  buildAsmTonMinTargetsTemplate, buildAsmTonMinTargetsExport
};
