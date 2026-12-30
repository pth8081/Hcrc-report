// server.js — Điểm khởi chạy ETL. MỘT tiến trình vừa chạy lịch đồng bộ nền
// (jobs/scheduler.js) vừa phục vụ /admin/* cho etl-admin/ — đúng mô hình đã
// dùng ở Report Server và API Server. Không có mặt công khai nào khác — cả
// tiến trình này chỉ nên chạy trong mạng nội bộ, không lộ ra Internet.
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const { rateLimit } = require('express-rate-limit');
const cron = require('node-cron');

const scheduler = require('./jobs/scheduler');
const { cleanupSyncLog, cleanupAuditLog, cleanupSystemLog, cleanupDwhMaintenanceHistory } = require('./jobs/cleanupLogs');
const { runScheduledMaintenance, MAINTENANCE_CRON } = require('./jobs/dwhIndexMaintenance');
const { isSchedulerLeader } = require('./lib/clusterLeader');
const { createAppServer, isRunningHttps } = require('./lib/tlsServer');
const { adminIpAllowlist } = require('./lib/adminIpAllowlist');
const adminAuthRoutes = require('./routes/admin/auth');
const adminTwoFactorRoutes = require('./routes/admin/twoFactor');
const adminWebauthnRoutes = require('./routes/admin/webauthn');
const adminUsersRoutes = require('./routes/admin/users');
const adminHcrcWorkspaceSettingsRoutes = require('./routes/admin/hcrcWorkspaceSettings');
const adminDataSourcesRoutes = require('./routes/admin/dataSources');
const adminSyncJobsRoutes = require('./routes/admin/syncJobs');
const adminLogRoutes = require('./routes/admin/log');
const adminAuditLogRoutes = require('./routes/admin/auditLog');
const adminDashboardRoutes = require('./routes/admin/dashboard');
const { createSalesTargetsRouter } = require('./routes/admin/salesTargets');
const adminDiemStkMappingRoutes = require('./routes/admin/diemStkMapping');
const adminPromoCampaignsRoutes = require('./routes/admin/promoCampaigns');
const adminPushSaleCampaignsRoutes = require('./routes/admin/pushSaleCampaigns');
const adminForecastPostCampaignsRoutes = require('./routes/admin/forecastPostCampaigns');
const adminLoyaltyProgramsRoutes = require('./routes/admin/loyaltyPrograms');
const adminLoyaltyPostingRoutes = require('./routes/admin/loyaltyPosting');
const adminCustomerTiersRoutes = require('./routes/admin/customerTiers');
const adminNsoStoresRoutes = require('./routes/admin/nsoStores');
const adminClosedStoresRoutes = require('./routes/admin/closedStores');
const adminHubStoresRoutes = require('./routes/admin/hubStores');
const adminCoreItemListRoutes = require('./routes/admin/coreItemList');
const adminB2BTrongLeSkusRoutes = require('./routes/admin/b2bTrongLeSkus');
const adminTruyXuatHangHoaTargetsRoutes = require('./routes/admin/truyXuatHangHoaTargets');
const adminStockAlertThresholdsRoutes = require('./routes/admin/stockAlertThresholds');
const adminAsmTonMinTargetsRoutes = require('./routes/admin/asmTonMinTargets');
const adminRolesRoutes = require('./routes/admin/roles');
const adminBusinessGuideRoutes = require('./routes/admin/businessGuide');
const adminConnectionStatusRoutes = require('./routes/admin/connectionStatus');
const adminLogSpaceStatusRoutes = require('./routes/admin/logSpaceStatus');
const adminDwhMaintenanceRoutes = require('./routes/admin/dwhMaintenance');
const adminSchemaMonitorRoutes = require('./routes/admin/schemaMonitor');
const adminTlsCertificateRoutes = require('./routes/admin/tlsCertificate');
const { checkAllConnections } = require('./lib/connectionHealthChecker');
const { checkAllLogSpace } = require('./lib/logSpaceMonitor');
const { runSchemaCheck } = require('./lib/schemaMonitor');
const { switchLoyaltyJob } = require('./lib/loyaltyStore');
const { getPool, closeAll, assertConfigured } = require('./db');
const { getSecret } = require('./lib/adminAuth');
const { getKey } = require('./lib/crypto');
const { installProcessGuards } = require('./lib/processGuards');

// ===== Kiểm tra cấu hình BẮT BUỘC NGAY lúc khởi động — xem chú thích tương
// tự trong rp-server/server.js. KHÔNG mở kết nối CSDL thật ở đây —
// DWH_TARGET_IMPORTER chỉ kiểm tra biến môi trường có điền, không kết nối
// thử (pool đó hẹp, chỉ dùng cho đúng 1 route "Nhập chỉ tiêu"). =====
try {
  assertConfigured('ADMIN');
  assertConfigured('DWH');
  assertConfigured('DWH_TARGET_IMPORTER');
  getSecret(); // ETL_ADMIN_JWT_SECRET
  getKey(); // ETL_ENCRYPTION_KEY
} catch (err) {
  console.error(`⛔ Cấu hình chưa sẵn sàng, dừng khởi động: ${err.message}`);
  process.exit(1);
}

// DWH_INDEX_MAINTAINER (bản mới, 21/12/2026) — CHỈ CẢNH BÁO, KHÔNG
// process.exit(1) như 3 dòng assertConfigured() ở trên (review độc lập
// bắt lỗi THẬT 2 vòng: vòng 1 đề xuất assertConfigured() CỨNG giống 3
// dòng trên, vòng 2 phát hiện CHÍNH đề xuất đó là 1 RỦI RO THẬT khác —
// đây là 1 bộ env var HOÀN TOÀN MỚI do CHÍNH bản này thêm vào; nếu quy
// trình triển khai (git pull + restart) chạy TRƯỚC khi admin kịp thêm
// `.env`/chạy `dwh/grants.sql`, bắt buộc CỨNG ở đây sẽ làm SẬP TOÀN BỘ
// service ETL — mọi job đồng bộ khác + API etl-admin — chỉ vì 1 TÍNH
// NĂNG MỚI, PHỤ (bảo trì index) chưa kịp cấu hình — ĐÚNG NGUY CƠ đã gây
// sự cố thật ở bản 12.25 (quy định CLAUDE.md "Merge xong PHẢI gửi NGAY
// hướng dẫn triển khai... schema TRƯỚC code"). CHỈ console.warn — thiếu
// cấu hình vẫn để lộ RÕ NGAY trong log khởi động (không cần đợi tới
// 23:30 đêm đầu tiên), nhưng KHÔNG chặn service khởi động — job bảo trì
// index tự báo lỗi riêng (logError() trong jobs/dwhIndexMaintenance.js)
// mỗi đêm cho tới khi cấu hình đúng, không ảnh hưởng chức năng khác.
try {
  assertConfigured('DWH_INDEX_MAINTAINER');
} catch (err) {
  console.warn(`⚠️  [bao-tri-index] Chưa cấu hình đủ DWH_INDEX_MAINTAINER_* — job bảo trì index HCRC_DWH sẽ LỖI mỗi đêm cho tới khi sửa (xem etl/.env.example + dwh/grants.sql): ${err.message}`);
}

const app = express();
const PORT = process.env.PORT || 4003;

// Bắt buộc khi có Nginx/reverse proxy đứng trước — thiếu dòng này, req.ip
// luôn là IP của proxy cho MỌI request, làm hỏng ngầm bộ giới hạn tần suất
// theo IP dưới đây. Mặc định 1 = 1 Nginx duy nhất đứng trước.
app.set('trust proxy', parseInt(process.env.TRUST_PROXY_HOPS || '1', 10));

// Header bảo mật cơ bản. Tắt CSP mặc định của helmet — soạn cho trang HTML,
// ở đây chỉ có JSON API cho etl-admin/ (giao diện tĩnh Nginx phục vụ riêng).
app.use(helmet({ contentSecurityPolicy: false }));

app.use(compression());
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
// express-rate-limit dùng MemoryStore mặc định — dưới PM2 cluster mode
// (nhiều worker CÙNG service), ngưỡng thực tế trở thành LỎNG HƠN, tối đa
// `instances` lần RATE_LIMIT_PER_MINUTE. QUYẾT ĐỊNH CÓ CHỦ ĐÍCH: chấp nhận
// đánh đổi — cùng lý do rp-server/server.js (xem chú thích ở đó), có
// deploy/fail2ban/ làm lớp chặn thật sự ở tầng firewall khi nghiêm trọng.
app.use(rateLimit({
  windowMs: 60 * 1000,
  limit: parseInt(process.env.RATE_LIMIT_PER_MINUTE || '300', 10),
  standardHeaders: true,
  legacyHeaders: false
}));

// GET /health — TRƯỚC ĐÂY chỉ trả "tiến trình đang chạy", không nói được
// CSDL quản trị (ADMIN — etl.SyncJobs/etl.DataSources, scheduler đọc liên
// tục) có kết nối được hay không. Giờ PING THẬT bằng "SELECT 1" — 503 nếu
// không kết nối được. Tình trạng ĐỒNG BỘ THỰC TẾ (job nào đang lỗi/quá hạn)
// xem trang "Dashboard" (etl-admin/, /admin/dashboard) — health chỉ trả lời
// đúng 1 câu "tiến trình + CSDL quản trị có sống không", không thay được
// Dashboard.
app.get('/health', async (req, res) => {
  let dbOk = true;
  try {
    const pool = await getPool('ADMIN');
    await pool.request().query('SELECT 1');
  } catch {
    dbOk = false;
  }
  res.status(dbOk ? 200 : 503).json({ status: dbOk ? 'ok' : 'error', db: dbOk ? 'ok' : 'error', time: new Date().toISOString() });
});

// Lớp phòng thủ BỔ SUNG cho /admin/* — xem lib/adminIpAllowlist.js. Kiểm
// soát CHÍNH vẫn là không proxy /admin ra Internet ở Nginx.
app.use('/admin', adminIpAllowlist);
app.use('/admin/auth', adminAuthRoutes);
app.use('/admin/2fa', adminTwoFactorRoutes);
app.use('/admin/webauthn', adminWebauthnRoutes);
app.use('/admin/users', adminUsersRoutes);
app.use('/admin/hcrc-workspace', adminHcrcWorkspaceSettingsRoutes);
app.use('/admin/data-sources', adminDataSourcesRoutes);
app.use('/admin/sync-jobs', adminSyncJobsRoutes);
app.use('/admin/log', adminLogRoutes);
app.use('/admin/audit-log', adminAuditLogRoutes);
app.use('/admin/dashboard', adminDashboardRoutes);
// Tách 1 route cũ ('/admin/sales-targets') thành 2 route ĐỘC LẬP theo đúng
// 2 báo cáo tiêu thụ chỉ tiêu — Domain KHOÁ CỨNG riêng từng route (khác
// nhau, không cho gõ tay) để 2 nhóm LDTD/HCRC không thể vô tình ghi đè
// chỉ tiêu của nhau — xem chú thích đầy đủ đầu routes/admin/salesTargets.js.
// Khi cấu hình báo cáo composite ở rp-user, khối "target" (isTarget:true)
// dùng ĐÚNG 1 trong 2 chuỗi domain dưới đây làm "targetDomain".
// 'doanhthu_chinhanh' — domain thực đạt CHUNG cho cả 2 báo cáo LDTD/HCRC
// (xem rp-server/scripts/seedLdtdHcrcReports.js DOMAIN) — dùng để cảnh báo
// EntityCode gõ sai/nhầm khi nhập chỉ tiêu (xem routes/admin/salesTargets.js).
app.use('/admin/sales-targets-corp', createSalesTargetsRouter('sales-targets-corp', 'sales-targets-ldtd', 'doanhthu_chinhanh', 'ldtd-daily'));
app.use('/admin/sales-targets-hcrc', createSalesTargetsRouter('sales-targets-hcrc', 'sales-targets-hcrc', 'doanhthu_chinhanh', 'hcrc-daily'));
// Bản 10.92 từng thêm 2 route "sales-targets-hcrc-year"/"-ldtd-year" (Chỉ
// tiêu CẢ NĂM riêng) — ĐÃ BỎ Ở BẢN 10.94 (theo yêu cầu người dùng: "KH
// doanh thu" khối năm giờ CỘNG DỒN Chỉ tiêu THÁNG đã có ở 2 trang trên,
// không cần chỗ nhập riêng — xem lib/doanhThuTongHopHcrcRunner.js).
// Chỉ tiêu "theo ngành hàng" (bản 9.41+, theo yêu cầu người dùng) — THEO
// TOÀN CÔNG TY (1 con số/ngành hàng, không tách chi nhánh — khác hẳn
// 'doanhthu_chinhanh' ở trên), shape 'generic' (để TRỐNG MaSieuThi + điền
// MaNganhHang, xem lib/salesTargetsImport.js:parseGenericShape()).
// KHÔNG truyền actualDataDomain (bỏ trống -> không đối chiếu
// findUnknownEntityCodes) — EntityCode thật của domain THỰC ĐẠT
// (doanhthu_nganhhang/nhaphang_nganhhang, khoá "<STK_ID>_<DEPT_ID>") khác
// hẳn granularity EntityCode của chỉ tiêu (chỉ "<DEPT_ID>"), đối chiếu kiểu
// so khớp CHÍNH XÁC chuỗi ở đây sẽ báo "không khớp" NHẦM cho MỌI dòng —
// xem chú thích actualDataDomain đầu routes/admin/salesTargets.js.
// ChiTieuLaiGop (bản 9.67, theo yêu cầu người dùng — "đừng tách bc") —
// thêm cột mẫu cho "% so chỉ tiêu" của Lãi gộp trên CHÍNH báo cáo gốc
// (xem lib/nganhHangBrgRunner.js) — KHÔNG tạo domain Chỉ tiêu riêng nào
// khác, chỉ thêm 1 cột mẫu cho admin biết tên cột cần điền trong Excel
// (cơ chế field-động parseGenericShape() đã tự nhận MỌI tên cột từ
// trước, không cần đổi gì ở đây để "hoạt động" — chỉ đổi để HIỆN đúng
// gợi ý trên giao diện).
// Bản 9.73 (theo yêu cầu người dùng — "tách chỉ tiêu bán buôn, bán lẻ ...
// không cần mã siêu thị đâu") — ChiTieuDoanhThu/ChiTieuLaiGop tách thành 2
// cột con BanLe/BanBuon mỗi bên (KHÔNG còn cột Total riêng — báo cáo tự
// cộng 2 cột lại, xem lib/nganhHangBrgRunner.js), BỎ HẲN cột "MaSieuThi"
// khỏi file mẫu/nhập/xuất (genericNoStoreCode=true, xem chú thích đầy đủ ở
// routes/admin/salesTargets.js) — domain này LUÔN "theo toàn công ty".
//
// Bản 9.89 (theo yêu cầu người dùng — "muốn nhập file chỉ tiêu có tách
// doanh thu tổng, doanh thu theo LFL và doanh thu NSO, hiện tại upload chỉ
// tiêu đang chỉ theo tổng nên số liệu tính chưa đúng") — báo cáo có 3 khối
// Toàn hệ thống BRG/LFL/NSO (xem lib/nganhHangBrgRunner.js:SECTIONS), nhưng
// TRƯỚC ĐÂY chỉ có ĐÚNG 1 bộ 4 cột Chỉ tiêu (Total) áp dụng CHUNG cho CẢ 3
// khối — "% so chỉ tiêu" của khối LFL/NSO vì vậy so SAI (lấy đúng số Thực
// đạt của khối đó chia cho Chỉ tiêu TOÀN HỆ THỐNG, không phải chỉ tiêu
// riêng của khối đó). Thêm 2 bộ 4 cột MỚI, hậu tố "_LFL"/"_NSO" — giữ
// NGUYÊN 4 cột không hậu tố làm Chỉ tiêu khối "Toàn hệ thống BRG" (Total),
// 3 bộ ĐỘC LẬP (người dùng xác nhận — KHÔNG tự cộng Tổng = LFL + NSO, admin
// tự nhập đúng 3 số theo đúng kế hoạch kinh doanh, có thể không khớp phép
// cộng nếu công ty có mục tiêu tổng riêng). `parseGenericShape()` không
// cần sửa gì (đã nhận MỌI tên cột tự động) — chỉ thêm tên cột vào mảng này
// để HIỆN đúng gợi ý trên file mẫu/giao diện. Xem
// lib/nganhHangBrgRunner.js:SECTIONS[].targetSuffix cho cách báo cáo đọc
// đúng bộ cột theo từng khối.
const NGANH_HANG_DOANH_THU_TARGET_COLUMNS = [
  { key: 'ChiTieuDoanhThuBanLe', sample: 1000000000 }, { key: 'ChiTieuDoanhThuBanBuon', sample: 500000000 },
  { key: 'ChiTieuLaiGopBanLe', sample: 180000000 }, { key: 'ChiTieuLaiGopBanBuon', sample: 70000000 },
  { key: 'ChiTieuDoanhThuBanLe_LFL', sample: 700000000 }, { key: 'ChiTieuDoanhThuBanBuon_LFL', sample: 350000000 },
  { key: 'ChiTieuLaiGopBanLe_LFL', sample: 130000000 }, { key: 'ChiTieuLaiGopBanBuon_LFL', sample: 50000000 },
  { key: 'ChiTieuDoanhThuBanLe_NSO', sample: 300000000 }, { key: 'ChiTieuDoanhThuBanBuon_NSO', sample: 150000000 },
  { key: 'ChiTieuLaiGopBanLe_NSO', sample: 50000000 }, { key: 'ChiTieuLaiGopBanBuon_NSO', sample: 20000000 }
];
app.use('/admin/sales-targets-nganhhang-dt', createSalesTargetsRouter(
  'sales-targets-nganhhang-dt', 'sales-targets-nganhhang-dt', undefined, 'generic',
  NGANH_HANG_DOANH_THU_TARGET_COLUMNS,
  true
));
// genericNoStoreCode=true (bản 10.13, theo yêu cầu người dùng, 26/10/2026 —
// "Ngành hàng làm gì có mã siêu thị") — TRƯỚC ĐÂY thiếu tham số này (mặc
// định false), khiến file mẫu/form vẫn còn cột MaSieuThi không cần thiết —
// giờ GIỐNG HỆT 'sales-targets-nganhhang-dt'/'...-dt-ldtd' ở trên: file
// mẫu/xuất CHỈ còn đúng 3 cột Thang/MaNganhHang/ChiTieuGiaTriNhap.
app.use('/admin/sales-targets-nganhhang-nh', createSalesTargetsRouter(
  'sales-targets-nganhhang-nh', 'sales-targets-nganhhang-nh', undefined, 'generic',
  [{ key: 'ChiTieuGiaTriNhap', sample: 1000000000 }],
  true
));
// Chỉ tiêu "Doanh thu theo ngành hàng (LDTD)" (bản 9.43) — trang RIÊNG của
// đội Lãnh đạo Tập đoàn, Domain KHOÁ CỨNG riêng (sales-targets-nganhhang-dt-ldtd)
// khác hẳn 'sales-targets-nganhhang-dt' ở trên để 2 đội không ghi đè Chỉ
// tiêu của nhau (cùng lý do tách sales-targets-corp/sales-targets-hcrc) —
// báo cáo "bc-doanh-thu-nganhhang-ldtd" (rp-server/scripts/seedNganhHangReports.js)
// trỏ targetDomain tới ĐÚNG domain này. ChiTieuLaiGop thêm ở bản 9.67, cùng
// lý do như 'sales-targets-nganhhang-dt' ở trên.
// Bản 9.73 — CÙNG thay đổi như 'sales-targets-nganhhang-dt' ở trên (tách
// Bán lẻ/Bán buôn, bỏ MaSieuThi), xem chú thích đầy đủ ở đó. Bản 9.89 —
// CÙNG thêm 8 cột LFL/NSO như 'sales-targets-nganhhang-dt' (dùng chung
// NGANH_HANG_DOANH_THU_TARGET_COLUMNS, xem chú thích đầy đủ ở đó).
app.use('/admin/sales-targets-nganhhang-dt-ldtd', createSalesTargetsRouter(
  'sales-targets-nganhhang-dt-ldtd', 'sales-targets-nganhhang-dt-ldtd', undefined, 'generic',
  NGANH_HANG_DOANH_THU_TARGET_COLUMNS,
  true
));
// Chỉ tiêu "Doanh thu MTD theo kế hoạch" (bản 11.33, báo cáo vận hành 2/4
// theo yêu cầu người dùng — xem rp-server/bc-doanhthu-mtd-ke-hoach.md) —
// Target THEO TỪNG SIÊU THỊ (giữ cột MaSieuThi, genericNoStoreCode=false,
// KHÁC các domain "theo ngành hàng" ở trên). actualDataDomain để
// undefined (KHÔNG truyền 'doanhthu_chinhanh') — entityCode của domain
// này là mã Điểm (MaDiem), KHÁC granularity STK_ID thô của
// 'doanhthu_chinhanh', đối chiếu "mã không khớp" sẽ báo sai cho MỌI dòng
// (cùng lý do 'sales-targets-nganhhang-*' để undefined ở trên).
// genericIncludeNganhHang=false (bản 11.94, SỬA LỖI THẬT — phát hiện qua
// người dùng tải file mẫu thật thấy cột "MaNganhHang" THỪA + note sai
// "để trống MaSieuThi" dù domain này BẮT BUỘC điền MaSieuThi và KHÔNG hề
// có khái niệm ngành hàng — xem chú thích đầy đủ
// lib/salesTargetsImport.js:buildGenericTemplate()).
//
// SỬA LỖI THẬT (bản 12.20, phát hiện qua người dùng tải lại file mẫu —
// "sao thiếu cột") — danh sách targetColumns ở ĐÂY trước đây CHỈ có
// `ChiTieuDoanhThu`, dù `lib/doanhThuMtdKeHoachRunner.js` (từ bản 11.52)
// ĐÃ ĐỌC thêm 7 cột TUỲ CHỌN khác (xem bảng đầy đủ ở
// rp-server/bc-doanhthu-mtd-ke-hoach.md mục 2d) — vì CẢ file mẫu tải về
// (buildGenericTemplate) LẪN file xuất lại dữ liệu đã nhập (buildGenericExport)
// đều dùng CHUNG đúng 1 danh sách này (xem routes/admin/salesTargets.js),
// thiếu cột ở đây gây ra 2 hậu quả: (1) file mẫu tải về thiếu hướng dẫn 7
// cột tuỳ chọn, người nhập phải tự nhớ gõ đúng tên cột theo tài liệu; (2)
// NGHIÊM TRỌNG HƠN — xuất lại dữ liệu ĐÃ NHẬP để xem/sửa cũng ÂM THẦM BỎ
// MẤT 7 cột này (dù đã lưu đúng trong TargetsJson) — nếu người dùng tải
// file xuất này về sửa 1 ô rồi NHẬP LẠI, 7 giá trị đã nhập trước đó (CTTV/
// Horeca/Khách buôn/Chỉ tiêu Bán lẻ-B2B/Ước thực hiện) sẽ bị XOÁ MẤT (MERGE
// ghi đè NGUYÊN VĂN TargetsJson theo đúng cột có trong file mới, xem
// lib/salesTargetsImport.js:MERGE_TARGETS_SQL), không phải chỉ thiếu hiển
// thị. Domain song song `sales-targets-doanhthu-nganhhang-mtd` (ngay dưới)
// đã khai ĐỦ ngay từ đầu — domain này bị bỏ sót khi thêm 7 cột ở bản 11.52
// (chỉ sửa runner, quên sửa danh sách targetColumns ở route).
app.use('/admin/sales-targets-doanhthu-mtd', createSalesTargetsRouter(
  'sales-targets-doanhthu-mtd', 'sales-targets-doanhthu-mtd', undefined, 'generic',
  [
    { key: 'ChiTieuDoanhThu', sample: 2000000000 },
    { key: 'ChiTieuBanLe', sample: 1500000000 },
    { key: 'ChiTieuB2B', sample: 500000000 },
    // CTTV/Horeca/KhachBuon — KHÔNG CÒN ĐỌC bởi runner (bản mới, xem
    // bc-doanhthu-mtd-ke-hoach.md mục 2j — 3 chỉ số "Thực đạt — CTTV/
    // Horeca/Khách buôn" nay TÍNH TỰ ĐỘNG từ domain `banbuon_chitiet`) —
    // nhưng CỐ Ý GIỮ LẠI ở đây (KHÔNG xoá khỏi targetColumns, review độc
    // lập phát hiện lỗi thật khi thử xoá): danh sách này dùng CHUNG cho cả
    // file mẫu tải về LẪN buildGenericExport() xuất lại dữ liệu đã nhập —
    // xoá khỏi đây làm export() bỏ sót 3 trường này, rồi người dùng
    // export → sửa 1 ô khác → nhập lại sẽ XOÁ MẤT giá trị CTTV/Horeca/
    // KhachBuon ĐÃ LƯU trước đó cho dòng đó (MERGE ghi đè NGUYÊN VẸN
    // TargetsJson theo đúng field có trong file mới — xem
    // lib/salesTargetsImport.js:MERGE_TARGETS_SQL, chỉ giữ riêng
    // TrangThai). Người nhập Excel KHÔNG CẦN điền 3 cột này nữa (xem
    // hướng dẫn ở trang etl-admin) nhưng file mẫu/file xuất vẫn khai đủ
    // để KHÔNG âm thầm phá dữ liệu cũ của ai đã nhập.
    { key: 'CTTV', sample: 300000000 },
    { key: 'Horeca', sample: 150000000 },
    { key: 'KhachBuon', sample: 50000000 },
    { key: 'UocThucHienBanLe', sample: 1600000000 },
    { key: 'UocThucHienBanBuon', sample: 550000000 }
  ],
  false, false
));
// "Kế hoạch nhập hàng" (bản 12.28, báo cáo MỚI, theo yêu cầu người dùng) —
// Kế hoạch nhập tháng THEO TỪNG siêu thị (genericNoStoreCode=false, KHÔNG
// theo ngành hàng) — mirror Y HỆT 'sales-targets-doanhthu-mtd' ở trên, CHỈ
// 1 cột chỉ tiêu "KeHoachNhap". Admin upload Excel mỗi tháng (MaSieuThi +
// Thang + KeHoachNhap) — xem bc-ke-hoach-nhap-hang.md, KHÔNG cần ETL/VIEW
// riêng (dùng chung hạ tầng dwh.SalesTargets đã có).
app.use('/admin/sales-targets-kehoach-nhap-hang', createSalesTargetsRouter(
  'sales-targets-kehoach-nhap-hang', 'sales-targets-kehoach-nhap-hang', undefined, 'generic',
  [{ key: 'KeHoachNhap', sample: 500000000 }],
  false, false
));
// Chỉ tiêu "Doanh thu ngành hàng theo MTD" (bản 11.72, báo cáo vận hành
// MỚI, theo yêu cầu người dùng — "Thêm phần báo cáo doanh thu ngành hàng
// theo TMD của vận hành", xác nhận qua AskUserQuestion: Chỉ tiêu nhập
// THEO TỪNG SIÊU THỊ + ngành hàng — KHÁC domain "theo ngành hàng" khác ở
// trên (company-wide, genericNoStoreCode=true) — xem
// rp-server/bc-doanhthu-nganhhang-mtd.md). Target THEO TỪNG SIÊU THỊ (giữ
// cột MaSieuThi, genericNoStoreCode=false, ĐÚNG mẫu
// 'sales-targets-doanhthu-mtd' ở trên) + MaNganhHang (BẮT BUỘC, parseGenericShape()
// tự ghép EntityCode="<MaSieuThi>_<MaNganhHang>") — report runner cộng dồn
// MỌI siêu thị về 1 dòng/ngành hàng. CHỈ 2 chỉ tiêu Bán lẻ/Bán buôn (KHÔNG
// có ChiTieuDoanhThu/Tổng riêng — "Tổng" LUÔN tự cộng = Bán lẻ + Bán buôn,
// theo đúng yêu cầu người dùng, bản 11.72) + 2 cột "Ước thực hiện cuối
// tháng" TUỲ CHỌN (mirror 'sales-targets-doanhthu-mtd').
app.use('/admin/sales-targets-doanhthu-nganhhang-mtd', createSalesTargetsRouter(
  'sales-targets-doanhthu-nganhhang-mtd', 'sales-targets-doanhthu-nganhhang-mtd', undefined, 'generic',
  [
    { key: 'ChiTieuBanLe', sample: 1000000000 },
    { key: 'ChiTieuBanBuon', sample: 500000000 },
    { key: 'UocThucHienBanLe', sample: 1050000000 },
    { key: 'UocThucHienBanBuon', sample: 520000000 }
  ],
  false
));
app.use('/admin/diem-stk-mapping', adminDiemStkMappingRoutes);
app.use('/admin/promo-campaigns', adminPromoCampaignsRoutes);
app.use('/admin/push-sale-campaigns', adminPushSaleCampaignsRoutes);
app.use('/admin/forecast-post-campaigns', adminForecastPostCampaignsRoutes);
app.use('/admin/loyalty-programs', adminLoyaltyProgramsRoutes);
app.use('/admin/loyalty-posting', adminLoyaltyPostingRoutes);
app.use('/admin/customer-tiers', adminCustomerTiersRoutes);
app.use('/admin/nso-stores', adminNsoStoresRoutes);
app.use('/admin/closed-stores', adminClosedStoresRoutes);
app.use('/admin/hub-stores', adminHubStoresRoutes);
app.use('/admin/core-item-list', adminCoreItemListRoutes);
app.use('/admin/b2b-trongle-skus', adminB2BTrongLeSkusRoutes);
app.use('/admin/truy-xuat-hang-hoa-targets', adminTruyXuatHangHoaTargetsRoutes);
app.use('/admin/stock-alert-thresholds', adminStockAlertThresholdsRoutes);
app.use('/admin/asm-ton-min-targets', adminAsmTonMinTargetsRoutes);
app.use('/admin/roles', adminRolesRoutes);
app.use('/admin/business-guide', adminBusinessGuideRoutes);
app.use('/admin/connection-status', adminConnectionStatusRoutes);
app.use('/admin/log-space-status', adminLogSpaceStatusRoutes);
app.use('/admin/dwh-maintenance', adminDwhMaintenanceRoutes);
app.use('/admin/schema-monitor', adminSchemaMonitorRoutes);
app.use('/admin/tls-certificate', adminTlsCertificateRoutes);

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  // File nhập có dòng mâu thuẫn: lỗi của file, không phải lỗi máy chủ (lib/importPlan.js:importConflictError).
  if (err.isImportConflict) return res.status(400).json({ error: err.message, rowErrors: err.rowErrors });
  console.error(err);
  // Ghi vào etl.SystemLog (trang "Log") — lỗi route KHÔNG bắt riêng (rơi tới
  // đây) trước đây chỉ có ở pm2 log, không xem lại được qua giao diện.
  require('./lib/systemLog').logError(`⛔ Lỗi request ${req.method} ${req.originalUrl}: ${err.message}`);
  res.status(500).json({ error: 'Lỗi máy chủ' });
});

// Giới hạn thời gian ở tầng HTTP server (Node) — cùng lý do đã áp dụng cho
// api-server/rp-server (xem chú thích ở đó): chống socket "chờ mãi".
//
// createAppServer() (bản 8.71) — trả về https.Server NẾU đã upload chứng
// chỉ qua trang "Chứng chỉ TLS" (etl-admin), ngược lại http.Server như cũ
// (mặc định, KHÔNG đổi hành vi) — xem lib/tlsServer.js.
const server = createAppServer(app);
server.listen(PORT, () => console.log(`ETL Server đang chạy ở cổng ${PORT} (${isRunningHttps() ? 'HTTPS' : 'HTTP'})`));
server.requestTimeout = 60 * 1000;
server.headersTimeout = 76 * 1000; // phải LỚN HƠN keepAliveTimeout (ràng buộc của Node)
server.timeout = 120 * 1000;
// keepAliveTimeout — cùng lý do đã áp dụng cho api-server/rp-server (xem chú
// thích ở đó): Node mặc định CHỈ 5s, thấp hơn thời gian nginx có thể giữ 1
// kết nối trong pool "keepalive 32" của deploy/nginx.conf để tái sử dụng ->
// dễ gây "502 upstream prematurely closed connection". Đặt LỚN HƠN
// proxy_read_timeout/proxy_send_timeout (65s).
server.keepAliveTimeout = 75 * 1000;

installProcessGuards({ server, closeAll, serviceName: 'ETL' });

scheduler.start();

// Dọn etl.SyncLog + admin.AuditLog cũ theo lịch (mặc định 02:00 hằng ngày).
// CHỈ instance leader (PM2 cluster mode nhiều worker — xem lib/clusterLeader.js)
// — N worker cùng DELETE là vô hại (idempotent) nhưng lãng phí, không cần N lần.
if (isSchedulerLeader()) {
  cron.schedule(process.env.CLEANUP_CRON || '0 2 * * *', () => {
    cleanupSyncLog().catch(err => console.error('⛔ Lỗi dọn SyncLog:', err.message));
    cleanupAuditLog().catch(err => console.error('⛔ Lỗi dọn AuditLog:', err.message));
    cleanupSystemLog().catch(err => console.error('⛔ Lỗi dọn SystemLog:', err.message));
    cleanupDwhMaintenanceHistory().catch(err => console.error('⛔ Lỗi dọn lịch sử bảo trì DWH:', err.message));
  });

  // "Trạng thái kết nối" (bản 8.57) — kiểm tra lại MỌI Nguồn dữ liệu mỗi 15
  // phút, lưu kết quả để trang xem được NGAY, không phải đợi tạo kết nối
  // thật mỗi lần vào trang (xem lib/connectionHealthChecker.js). Chạy luôn
  // 1 lượt NGAY LÚC KHỞI ĐỘNG (không đợi tới phút :00/:15/:30/:45 đầu tiên)
  // để trang không trống nếu vừa restart service.
  checkAllConnections().catch(err => console.error('⛔ Lỗi kiểm tra kết nối lúc khởi động:', err.message));
  cron.schedule('*/15 * * * *', () => {
    checkAllConnections().catch(err => console.error('⛔ Lỗi kiểm tra kết nối định kỳ:', err.message));
  });

  // "Giám sát Log CSDL" (bản 10.5, theo yêu cầu người dùng, sau sự cố thật
  // HCRC_DWH log đầy chiếm hết ổ đĩa không ai biết) — cùng chu kỳ 15 phút
  // với kiểm tra kết nối ở trên, xem lib/logSpaceMonitor.js. Chạy luôn 1
  // lượt NGAY LÚC KHỞI ĐỘNG, cùng lý do với checkAllConnections() ở trên.
  checkAllLogSpace().catch(err => console.error('⛔ Lỗi giám sát Log CSDL lúc khởi động:', err.message));
  cron.schedule('*/15 * * * *', () => {
    checkAllLogSpace().catch(err => console.error('⛔ Lỗi giám sát Log CSDL định kỳ:', err.message));
  });

  // "Giám sát cấu trúc CSDL" (bản 8.57) — đối chiếu cấu trúc bảng/cột mọi
  // job đồng bộ đang bật phụ thuộc vào, 6h sáng mỗi ngày (giờ Việt Nam) —
  // xem lib/schemaMonitor.js. KHÔNG chạy ngay lúc khởi động (khác job kết
  // nối ở trên) — chụp "mốc" đầu tiên ngay khi service vừa khởi động dễ
  // trùng đúng lúc đang triển khai dở (thêm/sửa job), để đúng khung giờ cố
  // định mỗi ngày cho nhất quán.
  cron.schedule(process.env.SCHEMA_MONITOR_CRON || '0 6 * * *', () => {
    runSchemaCheck().catch(err => console.error('⛔ Lỗi giám sát cấu trúc CSDL:', err.message));
  }, { timezone: 'Asia/Ho_Chi_Minh' });

  // Chương trình tích điểm: tự bật job lúc 5h sáng ngày bắt đầu, tự tắt khi không còn chương trình nào cần chạy (lib/loyaltyStore.js).
  cron.schedule('* * * * *', () => {
    switchLoyaltyJob().catch(err => console.error('⛔ Lỗi bật/tắt job tích điểm:', err.message));
  });

  // "Bảo trì index HCRC_DWH" (bản mới, 21/12/2026, theo yêu cầu người dùng
  // — "chạy câu lệnh bảo trì dwh hàng ngày... sau 23h hàng ngày") — tự
  // động hoá script tay deploy/bao-tri-index-data-warehouse.sql (trước
  // đây chỉ chạy tay qua SSMS ~1-2 tháng/lần). Mặc định 23:30 giờ Việt
  // Nam (sau 23h như người dùng yêu cầu) — đổi qua .env
  // `DWH_INDEX_MAINTENANCE_CRON` nếu cần giờ khác. AN TOÀN chạy hàng ngày
  // — xem chú thích đầy đủ ở đầu jobs/dwhIndexMaintenance.js (script gốc
  // tự giới hạn qua ngưỡng phân mảnh, đa số ngày không làm gì/chỉ
  // REORGANIZE nhẹ).
  cron.schedule(MAINTENANCE_CRON, () => {
    runScheduledMaintenance().catch(err => console.error('⛔ Lỗi bảo trì index HCRC_DWH:', err.message));
  }, { timezone: 'Asia/Ho_Chi_Minh' });
}
