// lib/heavyDwhPool.js — Pool DWH RIÊNG cho 2 báo cáo nặng (Forecast Post,
// Top 200 Sale) — timeout 10 phút thay vì 30s mặc định (bản 13.3, xem
// chú thích đầy đủ ở db.js:getPool()). Gom chính sách "heavy" vào ĐÚNG 1
// chỗ — thêm báo cáo nặng mới/đổi số liệu (timeout/poolMax) chỉ sửa ở
// đây, không cần dò từng nơi gọi rải rác trong forecastPostRunner.js/
// top200SaleRunner.js.
const { getPool } = require('../db');

const HEAVY_REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
const HEAVY_POOL_MAX = 3;

function getHeavyDwhPool() {
  return getPool('DWH', { requestTimeoutMs: HEAVY_REQUEST_TIMEOUT_MS, poolMax: HEAVY_POOL_MAX });
}

module.exports = { getHeavyDwhPool };
