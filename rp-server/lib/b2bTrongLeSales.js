// lib/b2bTrongLeSales.js — Doanh thu và lãi gộp "B2B trong bán lẻ" theo mã kho, mã hàng, ngày (bản 18.0). Cùng điều kiện với các báo cáo MTD vận hành:
// mã hàng khai ở "Chỉ tiêu Doanh thu MTD theo kế hoạch + B2B trong lẻ", chỉ tính bill có giá trị mã đó lớn hơn "Giá trị điều kiện"
// (lib/doanhThuMtdKeHoachRunner.js:fetchB2BTrongLeByMaDiem). Khác 1 điểm: tính cả mã kho cũ của siêu thị, vì 4 báo cáo ngành hàng cũng tính.
const { fetchAllReportRows } = require('./compositeReportRunner');
const { dedupeReportRows, eventDateKey } = require('./reportFactsHelpers');
const { loadB2BTrongLeSkus, matchesScope, getLastLoadError } = require('./b2bTrongLeSkus');

const B2B_DOMAIN = 'donhang_sku_caogiatri';
const text = (v) => String(v ?? '').trim();

/**
 * Các khoá có thể có của dòng doanh thu theo mã hàng ứng với 1 đơn B2B. VIEW ghép khoá từ cột CHAR chưa cắt khoảng trắng ("10011       _2900..."), nên khoá
 * gốc phải lấy từ phần đầu EntityCode của chính đơn B2B (cùng 2 cột STK_ID, SKU_ID); tự ghép từ mã đã cắt thì không khớp.
 */
function saleEntities(entityCode, stk, skuId) {
  const parts = String(entityCode ?? '').split('_');
  const clean = `${stk}_${skuId}`;
  const raw = `${parts[0]}_${text(parts[1])}`;
  return raw !== clean && raw.replace(/\s+/g, '') === clean ? [raw, clean] : [clean];
}

/** Mã kho -> khoá siêu thị trong mapping. Mã kho cũ chỉ lấy khi chưa giao cho siêu thị khác. */
function storeOfStk(mapping) {
  const out = new Map();
  for (const [key, info] of mapping) for (const stk of info.maStkMoi) out.set(stk, key);
  for (const [key, info] of mapping) for (const stk of info.maStkCu) if (!out.has(stk)) out.set(stk, key);
  return out;
}

/**
 * Trả { sales, error }. sales: [{ stk, skuId, maHang, khoa, ngay, dt, lg }], khoa: xem saleEntities(), lg = null khi đơn được đồng bộ trước bản 18.0 (chưa có lãi gộp).
 * stores: kết quả loadRevenueStores(). isExcludedStk: mã kho không tính (Kho, đã đóng cửa, ngoài quyền xem).
 */
async function loadB2BSales(pool, range, stores, isExcludedStk = () => false) {
  const skus = await loadB2BTrongLeSkus();
  if (!skus.size) return { sales: [], error: getLastLoadError() };
  const rows = dedupeReportRows(await fetchAllReportRows(pool, { domain: B2B_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }));
  const owner = storeOfStk(stores.mapping);
  const sales = [];
  for (const { entityCode, dimensions = {}, measures = {}, eventDate } of rows) {
    const stk = text(dimensions.STK_ID);
    const skuId = text(dimensions.MaHang);
    const maHang = text(dimensions.MaHangHienThi) || skuId;
    const sku = skus.get(maHang);
    if (!sku || !owner.has(stk) || isExcludedStk(stk) || !matchesScope(sku, stores.maDiemOf(owner.get(stk)))) continue;
    if ((measures.AmountSoNguong || 0) <= sku.nguongGiaTri) continue;
    sales.push({
      stk, skuId, maHang, khoa: saleEntities(entityCode, stk, skuId), ngay: eventDateKey(eventDate),
      dt: measures.GiaTriDonHang || 0, lg: typeof measures.LaiGop === 'number' ? measures.LaiGop : null
    });
  }
  return { sales, error: null };
}

const EMPTY = { dt: 0, lg: 0, thieu: 0 };
/** Cộng các đơn trong khoảng ngày theo khoá. Trả Map khoá -> { dt, lg, thieu }, thieu > 0: có đơn chưa có lãi gộp. */
function sumB2B(sales, range, keyOf) {
  const out = new Map();
  if (!range) return out;
  for (const s of sales) {
    if (s.ngay < range.from || s.ngay > range.to) continue;
    const key = keyOf(s);
    if (key === null || key === undefined) continue;
    const sum = out.get(key) || { ...EMPTY };
    sum.dt += s.dt;
    sum.lg += s.lg || 0;
    if (s.lg === null) sum.thieu += 1;
    out.set(key, sum);
  }
  return out;
}

const b2bLoadWarning = (error) => (error
  ? `Không đọc được danh sách mã hàng B2B trong bán lẻ (${error.message}) nên cột B2B đang bằng 0 và "Bán lẻ" chưa được trừ. Báo IT.` : null);
const THIEU_LAI_GOP_NOTE = 'Có đơn B2B trong bán lẻ chưa đồng bộ lãi gộp nên lãi gộp Bán lẻ và B2B để trống ở các dòng đó và ở dòng tổng. Báo IT chạy lại job "Đơn hàng SKU giá trị cao" cho khoảng ngày này.';

module.exports = { storeOfStk, loadB2BSales, sumB2B, b2bLoadWarning, THIEU_LAI_GOP_NOTE };
