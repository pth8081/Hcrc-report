// lib/promoSkuRows.js — Weekly Post: mã hàng có nhiều dòng ở cùng siêu thị (bản 14.80, quy tắc C4: chỉ bỏ dòng giống hệt 100%, còn
// lại nhập đủ và cảnh báo). Mã chỉ có 1 dòng, hoặc đúng 1 dòng Mart + 1 dòng MiniMart, vẫn đi đường cũ ở promoCampaignImport.js
// (gộp thành 1 dòng CSDL). File này chỉ lo các mã còn lại: mỗi dòng trong file là 1 dòng CSDL riêng.
const { makeKey } = require('./importPlan');
const { describeRowDifferences } = require('./priceConflict');
const { matchStoredRows, sameFields, sameProduct, isRealCode } = require('./forecastPostRows');

const PRICE_FIELDS = ['giaBanLe', 'giaKmMart', 'giaKmMini'];
const FIELDS = ['skuName', 'deptName', ...PRICE_FIELDS, 'promoNote', 'percentKm', 'taxRate', 'soLuongKeHoachTotal'];
const shareStores = (a, b) => a.applyScope === b.applyScope || a.applyScope === 'All' || b.applyScope === 'All';

// entries: các dòng của 1 mã (đã bỏ dòng giống hệt). Đường cũ xử lý được khi chỉ có 1 dòng, hoặc đúng Mart + MiniMart.
const isSimple = (entries) => entries.length === 1
  || (entries.length === 2 && !shareStores(entries[0], entries[1]));

/**
 * Ghép các dòng của 1 mã trong file với các dòng đang lưu. storedEntries: mỗi phạm vi 1 dòng, có `rowId` là Id dòng CSDL chứa nó
 * (dòng gộp Mart + MiniMart cũ thì 2 dòng cùng rowId).
 * Trả { entries: dòng trong file, có rowId nếu là cập nhật; kept: dòng đang lưu được giữ; replaced: dòng đang lưu bị thay vì file đổi
 * "Áp dụng" (All thành Mart...); notes: dòng giống hệt bị bỏ; isGuessed }.
 */
function matchSkuEntries(maHang, fileEntries, storedEntries, missing) {
  const noScope = missing.some(m => m.field === 'applyScope');
  const { rows, notes, guessed } = matchStoredRows(
    fileEntries.map(e => ({ ...e, maHang, id: null })),
    storedEntries.map((e, i) => ({ ...e, maHang, id: i + 1 })),
    {
      fields: FIELDS, missing: missing.filter(m => m.field !== 'applyScope'),
      groupKeyOf: r => (noScope ? makeKey(r.maHang) : makeKey(r.maHang, r.applyScope)),
      productFields: ['skuName'], priceFields: PRICE_FIELDS, newRowFields: [...PRICE_FIELDS, 'soLuongKeHoachTotal'],
      isSame: sameProduct,
      linkSteps: [
        (r, o) => sameFields(r, o, ['skuName', ...PRICE_FIELDS]),
        (r, o) => sameFields(r, o, PRICE_FIELDS) && sameProduct(r, o)
      ],
      identities: [PRICE_FIELDS, ['skuName', ...PRICE_FIELDS]],
      canPairByOrder: (r) => isRealCode(r)
    }
  );
  const used = new Set();
  const entries = rows.map(({ id, ...row }) => {
    const old = id ? storedEntries[id - 1] : null;
    if (!old) return { ...row, rowId: null };
    used.add(old);
    const filled = { ...row, rowId: old.rowId };
    for (const { field } of missing) filled[field] = old[field];
    return filled;
  });
  const scopes = new Set(entries.map(e => e.applyScope));
  const rest = storedEntries.filter(e => !used.has(e));
  // Phạm vi cũ không còn trong file mà trùng siêu thị với phạm vi mới: là đổi "Áp dụng", không phải dòng thêm, nên thay luôn như
  // trước nay. Giữ cả 2 thì chỉ tiêu bị cộng 2 lần.
  const isReplaced = (e) => !noScope && !scopes.has(e.applyScope) && entries.some(x => shareStores(x, e) && sameProduct({ ...x, maHang }, { ...e, maHang }));
  return {
    entries, notes, isGuessed: guessed.length > 0,
    kept: rest.filter(e => !isReplaced(e)), replaced: rest.filter(isReplaced)
  };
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

module.exports = { isSimple, shareStores, matchSkuEntries, sharedStoreWarnings, describeEntry };
