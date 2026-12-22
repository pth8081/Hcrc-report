// lib/priceConflict.js — Cùng mã hàng, cùng 1 siêu thị mà khai 2 giá khác nhau thì báo lỗi, không nhập cả file
// (quy tắc C4, người dùng chốt 22/12/2026). Cùng mã ở siêu thị khác nhau thì giá khác nhau là hợp lệ.
const { sameValue } = require('./importPlan');

// Giá đúng như sẽ ghi vào CSDL: số gõ dạng chữ thành số, trống hoặc không phải số thành null.
const toPrice = (v) => (v === null || v === undefined || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

// So từng loại giá. Ô để trống không phải là 1 giá nên không tính là khác.
// labels: { tên trường: tên cột }. Trả [{ label, a, b }] các giá khác nhau.
function priceDifferences(rowA, rowB, labels) {
  return Object.entries(labels)
    .map(([f, label]) => ({ label, a: toPrice(rowA[f]), b: toPrice(rowB[f]) }))
    .filter(({ a, b }) => a !== null && b !== null && !sameValue(a, b));
}

const money = (v) => v.toLocaleString('vi-VN');
const describeDifferences = (diffs) => diffs.map(d => `${d.label} ${money(d.a)} và ${money(d.b)}`).join('; ');

/**
 * rows: dòng trong file. oldRows: dòng đã lưu sẽ còn lại sau khi nhập (chỉ báo khi đụng với dòng trong file).
 * storesOf(row) -> mảng Mã Điểm mà dòng đó áp dụng. nameOf(row) -> chữ chỉ ra dòng nào.
 * Trả mảng câu lỗi, mỗi cặp dòng 1 câu.
 */
const SAMPLE_STORES = 5;
function findPriceConflicts({ rows, oldRows = [], storesOf, labels, nameOf }) {
  const byMaHang = new Map();
  const add = (row, isOld) => {
    const key = String(row.maHang).trim().toUpperCase();
    if (!byMaHang.has(key)) byMaHang.set(key, []);
    byMaHang.get(key).push({ row, isOld });
  };
  rows.forEach(r => add(r, false));
  oldRows.forEach(r => add(r, true));

  const errors = [];
  for (const list of byMaHang.values()) {
    if (list.length < 2) continue;
    const stores = list.map(x => new Set(storesOf(x.row)));
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (list[i].isOld && list[j].isOld) continue;
        const diffs = priceDifferences(list[i].row, list[j].row, labels);
        if (!diffs.length) continue;
        const shared = [...stores[i]].filter(s => stores[j].has(s)).sort();
        if (!shared.length) continue;
        const where = shared.slice(0, SAMPLE_STORES).join(', ') + (shared.length > SAMPLE_STORES ? `... (${shared.length} siêu thị)` : '');
        errors.push(`Mã hàng "${list[i].row.maHang}": ${nameOf(list[i].row, list[i].isOld)} và ${nameOf(list[j].row, list[j].isOld)} cùng áp dụng cho siêu thị ${where} nhưng khác giá (${describeDifferences(diffs)})`);
      }
    }
  }
  return errors;
}

// Nội dung trả về khi có lỗi 2 giá. Trang nhập file hiện `error` rồi liệt kê rowErrors.
const MAX_LISTED = 100;
function priceConflictResponse(conflicts, rowErrors = []) {
  if (!conflicts.length) return null;
  const more = conflicts.length > MAX_LISTED ? [`... và ${conflicts.length - MAX_LISTED} trường hợp nữa`] : [];
  return {
    error: `Chưa nhập gì: có ${conflicts.length} trường hợp cùng mã hàng, cùng siêu thị mà 2 giá khác nhau. Mỗi mã ở 1 siêu thị chỉ được 1 giá, sửa các dòng dưới đây rồi nhập lại.`,
    rowErrors: [...conflicts.slice(0, MAX_LISTED), ...more, ...rowErrors]
  };
}

module.exports = { priceDifferences, describeDifferences, findPriceConflicts, priceConflictResponse };
