// pages/B2BTrongLeSkusPage.jsx — Trang "Danh sách B2B trong lẻ": mã hàng
// mà khi 1 ĐƠN HÀNG có dòng mã đó giá trị vượt "Giá trị điều kiện" (ngưỡng
// RIÊNG từng mã hàng, mặc định 5.000.000đ — bản mới, theo yêu cầu người
// dùng: đổi ngưỡng sau này CHỈ cần sửa số ở cột này rồi nhập lại file,
// KHÔNG cần đụng tới VIEW/code) thì coi là mua sỉ (B2B) dù bán qua kênh
// bán lẻ — dùng cho báo cáo "Doanh thu MTD theo kế hoạch" (xem
// rp-server/lib/doanhThuMtdKeHoachRunner.js + rp-server/lib/b2bTrongLeSkus.js).
//
// KHÁC CoreItemListPage.jsx — nhập file ở đây là CỘNG DỒN/CẬP NHẬT theo Mã
// hàng (đúng yêu cầu người dùng — "cho up để bổ sung thêm" — danh sách có
// thể tăng dần theo thời gian), KHÔNG thay hẳn toàn bộ danh sách.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

// asSection (bản 12.67, mặc định false) — true khi trang này được NHÚNG
// bên dưới 1 trang khác đã có <h1> riêng (xem
// pages/MtdKeHoachChiTieuPage.jsx — chỉ true khi CẢ 2 phần cùng hiện cho
// 1 tài khoản), đổi <h1>→<h2> tránh 2 <h1> trên 1 trang thật. Tài khoản
// CHỈ có quyền 'b2b-trongle-skus' (không có quyền phần MTD) vẫn thấy
// trang này với <h1> bình thường (asSection mặc định false) — không bị
// mất tiêu đề cấp cao nhất của trang.
export default function B2BTrongLeSkusPage({ asSection = false }) {
  const Heading = asSection ? 'h2' : 'h1';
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
    api.get('/b2b-trongle-skus').then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  const visibleRows = rows.filter(r => !filterMaHang || r.maHang.toLowerCase().includes(filterMaHang.trim().toLowerCase()));

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã hàng B2B trong lẻ "${row.maHang}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/b2b-trongle-skus/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} mã hàng B2B trong lẻ đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/b2b-trongle-skus/${id}`);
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
      const result = await api.post('/b2b-trongle-skus/import', formData, true);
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
      await api.downloadFile('/b2b-trongle-skus/template', 'mau-danh-sach-b2b-trongle.xlsx');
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
      await api.downloadFile('/b2b-trongle-skus/export', 'danh-sach-b2b-trongle.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingExport(false);
    }
  }

  // guideParagraphs/sectionBody (bản 12.73, SỬA theo yêu cầu người dùng —
  // "ấn vào nó thu gọn luôn cả cái phần mà nhập chỉ tiêu ấy", kèm ảnh chụp
  // cho thấy form nhập + TOÀN BỘ bảng "Danh sách đã khai" vẫn hiện hết dù
  // đã thu gọn đoạn giải thích ở bản 12.72) — CHỈ khi `asSection` (đang
  // nhúng cùng 1 trang "Chỉ tiêu" khác), gói NGUYÊN CẢ TRANG (từ đoạn giải
  // thích tới hết bảng) vào 1 <details> DUY NHẤT, mặc định ĐÓNG —
  // guideParagraphs hiện THẲNG bên trong (không lồng thêm 1 <details> nữa).
  // KHI KHÔNG `asSection` (tài khoản chỉ có quyền trang này) — GIỮ NGUYÊN
  // hành vi bản 12.72: trang hiện bình thường, CHỈ đoạn giải thích được
  // gói riêng trong 1 <details> thu gọn — review độc lập phát hiện bản
  // nháp đầu lỡ xoá mất collapse này, đã khôi phục lại ở đây.
  const guideParagraphs = (
    <>
      <p>
        Mã hàng trong danh sách này — khi 1 ĐƠN HÀNG có dòng mã hàng đó với giá trị trên{' '}
        <strong>"Giá trị điều kiện"</strong> đã khai cho ĐÚNG mã hàng đó (mặc định 5.000.000đ nếu
        để trống) — được coi là mua sỉ (B2B) dù bán qua quầy bán lẻ: báo cáo "Doanh thu MTD theo kế
        hoạch" tự trừ phần doanh thu này khỏi "Bán lẻ" và cộng vào "B2B", đồng thời hiện thêm khối cột
        "So sánh sau khi lọc B2B trong lẻ" theo dõi riêng xu hướng của phần này qua các kỳ.
      </p>
      <p>
        File .xlsx: cột bắt buộc <code>Mã hàng</code>; tuỳ chọn <code>Tên hàng</code>,{' '}
        <code>Mã Điểm áp dụng</code> (ghi "All" = áp dụng MỌI siêu thị — mặc định khi để trống, hoặc
        liệt kê mã Điểm cụ thể cách nhau dấu phẩy = CHỈ áp dụng đúng các siêu thị đó),{' '}
        <code>Mã Điểm loại trừ</code> (CHỈ có ý nghĩa khi "Mã Điểm áp dụng" = "All" — liệt kê mã
        Điểm cách nhau dấu phẩy để LOẠI khỏi phạm vi "All", đỡ phải gõ hết các siêu thị còn lại khi
        chỉ cần loại trừ vài siêu thị), <code>Giá trị điều kiện</code> (ngưỡng/1 đơn hàng để coi
        mã này là B2B trong lẻ — RIÊNG từng mã hàng; để trống khi khai mã hàng MỚI = mặc định
        5.000.000đ, để trống khi nhập lại 1 mã hàng ĐÃ CÓ = GIỮ NGUYÊN giá trị cũ, KHÔNG reset về
        mặc định. Sau này muốn đổi, vd thành 6.000.000đ, CHỈ cần sửa số ở cột này rồi nhập lại file — không cần ai đụng tới
        VIEW/code. Giá trị này PHẢI ≥ 1.000.000đ — thấp hơn sẽ bị từ chối ở bước nhập).
      </p>
      <p>
        <strong>Lưu ý</strong>: nhập file là <strong>BỔ SUNG/CẬP NHẬT</strong> theo Mã hàng (mã đã có
        sẵn thì cập nhật lại Tên hàng/phạm vi áp dụng, mã mới thì thêm vào) — KHÔNG xoá mã nào đã có
        sẵn mà không có trong file lần này (khác "Danh sách hàng Core" — trang đó mỗi lần nhập là
        thay hẳn toàn bộ).
      </p>
    </>
  );
  const sectionBody = (
    <>
      {asSection ? guideParagraphs : (
        <details>
          <summary>Danh sách này dùng để làm gì + cách điền file Excel (bấm để xem)</summary>
          {guideParagraphs}
        </details>
      )}
      {error && <div className="form-error"><p>{error}</p></div>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>
      <form className="stacked-form" onSubmit={submitImport}>
        <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file danh sách B2B trong lẻ'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>✅ Đã nhập: thêm mới {importResult.inserted}, cập nhật {importResult.updated}.</p>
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
          { key: 'tenHang', label: 'Tên hàng' },
          { key: 'maDiemApDung', label: 'Mã Điểm áp dụng' },
          { key: 'maDiemLoaiTru', label: 'Mã Điểm loại trừ' },
          { key: 'giaTriDieuKien', label: 'Giá trị điều kiện', render: (r) => Number(r.giaTriDieuKien).toLocaleString('vi-VN') + 'đ' },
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
    </>
  );

  return (
    <div className="page">
      {asSection ? (
        <details>
          <summary><Heading>Danh sách B2B trong lẻ</Heading></summary>
          {sectionBody}
        </details>
      ) : (
        <>
          <Heading>Danh sách B2B trong lẻ</Heading>
          {sectionBody}
        </>
      )}
    </div>
  );
}
