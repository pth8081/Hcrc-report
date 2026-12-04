// lib/customerProfileRunner.js — SourceType='khachHangChanDung': "Báo cáo
// chân dung khách hàng" (bản 12.8, theo yêu cầu người dùng) — 3 LOẠI sheet
// chọn qua bộ lọc nội bộ `sheet`:
//   'chiTiet' — Chi tiết TỪNG BILL (PHẲNG, có thể NHIỀU dòng).
//   'tongHop' — Tổng hợp THEO KHÁCH HÀNG (RFM-ish: Recency/Frequency/
//     Monetary + AOV + siêu thị chính + xu hướng + dùng voucher).
//   'hang_<Id>' — ĐỘNG theo `dwh.CustomerTiers` ĐANG BẬT (etl-admin →
//     "Hạng khách hàng") — CÙNG cột/số liệu với "tongHop", CHỈ lọc thêm
//     theo ngưỡng Doanh số/Số bill của đúng hạng đó. Tra lại hạng MỖI LẦN
//     gọi (KHÔNG cache module-level như Push Sale/BRG — hạng có thể đổi
//     bất kỳ lúc nào qua etl-admin).
const { sql, getPool } = require('../db');
const { resolveStoreScopeStkIds, loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadTransactionsInRange, loadCustomerSummary, resolveCustomerIdentity } = require('./customerProfileCore');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');

function requireRange(filterValues) {
  const eventDate = filterValues && filterValues.eventDate;
  if (!eventDate || !eventDate.from || !eventDate.to) throw new Error('Thiếu "Khoảng ngày báo cáo"');
  return { from: eventDate.from, to: eventDate.to };
}

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian", xuất phát TRỰC TIẾP từ báo cáo
// NÀY — người dùng lọc 01/08-04/12/2026 nhưng chỉ thấy dữ liệu tháng
// 12/2026, cần tiêu đề hiện RÕ khoảng ngày ĐANG XEM để không hiểu nhầm là
// lỗi) — "Khoảng ngày báo cáo" LUÔN bắt buộc (requireRange() ném lỗi nếu
// thiếu), không cần kiểm tra "có lọc không" như báo cáo 'directDb' thường.
// Không trùng token "{ngayBaoCao}" nào (báo cáo này không khai exportTitle).
function buildPeriodLabel(from, to) {
  return from === to ? `Dữ liệu ngày ${formatDateVN(from, '/')}` : `Dữ liệu từ ${formatDateVN(from, '/')} đến ${formatDateVN(to, '/')}`;
}

function formatDateOnly(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

function stkFilterOf(filterValues) {
  return Array.isArray(filterValues && filterValues.stkId) && filterValues.stkId.length ? filterValues.stkId : null;
}

// ---- Sheet "Chi tiết" (từng bill, PHẲNG) ----
function chiTietColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maKhachHang', label: 'Mã khách hàng' },
    { key: 'maThe', label: 'Mã thẻ' },
    { key: 'tenKhachHang', label: 'Tên khách hàng' },
    { key: 'soDienThoai', label: 'Số điện thoại' },
    { key: 'sieuThi', label: 'Siêu thị' },
    { key: 'ngayGiaoDich', label: 'Ngày giao dịch' },
    { key: 'soChungTu', label: 'Số chứng từ' },
    { key: 'doanhSo', label: 'Doanh số' }
  ];
}

async function runCustomerProfileChiTiet(definition, filterValues, pagination) {
  const columns = chiTietColumns();
  const { from, to } = requireRange(filterValues);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], periodLabel: buildPeriodLabel(from, to) };

  const dwhPool = await getPool('DWH');
  const [transactions, diemMapping] = await Promise.all([
    loadTransactionsInRange(dwhPool, from, to, scopeStkIds, stkFilterOf(filterValues)),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const customerInfoMap = await loadCustomerInfoByCardIds(dwhPool, transactions.map(t => t.cardId));

  const rows = transactions.map(t => {
    const info = customerInfoMap.get(t.cardId);
    // resolveCustomerIdentity() DÙNG CHUNG với sheet "Tổng hợp"
    // (customerProfileCore.js:aggregateByCustomer) — bản 12.14, theo yêu
    // cầu người dùng: trước đây Chi tiết tự để maKhachHang=null khi chưa
    // tra được danh tính, còn Tổng hợp lại tạm dùng CardId, gây hiểu nhầm
    // là 2 hành vi khác nhau/lỗi khi người dùng đối chiếu 2 sheet — gộp về
    // 1 hàm DUY NHẤT (thay vì lặp lại tay ở cả 2 nơi) để tránh lệch lại
    // lần nữa nếu quy tắc fallback đổi trong tương lai.
    const stkInfo = t.stkId ? stkIdLookup.get(t.stkId) : null;
    const { custId: maKhachHang, tenKhachHang, soDienThoai } = resolveCustomerIdentity(info, t.cardId);
    return {
      maKhachHang,
      maThe: t.cardId,
      tenKhachHang,
      soDienThoai,
      sieuThi: t.stkId ? (stkInfo ? stkInfo.tenSieuThi || `${t.stkId} (chưa khai tên)` : `${t.stkId} (chưa khai tên)`) : null,
      ngayGiaoDich: formatDateOnly(t.eventDate),
      soChungTu: t.transNum,
      doanhSo: t.doanhSo
    };
  });

  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'bill' });
  return { columns, rows: cappedRows, warnings, periodLabel: buildPeriodLabel(from, to) };
}

// ---- Sheet "Tổng hợp" / "Hạng - X" (theo khách hàng) ----
function tongHopColumns() {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maKhachHang', label: 'Mã khách hàng' },
    { key: 'maThe', label: 'Mã thẻ' },
    { key: 'tenKhachHang', label: 'Tên khách hàng' },
    { key: 'soDienThoai', label: 'Số điện thoại' },
    { key: 'sieuThiChinh', label: 'Siêu thị mua chính' },
    { key: 'soSieuThiDaMua', label: 'Số siêu thị đã mua' },
    { key: 'nganhHangMuaNhieuNhat', label: 'Ngành hàng mua nhiều nhất' },
    { key: 'ngayGiaoDichDauTien', label: 'Ngày giao dịch đầu tiên' },
    { key: 'ngayGiaoDichGanNhat', label: 'Ngày giao dịch gần nhất' },
    { key: 'soBill', label: 'Số bill trong kỳ' },
    { key: 'doanhSo', label: 'Doanh số trong kỳ' },
    { key: 'loiNhuanTrongKy', label: 'Lợi nhuận trong kỳ' },
    { key: 'tyLeLoiNhuan', label: '%Tỷ lệ lợi nhuận', format: 'percent' },
    { key: 'giaTriBillTrungBinh', label: 'Giá trị bill trung bình' },
    { key: 'doanhSoKyTruoc', label: 'Doanh số kỳ trước' },
    { key: 'phanTramTangGiam', label: '%Tăng/giảm so kỳ trước', format: 'percent' },
    { key: 'soLanDungVoucher', label: 'Số lần dùng voucher trong kỳ' }
  ];
}

async function runCustomerProfileTongHop(definition, filterValues, pagination) {
  const columns = tongHopColumns();
  const { from, to } = requireRange(filterValues);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], periodLabel: buildPeriodLabel(from, to) };

  const rows = await loadCustomerSummary(from, to, scopeStkIds, stkFilterOf(filterValues));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'khách hàng' });
  return { columns, rows: cappedRows, warnings, periodLabel: buildPeriodLabel(from, to) };
}

// ---- Sheet động "Hạng - <Id>" ----
function matchesTier(row, tier) {
  if (tier.DoanhSoMin !== null && row.doanhSo < tier.DoanhSoMin) return false;
  if (tier.DoanhSoMax !== null && row.doanhSo > tier.DoanhSoMax) return false;
  if (tier.SoBillMin !== null && row.soBill < tier.SoBillMin) return false;
  if (tier.SoBillMax !== null && row.soBill > tier.SoBillMax) return false;
  return true;
}

async function loadTierById(tierId) {
  const pool = await getPool('DWH');
  const result = await pool.request().input('id', sql.Int, tierId)
    .query('SELECT Id, Name, DoanhSoMin, DoanhSoMax, SoBillMin, SoBillMax FROM dwh.CustomerTiers WHERE Id = @id AND IsActive = 1');
  return result.recordset[0] || null;
}

async function runCustomerProfileTier(tierId, definition, filterValues, pagination) {
  const columns = tongHopColumns();
  const tier = await loadTierById(tierId);
  if (!tier) {
    // Hạng đã bị xoá/tắt sau khi người xem mở báo cáo (vd admin vừa sửa ở
    // etl-admin) — trả rỗng kèm cảnh báo rõ ràng, KHÔNG báo lỗi 500 (mirror
    // tinh thần "1 nguồn phụ lỗi không chặn đứng cả báo cáo" ở lib/diemStkMapping.js).
    return { columns, rows: [], warnings: [`Hạng #${tierId} không còn tồn tại hoặc đã tắt — vào "Hạng khách hàng" (etl-admin) kiểm tra lại.`] };
  }
  const { from, to } = requireRange(filterValues);
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns, rows: [], periodLabel: buildPeriodLabel(from, to) };

  const allRows = await loadCustomerSummary(from, to, scopeStkIds, stkFilterOf(filterValues));
  const rows = allRows.filter(r => matchesTier(r, tier));
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'khách hàng' });
  return { columns, rows: cappedRows, warnings, periodLabel: buildPeriodLabel(from, to) };
}

// listCustomerProfileSheetOptions — DANH SÁCH ĐỘNG (KHÁC mảng TĨNH
// PUSH_SALE_SHEET_OPTIONS/SHEET_OPTIONS — hạng có thể thêm/sửa/xoá bất kỳ
// lúc nào qua etl-admin) — dùng CHUNG cho optionsSource bộ lọc `sheet` lẫn
// route /:reportId/export-sheets (xem routes/reports.js).
async function listCustomerProfileSheetOptions() {
  const pool = await getPool('DWH');
  const result = await pool.request()
    .query('SELECT Id, Name FROM dwh.CustomerTiers WHERE IsActive = 1 ORDER BY SortOrder, Name');
  const tierOptions = result.recordset.map(r => ({ value: `hang_${r.Id}`, label: `Hạng - ${r.Name}` }));
  return [
    { value: 'chiTiet', label: 'Chi tiết' },
    { value: 'tongHop', label: 'Tổng hợp' },
    ...tierOptions
  ];
}

const CUSTOMER_PROFILE_DEFAULT_SHEET = 'chiTiet';

async function runCustomerProfileReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || CUSTOMER_PROFILE_DEFAULT_SHEET;
  if (sheet === 'chiTiet') return runCustomerProfileChiTiet(definition, filterValues, pagination);
  if (sheet === 'tongHop') return runCustomerProfileTongHop(definition, filterValues, pagination);
  if (sheet.startsWith('hang_')) {
    const tierId = Number(sheet.slice('hang_'.length));
    if (Number.isFinite(tierId)) return runCustomerProfileTier(tierId, definition, filterValues, pagination);
  }
  return runCustomerProfileChiTiet(definition, filterValues, pagination);
}

module.exports = {
  runCustomerProfileReport, listCustomerProfileSheetOptions, CUSTOMER_PROFILE_DEFAULT_SHEET,
  runCustomerProfileChiTiet, runCustomerProfileTongHop, runCustomerProfileTier
};
