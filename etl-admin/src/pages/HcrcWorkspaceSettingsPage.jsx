// pages/HcrcWorkspaceSettingsPage.jsx — Cấu hình xác thực ngoài "HCRC
// Workspace" (BaseUrl + khoá API dùng cho MỌI tài khoản
// AuthSource='hcrcWorkspace' và "Đồng bộ tài khoản" ở trang "Phân quyền" —
// xem etl/routes/admin/hcrcWorkspaceSettings.js). Mirror NGUYÊN
// rp-user/src/modules/system/hcrc-workspace/HcrcWorkspaceSettingsPage.jsx,
// chỉ đổi `me?.isSystemRole` -> `isSystemRole` (useAuth() của etl-admin trả
// thẳng field này, xem lib/AuthContext.jsx — UsersPage.jsx của etl-admin
// cũng đã dùng kiểu này) và đường dẫn API sang '/hcrc-workspace' (etl
// server mount tại /admin/hcrc-workspace, lib/api.js tự thêm tiền tố
// /admin). Ô khoá API để trống khi sửa = giữ nguyên khoá đã lưu. "Xem khoá
// API hiện tại" gọi route GET /api-key riêng (chỉ khi bấm — mỗi lần xem đều
// ghi Audit Log ở server).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';

const EMPTY = { baseUrl: '', apiKey: '', verifyPath: '/api/external/verify-credentials', directoryPath: '/api/external/users', isEnabled: false, fallbackMaxAgeDays: 14 };

export default function HcrcWorkspaceSettingsPage() {
  // PUT /hcrc-workspace và POST /test-connection đều yêu cầu
  // requireSystemRoleActor (server chặn đúng) — trang này chỉ hiện được cho
  // menu 'system-hcrc-workspace' (có thể giao cho 1 tài khoản không phải
  // vai trò hệ thống, xem lib/adminPermissions.js), nên ẩn form Lưu + nút
  // Kiểm tra kết nối khi không phải vai trò hệ thống, khớp cách
  // RolesPage.jsx đã làm cho phần Lưu quyền menu.
  const { isSystemRole } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [revealedApiKey, setRevealedApiKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);

  function reload() {
    api.get('/hcrc-workspace').then(data => {
      if (!data) return;
      setForm({ ...EMPTY, ...data, apiKey: '' });
      setHasApiKey(data.hasApiKey);
      setLastSync({ at: data.lastSyncAt, status: data.lastSyncStatus, error: data.lastSyncError });
    }).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function save(e) {
    e.preventDefault();
    setError('');
    setMessage('');
    setSaving(true);
    try {
      await api.put('/hcrc-workspace', form);
      setMessage('Đã lưu.');
      setHasApiKey(hasApiKey || !!form.apiKey);
      setForm({ ...form, apiKey: '' });
      setRevealedApiKey(null);
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  // Xem lại khoá thật — gọi riêng, chỉ khi bấm (không tự tải cùng reload())
  // để không tự động lộ khoá qua Audit Log mỗi lần vào trang.
  async function revealApiKey() {
    setError('');
    setRevealing(true);
    try {
      const { apiKey } = await api.get('/hcrc-workspace/api-key');
      setRevealedApiKey(apiKey);
    } catch (err) { setError(err.message); } finally { setRevealing(false); }
  }

  async function copyRevealedKey() {
    try {
      await navigator.clipboard.writeText(revealedApiKey);
    } catch {
      alert('Không tự sao chép được (trình duyệt chặn) — bôi đen khoá và Ctrl+C thủ công.');
    }
  }

  async function testConnection() {
    setError('');
    setMessage('');
    setTestingConnection(true);
    try {
      const result = await api.post('/hcrc-workspace/test-connection', {});
      setMessage(`Kết nối OK — lấy được ${result.count} bản ghi từ danh bạ.`);
    } catch (err) { setError(err.message); } finally { setTestingConnection(false); }
  }

  return (
    <div className="page">
      <h1>Xác thực HCRC Workspace</h1>
      <p className="page-hint">
        Cấu hình để tài khoản quản trị (trang "Phân quyền") xác thực đăng
        nhập qua hệ thống HCRC Workspace thay vì mật khẩu local, và để "Đồng
        bộ tài khoản" lấy danh bạ (họ tên/phòng ban/vị trí). Vai trò hệ
        thống luôn xác thực local, không phụ thuộc cấu hình này.
      </p>
      {error && <p className="form-error">{error}</p>}
      {message && <p className="form-success">{message}</p>}

      {isSystemRole ? (
        <>
          <form className="stacked-form" onSubmit={save}>
            <input placeholder="Base URL (vd https://workspace.noi-bo.hcrc.vn)" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} required />
            <input placeholder={hasApiKey ? 'Khoá API (bỏ trống để giữ nguyên)' : 'Khoá API'} type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
            {hasApiKey && (
              <div className="inline-actions">
                <button type="button" onClick={revealApiKey} disabled={revealing}>{revealing ? 'Đang tải...' : 'Xem khoá API hiện tại'}</button>
                {revealedApiKey && (
                  <>
                    <code>{revealedApiKey}</code>
                    <button type="button" onClick={copyRevealedKey}>Sao chép</button>
                    <button type="button" onClick={() => setRevealedApiKey(null)}>Ẩn</button>
                  </>
                )}
              </div>
            )}
            <input placeholder="Đường dẫn xác thực" value={form.verifyPath} onChange={(e) => setForm({ ...form, verifyPath: e.target.value })} />
            <input placeholder="Đường dẫn danh bạ" value={form.directoryPath} onChange={(e) => setForm({ ...form, directoryPath: e.target.value })} />
            <label className="checkbox-row"><input type="checkbox" checked={form.isEnabled} onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })} /> Bật xác thực HCRC Workspace</label>
            <label>
              Số ngày tối đa dùng mật khẩu dự phòng cục bộ khi HCRC Workspace không gọi được (0 = tắt hẳn dự phòng)
              <input type="number" min="0" value={form.fallbackMaxAgeDays} onChange={(e) => setForm({ ...form, fallbackMaxAgeDays: e.target.value })} />
            </label>
            <button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu cấu hình'}</button>
          </form>

          <div className="inline-form">
            <button type="button" onClick={testConnection} disabled={testingConnection}>{testingConnection ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</button>
          </div>
        </>
      ) : (
        <p className="form-hint">
          Base URL hiện tại: {form.baseUrl || '—'} — {form.isEnabled ? 'đang bật' : 'đang tắt'}.
          Chỉ tài khoản vai trò hệ thống mới sửa được cấu hình này.
        </p>
      )}

      {lastSync?.at && (
        <p className="page-hint">
          Lần đồng bộ gần nhất: {new Date(lastSync.at).toLocaleString('vi-VN')} — {lastSync.status === 'SUCCESS' ? 'thành công' : `lỗi: ${lastSync.error}`}
        </p>
      )}
    </div>
  );
}
