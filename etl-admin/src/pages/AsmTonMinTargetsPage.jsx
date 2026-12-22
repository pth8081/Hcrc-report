// pages/AsmTonMinTargetsPage.jsx — Trang "Tồn min ASM": danh sách Tồn min
// TOÀN HỆ THỐNG do admin tự khai/upload theo từng cặp (Mã điểm, Mã hàng) —
// mirror ĐÚNG StockAlertThresholdsPage.jsx nhưng phục vụ báo cáo "ASM"
// (rp-server, SourceType='asm') — báo cáo đó liệt kê HẾT mọi dòng đã khai
// (KHÔNG lọc ẩn như "Cảnh báo hàng tồn"), tô màu cảnh báo theo CẢ Tồn min
// LẪN Trạng thái mã hàng (SKU_DEF.STATUS) — xem bc-asm.md.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

export default function AsmTonMinTargetsPage() {
  const [file, setFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [filterMaHang, setFilterMaHang] = useState('');
  const [rows, setRows] = useState([]);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  // nhomRows (bản mới, 19/12/2026, sheet "Recap 2") — CHỈ xem/xoá ở trang
  // admin (sửa/thêm mới qua upload file — xem khối "Nhóm ngành hàng" bên
  // dưới).
  const [nhomRows, setNhomRows] = useState([]);
  const [deletingNhomId, setDeletingNhomId] = useState(null);
  const nhomSelection = useRowSelection(row => row.id);
  const [bulkDeletingNhom, setBulkDeletingNhom] = useState(false);

  function reload() {
    api.get('/asm-ton-min-targets').then(setRows).catch(err => setError(err.message));
    api.get('/asm-ton-min-targets/nhom-nganh-hang').then(setNhomRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  async function removeNhomRow(row) {
    if (!window.confirm(`Xoá Nhóm ngành hàng "${row.maNganhHang}" tại "${row.maDiem}"?`)) return;
    setDeletingNhomId(row.id);
    try {
      await api.del(`/asm-ton-min-targets/nhom-nganh-hang/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingNhomId(null);
    }
  }

  async function deleteSelectedNhom() {
    if (nhomSelection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${nhomSelection.selectedIds.size} dòng Nhóm ngành hàng đã chọn?`)) return;
    setBulkDeletingNhom(true);
    const failed = [];
    try {
      for (const id of nhomSelection.selectedIds) {
        try {
          await api.del(`/asm-ton-min-targets/nhom-nganh-hang/${id}`);
        } catch (err) {
          const row = nhomRows.find(r => r.id === id);
          failed.push(`${row ? `${row.maDiem}/${row.maNganhHang}` : id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} dòng — ${failed.join('; ')}` : '');
      nhomSelection.clear();
      reload();
    } finally { setBulkDeletingNhom(false); }
  }

  const visibleRows = rows.filter(r => !filterMaHang || r.maHang.toLowerCase().includes(filterMaHang.trim().toLowerCase()));

  async function removeRow(row) {
    if (!window.confirm(`Xoá Tồn min ASM mã hàng "${row.maHang}" tại "${row.maDiem}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/asm-ton-min-targets/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} dòng Tồn min ASM đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/asm-ton-min-targets/${id}`);
        } catch (err) {
          const row = rows.find(r => r.id === id);
          failed.push(`${row?.maHang || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} dòng — ${failed.join('; ')}` : '');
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
      const result = await api.post('/asm-ton-min-targets/import', formData, true);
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
      await api.downloadFile('/asm-ton-min-targets/template', 'mau-ton-min-asm.xlsx');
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
      await api.downloadFile('/asm-ton-min-targets/export', 'ton-min-asm.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  return (
    <div className="page">
      <h1>Tồn min ASM</h1>
      <p>
        Khai Tồn min (ngưỡng tồn kho tối thiểu) RIÊNG cho từng cặp (Mã điểm, Mã hàng) — dùng cho
        báo cáo <strong>"ASM"</strong> (toàn hệ thống). Báo cáo liệt kê HẾT mọi dòng đã khai ở đây
        (không ẩn dòng nào), tô màu: <strong style={{ color: '#c77b2c' }}>CAM</strong> — Tồn hiện tại
        dưới Tồn min; <strong style={{ color: '#2e7d32' }}>XANH LÁ</strong> — mã hàng KHÁC trạng thái
        "Hoạt động" (bị khoá mua/bán); <strong style={{ color: '#c62828' }}>ĐỎ</strong> — cả 2 cùng đúng.
      </p>
      <p>
        File .xlsx — sheet <code>Ton min ASM</code>: cột bắt buộc <code>MaDiem</code> (Mã siêu thị,
        khớp "Ánh xạ Điểm - STK_ID" — báo cáo tự tra ra Tên siêu thị, KHÔNG được là Kho — ASM chỉ áp
        dụng Mart/Minimart), <code>MaHang</code> (mã hàng), <code>TonMin</code> (số — Tồn hiện tại
        &lt; số này sẽ bị cảnh báo); cột tuỳ chọn <code>TenChungTPTS</code> (tên nhóm sản phẩm theo
        file Tên chung TPTS — hệ thống KHÔNG tự tra được, phải gõ tay, để trống cũng được),{' '}
        <code>DS2026DuKien</code> (số — doanh số DỰ KIẾN của đúng mã này tại đúng siêu thị này, dùng
        cho sheet "Recap 2" của báo cáo ASM — để trống = mã đó không tính vào các cột doanh số/
        Pareto 80% của Recap 2), <code>LaMaCore</code> (1/Có/X = mã Core, 0 = không — cũng
        chỉ dùng cho Recap 2). Ô nào để trống, hoặc file không có cột này, thì lúc nhập hệ thống tự
        tra "Danh sách hàng Core" của đúng siêu thị và điền giúp. Muốn mã KHÔNG phải Core thì gõ 0 (file xuất trước bản 14.61 ghi
        sẵn số 0: xoá trắng cột này để hệ thống tự tra). Khi
        "Danh sách hàng Core" thay đổi, nhập lại file này để cập nhật.
      </p>
      <p>
        <strong>Sheet MỚI</strong> <code>Nhom nganh hang</code> (tuỳ chọn, có thể để trống nếu chưa
        cần dùng Recap 2) — mỗi dòng gán <strong>"Nhóm lớn"</strong> (vd "Tươi sống"/"FMCG", tự đặt
        tên tuỳ ý) cho 1 <code>MaNganhHang</code> TẠI 1 <code>MaDiem</code> cụ thể (1 ngành hàng CÓ
        THỂ xếp nhóm khác nhau tuỳ siêu thị) — Recap 2 dùng nhóm này để gộp/liệt kê theo đúng bố cục
        Nhóm lớn → Ngành hàng.
      </p>
      <p>
        <strong>Lưu ý</strong>: mỗi lần nhập chỉ <strong>THAY</strong> Tồn min của ĐÚNG (các) siêu thị
        (Mã điểm) CÓ xuất hiện trong file đang upload — Tồn min của các siêu thị KHÁC (không có trong
        file) giữ nguyên, không bị ảnh hưởng. Nếu tài khoản của bạn chỉ được giao quản lý 1 (vài) siêu
        thị cụ thể, file upload cũng CHỈ được chứa đúng (các) siêu thị đó.
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file Tồn min ASM'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>✅ Đã thay Tồn min của (các) siêu thị trong file: {importResult.count ?? 0} dòng Tồn min,
            {' '}{importResult.nhomCount ?? 0} dòng Nhóm ngành hàng. Tự điền {importResult.autoCoreCount ?? 0} mã
            Core từ "Danh sách hàng Core".</p>
          {importResult.storesWithoutCoreList?.length > 0 && (
            <p>⚠️ Không tra được mã Core cho siêu thị {importResult.storesWithoutCoreList.join(', ')}: chưa có mã nào
              ở "Danh sách hàng Core", hoặc siêu thị chưa khai ở "Ánh xạ Điểm - STK_ID".</p>
          )}
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng (sheet "Ton min ASM") bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
          {importResult.nhomRowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.nhomRowErrors.length} dòng (sheet "Nhom nganh hang") bị bỏ qua:</p>
              <ul>{importResult.nhomRowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}

      <h2>Danh sách đã khai ({rows.length})</h2>
      <div className="inline-actions">
        <input placeholder="Lọc theo Mã hàng" value={filterMaHang} onChange={(e) => setFilterMaHang(e.target.value)} />
        <button type="button" onClick={downloadExport} disabled={downloadingExport}>
          {downloadingExport ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>

      <DataTable
        columns={[
          { key: 'maDiem', label: 'Mã điểm' },
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'tenChungTPTS', label: 'Tên chung TPTS' },
          { key: 'tonMin', label: 'Tồn min' },
          { key: 'ds2026DuKien', label: 'DS dự kiến (Recap 2)', render: (r) => r.ds2026DuKien == null ? '—' : r.ds2026DuKien.toLocaleString('vi-VN') },
          { key: 'laMaCore', label: 'Mã Core (Recap 2)', render: (r) => r.laMaCore ? 'Có' : '—' },
          { key: 'importedBy', label: 'Người nhập' },
          { key: 'importedAt', label: 'Lúc nhập', render: (r) => new Date(r.importedAt).toLocaleString('vi-VN') },
          {
            key: 'actions', label: '', render: (r) => (
              <button type="button" onClick={() => removeRow(r)} disabled={deletingId === r.id}>
                {deletingId === r.id ? 'Đang xoá...' : 'Xoá'}
              </button>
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

      <h2>Nhóm ngành hàng — Recap 2 ({nhomRows.length})</h2>
      <p>Chỉ XEM/XOÁ ở đây — thêm mới/sửa qua sheet "Nhom nganh hang" trong file nhập ở trên.</p>
      <DataTable
        columns={[
          { key: 'maDiem', label: 'Mã điểm' },
          { key: 'maNganhHang', label: 'Mã ngành hàng' },
          { key: 'nhomLon', label: 'Nhóm lớn' },
          { key: 'importedBy', label: 'Người nhập' },
          { key: 'importedAt', label: 'Lúc nhập', render: (r) => new Date(r.importedAt).toLocaleString('vi-VN') },
          {
            key: 'actions', label: '', render: (r) => (
              <button type="button" onClick={() => removeNhomRow(r)} disabled={deletingNhomId === r.id}>
                {deletingNhomId === r.id ? 'Đang xoá...' : 'Xoá'}
              </button>
            )
          }
        ]}
        rows={nhomRows}
        selection={nhomSelection}
      />

      {nhomSelection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelectedNhom} disabled={bulkDeletingNhom}>
            {bulkDeletingNhom ? 'Đang xoá...' : `Xoá ${nhomSelection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}
    </div>
  );
}
