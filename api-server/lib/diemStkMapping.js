// lib/diemStkMapping.js — Đọc etl.DiemStkMapping (CSDL ETL, pool RIÊNG
// "ETL_DIEM_STK", CHỈ ĐỌC) để dịch mã kho (STK_ID) sang mã Điểm + Tên siêu
// thị CHUẨN — bản 10.46, theo yêu cầu người dùng (API "Tồn kho" cho đối
// tác PHẢI trả tên siêu thị chuẩn, không phải tên kho gốc DSMART/mã kho
// trần).
//
// Bản RÚT GỌN của rp-server/lib/diemStkMapping.js — api-server CHỈ cần
// dịch theo CHIỀU STK_ID -> {maDiem, tenSieuThi} (buildStkIdLookup()),
// KHÔNG cần buildBuIdLookup()/remapRowsToDiem() (chỉ dùng cho báo cáo
// composite nội bộ, api-server không có khái niệm đó). KHÔNG dùng chung
// qua thư mục "shared/" — mỗi server tự chứa đủ code khi copy riêng lên
// máy chủ triển khai (xem tài liệu kiến trúc, mục 08).
//
// Kết nối ĐỘC LẬP HẲN với rp-server (pool riêng, .env riêng — xem
// .env.example mục "Ánh xạ Điểm - STK_ID") — api-server KHÔNG đi vòng qua
// rp-server để dịch tên, tránh 2 hệ thống phụ thuộc lẫn nhau.
//
// LỖI KẾT NỐI (.env chưa cấu hình ETL_DIEM_STK_*, hoặc CSDL tạm không tới
// được) KHÔNG NÉM RA NGOÀI — trả về Map RỖNG kèm cảnh báo console, để 1
// báo cáo cần dịch tên chỉ mất đúng phần tên siêu thị (rơi về
// "(chưa khai tên)"), không lỗi 500 cả báo cáo — cùng nguyên tắc đã áp
// dụng bên rp-server.
const { getPool } = require('../db');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, mapping: Map<maDiem, {maStkMoi:[], tenSieuThi}> }

function parseStkList(raw) {
  if (raw === null || raw === undefined) return [];
  return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}

async function loadDiemStkMapping() {
  if (cache && cache.expiresAt > Date.now()) return cache.mapping;

  try {
    const pool = await getPool('ETL_DIEM_STK');
    // LoaiChuoi (bản 14.24, theo yêu cầu người dùng — API "Số lượng bán
    // theo mã hàng" cho đối tác "HCRC Workspace") — mirror
    // rp-server/lib/diemStkMapping.js: cần field này để LOẠI TRỪ Kho theo
    // CLAUDE.md ("Mọi báo cáo TRỪ Báo cáo tổng hợp doanh thu siêu thị PHẢI
    // LOẠI TRỪ Kho") — bản rút gọn trước đây (ton-kho/gia-ban) không cần
    // field này vì cả 2 báo cáo đó đọc domain riêng vốn KHÔNG có dữ liệu
    // Kho lẫn vào.
    const result = await pool.request().query('SELECT MaDiem, MaStkCu, MaStkMoi, TenSieuThi, LoaiChuoi FROM etl.DiemStkMapping WHERE IsActive = 1');
    const mapping = new Map();
    for (const r of result.recordset) {
      mapping.set(r.MaDiem, {
        maStkCu: parseStkList(r.MaStkCu),
        maStkMoi: parseStkList(r.MaStkMoi),
        tenSieuThi: r.TenSieuThi || null,
        loaiChuoi: r.LoaiChuoi || null
      });
    }
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, mapping };
    return mapping;
  } catch (err) {
    console.warn(`⚠️  [diemStkMapping] Không đọc được etl.DiemStkMapping (kiểm tra ETL_DIEM_STK_* trong .env) — báo cáo cần dịch tên siêu thị sẽ tạm KHÔNG có tên cho tới khi đọc lại được: ${err.message}`);
    return new Map();
  }
}

// Dựng Map<STK_ID thô, {maDiem, tenSieuThi}> — CHỈ dùng MaStkMoi (mã kho
// HIỆN TẠI) — mirror đúng rp-server/lib/diemStkMapping.js:buildStkIdLookup().
function buildStkIdLookup(diemMapping) {
  const lookup = new Map();
  for (const [maDiem, info] of diemMapping) {
    for (const stk of info.maStkMoi) lookup.set(stk, { maDiem, tenSieuThi: info.tenSieuThi });
  }
  return lookup;
}

// buildNonKhoStkIdList(diemMapping) -> mảng STK_ID của MỌI mã Điểm
// LoaiChuoi KHÁC 'KHO' (bản 14.24) — mirror ĐÚNG
// rp-server/lib/top200SaleRunner.js/forecastPostCore.js (CLAUDE.md "Mọi
// báo cáo TRỪ Báo cáo tổng hợp doanh thu siêu thị PHẢI LOẠI TRỪ Kho"),
// nhưng trả DANH SÁCH CHO PHÉP (positive list) thay vì Set cấm — khớp
// đúng cơ chế `forcedConditions` của lib/reportEngine.js (chỉ hỗ trợ
// `field IN (values)`, không có NOT IN) — dùng trực tiếp làm 1
// forcedConditions entry ở routes/v1/reports.js.
function buildNonKhoStkIdList(diemMapping) {
  const list = [];
  for (const [, info] of diemMapping) {
    if ((info.loaiChuoi || '').toUpperCase() === 'KHO') continue;
    list.push(...info.maStkMoi);
  }
  return list;
}

// Map<STK_ID, {maDiem, tenSieuThi, loaiChuoi}> cho dữ liệu THEO NGÀY (bản 14.63): gồm cả mã kho
// CŨ, để ngày bán trước khi siêu thị đổi mã kho không bị mất. Mã cũ đang là mã hiện tại của điểm
// khác, hoặc được 2 điểm cùng khai là mã cũ, thì bỏ qua (cùng cách với rp-server/lib/asmRunner.js).
function buildStkIdLookupWithOld(diemMapping) {
  const toInfo = (maDiem, info) => ({ maDiem, tenSieuThi: info.tenSieuThi, loaiChuoi: info.loaiChuoi });
  const lookup = new Map();
  for (const [maDiem, info] of diemMapping) for (const stk of info.maStkMoi) lookup.set(stk, toInfo(maDiem, info));
  const old = new Map(); // mã cũ -> điểm khai mã đó, null nếu nhiều điểm cùng khai
  for (const [maDiem, info] of diemMapping) {
    for (const stk of new Set(info.maStkCu)) {
      if (!lookup.has(stk)) old.set(stk, old.has(stk) ? null : toInfo(maDiem, info));
    }
  }
  for (const [stk, info] of old) if (info) lookup.set(stk, info);
  return lookup;
}

module.exports = { loadDiemStkMapping, buildStkIdLookup, buildStkIdLookupWithOld, buildNonKhoStkIdList };
