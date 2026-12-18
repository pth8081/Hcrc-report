// pages/TruyXuatHangHoaTargetsPage.jsx — Trang "Truy xuất hàng hoá — Mã
// hàng theo dõi": danh sách Mã hàng MKT muốn truy ngược lại lịch sử bán lẻ
// (mua ở đâu, bill nào, khách nào) — dùng cho báo cáo "Báo cáo truy xuất
// hàng hoá" (xem rp-server/lib/truyXuatHangHoaRunner.js,
// bc-truy-xuat-hang-hoa.md). Mirror ĐÚNG B2BTrongLeSkusPage.jsx (cùng kiểu
// "danh sách bổ sung thêm dần" qua upload Excel).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

export default function TruyXuatHangHoaTargetsPage() {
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

  function reload() {
    api.get('/truy-xuat-hang-hoa-targets').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const visibleRows = rows.filter(r => !filterMaHang || r.maHang.toLowerCase().includes(filterMaHang.trim().toLowerCase()));

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã hàng theo dõi "${row.maHang}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/truy-xuat-hang-hoa-targets/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} mã hàng đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/truy-xuat-hang-hoa-targets/${id}`);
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
      const result = await api.post('/truy-xuat-hang-hoa-targets/import', formData, true);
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
      await api.downloadFile('/truy-xuat-hang-hoa-targets/template', 'mau-ma-hang-theo-doi-truy-xuat-hang-hoa.xlsx');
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
      await api.downloadFile('/truy-xuat-hang-hoa-targets/export', 'ma-hang-theo-doi-truy-xuat-hang-hoa.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  return (
    <div className="page">
      <h1>Truy xuất hàng hoá — Mã hàng theo dõi</h1>
      <details>
        <summary>Danh sách này dùng để làm gì + cách điền file Excel (bấm để xem)</summary>
        <p>
          Mỗi mã hàng trong danh sách này sẽ được "Báo cáo truy xuất hàng hoá" (menu "Báo cáo MKT")
          truy ngược lại TOÀN BỘ lịch sử bán lẻ — mua ở siêu thị nào, bill nào, khách hàng nào (nếu
          có Thẻ/App) — Mã NCC/Tên NCC được hệ thống TỰ ĐỘNG tra theo mã hàng (từ lần nhập hàng gần
          nhất trong 2 năm gần đây) và hiện NGAY ở bảng "Danh sách đã khai" bên dưới, KHÔNG cần gõ
          tay. Mã hàng CHƯA TỪNG nhập hàng trong 2 năm gần nhất → cột Mã NCC/Tên NCC hiện "—", KHÔNG
          phải lỗi.
        </p>
        <p>
          File .xlsx: cột bắt buộc <code>Mã hàng</code>; tuỳ chọn <code>Ghi chú</code> (lý do theo
          dõi, vd "Kiểm tra lô SX theo yêu cầu thu hồi").
        </p>
        <p>
          <strong>Lưu ý</strong>: nhập file là <strong>BỔ SUNG/CẬP NHẬT</strong> theo Mã hàng — KHÔNG
          xoá mã nào đã có sẵn mà không có trong file lần này. Thêm 1 mã hàng MỚI (chưa từng có)
          KHÔNG tự có ngay lịch sử cũ — nhưng hệ thống TỰ ĐỘNG yêu cầu quét lại lịch sử ngay sau khi
          nhập (bản 14.22), KHÔNG cần nhờ IT/Dev nữa. Tuỳ khối lượng dữ liệu của (các) mã vừa thêm,
          có thể mất vài chục phút tới vài giờ mới đủ lịch sử cũ — dữ liệu MỚI phát sinh từ nay trở
          đi luôn tự có không cần chờ.
        </p>
      </details>
      {error && <div className="form-error"><p>{error}</p></div>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file mã hàng theo dõi'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>✅ Đã nhập: thêm mới {importResult.inserted}, cập nhật {importResult.updated}.</p>
          {importResult.autoBackfillTriggered && (
            <p>⏳ Có mã hàng MỚI — hệ thống ĐÃ TỰ ĐỘNG yêu cầu quét lại lịch sử cho (các) mã vừa thêm,
              không cần làm gì thêm. Tuỳ khối lượng dữ liệu, có thể mất vài chục phút tới vài giờ mới
              đủ lịch sử cũ — dữ liệu MỚI phát sinh từ bây giờ luôn có ngay, không cần chờ.</p>
          )}
          {importResult.autoBackfillSkippedRunning && (
            <p>⏳ Có mã hàng MỚI, nhưng job đồng bộ đang chạy dở LƯỢT KHÁC đúng lúc này nên hệ thống
              CHƯA kịp tự động quét lại — lượt đang chạy đó CHẮC CHẮN KHÔNG gồm (các) mã vừa thêm (vì
              đã đọc danh sách mã hàng TRƯỚC khi bạn thêm). Đợi lượt đang chạy xong rồi nhờ IT/Dev chạy
              tay <code>node etl/scripts/resyncTruyXuatHangHoaWatermark.js --confirm</code> để lấy đủ
              lịch sử cho (các) mã vừa thêm.</p>
          )}
          {importResult.autoBackfillFailed && (
            <p>⚠️ Có mã hàng MỚI nhưng hệ thống TỰ ĐỘNG backfill bị lỗi (xem Log server) — nhờ IT/Dev
              chạy tay <code>node etl/scripts/resyncTruyXuatHangHoaWatermark.js --confirm</code> để lấy đủ
              lịch sử cũ cho (các) mã vừa thêm.</p>
          )}
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ Lưu ý:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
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
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'maNcc', label: 'Mã NCC', render: (r) => r.maNcc || '—' },
          { key: 'tenNcc', label: 'Tên NCC', render: (r) => r.tenNcc || '—' },
          { key: 'ghiChu', label: 'Ghi chú' },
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
    </div>
  );
}
