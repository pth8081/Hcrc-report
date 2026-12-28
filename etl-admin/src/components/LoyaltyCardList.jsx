// components/LoyaltyCardList.jsx — Danh sách thẻ của 1 chương trình tích điểm "Theo danh sách thẻ" (bản 15.4), nằm trong trang "Chương trình tích điểm".
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from './DataTable';
import ImportFileForm, { ImportCounts, ImportNotes } from './ImportFileForm';
import { useRowSelection } from '../lib/useRowSelection';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const dateVN = (iso) => (iso || '').split('-').reverse().join('/');

export default function LoyaltyCardList({ program, onChanged }) {
  const base = `/loyalty-programs/${program.id}/cards`;
  const closed = program.status === 'DONG';
  const voucher = program.hinhThuc === 'VOUCHER'; // phần riêng của thẻ là mệnh giá voucher, không phải %
  const tenRieng = voucher ? 'mệnh giá' : '%';
  const [data, setData] = useState({ total: 0, found: 0, rows: [] });
  const [keyword, setKeyword] = useState('');
  const [error, setError] = useState('');
  const [tinhTu, setTinhTu] = useState('today');
  const [maThes, setMaThes] = useState('');
  const [rieng, setRieng] = useState(''); // % riêng hoặc mệnh giá riêng
  const [addResult, setAddResult] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [adding, setAdding] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const selection = useRowSelection(row => row.maThe);

  const load = () => api.get(`${base}?q=${encodeURIComponent(keyword.trim())}`).then(setData).catch(err => setError(err.message));
  useEffect(() => {
    const timer = setTimeout(load, keyword ? 300 : 0); // đợi gõ xong mới tìm
    return () => clearTimeout(timer);
  }, [program.id, keyword]); // eslint-disable-line react-hooks/exhaustive-deps
  const changed = () => { load(); onChanged(); };

  async function add(e) {
    e.preventDefault();
    setError('');
    setAddResult(null);
    setAdding(true);
    try {
      setAddResult(await api.post(base, { maThes, [voucher ? 'menhGia' : 'phanTram']: rieng, tinhTu }));
      setMaThes('');
      setRieng('');
      changed();
    } catch (err) {
      setError(err.message);
    } finally {
      setAdding(false);
    }
  }

  async function removeOne(row) {
    if (!window.confirm(`Bỏ thẻ ${row.maThe} khỏi danh sách?${program.daMo ? ' Từ hôm nay thẻ này không được tính nữa, số các ngày trước giữ nguyên.' : ''}`)) return;
    setDeletingId(row.maThe);
    setError('');
    try {
      await api.del(`${base}/${encodeURIComponent(row.maThe)}`);
      changed();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function removeSelected() {
    if (!selection.selectedIds.size || !window.confirm(`Bỏ ${selection.selectedIds.size} thẻ đã chọn khỏi danh sách?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const maThe of selection.selectedIds) {
        try { await api.del(`${base}/${encodeURIComponent(maThe)}`); } catch (err) { failed.push(`${maThe}: ${err.message}`); }
      }
      setError(failed.length ? `Không bỏ được ${failed.length} thẻ: ${failed.join('; ')}` : '');
      selection.clear();
      changed();
    } finally {
      setBulkDeleting(false);
    }
  }

  async function download(path, fileName) {
    setError('');
    setDownloading(fileName);
    try {
      await api.downloadFile(path, fileName);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading('');
    }
  }

  return (
    <div style={{ maxWidth: 880, border: '1px solid #c5ccd3', borderRadius: 8, padding: 16, marginTop: 20 }}>
      <h3 style={{ marginTop: 0 }}>Danh sách thẻ của &quot;{program.name}&quot;: {vn(data.total)} thẻ</h3>
      {!data.total && <div className="form-error"><p>Chưa có thẻ nào nên chương trình chưa tính cho ai.</p></div>}
      {error && <div className="form-error"><p>{error}</p></div>}
      {!closed && (
        <>
          {program.daMo && (
            <label className="stacked-form">{`Thẻ thêm mới hoặc đổi ${tenRieng} thì tính từ`}
              <select value={tinhTu} onChange={e => setTinhTu(e.target.value)} style={{ maxWidth: 420 }}>
                <option value="today">Hôm nay ({voucher ? 'voucher' : 'điểm'} các ngày trước giữ nguyên)</option>
                <option value="start">Đầu chương trình (tính lại các bill trong tháng này)</option>
              </select>
            </label>
          )}
          <form className="stacked-form" onSubmit={add}>
            <label>Thêm nhanh: mã thẻ (nhiều thẻ cách nhau bằng dấu phẩy hoặc xuống dòng)
              <textarea rows={2} value={maThes} onChange={e => setMaThes(e.target.value)} placeholder="E14000000001, E14000000002" required />
            </label>
            <div className="inline-actions" style={{ alignItems: 'flex-end' }}>
              <label>{voucher ? 'Mệnh giá riêng' : '% riêng'} (trống = theo điều kiện chung, thẻ đã có thì giữ {tenRieng} cũ)
                {voucher
                  ? <input inputMode="numeric" value={rieng && vn(rieng)} onChange={e => setRieng(e.target.value.replace(/\D/g, ''))} placeholder="Vd: 200.000" style={{ width: 160 }} />
                  : <input inputMode="decimal" value={rieng} onChange={e => setRieng(e.target.value)} placeholder="Vd: 7" style={{ width: 120 }} />}
              </label>
              <button type="submit" disabled={adding}>{adding ? 'Đang thêm...' : 'Thêm thẻ'}</button>
            </div>
          </form>
          {addResult && (
            <div className="import-result">
              <p>✅ Thêm mới {vn(addResult.added)} thẻ, cập nhật {vn(addResult.updated)} thẻ, {vn(addResult.unchanged)} thẻ không đổi. {addResult.notes.join(' ')}</p>
              <ImportNotes title="⚠️ Thẻ chưa thêm được:" items={addResult.rowErrors} />
            </div>
          )}
          <p style={{ marginTop: 16 }}><b>Hoặc nhập bằng file Excel</b> (.xlsx, dòng 1 là tiêu đề)</p>
          <p className="form-hint">
            Cột <code>MaThe</code> bắt buộc. {voucher
              ? <>Cột <code>MenhGia</code> không bắt buộc: có số thì mỗi bill của thẻ được 1 voucher đúng mệnh giá đó, ví dụ 200.000;</>
              : <>Cột <code>PhanTram</code> không bắt buộc: có số thì mọi bill của thẻ được hưởng đúng % đó, ví dụ 7;</>}{' '}
            để trống thì theo điều kiện chung của chương trình. Thẻ không có trên DSMART thì báo lại, không nhập.
          </p>
          <div className="inline-actions">
            <button type="button" onClick={() => download(`/loyalty-programs/cards/template?hinhThuc=${program.hinhThuc}`, 'mau-danh-sach-the.xlsx')} disabled={downloading === 'mau-danh-sach-the.xlsx'}>
              {downloading === 'mau-danh-sach-the.xlsx' ? 'Đang tải...' : 'Tải file mẫu'}
            </button>
          </div>
          <ImportFileForm key={program.id} url={`${base}/import`} buttonText="Nhập danh sách thẻ" extraFields={{ tinhTu }} onResult={(result) => { setImportResult(result); if (result) changed(); }} />
          {importResult && (
            <div className="import-result">
              <ImportCounts result={importResult} />
              <ImportNotes title={`⚠️ ${importResult.rowErrors.length} dòng cần xem lại:`} items={importResult.rowErrors} />
              <ImportNotes title="Lưu ý:" items={importResult.notes} />
            </div>
          )}
        </>
      )}
      <div className="inline-actions" style={{ marginTop: 16 }}>
        <input placeholder="Tìm mã thẻ" value={keyword} onChange={e => setKeyword(e.target.value)} />
        <button type="button" onClick={() => download(`${base}/export`, 'danh-sach-the.xlsx')} disabled={!data.total || downloading === 'danh-sach-the.xlsx'}>
          {downloading === 'danh-sach-the.xlsx' ? 'Đang xuất...' : 'Xuất tất cả (Excel)'}
        </button>
      </div>
      {data.found > data.rows.length && <p className="form-hint">Hiện {vn(data.rows.length)} trên {vn(data.found)} thẻ. Gõ mã thẻ để tìm, hoặc xuất Excel để xem đủ.</p>}
      <DataTable
        selection={closed ? null : selection}
        rows={data.rows}
        columns={[
          { key: 'maThe', label: 'Mã thẻ' },
          { key: 'tenKhachHang', label: 'Khách hàng', render: r => r.tenKhachHang || '—' },
          voucher
            ? { key: 'menhGia', label: 'Mệnh giá voucher', render: r => (r.menhGia === null ? 'Theo điều kiện chung' : `${vn(r.menhGia)} đ`) }
            : { key: 'phanTram', label: '% được hưởng', render: r => (r.phanTram === null ? 'Theo điều kiện chung' : `${vn(r.phanTram)}%`) },
          { key: 'tuNgay', label: 'Tính từ', render: r => (r.tuNgay ? dateVN(r.tuNgay) : 'Đầu chương trình') },
          ...(closed ? [] : [{ key: 'actions', label: '', render: r => <button type="button" onClick={() => removeOne(r)} disabled={deletingId === r.maThe}>{deletingId === r.maThe ? 'Đang xoá...' : 'Xoá'}</button> }])
        ]}
      />
      {selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={removeSelected} disabled={bulkDeleting}>{bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} thẻ đã chọn`}</button>
        </div>
      )}
    </div>
  );
}
