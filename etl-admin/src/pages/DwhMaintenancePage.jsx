// "Bảo trì DWH" (bản 14.60) — theo dõi job bảo trì index HCRC_DWH chạy hàng đêm
// (etl/jobs/dwhIndexMaintenance.js) thay cho việc lọc chữ "bao-tri-index" ở trang Log.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';

const REFRESH_WHILE_RUNNING_MS = 5000;

const STATUS = {
  RUNNING: { className: 'conn-badge conn-badge--pending', label: '⏳ Đang chạy' },
  SUCCESS: { className: 'conn-badge conn-badge--ok', label: '✅ Thành công' },
  WARNING: { className: 'conn-badge conn-badge--down', label: '⚠️ Xong, có lỗi' },
  FAILED: { className: 'conn-badge conn-badge--down', label: '⛔ Thất bại' }
};
const STEP_LABELS = { REORGANIZE: 'Sắp xếp lại index', REBUILD: 'Dựng lại index', STATISTICS: 'Cập nhật thống kê' };

const formatTime = value => (value ? new Date(value).toLocaleString('vi-VN') : '—');

function formatDuration(from, to) {
  if (!to) return '—';
  const seconds = Math.round((new Date(to) - new Date(from)) / 1000);
  if (seconds < 60) return `${seconds} giây`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes} phút ${seconds % 60} giây` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút`;
}

function StatusBadge({ status }) {
  const { className, label } = STATUS[status];
  return <span className={className} style={{ whiteSpace: 'nowrap' }}>{label}</span>;
}

const STEP_COLUMNS = [
  { key: 'objectName', label: 'Bảng / index' },
  { key: 'type', label: 'Việc làm', render: (s) => STEP_LABELS[s.type] },
  { key: 'fragmentation', label: 'Phân mảnh trước khi xử lý', render: (s) => (s.fragmentation === null ? '—' : `${s.fragmentation.toLocaleString('vi-VN')}%`) },
  { key: 'pageCount', label: 'Dung lượng', render: (s) => (s.pageCount === null ? '—' : `${Math.round(Number(s.pageCount) * 8 / 1024).toLocaleString('vi-VN')} MB`) },
  { key: 'duration', label: 'Thời gian', render: (s) => formatDuration(s.startedAt, s.finishedAt) },
  { key: 'errorMessage', label: 'Kết quả', render: (s) => (s.errorMessage ? <span className="form-error">⚠️ {s.errorMessage}</span> : s.finishedAt ? '✅' : '⏳') }
];

export default function DwhMaintenancePage() {
  const { canEdit } = useAuth();
  const isEditor = canEdit('dwh-maintenance');
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [runError, setRunError] = useState('');
  const [stepsError, setStepsError] = useState('');
  const [message, setMessage] = useState('');
  const [starting, setStarting] = useState(false);
  const [openRunId, setOpenRunId] = useState(null);
  const [steps, setSteps] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await api.get('/dwh-maintenance'));
      setLoadError('');
    } catch (err) { setLoadError(err.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const runs = data ? data.runs : [];
  const isRunning = runs.some(r => r.status === 'RUNNING');
  const openRun = runs.find(r => r.id === openRunId) || null;

  useEffect(() => {
    if (!isRunning) return undefined;
    const timer = setInterval(load, REFRESH_WHILE_RUNNING_MS);
    return () => clearInterval(timer);
  }, [isRunning, load]);

  // Tải lại chi tiết theo mỗi lần danh sách làm mới để thấy tiến độ lượt đang chạy.
  useEffect(() => {
    if (!openRunId) return undefined;
    let isStale = false;
    api.get(`/dwh-maintenance/runs/${openRunId}/steps`)
      .then(rows => { if (!isStale) { setSteps(rows); setStepsError(''); } })
      .catch(err => { if (!isStale) setStepsError(err.message); });
    return () => { isStale = true; };
  }, [openRunId, data]);

  function openDetail(run) {
    setSteps(null);
    setStepsError('');
    setOpenRunId(run.id);
  }

  async function runNow() {
    if (!confirm('Chạy bảo trì DWH ngay bây giờ? Báo cáo vẫn xem được, nhưng có thể chậm hơn trong lúc chạy.')) return;
    setStarting(true);
    setRunError('');
    setMessage('');
    try {
      await api.post('/dwh-maintenance/run-now', {});
      setMessage('Đã bắt đầu chạy. Trang tự cập nhật tiến độ, không cần tải lại.');
      await load();
    } catch (err) {
      setRunError(err.message);
      await load();
    } finally { setStarting(false); }
  }

  const lastRun = runs[0];

  return (
    <div className="page">
      <h1>Bảo trì DWH</h1>
      <p className="form-hint">
        Mỗi đêm hệ thống tự sắp xếp lại index và cập nhật thống kê của CSDL HCRC_DWH để báo cáo chạy nhanh.
        Việc này không sửa, không xoá số liệu. Index phân mảnh dưới 5% hoặc nhỏ hơn 8 MB được bỏ qua, nên có
        đêm không xử lý index nào là bình thường.
      </p>
      {loadError && <p className="form-error">{loadError}</p>}
      {runError && <p className="form-error">{runError}</p>}
      {message && <p className="form-success">{message}</p>}

      {data && data.configError && (
        <p className="form-error">
          ⛔ Chưa cấu hình login bảo trì nên job sẽ lỗi mỗi đêm: {data.configError}. Cách làm: chạy dwh/grants.sql rồi điền
          DWH_INDEX_MAINTAINER_* trong etl/.env.
        </p>
      )}
      {data && data.missedRunAt && (
        <p className="form-error">
          ⚠️ Lượt tự động lúc {formatTime(data.missedRunAt)} KHÔNG chạy. Thường do service hcrc-etl đang tắt lúc đó.
          {isEditor && ' Bấm "Chạy ngay" để chạy bù.'}
        </p>
      )}

      {data && (
        <div className="conn-summary" style={{ flexWrap: 'wrap' }}>
          <span>Lượt gần nhất: {lastRun ? <><StatusBadge status={lastRun.status} /> {formatTime(lastRun.startedAt)}</> : 'chưa có'}</span>
          <span className="conn-summary-total">
            {data.nextRunAt ? `Lượt tự động kế tiếp: ${formatTime(data.nextRunAt)}` : `Lịch chạy (cron, giờ Việt Nam): ${data.cronExpression}`}
          </span>
        </div>
      )}

      {isEditor && (
        <div className="inline-actions" style={{ marginBottom: 12 }}>
          <button type="button" onClick={runNow} disabled={starting || isRunning || !data}>
            {starting || isRunning ? 'Đang chạy...' : 'Chạy ngay'}
          </button>
        </div>
      )}

      <DataTable
        columns={[
          { key: 'startedAt', label: 'Bắt đầu', render: (r) => formatTime(r.startedAt) },
          { key: 'status', label: 'Kết quả', render: (r) => <StatusBadge status={r.status} /> },
          { key: 'duration', label: 'Thời gian chạy', render: (r) => formatDuration(r.startedAt, r.finishedAt) },
          { key: 'indexCount', label: 'Số index xử lý' },
          { key: 'statisticsCount', label: 'Số bảng cập nhật thống kê' },
          { key: 'errorCount', label: 'Số lỗi', render: (r) => (r.errorCount ? <span className="form-error">{r.errorCount}</span> : 0) },
          { key: 'triggeredBy', label: 'Người chạy', render: (r) => r.triggeredBy || 'Tự động' },
          { key: 'errorMessage', label: 'Lỗi', render: (r) => (r.errorMessage ? <span className="form-error">{r.errorMessage}</span> : '—') },
          { key: 'actions', label: '', render: (r) => <button type="button" onClick={() => openDetail(r)}>Chi tiết</button> }
        ]}
        rows={runs}
        emptyMessage={data ? 'Chưa có lượt nào được ghi nhận. Lịch sử bắt đầu ghi từ bản 14.60.' : loadError ? 'Không tải được dữ liệu.' : 'Đang tải...'}
      />

      {openRun && (
        <Modal>
          <div className="modal-body" style={{ width: 'min(1000px, 94vw)' }}>
            <h3>Lượt {formatTime(openRun.startedAt)} <StatusBadge status={openRun.status} /></h3>
            {openRun.errorMessage && <p className="form-error">{openRun.errorMessage}</p>}
            {stepsError && <p className="form-error">{stepsError}</p>}
            <DataTable
              columns={STEP_COLUMNS}
              rows={steps || []}
              emptyMessage={!steps ? (stepsError ? 'Không tải được chi tiết.' : 'Đang tải...')
                : openRun.status === 'RUNNING' ? 'Đang quét mức phân mảnh của các index, có thể mất vài phút...'
                  : openRun.status === 'SUCCESS' ? 'Lượt này không có index hay bảng nào cần xử lý.' : 'Chưa xử lý được index nào.'}
            />
            <div className="modal-actions"><button type="button" onClick={() => setOpenRunId(null)}>Đóng</button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
