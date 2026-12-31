// lib/doanhThuSkuSheets.js — 2 báo cáo "Doanh thu theo ngành hàng - theo mã hàng" (HCRC, LĐTĐ), bản 18.0:
//   - Sheet "Theo mã hàng", MCH3, MCH5: 1 dòng cho mỗi siêu thị và mã hàng (nhóm hàng) của cả khoảng ngày, có cột Ước tháng.
//   - Sheet "Chi tiết từng ngày" vẫn do lib/reportEngine.js đọc thẳng CSDL; loadDailyB2B() ở đây chỉ tách B2B trong bán lẻ ra khỏi cột Bán lẻ.
// Lãi gộp ở báo cáo này KHÔNG trừ hàng hỏng huỷ (giữ như trước), khác báo cáo theo ngành hàng.
const { sql, getPool } = require('../db');
const { vietnamTodayISO } = require('./doanhThuTongHopHcrcRunner');
const { loadRevenueStores, addClosedStoresNote, earliestFrom } = require('./closedStores');
const { loadKhoStkIds } = require('./diemStkMapping');
const { loadStoreScope } = require('./storeScope');
const { describeForecast } = require('./uocThang');
const { loadB2BSales, sumB2B, b2bLoadWarning, storeOfStk, THIEU_LAI_GOP_NOTE } = require('./b2bTrongLeSales');
const { loadPool, loadSkuSales, mchOf, MCH_COLUMNS, missingGroupWarning, listXml, SO } = require('./nganhHangSkuData');
const { loadShared } = require('./doanhThuMtdSieuThiRunner');
const { withRequestCache } = require('./reportHeavyDataCache');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');

const ROW_CAP = 1000000; // sức chứa 1 sheet Excel
const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const KENH = [['Tong', 'T', 'GT'], ['BanLe', 'L', 'GL'], ['B2b', null, null], ['BanBuon', 'B', 'GB']];
const list = (v) => (Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean) : []);

/** Khoảng ngày của 3 sheet tổng hợp. Bỏ trống thì lấy từ đầu tháng, vì cộng mọi năm vào 1 dòng không có ý nghĩa. */
function resolveSummaryRange(value, today) {
  const { from, to } = value && typeof value === 'object' ? value : { from: value, to: value };
  if (from && to) return { range: from <= to ? { from, to } : { from: to, to: from }, note: null };
  const end = to || (from && from > today ? from : today);
  const range = { from: from || `${end.slice(0, 7)}-01`, to: end };
  const missing = from ? 'chưa chọn ngày cuối nên lấy đến hôm nay' : to ? 'chưa chọn ngày đầu nên lấy từ đầu tháng' : 'chưa chọn ngày nên lấy từ đầu tháng đến hôm nay';
  return { range, note: `Dữ liệu từ ${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')} (${missing})` };
}

const money = (key, label) => ({ key, label, width: 1.2, excelMinWidth: 15 });
function describeLayout(sheet, forecast) {
  const groups = [
    { label: 'Số lượng', color: 'gray', cols: [{ key: 'soLuongBan', label: 'SL bán', excelMinWidth: 10 }] },
    { label: 'Doanh thu', color: 'green', cols: [money('dtTong', 'Tổng'), money('dtBanLe', 'Bán lẻ (đã trừ B2B)'), money('dtB2b', 'B2B trong bán lẻ'), money('dtBanBuon', 'Bán buôn')] },
    { label: 'Lãi gộp', color: 'orange', cols: [money('lgTong', 'Tổng lãi gộp'), money('lgBanLe', 'Lãi gộp bán lẻ (đã trừ B2B)'), money('lgB2b', 'Lãi gộp B2B trong bán lẻ'), money('lgBanBuon', 'Lãi gộp bán buôn')] },
    { label: 'Giá trị hàng hỏng hủy', color: 'red', cols: [money('hongHuy', 'Giá trị')] },
    { label: 'Ước doanh thu', color: 'blue', cols: [money('uocTong', 'Tổng doanh thu'), money('uocBanLe', 'Bán lẻ (trừ B2B bán lẻ)'), money('uocB2b', 'B2B trong bán lẻ'), money('uocBanBuon', 'Bán buôn')] },
    { label: 'Ước lãi gộp', color: 'blue', cols: [money('uocLgTong', 'Tổng lãi gộp'), money('uocLgBanLe', 'Lãi gộp trong bán lẻ'), money('uocLgB2b', 'Lãi gộp B2B trong bán lẻ'), money('uocLgBanBuon', 'Lãi gộp bán buôn')] }
  ];
  const goods = sheet === 'maHang' ? [...MCH_COLUMNS.mch5, { key: 'maHang', label: 'Mã hàng', width: 1.1 }, { key: 'tenHang', label: 'Tên hàng', width: 2.4 }] : MCH_COLUMNS[sheet];
  return {
    columns: [
      { key: 'stt', label: 'TT' }, { key: 'maDiem', label: 'Mã điểm' }, { key: 'sieuThi', label: 'Siêu thị', width: 2 },
      { key: 'maNganhHang', label: 'Mã ngành hàng' }, { key: 'tenNganhHang', label: 'Ngành hàng', width: 1.6 }, ...goods, ...groups.flatMap(g => g.cols)
    ],
    columnGroups: groups.map(g => ({ label: g.label, color: g.color, keys: g.cols.map(c => c.key) })),
    columnSuperGroups: [
      { label: 'Số lượng', color: '4B5563', groupLabels: ['Số lượng'] },
      { label: 'Doanh thu', color: '1F3B57', groupLabels: ['Doanh thu'] },
      { label: 'Lãi gộp', color: '7A3E13', groupLabels: ['Lãi gộp'] },
      { label: 'Giá trị hàng hỏng hủy', color: '8B2E2E', groupLabels: ['Giá trị hàng hỏng hủy'] },
      { label: forecast.header, color: '1D4E89', groupLabels: ['Ước doanh thu', 'Ước lãi gộp'] }
    ]
  };
}

/** Mã kho được tính: bỏ Kho và cửa hàng đã đóng, giao với siêu thị người xem được cấp và siêu thị đang chọn. only = null: mọi mã kho còn lại. */
async function resolveStk(filterValues, stores) {
  const scope = await loadStoreScope(filterValues);
  const excluded = new Set([...await loadKhoStkIds(), ...stores.excludedStkIds]);
  const chosen = list(filterValues.STK_ID);
  let only = scope ? new Set(scope.stkIds) : null;
  if (chosen.length) only = new Set(chosen.filter(stk => !only || only.has(stk)));
  if (only) only = new Set([...only].filter(stk => !excluded.has(stk)));
  return { only, excluded, isExcluded: (stk) => (only ? !only.has(stk) : excluded.has(stk)) };
}

const emptySum = () => ({ m: new Array(SO.length).fill(0), u: new Array(SO.length).fill(0), bm: [0, 0, 0], bu: [0, 0, 0] });
const addTo = (target, values) => { for (let i = 0; i < target.length; i += 1) target[i] += values[i]; };
const AT = Object.fromEntries(SO.map((c, i) => [c, i]));

/** Các ô số của 1 dòng từ tổng cộng dồn. m, u: số của kỳ đang xem và kỳ tính Ước theo thứ tự SO; bm, bu: [doanh thu, lãi gộp, số đơn thiếu lãi gộp] của B2B. */
function cellsOf({ m, u, bm, bu }, ratio) {
  const out = { soLuongBan: m[AT.Q], hongHuy: m[AT.H] };
  const fill = (values, [dt, lg, thieu], prefix, prefixLg, scale) => {
    for (const [name, dtKey, lgKey] of KENH) {
      let doanhThu = dtKey ? values[AT[dtKey]] : dt;
      let laiGop = lgKey ? values[AT[lgKey]] : lg;
      if (name === 'BanLe') { doanhThu -= dt; laiGop -= lg; }
      if (thieu && (name === 'BanLe' || name === 'B2b')) laiGop = null;
      out[prefix + name] = scale === null ? null : doanhThu * scale;
      out[prefixLg + name] = scale === null || laiGop === null ? null : laiGop * scale;
    }
  };
  fill(m, bm, 'dt', 'lg', 1);
  fill(u, bu, 'uoc', 'uocLg', ratio);
  return out;
}

async function runDoanhThuSkuSheet(definition, filterValues = {}, pagination = {}) {
  const sheet = definition.activeSheet.value;
  const today = vietnamTodayISO();
  const { range, note } = resolveSummaryRange(filterValues.eventDate, today);
  const forecast = describeForecast(range.to, today);
  const stores = await loadRevenueStores(filterValues, range.to);
  const stk = await resolveStk(filterValues, stores);
  const maHang = list(filterValues.MaHang);
  const maNganh = list(filterValues.MaNganhHang);
  const cache = filterValues.__heavyDataCache;
  const theoMaHang = sheet === 'maHang' || !!cache; // xuất gộp: 3 sheet dùng chung 1 lần đọc theo mã hàng
  const b2bRange = { from: forecast.range && forecast.range.from < range.from ? forecast.range.from : range.from, to: range.to };

  const dwhPool = await getPool('DWH');
  const [sales, b2b] = await withRequestCache(cache, 'doanhThuSku', async () => Promise.all([
    loadPool().then(pool => loadSkuSales(pool, {
      periods: [range, forecast.range], reads: [[0, 1]], onlyStk: stk.only, excludedStk: stk.excluded,
      maNganh: maNganh.length ? maNganh : null, maHang: maHang.length ? maHang : null, theoMaHang
    })),
    loadB2BSales(dwhPool, b2bRange, stores, stk.isExcluded)
  ]));

  const itemOf = theoMaHang ? sales.items : new Map([...sales.items.values()].map(i => [`${i.maNhom}|${i.maNganh}`, i]));
  const owner = storeOfStk(stores.mapping);
  const storeKey = (stkId) => owner.get(stkId) || `stk:${stkId}`;
  const goodsKey = (item) => (sheet === 'maHang' ? item.skuId : mchOf(item, sheet).key);
  const groups = new Map();
  const total = emptySum();
  for (const row of sales.rows) {
    const item = itemOf.get(row.key);
    const [m, u] = row.so;
    if (!item || !(m && SO.some(c => m[c] !== 0)) && !(u && SO.some(c => u[c] !== 0))) continue;
    const key = `${storeKey(row.stk)}|${goodsKey(item)}`;
    let group = groups.get(key);
    if (!group) { group = { stk: row.stk, item, ...emptySum() }; groups.set(key, group); }
    for (const [name, so] of [['m', m], ['u', u]]) {
      if (!so) continue;
      const values = SO.map(c => so[c]);
      addTo(group[name], values);
      addTo(total[name], values);
    }
  }
  const b2bKey = (s) => { const item = sales.items.get(s.skuId); return item ? `${storeKey(s.stk)}|${goodsKey(item)}` : null; };
  for (const [name, period] of [['bm', range], ['bu', forecast.range]]) {
    for (const [key, sum] of sumB2B(b2b.sales, period, b2bKey)) {
      const group = groups.get(key);
      if (!group) continue; // mã không có dòng doanh thu nào ở siêu thị này
      addTo(group[name], [sum.dt, sum.lg, sum.thieu]);
      addTo(total[name], [sum.dt, sum.lg, sum.thieu]);
    }
  }

  const describeStore = new Map();
  const storeCells = (stkId) => {
    const key = storeKey(stkId);
    if (!describeStore.has(key)) {
      const info = stores.mapping.get(key);
      const maDiem = info ? stores.maDiemOf(key) : null;
      describeStore.set(key, { maDiem: maDiem || '', sieuThi: (info && info.tenSieuThi) || `${maDiem || stkId} (chưa khai tên)` });
    }
    return describeStore.get(key);
  };
  const sorted = [...groups.values()].map((g) => {
    const mch = mchOf(g.item, sheet === 'mch3' ? 'mch3' : 'mch5');
    const store = storeCells(g.stk);
    return { g, mch, store, order: `${store.maDiem || '~'}|${store.sieuThi}|${mch.order}|${sheet === 'maHang' ? g.item.maHang : ''}` };
  }).sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));

  const rowLimit = sorted.length > ROW_CAP ? ROW_CAP : null;
  const { rows: shown, warnings: capWarnings } = applyDisplayCap(rowLimit ? sorted.slice(0, ROW_CAP) : sorted, pagination);
  const rows = shown.map(({ g, mch, store }) => ({
    ...store, ...mch.cells, ...(sheet === 'maHang' ? { maHang: g.item.maHang, tenHang: g.item.tenHang } : {}), ...cellsOf(g, forecast.ratio)
  }));
  const layout = describeLayout(sheet, forecast);
  assignSttIfPresent(rows, layout.columns);
  if (rows.length) rows.push({ sieuThi: 'Tổng', ...cellsOf(total, forecast.ratio), __isSubtotal: true, __isGrandTotal: true });

  const warnings = [
    ...capWarnings, forecast.range ? null : `${forecast.note}.`, b2bLoadWarning(b2b.error), total.bm[2] || total.bu[2] ? THIEU_LAI_GOP_NOTE : null,
    missingGroupWarning(sales.items)
  ].filter(Boolean);
  const result = {
    ...layout, rows, warnings, rowLimit, dataRange: range, periodLabel: [note, forecast.note].filter(Boolean).join(' · '),
    ...(note ? { displayTitle: `${definition.title} — ${definition.activeSheet.label}` } : {})
  };
  const from = earliestFrom(range, forecast.range);
  return addClosedStoresNote(result, stores, from, { shown: stores.closedInPeriod(from).length });
}

/**
 * Sheet "Chi tiết từng ngày": B2B trong bán lẻ của đúng các dòng báo cáo đang lọc. definition đã gắn excludeKho và storeScope (lib/reportRunner.js).
 * Trả { adjust(row), adjustTotals(totals), warnings, blankTotals }.
 */
async function loadDailyB2B(pool, definition, filterValues = {}) {
  const today = vietnamTodayISO();
  const date = filterValues.eventDate && typeof filterValues.eventDate === 'object' ? filterValues.eventDate : { from: filterValues.eventDate, to: filterValues.eventDate };
  const range = { from: date.from || '2000-01-01', to: date.to || '2100-01-01' };
  const stores = await loadRevenueStores(filterValues, date.to || today);
  const excluded = definition.excludeKho ? definition.excludeKho.stkIds : new Set();
  const chosen = new Set(list(filterValues.STK_ID));
  const isExcluded = (stk) => excluded.has(stk) || (chosen.size > 0 && !chosen.has(stk)) || (!!definition.storeScope && !definition.storeScope.hasStk(stk));
  const maHang = new Set(list(filterValues.MaHang));
  const maNganh = new Set(list(filterValues.MaNganhHang));

  const key = `b2bTungNgay:${JSON.stringify([range, [...excluded].sort(), [...chosen].sort(), definition.storeScope ? [...definition.storeScope.stkIds].sort() : null, filterValues.gomCuaHangDongCua || null])}`;
  const { sales, error, nganhOf } = await loadShared(key, async () => {
    const loaded = await loadB2BSales(pool, range, stores, isExcluded);
    // Chỉ tính đơn có dòng doanh thu cùng mã kho, mã hàng, ngày; đồng thời lấy ngành hàng để áp ô lọc "Ngành hàng" cho dòng Tổng.
    const keys = new Set(loaded.sales.flatMap(s => s.khoa.map(k => `${s.ngay}${k}`)));
    if (!keys.size) return { ...loaded, nganhOf: new Map() };
    const found = await pool.request().input('sales', sql.VarChar(50), SALES_DOMAIN).input('list', sql.NVarChar(sql.MAX), listXml(keys)).query(`
      DECLARE @x XML = CAST(@list AS XML);
      SELECT DISTINCT n.i.value('@v', 'NVARCHAR(110)') COLLATE DATABASE_DEFAULT AS K INTO #k FROM @x.nodes('/r/i') n(i);
      SELECT k.K, RTRIM(f.MaNganhHang) AS MaNganh FROM #k k CROSS APPLY (
        SELECT TOP 1 MaNganhHang FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @sales AND EntityCode = SUBSTRING(k.K, 11, 100) AND EventDate = CONVERT(DATE, LEFT(k.K, 10), 23) ORDER BY SyncedAt DESC) f;
      DROP TABLE #k;`);
    return { ...loaded, nganhOf: new Map(found.recordset.map(r => [r.K.replace(/\s+/g, ''), r.MaNganh || ''])) };
  });

  const byRow = new Map();
  const sum = { dt: 0, lg: 0, thieu: 0 };
  for (const s of sales) {
    const id = `${s.ngay}${s.stk}_${s.skuId}`;
    if (!nganhOf.has(id) || (maHang.size && !maHang.has(s.skuId)) || (maNganh.size && !maNganh.has(nganhOf.get(id)))) continue;
    const row = byRow.get(id) || { dt: 0, lg: 0, thieu: 0 };
    for (const target of [row, sum]) { target.dt += s.dt; target.lg += s.lg || 0; target.thieu += s.lg === null ? 1 : 0; }
    byRow.set(id, row);
  }

  const names = new Map();
  const owner = storeOfStk(stores.mapping);
  const nameOf = (stk) => {
    if (!names.has(stk)) names.set(stk, (stores.mapping.get(owner.get(stk)) || {}).tenSieuThi || `${stk} (chưa khai tên)`);
    return names.get(stk);
  };
  const isoDay = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
  return {
    adjust(row) {
      const d = row.dimensions, m = row.measures;
      const stkId = String(d.STK_ID ?? '').trim();
      const b2b = byRow.get(`${isoDay(row.eventDate)}${stkId}_${String(d.MaHang ?? '').trim()}`) || { dt: 0, lg: 0, thieu: 0 };
      d.TenSieuThi = nameOf(stkId);
      m.DoanhThuB2B = b2b.dt;
      m.DoanhThuBanLe = (m.DoanhThuBanLe || 0) - b2b.dt;
      m.LaiGopB2B = b2b.thieu ? null : b2b.lg;
      m.LaiGopBanLe = b2b.thieu ? null : (m.LaiGopBanLe || 0) - b2b.lg;
    },
    adjustTotals(totals) {
      return {
        ...totals, doanhThuB2B: sum.dt, doanhThuBanLe: (totals.doanhThuBanLe || 0) - sum.dt,
        laiGopB2B: sum.thieu ? null : sum.lg, laiGopBanLe: sum.thieu ? null : (totals.laiGopBanLe || 0) - sum.lg
      };
    },
    blankTotals: sum.thieu ? ['laiGopB2B', 'laiGopBanLe'] : [],
    warnings: [b2bLoadWarning(error), sum.thieu ? THIEU_LAI_GOP_NOTE : null].filter(Boolean)
  };
}

module.exports = { runDoanhThuSkuSheet, loadDailyB2B, resolveSummaryRange };
