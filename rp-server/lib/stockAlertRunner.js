// lib/stockAlertRunner.js — SourceType='stockAlert': báo cáo "Cảnh báo hàng
// tồn" (bản 8.68, theo yêu cầu người dùng) — đối chiếu tồn kho THẬT với
// NGƯỠNG RIÊNG cho từng cặp (Mã hàng, Siêu thị) do admin tự khai/upload
// (etl.StockAlertThresholds, etl-admin → "Cảnh báo hàng tồn") — KHÁC hẳn
// lib/stockThresholdRunner.js (1 ngưỡng CHUNG áp cho mọi mặt hàng, người
// xem tự chọn lúc chạy báo cáo) và lib/coreZeroStockRunner.js (ngưỡng
// chung=0, danh sách Core cố định). Mã hàng/siêu thị nào CHƯA khai ngưỡng ở
// trên thì KHÔNG được theo dõi — không mặc định tính ngưỡng nào.
//
// Vì EntityCode của domain tồn kho (dwh.ReportFacts, xem bc-ton-kho-0.md)
// ghép từ STK_ID + SKU_ID (mã nội bộ), KHÔNG PHẢI STK_ID + MaHang (mã hiển
// thị) — không tự dựng lại EntityCode từ (MaHang, MaDiem) được — PHẢI quét
// toàn bộ domain tồn kho (như lib/coreZeroStockRunner.js) rồi đối chiếu
// NGƯỢC theo (MaChiNhanh, MaHangHienThi).
//
// Công thức tồn kho ước tính hôm nay DÙNG LẠI NGUYÊN VẸN công thức đã chốt
// ở lib/topSellingZeroStockRunner.js — xem lib/reportFactsHelpers.js.
//
// Siêu thị có nhiều mã kho (bản 14.97, người dùng chốt 25/12/2026, giống ASM): cộng tồn các kho rồi mới so với ngưỡng, mỗi mã hàng 1 dòng/siêu
// thị. Trước đó xét từng kho nên kho chính còn 60, kho phụ 0 thì vẫn cảnh báo.
//
// Phạm vi dữ liệu theo siêu thị (bản 8.51, filterValues.__storeScope do
// SERVER tự gắn) — lọc NGAY TỪ DANH SÁCH NGƯỠNG theo MaDiem (khớp đúng cấp
// lưu trong etl.StockAlertThresholds, không cần quy đổi qua STK_ID trước
// như lib/stockThresholdRunner.js).
//
// DefinitionJson bắt buộc: { stockDomain, salesDomain }. Tuỳ chọn:
// dataSourceId.
// filterValues: { branches: [STK_ID,...] (rỗng = tất cả; chọn 1 kho thì ra siêu thị có kho đó, tồn vẫn cộng đủ các kho) }.
const { getPool } = require('../db');
const { getPoolForDataSource } = require('./dataSourcePool');
const {
  todayUTC, daysAgoUTC, loadLatestMeasureBefore, loadSumOnDate, loadLatestDimensionsForDomain
} = require('./reportFactsHelpers');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { loadStockAlertThresholds } = require('./stockAlertThresholds');
const { sumStockByStore } = require('./storeStock');
const { loadClosedStkIds } = require('./closedStores');
const { describeFreshness } = require('./dataFreshness');
const { assignSttIfPresent } = require('./reportCellFormat');
const { fetchSupplierInfoByMaHang } = require('./supplierLookup');

async function resolvePool(definition) {
  if (definition.dataSourceId) return getPoolForDataSource(definition.dataSourceId);
  return getPool('DWH');
}

function describeColumns() {
  return [
    // stt (bản 9.44, theo yêu cầu người dùng) — gán giá trị SAU bằng
    // assignSttIfPresent (xem cuối runStockAlertReport).
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maKho', label: 'Mã kho', width: 0.8 },
    { key: 'tenKho', label: 'Tên kho', width: 1.6 },
    { key: 'maDiem', label: 'Siêu thị (Mã điểm)', width: 0.9 },
    { key: 'maHang', label: 'Mã hàng', width: 0.8 },
    { key: 'tenHang', label: 'Tên hàng', width: 1.6 },
    { key: 'nhaCungCap', label: 'Nhà cung cấp', width: 1.2 },
    { key: 'tonKho', label: 'Tồn kho', width: 0.8 },
    { key: 'nguongCanhBao', label: 'Ngưỡng cảnh báo', width: 0.9 }
  ];
}

async function runStockAlertReport(definition, filterValues = {}) {
  if (!definition.stockDomain || !definition.salesDomain) {
    throw new Error('Báo cáo thiếu cấu hình stockDomain/salesDomain (stockAlert)');
  }
  const storeScope = filterValues.__storeScope;
  const branchFilter = Array.isArray(filterValues.branches) ? filterValues.branches.filter(Boolean).map(v => String(v).trim()) : []; // giá trị ô chọn có thể kèm dấu cách ở cuối

  // Bước 1 — nạp ngưỡng đã khai, lọc theo phạm vi siêu thị NGAY Ở CẤP MaDiem
  // (trước khi quy đổi STK_ID, khác stockThresholdRunner).
  let thresholdRows = await loadStockAlertThresholds();
  if (storeScope) {
    const scopeSet = new Set(storeScope);
    thresholdRows = thresholdRows.filter(r => scopeSet.has(r.maDiem));
  }
  if (!thresholdRows.length) return { columns: describeColumns(), rows: [] };

  // Bước 2 — quy đổi MaDiem -> (các) STK_ID thật, dựng lookup
  // "STK_ID|MaHang" -> dòng ngưỡng (1 MaDiem có thể khớp NHIỀU STK_ID nếu
  // siêu thị đó gộp nhiều kho ảo — hiếm nhưng không loại trừ, xem
  // lib/diemStkMapping.js).
  const diemMapping = await loadDiemStkMapping();
  const today = todayUTC();
  const closedStkIds = await loadClosedStkIds(today);
  const thresholdByStkAndHang = new Map();
  const maDiemByStk = new Map();
  for (const t of thresholdRows) {
    const info = diemMapping.get(t.maDiem);
    if (info && String(info.loaiChuoi || '').toUpperCase() === 'KHO') continue; // Kho không tính
    if (!info) continue; // MaDiem chưa khai ở "Ánh xạ Điểm - STK_ID" -> bỏ qua, không phải lỗi
    const stkIds = info.maStkMoi.filter(stk => !closedStkIds.has(stk)); // cửa hàng đã đóng cửa không tính
    if (branchFilter.length && !stkIds.some(stk => branchFilter.includes(stk))) continue;
    for (const stk of stkIds) {
      thresholdByStkAndHang.set(`${stk}|${t.maHang}`, t);
      maDiemByStk.set(stk, t.maDiem);
    }
  }
  if (!thresholdByStkAndHang.size) return { columns: describeColumns(), rows: [] };

  // Bước 3 — quét toàn bộ domain tồn kho, giữ lại đúng cặp (kho, mã hàng)
  // CÓ khai ngưỡng ở bước 2. Giới hạn 35 ngày gần nhất (bản 9.83, xem chú
  // thích đầy đủ ở loadLatestDimensionsForDomain()) — domain tồn kho giữ
  // lịch sử hàng triệu dòng, quét không giới hạn ngày từng gây Timeout/
  // cạn connection pool.
  const pool = await resolvePool(definition);
  const stockDims = await loadLatestDimensionsForDomain(pool, definition.stockDomain, ['MaChiNhanh', 'TenChiNhanh', 'MaHangHienThi', 'TenHang'], daysAgoUTC(35));
  const candidates = [];
  for (const [entityCode, info] of stockDims) {
    const d = info.dimensions;
    if (!d.MaChiNhanh || !d.MaHangHienThi) continue;
    const threshold = thresholdByStkAndHang.get(`${d.MaChiNhanh}|${d.MaHangHienThi}`);
    if (!threshold) continue;
    candidates.push({ entityCode, ...d, threshold });
  }
  if (!candidates.length) {
    const { label, warnings } = await describeFreshness(pool, [definition.stockDomain, definition.salesDomain], 'Tồn kho'); // trống vì đồng bộ đứt lâu thì phải báo
    return { columns: describeColumns(), rows: [], warnings, periodLabel: label };
  }
  const entityCodes = candidates.map(c => c.entityCode);

  // Bước 4 — Y HỆT công thức đã chốt ở topSellingZeroStockRunner.js.
  // nhaCungCap (bản 12.99, theo yêu cầu người dùng — "tự động điền từ danh
  // mục NCC thật thay vì gõ tay") — tra qua lib/supplierLookup.js (domain
  // `nhaphang_sku_nganhhang`, vốn có sẵn SUPP_ID/SUPP_NAME_U qua JOIN
  // dbo.SUPPLIER trong VIEW nguồn, xem chú thích đầy đủ ở đó) — KHÔNG còn
  // phụ thuộc cột NhaCungCap admin tự gõ tay trong etl.StockAlertThresholds
  // (dễ gõ sai/không khớp tên NCC thật, vi phạm đúng tinh thần quy định
  // "Tên hiển thị PHẢI lấy từ đúng bảng danh mục nguồn" ở CLAUDE.md).
  // .catch() riêng cho tra NCC (KHÔNG để chung Promise.all không bắt lỗi)
  // — đây là thông tin THAM KHẢO THÊM, lỗi/timeout ở đúng truy vấn này
  // (vd domain nhập hàng tạm thời chậm) KHÔNG được làm sập CẢ báo cáo —
  // sập về Map rỗng, cột "Nhà cung cấp" rơi về giá trị admin tự khai (nếu
  // có) hoặc để trống, các cột còn lại (tồn kho/ngưỡng) vẫn hiện đúng.
  const [yesterdayStockByEntity, todaySalesByEntity, supplierByMaHang, freshness] = await Promise.all([
    loadLatestMeasureBefore(pool, definition.stockDomain, entityCodes, 'SoLuongTon', today),
    loadSumOnDate(pool, definition.salesDomain, entityCodes, 'SoLuongBan', today),
    fetchSupplierInfoByMaHang(pool, [...new Set(candidates.map(c => c.MaHangHienThi))]).catch(() => new Map()),
    describeFreshness(pool, [definition.stockDomain, definition.salesDomain], 'Tồn kho')
  ]);

  const rows = [];
  const stores = sumStockByStore({
    candidates, yesterdayStockByEntity, todaySalesByEntity,
    storeOf: (stk) => ({ key: maDiemByStk.get(stk), name: (diemMapping.get(maDiemByStk.get(stk)) || {}).tenSieuThi })
  });
  for (const { first: c, maKho, tenKho, tonKho } of stores) {
    if (!(tonKho < c.threshold.nguongCanhBao)) continue;

    rows.push({
      maKho,
      tenKho,
      maDiem: maDiemByStk.get(c.MaChiNhanh) || c.threshold.maDiem,
      maHang: c.MaHangHienThi,
      tenHang: c.threshold.tenHang || c.TenHang,
      // Ưu tiên tra cứu THẬT (dữ liệu nhập hàng gần nhất) — chỉ dùng lại
      // giá trị admin tự gõ (nếu có) khi mã hàng CHƯA nhập hàng trong 2
      // năm gần nhất (xem SUPPLIER_LOOKBACK_DAYS ở lib/supplierLookup.js),
      // tránh hiện trống hẳn với mã hàng quá cũ không còn lịch sử nhập.
      nhaCungCap: (supplierByMaHang.get(String(c.MaHangHienThi || '').trim()) || {}).tenNcc || c.threshold.nhaCungCap || null,
      tonKho,
      nguongCanhBao: c.threshold.nguongCanhBao
    });
  }

  const columns = describeColumns();
  assignSttIfPresent(rows, columns);
  return { columns, rows, warnings: freshness.warnings, periodLabel: freshness.label };
}

module.exports = { runStockAlertReport };
