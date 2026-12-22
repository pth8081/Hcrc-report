// Đối soát giá bán (domain `giaban_zone_sku`) giữa DSMART và DWH, chạy sau mỗi lượt đồng bộ thường.
//
// Đồng bộ thường chỉ lấy dòng có ngày sửa mới. Số liệu thật 22/12/2026 cho thấy 2 loại giá bị sót mãi mãi:
//   - 2.437 dòng: DSMART bật khuyến mại nhưng KHÔNG đổi ngày sửa (RTPRICE.MODI_DATE).
//   - 297.581 dòng: giá không có cả ngày tạo lẫn ngày sửa (VIEW gán 1900-01-01, job đọc từ 1970).
// Vì vậy so thẳng giá thường + giá khuyến mại, chỉ ghi dòng khác nhau:
//   - Mỗi lượt: các dòng đang khuyến mại ở DSMART hoặc ở DWH (bắt cả lúc bắt đầu, đổi giá và kết thúc).
//   - Mỗi giờ: toàn bộ dòng giá, đọc lần lượt từng vùng giá để không tốn bộ nhớ.
// Giá có ở DWH mà DSMART không còn thì giữ nguyên, không xoá.
const { sql } = require('../db');
const { parseColumnList, assertSafeIdentifier, transformRow } = require('./tableSyncEngine');
const { upsertReportFacts } = require('./upsert');

const PRICE_DOMAIN = 'giaban_zone_sku';
const FULL_INTERVAL_MS = 60 * 60 * 1000;
const KEY_CHUNK = 1000;
const lastFullAt = new Map(); // job.Id -> thời điểm đối soát toàn bộ xong gần nhất; khởi động lại ETL thì chạy lại

// Job giá đọc 1 VIEW, không có bảng liên kết nên không cần phần JOIN như extractTable().
function buildSelect(adapter, job) {
  const q = adapter.quoteIdent;
  const meta = {
    joinCols: [],
    keyCol: assertSafeIdentifier(job.KeyColumn), dateCol: assertSafeIdentifier(job.DateColumn),
    dimCols: parseColumnList(job.DimensionColumnsJson)
  };
  const cols = [...new Set([meta.keyCol, meta.dateCol, ...meta.dimCols, ...parseColumnList(job.MeasureColumnsJson)])];
  const fromSql = `${q(assertSafeIdentifier(job.SourceSchema))}.${q(assertSafeIdentifier(job.SourceTable))} m`;
  return { meta, fromSql, sqlText: `SELECT ${cols.map(c => `m.${q(c)} AS m_${c}`).join(', ')} FROM ${fromSql}` };
}

const keyOf = (code) => String(code).trim().toUpperCase();

function samePrices(stored, current) {
  if (stored === JSON.stringify(current)) return true;
  const old = JSON.parse(stored || '{}');
  return Object.keys({ ...old, ...current }).every(k => (old[k] ?? null) === (current[k] ?? null));
}

async function reconcilePrices(connection, job, dwhPool) {
  const { pool, adapter, engine } = connection;
  const select = buildSelect(adapter, job);
  const col = (name) => `m.${adapter.quoteIdent(name)}`;

  const readSource = async (where, params) => {
    const rows = await adapter.query(pool, `${select.sqlText} WHERE ${where}`, params);
    return rows.map(r => transformRow(job, { ...select.meta, engine }, r));
  };

  const readDwh = async (extraWhere, zone = '') => {
    const request = dwhPool.request()
      .input('domain', sql.VarChar(50), job.TargetDomain)
      .input('zoneLike', sql.NVarChar(100), `${zone.replace(/[[%_]/g, '[$&]')}[_]%`);
    const result = await request.query(`
      SELECT EntityCode, Measures FROM dwh.ReportFacts -- đủ trong IX_ReportFacts_Domain_Entity_Date, đừng thêm cột khác
      WHERE Domain = @domain AND ${extraWhere}
      ORDER BY EventDate, Id -- có nhiều ngày thì dòng mới nhất đè dòng cũ
    `);
    return new Map(result.recordset.map(r => [keyOf(r.EntityCode), r]));
  };

  let written = 0;
  const writeDiffs = async (rows, stored) => {
    const changed = rows.filter(r => {
      const old = stored.get(keyOf(r.entityCode));
      return !old || !samePrices(old.Measures, r.measures);
    });
    if (changed.length) await upsertReportFacts(dwhPool, changed, { keepHistory: !!job.KeepHistory });
    written += changed.length;
  };

  const full = Date.now() - (lastFullAt.get(job.Id) || 0) >= FULL_INTERVAL_MS;
  if (full) {
    const startedAt = Date.now();
    const zones = await adapter.query(pool,
      `SELECT DISTINCT ${col('MaVungGia')} AS zone FROM ${select.fromSql}`, {});
    for (const { zone } of zones) {
      const stored = await readDwh('EntityCode LIKE @zoneLike', zone);
      await writeDiffs(await readSource(`${col('MaVungGia')} = ${adapter.param('zone')}`, { zone }), stored);
    }
    lastFullAt.set(job.Id, startedAt);
    return { written, full };
  }

  const promoRows = await readSource(`${col('GiaKhuyenMai')} IS NOT NULL`, {});
  const storedPromo = await readDwh("JSON_VALUE(Measures, '$.GiaKhuyenMai') IS NOT NULL");
  await writeDiffs(promoRows, storedPromo);

  // Khuyến mại đã kết thúc ở DSMART nhưng DWH vẫn còn: đọc lại đúng các dòng đó.
  const active = new Set(promoRows.map(r => keyOf(r.entityCode)));
  const ended = [...storedPromo].filter(([key]) => !active.has(key)).map(([, r]) => r.EntityCode);
  for (let i = 0; i < ended.length; i += KEY_CHUNK) {
    const params = Object.fromEntries(ended.slice(i, i + KEY_CHUNK).map((code, j) => [`k${j}`, code]));
    const list = Object.keys(params).map(name => adapter.param(name)).join(', ');
    await writeDiffs(await readSource(`${col(job.KeyColumn)} IN (${list})`, params), storedPromo);
  }
  return { written, full };
}

module.exports = { PRICE_DOMAIN, reconcilePrices };
