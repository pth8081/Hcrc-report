// modules/system/audit-log/AuditLogPage.jsx — Trang "Nhật ký thao tác": xem
// app.AuditLog (ai làm gì), chỉ đọc — khác trang "Log" (SystemLogPage.jsx,
// app.SystemLog — nhật ký vận hành). Lọc theo username/module/khoảng thời
// gian.
import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import DataTable from '../../../components/DataTable';
import DateInput from '../../../components/DateInput';

export default function AuditLogPage() {
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ username: '', module: '', from: '', to: '', q: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function load() {
    setError('');
    setLoading(true);
    const params = new URLSearchParams(Object.fromEntries(Object.entries(filters).filter(([, v]) => v)));
    try {
      const data = await api.get(`/system/audit-log?${params.toString()}`);
      setRows(data.rows);
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <h1>Nhật ký thao tác</h1>
      {error && <p className="form-error">{error}</p>}

      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="Tìm kiếm tự do (username/module/hành động/mô tả)..." value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
        <input placeholder="Username" value={filters.username} onChange={(e) => setFilters({ ...filters, username: e.target.value })} />
        <input placeholder="Module" value={filters.module} onChange={(e) => setFilters({ ...filters, module: e.target.value })} />
        <DateInput value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        <DateInput value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        <button type="submit" disabled={loading}>{loading ? 'Đang lọc...' : 'Lọc'}</button>
      </form>

      <DataTable
        columns={[
          { key: 'CreatedAt', label: 'Thời gian', render: (r) => new Date(r.CreatedAt).toLocaleString('vi-VN') },
          { key: 'Username', label: 'Người dùng' },
          { key: 'Module', label: 'Module' },
          { key: 'ActionType', label: 'Hành động' },
          { key: 'Description', label: 'Mô tả' },
          { key: 'Status', label: 'Trạng thái' }
        ]}
        rows={rows}
      />
    </div>
  );
}
