// Đối soát giá bán (domain `giaban_zone_sku`) giữa DSMART và DWH, chạy sau mỗi lượt đồng bộ thường.
//
// Đồng bộ thường chỉ lấy dòng có ngày sửa mới. Số liệu thật 22/12/2026 cho thấy 2 loại giá bị sót mãi mãi:
//   - 2.437 dòng: DSMART bật khuyến mại nhưng KHÔNG đổi ngày sửa (RTPRICE.MODI_DATE).
//   - 297.581 dòng: giá không có cả ngày tạo lẫn ngày sửa (VIEW gán 1900-01-01, job đọc từ 1970).
// Vì vậy so thẳng giá thường + giá khuyến mại, chỉ ghi dòng khác nhau:
//   - Mỗi lượt: các dòng đang khuyến mại ở DSMART hoặc ở DWH (bắt cả lúc bắt đầu, đổi giá và kết thúc).
//   - Mỗi giờ: toàn bộ dòng giá, đọc lần lượt từng vùng giá để không tốn bộ nhớ.
// Không so tên hàng, mã vạch, mã hàng: các cột đó chỉ mới lại khi giá của dòng thay đổi.
// Giá có ở DWH mà DSMART không còn thì giữ nguyên, không xoá.
const { sql } = require('../db');
const { parseColumnList, assertSafeIdentifier, transformRow } = require('./tableSyncEngine');
const { upsertReportFacts } = require('./upsert');

const PRICE_DOMAIN = 'giaban_zone_sku';
const FULL_INTERVAL_MS = 55 * 60 * 1000; // job chạy 15 phút/lần, để đúng 60 phút thì lệch vài giây là trễ thêm 1 lượt
const UNDATED_BEFORE = new Date('1970-01-01T00:00:00.000Z');
const UNDATED_EVENT_DATE = new Date('1900-01-01T00:00:00.000Z');
const lastFullAt = new Map(); // job.Id -> thời điểm đối soát toàn bộ xong gần nhất; khởi động lại ETL thì chạy lại

// Job giá đọc 1 VIEW, không có bảng liên kết nên không cần phần JOIN như extractTable().
function buildSelect(adapter, job) {
  const q = adapter.quoteIdent;
  const meta = {
    joinCols: [],
    keyCol: assertSafeIdentifier(job.KeyColumn), dateCol: assertSafeIdentifier(job.DateColumn),
    updatedCol: assertSafeIdentifier(job.UpdatedAtColumn),
    dimCols: parseColumnList(job.DimensionColumnsJson)
  };
  const cols = [...new Set([meta.keyCol, meta.dateCol, meta.updatedCol, ...meta.dimCols, ...parseColumnList(job.MeasureColumnsJson)])];
  const fromSql = `${q(assertSafeIdentifier(job.SourceSchema))}.${q(assertSafeIdentifier(job.SourceTable))} m`;
  return { meta, fromSql, sqlText: `SELECT ${cols.map(c => `m.${q(c)} AS m_${c}`).join(', ')} FROM ${fromSql}` };
}

// Bảng tạm chứa mã giá cần đọc lại (tối đa 1.000 dòng mỗi câu INSERT ... VALUES).
function buildEndedPromoTable(codes) {
  const inserts = [];
  for (let i = 0; i < codes.length; i += 1000) {
    const values = codes.slice(i, i + 1000).map(c => `(N'${String(c).replace(/'/g, "''")}')`);
    inserts.push(`INSERT INTO #EndedPromo (Code) VALUES ${values.join(',')};`);
  }
  return `SET NOCOUNT ON;
    IF OBJECT_ID('tempdb..#EndedPromo') IS NOT NULL DROP TABLE #EndedPromo;
    CREATE TABLE #EndedPromo (Code NVARCHAR(100) COLLATE DATABASE_DEFAULT NOT NULL);
    ${inserts.join('\n')}`;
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

  // Giá không ngày ghi EventDate = 1900-01-01: nếu 2 mã giá trùng mã hàng trong 1 vùng thì API vẫn chọn dòng có ngày như
  // trước nay (API lấy EventDate mới nhất), không để dòng vừa bổ sung đè lên.
  const toFact = (r) => {
    const fact = transformRow(job, { ...select.meta, engine }, r);
    return r[`m_${select.meta.updatedCol}`] < UNDATED_BEFORE ? { ...fact, eventDate: UNDATED_EVENT_DATE } : fact;
  };
  const readSource = async (tail, params = {}, prefix = '') =>
    (await adapter.query(pool, `${prefix} ${select.sqlText} ${tail}`, params)).map(toFact);

  // Chỉ lấy dòng mới nhất của mỗi mã (có thể còn dòng ngày cũ từ lúc job bật "Giữ lịch sử"). Các cột ở đây đủ trong
  // IX_ReportFacts_Domain_Entity_Date, đừng thêm cột khác: sẽ phải đọc bảng chính hàng chục triệu dòng. FORCESEEK vì
  // không có nó SQL Server từng chọn quét cả bảng chính cho câu đọc khuyến mại.
  const readDwh = async (extraWhere, zone = '') => {
    const result = await dwhPool.request()
      .input('domain', sql.VarChar(50), job.TargetDomain)
      .input('zoneLike', sql.NVarChar(100), `${zone.replace(/[[%_]/g, '[$&]')}[_]%`)
      .query(`
        SELECT f.EntityCode, f.Measures FROM dwh.ReportFacts f WITH (FORCESEEK)
        WHERE f.Domain = @domain AND ${extraWhere}
          AND NOT EXISTS (SELECT 1 FROM dwh.ReportFacts n
                          WHERE n.Domain = @domain AND n.EntityCode = f.EntityCode AND n.EventDate > f.EventDate)
        ORDER BY f.Id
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

  const errors = [];
  const attempt = async (label, step) => {
    try { await step(); } catch (err) { errors.push(`${label}: ${err.message}`); }
  };

  await attempt('giá khuyến mại', async () => {
    const promoRows = await readSource(`WHERE ${col('GiaKhuyenMai')} IS NOT NULL`);
    const storedPromo = await readDwh("JSON_VALUE(f.Measures, '$.GiaKhuyenMai') IS NOT NULL");
    await writeDiffs(promoRows, storedPromo);

    // Đã kết thúc ở DSMART nhưng DWH vẫn còn: đọc lại các dòng đó trong ĐÚNG 1 lượt quét. Không dùng IN (...): mã giá là
    // cột tính toán, mỗi lô 1.000 mã là 1 lượt quét cả bảng giá trên máy chủ bán hàng (đo được 7 giây/lô).
    const active = new Set(promoRows.map(r => keyOf(r.entityCode)));
    const ended = [...storedPromo].filter(([key]) => !active.has(key)).map(([, r]) => r.EntityCode);
    if (ended.length) {
      await writeDiffs(await readSource(
        `JOIN #EndedPromo e ON e.Code = ${col(job.KeyColumn)} COLLATE DATABASE_DEFAULT OPTION (HASH JOIN)`,
        {}, buildEndedPromoTable(ended)), storedPromo);
    }
  });

  const full = Date.now() - (lastFullAt.get(job.Id) || 0) >= FULL_INTERVAL_MS;
  if (full) {
    const startedAt = Date.now();
    const errorsBefore = errors.length;
    let zones = [];
    await attempt('danh sách vùng giá', async () => {
      zones = await adapter.query(pool, `SELECT DISTINCT ${col('MaVungGia')} AS zone FROM ${select.fromSql}`);
    });
    for (const { zone } of zones) {
      await attempt(`vùng giá ${zone}`, async () => {
        const stored = await readDwh('f.EntityCode LIKE @zoneLike', zone);
        await writeDiffs(await readSource(`WHERE ${col('MaVungGia')} = ${adapter.param('zone')}`, { zone }), stored);
      });
    }
    if (errors.length === errorsBefore) lastFullAt.set(job.Id, startedAt);
  }

  // 1 bước lỗi không chặn các bước khác, nhưng job phải báo lỗi để có người xem và lượt sau làm lại.
  if (errors.length) throw new Error(`Đối soát giá lỗi (đã sửa được ${written} dòng) — ${errors.join('; ')}`);
  return { written, full };
}

module.exports = { PRICE_DOMAIN, reconcilePrices };
