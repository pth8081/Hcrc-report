// lib/asmTonMinTargets.js — Đọc etl.AsmTonMinTargets (CSDL HCRC_ETL, dùng
// lại CHUNG pool "ETL_DIEM_STK" với lib/diemStkMapping.js/
// lib/stockAlertThresholds.js — CHỈ ĐỌC) — Tồn min do admin tự khai/upload
// theo ĐÚNG cặp (MaDiem, MaHang), dùng cho lib/asmRunner.js. Mirror ĐÚNG
// mẫu lib/stockAlertThresholds.js (cache TTL 60s, lỗi kết nối KHÔNG ném ra
// ngoài — trả về mảng RỖNG kèm cảnh báo console).
const { getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, rows: [{maDiem, maHang, tenChungTPTS, tonMin, laMaCore}] }

async function loadAsmTonMinTargets() {
  if (cache && cache.expiresAt > Date.now()) return cache.rows;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    // LaMaCore dùng cho sheet "Recap 2". Cột DS2026DuKien không còn đọc (bản 14.64): doanh số
    // ở Recap 2 lấy từ số thực bán.
    const result = await pool.request().query('SELECT MaDiem, MaHang, TenChungTPTS, TonMin, LaMaCore FROM etl.AsmTonMinTargets ORDER BY MaDiem, MaHang');
    const rows = result.recordset.map(r => ({
      maDiem: r.MaDiem,
      maHang: r.MaHang,
      tenChungTPTS: r.TenChungTPTS || null,
      tonMin: Number(r.TonMin),
      laMaCore: !!r.LaMaCore
    }));
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, rows };
    return rows;
  } catch (err) {
    console.warn(`⚠️  [asmTonMinTargets] Không đọc được etl.AsmTonMinTargets (kiểm tra ETL_DIEM_STK_* trong .env) — báo cáo ASM sẽ tạm trả về RỖNG cho tới khi kết nối lại được: ${err.message}`);
    return [];
  }
}

// loadAsmNganhHangNhom() — sheet "Recap 2" MỚI (19/12/2026) — "Nhóm lớn"
// (Tươi sống/FMCG, admin tự đặt tên) gán cho ĐÚNG 1 ngành hàng TẠI 1 siêu
// thị cụ thể (KHÔNG cố định toàn chuỗi — xác nhận người dùng, xem chú
// thích etl-db/schema.sql:etl.AsmNganhHangNhom). Mirror CÙNG cache
// TTL/try-catch với loadAsmTonMinTargets() ở trên.
const NHOM_CACHE_TTL_MS = 60 * 1000;
let nhomCache = null; // { expiresAt, rows: [{maDiem, maNganhHang, nhomLon}] }

async function loadAsmNganhHangNhom() {
  if (nhomCache && nhomCache.expiresAt > Date.now()) return nhomCache.rows;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request().query('SELECT MaDiem, MaNganhHang, NhomLon FROM etl.AsmNganhHangNhom ORDER BY MaDiem, MaNganhHang');
    const rows = result.recordset.map(r => ({
      maDiem: r.MaDiem,
      maNganhHang: r.MaNganhHang,
      nhomLon: r.NhomLon
    }));
    nhomCache = { expiresAt: Date.now() + NHOM_CACHE_TTL_MS, rows };
    return rows;
  } catch (err) {
    console.warn(`⚠️  [asmTonMinTargets] Không đọc được etl.AsmNganhHangNhom (kiểm tra ETL_DIEM_STK_* trong .env) — sheet "Recap 2" sẽ tạm KHÔNG nhóm được theo Tươi sống/FMCG (mọi ngành hàng rơi vào nhóm "(Chưa gán nhóm)") cho tới khi kết nối lại được: ${err.message}`);
    return [];
  }
}

module.exports = { loadAsmTonMinTargets, loadAsmNganhHangNhom };
