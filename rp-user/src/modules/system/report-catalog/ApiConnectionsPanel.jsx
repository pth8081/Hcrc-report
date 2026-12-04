// modules/system/report-catalog/ApiConnectionsPanel.jsx — Kết nối tới API
// Server (app.ApiConnections) — dùng khi một báo cáo có SourceType
// 'apiReport'/'apiRealtime' (xem ReportCatalogPanel — chọn apiConnectionId).
// Khác DataSourcesPanel: đây là URL + API key (HTTP), không phải kết nối SQL
// Server trực tiếp.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import DataTable from '../../../components/DataTable';
import { useRowSelection } from '../../../lib/useRowSelection';
import Modal from '../../../components/Modal';

const EMPTY_FORM = { name: '', baseUrl: '', apiKey: '' };

export default function ApiConnectionsPanel() {
  const [connections, setConnections] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [testResult, setTestResult] = useState('');
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [editing, setEditing] = useState(null); // { ...connection, apiKey: '' } đang sửa, hoặc null
  const [savingEdit, setSavingEdit] = useState(false);
  const [duplicating, setDuplicating] = useState(null); // { connection, newName } đang nhân bản, hoặc null
  const [savingDuplicate, setSavingDuplicate] = useState(false);
  const selection = useRowSelection();
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/system/api-connections').then(setConnections).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function testConnection() {
    setTestResult('Đang kiểm tra...');
    setTesting(true);
    try {
      await api.post('/system/api-connections/test', { baseUrl: form.baseUrl });
      setTestResult('✅ API Server phản hồi "ok"');
    } catch (err) {
      setTestResult(`⛔ ${err.message}`);
    } finally {
      setTesting(false);
    }
  }

  async function createConnection(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post('/system/api-connections', form);
      setForm(EMPTY_FORM);
      setTestResult('');
      reload();
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  function openEdit(c) {
    setEditing({ ...c, apiKey: '' });
  }

  async function saveEdit(e) {
    e.preventDefault();
    setError('');
    setSavingEdit(true);
    try {
      const body = { name: editing.Name, baseUrl: editing.BaseUrl };
      if (editing.apiKey) body.apiKey = editing.apiKey;
      await api.put(`/system/api-connections/${editing.Id}`, body);
      setEditing(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  function openDuplicate(c) {
    setDuplicating({ connection: c, newName: `${c.Name} (bản sao)` });
  }

  async function saveDuplicate(e) {
    e.preventDefault();
    setError('');
    setSavingDuplicate(true);
    try {
      await api.post(`/system/api-connections/${duplicating.connection.Id}/duplicate`, { name: duplicating.newName });
      setDuplicating(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingDuplicate(false); }
  }

  async function deleteConnection(c) {
    if (!confirm(`Xoá kết nối "${c.Name}"?`)) return;
    setDeletingId(c.Id);
    try {
      await api.del(`/system/api-connections/${c.Id}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  // SỬA bản 12.16 — ĐÚNG lớp lỗi đã gặp + sửa ở bản 8.80 (etl-admin
  // DataSourcesPage.jsx/SyncJobsPage.jsx): vòng lặp TRƯỚC ĐÂY dừng NGAY khi
  // gặp 1 dòng lỗi, khiến MỌI dòng SAU không được thử xoá — đúng triệu
  // chứng "chọn nhiều, ấn xoá không ăn thua". Xoá TỪNG DÒNG ĐỘC LẬP.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} kết nối đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/system/api-connections/${id}`);
        } catch (err) {
          const c = connections.find(x => x.Id === id);
          failed.push(`${c?.Name || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} kết nối — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  return (
    <div>
      <p>
        Dùng cho báo cáo lấy dữ liệu <strong>qua API Server</strong> (SourceType &quot;apiReport&quot;/&quot;apiRealtime&quot;
        {' '}bên tab &quot;Báo cáo&quot;) thay vì đọc thẳng CSDL — phù hợp khi API Server đã có sẵn kết nối realtime tới
        hệ thống nguồn. BaseUrl là gốc API Server (vd http://api-server-host:4002), ApiKey lấy từ trang
        &quot;Đối tác&quot; trên api-admin/ (cấp cho consumer &quot;rp-server&quot;).
      </p>
      {error && <p className="form-error">{error}</p>}

      <form className="stacked-form" onSubmit={createConnection}>
        <input placeholder="Tên kết nối" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input placeholder="Base URL (vd http://localhost:4002)" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} required />
        <input placeholder="API Key" type="password" value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} required />
        <div className="inline-actions">
          <button type="button" onClick={testConnection} disabled={testing}>{testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</button>
          <button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu kết nối'}</button>
        </div>
        {testResult && <p>{testResult}</p>}
      </form>

      <DataTable
        columns={[
          { key: 'Id', label: 'Id' }, // báo cáo SourceType='composite' cần số Id này (blocks[].apiConnectionId) — không có UI có cấu trúc riêng, xem rp-server/README.md
          { key: 'Name', label: 'Tên' },
          { key: 'BaseUrl', label: 'Base URL' },
          {
            key: 'actions', label: '', render: (c) => (
              <>
                <button type="button" onClick={() => openEdit(c)}>Sửa</button>{' '}
                <button type="button" onClick={() => openDuplicate(c)}>Nhân bản</button>{' '}
                <button type="button" onClick={() => deleteConnection(c)} disabled={deletingId === c.Id}>
                  {deletingId === c.Id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ]}
        rows={connections}
        selection={selection}
      />

      {selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}

      {editing && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa kết nối "{editing.Name}"</h3>
            <form className="stacked-form" onSubmit={saveEdit}>
              <input placeholder="Tên kết nối" value={editing.Name} onChange={(e) => setEditing({ ...editing, Name: e.target.value })} required />
              <input placeholder="Base URL" value={editing.BaseUrl} onChange={(e) => setEditing({ ...editing, BaseUrl: e.target.value })} required />
              <input
                placeholder="API Key mới (để trống = giữ nguyên key đã lưu)"
                type="password"
                value={editing.apiKey}
                onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
              />
              <div className="inline-actions">
                <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Cập nhật kết nối'}</button>
                <button type="button" onClick={() => setEditing(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {duplicating && (
        <Modal>
          <div className="modal-body">
            <h3>Nhân bản "{duplicating.connection.Name}"</h3>
            <p className="hint">
              Tạo 1 kết nối API MỚI giống hệt kết nối này — giữ nguyên Base URL, API Key. Chỉ cần
              đặt tên khác.
            </p>
            <form className="stacked-form" onSubmit={saveDuplicate}>
              <input
                placeholder="Tên kết nối mới"
                value={duplicating.newName}
                onChange={(e) => setDuplicating({ ...duplicating, newName: e.target.value })}
                required
                autoFocus
              />
              <p className="hint">🔒 API Key được sao chép nguyên dạng đã mã hoá ở máy chủ — không hiện ra, không đi qua trình duyệt lúc nhân bản.</p>
              <div className="inline-actions">
                <button type="submit" disabled={savingDuplicate}>{savingDuplicate ? 'Đang nhân bản...' : 'Tạo bản sao'}</button>
                <button type="button" onClick={() => setDuplicating(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
