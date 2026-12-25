// modules/system/permissions/UsersPage.jsx — Danh sách người dùng: tạo mới,
// khoá/mở, đặt lại mật khẩu, gán vai trò. Không có nút xoá (xem
// rp-server/routes/users.js — lý do: giữ dấu vết AuditLog).
import { useEffect, useState } from 'react';
import { api, downloadFile } from '../../../lib/api';
import { useAuth } from '../../../lib/AuthContext';
import DataTable from '../../../components/DataTable';
import PasswordInput from '../../../components/PasswordInput';
import Modal from '../../../components/Modal';
import SearchableSelect from '../../../components/SearchableSelect';

export default function UsersPage() {
  const { me } = useAuth();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [error, setError] = useState('');
  // Ô tìm kiếm người dùng (theo yêu cầu người dùng) — lọc NGAY trên danh
  // sách đã tải (không gọi lại API), khớp Username/Họ tên/Email/Phòng
  // ban/Chức danh, không phân biệt hoa thường/dấu.
  const [searchText, setSearchText] = useState('');
  const [form, setForm] = useState({ username: '', password: '', fullName: '', email: '' });
  const [editingRolesFor, setEditingRolesFor] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [editingAuthFor, setEditingAuthFor] = useState(null);
  const [authForm, setAuthForm] = useState({ authSource: 'local', password: '' });
  // Sửa thông tin (bản 8.94, theo yêu cầu người dùng) — route PUT /:id đã
  // nhận đủ các trường này từ trước (dùng chung với toggleActive ở trên),
  // chỉ thiếu giao diện sửa riêng Tên/Email/... Không đổi Username (khoá
  // đăng nhập, không cho sửa ở đây).
  const [editingInfoFor, setEditingInfoFor] = useState(null);
  const [infoForm, setInfoForm] = useState({ fullName: '', email: '', phone: '', department: '', position: '', workLocation: '', allowMultipleSessions: false });
  const [savingInfo, setSavingInfo] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // "Kích hoạt hàng loạt (Excel)" (bản mới, theo yêu cầu người dùng) — bật
  // IsActive=1 cho nhiều tài khoản cùng lúc từ 1 file Excel 1 cột Username,
  // chủ yếu dùng NGAY SAU "Đồng bộ tài khoản" ở trên (tài khoản mới luôn
  // IsActive=0, xem rp-server/routes/users.js). KHÔNG phải modal (chỉ cần
  // mở/đóng 1 khối trên trang, không phải hộp thoại nổi — không áp dụng quy
  // ước Portal của CLAUDE.md).
  const [showBulkActivate, setShowBulkActivate] = useState(false);
  const [bulkActivatePreview, setBulkActivatePreview] = useState(null);
  const [uploadingBulkActivate, setUploadingBulkActivate] = useState(false);
  const [applyingBulkActivate, setApplyingBulkActivate] = useState(false);
  // "Import gán vai trò hàng loạt" (theo yêu cầu người dùng — đã yêu cầu
  // file mẫu/upload cho tính năng này từ trước) — xem
  // rp-server/lib/roleAssignmentImport.js cho khuôn file 2 cột
  // Username/Vai trò. CỘNG DỒN vào vai trò hiện có (KHÔNG thay thế — khác
  // "Gán vai trò" từng người ở dưới, vốn THAY THẾ toàn bộ).
  const [showBulkAssignRoles, setShowBulkAssignRoles] = useState(false);
  const [bulkAssignRolesPreview, setBulkAssignRolesPreview] = useState(null);
  const [downloadingRoleTemplate, setDownloadingRoleTemplate] = useState(false);
  const [uploadingBulkAssignRoles, setUploadingBulkAssignRoles] = useState(false);
  const [applyingBulkAssignRoles, setApplyingBulkAssignRoles] = useState(false);
  const [resettingPasswordFor, setResettingPasswordFor] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [togglingActiveId, setTogglingActiveId] = useState(null);
  const [savingAuthSource, setSavingAuthSource] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);
  const [savingStoreAccess, setSavingStoreAccess] = useState(false);
  const [savingResetPassword, setSavingResetPassword] = useState(false);
  const [resettingTwoFaId, setResettingTwoFaId] = useState(null);
  const [clearingFallbackId, setClearingFallbackId] = useState(null);
  // Gán quyền riêng (bản 8.48) — CỘNG DỒN vào quyền theo vai trò, xem
  // rp-server/lib/permissions.js. reportCatalog/dashboardGroupCatalog dùng
  // CHUNG với trang "Vai trò" (đã có sẵn 2 route catalog đó).
  const [editingAccessFor, setEditingAccessFor] = useState(null);
  const [reportCatalog, setReportCatalog] = useState([]);
  const [dashboardGroupCatalog, setDashboardGroupCatalog] = useState([]);
  const [selectedReportIds, setSelectedReportIds] = useState([]);
  const [dashboardGroupAccess, setDashboardGroupAccess] = useState({});
  // Phạm vi dữ liệu theo siêu thị (bản 8.50) — CHƯA lọc dữ liệu thật (chỉ
  // lưu gán, xem rp-server/routes/users.js). storeCatalog tải sẵn ở reload()
  // (không lazy như reportCatalog) để cột "Phạm vi dữ liệu" hiện được TÊN
  // siêu thị ngay trong bảng, không chỉ mã.
  const [storeCatalog, setStoreCatalog] = useState([]);
  const [editingStoreAccessFor, setEditingStoreAccessFor] = useState(null);
  const [selectedMaDiems, setSelectedMaDiems] = useState([]);
  const [suggestedMaDiem, setSuggestedMaDiem] = useState(null);
  const [scopeMissing, setScopeMissing] = useState(false);

  function reload() {
    api.get('/system/users').then(setUsers).catch(err => setError(err.message));
    api.get('/system/roles').then(setRoles).catch(err => setError(err.message));
    api.get('/system/users/store-catalog').then(setStoreCatalog).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function createUser(e) {
    e.preventDefault();
    setError('');
    setCreatingUser(true);
    try {
      await api.post('/system/users', form);
      setForm({ username: '', password: '', fullName: '', email: '' });
      reload();
    } catch (err) { setError(err.message); } finally { setCreatingUser(false); }
  }

  // Dùng route HẸP PUT /:id/active (bản 12.29, THAY PUT /:id đầy đủ trước
  // đây) — CHỈ đổi IsActive, KHÔNG gửi kèm FullName/Email/... (không cần
  // thiết, và để người có CHỈ "quyền hẹp" CanManageUserAccounts (KHÔNG phải
  // Admin hệ thống) cũng gọi được nút này — xem điều kiện hiện nút ở nút
  // bấm bên dưới, mirror lib/auth.js:requireAccountManagerActor).
  async function toggleActive(user) {
    setTogglingActiveId(user.Id);
    try {
      await api.put(`/system/users/${user.Id}/active`, { isActive: !user.IsActive });
      reload();
    } catch (err) { setError(err.message); } finally { setTogglingActiveId(null); }
  }

  // account tạo qua "Đồng bộ tài khoản" mặc định IsActive=0 (chưa cho phép
  // kết nối) — nút "Mở khoá" ở đây chính là "cho phép kết nối" người dùng
  // muốn (xem rp-server/routes/users.js).
  function openAuthEditor(user) {
    setEditingAuthFor(user);
    setAuthForm({ authSource: user.AuthSource, password: '' });
  }

  async function saveAuthSource() {
    setSavingAuthSource(true);
    try {
      await api.put(`/system/users/${editingAuthFor.Id}/auth-source`, authForm);
      setEditingAuthFor(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingAuthSource(false); }
  }

  // "Đồng bộ tài khoản" — bấm tay, gọi API HCRC Workspace lấy danh bạ (xem
  // trang "Xác thực HCRC Workspace" để cấu hình trước). Tài khoản mới luôn
  // IsActive=0 — vẫn phải bấm "Mở khoá" tay từng người mới cho kết nối được.
  async function syncAccounts() {
    setSyncing(true);
    setError('');
    try {
      const result = await api.post('/system/users/sync', {});
      let msg = `Đồng bộ xong: thêm ${result.added}, cập nhật ${result.updated}, tự khoá ${result.autoLocked.length}.`;
      if (result.skipped?.length) msg += ` Bỏ qua ${result.skipped.length} (trùng username) — xem log.`;
      alert(msg);
      reload();
    } catch (err) { setError(err.message); } finally { setSyncing(false); }
  }

  // "Kích hoạt hàng loạt (Excel)" — xem trước (đọc thuần, không ghi gì) rồi
  // phải bấm "Xác nhận kích hoạt" mới thật sự ghi (xem
  // rp-server/routes/users.js:POST /system/users/bulk-activate/apply).
  async function handleBulkActivateFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setBulkActivatePreview(null);
    const formData = new FormData();
    formData.append('file', file);
    setUploadingBulkActivate(true);
    try {
      const result = await api.upload('/system/users/bulk-activate/preview', formData);
      setBulkActivatePreview(result);
    } catch (err) { setError(err.message); } finally { setUploadingBulkActivate(false); }
  }

  async function confirmBulkActivate() {
    const toActivate = bulkActivatePreview?.rows.filter(r => r.matched && !r.currentlyActive) || [];
    if (!toActivate.length) return;
    setError('');
    setApplyingBulkActivate(true);
    try {
      const result = await api.post('/system/users/bulk-activate/apply', { userIds: toActivate.map(r => r.userId) });
      alert(`Đã kích hoạt ${result.count} tài khoản.`);
      setBulkActivatePreview(null);
      setShowBulkActivate(false);
      reload();
    } catch (err) { setError(err.message); } finally { setApplyingBulkActivate(false); }
  }

  async function downloadRoleTemplate() {
    setDownloadingRoleTemplate(true);
    try {
      await downloadFile('/system/users/bulk-assign-roles/template', {}, 'mau-gan-vai-tro-hang-loat.xlsx');
    } catch (err) { setError(err.message); } finally { setDownloadingRoleTemplate(false); }
  }

  async function handleBulkAssignRolesFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setBulkAssignRolesPreview(null);
    const formData = new FormData();
    formData.append('file', file);
    setUploadingBulkAssignRoles(true);
    try {
      const result = await api.upload('/system/users/bulk-assign-roles/preview', formData);
      setBulkAssignRolesPreview(result);
    } catch (err) { setError(err.message); } finally { setUploadingBulkAssignRoles(false); }
  }

  async function confirmBulkAssignRoles() {
    const pairs = (bulkAssignRolesPreview?.rows || [])
      .filter(r => r.willAssign)
      .map(r => ({ userId: r.userId, roleId: r.roleId }));
    if (!pairs.length) return;
    setError('');
    setApplyingBulkAssignRoles(true);
    try {
      const result = await api.post('/system/users/bulk-assign-roles/apply', { pairs });
      alert(`Đã gán thêm ${result.count} cặp người dùng-vai trò.`);
      setBulkAssignRolesPreview(null);
      setShowBulkAssignRoles(false);
      reload();
    } catch (err) { setError(err.message); } finally { setApplyingBulkAssignRoles(false); }
  }

  function openInfoEditor(user) {
    setEditingInfoFor(user);
    setInfoForm({
      fullName: user.FullName || '', email: user.Email || '', phone: user.Phone || '',
      department: user.Department || '', position: user.Position || '', workLocation: user.WorkLocation || '',
      allowMultipleSessions: !!user.AllowMultipleSessions
    });
  }

  async function saveInfo(e) {
    e.preventDefault();
    setError('');
    setSavingInfo(true);
    try {
      await api.put(`/system/users/${editingInfoFor.Id}`, { ...infoForm, isActive: !!editingInfoFor.IsActive });
      setEditingInfoFor(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingInfo(false); }
  }

  function openRoleEditor(user) {
    setEditingRolesFor(user);
    setSelectedRoleIds(user.roles.map(r => r.id));
  }

  async function saveRoles() {
    setSavingRoles(true);
    try {
      await api.put(`/system/users/${editingRolesFor.Id}/roles`, { roleIds: selectedRoleIds });
      setEditingRolesFor(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingRoles(false); }
  }

  function dashboardGroupKey(dashboardId, groupKey) {
    return `${dashboardId}::${groupKey}`;
  }

  // groupReportCatalog (bản 11.53) — ĐÚNG mẫu RolesPage.jsx (xem chú thích
  // đầy đủ ở đó) — nhóm "Báo cáo được chạy thêm" theo MenuLabel thật.
  function groupReportCatalog(catalog) {
    const groups = new Map();
    for (const r of catalog) {
      const label = r.MenuLabel || 'Khác';
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(r);
    }
    return [...groups.entries()];
  }

  function toggleDashboardGroupAccess(dashboardId, groupKey, field) {
    const mapKey = dashboardGroupKey(dashboardId, groupKey);
    setDashboardGroupAccess(prev => {
      const current = prev[mapKey] || { canView: false, canExport: false };
      const next = { ...current, [field]: !current[field] };
      if (field === 'canView' && !next.canView) next.canExport = false;
      return { ...prev, [mapKey]: next };
    });
  }

  async function openAccessEditor(user) {
    setEditingAccessFor(user);
    if (!reportCatalog.length) api.get('/system/roles/report-catalog').then(setReportCatalog).catch(err => setError(err.message));
    if (!dashboardGroupCatalog.length) api.get('/system/roles/dashboard-groups-catalog').then(setDashboardGroupCatalog).catch(err => setError(err.message));
    const access = await api.get(`/system/users/${user.Id}/access`);
    setSelectedReportIds(access.reportIds);
    const accessMap = {};
    for (const entry of access.dashboardGroupAccess || []) {
      accessMap[dashboardGroupKey(entry.dashboardId, entry.groupKey)] = { canView: entry.canView, canExport: entry.canExport };
    }
    setDashboardGroupAccess(accessMap);
  }

  async function saveAccess() {
    setSavingAccess(true);
    try {
      await api.put(`/system/users/${editingAccessFor.Id}/report-access`, { reportIds: selectedReportIds });
      // Dashboard-group-access (bản 12.31) GIỮ RIÊNG isSystemRole — route
      // PUT /:id/dashboard-group-access vẫn requireSystemRoleActor nguyên
      // trạng (KHÁC report-access vừa mở cho CanManageUserAccounts ở
      // trên) — actor chỉ có "quyền hẹp" gọi route này sẽ luôn bị 403, nên
      // KHÔNG gọi (tránh báo lỗi dở dang sau khi report-access đã lưu
      // thành công) — mirror đúng điều kiện ẩn khối UI tương ứng bên dưới.
      if (me?.isSystemRole) {
        const entries = dashboardGroupCatalog.map(g => ({
          dashboardId: g.dashboardId, groupKey: g.groupKey,
          ...(dashboardGroupAccess[dashboardGroupKey(g.dashboardId, g.groupKey)] || { canView: false, canExport: false })
        }));
        await api.put(`/system/users/${editingAccessFor.Id}/dashboard-group-access`, { entries });
      }
      setEditingAccessFor(null);
    } catch (err) { setError(err.message); } finally { setSavingAccess(false); }
  }

  function storeName(maDiem) {
    return storeCatalog.find(s => s.maDiem === maDiem)?.tenSieuThi || maDiem;
  }

  async function openStoreAccessEditor(user) {
    setEditingStoreAccessFor(user);
    try {
      const { maDiems, suggestedMaDiem: suggestion, autoMaDiems, storeScopeMissing } = await api.get(`/system/users/${user.Id}/store-access`);
      // autoMaDiems (bản 12.25) — PRE-SELECT đúng phạm vi ĐANG ÁP DỤNG TỰ
      // ĐỘNG khi maDiems rỗng (admin chưa từng tự tay gán) — SỬA LỖI THẬT
      // phát hiện qua review độc lập: không làm vậy, Admin chỉ MỞ xem rồi
      // bấm "Lưu" (không đổi gì) sẽ VÔ TÌNH ghi "Toàn bộ" tường minh, XOÁ
      // MẤT giới hạn đang áp dụng thật — xem chú thích đầy đủ ở routes/users.js.
      setSelectedMaDiems(maDiems.length ? maDiems : (autoMaDiems || []));
      setScopeMissing(!!storeScopeMissing);
      setSuggestedMaDiem(suggestion);
    } catch (err) { setError(err.message); }
  }

  function applySuggestion() {
    if (suggestedMaDiem && !selectedMaDiems.includes(suggestedMaDiem)) {
      setSelectedMaDiems(prev => [...prev, suggestedMaDiem]);
    }
  }

  async function saveStoreAccess() {
    setSavingStoreAccess(true);
    try {
      await api.put(`/system/users/${editingStoreAccessFor.Id}/store-access`, { maDiems: selectedMaDiems });
      setEditingStoreAccessFor(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingStoreAccess(false); }
  }

  // Đặt lại mật khẩu cho tài khoản local quên mật khẩu — trước đây KHÔNG có
  // nút nào trên giao diện gọi tới route này dù backend đã sẵn sàng, admin
  // phải đi vòng qua "Nguồn xác thực" (đổi sang rồi lại về 'local' kèm mật
  // khẩu mới) mới đặt lại được. Chỉ Admin hệ thống mới làm được — server đã
  // chặn (requireSystemRoleActor), ẩn nút ở đây cho gọn nếu không phải Admin.
  function openResetPassword(user) {
    setResettingPasswordFor(user);
    setNewPassword('');
    setConfirmPassword('');
  }

  async function saveResetPassword(e) {
    e.preventDefault();
    setError('');
    if (!newPassword || newPassword.length < 8) return setError('Mật khẩu phải có ít nhất 8 ký tự');
    if (newPassword !== confirmPassword) return setError('Xác nhận mật khẩu không khớp');
    setSavingResetPassword(true);
    try {
      await api.post(`/system/users/${resettingPasswordFor.Id}/reset-password`, { password: newPassword });
      setResettingPasswordFor(null);
    } catch (err) { setError(err.message); } finally { setSavingResetPassword(false); }
  }

  // Giúp Admin khác bị mất thiết bị/cần khôi phục — 2FA vẫn BẮT BUỘC, chỉ
  // xoá đăng ký cũ, lần đăng nhập kế tiếp của họ bị bắt đăng ký lại từ đầu
  // (xem rp-server/routes/users.js). Chỉ Admin hệ thống mới làm được — server
  // đã chặn, ẩn nút ở đây cho gọn nếu người xem không phải Admin.
  async function reset2fa(user) {
    if (!confirm(`Đặt lại 2FA cho "${user.Username}"? Lần đăng nhập kế tiếp của họ sẽ phải đăng ký 2FA lại từ đầu.`)) return;
    setResettingTwoFaId(user.Id);
    try {
      await api.post(`/system/users/${user.Id}/reset-2fa`, {});
      alert('Đã đặt lại 2FA.');
      reload();
    } catch (err) { setError(err.message); } finally { setResettingTwoFaId(null); }
  }

  // Xoá mật khẩu dự phòng cục bộ (bản 8.47) — xem rp-server/routes/users.js.
  // Chỉ hiện khi tài khoản ĐANG có dự phòng (CachedPasswordHashAt khác null).
  async function clearFallbackPassword(user) {
    if (!confirm(`Xoá mật khẩu dự phòng cục bộ của "${user.Username}"? Nếu HCRC Workspace đang sập, người này sẽ KHÔNG đăng nhập được nữa cho tới khi HCRC Workspace sống lại.`)) return;
    setClearingFallbackId(user.Id);
    try {
      await api.post(`/system/users/${user.Id}/clear-fallback-password`, {});
      reload();
    } catch (err) { setError(err.message); } finally { setClearingFallbackId(null); }
  }

  function normalizeSearch(s) {
    return (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  const searchKeyword = normalizeSearch(searchText);
  const filteredUsers = searchKeyword
    ? users.filter(u => [u.Username, u.FullName, u.Email, u.Department, u.Position, u.WorkLocation]
        .some(field => normalizeSearch(field).includes(searchKeyword)))
    : users;

  // Tính 1 lần (không lặp lại .filter() ở cả disabled lẫn nhãn nút — review
  // phát hiện, mirror đúng tên biến "bulkActivatableCount" đã dùng ở bản
  // etl-admin/src/pages/UsersPage.jsx).
  const bulkActivatableCount = bulkActivatePreview
    ? bulkActivatePreview.rows.filter(r => r.matched && !r.currentlyActive).length
    : 0;
  // Tính 1 lần — CÙNG lý do bulkActivatableCount ở trên (review phát hiện:
  // bản đầu gọi .some()/.filter() riêng ở disabled và nhãn nút).
  const bulkAssignableRoleCount = bulkAssignRolesPreview
    ? bulkAssignRolesPreview.rows.filter(r => r.willAssign).length
    : 0;

  return (
    <div className="page">
      <h2>Người dùng</h2>
      {error && <p className="form-error">{error}</p>}

      {(me?.isSystemRole || me?.canManageUserAccounts) && (
        <div className="inline-form">
          {/* "Đồng bộ tài khoản" GIỮ RIÊNG isSystemRole — route POST /sync vẫn
              requireSystemRoleActor nguyên trạng (bản 12.29 KHÔNG mở rộng),
              KHÁC 2 nút hàng loạt bên dưới (đã mở cho CanManageUserAccounts,
              theo đúng yêu cầu người dùng áp dụng quyền hẹp cho CẢ thao tác
              hàng loạt, không chỉ từng tài khoản 1). */}
          {me?.isSystemRole && (
            <>
              <button type="button" onClick={syncAccounts} disabled={syncing}>{syncing ? 'Đang đồng bộ...' : 'Đồng bộ tài khoản (HCRC Workspace)'}</button>{' '}
            </>
          )}
          <button type="button" onClick={() => setShowBulkActivate(v => !v)}>
            {showBulkActivate ? 'Đóng kích hoạt hàng loạt' : 'Kích hoạt hàng loạt (Excel)'}
          </button>{' '}
          <button type="button" onClick={() => setShowBulkAssignRoles(v => !v)}>
            {showBulkAssignRoles ? 'Đóng import gán vai trò' : 'Import gán vai trò (Excel)'}
          </button>
        </div>
      )}

      {(me?.isSystemRole || me?.canManageUserAccounts) && showBulkActivate && (
        <div>
          <p className="form-hint">
            Tải lên file Excel có cột "Username" (mã nhân viên) — mỗi dòng 1 username, các cột khác
            bị bỏ qua. Dùng để kích hoạt nhanh nhiều tài khoản vừa được "Đồng bộ tài khoản" tạo
            (mặc định chưa cho phép kết nối) mà không cần bấm "Cho phép kết nối" từng dòng.
          </p>
          <input type="file" accept=".xlsx" onChange={handleBulkActivateFile} disabled={uploadingBulkActivate} />
          {uploadingBulkActivate && <span className="form-hint">Đang tải lên...</span>}

          {bulkActivatePreview && (
            <div className="import-result">
              <table className="data-table">
                <thead>
                  <tr><th>Username</th><th>Họ tên</th><th>Trạng thái hiện tại</th><th>Kết quả</th></tr>
                </thead>
                <tbody>
                  {bulkActivatePreview.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.username}</td>
                      <td>{r.fullName || '—'}</td>
                      <td>{r.matched ? (r.currentlyActive ? 'Hoạt động' : 'Chưa cho phép kết nối') : '—'}</td>
                      <td>
                        {!r.matched
                          ? <span style={{ color: '#b3261e', fontWeight: 700 }}>Không thấy Username</span>
                          : (r.currentlyActive ? 'Không đổi (đã hoạt động)' : 'Sẽ kích hoạt')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="inline-actions">
                <button
                  type="button"
                  onClick={confirmBulkActivate}
                  disabled={applyingBulkActivate || bulkActivatableCount === 0}
                >
                  {applyingBulkActivate
                    ? 'Đang kích hoạt...'
                    : `Xác nhận kích hoạt (${bulkActivatableCount})`}
                </button>
                <button type="button" onClick={() => setBulkActivatePreview(null)}>Huỷ</button>
              </div>
            </div>
          )}
        </div>
      )}

      {(me?.isSystemRole || me?.canManageUserAccounts) && showBulkAssignRoles && (
        <div>
          <p className="form-hint">
            Tải lên file Excel có 2 cột "Username" và "Vai trò" (đúng tên vai trò hiển thị ở trang
            "Vai trò") — mỗi dòng 1 cặp Username-Vai trò, 1 người có nhiều vai trò thì lặp lại nhiều
            dòng cùng Username. CỘNG DỒN vào vai trò hiện có của từng người, KHÔNG xoá vai trò cũ
            không có trong file.{' '}
            <button type="button" onClick={downloadRoleTemplate} disabled={downloadingRoleTemplate}>
              {downloadingRoleTemplate ? 'Đang tải...' : 'Tải file mẫu'}
            </button>
          </p>
          <input type="file" accept=".xlsx" onChange={handleBulkAssignRolesFile} disabled={uploadingBulkAssignRoles} />
          {uploadingBulkAssignRoles && <span className="form-hint">Đang tải lên...</span>}

          {bulkAssignRolesPreview && (
            <div className="import-result">
              <table className="data-table">
                <thead>
                  <tr><th>Username</th><th>Họ tên</th><th>Vai trò</th><th>Kết quả</th></tr>
                </thead>
                <tbody>
                  {bulkAssignRolesPreview.rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.username}</td>
                      <td>{r.fullName || '—'}</td>
                      <td>{r.roleName}</td>
                      <td>
                        {!r.userMatched && <span style={{ color: '#b3261e', fontWeight: 700 }}>Không thấy Username</span>}
                        {r.userMatched && !r.roleMatched && <span style={{ color: '#b3261e', fontWeight: 700 }}>Không thấy Vai trò</span>}
                        {r.userMatched && r.roleMatched && r.alreadyAssigned && 'Không đổi (đã có vai trò này)'}
                        {r.userMatched && r.roleMatched && !r.alreadyAssigned && r.duplicateInFile && 'Trùng với dòng khác trong file — chỉ gán 1 lần'}
                        {r.userMatched && r.roleMatched && !r.alreadyAssigned && r.blockedReason && <span style={{ color: '#b3261e', fontWeight: 700 }}>{r.blockedReason}</span>}
                        {r.willAssign && 'Sẽ gán thêm'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="inline-actions">
                <button
                  type="button"
                  onClick={confirmBulkAssignRoles}
                  disabled={applyingBulkAssignRoles || bulkAssignableRoleCount === 0}
                >
                  {applyingBulkAssignRoles
                    ? 'Đang gán...'
                    : `Xác nhận gán (${bulkAssignableRoleCount})`}
                </button>
                <button type="button" onClick={() => setBulkAssignRolesPreview(null)}>Huỷ</button>
              </div>
            </div>
          )}
        </div>
      )}

      <form className="inline-form" onSubmit={createUser}>
        <input placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
        <PasswordInput placeholder="Mật khẩu" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" />
        <input placeholder="Họ tên" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
        <input placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <button type="submit" disabled={creatingUser}>{creatingUser ? 'Đang thêm...' : 'Thêm người dùng'}</button>
      </form>

      <div className="inline-form">
        <input
          placeholder="Tìm người dùng (Username/Họ tên/Email/Phòng ban...)"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
        />
        {searchText && <button type="button" onClick={() => setSearchText('')}>Xoá tìm kiếm</button>}
      </div>
      {searchText && <p className="form-hint">Tìm thấy {filteredUsers.length}/{users.length} người dùng.</p>}

      <DataTable
        columns={[
          { key: 'Username', label: 'Username' },
          { key: 'FullName', label: 'Họ tên' },
          { key: 'Department', label: 'Phòng ban', render: (u) => u.Department || '—' },
          { key: 'Position', label: 'Chức danh', render: (u) => u.Position || '—' },
          { key: 'WorkLocation', label: 'Nơi làm việc', render: (u) => u.WorkLocation || '—' },
          { key: 'Phone', label: 'Điện thoại', render: (u) => u.Phone || '—' },
          { key: 'Email', label: 'Email', render: (u) => u.Email || '—' },
          { key: 'AuthSource', label: 'Nguồn xác thực', render: (u) => (u.AuthSource === 'local' ? 'Local' : 'HCRC Workspace') },
          {
            key: 'CachedPasswordHashAt', label: 'Mật khẩu dự phòng', render: (u) => (
              u.AuthSource === 'hcrcWorkspace' && u.CachedPasswordHashAt
                ? `Có (cập nhật ${new Date(u.CachedPasswordHashAt).toLocaleDateString('vi-VN')})`
                : '—'
            )
          },
          { key: 'roles', label: 'Vai trò', render: (u) => u.roles.map(r => r.name).join(', ') || '—' },
          {
            // autoStoreAccess (bản 12.25) — khi admin CHƯA tự tay gán gì
            // (storeAccess rỗng) NHƯNG hệ thống đang TỰ áp dụng giới hạn
            // theo Phòng ban (WorkLocation="Siêu Thị" + Department khớp 1
            // siêu thị) — PHẢI hiện rõ, KHÔNG được hiện "Toàn bộ" sai sự
            // thật (SỬA LỖI THẬT phát hiện qua review độc lập: trước đây
            // cột này chỉ xét `storeAccess` nên hiện "Toàn bộ" cho user
            // ĐANG BỊ giới hạn thật, dễ khiến admin hiểu nhầm).
            key: 'storeAccess', label: 'Phạm vi dữ liệu', render: (u) => {
              if (u.storeAccess.length) return `Giới hạn: ${u.storeAccess.map(storeName).join(', ')}`;
              if (u.autoStoreAccess?.length) return `Giới hạn (tự động theo Phòng ban): ${u.autoStoreAccess.map(storeName).join(', ')}`;
              if (u.storeScopeMissing) return 'Chưa xác định siêu thị, đang không xem được số';
              return 'Toàn bộ';
            }
          },
          { key: 'IsActive', label: 'Trạng thái', render: (u) => (u.IsActive ? 'Hoạt động' : 'Chưa cho phép kết nối / đã khoá') },
          { key: 'TwoFactorEnabled', label: '2FA', render: (u) => (!u.roles.some(r => r.isSystemRole) ? '—' : (u.TwoFactorEnabled ? 'Đã bật' : 'Chưa bật')) },
          { key: 'AllowMultipleSessions', label: 'Nhiều thiết bị', render: (u) => (u.AllowMultipleSessions ? 'Cho phép' : '—') },
          {
            key: 'actions', label: '', render: (u) => (
              <>
                {me?.isSystemRole && <button type="button" onClick={() => openInfoEditor(u)}>Sửa</button>}{' '}
                {/* Nút HẸP (bản 12.29) — CHỈ đổi IsActive, xem toggleActive() —
                    hiện cho CẢ Admin hệ thống LẪN vai trò có "quyền hẹp"
                    CanManageUserAccounts (KHÁC nút "Sửa" ở trên, vẫn CHỈ Admin
                    hệ thống như cũ). */}
                {(me?.isSystemRole || me?.canManageUserAccounts) && <button type="button" onClick={() => toggleActive(u)} disabled={togglingActiveId === u.Id}>{togglingActiveId === u.Id ? 'Đang xử lý...' : (u.IsActive ? 'Khoá' : 'Cho phép kết nối')}</button>}{' '}
                <button type="button" onClick={() => openRoleEditor(u)}>Gán vai trò</button>{' '}
                <button type="button" onClick={() => openAccessEditor(u)}>Gán quyền riêng</button>{' '}
                <button type="button" onClick={() => openStoreAccessEditor(u)}>Phạm vi dữ liệu</button>{' '}
                {me?.isSystemRole && !u.roles.some(r => r.isSystemRole) && <button type="button" onClick={() => openAuthEditor(u)}>Nguồn xác thực</button>}{' '}
                {me?.isSystemRole && u.AuthSource === 'local' && <button type="button" onClick={() => openResetPassword(u)}>Đặt lại mật khẩu</button>}{' '}
                {me?.isSystemRole && u.roles.some(r => r.isSystemRole) && <button type="button" onClick={() => reset2fa(u)} disabled={resettingTwoFaId === u.Id}>{resettingTwoFaId === u.Id ? 'Đang đặt lại...' : 'Đặt lại 2FA'}</button>}{' '}
                {me?.isSystemRole && u.AuthSource === 'hcrcWorkspace' && u.CachedPasswordHashAt && <button type="button" onClick={() => clearFallbackPassword(u)} disabled={clearingFallbackId === u.Id}>{clearingFallbackId === u.Id ? 'Đang xoá...' : 'Xoá mật khẩu dự phòng'}</button>}
              </>
            )
          }
        ]}
        rows={filteredUsers}
      />

      {editingInfoFor && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa thông tin — {editingInfoFor.Username}</h3>
            <form className="stacked-form" onSubmit={saveInfo}>
              <label>Họ tên</label>
              <input value={infoForm.fullName} onChange={(e) => setInfoForm({ ...infoForm, fullName: e.target.value })} required autoFocus />
              <label>Email</label>
              <input type="email" value={infoForm.email} onChange={(e) => setInfoForm({ ...infoForm, email: e.target.value })} />
              <label>Điện thoại</label>
              <input value={infoForm.phone} onChange={(e) => setInfoForm({ ...infoForm, phone: e.target.value })} />
              <label>Phòng ban</label>
              <input value={infoForm.department} onChange={(e) => setInfoForm({ ...infoForm, department: e.target.value })} />
              <label>Chức danh</label>
              <input value={infoForm.position} onChange={(e) => setInfoForm({ ...infoForm, position: e.target.value })} />
              <label>Nơi làm việc</label>
              <input value={infoForm.workLocation} onChange={(e) => setInfoForm({ ...infoForm, workLocation: e.target.value })} />
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={infoForm.allowMultipleSessions}
                  onChange={(e) => setInfoForm({ ...infoForm, allowMultipleSessions: e.target.checked })}
                />
                Cho phép đăng nhập nhiều thiết bị cùng lúc (bỏ qua giới hạn "chỉ 1 phiên")
              </label>
              <div className="modal-actions">
                <button type="submit" disabled={savingInfo}>{savingInfo ? 'Đang lưu...' : 'Lưu'}</button>
                <button type="button" onClick={() => setEditingInfoFor(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {editingRolesFor && (
        <Modal>
          <div className="modal-body">
            <h3>Gán vai trò — {editingRolesFor.Username}</h3>
            {/* Ẩn vai trò Admin hệ thống khỏi danh sách chọn khi người đang
                đăng nhập CHỈ có "quyền hẹp" CanManageUserAccounts, KHÔNG phải
                Admin hệ thống thật (bản 12.29) — phòng thủ ở TẦNG HIỂN THỊ,
                server đã chặn thật ở routes/users.js:PUT /:id/roles (tránh
                tick nhầm 1 vai trò hệ thống rồi nhận lỗi 403 khó hiểu lúc Lưu). */}
            {roles.filter(r => me?.isSystemRole || !r.IsSystemRole).map(r => (
              <label key={r.Id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selectedRoleIds.includes(r.Id)}
                  onChange={(e) => setSelectedRoleIds(e.target.checked
                    ? [...selectedRoleIds, r.Id]
                    : selectedRoleIds.filter(id => id !== r.Id))}
                />
                {r.Name}
              </label>
            ))}
            {/* Gán vai trò — Admin hệ thống thật HOẶC vai trò có "quyền hẹp"
                CanManageUserAccounts mới làm được (server đã chặn — xem
                lib/auth.js requireAccountManagerActor, vai trò hệ thống vẫn
                luôn bị chặn riêng ở server dù lọt qua tầng hiển thị trên) —
                người xem thường vẫn xem được vai trò hiện có, chỉ ẩn nút Lưu. */}
            <div className="modal-actions">
              {(me?.isSystemRole || me?.canManageUserAccounts)
                ? <button type="button" onClick={saveRoles} disabled={savingRoles}>{savingRoles ? 'Đang lưu...' : 'Lưu'}</button>
                : <span className="form-hint">Chỉ Admin hệ thống mới gán vai trò được.</span>}
              <button type="button" onClick={() => setEditingRolesFor(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {editingAccessFor && (
        <Modal>
          <div className="modal-body">
            <h3>Gán quyền riêng — {editingAccessFor.Username}</h3>
            <p className="form-hint">
              Quyền ở đây CỘNG THÊM vào quyền theo vai trò đang giữ, không thay thế — dùng cho
              trường hợp cấp lẻ 1-2 báo cáo cho đúng người này mà không muốn tạo hẳn 1 vai trò
              riêng. Muốn cấp cho CẢ MỘT NHÓM người, hãy tạo 1 vai trò rồi gán nhiều người vào
              thay vì lặp lại ở đây cho từng người.
            </p>

            {/* Ẩn hẳn khối Dashboard khi actor CHỈ có "quyền hẹp"
                CanManageUserAccounts (bản 12.31) — route lưu khối này vẫn
                requireSystemRoleActor, hiện ra rồi không lưu được sẽ gây
                hiểu nhầm đã mất thao tác tick. */}
            {me?.isSystemRole && dashboardGroupCatalog.length > 0 && (
              <>
                <h4>Dashboard được xem thêm (theo nhóm)</h4>
                {dashboardGroupCatalog.map(g => {
                  const mapKey = dashboardGroupKey(g.dashboardId, g.groupKey);
                  const access = dashboardGroupAccess[mapKey] || { canView: false, canExport: false };
                  return (
                    <div key={mapKey} className="dashboard-group-access-row">
                      <span className="dashboard-group-access-label">{g.groupIcon} {g.groupLabel}</span>
                      <label className="checkbox-row">
                        <input type="checkbox" checked={access.canView} onChange={() => toggleDashboardGroupAccess(g.dashboardId, g.groupKey, 'canView')} />
                        Xem dashboard
                      </label>
                      <label className="checkbox-row">
                        <input type="checkbox" checked={access.canExport} disabled={!access.canView} onChange={() => toggleDashboardGroupAccess(g.dashboardId, g.groupKey, 'canExport')} />
                        Xem chi tiết (xuất Excel/PDF)
                      </label>
                    </div>
                  );
                })}
              </>
            )}

            <h4>Báo cáo được chạy thêm</h4>
            {groupReportCatalog(reportCatalog).map(([menuLabel, reports]) => (
              <div key={menuLabel}>
                <div className="report-catalog-group-label">{menuLabel}</div>
                {reports.map(r => (
                  <label key={r.ReportId} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={selectedReportIds.includes(r.ReportId)}
                      onChange={(e) => setSelectedReportIds(e.target.checked
                        ? [...selectedReportIds, r.ReportId]
                        : selectedReportIds.filter(id => id !== r.ReportId))}
                    />
                    {r.Title}
                  </label>
                ))}
              </div>
            ))}

            <div className="modal-actions">
              {(me?.isSystemRole || me?.canManageUserAccounts)
                ? <button type="button" onClick={saveAccess} disabled={savingAccess}>{savingAccess ? 'Đang lưu...' : 'Lưu'}</button>
                : <span className="form-hint">Chỉ Admin hệ thống mới sửa được quyền này.</span>}
              <button type="button" onClick={() => setEditingAccessFor(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {editingStoreAccessFor && (
        <Modal>
          <div className="modal-body">
            <h3>Phạm vi dữ liệu — {editingStoreAccessFor.Username}</h3>
            {scopeMissing && (
              <p className="form-error">
                Tài khoản siêu thị này chưa xác định được siêu thị nên đang không xem được số. Tick siêu thị của họ rồi Lưu.
                Để trống rồi Lưu là cho xem mọi siêu thị.
              </p>
            )}
            <p className="form-hint">
              Tick 1 hoặc nhiều siêu thị = CHỈ còn thấy đúng (các) siêu thị đó ở MỌI báo cáo/Dashboard
              có áp dụng phạm vi này — áp dụng NGAY sau khi Lưu. KHÔNG tick siêu thị nào rồi bấm "Lưu"
              = ghi rõ "Toàn bộ" (xem được mọi siêu thị) — lựa chọn này ĐƯỢC GIỮ NGUYÊN, không còn tự
              đổi lại dù sau này tài khoản có Phòng ban khớp tên 1 siêu thị nào đó (bản 12.25).
            </p>
            <p className="form-hint">
              Nếu CHƯA từng bấm "Lưu" ở màn này cho tài khoản "Siêu Thị" (Nơi làm việc) VÀ Phòng ban
              khớp đúng tên 1 siêu thị trong "Ánh xạ Điểm - STK_ID" — hệ thống TỰ áp dụng đúng siêu thị
              đó (bản 12.25, không cần bấm "Dùng gợi ý này" + Lưu nữa) — xem cột "Phạm vi dữ liệu"
              ở bảng danh sách ("Giới hạn (tự động theo Phòng ban): ..."). Màn này TỰ ĐỘNG tick sẵn
              đúng siêu thị đang áp dụng tự động đó (nếu có) — bấm "Lưu" ngay sẽ CHỐT LẠI tường minh
              đúng lựa chọn đang có (không đổi gì), KHÔNG xoá mất giới hạn hiện tại.
            </p>
            {suggestedMaDiem && !selectedMaDiems.includes(suggestedMaDiem) && (
              <p className="form-hint">
                Gợi ý theo Phòng ban đã đồng bộ: <strong>{storeName(suggestedMaDiem)}</strong>{' '}
                <button type="button" onClick={applySuggestion}>Dùng gợi ý này</button>
              </p>
            )}
            <SearchableSelect
              multi
              options={storeCatalog.map(s => ({ value: s.maDiem, label: s.tenSieuThi }))}
              value={selectedMaDiems}
              onChange={setSelectedMaDiems}
            />
            <div className="modal-actions">
              {me?.isSystemRole
                ? <button type="button" onClick={saveStoreAccess} disabled={savingStoreAccess}>{savingStoreAccess ? 'Đang lưu...' : 'Lưu'}</button>
                : <span className="form-hint">Chỉ Admin hệ thống mới sửa được phạm vi dữ liệu.</span>}
              <button type="button" onClick={() => setEditingStoreAccessFor(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {editingAuthFor && (
        <Modal>
          <div className="modal-body">
            <h3>Nguồn xác thực — {editingAuthFor.Username}</h3>
            <label className="checkbox-row">
              <input type="radio" name="authSource" checked={authForm.authSource === 'local'}
                onChange={() => setAuthForm({ ...authForm, authSource: 'local' })} />
              Local (mật khẩu quản lý ở report server)
            </label>
            <label className="checkbox-row">
              <input type="radio" name="authSource" checked={authForm.authSource === 'hcrcWorkspace'}
                onChange={() => setAuthForm({ ...authForm, authSource: 'hcrcWorkspace' })} />
              HCRC Workspace (mật khẩu quản lý bên hệ thống HCRC Workspace)
            </label>
            {authForm.authSource === 'local' && (
              <PasswordInput placeholder="Mật khẩu (bỏ trống nếu tài khoản đã có mật khẩu local)"
                value={authForm.password} onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} autoComplete="new-password" />
            )}
            <div className="modal-actions">
              <button type="button" onClick={saveAuthSource} disabled={savingAuthSource}>{savingAuthSource ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={() => setEditingAuthFor(null)}>Huỷ</button>
            </div>
          </div>
        </Modal>
      )}

      {resettingPasswordFor && (
        <Modal>
          <div className="modal-body">
            <h3>Đặt lại mật khẩu — {resettingPasswordFor.Username}</h3>
            <p className="form-hint">Admin đặt trực tiếp, không cần biết mật khẩu cũ — tài khoản này sẽ bị đăng xuất ngay và phải đăng nhập lại bằng mật khẩu mới.</p>
            <form className="stacked-form" onSubmit={saveResetPassword}>
              <label>Mật khẩu mới</label>
              <PasswordInput
                placeholder="Tối thiểu 8 ký tự"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                autoFocus
                required
              />
              <label>Xác nhận mật khẩu mới</label>
              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <div className="modal-actions">
                <button type="submit" disabled={savingResetPassword}>{savingResetPassword ? 'Đang lưu...' : 'Lưu'}</button>
                <button type="button" onClick={() => setResettingPasswordFor(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
