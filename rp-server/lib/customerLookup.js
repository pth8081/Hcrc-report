// lib/customerLookup.js — Tra cứu Mã thẻ (CardId) -> Mã khách hàng/Tên/SĐT
// cho báo cáo "Báo cáo chân dung khách hàng" (bản 12.8) — đọc domain
// `the_khach_hang` (dwh.ReportFacts, đồng bộ ĐỊNH KỲ từ VIEW
// `vw_TheKhachHang`, xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW
// Thẻ khách hàng (DSMART16 trung tâm).sql").
//
// CỐ Ý KHÔNG tải NGUYÊN domain (~1 triệu+ dòng) vào bộ nhớ như
// lib/diemStkMapping.js làm với etl.DiemStkMapping (bảng đó chỉ vài chục
// dòng, admin tự gõ) — thay vào đó CHỈ tra cứu ĐÚNG tập CardId xuất hiện
// trong kết quả báo cáo ĐANG CHẠY (vài trăm/vài nghìn, không phải 1
// triệu), qua `WHERE EntityCode IN (...)` — EntityCode đã nằm trong UNIQUE
// constraint (SourceSystem, Domain, EntityCode, EventDate) của
// dwh.ReportFacts nên seek nhanh dù domain lớn.
//
// Chia lô theo IN_BATCH_SIZE — SAME lý do chunk() ở lib/pushSaleCore.js/
// lib/brgWeeklyPostCore.js (tránh hàng nghìn tham số/câu lệnh khiến SQL
// Server biên dịch chậm, bản 11.38).
const { sql } = require('../db');

const DOMAIN = 'the_khach_hang';
const IN_BATCH_SIZE = 2000; // SQL Server nhận tối đa 2.100 tham số 1 câu lệnh
const PARALLEL_BATCHES = 3;

// Đọc các dòng của `domain` theo danh sách mã thẻ, chia lô, chạy vài lô cùng lúc (bản 15.6: danh sách 200.000 thẻ trước đó là 500 câu lệnh nối đuôi nhau).
// onRows nhận [{ EntityCode, Dimensions }] của từng lô.
async function forEachCardBatch(dwhPool, domain, cardIds, onRows) {
  let next = 0;
  const worker = async () => {
    while (next < cardIds.length) {
      const batch = cardIds.slice(next, next += IN_BATCH_SIZE);
      const request = dwhPool.request().input('domain', sql.VarChar(50), domain);
      const placeholders = batch.map((id, i) => { request.input(`card${i}`, sql.NVarChar(100), id); return `@card${i}`; });
      const result = await request.query(`
        SELECT EntityCode, Dimensions FROM dwh.ReportFacts WHERE Domain = @domain AND EntityCode IN (${placeholders.join(',')})
      `);
      onRows(result.recordset);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_BATCHES }, worker));
}

// loadCustomerInfoByCardIds(dwhPool, cardIds) -> Map<CardId, {custId, tenKhachHang, soDienThoai}>.
// CardId KHÔNG khớp được (thẻ mới chưa kịp đồng bộ snapshot tuần, hoặc
// EntityCode không tồn tại) -> KHÔNG có trong Map, nơi gọi tự coi là
// "chưa rõ" (KHÔNG suy đoán/bịa Tên trống).
// rows = [{ EntityCode, Dimensions }] của domain `the_khach_hang`.
function toCustomerInfoMap(rows, map = new Map()) {
  for (const row of rows) {
    const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
    map.set(row.EntityCode, { custId: dims.CustId || null, tenKhachHang: dims.TenKhachHang || null, soDienThoai: dims.SoDienThoai || null });
  }
  return map;
}

async function loadCustomerInfoByCardIds(dwhPool, cardIds) {
  const map = new Map();
  const uniqueIds = [...new Set(cardIds.filter(Boolean))];
  if (!uniqueIds.length) return map;

  await forEachCardBatch(dwhPool, DOMAIN, uniqueIds, rows => toCustomerInfoMap(rows, map));
  return map;
}

module.exports = { forEachCardBatch, loadCustomerInfoByCardIds, toCustomerInfoMap, DOMAIN: DOMAIN };
