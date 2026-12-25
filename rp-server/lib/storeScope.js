// lib/storeScope.js — Phạm vi siêu thị được cấp của người đang xem (bản 14.97, quy tắc A12). filterValues.__storeScope do
// máy chủ gắn theo app.UserStoreAccess: null = xem hết, mảng mã điểm = chỉ các siêu thị đó.
const { sql } = require('../db');
const { loadDiemStkMapping, directDbKhoField } = require('./diemStkMapping');

const NOTHING = '__khong_co_sieu_thi__';
const STORE_FIELDS = ['STK_ID', 'StkId', 'MaChiNhanh', 'MaKho'];
// Bảng giá, chương trình khuyến mại, danh mục: mọi siêu thị xem chung.
const SHARED_DOMAIN_RE = /^(thaydoigia_|pmh_full_barcode|khuyenmai_|chuong_trinh_khuyen_mai|giaban_|vung_gia_|mavach_)/;

/** null = không giới hạn. Mã kho cũ của siêu thị cũng tính, trừ mã đã giao cho siêu thị khác. */
async function loadStoreScope(filterValues) {
  const raw = filterValues && filterValues.__storeScope;
  if (!Array.isArray(raw)) return null;
  const maDiems = new Set(raw.map(String));
  const mapping = await loadDiemStkMapping();
  const stkIds = new Set();
  const buIds = new Set();
  const currentOwner = new Map();
  for (const [maDiem, info] of mapping) for (const stk of info.maStkMoi) currentOwner.set(stk, maDiem);
  // Gồm cả dòng đã khoá ở trang Ánh xạ: siêu thị đã đóng vẫn xem được số cũ của mình.
  for (const [maDiem, info] of [...mapping, ...(mapping.locked || [])]) {
    if (!maDiems.has(maDiem)) continue;
    for (const stk of [...info.maStkMoi, ...info.maStkCu]) if (!currentOwner.has(stk) || currentOwner.get(stk) === maDiem) stkIds.add(stk);
    if (info.buId) buIds.add(info.buId);
  }
  return {
    maDiems, stkIds, buIds,
    hasMaDiem: (maDiem) => maDiems.has(String(maDiem ?? '').trim()),
    hasStk: (stk) => stkIds.has(String(stk ?? '').trim())
  };
}

/** Bản sao của mapping chỉ còn siêu thị được cấp. */
function scopedMapping(mapping, scope, maDiemOf = (key) => key) {
  if (!scope) return mapping;
  const out = new Map([...mapping].filter(([key]) => scope.hasMaDiem(maDiemOf(key))));
  out.lockedKho = mapping.lockedKho;
  out.locked = mapping.locked;
  return out;
}

/** Giá trị ô lọc siêu thị sau khi giới hạn: bỏ trống = mọi siêu thị được cấp; chọn ngoài phạm vi = không có gì. */
function narrowSelection(selected, allowed) {
  const chosen = Array.isArray(selected) ? selected.filter(Boolean).map(String) : [];
  const out = chosen.length ? chosen.filter(v => allowed.has(v.trim())) : [...allowed];
  return out.length ? out : [NOTHING];
}

// Báo cáo đã có ô lọc siêu thị: giới hạn ngay giá trị của ô đó. stk: theo mã kho, maDiem: theo mã điểm.
const STORE_FILTERS = {
  coreZeroStock: { stk: ['branches'] },
  topZeroStock: { stk: ['branches'] },
  dioNganhHang: { maDiem: ['maDiem'] },
  pushSale: { maDiem: ['maDiem'] }
};

async function narrowStoreFilters(definition, filterValues) {
  const scope = await loadStoreScope(filterValues);
  if (!scope) return filterValues;
  const { stk = [], maDiem = [] } = STORE_FILTERS[definition.sourceType] || {};
  // Báo cáo ghép (Nhập hàng theo ngành hàng) gộp theo ngành nên lọc siêu thị ở ô khai trong từng khối số liệu.
  const compositeFields = definition.sourceType === 'composite'
    ? (definition.blocks || []).map(s => s.remapEntityCode && STORE_FIELDS.includes(s.remapEntityCode.filterField) && s.remapEntityCode.filterValuesField).filter(Boolean)
    : [];
  const out = { ...filterValues };
  for (const field of [...stk, ...compositeFields]) out[field] = narrowSelection(filterValues[field], scope.stkIds);
  for (const field of maDiem) out[field] = narrowSelection(filterValues[field], scope.maDiems);
  return out;
}

function inClause(request, column, values, prefix) {
  const names = (values.size ? [...values] : [NOTHING]).map((value, i) => {
    request.input(`${prefix}${i}`, sql.NVarChar(100), value);
    return `@${prefix}${i}`;
  });
  return `${column} IN (${names.join(', ')})`;
}

/** Các field của nguồn số liệu mà định nghĩa báo cáo có dùng (cột hiện ra, ô lọc, cột loại Kho). */
const fieldsOf = (definition) => new Set([
  ...(definition.columns || []).map(c => (c && typeof c === 'object' ? c.formula : c)),
  ...(definition.filters || []).map(f => f.column || f.field),
  (definition.excludeKho || {}).field, directDbKhoField(definition)
]);

/** Điều kiện SQL cho báo cáo đọc thẳng 1 domain. columnOf: tên field -> biểu thức cột. Trả [] khi domain không theo siêu thị. */
function storeScopeConditions(request, scope, domain, hasField, columnOf) {
  if (!scope || SHARED_DOMAIN_RE.test(domain)) return [];
  const field = STORE_FIELDS.find(hasField);
  if (field) return [inClause(request, columnOf(field), scope.stkIds, 'scopeStk')];
  if (!/_chinhanh(_thanhvien)?$/.test(domain)) return [];
  return [inClause(request, 'EntityCode', domain.startsWith('giaodich_') ? scope.buIds : scope.stkIds, 'scopeStk')];
}

const NO_STORE_WARNING = 'Tài khoản này chưa được gán siêu thị nào nên báo cáo không có số. Liên hệ quản trị để gán ở "Người dùng", mục "Phạm vi dữ liệu".';

const NO_STK_WARNING = 'Không tìm thấy mã kho của siêu thị được gán cho tài khoản này nên báo cáo không có số. Liên hệ quản trị kiểm tra trang ETL "Ánh xạ Điểm - STK_ID".';

/** Câu nhắc khi người xem không có siêu thị nào dùng được. null = bình thường. */
async function emptyScopeWarning(filterValues) {
  const raw = filterValues && filterValues.__storeScope;
  if (!Array.isArray(raw)) return null;
  if (!raw.length) return NO_STORE_WARNING;
  return (await loadStoreScope(filterValues)).stkIds.size ? null : NO_STK_WARNING;
}

module.exports = { emptyScopeWarning, loadStoreScope, scopedMapping, narrowSelection, narrowStoreFilters, storeScopeConditions, fieldsOf, inClause, STORE_FIELDS, SHARED_DOMAIN_RE, NOTHING };
