// Đối soát giá bán (domain `giaban_zone_sku`) giữa DSMART và DWH, chạy sau mỗi lượt đồng bộ thường.
//
// Đồng bộ thường chỉ lấy dòng có ngày sửa mới. Số liệu thật 22/12/2026 cho thấy 2 loại giá bị sót mãi mãi:
//   - 2.437 dòng: DSMART bật khuyến mại nhưng KHÔNG đổi ngày sửa (RTPRICE.MODI_DATE).
//   - 297.581 dòng: giá không có cả ngày tạo lẫn ngày sửa (VIEW gán 1900-01-01, job đọc từ 1970).
// Vì vậy so thẳng giá thường + giá khuyến mại, chỉ ghi dòng khác nhau:
//   - Mỗi lượt: các dòng đang khuyến mại ở DSMART hoặc ở DWH (bắt cả lúc bắt đầu, đổi giá và kết thúc).
//   - Mỗi giờ: toàn bộ dòng giá, đọc lần lượt từng vùng giá để không tốn bộ nhớ.
//   - Cũng mỗi giờ: tên hàng, mã vạch, mã hàng (bản 14.75), đơn vị tính (bản 14.78), vì sửa các cột này ở DSMART không làm đổi ngày sửa của giá.
//     Chỉ thay phần mô tả, giữ nguyên SyncedAt: API trả SyncedAt với nghĩa "lần gần nhất giá thay đổi".
// Giá có ở DWH mà DSMART không còn thì giữ nguyên, không xoá.
const { sql } = require('../db');
const { parseColumnList, assertSafeIdentifier, transformRow } = require('./tableSyncEngine');
const { upsertReportFacts, updateDimensionsOnly } = require('./upsert');

const PRICE_DOMAIN = 'giaban_zone_sku';
const FULL_INTERVAL_MS = 55 * 60 * 1000; // job chạy 15 phút/lần, để đúng 60 phút thì lệch vài giây là trễ thêm 1 lượt
const UNDATED_BEFORE = new Date('1970-01-01T00:00:00.000Z');
const UNDATED_EVENT_DATE = new Date('1900-01-01T00:00:00.000Z');
const lastFullAt = new Map(); // job.Id -> thời điểm đối soát toàn bộ xong gần nhất; khởi động lại ETL thì chạy lại

// Tên hàng, mã vạch, mã hàng, đơn vị tính nằm trong Dimensions, không có trong index nên đọc lại cả triệu dòng mỗi giờ là quá nặng. DWH
// chỉ được đọc 1 lần sau khi khởi động và 1 lần mỗi ngày (lượt đầu tiên sau 5 giờ sáng, đã xong bảo trì index ban đêm);
// các lượt còn lại so DSMART với thông tin đã nhớ ở lượt trước.
const PRODUCT_INFO_COLUMNS = ['MaHangHienThi', 'TenHang', 'MaVach', 'DonViTinh'];
const INFO_PAGE_SIZE = 20000;
const infoMemory = new Map(); // job.Id -> { day, bySku: Map(SKU -> chữ ký), zones: Set(vùng đã khớp DSMART) }
// Ngày bắt đầu lúc 5 giờ sáng giờ Việt Nam (UTC+7), không phụ thuộc múi giờ của máy chủ.
const infoDay = (time) => new Date(time + (7 - 5) * 60 * 60 * 1000).toISOString().slice(0, 10);
const infoOf = (dimensions) => JSON.stringify(PRODUCT_INFO_COLUMNS.map(c => String(dimensions[c] ?? '').trim()));
const skuOf = (entityCode) => String(entityCode).slice(String(entityCode).lastIndexOf('_') + 1);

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
  const zoneLike = (zone) => `${zone.replace(/[[%_]/g, '[$&]')}[_]%`;
  const readDwh = async (extraWhere, zone = '') => {
    const result = await dwhPool.request()
      .input('domain', sql.VarChar(50), job.TargetDomain)
      .input('zoneLike', sql.NVarChar(100), zoneLike(zone))
      .query(`
        SELECT f.EntityCode, f.Measures FROM dwh.ReportFacts f WITH (FORCESEEK)
        WHERE f.Domain = @domain AND ${extraWhere}
          AND NOT EXISTS (SELECT 1 FROM dwh.ReportFacts n
                          WHERE n.Domain = @domain AND n.EntityCode = f.EntityCode AND n.EventDate > f.EventDate)
        ORDER BY f.Id
      `);
    return new Map(result.recordset.map(r => [keyOf(r.EntityCode), r]));
  };

  // Đọc từng trang theo thứ tự mã giá để mỗi câu đọc ngắn, không chạm giới hạn thời gian dù cả vùng có hàng trăm nghìn mã.
  const readDwhInfo = async (zone) => {
    const info = new Map();
    for (let after = '', count = INFO_PAGE_SIZE; count === INFO_PAGE_SIZE;) {
      const { recordset } = await dwhPool.request()
        .input('domain', sql.VarChar(50), job.TargetDomain)
        .input('source', sql.VarChar(50), `ds${job.DataSourceId}`)
        .input('zoneLike', sql.NVarChar(100), zoneLike(zone))
        .input('after', sql.NVarChar(100), after)
        .query(`
          SELECT TOP (${INFO_PAGE_SIZE}) f.EntityCode, f.Dimensions FROM dwh.ReportFacts f WITH (FORCESEEK)
          WHERE f.Domain = @domain AND f.SourceSystem = @source AND f.EntityCode LIKE @zoneLike AND f.EntityCode > @after
            AND NOT EXISTS (SELECT 1 FROM dwh.ReportFacts n
                            WHERE n.Domain = @domain AND n.SourceSystem = @source AND n.EntityCode = f.EntityCode
                              AND n.EventDate > f.EventDate)
          ORDER BY f.EntityCode
        `);
      for (const r of recordset) info.set(keyOf(r.EntityCode), infoOf(JSON.parse(r.Dimensions)));
      count = recordset.length;
      if (count) after = recordset[count - 1].EntityCode;
    }
    return info;
  };

  let written = 0;
  let renamed = 0;
  const priceChanged = (r, stored) => {
    const old = stored.get(keyOf(r.entityCode));
    return !old || !samePrices(old.Measures, r.measures);
  };
  const writeDiffs = async (rows, stored) => {
    const changed = rows.filter(r => priceChanged(r, stored));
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
    const infoErrors = [];
    const day = infoDay(startedAt);
    const remembered = infoMemory.get(job.Id);
    const known = remembered?.day === day ? remembered : { bySku: new Map(), zones: new Set() };
    const current = { day, bySku: new Map(), zones: new Set() };
    for (const { zone } of zones) {
      await attempt(`vùng giá ${zone}`, async () => {
        const stored = await readDwh('f.EntityCode LIKE @zoneLike', zone);
        const rows = await readSource(`WHERE ${col('MaVungGia')} = ${adapter.param('zone')}`, { zone });
        await writeDiffs(rows, stored);

        // Lỗi ở phần tên hàng không được làm hỏng phần giá: ghi nhận riêng, 1 giờ sau làm lại.
        try {
          const inDwh = known.zones.has(zone) ? null : await readDwhInfo(zone);
          const stale = [];
          for (const r of rows) {
            const sku = skuOf(r.entityCode);
            const info = infoOf(r.dimensions);
            // Nhớ giá trị gặp ĐẦU TIÊN: hàng đổi tên giữa lượt thì các vùng đọc trước còn tên cũ, lượt sau phải sửa tiếp.
            if (!current.bySku.has(sku)) current.bySku.set(sku, info);
            const old = inDwh ? inDwh.get(keyOf(r.entityCode)) : known.bySku.get(sku);
            if (old !== info && !priceChanged(r, stored)) stale.push(r);
          }
          renamed += await updateDimensionsOnly(dwhPool, stale);
          current.zones.add(zone);
        } catch (err) { infoErrors.push(`${zone}: ${err.message}`); }
      });
    }
    infoMemory.set(job.Id, current);
    if (errors.length === errorsBefore) lastFullAt.set(job.Id, startedAt);
    if (infoErrors.length) errors.push(`tên hàng/mã vạch (giá không bị ảnh hưởng), vùng giá ${infoErrors.join('; ')}`);
  }

  // 1 bước lỗi không chặn các bước khác, nhưng job phải báo lỗi để có người xem và lượt sau làm lại.
  if (errors.length) throw new Error(`Đối soát giá lỗi (đã sửa được ${written} dòng giá, ${renamed} dòng tên hàng/mã vạch) — ${errors.join('; ')}`);
  return { written, renamed, full };
}

module.exports = { PRICE_DOMAIN, reconcilePrices };
