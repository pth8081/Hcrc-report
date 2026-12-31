// lib/doanhThuMtdSieuThiRunner.js — Báo cáo "Theo dõi doanh thu MTD theo siêu thị" (bản 16.3), bc-doanhthu-mtd-sieu-thi.md.
//
// 8 sheet = {từng siêu thị, cả chuỗi} x {ngành hàng, MCH3, nhóm hàng (MCH5), mã hàng}. Cả 8 sheet cộng lên từ cùng 1 nguồn là doanh thu theo
// mã hàng (domain `doanhthu_sku_nganhhang`) nên tổng luôn khớp nhau. Khoảng ngày (M, M-1, Y-1), B2B trong lẻ và LFL/NSO dùng lại đúng cách
// tính của "Theo dõi doanh thu MTD theo kế hoạch" (lib/doanhThuMtdKeHoachRunner.js), không viết công thức thứ 2.
const { sql, getPool } = require('../db');
const { buildStkIdLookup } = require('./diemStkMapping');
const { loadRevenueStores, addClosedStoresNote, undeclaredStoresWarning } = require('./closedStores');
const { loadNsoMaDiemSet } = require('./nsoStores');
const { loadB2BTrongLeSkus, getLastLoadError: getB2BLoadError } = require('./b2bTrongLeSkus');
const { lastMonthOf, lastYearOf } = require('./comparePeriods');
const reportResultCache = require('./reportResultCache');
const { withRequestCache } = require('./reportHeavyDataCache');
const { applyDisplayCap } = require('./reportCellFormat');
const { describeUpdatedTo } = require('./dataFreshness');
const { updatedText } = require('./reportTitleDate');
const { dataSourcesOf } = require('./reportDataSources');
const {
  resolveMtdRange, pctOrNull, isKhoMaDiem, fetchB2BTrongLeByMaDiem, vietnamTodayISO, formatDateVN
} = require('./doanhThuMtdKeHoachRunner');

const TITLE = 'Theo dõi doanh thu MTD theo siêu thị';
const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const GROUP_DOMAIN = 'nhomhang_sku';
const STORE_DOMAIN = 'doanhthu_chinhanh';
// Kết nối riêng, không dùng chung với Forecast Post, Top 200 Sale: báo cáo này có thể giữ kết nối cả phút, làm các báo cáo đó chờ rồi báo lỗi (F8).
// Hết kết nối thì xếp hàng chờ tối đa 5 phút. Cả 2 mốc thấp hơn 10 phút của route.
const MTD_POOL = { requestTimeoutMs: 8 * 60 * 1000, poolMax: 3, acquireTimeoutMs: 5 * 60 * 1000 };
// Trần riêng: Excel chỉ chứa được 1.048.576 dòng/sheet. Mọi siêu thị x mọi mã hàng thật vẫn nằm dưới mức này.
const ROW_CAP = 1000000;
const LECH_TOI_DA = 0.005;
const CHUA_CO_NHOM = '(chưa có nhóm)';

const KY = ['m', 'm1', 'y1'];
const KY_LABEL = { m: 'M', m1: 'M-1', y1: 'Y-1' };
const CAP_LIST = {
  nganh: { ma: 'maNganh', cols: [['maNganh', 'Mã ngành', 0.9], ['tenNganh', 'Tên ngành hàng', 2]] },
  mch3: { ma: 'maMch3', cols: [['maNganh', 'Mã ngành', 0.9], ['tenNganh', 'Tên ngành hàng', 2], ['maMch3', 'MCH3', 1], ['tenMch3', 'Tên MCH3', 2.4]] },
  mch5: {
    ma: 'maNhom',
    cols: [['maNganh', 'Mã ngành', 0.9], ['tenNganh', 'Tên ngành hàng', 2], ['maMch3', 'MCH3', 1], ['tenMch3', 'Tên MCH3', 2.4],
      ['maNhom', 'Mã nhóm', 1.2], ['tenNhom', 'Tên nhóm hàng', 2.4]]
  },
  sku: {
    ma: 'maHang',
    cols: [['maNganh', 'Mã ngành', 0.9], ['tenNganh', 'Tên ngành hàng', 2], ['maMch3', 'MCH3', 1], ['tenMch3', 'Tên MCH3', 2.4],
      ['maNhom', 'Mã nhóm', 1.2], ['tenNhom', 'Tên nhóm hàng', 2.4], ['maHang', 'Mã hàng', 1.2], ['tenHang', 'Tên hàng', 3.2]]
  }
};
const SHEETS = [
  { value: 'stNganh', label: 'ST - Ngành hàng', theoSieuThi: true, cap: 'nganh' },
  { value: 'stMch3', label: 'ST - MCH3', theoSieuThi: true, cap: 'mch3' },
  { value: 'stMch5', label: 'ST - MCH5', theoSieuThi: true, cap: 'mch5' },
  { value: 'stMaHang', label: 'ST - Mã hàng', theoSieuThi: true, cap: 'sku' },
  { value: 'chuoiNganh', label: 'Chuỗi - Ngành hàng', theoSieuThi: false, cap: 'nganh' },
  { value: 'chuoiMch3', label: 'Chuỗi - MCH3', theoSieuThi: false, cap: 'mch3' },
  { value: 'chuoiMch5', label: 'Chuỗi - MCH5', theoSieuThi: false, cap: 'mch5' },
  { value: 'chuoiMaHang', label: 'Chuỗi - Mã hàng', theoSieuThi: false, cap: 'sku' }
];
const DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS = SHEETS.map(({ value, label }) => ({ value, label }));
const DOANHTHU_MTD_SIEUTHI_DEFAULT_SHEET = SHEETS[0].value;

const NHOM_SIEU_THI = [
  { value: 'tatCa', label: 'Tất cả siêu thị' },
  { value: 'lfl', label: 'LFL (không gồm siêu thị mới NSO)' },
  { value: 'nso', label: 'NSO (siêu thị mới)' }
];

const isoDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const keyOfB2B = (store, maHang) => `${store}\u0001${maHang}`;

/** Siêu thị được tính: bỏ Kho, siêu thị ngoài quyền xem, theo ô "Siêu thị" và ô "Nhóm siêu thị". Trả Map khoá siêu thị -> thông tin. */
function pickStores(stores, nsoSet, filterValues) {
  const chosen = new Set((Array.isArray(filterValues.maDiem) ? filterValues.maDiem : []).filter(Boolean).map(v => String(v).trim()));
  const nhom = filterValues.nhomSieuThi || 'tatCa';
  const out = new Map();
  for (const [key, info] of stores.mapping) {
    if (isKhoMaDiem(stores.mapping, key)) continue;
    const maDiem = text(stores.maDiemOf(key));
    if (chosen.size && !chosen.has(maDiem)) continue;
    const isNso = nsoSet.has(maDiem);
    if (nhom === 'nso' && (!isNso || info.dongCua)) continue;
    if (nhom === 'lfl' && (isNso || info.dongCua)) continue;
    out.set(key, { maDiem, ten: info.tenSieuThi || `${maDiem} (chưa khai tên)`, dongCua: !!info.dongCua });
  }
  return out;
}

const byText = (a, b) => (a === b ? 0 : !a ? 1 : !b ? -1 : a < b ? -1 : 1);
function compareStores(a, b) {
  if (a.dongCua !== b.dongCua) return a.dongCua ? 1 : -1;
  return byText(a.maDiem, b.maDiem) || byText(a.ten, b.ten);
}

/** Kỳ nào có 2 nguồn cùng ghi 1 ngày (job Live và Lịch sử) thì phải khử trùng; 1 nguồn thì không thể trùng, bỏ bước sắp xếp cho nhanh. */
async function needsDedupe(pool, domain, range) {
  const result = await pool.request()
    .input('domain', sql.VarChar(50), domain).input('from', sql.Date, range.from).input('to', sql.Date, range.to)
    .query(`SELECT TOP 2 SourceSystem FROM dwh.ReportFacts WITH (FORCESEEK)
            WHERE Domain = @domain AND EventDate BETWEEN @from AND @to GROUP BY SourceSystem`);
  return result.recordset.length > 1;
}

// EntityCode của `doanhthu_sku_nganhhang` là "<mã kho>_<SKU_ID>", của `doanhthu_chinhanh` là mã kho.
const STK_OF_ENTITY = "RTRIM(LEFT(EntityCode, CHARINDEX('_', EntityCode + '_') - 1))";

/**
 * Đọc 1 kỳ của 1 nguồn ra bảng tạm @into rồi mới khử trùng và cộng ở câu sau. Gộp 1 câu thì SQL Server đoán số dòng quá thấp, cấp thiếu bộ nhớ, chậm
 * hơn 3 lần. Đổi Measures sang NVARCHAR(4000) trước khi tách số nhanh hơn 2 lần so với tách thẳng từ NVARCHAR(MAX). Đo trên 11 triệu dòng thử.
 */
function readSql(domainParam, i, into, measures, stkOnly, extraWhere = '') {
  const cols = Object.entries(measures).map(([name, key]) => `TRY_CAST(JSON_VALUE(f.M, '$.${key}') AS DECIMAL(19,4)) AS ${name}`).join(', ');
  const source = `dwh.ReportFacts r WITH (FORCESEEK)`;
  const where = `Domain = ${domainParam} AND EventDate BETWEEN @from${i} AND @to${i}${extraWhere}`;
  // Chọn vài siêu thị: lọc mã kho ngay trên chỉ mục rồi mới mở số liệu, nếu không SQL Server vẫn mở số liệu của mọi siêu thị.
  const pick = stkOnly ? `SELECT Id INTO ${into}_id FROM ${source} WHERE ${where} AND ${STK_OF_ENTITY} IN (SELECT StkId FROM #stk);` : '';
  const from = stkOnly ? `${into}_id c JOIN dwh.ReportFacts r ON r.Id = c.Id` : `${source} WHERE ${where}`;
  return `${pick}
    SELECT f.EntityCode, f.EventDate, f.SyncedAt, f.Id, ${cols} INTO ${into} FROM (
      SELECT r.Id, r.EntityCode, r.EventDate, r.SyncedAt, CAST(r.Measures AS NVARCHAR(4000)) AS M FROM ${from}) f OPTION (RECOMPILE);
    ${stkOnly ? `DROP TABLE ${into}_id;` : ''}`;
}
/** Bảng số gọn: mỗi dòng 12 số = 3 kỳ x (tổng, bán lẻ gốc, bán buôn, B2B trong lẻ). Để ngoài bộ nhớ chính của Node vì có thể tới hơn 1 triệu dòng. */
class SoTable {
  constructor() { this.n = 0; this.data = new Float64Array(12 * 1024); }

  add() {
    if ((this.n + 1) * 12 > this.data.length) { const bigger = new Float64Array(this.data.length * 2); bigger.set(this.data); this.data = bigger; }
    this.n += 1;
    return this.n - 1;
  }
}

/** Chạy câu lệnh và nhận từng dòng. handlers[i](row) nhận dòng của kết quả thứ i. */
function streamQuery(request, sqlText, handlers) {
  return new Promise((resolve, reject) => {
    let index = -1;
    let failure = null;
    request.stream = true;
    request.on('recordset', () => { index += 1; });
    request.on('row', row => handlers[index](row));
    request.on('error', (err) => { failure = failure || err; });
    request.on('done', () => (failure ? reject(failure) : resolve()));
    request.query(sqlText);
  });
}

const latestOnly = (table, dedupe) => (dedupe
  ? `(SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS __rn FROM ${table}) x WHERE __rn = 1) d`
  : `${table} d`);

const SO_COT = KY.flatMap((_, i) => [`T${i}`, `L${i}`, `B${i}`]);

/**
 * Đọc doanh thu 3 kỳ, cộng theo (siêu thị nếu theoSieuThi) x (mã hàng hoặc nhóm hàng). EntityCode của nguồn là "<mã kho>_<SKU_ID>" nên không
 * phải mở JSON Dimensions của hàng triệu dòng. stkOnly: chỉ đọc các mã kho đang chọn, chọn ít siêu thị thì nhanh hơn nhiều. T = tổng doanh thu, L = bán lẻ, B = bán buôn; chỉ số 0, 1, 2 là kỳ M, M-1, Y-1.
 */
async function loadSales(pool, { ranges, stkToStore, stkOnly, theoMaHang, theoSieuThi }) {
  const dedupe = await Promise.all(ranges.map(r => needsDedupe(pool, SALES_DOMAIN, r)));
  const dedupeStore = await Promise.all(ranges.map(r => needsDedupe(pool, STORE_DOMAIN, r)));
  const request = pool.request();
  request.input('sales', sql.VarChar(50), SALES_DOMAIN).input('group', sql.VarChar(50), GROUP_DOMAIN).input('store', sql.VarChar(50), STORE_DOMAIN);
  request.input('today', sql.Date, vietnamTodayISO());
  request.input('stkXml', sql.NVarChar(sql.MAX), `<r>${[...stkToStore].map(([stk, key]) => `<i s="${xml(stk)}" k="${xml(key)}"/>`).join('')}</r>`);
  ranges.forEach((r, i) => request.input(`from${i}`, sql.Date, r.from).input(`to${i}`, sql.Date, r.to));
  const groupKeys = [theoSieuThi && 'k.StoreKey', theoMaHang ? 's.MaHang' : 's.MaNhom', !theoMaHang && 's.MaNganh'].filter(Boolean).join(', ');

  const sqlText = `
    SET NOCOUNT ON;
    DECLARE @x XML = CAST(@stkXml AS XML);
    SELECT DISTINCT n.i.value('@s', 'NVARCHAR(50)') COLLATE DATABASE_DEFAULT AS StkId, n.i.value('@k', 'NVARCHAR(100)') COLLATE DATABASE_DEFAULT AS StoreKey
    INTO #stk FROM @x.nodes('/r/i') n(i);

    ${ranges.map((_, i) => `
    ${readSql('@sales', i, `#doc${i}`, { T: 'DoanhThu', L: 'DoanhThuBanLe', B: 'DoanhThuBanBuon' }, stkOnly)}
    SELECT ${i} AS Ky, EntityCode, SUM(ISNULL(T, 0)) AS T, SUM(ISNULL(L, 0)) AS L, SUM(ISNULL(B, 0)) AS B, SUM(CASE WHEN EventDate < @today THEN T ELSE 0 END) AS TruocHomNay,
      SUM(CASE WHEN L IS NULL THEN ABS(ISNULL(T, 0)) ELSE 0 END) AS ChuaTach
    INTO #ky${i} FROM ${latestOnly(`#doc${i}`, dedupe[i])} GROUP BY EntityCode;
    DROP TABLE #doc${i};
    ${readSql('@store', i, `#st${i}`, { T: 'doanhThu' }, stkOnly)}`).join('')}
    SELECT * INTO #agg FROM (${ranges.map((_, i) => `SELECT * FROM #ky${i}`).join(' UNION ALL ')}) a;

    SELECT e.EntityCode, RTRIM(LEFT(e.EntityCode, p.v - 1)) AS StkId, RTRIM(SUBSTRING(e.EntityCode, p.v + 1, 100)) AS SkuId,
      ${SO_COT.map(c => `SUM(CASE WHEN Ky = ${c[1]} THEN ${c[0]} ELSE 0 END) AS ${c}`).join(', ')}
    INTO #pivot FROM #agg e CROSS APPLY (SELECT CHARINDEX('_', e.EntityCode) AS v) p WHERE p.v > 1 GROUP BY e.EntityCode, p.v;

    SELECT x.SkuId, x.MauEntity, c.Dimensions AS NhomJson, CAST(NULL AS NVARCHAR(MAX)) AS HangJson INTO #ten
    FROM (SELECT SkuId, MAX(EntityCode) AS MauEntity FROM #pivot GROUP BY SkuId) x
    LEFT JOIN (SELECT RTRIM(EntityCode) AS SkuId, Dimensions, ROW_NUMBER() OVER (PARTITION BY RTRIM(EntityCode) ORDER BY EventDate DESC, Id DESC) AS rn
               FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @group) c ON c.SkuId = x.SkuId AND c.rn = 1;
    UPDATE t SET HangJson = f.Dimensions FROM #ten t CROSS APPLY (
      SELECT TOP 1 Dimensions FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @sales AND EntityCode = t.MauEntity ORDER BY EventDate DESC) f
    WHERE t.NhomJson IS NULL;

    SELECT SkuId,
      COALESCE(NULLIF(RTRIM(COALESCE(JSON_VALUE(NhomJson, '$.MaHangHienThi'), JSON_VALUE(HangJson, '$.MaHangHienThi'))), ''), SkuId) AS MaHang,
      COALESCE(JSON_VALUE(NhomJson, '$.TenHang'), JSON_VALUE(HangJson, '$.TenHang')) AS TenHang,
      ISNULL(RTRIM(JSON_VALUE(NhomJson, '$.MaNhom')), '') AS MaNhom, JSON_VALUE(NhomJson, '$.TenNhom') AS TenNhom,
      ISNULL(RTRIM(JSON_VALUE(NhomJson, '$.MaMCH3')), '') AS MaMch3, JSON_VALUE(NhomJson, '$.TenMCH3') AS TenMch3,
      ISNULL(RTRIM(COALESCE(JSON_VALUE(NhomJson, '$.MaNganh'), JSON_VALUE(HangJson, '$.MaNganhHang'))), '') AS MaNganh,
      COALESCE(JSON_VALUE(NhomJson, '$.TenNganh'), JSON_VALUE(HangJson, '$.TenNganhHang')) AS TenNganh
    INTO #sku FROM #ten;

    SELECT MaHang, TenHang, MaNhom, TenNhom, MaMch3, TenMch3, MaNganh, TenNganh FROM #sku;

    SELECT ${groupKeys}, ${SO_COT.map(c => `SUM(p.${c}) AS ${c}`).join(', ')}
    FROM #pivot p JOIN #stk k ON k.StkId = p.StkId JOIN #sku s ON s.SkuId = p.SkuId GROUP BY ${groupKeys};

    SELECT Ky, ${STK_OF_ENTITY} AS StkId, SUM(T) AS T, SUM(TruocHomNay) AS TruocHomNay, SUM(ChuaTach) AS ChuaTach
    FROM #agg GROUP BY Ky, ${STK_OF_ENTITY};

    ${ranges.map((_, i) => `SELECT ${i} AS Ky, RTRIM(EntityCode) AS StkId, SUM(CASE WHEN EventDate < @today THEN T ELSE 0 END) AS TruocHomNay
    FROM ${latestOnly(`#st${i}`, dedupeStore[i])} GROUP BY RTRIM(EntityCode)`).join(' UNION ALL ')};
    DROP TABLE #stk, #ky0, #ky1, #ky2, #st0, #st1, #st2, #agg, #pivot, #ten, #sku;
  `;
  const hang = [], theoKho = [], doiChieu = [];
  const soLieu = { store: [], ma: [], so: new SoTable() };
  const names = new Map(); // mã siêu thị, mã hàng lặp lại rất nhiều lần: giữ chung 1 chuỗi
  const intern = (v) => { const old = names.get(v); if (old !== undefined) return old; names.set(v, v); return v; };
  await streamQuery(request, sqlText, [
    row => hang.push(row),
    (row) => {
      const at = soLieu.so.add() * 12, { data } = soLieu.so;
      data[at] = row.T0; data[at + 1] = row.L0; data[at + 2] = row.B0;
      data[at + 4] = row.T1; data[at + 5] = row.L1; data[at + 6] = row.B1;
      data[at + 8] = row.T2; data[at + 9] = row.L2; data[at + 10] = row.B2;
      soLieu.store.push(theoSieuThi ? intern(row.StoreKey) : '');
      soLieu.ma.push(intern(theoMaHang ? row.MaHang : `${row.MaNhom}|${row.MaNganh}`));
    },
    row => theoKho.push(row),
    row => doiChieu.push(row)
  ]);
  return { hang, soLieu, theoKho, doiChieu };
}

/** Danh mục: theo mã hàng (dùng cho sheet mã hàng và số B2B trong lẻ) và theo nhóm hàng. */
function buildCatalog(hang) {
  const byMaHang = new Map();
  const byNhom = new Map();
  for (const h of hang) {
    const item = {
      maHang: h.MaHang, tenHang: text(h.TenHang), maNhom: h.MaNhom, tenNhom: text(h.TenNhom),
      maMch3: h.MaMch3, tenMch3: text(h.TenMch3), maNganh: h.MaNganh, tenNganh: text(h.TenNganh)
    };
    const old = byMaHang.get(item.maHang);
    if (!old || (!old.maNhom && item.maNhom)) byMaHang.set(item.maHang, item);
    const nhomKey = `${item.maNhom}|${item.maNganh}`;
    if (!byNhom.has(nhomKey)) byNhom.set(nhomKey, { ...item, maHang: '', tenHang: '' });
  }
  return { byMaHang, byNhom };
}

/** Cộng số liệu lên đúng cấp của sheet. Trả các dòng { store, item, at }, at là vị trí của dòng trong bảng số `so`. */
function rollUp({ soLieu, b2b, catalog, stores, sheet, theoMaHang }) {
  const { ma } = CAP_LIST[sheet.cap];
  const groups = new Map();
  const list = [];
  const so = new SoTable();
  const groupOf = (storeKey, item) => {
    // Hàng chưa có nhóm vẫn tách theo ngành hàng để tổng từng ngành luôn đúng.
    const id = item[ma] || `\u0001${item.maNganh}`;
    const nhom = sheet.theoSieuThi ? storeKey : '';
    let ofStore = groups.get(nhom);
    if (!ofStore) { ofStore = new Map(); groups.set(nhom, ofStore); }
    let g = ofStore.get(id);
    if (!g) { g = { store: sheet.theoSieuThi ? stores.get(storeKey) : null, item, at: so.add() * 12 }; ofStore.set(id, g); list.push(g); }
    return g.at;
  };
  const items = theoMaHang ? catalog.byMaHang : catalog.byNhom;
  for (let i = 0; i < soLieu.ma.length; i += 1) {
    const at = groupOf(soLieu.store[i], items.get(soLieu.ma[i]));
    for (let j = 0; j < 12; j += 1) so.data[at + j] += soLieu.so.data[i * 12 + j];
  }
  const khongRo = { maHang: '', tenHang: '', maNhom: '', tenNhom: '', maMch3: '', tenMch3: '', maNganh: '', tenNganh: '' };
  b2b.forEach((byKey, i) => {
    for (const [key, value] of byKey) {
      const [storeKey, maHang] = key.split('\u0001');
      if (!stores.has(storeKey)) continue;
      const at = groupOf(storeKey, catalog.byMaHang.get(maHang) || { ...khongRo, maHang });
      so.data[at + i * 4 + 3] += value;
    }
  });
  return { list, so: so.data };
}

function moneyCells(so, at, chuaTach) {
  const cells = {};
  KY.forEach((ky, i) => {
    const k = at + i * 4;
    const tong = Math.round(so[k]), banLeGoc = Math.round(so[k + 1]), banBuon = Math.round(so[k + 2]), b2b = Math.round(so[k + 3]);
    const thieu = chuaTach[i];
    Object.assign(cells, {
      [`${ky}_tong`]: tong,
      [`${ky}_banLe`]: thieu ? null : banLeGoc - b2b,
      [`${ky}_tongBuon`]: thieu ? null : banBuon + b2b,
      [`${ky}_b2b`]: b2b,
      [`${ky}_banBuon`]: thieu ? null : banBuon
    });
  });
  for (const ky of ['m1', 'y1']) {
    for (const cot of ['tong', 'banLe', 'tongBuon']) {
      const nay = cells[`m_${cot}`], truoc = cells[`${ky}_${cot}`];
      cells[`pct_${ky}_${cot}`] = nay === null || truoc === null ? null : pctOrNull(nay - truoc, truoc);
    }
  }
  return cells;
}

const SO_TIEN = [['tong', 'Tổng doanh số'], ['banLe', 'Bán lẻ (đã trừ B2B trong lẻ)'], ['tongBuon', 'Tổng bán buôn'],
  ['b2b', 'Trong đó: B2B trong lẻ'], ['banBuon', 'Trong đó: Bán buôn']];
const TANG_TRUONG = [['tong', 'Tổng doanh số'], ['banLe', 'Bán lẻ'], ['tongBuon', 'Tổng bán buôn']];
const MAU_KY = { m: 'C6E0B4', m1: 'BDD7EE', y1: 'D9D2E9' };
const MAU_PHAN_TRAM = 'FFF2CC';

function describeColumns(sheet, ranges) {
  const columns = [
    ...(sheet.theoSieuThi ? [{ key: 'maDiem', label: 'Mã điểm', width: 0.8 }, { key: 'tenSieuThi', label: 'Siêu thị', width: 2.4 }] : []),
    ...CAP_LIST[sheet.cap].cols.map(([key, label, width]) => ({ key, label, width }))
  ];
  const groups = [];
  const span = (r) => (r.from === r.to ? formatDateVN(r.from) : `${formatDateVN(r.from)} - ${formatDateVN(r.to)}`);
  KY.forEach((ky, i) => {
    const cols = SO_TIEN.map(([cot, label]) => ({ key: `${ky}_${cot}`, label, width: 1.5 }));
    columns.push(...cols);
    groups.push({ label: `${KY_LABEL[ky]}: ${span(ranges[i])}`, color: MAU_KY[ky], keys: cols.map(c => c.key) });
  });
  for (const ky of ['m1', 'y1']) {
    const cols = TANG_TRUONG.map(([cot, label]) => ({ key: `pct_${ky}_${cot}`, label, format: 'percent', decimals: 1, width: 1 }));
    columns.push(...cols);
    groups.push({ label: `% M so với ${KY_LABEL[ky]}`, color: MAU_PHAN_TRAM, keys: cols.map(c => c.key) });
  }
  return { columns, groups };
}

const money = (v) => `${Math.round(v).toLocaleString('vi-VN')}đ`;

/** Câu nhắc khi số liệu của kỳ nào chưa đủ. Kỳ này chỉ so tới hết hôm qua, vì trong ngày 2 nguồn đồng bộ lệch nhau vài phút. */
function dataWarnings({ data, stkToStore, stores, chuaTach, tongLech, catalog }) {
  const out = [];
  const tenOf = (keys) => {
    const list = [...keys].map(k => stores.get(k).ten);
    return list.slice(0, 5).join(', ') + (list.length > 5 ? ` và ${list.length - 5} siêu thị khác` : '');
  };
  KY.forEach((ky, i) => {
    const theoHang = new Map(), theoSieuThi = new Map();
    const add = (map, rows) => {
      for (const r of rows) {
        const key = r.Ky === i && stkToStore.get(r.StkId);
        if (key) map.set(key, (map.get(key) || 0) + (r.TruocHomNay || 0));
      }
    };
    add(theoHang, data.theoKho);
    add(theoSieuThi, data.doiChieu);
    const lech = [...theoSieuThi].filter(([key, tong]) => Math.abs(tong - (theoHang.get(key) || 0)) > Math.max(1000, Math.abs(tong) * LECH_TOI_DA));
    if (lech.length) {
      const chenh = lech.reduce((t, [key, tong]) => t + (theoHang.get(key) || 0) - tong, 0);
      out.push(`Kỳ ${KY_LABEL[ky]}: doanh thu theo mã hàng lệch hơn 0,5% so với doanh thu của siêu thị ở ${tenOf(lech.map(([key]) => key))} (chênh ${money(chenh)}). `
        + 'Số theo mã hàng của kỳ này có thể chưa đồng bộ đủ ngày, báo IT kiểm tra job "Doanh thu theo Mã hàng-Ngành hàng".');
    }
    if (chuaTach[i]) out.push(`Kỳ ${KY_LABEL[ky]}: có doanh thu chưa tách được bán lẻ, bán buôn nên các cột này để trống. Báo IT đồng bộ lại doanh thu theo mã hàng của kỳ này.`);
    if (tongLech[i]) out.push(`Kỳ ${KY_LABEL[ky]}: ${money(tongLech[i])} có trong "Tổng doanh số" nhưng không thuộc bán lẻ hay bán buôn (mã giao dịch 232 của DSMART).`);
  });
  const chuaCoNhom = [...catalog.byMaHang.values()].filter(h => !h.maNhom);
  if (chuaCoNhom.length) {
    out.push(`${chuaCoNhom.length.toLocaleString('vi-VN')} mã hàng chưa có nhóm hàng, hiện ở dòng "${CHUA_CO_NHOM}"`
      + (chuaCoNhom.length === catalog.byMaHang.size ? '. Job "Nhóm hàng theo SKU" chưa chạy, báo IT.' : `: ${chuaCoNhom.slice(0, 5).map(h => h.maHang).join(', ')}${chuaCoNhom.length > 5 ? '...' : ''}.`));
  }
  return out;
}

async function loadReportData(filterValues) {
  const pool = await getPool('DWH', MTD_POOL);
  const range = resolveMtdRange(filterValues);
  const ranges = [range, lastMonthOf(range), lastYearOf(range)];
  const [revenueStores, nsoSet, b2bSkuMap] = await Promise.all([
    loadRevenueStores(filterValues, range.to, { onlyInScope: true }), loadNsoMaDiemSet(), loadB2BTrongLeSkus()
  ]);
  return { pool, range, ranges, revenueStores, b2bSkuMap, b2bError: b2bSkuMap.size === 0 ? getB2BLoadError() : null, stores: pickStores(revenueStores, nsoSet, filterValues) };
}

const NHOM_CACHE_MS = 5 * 60 * 1000;
const dangDoc = new Map(); // 2 người mở cùng lúc, cùng bộ lọc thì chờ chung 1 lần đọc
async function loadShared(key, load) {
  const saved = reportResultCache.get(key);
  if (saved) return saved;
  if (!dangDoc.has(key)) {
    dangDoc.set(key, load().then((value) => { reportResultCache.set(key, value, NHOM_CACHE_MS); return value; }).finally(() => dangDoc.delete(key)));
  }
  return dangDoc.get(key);
}

async function runDoanhThuMtdSieuThiReport(definition, filterValues = {}, pagination = {}) {
  const sheet = SHEETS.find(s => s.value === filterValues.sheet) || SHEETS[0];
  const cache = filterValues.__heavyDataCache;
  const base = await withRequestCache(cache, 'mtdSieuThi:base', () => loadReportData(filterValues));
  const { pool, range, ranges, revenueStores, stores, b2bSkuMap, b2bError } = base;
  const stkIdLookup = buildStkIdLookup(revenueStores.mapping);
  const stkToStore = new Map([...stkIdLookup].filter(([, info]) => stores.has(info.maDiem)).map(([stk, info]) => [stk, info.maDiem]));

  // Đang xem đủ mọi siêu thị thì đọc cả mã kho chưa khai, để nhắc người dùng khai thêm.
  const stkOnly = [...revenueStores.mapping.keys()].some(key => !stores.has(key) && !isKhoMaDiem(revenueStores.mapping, key)) || !!filterValues.__storeScope;

  // Xuất gộp: đọc 1 lần ở mức chi tiết nhất rồi cộng lên cho cả 8 sheet. Xem trên web: 6 sheet theo ngành, MCH3, MCH5 dùng chung 1 lần đọc theo
  // nhóm hàng (ít dòng) và nhớ 5 phút, đổi sheet không phải đọc lại. Sheet mã hàng nhiều dòng nên không nhớ lại.
  const theoMaHang = !!cache || sheet.cap === 'sku';
  const theoSieuThi = !!cache || !theoMaHang || sheet.theoSieuThi;
  // Số được nhớ 5 phút nên giờ cập nhật phải nhớ cùng số, đọc trước số.
  const load = async () => [await describeUpdatedTo(pool, dataSourcesOf({ sourceType: 'doanhThuMtdSieuThi' })), ...await Promise.all([
    loadSales(pool, { ranges, stkToStore, stkOnly, theoMaHang, theoSieuThi }),
    Promise.all(ranges.map(r => fetchB2BTrongLeByMaDiem(pool, r, stkIdLookup, b2bSkuMap, revenueStores, keyOfB2B)))
  ])];
  const nhomKey = `mtdSieuThi:${JSON.stringify([ranges, stkOnly, [...stkToStore].sort(), [...b2bSkuMap].map(([ma, x]) => [ma, x.nguongGiaTri, x.maDiemApDung === 'ALL' ? 'ALL' : [...x.maDiemApDung], [...x.maDiemLoaiTru]])])}`;
  const [updated, data, b2b] = await (theoMaHang ? withRequestCache(cache, 'mtdSieuThi:data', load) : loadShared(nhomKey, load));
  const catalog = await withRequestCache(cache, 'mtdSieuThi:catalog', async () => buildCatalog(data.hang));
  const chuaTach = KY.map((_, i) => data.theoKho.some(r => r.Ky === i && r.ChuaTach > 0 && stkToStore.has(r.StkId)));

  const { list, so } = rollUp({ soLieu: data.soLieu, b2b, catalog, stores, sheet, theoMaHang });
  const tongCong = new Float64Array(12);
  for (const g of list) for (let j = 0; j < 12; j += 1) tongCong[j] += so[g.at + j];
  const coSo = (at) => { for (let j = 0; j < 12; j += 1) if (Math.round(so[at + j]) !== 0) return true; return false; };

  const { ma, cols } = CAP_LIST[sheet.cap];
  const shown = list
    .filter(g => coSo(g.at))
    .sort((a, b) => (sheet.theoSieuThi ? compareStores(a.store, b.store) : 0)
      || byText(a.item.maNganh, b.item.maNganh) || byText(a.item.maNhom.slice(0, 6), b.item.maNhom.slice(0, 6))
      || byText(a.item[ma], b.item[ma]));
  const rowLimit = shown.length > ROW_CAP ? ROW_CAP : null;
  if (rowLimit) shown.length = ROW_CAP;
  const { rows: hien, warnings: capWarnings } = applyDisplayCap(shown, pagination, { entityLabel: 'dòng' });
  const rows = hien.map((g) => {
    const row = sheet.theoSieuThi ? { maDiem: g.store.maDiem, tenSieuThi: g.store.ten } : {};
    for (const [key] of cols) row[key] = g.item[key];
    if (sheet.cap !== 'nganh' && !g.item.maNhom) row[sheet.cap === 'mch3' ? 'tenMch3' : 'tenNhom'] = CHUA_CO_NHOM;
    return Object.assign(row, moneyCells(so, g.at, chuaTach));
  });

  const { columns, groups: columnGroups } = describeColumns(sheet, ranges);
  const totalRow = { ...moneyCells(tongCong, 0, chuaTach), [columns[1].key]: 'Tổng cộng', __isSubtotal: true, __isGrandTotal: true };

  const tongLech = KY.map((_, i) => (chuaTach[i] ? 0 : Math.round(tongCong[i * 4] - tongCong[i * 4 + 1] - tongCong[i * 4 + 2])));
  const revenueByStk = new Map(data.theoKho.filter(r => r.Ky === 0).map(r => [r.StkId, r.T || 0]));
  const warnings = [
    ...updated.warnings, ...capWarnings,
    !revenueStores.mapping.size && !filterValues.__storeScope && 'Không đọc được danh sách siêu thị ở trang "Ánh xạ Điểm - STK_ID" nên báo cáo không có số. Báo IT kiểm tra kết nối.',
    !stores.size && (revenueStores.mapping.size > 0 || !!filterValues.__storeScope) && 'Không có siêu thị nào khớp bộ lọc đang chọn và quyền xem của bạn.',
    undeclaredStoresWarning(revenueStores, revenueByStk, range),
    b2bError && `Không đọc được danh sách mã hàng B2B trong lẻ (${b2bError.message}) nên cột "B2B trong lẻ" đang bằng 0 và "Bán lẻ" chưa được trừ.`,
    ...dataWarnings({ data, stkToStore, stores, chuaTach, tongLech, catalog })
  ].filter(Boolean);

  const nhom = NHOM_SIEU_THI.find(n => n.value === filterValues.nhomSieuThi && n.value !== 'tatCa');
  const span = (r) => `${formatDateVN(r.from)} – ${formatDateVN(r.to)}`;
  const daChon = Array.isArray(filterValues.maDiem) && filterValues.maDiem.filter(Boolean).length;
  const tenDaChon = [...stores.values()].sort(compareStores).map(s => s.ten);
  const periodLabel = [
    `MTD: ${span(ranges[0])}`, `So tháng trước: ${span(ranges[1])}`, `So cùng kỳ năm trước: ${span(ranges[2])}`,
    nhom && `Nhóm siêu thị: ${nhom.value === 'lfl' ? 'LFL' : 'NSO'}`,
    daChon && (tenDaChon.length > 3 ? `${tenDaChon.length} siêu thị đang chọn` : `Siêu thị: ${tenDaChon.join(', ') || 'không có'}`)
  ].filter(Boolean).join(' · ');

  return addClosedStoresNote(
    { columns, rows: rows.length ? [...rows, totalRow] : [], warnings, columnGroups, displayTitle: `${TITLE} — ${sheet.label}`, periodLabel, dataRange: range, rowLimit, updatedLabel: updatedText(updated.label) },
    revenueStores, ranges.map(r => isoDate(r.from)).sort()[0], { shown: [...stores.values()].filter(s => s.dongCua).length }
  );
}

module.exports = {
  MTD_POOL, needsDedupe, readSql, latestOnly, streamQuery, loadShared, STK_OF_ENTITY, // dùng chung với lib/nganhHangSkuData.js
  runDoanhThuMtdSieuThiReport, TITLE, NHOM_SIEU_THI, DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS, DOANHTHU_MTD_SIEUTHI_DEFAULT_SHEET
};
