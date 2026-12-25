import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/AuthContext';
import Layout from './components/Layout';
import RequireAuth from './components/RequireAuth';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import DataSourcesPage from './pages/DataSourcesPage';
import ConnectionStatusPage from './pages/ConnectionStatusPage';
import LogSpaceStatusPage from './pages/LogSpaceStatusPage';
import DwhMaintenancePage from './pages/DwhMaintenancePage';
import SchemaMonitorPage from './pages/SchemaMonitorPage';
import SyncJobsPage from './pages/SyncJobsPage';
import LogPage from './pages/LogPage';
import AuditLogPage from './pages/AuditLogPage';
import UsersPage from './pages/UsersPage';
import RolesPage from './pages/RolesPage';
import SalesTargetsPage from './pages/SalesTargetsPage';
import DiemStkMappingPage from './pages/DiemStkMappingPage';
import PromoCampaignsPage from './pages/PromoCampaignsPage';
import PushSaleCampaignsPage from './pages/PushSaleCampaignsPage';
import LoyaltyProgramsPage from './pages/LoyaltyProgramsPage';
import ForecastPostCampaignsPage from './pages/ForecastPostCampaignsPage';
import TruyXuatHangHoaTargetsPage from './pages/TruyXuatHangHoaTargetsPage';
import CustomerTiersPage from './pages/CustomerTiersPage';
import NsoStoresPage from './pages/NsoStoresPage';
import ClosedStoresPage from './pages/ClosedStoresPage';
import HubStoresPage from './pages/HubStoresPage';
import CoreItemListPage from './pages/CoreItemListPage';
import MtdKeHoachChiTieuPage from './pages/MtdKeHoachChiTieuPage';
import StockAlertThresholdsPage from './pages/StockAlertThresholdsPage';
import AsmTonMinTargetsPage from './pages/AsmTonMinTargetsPage';
import TlsCertificatePage from './pages/TlsCertificatePage';
import HcrcWorkspaceSettingsPage from './pages/HcrcWorkspaceSettingsPage';
import HuongDanNghiepVuPage from './pages/HuongDanNghiepVuPage';
import AccountPage from './pages/AccountPage';

// Vai trò hẹp (vd chỉ thấy "Nhập chỉ tiêu") không thấy "/dashboard" trong
// menu (xem components/Layout.jsx) — đưa thẳng vào trang đầu tiên họ thật
// sự vào được, tránh hạ cánh vào trang trống/không có trong nav.
// Đầy đủ MỌI MenuCode có thể cấp quyền (mirror routes/admin/roles.js
// MENU_CATALOG) — trước đây thiếu roles/log/audit-log, khiến 1 tài khoản
// CHỈ được cấp 1 trong các trang này bị điều hướng về '/dashboard' (trang
// không thấy được) ngay sau đăng nhập thay vì vào đúng trang mình có quyền.
const LANDING_ORDER = ['dashboard', 'sales-targets-corp', 'sales-targets-hcrc', 'sales-targets-nganhhang-dt', 'sales-targets-nganhhang-nh', 'sales-targets-nganhhang-dt-ldtd', 'sales-targets-doanhthu-mtd', 'sales-targets-doanhthu-nganhhang-mtd', 'sales-targets-kehoach-nhap-hang', 'data-sources', 'sync-jobs', 'diem-stk-mapping', 'promo-campaigns', 'push-sale-campaigns', 'forecast-post-campaigns', 'truy-xuat-hang-hoa-targets', 'loyalty-programs', 'customer-tiers', 'nso-stores', 'closed-stores', 'hub-stores', 'core-item-list', 'b2b-trongle-skus', 'stock-alert-thresholds', 'asm-ton-min-targets', 'dwh-maintenance', 'log', 'audit-log', 'users', 'roles', 'system-hcrc-workspace', 'huong-dan'];

// Bản 12.67 — 'b2b-trongle-skus' không còn trang riêng (route của nó chỉ
// redirect sang trang gộp) — path hạ cánh KHÁC menuCode cho đúng mục này,
// tránh 1 tài khoản CHỈ có quyền 'b2b-trongle-skus' bị dội qua 2 lần
// redirect liên tiếp (/ → /b2b-trongle-skus → /sales-targets-doanhthu-mtd).
const LANDING_PATH_OVERRIDE = { 'b2b-trongle-skus': '/sales-targets-doanhthu-mtd', 'huong-dan': '/huong-dan-nghiep-vu' };

function IndexRedirect() {
  const { can } = useAuth();
  const menuCode = LANDING_ORDER.find(code => can(code)) || 'dashboard';
  return <Navigate to={LANDING_PATH_OVERRIDE[menuCode] || `/${menuCode}`} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<RequireAuth><Layout /></RequireAuth>}>
          <Route path="/" element={<IndexRedirect />} />
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/data-sources" element={<DataSourcesPage />} />
          <Route path="/connection-status" element={<ConnectionStatusPage />} />
          <Route path="/log-space-status" element={<LogSpaceStatusPage />} />
          <Route path="/dwh-maintenance" element={<DwhMaintenancePage />} />
          <Route path="/sync-jobs" element={<SyncJobsPage />} />
          <Route path="/schema-monitor" element={<SchemaMonitorPage />} />
          <Route path="/log" element={<LogPage />} />
          <Route path="/audit-log" element={<AuditLogPage />} />
          {/* Trước là 1 route "/sales-targets" chung — tách 2 instance ĐỘC
              LẬP của cùng 1 component theo đúng 2 báo cáo tiêu thụ chỉ tiêu
              (xem chú thích đầu pages/SalesTargetsPage.jsx). */}
          <Route path="/sales-targets-corp" element={
            <SalesTargetsPage menuCode="sales-targets-corp" apiBase="/sales-targets-corp" title="Chỉ tiêu Lãnh đạo Tập đoàn" />
          } />
          <Route path="/sales-targets-hcrc" element={
            <SalesTargetsPage menuCode="sales-targets-hcrc" apiBase="/sales-targets-hcrc" title="Chỉ tiêu HCRC" />
          } />
          {/* Bản 10.92 từng thêm 2 trang "Chỉ tiêu cả năm HCRC"/"...LĐTĐ" —
              ĐÃ BỎ Ở BẢN 10.94 (theo yêu cầu người dùng: "KH doanh thu"
              khối năm giờ cộng dồn Chỉ tiêu THÁNG đã có ở 2 trang trên,
              không cần chỗ nhập riêng). */}
          {/* Bản 9.41+ — Chỉ tiêu "theo ngành hàng", THEO TOÀN CÔNG TY (để
              trống MaSieuThi + điền MaNganhHang trong file nhập, xem
              etl/lib/salesTargetsImport.js:parseGenericShape()). */}
          <Route path="/sales-targets-nganhhang-dt" element={
            <SalesTargetsPage menuCode="sales-targets-nganhhang-dt" apiBase="/sales-targets-nganhhang-dt" title="Chỉ tiêu Doanh thu theo ngành hàng" />
          } />
          <Route path="/sales-targets-nganhhang-nh" element={
            <SalesTargetsPage menuCode="sales-targets-nganhhang-nh" apiBase="/sales-targets-nganhhang-nh" title="Chỉ tiêu Nhập hàng theo ngành hàng" />
          } />
          {/* Bản 9.43 — Chỉ tiêu "Doanh thu theo ngành hàng (LDTD)", trang
              RIÊNG của đội Lãnh đạo Tập đoàn (xem etl/server.js). */}
          <Route path="/sales-targets-nganhhang-dt-ldtd" element={
            <SalesTargetsPage menuCode="sales-targets-nganhhang-dt-ldtd" apiBase="/sales-targets-nganhhang-dt-ldtd" title="Chỉ tiêu Doanh thu theo ngành hàng (LDTD)" />
          } />
          {/* Bản 11.33 — Chỉ tiêu "Doanh thu MTD theo kế hoạch" (báo cáo vận
              hành 2/4), THEO TỪNG SIÊU THỊ (giữ cột MaSieuThi) — xem
              rp-server/bc-doanhthu-mtd-ke-hoach.md. Bản 12.67 (theo yêu cầu
              người dùng) — gộp GIAO DIỆN với "Danh sách B2B trong lẻ" vào
              CÙNG trang này (xem pages/MtdKeHoachChiTieuPage.jsx) vì báo
              cáo đọc cả 2 nguồn cùng lúc — KHÔNG gộp dữ liệu/file nhập, 2
              bảng đích vẫn tách biệt hoàn toàn. */}
          <Route path="/sales-targets-doanhthu-mtd" element={<MtdKeHoachChiTieuPage />} />
          {/* Bản 11.72 — Chỉ tiêu "Doanh thu ngành hàng theo MTD" (báo cáo
              vận hành MỚI), THEO TỪNG SIÊU THỊ + ngành hàng (giữ cột
              MaSieuThi, BẮT BUỘC thêm MaNganhHang — KHÁC domain
              "...nganhhang-dt" ở trên, công ty-wide không tách siêu thị) —
              xem rp-server/bc-doanhthu-nganhhang-mtd.md. */}
          <Route path="/sales-targets-doanhthu-nganhhang-mtd" element={
            <SalesTargetsPage menuCode="sales-targets-doanhthu-nganhhang-mtd" apiBase="/sales-targets-doanhthu-nganhhang-mtd" title="Chỉ tiêu Doanh thu ngành hàng theo MTD" />
          } />
          {/* sales-targets-kehoach-nhap-hang (bản 12.28) — báo cáo "Kế
              hoạch nhập hàng" MỚI: Kế hoạch nhập tháng đó theo TỪNG siêu
              thị (genericNoStoreCode=false, KHÔNG theo ngành hàng) — mirror
              ĐÚNG mẫu "sales-targets-doanhthu-mtd" ở trên, xem
              bc-ke-hoach-nhap-hang.md. */}
          <Route path="/sales-targets-kehoach-nhap-hang" element={
            <SalesTargetsPage menuCode="sales-targets-kehoach-nhap-hang" apiBase="/sales-targets-kehoach-nhap-hang" title="Kế hoạch nhập hàng" />
          } />
          <Route path="/diem-stk-mapping" element={<DiemStkMappingPage />} />
          <Route path="/promo-campaigns" element={<PromoCampaignsPage />} />
          <Route path="/push-sale-campaigns" element={<PushSaleCampaignsPage />} />
          <Route path="/loyalty-programs" element={<LoyaltyProgramsPage />} />
          <Route path="/forecast-post-campaigns" element={<ForecastPostCampaignsPage />} />
          <Route path="/truy-xuat-hang-hoa-targets" element={<TruyXuatHangHoaTargetsPage />} />
          <Route path="/customer-tiers" element={<CustomerTiersPage />} />
          <Route path="/nso-stores" element={<NsoStoresPage />} />
          <Route path="/closed-stores" element={<ClosedStoresPage />} />
          <Route path="/hub-stores" element={<HubStoresPage />} />
          <Route path="/core-item-list" element={<CoreItemListPage />} />
          {/* Bản 12.67 — "Danh sách B2B trong lẻ" nay hiện CHUNG trang với
              "Chỉ tiêu Doanh thu MTD theo kế hoạch" (xem
              pages/MtdKeHoachChiTieuPage.jsx) — redirect URL/bookmark cũ
              sang đúng trang gộp, tránh link chết. */}
          <Route path="/b2b-trongle-skus" element={<Navigate to="/sales-targets-doanhthu-mtd" replace />} />
          <Route path="/stock-alert-thresholds" element={<StockAlertThresholdsPage />} />
          <Route path="/asm-ton-min-targets" element={<AsmTonMinTargetsPage />} />
          <Route path="/users" element={<UsersPage />} />
          <Route path="/roles" element={<RolesPage />} />
          <Route path="/system-hcrc-workspace" element={<HcrcWorkspaceSettingsPage />} />
          <Route path="/tls-certificate" element={<TlsCertificatePage />} />
          <Route path="/huong-dan-nghiep-vu" element={<HuongDanNghiepVuPage />} />
          <Route path="/huong-dan" element={<Navigate to="/huong-dan-nghiep-vu" replace />} />
          <Route path="/account" element={<AccountPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
