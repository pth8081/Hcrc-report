// lib/promoSkuRows.js — Weekly Post: mã hàng có nhiều dòng ở cùng siêu thị (bản 14.80, quy tắc C4: chỉ bỏ dòng giống hệt 100%, còn
// lại nhập đủ và cảnh báo). Mã chỉ có 1 dòng, hoặc đúng 1 dòng Mart + 1 dòng MiniMart, vẫn đi đường cũ ở promoCampaignImport.js
// (gộp thành 1 dòng CSDL). File này chỉ lo các mã còn lại: mỗi dòng trong file là 1 dòng CSDL riêng.
const { makeKey, sameValue } = require('./importPlan');
const { describeRowDifferences } = require('./priceConflict');
const { matchStoredRows, sameFields, sameProduct, isRealCode } = require('./forecastPostRows');

const PRICE_FIELDS = ['giaBanLe', 'giaKmMart', 'giaKmMini'];
const FIELDS = ['skuName', 'deptName', ...PRICE_FIELDS, 'promoNote', 'percentKm', 'taxRate', 'soLuongKeHoachTotal'];
const shareStores = (a, b) => a.applyScope === b.applyScope || a.applyScope === 'All' || b.applyScope === 'All';

// entries: các dòng của 1 mã (đã bỏ dòng giống hệt). Gộp được thành 1 dòng CSDL khi chỉ có 1 dòng, hoặc đúng Mart + MiniMart của cùng
// 1 mặt hàng (mã tạm khác tên là 2 mặt hàng, gộp thì mất tên).
const isSimple = (maHang, entries) => entries.length === 1
  || (entries.length === 2 && !shareStores(entries[0], entries[1]) && sameProduct({ ...entries[0], maHang }, { ...entries[1], maHang }));

// Giá bán thật của 1 dòng tại Mart hoặc MiniMart, cùng thứ tự ưu tiên với computePlannedRevenue(). undefined: file không có cột đó.
const PRICE_ORDER = { Mart: ['giaKmMart', 'giaBanLe'], MiniMart: ['giaKmMini', 'giaKmMart', 'giaBanLe'] };
const isBlank = (v) => v === null || v === undefined || v === '';
function priceAt(e, scope, absent) {
  for (const f of PRICE_ORDER[scope]) {
    if (absent.has(f)) return undefined;
    if (!isBlank(e[f])) return Number(e[f]);
  }
  return undefined;
}

/**
 * Ghép các dòng của 1 mã trong file với các dòng đang lưu. storedEntries: mỗi phạm vi 1 dòng, có `rowId` là Id dòng CSDL chứa nó.
 * Dòng CSDL gộp Mart + MiniMart thì 2 dòng cùng rowId và `isSplit`: giá bán lẻ, thuế, tên... của phần MiniMart là của phần Mart (CSDL chỉ
 * giữ 1), nên phải ghép theo giá đúng phạm vi.
 * Trả { entries: dòng trong file, có rowId nếu là cập nhật; kept: dòng đang lưu được giữ; replaced: dòng đang lưu bị thay vì file đổi
 * "Áp dụng" (All thành Mart...); notes: dòng giống hệt bị bỏ; isGuessed; isQtyMoved: chỉ tiêu cũ dồn vào dòng đầu }.
 */
function matchSkuEntries(maHang, fileEntries, storedEntries, missing) {
  const noScope = missing.some(m => m.field === 'applyScope');
  const absent = new Set(missing.map(m => m.field));
  const isItem = (a, b) => sameProduct({ ...a, maHang }, { ...b, maHang });
  // File không có cột "Áp dụng": dòng chỉ có Giá KM MART là dòng Mart, chỉ có Giá KM Mini là dòng MiniMart.
  const scopeHint = (r) => {
    if (!noScope || absent.has('giaKmMart') || absent.has('giaKmMini') || isBlank(r.giaKmMart) === isBlank(r.giaKmMini)) return null;
    return isBlank(r.giaKmMini) ? 'Mart' : 'MiniMart';
  };
  const samePriceAt = (r, o) => {
    if (o.applyScope === 'All' || !isItem(r, o)) return false;
    const price = priceAt(r, o.applyScope, absent);
    return price !== undefined && sameValue(price, priceAt(o, o.applyScope, new Set()));
  };
  // Chỉ dùng cho dòng gộp hoặc file thiếu cột "Áp dụng", là lúc giá bán lẻ và tên không đủ tin để so.
  const sameQty = (r, o) => (noScope || o.isSplit) && !absent.has('soLuongKeHoachTotal') && samePriceAt(r, o) && sameValue(r.soLuongKeHoachTotal, o.soLuongKeHoachTotal);
  const hinted = (r, o) => scopeHint(r) === o.applyScope && isItem(r, o);
  const { rows, notes, guessed } = matchStoredRows(
    fileEntries.map(e => ({ ...e, maHang, id: null })),
    storedEntries.map((e, i) => ({ ...e, maHang, id: i + 1, skuName: e.isSplit && e.applyScope === 'MiniMart' && !isRealCode({ maHang }) ? null : e.skuName })),
    {
      fields: FIELDS, missing: missing.filter(m => m.field !== 'applyScope'),
      groupKeyOf: r => (noScope ? makeKey(r.maHang) : makeKey(r.maHang, r.applyScope)),
      productFields: ['skuName'], priceFields: PRICE_FIELDS, newRowFields: [...PRICE_FIELDS, 'soLuongKeHoachTotal'],
      isSame: sameProduct,
      linkSteps: [
        sameQty,
        (r, o) => sameFields(r, o, ['skuName', ...PRICE_FIELDS]),
        (r, o) => sameFields(r, o, PRICE_FIELDS) && sameProduct(r, o),
        samePriceAt, hinted
      ],
      prefer: [sameQty, samePriceAt, hinted],
      identities: [PRICE_FIELDS, ['skuName', ...PRICE_FIELDS]],
      canPairByOrder: (r) => isRealCode(r)
    }
  );
  const used = new Set();
  // Không có cột "Áp dụng" mà mã đang có nhiều phạm vi: dòng đổi giá, hoặc đổi số lượng mà giá khớp cả 2 phạm vi, thì không chắc thuộc
  // phạm vi nào, phải báo.
  const isScopeUnclear = noScope && new Set(storedEntries.map(e => e.applyScope)).size > 1;
  let isGuessed = guessed.length > 0;
  const entries = rows.map(({ id, ...row }) => {
    const old = id ? storedEntries[id - 1] : null;
    if (!old) return { ...row, rowId: null };
    used.add(old);
    if (isScopeUnclear) {
      const samePrice = (o) => samePriceAt(row, o) || sameFields(row, o, PRICE_FIELDS);
      const hasRival = storedEntries.some(o => o.applyScope !== old.applyScope && samePrice(o));
      if (!samePrice(old) || (hasRival && !sameValue(row.soLuongKeHoachTotal, old.soLuongKeHoachTotal))) isGuessed = true;
    }
    const filled = { ...row, rowId: old.rowId };
    for (const { field } of missing) filled[field] = old[field];
    return filled;
  });
  const rest = storedEntries.filter(e => !used.has(e));
  // Mặt hàng này trong file chỉ có phạm vi chưa từng lưu, mà trùng siêu thị với dòng cũ: là đổi "Áp dụng", không phải dòng thêm, nên thay
  // luôn như trước nay (giữ cả 2 thì chỉ tiêu bị cộng 2 lần). Đã có 1 phạm vi trùng với dòng đang lưu thì dòng còn lại được giữ và báo.
  const isReplaced = (e) => {
    const same = entries.filter(x => isItem(x, e));
    return !noScope && same.some(x => shareStores(x, e))
      && !same.some(x => storedEntries.some(o => o.applyScope === x.applyScope && isItem(o, e)));
  };
  const replaced = rest.filter(isReplaced);
  // Dòng mới thay cho dòng cũ: cột file không có thì lấy của dòng cũ. Số lượng chỉ lấy 1 lần để tổng chỉ tiêu không đổi.
  let isQtyMoved = false;
  const qtyTaken = new Set();
  for (const e of entries) {
    const olds = e.rowId ? [] : replaced.filter(o => shareStores(o, e) && isItem(o, e));
    if (!olds.length) continue;
    for (const { field } of missing) if (field !== 'soLuongKeHoachTotal') e[field] = olds[0][field];
    if (!absent.has('soLuongKeHoachTotal')) continue;
    const left = olds.filter(o => !qtyTaken.has(o) && !isBlank(o.soLuongKeHoachTotal));
    if (left.length) e.soLuongKeHoachTotal = left.reduce((t, o) => t + Number(o.soLuongKeHoachTotal), 0);
    else isQtyMoved = olds.some(o => qtyTaken.has(o)) || isQtyMoved;
    left.forEach(o => qtyTaken.add(o));
  }
  return { entries, notes, isGuessed, isQtyMoved, replaced, kept: rest.filter(e => !replaced.includes(e)) };
}

const money = (v) => (v === null || v === undefined || v === '' ? 'trống' : Number(v).toLocaleString('vi-VN'));
const describeEntry = (e) => `${e.applyScope}; Giá bán lẻ ${money(e.giaBanLe)}, KM MART ${money(e.giaKmMart)}, KM Mini ${money(e.giaKmMini)}, SL kế hoạch ${money(e.soLuongKeHoachTotal)}`;

// Cảnh báo cùng 1 mặt hàng, có chung siêu thị mà khai khác nhau. entries: dòng trong file; kept: dòng đang lưu còn lại.
function sharedStoreWarnings(maHang, entries, kept, labels) {
  const nameOf = (e) => (entries.includes(e) ? `dòng ${e.rowNumber} (${e.applyScope})` : `dòng đang lưu (${e.applyScope})`);
  const all = [...entries, ...kept].map(e => ({ e, item: { ...e, maHang } }));
  return all.flatMap(({ e, item }, i) => {
    const first = all.slice(0, i).find(x => (entries.includes(x.e) || entries.includes(e)) && shareStores(x.e, e) && sameProduct(x.item, item));
    const diffs = first && describeRowDifferences(first.e, e, labels);
    return diffs ? [`Mã "${maHang}": ${nameOf(first.e)} và ${nameOf(e)} có chung siêu thị nhưng khác nhau (${diffs})`] : [];
  });
}

// Các cặp dòng trong file có chung siêu thị mà khai khác nhau, để hỏi người nhập loại trừ hay nhập hết (bản 14.81). Giữ dòng ghi trước.
// Trả { conflicts: câu nêu từng cặp, extraRows: số dòng sẽ bỏ nếu đồng ý loại trừ }.
function findFileDuplicates(maHang, entries, labels) {
  const kept = [];
  const conflicts = [];
  const extraRows = [];
  for (const e of entries) {
    const first = kept.find(x => shareStores(x, e) && sameProduct({ ...x, maHang }, { ...e, maHang }));
    if (!first) { kept.push(e); continue; }
    extraRows.push(e.rowNumber);
    conflicts.push(`Mã "${maHang}": dòng ${first.rowNumber} (${first.applyScope}) và dòng ${e.rowNumber} (${e.applyScope}) khác nhau (${describeRowDifferences(first, e, labels)})`);
  }
  return { conflicts, extraRows };
}

module.exports = { findFileDuplicates, isSimple, shareStores, matchSkuEntries, sharedStoreWarnings, describeEntry };
