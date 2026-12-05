// lib/hubStores.js — Đọc etl.HubStores (CSDL HCRC_ETL, dùng lại CHUNG pool
// "ETL_DIEM_STK" với lib/diemStkMapping.js/lib/nsoStores.js — CHỈ ĐỌC) —
// danh sách mã Điểm đang đóng vai trò kho trung chuyển ("HUB") do admin tự
// khai qua etl-admin trang "Siêu thị HUB" (bản 12.28, theo yêu cầu người
// dùng). Dùng cho lib/kehoachNhapHangCore.js hiện cột "Là kho HUB" tham
// khảo trên báo cáo "Kế hoạch nhập hàng" — xem bc-ke-hoach-nhap-hang.md.
// Mirror Y HỆT lib/nsoStores.js.
const { getPool } = require('../db');
const { logWarn } = require('./systemLog');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, maDiems: Set<string> }

async function loadHubMaDiemSet() {
  if (cache && cache.expiresAt > Date.now()) return cache.maDiems;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request().query('SELECT MaDiem FROM etl.HubStores WHERE IsActive = 1');
    const maDiems = new Set(result.recordset.map(r => r.MaDiem));
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, maDiems };
    return maDiems;
  } catch (err) {
    logWarn(`⚠️ [hubStores] Không đọc được etl.HubStores (kiểm tra ETL_DIEM_STK_* trong .env) — báo cáo sẽ tạm coi KHÔNG siêu thị nào là HUB cho tới khi kết nối lại được: ${err.message}`);
    return new Set();
  }
}

module.exports = { loadHubMaDiemSet };
