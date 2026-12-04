// pages/DiemStkMappingPage.jsx — Trang "Ánh xạ Điểm - STK_ID": gộp NHIỀU mã
// kho STK_ID thật (dwh.ReportFacts, domain doanh thu) về 1 mã "Điểm" (dùng
// NGUYÊN VẸN trong file chỉ tiêu LDTD/HCRC — không cần đổi gì file chỉ
// tiêu). 1 mã Điểm gộp NHIỀU kho, và tách riêng theo kỳ — MaStkCu/MaStkMoi
// (kho DÙNG TÍNH quá khứ/hiện tại) — vì mã kho có thể đổi theo thời gian dù
// mã Điểm không đổi (xem etl-db/schema.sql).
//
// BuId — dùng cho domain giaodich_chinhanh (nguồn TRANSHDR.BU_ID) — BU_ID
// KHÔNG PHẢI mã Điểm như hiểu nhầm trước đây, xem "quy tắc mã BU_ID và
// STK_ID.md" + VERSION.md. CHỈ 1 CỘT DUY NHẤT (KHÔNG tách cũ/mới như
// MaStkCu/MaStkMoi — BU_ID là mã Điểm, KHÔNG THAY ĐỔI theo thời gian).
// BẮT BUỘC điền tường minh (nhờ DBA xác nhận qua SQL thật) thì cột "Giao
// dịch" mới có dữ liệu cho mã Điểm đó — KHÔNG còn tự suy "+00" nữa (đã bỏ:
// hậu tố "00" chỉ đúng cho các mẫu đã kiểm tra, không phải quy tắc DSMART
// áp dụng chung, tự suy có rủi ro gộp sai dữ liệu vào nhầm mã Điểm).
//
// Đây là bảng ánh xạ DUY NHẤT cho domain doanhthu_chinhanh/giaodich_chinhanh
// từ khi bỏ tính năng "Ánh xạ mã chi nhánh" (etl.BranchCodeMap) — xem
// rp-server/lib/diemStkMapping.js, rp-server/lib/compositeReportRunner.js,
// etl/routes/admin/diemStkMapping.js.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

const EMPTY_EDIT_FORM = { maDiem: '', maStkCu: '', maStkMoi: '', tenSieuThi: '', buId: '', loaiChuoi: '', maQLKV: '', mien: '', vungQL: '' };

export default function DiemStkMappingPage() {
  const [file, setFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [conflicts, setConflicts] = useState([]);
  const [filterDiem, setFilterDiem] = useState('');
  const [rows, setRows] = useState([]);
  const [editForm, setEditForm] = useState(EMPTY_EDIT_FORM);
  const [editError, setEditError] = useState('');
  const [editConflicts, setEditConflicts] = useState([]);
  const [editResult, setEditResult] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [togglingActiveId, setTogglingActiveId] = useState(null);
  // Chọn nhiều + xoá hàng loạt (bản 8.62).
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/diem-stk-mapping').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const visibleRows = filterDiem
    ? rows.filter(r => r.maDiem.toLowerCase().includes(filterDiem.trim().toLowerCase()))
    : rows;

  function startEdit(row) {
    setEditForm({
      maDiem: row.maDiem,
      maStkCu: row.maStkCu.join(','),
      maStkMoi: row.maStkMoi.join(','),
      tenSieuThi: row.tenSieuThi || '',
      buId: row.buId || '',
      loaiChuoi: row.loaiChuoi || '',
      maQLKV: row.maQLKV || '',
      mien: row.mien || '',
      vungQL: row.vungQL || ''
    });
    setEditError('');
    setEditConflicts([]);
    setEditResult('');
  }

  function startAdd() {
    setEditForm(EMPTY_EDIT_FORM);
    setEditError('');
    setEditConflicts([]);
    setEditResult('');
  }

  async function submitEdit(e) {
    e.preventDefault();
    setEditError('');
    setEditConflicts([]);
    setEditResult('');
    if (!editForm.maDiem.trim()) return setEditError('Thiếu "Mã Điểm"');
    setSavingEdit(true);
    try {
      await api.put('/diem-stk-mapping/one', {
        maDiem: editForm.maDiem.trim(),
        maStkCu: editForm.maStkCu.split(',').map(s => s.trim()).filter(Boolean),
        maStkMoi: editForm.maStkMoi.split(',').map(s => s.trim()).filter(Boolean),
        tenSieuThi: editForm.tenSieuThi.trim() || null,
        buId: editForm.buId.trim() || null,
        loaiChuoi: editForm.loaiChuoi || null,
        maQLKV: editForm.maQLKV.trim() || null,
        mien: editForm.mien.trim() || null,
        vungQL: editForm.vungQL.trim() || null
      });
      setEditResult('✅ Đã lưu.');
      setEditForm(EMPTY_EDIT_FORM);
      reload();
    } catch (err) {
      setEditError(err.message);
      setEditConflicts(err.data?.conflicts || []);
    } finally {
      setSavingEdit(false);
    }
  }

  // Khoá/Kích hoạt (theo yêu cầu người dùng) — KHÔNG xoá dữ liệu, chỉ bật
  // tắt IsActive. Dòng đang khoá bị rp-server bỏ qua hẳn (coi như không có
  // trong bảng ánh xạ, hiệu ứng với báo cáo y hệt xoá), nhưng vẫn giữ
  // nguyên cấu hình ở đây để bấm "Kích hoạt" dùng lại ngay, không cần khai
  // lại từ đầu.
  async function toggleActive(row) {
    setTogglingActiveId(row.id);
    try {
      await api.put(`/diem-stk-mapping/${row.id}/active`, { isActive: !row.isActive });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingActiveId(null);
    }
  }

  async function removeRow(row) {
    if (!window.confirm(`Xoá ánh xạ mã Điểm "${row.maDiem}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/diem-stk-mapping/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  // SỬA bản 12.16 — ĐÚNG lớp lỗi đã gặp + sửa ở bản 8.80 (DataSourcesPage.jsx/
  // SyncJobsPage.jsx): vòng lặp TRƯỚC ĐÂY dừng NGAY khi gặp 1 dòng lỗi,
  // khiến MỌI dòng SAU không được thử xoá — đúng triệu chứng "chọn nhiều,
  // ấn xoá không ăn thua". Xoá TỪNG DÒNG ĐỘC LẬP.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} ánh xạ đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/diem-stk-mapping/${id}`);
        } catch (err) {
          const row = rows.find(r => r.id === id);
          failed.push(`${row?.maDiem || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} ánh xạ — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  async function submitImport(e) {
    e.preventDefault();
    setError('');
    setConflicts([]);
    setImportResult(null);
    if (!file) return setError('Chọn file .xlsx trước');

    const formData = new FormData();
    formData.append('file', file);
    setImporting(true);
    try {
      const result = await api.post('/diem-stk-mapping/import', formData, true);
      setImportResult(result);
      setFile(null);
      reload();
    } catch (err) {
      setError(err.message);
      setConflicts(err.data?.conflicts || []);
    } finally {
      setImporting(false);
    }
  }

  async function downloadTemplate() {
    setError('');
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/diem-stk-mapping/template', 'mau-anh-xa-diem-stk.xlsx');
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
      await api.downloadFile('/diem-stk-mapping/export', 'anh-xa-diem-stk.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  return (
    <div className="page">
      <h1>Ánh xạ Điểm - STK_ID</h1>
      <p>
        Dùng khi mã "Điểm" (BU_ID) trong file chỉ tiêu Lãnh đạo Tập đoàn/HCRC KHÔNG khớp trực
        tiếp mã kho <code>STK_ID</code> thật đang dùng trong dữ liệu thực đạt (1 mã Điểm có thể
        gộp NHIỀU kho — kho là khái niệm ẢO trong phần mềm, không phải vật lý, 1 siêu thị vẫn chỉ
        có 1 diện tích). Khai ở đây mã Điểm ứng với những kho STK_ID nào — báo cáo composite sẽ tự
        CỘNG DỒN doanh thu/giao dịch của các kho đó về đúng 1 dòng theo mã Điểm, ghép đúng với chỉ
        tiêu (chỉ tiêu vẫn giữ nguyên mã Điểm như file gốc, không cần đổi gì).
      </p>
      <p>
        File .xlsx: dòng 1 header, cột bắt buộc <code>MaDiem</code>. Cột tuỳ chọn:{' '}
        <code>MaStkCu</code> (danh sách kho dùng tính <strong>cùng kỳ năm trước</strong>),{' '}
        <code>MaStkMoi</code> (danh sách kho dùng tính <strong>hiện tại</strong>) — NHIỀU mã cách
        nhau bằng dấu phẩy, không dấu cách, để trống nếu kỳ đó không áp dụng (vd siêu thị mới mở
        chưa có kho cũ). <code>TenSieuThi</code> tuỳ chọn, hiện trực tiếp trên báo cáo.
      </p>
      <p>
        <code>BuId</code> — dùng cho cột "Giao dịch" (nguồn khác hẳn cột Doanh thu). CHỈ 1 CỘT DUY
        NHẤT — BU_ID là mã Điểm, KHÔNG THAY ĐỔI theo thời gian (không tách kỳ cũ/mới như
        MaStkCu/MaStkMoi). <strong>BẮT BUỘC điền tường minh</strong> để mã Điểm đó có dữ liệu ở cột
        "Giao dịch" — hệ thống KHÔNG tự suy đoán (để trống = mã Điểm đó KHÔNG hiện dữ liệu Giao
        dịch, an toàn hơn đoán sai). Nhờ DBA chạy SQL đối chiếu <code>TRANSHDR.BU_ID</code> qua
        <code>STRANS</code> (giống cách xác định MaStkCu/MaStkMoi) rồi điền đúng giá trị thật. Bấm{' '}
        <strong>Tải file mẫu</strong> để lấy file đúng khuôn cột, hoặc <strong>Xuất tất cả (Excel)</strong>{' '}
        để tải về đúng TOÀN BỘ dữ liệu đang lưu (không theo ô lọc bên dưới).
      </p>
      <p>
        <code>LoaiChuoi</code> (tuỳ chọn) — khai <strong>MART</strong> hoặc <strong>MINIMART</strong> để
        báo cáo "Báo cáo nhanh doanh thu" nhóm đúng dòng Tổng cộng MART/MINIMART riêng — GHI ĐÈ giá trị
        tự động lấy từ <code>STOCK.TYPE</code> (DSMART16) khi đã khai. Để trống thì dùng nguyên giá trị
        tự động như trước. Khai <strong>KHO</strong> (bản 10.99) cho mã Điểm nào là KHO HÀNG (không
        phải điểm bán lẻ) — file Excel xuất theo tháng của "Báo cáo tổng hợp doanh thu siêu thị"
        (nút "Xuất Excel theo tháng") sẽ tự tách thêm 1 nhóm "CHUỖI KHO" + dòng "TỔNG KHO" riêng,
        giống hệt cách đã tách MART/MINIMART.
      </p>
      <p>
        <code>MaQLKV</code> (tuỳ chọn) — mã quản lý khu vực, admin tự khai, dùng cho báo cáo doanh
        thu cuối ngày tổng hợp theo khu vực. Để trống nếu mã Điểm chưa gán khu vực.
      </p>
      <p>
        <code>Mien</code>/<code>VungQL</code> (tuỳ chọn, bản 11.24) — "Miền" (vd Miền Bắc/Miền
        Nam) và tên người quản lý vùng (vd "Chị Thạch"), admin tự khai, dùng cho "Báo cáo kinh
        doanh theo tuần"/"Báo cáo khách hàng theo tuần" (đội MKT). Để trống nếu chưa gán.
      </p>
      <p>
        <strong>Ràng buộc quan trọng</strong>: 1 mã STK_ID chỉ được thuộc ĐÚNG 1 mã Điểm — hệ
        thống tự kiểm tra, phát hiện trùng (kể cả trùng với dữ liệu đã lưu của mã Điểm khác) sẽ
        <strong> HUỶ TOÀN BỘ lượt nhập</strong>, không lưu dòng nào, để tránh cộng trùng doanh thu.
      </p>
      <p>
        Nút <strong>"Khoá"</strong>/<strong>"Kích hoạt"</strong> — dùng khi mã Điểm đã khai cấu
        hình xong nhưng CHƯA muốn hiện trong báo cáo (vd khai trước cho siêu thị sắp mở): bấm
        "Khoá" để báo cáo coi như KHÔNG CÓ dòng ánh xạ này (giống hệt bấm "Xoá"), nhưng cấu hình
        (MaStkCu/MaStkMoi/BuId/...) vẫn được GIỮ NGUYÊN ở đây — bấm "Kích hoạt" là có lại ngay,
        không cần khai lại từ đầu như khi lỡ bấm "Xoá".
      </p>
      {error && (
        <div className="form-error">
          <p>{error}</p>
          {conflicts.length > 0 && <ul>{conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>}
        </div>
      )}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file ánh xạ'}</button>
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

      <h2>Ánh xạ đã khai</h2>
      <div className="inline-actions">
        <input placeholder="Lọc theo Mã Điểm" value={filterDiem} onChange={(e) => setFilterDiem(e.target.value)} />
        <button type="button" onClick={downloadExport} disabled={downloadingExport}>
          {downloadingExport ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>

      <DataTable
        columns={[
          { key: 'maDiem', label: 'Mã Điểm' },
          { key: 'maStkCu', label: 'STK_ID (kỳ cũ)', render: (r) => r.maStkCu.join(', ') || '—' },
          { key: 'maStkMoi', label: 'STK_ID (kỳ mới)', render: (r) => r.maStkMoi.join(', ') || '—' },
          { key: 'tenSieuThi', label: 'Tên siêu thị' },
          { key: 'buId', label: 'BU_ID', render: (r) => r.buId || '(chưa khai — Giao dịch trống)' },
          { key: 'loaiChuoi', label: 'Loại chuỗi', render: (r) => r.loaiChuoi || '(tự động theo STOCK.TYPE)' },
          { key: 'maQLKV', label: 'Mã QLKV', render: (r) => r.maQLKV || '—' },
          { key: 'mien', label: 'Miền', render: (r) => r.mien || '—' },
          { key: 'vungQL', label: 'Vùng QL', render: (r) => r.vungQL || '—' },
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
        Dùng khi 1 mã Điểm đổi giữa chừng — KHÔNG cần chuẩn bị lại cả file Excel. Bấm "Sửa" ở 1
        dòng trên để tự điền sẵn, hoặc "Thêm dòng mới" cho form trống.
      </p>
      {editError && (
        <div className="form-error">
          <p>{editError}</p>
          {editConflicts.length > 0 && <ul>{editConflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>}
        </div>
      )}
      {editResult && <p className="form-success">{editResult}</p>}

      <form className="stacked-form" onSubmit={submitEdit}>
        <input
          placeholder="Mã Điểm — đúng mã dùng trong file chỉ tiêu"
          value={editForm.maDiem}
          onChange={(e) => setEditForm({ ...editForm, maDiem: e.target.value })}
          required
        />
        <input
          placeholder="Mã STK_ID kỳ CŨ (cùng kỳ năm trước) — nhiều mã cách nhau dấu phẩy, để trống nếu không có"
          value={editForm.maStkCu}
          onChange={(e) => setEditForm({ ...editForm, maStkCu: e.target.value })}
        />
        <input
          placeholder="Mã STK_ID kỳ MỚI (hiện tại) — nhiều mã cách nhau dấu phẩy, để trống nếu không còn"
          value={editForm.maStkMoi}
          onChange={(e) => setEditForm({ ...editForm, maStkMoi: e.target.value })}
        />
        <input
          placeholder="Tên siêu thị (tuỳ chọn)"
          value={editForm.tenSieuThi}
          onChange={(e) => setEditForm({ ...editForm, tenSieuThi: e.target.value })}
        />
        <input
          placeholder="BU_ID (dùng cho cột Giao dịch) — BẮT BUỘC điền để có dữ liệu, để trống = Giao dịch trống"
          value={editForm.buId}
          onChange={(e) => setEditForm({ ...editForm, buId: e.target.value })}
        />
        <select
          value={editForm.loaiChuoi}
          onChange={(e) => setEditForm({ ...editForm, loaiChuoi: e.target.value })}
        >
          <option value="">Loại chuỗi — để trống (tự động theo STOCK.TYPE)</option>
          <option value="MART">MART</option>
          <option value="MINIMART">MINIMART</option>
          <option value="KHO">KHO</option>
        </select>
        <input
          placeholder="Mã QLKV (mã quản lý khu vực, tuỳ chọn)"
          value={editForm.maQLKV}
          onChange={(e) => setEditForm({ ...editForm, maQLKV: e.target.value })}
        />
        <input
          placeholder="Miền (vd Miền Bắc/Miền Nam, tuỳ chọn)"
          value={editForm.mien}
          onChange={(e) => setEditForm({ ...editForm, mien: e.target.value })}
        />
        <input
          placeholder="Vùng QL (tên người quản lý vùng, tuỳ chọn)"
          value={editForm.vungQL}
          onChange={(e) => setEditForm({ ...editForm, vungQL: e.target.value })}
        />
        <div className="inline-actions">
          <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={startAdd}>Thêm dòng mới (form trống)</button>
        </div>
      </form>
    </div>
  );
}
