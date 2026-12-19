import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import DateInput from '../components/DateInput';

// Trước đây trang này có 2 khối riêng (Log chạy job từ etl.SyncLog +
// "Nhật ký hệ thống" từ etl.SystemLog) xếp chồng nhau — gây rối khi bấm tab
// (2 bộ tab Tất cả/Thành công/Lỗi và Tất cả/Thông tin/Cảnh báo/Lỗi cạnh
// nhau, dễ nhầm đang lọc bảng nào). Gộp còn 1 khối DUY NHẤT dựa trên
// etl.SystemLog — mọi sự kiện quan trọng của 1 lượt chạy job (bắt đầu/
// thành công/thất bại, kèm chi tiết lỗi đầy đủ) giờ CŨNG được ghi vào đây
// qua logInfo/logWarn/logError (xem etl/jobs/runSync.js), y hệt nội dung
// từng chỉ xem được qua SSH/pm2 log — không còn thiếu thông tin gì so với
// bảng cũ, chỉ còn 1 nơi xem duy nhất.
export default function LogPage() {
  const [rows, setRows] = useState([]);
  const [level, setLevel] = useState('');
  const [range, setRange] = useState({ from: '', to: '' });
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // exporting (bản mới, 19/12/2026, theo yêu cầu người dùng — "log của ETL
  // bạn cũng làm cho nó cái chức năng xuất ra Excel đi, để có gì mình xuất
  // ra Excel gửi cho bạn") — nút "Xuất Excel" xuất ĐÚNG kết quả đang lọc
  // trên màn hình (cùng params với "Lọc"), không phải chỉ trang hiện tại.
  const [exporting, setExporting] = useState(false);

  function buildParams(extra = {}) {
    return new URLSearchParams({
      ...(level ? { level } : {}),
      ...(range.from ? { from: range.from } : {}),
      ...(range.to ? { to: range.to } : {}),
      ...(q ? { q } : {}),
      ...extra
    });
  }

  async function load() {
    setError('');
    setLoading(true);
    const params = buildParams({ page });
    try {
      const data = await api.get(`/log/system?${params.toString()}`);
      setRows(data.rows);
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, [page, level]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exportExcel() {
    setError('');
    setExporting(true);
    try {
      await api.downloadFile(`/log/system/export?${buildParams().toString()}`, 'log-etl.xlsx');
    } catch (err) { setError(err.message); } finally { setExporting(false); }
  }

  return (
    <div className="page">
      <h1>Log</h1>
      <p className="form-hint">Toàn bộ nhật ký vận hành: bắt đầu/thành công/lỗi từng lượt đồng bộ, kết nối CSDL/nguồn dữ liệu thành công/thất bại, cảnh báo cấu hình — trước đây phải SSH xem qua pm2 log mới thấy đủ.</p>
      {error && <p className="form-error">{error}</p>}

      <div className="tabs">
        <button type="button" className={level === '' ? 'active' : ''} onClick={() => { setLevel(''); setPage(1); }}>Tất cả</button>
        <button type="button" className={level === 'INFO' ? 'active' : ''} onClick={() => { setLevel('INFO'); setPage(1); }}>Thông tin</button>
        <button type="button" className={level === 'WARN' ? 'active' : ''} onClick={() => { setLevel('WARN'); setPage(1); }}>Cảnh báo</button>
        <button type="button" className={level === 'ERROR' ? 'active' : ''} onClick={() => { setLevel('ERROR'); setPage(1); }}>Lỗi</button>
      </div>

      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); setPage(1); load(); }}>
        <input
          type="text"
          placeholder="Tìm trong nội dung (vd tên job)..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <DateInput value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
        <DateInput value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
        <button type="submit" disabled={loading}>{loading ? 'Đang lọc...' : 'Lọc'}</button>
        <button type="button" onClick={exportExcel} disabled={exporting}>{exporting ? 'Đang xuất...' : 'Xuất Excel'}</button>
      </form>

      <DataTable
        columns={[
          { key: 'CreatedAt', label: 'Thời điểm', render: (r) => new Date(r.CreatedAt).toLocaleString('vi-VN') },
          { key: 'Level', label: 'Mức độ', render: (r) => <span className={`level-badge level-${r.Level.toLowerCase()}`}>{r.Level}</span> },
          { key: 'Message', label: 'Nội dung' }
        ]}
        rows={rows}
      />

      <div className="pager">
        <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Trang trước</button>
        <span>Trang {page}</span>
        <button type="button" onClick={() => setPage(p => p + 1)}>Trang sau</button>
      </div>
    </div>
  );
}
