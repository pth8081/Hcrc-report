// lib/nganhHangSkuData.js — Doanh thu, lãi gộp, hàng hỏng huỷ từ nguồn theo mã hàng, cộng theo mã kho x (mã hàng hoặc nhóm hàng), cho sheet MCH3, MCH5,
// "Theo mã hàng" của 4 báo cáo doanh thu theo ngành hàng (bản 18.0). Cách đọc nhanh: xem chú thích ở lib/doanhThuMtdSieuThiRunner.js:readSql().
const { sql, getPool } = require('../db');
const { MTD_POOL, needsDedupe, readSql, latestOnly, streamQuery, STK_OF_ENTITY } = require('./doanhThuMtdSieuThiRunner');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const GROUP_DOMAIN = 'nhomhang_sku';
const MEASURES = {
  T: 'DoanhThu', L: 'DoanhThuBanLe', B: 'DoanhThuBanBuon', GT: 'LaiGop', GL: 'LaiGopBanLe', GB: 'LaiGopBanBuon', H: 'GiaTriHongHuy', Q: 'SoLuongBan'
};
const SO = Object.keys(MEASURES);
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const listXml = (values) => `<r>${[...values].map(v => `<i v="${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"/>`).join('')}</r>`;

const loadPool = () => getPool('DWH', MTD_POOL);

/** Ngành hàng (DEPT_ID) của từng mã, lấy theo chính dòng doanh thu để khớp với nguồn theo ngành hàng. sales: xem lib/b2bTrongLeSales.js:loadB2BSales(). */
async function loadDeptOfSkus(pool, sales) {
  const entities = new Map();
  for (const s of sales) if (!entities.has(s.skuId)) entities.set(s.skuId, s.khoa);
  if (!entities.size) return new Map();
  const result = await pool.request().input('sales', sql.VarChar(50), SALES_DOMAIN).input('list', sql.NVarChar(sql.MAX), listXml([...entities.values()].flat())).query(`
    DECLARE @x XML = CAST(@list AS XML);
    SELECT n.i.value('@v', 'NVARCHAR(100)') COLLATE DATABASE_DEFAULT AS EntityCode INTO #e FROM @x.nodes('/r/i') n(i);
    SELECT e.EntityCode, RTRIM(f.MaNganhHang) AS MaNganh FROM #e e CROSS APPLY (
      SELECT TOP 1 MaNganhHang FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @sales AND EntityCode = e.EntityCode ORDER BY EventDate DESC) f;
    DROP TABLE #e;`);
  return new Map(result.recordset.map(r => [r.EntityCode.slice(r.EntityCode.indexOf('_') + 1).trim(), text(r.MaNganh)]));
}

/**
 * periods: [{ from, to } | null]. Các kỳ chồng ngày nhau (kỳ đang xem và kỳ tính Ước) nên khai chung 1 nhóm trong `reads`: [[0, 1], [2], [3]] để chỉ đọc 1 lần.
 * onlyStk: Set mã kho cần đọc, null = mọi mã kho trừ excludedStk. maNganh, maHang (SKU_ID): lọc thêm, null = tất cả.
 * Trả { items: Map(SKU_ID -> thông tin mã hàng), rows: [{ stk, key, so }] }: key = SKU_ID hoặc "<mã nhóm>|<ngành>", so[kỳ] = { T, L, B, GT, GL, GB, H, Q }.
 */
async function loadSkuSales(pool, { periods, reads, onlyStk = null, excludedStk = new Set(), maNganh = null, maHang = null, theoMaHang = false }) {
  const spans = reads.map((group) => {
    const list = group.map(i => periods[i]).filter(Boolean);
    return list.length ? { from: list.map(p => p.from).sort()[0], to: list.map(p => p.to).sort().at(-1), group: group.filter(i => periods[i]) } : null;
  }).filter(Boolean);
  const request = pool.request().input('sales', sql.VarChar(50), SALES_DOMAIN).input('group', sql.VarChar(50), GROUP_DOMAIN)
    .input('stk', sql.NVarChar(sql.MAX), listXml(onlyStk || excludedStk))
    .input('nganh', sql.NVarChar(sql.MAX), listXml(maNganh || [])).input('hang', sql.NVarChar(sql.MAX), listXml(maHang || []));
  spans.forEach((r, i) => request.input(`from${i}`, sql.Date, r.from).input(`to${i}`, sql.Date, r.to));
  periods.forEach((p, i) => p && request.input(`kyTu${i}`, sql.Date, p.from).input(`kyDen${i}`, sql.Date, p.to));
  const dedupe = await Promise.all(spans.map(r => needsDedupe(pool, SALES_DOMAIN, r)));
  const extra = `${maNganh ? ' AND r.MaNganhHang IN (SELECT V FROM #nganh)' : ''}${maHang ? ' AND r.MaHang IN (SELECT V FROM #hang)' : ''}`;
  const tempList = (name, param) => `SET @x = CAST(@${param} AS XML);
    SELECT DISTINCT n.i.value('@v', 'NVARCHAR(100)') COLLATE DATABASE_DEFAULT AS ${name === 'stk' ? 'StkId' : 'V'} INTO #${name} FROM @x.nodes('/r/i') n(i);`;
  const groupKeys = theoMaHang ? 'e.StkId, e.SkuId' : 'e.StkId, s.MaNhom, s.MaNganh';
  const soCols = periods.flatMap((p, i) => (p ? SO.map(c => `SUM(CASE WHEN k.Ky = ${i} THEN k.${c} ELSE 0 END) AS ${c}${i}`) : []));

  const sqlText = `
    SET NOCOUNT ON;
    DECLARE @x XML;
    ${tempList('stk', 'stk')}
    ${tempList('nganh', 'nganh')}
    ${tempList('hang', 'hang')}
    CREATE TABLE #ky (Ky INT, EntityCode NVARCHAR(100) COLLATE DATABASE_DEFAULT, ${SO.map(c => `${c} DECIMAL(19,4)`).join(', ')});
    ${spans.map((span, i) => `
    ${readSql('@sales', i, `#doc${i}`, MEASURES, !!onlyStk, extra)}
    SELECT EntityCode, EventDate, ${SO.join(', ')} INTO #sach${i} FROM ${latestOnly(`#doc${i}`, dedupe[i])};
    DROP TABLE #doc${i};
    ${span.group.map(ky => `INSERT INTO #ky SELECT ${ky}, EntityCode, ${SO.map(c => `SUM(ISNULL(${c}, 0))`).join(', ')}
      FROM #sach${i} WHERE EventDate BETWEEN @kyTu${ky} AND @kyDen${ky} GROUP BY EntityCode;`).join('\n    ')}
    DROP TABLE #sach${i};`).join('')}

    SELECT x.EntityCode, x.StkId, RTRIM(SUBSTRING(x.EntityCode, CHARINDEX('_', x.EntityCode) + 1, 100)) AS SkuId INTO #e
    FROM (SELECT DISTINCT EntityCode, ${STK_OF_ENTITY} AS StkId FROM #ky WHERE CHARINDEX('_', EntityCode) > 1) x
    ${onlyStk ? '' : 'WHERE NOT EXISTS (SELECT 1 FROM #stk t WHERE t.StkId = x.StkId)'};

    SELECT m.SkuId, RTRIM(h.MaNganhHang) AS MaNganhHang, h.Dimensions AS HangJson, c.Dimensions AS NhomJson INTO #ten
    FROM (SELECT SkuId, MAX(EntityCode) AS MauEntity FROM #e GROUP BY SkuId) m
    OUTER APPLY (SELECT TOP 1 MaNganhHang, Dimensions FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @sales AND EntityCode = m.MauEntity ORDER BY EventDate DESC) h
    LEFT JOIN (SELECT RTRIM(EntityCode) AS SkuId, Dimensions, ROW_NUMBER() OVER (PARTITION BY RTRIM(EntityCode) ORDER BY EventDate DESC, Id DESC) AS rn
               FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @group) c ON c.SkuId = m.SkuId AND c.rn = 1;
    SELECT SkuId, ISNULL(MaNganhHang, '') AS MaNganhHang, JSON_VALUE(HangJson, '$.TenNganhHang') AS TenNganhHang,
      COALESCE(NULLIF(RTRIM(COALESCE(JSON_VALUE(NhomJson, '$.MaHangHienThi'), JSON_VALUE(HangJson, '$.MaHangHienThi'))), ''), SkuId) AS MaHang,
      COALESCE(JSON_VALUE(NhomJson, '$.TenHang'), JSON_VALUE(HangJson, '$.TenHang')) AS TenHang,
      ISNULL(RTRIM(JSON_VALUE(NhomJson, '$.MaNhom')), '') AS MaNhom, JSON_VALUE(NhomJson, '$.TenNhom') AS TenNhom,
      ISNULL(RTRIM(JSON_VALUE(NhomJson, '$.MaMCH3')), '') AS MaMch3, JSON_VALUE(NhomJson, '$.TenMCH3') AS TenMch3,
      ISNULL(COALESCE(RTRIM(JSON_VALUE(NhomJson, '$.MaNganh')), MaNganhHang), '') AS MaNganh,
      COALESCE(JSON_VALUE(NhomJson, '$.TenNganh'), JSON_VALUE(HangJson, '$.TenNganhHang')) AS TenNganh
    INTO #sku FROM #ten;
    SELECT * FROM #sku;

    SELECT ${groupKeys}, ${soCols.join(', ')}
    FROM #ky k JOIN #e e ON e.EntityCode = k.EntityCode JOIN #sku s ON s.SkuId = e.SkuId GROUP BY ${groupKeys};
    DROP TABLE #stk, #nganh, #hang, #ky, #e, #ten, #sku;`;

  const items = new Map();
  const rows = [];
  if (!spans.length) return { items, rows };
  await streamQuery(request, sqlText, [
    r => items.set(r.SkuId, {
      skuId: r.SkuId, maHang: r.MaHang, tenHang: text(r.TenHang), maNganhHang: r.MaNganhHang, tenNganhHang: text(r.TenNganhHang),
      maNhom: r.MaNhom, tenNhom: text(r.TenNhom), maMch3: r.MaMch3, tenMch3: text(r.TenMch3), maNganh: r.MaNganh, tenNganh: text(r.TenNganh)
    }),
    r => rows.push({
      stk: r.StkId, key: theoMaHang ? r.SkuId : `${r.MaNhom}|${r.MaNganh}`,
      so: periods.map((p, i) => (p ? Object.fromEntries(SO.map(c => [c, r[c + i] || 0])) : null))
    })
  ]);
  return { items, rows };
}

const CHUA_CO_NHOM = '(chưa có nhóm)';
const MCH_LEVELS = { mch3: { ma: 'maMch3', ten: 'tenMch3' }, mch5: { ma: 'maNhom', ten: 'tenNhom' } };
/** Khoá, thứ tự và các ô tên của 1 mã hàng (hoặc nhóm hàng) ở cấp MCH3, MCH5. Mã chưa có nhóm gom theo ngành. */
function mchOf(item, level) {
  const { ma, ten } = MCH_LEVELS[level];
  const cells = { maNganhHang: item.maNganh, tenNganhHang: item.tenNganh, maMch3: item.maMch3, tenMch3: item.tenMch3 };
  if (level === 'mch5') Object.assign(cells, { maNhom: item.maNhom, tenNhom: item.tenNhom });
  if (!item.maNhom) cells[ten] = CHUA_CO_NHOM;
  return { key: item[ma] || `|${item.maNganh}`, cells, order: `${item.maNganh || '~'}|${item[ma] || '~'}` };
}
const MCH_COLUMNS = {
  mch3: [{ key: 'maMch3', label: 'MCH3' }, { key: 'tenMch3', label: 'Tên MCH3', width: 2 }],
  mch5: [{ key: 'maMch3', label: 'MCH3' }, { key: 'tenMch3', label: 'Tên MCH3', width: 2 }, { key: 'maNhom', label: 'Mã nhóm (MCH5)', width: 1.2 }, { key: 'tenNhom', label: 'Tên nhóm hàng (MCH5)', width: 2 }]
};
function missingGroupWarning(items) {
  const list = [...items.values()].filter(i => !i.maNhom);
  if (!list.length) return null;
  const job = 'Job "Nhóm hàng theo SKU" chưa chạy, báo IT.';
  return `${list.length.toLocaleString('vi-VN')} mã hàng chưa có nhóm hàng, hiện ở dòng "${CHUA_CO_NHOM}". ${list.length === items.size ? job : `Ví dụ: ${list.slice(0, 5).map(i => i.maHang).join(', ')}.`}`;
}

module.exports = { loadPool, loadSkuSales, loadDeptOfSkus, mchOf, MCH_COLUMNS, missingGroupWarning, listXml, SO };
