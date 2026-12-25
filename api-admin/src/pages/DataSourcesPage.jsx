// pages/DataSourcesPage.jsx — Trang "Nguồn dữ liệu": CRUD api.DataSources
// (kết nối CSDL OLTP thật, thay OLTP_* tĩnh trong .env). Gán nguồn cho từng
// endpoint realtime KHÔNG còn ở đây — xem trang "Endpoint realtime"
// (RealtimeEndpointsPage.jsx), nơi 1 endpoint chọn nguồn NGAY khi tạo, cùng
// lúc chọn bảng/cột. Chỉ vai trò admin sửa được.
import { useEffect, useState } from 'react';
import { api, downloadFile } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import Modal from '../components/Modal';

const EMPTY_FORM = { name: '', server: '', port: 1433, databaseName: '', username: '', password: '', encrypt: true, trustServerCert: false, storeCode: '' };

export default function DataSourcesPage() {
  const { canEdit } = useAuth();
  const isAdmin = canEdit('data-sources');
  const [sources, setSources] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [testResult, setTestResult] = useState('');
  const [error, setError] = useState('');
  const [importFile, setImportFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [editing, setEditing] = useState(null); // { ...source, password: '' } đang sửa, hoặc null
  const [savingEdit, setSavingEdit] = useState(false);
  const [duplicating, setDuplicating] = useState(null); // { source, newName } đang nhân bản, hoặc null
  const [savingDuplicate, setSavingDuplicate] = useState(false);
  // Chọn nhiều + xoá hàng loạt (bản 8.62).
  const selection = useRowSelection();
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/data-sources').then(setSources).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    try {
      await downloadFile('/data-sources/template', 'mau-nguon-du-lieu.xlsx');
    } catch (err) { setImportError(err.message); } finally { setDownloadingTemplate(false); }
  }

  async function exportSources() {
    setExporting(true);
    try {
      await downloadFile('/data-sources/export', 'nguon-du-lieu.xlsx');
    } catch (err) { setImportError(err.message); } finally { setExporting(false); }
  }

  async function submitImport(e) {
    e.preventDefault();
    setImportError('');
    setImportResult(null);
    if (!importFile) return setImportError('Chọn file .xlsx trước');

    const formData = new FormData();
    formData.append('file', importFile);
    setImporting(true);
    try {
      const result = await api.post('/data-sources/import', formData, true);
      setImportResult(result);
      setImportFile(null);
      reload();
    } catch (err) {
      setImportError(err.message);
    } finally {
      setImporting(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    setTestResult('Đang kiểm tra...');
    try {
      await api.post('/data-sources/test', form);
      setTestResult('✅ Kết nối thành công');
    } catch (err) {
      setTestResult(`⛔ ${err.message}`);
    } finally {
      setTesting(false);
    }
  }

  // Lưu xong route TỰ ĐỘNG test kết nối luôn (không cần bấm "Kiểm tra kết
  // nối" trước nữa) — không chặn lưu nếu kết nối lỗi, chỉ hiển thị kết quả
  // ngay để tự sửa hoặc để đó chờ hạ tầng sẵn sàng.
  async function createSource(e) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const result = await api.post('/data-sources', form);
      setForm(EMPTY_FORM);
      setTestResult(result.connectionTest?.ok ? '✅ Đã lưu, kết nối thành công' : `⚠️ Đã lưu, nhưng kết nối lỗi: ${result.connectionTest?.error}`);
      reload();
    } catch (err) { setError(err.message); } finally { setCreating(false); }
  }

  // Mật khẩu để trống -> route giữ nguyên mật khẩu đã lưu (không bắt gõ lại
  // mật khẩu chỉ để đổi Server/Username, đúng hành vi PUT /:id đã có ở
  // backend — xem api-server/routes/admin/dataSources.js).
  function openEdit(source) {
    setEditing({ ...source, password: '' });
  }

  async function saveEdit(e) {
    e.preventDefault();
    setError('');
    setSavingEdit(true);
    try {
      const body = {
        name: editing.Name, server: editing.Server, port: editing.Port,
        databaseName: editing.DatabaseName, username: editing.Username,
        encrypt: editing.Encrypt, trustServerCert: editing.TrustServerCert,
        isActive: editing.IsActive, storeCode: editing.StoreCode
      };
      if (editing.password) body.password = editing.password;
      const result = await api.put(`/data-sources/${editing.Id}`, body);
      setTestResult(result.connectionTest?.ok ? '✅ Đã lưu, kết nối thành công' : `⚠️ Đã lưu, nhưng kết nối lỗi: ${result.connectionTest?.error}`);
      setEditing(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  function openDuplicate(source) {
    setDuplicating({ source, newName: `${source.Name} (bản sao)` });
  }

  async function saveDuplicate(e) {
    e.preventDefault();
    setError('');
    setSavingDuplicate(true);
    try {
      await api.post(`/data-sources/${duplicating.source.Id}/duplicate`, { name: duplicating.newName });
      setDuplicating(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingDuplicate(false); }
  }

  async function deleteSource(source) {
    if (!confirm(`Xoá nguồn "${source.Name}"? Endpoint realtime đang dùng nguồn này sẽ lỗi cho tới khi đổi sang nguồn khác.`)) return;
    setDeletingId(source.Id);
    try {
      await api.del(`/data-sources/${source.Id}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  // SỬA bản 12.16 — ĐÚNG lớp lỗi đã gặp + sửa ở bản 8.80 (etl-admin
  // DataSourcesPage.jsx/SyncJobsPage.jsx): vòng lặp TRƯỚC ĐÂY dừng NGAY khi
  // gặp 1 dòng lỗi, khiến MỌI dòng SAU không được thử xoá — đúng triệu
  // chứng "chọn nhiều, ấn xoá không ăn thua". Xoá TỪNG DÒNG ĐỘC LẬP.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} nguồn dữ liệu đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/data-sources/${id}`);
        } catch (err) {
          const s = sources.find(x => x.Id === id);
          failed.push(`${s?.Name || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} nguồn — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  return (
    <div className="page">
      <h1>Nguồn dữ liệu</h1>
      <p>Kết nối tới các CSDL OLTP thật — dùng làm nguồn cho endpoint realtime (xem trang &quot;Endpoint realtime&quot;).</p>
      {error && <p className="form-error">{error}</p>}

      {isAdmin && (
        <>
          <h3>Thêm nguồn mới</h3>
          <form className="stacked-form" onSubmit={createSource}>
            <input placeholder="Tên nguồn" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <input placeholder="Server" value={form.server} onChange={(e) => setForm({ ...form, server: e.target.value })} required />
            <input placeholder="Port" type="number" value={form.port} onChange={(e) => setForm({ ...form, port: Number(e.target.value) })} />
            <input placeholder="Database" value={form.databaseName} onChange={(e) => setForm({ ...form, databaseName: e.target.value })} required />
            <input placeholder="Username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            <input placeholder="Password" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
            <input placeholder="Mã Siêu Thị (tuỳ chọn — để trống nếu không gắn với 1 siêu thị cụ thể)" value={form.storeCode} onChange={(e) => setForm({ ...form, storeCode: e.target.value })} />
            <label className="checkbox-row"><input type="checkbox" checked={form.encrypt} onChange={(e) => setForm({ ...form, encrypt: e.target.checked })} /> Encrypt</label>
            <label className="checkbox-row"><input type="checkbox" checked={form.trustServerCert} onChange={(e) => setForm({ ...form, trustServerCert: e.target.checked })} /> Trust server certificate</label>
            <div className="inline-actions">
              <button type="button" onClick={testConnection} disabled={testing}>{testing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối'}</button>
              <button type="submit" disabled={creating}>{creating ? 'Đang lưu...' : 'Lưu nguồn dữ liệu'}</button>
            </div>
            {testResult && <p>{testResult}</p>}
          </form>

          <h3>Nhập hàng loạt</h3>
          <p>
            Tải lên file Excel (.xlsx) để tạo/sửa NHIỀU nguồn cùng lúc — dùng khi cần khai
            báo kết nối cho nhiều chi nhánh cùng cấu trúc. Dòng 1 là header, cột bắt buộc:{' '}
            <code>Name</code>, <code>Server</code>, <code>DatabaseName</code>, <code>Username</code>,{' '}
            <code>Password</code>. Cột tuỳ chọn: <code>Port</code>, <code>Encrypt</code>,{' '}
            <code>TrustServerCert</code>, <code>StoreCode</code> (Mã Siêu Thị — để trống dùng mặc định/không gắn siêu thị).
          </p>
          <p>
            Khoá để CẬP NHẬT thay vì tạo trùng là <code>Name</code> — chạy lại file với 1 dòng
            sửa (vd đổi mật khẩu, đổi server) chỉ dòng đó đổi, các dòng khác giữ nguyên. Endpoint
            realtime đang dùng nguồn này sẽ tự nạp lại kết nối mới ngay sau khi nhập.
          </p>
          <p>
            <strong>Lưu ý:</strong> file này chứa mật khẩu THẬT dạng chữ thường (không mã hoá) —
            chỉ được mã hoá SAU khi tải lên. Xoá file khỏi máy sau khi nhập xong.
          </p>
          {importError && <p className="form-error">{importError}</p>}
          <div className="inline-actions">
            <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
              {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
            </button>
            <button type="button" onClick={exportSources} disabled={exporting}>
              {exporting ? 'Đang xuất...' : 'Xuất danh sách hiện tại'}
            </button>
          </div>
          <p className="hint">
            File xuất ra KHÔNG kèm cột Password (không lộ mật khẩu hàng loạt) — chỉ để rà soát
            cấu hình hiện tại; muốn dùng lại để nhập, tự điền thêm cột Password trước khi tải lên.
          </p>
          <form className="stacked-form" onSubmit={submitImport}>
            <input type="file" accept=".xlsx" onChange={(e) => setImportFile(e.target.files?.[0] ?? null)} required />
            <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập hàng loạt'}</button>
          </form>
          {importResult && (
            <div>
              <p>✅ Đã thêm mới {importResult.inserted}, cập nhật {importResult.updated} dòng.</p>
              {importResult.rowErrors?.length > 0 && (
                <>
                  <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
                  <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </>
              )}
              {importResult.connectionResults?.length > 0 && (
                <>
                  <p>Kết quả kiểm tra kết nối từng dòng vừa ghi:</p>
                  <ul>
                    {importResult.connectionResults.map((c, i) => (
                      <li key={i}>{c.ok ? '✅' : '⚠️'} {c.name}{c.ok ? '' : `: ${c.error}`}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </>
      )}

      <DataTable
        columns={[
          { key: 'Name', label: 'Tên' },
          { key: 'Server', label: 'Server' },
          { key: 'DatabaseName', label: 'Database' },
          { key: 'StoreCode', label: 'Mã Siêu Thị', render: (s) => s.StoreCode || '—' },
          { key: 'IsActive', label: 'Trạng thái', render: (s) => (s.IsActive ? 'Hoạt động' : 'Tắt') },
          isAdmin && {
            key: 'actions', label: '', render: (s) => (
              <>
                <button type="button" onClick={() => openEdit(s)}>Sửa</button>{' '}
                <button type="button" onClick={() => openDuplicate(s)}>Nhân bản</button>{' '}
                <button type="button" onClick={() => deleteSource(s)} disabled={deletingId === s.Id}>
                  {deletingId === s.Id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ].filter(Boolean)}
        rows={sources}
        selection={isAdmin ? selection : null}
      />

      {isAdmin && selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}

      {editing && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa nguồn "{editing.Name}"</h3>
            <form className="stacked-form" onSubmit={saveEdit}>
              <input placeholder="Tên nguồn" value={editing.Name} onChange={(e) => setEditing({ ...editing, Name: e.target.value })} required />
              <input placeholder="Server" value={editing.Server} onChange={(e) => setEditing({ ...editing, Server: e.target.value })} required />
              <input placeholder="Port" type="number" value={editing.Port} onChange={(e) => setEditing({ ...editing, Port: Number(e.target.value) })} />
              <input placeholder="Database" value={editing.DatabaseName} onChange={(e) => setEditing({ ...editing, DatabaseName: e.target.value })} required />
              <input placeholder="Username" value={editing.Username} onChange={(e) => setEditing({ ...editing, Username: e.target.value })} required />
              <input
                placeholder="Mật khẩu mới (để trống = giữ nguyên mật khẩu đã lưu)"
                type="password"
                value={editing.password}
                onChange={(e) => setEditing({ ...editing, password: e.target.value })}
              />
              <input
                placeholder="Mã Siêu Thị (tuỳ chọn — để trống nếu không gắn với 1 siêu thị cụ thể)"
                value={editing.StoreCode || ''}
                onChange={(e) => setEditing({ ...editing, StoreCode: e.target.value })}
              />
              <label className="checkbox-row"><input type="checkbox" checked={editing.Encrypt} onChange={(e) => setEditing({ ...editing, Encrypt: e.target.checked })} /> Encrypt</label>
              <label className="checkbox-row"><input type="checkbox" checked={editing.TrustServerCert} onChange={(e) => setEditing({ ...editing, TrustServerCert: e.target.checked })} /> Trust server certificate</label>
              <label className="checkbox-row"><input type="checkbox" checked={editing.IsActive} onChange={(e) => setEditing({ ...editing, IsActive: e.target.checked })} /> Hoạt động</label>
              <div className="inline-actions">
                <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Cập nhật nguồn dữ liệu'}</button>
                <button type="button" onClick={() => setEditing(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {duplicating && (
        <Modal>
          <div className="modal-body">
            <h3>Nhân bản "{duplicating.source.Name}"</h3>
            <p className="hint">
              Tạo 1 nguồn dữ liệu MỚI giống hệt nguồn này — giữ nguyên Server, Database, Username,
              Mật khẩu, Encrypt... Chỉ cần đặt tên khác. Riêng Mã Siêu Thị để trống, vì 2 nguồn
              cùng mã thì giá bán buôn có thể ghi nhầm máy chủ. Tạo xong, bấm "Sửa" để nhập Mã Siêu
              Thị, và đổi Server/Database/mật khẩu nếu bản sao dùng cho siêu thị khác.
            </p>
            <form className="stacked-form" onSubmit={saveDuplicate}>
              <input
                placeholder="Tên nguồn mới"
                value={duplicating.newName}
                onChange={(e) => setDuplicating({ ...duplicating, newName: e.target.value })}
                required
                autoFocus
              />
              <p className="hint">🔒 Mật khẩu được sao chép nguyên dạng đã mã hoá ở máy chủ — không hiện ra, không đi qua trình duyệt lúc nhân bản.</p>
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
