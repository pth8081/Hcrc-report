// lib/truyXuatHangHoaTargets.js — Đọc etl.TruyXuatHangHoaTargets (CSDL
// HCRC_ETL, dùng lại CHUNG pool "ETL_DIEM_STK" với lib/b2bTrongLeSkus.js/
// lib/coreItemList.js/lib/diemStkMapping.js — CHỈ ĐỌC, cùng login
// etl_diem_stk_reader) — danh sách mã hàng MKT đang theo dõi, dùng cho
// lib/truyXuatHangHoaRunner.js.
//
// Cache/xử lý lỗi kết nối — ĐÚNG mẫu lib/b2bTrongLeSkus.js (TTL ngắn 60s,
// lỗi kết nối KHÔNG ném ra ngoài — trả mảng rỗng + log cảnh báo, để 1
// nguồn phụ không chặn đứng cả báo cáo chính).
const { getPool } = require('../db');
const { logWarn } = require('./systemLog');

const CACHE_TTL_MS = 60 * 1000;

let cache = null; // { expiresAt, targets: [{maHang, ghiChu, importedAt}] }

async function loadTruyXuatHangHoaTargets() {
  if (cache && cache.expiresAt > Date.now()) return cache.targets;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request().query('SELECT MaHang, GhiChu, ImportedAt FROM etl.TruyXuatHangHoaTargets ORDER BY MaHang');
    const targets = result.recordset.map(r => ({ maHang: r.MaHang, ghiChu: r.GhiChu || null, importedAt: r.ImportedAt }));
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, targets };
    return targets;
  } catch (err) {
    logWarn(`⚠️ [truyXuatHangHoaTargets] Không đọc được etl.TruyXuatHangHoaTargets (kiểm tra ETL_DIEM_STK_* trong .env) — coi như danh sách theo dõi RỖNG cho tới khi kết nối lại được: ${err.message}`);
    return [];
  }
}

module.exports = { loadTruyXuatHangHoaTargets };
