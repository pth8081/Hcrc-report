// lib/forecastPostRows.js — Dòng cùng mã hàng, cùng phạm vi siêu thị ở file Forecast Post (bản 14.79, quy tắc C4).
// Người dùng chốt 23/12/2026: "ko trùng 100% dòng, khác đơn vị ko được chặn". Vì vậy:
//  - Chỉ bỏ dòng giống hệt 100%. Còn lại lưu đủ: mã tạm ("Hàng mới", "MM") dùng cho nhiều mặt hàng, 1 mã bán cả lon lẫn thùng.
//  - Cùng tên hàng, cùng đơn vị mà khác giá hoặc nội dung: vẫn nhập, chỉ cảnh báo để người nhập xem lại.
// CSDL vì thế có thể có nhiều dòng cùng mã + phạm vi, nên ghép dòng trong file với dòng đang lưu theo Id, không theo mã + phạm vi.
const { makeKey, sameValue, identicalRowNote } = require('./importPlan');
const { describeRowDifferences, findPriceConflicts } = require('./priceConflict');

const scopeKeyOf = (r) => makeKey(r.maHang, r.maDiemApDung || r.maDiem, r.maDiemLoaiTru, r.apDungMart, r.maDiemLoaiTruMart, r.apDungMinimart, r.maDiemLoaiTruMinimart);

function groupByScope(rows) {
  const groups = new Map();
  for (const r of rows) {
    const key = scopeKeyOf(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return groups;
}

// Bỏ dòng giống hệt 1 dòng trước đó. Gọi SAU khi mã kho đã quy về Mã Điểm. labels: { tên trường: tên cột }.
function dropIdenticalRows(rows, labels, notes) {
  const dropped = new Set();
  for (const group of groupByScope(rows).values()) {
    const kept = [];
    for (const r of group) {
      const same = kept.find(k => !describeRowDifferences(k, r, labels));
      if (!same) { kept.push(r); continue; }
      dropped.add(r);
      notes.push(identicalRowNote(`Mã hàng "${r.maHang}": dòng ${r.rowNumber} giống hệt dòng ${same.rowNumber}`));
    }
  }
  return rows.filter(r => !dropped.has(r));
}

/**
 * Ghép mỗi dòng trong file với tối đa 1 dòng đang lưu cùng mã + phạm vi, gắn `id` của dòng đó để cập nhật. Thứ tự:
 *  1. giống hệt; 2. cùng tên hàng + đơn vị (productFields); 3. số dòng còn lại 2 bên bằng nhau thì ghép lần lượt
 *     (1 dòng cũ, 1 dòng mới: cập nhật như trước nay).
 * Không ghép được thì thêm mới, dòng cũ giữ nguyên và được báo lại, không tự xoá.
 * Trả hàm lấy khoá cho planImport().
 */
function matchStoredRows(rows, existing, { fields, productFields = [], missing = [] }) {
  const absent = new Set(missing.map(m => m.field));
  const steps = [fields, productFields].map(list => list.filter(f => !absent.has(f))).filter(list => list.length);
  const keys = new Map(existing.map(e => [e, `old:${e.id}`]));
  rows.forEach((r, i) => keys.set(r, `new:${i}`));
  const storedGroups = groupByScope(existing);
  const pair = (row, old) => { row.id = old.id; keys.set(row, keys.get(old)); };

  for (const [key, group] of groupByScope(rows)) {
    const free = new Set(storedGroups.get(key) || []);
    let left = group;
    for (const step of steps) {
      left = left.filter(r => {
        const old = [...free].find(o => step.every(f => sameValue(r[f], o[f])));
        if (!old) return true;
        pair(r, old);
        free.delete(old);
        return false;
      });
    }
    if (left.length === free.size) [...free].forEach((old, i) => pair(left[i], old));
  }
  return (r) => keys.get(r);
}

const text = (v) => String(v ?? '').trim().toUpperCase();
// Để trống tên hoặc đơn vị thì không chắc là mặt hàng khác, vẫn tính là cùng mặt hàng để được cảnh báo.
const sameProduct = (a, b) => ['skuName', 'donViSanPham'].every(f => !text(a[f]) || !text(b[f]) || text(a[f]) === text(b[f]));

/**
 * Cảnh báo (không chặn): cùng mặt hàng, cùng siêu thị mà khai khác nhau. rows: dòng trong file. oldRows: dòng đang lưu
 * vẫn còn sau khi nhập. isSameProduct(a, b): 2 dòng có phải cùng 1 mặt hàng không.
 */
function sameStoreWarnings({ rows, oldRows, labels, priceLabels, storesOf, nameOf, isSameProduct = sameProduct }) {
  const warnings = [];
  const inFile = new Set(rows);
  for (const group of groupByScope([...rows, ...oldRows]).values()) {
    group.forEach((r, i) => {
      const first = group.slice(0, i).find(x => (inFile.has(x) || inFile.has(r)) && isSameProduct(x, r));
      const diffs = first && describeRowDifferences(first, r, labels);
      if (diffs) warnings.push(`Mã hàng "${r.maHang}": ${nameOf(first, !inFile.has(first))} và ${nameOf(r, !inFile.has(r))} khác nhau (${diffs})`);
    });
  }
  // Khác cách khai phạm vi nhưng có chung siêu thị (vd "All" và "004"): chỉ báo khi khác giá.
  return warnings.concat(findPriceConflicts({
    rows, oldRows, storesOf, nameOf, labels: priceLabels,
    skipPair: (a, b) => scopeKeyOf(a) === scopeKeyOf(b) || !isSameProduct(a, b)
  }));
}

// Dòng đang lưu mà mã hàng có trong file nhưng không dòng nào trong file ứng với nó: phải báo để khỏi hiện thừa trên báo cáo.
// Mã chỉ cập nhật đúng dòng của phạm vi khác thì không báo.
function leftoverRows(plan, rows) {
  if (plan.replaceAll) return [];
  const newCodes = new Set(plan.insertedRows.map(r => makeKey(r.maHang)));
  const scopes = new Set(rows.map(scopeKeyOf));
  return plan.notInFile.filter(r => newCodes.has(makeKey(r.maHang)) || scopes.has(scopeKeyOf(r)));
}

module.exports = { dropIdenticalRows, matchStoredRows, sameProduct, sameStoreWarnings, leftoverRows };
