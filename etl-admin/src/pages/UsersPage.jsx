// pages/UsersPage.jsx — Trang "Phân quyền": CRUD admin.AdminUsers + gán
// nhóm quyền (admin.AdminUserRoles, xem pages/RolesPage.jsx) — thay dropdown
// Role cố định cũ (admin/viewer/target_importer). canEdit('users') cho thao
// tác tài khoản THÔNG THƯỜNG (tạo/sửa/khoá/đặt lại mật khẩu); gán vai trò +
// đặt lại 2FA CHẶT hơn — chỉ isSystemRole thật mới thấy nút (server cũng
// chặn qua requireSystemRoleActor, xem etl/routes/admin/users.js).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import PasswordInput from '../components/PasswordInput';
import Modal from '../components/Modal';
import SearchableSelect from '../components/SearchableSelect';

const EMPTY_FORM = { username: '', password: '', fullName: '' };

export default function UsersPage() {
  const { isSystemRole, canEdit } = useAuth();
  const canManage = canEdit('users');
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [storeOptions, setStoreOptions] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({ fullName: '', email: '', isActive: true });
  const [assigningUser, setAssigningUser] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [assigningStoresUser, setAssigningStoresUser] = useState(null);
  const [selectedMaDiems, setSelectedMaDiems] = useState([]);
  const [resettingPasswordFor, setResettingPasswordFor] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [savingRoles, setSavingRoles] = useState(false);
  const [savingStores, setSavingStores] = useState(false);
  const [savingResetPassword, setSavingResetPassword] = useState(false);
  const [resetting2faId, setResetting2faId] = useState(null);
  // "Đồng bộ tài khoản (HCRC Workspace)" — mirror rp-user, xem
  // etl/routes/admin/users.js POST /sync.
  const [syncing, setSyncing] = useState(false);
  // "Nguồn xác thực" — mirror rp-user openAuthEditor/saveAuthSource, xem
  // etl/routes/admin/users.js PUT /:id/auth-source.
  const [editingAuthFor, setEditingAuthFor] = useState(null);
  const [authForm, setAuthForm] = useState({ authSource: 'local', password: '' });
  const [savingAuthSource, setSavingAuthSource] = useState(false);
  // "Xoá mật khẩu dự phòng" — mirror rp-user clearFallbackPassword, xem
  // etl/routes/admin/users.js POST /:id/clear-fallback-password.
  const [clearingFallbackId, setClearingFallbackId] = useState(null);
  // "Kích hoạt hàng loạt (Excel)" — preview NGAY khi chọn file (không cần
  // nút "Xem trước" riêng), rồi "Xác nhận kích hoạt (N)" mới ghi thật — xem
  // etl/routes/admin/users.js POST /bulk-activate/preview + /apply.
  const [bulkPreviewRows, setBulkPreviewRows] = useState(null);
  const [bulkPreviewing, setBulkPreviewing] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);
  // Ô tìm kiếm người dùng (theo yêu cầu người dùng — mirror ĐÚNG rp-user
  // UsersPage.jsx, trang "Phân quyền" etl-admin trước đây thiếu ô này) —
  // lọc NGAY trên danh sách đã tải (không gọi lại API), khớp Username/Họ
  // tên/Email/Phòng ban/Chức danh, không phân biệt hoa thường/dấu.
  const [searchText, setSearchText] = useState('');
  // "Import gán vai trò hàng loạt" (theo yêu cầu người dùng — đã yêu cầu
  // file mẫu/upload cho tính năng này từ trước) — mirror rp-user, xem
  // etl/lib/roleAssignmentImport.js cho khuôn file 2 cột Username/Vai trò.
  // CỘNG DỒN vào vai trò hiện có (KHÔNG thay thế — khác "Gán vai trò" từng
  // người ở dưới, vốn THAY THẾ toàn bộ).
  const [showBulkAssignRoles, setShowBulkAssignRoles] = useState(false);
  const [bulkAssignRolesPreview, setBulkAssignRolesPreview] = useState(null);
  const [downloadingRoleTemplate, setDownloadingRoleTemplate] = useState(false);
  const [uploadingBulkAssignRoles, setUploadingBulkAssignRoles] = useState(false);
  const [applyingBulkAssignRoles, setApplyingBulkAssignRoles] = useState(false);

  function reload() {
    api.get('/users').then(setUsers).catch(err => setError(err.message));
    api.get('/roles').then(setRoles).catch(err => setError(err.message));
    api.get('/users/store-options').then(setStoreOptions).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function createUser(e) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      await api.post('/users', form);
      setForm(EMPTY_FORM);
      reload();
    } catch (err) { setError(err.message); } finally { setCreating(false); }
  }

  function openEdit(user) {
    setEditingUser(user);
    setEditForm({ fullName: user.FullName, email: user.Email || '', isActive: !!user.IsActive });
  }

  async function saveEdit() {
    setSavingEdit(true);
    try {
      await api.put(`/users/${editingUser.Id}`, editForm);
      setEditingUser(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  function openAssignRoles(user) {
    setAssigningUser(user);
    setSelectedRoleIds((user.roles || []).map(r => r.id));
  }

  async function saveRoles() {
    setSavingRoles(true);
    try {
      await api.put(`/users/${assigningUser.Id}/roles`, { roleIds: selectedRoleIds });
      setAssigningUser(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingRoles(false); }
  }

  // "Gán siêu thị" (bản 8.69, theo yêu cầu người dùng) — phạm vi dữ liệu
  // theo siêu thị cho 1 tài khoản etl-admin, áp dụng ở trang "Cảnh báo hàng
  // tồn" (xem etl/lib/adminPermissions.js + routes/admin/
  // stockAlertThresholds.js). Không chọn gì = "Toàn bộ" (không giới hạn).
  function openAssignStores(user) {
    setAssigningStoresUser(user);
    setSelectedMaDiems(user.stores || []);
  }

  async function saveStores() {
    setSavingStores(true);
    try {
      await api.put(`/users/${assigningStoresUser.Id}/stores`, { maDiems: selectedMaDiems });
      setAssigningStoresUser(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingStores(false); }
  }

// window.prompt() cũ TRƯỚC ĐÂY hiện mật khẩu THÔ (hộp thoại trình duyệt
  // không có cách nào ẩn), không có bước xác nhận — thay bằng modal có
  // PasswordInput (ẩn mặc định, có nút hiện/ẩn) + ô xác nhận, giống mẫu
  // trang "Tài khoản của tôi" (pages/AccountPage.jsx) và trang Vai trò rp-user.
  function openResetPassword(user) {
    setResettingPasswordFor(user);
    setNewPassword('');
    setConfirmPassword('');
    setResetError('');
  }

  async function saveResetPassword(e) {
    e.preventDefault();
    setResetError('');
    if (newPassword.length < 8) return setResetError('Mật khẩu phải có ít nhất 8 ký tự');
    if (newPassword !== confirmPassword) return setResetError('Xác nhận mật khẩu không khớp');
    setSavingResetPassword(true);
    try {
      await api.post(`/users/${resettingPasswordFor.Id}/reset-password`, { password: newPassword });
      setResettingPasswordFor(null);
    } catch (err) { setResetError(err.message); } finally { setSavingResetPassword(false); }
  }

  // Giúp admin khác bị mất thiết bị/cần khôi phục — 2FA vẫn BẮT BUỘC, chỉ
  // xoá đăng ký cũ, lần đăng nhập kế tiếp của họ bị bắt đăng ký lại từ đầu
  // (xem etl/routes/admin/users.js).
  async function reset2fa(user) {
    if (!confirm(`Đặt lại 2FA cho "${user.Username}"? Lần đăng nhập kế tiếp của họ sẽ phải đăng ký 2FA lại từ đầu.`)) return;
    setResetting2faId(user.Id);
    try {
      await api.post(`/users/${user.Id}/reset-2fa`, {});
      alert('Đã đặt lại 2FA.');
      reload();
    } catch (err) { setError(err.message); } finally { setResetting2faId(null); }
  }

  // "Đồng bộ tài khoản" — bấm tay, gọi API HCRC Workspace lấy danh bạ (xem
  // trang "Xác thực HCRC Workspace" để cấu hình trước). Tài khoản mới luôn
  // IsActive=0 — vẫn phải bấm "Cho phép kết nối" (nút "Sửa") tay từng người
  // mới cho kết nối được. Mirror rp-user.
  async function syncAccounts() {
    setSyncing(true);
    setError('');
    try {
      const result = await api.post('/users/sync', {});
      let msg = `Đồng bộ xong: thêm ${result.added}, cập nhật ${result.updated}, tự khoá ${result.autoLocked.length}.`;
      if (result.skipped?.length) msg += ` Bỏ qua ${result.skipped.length} (trùng username) — xem log.`;
      alert(msg);
      reload();
    } catch (err) { setError(err.message); } finally { setSyncing(false); }
  }

  // tài khoản tạo qua "Đồng bộ tài khoản" mặc định IsActive=0 (chưa cho phép
  // kết nối) — nút "Sửa" (toggle isActive) chính là "cho phép kết nối" —
  // KHÔNG hiện cho tài khoản đang giữ vai trò hệ thống (mirror rp-user
  // `!u.roles.some(r => r.isSystemRole)`).
  function openAuthEditor(user) {
    setEditingAuthFor(user);
    setAuthForm({ authSource: user.AuthSource, password: '' });
  }

  async function saveAuthSource() {
    setSavingAuthSource(true);
    try {
      await api.put(`/users/${editingAuthFor.Id}/auth-source`, authForm);
      setEditingAuthFor(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingAuthSource(false); }
  }

  // Xoá mật khẩu dự phòng cục bộ — mirror rp-user, chỉ hiện khi tài khoản
  // ĐANG có dự phòng (CachedPasswordHashAt khác null).
  async function clearFallbackPassword(user) {
    if (!confirm(`Xoá mật khẩu dự phòng cục bộ của "${user.Username}"? Nếu HCRC Workspace đang sập, người này sẽ KHÔNG đăng nhập được nữa cho tới khi HCRC Workspace sống lại.`)) return;
    setClearingFallbackId(user.Id);
    try {
      await api.post(`/users/${user.Id}/clear-fallback-password`, {});
      reload();
    } catch (err) { setError(err.message); } finally { setClearingFallbackId(null); }
  }

  // "Kích hoạt hàng loạt (Excel)" — chọn file -> xem trước NGAY (so khớp
  // Username với admin.AdminUsers, chưa ghi gì) -> "Xác nhận kích hoạt (N)"
  // mới thật sự bật IsActive=1.
  async function handleBulkFileChange(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // cho chọn lại ĐÚNG file cũ ở lượt sau (input không tự bắn onChange nếu value không đổi)
    if (!file) return;
    setError('');
    setBulkPreviewRows(null);
    setBulkPreviewing(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await api.post('/users/bulk-activate/preview', formData, true);
      setBulkPreviewRows(result.rows);
    } catch (err) { setError(err.message); } finally { setBulkPreviewing(false); }
  }

  async function confirmBulkActivate() {
    const ids = (bulkPreviewRows || []).filter(r => r.matched && !r.currentlyActive).map(r => r.userId);
    if (!ids.length) return;
    setBulkApplying(true);
    try {
      const result = await api.post('/users/bulk-activate/apply', { ids });
      alert(`Đã kích hoạt ${result.count} tài khoản.`);
      setBulkPreviewRows(null);
      reload();
    } catch (err) { setError(err.message); } finally { setBulkApplying(false); }
  }

  const bulkActivatableCount = (bulkPreviewRows || []).filter(r => r.matched && !r.currentlyActive).length;
  // Tính 1 lần — CÙNG lý do bulkActivatableCount ở trên (review phát hiện:
  // bản đầu gọi .some()/.filter() riêng ở disabled và nhãn nút).
  const bulkAssignableRoleCount = (bulkAssignRolesPreview || []).filter(r => r.willAssign).length;

  async function downloadRoleTemplate() {
    setDownloadingRoleTemplate(true);
    try {
      await api.downloadFile('/users/bulk-assign-roles/template', 'mau-gan-vai-tro-hang-loat.xlsx');
    } catch (err) { setError(err.message); } finally { setDownloadingRoleTemplate(false); }
  }

  async function handleBulkAssignRolesFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setBulkAssignRolesPreview(null);
    setUploadingBulkAssignRoles(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const result = await api.post('/users/bulk-assign-roles/preview', formData, true);
      setBulkAssignRolesPreview(result.rows);
    } catch (err) { setError(err.message); } finally { setUploadingBulkAssignRoles(false); }
  }

  async function confirmBulkAssignRoles() {
    const pairs = (bulkAssignRolesPreview || [])
      .filter(r => r.willAssign)
      .map(r => ({ userId: r.userId, roleId: r.roleId }));
    if (!pairs.length) return;
    setError('');
    setApplyingBulkAssignRoles(true);
    try {
      const result = await api.post('/users/bulk-assign-roles/apply', { pairs });
      alert(`Đã gán thêm ${result.count} cặp tài khoản-vai trò.`);
      setBulkAssignRolesPreview(null);
      setShowBulkAssignRoles(false);
      reload();
    } catch (err) { setError(err.message); } finally { setApplyingBulkAssignRoles(false); }
  }

  function normalizeSearch(s) {
    return (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }
  const searchKeyword = normalizeSearch(searchText);
  const filteredUsers = searchKeyword
    ? users.filter(u => [u.Username, u.FullName, u.Email, u.Department, u.Position, u.WorkLocation]
        .some(field => normalizeSearch(field).includes(searchKeyword)))
    : users;

  return (
    <div className="page">
      <h1>Phân quyền</h1>
      {error && <p className="form-error">{error}</p>}

      {isSystemRole && (
        <div className="inline-form">
          <button type="button" onClick={syncAccounts} disabled={syncing}>{syncing ? 'Đang đồng bộ...' : 'Đồng bộ tài khoản (HCRC Workspace)'}</button>{' '}
          <button type="button" onClick={() => setShowBulkAssignRoles(v => !v)}>
            {showBulkAssignRoles ? 'Đóng import gán vai trò' : 'Import gán vai trò (Excel)'}
          </button>
        </div>
      )}

      {isSystemRole && showBulkAssignRoles && (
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
            <div className="page">
              <table className="data-table">
                <thead>
                  <tr><th>Username</th><th>Họ tên</th><th>Vai trò</th><th>Kết quả</th></tr>
                </thead>
                <tbody>
                  {bulkAssignRolesPreview.map((r, i) => (
                    <tr key={`${r.username}-${r.roleName}-${i}`}>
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

      {canManage && (
        <form className="inline-form" onSubmit={createUser}>
          <input placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
          <PasswordInput placeholder="Mật khẩu" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required autoComplete="new-password" />
          <input placeholder="Họ tên" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required />
          <button type="submit" disabled={creating}>{creating ? 'Đang thêm...' : 'Thêm người dùng'}</button>
        </form>
      )}
      {canManage && <p className="form-hint">Tài khoản mới chưa thấy trang nào — vào "Vai trò" hoặc bấm "Gán vai trò" bên dưới để cấp quyền.</p>}

      {canManage && (
        <div className="inline-form">
          <label>
            Kích hoạt hàng loạt (Excel — 1 cột "Username"):{' '}
            <input type="file" accept=".xlsx" onChange={handleBulkFileChange} disabled={bulkPreviewing} />
          </label>
          {bulkPreviewing && <span className="form-hint">Đang xem trước...</span>}
        </div>
      )}
      {canManage && bulkPreviewRows && (
        <div className="page">
          <table className="data-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Họ tên</th>
                <th>Trạng thái hiện tại</th>
                <th>Kết quả</th>
              </tr>
            </thead>
            <tbody>
              {bulkPreviewRows.map((r, i) => (
                <tr key={`${r.username}-${i}`}>
                  <td>{r.username}</td>
                  <td>{r.fullName || '—'}</td>
                  <td>{!r.matched ? '—' : (r.currentlyActive ? 'Hoạt động' : 'Đã khoá')}</td>
                  <td>
                    {!r.matched ? 'Không tìm thấy tài khoản' : (r.currentlyActive ? 'Đã hoạt động — bỏ qua' : 'Sẽ kích hoạt')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="inline-actions">
            <button type="button" onClick={confirmBulkActivate} disabled={bulkApplying || !bulkActivatableCount}>
              {bulkApplying ? 'Đang kích hoạt...' : `Xác nhận kích hoạt (${bulkActivatableCount})`}
            </button>
            <button type="button" onClick={() => setBulkPreviewRows(null)}>Huỷ</button>
          </div>
        </div>
      )}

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
          { key: 'roles', label: 'Vai trò', render: (u) => (u.roles?.length ? u.roles.map(r => r.name).join(', ') : '—') },
          { key: 'stores', label: 'Phạm vi siêu thị', render: (u) => (u.stores?.length ? u.stores.join(', ') : 'Toàn bộ') },
          { key: 'IsActive', label: 'Trạng thái', render: (u) => (u.IsActive ? 'Hoạt động' : 'Đã khoá') },
          { key: 'TwoFactorEnabled', label: '2FA', render: (u) => (u.roles?.some(r => r.isSystemRole) ? (u.TwoFactorEnabled ? 'Đã bật' : 'Chưa bật') : '—') },
          (canManage || isSystemRole) && {
            key: 'actions', label: '', render: (u) => (
              <>
                {canManage && <button type="button" onClick={() => openEdit(u)}>Sửa</button>}{' '}
                {isSystemRole && <button type="button" onClick={() => openAssignRoles(u)}>Gán vai trò</button>}{' '}
                {isSystemRole && <button type="button" onClick={() => openAssignStores(u)}>Gán siêu thị</button>}{' '}
                {isSystemRole && <button type="button" onClick={() => openResetPassword(u)}>Đặt lại mật khẩu</button>}{' '}
                {isSystemRole && !u.roles?.some(r => r.isSystemRole) && <button type="button" onClick={() => openAuthEditor(u)}>Nguồn xác thực</button>}{' '}
                {isSystemRole && u.roles?.some(r => r.isSystemRole) && (
                  <button type="button" onClick={() => reset2fa(u)} disabled={resetting2faId === u.Id}>
                    {resetting2faId === u.Id ? 'Đang xử lý...' : 'Đặt lại 2FA'}
                  </button>
                )}{' '}
                {isSystemRole && u.AuthSource === 'hcrcWorkspace' && u.CachedPasswordHashAt && (
                  <button type="button" onClick={() => clearFallbackPassword(u)} disabled={clearingFallbackId === u.Id}>
                    {clearingFallbackId === u.Id ? 'Đang xoá...' : 'Xoá mật khẩu dự phòng'}
                  </button>
                )}
              </>
            )
          }
        ].filter(Boolean)}
        rows={filteredUsers}
      />

      {editingUser && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa tài khoản — {editingUser.Username}</h3>
            <label>Họ tên</label>
            <input value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} />
            <label>Email</label>
            <input type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} />
            <label className="checkbox-row">
              <input type="checkbox" checked={editForm.isActive} onChange={(e) => setEditForm({ ...editForm, isActive: e.target.checked })} />
              Hoạt động (bỏ chọn = khoá tài khoản, thu hồi phiên đăng nhập ngay)
            </label>
            <div className="modal-actions">
              <button type="button" onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={() => setEditingUser(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {assigningUser && (
        <Modal>
          <div className="modal-body">
            <h3>Gán vai trò — {assigningUser.Username}</h3>
            {roles.map(r => (
              <label key={r.Id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selectedRoleIds.includes(r.Id)}
                  onChange={(e) => setSelectedRoleIds(e.target.checked
                    ? [...selectedRoleIds, r.Id]
                    : selectedRoleIds.filter(id => id !== r.Id))}
                />
                {r.Name}{r.IsSystemRole ? ' (hệ thống)' : ''}
              </label>
            ))}
            <div className="modal-actions">
              <button type="button" onClick={saveRoles} disabled={savingRoles}>{savingRoles ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={() => setAssigningUser(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {assigningStoresUser && (
        <Modal>
          <div className="modal-body">
            <h3>Gán siêu thị — {assigningStoresUser.Username}</h3>
            <p className="form-hint">
              Không chọn siêu thị nào = "Toàn bộ" (xem/sửa được dữ liệu của mọi siêu thị, vd HO).
              Chọn 1 (vài) siêu thị = CHỈ xem/sửa/upload được đúng dữ liệu (các) siêu thị đó
              (áp dụng ở trang "Cảnh báo hàng tồn").
            </p>
            <SearchableSelect
              multi
              options={storeOptions.map(s => ({ value: s.maDiem, label: s.tenSieuThi ? `${s.tenSieuThi} (${s.maDiem})` : s.maDiem }))}
              value={selectedMaDiems}
              onChange={setSelectedMaDiems}
            />
            <div className="modal-actions">
              <button type="button" onClick={saveStores} disabled={savingStores}>{savingStores ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={() => setAssigningStoresUser(null)}>Đóng</button>
            </div>
          </div>
        </Modal>
      )}

      {resettingPasswordFor && (
        <Modal>
          <div className="modal-body">
            <h3>Đặt lại mật khẩu — {resettingPasswordFor.Username}</h3>
            <p className="form-hint">Admin đặt trực tiếp, không cần biết mật khẩu cũ — tài khoản này sẽ bị đăng xuất ngay và phải đăng nhập lại bằng mật khẩu mới.</p>
            {resetError && <p className="form-error">{resetError}</p>}
            <form className="stacked-form" onSubmit={saveResetPassword}>
              <label>Mật khẩu mới</label>
              <PasswordInput value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required autoFocus />
              <label>Xác nhận mật khẩu mới</label>
              <PasswordInput value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" required />
              <div className="modal-actions">
                <button type="submit" disabled={savingResetPassword}>{savingResetPassword ? 'Đang lưu...' : 'Lưu'}</button>
                <button type="button" onClick={() => setResettingPasswordFor(null)}>Huỷ</button>
              </div>
            </form>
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
              Local (mật khẩu quản lý ở ETL Server)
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
    </div>
  );
}
