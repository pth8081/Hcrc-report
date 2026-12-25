// lib/departmentStoreMapping.js — Suy ra "Mã Điểm" chuẩn
// (etl.DiemStkMapping.MaDiem) từ Department (vpdt/HCRC Workspace) của 1
// người dùng — bản 8.49, phục vụ gợi ý phạm vi dữ liệu ở trang "Người dùng"
// (dự kiến bản sau: app.UserStoreAccess). Thứ tự ưu tiên:
//   1) app.DepartmentStoreMapping (RP, admin tự khai qua upload/sửa tay) —
//      áp dụng khi tên Department KHÔNG khớp thẳng TenSieuThi.
//   2) Khớp THẲNG theo tên: tìm Mã Điểm có TenSieuThi (Ánh xạ Điểm - STK_ID,
//      CSDL ETL, đọc qua lib/diemStkMapping.js) == ĐÚNG chuỗi Department.
//   3) Không khớp gì -> null — Admin tự gán tay ở trang "Người dùng" hoặc
//      thêm 1 dòng vào "Ánh xạ Phòng ban -> Siêu thị".
// Cache riêng TTL ngắn (60s, giống lib/diemStkMapping.js/lib/permissions.js)
// cho lớp (1) — lớp (2) tận dụng cache sẵn có của lib/diemStkMapping.js,
// không cache trùng. Lỗi đọc CSDL KHÔNG ném ra ngoài (fail-soft, giống mọi
// nguồn mapping phụ khác trong repo) — trả null, Admin tự gán tay.
const { getPool } = require('../db');
const { loadDiemStkMapping } = require('./diemStkMapping');

const CACHE_TTL_MS = 60 * 1000;
let cache = null; // { expiresAt, mapping: Map<departmentRaw, maDiem> }

async function loadDepartmentStoreMapping() {
  if (cache && cache.expiresAt > Date.now()) return cache.mapping;
  try {
    const pool = await getPool('RP');
    const result = await pool.request().query('SELECT DepartmentRaw, MaDiem FROM app.DepartmentStoreMapping');
    const mapping = new Map(result.recordset.map(r => [r.DepartmentRaw, r.MaDiem]));
    cache = { expiresAt: Date.now() + CACHE_TTL_MS, mapping };
    return mapping;
  } catch (err) {
    console.warn(`⚠️  [departmentStoreMapping] Không đọc được app.DepartmentStoreMapping: ${err.message}`);
    return new Map();
  }
}

const looseName = (name) => String(name || '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
const isStoreStaff = (workLocation) => looseName(workLocation) === 'siêu thị';

// Cho phân quyền (bản 14.97): như resolveMaDiemListForDepartment() nhưng so tên bỏ qua hoa thường và dấu cách thừa.
// [] = chưa xác định được siêu thị, người đó không xem được số của siêu thị nào.
async function resolveScopeForDepartment(department) {
  const exact = await resolveMaDiemListForDepartment(department);
  if (exact.length || !looseName(department)) return exact;
  for (const [raw, maDiem] of await loadDepartmentStoreMapping()) {
    if (looseName(raw) === looseName(department)) return String(maDiem || '').split(',').map(s => s.trim()).filter(Boolean);
  }
  for (const [maDiem, info] of await loadDiemStkMapping()) {
    if (looseName(info.tenSieuThi) === looseName(department)) return [maDiem];
  }
  return [];
}

async function resolveMaDiemForDepartment(department) {
  if (!department) return null;
  const overrideMapping = await loadDepartmentStoreMapping();
  if (overrideMapping.has(department)) return overrideMapping.get(department);

  const diemMapping = await loadDiemStkMapping();
  for (const [maDiem, info] of diemMapping) {
    if (info.tenSieuThi && info.tenSieuThi === department) return maDiem;
  }
  return null;
}

// resolveMaDiemListForDepartment (bản 12.25) — mirror ĐÚNG
// resolveMaDiemForDepartment() nhưng trả LUÔN mảng ĐÃ TÁCH theo dấu phẩy
// (1 Department có thể gộp NHIỀU Mã Điểm, vd 1 bộ phận phụ trách chung 2
// siêu thị liền kề — xem lib/doanhThuTongHopHcrcRunner.js) — DÙNG CHUNG ở
// mọi nơi cần trực tiếp DANH SÁCH Mã Điểm thay vì chuỗi thô (trước đây mỗi
// nơi tự `split(',').map(s=>s.trim()).filter(Boolean)` riêng — lib/permissions.js,
// routes/users.js, lib/doanhThuTongHopHcrcRunner.js — dễ lệch nếu sau này
// đổi quy tắc tách chuỗi mà quên sửa đủ cả 3 chỗ, phát hiện qua review độc
// lập). Rỗng `[]` khi không khớp gì (KHÔNG phải null — an toàn dùng ngay
// trong vòng lặp `for...of` mà không cần kiểm tra null trước).
async function resolveMaDiemListForDepartment(department) {
  const resolved = await resolveMaDiemForDepartment(department);
  if (!resolved) return [];
  return resolved.split(',').map(s => s.trim()).filter(Boolean);
}

function invalidateDepartmentStoreMappingCache() {
  cache = null;
}

module.exports = { resolveMaDiemForDepartment, resolveMaDiemListForDepartment, resolveScopeForDepartment, isStoreStaff, invalidateDepartmentStoreMappingCache };
