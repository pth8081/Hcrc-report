// lib/importPlan.js — Quy tắc CHUNG cho mọi trang nhập file (bản 14.62, yêu cầu người dùng):
//  1. Mặc định: dòng trùng khoá thì cập nhật, dòng mới thì thêm, dòng không có trong file giữ nguyên.
//  2. File thiếu hẳn 1 cột: giữ giá trị cũ của cột đó. Có cột mà ô để trống: xoá giá trị cũ.
//  3. Chọn "Thay toàn bộ": luôn hỏi lại (kèm danh sách dòng sẽ xoá), đồng ý rồi mới xoá dòng cũ
//     không có trong file, trong đúng phạm vi mà route truyền vào.
const crypto = require('crypto');

const norm = (v) => (v === null || v === undefined ? '' : String(v).trim());

// So giá trị trong file với giá trị trong CSDL (CSDL đã làm tròn theo số lẻ của cột).
function sameValue(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (x === y) return true;
  if (!x || !y || (typeof a !== 'number' && typeof b !== 'number')) return false;
  const size = Math.abs(Number(y));
  return Math.abs(Number(x) - Number(y)) <= (size >= 100 ? 0.00501 : size >= 1 ? 0.000501 : 0.00000051);
}

// Khoá so trùng: không phân biệt hoa/thường + khoảng trắng cuối, giống cách SQL Server so chuỗi.
const makeKey = (...parts) => parts.map(p => norm(p).toUpperCase()).join('\u0000');

/**
 * rows: dòng đọc từ file. existing: dòng đang có (cùng tên trường, thêm `id`), gồm MỌI dòng có thể
 * trùng khoá. fields: trường cần so để biết dòng có đổi hay không. missing: [{ field, label }] cột file
 * không có -> chép giá trị cũ vào `rows` (sửa tại chỗ). keepBlank: trường để trống nghĩa là giữ giá trị cũ.
 * inReplaceScope: khi "Thay toàn bộ" thì chỉ xoá dòng cũ thoả điều kiện này.
 */
function planImport({ rows, existing, keyOf, fields, missing = [], keepBlank = [], replaceAll = false, inReplaceScope = () => true }) {
  const byKey = new Map(existing.map(e => [keyOf(e), e]));
  const plan = { inserted: 0, updated: 0, unchanged: 0, fileCount: rows.length, matched: [], insertedRows: [], toDelete: [], replaceAll, missingColumns: missing.map(m => m.label) };
  const fileKeys = new Set();
  for (const row of rows) {
    const key = keyOf(row);
    fileKeys.add(key);
    const old = byKey.get(key);
    if (!old) { plan.inserted++; plan.insertedRows.push(row); continue; }
    plan.matched.push(old);
    for (const { field } of missing) row[field] = old[field];
    for (const f of keepBlank) if (norm(row[f]) === '') row[f] = old[f];
    if (fields.every(f => sameValue(row[f], old[f]))) plan.unchanged++;
    else plan.updated++;
  }
  const scoped = existing.filter(inReplaceScope);
  plan.existingCount = scoped.length;
  plan.notInFile = existing.filter(e => !fileKeys.has(keyOf(e)));
  // Sheet không có dòng nào thì không thay gì (tránh xoá sạch vì lỡ nộp file trống).
  if (replaceAll && rows.length) plan.toDelete = scoped.filter(e => !fileKeys.has(keyOf(e)));
  plan.deleted = plan.toDelete.length;
  return plan;
}

// Lỗi trong nội dung file làm cả file không được nhập: server.js trả 400 kèm danh sách rowErrors.
const MAX_LISTED_CONFLICTS = 100;
function importConflictError(conflicts, rowErrors = []) {
  const more = conflicts.length > MAX_LISTED_CONFLICTS ? [`... và ${conflicts.length - MAX_LISTED_CONFLICTS} trường hợp nữa`] : [];
  return Object.assign(new Error(`Chưa nhập gì: có ${conflicts.length} dòng khai trùng nhưng nội dung khác nhau, không biết dòng nào đúng. Giữ lại 1 dòng cho mỗi trường hợp dưới đây rồi nhập lại.`),
    { isImportConflict: true, rowErrors: [...conflicts.slice(0, MAX_LISTED_CONFLICTS), ...more, ...rowErrors] });
}

// Các giá trị khác nhau giữa 2 dòng, vd "10 và 99". Bỏ qua rowNumber; chữ hoa/thường coi là giống nhau như CSDL.
function rowDifferences(a, b) {
  const text = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : norm(v));
  const values = ({ rowNumber, targets, ...rest }) => ({ ...rest, ...targets });
  const [x, y] = [values(a), values(b)];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])]
    .filter(f => text(x[f]).toUpperCase() !== text(y[f]).toUpperCase() && !sameValue(x[f], y[f]))
    .map(f => `${text(x[f]) || 'trống'} và ${text(y[f]) || 'trống'}`);
}

// Câu báo "2 dòng giống hệt nhau, đã bỏ bớt 1". Nằm chung danh sách rowErrors để người nhập thấy, nhưng không phải lỗi
// nên không chặn "Thay toàn bộ" (replaceBlockedByErrors).
const IDENTICAL_ROW_SUFFIX = ', bỏ bớt 1 dòng';
const identicalRowNote = (text) => text + IDENTICAL_ROW_SUFFIX;

// Dòng trùng khoá trong CHÍNH file (kể cả chỉ khác hoa/thường, CSDL coi là một): CSDL chỉ lưu được 1. Giống hệt nhau thì
// bỏ dòng sau và báo vào rowErrors; khác nhau thì báo lỗi, không nhập cả file (quy tắc C4).
function dropDuplicateRows(rows, keyOf, describe, rowErrors, onConflict = null) {
  const seen = new Map();
  const conflicts = [];
  const at = (row) => (row.rowNumber ? `dòng ${row.rowNumber}` : 'dòng khác');
  const kept = rows.filter(row => {
    const key = keyOf(row);
    const first = seen.get(key);
    if (!first) { seen.set(key, row); return true; }
    const diffs = rowDifferences(first, row);
    if (diffs.length) (onConflict || (text => conflicts.push(text)))(`${describe(row)}: ${at(first)} và ${at(row)} khác nhau (${diffs.join('; ')})`);
    else rowErrors.push(identicalRowNote(`${describe(row)}: ${at(row)} giống hệt ${at(first)}`));
    return false;
  });
  if (conflicts.length) throw importConflictError(conflicts, rowErrors);
  return kept;
}

/**
 * Trang mà mỗi khoá chỉ có 1 số (chỉ tiêu, ngưỡng, danh mục): 2 dòng cùng khoá khác nội dung thì hỏi người nhập (quy tắc C4, bản 14.81).
 * Đồng ý loại trừ: giữ dòng đầu, dòng bị bỏ được báo trong rowErrors. Không đồng ý: huỷ để sửa file, vì không lưu được cả 2 số.
 * Route gọi question() sau khi đã kiểm tra xong các lỗi khác; khác null thì trả thẳng cho trang.
 */
function duplicateChecker(body) {
  const isExcluding = !!body && body.dropDuplicates === 'true';
  const conflicts = [];
  const report = (text, rowErrors) => {
    if (isExcluding) rowErrors.push(`${text}, giữ dòng đầu${IDENTICAL_ROW_SUFFIX}`);
    else conflicts.push(text);
  };
  return {
    report,
    drop: (rows, keyOf, describe, rowErrors) => dropDuplicateRows(rows, keyOf, describe, rowErrors, text => report(text, rowErrors)),
    question: () => (conflicts.length ? duplicateQuestion(conflicts, { canImportAll: false }) : null)
  };
}

const MAX_LISTED_QUESTION = 100;
const duplicateQuestion = (conflicts, { canImportAll }) => ({
  needsConfirm: 'duplicates', canImportAll, count: conflicts.length,
  items: conflicts.length > MAX_LISTED_QUESTION ? [...conflicts.slice(0, MAX_LISTED_QUESTION), `... và ${conflicts.length - MAX_LISTED_QUESTION} trường hợp nữa`] : conflicts
});

/**
 * parts: [{ label, plan, describe(row) }]. Trả null nếu được ghi luôn; ngược lại trả nội dung để
 * trang hiện hộp hỏi lại. Trình duyệt gửi lại đúng `confirmToken`; nếu trong lúc chờ mà danh sách
 * sẽ xoá thay đổi thì mã không khớp nữa và hỏi lại.
 */
const SAMPLE_SIZE = 20;
function askReplaceConfirm(body, parts) {
  if (!wantsReplaceAll(body)) return null;
  const active = parts.filter(p => p.plan.fileCount);
  const token = crypto.createHash('sha1')
    .update(JSON.stringify(active.map(p => [p.label, p.plan.fileCount, p.plan.toDelete.map(r => r.id).sort()]))).digest('hex');
  if (body.confirmToken === token) return null;
  return {
    needsConfirm: 'replace',
    confirmToken: token,
    parts: active.map(({ label, plan, describe }) => ({
      label, existingCount: plan.existingCount, fileCount: plan.fileCount, deleteCount: plan.deleted,
      sample: plan.toDelete.slice(0, SAMPLE_SIZE).map(describe)
    }))
  };
}

const wantsReplaceAll = (body) => !!body && body.replaceAll === 'true';

// File còn dòng lỗi thì không cho "Thay toàn bộ": dòng cũ ứng với dòng lỗi sẽ bị xoá oan.
function replaceBlockedByErrors(body, rowErrors) {
  const errorCount = rowErrors.filter(e => !e.endsWith(IDENTICAL_ROW_SUFFIX)).length;
  if (!wantsReplaceAll(body) || !errorCount) return null;
  return {
    error: `File còn ${errorCount} dòng lỗi nên chưa thay toàn bộ được, chưa có gì thay đổi. Sửa các dòng này rồi nhập lại, hoặc bỏ chọn "Thay toàn bộ" để chỉ nhập các dòng đúng.`,
    rowErrors
  };
}

// Số liệu trả về cho trang hiện kết quả.
const planSummary = ({ inserted, updated, unchanged, deleted, replaceAll, missingColumns }) => (
  { inserted, updated, unchanged, deleted, replaceAll, missingColumns }
);

// columns: { tên trường: tên cột }. Trả các cột mà file không có.
const missingColumns = (columns, hasColumn) => Object.entries(columns)
  .filter(([field]) => !hasColumn(field)).map(([field, label]) => ({ field, label }));

const planText = (plan) => `cập nhật ${plan.updated}, thêm mới ${plan.inserted}, không đổi ${plan.unchanged} dòng`
  + (plan.replaceAll ? `, xoá ${plan.deleted} dòng cũ (thay toàn bộ)` : '');

// newRequest: () => Request (của pool hoặc transaction). table là hằng số trong code, không lấy từ ngoài.
async function deleteByIds(newRequest, table, rows) {
  const ids = rows.map(r => Number(r.id));
  for (let i = 0; i < ids.length; i += 1000) {
    await newRequest().query(`DELETE FROM ${table} WHERE Id IN (${ids.slice(i, i + 1000).join(',')})`);
  }
}

module.exports = {
  planImport, missingColumns, dropDuplicateRows, duplicateChecker, duplicateQuestion, importConflictError, identicalRowNote, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, deleteByIds, makeKey, sameValue
};
