// modules/system/report-catalog/ReportCatalogPanel.jsx — CRUD app.ReportCatalog.
// DefinitionJson sửa dạng textarea (JSON thô) — chưa có form có cấu trúc cho
// từng loại filter, đủ dùng ở bước khung này (xem rp-server/README.md
// mục "Thêm một báo cáo mới" cho ví dụ JSON). SourceType quyết định báo cáo
// lấy dữ liệu ở đâu:
//   "directDb"    — chọn Nguồn dữ liệu bổ sung (hoặc mặc định DWH).
//   "apiReport"/
//   "apiRealtime" — chọn Kết nối API Server + mã đích ở bên đó.
//   "externalApi" — chọn Kết nối API đối tác + đường dẫn/JSON path — 3
//                   trường này (externalPath/externalShape/externalListPath)
//                   có input riêng nhưng LƯU BÊN TRONG definitionJson (gộp
//                   vào lúc submit), không phải cột DB riêng như apiTarget.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../../lib/api';
import DataTable from '../../../components/DataTable';
import { useRowSelection } from '../../../lib/useRowSelection';

const EMPTY_FORM = {
  reportId: '', title: '', domain: '', menuItemId: '', subGroupId: '', dataSourceId: '', definitionJson: '',
  sourceType: 'directDb', apiConnectionId: '', apiTarget: '',
  externalConnectionId: '', externalPath: '', externalShape: 'lookup', externalListPath: ''
};
// reports-adhoc ("Báo cáo MKT", xem scripts/seedForecastPostReport.js/
// scripts/seedKhachHangChanDungReport.js) — SỬA LỖI THẬT phát hiện trên
// production: trang "Báo cáo" đã có 4 tab (Kinh doanh/Vận hành/Mua hàng/
// MKT) từ khi làm Forecast Post/Báo cáo thẻ khách hàng, nhưng ô "Menu"
// của form này CHƯA BAO GIỜ được thêm "reports-adhoc" — admin KHÔNG THỂ
// chuyển bất kỳ báo cáo nào sang tab "Báo cáo MKT" qua form này (dropdown
// chỉ liệt kê đúng 3 menu cũ).
const REPORT_MENU_CODES = new Set(['reports-kinh-doanh', 'reports-van-hanh', 'reports-mua-hang', 'reports-adhoc']);
const SOURCE_TYPE_LABELS = {
  directDb: 'Trực tiếp CSDL',
  apiReport: 'Qua API Server — Báo cáo tổng hợp',
  apiRealtime: 'Qua API Server — Realtime',
  externalApi: 'Qua API đối tác (bên ngoài)',
  composite: 'Ghép nhiều nguồn (composite)'
};

export default function ReportCatalogPanel() {
  const [reports, setReports] = useState([]);
  const [menuItems, setMenuItems] = useState([]);
  const [subGroups, setSubGroups] = useState([]);
  const [dataSources, setDataSources] = useState([]);
  const [apiConnections, setApiConnections] = useState([]);
  const [externalConnections, setExternalConnections] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState('');
  const [testFilters, setTestFilters] = useState('{}');
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState('');
  const [testing, setTesting] = useState(false);
  // null = đang tạo mới; có giá trị = đang sửa ĐÚNG report đó (khoá ô "Mã báo
  // cáo" — PUT theo reportId trong URL, không đổi được khoá chính qua form).
  const [editingReportId, setEditingReportId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingReportId, setDeletingReportId] = useState(null);
  const selection = useRowSelection(row => row.ReportId);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  // Lọc danh sách bên dưới theo "Trang báo cáo" (bản 11.17, theo yêu cầu
  // người dùng — danh sách báo cáo ngày càng dài, cần lọc nhanh theo loại
  // "Báo cáo kinh doanh"/"Báo cáo vận hành"/"Báo cáo Mua hàng") — '' = tất
  // cả. CHỈ lọc phía client (reports đã tải hết 1 lần), dùng LẠI đúng
  // `menuItems` đã có sẵn (REPORT_MENU_CODES) — KHÔNG có "Báo cáo tự do"
  // trong danh sách vì đó là tính năng RIÊNG (adhocReports.js), không phải
  // báo cáo nằm trong app.ReportCatalog.
  const [filterMenuItemId, setFilterMenuItemId] = useState('');

  function reload() {
    api.get('/system/report-catalog').then(setReports).catch(err => setError(err.message));
    api.get('/system/menu-items').then(rows => setMenuItems(rows.filter(m => REPORT_MENU_CODES.has(m.Code)))).catch(err => setError(err.message));
    api.get('/system/report-catalog/subgroups').then(setSubGroups).catch(err => setError(err.message));
    api.get('/system/data-sources').then(setDataSources).catch(err => setError(err.message));
    api.get('/system/api-connections').then(setApiConnections).catch(err => setError(err.message));
    api.get('/system/external-connections').then(setExternalConnections).catch(err => setError(err.message));
    api.get('/system/report-catalog/templates').then(setTemplates).catch(err => setError(err.message));
  }
  useEffect(reload, []);

  // externalPath/externalShape/externalListPath gộp vào definitionJson trước
  // khi gửi — trả {definitionJson, error}.
  function buildDefinitionJson() {
    if (form.sourceType !== 'externalApi') return { definitionJson: form.definitionJson, error: null };
    let parsed;
    try {
      parsed = JSON.parse(form.definitionJson || '{}');
    } catch {
      return { definitionJson: null, error: 'DefinitionJson không phải JSON hợp lệ' };
    }
    parsed.externalPath = form.externalPath;
    parsed.externalShape = form.externalShape;
    if (form.externalListPath) parsed.externalListPath = form.externalListPath;
    else delete parsed.externalListPath;
    return { definitionJson: JSON.stringify(parsed), error: null };
  }

  async function submitReport(e) {
    e.preventDefault();
    setError('');
    const { definitionJson, error: buildError } = buildDefinitionJson();
    if (buildError) return setError(buildError);
    const payload = {
      ...form,
      definitionJson,
      menuItemId: Number(form.menuItemId),
      subGroupId: form.subGroupId ? Number(form.subGroupId) : null,
      dataSourceId: form.sourceType === 'directDb' && form.dataSourceId ? Number(form.dataSourceId) : null,
      apiConnectionId: (form.sourceType === 'apiReport' || form.sourceType === 'apiRealtime') && form.apiConnectionId ? Number(form.apiConnectionId) : null,
      apiTarget: form.sourceType === 'apiReport' || form.sourceType === 'apiRealtime' ? form.apiTarget : null,
      externalConnectionId: form.sourceType === 'externalApi' && form.externalConnectionId ? Number(form.externalConnectionId) : null
    };
    setSaving(true);
    try {
      if (editingReportId) {
        await api.put(`/system/report-catalog/${editingReportId}`, { ...payload, isActive: true });
      } else {
        await api.post('/system/report-catalog', payload);
      }
      setForm(EMPTY_FORM);
      setEditingReportId(null);
      setTestResult(null);
      setTestError('');
      reload();
    } catch (err) { setError(err.message); } finally { setSaving(false); }
  }

  // Nạp sẵn dữ liệu report đã có vào ĐÚNG form Tạo báo cáo bên trên (dùng lại
  // 1 form cho cả 2 việc, khác chỗ gọi PUT thay vì POST khi Lưu) — cuộn lên
  // đầu trang để thấy ngay form đã đổi sang chế độ Sửa.
  function startEdit(r) {
    let externalPath = '', externalShape = 'lookup', externalListPath = '';
    if (r.SourceType === 'externalApi') {
      try {
        const def = JSON.parse(r.DefinitionJson || '{}');
        externalPath = def.externalPath || '';
        externalShape = def.externalShape || 'lookup';
        externalListPath = def.externalListPath || '';
      } catch { /* JSON hỏng thì để trống, người dùng tự gõ lại */ }
    }
    setForm({
      reportId: r.ReportId, title: r.Title, domain: r.Domain,
      menuItemId: String(r.MenuItemId), subGroupId: r.SubGroupId ? String(r.SubGroupId) : '',
      dataSourceId: r.DataSourceId ? String(r.DataSourceId) : '',
      definitionJson: r.DefinitionJson, sourceType: r.SourceType,
      apiConnectionId: r.ApiConnectionId ? String(r.ApiConnectionId) : '', apiTarget: r.ApiTarget || '',
      externalConnectionId: r.ExternalConnectionId ? String(r.ExternalConnectionId) : '',
      externalPath, externalShape, externalListPath
    });
    setEditingReportId(r.ReportId);
    setError('');
    setTestResult(null);
    setTestError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setForm(EMPTY_FORM);
    setEditingReportId(null);
    setError('');
  }

  async function deleteReport(r) {
    if (!confirm(`Xoá báo cáo "${r.Title}"?`)) return;
    setDeletingReportId(r.ReportId);
    try {
      await api.del(`/system/report-catalog/${r.ReportId}`);
      reload();
    } catch (err) { setError(err.message); } finally { setDeletingReportId(null); }
  }

  // SỬA bản 12.16 — ĐÚNG lớp lỗi đã gặp + sửa ở bản 8.80 (etl-admin
  // DataSourcesPage.jsx/SyncJobsPage.jsx): vòng lặp TRƯỚC ĐÂY dừng NGAY khi
  // gặp 1 dòng lỗi, khiến MỌI dòng SAU không được thử xoá — đúng triệu
  // chứng "chọn nhiều, ấn xoá không ăn thua". Xoá TỪNG DÒNG ĐỘC LẬP.
  async function deleteSelected() {
    if (selection.selectedIds.size === 0) return;
    if (!confirm(`Xoá ${selection.selectedIds.size} báo cáo đã chọn?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/system/report-catalog/${id}`);
        } catch (err) {
          const r = reports.find(x => x.ReportId === id);
          failed.push(`${r?.Title || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} báo cáo — ${failed.join('; ')}` : '');
      selection.clear();
      reload();
    } finally { setBulkDeleting(false); }
  }

  async function uploadTemplate(e) {
    const file = e.target.files[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      await api.upload('/system/report-catalog/templates', formData);
      reload();
    } catch (err) { setError(err.message); }
  }

  // "Chạy thử" — gọi thật API đối tác với cấu hình ĐANG SOẠN, chưa cần lưu
  // báo cáo trước (xem routes/reportCatalog.js POST /test-external-api).
  async function runExternalTest() {
    setTestResult(null);
    setTestError('');
    let columns;
    try {
      columns = JSON.parse(form.definitionJson || '{}').columns || [];
    } catch {
      return setTestError('DefinitionJson không phải JSON hợp lệ — không đọc được "columns"');
    }
    let filters;
    try {
      filters = JSON.parse(testFilters || '{}');
    } catch {
      return setTestError('Bộ lọc mẫu không phải JSON hợp lệ');
    }
    setTesting(true);
    try {
      const result = await api.post('/system/report-catalog/test-external-api', {
        externalConnectionId: Number(form.externalConnectionId),
        externalPath: form.externalPath,
        externalShape: form.externalShape,
        externalListPath: form.externalListPath || null,
        columns,
        filters
      });
      setTestResult(result);
    } catch (err) {
      setTestError(err.message);
    } finally {
      setTesting(false);
    }
  }

  return (
    <div>
      {error && <p className="form-error">{error}</p>}

      <form className="stacked-form" onSubmit={submitReport}>
        {editingReportId && <p className="hint">Đang sửa báo cáo "{editingReportId}" — Mã báo cáo không đổi được, xoá rồi tạo lại nếu cần đổi mã.</p>}
        <input placeholder="Mã báo cáo (reportId)" value={form.reportId} onChange={(e) => setForm({ ...form, reportId: e.target.value })} required disabled={!!editingReportId} />
        <input placeholder="Tiêu đề" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
        <input placeholder="Domain (dwh.ReportFacts.Domain)" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })} required />
        <select
          value={form.menuItemId}
          onChange={(e) => setForm({ ...form, menuItemId: e.target.value, subGroupId: '' })}
          required
        >
          <option value="">— Trang báo cáo —</option>
          {menuItems.map(m => <option key={m.Id} value={m.Id}>{m.Label}</option>)}
        </select>

        {/* "Nhóm con" (bản 13.2) — chỉ hiện các nhóm con THUỘC ĐÚNG "Trang
            báo cáo" đang chọn ở trên (lọc theo MenuItemId) — đổi "Trang báo
            cáo" sẽ tự xoá nhóm con đã chọn (xem onChange ở trên), tránh gửi
            lên server 1 cặp menuItemId/subGroupId không khớp nhau (server
            vẫn tự kiểm tra lại, xem routes/reportCatalog.js:validateSubGroup).
            Đây CHÍNH LÀ chỗ chuyển 1 báo cáo giữa các nhóm/nhóm con khác
            nhau — đổi "Trang báo cáo"/"Nhóm con" rồi bấm "Cập nhật báo cáo". */}
        <select
          value={form.subGroupId}
          onChange={(e) => setForm({ ...form, subGroupId: e.target.value })}
          disabled={!form.menuItemId}
        >
          <option value="">— Không thuộc nhóm con nào (hiện thẳng dưới Trang báo cáo) —</option>
          {subGroups.filter(sg => String(sg.MenuItemId) === form.menuItemId).map(sg => (
            <option key={sg.Id} value={sg.Id}>{sg.Label}</option>
          ))}
        </select>

        <select value={form.sourceType} onChange={(e) => setForm({ ...form, sourceType: e.target.value })}>
          {Object.entries(SOURCE_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>

        {form.sourceType === 'directDb' && (
          <select value={form.dataSourceId} onChange={(e) => setForm({ ...form, dataSourceId: e.target.value })}>
            <option value="">Data Warehouse mặc định</option>
            {dataSources.map(s => <option key={s.Id} value={s.Id}>{s.Name}</option>)}
          </select>
        )}

        {(form.sourceType === 'apiReport' || form.sourceType === 'apiRealtime') && (
          <>
            <select value={form.apiConnectionId} onChange={(e) => setForm({ ...form, apiConnectionId: e.target.value })} required>
              <option value="">— Kết nối API Server —</option>
              {apiConnections.map(c => <option key={c.Id} value={c.Id}>{c.Name}</option>)}
            </select>
            <input
              placeholder={form.sourceType === 'apiReport' ? 'ReportId đã đăng ký bên api.ReportCatalog' : 'Endpoint realtime (vd inventory, loyalty, vouchers)'}
              value={form.apiTarget}
              onChange={(e) => setForm({ ...form, apiTarget: e.target.value })}
              required
            />
          </>
        )}

        {form.sourceType === 'composite' && (
          <p className="hint">
            Ghép nhiều khối nguồn ("blocks") thành 1 dòng/thực thể theo entityCode, rồi chạy công
            thức trên dòng đã ghép — khai TOÀN BỘ (blocks, columns, groupBy nếu cần dòng "Tổng cộng")
            trong DefinitionJson bên dưới, không có trường riêng ở trên. Xem ví dụ trong khung nhập.
          </p>
        )}

        {form.sourceType === 'externalApi' && (
          <fieldset>
            <legend>API đối tác</legend>
            <select value={form.externalConnectionId} onChange={(e) => setForm({ ...form, externalConnectionId: e.target.value })} required>
              <option value="">— Kết nối API đối tác —</option>
              {externalConnections.map(c => <option key={c.Id} value={c.Id}>{c.Name}</option>)}
            </select>
            <input
              placeholder='Đường dẫn (vd /orders/{maDonHang}) — {ten} lấy từ bộ lọc báo cáo'
              value={form.externalPath}
              onChange={(e) => setForm({ ...form, externalPath: e.target.value })}
              required
            />
            <select value={form.externalShape} onChange={(e) => setForm({ ...form, externalShape: e.target.value })}>
              <option value="lookup">1 bản ghi theo mã tra cứu</option>
              <option value="list">Danh sách nhiều dòng</option>
            </select>
            <input
              placeholder='JSON path tới dữ liệu trong response (vd "data.items", để trống nếu response gốc đã là dữ liệu cần lấy)'
              value={form.externalListPath}
              onChange={(e) => setForm({ ...form, externalListPath: e.target.value })}
            />

            <div className="inline-actions">
              <input
                className="flex-1"
                placeholder='Bộ lọc mẫu để chạy thử, vd {"maDonHang":"DH001"}'
                value={testFilters}
                onChange={(e) => setTestFilters(e.target.value)}
              />
              <button type="button" onClick={runExternalTest} disabled={testing || !form.externalConnectionId || !form.externalPath}>
                {testing ? 'Đang chạy...' : 'Chạy thử'}
              </button>
            </div>
            {testError && <p className="form-error">{testError}</p>}
            {testResult && (
              <pre className="table-scroll table-scroll--result">{JSON.stringify(testResult, null, 2)}</pre>
            )}
          </fieldset>
        )}

        <textarea
          placeholder={
            form.sourceType === 'directDb'
              ? '{"id": "...", "title": "...", "domain": "...", "filters": [...], "columns": ["entityCode", "measures.doanhThu", {"key": "tyLeLoiNhuan", "label": "Tỷ lệ lợi nhuận (%)", "formula": "ROUND(measures.loiNhuan / measures.doanhThu * 100, 1)"}], "export": ["excel","pdf"]}'
              : form.sourceType === 'externalApi'
                ? '{"id": "...", "title": "...", "domain": "...", "filters": [...], "columns": ["trangThai", {"key": "daGiao", "label": "Đã giao?", "formula": "trangThai == \\"shipped\\""}]} — externalPath/externalShape/externalListPath điền ở trên, không gõ tay ở đây'
                : form.sourceType === 'composite'
                  ? '{"title":"...","domain":"...","filters":[{"field":"eventDate","type":"date","label":"Ngày báo cáo"}],"blocks":[{"key":"current","sourceType":"directDb","domain":"doanhthu_chinhanh"},{"key":"lastYear","sourceType":"directDb","domain":"doanhthu_chinhanh","dateOffsetYears":-1},{"key":"target","isTarget":true,"targetDomain":"doanhthu_chinhanh"}],"columns":[{"key":"tenCuaHang","label":"Siêu thị","formula":"entityCode"},{"key":"thucDat","label":"Thực đạt","formula":"current.measures.doanhThu"},{"key":"chiTieu","label":"Chỉ tiêu","formula":"target.ChiTieuDoanhThu"},{"key":"tyLeDat","label":"Tỷ lệ đạt (%)","formula":"ROUND(current.measures.doanhThu / target.ChiTieuDoanhThu * 100, 1)"}],"groupBy":{"field":"current.dimensions.chain","groups":[{"value":"MART","label":"Tổng cộng MART"},{"value":"MINIMART","label":"Tổng cộng MINIMART"}],"grandTotalLabel":"Tổng cộng","labelColumn":"tenCuaHang"}}'
                  : '{"id": "...", "title": "...", "domain": "...", "filters": [...]} — cột hiển thị lấy từ API Server, không cần khai "columns" ở đây'
          }
          rows={8}
          value={form.definitionJson}
          onChange={(e) => setForm({ ...form, definitionJson: e.target.value })}
          required
        />
        <div className="inline-actions">
          <button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : (editingReportId ? 'Cập nhật báo cáo' : 'Tạo báo cáo')}</button>
          {editingReportId && <button type="button" onClick={cancelEdit}>Huỷ</button>}
        </div>
      </form>

      <div className="template-upload">
        <label>
          Tải mẫu .xlsx lên: <input type="file" accept=".xlsx" onChange={uploadTemplate} />
        </label>
        <p>Đã có: {templates.join(', ') || '(chưa có file nào)'}</p>
        <p className="hint">
          Mục này CHƯA ảnh hưởng tới định dạng Excel/PDF thật xuất ra — màu
          sắc/tiêu đề gộp nhóm cột của báo cáo (Excel, PDF, và file đính kèm
          email tự động) khai qua <code>columnGroups</code> trong
          DefinitionJson ở trên, không phải qua file tải lên ở đây.
        </p>
      </div>

      <label className="filter-field">
        <span>Lọc theo loại báo cáo</span>
        <select value={filterMenuItemId} onChange={(e) => setFilterMenuItemId(e.target.value)}>
          <option value="">— Tất cả —</option>
          {menuItems.map(m => <option key={m.Id} value={m.Id}>{m.Label}</option>)}
        </select>
      </label>

      <DataTable
        columns={[
          { key: 'Title', label: 'Tiêu đề' },
          { key: 'ReportId', label: 'Mã' },
          {
            key: 'SubGroupId', label: 'Nhóm con', render: (r) => (
              r.SubGroupId ? (subGroups.find(sg => sg.Id === r.SubGroupId)?.Label || `#${r.SubGroupId}`) : '—'
            )
          },
          { key: 'Domain', label: 'Domain' },
          { key: 'SourceType', label: 'Nguồn', render: (r) => SOURCE_TYPE_LABELS[r.SourceType] || r.SourceType },
          {
            key: 'HasEmailSchedule', label: 'Lịch gửi email', render: (r) => (
              r.HasEmailSchedule ? '✅ Đã có' : <Link to="/system/email-schedules">Chưa có — tạo lịch</Link>
            )
          },
          {
            key: 'HasAnomalyAlert', label: 'Cảnh báo bất thường', render: (r) => (
              r.HasAnomalyAlert ? '✅ Đã có' : <Link to="/system/anomaly-alerts">Chưa có — tạo cảnh báo</Link>
            )
          },
          { key: 'IsActive', label: 'Trạng thái', render: (r) => (r.IsActive ? 'Hoạt động' : 'Tắt') },
          {
            key: 'actions', label: '', render: (r) => (
              <div className="inline-actions">
                <button type="button" onClick={() => startEdit(r)}>Sửa</button>
                <button type="button" onClick={() => deleteReport(r)} disabled={deletingReportId === r.ReportId}>
                  {deletingReportId === r.ReportId ? 'Đang xoá...' : 'Xoá'}
                </button>
              </div>
            )
          }
        ]}
        rows={filterMenuItemId ? reports.filter(r => String(r.MenuItemId) === filterMenuItemId) : reports}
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
