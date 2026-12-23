// lib/zoneLookup.js — Dịch mã kho (STK_ID) sang vùng giá (ZONE_CODE), đọc
// domain `vung_gia_stk` đã đồng bộ sẵn trong dwh.ReportFacts (job "Vùng giá
// theo siêu thị - Live (DSMART16)", xem etl/scripts/seedVungGiaSync.js) —
// bản 10.71+, theo yêu cầu người dùng: API "Giá bán" KHÔNG được chạm
// DSMART16 trực tiếp mỗi lần đối tác gọi (xem
// "deploy/api/api-gia-ban-cho-doi-tac.md"), nên tra qua bản sao đã đồng bộ ở ĐÂY
// (dwh.ReportFacts, pool DWH đã có sẵn), KHÔNG mở thêm kết nối nào tới
// DSMART16.
//
// EntityCode của domain này ĐÃ được .trim() sẵn lúc đồng bộ (xem
// etl/lib/tableSyncEngine.js:transformRow()) — không cần RTRIM ở đây.
const { getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, lookup: Map<STK_ID, ZoneCode> }

async function loadZoneLookup() {
  if (cache && cache.expiresAt > Date.now()) return cache.lookup;

  const pool = await getPool('DWH');
  const result = await pool.request().query(`
    SELECT EntityCode, JSON_VALUE(Dimensions, '$.ZONE_CODE') AS ZoneCode
    FROM dwh.ReportFacts
    WHERE Domain = 'vung_gia_stk'
    ORDER BY EventDate, Id -- có nhiều ngày thì dòng mới nhất đọc sau, đè dòng cũ
  `);
  const lookup = new Map();
  for (const r of result.recordset) {
    if (r.EntityCode && r.ZoneCode) lookup.set(r.EntityCode, r.ZoneCode.trim());
  }
  cache = { expiresAt: Date.now() + CACHE_TTL_MS, lookup };
  return lookup;
}

// Vùng giá để tính tiền cho khách ở 1 siêu thị (bản 14.76). 1 mã Điểm có nhiều kho, mỗi kho có vùng giá riêng: kho bán hàng
// (mã bắt đầu bằng 1) và các kho phụ như kho chế biến (mã bắt đầu bằng 2). Khách trả theo giá của kho bán hàng, nên chỉ lấy
// đúng 1 vùng đó; kho phụ chỉ dùng cho điểm không có kho bán hàng nào. Có nhiều kho bán hàng thì lấy kho khai trước ở
// "Ánh xạ Điểm - STK_ID" có vùng giá. Không kho bán hàng nào có vùng giá thì trả null để API báo lỗi, không trả giá vùng khác. Trước đây gộp mọi vùng rồi lấy đại 1 dòng nên hàng đang khuyến mại ở vùng của kho bán
// hàng có thể bị trả giá thường của vùng kho phụ.
function pickSellingZone(stkIds, zoneLookup) {
  const selling = stkIds.filter(stk => stk.startsWith('1'));
  const stk = (selling.length ? selling : stkIds).find(id => zoneLookup.get(id));
  return stk ? zoneLookup.get(stk) : null;
}

module.exports = { loadZoneLookup, pickSellingZone };
