// lib/closedStoresImport.js — File Excel và ghi dữ liệu trang "Cửa hàng đóng cửa" (etl.ClosedStores, bản 14.71).
// Khoá là MÃ KHO (STK_ID), không phải mã điểm: mã điểm được cửa hàng mới dùng lại, mã kho thì không.
// Nơi dùng: rp-server/lib/closedStores.js.
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { missingColumns } = require('./importPlan');
const { normalizeLoaiChuoi, parseStkList } = require('./diemStkMappingImport');

const MAX_IMPORT_ROWS = 5000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
const COLUMNS = ['MaKho', 'TenCuaHang', 'LoaiChuoi', 'NgayDongCua'];

const toText = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && !(v instanceof Date)) return toText(v.result ?? v.text ?? (v.richText || []).map(t => t.text).join(''));
  return String(v).trim();
};

// Chặn năm gõ nhầm (ô ngày gõ "2026" thành năm 1905, 2062 thay cho 2026): cửa hàng sẽ bị coi sai là đã đóng hoặc chưa đóng.
const maxYear = () => new Date().getUTCFullYear() + 2;

// Nhận ô kiểu ngày của Excel, "15/05/2026", "15.05.2026" hoặc "2026-05-15". Trả "YYYY-MM-DD", null nếu không đọc được.
function parseDate(value) {
  const raw = value && value.result instanceof Date ? value.result : value;
  if (raw instanceof Date && Number.isNaN(raw.getTime())) return null;
  const text = raw instanceof Date ? raw.toISOString().slice(0, 10) : toText(raw);
  const vn = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!vn && !iso) return null;
  const [y, m, d] = (iso ? [iso[1], iso[2], iso[3]] : [vn[3], vn[2], vn[1]]).map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 2000 || y > maxYear() || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

// 1 ô ghi nhiều mã kho cách nhau bằng dấu phẩy, như trang "Ánh xạ Điểm - STK_ID". Trả { codes } hoặc { error }.
function parseKhoCodes(value) {
  const raw = value && typeof value === 'object' ? value.result ?? value : value;
  // Excel tiếng Việt coi dấu phẩy là dấu thập phân: gõ "12171,12172" vào ô thường thành số 12171.12172.
  if (typeof raw === 'number' && !Number.isInteger(raw)) {
    return { error: `Mã kho đang bị Excel hiểu là số lẻ ${raw}, đổi ô sang kiểu Text rồi gõ lại` };
  }
  const codes = [];
  const seen = new Set();
  for (const code of parseStkList(toText(value).replace(/[;，\r\n]+/g, ','))) {
    if (/^\d+\.\d+$/.test(code)) return { error: `Mã kho "${code}" không hợp lệ, nhiều mã kho thì cách nhau bằng dấu phẩy, không phải dấu chấm` };
    if (/\s/.test(code)) return { error: `Mã kho "${code}" không hợp lệ, nhiều mã kho thì cách nhau bằng dấu phẩy` };
    if (code.length > 50) return { error: `Mã kho "${code}" dài quá 50 ký tự` };
    if (!seen.has(code.toUpperCase())) { seen.add(code.toUpperCase()); codes.push(code); }
  }
  return codes.length ? { codes } : { error: 'thiếu Mã kho' };
}

// Dùng chung cho file Excel và form nhập tay. Trả { rows } (mỗi mã kho 1 dòng, cùng tên, chuỗi, ngày) hoặc { error }.
function buildClosedStoreRows({ maKho, tenCuaHang, loaiChuoi, ngayDongCua }) {
  const { codes, error } = parseKhoCodes(maKho);
  if (error) return { error };
  const chain = normalizeLoaiChuoi(toText(loaiChuoi));
  if (chain.error) return { error: chain.error };
  const date = parseDate(ngayDongCua);
  if (!date) {
    const shown = ngayDongCua instanceof Date && !Number.isNaN(ngayDongCua.getTime()) ? ngayDongCua.toISOString().slice(0, 10) : toText(ngayDongCua);
    return { error: `Ngày đóng cửa "${shown}" không hợp lệ, nhập dạng 15/05/2026, năm từ 2000 tới ${maxYear()}` };
  }
  const ten = toText(tenCuaHang).slice(0, 200) || null;
  return { rows: codes.map(code => ({ maKho: code, tenCuaHang: ten, loaiChuoi: chain.value, ngayDongCua: date })) };
}

async function parseClosedStoresFile(buffer) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS) throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng mỗi lượt nhập`);

  const col = {};
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => { col[toText(cell.value)] = colNumber; });
  for (const name of ['MaKho', 'NgayDongCua']) if (!col[name]) throw new Error(`File thiếu cột bắt buộc "${name}"`);

  const rows = [];
  const rowErrors = [];
  sheet.eachRow((line, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (name) => (col[name] ? line.getCell(col[name]).value : null);
    if (COLUMNS.every(name => toText(cell(name)) === '')) return;
    const broken = COLUMNS.find(name => cell(name) && (cell(name).error || (cell(name).result && cell(name).result.error)));
    if (broken) { rowErrors.push(`Dòng ${rowNumber}: ô ${broken} đang lỗi công thức`); return; }
    const { rows: built, error } = buildClosedStoreRows({
      maKho: cell('MaKho'), tenCuaHang: cell('TenCuaHang'), loaiChuoi: cell('LoaiChuoi'), ngayDongCua: cell('NgayDongCua')
    });
    if (error) rowErrors.push(`Dòng ${rowNumber}: ${error}`);
    else rows.push(...built.map(row => ({ rowNumber, ...row })));
  });
  return { rows, rowErrors, missing: missingColumns({ tenCuaHang: 'TenCuaHang', loaiChuoi: 'LoaiChuoi' }, (field) => !!col[field === 'loaiChuoi' ? 'LoaiChuoi' : 'TenCuaHang']) };
}

// Ghi các dòng (dòng đang khoá vẫn giữ khoá), xoá toDelete khi "Thay toàn bộ". Lỗi giữa chừng thì không ghi gì.
async function saveClosedStores(pool, rows, importedBy, toDelete = []) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const r of rows) {
      await new sql.Request(tx)
        .input('maKho', sql.NVarChar(50), r.maKho)
        .input('ten', sql.NVarChar(200), r.tenCuaHang)
        .input('chuoi', sql.NVarChar(20), r.loaiChuoi)
        .input('ngay', sql.Date, r.ngayDongCua)
        .input('by', sql.NVarChar(50), importedBy)
        .query(`
          UPDATE etl.ClosedStores WITH (UPDLOCK, HOLDLOCK)
          SET TenCuaHang = @ten, LoaiChuoi = @chuoi, NgayDongCua = @ngay, ImportedAt = SYSUTCDATETIME(), ImportedBy = @by
          WHERE MaKho = @maKho;
          IF @@ROWCOUNT = 0
            INSERT INTO etl.ClosedStores (MaKho, TenCuaHang, LoaiChuoi, NgayDongCua, ImportedBy) VALUES (@maKho, @ten, @chuoi, @ngay, @by);
        `);
    }
    for (const old of toDelete) {
      await new sql.Request(tx).input('id', sql.Int, old.id).query('DELETE FROM etl.ClosedStores WHERE Id = @id');
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// Mã kho đang nằm ở đâu trong "Ánh xạ Điểm - STK_ID", để người khai biết số bill và chỉ tiêu có lấy được không.
function describeMapping(maKho, mappingRows) {
  const has = (list) => parseStkList(list).includes(maKho);
  const byActive = [...mappingRows].sort((a, b) => Number(b.IsActive) - Number(a.IsActive));
  const current = byActive.find(m => has(m.MaStkMoi));
  const owner = current || byActive.find(m => has(m.MaStkCu));
  if (!owner) return null;
  return { maDiem: owner.MaDiem, tenSieuThi: owner.TenSieuThi, isCurrent: !!current, isActive: !!owner.IsActive };
}

async function buildWorkbook(dataRows) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Cua hang dong cua');
  sheet.addRow(COLUMNS).font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((c) => { c.width = 26; });
  sheet.getColumn(1).numFmt = '@';
  sheet.getColumn(4).numFmt = 'dd/mm/yyyy';
  return workbook.xlsx.writeBuffer();
}

const buildClosedStoresTemplate = () => buildWorkbook([
  ['VIDU01,VIDU02', 'Tên cửa hàng ví dụ, XOÁ 2 dòng này trước khi nhập', 'MART', new Date(Date.UTC(2026, 4, 15))],
  ['VIDU03', 'Cửa hàng ví dụ 2', 'MINIMART', new Date(Date.UTC(2026, 7, 31))]
]);
const buildClosedStoresExport = (rows) => buildWorkbook(rows.map(r => [r.maKho, r.tenCuaHang || '', r.loaiChuoi || '', new Date(`${r.ngayDongCua}T00:00:00Z`)]));

module.exports = {
  parseClosedStoresFile, buildClosedStoreRows, saveClosedStores, describeMapping, buildClosedStoresTemplate, buildClosedStoresExport
};
