// lib/topSellingZeroStockRunner.js — SourceType='topZeroStock': báo cáo
// riêng "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)", KHÔNG phải SELECT phẳng theo
// definition.columns như 'directDb' — bộ máy này TỰ:
//   1. Tính tổng Qty bán mỗi thực thể (EntityCode = "<MaChiNhánh>_<MaHàng>",
//      xem "Mã thực thể" ở hướng_dẫn_báo_cáo.md mục 6) trong khoảng ngày
//      xếp hạng người dùng chọn (filterValues.rankWindow), CHỈ những thực
//      thể có bán > 0 trong kỳ (hàng không nhập/không bán mà tồn = 0 không
//      tính là "hết hàng" — yêu cầu đã chốt với người dùng).
//   2. Với MỌI thực thể có bán > 0 trong kỳ (chưa cắt Top N vội), tính TỒN
//      KHO ƯỚC TÍNH HÔM NAY = Tồn cuối kỳ NGÀY HÔM QUA (dòng gần nhất
//      trước hôm nay trong stockDomain) − Số lượng bán HÔM NAY (không phụ
//      thuộc rankWindow — LUÔN là hôm nay, xem xác nhận người dùng: "hàng
//      ngày tính lại tồn kho và chuyển tồn cuối ngày HN sang đầu ngày hôm
//      sau"), và KHÔNG cộng lại hàng đã nhập trong ngày (dù từ NCC hay
//      điều chuyển) — vì mục đích là phát hiện thực ra đã hết hàng từ tồn
//      cũ, không bị "che" bởi lô hàng vừa về (xem xác nhận người dùng
//      "không phụ thuộc hàng nhập").
//   3. Chỉ giữ lại thực thể có tồn ước tính <= ngưỡng (definition.threshold,
//      mặc định 0 — sửa được sau qua DefinitionJson mà KHÔNG cần đổi code).
//   4. Xếp hạng Top N (bản 9.43, filterValues.topLimit — '50'/'100', người
//      xem tự chọn; KHÔNG khai thì rơi về definition.topN, mặc định 50) —
//      bản 12.78 (SỬA LỖI THẬT, theo yêu cầu người dùng: "top 50 của từng
//      siêu thị thì hơi ít, phải là top 50 của CHUỖI") — Top N tính theo
//      TỔNG số lượng bán CỘNG DỒN CẢ CHUỖI của CÙNG 1 Mã hàng (không còn
//      xếp hạng riêng từng chi nhánh — trước đây 1 chi nhánh bán ít vẫn có
//      thể lọt "Top 50 của chi nhánh đó" dù chỉ bán 2-3 cái, không phản
//      ánh đúng "mặt hàng bán chạy THẬT"). Sau khi chọn ra ĐÚNG N Mã hàng
//      bán chạy nhất toàn chuỗi, hiển thị MỌI dòng (Chi nhánh, Mã hàng)
//      trong N mã đó có tồn kho ước tính <= ngưỡng — 1 mã có thể xuất hiện
//      ở NHIỀU chi nhánh cùng lúc nếu hết hàng ở nhiều nơi, nên tổng số
//      DÒNG hiển thị có thể NHIỀU HƠN N (N giới hạn số MÃ HÀNG, không giới
//      hạn số dòng).
//   5. TUỲ CHỌN (định nghĩa qua DefinitionJson, KHÔNG hardcode bảng/điều
//      kiện trạng thái trong code — DBA tự đặt trong VIEW nguồn, xem
//      bc-ton-kho-0.md): thêm 4 cột thông tin "Chờ nhập"/"Đã
//      nhập" (mỗi loại tách NCC/Điều chuyển) — đọc từ 4 domain riêng do
//      người dùng CHỌN LÚC TẠO BÁO CÁO (pendingSupplierDomain/
//      pendingTransferDomain/receivedSupplierDomain/receivedTransferDomain),
//      KHÔNG ảnh hưởng tới việc xác định tồn=0 ở bước 3/4 — chỉ hiển thị
//      thêm thông tin tham khảo.
//   5b. TUỲ CHỌN RIÊNG (bản 9.95, theo yêu cầu người dùng) — cờ
//      `useDonDatHangForNcc: true` TÁI DÙNG domain `don_dat_hang` (đã đồng
//      bộ sẵn cho 6 báo cáo "Đơn đặt hàng"/...) để tự tính 2 cột "Chờ nhập
//      (NCC)"/"Đã nhập hôm nay (NCC)" THAY CHO việc đọc
//      pendingSupplierDomain/receivedSupplierDomain (2 domain đó bỏ trống
//      khi dùng cờ này — KHÔNG cần DBA xây VIEW/job riêng mới cho 2 cột
//      NCC) — xem lib/donDatHangTonKhoHelper.js + bc-ton-kho-0.md mục "Chờ
//      nhập/Đã nhập (NCC) — tái dùng don_dat_hang". Cột "...(Điều chuyển)"
//      KHÔNG áp dụng được (don_dat_hang chỉ có dữ liệu NCC) — vẫn cần
//      pendingTransferDomain/receivedTransferDomain riêng nếu muốn 2 cột đó.
//      `pendingWindowDays` (tuỳ chọn, mặc định 90) — số ngày tính "Chờ
//      nhập" ngược về trước, xem lib/donDatHangTonKhoHelper.js.
//
// DefinitionJson bắt buộc: { salesDomain, stockDomain } — xem bc-ton-kho-0.md cho
// mẫu VIEW + cấu hình job đầy đủ (2 job "Theo bảng", BẬT "Giữ lịch sử theo
// ngày"). Tuỳ chọn: topN (mặc định 50), threshold (mặc định 0),
// dataSourceId, 4 domain "Chờ nhập"/"Đã nhập" nói trên (bỏ trống domain
// nào thì cột đó không hiện trong kết quả — không bắt buộc cấu hình đủ cả
// 4), và useDonDatHangForNcc/pendingWindowDays nói ở mục 5b.
//
// filterValues: { rankWindow: '1'|'7'|'30'|'daily' (mặc định '1'),
//                 branches: [MaChiNhanh,...] (rỗng/bỏ trống = tất cả; chỉ lọc dòng hiện ra, KHÔNG đổi xếp hạng cả chuỗi),
//                 topLimit: '50'|'100' (TUỲ CHỌN, mặc định definition.topN) }.
//
// Dimensions domain salesDomain/stockDomain PHẢI có sẵn MaChiNhanh/
// TenChiNhanh/MaHangHienThi/TenHang (tick khi tạo job etl-admin) — dùng để
// hiển thị, không cần tách lại từ EntityCode. 4 domain "Chờ nhập"/"Đã nhập"
// CHỈ cần Measures (không cần Dimensions) — chỉ tra theo EntityCode đã có
// sẵn từ salesDomain/stockDomain.
const { sql, getPool } = require('../db');
const { loadKhoStkIds, khoExclusionSql } = require('./diemStkMapping');
const { getPoolForDataSource } = require('./dataSourcePool');
const { todayUTC, loadLatestMeasureBefore, loadLatestMeasure, loadSumOnDate } = require('./reportFactsHelpers');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { loadClosedStkIds } = require('./closedStores');
const { describeFreshness } = require('./dataFreshness');
const { loadDonDatHangPendingReceivedByEntity } = require('./donDatHangTonKhoHelper');

const RANK_WINDOWS = ['1', '7', '30', 'daily'];

// '1'/'7'/'30' tính theo ngày ĐÃ CHỐT SỔ, kết thúc ở HÔM QUA — dữ liệu
// TRONG NGÀY hôm nay thường chưa đồng bộ đủ (job etl chạy theo lịch, xem
// jobs/scheduler.js). 'daily' là lựa chọn RIÊNG cho người dùng muốn xem
// trong ngày. Đây CHỈ dùng để chọn TOP N bán chạy — tồn kho ước tính ở
// bước 3 LUÔN dùng "hôm nay" thật, độc lập với lựa chọn này.
function resolveDateRange(rankWindow) {
  const today = todayUTC();
  if (rankWindow === 'daily') {
    return { from: today, to: today };
  }
  const days = rankWindow === '7' ? 7 : rankWindow === '30' ? 30 : 1;
  const to = new Date(today);
  to.setUTCDate(to.getUTCDate() - 1);
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - (days - 1));
  return { from, to };
}

function formatDateVN(d) {
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian") — báo cáo này CÓ 2 khái niệm
// thời gian KHÁC NHAU (xem chú thích đầu file): khoảng XẾP HẠNG doanh số
// bán (rankWindow, người xem tự chọn) VÀ tồn kho ước tính LUÔN tính tại
// "hôm nay" (độc lập rankWindow) — periodLabel nêu RÕ CẢ 2, tránh hiểu
// nhầm "khoảng ngày" áp dụng luôn cho số tồn kho hiển thị.
function buildPeriodLabel(from, to, freshness) {
  const rangeLabel = from.getTime() === to.getTime() ? `ngày ${formatDateVN(from)}` : `từ ${formatDateVN(from)} đến ${formatDateVN(to)}`;
  return `Xếp hạng theo doanh số bán ${rangeLabel} · ${freshness.label}`;
}

// width — trọng số bề rộng cột lúc XUẤT Excel/PDF (mặc định 1 nếu bỏ
// trống, xem lib/compositeReportRunner.js đầu file cho quy ước chung) — tên
// chi nhánh/tên hàng cần RỘNG HƠN hẳn cột số, không khai thì lib/exportPdf.js
// chia đều 9 cột (khi khai đủ 4 domain Chờ/Đã nhập) làm chữ đè lên nhau.
function describeColumns(definition) {
  const columns = [
    // stt (bản 9.44, theo yêu cầu người dùng) — gán giá trị SAU bằng
    // assignSttIfPresent (xem cuối runTopZeroStockReport).
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'chiNhanh', label: 'Chi nhánh', width: 1.6 },
    { key: 'maHang', label: 'Mã hàng', width: 0.8 },
    { key: 'tenHang', label: 'Tên hàng', width: 1.6 },
    // chainQtySold (bản 12.78, theo review độc lập) — hiện RÕ tổng SL bán
    // CẢ CHUỖI của đúng Mã hàng này (tiêu chí xếp hạng CHÍNH, quyết định
    // Mã hàng nào lọt Top N) — không hiện số này, người xem dễ tưởng bảng
    // "không theo thứ tự" vì "Số lượng bán (trong kỳ)" ở cột kế bên chỉ là
    // số CỦA RIÊNG chi nhánh đang xem ở dòng đó, không phải số dùng để
    // xếp hạng.
    { key: 'chainQtySold', label: 'Tổng SL bán (cả chuỗi)', width: 1 },
    { key: 'soLuongBan', label: 'Số lượng bán (trong kỳ, chi nhánh này)', width: 1 },
    // tonKhoHomQua/soLuongBanHomNay (bản 9.36, theo yêu cầu người dùng) —
    // hiện rõ 2 số dùng để TÍNH tonKho (Tồn hôm qua − Bán hôm nay = Tồn
    // hiện tại), để người xem tự đối chiếu được phép tính thay vì chỉ thấy
    // kết quả cuối — CỐ Ý tách riêng "Bán hôm nay" với "soLuongBan" ở trên
    // (số đó theo rankWindow người dùng chọn, có thể là 7/30 ngày, KHÔNG
    // phải số dùng trong công thức tồn kho — công thức LUÔN dùng đúng hôm
    // nay, xem resolveDateRange()/bước 3 ở runTopZeroStockReport()).
    { key: 'tonKhoHomQua', label: 'Tồn kho hôm qua', width: 1 },
    { key: 'soLuongBanHomNay', label: 'Bán hôm nay', width: 1 },
    { key: 'tonKho', label: 'Tồn kho hiện tại', width: 1 }
  ];
  if (definition.pendingSupplierDomain || definition.useDonDatHangForNcc) columns.push({ key: 'choNhapNCC', label: 'Chờ nhập (NCC)', width: 1 });
  if (definition.pendingTransferDomain) columns.push({ key: 'choNhapDieuChuyen', label: 'Chờ nhập (Điều chuyển)', width: 1.1 });
  if (definition.receivedSupplierDomain || definition.useDonDatHangForNcc) columns.push({ key: 'daNhapNCC', label: 'Đã nhập hôm nay (NCC)', width: 1.1 });
  if (definition.receivedTransferDomain) columns.push({ key: 'daNhapDieuChuyen', label: 'Đã nhập hôm nay (Điều chuyển)', width: 1.2 });
  return columns;
}

async function resolvePool(definition) {
  if (definition.dataSourceId) return getPoolForDataSource(definition.dataSourceId);
  return getPool('DWH');
}

// topLimit (bản 9.43, theo yêu cầu người dùng — "lọc lấy tồn top 100, lấy
// tồn top 50") — filterValues.topLimit (TUỲ CHỌN, '50'/'100', xem filter
// "topLimit" ở scripts/seedTopZeroStockReport.js) GHI ĐÈ definition.topN
// NGAY LÚC XEM, không cần sửa DefinitionJson/chạy lại seed script mỗi khi
// đổi cỡ top. KHÔNG truyền (báo cáo cũ chưa khai filter này, HOẶC chưa
// đụng tới dropdown lúc xem trên web) -> rơi về definition.topN như trước,
// không đổi hành vi.
//
// 'all' (bản 9.47, theo yêu cầu người dùng — "khi chọn gửi email cũng
// phải cho mình chọn top 50, top 100 hoặc không chọn là gửi tất cả") —
// THÊM lựa chọn thứ 3 "Tất cả" (topN = Infinity, `.slice(0, Infinity)`
// bên dưới tự trả nguyên mảng) — dùng cho LỊCH GỬI EMAIL (admin CHỦ ĐỘNG
// chọn "Tất cả" trong ô cấu hình bộ lọc cố định, xem
// rp-user/.../EmailSchedulesPage.jsx) hoặc xem trực tiếp trên web. KHÁC hẳn
// "không khai filterValues.topLimit" ở trên (vẫn rơi về definition.topN=50
// như cũ) — "Tất cả" PHẢI được CHỌN RÕ, không suy luận ngầm từ việc bỏ
// trống, để không âm thầm đổi hành vi xem báo cáo trên web (trước giờ bỏ
// trống luôn ngầm hiểu Top 50, tránh bảng quá dài làm nặng trình duyệt).
const TOP_LIMITS = ['50', '100'];

// pagination (bản 11.30, theo yêu cầu người dùng — audit hiệu năng báo
// cáo: lựa chọn "Tất cả" (topN=Infinity, xem chú thích dưới) KHÔNG giới
// hạn trên — báo cáo PHẲNG (không nhóm/subtotal), AN TOÀN để cắt hiển thị
// đơn giản, xem applyDisplayCap() ở lib/reportCellFormat.js) — CHỈ cắt khi
// gọi từ /run (`capForDisplay=true`), /export vẫn nhận ĐỦ dòng như cũ.
async function runTopZeroStockReport(definition, filterValues = {}, pagination) {
  if (!definition.salesDomain || !definition.stockDomain) {
    throw new Error('Báo cáo thiếu cấu hình salesDomain/stockDomain (topZeroStock)');
  }
  const pool = await resolvePool(definition);
  const topN = filterValues.topLimit === 'all'
    ? Infinity
    : TOP_LIMITS.includes(String(filterValues.topLimit))
      ? Number(filterValues.topLimit)
      : (Number(definition.topN) > 0 ? Number(definition.topN) : 50);
  const threshold = Number.isFinite(Number(definition.threshold)) ? Number(definition.threshold) : 0;
  const rankWindow = RANK_WINDOWS.includes(filterValues.rankWindow) ? filterValues.rankWindow : '1';
  const { from, to } = resolveDateRange(rankWindow);
  const today = todayUTC();
  const branchFilter = Array.isArray(filterValues.branches) ? filterValues.branches.filter(Boolean).map(v => String(v).trim()) : []; // giá trị ô chọn có thể kèm dấu cách ở cuối

  // Bước 1+2 — tổng Qty bán mỗi thực thể trong kỳ XẾP HẠNG (rankWindow),
  // chỉ nơi có bán > 0.
  const salesRequest = pool.request();
  salesRequest.input('domain', sql.VarChar(50), definition.salesDomain);
  salesRequest.input('dateFrom', sql.Date, from);
  salesRequest.input('dateTo', sql.Date, to);
  let salesWhere = 'Domain = @domain AND EventDate >= @dateFrom AND EventDate <= @dateTo';
  // Ô "Chi nhánh" KHÔNG đưa vào câu này (bản 14.97): Top N và "Tổng SL bán (cả chuỗi)" luôn tính trên cả chuỗi, chọn chi nhánh chỉ để lọc dòng
  // hiện ra ở dưới. Kho và cửa hàng đã đóng cửa thì loại hẳn, cả khi xếp hạng.
  const excludedStkIds = new Set([...await loadKhoStkIds(), ...await loadClosedStkIds(today)]);
  const storeCondition = khoExclusionSql(salesRequest, 'MaChiNhanh', excludedStkIds);
  if (storeCondition) salesWhere += ` AND ${storeCondition}`;
  const salesResult = await salesRequest.query(`
    SELECT
      EntityCode,
      MAX(MaChiNhanh) AS BranchCode,
      MAX(JSON_VALUE(Dimensions, '$.TenChiNhanh')) AS BranchName,
      MAX(MaHangHienThi) AS SkuCode,
      MAX(JSON_VALUE(Dimensions, '$.TenHang')) AS ItemName,
      SUM(CAST(JSON_VALUE(Measures, '$.SoLuongBan') AS DECIMAL(18,4))) AS QtySold
    FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE ${salesWhere}
    GROUP BY EntityCode
    HAVING SUM(CAST(JSON_VALUE(Measures, '$.SoLuongBan') AS DECIMAL(18,4))) > 0
  `);
  const freshness = await describeFreshness(pool, [definition.stockDomain, definition.salesDomain], 'Tồn kho');
  if (!salesResult.recordset.length) return { columns: describeColumns(definition), rows: [], warnings: freshness.warnings, periodLabel: buildPeriodLabel(from, to, freshness) };

  // topSkuCodes (bản 12.78, SỬA LỖI THẬT — theo yêu cầu người dùng: "top 50
  // của từng siêu thị thì hơi ít, phải là top 50 của CHUỖI") — CỘNG DỒN số
  // lượng bán của CÙNG 1 Mã hàng (SkuCode) qua TẤT CẢ chi nhánh trong kỳ
  // xếp hạng, rồi chọn ra ĐÚNG N Mã hàng có TỔNG CẢ CHUỖI cao nhất — đây
  // mới là "mặt hàng bán chạy nhất", KHÔNG xếp hạng riêng từng chi nhánh
  // nữa (trước đây 1 chi nhánh bán rất ít vẫn có "Top 50 của riêng chi
  // nhánh đó", dù mặt hàng đứng Top chỉ bán 2-3 cái — không phản ánh đúng
  // "bán chạy").
  const chainQtyBySku = new Map();
  for (const row of salesResult.recordset) {
    chainQtyBySku.set(row.SkuCode, (chainQtyBySku.get(row.SkuCode) || 0) + row.QtySold);
  }
  // Thêm tiêu chí phụ `a[0].localeCompare(b[0])` (SỬA theo review độc lập)
  // — SQL Server KHÔNG đảm bảo thứ tự trả về của GROUP BY khi không có
  // ORDER BY, nên nếu 2 Mã hàng có ĐÚNG cùng tổng số lượng ở ranh giới
  // Top N, chỉ sort theo tổng (ổn định nhưng phụ thuộc thứ tự ngẫu nhiên
  // từ SQL) có thể đổi mã nào lọt Top N giữa các lần chạy dù dữ liệu không
  // đổi — thêm so sánh theo Mã hàng cho kết quả LUÔN giống nhau khi hoà.
  const topSkuCodes = new Set(
    [...chainQtyBySku.entries()]
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .slice(0, topN)
      .map(([skuCode]) => skuCode)
  );

  // Dòng được hiện: mã lọt Top N của cả chuỗi, ở chi nhánh đang chọn (không chọn = mọi chi nhánh). Lọc trước khi tra tồn kho cho nhẹ.
  const visibleRows = salesResult.recordset.filter(row => topSkuCodes.has(row.SkuCode)
    && (!branchFilter.length || branchFilter.includes(String(row.BranchCode || '').trim())));
  const entityCodes = visibleRows.map(r => r.EntityCode);

  // Bước 3 + Bước 5 (tuỳ chọn) — tồn kho ƯỚC TÍNH HÔM NAY = tồn "hôm qua"
  // (dòng gần nhất TRƯỚC hôm nay trong stockDomain) − bán "hôm nay" (LUÔN
  // đúng ngày hôm nay, KHÔNG theo rankWindow) — độc lập hàng nhập trong
  // ngày. Cộng 4 cột thông tin thêm, chỉ query domain nào THẬT SỰ
  // được cấu hình (definition.*Domain), không ép phải khai đủ cả 4.
  // useDonDatHangForNcc (bản 9.95) — THAY cho pendingSupplierDomain/
  // receivedSupplierDomain (2 domain riêng chưa từng xây), tính "Chờ
  // nhập"/"Đã nhập" NCC từ domain don_dat_hang đã có sẵn — xem mục 5b đầu
  // file + lib/donDatHangTonKhoHelper.js. KHÔNG gọi loadLatestMeasure/
  // loadSumOnDate cho 2 domain NCC nữa khi cờ này bật (tránh query domain
  // rỗng/không tồn tại vô ích).
  const [yesterdayStockByEntity, todaySalesByEntity, pendingSupplierByEntity, pendingTransferByEntity, receivedSupplierByEntity, receivedTransferByEntity, donDatHangNcc] = await Promise.all([
    loadLatestMeasureBefore(pool, definition.stockDomain, entityCodes, 'SoLuongTon', today),
    loadSumOnDate(pool, definition.salesDomain, entityCodes, 'SoLuongBan', today),
    (definition.pendingSupplierDomain && !definition.useDonDatHangForNcc) ? loadLatestMeasure(pool, definition.pendingSupplierDomain, entityCodes, 'SoLuongChoNhap') : Promise.resolve(new Map()),
    definition.pendingTransferDomain ? loadLatestMeasure(pool, definition.pendingTransferDomain, entityCodes, 'SoLuongChoNhap') : Promise.resolve(new Map()),
    (definition.receivedSupplierDomain && !definition.useDonDatHangForNcc) ? loadSumOnDate(pool, definition.receivedSupplierDomain, entityCodes, 'SoLuongDaNhap', today) : Promise.resolve(new Map()),
    definition.receivedTransferDomain ? loadSumOnDate(pool, definition.receivedTransferDomain, entityCodes, 'SoLuongDaNhap', today) : Promise.resolve(new Map()),
    definition.useDonDatHangForNcc ? loadDonDatHangPendingReceivedByEntity(pool, { today, pendingWindowDays: definition.pendingWindowDays }) : Promise.resolve(null)
  ]);

  // Bước 4 — CHỈ xét Mã hàng đã lọt Top N toàn chuỗi (topSkuCodes), rồi
  // trong đó chỉ giữ dòng (Chi nhánh, Mã hàng) có tồn ƯỚC TÍNH <= ngưỡng.
  // Không có dòng tồn kho "hôm qua" nào (chưa từng đồng bộ) -> KHÔNG đủ căn
  // cứ kết luận hết hàng, loại bỏ thay vì coi như 0.
  const candidates = [];
  for (const row of visibleRows) {
    const yesterdayStock = yesterdayStockByEntity.get(row.EntityCode);
    if (yesterdayStock === undefined || yesterdayStock === null) continue;
    const todaySales = todaySalesByEntity.get(row.EntityCode) || 0;
    const estimatedStock = yesterdayStock - todaySales;
    if (estimatedStock > threshold) continue;
    candidates.push({
      chiNhanh: row.BranchName || row.BranchCode,
      branchCode: row.BranchCode || '',
      maHang: row.SkuCode,
      tenHang: row.ItemName,
      chainQtySold: chainQtyBySku.get(row.SkuCode),
      soLuongBan: row.QtySold,
      tonKhoHomQua: yesterdayStock,
      soLuongBanHomNay: todaySales,
      tonKho: estimatedStock,
      // SỬA LỖI THẬT (bản 11.71, CÙNG LỖI phát hiện qua "Ngày nhập cuối" ở
      // lib/coreZeroStockRunner.js — xem chú thích đầy đủ ở đó) —
      // `donDatHangNcc.choNhapNccByEntity`/`daNhapNccByEntity` (từ
      // lib/donDatHangTonKhoHelper.js, khoá "<STK_ID>_<SKU_CODE>" vì domain
      // `don_dat_hang` không có SKU_ID thô) KHÔNG thể tra bằng `row.EntityCode`
      // (khoá "<STK_ID>_<SKU_ID>" của domain tonkho_sku/banhang_sku, khác hẳn
      // SKU_CODE) — LUÔN trả undefined, "Chờ nhập (NCC)"/"Đã nhập hôm nay
      // (NCC)" hiện trống dù dùng cờ `useDonDatHangForNcc`. Tra lại bằng
      // `${row.BranchCode}_${row.SkuCode}` (BranchCode=STK_ID, SkuCode=SKU_CODE
      // — đã có sẵn trên row, cùng khoá donDatHangTonKhoHelper.js tạo ra).
      // .trim() BranchCode (bản 11.71) — MaChiNhanh KHÔNG tự trim ở câu SQL
      // phía trên (khác c.MaChiNhanh ở coreZeroStockRunner.js, đã tự trim qua
      // loadLatestDimensionsForDomain()) — STK_ID nguồn DSMART16 là CHAR cố
      // định độ dài, có thể đệm khoảng trắng, phải trim mới khớp khoá đã trim
      // ở donDatHangTonKhoHelper.js.
      ...((definition.pendingSupplierDomain || definition.useDonDatHangForNcc) ? {
        choNhapNCC: definition.useDonDatHangForNcc
          ? (donDatHangNcc.choNhapNccByEntity.get(`${String(row.BranchCode || '').trim()}_${row.SkuCode}`) ?? null)
          : (pendingSupplierByEntity.get(row.EntityCode) ?? null)
      } : {}),
      ...(definition.pendingTransferDomain ? { choNhapDieuChuyen: pendingTransferByEntity.get(row.EntityCode) ?? null } : {}),
      ...((definition.receivedSupplierDomain || definition.useDonDatHangForNcc) ? {
        daNhapNCC: definition.useDonDatHangForNcc
          ? (donDatHangNcc.daNhapNccByEntity.get(`${String(row.BranchCode || '').trim()}_${row.SkuCode}`) ?? null)
          : (receivedSupplierByEntity.get(row.EntityCode) ?? null)
      } : {}),
      ...(definition.receivedTransferDomain ? { daNhapDieuChuyen: receivedTransferByEntity.get(row.EntityCode) ?? null } : {})
    });
  }

  // Bước 4b (bản 12.78, THAY xếp hạng riêng từng chi nhánh bằng sắp xếp
  // hiển thị — việc CHỌN Top N Mã hàng đã xong ở topSkuCodes, bước này chỉ
  // còn sắp XẾP THỨ TỰ hiển thị, không cắt bớt dòng nào nữa) — ưu tiên từ
  // trên xuống: (1) Mã hàng có TỔNG CẢ CHUỖI cao hơn lên trước (đúng thứ
  // hạng "bán chạy toàn chuỗi"), (2) cùng Mã hàng thì chi nhánh bán nhiều
  // hơn (trong kỳ) lên trước, (3) cùng mức đó thì tồn kho GẦN 0 HƠN lên
  // trước (tồn = 0 ưu tiên nhất, tồn âm CÀNG ÍT ưu tiên càng cao — `tonKho`
  // giảm dần xếp đúng thứ tự này vì 0 > -2 > -200).
  for (const row of candidates) delete row.branchCode; // field nội bộ, không thuộc describeColumns()
  candidates.sort((a, b) => (b.chainQtySold - a.chainQtySold) || (b.soLuongBan - a.soLuongBan) || (b.tonKho - a.tonKho));
  // Người chỉ được cấp vài siêu thị vẫn thấy đúng danh sách Top của chuỗi, nhưng không thấy số của cả chuỗi (quy tắc A12).
  if (Array.isArray(filterValues.__storeScope)) for (const row of candidates) row.chainQtySold = null;
  const rows = candidates;

  const columns = describeColumns(definition);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination);
  assignSttIfPresent(cappedRows, columns);
  return { columns, rows: cappedRows, warnings: [...freshness.warnings, ...(warnings || [])], periodLabel: buildPeriodLabel(from, to, freshness) };
}

module.exports = { runTopZeroStockReport, resolveDateRange, RANK_WINDOWS };
