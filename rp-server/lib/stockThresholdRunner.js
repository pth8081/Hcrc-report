// lib/stockThresholdRunner.js — SourceType='stockThreshold': báo cáo "Tồn
// kho theo ngưỡng" (bản 8.68, theo yêu cầu người dùng) — KHÁC 2 báo cáo tồn
// kho=0 đã có (lib/topSellingZeroStockRunner.js/lib/coreZeroStockRunner.js,
// ngưỡng CỐ ĐỊNH = 0, không đổi được) — người xem TỰ CHỌN chiều lọc (tồn
// DƯỚI hay TRÊN 1 mức) VÀ tự nhập mức đó ngay trên bộ lọc (filter kind mới
// 'thresholdNumber', xem rp-user/src/components/FilterForm.jsx), không cần
// sửa DefinitionJson/deploy lại mỗi lần đổi mức muốn xem.
//
// Công thức tồn kho ước tính hôm nay DÙNG LẠI NGUYÊN VẸN công thức đã chốt
// ở lib/topSellingZeroStockRunner.js (qua lib/reportFactsHelpers.js):
//   Tồn ước tính hôm nay = Tồn cuối kỳ NGÀY HÔM QUA (dòng gần nhất TRƯỚC
//   hôm nay trong stockDomain) − Số lượng bán HÔM NAY, KHÔNG cộng lại hàng
//   nhập trong ngày.
//
// Phạm vi dữ liệu theo siêu thị (bản 8.51, filterValues.__storeScope do
// SERVER tự gắn — xem routes/reports.js) — null = "Toàn bộ" (HO), mảng
// MaDiem = CHỈ các siêu thị đó — tự lọc TRỰC TIẾP theo MaChiNhanh (STK_ID),
// KHÁC lib/compositeReportRunner.js (báo cáo đó remap theo mã Điểm trước
// khi lọc) — xem lib/diemStkMapping.js:resolveStoreScopeStkIds().
//
// Siêu thị có nhiều mã kho (bản 14.97, người dùng chốt 25/12/2026, giống ASM): cộng tồn các kho rồi mới so với mức, mỗi mã hàng 1 dòng/siêu thị
// (xem lib/storeStock.js). Kho chưa khai ở "Ánh xạ Điểm - STK_ID" thì vẫn đứng riêng.
//
// DefinitionJson bắt buộc: { stockDomain, salesDomain }. Tuỳ chọn:
// dataSourceId.
// filterValues: { threshold: {mode:'below'|'above', value:number} (mặc
// định {mode:'below', value:1} — tương đương "không còn hàng", khớp hành
// vi ngưỡng=0 của 2 báo cáo tồn=0 cũ), branches: [STK_ID,...] (rỗng = tất
// cả, vẫn phải khớp phạm vi __storeScope nếu có) }.
const { getPool } = require('../db');
const { getPoolForDataSource } = require('./dataSourcePool');
const {
  todayUTC, daysAgoUTC, loadLatestMeasureBefore, loadLatestMeasureWithDate, loadSumOnDate, loadLatestDimensionsForDomain
} = require('./reportFactsHelpers');
const { resolveStoreScopeStkIds, loadKhoStkIds, loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { sumStockByStore } = require('./storeStock');
const { loadClosedStkIds } = require('./closedStores');
const { describeFreshness } = require('./dataFreshness');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');

async function resolvePool(definition) {
  if (definition.dataSourceId) return getPoolForDataSource(definition.dataSourceId);
  return getPool('DWH');
}

function describeColumns() {
  return [
    // stt (bản 9.44, theo yêu cầu người dùng) — gán giá trị SAU bằng
    // assignSttIfPresent (xem cuối runStockThresholdReport).
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maKho', label: 'Mã kho', width: 0.8 },
    { key: 'tenKho', label: 'Tên kho', width: 1.6 },
    { key: 'maHang', label: 'Mã hàng', width: 0.8 },
    { key: 'tenHang', label: 'Tên hàng', width: 1.6 },
    { key: 'tonKho', label: 'Tồn kho', width: 0.8 },
    { key: 'ngayBanCuoi', label: 'Ngày bán cuối', width: 1 }
  ];
}

function formatDateOnly(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

function resolveThreshold(filterValues) {
  const raw = filterValues.threshold;
  const mode = raw?.mode === 'above' ? 'above' : 'below';
  const value = Number.isFinite(Number(raw?.value)) ? Number(raw.value) : 1;
  return { mode, value };
}

// pagination (bản 11.30, theo yêu cầu người dùng — audit hiệu năng báo
// cáo: ngưỡng rộng có thể quét ra gần hết danh mục × chi nhánh, không
// giới hạn trên — báo cáo PHẲNG, AN TOÀN để cắt hiển thị đơn giản, xem
// applyDisplayCap() ở lib/reportCellFormat.js) — CHỈ cắt khi gọi từ /run.
async function runStockThresholdReport(definition, filterValues = {}, pagination) {
  if (!definition.stockDomain || !definition.salesDomain) {
    throw new Error('Báo cáo thiếu cấu hình stockDomain/salesDomain (stockThreshold)');
  }
  const pool = await resolvePool(definition);
  const today = todayUTC();
  const threshold = resolveThreshold(filterValues);
  const branchFilter = Array.isArray(filterValues.branches) ? filterValues.branches.filter(Boolean).map(v => String(v).trim()) : []; // giá trị ô chọn có thể kèm dấu cách ở cuối
  const scopeStkIds = await resolveStoreScopeStkIds(filterValues.__storeScope);
  if (scopeStkIds && !scopeStkIds.size) return { columns: describeColumns(), rows: [] };

  // Quét toàn bộ (kho, mã hàng) đang có dữ liệu tồn kho, giữ lại đúng dòng
  // khớp phạm vi siêu thị (nếu có) VÀ bộ lọc "Chi nhánh" (nếu có chọn).
  // Giới hạn 35 ngày gần nhất (bản 9.83, xem chú thích đầy đủ ở
  // loadLatestDimensionsForDomain()) — domain tồn kho giữ lịch sử hàng
  // triệu dòng, quét không giới hạn ngày từng gây Timeout/cạn connection
  // pool.
  const stockDims = await loadLatestDimensionsForDomain(pool, definition.stockDomain, ['MaChiNhanh', 'TenChiNhanh', 'MaHangHienThi', 'TenHang'], daysAgoUTC(35));
  const excludedStkIds = new Set([...await loadKhoStkIds(), ...await loadClosedStkIds(today)]);
  const stkLookup = buildStkIdLookup(await loadDiemStkMapping());
  const storeOf = (stk) => { const info = stkLookup.get(stk); return { key: info ? info.maDiem : `kho ${stk}`, name: info && info.tenSieuThi }; };
  const wantedStores = new Set(branchFilter.map(stk => storeOf(stk).key)); // chọn 1 kho vẫn cộng đủ các kho của siêu thị đó
  const candidates = [];
  for (const [entityCode, info] of stockDims) {
    const d = info.dimensions;
    if (!d.MaChiNhanh || excludedStkIds.has(String(d.MaChiNhanh).trim())) continue; // Kho và cửa hàng đã đóng cửa không tính
    if (scopeStkIds && !scopeStkIds.has(d.MaChiNhanh)) continue;
    if (wantedStores.size && !wantedStores.has(storeOf(d.MaChiNhanh).key)) continue;
    candidates.push({ entityCode, ...d });
  }
  if (!candidates.length) {
    const { label, warnings } = await describeFreshness(pool, [definition.stockDomain, definition.salesDomain], 'Tồn kho'); // trống vì đồng bộ đứt lâu thì phải báo
    return { columns: describeColumns(), rows: [], warnings, periodLabel: label };
  }
  const entityCodes = candidates.map(c => c.entityCode);

  const [yesterdayStockByEntity, todaySalesByEntity, lastSaleByEntity, freshness] = await Promise.all([
    loadLatestMeasureBefore(pool, definition.stockDomain, entityCodes, 'SoLuongTon', today),
    loadSumOnDate(pool, definition.salesDomain, entityCodes, 'SoLuongBan', today),
    loadLatestMeasureWithDate(pool, definition.salesDomain, entityCodes, 'SoLuongBan'),
    describeFreshness(pool, [definition.stockDomain, definition.salesDomain], 'Tồn kho')
  ]);

  const rows = [];
  for (const { first: c, entityCodes: storeEntityCodes, maKho, tenKho, tonKho } of sumStockByStore({ candidates, yesterdayStockByEntity, todaySalesByEntity, storeOf })) {
    if (threshold.mode === 'below' && !(tonKho < threshold.value)) continue;
    if (threshold.mode === 'above' && !(tonKho > threshold.value)) continue;

    const lastSaleDate = storeEntityCodes.map(e => (lastSaleByEntity.get(e) || {}).eventDate).filter(Boolean).sort((a, b) => b - a)[0];
    rows.push({
      maKho,
      tenKho,
      maHang: c.MaHangHienThi,
      tenHang: c.TenHang,
      tonKho,
      ngayBanCuoi: lastSaleDate ? formatDateOnly(lastSaleDate) : null
    });
  }

  const columns = describeColumns();
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination);
  assignSttIfPresent(cappedRows, columns);
  return { columns, rows: cappedRows, warnings: [...freshness.warnings, ...(warnings || [])], periodLabel: freshness.label };
}

module.exports = { runStockThresholdReport };
