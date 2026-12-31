// routes/reports.js — Danh mục báo cáo (app.ReportCatalog), lọc theo quyền
// của người dùng (app.RoleReportAccess — xem lib/permissions.js), chạy báo
// cáo và xuất file. ĐỊNH NGHĨA báo cáo (bộ lọc/cột) luôn đọc từ
// app.ReportCatalog (CSDL RP). Dữ liệu THẬT có 5 đường, theo SourceType:
//   'directDb'    — Data Warehouse mặc định hoặc nguồn bổ sung
//                    (DataSourceId — xem lib/dataSourcePool.js), query SQL
//                    tại chỗ (lib/reportEngine.js).
//   'apiReport'/
//   'apiRealtime' — gọi API Server CỦA CHÍNH MÌNH qua HTTP
//                    (lib/apiReportClient.js) — dùng khi cần dữ liệu
//                    realtime mà API Server đã có sẵn kết nối, tránh Report
//                    Server tự mở thêm một đường kết nối trực tiếp riêng.
//   'externalApi' — gọi THẲNG một API do ĐỐI TÁC BÊN NGOÀI xây dựng, không
//                    qua API Server (lib/externalReportClient.js).
//   'composite'   — ghép NHIỀU khối nguồn (blocks) thành 1 dòng/thực thể
//                    theo entityCode rồi mới chạy công thức
//                    (lib/compositeReportRunner.js) — dùng khi 1 báo cáo
//                    cần trộn "hôm nay" (directDb/apiRealtime) với "cùng kỳ
//                    năm trước" + "chỉ tiêu" (dwh.SalesTargets), xem README
//                    mục "Báo cáo ghép nhiều nguồn (composite)".
//   'topZeroStock' — báo cáo riêng "Top bán chạy tồn kho = 0" (tự xếp hạng +
//                    lọc ngưỡng tồn kho, không phải SELECT phẳng), xem
//                    lib/topSellingZeroStockRunner.js.
const fs = require('fs');
const { pipeline } = require('stream/promises');
const express = require('express');
const { sql, getPool } = require('../db');
const { requireAuth } = require('../lib/auth');
const { loadDefinition, runDefinition, runDefinitionForExport, countDirectDbRows, resolveFactsPool } = require('../lib/reportRunner');
const { PERSISTED_DIMENSION_COLUMNS } = require('../lib/reportEngine');
const { resolveTitleWithDate, resolveReportHeading, fileDateLabel, toFileName } = require('../lib/reportTitleDate');
const { resolveRequestedRange } = require('../lib/compositeReportRunner');
const { readReportDocMarkdown } = require('../lib/reportBusinessDocs');
const { limitForWeb } = require('../lib/webRows');
const { assertExportRowLimit, LARGE_EXPORT_ROWS } = require('../lib/largeExport');
const { exportLargeExcel, exportExcel, exportExcelWithChartSheet, exportMultiSheetExcel, exportPdf, assertPdfRowLimit, mergePdfBuffers } = require('../lib/exportFile');
const { buildChartImages, buildHoaDonChartImages } = require('../lib/khachHangTuanRunner');
const { SHEET_OPTIONS } = require('../lib/brgWeeklyPostRunner');
const { PUSH_SALE_SHEET_OPTIONS, listPushSaleCampaignsForFilter } = require('../lib/pushSaleRunner');
const { FORECAST_POST_SHEET_OPTIONS, listForecastPostCampaignsForFilter } = require('../lib/forecastPostRunner');
const { DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS } = require('../lib/doanhThuMtdSieuThiRunner');
const { NGANH_HANG_SHEET_OPTIONS } = require('../lib/nganhHangBrgRunner');
const { SKU_SHEET_SOURCE, SKU_SHEET_OPTIONS } = require('../lib/reportSheets');
const { TOP200_SALE_SHEET_OPTIONS } = require('../lib/top200SaleRunner');
const { TRUY_XUAT_HANG_HOA_SHEET_OPTIONS, listTruyXuatHangHoaMaHangOptions, listTruyXuatHangHoaSupplierOptions } = require('../lib/truyXuatHangHoaRunner');
const { ASM_SHEET_OPTIONS } = require('../lib/asmRunner');
const { sheetOptionsFor: tichDiemSheetOptions, listLoyaltyProgramsForFilter } = require('../lib/tichDiemRunner');
const { listCustomerProfileSheetOptions, buildSoSanhTheAppChartImages } = require('../lib/customerProfileRunner');
const { DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS } = require('../lib/doanhThuMtdKeHoachRunner');

// MULTI_SHEET_SOURCE_TYPES (bản 12.4, theo yêu cầu người dùng — "Báo cáo
// Push Sale" cũng cần xuất gộp nhiều sheet "giống cái báo cáo post của bên
// marketing") — TỔNG QUÁT HOÁ route POST /:reportId/export-sheets bên dưới,
// trước đây hardcode CHỈ 'brgWeeklyPost' (bản 11.26/11.58) — giờ tra theo
// SourceType, dễ thêm SourceType multi-sheet MỚI sau này (chỉ cần thêm 1
// dòng ở đây, KHÔNG sửa logic route).
//
// SỬA bản 12.8 ("Báo cáo chân dung khách hàng") — `getSheetOptions` giờ
// LUÔN là 1 hàm ASYNC (KHÔNG còn `sheetOptions` mảng TĨNH) — danh sách
// sheet của báo cáo MỚI này ĐỘNG theo `dwh.CustomerTiers` (hạng có thể
// thêm/sửa/xoá bất kỳ lúc nào qua etl-admin, không cố định như campaignId/
// sheet của brgWeeklyPost/pushSale) — gộp về 1 GIAO DIỆN DUY NHẤT thay vì
// 2 cách (mảng tĩnh + hàm động), đơn giản hơn cho người đọc sau này. 2
// entry CŨ chỉ cần bọc mảng tĩnh có sẵn thành `async () => ARRAY`, KHÔNG
// đổi hành vi.
const MULTI_SHEET_SOURCE_TYPES = {
  brgWeeklyPost: { getSheetOptions: async () => SHEET_OPTIONS },
  pushSale: { getSheetOptions: async () => PUSH_SALE_SHEET_OPTIONS },
  forecastPost: { getSheetOptions: async () => FORECAST_POST_SHEET_OPTIONS },
  top200Sale: { getSheetOptions: async () => TOP200_SALE_SHEET_OPTIONS },
  khachHangChanDung: { getSheetOptions: listCustomerProfileSheetOptions },
  // doanhThuMtdKeHoach (bản 14.6, theo yêu cầu người dùng — thêm sheet "Mã
  // hàng B2B trong bán lẻ" bên cạnh sheet "Theo dõi doanh thu" đã có, xem
  // lib/doanhThuMtdKeHoachRunner.js) — mirror ĐÚNG mẫu tĩnh forecastPost/
  // top200Sale ở trên (danh sách sheet CỐ ĐỊNH, không cần hàm động).
  doanhThuMtdKeHoach: { getSheetOptions: async () => DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS },
  // truyXuatHangHoa (theo yêu cầu người dùng 17/12/2026 — "Báo cáo truy
  // xuất hàng hoá", xem lib/truyXuatHangHoaRunner.js) — mirror ĐÚNG mẫu
  // tĩnh forecastPost/top200Sale ở trên.
  truyXuatHangHoa: { getSheetOptions: async () => TRUY_XUAT_HANG_HOA_SHEET_OPTIONS },
  // asm (18/12/2026, theo yêu cầu người dùng — "Báo cáo ASM", menu "Mua
  // hàng") — mirror ĐÚNG mẫu tĩnh forecastPost/top200Sale ở trên.
  asm: { getSheetOptions: async () => ASM_SHEET_OPTIONS },
  tichDiem: { getSheetOptions: tichDiemSheetOptions }, // theo hình thức tặng của chương trình đang chọn
  doanhThuMtdSieuThi: { getSheetOptions: async () => DOANHTHU_MTD_SIEUTHI_SHEET_OPTIONS },
  nganhHangBrg: { getSheetOptions: async () => NGANH_HANG_SHEET_OPTIONS },
  [SKU_SHEET_SOURCE]: { getSheetOptions: async () => SKU_SHEET_OPTIONS } // báo cáo theo mã hàng, xem lib/reportSheets.js
};
const { buildDoanhThuTongHopHcrcMonthlyWorkbook } = require('../lib/doanhThuTongHopHcrcMonthlyExport');
const { filterColumns, filterGroups, computeSummaryCards } = require('../lib/reportCellFormat');
const { getUserContext } = require('../lib/permissions');
const { loadDiemStkMapping, buildStkIdLookup, loadKhoStkIds, reportExcludesKho } = require('../lib/diemStkMapping');
const { loadStoreScope, storeScopeConditions, fieldsOf } = require('../lib/storeScope');
const { wantsClosed } = require('../lib/closedStores');
const { listCampaigns: listPromoCampaigns } = require('../lib/brgWeeklyPostCore');
const reportResultCache = require('../lib/reportResultCache');
const { logAction } = require('../lib/auditLog');
const { setDownloadName } = require('../lib/downloadHeader');
const { createRequestCache } = require('../lib/reportHeavyDataCache');

const router = express.Router();
router.use(requireAuth);

// extendExportTimeout (bản 12.26, SỬA LỖI THẬT — người dùng báo cáo xuất
// Excel/PDF của báo cáo NHIỀU DÒNG (vd "Doanh thu theo ngành hàng - theo mã
// hàng", "Báo cáo nhập hàng theo ngành hàng - theo mã hàng" — domain 1 dòng/
// (siêu thị, MÃ HÀNG, NCC, ngày), có thể gấp hàng trăm/hàng nghìn lần số
// dòng domain gộp theo ngành hàng thường) báo lỗi mạng ("Failed to fetch")
// giữa chừng — KHÔNG phải lỗi dữ liệu/code xử lý, mà do Nginx
// (deploy/nginx.conf, `location /api/`) VÀ Node (server.js:
// `server.timeout`) đều đặt timeout CHUNG 60-120s cho MỌI route — build +
// gửi file Excel/PDF hàng chục/trăm nghìn dòng dễ vượt mốc đó, bị cắt kết
// nối giữa chừng dù backend vẫn đang xử lý bình thường. ĐÚNG lớp lỗi đã gặp
// 1 lần trước đây ở etl-admin "Nhập hàng loạt Sync Job/Nguồn dữ liệu" (xem
// deploy/nginx.conf, location riêng cho 2 route đó) — áp dụng lại ĐÚNG
// hướng sửa: nới riêng timeout cho 3 route xuất báo cáo (CHỈ các route
// này, KHÔNG đổi mặc định 120s chung của server.js — mặc định đó là lớp
// phòng thủ slow-loris cho MỌI route khác, không nên nới chung). PHẢI nới
// cả Nginx (deploy/nginx.conf, location riêng mới thêm) — thiếu 1 trong 2
// bên thì bên còn lại vẫn cắt trước.
const EXPORT_TIMEOUT_MS = 10 * 60 * 1000; // 10 phút — dư so với quy mô thật, khớp tinh thần mốc Nhập hàng loạt ở nginx.conf
// KHÔNG cần tự trả lại server.timeout mặc định sau khi response xong — dù
// deploy/nginx.conf khai `upstream hcrc_rp_server { keepalive 32; }` (tái
// sử dụng socket Nginx<->Node), Node TỰ áp lại ĐÚNG `server.timeout` mặc
// định cho MỖI request mới trên 1 socket tái sử dụng, bất kể request
// TRƯỚC đó đã tự đặt timeout riêng gì (đã tự kiểm chứng bằng thực nghiệm
// — 1 lần review độc lập trước đó nghi ngờ timeout "rò rỉ" sang request
// khác dùng chung socket là KHÔNG ĐÚNG, xem lịch sử sửa đổi file này).
function extendExportTimeout(req, res, next) {
  req.setTimeout(EXPORT_TIMEOUT_MS);
  next();
}

// catalogListCache (bản 12.83, theo yêu cầu người dùng — "chuyển báo cáo
// trên desktop vẫn bị chậm") — GET / (danh mục báo cáo theo menuCode) TRƯỚC
// ĐÓ không cache gì, mỗi lần bấm tab/mở lại trang đều JOIN app.ReportCatalog
// + app.MenuItems lại từ đầu — ĐÚNG lớp khoảng trống y hệt lib/reportRunner.js
// :loadDefinition() đã sửa ở bản 12.82 (xem chú thích ở đó) — cache NGUYÊN
// phần CHƯA lọc theo quyền (allRows, giống nhau cho MỌI người dùng cùng
// menuCode/domain), lọc theo quyền (context.reportIds) VẪN làm ở TỪNG
// request như cũ — không lộ dữ liệu cache chéo giữa các người dùng khác
// quyền. invalidateCatalogListCache() xoá TOÀN BỘ cache (không cố lọc đúng
// 1 menuCode/domain bị đổi — đơn giản, an toàn, chấp nhận query lại hơi
// thừa cho vài khoá khác ngay sau 1 lần sửa Catalog, không đáng kể).
const CATALOG_LIST_CACHE_TTL_MS = 60 * 1000;
const catalogListCache = new Map(); // "menuCode|domain" -> { expiresAt, rows }

function invalidateCatalogListCache() {
  catalogListCache.clear();
}

async function loadCatalogRowsUncached(menuCode, domain) {
  const rpPool = await getPool('RP');
  const request = rpPool.request();
  // MenuCode/MenuLabel/MenuSortOrder + SubGroupId/SubGroupLabel/
  // SubGroupSortOrder (bản 13.2) — ReportsPage.jsx (rp-user) dùng để tự vẽ
  // cây Nhóm lớn → Nhóm con → Báo cáo (xem rp-db/schema.sql:
  // app.ReportCatalogSubGroups) — LEFT JOIN vì không phải báo cáo nào cũng
  // có nhóm con (SubGroupId NULL = hiện thẳng dưới nhóm lớn).
  let query = `
    SELECT c.ReportId, c.Title, c.Domain,
           m.Code AS MenuCode, m.Label AS MenuLabel, m.SortOrder AS MenuSortOrder,
           c.SubGroupId, sg.Label AS SubGroupLabel, sg.SortOrder AS SubGroupSortOrder
    FROM app.ReportCatalog c
    JOIN app.MenuItems m ON c.MenuItemId = m.Id
    LEFT JOIN app.ReportCatalogSubGroups sg ON sg.Id = c.SubGroupId
    WHERE c.IsActive = 1
  `;
  if (menuCode) {
    request.input('menuCode', sql.VarChar(50), menuCode);
    query += ' AND m.Code = @menuCode';
  }
  if (domain) {
    request.input('domain', sql.VarChar(50), domain);
    query += ' AND c.Domain = @domain';
  }
  query += ' ORDER BY c.Title';
  const result = await request.query(query);
  return result.recordset;
}

async function loadCatalogRows(menuCode, domain) {
  const cacheKey = `${menuCode || ''}|${domain || ''}`;
  const cached = catalogListCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.rows;
  const rows = await loadCatalogRowsUncached(menuCode, domain);
  catalogListCache.set(cacheKey, { expiresAt: Date.now() + CATALOG_LIST_CACHE_TTL_MS, rows });
  return rows;
}

async function requireReportAccess(req, res, reportId) {
  const context = await getUserContext(req.user.sub);
  if (!context) {
    res.status(401).json({ error: 'Tài khoản không còn hoạt động' });
    return null;
  }
  if (!context.reportIds.has(reportId)) {
    res.status(403).json({ error: 'Bạn không có quyền xem báo cáo này' });
    return null;
  }
  // SỬA LỖI THẬT (bản 13.3, phát hiện qua review độc lập — mirror ĐÚNG lớp
  // kiểm tra vừa thêm ở GET /reports) — TRƯỚC ĐÂY route này (dùng chung cho
  // GET /:reportId, /run, /export, /export-month, /export-sheets) CHỈ kiểm
  // tra context.reportIds (app.RoleReportAccess), bỏ qua hẳn context.menuCodes
  // (app.RoleMenuAccess) — 1 vai trò bị THU HỒI quyền vào nhóm chứa báo cáo
  // đó (nhưng còn sót RoleReportAccess riêng báo cáo) đã biến mất khỏi cây
  // menu (xem GET / ở dưới) nhưng VẪN xem/chạy/xuất được thẳng qua URL/link
  // cũ nếu thiếu lớp kiểm tra này. loadCatalogRows() không tham số dùng
  // CHUNG cache 60s với GET / (cacheKey '|') — không tốn thêm truy vấn mới.
  //
  // !context.userReportIds.has(reportId) — SỬA LỖI THẬT 2 (phát hiện qua
  // review độc lập VÒNG SAU) — báo cáo gán RIÊNG cho 1 người qua
  // app.UserReportAccess (bản 8.48) được THIẾT KẾ CHỦ Ý hoạt động ĐỘC LẬP
  // với RoleMenuAccess (admin gán thẳng 1 báo cáo, KHÔNG cần vai trò của
  // người đó có quyền vào cả nhóm) — thiếu điều kiện này sẽ làm "chết" hẳn
  // tính năng gán quyền riêng từng người đã triển khai từ bản 8.48 cho bất
  // kỳ ai không có role nào cấp quyền vào đúng nhóm chứa báo cáo đó.
  //
  // `row` không tìm thấy (báo cáo đã TẮT — IsActive=0, loadCatalogRows()
  // chỉ trả báo cáo đang hoạt động) — KHÔNG coi là lỗi quyền ở đây, để
  // nguyên cho `loadDefinition()`/kiểm tra `isActive` ở GET /:reportId phía
  // dưới tự trả đúng 404 "Không tìm thấy báo cáo" (đúng nguyên nhân thật —
  // báo cáo đã tắt, không phải thiếu quyền — tránh hiểu nhầm khi debug).
  if (!context.isSystemRole) {
    const rows = await loadCatalogRows();
    const row = rows.find(r => r.ReportId === reportId);
    if (row && !context.menuCodes.has(row.MenuCode) && !context.userReportIds.has(reportId)) {
      res.status(403).json({ error: 'Bạn không có quyền xem báo cáo này' });
      return null;
    }
  }
  return context;
}

// Danh mục báo cáo THEO ĐÚNG QUYỀN của người dùng, lọc theo TRANG (menuCode —
// vd GET /api/reports?menuCode=reports-mua-hang cho đúng 1 trong 3 trang báo
// cáo) hoặc theo domain nội bộ (Data Warehouse) nếu cần trực tiếp.
router.get('/', async (req, res, next) => {
  try {
    const context = await getUserContext(req.user.sub);
    if (!context) return res.status(401).json({ error: 'Tài khoản không còn hoạt động' });

    const allRows = await loadCatalogRows(req.query.menuCode, req.query.domain);
    // SỬA LỖI THẬT (bản 13.3, phát hiện qua review độc lập trước khi merge
    // cây menu 3 cấp của ReportsPage.jsx) — TRƯỚC ĐÂY route này CHỈ lọc theo
    // context.reportIds (app.RoleReportAccess), KHÔNG bao giờ kiểm tra
    // context.menuCodes (app.RoleMenuAccess) — khi ReportsPage.jsx còn tự
    // giới hạn `menuCode` gửi lên theo đúng `me.menu` (chỉ các nhóm vai trò
    // ĐƯỢC PHÉP vào), lỗ hổng này vô hại trên thực tế (client không bao giờ
    // gửi menuCode trái phép trong luồng dùng bình thường). Từ bản 13.3,
    // ReportsPage.jsx gọi GET /reports KHÔNG kèm menuCode (tải cả cây 1 lần)
    // — nếu không chặn thêm ở đây, 1 vai trò có RoleReportAccess cho 1 báo
    // cáo nhưng ĐÃ BỊ THU HỒI RoleMenuAccess của đúng nhóm chứa báo cáo đó
    // (hoặc chưa từng được cấp) sẽ lại THẤY báo cáo đó trên cây — sai ý đồ
    // "khoá cả nhóm" của admin. Lọc thêm theo menuCodes, y hệt tinh thần
    // 2 lớp quyền (nhóm + từng báo cáo) đã có từ trước.
    //
    // || context.userReportIds.has(r.ReportId) — SỬA LỖI THẬT (phát hiện
    // qua review độc lập VÒNG SAU, mirror ĐÚNG lý do đã sửa ở
    // requireReportAccess phía trên) — báo cáo gán RIÊNG cho 1 người qua
    // app.UserReportAccess (bản 8.48) hoạt động ĐỘC LẬP với RoleMenuAccess
    // — thiếu điều kiện này báo cáo gán riêng sẽ biến mất khỏi cây menu nếu
    // người đó không có role nào cấp quyền vào đúng nhóm chứa nó.
    const allowed = context.isSystemRole
      ? allRows
      : allRows.filter(r => context.reportIds.has(r.ReportId) && (context.menuCodes.has(r.MenuCode) || context.userReportIds.has(r.ReportId)));
    // Title CÓ THỂ chứa token "{ngayBaoCao}" (xem lib/reportTitleDate.js) —
    // danh sách này chưa có bộ lọc ngày nào được chọn (người dùng mới đang
    // xem danh sách báo cáo để bấm vào), dùng mặc định "hôm nay" (giống hành
    // vi resolveRequestedRange() khi không truyền filterValues) để không lộ
    // token thô ra dropdown chọn báo cáo.
    res.json(allowed.map(r => ({ ...r, Title: resolveTitleWithDate(r.Title, {}, '/') })));
  } catch (err) { next(err); }
});

router.get('/:reportId', async (req, res, next) => {
  try {
    if (!(await requireReportAccess(req, res, req.params.reportId))) return;
    const definition = await loadDefinition(req.params.reportId);
    if (!definition || !definition.isActive) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });
    // CHỈ trả đúng phần rp-user/.../ReportsPage.jsx thật sự dùng để vẽ form
    // lọc (title, filters) — trước đây trả NGUYÊN definition (gộp cả
    // DataSourceId/ApiConnectionId/ExternalConnectionId/blocks composite kèm
    // domain+filters SQL nội bộ/formula thô) cho MỌI người dùng có quyền
    // xem báo cáo đó, lộ chi tiết kiến trúc nguồn dữ liệu không cần cho
    // hiển thị — hữu ích cho kẻ tấn công nếu tài khoản đó bị chiếm.
    // "visualization" (xem hướng_dẫn_báo_cáo.md mục "Biểu đồ") an toàn để lộ
    // thêm — chỉ khai loại biểu đồ/cột nào vẽ trục X, trục giá trị, không
    // đụng gì tới nguồn dữ liệu nội bộ như 3 trường bị chặn ở trên.
    // filters[].optionsSource (domain/tên field JSON nội bộ dùng để dựng
    // danh sách lựa chọn động — xem GET /:reportId/filter-options/:field)
    // cũng là chi tiết kiến trúc nguồn, KHÔNG gửi nguyên cho client — chỉ
    // báo `hasDynamicOptions: true` để rp-user biết cần gọi route đó.
    const filters = (definition.filters || []).map(f => {
      if (!f.optionsSource) return f;
      const { optionsSource, ...rest } = f;
      return { ...rest, hasDynamicOptions: true };
    });
    // title CÓ THỂ chứa token "{ngayBaoCao}" — trang này vẽ TIÊU ĐỀ trước khi
    // người dùng bấm "Chạy báo cáo" (chưa có filters thật), dùng mặc định
    // "hôm nay" cùng lý do ở GET /reports phía trên.
    // visualizationBySheet (bản 12.34, theo yêu cầu người dùng — "Báo cáo
    // chân dung khách hàng" gộp NHIỀU sheet khác hẳn nhau trong CÙNG 1
    // DefinitionJson, chỉ ĐÚNG 1 sheet mới hợp vẽ biểu đồ) — {sheetValue:
    // {type,xField,valueFields,...}}, rp-user tự chọn ĐÚNG cấu hình theo
    // filterValues.sheet đang xem, KHÔNG đổi gì cho báo cáo khác (field
    // KHÔNG khai -> null, hành vi CŨ giữ nguyên y hệt).
    res.json({
      title: resolveTitleWithDate(definition.title, {}, '/'), filters,
      visualization: definition.visualization || null,
      visualizationBySheet: definition.visualizationBySheet || null
    });
  } catch (err) { next(err); }
});

// GET /:reportId/business-doc — phục vụ trang "Hướng dẫn nghiệp vụ"
// (rp-user, 21/12/2026, theo yêu cầu người dùng) — trả NGUYÊN VĂN nội dung
// Markdown file `bc-*.md` của ĐÚNG báo cáo này (tra qua mục 17 "Danh mục
// báo cáo" ở hướng_dẫn_báo_cáo.md, xem lib/reportBusinessDocs.js — KHÔNG
// chép lại nội dung, đọc trực tiếp từ đĩa mỗi lần, cache 60s). Dùng ĐÚNG
// `requireReportAccess()` y hệt GET /:reportId ở trên — chỉ người ĐƯỢC CẤP
// QUYỀN xem báo cáo đó mới xem được tài liệu nghiệp vụ tương ứng.
router.get('/:reportId/business-doc', async (req, res, next) => {
  try {
    if (!(await requireReportAccess(req, res, req.params.reportId))) return;
    // Mirror ĐÚNG kiểm tra isActive của GET /:reportId ở trên — báo cáo đã
    // TẮT (IsActive=0) 404 giống hệt, dù vai trò đó lỡ còn sót
    // RoleReportAccess/UserReportAccess (không bị requireReportAccess() tự
    // dọn — xem chú thích hàm đó) KHÔNG được xem tài liệu của 1 báo cáo
    // không còn hiển thị/chạy được nữa.
    const definition = await loadDefinition(req.params.reportId);
    if (!definition || !definition.isActive) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });
    const doc = await readReportDocMarkdown(req.params.reportId);
    if (!doc) {
      return res.status(404).json({ error: 'Báo cáo này chưa có tài liệu nghiệp vụ — cần bổ sung vào mục "17. Danh mục báo cáo" ở hướng_dẫn_báo_cáo.md.' });
    }
    res.json({ file: doc.file, markdown: doc.markdown });
  } catch (err) { next(err); }
});

// cacheFilterOptionsUnlessSuspicious (bản 10.40, SỬA LỖI THẬT phát hiện
// qua báo cáo người dùng — dropdown "Chi nhánh" hiện "<mã> (chưa khai
// tên)" cho TOÀN BỘ mã, dù người dùng xác nhận các mã đó ĐÃ khai tên
// trong "Ánh xạ Điểm - STK_ID") — NGUYÊN NHÂN THẬT: lib/diemStkMapping.js:
// loadDiemStkMapping() có thể trả về Map RỖNG tạm thời (lỗi kết nối
// thoáng qua tới CSDL ETL_DIEM_STK, vd ngay sau khi restart `rp-server`
// trong lúc pool kết nối chưa kịp sẵn sàng — xem chú thích đầu file đó),
// khiến TOÀN BỘ nhãn rơi về "(chưa khai tên)" — nếu CACHE NGUYÊN kết quả
// SAI này với TTL 2 GIỜ (bản 10.35) thì lỗi THOÁNG QUA biến thành lỗi
// "đóng băng" treo tới 2 giờ, dù gọi lại ngay sau đó sẽ ra đúng. Áp dụng
// CHO CẢ 4 nhánh optionsSource cần dịch tên qua "Ánh xạ Điểm - STK_ID"
// (coreZeroStockBranches/nganhHangBranches/storeCatalog/
// translateStkViaDiemStkMapping) — nếu TOÀN BỘ nhãn trả về đều mang hậu
// tố "(chưa khai tên)" (dấu hiệu nghi ngờ diemMapping rỗng do lỗi thoáng
// qua, KHÁC hẳn trường hợp bình thường chỉ VÀI dòng thiếu tên lẫn trong
// nhiều dòng CÓ tên), chỉ cache NGẮN (30 giây) thay vì TTL đầy đủ — tự
// "lành" sau tối đa 30 giây thay vì treo sai tới 2 giờ, không ảnh hưởng gì
// tới trường hợp bình thường (TTL đầy đủ vẫn áp dụng khi có ít nhất 1 nhãn
// hợp lệ xen giữa).
const SUSPICIOUS_EMPTY_RETRY_TTL_MS = 30 * 1000;
function cacheFilterOptionsUnlessSuspicious(cacheKey, options, normalTtlMs) {
  const allUnnamed = options.length > 0 && options.every(o => /\(chưa khai tên\)$/.test(o.label || ''));
  reportResultCache.set(cacheKey, options, allUnnamed ? SUSPICIOUS_EMPTY_RETRY_TTL_MS : normalTtlMs);
}

// Lấy danh sách lựa chọn THẬT cho 1 ô lọc select/multiSelect (yêu cầu:
// "tất cả kiểu chọn và lọc trong report" phải là dropdown searchable +
// multi-select nối dữ liệu thật, không gõ tay) — chỉ áp dụng cho filter có
// khai `optionsSource` (đọc DISTINCT giá trị 1 field trong Dimensions của
// domain đã đồng bộ qua ETL, vd danh sách chi nhánh của báo cáo
// topZeroStock). Filter KHÔNG khai optionsSource (đã có sẵn `options` tĩnh
// trong definition.filters, vd 4 lựa chọn "Khoảng thời gian xếp hạng") thì
// KHÔNG gọi route này — rp-user dùng luôn `options` trả về ở GET
// /:reportId. `optionsSource` (tên domain/field nội bộ) KHÔNG lộ ra
// response — chỉ dùng ở server để dựng câu truy vấn, cùng nguyên tắc che
// giấu kiến trúc nguồn dữ liệu như route GET /:reportId ở trên.
router.get('/:reportId/filter-options/:field', async (req, res, next) => {
  try {
    const context = await requireReportAccess(req, res, req.params.reportId);
    if (!context) return;
    const definition = await loadDefinition(req.params.reportId);
    if (!definition || !definition.isActive) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });
    // Người chỉ được cấp vài siêu thị chỉ thấy các siêu thị đó trong ô chọn. Bộ nhớ đệm giữ danh sách đủ, lọc lúc trả về.
    const scope = await loadStoreScope({ __storeScope: context.storeScope });
    const onlyMine = (options, allowed) => (scope ? options.filter(o => allowed.has(String(o.value ?? '').trim())) : options);

    const filterDef = (definition.filters || []).find(f => f.field === req.params.field);
    if (!filterDef || !filterDef.optionsSource) return res.status(404).json({ error: 'Bộ lọc không có danh sách lựa chọn động' });

    // Cache TTL DÙNG CHUNG cho mọi nhánh optionsSource bên dưới (bản 9.24 —
    // xem giải thích đầy đủ ở nhánh domain/JSON_VALUE phía dưới). Khai SỚM
    // ở đây để nhánh coreZeroStockBranches (bản 9.54) cũng dùng được, không
    // phải khai riêng.
    // TTL TĂNG 10 phút -> 2 giờ (bản 10.35, theo báo cáo người dùng: mở
    // bộ lọc "Mã hàng"/"Nhà cung cấp" ở báo cáo Mua hàng bị chậm) — nguyên
    // nhân THẬT không đổi so với bản 9.24 (truy vấn JSON_VALUE()+ROW_NUMBER()
    // quét TOÀN BỘ domain, domain `don_dat_hang` giờ CÒN LỚN HƠN nữa sau
    // bản 9.21/9.22 (Lịch sử nhiều năm) + bản 10.24/10.25 (thêm nhánh
    // ON_ORDER/FN_ORDER) + bản 10.31 (thêm chính bộ lọc "Mã hàng" này) —
    // cache 10 phút cũ nghĩa là CHỈ CẦN 10 phút không ai mở dropdown đó là
    // lượt tiếp theo lại phải chạy lại truy vấn chậm từ đầu, CHƯA KỂ cache
    // này là cache TRONG BỘ NHỚ (mất sạch mỗi lần restart `rp-server`, vd
    // sau mỗi lần deploy) — danh sách Mã hàng/NCC/chi nhánh gần như KHÔNG
    // đổi phút-qua-phút hay thậm chí giờ-qua-giờ (chỉ đổi khi phát sinh mã
    // hàng/NCC MỚI lần đầu), nên giữ cache lâu hơn hẳn là an toàn, giảm hẳn
    // tần suất người dùng phải chờ truy vấn chậm. KHÔNG sửa được tận gốc độ
    // chậm của bản thân câu truy vấn ở đây (cần thêm computed+index theo
    // TỪNG field cụ thể trên dwh.ReportFacts — đổi schema bảng dùng chung
    // cho MỌI domain, rủi ro cao hơn, cần đo tải thật với DBA trước khi làm
    // — xem "giá vốn dsmart.md"/VERSION.md bản 10.35 để biết thêm).
    const FILTER_OPTIONS_CACHE_TTL_MS = parseInt(process.env.REPORT_FILTER_OPTIONS_CACHE_TTL_MS, 10) || 2 * 60 * 60 * 1000;
    const filterOptionsCacheKey = ['filter-options', req.params.reportId, req.params.field];

    // optionsSource.coreZeroStockBranches (bản 9.54, theo yêu cầu người
    // dùng) — dropdown "Chi nhánh" của báo cáo Core stock=0 (Mart)/
    // (Minimart) TRƯỚC ĐÂY dùng optionsSource.domain='banhang_sku' — hiện
    // TOÀN BỘ chi nhánh trung tâm, KHÔNG phân biệt loại điểm, khiến người
    // dùng liên tục chọn NHẦM chi nhánh khác loại điểm (vd chọn 1 chi nhánh
    // Mart ở báo cáo Minimart) rồi tưởng báo cáo lỗi. Giờ CHỈ trả đúng tập
    // chi nhánh thuộc ĐÚNG loaiDiem của report này — dùng LẠI NGUYÊN VẸN
    // logic xác định "chain"/LoaiChuoi đã có ở lib/coreZeroStockRunner.js
    // (bản 9.52/9.53: domain doanhthu_chinhanh + LoaiChuoi khai tay ở "Ánh
    // xạ Điểm - STK_ID"), không cần khai domain/valueField riêng ở
    // DefinitionJson nữa (xem seedCoreZeroStockReports.js).
    if (filterDef.optionsSource.coreZeroStockBranches) {
      const cached = reportResultCache.get(filterOptionsCacheKey);
      if (cached) return res.json(onlyMine(cached, scope && scope.stkIds));
      const { resolveEligibleBranchOptions } = require('../lib/coreZeroStockRunner');
      const options = await resolveEligibleBranchOptions(definition);
      cacheFilterOptionsUnlessSuspicious(filterOptionsCacheKey, options, FILTER_OPTIONS_CACHE_TTL_MS);
      return res.json(onlyMine(options, scope && scope.stkIds));
    }

    // optionsSource.nganhHangBranches (bản 9.90, theo yêu cầu người dùng —
    // "3 filter theo Total/LFL/NSO: chọn siêu thị") — dropdown "Siêu thị"
    // RIÊNG cho từng khối của 2 báo cáo "Doanh thu theo ngành hàng"/
    // "(LDTD)" (SourceType='nganhHangBrg') — giá trị 'brg'/'lfl'/'nso' khai
    // sẵn trong DefinitionJson (seedNganhHangReports.js), KHÔNG đọc từ
    // request — xem lib/nganhHangBrgRunner.js:resolveNganhHangBranchOptions().
    if (filterDef.optionsSource.nganhHangBranches) {
      const cached = reportResultCache.get(filterOptionsCacheKey);
      if (cached) return res.json(onlyMine(cached, scope && scope.stkIds));
      const { resolveNganhHangBranchOptions } = require('../lib/nganhHangBrgRunner');
      const options = await resolveNganhHangBranchOptions(definition, filterDef.optionsSource.nganhHangBranches);
      cacheFilterOptionsUnlessSuspicious(filterOptionsCacheKey, options, FILTER_OPTIONS_CACHE_TTL_MS);
      return res.json(onlyMine(options, scope && scope.stkIds));
    }

    // optionsSource.storeCatalog (bản 9.13, theo yêu cầu người dùng — bộ
    // lọc "Siêu thị" cho báo cáo gộp theo NCC) — KHÁC hẳn nhánh domain/
    // JSON_VALUE bên dưới: domain `don_dat_hang` lưu Dimensions.MaDiem là
    // BU_ID THÔ chưa dịch (dịch sang mã Điểm chuẩn ở tầng JS lúc chạy báo
    // cáo — xem lib/purchaseOrderRunner.js), nên KHÔNG đọc trực tiếp từ
    // dwh.ReportFacts được (sẽ ra mã thô khó hiểu, TenDiem luôn rỗng vì
    // VIEW nguồn để NULL). Đọc thẳng bảng "Ánh xạ Điểm - STK_ID" (CSDL ETL,
    // cùng nguồn buildBuIdLookup() dùng) — LUÔN ra đúng mã Điểm/tên siêu thị
    // chuẩn đang hiển thị trên toàn hệ thống.
    if (filterDef.optionsSource.storeCatalog) {
      const diemMapping = await loadDiemStkMapping();
      // Chưa khai "Tên siêu thị" cho mã Điểm này trong "Ánh xạ Điểm -
      // STK_ID" (bản 10.36, theo báo cáo người dùng — dropdown "Siêu thị"
      // hiện mã Điểm trần thay vì tên, TƯỞNG là đọc sai nguồn nhưng thực
      // ra VẪN đọc đúng bảng ánh xạ, chỉ là dòng đó bị để trống cột "Tên
      // siêu thị") — KHÔNG bịa tên, ghi chú rõ lý do thay vì hiện trần mã
      // Điểm khó hiểu (mirror đúng lib/coreZeroStockRunner.js/
      // lib/nganhHangBrgRunner.js đã sửa cùng kiểu này từ bản 9.92).
      const list = [...diemMapping.entries()]
        .filter(([, info]) => !(reportExcludesKho(definition) && String(info.loaiChuoi || '').toUpperCase() === 'KHO'))
        .map(([maDiem, info]) => ({ value: maDiem, label: info.tenSieuThi || `${maDiem} (chưa khai tên)` }))
        .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
      return res.json(onlyMine(list, scope && scope.maDiems));
    }

    // optionsSource.promoCampaigns (bản 11.24, "BRG Weekly Post") — bộ lọc
    // "Chiến dịch khuyến mãi" đọc thẳng dwh.PromoCampaigns (KHÔNG phải
    // domain/Dimensions như nhánh chung bên dưới) — xem lib/brgWeeklyPostCore.js.
    if (filterDef.optionsSource.promoCampaigns) {
      const dwhPool = await getPool('DWH');
      // SỬA bản 11.40 (theo yêu cầu người dùng — "đóng chiến dịch thì có
      // xem báo cáo được không?") — listCampaigns() giờ trả ĐỦ CẢ chiến
      // dịch đã đóng (xem lib/brgWeeklyPostCore.js), đánh dấu "(Đã đóng)"
      // ngay trong nhãn để phân biệt với chiến dịch đang chạy, không cần
      // mở etl-admin mới biết.
      const list = await listPromoCampaigns(dwhPool);
      return res.json(list.map(c => ({
        value: String(c.id),
        label: `${c.name} (${(c.startDate || '').toString().slice(0, 10)} - ${(c.endDate || '').toString().slice(0, 10)})${c.isActive ? '' : ' — Đã đóng'}`
      })));
    }

    // optionsSource.pushSaleCampaigns (bản 12.4, "Báo cáo Push Sale") — bộ
    // lọc "Chiến dịch Push Sale" đọc thẳng dwh.PushSaleCampaigns. KHÁC
    // nhánh optionsSource.promoCampaigns ở trên: StartDate/EndDate ở đây
    // TUỲ CHỌN (bản 12.48 — chiến dịch Push Sale KHÔNG bắt buộc gắn 1
    // khoảng ngày cố định như BRG Weekly Post, chỉ cần khi admin muốn
    // dùng chế độ "Theo chiến dịch" — xem lib/pushSaleRunner.js:
    // resolveCampaignAndRange()). Việc ghép nhãn (gồm cả nối thêm ngày
    // nếu CÓ khai) làm ở listPushSaleCampaignsForFilter(), không lặp lại
    // ở đây.
    if (filterDef.optionsSource.pushSaleCampaigns) {
      const list = await listPushSaleCampaignsForFilter();
      return res.json(list);
    }

    if (filterDef.optionsSource.loyaltyPrograms) return res.json(await listLoyaltyProgramsForFilter()); // "Chương trình tặng voucher - tích điểm khách hàng"

    // optionsSource.forecastPostCampaigns (bản 12.65, "Báo cáo Forecast
    // Post") — bộ lọc "Chiến dịch Forecast Post" đọc thẳng
    // dwh.ForecastPostCampaigns — mirror optionsSource.pushSaleCampaigns ở
    // trên, KHÁC ở chỗ StartDate/EndDate LUÔN BẮT BUỘC (xem dwh/schema.sql)
    // nên nhãn LUÔN có kèm ngày, không cần kiểm tra null.
    if (filterDef.optionsSource.forecastPostCampaigns) {
      const list = await listForecastPostCampaignsForFilter();
      return res.json(list);
    }

    // optionsSource.customerProfileSheets (bản 12.8, "Báo cáo chân dung
    // khách hàng") — bộ lọc "Chọn sheet" ĐỘNG theo dwh.CustomerTiers đang
    // bật — KHÔNG lưu `options` TĨNH trong DefinitionJson như brgWeeklyPost/
    // pushSale (hạng đổi thường xuyên, không muốn phải chạy lại script
    // seed mỗi lần thêm/sửa/xoá hạng) — xem lib/customerProfileRunner.js.
    if (filterDef.optionsSource.customerProfileSheets) {
      const list = await listCustomerProfileSheetOptions();
      return res.json(list);
    }

    // optionsSource.truyXuatHangHoaMaHang (bản 14.23, "Báo cáo truy xuất
    // hàng hoá") — bộ lọc "Mã hàng" đọc THẲNG watchlist
    // etl.TruyXuatHangHoaTargets (KHÔNG dùng nhánh domain/JSON_VALUE chung
    // bên dưới) — mã hàng MỚI thêm, CHƯA từng có bill đồng bộ, vẫn PHẢI
    // hiện trong danh sách lựa chọn — xem lib/truyXuatHangHoaRunner.js.
    // KHÔNG dùng reportResultCache 2 giờ như nhánh domain/JSON_VALUE bên
    // dưới (cache đó dựng ra để né quét CHẬM toàn bộ dwh.ReportFacts —
    // KHÔNG áp dụng ở đây): watchlist vốn NHỎ (tối đa 2000 mã, xem
    // etl/lib/truyXuatHangHoaTargetsImport.js:MAX_IMPORT_ROWS), và
    // loadTruyXuatHangHoaTargets() ĐÃ tự cache 60s rồi — cache THÊM 2 giờ
    // ở đây sẽ khiến mã hàng VỪA thêm KHÔNG hiện ngay trong dropdown,
    // ngược lại đúng điều tài liệu bc-truy-xuat-hang-hoa.md cam kết.
    if (filterDef.optionsSource.truyXuatHangHoaMaHang) {
      const options = await listTruyXuatHangHoaMaHangOptions();
      return res.json(options);
    }

    // optionsSource.truyXuatHangHoaSuppliers (bản 14.23) — bộ lọc "Mã nhà
    // cung cấp" CHỈ trả về NCC của ĐÚNG các mã hàng đang có trong watchlist
    // (KHÔNG dùng domain='nhaphang_sku_nganhhang' chung — sẽ liệt kê NCC
    // của TOÀN BỘ danh mục công ty, không liên quan tới watchlist hẹp của
    // báo cáo này). KHÔNG cache 2 giờ — ĐÚNG lý do ở nhánh
    // truyXuatHangHoaMaHang ngay trên.
    if (filterDef.optionsSource.truyXuatHangHoaSuppliers) {
      const options = await listTruyXuatHangHoaSupplierOptions();
      return res.json(options);
    }

    let { domain, valueField, labelField } = filterDef.optionsSource;
    // Bill khách hàng: mỗi bill 1 dòng, dò mã siêu thị trong đó là đọc nhiều triệu dòng và chạy tranh với chính báo cáo (bản 15.5). Lấy danh sách siêu thị từ doanh
    // thu theo ngày (mã kho nằm ở EntityCode, mỗi siêu thị mỗi ngày 1 dòng), chỉ đọc: có bill thì có doanh thu nên không thiếu siêu thị nào.
    const storesFromRevenue = domain === 'khach_hang_giao_dich' && valueField === 'StkId';
    if (storesFromRevenue) domain = 'doanhthu_chinhanh';
    // valueField/labelField chèn thẳng vào chuỗi SQL (JSON_VALUE path) —
    // dù đến từ DefinitionJson do admin cấu hình (không phải người dùng
    // cuối gõ), vẫn kiểm tra ký tự để nhất quán với nguyên tắc "không cột
    // nào ngoài chữ/số/gạch dưới lọt vào câu SQL" (xem
    // etl/lib/tableSyncEngine.js:assertSafeIdentifier).
    const FIELD_RE = /^[A-Za-z0-9_]+$/;
    if (!FIELD_RE.test(valueField) || (labelField && !FIELD_RE.test(labelField))) {
      return res.status(500).json({ error: 'Cấu hình optionsSource không hợp lệ' });
    }

    // Cache TTL DÀI (bản 9.24, SỬA LỖI dropdown chậm — báo cáo người dùng:
    // "Nhà cung cấp" mở ra phải đợi 1 lúc mới ra danh sách) — truy vấn bên
    // dưới quét JSON_VALUE() + ROW_NUMBER() trên TOÀN BỘ dòng của domain
    // (giờ domain `don_dat_hang` có thêm nhiều năm dữ liệu lịch sử — bản
    // 9.21/9.22 — nên chậm hẳn so với trước). Bản 11.15 đã thêm cột
    // PERSISTED+INDEX cho `MaNCC`/`MaHang` (xem columnExpr() ở trên) — bớt
    // chậm đi NHIỀU cho 2 field này, nhưng field KHÁC (vd TenNCC/TenHang,
    // hoặc domain khác chưa persisted) vẫn đi JSON_VALUE() như cũ, nên vẫn
    // GIỮ cache dài này làm lớp phòng thủ thứ 2, không bỏ. Danh sách NCC/chi
    // nhánh gần như KHÔNG đổi phút-qua-phút (chỉ đổi khi có NCC mới phát
    // sinh giao dịch) nên cache 10 phút là an toàn — khác hẳn cache 30s của
    // /run (kết quả báo cáo cần mới hơn). reportResultCache dùng CHUNG cho
    // mọi người gọi (không phân biệt user) — đúng nguyên tắc đã ghi ở
    // lib/reportResultCache.js (kết quả chỉ phụ thuộc reportId+field, không
    // phụ thuộc danh tính người gọi). FILTER_OPTIONS_CACHE_TTL_MS/
    // filterOptionsCacheKey đã khai sớm hơn ở đầu route (bản 9.54, dùng
    // chung với nhánh coreZeroStockBranches).
    const ownCacheKey = scope ? [...filterOptionsCacheKey, [...scope.maDiems].sort()] : filterOptionsCacheKey;
    const cached = reportResultCache.get(ownCacheKey);
    if (cached) return res.json(cached);

    // Dùng cột PERSISTED + INDEX thật (xem dwh/schema.sql mục "Tối ưu lọc
    // theo Dimensions" + PERSISTED_DIMENSION_COLUMNS ở lib/reportEngine.js)
    // thay vì JSON_VALUE(...) khi valueField/labelField trùng tên 1 cột đã
    // persisted — SỬA bản 11.15 (theo báo cáo người dùng, dropdown "Nhà
    // cung cấp"/"Mã hàng" tải chậm) — PERSISTED_DIMENSION_COLUMNS khai theo
    // tên FIELD của filter (camelCase, vd 'maNCC'), còn ở ĐÂY cần so khớp
    // theo TÊN CỘT thật (PascalCase, vd 'MaNCC' — đúng giá trị
    // valueField/labelField trong optionsSource) nên so bằng Object.values(),
    // không phải Object.keys(). Field KHÔNG có cột persisted vẫn rơi về
    // JSON_VALUE(...) như cũ, không đổi hành vi.
    const persistedColumnNames = new Set(Object.values(PERSISTED_DIMENSION_COLUMNS));
    // Trường có chỉ mục riêng trên dwh.ReportFacts (dwh/schema.sql): dòng mới nhất của từng giá trị tìm được ngay trên chỉ mục, chỉ các dòng đó mới phải mở ra đọc nhãn
    // (bản 15.6). Trước đó mở và sắp xếp mọi dòng của mọi năm. Trường khác vẫn đi cách cũ, các nguồn đó nhỏ.
    const INDEXED = { STK_ID: 'StkId', MaNCC: 'MaNCC', MaHang: 'MaHang', MaNganhHang: 'MaNganhHang', MaHangHienThi: 'MaHangHienThi', MaChiNhanh: 'MaChiNhanh', MaKho: 'MaKho' };
    const indexedColumn = storesFromRevenue ? null : INDEXED[valueField];
    const columnExpr = (f) => (storesFromRevenue ? 'EntityCode' : f === valueField && indexedColumn ? `[${indexedColumn}]` : persistedColumnNames.has(f) ? `[${f}]` : `JSON_VALUE(Dimensions, '$.${f}')`);
    const valueExpr = columnExpr(valueField);
    const labelExpr = columnExpr(labelField || valueField);

    const pool = await resolveFactsPool(definition);
    // Nhãn lấy từ dòng SyncedAt MỚI NHẤT của mỗi giá trị (bản 9.14, SỬA LỖI
    // phát hiện qua báo cáo người dùng — dropdown "Nhà cung cấp" hiện tên
    // lỗi font dù VIEW nguồn đã sửa) — TRƯỚC ĐÂY dùng `MAX(label)` (so
    // sánh CHUỖI theo thứ tự chữ cái), nên khi 1 giá trị có NHIỀU dòng lịch
    // sử với nhãn khác nhau (vd đổi tên NCC, hoặc như lần này — VIEW đổi
    // cột nguồn hết lỗi font nhưng dòng LỊCH SỬ cũ vẫn còn trong
    // dwh.ReportFacts tới khi đồng bộ lại), `MAX` có thể chọn NHẦM bản ghi
    // CŨ nếu nó tình cờ sắp xếp chữ cái sau bản mới — không liên quan gì
    // tới thời điểm đồng bộ thật. Dùng ROW_NUMBER() để lấy nhãn của
    // dòng mới nhất: trường có chỉ mục riêng thì theo ngày số liệu mới nhất (bản 15.6), trường khác theo lần đồng bộ mới nhất.
    const optionsRequest = pool.request().input('domain', sql.VarChar(50), domain);
    const scopeSql = storeScopeConditions(optionsRequest, scope, domain, 
      f => f === valueField || fieldsOf(definition).has(f) || (domain === 'don_dat_hang' && f === 'MaKho'), columnExpr)
      .map(condition => ` AND ${condition}`).join('');
    const result = await optionsRequest
      .query(storesFromRevenue ? `
        SELECT DISTINCT EntityCode AS value, EntityCode AS label FROM dwh.ReportFacts WHERE Domain = @domain AND EntityCode IS NOT NULL${scopeSql}
      ` : indexedColumn ? `
        SELECT x.value, ${labelField && labelField !== valueField ? `JSON_VALUE(f.Dimensions, '$.${labelField}')` : 'x.value'} AS label
        FROM (
          SELECT Id, ${valueExpr} AS value, ROW_NUMBER() OVER (PARTITION BY ${valueExpr} ORDER BY EventDate DESC, Id DESC) AS rn
          FROM dwh.ReportFacts WHERE Domain = @domain AND ${valueExpr} IS NOT NULL${scopeSql}
        ) x JOIN dwh.ReportFacts f ON f.Id = x.Id
        WHERE x.rn = 1 ORDER BY label
      ` : `
        ;WITH ranked AS (
          SELECT
            ${valueExpr} AS value,
            ${labelExpr} AS label,
            ROW_NUMBER() OVER (
              PARTITION BY ${valueExpr}
              ORDER BY SyncedAt DESC
            ) AS rn
          FROM dwh.ReportFacts WITH (FORCESEEK)
          WHERE Domain = @domain AND ${valueExpr} IS NOT NULL${scopeSql}
        )
        SELECT value, label FROM ranked WHERE rn = 1 ORDER BY label
      `);

    // Danh sách rỗng ở đây có 2 NGUYÊN NHÂN hoàn toàn khác nhau, cùng ra
    // 200 [] cho client — bình thường (domain CHƯA có dữ liệu, vd mới
    // triển khai, ETL chưa chạy lần đầu) và CẤU HÌNH SAI (optionsSource.
    // domain/valueField gõ sai tên, admin không hề biết vì giao diện chỉ
    // thấy ô lọc "trống", giống hệt trường hợp bình thường) — trước đây
    // không phân biệt được, phải soát DB tay mới biết. Chỉ truy vấn THÊM
    // ở nhánh HIẾM (rỗng) này để phân biệt, không tốn thêm round-trip cho
    // đường thường (có kết quả).
    if (!result.recordset.length && !scope) { // người bị giới hạn siêu thị thấy danh sách trống là bình thường
      const domainCheck = await pool.request().input('domain', sql.VarChar(50), domain)
        .query('SELECT COUNT(*) AS Cnt FROM dwh.ReportFacts WHERE Domain = @domain');
      const domainRowCount = domainCheck.recordset[0].Cnt;
      if (domainRowCount === 0) {
        console.warn(`⚠️  [filter-options] báo cáo "${req.params.reportId}" field "${req.params.field}" — optionsSource.domain "${domain}" KHÔNG có dòng nào trong dwh.ReportFacts (domain gõ sai trong DefinitionJson, hoặc ETL chưa từng đồng bộ domain này) — trả danh sách RỖNG cho client, DỄ NHẦM với "domain có thật nhưng chưa có dữ liệu". Kiểm tra lại optionsSource.domain.`);
      } else {
        console.warn(`⚠️  [filter-options] báo cáo "${req.params.reportId}" field "${req.params.field}" — domain "${domain}" CÓ dữ liệu (${domainRowCount} dòng) nhưng KHÔNG dòng nào có "${valueField}" khác NULL trong Dimensions — optionsSource.valueField có thể gõ sai tên cột. Trả danh sách RỖNG cho client.`);
      }
    }

    // optionsSource.translateStkViaDiemStkMapping (bản 10.39, theo báo cáo
    // người dùng — bộ lọc "Chi nhánh" của "Báo cáo nhập hàng theo ngành
    // hàng" hiện thẳng STK_ID trần làm NHÃN, vì khai `valueField: 'STK_ID'`
    // mà KHÔNG khai `labelField` — domain `nhaphang_nganhhang` cũng KHÔNG
    // có cột tên chi nhánh nào để JOIN (VIEW nguồn không JOIN STOCK, xem
    // "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 2). Đúng quy
    // ước đã thêm ở CLAUDE.md (bản 10.37) — Siêu thị PHẢI lấy tên từ "Ánh
    // xạ Điểm - STK_ID", KHÔNG JOIN thẳng STOCK vào VIEW (tên kho có thể
    // đổi qua các kỳ, chỉ bảng ánh xạ biết tên CHUẨN hiện tại) — dịch
    // NHÃN qua `buildStkIdLookup()` (MIRROR đúng cách
    // lib/coreZeroStockRunner.js/lib/nganhHangBrgRunner.js đã làm), GIỮ
    // NGUYÊN `value` = STK_ID thô (báo cáo lọc theo đúng STK_ID này ở
    // tầng dưới, KHÔNG dịch qua Mã Điểm như domain đơn đặt hàng).
    let options = result.recordset;
    if (filterDef.optionsSource.translateStkViaDiemStkMapping) {
      const diemMapping = await loadDiemStkMapping();
      const stkLookup = buildStkIdLookup(diemMapping);
      // SỬA bản 10.52 (báo cáo người dùng — dropdown "Siêu thị" của báo cáo
      // "Doanh thu theo ngành hàng - theo mã hàng" hiện "(chưa khai tên)"
      // cho MỌI mã, dù "Ánh xạ Điểm - STK_ID" đã khai đủ) — `r.value` đọc
      // qua JSON_VALUE() có thể mang khoảng trắng đệm ở cuối (STK_ID trong
      // DSMART thường là CHAR cố định độ dài) nên KHÔNG khớp tuyệt đối với
      // key đã `.trim()` sẵn của `stkLookup` (`buildStkIdLookup()` dựng từ
      // `parseStkList()` — luôn trim). CÙNG lỗi đã vá ở
      // lib/nganhHangBrgRunner.js:resolveNganhHangBranchOptions() (dòng
      // `dimensions.STK_ID.trim()`) nhưng CHƯA áp dụng ở nhánh này — so
      // sánh bằng (`=`) trong SQL Server không phân biệt khoảng trắng đệm
      // cuối chuỗi, nên trim ở đây KHÔNG ảnh hưởng tới việc lọc báo cáo
      // sau khi chọn.
      const trim = (v) => (typeof v === 'string' ? v.trim() : v);
      options = options
        .map((r) => {
          const value = trim(r.value);
          return { value, label: stkLookup.get(value)?.tenSieuThi || `${value} (chưa khai tên)` };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'vi'));
    }

    // Báo cáo không tính Kho thì ô chọn siêu thị cũng không hiện Kho.
    if (['STK_ID', 'StkId', 'MaChiNhanh'].includes(filterDef.optionsSource.valueField) && reportExcludesKho(definition)) {
      const khoStkIds = await loadKhoStkIds();
      options = options.filter(o => !khoStkIds.has(String(o.value ?? '').trim()));
    }

    // optionsSource.showCodeInLabel (bản 11.15, theo yêu cầu người dùng —
    // dropdown "Nhà cung cấp"/"Mã hàng" ở báo cáo Mua hàng chỉ hiện TÊN,
    // không thấy MÃ đâu để biết đang chọn đúng NCC/mã hàng nào, tên dài dễ
    // trùng khó phân biệt) — ghép "<Mã> — <Tên>" làm label hiển thị, CHỈ
    // khi labelField KHÁC valueField (field có labelField riêng mới có ý
    // nghĩa ghép thêm mã — field tự nó đã LÀ mã như "trạng thái" thì khai
    // cờ này cũng vô hại, value===label nên if dưới tự bỏ qua). KHÔNG đổi
    // `value` gửi lên khi lọc — chỉ đổi CHỮ hiển thị trong dropdown.
    if (filterDef.optionsSource.showCodeInLabel) {
      options = options.map((r) => (
        r.value != null && r.label != null && String(r.value) !== String(r.label)
          ? { value: r.value, label: `${r.value} — ${r.label}` }
          : r
      ));
    }

    cacheFilterOptionsUnlessSuspicious(ownCacheKey, options, FILTER_OPTIONS_CACHE_TTL_MS);
    res.json(options);
  } catch (err) { next(err); }
});

router.post('/:reportId/run', async (req, res, next) => {
  try {
    const context = await requireReportAccess(req, res, req.params.reportId);
    if (!context) return;
    const definition = await loadDefinition(req.params.reportId);
    if (!definition || !definition.isActive) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });
    // forecastPost (bản 12.74, SỬA LỖI THẬT — người dùng báo "Failed to
    // fetch" trên chính nút "Lọc" của báo cáo Forecast Post, ĐÚNG lớp lỗi
    // đã gặp ở bản 12.26 (xem extendExportTimeout() trên) — nhưng lần này
    // KHÔNG phải do NHIỀU DÒNG xuất file, mà do bản 12.72 đổi công thức
    // "TB 15 ngày"/"TB 15 ngày cao nhất" sang quét RAW từng ngày trong
    // AVERAGE_LOOKBACK_DAYS=365 ngày (gấp ~4 lần 90 ngày cũ) — CHO MỖI mã
    // hàng trong Targets, NGAY CẢ ở `/run` xem trên web (không riêng
    // /export). `/run` DÙNG CHUNG cho MỌI báo cáo nên KHÔNG thể nới timeout
    // mặc định (lớp phòng thủ slow-loris, xem chú thích extendExportTimeout())
    // — CHỈ nới ĐÚNG khi sourceType='forecastPost'. PHẢI nới CẢ Nginx
    // (deploy/nginx.conf, location riêng `=/api/reports/bc-forecast-post/run`)
    // — thiếu 1 trong 2 bên thì bên còn lại vẫn cắt trước, giống bài học
    // bản 12.26.
    //
    // top200Sale (bản mới, SỬA LỖI THẬT — người dùng báo "Failed to fetch"
    // ĐÚNG trên nút "Lọc" của báo cáo Top 200 sale, CÙNG LỚP LỖI vừa sửa
    // ở trên) — `fetchChainSalesAggregate()` (lib/top200SaleRunner.js)
    // quét TOÀN BỘ domain `doanhthu_sku_nganhhang` cho CẢ kho lọc dải ngày
    // (không giới hạn theo mã hàng/siêu thị nào, KHÁC Forecast Post vốn
    // chỉ quét đúng các mã hàng đã khai Chỉ tiêu) — dải ngày rộng (vd ~6
    // tuần) dễ vượt quá 65s mặc định của Nginx trước khi Node trả xong.
    // PHẢI nới CẢ Nginx (deploy/nginx.conf, location riêng
    // `^/api/reports/(bc-forecast-post|bc-top-200-sale|bc-chan-dung-khach-hang)/run$`).
    // khachHangChanDung (bản 14.95): cả tháng xem dưới 10 giây, nhưng nhiều tháng thì có thể quá 65 giây.
    if (['forecastPost', 'top200Sale', 'khachHangChanDung', 'doanhThuMtdSieuThi', 'nganhHangBrg', SKU_SHEET_SOURCE].includes(definition.sheetSource || definition.sourceType)) req.setTimeout(EXPORT_TIMEOUT_MS);

    // __storeScope (bản 8.51) — SERVER tự gắn theo app.UserStoreAccess của
    // người đang gọi, GHI ĐÈ bất kỳ giá trị nào client lỡ gửi lên ở đúng
    // field này (spread TRƯỚC, gán SAU — không tin client tự khai phạm vi
    // dữ liệu của chính họ) — xem lib/compositeReportRunner.js.
    const filters = { ...(req.body?.filters || {}), __storeScope: context.storeScope };
    // Chặn trên (khớp đúng api-server/routes/v1/reports.js) — trước đây
    // pageSize lấy nguyên từ req.body không giới hạn, gọi {"pageSize":5000000}
    // là SQL Server cố trả cả triệu dòng vào 1 response JSON, vượt xa mức
    // 5000 dòng cố định của /export (bypass ngầm giới hạn xuất file).
    const page = Math.max(1, parseInt(req.body?.page, 10) || 1);
    const pageSize = Math.min(Math.max(1, parseInt(req.body?.pageSize, 10) || 200), 1000);

    // Cache TTL ngắn (lib/reportResultCache.js) — nhiều người dùng/dashboard
    // hay gọi lại CÙNG báo cáo + CÙNG bộ lọc trong vài giây liên tiếp, không
    // cần chạy lại nguyên truy vấn dwh.ReportFacts mỗi lần. KHÔNG dùng cho
    // /export hay jobs/reportEmailScheduler.js — chỉ đường xem tương tác này.
    const cacheKey = [req.params.reportId, filters, page, pageSize];
    let result = reportResultCache.get(cacheKey);
    if (!result) {
      // capForDisplay (bản 9.23, mở rộng bản 11.30) — CHỈ gắn cờ này ở ĐÚNG
      // đây (xem trên web, pageSize nhỏ do CHÍNH ReportsPage.jsx/người dùng
      // quyết định) — KHÔNG gắn cho /export, jobs/reportEmailScheduler.js,
      // lib/anomalyAlertRunner.js, routes/dashboards.js (đều cần ĐỦ dữ
      // liệu, không được cắt bớt). Đọc cờ này: lib/purchaseOrderRunner.js
      // (6 báo cáo nhóm "Mua hàng"), lib/brgPostDetailRunner.js,
      // lib/topSellingZeroStockRunner.js, lib/stockThresholdRunner.js (bản
      // 11.30, xem audit-hieu-nang-bao-cao.md), lib/dioNganhHangRunner.js,
      // lib/doanhThuMtdKeHoachRunner.js, lib/phuHangCoreRunner.js (bản
      // 11.55, 4 báo cáo "Báo cáo vận hành"), lib/asmRunner.js (bản mới,
      // 19/12/2026) — các loại báo cáo khác (runReport/runApiReport/...)
      // bỏ qua field lạ này, không ảnh hưởng.
      //
      // LƯU Ý (bản mới, 19/12/2026) — `pageSize` truyền xuống ĐÂY KHÔNG
      // còn quyết định SỐ DÒNG CẮT HIỂN THỊ của các runner đọc cờ
      // `capForDisplay` ở trên nữa (xem
      // lib/reportCellFormat.js:applyDisplayCap() — giờ LUÔN cắt đúng
      // REPORT_WEB_DISPLAY_CAP=200, bỏ qua hẳn `pagination.pageSize`).
      // `pageSize` vẫn CÒN Ý NGHĨA ở 2 nơi KHÁC (không liên quan tới "quy
      // tắc 200 dòng" này): (1) SourceType 'apiReport'/'apiRealtime' (phân
      // trang THẬT phía đối tác, xem lib/apiReportClient.js); (2) đường
      // mặc định 'directDb' của lib/reportEngine.js:runReport() — dùng
      // THẬT làm OFFSET/FETCH trên SQL cho PHẦN LỚN báo cáo KHÔNG nằm
      // trong danh sách runner đọc `capForDisplay` ở trên (báo cáo đó
      // chưa có cơ chế cắt 200 dòng tương đương). ĐỔI số `200`/`1000` ở
      // dòng khai `pageSize` phía trên KHÔNG làm đổi "quy tắc 200 dòng" —
      // muốn đổi quy tắc đó phải sửa ĐÚNG 1 nơi: REPORT_WEB_DISPLAY_CAP.
      result = limitForWeb(definition, await runDefinition(definition, filters, { page, pageSize, capForDisplay: true }), { pageSize });
      // Gắn TRƯỚC khi cache: giờ ghi ra phải là giờ của đúng số liệu này.
      result = { ...result, periodLabel: resolveReportHeading(definition, filters, result).periodLabel };
      // resultCacheTtlMs (bản 11.30, TUỲ CHỌN, theo yêu cầu người dùng —
      // audit hiệu năng báo cáo, mục B2 "tăng TTL cache cho báo cáo lọc
      // trên domain lớn không persisted") — báo cáo khai
      // `definition.resultCacheTtlMs` (DefinitionJson) được cache LÂU HƠN
      // mặc định 30 giây (lib/reportResultCache.js) — CHỈ áp dụng cho ĐÚNG
      // báo cáo khai field này, KHÔNG đổi hành vi báo cáo khác (undefined
      // -> rơi về TTL mặc định như cũ). Đánh đổi: số liệu có thể "cũ" hơn
      // vài phút so với CSDL thật — CHỈ nên khai cho báo cáo lọc trên domain
      // lớn không có cột persisted+index (xem mục 4 audit), không áp dụng
      // tràn lan.
      reportResultCache.set(cacheKey, result, definition.resultCacheTtlMs);
    }
    // summaryCards (bản 10.21) — tính LẠI mỗi lần trả response (rẻ, chỉ đọc
    // mảng rows đã có sẵn, không truy vấn gì thêm) thay vì lưu trong cache ở
    // trên — tránh phụ thuộc hành vi "mutate object đã cache" khó theo dõi.
    // CHỈ gắn khi definition có khai (4 báo cáo Doanh thu cuối ngày, xem
    // scripts/seedLdtdHcrcReports.js) — báo cáo khác result.summaryCards
    // luôn undefined, rp-user không vẽ khối thẻ.
    if (definition.summaryCards) {
      result = { ...result, summaryCards: computeSummaryCards(definition, result.rows) };
    }
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/:reportId/export', extendExportTimeout, async (req, res, next) => {
  try {
    const context = await requireReportAccess(req, res, req.params.reportId);
    if (!context) return;
    const definition = await loadDefinition(req.params.reportId);
    if (!definition || !definition.isActive) return res.status(404).json({ error: 'Không tìm thấy báo cáo' });

    // __storeScope (bản 8.51) — xem chú thích ở POST /:reportId/run phía trên.
    const { format = 'excel' } = req.body || {};
    const filters = { ...(req.body?.filters || {}), __storeScope: context.storeScope };
    // Báo cáo đọc thẳng CSDL (bản 16.4): đếm dòng trước. Nhiều dòng thì vừa đọc vừa ghi file (lib/largeExport.js) để lấy đủ, không cắt.
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    const counted = await countDirectDbRows(definition, filters);
    if (abort.signal.aborted) return undefined;
    if (counted && format === 'pdf') assertPdfRowLimit(counted.total);
    if (counted && format === 'excel' && counted.total >= LARGE_EXPORT_ROWS) {
      assertExportRowLimit(counted.total);
      const file = await exportLargeExcel({
        definition, filters, ...counted,
        visibleColumnKeys: Array.isArray(req.body?.visibleColumnKeys) && req.body.visibleColumnKeys.length ? req.body.visibleColumnKeys : null
      }, abort.signal).catch((err) => { if (abort.signal.aborted) return null; throw err; });
      if (!file) return undefined; // người dùng đã đóng trang
      try {
        await logAction(req, { module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId, description: `Xuất Excel báo cáo "${file.documentTitle}" (${file.rowCount} dòng)` });
        setDownloadName(res, `${file.fileTitle}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        await pipeline(fs.createReadStream(file.filePath), res);
      } catch (err) {
        if (!abort.signal.aborted) throw err;
      } finally {
        fs.rm(file.filePath, { force: true }, () => {});
      }
      return undefined;
    }
    // runDefinitionForExport (bản 11.30, SỬA LỖI THẬT — xem chú thích đầy
    // đủ ở lib/reportRunner.js) — THAY cho gọi runDefinition() trực tiếp
    // với pageSize:5000 cứng ở đây TRƯỚC ĐÂY: báo cáo 'directDb' khớp hơn
    // 5000 dòng bộ lọc từng bị CẮT ÂM THẦM khi xuất Excel/PDF.
    const {
      columns: rawColumns, rows: projected,
      columnGroups: runtimeColumnGroups, columnSuperGroups, standaloneColumnColors: runtimeStandaloneColumnColors,
      standaloneColumnFontColors: runtimeStandaloneColumnFontColors,
      // periodLabel/displayTitle (bản 11.35, theo yêu cầu người dùng — "rà
      // soát báo cáo nào xuất Excel chưa có thông tin từ ngày nào đến ngày
      // nào thì bổ sung") — TUỲ CHỌN, chỉ 1 số runner "theo tuần"/"BRG
      // Weekly Post" trả thêm (báo cáo khác undefined, không đổi hành vi
      // cũ) — xem lib/kinhDoanhTuanRunner.js/khachHangTuanRunner.js/
      // phuHangCoreRunner.js/doanhThuMtdKeHoachRunner.js/brgWeeklyPostCore.js:buildCampaignHeader().
      // `runnerDisplayTitle` (tên riêng, tránh đè biến `displayTitle` cục bộ
      // bên dưới) GHI ĐÈ HẲN tiêu đề tĩnh (vd "BRG Weekly Post — Black
      // Friday") khi có — token "{ngayBaoCao}" không áp dụng được cho các
      // báo cáo này (field lọc không phải khoảng ngày thật, xem chú thích
      // đầu các file trên).
      periodLabel, displayTitle: runnerDisplayTitle, dataRange, rowLimit, updatedLabel
    } = await runDefinitionForExport(definition, filters);
    // visibleColumnKeys (bản 8.97, TUỲ CHỌN — theo yêu cầu người dùng: "cho
    // phép mình chọn các trường ẩn đi khi xem báo cáo trên web hoặc xuất
    // excel/pdf") — người dùng chọn Ở TRANG XEM báo cáo (rp-user/.../
    // ReportsPage.jsx), gửi kèm lúc bấm "Xuất Excel"/"Xuất PDF" để file xuất
    // ra ĐÚNG những cột đang xem trên web, không phải luôn đủ cột như trước.
    // Rỗng/không gửi = xuất ĐỦ cột (hành vi cũ, không đổi báo cáo nào chưa
    // dùng tính năng này). Dùng CHUNG filterColumns/filterGroups với
    // lib/emailBodyRenderer.js (lib/reportCellFormat.js) — giữ nguyên thứ tự
    // cột gốc + tính lại colSpan nhóm màu đúng cách y hệt 3 nơi xuất khác.
    const visibleColumnKeys = Array.isArray(req.body?.visibleColumnKeys) ? req.body.visibleColumnKeys : null;
    const columns = visibleColumnKeys ? filterColumns(rawColumns, visibleColumnKeys) : rawColumns;
    // Dùng columnGroups TRẢ VỀ TỪ runDefinition() (runtimeColumnGroups), KHÔNG
    // phải definition.columnGroups tĩnh (lỗi THẬT, bản 9.73) — MỌI runner
    // KHÁC (directDb/composite/...) luôn trả CHÍNH XÁC `definition.columnGroups`
    // (xem lib/reportRunner.js/lib/compositeReportRunner.js, echo nguyên
    // văn), nên đổi sang đọc runtimeColumnGroups AN TOÀN, không đổi hành vi
    // báo cáo nào khác — NHƯNG lib/nganhHangBrgRunner.js (SourceType=
    // 'nganhHangBrg') tính columnGroups/columnSuperGroups ĐỘNG lúc chạy
    // (không lưu tĩnh trong DefinitionJson, vì phụ thuộc dữ liệu thật), nên
    // trước đây dùng `definition.columnGroups` ở đây LUÔN `undefined` cho 2
    // báo cáo "Doanh thu theo ngành hàng"/"(LDTD)" — Excel/PDF xuất ra MẤT
    // HẲN tiêu đề nhóm màu/3 khối BRG-LFL-NSO dù xem trên web (đi qua
    // POST /:reportId/run, trả nguyên `result` không qua nhánh này) vẫn ĐÚNG.
    const effectiveColumnGroups = runtimeColumnGroups || definition.columnGroups;
    const columnGroups = visibleColumnKeys && effectiveColumnGroups ? filterGroups(effectiveColumnGroups, columns) : effectiveColumnGroups;
    const standaloneColumnColors = runtimeStandaloneColumnColors || definition.standaloneColumnColors;
    const standaloneColumnFontColors = runtimeStandaloneColumnFontColors || definition.standaloneColumnFontColors;
    // exportTitle (TUỲ CHỌN) — tiêu đề HIỂN THỊ TRONG TÀI LIỆU, tách riêng
    // khỏi definition.title (tên trong danh mục báo cáo, tĩnh) và
    // definition.exportFileCode (tên file, mã cố định) — báo cáo không
    // khai exportTitle thì rơi về dùng definition.title như trước (không
    // đổi hành vi cũ cho các báo cáo khác), xem scripts/seedLdtdHcrcReports.js.
    // Tiêu đề, thời gian và tên file: xem lib/reportTitleDate.js:resolveReportHeading().
    const heading = resolveReportHeading(definition, filters, { displayTitle: runnerDisplayTitle, periodLabel, dataRange, rowLimit, updatedLabel });
    const displayTitle = heading.documentTitle;
    const exportDefinition = { ...definition, columns, columnGroups, columnSuperGroups, standaloneColumnColors, standaloneColumnFontColors, title: displayTitle, sheetName: heading.title };

    if (format === 'excel') {
      // sourceType 'khachHangTuan' (bản 11.26, theo yêu cầu người dùng —
      // file mẫu gốc có 1 sheet "Biểu đồ" RIÊNG) — thêm sheet ảnh biểu đồ
      // NGAY SAU sheet dữ liệu, xem lib/khachHangTuanRunner.js:buildChartImages()
      // + lib/exportExcel.js:exportExcelWithChartSheet(). Báo cáo khác
      // KHÔNG đổi hành vi (vẫn exportExcel() như cũ).
      // "Biểu đồ HĐ" (bản 11.47, theo yêu cầu người dùng) — sheet biểu đồ
      // TRÒN thứ 2, RIÊNG cho 2 nhóm cột "Hoá đơn theo khoảng giá trị" —
      // xem lib/khachHangTuanRunner.js:buildHoaDonChartImages().
      const buffer = definition.sourceType === 'khachHangTuan'
        ? await exportExcelWithChartSheet({ ...exportDefinition, sheetName: definition.title }, projected, buildChartImages(projected), [
            { name: 'Biểu đồ HĐ', images: buildHoaDonChartImages(projected) }
          ])
        : await exportExcel(exportDefinition, projected);
      await logAction(req, { module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId, description: `Xuất Excel báo cáo "${displayTitle}" (${projected.length} dòng)` });
      setDownloadName(res, `${heading.fileTitle}.xlsx`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      return res.send(buffer);
    }
    if (format === 'pdf') {
      const buffer = await exportPdf(exportDefinition, projected);
      await logAction(req, { module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId, description: `Xuất PDF báo cáo "${displayTitle}" (${projected.length} dòng)` });
      setDownloadName(res, `${heading.fileTitle}.pdf`);
      res.setHeader('Content-Type', 'application/pdf');
      return res.send(buffer);
    }
    return res.status(400).json({ error: `Định dạng xuất "${format}" chưa được hỗ trợ` });
  } catch (err) { next(err); }
});

// Bản 10.87 (theo yêu cầu người dùng, Phase 2 báo cáo "Báo cáo tổng hợp
// doanh thu siêu thị hàng ngày") — xuất Excel RIÊNG 1 SHEET/NGÀY cho cả
// tháng chứa "ngày neo" (eventDate) — KHÁC HẲN /export ở trên (1 sheet duy
// nhất, đúng filter đang xem) — chỉ báo cáo bc-doanh-thu-tong-hop-hcrc
// dùng route này, xem lib/doanhThuTongHopHcrcMonthlyExport.js.
router.post('/:reportId/export-month', extendExportTimeout, async (req, res, next) => {
  try {
    const context = await requireReportAccess(req, res, req.params.reportId);
    if (!context) return;
    const definition = await loadDefinition(req.params.reportId);
    // Bản 10.90 — kiểm tra theo ĐÚNG SourceType (KHÔNG hardcode 1 reportId
    // cố định nữa) — từ bản này có 2 báo cáo CÙNG SourceType
    // 'doanhThuTongHopHcrc' (bc-doanh-thu-tong-hop-hcrc/-ldtd, chỉ khác
    // definition.targetDomain), cả 2 đều dùng route xuất theo tháng này.
    if (!definition || !definition.isActive || definition.sourceType !== 'doanhThuTongHopHcrc') {
      return res.status(400).json({ error: 'Báo cáo này không hỗ trợ xuất theo tháng (1 sheet/ngày)' });
    }
    const { eventDate } = req.body || {};
    const includeClosed = wantsClosed(req.body);
    const storeScope = Array.isArray(context.storeScope) ? new Set(context.storeScope) : null;
    const buffer = await buildDoanhThuTongHopHcrcMonthlyWorkbook({
      anchorDate: eventDate, storeScope, includeClosed,
      targetDomain: definition.targetDomain,
      titlePrefix: definition.title
    });
    const anchorDate = resolveRequestedRange({ eventDate }).to;
    const fileLabel = fileDateLabel(`${anchorDate.slice(0, 8)}01`, anchorDate);
    await logAction(req, {
      module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId,
      description: `Xuất Excel theo tháng (1 sheet/ngày) báo cáo "${definition.title}" tới ngày ${eventDate || '(hôm nay)'}${includeClosed ? ', gồm cửa hàng đã đóng cửa' : ''}`
    });
    setDownloadName(res, `${toFileName(definition.title)} ${fileLabel}.xlsx`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  } catch (err) { next(err); }
});

// Bản 11.26 (theo yêu cầu người dùng — "Sao bạn không gộp vào một file
// Excel và nhiều sheet? ... chức năng xuất file báo cáo gộp nhiều báo cáo
// thành nhiều sheet") — ban đầu CHỈ báo cáo "BRG Weekly Post" (SourceType=
// 'brgWeeklyPost', xem lib/brgWeeklyPostRunner.js) dùng route này: chạy
// ĐỦ CẢ 5 "sheet" nội bộ (campaignId giữ nguyên, chỉ đổi `sheet`) rồi gộp
// thành 1 file .xlsx nhiều sheet (lib/exportExcel.js:exportMultiSheetExcel,
// ĐANG dùng cho "Xuất Excel" ở Dashboard — tái dùng nguyên, không viết lại)
// — mirror đúng cấu trúc nhiều sheet trong CÙNG 1 file của file mẫu Excel
// gốc "BRG_Weekly_Post_T6K1_BC1.xlsx". KHÁC HẲN /export ở trên (chỉ xuất
// ĐÚNG 1 sheet đang xem theo bộ lọc `sheet` hiện tại).
//
// SỬA bản 11.58 (theo yêu cầu người dùng — "mỗi một sheet đấy là thành
// một báo cáo riêng") — báo cáo "PMH" KHÔNG còn dùng route này nữa (đã bỏ
// hẳn SourceType 'pmh'/lib/pmhRunner.js — xem VERSION.md bản 11.58).
//
// SỬA bản 12.4 (theo yêu cầu người dùng — "Báo cáo Push Sale" cũng cần
// xuất gộp nhiều sheet) — TỔNG QUÁT HOÁ: tra SourceType qua
// MULTI_SHEET_SOURCE_TYPES (khai ở đầu file) thay vì hardcode đúng 1
// SourceType — thêm SourceType multi-sheet MỚI sau này chỉ cần thêm 1
// dòng ở bảng đó, KHÔNG sửa logic route này.
router.post('/:reportId/export-sheets', extendExportTimeout, async (req, res, next) => {
  try {
    const context = await requireReportAccess(req, res, req.params.reportId);
    if (!context) return;
    const definition = await loadDefinition(req.params.reportId);
    const multiSheetEntry = definition && definition.isActive ? MULTI_SHEET_SOURCE_TYPES[definition.sheetSource || definition.sourceType] : null;
    if (!multiSheetEntry) {
      return res.status(400).json({ error: 'Báo cáo này không hỗ trợ xuất gộp nhiều sheet' });
    }
    // __heavyDataCache (bản 14.10) — 1 cache MỚI HOÀN TOÀN cho ĐÚNG lượt
    // "Xuất gộp" này (mirror cách `__storeScope` đã truyền qua filterValues
    // từ trước) — Forecast Post/Top 200 Sale dùng để sheet SAU tái sử
    // dụng NGAY phần dữ liệu NẶNG mà sheet TRƯỚC (trong CÙNG request này)
    // vừa quét xong, thay vì quét lại lần 2 — xem lib/reportHeavyDataCache.js.
    // SourceType khác không đọc field này, không ảnh hưởng gì.
    const baseFilters = { ...(req.body?.filters || {}), __storeScope: context.storeScope, __heavyDataCache: createRequestCache() };

    // getSheetOptions() (bản 12.8) — LUÔN async, kể cả 2 entry cũ chỉ bọc
    // mảng tĩnh (xem MULTI_SHEET_SOURCE_TYPES đầu file) — entry MỚI
    // (khachHangChanDung) đọc dwh.CustomerTiers SỐNG mỗi lần xuất, không
    // phụ thuộc danh sách đã lưu sẵn trong DefinitionJson.
    const sheetOptions = await multiSheetEntry.getSheetOptions(baseFilters);
    const sheets = [];
    // Tên file lấy theo tiêu đề sheet đầu — đã gồm tên chiến dịch nếu có.
    let fileTitle = null;
    for (const opt of sheetOptions) {
      const filters = { ...baseFilters, sheet: opt.value };
      const { columns, rows, columnGroups, columnSuperGroups, standaloneColumnColors, standaloneColumnFontColors, displayTitle, periodLabel, dataRange, rowLimit, updatedLabel } =
        await runDefinitionForExport(definition, filters);
      // displayTitle/periodLabel (bản 11.35, theo yêu cầu người dùng —
      // "Weekly post cũng cần thể hiện thời gian... và tiêu đề tên theo
      // chiến dịch") — mỗi hàm sheet trả về qua
      // brgWeeklyPostCore.js:buildCampaignHeader(campaign). Tiêu đề MỖI
      // sheet = tên chiến dịch + tên sheet; periodLabel (khoảng ngày chiến
      // dịch) nối thêm sau cùng. opt.label VẪN dùng riêng làm TÊN SHEET
      // (tab ở cuối Excel, cần ngắn) — KHÔNG lẫn với tiêu đề hiện trong
      // dòng đầu mỗi sheet.
      const heading = resolveReportHeading(definition, filters, { displayTitle, periodLabel, dataRange, rowLimit, updatedLabel });
      if (!fileTitle) fileTitle = definition.sheetSource ? heading.fileTitle.replace(` — ${opt.label}`, '') : heading.fileTitle; // file gộp không mang tên 1 sheet
      const titleWithSheet = heading.title.endsWith(opt.label) || heading.title.includes(` — ${opt.label} `) ? heading.title : `${heading.title} — ${opt.label}`;
      const sheetTitle = `${titleWithSheet}${heading.titleSuffix ? ` (${heading.titleSuffix})` : ''}`;
      // chartImages (bản 12.35) — CHỈ sheet "So sánh Thẻ/App/Vãng lai"
      // (khachHangChanDung) có biểu đồ nhúng — opt.value khớp ĐÚNG giá trị
      // sheet khai ở lib/customerProfileRunner.js:listCustomerProfileSheetOptions().
      // Sheet khác (Chi tiết/Tổng hợp/Hạng-X/BRG Weekly Post/Push Sale)
      // không đổi gì (chartImages undefined -> exportMultiSheetExcel() bỏ
      // qua, exportPdf() cũng không đụng field này).
      const chartImages = opt.value === 'soSanhTheApp' ? buildSoSanhTheAppChartImages(rows) : undefined;
      sheets.push({
        definition: { ...definition, columns, columnGroups, columnSuperGroups, standaloneColumnColors, standaloneColumnFontColors, title: sheetTitle },
        rows,
        sheetName: opt.label,
        chartImages
      });
    }

    // format (bản 12.10, theo yêu cầu người dùng — "những cái mà báo cáo
    // xuất ra nhiều file ấy, thì thêm cả phần xuất ra nhiều file PDF" —
    // mặc định 'excel' GIỮ NGUYÊN hành vi cũ cho client chưa gửi field này)
    // — 'pdf' GHÉP từng sheet (đã có sẵn `sheet.definition`/`sheet.rows` ở
    // vòng lặp trên, DÙNG LẠI nguyên, không build lại) qua exportPdf() RỒI
    // mergePdfBuffers() thành 1 file PDF nhiều trang — mirror ĐÚNG mẫu
    // routes/dashboards.js (POST /:dashboardId/export, đã dùng y hệt cơ
    // chế này cho "Xuất PDF dashboard" từ trước).
    const format = req.body?.format === 'pdf' ? 'pdf' : 'excel';

    if (format === 'pdf') {
      assertPdfRowLimit(sheets.reduce((sum, s) => sum + s.rows.length, 0));
      // Promise.all (không await TUẦN TỰ trong vòng lặp) — mỗi exportPdf()
      // là 1 PDFDocument.create() ĐỘC LẬP (không chia sẻ state có thể đổi
      // giữa các lượt gọi, chỉ CÙNG ĐỌC fontBytesCache đã cache sẵn), nên
      // chạy đồng thời an toàn và nhanh hơn khi có nhiều sheet.
      const pdfBuffers = await Promise.all(sheets.map(s => exportPdf(s.definition, s.rows)));
      const merged = await mergePdfBuffers(pdfBuffers);
      await logAction(req, {
        module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId,
        description: `Xuất PDF gộp ${sheets.length} sheet báo cáo "${definition.title}"`
      });
      setDownloadName(res, `${fileTitle}.pdf`);
      res.setHeader('Content-Type', 'application/pdf');
      return res.send(merged);
    }

    const buffer = await exportMultiSheetExcel(sheets);
    await logAction(req, {
      module: 'Báo cáo', actionType: 'XUAT_BAO_CAO', targetObject: req.params.reportId,
      description: `Xuất Excel gộp ${sheets.length} sheet báo cáo "${definition.title}"`
    });
    setDownloadName(res, `${fileTitle}.xlsx`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(buffer);
  } catch (err) { next(err); }
});

// invalidateCatalogListCache gắn thẳng vào `router` (hàm Express Router có
// thể gắn thêm thuộc tính) — module.exports VẪN chỉ là `router` (giữ
// nguyên cách server.js mount `app.use('/api/reports', reportRoutes)`,
// KHÔNG đổi sang export dạng { router, ... } gây phải sửa server.js) —
// routes/reportCatalog.js gọi qua `require('../routes/reports').invalidateCatalogListCache(...)`.
router.invalidateCatalogListCache = invalidateCatalogListCache;
module.exports = router;
