// Đồng bộ chương trình khuyến mại theo giá (domain `khuyenmai_gia`, bản 14.77), chạy cùng job giá bán 15 phút/lần. API giá bán
// dùng để tra khuyến mại của đúng siêu thị, vì bảng giá trung tâm RTPRICE chỉ có khuyến mại của vùng 000 và 002. Nguồn và ý
// nghĩa các cột: "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại theo giá (DSMART16).sql".
//
// RDISCINF không có ngày sửa nên mỗi lượt đọc trọn VIEW (khoảng 20.000 dòng) rồi so với DWH: ghi dòng khác, XOÁ dòng không còn
// trong VIEW. Phải xoá, vì chương trình bị tắt, xoá hoặc rút ngắn ngày ở DSMART mà còn nằm ở DWH thì API vẫn trả giá khuyến mại.
const { sql } = require('../db');
const { upsertReportFacts } = require('./upsert');

const PROMO_DOMAIN = 'khuyenmai_gia';
const VIEW_NAME = 'dbo.vw_KhuyenMaiTheoGia';
const DIMENSIONS = ['MaHangHienThi', 'MaGia', 'MaVungGia', 'MaDiem', 'MaChuongTrinh', 'TuNgay', 'DenNgay'];
const PRICE_DOMAIN = 'giaban_zone_sku';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DELETE_BATCH = 1000;

// Chương trình biến mất khỏi VIEW thì giá đã đổi, nhưng dòng của nó sắp bị xoá nên API không còn biết giá đổi lúc nào. Ghi thời
// điểm đó vào SyncedAt của dòng giá (API trả là `capNhatLuc`): bây giờ nếu bị tắt hoặc xoá sớm, hoặc lúc hết hạn. Đối tác chỉ tải
// lại khi capNhatLuc mới hơn, mốc này không đổi thì họ giữ mãi giá khuyến mại cũ.
async function markPriceChanged(dwhPool, sourceSystem, removedRows) {
  const now = Date.now();
  const changedAt = new Map();
  for (const r of removedRows) {
    const d = JSON.parse(r.Dimensions);
    const start = Date.parse(`${d.TuNgay}T00:00:00.000Z`) - VN_OFFSET_MS;
    if (start > now) continue; // chưa từng áp dụng
    const end = Date.parse(`${d.DenNgay}T00:00:00.000Z`) - VN_OFFSET_MS + DAY_MS;
    changedAt.set(d.MaGia, Math.max(changedAt.get(d.MaGia) || 0, Math.min(now, end)));
  }
  const rows = [...changedAt];
  for (let i = 0; i < rows.length; i += DELETE_BATCH) {
    const values = rows.slice(i, i + DELETE_BATCH)
      .map(([code, time]) => `(N'${code.replace(/'/g, "''")}', CAST('${new Date(time).toISOString().slice(0, 23)}' AS DATETIME2(3)))`);
    await dwhPool.request().input('domain', sql.VarChar(50), PRICE_DOMAIN).input('source', sql.VarChar(50), sourceSystem).query(`
      UPDATE f SET SyncedAt = v.ChangedAt
      FROM dwh.ReportFacts f JOIN (VALUES ${values.join(',')}) v (Code, ChangedAt) ON f.EntityCode = v.Code COLLATE DATABASE_DEFAULT
      WHERE f.Domain = @domain AND f.SourceSystem = @source AND f.SyncedAt < v.ChangedAt
    `);
  }
}

const keyOf = (code) => String(code).trim().toUpperCase();

async function syncPromotions(connection, job, dwhPool) {
  const sourceSystem = `ds${job.DataSourceId}`;
  const source = await connection.adapter.query(connection.pool,
    `SELECT MaThucThe, ${DIMENSIONS.join(', ')}, GiaKhuyenMai FROM ${VIEW_NAME}`);
  const { recordset: stored } = await dwhPool.request()
    .input('domain', sql.VarChar(50), PROMO_DOMAIN).input('source', sql.VarChar(50), sourceSystem)
    .query('SELECT Id, EntityCode, EventDate, Dimensions, Measures FROM dwh.ReportFacts WHERE Domain = @domain AND SourceSystem = @source');

  // Nguồn trả rỗng trong khi DWH đang có: nghi lỗi ở nguồn (VIEW hỏng, bảng đang nạp lại), không xoá sạch khuyến mại.
  if (!source.length && stored.length) {
    throw new Error(`Khuyến mại: DSMART trả về 0 chương trình trong khi DWH đang có ${stored.length}, giữ nguyên DWH`);
  }

  const old = new Map(stored.map(r => [keyOf(r.EntityCode), r]));
  const facts = source.map(r => ({
    sourceSystem, domain: PROMO_DOMAIN, entityCode: String(r.MaThucThe).trim(), eventDate: new Date(`${r.TuNgay}T00:00:00.000Z`),
    dimensions: Object.fromEntries(DIMENSIONS.map(c => [c, r[c]])), measures: { GiaKhuyenMai: Number(r.GiaKhuyenMai) }
  }));
  const changed = facts.filter(f => {
    const o = old.get(keyOf(f.entityCode));
    return !o || o.Dimensions !== JSON.stringify(f.dimensions) || o.Measures !== JSON.stringify(f.measures);
  });

  // Ghi trước, xoá sau: xoá trước thì có lúc API không thấy khuyến mại và trả giá thường. Chương trình bị sửa giá hoặc sửa ngày
  // có khoá mới (VIEW ghép cả ngày và giá vào khoá) nên dòng cũ của nó cũng bị xoá ở đây.
  if (changed.length) await upsertReportFacts(dwhPool, changed, { keepHistory: true });
  const current = new Map(facts.map(f => [keyOf(f.entityCode), f.eventDate.getTime()]));
  const removedRows = stored.filter(r => current.get(keyOf(r.EntityCode)) !== new Date(r.EventDate).getTime());
  await markPriceChanged(dwhPool, sourceSystem, removedRows);
  const removed = removedRows.map(r => Number(r.Id));
  for (let i = 0; i < removed.length; i += DELETE_BATCH) {
    await dwhPool.request().query(`DELETE FROM dwh.ReportFacts WHERE Id IN (${removed.slice(i, i + DELETE_BATCH).join(',')})`);
  }
  return { active: facts.length, changed: changed.length, removed: removed.length };
}

module.exports = { PROMO_DOMAIN, syncPromotions };
