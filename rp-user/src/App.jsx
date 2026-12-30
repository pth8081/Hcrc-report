// App.jsx — Toàn bộ route khớp đúng cây menu ở app/schema.sql (app.MenuItems).
// Thêm 1 route mới LUÔN đi kèm thêm đúng 1 dòng MenuItems + RequireMenuAccess
// cùng code — không có menu nào không có route chặn tương ứng.
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './lib/AuthContext';
import Layout from './components/Layout';
import RequireMenuAccess from './components/RequireMenuAccess';
import LoginPage from './pages/LoginPage';
import HomePage from './modules/home/HomePage';
import DashboardPage from './modules/dashboard/DashboardPage';
import ReportsPage from './modules/reports/ReportsPage';
import AdhocReportPage from './modules/reports/AdhocReportPage';
import AiReportPage from './modules/ai-report/AiReportPage';
import PermissionsPage from './modules/system/permissions/PermissionsPage';
import ReportCatalogPage from './modules/system/report-catalog/ReportCatalogPage';
import AuditLogPage from './modules/system/audit-log/AuditLogPage';
import SystemLogPage from './modules/system/system-log/SystemLogPage';
import CategoriesPage from './modules/system/categories/CategoriesPage';
import EmailSettingsPage from './modules/system/email-settings/EmailSettingsPage';
import EmailSchedulesPage from './modules/system/email-schedules/EmailSchedulesPage';
import AnomalyAlertsPage from './modules/system/anomaly-alerts/AnomalyAlertsPage';
import HcrcWorkspaceSettingsPage from './modules/system/hcrc-workspace/HcrcWorkspaceSettingsPage';
import DepartmentStoreMappingPage from './modules/system/department-mapping/DepartmentStoreMappingPage';
import StockAlertUploadPage from './modules/stock-alert-upload/StockAlertUploadPage';
import VoucherIssuePage from './modules/voucher-issue/VoucherIssuePage';
import TlsCertificatePage from './modules/system/tls-certificate/TlsCertificatePage';
import HuongDanNghiepVuPage from './modules/huong-dan-nghiep-vu/HuongDanNghiepVuPage';
import AccountPage from './modules/system/account/AccountPage';

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<Layout />}>
          <Route path="/" element={<RequireMenuAccess code="home"><HomePage /></RequireMenuAccess>} />
          <Route path="/dashboard" element={<RequireMenuAccess code="dashboard"><DashboardPage /></RequireMenuAccess>} />

          {/* 1 route gộp cho MỌI nhóm báo cáo (mã "reports-*") — tab chọn nhóm vẽ
              BÊN TRONG trang, xem modules/reports/ReportsPage.jsx. Vào được nếu
              có quyền ÍT NHẤT 1 nhóm; trang tự ẩn nhóm không có quyền. */}
          <Route path="/reports" element={
            <RequireMenuAccess codes={['reports-kinh-doanh', 'reports-van-hanh', 'reports-mua-hang']}><ReportsPage /></RequireMenuAccess>
          } />
          <Route path="/reports/adhoc" element={<RequireMenuAccess code="reports-adhoc"><AdhocReportPage /></RequireMenuAccess>} />
          <Route path="/ai-report" element={<RequireMenuAccess code="ai-report"><AiReportPage /></RequireMenuAccess>} />

          <Route path="/system/permissions" element={<RequireMenuAccess code="system-permissions"><PermissionsPage /></RequireMenuAccess>} />
          <Route path="/system/report-catalog" element={<RequireMenuAccess code="system-report-catalog"><ReportCatalogPage /></RequireMenuAccess>} />
          <Route path="/system/audit-log" element={<RequireMenuAccess code="system-audit-log"><AuditLogPage /></RequireMenuAccess>} />
          <Route path="/system/log" element={<RequireMenuAccess code="system-log"><SystemLogPage /></RequireMenuAccess>} />
          <Route path="/system/categories" element={<RequireMenuAccess code="system-categories"><CategoriesPage /></RequireMenuAccess>} />
          <Route path="/system/email-settings" element={<RequireMenuAccess code="system-email-settings"><EmailSettingsPage /></RequireMenuAccess>} />
          <Route path="/system/email-schedules" element={<RequireMenuAccess code="system-email-schedules"><EmailSchedulesPage /></RequireMenuAccess>} />
          <Route path="/system/anomaly-alerts" element={<RequireMenuAccess code="system-anomaly-alerts"><AnomalyAlertsPage /></RequireMenuAccess>} />
          <Route path="/system/hcrc-workspace" element={<RequireMenuAccess code="system-hcrc-workspace"><HcrcWorkspaceSettingsPage /></RequireMenuAccess>} />
          <Route path="/system/department-mapping" element={<RequireMenuAccess code="system-department-mapping"><DepartmentStoreMappingPage /></RequireMenuAccess>} />
          <Route path="/stock-alert-upload" element={<RequireMenuAccess code="stock-alert-upload"><StockAlertUploadPage /></RequireMenuAccess>} />
          <Route path="/phat-voucher" element={<RequireMenuAccess code="phat-voucher"><VoucherIssuePage /></RequireMenuAccess>} />
          <Route path="/huong-dan" element={<Navigate to="/huong-dan-nghiep-vu" replace />} />
          <Route path="/huong-dan-nghiep-vu" element={<RequireMenuAccess code="huong-dan-nghiep-vu"><HuongDanNghiepVuPage /></RequireMenuAccess>} />

          {/* Không gắn menuCode nào — mọi tài khoản đã đăng nhập đều vào được
              (xem chú thích RequireMenuAccess.jsx và modules/system/account/AccountPage.jsx). */}
          <Route path="/account" element={<RequireMenuAccess><AccountPage /></RequireMenuAccess>} />
          {/* Chứng chỉ TLS (bản 8.71) — cũng không gắn menuCode (không qua
              app.MenuItems/RoleMenuAccess, không thể giao cho vai trò khác)
              — tự kiểm tra isSystemRole NGAY TRONG trang, xem chú thích đầu
              TlsCertificatePage.jsx. */}
          <Route path="/system/tls-certificate" element={<RequireMenuAccess><TlsCertificatePage /></RequireMenuAccess>} />

          {/* Mọi URL không khớp route nào ở trên (vd gõ tay "/system" — chỉ là
              mục cha mở submenu, không có trang riêng; hoặc link/bookmark cũ
              trỏ tới trang đã đổi đường dẫn) — về trang chủ thay vì màn hình
              trắng không có cả sidebar/topbar (trước đây KHÔNG có route nào
              bắt những URL này nên <Routes> không vẽ gì cả, kể cả <Layout>). */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
