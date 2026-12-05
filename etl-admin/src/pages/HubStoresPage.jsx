// pages/HubStoresPage.jsx — Trang "Siêu thị HUB": khai danh sách mã Điểm
// đóng vai trò kho trung chuyển (HUB), nhận hàng từ NCC rồi điều chuyển nội
// bộ xuống kho mini — dùng cho báo cáo "Kế hoạch nhập hàng" (cột "Là kho
// HUB" tham khảo). Mirror NGUYÊN cấu trúc/bộ nút pages/NsoStoresPage.jsx.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

const EMPTY_EDIT_FORM = { maDiem: '', tenSieuThi: '' };

export default function HubStoresPage() {
  const [file, setFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [filterDiem, setFilterDiem] = useState('');
  const [rows, setRows] = useState([]);
  const [editForm, setEditForm] = useState(EMPTY_EDIT_FORM);
  const [editError, setEditError] = useState('');
  const [editResult, setEditResult] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [togglingActiveId, setTogglingActiveId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/hub-stores').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const visibleRows = filterDiem
    ? rows.filter(r => r.maDiem.toLowerCase().includes(filterDiem.trim().toLowerCase()))
    : rows;

  function startEdit(row) {
    setEditForm({ maDiem: row.maDiem, tenSieuThi: row.tenSieuThi || '' });
    setEditError('');
    setEditResult('');
  }

  function startAdd() {
    setEditForm(EMPTY_EDIT_FORM);
    setEditError('');
    setEditResult('');
  }

  async function submitEdit(e) {
    e.preventDefault();
    setEditError('');
    setEditResult('');
    if (!editForm.maDiem.trim()) return setEditError('Thiếu "Mã Điểm"');
    setSavingEdit(true);
    try {
      await api.put('/hub-stores/one', {
        maDiem: editForm.maDiem.trim(),
        tenSieuThi: editForm.tenSieuThi.trim() || null
      });
      setEditResult('✅ Đã lưu.');
      setEditForm(EMPTY_EDIT_FORM);
      reload();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setSavingEdit(false);
    }
  }

  async function toggleActive(row) {
    setTogglingActiveId(row.id);
    try {
      await api.put(`/hub-stores/${row.id}/active`, { isActive: !row.isActive });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingActiveId(null);
    }
  }

  async function removeRow(row) {
    if (!window.confirm(`Xoá siêu thị HUB "${row.maDiem}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/hub-stores/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} siêu thị HUB đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/hub-stores/${id}`);
        } catch (err) {
          const row = rows.find(r => r.id === id);
          failed.push(`${row?.maDiem || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} siêu thị — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  async function submitImport(e) {
    e.preventDefault();
    setError('');
    setImportResult(null);
    if (!file) return setError('Chọn file .xlsx trước');

    const formData = new FormData();
    formData.append('file', file);
    setImporting(true);
    try {
      const result = await api.post('/hub-stores/import', formData, true);
      setImportResult(result);
      setFile(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  async function downloadTemplate() {
    setError('');
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/hub-stores/template', 'mau-sieu-thi-hub.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function downloadExport() {
    setError('');
    setDownloadingExport(true);
    try {
      await api.downloadFile('/hub-stores/export', 'sieu-thi-hub.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  return (
    <div className="page">
      <h1>Siêu thị HUB</h1>
      <p>
        Khai danh sách mã Điểm đóng vai trò <strong>kho trung chuyển (HUB)</strong> — nhận hàng từ
        nhà cung cấp rồi điều chuyển nội bộ xuống các kho mini — dùng cho báo cáo "Kế hoạch nhập
        hàng" (cột "Là kho HUB" tham khảo). Mã Điểm KHÔNG có trong danh sách này (hoặc đang "Khoá")
        mặc định coi là kho mini thường.
      </p>
      <p>
        File .xlsx: dòng 1 header, cột bắt buộc <code>MaDiem</code> (đúng mã Điểm đã khai ở "Ánh
        xạ Điểm - STK_ID"). Cột tuỳ chọn <code>TenSieuThi</code>, chỉ để tham khảo/hiển thị.
      </p>
      {error && <p className="form-error">{error}</p>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập danh sách HUB'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>✅ Đã thêm mới {importResult.inserted}, cập nhật {importResult.updated} dòng.</p>
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}

      <h2>Siêu thị HUB đã khai</h2>
      <div className="inline-actions">
        <input placeholder="Lọc theo Mã Điểm" value={filterDiem} onChange={(e) => setFilterDiem(e.target.value)} />
        <button type="button" onClick={downloadExport} disabled={downloadingExport}>
          {downloadingExport ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>

      <DataTable
        columns={[
          { key: 'maDiem', label: 'Mã Điểm' },
          { key: 'tenSieuThi', label: 'Tên siêu thị' },
          { key: 'isActive', label: 'Trạng thái', render: (r) => (r.isActive ? 'Đang hoạt động' : 'Đang khoá') },
          { key: 'importedBy', label: 'Người nhập' },
          { key: 'importedAt', label: 'Lúc nhập', render: (r) => new Date(r.importedAt).toLocaleString('vi-VN') },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => startEdit(r)}>Sửa</button>{' '}
                <button type="button" onClick={() => toggleActive(r)} disabled={togglingActiveId === r.id}>
                  {togglingActiveId === r.id ? 'Đang xử lý...' : (r.isActive ? 'Khoá' : 'Kích hoạt')}
                </button>{' '}
                <button type="button" onClick={() => removeRow(r)} disabled={deletingId === r.id}>
                  {deletingId === r.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ]}
        rows={visibleRows}
        selection={selection}
      />

      {selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}

      <h2>Sửa / thêm 1 dòng</h2>
      <p>
        Dùng khi 1 siêu thị mới chuyển vai trò HUB — KHÔNG cần chuẩn bị lại cả file Excel. Bấm
        "Sửa" ở 1 dòng trên để tự điền sẵn, hoặc "Thêm dòng mới" cho form trống.
      </p>
      {editError && <p className="form-error">{editError}</p>}
      {editResult && <p className="form-success">{editResult}</p>}

      <form className="stacked-form" onSubmit={submitEdit}>
        <input
          placeholder="Mã Điểm — đúng mã đã khai ở Ánh xạ Điểm - STK_ID"
          value={editForm.maDiem}
          onChange={(e) => setEditForm({ ...editForm, maDiem: e.target.value })}
          required
        />
        <input
          placeholder="Tên siêu thị (tuỳ chọn)"
          value={editForm.tenSieuThi}
          onChange={(e) => setEditForm({ ...editForm, tenSieuThi: e.target.value })}
        />
        <div className="inline-actions">
          <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={startAdd}>Thêm dòng mới (form trống)</button>
        </div>
      </form>
    </div>
  );
}
