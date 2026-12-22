// pages/CoreItemListPage.jsx — Trang "Danh sách hàng Core": danh sách mặt
// hàng BẮT BUỘC luôn phải có hàng, do admin tự khai/upload — KHÁC hẳn báo
// cáo "Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)"
// (tự xếp hạng theo doanh số) — dùng cho
// báo cáo "Core stock = 0" (xem rp-server/lib/coreZeroStockRunner.js).
//
// SỬA bản 9.46 (theo yêu cầu người dùng, kèm file mẫu thật đang dùng) —
// TRƯỚC ĐÂY 1 mã hàng là Core (hay không) áp dụng CHUNG cho MỌI kho cùng
// loại điểm. Giờ mỗi dòng khai RÕ "Mã kho" — 1 mã hàng có thể là Core ở kho
// NÀY nhưng KHÔNG PHẢI Core ở kho KHÁC cùng loại điểm (khớp đúng file mẫu
// thật người dùng đang dùng để export/import).
//
// File .xlsx nhập vào có ĐÚNG 2 sheet cố định "Core Mart"/"Core Minimart" —
// upload 1 lần thay được CẢ 2 hoặc CHỈ 1 sheet (sheet nào không có trong
// file thì danh sách hiện tại của loại điểm đó GIỮ NGUYÊN). Mỗi lần upload
// 1 sheet là THAY HẲN toàn bộ danh sách của đúng loại điểm đó (xem
// etl/routes/admin/coreItemList.js) — KHÔNG cộng dồn như "Ánh xạ Điểm - STK_ID".
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

const TABS = [
  { value: 'MART', label: 'Core Mart' },
  { value: 'MINIMART', label: 'Core Minimart' }
];

// PAGE_SIZE (bản 9.50, theo báo cáo người dùng — "upload hàng Core hai mấy
// nghìn dòng... bị treo trình duyệt") — TRƯỚC ĐÂY DataTable.jsx dựng <tr>
// cho MỌI dòng cùng lúc (xem chú thích đầu file đó: "không phân trang ở
// đây — nơi gọi tự quyết định... các trang CRUD danh sách ngắn không
// cần") — ĐÚNG với danh sách Core CŨ (áp dụng chung theo loại điểm, chỉ
// vài trăm dòng), nhưng bản 9.46 đổi sang khai theo TỪNG KHO làm danh sách
// phình lên hàng chục nghìn dòng (file thật người dùng: Mart 26234/
// Minimart 11534) — trình duyệt phải dựng hàng chục nghìn <tr> 1 lượt,
// treo cứng (nặng nhất trên điện thoại, đúng lỗi đã gặp ở báo cáo bản
// 9.23). Phân trang PHÍA CLIENT (dữ liệu đã tải đủ về 1 lần qua
// api.get('/core-item-list'), chỉ CẮT bớt số dòng ĐƯA VÀO DataTable) —
// không cần sửa API/backend.
const PAGE_SIZE = 200;

export default function CoreItemListPage() {
  const [file, setFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('MART');
  const [filterMaHang, setFilterMaHang] = useState('');
  const [filterMaKho, setFilterMaKho] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [downloadingExport, setDownloadingExport] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  // Chọn nhiều + xoá hàng loạt (bản 8.62).
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get('/core-item-list').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const visibleRows = rows
    .filter(r => r.loaiDiem === tab)
    .filter(r => !filterMaHang || r.maHang.toLowerCase().includes(filterMaHang.trim().toLowerCase()))
    .filter(r => !filterMaKho || (r.maKho || '').toLowerCase().includes(filterMaKho.trim().toLowerCase()));
  const totalPages = Math.max(1, Math.ceil(visibleRows.length / PAGE_SIZE));
  const pageSafe = Math.min(page, totalPages);
  const pagedRows = visibleRows.slice((pageSafe - 1) * PAGE_SIZE, pageSafe * PAGE_SIZE);

  // Đổi tab/lọc -> về lại trang 1 (giữ nguyên trang cũ dễ ra trang trống
  // nếu kết quả lọc mới ít dòng hơn).
  useEffect(() => { setPage(1); }, [tab, filterMaHang, filterMaKho]);

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã hàng Core "${row.maHang}" (kho ${row.maKho}, ${row.loaiDiem})?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/core-item-list/${row.id}`);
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
    if (!confirm(`Xoá ${selection.selectedIds.size} mã hàng Core đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/core-item-list/${id}`);
        } catch (err) {
          const row = rows.find(r => r.id === id);
          failed.push(`${row?.maHang || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} mã hàng — ${failed.join('; ')}` : '');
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
      try {
        const result = await api.post('/core-item-list/import', formData, true);
        setImportResult(result);
        setFile(null);
        reload();
      } catch (err) {
        // requiresConfirm: sheet có mặt nhưng 0 dòng dữ liệu, loại điểm đó ĐANG
        // có sẵn danh sách — hỏi lại rõ ràng trước khi cho xoá sạch (xem
        // etl/routes/admin/coreItemList.js).
        if (err.data?.requiresConfirm && window.confirm(`${err.message}\n\nBấm OK để xác nhận xoá sạch, Huỷ để dừng lại.`)) {
          const confirmFormData = new FormData();
          confirmFormData.append('file', file);
          confirmFormData.append('confirmEmpty', 'true');
          try {
            const result = await api.post('/core-item-list/import', confirmFormData, true);
            setImportResult(result);
            setFile(null);
            reload();
          } catch (err2) {
            setError(err2.message);
          }
          return;
        }
        setError(err.message);
      }
    } finally {
      setImporting(false);
    }
  }

  async function downloadTemplate() {
    setError('');
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/core-item-list/template', 'mau-danh-sach-hang-core.xlsx');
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
      await api.downloadFile('/core-item-list/export', 'danh-sach-hang-core.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  return (
    <div className="page">
      <h1>Danh sách hàng Core</h1>
      <p>
        Danh sách mặt hàng BẮT BUỘC luôn phải có hàng ("hàng Core") — khai RIÊNG theo từng kho (bản
        9.46): 1 mã hàng có thể là Core ở kho NÀY nhưng KHÔNG PHẢI Core ở kho KHÁC cùng loại điểm.
        Báo cáo "Core stock = 0" dùng ĐÚNG danh sách này (so khớp cả kho lẫn mã hàng) để kiểm tra
        hết hàng, khác báo cáo "Top 50 mặt hàng tồn kho trong ngày &lt;=0 (Top 50 SL bán trên chuỗi)"
        (tự xếp hạng theo doanh số, không dựa vào danh sách nào). Báo cáo "Phủ hàng Core" cũng dùng
        danh sách này. Trang "Tồn min ASM" tra danh sách này lúc nhập file để điền mã Core cho báo cáo
        ASM, nên đổi danh sách ở đây thì cần nhập lại file Tồn min ASM.
      </p>
      <p>
        File .xlsx: ĐÚNG 2 sheet tên cố định <code>Core Mart</code> và <code>Core Minimart</code> —
        upload 1 lần có thể chỉ chứa 1 trong 2 sheet (sheet vắng mặt thì danh sách hiện tại của loại
        điểm đó GIỮ NGUYÊN, không bị xoá). Mỗi sheet: 2 cột bắt buộc <code>MaKho</code> (khớp đúng
        mã kho/STK_ID thật đang đồng bộ — xác định ĐÚNG kho áp dụng dòng Core này) và{' '}
        <code>MaHang</code> (khớp đúng mã hàng thật đang đồng bộ); các cột tuỳ chọn{' '}
        <code>MH</code> (mã hàng/mã vạch nội bộ khác — chỉ để đối chiếu), <code>MaDiem</code>,{' '}
        <code>TenHang</code>/<code>Dvt</code>/<code>MaNganh</code>/<code>TenNganh</code>/{' '}
        <code>MaNCC</code>/<code>TenNCC</code>/<code>LuongGiaoHang</code> (tham khảo, hiện thêm
        trong báo cáo) — cột có thể đặt thứ tự KHÁC file mẫu tải về, hệ thống đọc theo TÊN cột,
        không theo vị trí.
      </p>
      <p>
        <strong>Lưu ý quan trọng</strong>: mỗi lần nhập là <strong>THAY HẲN</strong> toàn bộ danh
        sách của loại điểm có trong file — mã hàng nào bị xoá khỏi file rồi nhập lại sẽ KHÔNG còn
        thuộc diện Core nữa (khác "Ánh xạ Điểm - STK_ID" — nhập file đó là cộng dồn/cập nhật, không
        xoá dòng không nhắc tới).
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file danh sách Core'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>
            ✅ Đã thay danh sách:{' '}
            {Object.entries(importResult.counts || {}).map(([loaiDiem, n]) => `${loaiDiem}: ${n} mã`).join(', ') || '(không có sheet nào khớp)'}
          </p>
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}

      <h2>Danh sách đã khai</h2>
      <div className="inline-actions">
        {TABS.map(t => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={tab === t.value ? 'active' : ''}
          >
            {t.label} ({rows.filter(r => r.loaiDiem === t.value).length})
          </button>
        ))}
        <input placeholder="Lọc theo Mã hàng" value={filterMaHang} onChange={(e) => setFilterMaHang(e.target.value)} />
        <input placeholder="Lọc theo Mã kho" value={filterMaKho} onChange={(e) => setFilterMaKho(e.target.value)} />
        <button type="button" onClick={downloadExport} disabled={downloadingExport}>
          {downloadingExport ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>

      <DataTable
        columns={[
          { key: 'maKho', label: 'Mã kho' },
          { key: 'maDiem', label: 'Mã điểm' },
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'mh', label: 'MH (tham khảo)' },
          { key: 'tenHang', label: 'Tên hàng' },
          { key: 'dvt', label: 'Đvt' },
          { key: 'maNganh', label: 'Mã ngành' },
          { key: 'tenNganh', label: 'Tên ngành' },
          { key: 'maNCC', label: 'Mã NCC' },
          { key: 'tenNCC', label: 'Nhà cung cấp' },
          { key: 'luongGiaoHang', label: 'Luồng giao hàng' },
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
        rows={pagedRows}
        selection={selection}
      />

      {visibleRows.length > PAGE_SIZE && (
        <div className="inline-actions">
          <button type="button" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={pageSafe <= 1}>
            ← Trang trước
          </button>
          <span>Trang {pageSafe}/{totalPages} — {visibleRows.length} dòng</span>
          <button type="button" onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={pageSafe >= totalPages}>
            Trang sau →
          </button>
        </div>
      )}

      {selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}
    </div>
  );
}
