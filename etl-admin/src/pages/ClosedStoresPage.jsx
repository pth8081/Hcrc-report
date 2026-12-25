// pages/ClosedStoresPage.jsx — "Cửa hàng đóng cửa" (bản 14.71): khai theo MÃ KHO + ngày đóng cửa, dùng cho mọi báo
// cáo doanh thu (xem rp-server/lib/closedStores.js).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import DateInput from '../components/DateInput';
import { useRowSelection } from '../lib/useRowSelection';
import ImportFileForm, { ImportCounts, ImportNotes } from '../components/ImportFileForm';

const EMPTY_FORM = { maKho: '', tenCuaHang: '', loaiChuoi: '', ngayDongCua: '' };
const dateVN = (iso) => (iso || '').split('-').reverse().join('/');

function MappingStatus({ row }) {
  const { anhXa } = row;
  if (!anhXa) return <span className="form-error">Chưa có ở trang Ánh xạ: có doanh thu và bill bán lẻ, chưa có chỉ tiêu</span>;
  if (anhXa.isCurrent) return `${anhXa.maDiem} ${anhXa.tenSieuThi || ''}${anhXa.isActive ? '' : ' (đang khoá)'}`;
  return `${anhXa.maDiem}, mã kho cũ${anhXa.isActive ? ` (mã điểm nay là ${anhXa.tenSieuThi || 'siêu thị khác'})` : ' (đang khoá)'}`;
}

export default function ClosedStoresPage() {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [filterKho, setFilterKho] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null); // dòng đang sửa: không cho đổi mã kho, đổi là thành dòng khác
  const [formError, setFormError] = useState('');
  const [formResult, setFormResult] = useState('');
  const [formNotes, setFormNotes] = useState([]);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [togglingId, setTogglingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const selection = useRowSelection(row => row.id);

  function reload() {
    api.get('/closed-stores').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const keyword = filterKho.trim().toLowerCase();
  const visibleRows = rows.filter(r => `${r.maKho} ${r.tenCuaHang || ''} ${r.anhXa?.maDiem || ''}`.toLowerCase().includes(keyword));

  function openForm(row) {
    setEditing(row || null);
    setForm(row ? { maKho: row.maKho, tenCuaHang: row.tenCuaHang || '', loaiChuoi: row.loaiChuoi || '', ngayDongCua: row.ngayDongCua } : EMPTY_FORM);
    setFormError('');
    setFormResult('');
    setFormNotes([]);
  }

  async function save(e) {
    e.preventDefault();
    setFormError('');
    setFormResult('');
    setFormNotes([]);
    if (!form.ngayDongCua) { setFormError('Chưa chọn ngày đóng cửa'); return; }
    setSaving(true);
    try {
      const { updated, notes } = await api.put('/closed-stores/one', form);
      setForm(EMPTY_FORM);
      setEditing(null);
      setFormResult('✅ Đã lưu.');
      setFormNotes(!editing && updated.length ? [`Mã kho đã khai từ trước, vừa được ghi đè tên, chuỗi, ngày đóng: ${updated.join(', ')}`, ...notes] : notes);
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(row) {
    setTogglingId(row.id);
    try {
      await api.put(`/closed-stores/${row.id}/active`, { isActive: !row.isActive });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  }

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã kho "${row.maKho}" khỏi danh sách cửa hàng đóng cửa?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/closed-stores/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (!selection.selectedIds.size || !window.confirm(`Xoá ${selection.selectedIds.size} dòng đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/closed-stores/${id}`);
        } catch (err) {
          failed.push(`${rows.find(r => r.id === id)?.maKho || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} dòng: ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally {
      setBulkDeleting(false);
    }
  }

  async function download(path, fileName) {
    setError('');
    setDownloading(path);
    try {
      await api.downloadFile(`/closed-stores/${path}`, fileName);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading('');
    }
  }

  return (
    <div className="page">
      <h1>Cửa hàng đóng cửa</h1>
      <p>
        Khai các cửa hàng đã đóng cửa theo <strong>mã kho</strong>. Dùng cho mọi báo cáo doanh thu: tổng hợp doanh thu siêu
        thị, doanh thu cuối ngày, MTD theo kế hoạch, kinh doanh và khách hàng theo tuần, Top 5, doanh thu theo ngành hàng và
        theo mã hàng.
      </p>
      <ul>
        <li>Đến hết <strong>ngày đóng cửa</strong>, cửa hàng vẫn tính bình thường.</li>
        <li>Từ ngày hôm sau, báo cáo mặc định không tính cửa hàng này, kể cả doanh thu trước đó trong năm.</li>
        <li>Người xem chọn &quot;Gồm cửa hàng đã đóng cửa&quot; trên báo cáo thì cửa hàng hiện thành nhóm riêng và cộng vào tổng.</li>
        <li>Báo cáo tồn kho (trừ ASM) cũng bỏ cửa hàng này từ ngày hôm sau, không có ô chọn để hiện lại.</li>
        <li>Khai theo mã kho nên siêu thị mới dùng lại mã điểm cũ vẫn có số riêng.</li>
      </ul>
      <p>
        File .xlsx, dòng 1 là tiêu đề. Bắt buộc: <code>MaKho</code> (nhiều mã kho thì cách nhau bằng dấu phẩy, ví dụ
        12171,12172), <code>NgayDongCua</code> (dạng 15/05/2026). Tuỳ chọn:{' '}
        <code>TenCuaHang</code> (tên hiện trên báo cáo, nên khai khi mã điểm đã dùng lại cho siêu thị khác),{' '}
        <code>LoaiChuoi</code> (MART, MINIMART hoặc KHO; để trống thì lấy theo trang &quot;Ánh xạ Điểm - STK_ID&quot;).
      </p>
      {error && <p className="form-error">{error}</p>}

      <div className="inline-actions">
        <button type="button" onClick={() => download('template', 'mau-cua-hang-dong-cua.xlsx')} disabled={downloading === 'template'}>
          {downloading === 'template' ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <ImportFileForm
        url="/closed-stores/import"
        buttonText="Nhập danh sách"
        onResult={(result) => { setImportResult(result); if (result) reload(); }}
      />
      {importResult && (
        <div className="import-result">
          <ImportCounts result={importResult} />
          <ImportNotes title={`⚠️ ${importResult.rowErrors.length} dòng cần xem lại:`} items={importResult.rowErrors} />
          <ImportNotes title="Lưu ý:" items={importResult.notes} />
        </div>
      )}

      <h2>Cửa hàng đã khai</h2>
      <div className="inline-actions">
        <input placeholder="Lọc theo mã kho, tên, mã điểm" value={filterKho} onChange={(e) => setFilterKho(e.target.value)} />
        <button type="button" onClick={() => download('export', 'cua-hang-dong-cua.xlsx')} disabled={downloading === 'export'}>
          {downloading === 'export' ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>
      <DataTable
        columns={[
          { key: 'maKho', label: 'Mã kho' },
          { key: 'tenCuaHang', label: 'Tên cửa hàng', render: (r) => r.tenCuaHang || '(lấy theo trang Ánh xạ)' },
          { key: 'loaiChuoi', label: 'Chuỗi', render: (r) => r.loaiChuoi || '(theo Ánh xạ)' },
          { key: 'ngayDongCua', label: 'Ngày đóng cửa', render: (r) => dateVN(r.ngayDongCua) },
          { key: 'anhXa', label: 'Mã điểm (tự tìm)', render: (r) => <MappingStatus row={r} /> },
          { key: 'isActive', label: 'Trạng thái', render: (r) => (r.isActive ? 'Đang dùng' : 'Đang khoá') },
          { key: 'importedBy', label: 'Người khai' },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => openForm(r)}>Sửa</button>{' '}
                <button type="button" onClick={() => toggleActive(r)} disabled={togglingId === r.id}>
                  {togglingId === r.id ? 'Đang xử lý...' : (r.isActive ? 'Khoá' : 'Kích hoạt')}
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

      <h2>Sửa / thêm</h2>
      {formError && <p className="form-error">{formError}</p>}
      {formResult && <p className="form-success">{formResult}</p>}
      <ImportNotes title="Lưu ý:" items={formNotes} />
      <form className="stacked-form" onSubmit={save}>
        <label>
          Mã kho {!editing && '(nhiều mã kho thì cách nhau bằng dấu phẩy)'}
          <input value={form.maKho} onChange={(e) => setForm({ ...form, maKho: e.target.value })} placeholder="VD: 12171 hoặc 12171,12172" required readOnly={!!editing} title={editing ? 'Khai nhầm mã kho thì xoá dòng này rồi thêm dòng mới' : undefined} />
        </label>
        <label>
          Tên cửa hàng
          <input value={form.tenCuaHang} onChange={(e) => setForm({ ...form, tenCuaHang: e.target.value })} placeholder="Để trống thì lấy theo trang Ánh xạ" />
        </label>
        <label>
          Chuỗi
          <select value={form.loaiChuoi} onChange={(e) => setForm({ ...form, loaiChuoi: e.target.value })}>
            <option value="">Lấy theo trang Ánh xạ</option>
            <option value="MART">MART</option>
            <option value="MINIMART">MINIMART</option>
            <option value="KHO">KHO</option>
          </select>
        </label>
        <label>
          Ngày đóng cửa (ngày bán cuối cùng)
          <DateInput value={form.ngayDongCua} onChange={(e) => setForm({ ...form, ngayDongCua: e.target.value })} />
        </label>
        <div className="inline-actions">
          <button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={() => openForm(null)}>Thêm dòng mới (form trống)</button>
        </div>
      </form>
    </div>
  );
}
