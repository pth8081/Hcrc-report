// lib/asmTonMinTargets.js — Đọc etl.AsmTonMinTargets (CSDL HCRC_ETL, dùng
// lại CHUNG pool "ETL_DIEM_STK" với lib/diemStkMapping.js/
// lib/stockAlertThresholds.js — CHỈ ĐỌC) — Tồn min do admin tự khai/upload
// theo ĐÚNG cặp (MaDiem, MaHang), dùng cho lib/asmRunner.js. Mirror ĐÚNG
// mẫu lib/stockAlertThresholds.js (cache TTL 60s, lỗi kết nối KHÔNG ném ra
// ngoài — trả về mảng RỖNG kèm cảnh báo console).
const { getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, rows: [{maDiem, maHang, tenChungTPTS, tonMin}] }

async function loadAsmTonMinTargets() {
  if (cache && cache.expiresAt > Date.now()) return cache.rows;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request().query('SELECT MaDiem, MaHang, TenChungTPTS, TonMin FROM etl.AsmTonMinTargets ORDER BY MaDiem, MaHang');
    const rows = result.recordset.map(r => ({
      maDiem: r.MaDiem,
      maHang: r.MaHang,
      tenChungTPTS: r.TenChungTPTS || null,
      tonMin: Number(r.TonMin)
    }));
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, rows };
    return rows;
  } catch (err) {
    console.warn(`⚠️  [asmTonMinTargets] Không đọc được etl.AsmTonMinTargets (kiểm tra ETL_DIEM_STK_* trong .env) — báo cáo ASM sẽ tạm trả về RỖNG cho tới khi kết nối lại được: ${err.message}`);
    return [];
  }
}

module.exports = { loadAsmTonMinTargets };
