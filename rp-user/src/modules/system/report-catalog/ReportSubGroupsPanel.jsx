// modules/system/report-catalog/ReportSubGroupsPanel.jsx — Tab "Nhóm con báo
// cáo" trong trang Biểu mẫu (bản 13.2, theo yêu cầu người dùng — trang "Báo
// cáo" đổi từ Tab + dropdown phẳng sang menu CÂY 3 cấp Nhóm lớn → Nhóm con →
// Báo cáo, xem rp-user/.../ReportsPage.jsx). Quản lý app.ReportCatalogSubGroups
// — tạo/đổi tên/sắp xếp/xoá nhóm con TRONG ĐÚNG 1 nhóm lớn (Kinh doanh/Vận
// hành/Mua hàng/MKT) đã chọn; gán từng báo cáo vào nhóm con làm ở tab "Báo
// cáo" bên cạnh (ô "Nhóm con" trong form Sửa báo cáo).
//
// Xoá 1 nhóm con KHÔNG xoá báo cáo bên trong — chỉ đưa báo cáo đó về lại
// trạng thái "lẻ" (ON DELETE SET NULL, xem rp-db/schema.sql) — an toàn,
// không mất dữ liệu báo cáo dù xoá nhầm.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import DataTable from '../../../components/DataTable';
import { useRowSelection } from '../../../lib/useRowSelection';
import Modal from '../../../components/Modal';

// REPORT_MENU_CODES — mirror ĐÚNG danh sách ở ReportCatalogPanel.jsx (4
// trang báo cáo hiện có) — nhóm con LUÔN thuộc 1 trong 4 trang này.
const REPORT_MENU_CODES = new Set(['reports-kinh-doanh', 'reports-van-hanh', 'reports-mua-hang', 'reports-adhoc']);

function emptyForm() {
  return { menuItemId: '', label: '', sortOrder: 0 };
}

export default function ReportSubGroupsPanel() {
  const [menuItems, setMenuItems] = useState([]);
  const [subGroups, setSubGroups] = useState([]);
  const [form, setForm] = useState(emptyForm());
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection();
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/system/menu-items').then(rows => setMenuItems(rows.filter(m => REPORT_MENU_CODES.has(m.Code)))).catch(err => setError(err.message));
    api.get('/system/report-catalog/subgroups').then(setSubGroups).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  function menuLabel(menuItemId) {
    return menuItems.find(m => m.Id === menuItemId)?.Label || `#${menuItemId}`;
  }

  async function createSubGroup(e) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      await api.post('/system/report-catalog/subgroups', { ...form, menuItemId: Number(form.menuItemId), sortOrder: Number(form.sortOrder) || 0 });
      setForm(emptyForm());
      reload();
    } catch (err) { setError(err.message); } finally { setCreating(false); }
  }

  async function saveEdit() {
    setError('');
    setSavingEdit(true);
    try {
      await api.put(`/system/report-catalog/subgroups/${editing.id}`, { label: editing.form.label, sortOrder: Number(editing.form.sortOrder) || 0 });
      setEditing(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  async function deleteSubGroup(sg) {
    const warn = sg.ReportCount > 0
      ? `Xoá nhóm con "${sg.Label}"? ${sg.ReportCount} báo cáo bên trong sẽ về lại trạng thái "lẻ" (không thuộc nhóm con nào), KHÔNG bị xoá.`
      : `Xoá nhóm con "${sg.Label}"?`;
    if (!confirm(warn)) return;
    setError('');
    setDeletingId(sg.Id);
    try {
      await api.del(`/system/report-catalog/subgroups/${sg.Id}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  // Mirror ĐÚNG mẫu xoá từng dòng độc lập (xem ReportCatalogPanel.jsx —
  // SỬA bản 12.16) — 1 dòng lỗi không chặn các dòng còn lại.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} nhóm con đã chọn? Báo cáo bên trong sẽ về lại trạng thái "lẻ", KHÔNG bị xoá.`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/system/report-catalog/subgroups/${id}`);
        } catch (err) {
          const sg = subGroups.find(x => x.Id === id);
          failed.push(`${sg?.Label || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} nhóm con — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  return (
    <div>
      <p className="hint">
        Nhóm con giúp cây menu ở trang "Báo cáo" đỡ dài khi 1 nhóm lớn có nhiều
        báo cáo (vd "Mua hàng"). Báo cáo CHƯA gán nhóm con vẫn hiện thẳng dưới
        nhóm lớn như trước đây — không bắt buộc mọi báo cáo phải có nhóm con.
        Gán báo cáo vào nhóm con ở ô "Nhóm con" trong form Sửa báo cáo (tab
        "Báo cáo" bên cạnh).
      </p>
      {error && <p className="form-error">{error}</p>}

      <form className="stacked-form" onSubmit={createSubGroup}>
        <select value={form.menuItemId} onChange={(e) => setForm({ ...form, menuItemId: e.target.value })} required>
          <option value="">— Trang báo cáo (nhóm lớn) —</option>
          {menuItems.map(m => <option key={m.Id} value={m.Id}>{m.Label}</option>)}
        </select>
        <input placeholder="Tên nhóm con (vd Giá & khuyến mại)" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required />
        <input type="number" placeholder="Thứ tự hiện (số nhỏ hiện trước, mặc định 0)" value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
        <button type="submit" disabled={creating}>{creating ? 'Đang tạo...' : 'Tạo nhóm con'}</button>
      </form>

      <DataTable
        columns={[
          { key: 'MenuItemId', label: 'Trang báo cáo', render: (r) => menuLabel(r.MenuItemId) },
          { key: 'Label', label: 'Tên nhóm con' },
          { key: 'SortOrder', label: 'Thứ tự' },
          { key: 'ReportCount', label: 'Số báo cáo' },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => setEditing({ id: r.Id, form: { label: r.Label, sortOrder: r.SortOrder } })}>Sửa</button>{' '}
                <button type="button" onClick={() => deleteSubGroup(r)} disabled={deletingId === r.Id}>
                  {deletingId === r.Id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ]}
        rows={subGroups}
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
            <h3>Sửa nhóm con</h3>
            <input placeholder="Tên nhóm con" value={editing.form.label} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, label: e.target.value } })} required />
            <input type="number" placeholder="Thứ tự hiện" value={editing.form.sortOrder} onChange={(e) => setEditing({ ...editing, form: { ...editing.form, sortOrder: e.target.value } })} />
            <p className="hint">Không đổi được "Trang báo cáo" của nhóm con đã tạo — muốn chuyển cả nhóm sang trang khác, tạo nhóm con mới rồi chuyển từng báo cáo qua (tab "Báo cáo").</p>
            <div className="modal-actions">
              <button type="button" onClick={saveEdit} disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Lưu'}</button>
              <button type="button" onClick={() => setEditing(null)}>Huỷ</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
