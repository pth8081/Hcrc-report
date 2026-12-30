// pages/CustomerTiersPage.jsx — Trang "Hạng khách hàng": danh sách hạng
// phân khúc khách hàng DO ADMIN TỰ ĐỊNH NGHĨA (tên + ngưỡng Doanh số/Số
// bill) — phục vụ báo cáo "Chân dung khách hàng" (menu "Báo cáo MKT", runner/
// đăng ký báo cáo làm ở lần khác). Mỗi hạng ĐANG BẬT tự thành 1 sheet
// "Hạng - <Tên>" trong báo cáo đó — trang này CHỈ quản lý danh sách, không
// biết gì về báo cáo/sheet. Mirror cấu trúc bảng phẳng + Modal thêm/sửa của
// pages/DataSourcesPage.jsx, ĐƠN GIẢN HƠN NHIỀU — không có import/export
// Excel, không có "Nhân bản" (không áp dụng — mỗi hạng độc lập, không có
// trường bí mật nào cần tránh gõ lại).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import Modal from '../components/Modal';

const EMPTY_FORM = { name: '', doanhSoMin: '', doanhSoMax: '', soBillMin: '', soBillMax: '', kenh: '', sortOrder: 0 };

// KENH_LABEL (bản 12.35, theo yêu cầu người dùng — thêm điều kiện lọc Hạng
// theo "Dùng App"/"Chỉ dùng thẻ"; bản 12.51 thêm "Khách vãng lai" — xem
// etl/routes/admin/customerTiers.js).
const KENH_LABEL = { App: 'Dùng App', The: 'Chỉ dùng thẻ', VangLai: 'Khách vãng lai' };

function formatMoney(v) {
  return v === null || v === undefined ? '—' : Number(v).toLocaleString('vi-VN');
}

// describeThreshold — "từ"/"đến" (BAO GỒM đúng giá trị biên, SỬA bản 12.35
// theo yêu cầu người dùng: trước đây hiện ">"/"<" khiến người dùng hiểu
// NHẦM là "lớn hơn/nhỏ hơn NGHIÊM NGẶT", trong khi logic khớp Hạng thật
// (rp-server/lib/customerProfileRunner.js:matchesTier()) LUÔN BAO GỒM
// đúng giá trị biên — chỉ sửa CHỮ hiển thị, không đổi logic khớp).
function describeThreshold(min, max, unit) {
  if (min === null && max === null) return '—';
  if (min !== null && max !== null) return `${formatMoney(min)} – ${formatMoney(max)}${unit}`;
  if (min !== null) return `Từ ${formatMoney(min)}${unit}`;
  return `Đến ${formatMoney(max)}${unit}`;
}

export default function CustomerTiersPage() {
  const { canEdit } = useAuth();
  const isAdmin = canEdit('customer-tiers');
  const [tiers, setTiers] = useState([]);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false); // form thêm mới đang mở (EMPTY_FORM) hay không
  const [addForm, setAddForm] = useState(EMPTY_FORM);
  const [savingAdd, setSavingAdd] = useState(false);
  const [editing, setEditing] = useState(null); // { ...tier dạng form } đang sửa, hoặc null
  const [savingEdit, setSavingEdit] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/customer-tiers').then(setTiers).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  function toFormValues(tier) {
    return {
      name: tier.name,
      doanhSoMin: tier.doanhSoMin ?? '', doanhSoMax: tier.doanhSoMax ?? '',
      soBillMin: tier.soBillMin ?? '', soBillMax: tier.soBillMax ?? '',
      kenh: tier.kenh ?? '',
      sortOrder: tier.sortOrder ?? 0
    };
  }

  function toBody(form) {
    return {
      name: form.name.trim(),
      doanhSoMin: form.doanhSoMin === '' ? null : Number(form.doanhSoMin),
      doanhSoMax: form.doanhSoMax === '' ? null : Number(form.doanhSoMax),
      soBillMin: form.soBillMin === '' ? null : Number(form.soBillMin),
      soBillMax: form.soBillMax === '' ? null : Number(form.soBillMax),
      kenh: form.kenh === '' ? null : form.kenh,
      sortOrder: form.sortOrder === '' ? 0 : Number(form.sortOrder)
    };
  }

  async function submitAdd(e) {
    e.preventDefault();
    setError('');
    setSavingAdd(true);
    try {
      await api.post('/customer-tiers', toBody(addForm));
      setAdding(false);
      setAddForm(EMPTY_FORM);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingAdd(false); }
  }

  async function submitEdit(e) {
    e.preventDefault();
    setError('');
    setSavingEdit(true);
    try {
      await api.put(`/customer-tiers/${editing.id}`, toBody(editing));
      setEditing(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  async function toggleActive(tier) {
    setTogglingId(tier.id);
    try {
      await api.put(`/customer-tiers/${tier.id}/status`, { isActive: !tier.isActive });
      reload();
    } catch (err) { setError(err.message); } finally { setTogglingId(null); }
  }

  async function removeRow(tier) {
    if (!window.confirm(`Xoá hạng khách hàng "${tier.name}"?`)) return;
    setDeletingId(tier.id);
    try {
      await api.del(`/customer-tiers/${tier.id}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} hạng khách hàng đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/customer-tiers/${id}`);
        } catch (err) {
          const t = tiers.find(x => x.id === id);
          failed.push(`${t?.name || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} hạng — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  return (
    <div className="page">
      <h1>Hạng khách hàng</h1>
      <p>
        Danh sách hạng phân khúc khách hàng dùng cho báo cáo <strong>"Chân dung khách hàng"</strong>{' '}
        (menu "Báo cáo MKT") — mỗi hạng <strong>đang bật</strong> tự thành 1 sheet riêng ("Hạng -
        &lt;Tên&gt;") trong báo cáo đó. Đặt tên tuỳ ý (vd "VIP", "Thân thiết", "Tiềm năng") và khai
        ít nhất 1 trong 3 điều kiện: Doanh số, Số bill giao dịch trong kỳ báo cáo, và/hoặc Kênh
        (Dùng App/Chỉ dùng thẻ/Khách vãng lai) — để trống 1 ô trong cặp từ/đến nghĩa là không giới
        hạn phía đó (ô "từ"/"đến" BAO GỒM đúng giá trị bạn nhập, vd "từ 3.000.000" vẫn khớp khách
        hàng có đúng 3.000.000). Riêng Kênh <strong>"Khách vãng lai"</strong> cho ra 1 sheet KHÁC
        HẲN cấu trúc (mỗi dòng là <strong>1 bill</strong>, không gộp theo khách hàng — khách vãng
        lai không có mã thẻ để gộp) — điều kiện "Số bill" KHÔNG áp dụng cho loại Hạng này.
      </p>
      {error && <p className="form-error">{error}</p>}

      {isAdmin && (
        <div className="inline-actions">
          <button type="button" onClick={() => { setAdding(true); setAddForm(EMPTY_FORM); }}>+ Thêm hạng mới</button>
        </div>
      )}

      {isAdmin && selection.selectedIds.size > 0 && (
        <div className="inline-actions bulk-bar">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} hạng đã chọn`}
          </button>
        </div>
      )}
      <DataTable
        columns={[
          { key: 'name', label: 'Tên hạng' },
          { key: 'doanhSo', label: 'Doanh số', render: (t) => describeThreshold(t.doanhSoMin, t.doanhSoMax, 'đ') },
          {
            // "Không áp dụng" cho Kenh='VangLai' (bản 12.51) — KHÔNG hiện
            // "—" (dễ hiểu nhầm là "chưa đặt" thay vì "loại Hạng này vốn
            // không dùng điều kiện Số bill", xem runCustomerProfileVangLaiTier() ở
            // rp-server/lib/customerProfileRunner.js).
            key: 'soBill', label: 'Số bill',
            render: (t) => (t.kenh === 'VangLai' ? 'Không áp dụng' : describeThreshold(t.soBillMin, t.soBillMax, ''))
          },
          { key: 'kenh', label: 'Kênh', render: (t) => KENH_LABEL[t.kenh] || '—' },
          { key: 'sortOrder', label: 'Thứ tự' },
          { key: 'isActive', label: 'Trạng thái', render: (t) => (t.isActive ? 'Đang bật' : 'Đang tắt') },
          isAdmin && {
            key: 'actions', label: '', render: (t) => (
              <>
                <button type="button" onClick={() => setEditing({ id: t.id, ...toFormValues(t) })}>Sửa</button>{' '}
                <button type="button" onClick={() => toggleActive(t)} disabled={togglingId === t.id}>
                  {togglingId === t.id ? 'Đang xử lý...' : (t.isActive ? 'Tắt' : 'Bật')}
                </button>{' '}
                <button type="button" onClick={() => removeRow(t)} disabled={deletingId === t.id}>
                  {deletingId === t.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ].filter(Boolean)}
        rows={tiers}
        selection={isAdmin ? selection : null}
      />

      {adding && (
        <Modal>
          <div className="modal-body">
            <h3>Thêm hạng khách hàng mới</h3>
            <form className="stacked-form" onSubmit={submitAdd}>
              <input placeholder="Tên hạng (vd VIP)" value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} required autoFocus />
              <input placeholder="Doanh số từ (đ, để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={addForm.doanhSoMin} onChange={(e) => setAddForm({ ...addForm, doanhSoMin: e.target.value })} />
              <input placeholder="Doanh số đến (đ, để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={addForm.doanhSoMax} onChange={(e) => setAddForm({ ...addForm, doanhSoMax: e.target.value })} />
              <input placeholder="Số bill từ (để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={addForm.soBillMin} onChange={(e) => setAddForm({ ...addForm, soBillMin: e.target.value })} disabled={addForm.kenh === 'VangLai'} />
              <input placeholder="Số bill đến (để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={addForm.soBillMax} onChange={(e) => setAddForm({ ...addForm, soBillMax: e.target.value })} disabled={addForm.kenh === 'VangLai'} />
              {/* Kenh='VangLai' (bản 12.51) — 2 ô Số bill ở trên KHOÁ + ghi chú
                  rõ lý do (xem runCustomerProfileVangLaiTier()/chú thích dwh/schema.sql) —
                  KHÔNG chỉ ẩn lặng lẽ, tránh người dùng tưởng nhầm bị lỗi. */}
              {addForm.kenh === 'VangLai' && (
                <p className="field-hint">
                  Không áp dụng "Số bill" khi Kênh = Khách vãng lai — mỗi dòng báo cáo là 1 bill,
                  không gộp theo khách hàng (khách vãng lai không có mã thẻ).
                </p>
              )}
              <select value={addForm.kenh} onChange={(e) => setAddForm({ ...addForm, kenh: e.target.value })}>
                <option value="">Kênh: không giới hạn</option>
                <option value="App">Chỉ khách Dùng App</option>
                <option value="The">Chỉ khách dùng thẻ (không qua App)</option>
                <option value="VangLai">Khách vãng lai (không có mã thẻ)</option>
              </select>
              <input placeholder="Thứ tự hiển thị (số nhỏ hơn hiện trước)" type="number" value={addForm.sortOrder} onChange={(e) => setAddForm({ ...addForm, sortOrder: e.target.value })} />
              <div className="inline-actions">
                <button type="submit" disabled={savingAdd}>{savingAdd ? 'Đang lưu...' : 'Tạo hạng'}</button>
                <button type="button" onClick={() => setAdding(false)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa hạng "{editing.name}"</h3>
            <form className="stacked-form" onSubmit={submitEdit}>
              <input placeholder="Tên hạng" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required />
              <input placeholder="Doanh số từ (đ, để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={editing.doanhSoMin} onChange={(e) => setEditing({ ...editing, doanhSoMin: e.target.value })} />
              <input placeholder="Doanh số đến (đ, để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={editing.doanhSoMax} onChange={(e) => setEditing({ ...editing, doanhSoMax: e.target.value })} />
              <input placeholder="Số bill từ (để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={editing.soBillMin} onChange={(e) => setEditing({ ...editing, soBillMin: e.target.value })} disabled={editing.kenh === 'VangLai'} />
              <input placeholder="Số bill đến (để trống = không giới hạn, BAO GỒM đúng giá trị)" type="number" value={editing.soBillMax} onChange={(e) => setEditing({ ...editing, soBillMax: e.target.value })} disabled={editing.kenh === 'VangLai'} />
              {editing.kenh === 'VangLai' && (
                <p className="field-hint">
                  Không áp dụng "Số bill" khi Kênh = Khách vãng lai — mỗi dòng báo cáo là 1 bill,
                  không gộp theo khách hàng (khách vãng lai không có mã thẻ).
                </p>
              )}
              <select value={editing.kenh} onChange={(e) => setEditing({ ...editing, kenh: e.target.value })}>
                <option value="">Kênh: không giới hạn</option>
                <option value="App">Chỉ khách Dùng App</option>
                <option value="The">Chỉ khách dùng thẻ (không qua App)</option>
                <option value="VangLai">Khách vãng lai (không có mã thẻ)</option>
              </select>
              <input placeholder="Thứ tự hiển thị (số nhỏ hơn hiện trước)" type="number" value={editing.sortOrder} onChange={(e) => setEditing({ ...editing, sortOrder: e.target.value })} />
              <div className="inline-actions">
                <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Cập nhật'}</button>
                <button type="button" onClick={() => setEditing(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
