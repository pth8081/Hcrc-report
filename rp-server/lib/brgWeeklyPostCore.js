// lib/brgWeeklyPostCore.js — Lõi dùng CHUNG cho mọi "view"/báo cáo của
// "BRG Weekly Post" (Báo cáo 3 MKT, bản 11.24) — ghép "dữ liệu gốc" của 1
// chiến dịch khuyến mãi (dwh.PromoCampaigns/PromoCampaignSkus/
// PromoCampaignStoreWeights — admin tự upload, xem etl/lib/promoCampaignImport.js)
// VỚI số liệu THỰC TẾ đọc từ 2 domain ĐÃ CÓ SẴN:
//   - `doanhthu_sku_nganhhang` (bán hàng, 1 dòng/(STK_ID, SKU_ID, ngày)) —
//     xem "bc-doanh-thu-sku-nganhhang.md". Join theo MaHang (SKU_ID đầy
//     đủ, dimension `MaHang` của domain đó).
//   - `tonkho_chitiet_sku` (tồn kho, 1 dòng/(STK_ID, SKU_ID, ngày đồng
//     bộ)) — xem "bc-ton-kho-chi-tiet.md". Join theo `MaHangHienThi` (mã
//     hiển thị 6 số — domain này KHÔNG có dimension SKU_ID đầy đủ) VÀ
//     `MaChiNhanh` (= STK_ID) — LẤY ĐÚNG NGÀY ĐỒNG BỘ GẦN NHẤT (MAX
//     EventDate toàn domain, mirror ý "Tồn kho: 17h00 - ngày X" trong file
//     mẫu — 1 mốc giờ CHUNG cho mọi siêu thị, không phải watermark riêng
//     từng dòng).
//
// SỬA bản 11.65 (theo yêu cầu người dùng — "các mẫu báo cáo của
// marketing loại trừ bán buôn đi, chỉ để bán lẻ thôi") — "Số lượng"/
// "Doanh thu" thực tế giờ dùng ĐÚNG số BÁN LẺ (measures SoLuongBanLe/
// DoanhThuBanLe của domain doanhthu_sku_nganhhang — VIEW nguồn mới thêm
// SoLuongBanLe ở bản này, mirror cách tách DoanhThuBanLe đã có từ trước,
// xem "Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng (DSMART16 trung
// tâm).sql"), ĐỒNG BỘ với quy ước "loại trừ bán buôn" đã áp cho 2 báo
// cáo "theo tuần" (domain `doanhthu_the_chinhanh`) — cả 3 báo cáo MKT
// giờ CÙNG quy ước. TRƯỚC bản này dùng tạm số GỘP CHUNG bán lẻ+bán buôn
// (SoLuongBan/DoanhThu) vì domain CHỈ tách được DOANH THU, chưa tách
// được SỐ LƯỢNG.
//
// Mã Điểm/Siêu thị: domain `doanhthu_sku_nganhhang`/`tonkho_chitiet_sku`
// khoá theo STK_ID/MaChiNhanh THÔ — dịch sang mã Điểm chuẩn qua
// lib/diemStkMapping.js (CÙNG 1 cơ chế dùng khắp hệ thống), KHÔNG tự suy
// tên/nhóm trực tiếp từ VIEW nguồn (đúng quy ước bắt buộc CLAUDE.md).
const { sql, getPool } = require('../db');
const { loadDiemStkMapping, remapRowsToDiem, buildBuIdLookup } = require('./diemStkMapping');
const { loadStoreScope, scopedMapping } = require('./storeScope');
const { fetchAllReportRows, aggregateDailyRowsByEntity } = require('./compositeReportRunner');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');
const { loadSnapshotDays } = require('./snapshotDay');
const { revenueDaysOf, hasRevenueOn } = require('./closedStores');
// fetchSupplierInfoByMaHang (bản mới, 21/12/2026) — tra Mã NCC/Tên NCC
// THẬT theo mã hàng, DÙNG CHUNG với Forecast Post/stockAlertRunner
// (xem lib/supplierLookup.js) — KHÔNG viết lại logic/VIEW mới, theo
// yêu cầu người dùng "Weekly Post cũng tự lấy Mã NCC/Tên NCC từ hệ
// thống, không bắt admin điền trong file".
const { fetchSupplierInfoByMaHang, SUPPLIER_LOOKBACK_DAYS } = require('./supplierLookup');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const STOCK_DOMAIN = 'tonkho_chitiet_sku';
// STORE_REVENUE_DOMAIN/TRANSACTION_DOMAIN (bản 11.42, theo yêu cầu người
// dùng — đối chiếu file mẫu gốc phát hiện "Theo siêu thị" còn thiếu 3 cột
// "Số lượng Bill bán lẻ"/"Tổng doanh thu bán lẻ thực tế"/"Tỷ trọng DS KM/
// Tổng DS bán lẻ" so với sheet "By Store" gốc — đây là số liệu CẢ SIÊU
// THỊ (mọi mặt hàng, không riêng SKU khuyến mãi), ĐÃ CÓ SẴN domain dùng
// chung với báo cáo "Doanh thu tổng hợp HCRC" (xem
// lib/doanhThuTongHopHcrcRunner.js) — tái dùng NGUYÊN, không viết lại.
const STORE_REVENUE_DOMAIN = 'doanhthu_chinhanh'; // khoá STK_ID trực tiếp (entityCode), measure 'doanhThuBanLe' (bản 11.68 — KHÔNG dùng 'doanhThu', gộp cả bán buôn).
const TRANSACTION_DOMAIN = 'giaodich_chinhanh'; // khoá BU_ID trực tiếp (entityCode, KHÁC STK_ID — 1 mã Điểm = ĐÚNG 1 BU_ID), measure 'SoGiaoDichBanLe' (bản 11.68 — KHÔNG dùng 'SoGiaoDich', gộp cả bán buôn).

// SỬA bản 14.27 (theo yêu cầu người dùng — "báo cáo weekly post theo
// ngày bắt đầu và ngày kết thúc nhập theo chiến dịch giống push sale") —
// TRƯỚC ĐÂY còn SELECT `DataUpdatedThrough` (cột "Cập nhật số liệu tới"
// ở etl-admin) để GHI ĐÈ `periodTo` — chính cột này gây ra sự cố thật
// (chiến dịch "Happy New Year 2027" đặt DataUpdatedThrough=12/12/2026
// SỚM HƠN StartDate=16/12/2026, khiến khoảng [periodFrom,periodTo] RỖNG,
// "Doanh số thực tế" luôn = 0 không rõ lý do). Giờ KHÔNG còn đọc cột này
// nữa — mirror ĐÚNG Push Sale: luôn dùng period = [StartDate, MIN(hôm
// nay, EndDate)] (xem loadCampaignData() bên dưới) — không còn ô nào
// khác để ghi đè. Cột `DataUpdatedThrough` vẫn còn TRONG CSDL (không xoá
// để tránh ALTER TABLE không cần thiết) nhưng KHÔNG CÒN ĐỌC/GHI ở BẤT KỲ
// đâu trong code nữa (xem etl/routes/admin/promoCampaigns.js,
// etl-admin/src/pages/PromoCampaignsPage.jsx) — coi như CỘT CHẾT.
async function loadCampaign(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query(`
    SELECT Id, Name, StartDate, EndDate, IsActive
    FROM dwh.PromoCampaigns WHERE Id = @id
  `);
  if (!result.recordset.length) return null;
  const r = result.recordset[0];
  return {
    id: r.Id, name: r.Name, startDate: r.StartDate, endDate: r.EndDate,
    isActive: !!r.IsActive
  };
}

// SỬA bản 11.40 (theo yêu cầu người dùng — "đóng chiến dịch thì có xem
// báo cáo được không?") — TRƯỚC ĐÂY lọc `WHERE IsActive = 1`, nên chiến
// dịch ĐÃ ĐÓNG biến mất HẲN khỏi danh sách chọn ở bộ lọc báo cáo "BRG
// Weekly Post" — không ai xem/xuất lại được số liệu chiến dịch cũ nữa dù
// dữ liệu SKU/trọng số vẫn còn nguyên trong CSDL. Giờ liệt kê ĐỦ CẢ chiến
// dịch đã đóng (vẫn xem/xuất báo cáo được, CHỈ chặn sửa/nhập thêm dữ liệu
// ở etl-admin, xem etl/routes/admin/promoCampaigns.js) — trả thêm
// `isActive` để nơi gọi (routes/reports.js) tự đánh dấu "(Đã đóng)" trong
// nhãn hiển thị, phân biệt với chiến dịch đang chạy.
async function listCampaigns(pool) {
  const result = await pool.request().query(`
    SELECT Id, Name, StartDate, EndDate, IsActive FROM dwh.PromoCampaigns ORDER BY StartDate DESC
  `);
  return result.recordset.map(r => ({ id: r.Id, name: r.Name, startDate: r.StartDate, endDate: r.EndDate, isActive: !!r.IsActive }));
}

async function loadSkuMaster(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaHang, SkuCode, SkuName, DeptName, GiaBanLe, GiaKmMart, GiaKmMini, PromoNote,
      PercentKm, TaxRate, ApplyScope,
      SoLuongKeHoachMart, DoanhThuKeHoachMart, SoLuongKeHoachMini, DoanhThuKeHoachMini,
      SoLuongKeHoachTotal, DoanhThuKeHoachTotal
    FROM dwh.PromoCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, Id
  `);
  const spelling = new Map(); // "ab1" và "AB1" là cùng 1 mã, dùng 1 cách viết để gom dòng
  for (const r of result.recordset) if (!spelling.has(r.MaHang.toUpperCase())) spelling.set(r.MaHang.toUpperCase(), r.MaHang);
  return result.recordset.map(r => ({
    maHang: spelling.get(r.MaHang.toUpperCase()), skuCode: r.SkuCode, skuName: r.SkuName, deptName: r.DeptName,
    giaBanLe: r.GiaBanLe, giaKmMart: r.GiaKmMart, giaKmMini: r.GiaKmMini, promoNote: r.PromoNote,
    percentKm: r.PercentKm, taxRate: r.TaxRate, applyScope: r.ApplyScope,
    // soLuongKeHoachMart/... (bản 14.32) — chỉ tiêu RIÊNG Mart/MiniMart khi
    // SKU được GỘP từ 2 dòng "Áp dụng" khác nhau lúc nhập file (xem
    // etl/lib/promoCampaignImport.js:buildSkuRows()); null khi SKU KHÔNG
    // bị tách — allocateSkuTargetToStores() bên dưới dựa vào các cột này
    // (khác null) để biết có cần phân bổ 2 pool riêng hay không.
    soLuongKeHoachMart: r.SoLuongKeHoachMart, doanhThuKeHoachMart: r.DoanhThuKeHoachMart,
    soLuongKeHoachMini: r.SoLuongKeHoachMini, doanhThuKeHoachMini: r.DoanhThuKeHoachMini,
    soLuongKeHoachTotal: r.SoLuongKeHoachTotal || 0, doanhThuKeHoachTotal: r.DoanhThuKeHoachTotal || 0
  }));
}

// Map<MaDiem, weight> + tổng trọng số (CHIA chỉ tiêu cả chuỗi về từng
// siêu thị — xem dwh/schema.sql CREATE TABLE PromoCampaignStoreWeights).
async function loadStoreWeights(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaDiem, StoreWeight FROM dwh.PromoCampaignStoreWeights WHERE CampaignId = @campaignId
  `);
  const byMaDiem = new Map();
  let total = 0;
  for (const r of result.recordset) {
    byMaDiem.set(r.MaDiem, r.StoreWeight);
    total += r.StoreWeight;
  }
  return { byMaDiem, total };
}

// storeMatchesApplyScope(applyScope, maDiem, diemMapping) -> boolean
// (bản 14.26, SỬA LỖI THẬT — theo báo cáo người dùng, đối chiếu đúng file
// mẫu chiến dịch "K02T12Y26 Happy New Year 2027": SKU chỉ khai
// ApplyScope='Mart', trọng số siêu thị CŨNG chỉ khai mã Điểm loại MART,
// nhưng "Doanh thu thực tế"/"Tồn kho" của báo cáo VẪN cộng cả doanh thu/
// tồn kho của MiniMart bán ĐÚNG mã hàng đó — vì applyScope TRƯỚC ĐÂY CHỈ
// được áp dụng ở allocateSkuTargetToStores() (phân bổ CHỈ TIÊU), KHÔNG áp
// dụng khi cộng dồn THỰC TẾ bán hàng/tồn kho ở buildStoreRows()/
// buildDetailRows()/skuRows (loadCampaignData(), xem sumScopedSales()/
// sumScopedStock() bên dưới) — trích logic lọc DÙNG CHUNG cho đủ CẢ 4
// chỗ, đảm bảo 1 SKU khai "Mart" thì MỌI cột (chỉ tiêu, thực tế, tồn kho)
// đều CHỈ tính ở đúng loại siêu thị đó, không riêng chỉ tiêu. Đã rà soát
// Forecast Post (matchesChainTypeScope(), áp dụng cho CẢ lịch sử bán hàng
// dùng tính TB15 lẫn tồn kho) và Push Sale (stkIds truyền thẳng vào SQL
// fetchActuals()) — CẢ 2 báo cáo đó đã lọc đúng từ đầu, KHÔNG dính lỗi
// này, chỉ Weekly Post bị sót.
function storeMatchesApplyScope(applyScope, maDiem, diemMapping) {
  const info = diemMapping.get(maDiem);
  const loaiChuoi = info && info.loaiChuoi;
  // LOẠI TRỪ Kho VÔ ĐIỀU KIỆN (bản 14.32, SỬA LỖI THẬT phát hiện qua
  // /code-review — theo CLAUDE.md "Mọi báo cáo PHẢI LOẠI TRỪ Kho — chỉ
  // tính Mart/Minimart", TRỪ ĐÚNG "Báo cáo tổng hợp doanh thu siêu thị"
  // KHÔNG phải báo cáo này) — TRƯỚC ĐÂY `applyScope === 'All'` LUÔN trả
  // `true` cho MỌI mã Điểm, kể cả Kho (chỉ `Mart`/`MiniMart` tình cờ loại
  // được Kho vì Kho không khớp 2 giá trị đó) — lỗi CŨ, có từ trước bản
  // 14.32, nhưng bản 14.32 (GỘP 2 dòng Mart+MiniMart thành
  // `ApplyScope='All'`) khiến lỗi này DỄ GẶP HƠN HẲN (trước đây 1 SKU chỉ
  // khai đúng Mart/MiniMart không dính lỗi, GỘP xong thành 'All' thì
  // dính) — kiểm tra NGAY ở đây, trước mọi nhánh khác, để chặn Kho CẢ 2
  // trường hợp cũ (SKU khai thẳng 'All') lẫn mới (SKU gộp từ 2 dòng).
  if (!info || loaiChuoi === 'KHO') return false; // !info: siêu thị đã khoá/không còn trong "Ánh xạ Điểm"
  if (applyScope === 'All' || !applyScope) return true;
  if (applyScope === 'Mart') return loaiChuoi === 'MART';
  if (applyScope === 'MiniMart') return loaiChuoi === 'MINIMART';
  return true;
}

// resolveStoreValuationPrice(sku, maDiem, diemMapping) -> số (bản 14.32,
// SỬA LỖI THẬT phát hiện qua /code-review ngay sau khi thêm SKU tách
// Mart/MiniMart) — TRƯỚC ĐÂY (buildStoreRows()/buildDetailRows()) LUÔN
// dùng `sku.giaKmMart ?? sku.giaBanLe` để tính "Giá trị tồn" cho MỌI siêu
// thị, kể cả MiniMart — vô hại khi 1 SKU CHỈ áp dụng 1 phạm vi (GiaKmMart
// thường để trống cho SKU chỉ áp dụng MiniMart, rơi về GiaBanLe), nhưng
// SAI THẬT khi 1 SKU GỘP Mart+MiniMart (ApplyScope='All' sau merge, CẢ 2
// GiaKmMart/GiaKmMini đều có giá trị riêng — xem
// etl/lib/promoCampaignImport.js:buildSkuRows()) — tồn kho ở siêu thị
// MiniMart bị định giá NHẦM theo giá khuyến mại MART. Hàm này dùng ĐÚNG
// giá theo LOẠI CHUỖI của từng siêu thị: MiniMart ưu tiên GiaKmMini (rơi
// về GiaKmMart/GiaBanLe nếu SKU không tách GiaKmMini riêng), còn lại
// (Mart hoặc không xác định) dùng GiaKmMart/GiaBanLe như cũ.
//
// KHÔNG áp dụng cho `skuRows` (sheet "Ma hang", TỔNG CẢ CHUỖI, xem
// loadCampaignData()) — tổng cả chuỗi CỐ Ý dùng GiaKmMart (đã dò khớp
// ĐÚNG số liệu mẫu thật, xem chú thích tại chỗ tính skuRows.giaTriTon) —
// chỉ 2 chỗ tính "Theo siêu thị" (buildStoreRows()/buildDetailRows()) mới
// cần phân biệt giá theo ĐÚNG loại chuỗi của từng siêu thị.
function resolveStoreValuationPrice(sku, maDiem, diemMapping) {
  const info = diemMapping.get(maDiem);
  const loaiChuoi = info && info.loaiChuoi;
  if (loaiChuoi === 'MINIMART') {
    return (sku.giaKmMini ?? sku.giaKmMart ?? sku.giaBanLe) || 0;
  }
  return (sku.giaKmMart ?? sku.giaBanLe) || 0;
}

// allocateScopedPart(out, scope, soLuongKeHoach, doanhThuKeHoach,
// storeWeights, diemMapping) — phân bổ pro-rata 1 PHẦN chỉ tiêu (Mart
// HOẶC MiniMart) vào ĐÚNG các siêu thị thuộc `scope` đó ('Mart'/
// 'MiniMart', KHÔNG bao giờ 'All' ở đây), ghi thẳng vào Map `out` (bản
// 14.32, tách ra từ allocateSkuTargetToStores() để dùng lại 2 lần cho SKU
// bị split — Mart/MiniMart là 2 tập siêu thị RỜI NHAU theo LoaiChuoi, nên
// ghi vào CÙNG 1 Map không va chạm khoá).
function allocateScopedPart(out, scope, soLuongKeHoach, doanhThuKeHoach, storeWeights, diemMapping) {
  const eligible = [...storeWeights.byMaDiem.entries()].filter(([maDiem]) =>
    storeMatchesApplyScope(scope, maDiem, diemMapping));
  const eligibleTotal = eligible.reduce((s, [, w]) => s + w, 0);
  if (!eligibleTotal) return;
  for (const [maDiem, weight] of eligible) {
    const ratio = weight / eligibleTotal;
    out.set(maDiem, {
      soLuongKeHoach: (soLuongKeHoach || 0) * ratio,
      doanhThuKeHoach: (doanhThuKeHoach || 0) * ratio
    });
  }
}

// Tỉ lệ siêu thị X = StoreWeight(X) / TỔNG trọng số các siêu thị CÓ ÁP
// DỤNG SKU này (storeMatchesApplyScope() loại hẳn siêu thị khác loại khỏi
// "tổng" trước khi chia, KHÔNG phải chia đều cho MỌI siêu thị rồi để siêu
// thị không áp dụng ra số dương vô lý) — áp tỉ lệ đó lên
// SoLuongKeHoachTotal/DoanhThuKeHoachTotal của SKU -> chỉ tiêu RIÊNG của
// từng siêu thị. Trả Map<MaDiem, {soLuongKeHoach, doanhThuKeHoach}>.
//
// SKU TÁCH Mart/MiniMart (bản 14.32 — soLuongKeHoachMart/... khác NULL,
// xem loadSkuMaster()): chỉ tiêu Mart và chỉ tiêu MiniMart là 2 CHỈ TIÊU
// RIÊNG, KHÔNG được gộp vào 1 pool rồi chia theo trọng số chung (sẽ sai —
// vd Mart 829 cái chia lẫn cho cả MiniMart) — phân bổ qua
// allocateScopedPart() HAI LẦN, mỗi lần CHỈ trong đúng phạm vi siêu thị
// của phần đó (ApplyScope lúc này luôn là 'All' nên applyScope của SKU
// không dùng để lọc ở nhánh này, dùng thẳng 'Mart'/'MiniMart').
function allocateSkuTargetToStores(sku, storeWeights, diemMapping) {
  const out = new Map();
  const isSplit = sku.soLuongKeHoachMart != null || sku.doanhThuKeHoachMart != null
    || sku.soLuongKeHoachMini != null || sku.doanhThuKeHoachMini != null;
  if (isSplit) {
    allocateScopedPart(out, 'Mart', sku.soLuongKeHoachMart, sku.doanhThuKeHoachMart, storeWeights, diemMapping);
    allocateScopedPart(out, 'MiniMart', sku.soLuongKeHoachMini, sku.doanhThuKeHoachMini, storeWeights, diemMapping);
    return out;
  }
  allocateScopedPart(out, sku.applyScope, sku.soLuongKeHoachTotal, sku.doanhThuKeHoachTotal, storeWeights, diemMapping);
  return out;
}

// sumScopedSales/sumScopedStock — tổng Doanh số/Tồn kho thực tế CẢ CHUỖI
// của 1 SKU, CÓ LỌC applyScope (xem storeMatchesApplyScope() ở trên) —
// THAY cho sales.byMaHangTotal/stock.byCodeTotal cũ (tổng nationwide,
// KHÔNG lọc applyScope — đã xoá bỏ 2 map đó, xem fetchActualSales()/
// fetchCurrentStock() bên dưới) — dùng cho `skuRows` (sheet "Ma hang").
function sumScopedSales(sku, sales, stkToMaDiem, diemMapping) {
  const storeMap = sales.byMaHangStore.get(sku.maHang);
  if (!storeMap) return { qty: 0, revenue: 0 };
  let qty = 0, revenue = 0;
  for (const [stkId, v] of storeMap) {
    const maDiem = stkToMaDiem.get(stkId);
    if (!maDiem) continue;
    if (!storeMatchesApplyScope(sku.applyScope, maDiem, diemMapping)) continue;
    qty += v.qty; revenue += v.revenue;
  }
  return { qty, revenue };
}

function sumScopedStock(sku, stock, stkToMaDiem, diemMapping) {
  if (!sku.skuCode) return 0;
  const storeMap = stock.byCodeStore.get(sku.skuCode);
  if (!storeMap) return 0;
  let qty = 0;
  for (const [maChiNhanh, q] of storeMap) {
    const maDiem = stkToMaDiem.get(maChiNhanh);
    if (!maDiem) continue;
    if (!storeMatchesApplyScope(sku.applyScope, maDiem, diemMapping)) continue;
    qty += q;
  }
  return qty;
}

// Dữ liệu theo TỪNG SIÊU THỊ (mã Điểm) — gộp CẢ 3 nguồn (thực tế bán
// hàng/tồn kho/chỉ tiêu đã phân bổ) qua TỪNG SKU rồi cộng dồn — dùng cho
// "By Store"/"Từng ST.CH"/mọi view theo siêu thị khác. KHÔNG gồm "Tổng
// doanh số bán lẻ thực tế"/"Số lượng Bill bán lẻ" CỦA CẢ SIÊU THỊ (mọi
// mặt hàng, không riêng SKU khuyến mãi) — file mẫu CÓ 2 cột đó nhưng cần
// đọc THÊM domain `doanhthu_chinhanh`/`giaodich_chinhanh` (tổng doanh thu/
// giao dịch CẢ siêu thị, không riêng SKU KM) — CHƯA làm ở bản này, xem
// "bc-brg-weekly-post.md" mục ghi chú phạm vi.
// Từ bản 14.80, 1 mã hàng có thể khai nhiều dòng cùng siêu thị (quy tắc C4). Chỉ tiêu cộng theo từng dòng; hàng bán và tồn kho thì
// theo mã hàng, nên mỗi mã ở mỗi siêu thị chỉ tính 1 lần dù bao nhiêu dòng. Trả mảng, mỗi phần tử là các dòng của 1 mã.
function groupByProduct(skuMaster) {
  const groups = new Map();
  for (const sku of skuMaster) {
    if (!groups.has(sku.maHang)) groups.set(sku.maHang, []);
    groups.get(sku.maHang).push(sku);
  }
  return [...groups.values()];
}

// Dòng dùng để tính giá trị tồn tại 1 siêu thị: nhiều dòng cùng áp dụng thì lấy giá thấp nhất (người dùng chốt 23/12/2026).
function lowestPriceAt(skus, maDiem, diemMapping) {
  const prices = skus.map(sku => ({ sku, price: resolveStoreValuationPrice(sku, maDiem, diemMapping) }));
  if (prices.length === 1) return prices[0];
  return prices.filter(p => p.price > 0).sort((a, b) => a.price - b.price)[0] || prices[0];
}

// Duyệt hàng bán và tồn kho của 1 mã ở các siêu thị được áp dụng, mỗi siêu thị 1 lần. `skus`: các dòng của mã đó; `scopeOf`: chỉ
// lấy siêu thị thuộc phạm vi của dòng này (mặc định mọi siêu thị có ít nhất 1 dòng áp dụng).
function eachProductFact(skus, data, { onSale, onStock }, scopeOf = null) {
  const { sales, stock, diemMapping, stkToMaDiem } = data;
  const [{ maHang, skuCode }] = skus;
  const covering = (maDiem) => {
    if (!maDiem || (scopeOf && !storeMatchesApplyScope(scopeOf.applyScope, maDiem, diemMapping))) return [];
    return skus.filter(sku => storeMatchesApplyScope(sku.applyScope, maDiem, diemMapping));
  };
  for (const [stkId, v] of sales.byMaHangStore.get(maHang) || []) {
    const maDiem = stkToMaDiem.get(stkId);
    if (covering(maDiem).length) onSale(maDiem, v);
  }
  for (const [maChiNhanh, qty] of (skuCode && stock.byCodeStore.get(skuCode)) || []) {
    const maDiem = stkToMaDiem.get(maChiNhanh);
    const rows = covering(maDiem);
    if (!rows.length) continue;
    const { sku, price } = lowestPriceAt(rows, maDiem, diemMapping);
    onStock(maDiem, qty, qty * price / (1 + (sku.taxRate || 0)));
  }
}

function sumProductFacts(skus, data, scopeOf) {
  const sum = { qty: 0, revenue: 0, stockQty: 0, stockValue: 0 };
  eachProductFact(skus, data, {
    onSale: (maDiem, v) => { sum.qty += v.qty; sum.revenue += v.revenue; },
    onStock: (maDiem, qty, value) => { sum.stockQty += qty; sum.stockValue += value; }
  }, scopeOf);
  return sum;
}

// Gộp các dòng của 1 mã thành 1 dòng cho bảng xếp hạng và dòng Tổng cộng. Giá, ngành hàng hiện theo dòng có giá thấp nhất.
function mergeProductRows(rows, facts, projectionFactor) {
  if (rows.length === 1) return rows[0];
  const priceOf = (r) => (r.applyScope === 'MiniMart' ? r.giaKmMini ?? r.giaKmMart ?? r.giaBanLe : r.giaKmMart ?? r.giaBanLe) || Infinity;
  const base = rows.reduce((a, b) => (priceOf(b) < priceOf(a) ? b : a));
  const sum = (key) => rows.reduce((t, r) => t + (r[key] || 0), 0);
  const scopes = new Set(rows.map(r => r.applyScope));
  return {
    ...base,
    skuName: [...new Set(rows.map(r => r.skuName))].join(' / '),
    applyScope: scopes.size === 1 ? base.applyScope : 'All',
    soLuongKeHoachTotal: sum('soLuongKeHoachTotal'), doanhThuKeHoachTotal: sum('doanhThuKeHoachTotal'),
    soLuongThucTe: facts.qty, doanhThuThucTe: facts.revenue,
    soLuongDuKien: facts.qty * projectionFactor, doanhThuDuKien: facts.revenue * projectionFactor,
    tonKho: facts.stockQty, giaTriTon: facts.stockValue
  };
}

// Dòng của mã khai nhiều dòng: bán và tồn theo phạm vi của dòng đó; % so với tổng chỉ tiêu của cả mã, vì không tách được hàng bán
// theo từng dòng.
function buildSkuRowsAndProducts(skuMaster, data, toRow) {
  const bySku = new Map();
  const productRows = groupByProduct(skuMaster).map(skus => {
    const rows = skus.map(sku => toRow(sku));
    rows.forEach((r, i) => bySku.set(skus[i], r));
    if (rows.length === 1) return rows[0];
    skus.forEach((sku, i) => {
      const facts = sumProductFacts(skus, data, sku);
      rows[i].giaTriTon = facts.stockValue;
    });
    const product = mergeProductRows(rows, sumProductFacts(skus, data), data.projectionFactor);
    product.tyLeThucHien = divOrNull(product.doanhThuThucTe, product.doanhThuKeHoachTotal);
    product.tyLeDuKien = divOrNull(product.doanhThuDuKien, product.doanhThuKeHoachTotal);
    for (const r of rows) Object.assign(r, { tyLeThucHien: product.tyLeThucHien, tyLeDuKien: product.tyLeDuKien });
    return product;
  });
  return { skuRows: skuMaster.map(sku => bySku.get(sku)), productRows };
}

function buildStoreRows(data) {
  const { skuMaster, storeWeights, diemMapping, storeWideTotals } = data;
  const perStore = new Map();
  function getAcc(maDiem) {
    let acc = perStore.get(maDiem);
    if (!acc) {
      acc = { actualQty: 0, actualRevenue: 0, targetQty: 0, targetRevenue: 0, stockQty: 0, stockValue: 0 };
      perStore.set(maDiem, acc);
    }
    return acc;
  }

  for (const skus of groupByProduct(skuMaster)) {
    eachProductFact(skus, data, {
      onSale: (maDiem, v) => { const acc = getAcc(maDiem); acc.actualQty += v.qty; acc.actualRevenue += v.revenue; },
      onStock: (maDiem, qty, value) => { const acc = getAcc(maDiem); acc.stockQty += qty; acc.stockValue += value; }
    });
  }

  for (const sku of skuMaster) {
    const allocation = allocateSkuTargetToStores(sku, storeWeights, diemMapping);
    for (const [maDiem, t] of allocation) {
      const acc = getAcc(maDiem);
      acc.targetQty += t.soLuongKeHoach;
      acc.targetRevenue += t.doanhThuKeHoach;
    }
  }

  const rows = [];
  for (const [maDiem, info] of diemMapping) {
    if (info.loaiChuoi === 'KHO') continue; // Kho không có dòng, không cộng vào doanh thu bán lẻ/số bill (quy tắc A1)
    const acc = perStore.get(maDiem) || { actualQty: 0, actualRevenue: 0, targetQty: 0, targetRevenue: 0, stockQty: 0, stockValue: 0 };
    // wide (bản 11.42) — Doanh thu/Bill bán lẻ CẢ SIÊU THỊ, KHÁC
    // `acc.actualRevenue` (chỉ riêng SKU khuyến mãi) — xem
    // fetchStoreWideTotals(). `storeWideTotals` CÓ THỂ undefined (caller
    // cũ/khác chưa truyền, vd nếu sau này có nơi khác gọi buildStoreRows()
    // mà không qua loadCampaignData()) — rơi về {} an toàn, không vỡ.
    const wide = (storeWideTotals && storeWideTotals.get(maDiem)) || {};
    const tongDoanhThuBanLe = wide.tongDoanhThuBanLe || 0;
    rows.push({
      maDiem,
      stkId: (info.maStkMoi || []).join(', ') || null,
      tenSieuThi: info.tenSieuThi || null,
      loaiChuoi: info.loaiChuoi || null,
      soLuongThucTe: acc.actualQty,
      soLuongKeHoach: acc.targetQty,
      doanhThuThucTe: acc.actualRevenue,
      doanhThuKeHoach: acc.targetRevenue,
      tyLeThucHien: divOrNull(acc.actualRevenue, acc.targetRevenue),
      tonKho: acc.stockQty,
      giaTriTon: acc.stockValue,
      storeWeight: storeWeights.byMaDiem.get(maDiem) || 0,
      soLuongBillBanLe: wide.soLuongBillBanLe || 0,
      tongDoanhThuBanLe,
      tyTrongDoanhSoKmTrenTongBanLe: divOrNull(acc.actualRevenue, tongDoanhThuBanLe)
    });
  }
  return rows;
}

// SKU_BATCH_SIZE (bản 11.38, SỬA LỖI THẬT — "Weekly Post không xuất được
// file", báo cáo người dùng) — TRƯỚC ĐÂY fetchActualSales()/fetchCurrentStock()
// gửi NGUYÊN danh sách mã hàng của CẢ chiến dịch thành 1 câu .input() MỖI mã
// (vd 1 chiến dịch "Black Friday" khai hàng trăm/hàng nghìn SKU qua nhiều
// ngành hàng — xem file campaign vừa test, SKU_ID tới hàng nghìn dòng) —
// KHÔNG có giới hạn nào. SQL Server chặn CỨNG tối đa ~2100 tham số/câu lệnh
// (`@domain`/`@from`/`@to` + N `@skuN`) — vượt ngưỡng này câu lệnh BỊ TỪ
// CHỐI NGAY (lỗi rõ ràng), nhưng NGAY CẢ KHI CHƯA chạm ngưỡng, hàng nghìn
// tham số trong 1 câu `IN (...)` khiến SQL Server BIÊN DỊCH kế hoạch truy
// vấn RẤT CHẬM (khác hẳn chi phí THỰC THI, không liên quan index) — đúng
// kiểu "treo lâu không ra file" người dùng mô tả (không phải lỗi hiện ra
// ngay, mà là CHỜ RẤT LÂU không phản hồi). Chia nhỏ danh sách mã hàng thành
// nhiều lượt gọi (≤ SKU_BATCH_SIZE mã/lượt, chạy TUẦN TỰ — tránh dồn nhiều
// kết nối cùng lúc vào pool DWH), gộp kết quả lại — mỗi câu lệnh giờ CHỈ
// còn tối đa vài trăm tham số, biên dịch nhanh như các domain khác.
const SKU_BATCH_SIZE = 400;

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Bán hàng THỰC TẾ trong [from, to] — trả về chi tiết theo (MaHang, STK_ID)
// (cho "By Store"/drill-down). KHÔNG còn trả tổng chain-wide riêng (bản
// 14.26, xoá `byMaHangTotal` — xem storeMatchesApplyScope()/sumScopedSales()
// phía trên) — nơi cần tổng CẢ CHUỖI tự cộng dồn CÓ LỌC applyScope từ
// chi tiết này qua sumScopedSales().
//
// SỬA LỖI THẬT (bản 11.49, báo cáo người dùng — đối chiếu trực tiếp
// `dbo.SKU_DEF` trên DSMART16 phát hiện: cột "Mã 10 số" người dùng nhập
// trong file chiến dịch — vd `1001254472` cho "Bưởi da xanh Mekostar" —
// THỰC RA LÀ `SKU_CODE`, KHÔNG PHẢI `SKU_ID` thật như tên cột/tài liệu
// trước giờ vẫn giả định — `SKU_ID` THẬT của chính sản phẩm đó là số 12
// CHỮ SỐ hoàn toàn khác (`292544720000`). Domain `doanhthu_sku_nganhhang`
// lọc theo cột `MaHang` = SKU_ID THẬT (12 số) — campaign gửi lên SKU_CODE
// (10 số, đúng mã trong file) nên KHÔNG BAO GIỜ khớp được dù doanh thu
// THẬT có tồn tại trong hệ thống. May mắn domain này CŨNG CÓ sẵn cột
// `MaHangHienThi` = SKU_CODE (ĐÚNG field campaign đang gửi lên, xem
// VIEW `V_HCRC_DOANHTHU_SKU_NGANHHANG`: `d.SKU_CODE AS MaHangHienThi`) —
// xử lý AN TOÀN theo CẢ 2 chiều, giống hệt cách đã sửa
// fetchCurrentStock() ở bản 11.48: lọc `IN (...)` với CẢ 2 ứng viên mỗi
// SKU (`maHang`/"Mã 10 số" VÀ `skuCode`/"Mã sản phẩm" 6 số) trên CẢ 2 cột
// (`MaHang` VÀ `MaHangHienThi`, đều ĐÃ có index riêng — vẫn SARGable),
// rồi DỊCH NGƯỢC giá trị THẬT khớp được (dù là SKU_ID hay SKU_CODE) về
// ĐÚNG `sku.maHang` (khoá canonical mọi nơi gọi đang dùng để tra cứu) qua
// `candidateToMaHang`.
//
// Tham số đổi từ `maHangList` (mảng string) sang `skuMaster` (mảng đầy
// đủ {maHang, skuCode,...}) để tự dựng đủ 2 ứng viên — ĐÃ SỬA nơi gọi ở
// loadCampaignData() bên dưới.
// Trả CHỈ `byMaHangStore` (maHang canonical -> Map(stkId -> {qty, revenue}))
// — bản 14.26, BỎ `byMaHangTotal` (tổng NATIONWIDE, không lọc applyScope
// VÀ không nhất quán với các sheet khác nếu có dòng thiếu STK_ID — xem
// chú thích storeMatchesApplyScope()/sumScopedSales() ở trên) — mọi nơi
// cần tổng CẢ CHUỖI giờ tự cộng dồn CÓ LỌC applyScope từ `byMaHangStore`
// qua sumScopedSales(), khớp ĐÚNG với tổng "Theo siêu thị"/"Chi tiết".
async function fetchActualSales(dwhPool, skuMaster, from, to) {
  const byMaHangStore = new Map(); // maHang (canonical) -> Map(stkId -> {qty, revenue})
  if (!skuMaster.length) return { byMaHangStore };

  const candidateToMaHang = new Map();
  for (const sku of skuMaster) {
    candidateToMaHang.set(sku.maHang, sku.maHang);
    if (sku.skuCode) candidateToMaHang.set(sku.skuCode, sku.maHang);
  }
  const candidates = [...candidateToMaHang.keys()];

  // bản 11.50 — SỬA LỖI HIỆU NĂNG do bản 11.49 gây ra (báo cáo người dùng
  // "BRG Weekly Post" tải lại rất lâu/timeout proxy). Nguyên nhân: bản
  // 11.49 lọc `WHERE (MaHang IN (...) OR MaHangHienThi IN (...))` — OR
  // trên 2 CỘT có INDEX RIÊNG (IX_ReportFacts_MaHang/IX_ReportFacts_MaHangHienThi,
  // xem dwh/schema.sql) khiến optimizer KHÔNG seek sạch được 1 trong 2
  // index như trước (đúng lớp lỗi đã sửa ở bản 11.38 — non-SARGable/ép
  // scan, dù cơ chế gây ra khác nhau). Sửa: TÁCH thành 2 query riêng, mỗi
  // query seek ĐÚNG 1 index theo đúng mẫu đơn-cột cũ, gộp kết quả bằng
  // `Id` (khoá chính dwh.ReportFacts) để khử trùng (hiếm khi 1 dòng vừa
  // khớp MaHang vừa khớp MaHangHienThi ở 2 ứng viên khác nhau) — KHÔNG xử
  // lý trùng do 2 SourceSystem (xem dedupeRowsByEntityDate() sau khi gom
  // đủ dòng — bản 12.27).
  const seenIds = new Set();
  const rawRows = [];
  function collectRow(row) {
    if (seenIds.has(row.Id)) return;
    seenIds.add(row.Id);
    rawRows.push(row);
  }

  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    for (const column of ['MaHang', 'MaHangHienThi']) {
      const request = dwhPool.request();
      request.input('domain', sql.VarChar(50), SALES_DOMAIN);
      request.input('from', sql.Date, from);
      request.input('to', sql.Date, to);
      const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
      const inClause = placeholders.join(',');
      const result = await request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND ${column} IN (${inClause})
      `);
      for (const row of result.recordset) collectRow(row);
    }
  }

  // Khử trùng (EntityCode, EventDate) TRƯỚC khi cộng dồn — xem chú thích
  // đầy đủ ở lib/pushSaleCore.js:fetchActuals() (cùng domain, cùng lớp
  // lỗi, bản 12.27).
  for (const row of dedupeRowsByEntityDate(rawRows)) {
    const maHang = candidateToMaHang.get(row.MaHang) || candidateToMaHang.get(row.MaHangHienThi);
    if (!maHang) continue; // an toàn — không nên xảy ra vì WHERE đã lọc đúng ứng viên
    const dims = JSON.parse(row.Dimensions || '{}');
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    const stkId = dims.STK_ID && dims.STK_ID.trim();
    const qty = measures.SoLuongBanLe || 0;
    const revenue = measures.DoanhThuBanLe || 0;

    if (!stkId) continue;
    if (!byMaHangStore.has(maHang)) byMaHangStore.set(maHang, new Map());
    const storeMap = byMaHangStore.get(maHang);
    if (!storeMap.has(stkId)) storeMap.set(stkId, { qty: 0, revenue: 0 });
    const storeAcc = storeMap.get(stkId);
    storeAcc.qty += qty; storeAcc.revenue += revenue;
  }
  return { byMaHangStore };
}

// fetchSkuDisplayNames() (bản mới, 21/12/2026) — Tên hàng THẬT, tra RIÊNG
// khỏi fetchActualSales() ở trên vì 2 hàm cần PHẠM VI NGÀY KHÁC NHAU:
// fetchActualSales() CỐ Ý chỉ quét ĐÚNG [periodFrom, periodTo] của
// CHIẾN DỊCH (đúng ý nghĩa "doanh số thực tế TRONG kỳ CTKM này"), khoảng
// đó CÓ THỂ RẤT NGẮN ở vài ngày đầu 1 chiến dịch mới (xem
// buildCampaignHeader() — periodTo = MIN(hôm nay, EndDate)) — 1 mã hàng
// ĐÃ BÁN RẤT NHIỀU trước đó nhưng CHƯA bán lại trong vài ngày đầu CTKM
// mới sẽ KHÔNG có dòng nào trong khoảng hẹp đó, dù hệ thống THẬT SỰ biết
// tên mã hàng này (SỬA LỖI THẬT phát hiện qua review độc lập — bản đầu
// lấy namesByMaHang NGAY TỪ fetchActualSales(), bị trói vào đúng khoảng
// ngày hẹp này, khiến NHIỀU mã hàng QUEN THUỘC hiện "Không có tên hàng
// trên hệ thống" sai, chỉ vì chưa kịp bán LẠI trong vài ngày đầu CTKM).
// Quét riêng với SKU_NAME_LOOKBACK_DAYS (mirror ĐÚNG
// SUPPLIER_LOOKBACK_DAYS ở lib/supplierLookup.js — cùng lớp bài toán
// "tra thuộc tính gần-như-cố-định của mã hàng", cùng độ dài lookback cho
// nhất quán) — KHÔNG ảnh hưởng số liệu Doanh thu/Số lượng thực tế (vẫn
// tính ĐÚNG qua fetchActualSales() với periodFrom/periodTo thật).
const SKU_NAME_LOOKBACK_DAYS = SUPPLIER_LOOKBACK_DAYS;
async function fetchSkuDisplayNames(dwhPool, skuMaster) {
  const namesByMaHang = new Map(); // maHang (canonical) -> tenHang
  if (!skuMaster.length) return namesByMaHang;

  // .trim() ở ĐÂY (không chỉ ở phía đọc kết quả) — candidateToMaHang
  // VỪA LÀM khoá tra cứu VỪA LÀM giá trị tham số SQL `IN (...)`, lỡ dính
  // khoảng trắng đệm (upload tay) sẽ khiến CẢ CÂU TRUY VẤN lọc sai LẪN
  // phía đối chiếu sau đó đều câm lặng không khớp — cùng lớp lỗi đã ghi ở
  // resolveSupplier() ngay dưới hàm này.
  // `if (!candidateToMaHang.has(key))` (KHÔNG ghi đè) — phòng hờ trường
  // hợp HIẾM 1 mã hàng có `skuCode` TRÙNG NGUYÊN VĂN `maHang` CỦA 1 mã
  // hàng KHÁC trong CÙNG chiến dịch (2 không gian mã khác nhau, lý
  // thuyết có thể trùng) — set-không-điều-kiện sẽ ÂM THẦM gán nhầm tên
  // của mã A sang cho mã B (ai ĐẾN SAU trong vòng lặp thắng).
  const candidateToMaHang = new Map();
  for (const sku of skuMaster) {
    const maHang = String(sku.maHang || '').trim();
    if (!maHang) continue;
    if (!candidateToMaHang.has(maHang)) candidateToMaHang.set(maHang, maHang);
    const skuCode = String(sku.skuCode || '').trim();
    if (skuCode && !candidateToMaHang.has(skuCode)) candidateToMaHang.set(skuCode, maHang);
  }
  const candidates = [...candidateToMaHang.keys()];
  if (!candidates.length) return namesByMaHang;
  const sinceDate = addDaysISO(new Date().toISOString().slice(0, 10), -SKU_NAME_LOOKBACK_DAYS);

  // latestEventDateByMaHang — EventDate (ISO) của tên ĐANG LƯU trong
  // namesByMaHang cho mỗi maHang — BẮT BUỘC để chọn đúng tên MỚI NHẤT
  // khi 1 mã hàng khớp CẢ 2 cột (MaHang VÀ MaHangHienThi) ở 2 lượt quét
  // riêng (SỬA theo review độc lập — bản đầu xử lý TRỌN cột MaHang rồi
  // mới quét MaHangHienThi, cột xử lý SAU không bao giờ ghi đè được dù
  // có ngày MỚI HƠN, vì chỉ check `namesByMaHang.has()`).
  const latestEventDateByMaHang = new Map();

  // ROW_NUMBER() OVER (PARTITION BY <cột> ORDER BY EventDate DESC)
  // WHERE rn=1 — CHỈ trả ĐÚNG 1 dòng/mã (dòng MỚI NHẤT), KHÔNG kéo về
  // toàn bộ lịch sử bán hàng 730 ngày của hàng trăm siêu thị chỉ để đọc 1
  // cột `TenHang` (SỬA LỖI THẬT phát hiện qua review độc lập — bản đầu
  // SELECT thẳng + ORDER BY, không giới hạn, có thể trả hàng trăm nghìn
  // dòng, đúng lớp lỗi hiệu năng đã gặp 2 lần trước ở chính domain này,
  // xem chú thích bản 11.38/11.50 ở fetchActualSales() phía trên). CÙNG
  // Ý TƯỞNG (không phải mirror y hệt) `lib/forecastPostCore.js:
  // fetchStockMap()` — hàm đó PARTITION BY EntityCode (khoá tổ hợp
  // siêu thị+mã hàng, giữ tồn kho RIÊNG từng siêu thị), ở ĐÂY PARTITION
  // BY ĐÚNG 1 cột mã hàng (gộp mọi siêu thị) vì chỉ cần 1 TÊN chung,
  // không cần tách theo siêu thị.
  async function queryNamesByColumn(batch, column) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), SALES_DOMAIN);
    request.input('since', sql.Date, sinceDate);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    return request.query(`
      SELECT Code, Dimensions, EventDate FROM (
        SELECT ${column} AS Code, Dimensions, EventDate,
          ROW_NUMBER() OVER (PARTITION BY ${column} ORDER BY EventDate DESC) AS rn
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate >= @since AND ${column} IN (${placeholders.join(',')})
      ) t WHERE rn = 1
    `);
  }

  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    // 2 cột (MaHang/MaHangHienThi) CHẠY SONG SONG (Promise.all) — 2 câu
    // lệnh ĐỘC LẬP, mỗi câu tự có `request`/tham số riêng, an toàn chạy
    // đồng thời trên CÙNG pool (giảm 1 nửa số vòng tuần tự so với bản
    // đầu, tránh cộng dồn thêm độ trễ cho chiến dịch nhiều nghìn SKU —
    // xem lớp lỗi hiệu năng đã ghi ở chú thích ROW_NUMBER() phía trên).
    const [resultMaHang, resultMaHangHienThi] = await Promise.all([
      queryNamesByColumn(batch, 'MaHang'),
      queryNamesByColumn(batch, 'MaHangHienThi')
    ]);
    for (const result of [resultMaHang, resultMaHangHienThi]) {
      for (const row of result.recordset) {
        const code = String(row.Code || '').trim();
        const maHang = candidateToMaHang.get(code);
        if (!maHang) continue;
        const dims = JSON.parse(row.Dimensions || '{}');
        if (!dims.TenHang) continue;
        const eventDateISO = (row.EventDate instanceof Date ? row.EventDate.toISOString() : String(row.EventDate)).slice(0, 10);
        const prevDateISO = latestEventDateByMaHang.get(maHang);
        if (!prevDateISO || eventDateISO > prevDateISO) {
          latestEventDateByMaHang.set(maHang, eventDateISO);
          namesByMaHang.set(maHang, dims.TenHang);
        }
      }
    }
  }
  return namesByMaHang;
}

// Tồn kho HIỆN TẠI (snapshot ngày đồng bộ GẦN NHẤT toàn domain) — join
// theo SkuCode (mã hiển thị 6 số, domain KHÔNG có SKU_ID đầy đủ). Trả chi
// tiết theo (skuCode, MaChiNhanh). KHÔNG còn trả tổng chain-wide riêng
// (bản 14.26, xoá `byCodeTotal` — xem storeMatchesApplyScope()/
// sumScopedStock() phía trên) — nơi cần tổng CẢ CHUỖI tự cộng dồn CÓ LỌC
// applyScope từ chi tiết này qua sumScopedStock().
//
// SỬA LỖI THẬT (bản 11.48, báo cáo người dùng — đối chiếu trực tiếp
// dwh.ReportFacts phát hiện: với mã `1001254472`, cột `MaHangHienThi`
// của domain `tonkho_chitiet_sku` lưu NGUYÊN 10 số ĐẦY ĐỦ (= MaHang),
// KHÔNG phải mã hiển thị 6 số `254472` như quy ước "VIEW
// vw_TonKhoChiTietTheoSKU: MaHangHienThi = SKU_CODE" ở đa số SKU khác —
// khớp đúng kiểu dữ liệu NGUỒN (DSMART16) không nhất quán: 1 vài SKU (có
// thể do nhập tay/SKU mới tạo) có cột SKU_CODE TRÙNG LUÔN với SKU_ID đầy
// đủ, thay vì đúng mã rút gọn 6 số — khiến lọc CHỈ theo 6 số (`sku.skuCode`)
// bỏ sót HẲN các SKU rơi vào trường hợp này, luôn ra Tồn kho = 0 dù tồn
// kho thật > 0 (xem ảnh SSMS người dùng gửi — `SoLuongTon: 21.248` có
// thật khi lọc đúng theo mã 10 số). KHÔNG CÓ CÁCH nào biết trước SKU nào
// rơi vào trường hợp này (phụ thuộc dữ liệu nhập tay ở DSMART16, không
// suy luận được) — xử lý AN TOÀN theo cả 2 chiều:
//   1. Lọc IN (...) với CẢ 2 ứng viên mỗi SKU (`skuCode` 6 số VÀ `maHang`
//      10 số đầy đủ, hợp nhất + loại trùng) — VẪN SARGable (vẫn so sánh
//      TRỰC TIẾP cột `MaHangHienThi`, không bọc hàm nào, không mất index
//      seek đã sửa ở bản 11.38), chỉ nhiều giá trị hơn trong IN.
//   2. CHUẨN HOÁ khoá Map về ĐÚNG 6 số cuối (`.slice(-6)`) của GIÁ TRỊ
//      THẬT đọc được — KHÔNG dùng nguyên giá trị thô làm khoá nữa — nên
//      dù dòng khớp qua ứng viên 6 số hay ứng viên 10 số, khoá lưu vào
//      Map LUÔN là đúng 6 số, khớp đúng `sku.skuCode` (luôn 6 số, định
//      nghĩa `=RIGHT(MaHang,6)`) ở nơi gọi `stock.byCodeStore` (qua
//      sumScopedStock()).
// Tham số đổi từ `skuCodeList` (mảng string) sang `skuMaster` (mảng đầy
// đủ {skuCode, maHang,...}) để tự dựng đủ 2 ứng viên mỗi SKU — ĐÃ SỬA
// nơi gọi ở loadCampaignData() bên dưới.
// Trả CHỈ `byCodeStore` (skuCode -> Map(maChiNhanh -> qty)) — bản 14.26,
// BỎ `byCodeTotal` (tổng NATIONWIDE, không lọc applyScope — xem chú thích
// storeMatchesApplyScope()/sumScopedStock() ở trên) — tổng CẢ CHUỖI giờ
// tự cộng dồn CÓ LỌC applyScope từ `byCodeStore`.
async function fetchCurrentStock(dwhPool, skuMaster) {
  const byCodeStore = new Map(); // skuCode (6 số, đã chuẩn hoá) -> Map(maChiNhanh -> qty)
  const candidateSet = new Set();
  for (const sku of skuMaster) {
    if (sku.skuCode) candidateSet.add(sku.skuCode);
    if (sku.maHang) candidateSet.add(sku.maHang);
  }
  const skuCodeList = [...candidateSet];
  if (!skuCodeList.length) return { byCodeStore, snapshotDate: null };

  // Lấy từ ngày đã đồng bộ đủ trở đi (bản 14.85): ngay sau 0 giờ, "ngày mới nhất" mới chỉ có vài nghìn dòng đầu.
  const { from: snapshotDate } = await loadSnapshotDays(dwhPool, STOCK_DOMAIN);
  if (!snapshotDate) return { byCodeStore, snapshotDate: null };

  // SỬA LỖI HIỆU NĂNG THẬT (bản 11.38, theo báo cáo người dùng — "Weekly
  // Post xuất file bị treo", trong khi báo cáo khác đọc thẳng CSDL vẫn
  // nhanh bình thường) — TRƯỚC ĐÂY lọc TRỰC TIẾP qua JSON_VALUE(Dimensions,
  // '$.MaHangHienThi') ngay trong WHERE — hàm này KHÔNG SARGable (SQL
  // Server không seek được qua index cho biểu thức hàm gọi trực tiếp),
  // buộc QUÉT HẾT + tính JSON_VALUE() từng dòng của domain `tonkho_chitiet_sku`
  // ĐÚNG 1 ngày — domain này là "1 dòng/(chi nhánh, mã hàng)" cho TOÀN BỘ
  // danh mục CẢ CHUỖI (không riêng SKU khuyến mãi, xem
  // "bc-ton-kho-chi-tiet.md"), có thể hàng trăm nghìn dòng dù chỉ 1 ngày —
  // khác hẳn mọi báo cáo "đọc CSDL trực tiếp" KHÁC (luôn lọc qua cột
  // persisted-như-không-PERSISTED + index riêng, xem MaHang/MaNCC/
  // MaNganhHang ở dwh/schema.sql) nên KHÔNG chậm như domain này. Đã thêm
  // cột `MaHangHienThi` + index CÙNG MẪU ở dwh/schema.sql — lọc THẲNG theo
  // cột này (index seek, không gọi hàm trong WHERE nữa).
  // chunk() theo SKU_BATCH_SIZE (bản 11.50) — skuCodeList giờ dài gấp ~2
  // lần trước (cả skuCode VÀ maHang/sku, xem bản 11.48) do query CHỈ 1
  // cột (MaHangHienThi, vẫn seek sạch đúng 1 index, KHÔNG phải nguyên
  // nhân chính gây chậm vừa báo cáo) — thêm chunk ở đây để tránh vượt
  // giới hạn số lượng tham số (2100) của SQL Server với chiến dịch nhiều
  // SKU hơn trong tương lai, không phải vì đã bị lỗi đó thật.
  for (const batch of chunk(skuCodeList, SKU_BATCH_SIZE)) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), STOCK_DOMAIN);
    request.input('snapshotDate', sql.Date, snapshotDate);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    const result = await request.query(`
      SELECT Dimensions, Measures
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate >= @snapshotDate
        AND MaHangHienThi IN (${placeholders.join(',')})
    `);
    for (const row of result.recordset) {
      const dims = JSON.parse(row.Dimensions || '{}');
      const measures = row.Measures ? JSON.parse(row.Measures) : {};
      // .slice(-6) — CHUẨN HOÁ về đúng 6 số cuối (xem chú thích bản 11.48 ở
      // trên) — áp dụng NGAY CẢ KHI giá trị thật đã đúng 6 số (slice(-6) của
      // chuỗi 6 ký tự trả về CHÍNH NÓ, không đổi hành vi cho SKU bình
      // thường).
      const rawCode = dims.MaHangHienThi && dims.MaHangHienThi.trim();
      const skuCode = rawCode ? rawCode.slice(-6) : null;
      const maChiNhanh = dims.MaChiNhanh && dims.MaChiNhanh.trim();
      const qty = measures.SoLuongTon || 0;
      if (!skuCode) continue;
      if (!maChiNhanh) continue;
      if (!byCodeStore.has(skuCode)) byCodeStore.set(skuCode, new Map());
      const storeMap = byCodeStore.get(skuCode);
      storeMap.set(maChiNhanh, (storeMap.get(maChiNhanh) || 0) + qty);
    }
  }
  return { byCodeStore, snapshotDate };
}

function divOrNull(numerator, denominator) {
  if (!denominator) return null;
  return numerator / denominator;
}

// fetchStoreWideTotals (bản 11.42, theo yêu cầu người dùng — đối chiếu
// file mẫu gốc "By Store" phát hiện báo cáo "Theo siêu thị" còn thiếu 3
// cột "Số lượng Bill bán lẻ"/"Tổng doanh thu bán lẻ thực tế"/"Tỷ trọng DS
// KM/Tổng DS bán lẻ") — ĐÚNG số liệu CẢ SIÊU THỊ (mọi mặt hàng, KHÔNG
// riêng SKU khuyến mãi), tái dùng NGUYÊN 2 domain đã có sẵn (dùng chung
// với "Báo cáo tổng hợp doanh thu HCRC", xem lib/doanhThuTongHopHcrcRunner.js)
// — KHÔNG viết lại logic đọc domain, chỉ ghép lại cho đúng khuôn báo cáo
// này (1 dòng/mã Điểm, gộp CẢ khoảng [from,to] thay vì từng ngày).
async function fetchStoreWideTotals(dwhPool, diemMapping, from, to) {
  const [revenueRaw, transactionRaw] = await Promise.all([
    fetchAllReportRows(dwhPool, { domain: STORE_REVENUE_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: { from, to } }),
    fetchAllReportRows(dwhPool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: { from, to } })
  ]);
  // doanhthu_chinhanh khoá STK_ID TRỰC TIẾP (entityCode) — dịch qua
  // remapRowsToDiem() NHƯ MỌI domain khoá STK khác trong file này (trả
  // ĐỦ 1 dòng/mã Điểm, kể cả mã Điểm chưa có dòng doanh thu — measures={}).
  const revenueByDiem = remapRowsToDiem(aggregateDailyRowsByEntity(revenueRaw), diemMapping, false);
  // giaodich_chinhanh khoá BU_ID (1 mã Điểm = ĐÚNG 1 BU_ID, KHÁC STK_ID có
  // thể nhiều mã/mã Điểm) — dịch TAY qua buildBuIdLookup(), KHÔNG qua
  // remapRowsToDiem() (hàm đó chỉ hiểu đúng kiểu danh sách STK — xem chú
  // thích cùng mẫu ở lib/closedStores.js:sumTransactionsByStore()).
  const buIdLookup = buildBuIdLookup(diemMapping);
  const transactionByDiem = new Map();
  // Chỉ tính bill của ngày siêu thị có doanh thu theo mã kho mới (bản 14.87, quy tắc A10).
  const revenueDays = revenueDaysOf(revenueRaw, { mapping: diemMapping });
  const countedRaw = transactionRaw.filter(row => hasRevenueOn(revenueDays, buIdLookup.get(row.entityCode), row.eventDate));
  for (const row of aggregateDailyRowsByEntity(countedRaw)) {
    const maDiem = buIdLookup.get(row.entityCode);
    // SỬA LỖI THẬT (bản 11.68, theo yêu cầu người dùng — rà soát lại toàn
    // bộ chỗ loại trừ bán buôn, phát hiện: measure `SoGiaoDich` GỘP CHUNG
    // bán lẻ (221/222) + bán buôn (211/212/232), dù biến/nhãn ở đây ghi
    // "soLuongBillBanLe"/"Số lượng Bill bán lẻ") — đổi sang
    // `SoGiaoDichBanLe` (CHỈ 221 trừ 222, VIEW đã có sẵn cột này, xem
    // "báo cáo doanh thu cuối ngày.md").
    const soGiaoDichBanLe = (row.measures && row.measures.SoGiaoDichBanLe) || 0;
    transactionByDiem.set(maDiem, (transactionByDiem.get(maDiem) || 0) + soGiaoDichBanLe);
  }
  const out = new Map();
  for (const r of revenueByDiem) {
    out.set(r.entityCode, {
      // SỬA LỖI THẬT (bản 11.46, phát hiện qua đối chiếu trực tiếp
      // Measures thật trong dwh.ReportFacts, báo cáo người dùng — "Tính
      // tự động" trọng số siêu thị RA 0 HẾT dù đã khớp đúng mã kho) — domain
      // `doanhthu_chinhanh` lưu measure "doanhThu" chữ "d" THƯỜNG (xem
      // measureColumns ở seedLdtdHcrcSync.js), KHÔNG PHẢI "DoanhThu"/
      // "DoanhThuBanLe" chữ "D" HOA như domain `doanhthu_sku_nganhhang`
      // (SALES_DOMAIN, xem fetchActualSales() ở trên) — 2
      // domain khác nhau dùng 2 quy ước viết hoa/thường KHÁC NHAU cho cùng
      // 1 khái niệm, đọc nhầm khoá JSON này khiến KHÔNG BAO GIỜ ra đúng số
      // (luôn `undefined` -> về 0) dù mọi bước khớp mã (STK_ID/BU_ID/mã
      // Điểm) đều đúng từ đầu.
      //
      // SỬA LỖI THẬT (bản 11.68) — `r.measures.doanhThu` GỘP CHUNG bán lẻ+
      // bán buôn (dù tên biến/nhãn ghi "bán lẻ") — đổi sang
      // `r.measures.doanhThuBanLe` (CHỈ 221 trừ 222, measure MỚI thêm,
      // cùng quy ước chữ "d" thường của domain này).
      tongDoanhThuBanLe: r.measures.doanhThuBanLe || 0,
      soLuongBillBanLe: transactionByDiem.get(r.entityCode) || 0
    });
  }
  return out;
}

// Ghép TOÀN BỘ dữ liệu của 1 chiến dịch — dùng CHUNG cho mọi "view" phía
// sau. `periodFrom/periodTo` mặc định = [StartDate, MIN(hôm nay,
// EndDate)] (bản 14.27 — xem chú thích đầy đủ ở phần tính periodFrom/
// periodTo bên dưới; nếu cần khác, caller tự cắt lại trên
// `skuRows`/`byMaHangStore` trả về, không cần gọi lại DB).
// Người chỉ được cấp vài siêu thị (bản 14.97): coi chiến dịch như chỉ có các siêu thị đó. Chỉ tiêu của mã = phần đã chia
// theo trọng số cho các siêu thị đó, nên phải chia trên đủ siêu thị trước rồi mới lọc.
function limitCampaignToScope(skuMaster, storeWeights, diemMapping, scope) {
  if (!scope) return { skuMaster, storeWeights, diemMapping };
  const mine = scopedMapping(diemMapping, scope);
  const byChain = (allocation, chain) => [...allocation].filter(([maDiem]) => mine.has(maDiem) && (!chain || storeMatchesApplyScope(chain, maDiem, mine)))
    .reduce((sum, [, t]) => ({ soLuong: sum.soLuong + t.soLuongKeHoach, doanhThu: sum.doanhThu + t.doanhThuKeHoach }), { soLuong: 0, doanhThu: 0 });
  const skus = skuMaster.filter(sku => [...mine.keys()].some(maDiem => storeMatchesApplyScope(sku.applyScope, maDiem, mine))).map(sku => {
    const allocation = allocateSkuTargetToStores(sku, storeWeights, diemMapping);
    const total = byChain(allocation), mart = byChain(allocation, 'Mart'), mini = byChain(allocation, 'MiniMart');
    const part = (value, scoped) => (value == null ? value : scoped);
    return {
      ...sku, soLuongKeHoachTotal: total.soLuong, doanhThuKeHoachTotal: total.doanhThu,
      soLuongKeHoachMart: part(sku.soLuongKeHoachMart, mart.soLuong), doanhThuKeHoachMart: part(sku.doanhThuKeHoachMart, mart.doanhThu),
      soLuongKeHoachMini: part(sku.soLuongKeHoachMini, mini.soLuong), doanhThuKeHoachMini: part(sku.doanhThuKeHoachMini, mini.doanhThu)
    };
  });
  const byMaDiem = new Map([...storeWeights.byMaDiem].filter(([maDiem]) => mine.has(maDiem)));
  return { skuMaster: skus, storeWeights: { ...storeWeights, byMaDiem }, diemMapping: mine };
}

async function loadCampaignData(campaignId, filterValues, periodFromOverride, periodToOverride) {
  // dwh.PromoCampaigns/PromoCampaignSkus/PromoCampaignStoreWeights nằm
  // trong CSDL DWH (CÙNG dwh.ReportFacts) — pool 'DWH' (rpt_reader, SELECT
  // trên CẢ SCHEMA::dwh, xem dwh/grants.sql), KHÔNG phải pool 'RP' (CSDL
  // app.ReportCatalog... khác hẳn).
  const dwhPool = await getPool('DWH');

  const campaign = await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Id=${campaignId}`);

  const [allSkus, allWeights, allStores, scope] = await Promise.all([
    loadSkuMaster(dwhPool, campaignId),
    loadStoreWeights(dwhPool, campaignId),
    loadDiemStkMapping(),
    loadStoreScope(filterValues)
  ]);
  const { skuMaster, storeWeights, diemMapping } = limitCampaignToScope(allSkus, allWeights, allStores, scope);

  const startISO = campaign.startDate.toISOString().slice(0, 10);
  const endISO = campaign.endDate.toISOString().slice(0, 10);
  const todayISO = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10); // giờ Việt Nam: trước 7 giờ sáng ngày UTC vẫn là hôm qua

  // periodFrom/periodTo (SỬA bản 14.27, theo yêu cầu người dùng — "báo
  // cáo weekly post theo ngày bắt đầu và ngày kết thúc nhập theo chiến
  // dịch giống push sale") — LUÔN = [StartDate, MIN(hôm nay, EndDate)],
  // mirror ĐÚNG Push Sale (chỉ dùng Ngày bắt đầu/Kết thúc đã khai cho
  // chiến dịch, KHÔNG có ô "Cập nhật số liệu tới" riêng nữa — xem
  // loadCampaign() ở trên, đã BỎ đọc cột `DataUpdatedThrough`). So sánh
  // chuỗi ISO "YYYY-MM-DD" cho MIN() — so sánh chuỗi ĐÚNG thứ tự thời
  // gian vì định dạng cố định độ dài, không cần parse Date. Chiến dịch đã
  // kết thúc (todayISO > endISO) -> periodTo = endISO (tính ĐỦ cả kỳ,
  // không kéo dài thêm ngày sau khi CTKM đã xong).
  const periodFrom = periodFromOverride || startISO;
  const periodTo = periodToOverride || (todayISO < endISO ? todayISO : endISO);

  // "Dự kiến" (dò ngược khớp đúng số liệu mẫu thật — file mẫu ghi rõ
  // "Thời gian CTKM: 16/6-30/6/2026" = 15 ngày, "Thời gian cập nhật số
  // liệu: 16/6-17/6/2026" = 2 ngày ĐÃ QUA, tỉ lệ 2/15=0.133333 — khớp
  // ĐÚNG ô hiện trong file) — hệ số NGOẠI SUY = tổng số ngày kỳ CTKM / số
  // ngày ĐÃ QUA tính tới periodTo, dùng CHUNG cho mọi SKU/siêu thị: Dự
  // kiến = Thực tế × (totalCampaignDays / elapsedDays).
  const msPerDay = 86400000;
  const startUTC = new Date(`${startISO}T00:00:00Z`);
  const endUTC = new Date(`${endISO}T00:00:00Z`);
  const periodToUTC = new Date(`${periodTo}T00:00:00Z`);
  const totalCampaignDays = Math.round((endUTC - startUTC) / msPerDay) + 1;
  const elapsedDaysRaw = Math.round((periodToUTC - startUTC) / msPerDay) + 1;
  const elapsedDays = Math.max(1, Math.min(elapsedDaysRaw, totalCampaignDays));
  const projectionFactor = totalCampaignDays / elapsedDays;

  const [sales, stock, storeWideTotals, supplierByMaHang, skuDisplayNames] = await Promise.all([
    fetchActualSales(dwhPool, skuMaster, periodFrom, periodTo),
    fetchCurrentStock(dwhPool, skuMaster),
    // storeWideTotals (bản 11.42) — Doanh thu/Bill bán lẻ CẢ SIÊU THỊ
    // trong ĐÚNG khoảng [periodFrom, periodTo] (khớp đúng khoảng ngày
    // dùng cho SALES ở trên) — xem fetchStoreWideTotals().
    fetchStoreWideTotals(dwhPool, diemMapping, periodFrom, periodTo),
    // supplierByMaHang/skuDisplayNames (bản mới, 21/12/2026) — 2 TRUY VẤN
    // MỚI thêm vào BRG Weekly Post (trước đây KHÔNG phụ thuộc domain
    // `nhaphang_sku_nganhhang` chút nào) — PHẢI `.catch(() => new Map())`
    // (SỬA theo review độc lập — thiếu catch sẽ khiến 1 lỗi tạm thời ở
    // 2 truy vấn MỚI này (vd pool DWH quá tải) làm SẬP LUÔN CẢ 5 sheet
    // vốn ĐANG CHẠY TỐT trước đây, dù Mã NCC/Tên hàng chỉ là THÔNG TIN
    // HIỂN THỊ PHỤ, không phải số liệu cốt lõi của báo cáo — mirror ĐÚNG
    // cách `lib/stockAlertRunner.js` đã làm cho CÙNG lời gọi
    // fetchSupplierInfoByMaHang() này).
    fetchSupplierInfoByMaHang(dwhPool, skuMaster.flatMap(s => [s.maHang, s.skuCode])).catch(() => new Map()),
    fetchSkuDisplayNames(dwhPool, skuMaster).catch(() => new Map())
  ]);

  // buildBuIdLookup CHO sales/stock KHÔNG CẦN ở đây (2 domain đó không
  // khoá theo BU_ID) — chỉ cần dịch STK_ID -> mã Điểm cho sales.byMaHangStore
  // và MaChiNhanh (= STK_ID) -> mã Điểm cho stock.byCodeStore. buildBuIdLookup
  // THẬT SỰ dùng bên trong fetchStoreWideTotals() ở trên (domain
  // giaodich_chinhanh khoá BU_ID).
  const stkToMaDiem = new Map();
  for (const [maDiem, info] of diemMapping) {
    for (const stk of info.maStkMoi) stkToMaDiem.set(stk, maDiem);
  }

  // skuRows — 1 dòng/SKU, CHỈ TIÊU + THỰC TẾ CẢ CHUỖI (đúng khuôn "By items").
  // "Giá trị tồn" (bản 11.24) — dò ngược khớp ĐÚNG số liệu mẫu thật:
  // tonKho × GiaKmMart / (1 + TaxRate) — tức tồn kho được VALUE theo GIÁ
  // KHUYẾN MÃI MART, CHƯA GỒM VAT (ví dụ "Bia 333": tonKho=207985,
  // GiaKmMart=12000, TaxRate=0.1 -> 207985 × 12000/1.1 = 2,268,927,272.73,
  // khớp TUYỆT ĐỐI số liệu mẫu). Mã KHÔNG có GiaKmMart (chỉ áp dụng
  // MiniMart) rơi về GiaBanLe (chưa xác nhận bằng số liệu mẫu — mẫu KHÔNG
  // có dòng kiểu này để đối chiếu, nhưng là lựa chọn an toàn nhất).
  // resolveSkuName/resolveSupplier (bản mới, 21/12/2026) — DÙNG CHUNG cho
  // cả skuRows (dưới đây) LẪN buildDetailRows() (xem bên dưới trong file)
  // — ƯU TIÊN tên/NCC THẬT từ hệ thống (`skuDisplayNames` — xem
  // fetchSkuDisplayNames() ở trên, quét RIÊNG với lookback 730 ngày,
  // KHÔNG bó hẹp vào đúng [periodFrom, periodTo] của chiến dịch / dwh.SUPPLIER
  // qua lib/supplierLookup.js), CHỈ fallback về `sku.skuName` (tên admin
  // tự gõ lúc upload — có thể để TRỐNG, xem
  // etl/lib/promoCampaignImport.js:SKU_FIELDS) khi mã hàng CHƯA TỪNG bán
  // trong 730 ngày qua (SKU thật sự mới/campaign tương lai) — mirror ĐÚNG
  // tinh thần lib/forecastPostRunner.js (`names.tenHang || target.skuName
  // || ...`), để mã hàng MỚI vẫn hiện được tên nếu admin có điền, KHÔNG
  // BẮT BUỘC điền nếu mã đã có doanh số thật.
  function resolveSkuName(sku) {
    return skuDisplayNames.get(String(sku.maHang || '').trim()) || sku.skuName || 'Không có tên hàng trên hệ thống';
  }
  // .trim() ở ĐÚNG đây (không phải ở fetchSupplierInfoByMaHang(), vốn đã
  // tự trim nội bộ) — phòng hờ `sku.maHang`/`sku.skuCode` (đọc thẳng từ
  // dwh.PromoCampaignSkus, upload tay) lỡ dính khoảng trắng đệm, cùng
  // lớp lỗi "đệm khoảng trắng khiến lookup câm lặng không khớp" đã ghi ở
  // chú thích `fetchSupplierInfoByMaHang()` (lib/supplierLookup.js).
  function resolveSupplier(sku) {
    const maHang = String(sku.maHang || '').trim();
    const skuCode = String(sku.skuCode || '').trim();
    return supplierByMaHang.get(maHang) || supplierByMaHang.get(skuCode) || {};
  }

  const { skuRows, productRows } = buildSkuRowsAndProducts(skuMaster, { sales, stock, diemMapping, stkToMaDiem, projectionFactor }, sku => {
    // sumScopedSales/sumScopedStock (bản 14.26, SỬA LỖI THẬT — xem chú
    // thích đầy đủ ở storeMatchesApplyScope()) — TRƯỚC ĐÂY dùng
    // sales.byMaHangTotal/stock.byCodeTotal (tổng NATIONWIDE, không lọc
    // applyScope), khiến SKU chỉ khai "Mart" vẫn cộng cả doanh số/tồn kho
    // của MiniMart vào đúng cột "Doanh thu thực tế"/"Tồn kho" của sheet
    // này.
    const actual = sumScopedSales(sku, sales, stkToMaDiem, diemMapping);
    const stockQty = sumScopedStock(sku, stock, stkToMaDiem, diemMapping);
    const valuationPrice = (sku.giaKmMart ?? sku.giaBanLe) || 0;
    const taxRate = sku.taxRate || 0;
    const giaTriTon = stockQty * valuationPrice / (1 + taxRate);
    const supplier = resolveSupplier(sku);
    return {
      ...sku,
      skuName: resolveSkuName(sku),
      maNcc: supplier.maNcc || null,
      tenNcc: supplier.tenNcc || null,
      soLuongThucTe: actual.qty,
      doanhThuThucTe: actual.revenue,
      soLuongDuKien: actual.qty * projectionFactor,
      doanhThuDuKien: actual.revenue * projectionFactor,
      tyLeThucHien: divOrNull(actual.revenue, sku.doanhThuKeHoachTotal),
      tyLeDuKien: divOrNull(actual.revenue * projectionFactor, sku.doanhThuKeHoachTotal),
      tonKho: stockQty,
      giaTriTon
    };
  });

  return {
    campaign, skuMaster, skuRows, productRows, storeWeights, diemMapping, stkToMaDiem,
    planSkus: allSkus, planLimited: !!scope, // chỉ dùng cho weightWarnings(): chỉ tiêu trước khi cắt theo siêu thị được cấp, không đưa số ra báo cáo
    sales, stock, storeWideTotals, periodFrom, periodTo,
    totalCampaignDays, elapsedDays, projectionFactor
  };
}

// Chi tiết TỪNG (siêu thị, SKU) — cross-join đầy đủ (bản 11.24, GỘP 2
// sheet "Từng ST.CH"/"Từng sản phẩm" của file mẫu — cả 2 sheet đó CÙNG 1
// bảng chi tiết (STORE x SKU), chỉ khác Excel dùng slicer/pivot để LỌC
// xem theo 1 chiều hay chiều khác — ở đây trả THẲNG toàn bộ, người xem tự
// lọc/sắp xếp trên bảng web theo tên ST.CH hay tên hàng, không cần 2 báo
// cáo riêng).
// computeTinhTrangTon (bản 11.42, theo yêu cầu người dùng — dò lại công
// thức cột "Tình trạng Tồn kho chưa đảm bảo 50% so với kế hoạch" của file
// mẫu gốc, trước đây "bc-brg-weekly-post.md" ghi "không suy ra được công
// thức nhất quán"). Đối chiếu TRỰC TIẾP công thức thật trong sheet "Data
// chi tiết" của file mẫu gốc (người dùng gửi lại), công thức ĐỦ 3 nhánh
// theo ngành hàng:
//   =IF(AND(OR(NH="ultra fresh",NH="NKTT UF"),(Tồn-KH/số ngày)<0),
//        "chưa đảm bảo",
//     IF(AND(NH="Fresh",(Tồn-KH*3/số ngày)<0),"chưa đảm bảo",
//       IF(AND((thiếu hụt/2+Tồn)<0,
//              OR(NH="Bánh kẹo",NH="Đồ uống",NH="Hóa mỹ phẩm",NH="Thực phẩm")),
//          "chưa đảm bảo",0)))
// CHỈ triển khai 2 NHÁNH ĐẦU — hợp lý về đơn vị (so "Tồn kho" là SỐ LƯỢNG
// với "Kế hoạch/số ngày CTKM" cũng SỐ LƯỢNG):
//   - "Ultra Fresh"/"NKTT UF" (giao hàng 1 ngày/lần, theo chú thích CHÍNH
//     file mẫu): Tồn < Kế hoạch ÷ số ngày CTKM → "Chưa đảm bảo".
//   - "Fresh" (giao hàng 3 ngày/lần — SỬA ĐÚNG LẠI công thức thật,
//     "Tồn − Kế hoạch×3/số ngày" KHÔNG PHẢI "Tồn/3" như bản nháp đầu —
//     nghĩa là so Tồn với nhu cầu 3 NGÀY tới, không phải chia Tồn cho 3):
//     Tồn < Kế hoạch × 3 ÷ số ngày CTKM → "Chưa đảm bảo".
// CỐ Ý KHÔNG làm nhánh thứ 3 (Bánh kẹo/Đồ uống/Hóa mỹ phẩm/Thực phẩm) —
// công thức gốc "(DS thiếu hụt/2 + Tồn) < 0" CỘNG THẲNG "DS thiếu hụt"
// (ĐƠN VỊ TIỀN — thường ÂM hàng triệu/tỷ đồng khi SKU CHƯA ĐẠT đủ kế
// hoạch, chuyện BÌNH THƯỜNG giữa kỳ CTKM) VỚI "Tồn" (ĐƠN VỊ SỐ LƯỢNG —
// chỉ vài/vài chục) — SAI THỨ NGUYÊN NGAY TỪ CHÍNH FILE MẪU GỐC, khiến
// nhánh này GẦN NHƯ LUÔN ra "chưa đảm bảo" cho MỌI SKU chưa đạt đủ kế
// hoạch bất kể tồn kho thật còn bao nhiêu — KHÔNG replicate 1 công thức
// đã sai thứ nguyên ngay từ nguồn. 4 ngành hàng này để trống (không đánh
// giá) — người xem tự đối chiếu "SL tồn"/"SL kế hoạch" nếu cần.
function computeTinhTrangTon(row, totalCampaignDays) {
  const dept = (row.deptName || '').trim().toLowerCase();
  if (dept === 'ultra fresh' || dept === 'nktt uf') {
    return (row.tonKho - row.soLuongKeHoach / totalCampaignDays) < 0 ? 'Chưa đảm bảo' : '';
  }
  if (dept === 'fresh') {
    return (row.tonKho - (row.soLuongKeHoach * 3) / totalCampaignDays) < 0 ? 'Chưa đảm bảo' : '';
  }
  return '';
}

// Chỉ tiêu cả chuỗi được chia về siêu thị theo trọng số. Siêu thị thiếu trọng số thì chỉ tiêu của nó bằng 0, thiếu cả loại chuỗi thì chỉ tiêu mất hẳn khỏi các dòng theo siêu
// thị (bản 14.97): phải nói rõ trên báo cáo và ở trang nhập. etl/lib/promoWeightCheck.js có câu nhắc tương tự cho trang nhập, sửa thì sửa cả 2.
function weightWarnings({ planSkus: skuMaster, planLimited, storeWeights, diemMapping }) {
  if (!diemMapping.size) return []; // không đọc được trang Ánh xạ
  const byScope = new Map(); // phạm vi -> { maHangs, soLuong, doanhThu }
  for (const sku of skuMaster) {
    const isSplit = [sku.soLuongKeHoachMart, sku.doanhThuKeHoachMart, sku.soLuongKeHoachMini, sku.doanhThuKeHoachMini].some(v => v != null);
    const parts = isSplit
      ? [['Mart', sku.soLuongKeHoachMart, sku.doanhThuKeHoachMart], ['MiniMart', sku.soLuongKeHoachMini, sku.doanhThuKeHoachMini]]
      : [[sku.applyScope || 'All', sku.soLuongKeHoachTotal, sku.doanhThuKeHoachTotal]];
    for (const [scope, soLuong, doanhThu] of parts) {
      if (!soLuong && !doanhThu) continue;
      const acc = byScope.get(scope) || { maHangs: new Set(), soLuong: 0, doanhThu: 0 };
      acc.maHangs.add(sku.maHang); acc.soLuong += soLuong || 0; acc.doanhThu += doanhThu || 0;
      byScope.set(scope, acc);
    }
  }
  const out = [], missing = new Map();
  for (const [scope, t] of byScope) {
    const stores = [...diemMapping].filter(([maDiem]) => storeMatchesApplyScope(scope, maDiem, diemMapping));
    const without = stores.filter(([maDiem]) => !(storeWeights.byMaDiem.get(maDiem) > 0));
    if (without.length === stores.length && !planLimited) {
      const chain = scope === 'All' ? '' : ` ${scope}`;
      out.push(`Kế hoạch của ${t.maHangs.size} mã hàng${scope === 'All' ? '' : ` áp dụng${chain}`} (số lượng ${Math.round(t.soLuong).toLocaleString('vi-VN')}, doanh thu ${Math.round(t.doanhThu).toLocaleString('vi-VN')}đ) chưa chia được về siêu thị vì chưa có siêu thị${chain} nào có trọng số. `
        + 'Kế hoạch ở các dòng siêu thị, Mart, Mini Mart, Toàn chuỗi đang thiếu phần này, còn dòng ngành hàng và mã hàng vẫn đủ. Bổ sung ở etl-admin, trang "Chiến dịch khuyến mãi", sheet "Trong so sieu thi".');
    } else for (const [maDiem, info] of without) missing.set(maDiem, info.tenSieuThi || `${maDiem} (chưa khai tên)`);
  }
  if (missing.size) {
    const names = [...missing.values()];
    out.push(`${missing.size} siêu thị chưa có trọng số nên kế hoạch bằng 0: ${names.slice(0, 10).join(', ')}${names.length > 10 ? '...' : ''}. Siêu thị không tham gia chương trình thì bỏ qua câu nhắc này.`);
  }
  return out;
}

function buildDetailRows(data) {
  const { skuMaster, storeWeights, diemMapping, productRows } = data;
  // skuRowsByMaHang (bản mới, 21/12/2026) — TÁI DÙNG skuName/maNcc/tenNcc
  // ĐÃ TRA ở loadCampaignData():skuRows (xem resolveSkuName()/
  // resolveSupplier() phía trên trong file), KHÔNG tra lại lần 2 ở đây —
  // buildDetailRows() luôn được gọi SAU loadCampaignData() nên `productRows`
  // chắc chắn đã có sẵn trong `data`.
  const skuRowsByMaHang = new Map(productRows.map(r => [r.maHang, r]));
  // 1 dòng/(maDiem, maHang), khởi tạo SẴN đủ mọi tổ hợp = 0 — rồi CỘNG
  // DỒN VÀO đúng dòng khi gặp dữ liệu, thay vì tính lại allocateSkuTargetToStores()
  // (vòng lặp bên trong, tốn O(siêu thị) mỗi lần) cho MỖI dòng — vòng lặp
  // NGOÀI theo SKU (mirror buildStoreRows()), tính 1 lần/SKU rồi rải vào
  // đúng dòng của từng siêu thị.
  const byKey = new Map(); // `${maDiem}|${maHang}` -> row
  function getRow(maDiem, info, sku) {
    const key = `${maDiem}|${sku.maHang}`;
    let row = byKey.get(key);
    if (!row) {
      const resolved = skuRowsByMaHang.get(sku.maHang) || {};
      row = {
        maDiem, tenSieuThi: info.tenSieuThi || null, maHang: sku.maHang, skuCode: sku.skuCode,
        skuName: resolved.skuName || sku.skuName,
        maNcc: resolved.maNcc || null, tenNcc: resolved.tenNcc || null,
        deptName: resolved.deptName || sku.deptName || null,
        soLuongThucTe: 0, soLuongKeHoach: 0, doanhThuThucTe: 0, doanhThuKeHoach: 0, tonKho: 0, giaTriTon: 0
      };
      byKey.set(key, row);
    }
    return row;
  }

  for (const skus of groupByProduct(skuMaster)) {
    const [sku] = skus;
    for (const [maDiem, info] of diemMapping) if (info.loaiChuoi !== 'KHO') getRow(maDiem, info, sku); // đảm bảo CÓ dòng dù = 0
    eachProductFact(skus, data, {
      onSale: (maDiem, v) => { const row = getRow(maDiem, diemMapping.get(maDiem), sku); row.soLuongThucTe += v.qty; row.doanhThuThucTe += v.revenue; },
      onStock: (maDiem, qty, value) => { const row = getRow(maDiem, diemMapping.get(maDiem), sku); row.tonKho += qty; row.giaTriTon += value; }
    });
  }

  for (const sku of skuMaster) {
    const allocation = allocateSkuTargetToStores(sku, storeWeights, diemMapping);
    for (const [maDiem, t] of allocation) {
      const info = diemMapping.get(maDiem);
      const row = getRow(maDiem, info, sku);
      row.soLuongKeHoach += t.soLuongKeHoach;
      row.doanhThuKeHoach += t.doanhThuKeHoach;
    }
  }

  const totalCampaignDays = data.totalCampaignDays || 1;
  for (const row of byKey.values()) {
    row.doanhThuThieuHut = row.doanhThuThucTe - row.doanhThuKeHoach;
    row.tinhTrangTon = computeTinhTrangTon(row, totalCampaignDays);
  }
  return [...byKey.values()];
}

// buildCampaignHeader (bản 11.35, theo yêu cầu người dùng — "Báo cáo
// Weekly post cũng cần thể hiện thời gian ngày nào đến ngày nào trong báo
// cáo và tiêu đề tên theo chiến dịch") — dùng CHUNG cho cả 5 sheet
// "BRG Weekly Post" (lib/brgPost*Runner.js), mỗi runner tự gọi SAU KHI đã
// có `data` (từ loadCampaignData()) rồi gắn `displayTitle`/`periodLabel`
// vào kết quả trả về — routes/reports.js:/export (và rp-user ReportsPage.jsx)
// đọc 2 field MỚI này để hiện tên chiến dịch + khoảng ngày thay cho tiêu
// đề/khoảng ngày tĩnh cũ (báo cáo này KHÔNG có bộ lọc kiểu ngày nào để
// dùng được cơ chế token "{ngayBaoCao}" sẵn có — xem lib/reportTitleDate.js).
// Dùng NGUYÊN kỳ chiến dịch (StartDate–EndDate) — KHÔNG dùng periodTo (số
// ngày ĐÃ CÓ dữ liệu, đổi mỗi ngày) — vì đây là "tên/khoảng ngày CỦA CHIẾN
// DỊCH", ổn định suốt vòng đời báo cáo, khớp đúng cách hiển thị ở dropdown
// "Chiến dịch khuyến mãi" (rp-user) đã có sẵn.
function formatDateVN(d) {
  const dt = (d instanceof Date) ? d : new Date(d);
  return [dt.getUTCDate(), dt.getUTCMonth() + 1, dt.getUTCFullYear()]
    .map((n, i) => (i === 2 ? String(n) : String(n).padStart(2, '0')))
    .join('/');
}
// buildCampaignHeader (SỬA bản 11.48, theo yêu cầu người dùng — đối chiếu
// ảnh mẫu gốc "Thời gian CTKM"/"Thời gian cập nhật số liệu"/"Tồn kho" hiện
// NGAY trên báo cáo — TRƯỚC ĐÂY `periodLabel` CHỈ hiện đúng khoảng
// StartDate–EndDate của CẢ chiến dịch, KHÔNG hiện khoảng NGÀY THỰC TẾ đã
// dùng để tính "thực đạt"/"dự kiến" (`periodFrom`/`periodTo`, có thể NGẮN
// HƠN hẳn CTKM nếu campaign mới chạy vài ngày hoặc "Cập nhật số liệu tới
// ngày" đặt sớm hơn hôm nay), cũng KHÔNG hiện mốc snapshot Tồn kho đang
// dùng — gây khó phát hiện khi 1 trong 2 mốc đó bị cấu hình sai/cũ (đúng
// nguyên nhân nghi vấn của sự cố "SL/DS thực đạt luôn 0" đang điều tra).
// Nhận THẲNG `data` (kết quả đầy đủ loadCampaignData(), KHÔNG CHỈ
// `data.campaign` như trước) để đọc thêm `periodFrom`/`periodTo`/
// `stock.snapshotDate` — ĐÃ SỬA cả 5 nơi gọi hàm này (brgPost*Runner.js).
function buildCampaignHeader(data) {
  const campaign = data.campaign;
  const snapshotLabel = data.stock && data.stock.snapshotDate
    ? formatDateVN(data.stock.snapshotDate)
    : 'chưa có dữ liệu';
  return {
    displayTitle: `BRG Weekly Post — ${campaign.name}`,
    periodLabel: `Thời gian CTKM: ${formatDateVN(campaign.startDate)} – ${formatDateVN(campaign.endDate)}`
      + ` · Thời gian cập nhật số liệu: ${formatDateVN(data.periodFrom)} – ${formatDateVN(data.periodTo)}`
      + ` · Tồn kho: cập nhật tới ${snapshotLabel}`,
    // Chiến dịch chưa bắt đầu -> khoảng số liệu rỗng, tên file dùng ngày xuất.
    dataRange: data.periodFrom <= data.periodTo ? { from: data.periodFrom, to: data.periodTo } : null
  };
}

module.exports = {
  SALES_DOMAIN, STOCK_DOMAIN,
  loadCampaign, listCampaigns, loadSkuMaster, loadStoreWeights, allocateSkuTargetToStores, weightWarnings,
  fetchActualSales, fetchCurrentStock, divOrNull, loadCampaignData, buildStoreRows, buildDetailRows,
  buildCampaignHeader
};
