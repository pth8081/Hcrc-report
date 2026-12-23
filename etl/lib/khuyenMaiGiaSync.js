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
const DIMENSIONS = ['MaHangHienThi', 'MaVungGia', 'MaDiem', 'MaChuongTrinh', 'TuNgay', 'DenNgay'];
const DELETE_BATCH = 1000;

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

  // Ghi trước, xoá sau: xoá trước thì có lúc API không thấy khuyến mại và trả giá thường. Dòng bị sửa ngày bắt đầu được ghi thành
  // dòng mới (EventDate nằm trong khoá) nên dòng cũ của nó cũng phải xoá.
  if (changed.length) await upsertReportFacts(dwhPool, changed, { keepHistory: true });
  const current = new Map(facts.map(f => [keyOf(f.entityCode), f.eventDate.getTime()]));
  const removed = stored.filter(r => current.get(keyOf(r.EntityCode)) !== new Date(r.EventDate).getTime()).map(r => Number(r.Id));
  for (let i = 0; i < removed.length; i += DELETE_BATCH) {
    await dwhPool.request().query(`DELETE FROM dwh.ReportFacts WHERE Id IN (${removed.slice(i, i + DELETE_BATCH).join(',')})`);
  }
  return { active: facts.length, changed: changed.length, removed: removed.length };
}

module.exports = { PROMO_DOMAIN, syncPromotions };
