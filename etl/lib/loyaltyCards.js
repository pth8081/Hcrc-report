// lib/loyaltyCards.js — Danh sách thẻ của chương trình tích điểm chỉ áp dụng cho một số khách (bản 15.4, bc-tich-diem.md mục 1.10).
// Bảng dwh.LoyaltyProgramCards: mỗi dòng là 1 thẻ trong 1 khoảng ngày. TuNgay NULL = từ đầu chương trình; DenNgay NULL = đang áp dụng.
// Thêm, bỏ thẻ hay đổi % giữa chương trình chỉ có hiệu lực từ ngày đổi, nên khoảng cũ được đóng lại chứ không xoá.
const ExcelJS = require('exceljs');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { missingColumns } = require('./importPlan');
const { addDays, isVoucher, normalizeCardId, normalizeVoucher } = require('./loyaltyCalc');

const MAX_IMPORT_ROWS = 50000;
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;
// Phần riêng của từng thẻ: % với chương trình tích điểm, mệnh giá với chương trình voucher.
const PERCENT = { field: 'phanTram', column: 'PhanTram' };
const VOUCHER = { field: 'menhGia', column: 'MenhGia' };
const ownOf = (program) => (isVoucher(program) ? VOUCHER : PERCENT);
const LOOKUP_BATCH = 1000;
const WRITE_BATCH = 500;

const toText = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && !(v instanceof Date)) return toText(v.result ?? v.text ?? (v.richText || []).map(t => t.text).join(''));
  return String(v).trim();
};

/** Mệnh giá gõ kiểu "50000", "50.000" hoặc "50,000". Ô Excel là số thì giữ nguyên số. */
function readMoney(input) {
  const raw = input && typeof input === 'object' && 'result' in input ? input.result : input;
  if (typeof raw === 'number') return raw;
  const text = toText(raw).replace(/\s*(đ|đồng|vnd)$/i, '');
  return /^\d{1,3}([.,]\d{3})+$/.test(text) ? Number(text.replace(/[.,]/g, '')) : Number(text);
}

/** { maThe, phanTram, menhGia } hoặc { error }. phanTram, menhGia null = theo điều kiện chung của chương trình. Ô Excel định dạng % (0,07) thì isPercentCell = true. */
function buildCard({ maThe, phanTram, menhGia, isPercentCell = false }, program) {
  const code = normalizeCardId(toText(maThe));
  if (!code) return { error: 'thiếu mã thẻ' };
  if (!/^[0-9A-Z._-]{1,20}$/.test(code)) return { error: `mã thẻ "${code.slice(0, 30)}" không đúng: chỉ gồm chữ không dấu và số, tối đa 20 ký tự` };
  if (isVoucher(program)) {
    if (!toText(menhGia)) return { maThe: code, phanTram: null, menhGia: null };
    try { return { maThe: code, phanTram: null, menhGia: normalizeVoucher(readMoney(menhGia), `thẻ ${code}`) }; } catch (err) { return { error: err.message.replace(/\.$/, '') }; }
  }
  const text = toText(phanTram).replace(',', '.').replace(/\s*%$/, '');
  if (!text) return { maThe: code, phanTram: null, menhGia: null };
  const value = Math.round(Number(text) * (isPercentCell ? 100 : 1) * 10000) / 10000;
  if (!(value > 0 && value <= 100) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) return { error: `thẻ ${code}: % "${toText(phanTram)}" phải lớn hơn 0, không quá 100, tối đa 2 số lẻ` };
  if (program.phanTramDsmart !== null && value <= program.phanTramDsmart) return { error: `thẻ ${code}: ${value}% phải lớn hơn % DSMART đang tự tích (${program.phanTramDsmart}%)` };
  return { maThe: code, phanTram: value, menhGia: null };
}

async function parseCardsFile(buffer, program) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('File không có sheet nào');
  if (sheet.rowCount > MAX_IMPORT_ROWS + 1) throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng mỗi lượt nhập`);
  const col = {};
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => { col[toText(cell.value)] = colNumber; });
  if (!col.MaThe) throw new Error('File thiếu cột bắt buộc "MaThe"');
  const own = ownOf(program);
  const other = own === VOUCHER ? PERCENT : VOUCHER;
  if (!col[own.column] && col[other.column]) throw new Error(`Chương trình ${own === VOUCHER ? 'tặng voucher' : 'tích điểm %'} dùng cột "${own.column}", file đang có cột "${other.column}". Tải lại file mẫu`);
  const COLUMNS = ['MaThe', own.column];

  const rows = [];
  const rowErrors = [];
  sheet.eachRow((line, rowNumber) => {
    if (rowNumber === 1) return;
    const cell = (name) => (col[name] ? line.getCell(col[name]) : null);
    const value = (name) => (cell(name) ? cell(name).value : null);
    if (COLUMNS.every(name => toText(value(name)) === '')) return;
    const broken = COLUMNS.find(name => value(name) && (value(name).error || (value(name).result && value(name).result.error)));
    if (broken) { rowErrors.push(`Dòng ${rowNumber}: ô ${broken} đang lỗi công thức`); return; }
    const isPercentCell = own === PERCENT && col.PhanTram ? typeof (value('PhanTram')?.result ?? value('PhanTram')) === 'number' && /%/.test(cell('PhanTram').numFmt || '') : false;
    const card = buildCard({ maThe: value('MaThe'), [own.field]: value(own.column), isPercentCell }, program);
    if (card.error) rowErrors.push(`Dòng ${rowNumber}: ${card.error}`);
    else rows.push({ rowNumber, ...card });
  });
  return { rows, rowErrors, missing: missingColumns({ [own.field]: own.column }, () => !!col[own.column]) };
}

const chunk = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, (i + 1) * size));

/** Các mã thẻ không có trong danh mục thẻ của DSMART (bảng CSCARD). Chỉ đọc. */
async function findUnknownCards(srcPool, cards) {
  const known = new Set();
  for (const batch of chunk(cards, LOOKUP_BATCH)) {
    const request = srcPool.request();
    const names = batch.map((c, i) => { request.input(`c${i}`, sql.VarChar(20), c); return `@c${i}`; });
    const { recordset } = await request.query(`SELECT DISTINCT RTRIM(CARD_ID) AS CardId FROM dbo.CSCARD WITH (NOLOCK) WHERE CARD_ID IN (${names.join(', ')})`);
    recordset.forEach(r => known.add(normalizeCardId(r.CardId)));
  }
  return cards.filter(c => !known.has(c));
}

/** Thẻ đang áp dụng của 1 chương trình: [{ id, maThe, phanTram, menhGia, tuNgay }]. */
async function listCards(pool, programId) {
  const { recordset } = await pool.request().input('id', sql.Int, programId).query(`
    SELECT Id AS id, CardId AS maThe, PhanTram AS phanTram, MenhGia AS menhGia, CONVERT(CHAR(10), TuNgay, 120) AS tuNgay
    FROM dwh.LoyaltyProgramCards WHERE ProgramId = @id AND DenNgay IS NULL ORDER BY CardId`);
  return recordset.map(r => ({ ...r, phanTram: r.phanTram === null ? null : Number(r.phanTram) }));
}

/** Gắn program.cards = Map mã thẻ -> [{ tu, den, phanTram, menhGia }] cho các chương trình theo danh sách. */
async function attachCards(pool, programs) {
  for (const p of programs) {
    if (!p.theoDanhSach) continue;
    const { recordset } = await pool.request().input('id', sql.Int, p.id)
      .query('SELECT CardId, PhanTram, MenhGia, CONVERT(CHAR(10), TuNgay, 120) AS Tu, CONVERT(CHAR(10), DenNgay, 120) AS Den FROM dwh.LoyaltyProgramCards WHERE ProgramId = @id');
    p.cards = new Map();
    for (const r of recordset) {
      const key = normalizeCardId(r.CardId);
      if (!p.cards.has(key)) p.cards.set(key, []);
      p.cards.get(key).push({ tu: r.Tu, den: r.Den, phanTram: r.PhanTram === null ? null : Number(r.PhanTram), menhGia: r.MenhGia });
    }
  }
  return programs;
}

/**
 * Ghi thay đổi. upserts: [{ maThe, phanTram, menhGia }] có hiệu lực từ ngày `from`; removes: [mã thẻ] thôi áp dụng từ ngày `removeFrom`. Ngày null = từ đầu chương trình.
 * Tăng PhienBan để job tính lại. Trả false khi chương trình vừa bị người khác sửa hoặc xoá.
 */
async function saveCards(pool, program, { upserts = [], removes = [], from, removeFrom }) {
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const locked = await new sql.Request(tx).input('id', sql.Int, program.id).input('v', sql.Int, program.phienBan)
      .query('UPDATE dwh.LoyaltyPrograms WITH (UPDLOCK) SET PhienBan = PhienBan + 1, GhiDiem = 0, GhiDiemLyDo = CASE WHEN GhiDiem = 1 THEN N\'MKT sửa danh sách thẻ\' ELSE GhiDiemLyDo END WHERE Id = @id AND PhienBan = @v');
    if (!locked.rowsAffected[0]) { await tx.rollback(); return false; }
    await new sql.Request(tx).batch('CREATE TABLE #the (CardId VARCHAR(20) COLLATE DATABASE_DEFAULT NOT NULL PRIMARY KEY, PhanTram DECIMAL(5,2) NULL, MenhGia INT NULL, Bo BIT NOT NULL)');
    const all = [...upserts.map(c => ({ ...c, bo: 0 })), ...removes.map(maThe => ({ maThe, phanTram: null, menhGia: null, bo: 1 }))];
    for (const batch of chunk(all, WRITE_BATCH)) {
      const request = new sql.Request(tx);
      const values = batch.map((c, i) => {
        request.input(`c${i}`, sql.VarChar(20), c.maThe).input(`p${i}`, sql.Decimal(5, 2), c.phanTram).input(`m${i}`, sql.Int, c.menhGia ?? null);
        return `(@c${i}, @p${i}, @m${i}, ${c.bo})`;
      });
      await request.query(`INSERT INTO #the (CardId, PhanTram, MenhGia, Bo) VALUES ${values.join(', ')}`);
    }
    const run = (text, bo, day) => new sql.Request(tx).input('id', sql.Int, program.id).input('bo', sql.Bit, bo).input('from', sql.Date, day).input('before', sql.Date, day && addDays(day, -1)).query(text);
    for (const [bo, day] of [[0, from], [1, removeFrom]]) {
      await run('DELETE c FROM dwh.LoyaltyProgramCards c JOIN #the t ON t.CardId = c.CardId AND t.Bo = @bo WHERE c.ProgramId = @id AND (@from IS NULL OR c.TuNgay >= @from)', bo, day);
      if (day) await run('UPDATE c SET DenNgay = @before FROM dwh.LoyaltyProgramCards c JOIN #the t ON t.CardId = c.CardId AND t.Bo = @bo WHERE c.ProgramId = @id AND (c.DenNgay IS NULL OR c.DenNgay >= @from)', bo, day);
    }
    await run('INSERT INTO dwh.LoyaltyProgramCards (ProgramId, CardId, PhanTram, MenhGia, TuNgay) SELECT @id, CardId, PhanTram, MenhGia, @from FROM #the WHERE Bo = 0', 0, from);
    await new sql.Request(tx).batch('DROP TABLE #the');
    await tx.commit();
    return true;
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

async function buildWorkbook(rows, program) {
  const own = ownOf(program);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Danh sach the');
  sheet.columns = [{ header: 'MaThe', key: 'maThe', width: 20, style: { numFmt: '@' } }, { header: own.column, key: own.field, width: 12 }];
  sheet.getRow(1).font = { bold: true };
  sheet.addRows(rows);
  return workbook.xlsx.writeBuffer();
}
const buildCardsTemplate = (program) => buildWorkbook([{ maThe: 'VIDU0000001' }, { maThe: 'VIDU0000002', phanTram: 7, menhGia: 200000 }], program);

module.exports = { MAX_IMPORT_ROWS, ownOf, buildCard, parseCardsFile, findUnknownCards, listCards, attachCards, saveCards, buildCardsTemplate, buildCardsExport: buildWorkbook };
