// lib/b2bTrongLeSkus.js — Đọc etl.B2BTrongLeSkus (CSDL HCRC_ETL, dùng lại
// CHUNG pool "ETL_DIEM_STK" với lib/coreItemList.js/lib/diemStkMapping.js —
// CHỈ ĐỌC, cùng login etl_diem_stk_reader, xem etl-db/grants.sql) — danh
// sách mã hàng "B2B trong lẻ" do admin tự khai/upload qua etl-admin, dùng
// cho lib/doanhThuMtdKeHoachRunner.js tách doanh thu B2B ẩn trong Bán lẻ.
//
// Cache/xử lý lỗi kết nối — ĐÚNG mẫu lib/coreItemList.js (TTL ngắn 60s, lỗi
// kết nối KHÔNG ném ra ngoài — trả Map rỗng + log cảnh báo, để 1 nguồn phụ
// không chặn đứng cả báo cáo chính).
const { getPool } = require('../db');
const { logWarn } = require('./systemLog');

const CACHE_TTL_MS = 60 * 1000;
const ALL_STORES_SENTINEL = 'ALL';
// NGUONG_GIA_TRI_MAC_DINH — PHẢI khớp DEFAULT của cột GiaTriDieuKien ở
// etl-db/schema.sql (dùng khi đọc được dòng NHƯNG giá trị NULL, trường hợp
// hiếm — cột đã NOT NULL DEFAULT ở CSDL, ở đây chỉ phòng hờ).
const NGUONG_GIA_TRI_MAC_DINH = 5000000;

let cache = null; // { expiresAt, byMaHang: Map<maHang, {tenHang, maDiemApDung: 'ALL'|Set<maDiem>, maDiemLoaiTru: Set<maDiem>, nguongGiaTri: number}> }
let lastLoadError = null;

function parseMaDiemList(raw) {
  if (!raw) return new Set();
  return new Set(String(raw).split(',').map(s => s.trim()).filter(Boolean));
}

async function loadB2BTrongLeSkus() {
  if (cache && cache.expiresAt > Date.now()) return cache.byMaHang;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    const result = await pool.request().query(`
      SELECT MaHang, TenHang, MaDiemApDung, MaDiemLoaiTru, GiaTriDieuKien FROM etl.B2BTrongLeSkus
    `);
    const byMaHang = new Map();
    for (const r of result.recordset) {
      const apDungRaw = (r.MaDiemApDung || '').trim();
      const isAll = apDungRaw.toUpperCase() === ALL_STORES_SENTINEL;
      byMaHang.set(r.MaHang, {
        tenHang: r.TenHang || null,
        maDiemApDung: isAll ? ALL_STORES_SENTINEL : parseMaDiemList(apDungRaw),
        // maDiemLoaiTru CHỈ có ý nghĩa khi maDiemApDung="All" (xem
        // matchesScope() bên dưới) — vẫn parse luôn ở đây cho đơn giản,
        // nhánh "mã Điểm cụ thể" chỉ đơn giản KHÔNG đọc tới field này.
        maDiemLoaiTru: parseMaDiemList(r.MaDiemLoaiTru),
        // nguongGiaTri (bản mới, theo yêu cầu người dùng — đổi ngưỡng
        // 5tr/6tr... chỉ cần sửa cột này qua etl-admin, KHÔNG cần sửa VIEW)
        // — so với AmountSoNguong ở fetchB2BTrongLeByMaDiem().
        nguongGiaTri: r.GiaTriDieuKien !== null && r.GiaTriDieuKien !== undefined ? Number(r.GiaTriDieuKien) : NGUONG_GIA_TRI_MAC_DINH
      });
    }
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, byMaHang };
    lastLoadError = null;
    return byMaHang;
  } catch (err) {
    lastLoadError = err;
    logWarn(`⚠️ [b2bTrongLeSkus] Không đọc được etl.B2BTrongLeSkus (kiểm tra ETL_DIEM_STK_* trong .env) — tách B2B trong lẻ sẽ tạm BỎ QUA (coi như không có mã nào) cho tới khi kết nối lại được: ${err.message}`);
    return new Map();
  }
}

// matchesScope(info, maDiem) — info = 1 giá trị của Map trả về ở
// loadB2BTrongLeSkus() ("All"/Set mã Điểm áp dụng + Set mã Điểm loại trừ).
// "All" -> áp dụng mọi mã Điểm TRỪ những mã có trong maDiemLoaiTru. Liệt kê
// mã Điểm cụ thể -> CHỈ áp dụng đúng các mã đó (maDiemLoaiTru bỏ qua, không
// có ý nghĩa trong nhánh này — xem chú thích CREATE TABLE etl-db/schema.sql).
function matchesScope(info, maDiem) {
  if (!info || !maDiem) return false;
  if (info.maDiemApDung === ALL_STORES_SENTINEL) return !info.maDiemLoaiTru.has(maDiem);
  return info.maDiemApDung.has(maDiem);
}

function getLastLoadError() {
  return lastLoadError;
}

module.exports = { loadB2BTrongLeSkus, matchesScope, getLastLoadError, ALL_STORES_SENTINEL };
