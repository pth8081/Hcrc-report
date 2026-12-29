// lib/closedStores.js — Cửa hàng đã đóng cửa (bản 14.71), khai theo MÃ KHO ở etl-admin "Cửa hàng đóng cửa"
// (etl.ClosedStores). Mọi báo cáo doanh thu lấy danh sách siêu thị qua loadRevenueStores(), không gọi thẳng
// loadDiemStkMapping(), để cùng 1 quy tắc:
//   - Tới hết ngày đóng cửa: cửa hàng tính bình thường. Báo cáo có ngày cuối SAU ngày đó mới coi là đã đóng.
//   - Mặc định loại cửa hàng đã đóng. Người xem chọn "Gồm cửa hàng đã đóng cửa" thì hiện nhóm riêng, cộng vào tổng.
// Khoá là mã kho vì mã điểm được cửa hàng mới dùng lại. Doanh thu tách theo mã kho; số giao dịch và chỉ tiêu chỉ
// lưu theo mã điểm nên tách theo ngày (entityOn()): tới hết ngày đóng là của cửa hàng cũ, sau đó là cửa hàng mới.
// Cửa hàng không tra được BU_ID (chưa có ở trang Ánh xạ) thì đếm bill bán lẻ theo mã kho, xem loadClosedStoreBills() (bản 14.96).
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, directDbKhoField, stkListsMatch } = require('./diemStkMapping');

const INCLUDE_CLOSED_FIELD = 'gomCuaHangDongCua';
const INCLUDE_CLOSED_FILTER = { field: INCLUDE_CLOSED_FIELD, type: 'checkbox', label: 'Gồm cửa hàng đã đóng cửa' };
const CLOSED_CHAIN = 'DONGCUA';
const CLOSED_GROUP_LABEL = 'CỬA HÀNG ĐÃ ĐÓNG CỬA';
const CLOSED_TOTAL_LABEL = 'TỔNG CỬA HÀNG ĐÃ ĐÓNG';
const CLOSED_SECTION_COLOR = '7F1D1D';
const GRAND_TOTAL_WITH_CLOSED = 'Tổng cộng (gồm cửa hàng đã đóng)';

const BILL_BY_STK_DOMAIN = 'doanhthu_the_chinhanh'; // 1 dòng/mã kho/ngày, SoBillTotal = bill bán lẻ trừ bill trả lại

const REVENUE_SOURCE_TYPES = new Set([
  'doanhThuTongHopHcrc', 'doanhThuMtdKeHoach', 'doanhThuMtdSieuThi', 'kinhDoanhTuan', 'khachHangTuan', 'nganhHangBrg', 'doanhThuMtdNHang', 'pushSale'
]);
const REVENUE_DIRECT_DOMAINS = new Set(['doanhthu_sku_nganhhang', 'banbuon_chitiet']);

const isRevenueDomain = (domain) => /^(doanhthu_|banbuon_|hoadon_khoanggia_)/.test(domain) && domain !== 'doanhthu_tonghop_hcrc';

function isRevenueReport(definition) {
  if (definition.sourceType === 'composite') return (definition.blocks || []).some(b => b.useDiemStkMapping);
  return REVENUE_SOURCE_TYPES.has(definition.sourceType)
    || (!!directDbKhoField(definition) && REVENUE_DIRECT_DOMAINS.has(definition.domain));
}

// Thêm ô chọn vào bộ lọc của mọi báo cáo doanh thu, không phải khai trong DefinitionJson từng báo cáo.
function withClosedStoreFilter(definition) {
  if (!isRevenueReport(definition)) return definition;
  return { ...definition, filters: [...(definition.filters || []), INCLUDE_CLOSED_FILTER] };
}

const wantsClosed = (filterValues) => [true, 'true', 1, '1'].includes((filterValues || {})[INCLUDE_CLOSED_FIELD]);
const isoDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const dateVN = (iso) => iso.split('-').reverse().join('/');

const CACHE_TTL_MS = 60 * 1000;
let cache = null;

// Đọc lỗi (vd chưa chạy schema.sql/grants.sql) thì coi như chưa khai cửa hàng nào: báo cáo chạy như trước.
async function loadClosedStores() {
  if (cache && cache.expiresAt > Date.now()) return cache.stores;
  let stores = [];
  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request()
      .query('SELECT MaKho, TenCuaHang, LoaiChuoi, NgayDongCua FROM etl.ClosedStores WHERE IsActive = 1 ORDER BY NgayDongCua, MaKho');
    stores = result.recordset.map(r => ({
      maKho: r.MaKho.trim(), tenCuaHang: r.TenCuaHang || null, loaiChuoi: r.LoaiChuoi || null, ngayDong: isoDate(r.NgayDongCua)
    }));
  } catch (err) {
    const { logWarn } = require('./systemLog');
    const message = `⚠️  [closedStores] Không đọc được etl.ClosedStores (đã chạy etl-db/schema.sql và etl-db/grants.sql chưa?), báo cáo doanh thu tạm coi như chưa khai cửa hàng đóng cửa nào: ${err.message}`;
    console.warn(message);
    logWarn(message);
  }
  cache = { expiresAt: Date.now() + CACHE_TTL_MS, stores };
  return stores;
}

// Mã điểm của 1 mã kho: ưu tiên kho đang dùng, rồi tới kho cũ, rồi tới dòng ánh xạ đã khoá.
function findOwner(base, maKho) {
  const locked = base.locked || new Map();
  for (const [source, isLocked] of [[base, false], [locked, true]]) {
    for (const [maDiem, info] of source) if (info.maStkMoi.includes(maKho)) return { maDiem, info, isLocked, isCurrent: true };
  }
  for (const [source, isLocked] of [[base, false], [locked, true]]) {
    for (const [maDiem, info] of source) if (info.maStkCu.includes(maKho)) return { maDiem, info, isLocked, isCurrent: false };
  }
  return null;
}

// Gom các mã kho đã khai thành từng cửa hàng: cùng mã điểm và cùng ngày đóng. Mã kho không có ở trang Ánh xạ thì gom theo
// tên và ngày đóng đã khai, không khai tên thì đứng riêng.
function buildClosedPieces(base, declared, asOf) {
  const pieces = new Map();
  const add = (id, d, owner) => {
    const piece = pieces.get(id) || { ...d, stkIds: [], maDiem: owner ? owner.maDiem : null, owner };
    if (owner && owner.isCurrent && !piece.owner.isCurrent) piece.owner = owner;
    piece.stkIds.push(d.maKho);
    piece.tenCuaHang = piece.tenCuaHang || d.tenCuaHang;
    piece.loaiChuoi = piece.loaiChuoi || d.loaiChuoi;
    pieces.set(id, piece);
  };
  const unmapped = [];
  for (const d of declared) {
    const owner = findOwner(base, d.maKho);
    if (owner) add(`${owner.maDiem}|${d.ngayDong}`, d, owner); else unmapped.push(d);
  }
  // Chưa tới ngày đóng thì kho vẫn thuộc cửa hàng của nó như chưa khai. Chỉ tách sớm kho mà dòng ánh xạ không còn dùng (mã
  // điểm đã giao cho cửa hàng khác, hoặc đang khoá), vì không tách thì không báo cáo nào hiện được số của nó.
  for (const [id, p] of pieces) if (asOf <= p.ngayDong && p.owner.isCurrent && !p.owner.isLocked) pieces.delete(id);
  const nameKey = (d) => `${d.tenCuaHang.trim().toLowerCase()}|${d.ngayDong}`;
  const idByName = new Map();
  for (const [id, p] of pieces) if (p.tenCuaHang && !idByName.has(nameKey(p))) idByName.set(nameKey(p), id);
  for (const d of unmapped) {
    const name = d.tenCuaHang && nameKey(d);
    const id = (name && idByName.get(name)) || `#${d.maKho}`;
    if (name) idByName.set(name, id);
    add(id, d, null);
  }
  return [...pieces.values()].sort((a, b) => a.ngayDong.localeCompare(b.ngayDong));
}

function pieceName(piece) {
  if (piece.tenCuaHang) return piece.tenCuaHang;
  const name = piece.owner && piece.owner.info.tenSieuThi;
  if (!name) return `${piece.stkIds.join(', ')} (chưa khai tên)`;
  // Mã điểm còn cửa hàng khác dùng: ghi thêm mã kho để không nhầm 2 cửa hàng.
  return piece.owner.isCurrent && !piece.sharesMaDiem ? name : `${name} (kho ${piece.stkIds.join(', ')})`;
}

const EMPTY_INFO = { maStkCu: [], maStkMoi: [], tenSieuThi: null, buId: null, loaiChuoi: null, maQLKV: null, mien: null, vungQL: null };

/**
 * asOf: ngày cuối của kỳ báo cáo. groupClosed=false: giữ loại chuỗi gốc thay vì gom vào nhóm "đã đóng cửa" (Top 5).
 * onlyInScope=true: mapping chỉ còn siêu thị người xem được cấp, cho báo cáo dựng dòng thẳng từ mapping.
 * withKho=true: báo cáo có tính Kho nên Kho đã đóng cũng được nêu trong câu nhắc.
 * Trả:
 *   mapping        — như loadDiemStkMapping(), đã bỏ cửa hàng đã đóng, hoặc giữ lại kèm dongCua=true khi người xem chọn.
 *                    Khoá có thể khác mã điểm (mã điểm dùng lại) nên hiển thị phải dùng maDiemOf(key).
 *   entityOn(maDiem, ngày) — khoá trong mapping mà số giao dịch của mã điểm ở ngày đó thuộc về, null = không tính.
 *   targetOn(...)  — như trên cho chỉ tiêu ngày: chỉ tiêu sau ngày đóng cửa thì bỏ. monthTargetOn(...): cho chỉ tiêu cả
 *                    tháng (ghi ở ngày 1); tháng đóng cửa mà mã điểm đã có cửa hàng khác dùng thì là của cửa hàng đó.
 *   billKeyOfStk — mã kho -> khoá trong mapping, chỉ gồm cửa hàng đã khai đóng phải đếm bill theo mã kho.
 *   excludedStkIds — mã kho phải loại, cho báo cáo gộp thẳng theo mã kho. closedStkIds — mã kho của cửa hàng đã đóng đang được tính.
 */
async function loadRevenueStores(filterValues, asOf, { groupClosed = true, withKho = false, onlyInScope = false } = {}) {
  const base = await loadDiemStkMapping();
  const include = wantsClosed(filterValues);
  const pieces = buildClosedPieces(base, await loadClosedStores(), asOf);
  const declaredStk = new Set(pieces.flatMap(p => p.stkIds));
  const piecesOf = new Map();
  for (const p of pieces) if (p.maDiem) piecesOf.set(p.maDiem, [...(piecesOf.get(p.maDiem) || []), p]);

  const mapping = new Map();
  mapping.lockedKho = base.lockedKho;
  const stillOpen = new Set(); // mã điểm có cửa hàng khác đang dùng
  for (const [maDiem, info] of base) {
    if (!piecesOf.has(maDiem)) { mapping.set(maDiem, info); continue; }
    const rest = info.maStkMoi.filter(stk => !declaredStk.has(stk));
    if (!rest.length) continue;
    stillOpen.add(maDiem);
    mapping.set(maDiem, { ...info, maStkMoi: rest, maStkCu: info.maStkCu.filter(stk => !declaredStk.has(stk)) });
  }

  const usedStk = new Set([...declaredStk, ...[...mapping.values()].flatMap(info => [...info.maStkMoi, ...info.maStkCu])]);
  const excludedStkIds = new Set();
  const closedStkIds = new Set();
  const billKeyOfStk = new Map();
  for (const p of pieces) {
    const info = p.owner ? p.owner.info : EMPTY_INFO;
    p.sharesMaDiem = !p.maDiem || stillOpen.has(p.maDiem) || piecesOf.get(p.maDiem).length > 1;
    p.key = p.sharesMaDiem ? `${p.maDiem || ''}#${p.stkIds[0]}` : p.maDiem;
    p.isClosed = asOf > p.ngayDong;
    p.hidden = p.isClosed && !include;
    // Kho đóng trong khi cửa hàng vẫn bán ở kho khác: giao dịch và chỉ tiêu vẫn của cửa hàng đó. Cửa hàng đóng dần từng kho
    // thì của kho đóng sau cùng.
    const siblings = p.maDiem ? piecesOf.get(p.maDiem).filter(q => q.owner.isCurrent) : [];
    const closedLast = !stillOpen.has(p.maDiem) && p === siblings[siblings.length - 1];
    p.ownsMaDiem = !!p.maDiem && (!p.owner.isCurrent || closedLast);
    // Mã kho cũ của chính cửa hàng đã đóng mà người khai không kê ra: báo cáo gộp theo mã kho cũng phải coi là đã đóng.
    const oldStkIds = p.isClosed && p.owner && p.owner.isCurrent && closedLast ? info.maStkCu.filter(stk => !usedStk.has(stk)) : [];
    const loaiChuoi = p.loaiChuoi || info.loaiChuoi || null;
    const isKho = String(loaiChuoi || '').toUpperCase() === 'KHO';
    p.counted = withKho || !isKho;
    if (p.isClosed) for (const stk of [...p.stkIds, ...oldStkIds]) (p.hidden ? excludedStkIds : closedStkIds).add(stk);
    if (p.hidden) continue;
    // Cửa hàng từng đổi kho (theo trang Ánh xạ) thì không so cùng kỳ năm trước, kể cả khi khai đóng cả kho cũ lẫn kho mới
    // (quy tắc mã BU_ID và STK_ID.md). Bỏ mã trùng để maStkCu không vô tình khớp maStkMoi.
    const changedKho = !p.sharesMaDiem && p.owner.isCurrent && !stkListsMatch(info.maStkCu, info.maStkMoi);
    // Kho đã đóng của cửa hàng còn bán ở kho khác thì không đếm riêng: bill đã nằm trong số của cửa hàng đó.
    const billByStk = !p.owner || (p.ownsMaDiem && !info.buId);
    if (billByStk) for (const stk of p.stkIds) billKeyOfStk.set(stk, p.key);
    mapping.set(p.key, {
      ...info,
      maDiem: p.maDiem,
      maStkMoi: p.stkIds,
      maStkCu: changedKho ? info.maStkCu.filter(stk => !p.stkIds.includes(stk)) : p.stkIds,
      tenSieuThi: p.isClosed ? `${pieceName(p)} (đóng ${dateVN(p.ngayDong)})` : pieceName(p),
      loaiChuoi,
      nhomBaoCao: p.isClosed && groupClosed && !isKho ? CLOSED_CHAIN : null,
      dongCua: p.isClosed, ngayDong: p.ngayDong,
      demBillTheoKho: billByStk,
      khongCoSoBill: !billByStk && !p.ownsMaDiem // số giao dịch không tách được theo mã kho: để trống, không ghi 0
    });
  }

  const visible = (p) => (p.hidden ? null : p.key);
  const resolveOn = (maDiem, date, isTarget) => {
    const owned = (piecesOf.get(maDiem) || []).filter(p => p.ownsMaDiem);
    if (!owned.length) return maDiem;
    const piece = owned.find(p => date <= p.ngayDong);
    if (piece) return visible(piece);
    if (stillOpen.has(maDiem)) return maDiem;
    return isTarget ? null : visible(owned[owned.length - 1]); // hàng trả lại ghi sau ngày đóng cửa
  };

  const buIdLookup = new Map();
  for (const p of pieces) if (p.ownsMaDiem && p.owner.info.buId) buIdLookup.set(p.owner.info.buId, p.maDiem);
  for (const [maDiem, info] of base) if (info.buId) buIdLookup.set(info.buId, maDiem);

  const monthTargetOn = (maDiem, date) => {
    const day = isoDate(date);
    const endOfMonth = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).toISOString().slice(0, 10);
    return resolveOn(maDiem, stillOpen.has(maDiem) ? endOfMonth : day, true);
  };

  const maDiemOf = (key) => { const info = mapping.get(key); return info && 'maDiem' in info ? info.maDiem : key; };
  const storeScope = Array.isArray(filterValues && filterValues.__storeScope) ? new Set(filterValues.__storeScope) : null;
  const inScope = (maDiem) => !storeScope || storeScope.has(maDiem);
  if (onlyInScope && storeScope) for (const key of [...mapping.keys()]) if (!inScope(maDiemOf(key))) mapping.delete(key);

  // Mã kho đã khai ở trang Ánh xạ (kể cả mã cũ, dòng đã khoá) hoặc ở "Cửa hàng đóng cửa". null = không đọc được trang Ánh xạ, hoặc người xem chỉ được xem vài siêu thị:
  // không nhắc, xem undeclaredStoresWarning().
  const declaredStkIds = !base.size || storeScope ? null : new Set([
    ...[...base.values(), ...(base.locked || new Map()).values()].flatMap(info => [...info.maStkMoi, ...info.maStkCu]),
    ...pieces.flatMap(p => p.stkIds)
  ]);

  return {
    mapping, include, declaredStkIds, excludedStkIds, closedStkIds, billKeyOfStk, monthTargetOn,
    entityOn: (maDiem, date) => resolveOn(maDiem, isoDate(date), false),
    targetOn: (maDiem, date) => resolveOn(maDiem, isoDate(date), true),
    entityOfBuId: (buId, date) => { const maDiem = buIdLookup.get(buId); return maDiem ? resolveOn(maDiem, isoDate(date), false) : null; },
    excludedBuIds: (date) => new Set([...buIdLookup].filter(([, maDiem]) => !resolveOn(maDiem, isoDate(date), false)).map(([buId]) => buId)),
    maDiemOf,
    isInScope: (key) => inScope(maDiemOf(key)),
    isClosed: (key) => !!(mapping.get(key) || {}).dongCua,
    countClosed: (keys) => { const shown = new Set(keys); return pieces.filter(p => p.isClosed && p.counted && shown.has(p.key)).length; },
    // Cửa hàng đã đóng nhưng còn doanh thu trong kỳ bắt đầu từ `from` (ngày sớm nhất của mọi kỳ báo cáo so sánh).
    closedInPeriod: (from) => pieces.filter(p => p.isClosed && p.counted && p.ngayDong >= from && inScope(p.maDiem))
      .map(p => ({ stkIds: p.stkIds, ten: pieceName(p), ngayDong: p.ngayDong }))
  };
}

// Báo cáo tồn kho (bản 14.97): tồn là số hiện tại nên cửa hàng đã đóng thì không tính, không có lựa chọn "Gồm cửa hàng đã đóng cửa". Tới hết ngày
// đóng cửa vẫn tính. Trả các mã kho phải loại vào ngày `asOf` (Date hoặc YYYY-MM-DD).
const loadClosedStkIds = async (asOf) => (await loadRevenueStores({}, isoDate(asOf))).excludedStkIds;

const storeDayKey = (key, date) => `${key}|${isoDate(date)}`;

// Những ngày mà từng siêu thị có doanh thu được tính vào báo cáo (theo mã kho đang khai), từ các dòng ngày của domain doanhthu_*. Ghi theo
// siêu thị mà bill của ngày đó thuộc về: kho đã đóng của cửa hàng còn bán có khoá riêng, nhưng bill vẫn là của cửa hàng.
function revenueDaysOf(rows, { mapping, billKeyOfStk = new Map(), maDiemOf = (key) => key, entityOn = (maDiem) => maDiem }) {
  const keyOfStk = new Map();
  for (const [key, info] of mapping) for (const stk of info.maStkMoi) keyOfStk.set(stk, key);
  const days = new Set();
  for (const row of rows) {
    const key = row.entityCode && keyOfStk.get(row.entityCode);
    const billKey = key && (billKeyOfStk.get(row.entityCode) || entityOn(maDiemOf(key), row.eventDate));
    if (billKey) days.add(storeDayKey(billKey, row.eventDate));
  }
  return days;
}

// Quy tắc A10 (người dùng chốt 24/12/2026): siêu thị không có doanh thu theo mã kho mới thì không tính bill. Nguồn chỉ ghi giao dịch theo mã
// điểm, nên siêu thị đã đổi kho vẫn còn giao dịch của kho cũ trong khi doanh thu kho cũ không được tính. days: từ revenueDaysOf().
const hasRevenueOn = (days, key, date) => days.has(storeDayKey(key, date));

// Bill bán lẻ từng ngày của các mã kho đã khai đóng: [{ stkId, eventDate, soBill }]. Job Live và job Lịch sử có thể cùng ghi 1 ngày, giữ dòng
// đồng bộ sau cùng. Bill bán buôn không có ở nguồn này.
async function loadClosedStoreBills(pool, from, to) {
  const stkIds = (await loadClosedStores()).map(s => s.maKho);
  if (!stkIds.length) return [];
  const request = pool.request().input('domain', sql.VarChar(50), BILL_BY_STK_DOMAIN).input('from', sql.Date, from).input('to', sql.Date, to);
  stkIds.forEach((stk, i) => request.input(`stk${i}`, sql.VarChar(100), stk));
  const result = await request.query(`
    SELECT EntityCode, EventDate, TRY_CAST(JSON_VALUE(Measures, '$.SoBillTotal') AS FLOAT) AS SoBill
    FROM (
      SELECT EntityCode, EventDate, Measures, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC) AS rn
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate BETWEEN @from AND @to AND EntityCode IN (${stkIds.map((_, i) => `@stk${i}`).join(', ')})
    ) t
    WHERE rn = 1
  `);
  return result.recordset.map(r => ({ stkId: r.EntityCode, eventDate: isoDate(r.EventDate), soBill: r.SoBill || 0 }));
}

// Gộp kết quả loadClosedStoreBills() thành 1 dòng/cửa hàng/ngày, cùng dạng dòng của domain giaodich_* nhưng entityCode đã là khoá siêu thị.
function closedStoreBillRows(closedBills, stores) {
  const rows = new Map();
  for (const { stkId, eventDate, soBill } of closedBills) {
    const key = stores.billKeyOfStk.get(stkId);
    if (!key) continue;
    const id = storeDayKey(key, eventDate);
    const row = rows.get(id) || { entityCode: key, eventDate, dimensions: {}, measures: { SoGiaoDich: 0, SoGiaoDichBanLe: 0 } };
    row.measures.SoGiaoDich += soBill;
    row.measures.SoGiaoDichBanLe += soBill;
    rows.set(id, row);
  }
  return [...rows.values()];
}

// Số giao dịch theo siêu thị, từ các dòng ngày (đã bỏ dòng đồng bộ trùng) của domain giaodich_*. closedBills: từ loadClosedStoreBills(), cùng khoảng ngày.
function sumTransactionsByStore(dailyRows, stores, revenueDays, closedBills, measureKey = 'SoGiaoDich') {
  const out = new Map();
  const add = (key, row) => {
    if (!key || !hasRevenueOn(revenueDays, key, row.eventDate)) return;
    out.set(key, (out.get(key) || 0) + ((row.measures && row.measures[measureKey]) || 0));
  };
  for (const row of dailyRows) add(row.entityCode && stores.entityOfBuId(row.entityCode, row.eventDate), row);
  for (const row of closedStoreBillRows(closedBills, stores)) add(row.entityCode, row);
  return out;
}

// Ngày sớm nhất trong các kỳ báo cáo đang so sánh, bỏ qua kỳ không chọn.
const earliestFrom = (...ranges) => ranges.filter(Boolean).map(r => r.from).sort()[0];

/**
 * Câu nhắc của báo cáo. from: xem earliestFrom(). shown: số cửa hàng đã đóng đang hiện (khi người xem chọn gồm). Trả { label } ghi vào dòng thời gian (có trong cả file xuất), { warning } hiện trên web khi không
 * tính cửa hàng đã đóng. revenue: doanh thu bị loại (nếu báo cáo tính được), revenueLabel: "năm 2026".
 */
function describeClosedStores(stores, from, { shown = 0, revenue, revenueLabel } = {}) {
  if (stores.include) return { label: shown ? `Gồm ${shown} cửa hàng đã đóng cửa` : null, warning: null };
  const closed = stores.closedInPeriod(from);
  if (!closed.length || revenue === 0) return { label: null, warning: null };
  const count = `${closed.length} cửa hàng đã đóng cửa`;
  const names = closed.slice(0, 5).map(c => `${c.ten} (${dateVN(c.ngayDong)})`).join(', ') + (closed.length > 5 ? '...' : '');
  const amount = revenue ? `, doanh thu ${revenueLabel} là ${(revenue / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ đồng` : '';
  return {
    label: `Không gồm ${count}`,
    warning: `Chưa gồm ${count}${amount}: ${names}. Muốn tính vào báo cáo thì chọn "${INCLUDE_CLOSED_FILTER.label}".`
  };
}

// Gắn câu nhắc vào kết quả runner.
function addClosedStoresNote(result, stores, from, options) {
  const { label, warning } = describeClosedStores(stores, from, options);
  if (!label) return result;
  return {
    ...result,
    periodLabel: [result.periodLabel, label].filter(Boolean).join(' · '),
    warnings: warning ? [warning, ...(result.warnings || [])] : result.warnings
  };
}

// Mã kho có doanh thu nhưng chưa khai ở trang Ánh xạ thì không thuộc siêu thị nào nên mất khỏi báo cáo (bản 14.97): nêu mã và số tiền để người quản trị khai thêm.
// revenueByStk: Map(mã kho -> doanh thu) của khoảng `period`. KHÔNG dùng cho 4 báo cáo "Doanh thu cuối ngày".
function undeclaredStoresWarning(stores, revenueByStk, period) {
  if (!stores.declaredStkIds) return null;
  const missing = [...revenueByStk].filter(([stk, amount]) => !stores.declaredStkIds.has(String(stk).trim()) && Math.round(amount) !== 0)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (!missing.length) return null;
  const money = (v) => `${Math.round(v).toLocaleString('vi-VN')}đ`;
  const list = missing.slice(0, 10).map(([stk, amount]) => `${String(stk).trim()} (${money(amount)})`).join(', ') + (missing.length > 10 ? ` và ${missing.length - 10} mã khác` : '');
  return `Chưa tính ${missing.length} mã kho có doanh thu nhưng chưa khai ở etl-admin, trang "Ánh xạ Điểm - STK_ID": ${list}. Tổng ${money(missing.reduce((t, [, v]) => t + v, 0))}, từ ${dateVN(period.from)} đến ${dateVN(period.to)}.`;
}

module.exports = {
  INCLUDE_CLOSED_FIELD, INCLUDE_CLOSED_FILTER, CLOSED_CHAIN, CLOSED_GROUP_LABEL, CLOSED_TOTAL_LABEL, CLOSED_SECTION_COLOR, undeclaredStoresWarning,
  GRAND_TOTAL_WITH_CLOSED, isRevenueReport, isRevenueDomain, withClosedStoreFilter, wantsClosed, loadClosedStores, loadRevenueStores, loadClosedStkIds,
  revenueDaysOf, hasRevenueOn, loadClosedStoreBills, closedStoreBillRows, sumTransactionsByStore, earliestFrom, describeClosedStores, addClosedStoresNote
};
