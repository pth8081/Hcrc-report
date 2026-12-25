// pages/SyncJobsPage.jsx — Trang "Đồng bộ": danh sách job + form tạo mới.
// Job Type="table": duyệt bảng/VIEW/cột THẬT của nguồn đã chọn (không gõ tay
// tên bảng/cột — xem tài liệu kiến trúc "Quản Trị ETL HCRC", mục 03), tuỳ
// chọn thêm 1 bảng/view liên kết cùng nguồn (mục 02/04) — VIEW dùng được y
// hệt bảng thật, hữu ích khi cần gộp hơn 1 bảng liên kết hoặc chỉ lộ đúng
// cột cần qua tài khoản chỉ đọc (xem lib/schemaBrowser.js). Job Type="custom":
// chọn 1 connector đã viết sẵn trong etl/sources/.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/AuthContext';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import Modal from '../components/Modal';

const EMPTY_FORM = {
  name: '', type: 'table', dataSourceId: '', targetDomain: '', cronExpression: '*/15 * * * *',
  sourceSchema: '', sourceTable: '', keyColumn: '', dateColumn: '', updatedAtColumn: '',
  dimensionColumns: [], measureColumns: [],
  useJoin: false, joinSchema: '', joinTable: '', joinType: 'LEFT',
  mainJoinColumn: '', lookupJoinColumn: '', lookupDimensionColumns: [],
  customConnectorKey: '', keepHistory: false, rescanLookbackDays: 0
};

function toggleInList(list, value) {
  return list.includes(value) ? list.filter(v => v !== value) : [...list, value];
}

export default function SyncJobsPage() {
  const { canEdit } = useAuth();
  const isAdmin = canEdit('sync-jobs');
  const [jobs, setJobs] = useState([]);
  const [dataSources, setDataSources] = useState([]);
  const [customConnectors, setCustomConnectors] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [mainTables, setMainTables] = useState([]);
  const [mainColumns, setMainColumns] = useState([]);
  const [joinTables, setJoinTables] = useState([]);
  const [joinColumns, setJoinColumns] = useState([]);
  const [fkSuggestions, setFkSuggestions] = useState([]);
  const [error, setError] = useState('');
  // Sửa job: chỉ đổi được Name/CronExpression/TargetDomain/KeepHistory/
  // Dimension+MeasureColumns — PUT /sync-jobs/:id KHÔNG nhận
  // DataSourceId/SourceSchema/SourceTable/cấu hình join (đổi bảng nguồn thì
  // phải xoá job cũ, tạo job mới), nên dùng modal riêng thay vì tái dùng
  // form Thêm mới ở trên.
  const [editingJob, setEditingJob] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editColumns, setEditColumns] = useState([]);
  // Nhân bản (bản 9.22, theo yêu cầu người dùng) — { job, newName } đang
  // nhân bản, hoặc null. Job mới tạo ở trạng thái TẮT (xem backend), admin
  // tự bật lại sau khi kiểm tra/chỉnh đúng ý (vd đổi Nguồn dữ liệu qua "Sửa").
  const [duplicatingJob, setDuplicatingJob] = useState(null);
  const [savingDuplicate, setSavingDuplicate] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importResult, setImportResult] = useState(null);
  const [importError, setImportError] = useState('');
  const [creating, setCreating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [runningId, setRunningId] = useState(null);
  const [checkingSchemaId, setCheckingSchemaId] = useState(null);
  const [togglingId, setTogglingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  // Chọn nhiều + xoá hàng loạt (bản 8.62) — selection dùng chung cho cả bảng
  // nhóm theo siêu thị (nhiều DataTable, 1 Set id chung) và bảng phẳng.
  // Bật/tắt hàng loạt thêm ở bản 8.80, theo yêu cầu người dùng.
  const selection = useRowSelection();
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkEnabling, setBulkEnabling] = useState(false);
  const [bulkDisabling, setBulkDisabling] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exportingJobs, setExportingJobs] = useState(false);
  const [importing, setImporting] = useState(false);
  // Bộ lọc/nhóm theo siêu thị (bản 8.44) — CHỈ gọn cách XEM danh sách, KHÔNG
  // đổi kiến trúc 1 job/1 loại dữ liệu (xem phân tích đã trao đổi với người
  // dùng: gộp nhiều domain vào 1 job sẽ mất lịch chạy/watermark/log riêng
  // từng domain). storeSearch lọc theo tên job hoặc tên nguồn dữ liệu;
  // groupByStore gộp các job cùng DataSourceId vào 1 khối thu/mở được.
  const [storeSearch, setStoreSearch] = useState('');
  const [groupByStore, setGroupByStore] = useState(true);
  const [openStores, setOpenStores] = useState(() => new Set());

  function openEdit(job) {
    setEditingJob(job);
    setEditForm({
      name: job.Name, cronExpression: job.CronExpression, targetDomain: job.TargetDomain,
      keepHistory: !!job.KeepHistory,
      rescanLookbackDays: Number(job.RescanLookbackDays) || 0,
      dimensionColumns: JSON.parse(job.DimensionColumnsJson || '[]'),
      measureColumns: JSON.parse(job.MeasureColumnsJson || '[]')
    });
    setEditColumns([]);
    if (job.Type === 'table' && job.DataSourceId && job.SourceSchema && job.SourceTable) {
      api.get(`/data-sources/${job.DataSourceId}/tables/${job.SourceSchema}/${job.SourceTable}/columns`)
        .then(setEditColumns).catch(err => setError(err.message));
    }
  }

  function closeEdit() {
    setEditingJob(null);
    setEditForm(null);
    setEditColumns([]);
  }

  async function submitEdit(e) {
    e.preventDefault();
    setError('');
    setSavingEdit(true);
    try {
      await api.put(`/sync-jobs/${editingJob.Id}`, { ...editForm, isActive: !!editingJob.IsActive });
      closeEdit();
      reload();
    } catch (err) { setError(err.message); } finally { setSavingEdit(false); }
  }

  function reload() {
    api.get('/sync-jobs').then(setJobs).catch(err => setError(err.message));
  }
  useEffect(() => {
    reload();
    api.get('/data-sources').then(setDataSources).catch(err => setError(err.message));
    api.get('/sync-jobs/custom-connectors').then(setCustomConnectors).catch(err => setError(err.message));
  }, []);

  // Chọn nguồn -> nạp danh sách bảng thật.
  useEffect(() => {
    if (!form.dataSourceId || form.type !== 'table') return;
    api.get(`/data-sources/${form.dataSourceId}/tables`).then(rows => { setMainTables(rows); setJoinTables(rows); }).catch(err => setError(err.message));
  }, [form.dataSourceId, form.type]);

  // Chọn bảng chính -> nạp cột thật + khoá ngoại (gợi ý nối).
  useEffect(() => {
    if (!form.sourceSchema || !form.sourceTable) { setMainColumns([]); setFkSuggestions([]); return; }
    api.get(`/data-sources/${form.dataSourceId}/tables/${form.sourceSchema}/${form.sourceTable}/columns`).then(setMainColumns).catch(err => setError(err.message));
    api.get(`/data-sources/${form.dataSourceId}/tables/${form.sourceSchema}/${form.sourceTable}/foreign-keys`).then(setFkSuggestions).catch(() => setFkSuggestions([]));
  }, [form.dataSourceId, form.sourceSchema, form.sourceTable]);

  // Chọn bảng liên kết -> nạp cột thật.
  useEffect(() => {
    if (!form.useJoin || !form.joinSchema || !form.joinTable) { setJoinColumns([]); return; }
    api.get(`/data-sources/${form.dataSourceId}/tables/${form.joinSchema}/${form.joinTable}/columns`).then(setJoinColumns).catch(err => setError(err.message));
  }, [form.useJoin, form.dataSourceId, form.joinSchema, form.joinTable]);

  function pickMainTable(value) {
    const [schemaName, tableName] = value.split('.');
    setForm({ ...form, sourceSchema: schemaName, sourceTable: tableName, keyColumn: '', dateColumn: '', updatedAtColumn: '', dimensionColumns: [], measureColumns: [] });
  }

  function pickJoinTable(value) {
    const [schemaName, tableName] = value.split('.');
    setForm({ ...form, joinSchema: schemaName, joinTable: tableName, mainJoinColumn: '', lookupJoinColumn: '', lookupDimensionColumns: [] });
  }

  function applyFkSuggestion(fk) {
    setForm({ ...form, mainJoinColumn: fk.columnName, joinSchema: fk.refSchema, joinTable: fk.refTable, lookupJoinColumn: fk.refColumn });
  }

  async function createJob(e) {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const body = { ...form };
      if (!body.useJoin) {
        body.joinSchema = null; body.joinTable = null; body.joinType = null;
        body.mainJoinColumn = null; body.lookupJoinColumn = null; body.lookupDimensionColumns = [];
      }
      await api.post('/sync-jobs', body);
      setForm(EMPTY_FORM);
      reload();
    } catch (err) { setError(err.message); } finally { setCreating(false); }
  }

  async function runNow(job) {
    setRunningId(job.Id);
    try {
      await api.post(`/sync-jobs/${job.Id}/run-now`);
      alert(`Đã chạy "${job.Name}" — xem kết quả ở trang Log.`);
    } catch (err) { setError(err.message); } finally { setRunningId(null); }
  }

  // Đối chiếu LẠI job đã lưu với schema THẬT hiện tại của nguồn — bắt được
  // trường hợp bảng/cột nguồn bị đổi/xoá SAU khi job đã tạo, không đợi tới
  // lúc job chạy thật mới báo lỗi SQL. Đọc-only nên KHÔNG gói trong isAdmin
  // (viewer bấm được, cùng mức xem như phần còn lại của trang).
  async function checkSchema(job) {
    setCheckingSchemaId(job.Id);
    try {
      const result = await api.post(`/sync-jobs/${job.Id}/check-schema`);
      if (result.skipped) alert(result.message);
      else if (result.ok) alert(`✅ "${job.Name}": schema khớp với nguồn hiện tại.`);
      else alert(`⛔ "${job.Name}": ${result.error}`);
    } catch (err) { setError(err.message); } finally { setCheckingSchemaId(null); }
  }

  async function toggleActive(job) {
    setTogglingId(job.Id);
    try {
      await api.put(`/sync-jobs/${job.Id}`, {
        name: job.Name, cronExpression: job.CronExpression, targetDomain: job.TargetDomain,
        dimensionColumns: JSON.parse(job.DimensionColumnsJson || '[]'),
        measureColumns: JSON.parse(job.MeasureColumnsJson || '[]'),
        keepHistory: !!job.KeepHistory,
        rescanLookbackDays: Number(job.RescanLookbackDays) || 0,
        isActive: !job.IsActive
      });
      reload();
    } catch (err) { setError(err.message); } finally { setTogglingId(null); }
  }

  function openDuplicate(job) {
    setDuplicatingJob({ job, newName: `${job.Name} (bản sao)` });
  }

  async function saveDuplicate(e) {
    e.preventDefault();
    setError('');
    setSavingDuplicate(true);
    try {
      await api.post(`/sync-jobs/${duplicatingJob.job.Id}/duplicate`, { name: duplicatingJob.newName });
      setDuplicatingJob(null);
      reload();
    } catch (err) { setError(err.message); } finally { setSavingDuplicate(false); }
  }

  async function deleteJob(job) {
    if (!confirm(`Xoá job "${job.Name}"?`)) return;
    setDeletingId(job.Id);
    try {
      await api.del(`/sync-jobs/${job.Id}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingId(null); }
  }

  // Xoá hàng loạt (bản 8.62, sửa KHẢ NĂNG CHỊU LỖI ở bản 8.80 — theo yêu
  // cầu người dùng, báo cáo "xoá nhiều không được"): lỗi 1 job (vd mất kết
  // nối tạm thời) KHÔNG còn chặn các job khác trong cùng lượt xoá — cùng
  // tinh thần sửa ở DataSourcesPage.jsx.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} job đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/sync-jobs/${id}`);
        } catch (err) {
          const job = jobs.find((j) => j.Id === id);
          failed.push(`${job?.Name || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} job — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  // Bật/tắt hàng loạt (bản 8.80, theo yêu cầu người dùng) — gọi LẶP LẠI
  // đúng PUT /:id đã có (như nút "Bật"/"Tắt" từng dòng), ép isActive THEO
  // Ý MUỐN (không đảo ngược riêng từng dòng).
  async function setActiveForSelected(forceActive) {
    if (selection.selectedIds.size === 0) return;
    const setBusy = forceActive ? setBulkEnabling : setBulkDisabling;
    setBusy(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        const job = jobs.find((j) => j.Id === id);
        if (!job) continue;
        try {
          await api.put(`/sync-jobs/${id}`, {
            name: job.Name, cronExpression: job.CronExpression, targetDomain: job.TargetDomain,
            dimensionColumns: JSON.parse(job.DimensionColumnsJson || '[]'),
            measureColumns: JSON.parse(job.MeasureColumnsJson || '[]'),
            keepHistory: !!job.KeepHistory,
            rescanLookbackDays: Number(job.RescanLookbackDays) || 0,
            isActive: forceActive
          });
        } catch (err) {
          failed.push(`${job.Name}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không cập nhật được ${failed.length} job — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBusy(false); }
  }

  async function downloadTemplate() {
    setImportError('');
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/sync-jobs/template', 'mau-sync-jobs.xlsx');
    } catch (err) {
      setImportError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  // Xuất danh sách job Type="table" hiện có ra Excel (bản 9.32, theo yêu cầu
  // người dùng) — đúng khuôn cột với "Tải file mẫu"/"Nhập hàng loạt", sửa
  // xong nộp thẳng lại qua "Nhập hàng loạt" thay vì gõ tay từng job.
  async function exportJobs() {
    setImportError('');
    setExportingJobs(true);
    try {
      await api.downloadFile('/sync-jobs/export', 'sync-jobs.xlsx');
    } catch (err) {
      setImportError(err.message);
    } finally {
      setExportingJobs(false);
    }
  }

  function dataSourceName(id) {
    const ds = dataSources.find(s => s.Id === id);
    return ds ? ds.Name : '— (không rõ nguồn) —';
  }

  function toggleStoreOpen(key) {
    setOpenStores(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }

  function jobColumns(showStore) {
    return [
      { key: 'Name', label: 'Tên' },
      showStore && { key: 'store', label: 'Nguồn dữ liệu', render: (j) => dataSourceName(j.DataSourceId) },
      { key: 'Type', label: 'Loại', render: (j) => (j.Type === 'table' ? 'Theo bảng' : j.Type === 'push' ? 'Đẩy ra ngoài' : j.Type === 'loyalty' ? 'Tích điểm' : 'Tuỳ biến') },
      { key: 'TargetDomain', label: 'Domain' },
      { key: 'CronExpression', label: 'Lịch chạy' },
      { key: 'KeepHistory', label: 'Giữ lịch sử', render: (j) => (j.KeepHistory ? 'Có' : 'Không') },
      { key: 'RescanLookbackDays', label: 'Quét lại (ngày)', render: (j) => (Number(j.RescanLookbackDays) || 0) || '—' },
      { key: 'IsActive', label: 'Trạng thái', render: (j) => (j.IsActive ? 'Bật' : 'Tắt') },
      {
        key: 'checkSchema', label: '', render: (j) => (
          <button type="button" onClick={() => checkSchema(j)} disabled={checkingSchemaId === j.Id}>
            {checkingSchemaId === j.Id ? 'Đang kiểm tra...' : 'Kiểm tra schema'}
          </button>
        )
      },
      isAdmin && {
        key: 'actions', label: '', render: (j) => (
          <>
            <button type="button" onClick={() => openEdit(j)}>Sửa</button>{' '}
            <button type="button" onClick={() => openDuplicate(j)}>Nhân bản</button>{' '}
            <button type="button" onClick={() => runNow(j)} disabled={runningId === j.Id}>
              {runningId === j.Id ? 'Đang chạy...' : 'Chạy thử'}
            </button>{' '}
            <button type="button" onClick={() => toggleActive(j)} disabled={togglingId === j.Id}>
              {togglingId === j.Id ? 'Đang xử lý...' : (j.IsActive ? 'Tắt' : 'Bật')}
            </button>{' '}
            <button type="button" onClick={() => deleteJob(j)} disabled={deletingId === j.Id}>
              {deletingId === j.Id ? 'Đang xoá...' : 'Xoá'}
            </button>
          </>
        )
      }
    ].filter(Boolean);
  }

  // storeSearch khớp theo tên job HOẶC tên nguồn dữ liệu (không phân biệt
  // hoa/thường) — gõ đúng tên siêu thị là lọc được ngay cả khi tên job
  // không chứa tên siêu thị.
  const storeQuery = storeSearch.trim().toLowerCase();
  const filteredJobs = !storeQuery ? jobs : jobs.filter(j =>
    j.Name.toLowerCase().includes(storeQuery) || dataSourceName(j.DataSourceId).toLowerCase().includes(storeQuery)
  );

  const storeGroups = (() => {
    const map = new Map();
    for (const j of filteredJobs) {
      const key = j.DataSourceId || 0;
      if (!map.has(key)) map.set(key, { key, name: dataSourceName(j.DataSourceId), jobs: [] });
      map.get(key).jobs.push(j);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  })();

  async function submitImport(e) {
    e.preventDefault();
    setImportError('');
    setImportResult(null);
    if (!importFile) return setImportError('Chọn file .xlsx trước');

    const formData = new FormData();
    formData.append('file', importFile);
    setImporting(true);
    try {
      const result = await api.post('/sync-jobs/import', formData, true);
      setImportResult(result);
      setImportFile(null);
      reload();
    } catch (err) {
      setImportError(err.message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="page page--wide">
      <h1>Đồng bộ</h1>
      {error && <p className="form-error">{error}</p>}

      <div className="sync-jobs-filter-row">
        <input
          type="search"
          placeholder="Tìm theo tên siêu thị hoặc tên job…"
          value={storeSearch}
          onChange={(e) => setStoreSearch(e.target.value)}
        />
        <label className="checkbox-row">
          <input type="checkbox" checked={groupByStore} onChange={(e) => setGroupByStore(e.target.checked)} />
          Nhóm theo siêu thị
        </label>
      </div>

      {groupByStore ? (
        storeGroups.length === 0
          ? <p className="form-hint">Không có job khớp với tìm kiếm.</p>
          : storeGroups.map(g => {
              const isOpen = storeQuery ? true : openStores.has(g.key);
              return (
                <div className="sync-jobs-store-group" key={g.key}>
                  <button type="button" className="sync-jobs-store-header" onClick={() => toggleStoreOpen(g.key)}>
                    <span>{isOpen ? '▾' : '▸'} {g.name}</span>
                    <span className="sync-jobs-store-count">{g.jobs.length} job</span>
                  </button>
                  {isOpen && <DataTable columns={jobColumns(false)} rows={g.jobs} emptyMessage="" selection={isAdmin ? selection : null} />}
                </div>
              );
            })
      ) : (
        <DataTable columns={jobColumns(true)} rows={filteredJobs} emptyMessage="Chưa có job đồng bộ nào." selection={isAdmin ? selection : null} />
      )}

      {isAdmin && selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={() => setActiveForSelected(true)} disabled={bulkEnabling || bulkDisabling || bulkDeleting}>
            {bulkEnabling ? 'Đang bật...' : `Bật ${selection.selectedIds.size} job đã chọn`}
          </button>
          <button type="button" onClick={() => setActiveForSelected(false)} disabled={bulkEnabling || bulkDisabling || bulkDeleting}>
            {bulkDisabling ? 'Đang tắt...' : `Tắt ${selection.selectedIds.size} job đã chọn`}
          </button>
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting || bulkEnabling || bulkDisabling}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} job đã chọn`}
          </button>
        </div>
      )}

      {isAdmin && (
        <>
          <h3>Thêm đồng bộ mới</h3>
          <form className="stacked-form wizard-form" onSubmit={createJob}>
            <input placeholder="Tên job" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />

            <div className="tabs">
              <button type="button" className={form.type === 'table' ? 'active' : ''} onClick={() => setForm({ ...EMPTY_FORM, name: form.name, type: 'table' })}>Theo bảng</button>
              <button type="button" className={form.type === 'custom' ? 'active' : ''} onClick={() => setForm({ ...EMPTY_FORM, name: form.name, type: 'custom' })}>Tuỳ biến</button>
            </div>

            {form.type === 'table' ? (
              <>
                <select value={form.dataSourceId} onChange={(e) => setForm({ ...form, dataSourceId: e.target.value, sourceSchema: '', sourceTable: '' })} required>
                  <option value="">— Chọn nguồn dữ liệu —</option>
                  {dataSources.map(s => <option key={s.Id} value={s.Id}>{s.Name}</option>)}
                </select>

                {form.dataSourceId && (
                  <select value={form.sourceSchema && form.sourceTable ? `${form.sourceSchema}.${form.sourceTable}` : ''} onChange={(e) => pickMainTable(e.target.value)} required>
                    <option value="">— Chọn bảng/view chính —</option>
                    {mainTables.map(t => <option key={`${t.schemaName}.${t.tableName}`} value={`${t.schemaName}.${t.tableName}`}>{t.schemaName}.{t.tableName} ({t.tableType === 'VIEW' ? 'view' : 'bảng'})</option>)}
                  </select>
                )}

                {mainColumns.length > 0 && (
                  <fieldset>
                    <legend>Cột bảng chính</legend>
                    <label>Cột khoá (EntityCode)
                      <select value={form.keyColumn} onChange={(e) => setForm({ ...form, keyColumn: e.target.value })} required>
                        <option value="">—</option>
                        {mainColumns.map(c => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
                      </select>
                    </label>
                    <label>Cột ngày (EventDate)
                      <select value={form.dateColumn} onChange={(e) => setForm({ ...form, dateColumn: e.target.value })} required>
                        <option value="">—</option>
                        {mainColumns.map(c => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
                      </select>
                    </label>
                    <label>Cột thời gian cập nhật (watermark)
                      <select value={form.updatedAtColumn} onChange={(e) => setForm({ ...form, updatedAtColumn: e.target.value })} required>
                        <option value="">—</option>
                        {mainColumns.map(c => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
                      </select>
                    </label>
                    <div className="column-picker">
                      <span>Cột đưa vào Dimensions</span>
                      {mainColumns.map(c => (
                        <label key={c.columnName} className="checkbox-row">
                          <input type="checkbox" checked={form.dimensionColumns.includes(c.columnName)} onChange={() => setForm({ ...form, dimensionColumns: toggleInList(form.dimensionColumns, c.columnName) })} />
                          {c.columnName}
                        </label>
                      ))}
                    </div>
                    <div className="column-picker">
                      <span>Cột đưa vào Measures</span>
                      {mainColumns.map(c => (
                        <label key={c.columnName} className="checkbox-row">
                          <input type="checkbox" checked={form.measureColumns.includes(c.columnName)} onChange={() => setForm({ ...form, measureColumns: toggleInList(form.measureColumns, c.columnName) })} />
                          {c.columnName}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}

                {mainColumns.length > 0 && (
                  <label className="checkbox-row">
                    <input type="checkbox" checked={form.useJoin} onChange={(e) => setForm({ ...form, useJoin: e.target.checked })} />
                    Thêm bảng/view liên kết (cùng nguồn)
                  </label>
                )}

                {form.useJoin && (
                  <fieldset>
                    <legend>Bảng/view liên kết</legend>
                    {fkSuggestions.length > 0 && (
                      <div className="fk-suggestions">
                        <span>Gợi ý theo khoá ngoại có sẵn:</span>
                        {fkSuggestions.map(fk => (
                          <button type="button" key={fk.columnName} onClick={() => applyFkSuggestion(fk)}>
                            {fk.columnName} → {fk.refSchema}.{fk.refTable}.{fk.refColumn}
                          </button>
                        ))}
                      </div>
                    )}
                    <select value={form.joinSchema && form.joinTable ? `${form.joinSchema}.${form.joinTable}` : ''} onChange={(e) => pickJoinTable(e.target.value)}>
                      <option value="">— Chọn bảng/view liên kết —</option>
                      {joinTables.map(t => <option key={`${t.schemaName}.${t.tableName}`} value={`${t.schemaName}.${t.tableName}`}>{t.schemaName}.{t.tableName} ({t.tableType === 'VIEW' ? 'view' : 'bảng'})</option>)}
                    </select>
                    <select value={form.joinType} onChange={(e) => setForm({ ...form, joinType: e.target.value })}>
                      <option value="LEFT">LEFT JOIN</option>
                      <option value="INNER">INNER JOIN</option>
                    </select>
                    <label>Cột nối (bảng chính)
                      <select value={form.mainJoinColumn} onChange={(e) => setForm({ ...form, mainJoinColumn: e.target.value })}>
                        <option value="">—</option>
                        {mainColumns.map(c => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
                      </select>
                    </label>
                    <label>Cột nối (bảng liên kết)
                      <select value={form.lookupJoinColumn} onChange={(e) => setForm({ ...form, lookupJoinColumn: e.target.value })}>
                        <option value="">—</option>
                        {joinColumns.map(c => <option key={c.columnName} value={c.columnName}>{c.columnName}</option>)}
                      </select>
                    </label>
                    {joinColumns.length > 0 && (
                      <div className="column-picker">
                        <span>Cột lấy từ bảng liên kết (thêm vào Dimensions)</span>
                        {joinColumns.map(c => (
                          <label key={c.columnName} className="checkbox-row">
                            <input type="checkbox" checked={form.lookupDimensionColumns.includes(c.columnName)} onChange={() => setForm({ ...form, lookupDimensionColumns: toggleInList(form.lookupDimensionColumns, c.columnName) })} />
                            {c.columnName}
                          </label>
                        ))}
                      </div>
                    )}
                  </fieldset>
                )}
              </>
            ) : (
              <select value={form.customConnectorKey} onChange={(e) => {
                const conn = customConnectors.find(c => c.key === e.target.value);
                setForm({ ...form, customConnectorKey: e.target.value, targetDomain: form.targetDomain || conn?.domain || '' });
              }} required>
                <option value="">— Chọn connector đã viết sẵn —</option>
                {customConnectors.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            )}

            <input placeholder="Domain (dwh.ReportFacts.Domain)" value={form.targetDomain} onChange={(e) => setForm({ ...form, targetDomain: e.target.value })} required />
            <input placeholder="Lịch chạy (cron)" value={form.cronExpression} onChange={(e) => setForm({ ...form, cronExpression: e.target.value })} required />
            <label className="checkbox-row">
              <input type="checkbox" checked={form.keepHistory} onChange={(e) => setForm({ ...form, keepHistory: e.target.checked })} />
              Giữ lịch sử theo ngày (mỗi EventDate 1 dòng riêng, không ghi đè — bật cho domain cần so cùng kỳ năm trước)
            </label>
            <label>
              Quét lại thêm (số ngày gần nhất)
              <input
                type="number" min="0"
                value={form.rescanLookbackDays}
                onChange={(e) => setForm({ ...form, rescanLookbackDays: Math.max(0, Number(e.target.value) || 0) })}
              />
            </label>
            <p className="hint">
              0 (mặc định) = chỉ quét đúng ngày hiện tại (hành vi cũ). Đặt &gt; 0 (vd 7) nếu dữ
              liệu nguồn vẫn còn bị điều chỉnh SAU KHI ngày đó đã "đóng" (vd giá vốn/lãi gộp
              DSMART tính lại muộn) — mỗi lượt chạy sẽ quét lại thêm N ngày gần nhất để bắt kịp,
              không chỉ đúng 1 ngày hiện tại.
            </p>
            <button type="submit" disabled={creating}>{creating ? 'Đang tạo...' : 'Tạo job đồng bộ'}</button>
          </form>

          <h3>Nhập hàng loạt</h3>
          <p>
            Tải lên file Excel (.xlsx) để tạo/sửa NHIỀU job cùng lúc — dùng khi nhiều nguồn
            dữ liệu (vd nhiều chi nhánh) cần job đọc CÙNG 1 bảng/view/cấu hình cột, chỉ khác
            nguồn. CHỈ áp dụng job Loại "Theo bảng" (job "Tuỳ biến" tạo qua form ở trên). Dòng
            1 là header, cột bắt buộc: <code>Name</code>, <code>DataSourceName</code> (đúng
            Tên nguồn dữ liệu đã có), <code>TargetDomain</code>, <code>SourceSchema</code>,{' '}
            <code>SourceTable</code>, <code>KeyColumn</code>, <code>DateColumn</code>,{' '}
            <code>UpdatedAtColumn</code>. Cột tuỳ chọn: <code>DimensionColumns</code>,{' '}
            <code>MeasureColumns</code> (nhiều cột cách nhau bằng dấu phẩy), <code>CronExpression</code>{' '}
            (mặc định <code>*/15 * * * *</code>), <code>KeepHistory</code>, <code>IsActive</code>{' '}
            (để trống dùng mặc định).
          </p>
          <p>
            Khoá để CẬP NHẬT thay vì tạo trùng là <code>Name</code>. Job đã có nhưng khác{' '}
            <code>DataSourceName</code>/<code>SourceSchema</code>/<code>SourceTable</code> với
            dòng Excel bị BÁO LỖI, KHÔNG tự đổi (đúng quy tắc Sửa job hiện có — đổi nguồn/bảng
            nguồn phải xoá job cũ, tạo job mới). Mỗi dòng được đối chiếu với schema THẬT của
            nguồn (gọi mạng) trước khi ghi, nên có thể mất vài giây/dòng với file nhiều dòng.
          </p>
          {importError && <p className="form-error">{importError}</p>}
          <div className="inline-actions">
            <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
              {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
            </button>
            <button type="button" onClick={exportJobs} disabled={exportingJobs}>
              {exportingJobs ? 'Đang xuất...' : 'Xuất Excel (danh sách hiện có)'}
            </button>
          </div>
          <form className="stacked-form" onSubmit={submitImport}>
            <input type="file" accept=".xlsx" onChange={(e) => setImportFile(e.target.files?.[0] ?? null)} required />
            <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập hàng loạt'}</button>
          </form>
          {importResult && (
            <div>
              <p>✅ Đã thêm mới {importResult.inserted}, cập nhật {importResult.updated} dòng.</p>
              {importResult.rowErrors?.length > 0 && (
                <>
                  <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
                  <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </>
              )}
            </div>
          )}
        </>
      )}

      {editingJob && editForm && (
        <Modal>
          <div className="modal-body">
            <h3>Sửa job "{editingJob.Name}"</h3>
            <p className="hint">
              Nguồn dữ liệu/bảng/cột nối vẫn giữ nguyên ({editingJob.Type === 'table' ? `${editingJob.SourceSchema}.${editingJob.SourceTable}` : 'connector tuỳ biến'}) —
              đổi bảng nguồn thì xoá job này rồi tạo job mới.
            </p>
            <form className="stacked-form" onSubmit={submitEdit}>
              <input placeholder="Tên job" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
              <input placeholder="Domain (dwh.ReportFacts.Domain)" value={editForm.targetDomain} onChange={(e) => setEditForm({ ...editForm, targetDomain: e.target.value })} required />
              <input placeholder="Lịch chạy (cron)" value={editForm.cronExpression} onChange={(e) => setEditForm({ ...editForm, cronExpression: e.target.value })} required />
              <label className="checkbox-row">
                <input type="checkbox" checked={editForm.keepHistory} onChange={(e) => setEditForm({ ...editForm, keepHistory: e.target.checked })} />
                Giữ lịch sử theo ngày
              </label>
              <label>
                Quét lại thêm (số ngày gần nhất)
                <input
                  type="number" min="0"
                  value={editForm.rescanLookbackDays}
                  onChange={(e) => setEditForm({ ...editForm, rescanLookbackDays: Math.max(0, Number(e.target.value) || 0) })}
                />
              </label>

              {editingJob.Type === 'table' && editColumns.length > 0 && (
                <>
                  <div className="column-picker">
                    <span>Cột đưa vào Dimensions</span>
                    {editColumns.map(c => (
                      <label key={c.columnName} className="checkbox-row">
                        <input type="checkbox" checked={editForm.dimensionColumns.includes(c.columnName)} onChange={() => setEditForm({ ...editForm, dimensionColumns: toggleInList(editForm.dimensionColumns, c.columnName) })} />
                        {c.columnName}
                      </label>
                    ))}
                  </div>
                  <div className="column-picker">
                    <span>Cột đưa vào Measures</span>
                    {editColumns.map(c => (
                      <label key={c.columnName} className="checkbox-row">
                        <input type="checkbox" checked={editForm.measureColumns.includes(c.columnName)} onChange={() => setEditForm({ ...editForm, measureColumns: toggleInList(editForm.measureColumns, c.columnName) })} />
                        {c.columnName}
                      </label>
                    ))}
                  </div>
                </>
              )}

              <div className="inline-actions">
                <button type="submit" disabled={savingEdit}>{savingEdit ? 'Đang lưu...' : 'Cập nhật job'}</button>
                <button type="button" onClick={closeEdit}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}

      {duplicatingJob && (
        <Modal>
          <div className="modal-body">
            <h3>Nhân bản job "{duplicatingJob.job.Name}"</h3>
            <p className="hint">
              Tạo 1 job MỚI giống hệt job này — giữ nguyên nguồn dữ liệu, bảng/cột nối, lịch
              chạy... Chỉ cần đặt tên khác. Job mới tạo ra sẽ ở trạng thái TẮT — bật lại sau khi
              kiểm tra, tránh chạy trùng với job gốc.
            </p>
            <form className="stacked-form" onSubmit={saveDuplicate}>
              <input
                placeholder="Tên job mới"
                value={duplicatingJob.newName}
                onChange={(e) => setDuplicatingJob({ ...duplicatingJob, newName: e.target.value })}
                required
                autoFocus
              />
              <div className="inline-actions">
                <button type="submit" disabled={savingDuplicate}>{savingDuplicate ? 'Đang nhân bản...' : 'Tạo bản sao'}</button>
                <button type="button" onClick={() => setDuplicatingJob(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
