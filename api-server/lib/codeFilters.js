// lib/codeFilters.js — Bộ lọc `maHang`, `maDiem` cho báo cáo có siêu thị (definition.translateStkToStore): "ton-kho",
// "san-luong-ban-sku" (bản 14.68, người dùng yêu cầu 22/12/2026). Đối tác chỉ cần vài mã thì không phải tải cả ngày.
// Không cần khai trong DefinitionJson, nên triển khai không phải chạy lại script seed.
const MAX_CODES = 100;
const MAX_CODE_LENGTH = 50; // bằng độ dài cột MaHangHienThi/MaChiNhanh trên dwh.ReportFacts

// Nhận ?x=a,b hoặc ?x=a&x=b. Trả { codes } (null = không lọc) hoặc { error }: KHÔNG bỏ qua tham số sai rồi trả hết dữ liệu.
function parseCodes(name, raw) {
  if (raw === undefined) return { codes: null };
  const parts = Array.isArray(raw) ? raw : [raw];
  if (parts.some(p => typeof p !== 'string')) return { error: `Tham số "${name}" không đúng dạng. Ví dụ: ${name}=A hoặc ${name}=A,B` };
  const codes = [...new Set(parts.join(',').split(',').map(c => c.trim()).filter(Boolean))].sort();
  if (!codes.length) return { error: `Tham số "${name}" đang để trống. Bỏ hẳn tham số này nếu không cần lọc` };
  if (codes.length > MAX_CODES) return { error: `Tham số "${name}" có ${codes.length} mã, mỗi lần gọi tối đa ${MAX_CODES} mã` };
  const tooLong = codes.find(c => c.length > MAX_CODE_LENGTH);
  if (tooLong) return { error: `Mã "${tooLong.slice(0, 20)}..." ở tham số "${name}" quá dài` };
  return { codes };
}

// Trả { maHang, maDiem } hoặc { error }.
function parseCodeFilters(query) {
  const maHang = parseCodes('maHang', query.maHang);
  const maDiem = parseCodes('maDiem', query.maDiem);
  if (maHang.error || maDiem.error) return { error: maHang.error || maDiem.error };
  return { maHang: maHang.codes, maDiem: maDiem.codes };
}

// Đổi Mã Điểm đối tác gửi (không phân biệt hoa/thường) sang đúng mã trong "Ánh xạ Điểm". allowed: danh sách được lấy.
// Câu lỗi giống nhau cho mã không có và mã ngoài phạm vi, để đối tác không dò được siêu thị nào tồn tại.
function matchStores(requested, allowed) {
  const byCode = new Map(allowed.map(code => [code.toUpperCase(), code]));
  const unknown = requested.filter(c => !byCode.has(c.toUpperCase()));
  if (unknown.length) return { error: `Mã Điểm không có trong phạm vi được lấy: ${unknown.slice(0, 10).join(', ')}` };
  return { stores: [...new Set(requested.map(c => byCode.get(c.toUpperCase())))] };
}

module.exports = { parseCodeFilters, matchStores, MAX_CODES };
