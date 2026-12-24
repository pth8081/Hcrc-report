// lib/snapshotDay.js — Từ ngày nào thì đọc được đủ 1 bộ dữ liệu chốt số hiện tại (bản 14.85). Giải thích: etl/lib/snapshotDay.js.
// api-server và rp-server có bản giống hệt nhau, sửa thì sửa cả 2.
const { sql } = require('../db');

const MARKER_DOMAIN = 'ngay_dong_bo_du';

// { from, latest }: đọc các dòng có EventDate từ `from` trở đi. Hai ngày bằng nhau là lúc bình thường; khác nhau là đang đồng bộ dở
// sang ngày mới. Chưa có mốc (ETL chưa chạy bản 14.85) thì lấy ngày mới nhất như trước. Bộ dữ liệu trống thì cả 2 là null.
async function loadSnapshotDays(pool, domain) {
  const result = await pool.request()
    .input('domain', sql.VarChar(50), domain)
    .input('markerDomain', sql.VarChar(50), MARKER_DOMAIN)
    .input('entity', sql.NVarChar(100), domain)
    .query(`
      SELECT (SELECT MAX(EventDate) FROM dwh.ReportFacts WHERE Domain = @domain) AS Latest,
             (SELECT MAX(EventDate) FROM dwh.ReportFacts WHERE Domain = @markerDomain AND EntityCode = @entity) AS Complete
    `);
  const { Latest: latest, Complete: complete } = result.recordset[0];
  return { from: complete && latest && complete < latest ? complete : latest, latest };
}

module.exports = { MARKER_DOMAIN, loadSnapshotDays };
