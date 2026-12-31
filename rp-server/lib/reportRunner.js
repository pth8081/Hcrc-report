// lib/reportRunner.js — Tải định nghĩa báo cáo (app.ReportCatalog) và chạy
// đúng SourceType (directDb/apiReport/apiRealtime/externalApi), tách ra từ
// routes/reports.js để dùng chung với jobs/reportEmailScheduler.js (gửi báo
// cáo qua email theo lịch cũng cần chạy đúng logic này, không phải chỉ khi
// có request HTTP từ rp-user).
const { sql, getPool } = require('../db');
const { vietnamTodayISO } = require('./doanhThuTongHopHcrcRunner');
const { getPoolForDataSource } = require('./dataSourcePool');
const { runReport, runFirstPage, fetchGroupedWeightedAverage, fetchGrandTotal, countRows, countRowsByDay, streamRowsBetween, projectColumns, describeColumns } = require('./reportEngine');
const { loadKhoStkIds, directDbKhoField } = require('./diemStkMapping');
const { loadStoreScope, narrowStoreFilters, SHARED_DOMAIN_RE, emptyScopeWarning } = require('./storeScope');
const { isRevenueReport, withClosedStoreFilter, loadRevenueStores, loadClosedStkIds, addClosedStoresNote } = require('./closedStores');
const { describeUpdatedTo, describeFirstDate } = require('./dataFreshness');
const { updatedText } = require('./reportTitleDate');
const { dataSourcesOf } = require('./reportDataSources');
const { withRequestCache } = require('./reportHeavyDataCache');
const { runApiReport, runApiReportAllPages } = require('./apiReportClient');
const { runExternalReport } = require('./externalReportClient');
const { runCompositeReport } = require('./compositeReportRunner');
const { runTopZeroStockReport } = require('./topSellingZeroStockRunner');
const { runCoreZeroStockReport } = require('./coreZeroStockRunner');
const { runStockThresholdReport } = require('./stockThresholdRunner');
const { runStockAlertReport } = require('./stockAlertRunner');
const { runPurchaseOrderReport } = require('./purchaseOrderRunner');
const { runNganhHangBrgReport } = require('./nganhHangBrgRunner');
const { runDoanhThuSkuSheet, loadDailyB2B } = require('./doanhThuSkuSheets');
const { activeDefinition } = require('./reportSheets');
const { runDoanhThuTongHopHcrcReport } = require('./doanhThuTongHopHcrcRunner');
const { runKinhDoanhTuanReport } = require('./kinhDoanhTuanRunner');
const { runKhachHangTuanReport } = require('./khachHangTuanRunner');
const { runBrgPostByItemsReport } = require('./brgPostByItemsRunner');
const { runBrgPostByStoreReport } = require('./brgPostByStoreRunner');
const { runBrgPostRankingsReport } = require('./brgPostRankingsRunner');
const { runBrgPostRecapReport } = require('./brgPostRecapRunner');
const { runBrgPostDetailReport } = require('./brgPostDetailRunner');
const { runBrgWeeklyPostReport } = require('./brgWeeklyPostRunner');
const { runDioNganhHangReport } = require('./dioNganhHangRunner');
const { runDoanhThuMtdKeHoachReport } = require('./doanhThuMtdKeHoachRunner');
const { runDoanhThuMtdSieuThiReport } = require('./doanhThuMtdSieuThiRunner');
const { runDoanhThuNganhHangMtdKeHoachReport } = require('./doanhThuNganhHangMtdKeHoachRunner');
const { runPhuHangCoreChiTietReport, runPhuHangCoreRecapReport } = require('./phuHangCoreRunner');
const { runVoucherThuHoiReport } = require('./voucherThuHoiRunner');
const { runPushSaleReport } = require('./pushSaleRunner');
const { runTichDiemReport } = require('./tichDiemRunner');
const { runForecastPostReport } = require('./forecastPostRunner');
const { runTop200SaleReport } = require('./top200SaleRunner');
const { runTruyXuatHangHoaReport } = require('./truyXuatHangHoaRunner');
const { runAsmReport } = require('./asmRunner');
const { runCustomerProfileReport } = require('./customerProfileRunner');
const { runKeHoachNhapHangReport } = require('./kehoachNhapHangRunner');
const { runTheKhachHangReport } = require('./theKhachHangRunner');
const { assignSttIfPresent, REPORT_ROW_SAFETY_CAP: EXPORT_SAFETY_CAP } = require('./reportCellFormat');

// Cache ngắn hạn (bản 12.82, theo yêu cầu người dùng — "chuyển báo cáo
// trên desktop vẫn bị chậm") — TRƯỚC ĐÂY loadDefinition() đọc thẳng
// app.ReportCatalog MỖI LẦN gọi (GET /:reportId lúc hiện bộ lọc, POST
// /:reportId/run lúc chạy), dù DefinitionJson của 1 báo cáo HẦU NHƯ không
// đổi giữa các lần người dùng bấm liên tiếp — mỗi lần chuyển báo cáo đều
// cộng thêm 1 round-trip CSDL không cần thiết. Mirror ĐÚNG mẫu cache đã có
// ở lib/permissions.js:getUserContext() (TTL 60 giây, invalidate tức thì
// khi admin sửa/xoá qua routes/reportCatalog.js) — KHÔNG cache ở tầng
// khác (vd rp-user) vì admin cần thấy thay đổi ngay sau khi lưu, không
// chờ hết TTL.
const DEFINITION_CACHE_TTL_MS = 60 * 1000;
const definitionCache = new Map(); // reportId -> { expiresAt, definition }

function invalidateDefinitionCache(reportId) {
  definitionCache.delete(reportId);
}

async function loadDefinitionUncached(reportId) {
  const rpPool = await getPool('RP');
  const result = await rpPool.request()
    .input('reportId', sql.VarChar(80), reportId)
    .query(`
      SELECT Title, Domain, DataSourceId, SourceType, ApiConnectionId, ApiTarget, ExternalConnectionId, DefinitionJson, IsActive
      FROM app.ReportCatalog WHERE ReportId = @reportId
    `);
  if (!result.recordset.length) return null;
  const row = result.recordset[0];
  return {
    title: row.Title,
    ...JSON.parse(row.DefinitionJson),
    dataSourceId: row.DataSourceId,
    sourceType: row.SourceType,
    apiConnectionId: row.ApiConnectionId,
    apiTarget: row.ApiTarget,
    externalConnectionId: row.ExternalConnectionId,
    isActive: row.IsActive
  };
}

// Báo cáo đọc thẳng domain doanh thu/tồn kho: không tính Kho (quy tắc A1). Kho đổi mã giữa 2 kỳ vẫn loại đủ.
// Báo cáo doanh thu còn loại cửa hàng đã đóng cửa, trừ khi người xem chọn tính cả (lib/closedStores.js).
// Báo cáo đọc thẳng 1 domain: gắn phạm vi siêu thị để reportEngine thêm vào điều kiện SQL.
async function withStoreScope(definition, filterValues) {
  const storeScope = await loadStoreScope(filterValues);
  return storeScope ? { ...definition, storeScope } : definition;
}

async function withStoresExcluded(definition, filterValues) {
  const field = directDbKhoField(definition);
  if (!field || definition.excludeKho) return definition;
  const khoStkIds = await loadKhoStkIds();
  if (!isRevenueReport(definition)) {
    // Tồn kho hiện tại: không tính cả cửa hàng đã đóng cửa.
    return { ...definition, excludeKho: { field, stkIds: new Set([...khoStkIds, ...await loadClosedStkIds(vietnamTodayISO())]) } };
  }
  const dateFilter = (definition.filters || []).find(f => f.type === 'dateRange');
  const range = (dateFilter && (filterValues || {})[dateFilter.field]) || {};
  const stores = await loadRevenueStores(filterValues, range.to || vietnamTodayISO());
  return {
    ...definition,
    excludeKho: { field, stkIds: new Set([...khoStkIds, ...stores.excludedStkIds]) },
    closedStoresNote: (result) => {
      const from = range.from || '0000-00-00';
      return addClosedStoresNote(result, stores, from, { shown: stores.closedInPeriod(from).length });
    }
  };
}

async function loadDefinition(reportId) {
  const cached = definitionCache.get(reportId);
  if (cached && cached.expiresAt > Date.now()) return cached.definition;

  const loaded = await loadDefinitionUncached(reportId);
  const definition = loaded && withClosedStoreFilter(loaded);
  // KHÔNG cache kết quả null (báo cáo không tồn tại) — ReportId dùng để
  // tra thường là CHUỖI CỐ ĐỊNH (menu báo cáo), không phải input tự do
  // của người dùng, nên không có rủi ro bị dò quét gây phình cache; cache
  // null CÓ rủi ro che mất 1 báo cáo VỪA được tạo (seed script chạy ở
  // tiến trình KHÁC, không tự xoá cache của rp-server đang chạy).
  if (definition) definitionCache.set(reportId, { expiresAt: Date.now() + DEFINITION_CACHE_TTL_MS, definition });
  return definition;
}

async function resolveFactsPool(definition) {
  if (definition.dataSourceId) return getPoolForDataSource(definition.dataSourceId);
  return getPool('DWH');
}

// Trả {columns, rows} — columns LUÔN [{key,label}] (xem
// reportEngine.js:describeColumns()), dù cột nào là field thô hay công thức
// tính toán, dù báo cáo chạy trực tiếp, qua API Server, hay qua API đối tác,
// để bên gọi (rp-user, hoặc jobs/reportEmailScheduler.js) không cần biết
// khác biệt đó. 'directDb' tự chiếu cột + tính công thức tại chỗ;
// 'apiReport'/'apiRealtime' forward NGUYÊN response từ API Server (đã chiếu
// cột VÀ tính công thức ở phía đó); 'externalApi' tự chiếu cột + tính công
// thức tại chỗ (giống 'directDb') nhưng đọc từ JSON đối tác thay vì SQL
// Server — KHÔNG áp lại definition.columns của rp-server lên response đã
// chiếu sẵn từ nơi khác, tránh tính 2 lần với 2 định nghĩa khác nhau nếu 2
// bên có khai báo cột không khớp. 'composite' ghép NHIỀU khối nguồn (mỗi
// khối tự directDb/apiReport/apiRealtime, hoặc đọc dwh.SalesTargets) thành
// 1 dòng/thực thể theo entityCode RỒI mới tự chiếu cột + tính công thức tại
// chỗ (xem lib/compositeReportRunner.js) — KHÔNG áp dụng pagination
// (composite luôn trả toàn bộ dòng, cần đủ để tính "Tổng cộng" ở tầng gọi).
// 'topZeroStock' tự xếp hạng top N mặt hàng bán chạy nhất TOÀN CHUỖI (cộng
// dồn mọi chi nhánh, bản 12.78) rồi lọc tồn kho <= ngưỡng ở ĐÚNG từng chi
// nhánh, cột hiển thị CỐ ĐỊNH (không dùng definition.columns) —
// xem lib/topSellingZeroStockRunner.js. 'coreZeroStock' KHÔNG tự xếp hạng —
// dùng danh sách mặt hàng "Core" cố định (etl.CoreItemList) theo LoaiĐiểm
// (MART/MINIMART), cùng công thức tồn=0, cột hiển thị CỐ ĐỊNH — xem
// lib/coreZeroStockRunner.js. 'stockThreshold' (bản 8.68) — người xem TỰ
// CHỌN chiều lọc (tồn dưới/trên) VÀ mức ngưỡng ngay trên bộ lọc, áp dụng
// MỌI mặt hàng đang có dữ liệu (không cần danh sách cố định) — xem
// lib/stockThresholdRunner.js. 'stockAlert' (bản 8.68) — đối chiếu với
// NGƯỠNG RIÊNG cho từng cặp (Mã hàng, Siêu thị) do admin tự khai/upload
// (etl.StockAlertThresholds) — xem lib/stockAlertRunner.js. 'purchaseOrder'
// (bản 8.75, SỬA nguồn dữ liệu ở bản 8.92) — domain `don_dat_hang`
// (nguồn STRANS, TRANS_CODE 133=đặt/333=nhập, MỖI LOẠI 1 DÒNG RIÊNG), tự
// ánh xạ mã BU_ID thô sang mã Điểm chuẩn qua "Ánh xạ Điểm - STK_ID" TRƯỚC
// khi chiếu cột, gộp SUM theo REF (mã đơn gốc) cho báo cáo so sánh — xem
// lib/purchaseOrderRunner.js. 'nganhHangBrg' (bản 9.63, theo yêu cầu người
// dùng, theo đúng mẫu Excel BRGMART) — CHIA 3 khối lặp lại "Toàn hệ thống
// BRG"/"LFL"/"NSO" (siêu thị mới mở, khai qua etl-admin "Siêu thị NSO")
// cho cùng 12 ngành hàng, thêm Lãi gộp + "Giá trị hàng hỏng hủy"/"Doanh
// thu cuối" (CHỈ ở khối BRG) — xem lib/nganhHangBrgRunner.js.
const isSharedReport = (definition) => ['externalApi', 'apiReport', 'apiRealtime'].includes(definition.sourceType)
  || (isDirectDbSourceType(definition) && SHARED_DOMAIN_RE.test(definition.domain));

// "Số liệu cập nhật đến ..." của mọi báo cáo (bản 16.7). Gọi trước khi đọc số liệu. Xuất gộp dùng chung số giữa các sheet nên cũng dùng chung giờ.
async function describeUpdated(definition, filterValues) {
  const domains = dataSourcesOf(definition);
  if (!domains.length) return { label: null, warnings: [] };
  return withRequestCache((filterValues || {}).__heavyDataCache, 'updatedTo', async () => describeUpdatedTo(await resolveFactsPool(definition), domains));
}

async function runDefinition(definition, filterValues, pagination) {
  definition = activeDefinition(definition, filterValues); // báo cáo theo mã hàng: mỗi sheet 1 cách chạy
  filterValues = await narrowStoreFilters(definition, filterValues); // chỉ siêu thị người xem được cấp
  const updated = await describeUpdated(definition, filterValues);
  const raw = await runBySourceType(definition, filterValues, pagination);
  const result = {
    ...raw, updatedLabel: raw.updatedLabel || updatedText(updated.label),
    ...(updated.warnings.length && !raw.updatedLabel ? // runner tự trả giờ thì tự trả cả câu nhắc
      { warnings: [...updated.warnings, ...(raw.warnings || [])] } : {})
  };
  const warning = isSharedReport(definition) ? null : await emptyScopeWarning(filterValues);
  return warning ? { ...result, noStoreReason: warning, warnings: [warning, ...(result.warnings || [])] } : result;
}

async function runBySourceType(definition, filterValues, pagination) {
  if (definition.sourceType === 'externalApi') {
    return runExternalReport(definition, filterValues);
  }
  if (definition.sourceType === 'composite') {
    return runCompositeReport(definition, filterValues);
  }
  if (definition.sourceType === 'topZeroStock') {
    return runTopZeroStockReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'coreZeroStock') {
    return runCoreZeroStockReport(definition, filterValues);
  }
  if (definition.sourceType === 'stockThreshold') {
    return runStockThresholdReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'stockAlert') {
    return runStockAlertReport(definition, filterValues);
  }
  if (definition.sourceType === 'purchaseOrder') {
    return runPurchaseOrderReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'nganhHangBrg') {
    return runNganhHangBrgReport(definition, filterValues);
  }
  // 'doanhThuTongHopHcrc' (bản 10.82, theo yêu cầu người dùng — "Báo cáo
  // tổng hợp doanh thu siêu thị hàng ngày") — MỖI DÒNG/mã Điểm, 3 khối
  // Ngày/Tháng/Năm tính SONG SONG từ 1 ngày neo (filterValues.eventDate,
  // kiểu 'date' đơn — KHÁC 'dateRange' các composite khác) + Chỉ tiêu +
  // số nhân sự (app.UserStoreAccess) — xem lib/doanhThuTongHopHcrcRunner.js.
  if (definition.sourceType === 'nganhHangSku') {
    return runDoanhThuSkuSheet(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'doanhThuTongHopHcrc') {
    return runDoanhThuTongHopHcrcReport(definition, filterValues);
  }
  // 'kinhDoanhTuan' (bản 11.24, theo yêu cầu đội MKT) — "Báo cáo kinh doanh
  // theo tuần": MỖI DÒNG/mã Điểm, so sánh Tuần này/Tuần trước/Tỷ lệ +
  // Tháng luỹ kế/Cùng kỳ năm trước/Tỷ lệ, cho Doanh số/Số Bill/AOV x
  // Total/Qua thẻ — xem lib/kinhDoanhTuanRunner.js.
  if (definition.sourceType === 'kinhDoanhTuan') {
    return runKinhDoanhTuanReport(definition, filterValues);
  }
  // 'khachHangTuan' (bản 11.24, theo yêu cầu đội MKT) — "Báo cáo khách
  // hàng theo tuần": MỖI DÒNG/mã Điểm, so sánh Tuần này/Tuần trước/LFL
  // (đúng các ngày đó của năm trước) cho Bill/AOV/Doanh số x
  // Total/Qua thẻ — xem lib/khachHangTuanRunner.js.
  if (definition.sourceType === 'khachHangTuan') {
    return runKhachHangTuanReport(definition, filterValues);
  }
  // 'brgPostByItems' (bản 11.24, "BRG Weekly Post" — Báo cáo 3 MKT, sheet
  // "By items") — MỖI DÒNG/SKU của 1 chiến dịch khuyến mãi (chọn qua bộ
  // lọc campaignId), chỉ tiêu cả chuỗi + thực tế — xem
  // lib/brgPostByItemsRunner.js + lib/brgWeeklyPostCore.js.
  if (definition.sourceType === 'brgPostByItems') {
    return runBrgPostByItemsReport(definition, filterValues);
  }
  // 'brgPostByStore' (bản 11.24, "BRG Weekly Post", sheet "By Store") —
  // MỖI DÒNG/mã Điểm, tổng thực tế + chỉ tiêu ĐÃ PHÂN BỔ theo trọng số —
  // xem lib/brgPostByStoreRunner.js.
  if (definition.sourceType === 'brgPostByStore') {
    return runBrgPostByStoreReport(definition, filterValues);
  }
  // 'brgPostRankings' (bản 11.24, "BRG Weekly Post") — gộp 4 sheet nhỏ
  // "Top SL"/"Top DS"/"Top KH"/"Vượt KH" — xem lib/brgPostRankingsRunner.js.
  if (definition.sourceType === 'brgPostRankings') {
    return runBrgPostRankingsReport(definition, filterValues);
  }
  // 'brgPostRecap' (bản 11.24, "BRG Weekly Post") — Tổng quan Toàn chuỗi/
  // Mart/Mini Mart + theo Ngành hàng — xem lib/brgPostRecapRunner.js.
  if (definition.sourceType === 'brgPostRecap') {
    return runBrgPostRecapReport(definition, filterValues);
  }
  // 'brgPostDetail' (bản 11.24, "BRG Weekly Post") — GỘP 2 sheet "Từng
  // ST.CH"/"Từng sản phẩm" (cùng 1 bảng chi tiết siêu thị x SKU) — xem
  // lib/brgPostDetailRunner.js.
  // pagination (bản 11.30) — CHỈ báo cáo này (PHẲNG, không nhóm/subtotal,
  // xem chú thích ở lib/brgPostDetailRunner.js) trong cả nhóm BRG được
  // truyền `pagination` — 4 báo cáo BRG còn lại CÓ nhóm/subtotal, CHƯA làm
  // (xem audit-hieu-nang-bao-cao.md mục A.3).
  if (definition.sourceType === 'brgPostDetail') {
    return runBrgPostDetailReport(definition, filterValues, pagination);
  }
  // 'brgWeeklyPost' (bản 11.26, theo yêu cầu người dùng — gộp 5 SourceType
  // 'brgPost*' ở trên thành 1 báo cáo DUY NHẤT, chọn "sheet" qua bộ lọc nội
  // bộ `sheet` thay vì 5 báo cáo riêng trong menu) — ĐIỀU PHỐI sang ĐÚNG 1
  // trong 5 hàm run...Report() ở trên tuỳ `filterValues.sheet`, KHÔNG viết
  // lại logic — xem lib/brgWeeklyPostRunner.js. GIỮ NGUYÊN 5 nhánh
  // 'brgPost*' ở trên (không xoá) dù scripts/seedBrgWeeklyPostReport.js đã
  // xoá 5 dòng ReportCatalog dùng chúng — phòng rủi ro, không ảnh hưởng gì.
  if (definition.sourceType === 'brgWeeklyPost') {
    return runBrgWeeklyPostReport(definition, filterValues, pagination);
  }
  // 'dioNganhHang' (bản 11.32, báo cáo ĐẦU TIÊN trong 4 báo cáo "Báo cáo
  // vận hành" mới, theo yêu cầu người dùng) — "DIO theo ngành hàng" (Days
  // Inventory Outstanding) — MỖI DÒNG/mã Điểm × ngành hàng, Giá trị tồn ÷
  // Giá vốn bán ra trung bình 3 tháng — xem lib/dioNganhHangRunner.js. Báo
  // cáo PHẲNG (không nhóm/subtotal) nên truyền `pagination` (áp dụng
  // applyDisplayCap bên trong runner), cùng mẫu brgPostDetail.
  if (definition.sourceType === 'dioNganhHang') {
    return runDioNganhHangReport(definition, filterValues, pagination);
  }
  // 'doanhThuMtdKeHoach' (bản 11.33, báo cáo "Theo dõi doanh thu MTD theo
  // kế hoạch" — gộp 3 góc nhìn Toàn chuỗi/LFL/NSO thành 1 bảng ở bản
  // 11.52) — xem lib/doanhThuMtdKeHoachRunner.js. Truyền `pagination`
  // (bản 11.55, theo yêu cầu người dùng — mọi báo cáo đều phải tuân quy
  // tắc hiện tối đa trên web, Excel xuất đủ — KHÔNG còn giả định "số dòng
  // nhỏ" như lúc mới viết, đúng mẫu dioNganhHang/brgWeeklyPost).
  if (definition.sourceType === 'doanhThuMtdKeHoach') {
    return runDoanhThuMtdKeHoachReport(definition, filterValues, pagination);
  }
  // 'doanhThuMtdNHang' (bản 11.72, báo cáo "Doanh thu ngành hàng theo
  // MTD" — theo yêu cầu người dùng, mirror ĐÚNG 'doanhThuMtdKeHoach' ở
  // trên nhưng đổi trục sang ngành hàng) — xem
  // lib/doanhThuNganhHangMtdKeHoachRunner.js. LƯU Ý: giá trị SourceType
  // này PHẢI khớp ĐÚNG chuỗi dùng trong
  // scripts/seedDoanhThuNganhHangMtdKeHoachReport.js (ban đầu dùng tên
  // dài 'doanhThuNganhHangMtdKeHoach' — 27 ký tự, vượt
  // app.ReportCatalog.SourceType VARCHAR(20), gây lỗi "String or binary
  // data would be truncated" thật trên production — đã đổi ngắn lại).
  if (definition.sourceType === 'doanhThuMtdSieuThi') {
    return runDoanhThuMtdSieuThiReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'doanhThuMtdNHang') {
    return runDoanhThuNganhHangMtdKeHoachReport(definition, filterValues, pagination);
  }
  // 'phuHangCoreChiTiet'/'phuHangCoreRecap' (bản 11.34, báo cáo 4/4 "Báo
  // cáo vận hành" mới, theo yêu cầu người dùng — CHỈ 2 sheet "Chi
  // tiết"/"Recap ST" như file mẫu gốc) — xem lib/phuHangCoreRunner.js.
  // Truyền `pagination` (bản 11.55, cùng lý do ở trên).
  if (definition.sourceType === 'phuHangCoreChiTiet') {
    return runPhuHangCoreChiTietReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'phuHangCoreRecap') {
    return runPhuHangCoreRecapReport(definition, filterValues, pagination);
  }
  // 'voucherThuHoi' (bản 11.96, theo yêu cầu người dùng — "Báo cáo thu
  // hồi Voucher") — xem lib/voucherThuHoiRunner.js (cột "Siêu thị" suy ra
  // qua "Ánh xạ Điểm - STK_ID", KHÔNG đọc pagination thật — xem chú thích
  // đầu file đó).
  if (definition.sourceType === 'voucherThuHoi') {
    return runVoucherThuHoiReport(definition, filterValues, pagination);
  }
  // 'pushSale' (bản 12.4, theo yêu cầu người dùng — "Báo cáo Push Sale",
  // menu "Báo cáo Mua hàng") — 2 sheet "Recap"/"Theo mã hàng" chọn qua bộ
  // lọc nội bộ `sheet`, mirror ĐÚNG cơ chế 'brgWeeklyPost' ở trên nhưng
  // CHAIN-WIDE (không phân bổ/tổng hợp theo siêu thị) và khoảng ngày "M"
  // chọn NGAY LÚC XEM báo cáo (không cố định ở chiến dịch) — xem
  // lib/pushSaleRunner.js + lib/pushSaleCore.js.
  if (definition.sourceType === 'pushSale') {
    return runPushSaleReport(definition, filterValues, pagination);
  }
  // 'forecastPost' (bản 12.65, theo yêu cầu người dùng — "báo cáo Forecast
  // Post") — 2 sheet "Ma hang"/"Chi tiết theo siêu thị" chọn qua bộ lọc
  // nội bộ `sheet`. Bản 12.72 ĐÃ BỎ dual filter "Theo chiến dịch"/"Theo
  // dải ngày" (khác 'pushSale' ở trên) — chỉ còn 1 "Ngày lấy báo cáo" —
  // xem lib/forecastPostRunner.js + lib/forecastPostCore.js.
  if (definition.sourceType === 'forecastPost') {
    return runForecastPostReport(definition, filterValues, pagination);
  }
  // 'top200Sale' (bản 12.80, theo yêu cầu người dùng — "Báo cáo Top 200
  // sale", menu "Vận hành") — 2 LOẠI sheet chọn qua bộ lọc nội bộ `sheet`
  // ('doanhThu'/'soLuong') giống đúng cơ chế pushSale/forecastPost ở trên
  // — xem lib/top200SaleRunner.js.
  if (definition.sourceType === 'top200Sale') {
    return runTop200SaleReport(definition, filterValues, pagination);
  }
  // 'truyXuatHangHoa' (theo yêu cầu người dùng 17/12/2026 — "Báo cáo truy
  // xuất hàng hoá", menu "Báo cáo MKT") — 3 sheet chọn qua bộ lọc nội bộ
  // `sheet` ('maHang'/'chiTiet'/'topKhach') — xem
  // lib/truyXuatHangHoaRunner.js.
  if (definition.sourceType === 'truyXuatHangHoa') {
    return runTruyXuatHangHoaReport(definition, filterValues, pagination);
  }
  // 'asm' (18/12/2026, theo yêu cầu người dùng — "Báo cáo ASM", menu "Mua
  // hàng") — 2 sheet chọn qua bộ lọc nội bộ `sheet` ('asm' chi tiết/
  // 'recap' tổng hợp 2 chiều) — xem lib/asmRunner.js.
  if (definition.sourceType === 'tichDiem') { // "Chương trình tặng voucher - tích điểm khách hàng", 7 sheet, bc-tich-diem.md
    return runTichDiemReport(definition, filterValues, pagination);
  }
  if (definition.sourceType === 'asm') {
    return runAsmReport(definition, filterValues, pagination);
  }
  // 'khachHangChanDung' (bản 12.8, theo yêu cầu người dùng — "Báo cáo
  // chân dung khách hàng", menu "Báo cáo MKT") — 3 LOẠI sheet chọn qua bộ
  // lọc nội bộ `sheet`: 'chiTiet' (từng bill, PHẲNG), 'tongHop' (theo
  // khách hàng), 'hang_<Id>' (ĐỘNG theo dwh.CustomerTiers đang bật, tra
  // lại MỖI LẦN gọi — KHÁC campaignId/sheet TĨNH của pushSale/brgWeeklyPost
  // ở trên) — xem lib/customerProfileRunner.js + lib/customerProfileCore.js.
  if (definition.sourceType === 'khachHangChanDung') {
    return runCustomerProfileReport(definition, filterValues, pagination);
  }
  // 'kehoachNhapHang' (bản 12.28, theo yêu cầu người dùng — "Báo cáo Kế
  // hoạch nhập hàng") — MỖI DÒNG/mã Điểm, ghép Kế hoạch (nhập tay/Excel,
  // dwh.SalesTargets) + Đã nhập NCC/Nhận từ HUB (domain `nhaphang_chinhanh`
  // MỚI) + GT chờ giao (domain `don_dat_hang` đã có, lọc NgayGiao trong 7
  // ngày QUA KHỨ) — xem lib/kehoachNhapHangCore.js + bc-ke-hoach-nhap-hang.md.
  if (definition.sourceType === 'kehoachNhapHang') {
    return runKeHoachNhapHangReport(definition, filterValues, pagination);
  }
  // 'theKhachHang' (theo yêu cầu người dùng, 13-14/12/2026 — "Báo cáo thẻ
  // khách hàng", menu "Báo cáo MKT") — danh sách phẳng 1 dòng/THẺ, lọc
  // Ngày đăng ký/Ngày tích điểm gần nhất/Số dư điểm/Mã thẻ/Mã khách hàng/
  // Kênh (App/Thẻ) — xem lib/theKhachHangRunner.js.
  if (definition.sourceType === 'theKhachHang') {
    return runTheKhachHangReport(definition, filterValues, pagination);
  }
  if (definition.sourceType && definition.sourceType !== 'directDb') {
    return runApiReport(definition, filterValues, pagination);
  }
  const pool = await resolveFactsPool(definition);
  definition = await withStoreScope(await withStoresExcluded(definition, filterValues), filterValues);
  const [note, b2b] = await Promise.all([describeDirectDbData(pool, definition, filterValues), definition.b2bTrongLe ? loadDailyB2B(pool, definition, filterValues) : null]);
  if (b2b) note.warnings = [...(note.warnings || []), ...b2b.warnings];
  // Xem trên web: vừa lấy trang đầu vừa tính dòng Tổng. Tính Tổng quá lâu thì vẫn hiện bảng và nói rõ (bản 16.4).
  const onWeb = !!pagination.capForDisplay;
  const wantsTotal = definition.showGrandTotal && !pagination.skipGrandTotal;
  const [rows, grandTotal] = await Promise.all([
    onWeb && (pagination.page || 1) === 1 ? runFirstPage(pool, definition, filterValues, pagination.pageSize) : runReport(pool, definition, filterValues, pagination),
    wantsTotal ? buildGrandTotalRow(pool, definition, filterValues, onWeb ? WEB_TOTAL_TIMEOUT_MS : undefined) : null
  ]);
  // groupedWeightedAverageColumn (bản 14.19, theo yêu cầu người dùng — báo
  // cáo "Nhập hàng theo ngành hàng - theo mã hàng": cột "Giá vốn" PHẢI là
  // bình quân gia quyền TOÀN SIÊU THỊ của 1 mã hàng, KHÁC hẳn "Giá nhập"
  // (đơn giá riêng từng dòng) — xem reportEngine.js:fetchGroupedWeightedAverage().
  // TUỲ CHỌN trong DefinitionJson, KHÔNG đổi hành vi báo cáo nào chưa khai:
  //   { key, groupByField, valueField, qtyField }
  // GHÉP thẳng vào row.measures[key] (TRƯỚC khi gọi runReport() 1 lần nữa ở
  // batch export tiếp theo/projectColumns() bên dưới) — cột kết quả chỉ cần
  // khai formula `measures.<key>` như MỌI measure khác, không cần sửa gì ở
  // formulaEngine.js/projectColumns(). Chạy ở MỖI lượt gọi runDefinition()
  // (kể cả từng đợt lúc export) vì mọi dòng trong batch đó đều
  // cần giá trị này TRƯỚC khi projectColumns() chiếu cột — khác hẳn
  // showGrandTotal (chỉ 1 dòng Tổng DUY NHẤT, tính sau khi gom đủ allRows).
  if (rows.length) {
    const addAverage = await weightedAverageOf(pool, definition, filterValues);
    if (addAverage) rows.forEach(addAverage);
    if (b2b) rows.forEach(b2b.adjust);
  }
  // columnGroups (bản 8.53) — trả kèm để rp-user vẽ tiêu đề nhóm có màu
  // khớp hệt Excel/PDF (xem components/DataTable.jsx) — an toàn để lộ, chỉ
  // là nhãn/màu nhóm + danh sách key đã CÓ SẴN trong `columns` trả ở trên,
  // không thêm chi tiết kiến trúc nguồn dữ liệu nào mới. standaloneColumnColors
  // (bản 8.58) — cùng lý do an toàn để lộ, chỉ là tên màu cho 1 cột đơn lẻ.
  // Cột 'stt' (bản 9.44) — KHÔNG có cột nguồn thật trong DWH để projectColumns
  // chiếu (không phải field/measures/formula nào), nên lọc RA trước khi gọi
  // projectColumns (tránh lỗi/giá trị rác), rồi gán SAU bằng assignSttIfPresent
  // (đánh số 1..N theo đúng thứ tự dòng trả về) — xem reportCellFormat.js.
  const projectableColumns = definition.columns.filter(c => (typeof c === 'string' ? c : c.key) !== 'stt');
  const columns = describeColumns(definition.columns);
  const projectedRows = rows.map(r => projectColumns(r, projectableColumns));
  // showGrandTotal (bản 11.73) — xem buildGrandTotalRow() bên dưới. Thêm
  // TRƯỚC assignSttIfPresent() (hàm đó tự để trống STT cho dòng
  // __isSubtotal, xem reportCellFormat.js:computeSttValues()). Web `/run`
  // CHỈ tải `pagination.pageSize` dòng đầu (mặc định 200) — dòng "Tổng" vẫn
  // PHẢI cộng ĐÚNG TOÀN BỘ dữ liệu khớp bộ lọc (không chỉ trang đang xem),
  // nên fetchGrandTotal() tự chạy 1 câu SQL SUM() riêng, KHÔNG cộng trên
  // `rows` đã tải (xem chú thích đầy đủ ở reportEngine.js:fetchGrandTotal()).
  // `pagination.skipGrandTotal` (bản 11.73) — runDefinitionForExport() tự
  // gọi runDefinition() NHIỀU LẦN (1 lần/đợt) để gom đủ dữ liệu
  // lớn — nếu KHÔNG tắt ở đây, mỗi batch sẽ tự thêm 1 dòng "Tổng" riêng
  // (trùng lặp + có thể làm lệch điều kiện dừng vòng lặp dựa trên đúng
  // từng đợt) — xem runDefinitionForExport() bên dưới,
  // nơi ĐÓ tự thêm ĐÚNG 1 dòng "Tổng" sau khi đã gom xong TOÀN BỘ dữ liệu.
  let rowCount; // câu tính Tổng đã đếm sẵn số dòng, không phải đếm lại
  if (grandTotal && !grandTotal.timedOut) {
    projectedRows.push(grandTotal.row);
    rowCount = grandTotal.rowCount;
  }
  assignSttIfPresent(projectedRows, columns);
  // Xem trên web: luôn cho biết báo cáo có tổng bao nhiêu dòng (bản 16.4, lib/webRows.js).
  const totalRows = pagination.capForDisplay && rows.length >= pagination.pageSize
    ? rowCount ?? await countRows(pool, definition, filterValues, WEB_COUNT_TIMEOUT_MS) : undefined;
  const result = {
    columns, rows: projectedRows,
    columnGroups: definition.columnGroups || null, standaloneColumnColors: definition.standaloneColumnColors || null,
    periodLabel: note.label, // khoảng ngày do resolveReportHeading() ghi theo bộ lọc ngày
    warnings: grandTotal && grandTotal.timedOut
      ? [...(note.warnings || []), 'Khoảng ngày quá rộng nên chưa tính kịp dòng Tổng trên web. File Excel có đủ dòng Tổng.'] : note.warnings,
    ...(totalRows === undefined ? {} : { totalRows })
  };
  return definition.closedStoresNote ? definition.closedStoresNote(result) : result;
}

// Cộng lại phải dưới 65 giây, là mức Nginx chờ khi xem báo cáo.
const WEB_TOTAL_TIMEOUT_MS = 40 * 1000;
const WEB_COUNT_TIMEOUT_MS = 15 * 1000;

// Cột bình quân gia quyền theo nhóm: trả về hàm gắn giá trị vào từng dòng, hoặc null nếu báo cáo không có cột này.
async function weightedAverageOf(pool, definition, filterValues) {
  if (!definition.groupedWeightedAverageColumn) return null;
  const { key, groupByField, valueField, qtyField } = definition.groupedWeightedAverageColumn;
  const avgMap = await fetchGroupedWeightedAverage(pool, definition, filterValues, { groupByField, valueField, qtyField });
  return (row) => {
    const groupKey = row.dimensions[groupByField];
    row.measures[key] = avgMap.has(groupKey) ? avgMap.get(groupKey) : null;
  };
}

// Nguồn chỉ có job Live, chọn khoảng ngày trước ngày đầu tiên có số thì phải nhắc.
const LIVE_ONLY_DOMAINS = new Set(['nhaphang_sku_nganhhang', 'pmh_gianhap_km', 'pmh_gianhap_thuong']);

function describeDirectDbData(pool, definition, filterValues) {
  if (LIVE_ONLY_DOMAINS.has(definition.domain)) return describeFirstDate(pool, definition.domain, ((filterValues || {}).eventDate || {}).from);
  return { label: null, warnings: undefined };
}

// buildGrandTotalRow (bản 11.73, theo yêu cầu người dùng — "cho tôi thêm
// dòng tổng tiền ở bên dưới" — "Xem trên web và excel, pdf đều được") —
// DÙNG CHUNG cho CẢ runDefinition() (web `/run`) LẪN runDefinitionForExport()
// (Excel/PDF `/export`) để KHÔNG lặp lại logic 2 nơi. `definition.showGrandTotal`
// (TUỲ CHỌN trong DefinitionJson — KHÔNG đổi hành vi báo cáo nào chưa khai):
//   sumColumns  — mảng KEY cột cần cộng (PHẢI trỏ formula "measures.XXX",
//                 xem fetchGrandTotal() ở reportEngine.js).
//   labelColumn — key cột (trong definition.columns) sẽ gán nhãn "Tổng"
//                 (hoặc `label` nếu có) ở dòng tổng.
//   label       — nhãn hiển thị (mặc định "Tổng").
// Dùng ĐÚNG quy ước __isSubtotal/__isGrandTotal đã có sẵn
// (lib/compositeReportRunner.js) — DataTable.jsx (web)/exportExcel.js/
// exportPdf.js đã TỰ nhận diện 2 cờ này để tô màu/in đậm, KHÔNG cần đổi gì
// thêm ở tầng hiển thị (mirror purchaseOrderRunner.js:appendGrandTotal()).
async function buildGrandTotalRow(pool, definition, filterValues, timeoutMs) {
  definition = await withStoreScope(await withStoresExcluded(definition, filterValues), filterValues);
  const { sumColumns, labelColumn, label } = definition.showGrandTotal;
  // 2 cột B2B không có sẵn trong CSDL, loadDailyB2B() cộng riêng.
  const inDb = (sumColumns || []).filter(key => !definition.b2bTrongLe || !['doanhThuB2B', 'laiGopB2B'].includes(key));
  const result = await fetchGrandTotal(pool, definition, filterValues, inDb, timeoutMs);
  if (!result || result.timedOut) return result;
  const row = definition.b2bTrongLe ? (await loadDailyB2B(pool, definition, filterValues)).adjustTotals(result.totals) : { ...result.totals };
  if (labelColumn) row[labelColumn] = label || 'Tổng';
  row.__isSubtotal = true;
  row.__isGrandTotal = true;
  return { row, rowCount: result.rowCount };
}

// runDefinitionForExport (bản 11.30, SỬA LỖI THẬT phát hiện qua audit hiệu
// năng báo cáo — theo yêu cầu người dùng) — CHỈ SourceType 'directDb' (nhánh
// mặc định ở cuối runDefinition() phía trên, dùng runReport() với SQL
// OFFSET/FETCH THẬT, xem lib/reportEngine.js) tôn trọng `pagination` — gọi
// runDefinition(..., { page:1, pageSize: 5000 }) như /export đã làm TRƯỚC
// ĐÂY nghĩa là báo cáo 'directDb' nào khớp HƠN 5000 dòng bộ lọc sẽ bị CẮT
// ÂM THẦM khi xuất Excel/PDF, không có cảnh báo gì — SAI với yêu cầu "xuất
// Excel phải trọn gói". 14 SourceType khác (composite/kinhDoanhTuan/
// brgPost*/...) KHÔNG đọc `pagination` (luôn trả ĐỦ dòng ngay ở 1 lượt gọi,
// xem bảng đối chiếu trong audit-hieu-nang-bao-cao.md) nên KHÔNG được lặp
// trang ở đây — lặp thêm sẽ gọi lại ĐÚNG same full dataset và NHÂN ĐÔI dữ
// liệu một cách sai lệch. Mirror ĐÚNG mẫu `fetchAllReportRows()` đã có sẵn
// trong lib/compositeReportRunner.js (bản 8.99, cùng lớp lỗi: "runReport()
// cắt cứng ở pageSize, ORDER BY EventDate DESC khiến phần dữ liệu xa hơn bị
// bỏ qua âm thầm") — lặp theo batch tới khi hết dữ liệu, kèm 1 trần an toàn
// tuyệt đối (EXPORT_SAFETY_CAP) để không treo server/tràn bộ nhớ nếu bộ lọc
// vô tình khớp số dòng cực lớn.
const EXPORT_BATCH_SIZE = 5000;

function isDirectDbSourceType(definition) {
  return !definition.sourceType || definition.sourceType === 'directDb';
}

async function runDefinitionForExport(definition, filterValues) {
  definition = activeDefinition(definition, filterValues);
  if (definition.sourceType === 'apiReport' || definition.sourceType === 'apiRealtime') {
    return runApiReportAllPages(definition, filterValues);
  }
  if (!isDirectDbSourceType(definition)) {
    // 14 SourceType khác — 1 lượt gọi ĐÃ trả đủ mọi dòng (không đọc
    // `pagination`), giữ NGUYÊN hành vi cũ, không lặp thêm.
    return runDefinition(definition, filterValues, { page: 1, pageSize: EXPORT_BATCH_SIZE });
  }
  // Lượt đầu lấy 5.000 dòng cho báo cáo nhỏ. Còn nhiều hơn thì đọc lần lượt theo ngày (bản 16.4), nhanh hơn chia trang nhiều lần vì mỗi trang SQL Server phải
  // xếp lại từ đầu.
  let result = await runDefinition(definition, filterValues, { page: 1, pageSize: EXPORT_BATCH_SIZE, skipGrandTotal: true });
  let allRows = result.rows;
  if (allRows.length >= EXPORT_BATCH_SIZE) {
    const { days } = await countDirectDbRows(definition, filterValues);
    const report = await openDirectDbExport(definition, filterValues, days);
    allRows = [];
    for await (const row of report.readRows()) {
      allRows.push(row);
      if (allRows.length >= EXPORT_SAFETY_CAP) break;
    }
    result = { ...result, ...report };
    delete result.readRows;
  }
  const reachedCap = allRows.length >= EXPORT_SAFETY_CAP;
  if (reachedCap) {
    console.warn(`⚠️  [export "${definition.title}"] đạt trần an toàn ${EXPORT_SAFETY_CAP} dòng — có thể vẫn còn dữ liệu chưa xuất, thu hẹp bộ lọc nếu cần đủ.`);
  }
  // showGrandTotal (bản 11.73) — thêm ĐÚNG 1 dòng "Tổng" ở cuối, SAU KHI đã
  // gom đủ allRows (cộng dồn qua SQL riêng — fetchGrandTotal() ở
  // reportEngine.js — không phụ thuộc allRows đã tải, luôn đúng dù bị cắt ở
  // EXPORT_SAFETY_CAP) — xem buildGrandTotalRow() ở trên.
  if (isDirectDbSourceType(definition) && definition.showGrandTotal) {
    const pool = await resolveExportPool(definition);
    const grandTotal = await buildGrandTotalRow(pool, definition, filterValues);
    if (grandTotal) allRows.push(grandTotal.row);
  }
  // SỬA bản 11.57 (LỖI THẬT phát hiện qua review độc lập) — mỗi `result`
  // của 1 trang ĐÃ tự đánh số cột 'stt' 1..N riêng (xem runDefinition()
  // nhánh directDb, gọi assignSttIfPresent() trên ĐÚNG trang đó) — nối
  // nhiều trang lại mà KHÔNG đánh số lại sẽ ra cột TT kiểu "1..5000,
  // 1..2..3..." (lặp lại từ đầu mỗi trang) thay vì liên tục — đánh số LẠI
  // 1 LẦN trên TOÀN BỘ allRows sau khi đã nối đủ (assignSttIfPresent ghi
  // đè .stt hiện có, an toàn gọi lại nhiều lần).
  assignSttIfPresent(allRows, result.columns);
  return { ...result, rows: allRows, rowLimit: reachedCap ? EXPORT_SAFETY_CAP : null };
}

const DAYS_CHUNK_ROWS = 200000; // mỗi câu lệnh đọc chừng này dòng, để SQL Server không phải xếp thứ tự hàng triệu dòng một lúc

// Đếm và đọc hàng triệu dòng cần thời gian chờ dài. Nhóm kết nối riêng để không chiếm chỗ của người đang xem web.
const EXPORT_POOL = { requestTimeoutMs: 10 * 60 * 1000, poolMax: 4, acquireTimeoutMs: 5 * 60 * 1000 };
const resolveExportPool = (definition) => (definition.dataSourceId ? resolveFactsPool(definition) : getPool('DWH', EXPORT_POOL));

/** Số dòng của báo cáo đọc thẳng CSDL, theo từng ngày. null nếu là loại báo cáo khác. */
async function countDirectDbRows(definition, filterValues) {
  definition = activeDefinition(definition, filterValues);
  if (!isDirectDbSourceType(definition)) return null;
  filterValues = await narrowStoreFilters(definition, filterValues);
  const pool = await resolveExportPool(definition);
  definition = await withStoreScope(await withStoresExcluded(definition, filterValues), filterValues);
  const days = await countRowsByDay(pool, definition, filterValues);
  return { days, total: days.reduce((sum, d) => sum + d.rows, 0) };
}

/**
 * Báo cáo đọc thẳng CSDL có rất nhiều dòng (bản 16.4, lib/largeExport.js): đọc lần lượt theo ngày thay vì tải hết vào bộ nhớ. Nội dung giống hệt
 * runDefinitionForExport(), chỉ khác là `rows` thay bằng readRows(). `days` lấy từ countDirectDbRows().
 */
async function openDirectDbExport(rawDefinition, rawFilterValues, days) {
  rawDefinition = activeDefinition(rawDefinition, rawFilterValues);
  const filterValues = await narrowStoreFilters(rawDefinition, rawFilterValues);
  const pool = await resolveExportPool(rawDefinition);
  const definition = await withStoreScope(await withStoresExcluded(rawDefinition, filterValues), filterValues);
  const updated = await describeUpdated(definition, filterValues);
  const [addAverage, note, b2b] = await Promise.all([
    weightedAverageOf(pool, definition, filterValues),
    describeDirectDbData(pool, definition, filterValues),
    definition.b2bTrongLe ? loadDailyB2B(pool, definition, filterValues) : null
  ]);
  const projectable = definition.columns.filter(c => (typeof c === 'string' ? c : c.key) !== 'stt');

  const chunks = [];
  for (const { day, rows } of days) {
    const last = chunks[chunks.length - 1];
    if (last && last.rows + rows <= DAYS_CHUNK_ROWS) { last.from = day; last.rows += rows; } else chunks.push({ from: day, to: day, rows });
  }
  async function* readRows() {
    for (const chunk of chunks) {
      for await (const row of streamRowsBetween(pool, definition, filterValues, chunk)) {
        if (addAverage) addAverage(row);
        if (b2b) b2b.adjust(row);
        yield projectColumns(row, projectable);
      }
    }
  }
  const result = {
    columns: describeColumns(definition.columns), columnGroups: definition.columnGroups || null,
    standaloneColumnColors: definition.standaloneColumnColors || null, periodLabel: note.label, updatedLabel: updated.label,
    warnings: [...updated.warnings, ...(note.warnings || []), ...(b2b ? b2b.warnings : [])],
    ...(b2b ? { blankTotals: b2b.blankTotals } : {})
  };
  return { ...(definition.closedStoresNote ? definition.closedStoresNote(result) : result), readRows };
}

module.exports = { loadDefinition, invalidateDefinitionCache, runDefinition, runDefinitionForExport, countDirectDbRows, openDirectDbExport, resolveFactsPool };
