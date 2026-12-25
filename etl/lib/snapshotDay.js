// lib/snapshotDay.js — Mốc "ngày đã đồng bộ đủ" của bộ dữ liệu chốt số hiện tại (bản 14.85).
//
// Tồn kho có hơn 800.000 dòng, ngày mới được ghi dần từng lô trong vài phút. Nơi đọc chỉ lấy "ngày mới nhất" thì ngay sau 0 giờ chỉ thấy
// vài nghìn dòng đầu. Vì vậy job ghi xong cả lượt mới dời mốc này sang ngày mới, nơi đọc lấy mọi dòng TỪ mốc trở đi: mỗi mã luôn có đúng
// 1 dòng (upsert.js đổi ngày tại chỗ, không xoá rồi thêm lại) nên lúc nào cũng đủ và không trùng.
//
// Mốc là 1 dòng trong dwh.ReportFacts (Domain = MARKER_DOMAIN, EntityCode = tên bộ dữ liệu) để không phải thêm bảng.
// Nơi đọc: api-server/lib/snapshotDay.js và rp-server/lib/snapshotDay.js — đổi MARKER_DOMAIN thì sửa cả 3 file.
const { upsertReportFacts, SNAPSHOT_DOMAINS } = require('./upsert');

const MARKER_DOMAIN = 'ngay_dong_bo_du';

// Giờ của chính máy chủ DWH, cùng đồng hồ với cột SyncedAt, lấy ngay trước khi ghi dòng đầu tiên của lượt.
async function getDwhNow(dwhPool) {
  const { recordset } = await dwhPool.request().query('SELECT CONVERT(VARCHAR(30), SYSUTCDATETIME(), 126) AS Now');
  return recordset[0].Now;
}

// startedAt = getDwhNow() lúc bắt đầu ghi (bản 14.97): dòng nào có SyncedAt trước giờ này là mã không còn ở nguồn.
async function markSnapshotComplete(dwhPool, domain, eventDate, startedAt) {
  await upsertReportFacts(dwhPool, [{
    sourceSystem: 'etl', domain: MARKER_DOMAIN, entityCode: domain, eventDate, dimensions: { LuotBatDau: startedAt }, measures: null
  }]);
}

module.exports = { SNAPSHOT_DOMAINS, MARKER_DOMAIN, getDwhNow, markSnapshotComplete };
