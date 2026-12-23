// lib/forecastPostRows.js — Dòng cùng mã hàng, cùng phạm vi siêu thị ở file Forecast Post (bản 14.79) và Weekly Post (bản 14.80,
// xem promoSkuRows.js), quy tắc C4.
// Người dùng chốt 23/12/2026: "ko trùng 100% dòng, khác đơn vị ko được chặn". Vì vậy:
//  - Chỉ bỏ dòng giống hệt 100%. Còn lại lưu đủ: mã tạm ("Hàng mới", "MM") dùng cho nhiều mặt hàng, 1 mã bán cả lon lẫn thùng.
//  - Cùng mặt hàng mà khác giá hoặc nội dung: hỏi người nhập loại trừ hay nhập hết (bản 14.81). Nhập hết thì vẫn cảnh báo để xem lại.
//  - "luôn cho nhập trừ khi duplicate 100% dòng": file thiếu cột, không rõ sửa dòng nào thì cũng nhập, ghép theo thứ tự dòng và cảnh báo.
// CSDL vì thế có thể có nhiều dòng cùng mã + phạm vi, nên ghép dòng trong file với dòng đang lưu theo Id, không theo mã + phạm vi.
const { makeKey, sameValue, identicalRowNote } = require('./importPlan');
const { describeRowDifferences, findPriceConflicts } = require('./priceConflict');

const PRODUCT_FIELDS = ['skuName', 'donViSanPham'];
const PRICE_FIELDS = ['giaBan', 'giaKM'];
const text = (v) => String(v ?? '').trim().toUpperCase();

const scopeKeys = new WeakMap(); // tính 1 lần cho mỗi dòng: các hàm dưới so từng cặp dòng
function scopeKeyOf(r) {
  if (!scopeKeys.has(r)) {
    scopeKeys.set(r, makeKey(r.maHang, r.maDiemApDung || r.maDiem, r.maDiemLoaiTru, r.apDungMart, r.maDiemLoaiTruMart, r.apDungMinimart, r.maDiemLoaiTruMinimart));
  }
  return scopeKeys.get(r);
}

function groupByScope(rows, keyOf = scopeKeyOf) {
  const groups = new Map();
  for (const r of rows) {
    const key = keyOf(r);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return groups;
}

// 2 dòng cùng mã có phải cùng 1 mặt hàng không. Khác đơn vị là mặt hàng khác. Mã thật (toàn chữ số) thì tên khác nhau chỉ là cách gọi;
// mã tạm ("Hàng mới") thì tên khác là mặt hàng khác. Ô để trống thì không chắc là khác, tính là giống.
const isDifferent = (a, b) => text(a) && text(b) && text(a) !== text(b);
const isRealCode = (r) => /^\d+$/.test(text(r.maHang));
function sameProduct(a, b) {
  if (isDifferent(a.donViSanPham, b.donViSanPham)) return false;
  return isRealCode(a) || !isDifferent(a.skuName, b.skuName);
}

// Nội dung 1 dòng để so giống hệt 100%: ô số gõ dạng chữ coi như số, trừ mã có số 0 ở đầu.
function contentOf(row, fields) {
  return JSON.stringify(fields.map(f => {
    const v = String(row[f] ?? '').trim();
    return v !== '' && !/^0\d/.test(v) && Number.isFinite(Number(v)) ? Number(v) : v;
  }));
}

function dropIdentical(group, fields, notes) {
  const first = new Map();
  return group.filter(r => {
    const content = contentOf(r, fields);
    const same = first.get(content);
    if (!same) { first.set(content, r); return true; }
    notes.push(identicalRowNote(`Mã hàng "${r.maHang}": dòng ${r.rowNumber} giống hệt dòng ${same.rowNumber}`));
    return false;
  });
}

const sameFields = (a, b, fields) => fields.every(f => sameValue(a[f], b[f]) || text(a[f]) === text(b[f]));

// File đủ cột. Trả các cặp [dòng trong file, dòng đang lưu].
function pairFullRows(group, stored, { fields, linkSteps, isChained, isSame }) {
  const pairs = [];
  let left = group;
  const free = new Set(stored);
  const take = (match) => {
    left = left.filter(r => {
      const old = [...free].find(o => match(r, o));
      if (!old) return true;
      pairs.push([r, old]);
      free.delete(old);
      return false;
    });
  };
  take((r, o) => sameFields(r, o, fields));
  linkSteps.forEach(take);
  if (left.length === free.size && left.every(r => [...free].every(o => isChained(r, o)))) take(isChained);
  // Còn lại: chỉ ghép khi cùng mặt hàng và số dòng của mặt hàng đó ở 2 bên bằng nhau. Không thì thêm mới, dòng cũ giữ lại và báo.
  const olds = [...free];
  const oldCount = new Map(left.map(r => [r, olds.filter(o => isSame(r, o)).length]));
  const rowCount = new Map(olds.map(o => [o, left.filter(r => isSame(r, o)).length]));
  take((r, o) => rowCount.get(o) === oldCount.get(r) && isSame(r, o));
  return pairs;
}

// File thiếu tên, đơn vị hoặc giá (chỉ để sửa vài cột) mà mã này có nhiều dòng: chỉ ghép khi các cột có trong file chỉ ra đúng 1
// dòng đang lưu. Trả null nếu không chắc (khi đó dùng pairInOrder).
function pairColumnEdit(group, stored, { identities, absent }) {
  const pairs = [];
  for (const r of group) {
    let old = null;
    for (const identity of identities) {
      const present = identity.filter(f => !absent.has(f));
      const found = present.length ? stored.filter(o => sameFields(r, o, present)) : [];
      if (found.length === 1) { [old] = found; break; }
    }
    if (!old) return null;
    pairs.push([r, old]);
  }
  return new Set(pairs.map(p => p[1])).size === pairs.length ? pairs : null;
}

// File thiếu cột phụ (scheme, mã tặng kèm, HOT): giá trị cũ của cột đó được giữ theo dòng đã ghép. Nếu còn dòng đang lưu khác cũng
// ghép được như vậy mà giá trị cũ khác nhau thì không biết giữ giá trị nào.
function isUnclear(group, all, pairs, stored, { fields, absent, isSame, productFields, priceFields }) {
  const kept = [...absent];
  const present = fields.filter(f => !absent.has(f));
  const exact = (r, o) => sameFields(r, o, [...productFields, ...priceFields].filter(f => fields.includes(f)));
  const owner = new Map(pairs.map(([r, o]) => [o, r]));
  const hasRival = ([r, old]) => stored.some(o => o !== old && !sameFields(o, old, kept)
    && (exact(r, old) ? exact(r, o) : isSame(r, o) && !(owner.has(o) && exact(owner.get(o), o))));
  return pairs.some(hasRival) || all.filter(r => !group.includes(r)).some(r => stored.filter(o => sameFields(r, o, present)).length > 1);
}

// Không rõ dòng nào ứng với dòng nào: ghép theo thứ tự (đúng thứ tự của file "Xuất Excel"), ưu tiên dòng khớp tên, đơn vị, giá.
// Không ghi đè mặt hàng khác: dòng còn lại thì thêm mới. Các dòng nhìn giống hệt chỉ bị bỏ phần nhiều hơn số dòng đang lưu.
function pairInOrder(all, stored, { fields, absent, isSame, canPairByOrder, notes, productFields, priceFields, prefer }) {
  const spare = [];
  dropIdentical(all, fields, spare);
  const extra = Math.max(0, Math.min(spare.length, all.length - stored.length));
  const removed = new Set();
  if (extra) {
    const group = new Set(dropIdentical(all, fields, []));
    all.filter(r => !group.has(r)).slice(-extra).forEach(r => removed.add(r));
    notes.push(...spare.slice(-extra));
  }
  const rows = all.filter(r => !removed.has(r));
  const pairs = [];
  let left = rows;
  const free = new Set(stored);
  const take = (match) => {
    left = left.filter(r => {
      const old = [...free].find(o => match(r, o));
      if (!old) return true;
      pairs.push([r, old]);
      free.delete(old);
      return false;
    });
  };
  const present = [...productFields, ...priceFields].filter(f => fields.includes(f) && !absent.has(f));
  take((r, o) => sameFields(r, o, present));
  prefer.forEach(take);
  take(isSame);
  if (left.length === free.size) take((r) => canPairByOrder(r, absent));
  return { rows, pairs };
}

/**
 * Bỏ dòng giống hệt rồi ghép mỗi dòng còn lại với tối đa 1 dòng đang lưu cùng mã + phạm vi, gắn `id` của dòng đó để cập nhật.
 * Không ghép được thì thêm mới; dòng cũ giữ nguyên và được báo lại (leftoverRows), không tự xoá, không ghi đè mặt hàng khác.
 * fields: các cột nội dung. missing: cột file không có. linkSteps: các cách ghép riêng của từng sheet, thử lần lượt.
 * isChained(row, old): như trên nhưng chỉ dùng khi số dòng còn lại 2 bên bằng nhau. canPairByOrder(row, absent): file thiếu cột,
 * không còn cách nào khác thì có được ghép theo thứ tự không. isSame(row, old): cùng mặt hàng. identities: các nhóm cột chỉ ra đúng 1 dòng khi file thiếu cột.
 * groupKeyOf: khoá mã + phạm vi. newRowFields: file thiếu 1 trong các cột này là file chỉ để sửa vài cột, không phải khai dòng mới.
 * prefer: file thiếu cột, phải ghép theo thứ tự thì thử các cách ghép này trước.
 * Trả { rows, keyOf (cho planImport), notes, guessed (mã phải ghép theo thứ tự dòng, cần cảnh báo) }.
 */
function matchStoredRows(rows, existing, {
  fields, missing, linkSteps, isChained = () => false, isSame, identities, canPairByOrder,
  groupKeyOf = scopeKeyOf, productFields = PRODUCT_FIELDS, priceFields = PRICE_FIELDS, newRowFields = [...productFields, ...priceFields],
  prefer = []
}) {
  const absent = new Set(missing.map(m => m.field));
  const isColumnEdit = newRowFields.some(f => absent.has(f)); // file chỉ để sửa vài cột, không phải khai mặt hàng mới
  const keys = new Map(existing.map(e => [e, `old:${e.id}`]));
  const storedGroups = groupByScope(existing, groupKeyOf);
  const notes = [];
  const guessed = new Set();
  const dropped = new Set(rows);
  for (const [key, all] of groupByScope(rows, groupKeyOf)) {
    const stored = storedGroups.get(key) || [];
    let group = dropIdentical(all, fields, []);
    const present = fields.filter(f => !absent.has(f));
    let pairs;
    if (isColumnEdit && stored.length) {
      // Khác đơn vị (hoặc mã tạm khác tên) thì có thể là mặt hàng khác, không phải sửa cột đó: không ghép thẳng.
      const isOnly = stored.length === 1 && group.length === 1 && (isSame(group[0], stored[0]) || (canPairByOrder(group[0], absent) && isRealCode(group[0])));
      pairs = isOnly ? [[group[0], stored[0]]] : pairColumnEdit(group, stored, { identities, absent });
    } else {
      pairs = pairFullRows(group, stored, { fields: present, linkSteps, isChained, isSame });
      if (absent.size && isUnclear(group, all, pairs, stored, { fields, absent, isSame, productFields, priceFields })) pairs = null;
    }
    if (pairs) dropIdentical(all, fields, notes);
    else {
      guessed.add(all[0].maHang);
      ({ rows: group, pairs } = pairInOrder(all, stored, { fields, absent, isSame, canPairByOrder, notes, productFields, priceFields, prefer }));
    }
    group.forEach(r => { dropped.delete(r); keys.set(r, `new:${r.rowNumber}`); });
    for (const [r, old] of pairs) { r.id = old.id; keys.set(r, keys.get(old)); }
  }
  return { rows: rows.filter(r => !dropped.has(r)), keyOf: (r) => keys.get(r), notes, guessed: [...guessed] };
}

// Sheet "Ma hang": tên hàng và đơn vị cho biết là mặt hàng nào.
function matchTargets(rows, existing, options) {
  return matchStoredRows(rows, existing, {
    ...options, isSame: sameProduct,
    linkSteps: [
      (r, o) => sameFields(r, o, [...PRODUCT_FIELDS, ...PRICE_FIELDS]),
      (r, o) => sameFields(r, o, PRODUCT_FIELDS)
    ],
    identities: [PRODUCT_FIELDS, [...PRODUCT_FIELDS, ...PRICE_FIELDS]],
    // File không có cả 2 cột giá là file chỉ để sửa cột đơn vị/tên; có giá mà khác đơn vị là mặt hàng khác.
    canPairByOrder: (r, absent) => isRealCode(r) && PRICE_FIELDS.every(f => absent.has(f))
  });
}

// Sheet "Chi tiet sieu thi" không có tên hàng, đơn vị: nhìn sang sheet "Ma hang". targets: các dòng "Ma hang" sau khi nhập;
// storedTargets: trước khi nhập.
//  - Giá ở "Ma hang" vừa đổi từ A sang B thì dòng giá A ở đây chính là dòng giá B trong file.
//  - Mã có nhiều mặt hàng thì không ghép theo thứ tự, vì không biết giá nào của món nào.
function matchPricing(rows, existing, { targets, storedTargets, ...options }) {
  const isOneProduct = oneProductCheck(targets);
  const storedById = new Map(storedTargets.map(t => [t.id, t]));
  const moves = new Map();
  const movesOf = (r) => moves.get(text(r.maHang)) || [];
  const newProducts = new Set(targets.filter(t => !t.id).map(t => text(t.maHang))); // mã vừa có thêm mặt hàng: dòng giá lạ là của món mới
  for (const t of targets) {
    const old = storedById.get(t.id);
    if (!old || old === t || sameFields(t, old, PRICE_FIELDS)) continue;
    const code = text(t.maHang);
    if (!moves.has(code)) moves.set(code, []);
    moves.get(code).push([old, t]);
  }
  return matchStoredRows(rows, existing, {
    ...options, isSame: isOneProduct,
    linkSteps: [
      (r, o) => sameFields(r, o, PRICE_FIELDS), // chỉ sửa scheme, mã tặng kèm
      (r, o) => movesOf(r).some(([from, to]) => sameFields(o, from, PRICE_FIELDS) && sameFields(r, to, PRICE_FIELDS))
    ],
    // Đổi giá nối nhau (món A 10 -> 20, món B 20 -> 30): dòng giá 20 đã ghép vì giống hệt, còn lại 10 và 30.
    isChained: (r, o) => movesOf(r).some(([from]) => sameFields(o, from, PRICE_FIELDS)) && movesOf(r).some(([, to]) => sameFields(r, to, PRICE_FIELDS)),
    identities: [PRICE_FIELDS],
    canPairByOrder: (r) => !newProducts.has(text(r.maHang))
  });
}

// Mã chỉ có 1 mặt hàng ở sheet "Ma hang" (hoặc không có ở đó).
function oneProductCheck(targets) {
  const several = new Set();
  const first = new Map();
  for (const t of targets) {
    const code = text(t.maHang);
    if (!first.has(code)) first.set(code, t);
    else if (!sameProduct(first.get(code), t)) several.add(code);
  }
  return (r) => !several.has(text(r.maHang));
}

/**
 * Cảnh báo (không chặn): cùng mặt hàng, cùng siêu thị mà khai khác nhau. rows: dòng trong file. oldRows: dòng đang lưu
 * vẫn còn sau khi nhập. isSame(a, b): 2 dòng có phải cùng 1 mặt hàng không.
 */
function sameStoreWarnings({ rows, oldRows, labels, priceLabels, storesOf, nameOf, isSame }) {
  const warnings = [];
  const inFile = new Set(rows);
  for (const group of groupByScope([...rows, ...oldRows]).values()) {
    group.forEach((r, i) => {
      const first = i && group.find((x, j) => j < i && (inFile.has(x) || inFile.has(r)) && isSame(x, r));
      const diffs = first && describeRowDifferences(first, r, labels);
      if (diffs) warnings.push(`Mã hàng "${r.maHang}": ${nameOf(first, !inFile.has(first))} và ${nameOf(r, !inFile.has(r))} khác nhau (${diffs})`);
    });
  }
  // Khác cách khai phạm vi nhưng có chung siêu thị (vd "All" và "004"): chỉ báo khi khác giá.
  return warnings.concat(findPriceConflicts({
    rows, oldRows, storesOf, nameOf, labels: priceLabels,
    skipPair: (a, b) => scopeKeyOf(a) === scopeKeyOf(b) || !isSame(a, b)
  }));
}

// 2 dòng cùng mặt hàng có thuộc diện cảnh báo như sameStoreWarnings không. Trả câu nêu chỗ khác nhau, '' nếu không.
function pairConflict(a, b, { labels, priceLabels, storesOf, nameOf }) {
  if (scopeKeyOf(a) !== scopeKeyOf(b)) return findPriceConflicts({ rows: [a, b], storesOf, nameOf, labels: priceLabels })[0] || '';
  const diffs = describeRowDifferences(a, b, labels);
  return diffs && `Mã hàng "${b.maHang}": ${nameOf(a)} và ${nameOf(b)} khác nhau (${diffs})`;
}

// Các cặp dòng trong file phải hỏi người nhập loại trừ hay nhập hết (bản 14.81). Trong mỗi cặp giữ dòng đứng trước trong `rows`.
// Trả { conflicts: câu nêu từng cặp, pairs: [dòng giữ, dòng bỏ], extra: Set các dòng bỏ }.
function findFileDuplicates({ rows, isSame, ...options }) {
  const conflicts = [];
  const pairs = [];
  for (const group of groupByScope(rows, r => makeKey(r.maHang)).values()) {
    const kept = [];
    for (const r of group) {
      let text = '';
      const first = kept.find(x => isSame(x, r) && (text = pairConflict(x, r, options)));
      if (first) { pairs.push([first, r]); conflicts.push(text); } else kept.push(r);
    }
  }
  return { conflicts, pairs, extra: new Set(pairs.map(p => p[1])) };
}

/**
 * Bỏ các dòng người nhập đã đồng ý loại trừ, và cả dòng giống hệt chúng (không thì dòng giống hệt lại thành dòng hợp lệ).
 * rows: dòng đọc từ file. pairs: kết quả tìm trùng, so theo rowNumber. fields: mọi cột nội dung và phạm vi.
 */
function withoutDuplicates(rows, pairs, fields, notes) {
  const kept = new Set(pairs.map(([first]) => first.rowNumber));
  const extra = new Set(pairs.map(p => p[1].rowNumber));
  const contentKey = r => makeKey(r.maHang) + contentOf(r, fields);
  const removed = new Map(rows.filter(r => extra.has(r.rowNumber)).map(r => [contentKey(r), r]));
  return rows.filter(r => {
    if (extra.has(r.rowNumber)) return false;
    const same = kept.has(r.rowNumber) ? null : removed.get(contentKey(r));
    if (same) notes.push(identicalRowNote(`Mã hàng "${r.maHang}": dòng ${r.rowNumber} giống hệt dòng ${same.rowNumber} vừa loại trừ`));
    return !same;
  });
}

// Dòng đang lưu mà mã hàng có trong file nhưng không dòng nào trong file ứng với nó: phải báo để khỏi hiện thừa trên báo cáo.
// Mã chỉ cập nhật đúng dòng của phạm vi khác thì không báo.
function leftoverRows(plan, rows) {
  if (plan.replaceAll) return [];
  const newCodes = new Set(plan.insertedRows.map(r => makeKey(r.maHang)));
  const scopes = new Set(rows.map(scopeKeyOf));
  return plan.notInFile.filter(r => newCodes.has(makeKey(r.maHang)) || scopes.has(scopeKeyOf(r)));
}

const MAX_LISTED = 100;
const capList = (list) => (list.length > MAX_LISTED ? [...list.slice(0, MAX_LISTED), `... và ${list.length - MAX_LISTED} trường hợp nữa`] : list);

module.exports = { capList, isRealCode, sameFields, dropIdentical, matchStoredRows, matchTargets, matchPricing, oneProductCheck, sameProduct, sameStoreWarnings, pairConflict, findFileDuplicates, withoutDuplicates, leftoverRows };
