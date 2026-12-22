// modules/stock-alert-upload/StockAlertUploadPage.jsx — Trang "Upload cảnh
// báo hàng tồn" (bản 8.70, theo yêu cầu người dùng) — người dùng báo cáo
// (siêu thị) tự upload file ngưỡng cảnh báo NGAY trên rp-user, KHÔNG cần
// vào etl-admin. rp-server tự kiểm tra file chỉ chứa đúng siêu thị thuộc
// "Phạm vi dữ liệu" (storeScope) của người đang đăng nhập trước khi ghi
// (xem routes/stockAlertThresholdsUpload.js) — trang này chỉ hiện RÕ phạm
// vi đó để người dùng biết trước, không tự giới hạn gì thêm ở phía giao diện.
import { useEffect, useState } from 'react';
import { api, downloadFile } from '../../lib/api';
import Modal from '../../components/Modal';

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

export default function StockAlertUploadPage() {
  const [stores, setStores] = useState(undefined); // undefined = đang tải, null = Toàn bộ
  const [file, setFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [inputKey, setInputKey] = useState(0);
  const [replaceAll, setReplaceAll] = useState(false);
  const [question, setQuestion] = useState(null); // nội dung hỏi lại trước khi thay toàn bộ, null = không hỏi

  useEffect(() => {
    api.get('/stock-alert-upload').then(data => setStores(data.stores)).catch(err => setError(err.message));
  }, []);

  async function downloadTemplate() {
    setError('');
    setDownloadingTemplate(true);
    try {
      await downloadFile('/stock-alert-upload/template', {}, 'mau-canh-bao-hang-ton.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function submitImport(e) {
    e.preventDefault();
    setError('');
    setImportResult(null);
    if (!file) return setError('Chọn file .xlsx trước');
    await send();
  }

  async function send(confirmToken) {
    setQuestion(null);
    const formData = new FormData();
    formData.append('file', file);
    formData.append('replaceAll', String(replaceAll));
    if (confirmToken) formData.append('confirmToken', confirmToken);
    setImporting(true);
    try {
      const result = await api.upload('/stock-alert-upload/import', formData);
      if (result.needsConfirm) { setQuestion(result); return; }
      setImportResult(result);
      setFile(null);
      setInputKey(k => k + 1);
      setReplaceAll(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="page">
      <h2>Upload cảnh báo hàng tồn</h2>
      <p className="form-hint">
        Upload file Excel khai ngưỡng cảnh báo tồn kho — hệ thống sẽ đối chiếu tồn kho thật với
        đúng ngưỡng khai ở đây cho báo cáo "Cảnh báo hàng tồn". Mã hàng đã khai thì cập nhật, mã mới thì
        thêm, mã không có trong file giữ nguyên. Chọn "Thay toàn bộ" thì chỉ thay ngưỡng của (các) siêu
        thị có trong file.
      </p>

      {stores === undefined ? (
        <p className="form-hint">Đang tải phạm vi siêu thị...</p>
      ) : stores === null ? (
        <p className="form-hint">Phạm vi: <strong>Toàn bộ</strong> — file được chứa bất kỳ siêu thị nào.</p>
      ) : (
        <p className="form-hint">
          Phạm vi của bạn: <strong>{stores.map(s => s.tenSieuThi).join(', ') || '(chưa gán siêu thị nào)'}</strong> —
          file chỉ được chứa đúng (các) siêu thị này, siêu thị khác sẽ bị từ chối.
        </p>
      )}

      {error && <p className="form-error">{error}</p>}

      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
      </div>

      <form className="stacked-form" onSubmit={submitImport}>
        <input key={inputKey} type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <label className="checkbox-row">
          <input type="checkbox" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
          Thay toàn bộ danh sách cũ bằng file này
        </label>
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file ngưỡng cảnh báo'}</button>
      </form>

      {importResult && (
        <div className="import-result">
          <p>
            ✅ {fmt(importResult.updated)} dòng cập nhật, {fmt(importResult.inserted)} dòng thêm mới, {fmt(importResult.unchanged)} dòng
            không đổi{importResult.replaceAll && `, ${fmt(importResult.deleted)} dòng cũ bị xoá`}.
          </p>
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}

      {question && (
        <Modal>
          <div className="modal-body">
            <h3>Thay toàn bộ danh sách?</h3>
            <p>
              Ngưỡng của siêu thị {question.stores.join(', ')}: danh sách cũ có <strong>{fmt(question.existingCount)} dòng</strong>,
              file mới có <strong>{fmt(question.fileCount)} dòng</strong>.
            </p>
            {question.deleteCount > 0 ? (
              <p className="form-error">
                {fmt(question.deleteCount)} dòng không có trong file sẽ bị <strong>xoá</strong>: {question.sample.join('; ')}
                {question.deleteCount > question.sample.length && ` và ${fmt(question.deleteCount - question.sample.length)} dòng khác`}
              </p>
            ) : <p>Không có dòng nào bị xoá.</p>}
            <div className="modal-actions">
              <button type="button" onClick={() => send(question.confirmToken)} disabled={importing}>{importing ? 'Đang nhập...' : 'Đồng ý thay toàn bộ'}</button>
              <button type="button" onClick={() => setQuestion(null)}>Huỷ</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
