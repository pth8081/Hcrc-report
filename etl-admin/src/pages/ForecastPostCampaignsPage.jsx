// pages/ForecastPostCampaignsPage.jsx — Trang "Chiến dịch Forecast Post":
// admin tạo chiến dịch (1 kỳ, Ngày bắt đầu/kết thúc BẮT BUỘC — khác Push
// Sale, vì Forecast Post luôn cần biết đúng độ dài kỳ để tính "Kỳ trước
// liền kề"/"Kỳ trước nữa"), upload 2 loại file:
//   1. "Chỉ tiêu Mã hàng" — dùng cho BÁO CÁO FORECAST POST, sheet "Ma hang"
//      (SL/Doanh số/Lợi nhuận dự kiến bán, theo phạm vi siêu thị áp dụng/
//      loại trừ) — nhập ở đây, báo cáo TỰ đối chiếu với số liệu THỰC TẾ lấy
//      từ dữ liệu bán hàng đã đồng bộ (domain `doanhthu_sku_nganhhang`).
//   2. "Giá/Scheme KM" — dùng cho BÁO CÁO FORECAST POST, sheet "Chi tiết
//      theo siêu thị" (Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm theo từng
//      Mã ST — nhập tay TRƯỚC khi IT cài khuyến mãi thật lên DSMART16).
// Xem "bc-forecast-post.md" + etl/routes/admin/forecastPostCampaigns.js.
// Mirror cấu trúc PushSaleCampaignsPage.jsx (2 panel thay vì 1).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';

const EMPTY_CAMPAIGN_FORM = { name: '', startDate: '', endDate: '' };

export default function ForecastPostCampaignsPage() {
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState('');
  const [campaignForm, setCampaignForm] = useState(EMPTY_CAMPAIGN_FORM);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [deletingCampaignId, setDeletingCampaignId] = useState(null);
  const [togglingStatusId, setTogglingStatusId] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);
  const campaignSelection = useRowSelection(row => row.id);
  const [bulkDeletingCampaigns, setBulkDeletingCampaigns] = useState(false);

  function reloadCampaigns() {
    api.get('/forecast-post-campaigns').then(setCampaigns).catch(err => setError(err.message));
  }
  useEffect(reloadCampaigns, []);

  function startEditCampaign(c) {
    setEditingCampaignId(c.id);
    setCampaignForm({
      name: c.name,
      startDate: (c.startDate || '').slice(0, 10),
      endDate: (c.endDate || '').slice(0, 10)
    });
  }
  function startAddCampaign() {
    setEditingCampaignId(null);
    setCampaignForm(EMPTY_CAMPAIGN_FORM);
  }

  async function submitCampaign(e) {
    e.preventDefault();
    setError('');
    if (!campaignForm.name.trim()) return setError('Thiếu tên chiến dịch');
    if (!campaignForm.startDate || !campaignForm.endDate) return setError('Thiếu Ngày bắt đầu/Ngày kết thúc kỳ');
    setSavingCampaign(true);
    try {
      const payload = { name: campaignForm.name.trim(), startDate: campaignForm.startDate, endDate: campaignForm.endDate };
      if (editingCampaignId) {
        await api.put(`/forecast-post-campaigns/${editingCampaignId}`, payload);
      } else {
        await api.post('/forecast-post-campaigns', payload);
      }
      setCampaignForm(EMPTY_CAMPAIGN_FORM);
      setEditingCampaignId(null);
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingCampaign(false);
    }
  }

  async function toggleCampaignStatus(c) {
    const action = c.isActive ? 'Đóng' : 'Mở lại';
    if (!window.confirm(`${action} chiến dịch "${c.name}"?`)) return;
    setTogglingStatusId(c.id);
    try {
      await api.put(`/forecast-post-campaigns/${c.id}/status`, { isActive: !c.isActive });
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingStatusId(null);
    }
  }

  async function removeCampaign(c) {
    if (!window.confirm(`Xoá chiến dịch "${c.name}"? Sẽ xoá kèm TOÀN BỘ Chỉ tiêu Mã hàng/Giá KM đã upload.`)) return;
    setDeletingCampaignId(c.id);
    try {
      await api.del(`/forecast-post-campaigns/${c.id}`);
      if (selectedCampaignId === c.id) setSelectedCampaignId(null);
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingCampaignId(null);
    }
  }

  async function deleteSelectedCampaigns() {
    const ids = [...campaignSelection.selectedIds];
    if (!ids.length) return;
    if (!confirm(`Xoá ${ids.length} chiến dịch đã chọn? Sẽ xoá kèm TOÀN BỘ Chỉ tiêu Mã hàng/Giá KM đã upload.`)) return;
    setBulkDeletingCampaigns(true);
    setError('');
    let succeeded = 0;
    let lastErrorMessage = '';
    for (const id of ids) {
      try {
        await api.del(`/forecast-post-campaigns/${id}`);
        if (selectedCampaignId === id) setSelectedCampaignId(null);
        succeeded++;
      } catch (err) {
        lastErrorMessage = err.message;
      }
    }
    campaignSelection.clear();
    reloadCampaigns();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} chiến dịch — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót rồi thử lại.`);
    }
    setBulkDeletingCampaigns(false);
  }

  const selectedCampaign = campaigns.find(c => c.id === selectedCampaignId) || null;

  return (
    <div className="page">
      <h1>Chiến dịch Forecast Post</h1>
      <p>
        Dùng cho <strong>báo cáo "Forecast Post"</strong> (menu "Báo cáo Mua hàng") — mỗi chiến dịch
        ứng với 1 kỳ bán hàng (vd "HOT KỲ 2", 15-31/12). Cần upload 2 file RIÊNG cho mỗi chiến dịch:
      </p>
      <ol>
        <li><strong>"Chỉ tiêu Mã hàng"</strong> — SL/Doanh số/Lợi nhuận DỰ KIẾN do merchandising tự
          ước lượng theo kinh nghiệm (có tham khảo số bán trung bình 15 ngày gần nhất), theo phạm vi
          siêu thị áp dụng/loại trừ — hiện ở sheet "Ma hang".</li>
        <li><strong>"Giá/Scheme KM"</strong> — Giá bán/Giá KM/Scheme KM nhập tay TRƯỚC khi IT cài
          khuyến mãi thật lên DSMART16 (giai đoạn lập kế hoạch, KHÔNG đọc ngược từ DSMART16) — hiện ở
          sheet "Chi tiết theo siêu thị".</li>
      </ol>
      <p>
        Số liệu THỰC TẾ (SL/Doanh số/Lợi nhuận kỳ trước liền kề, kỳ trước nữa, doanh số TB 15 ngày cao
        nhất) KHÔNG upload ở đây — báo cáo TỰ tính từ dữ liệu bán hàng đã đồng bộ (domain
        <code> doanhthu_sku_nganhhang</code>), đã loại trừ các ngày mã hàng đó đang có khuyến mãi khác
        (domain <code>khuyenmai_sku_diem</code>).
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}

      <h2>Danh sách chiến dịch</h2>
      <DataTable
        columns={[
          { key: 'name', label: 'Tên chiến dịch' },
          { key: 'startDate', label: 'Bắt đầu', render: (r) => (r.startDate || '').slice(0, 10) || '—' },
          { key: 'endDate', label: 'Kết thúc', render: (r) => (r.endDate || '').slice(0, 10) || '—' },
          { key: 'targetCount', label: 'Số mã hàng (Chỉ tiêu)' },
          { key: 'pricingCount', label: 'Số dòng Giá/Scheme KM' },
          { key: 'isActive', label: 'Trạng thái', render: (r) => (r.isActive ? 'Đang hoạt động' : 'Đã khoá') },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => setSelectedCampaignId(r.id)}>Quản lý Chỉ tiêu</button>{' '}
                <button type="button" onClick={() => startEditCampaign(r)} disabled={!r.isActive} title={r.isActive ? '' : 'Mở lại chiến dịch trước khi sửa'}>Sửa</button>{' '}
                <button type="button" onClick={() => toggleCampaignStatus(r)} disabled={togglingStatusId === r.id}>
                  {togglingStatusId === r.id ? 'Đang xử lý...' : (r.isActive ? 'Đóng' : 'Mở lại')}
                </button>{' '}
                <button type="button" onClick={() => removeCampaign(r)} disabled={deletingCampaignId === r.id}>
                  {deletingCampaignId === r.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              </>
            )
          }
        ]}
        rows={campaigns}
        selection={campaignSelection}
      />
      {campaignSelection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelectedCampaigns} disabled={bulkDeletingCampaigns}>
            {bulkDeletingCampaigns ? 'Đang xoá...' : `Xoá ${campaignSelection.selectedIds.size} chiến dịch đã chọn`}
          </button>
        </div>
      )}

      <h2>{editingCampaignId ? 'Sửa chiến dịch' : 'Thêm chiến dịch mới'}</h2>
      <form className="stacked-form" onSubmit={submitCampaign}>
        <input
          placeholder="Tên chiến dịch (vd HOT KỲ 2 - 15-31/12/2026)"
          value={campaignForm.name}
          onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
          required
        />
        <label>
          Ngày bắt đầu kỳ
          <input type="date" value={campaignForm.startDate} onChange={(e) => setCampaignForm({ ...campaignForm, startDate: e.target.value })} required />
        </label>
        <label>
          Ngày kết thúc kỳ
          <input type="date" value={campaignForm.endDate} onChange={(e) => setCampaignForm({ ...campaignForm, endDate: e.target.value })} required />
        </label>
        <div className="inline-actions">
          <button type="submit" disabled={savingCampaign}>{savingCampaign ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={startAddCampaign}>Thêm chiến dịch mới (form trống)</button>
        </div>
      </form>

      {selectedCampaign && <CampaignDetail campaign={selectedCampaign} onClose={() => setSelectedCampaignId(null)} />}
    </div>
  );
}

function CampaignDetail({ campaign, onClose }) {
  return (
    <div style={{ marginTop: 24, borderTop: '2px solid #ccc', paddingTop: 16 }}>
      <h2>Chi tiết chiến dịch: {campaign.name} <button type="button" onClick={onClose}>Đóng</button></h2>
      {!campaign.isActive && (
        <p className="form-hint">
          ⚠️ Chiến dịch này ĐÃ ĐÓNG — chỉ xem/xuất file, không nhập/xoá thêm được. Bấm "Mở lại" ở danh sách chiến dịch nếu cần sửa.
        </p>
      )}
      <TargetsPanel campaignId={campaign.id} isActive={campaign.isActive} />
      <div style={{ marginTop: 24, borderTop: '1px solid #ddd', paddingTop: 16 }}>
        <PricingPanel campaignId={campaign.id} isActive={campaign.isActive} />
      </div>
    </div>
  );
}

function TargetsPanel({ campaignId, isActive }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/forecast-post-campaigns/${campaignId}/targets`).then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, [campaignId]);

  async function submitImport(e) {
    e.preventDefault();
    setError('');
    setImportResult(null);
    if (!file) return setError('Chọn file .xlsx trước');
    const formData = new FormData();
    formData.append('file', file);
    setImporting(true);
    try {
      const result = await api.post(`/forecast-post-campaigns/${campaignId}/targets/import`, formData, true);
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
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/forecast-post-campaigns/targets/template', 'mau-ma-hang-forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function exportRows() {
    setExporting(true);
    try {
      await api.downloadFile(`/forecast-post-campaigns/${campaignId}/targets/export`, 'ma-hang-forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã hàng "${row.maHang}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/forecast-post-campaigns/${campaignId}/targets/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    const ids = [...selection.selectedIds];
    if (!ids.length) return;
    if (!confirm(`Xoá ${ids.length} mã hàng đã chọn?`)) return;
    setBulkDeleting(true);
    setError('');
    let succeeded = 0;
    let lastErrorMessage = '';
    for (const id of ids) {
      try {
        await api.del(`/forecast-post-campaigns/${campaignId}/targets/${id}`);
        succeeded++;
      } catch (err) {
        lastErrorMessage = err.message;
      }
    }
    selection.clear();
    reload();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} dòng — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót rồi thử lại.`);
    }
    setBulkDeleting(false);
  }

  return (
    <div>
      <h3>1. Chỉ tiêu Mã hàng (sheet "Ma hang")</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
        <button type="button" onClick={exportRows} disabled={exporting || !rows.length}>
          {exporting ? 'Đang xuất...' : 'Xuất file'}
        </button>
      </div>
      {isActive && (
        <form className="stacked-form" onSubmit={submitImport}>
          <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file Mã hàng'}</button>
        </form>
      )}
      {importResult && (
        <div className="import-result">
          <p>✅ Đã thêm mới {importResult.inserted}, cập nhật {importResult.updated} dòng.</p>
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
          {importResult.autoMapped?.length > 0 && (
            <>
              <p>ℹ️ Đã tự động nội suy {importResult.autoMapped.length} dòng gõ mã kho (STK_ID) sang đúng Mã Điểm:</p>
              <ul>{importResult.autoMapped.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'skuName', label: 'Tên hàng' },
          { key: 'maDiemApDung', label: 'Mã điểm áp dụng' },
          { key: 'maDiemLoaiTru', label: 'Mã điểm loại trừ', render: (r) => r.maDiemLoaiTru || '—' },
          { key: 'soLuongKeHoach', label: 'SL dự kiến bán' },
          { key: 'doanhThuKeHoach', label: 'Doanh số dự kiến' },
          { key: 'loiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
          {
            key: 'actions', label: '', render: (r) => (
              isActive ? (
                <button type="button" onClick={() => removeRow(r)} disabled={deletingId === r.id}>
                  {deletingId === r.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              ) : null
            )
          }
        ]}
        rows={rows}
        selection={isActive ? selection : null}
      />
      {isActive && selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}
    </div>
  );
}

function PricingPanel({ campaignId, isActive }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/forecast-post-campaigns/${campaignId}/pricing`).then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, [campaignId]);

  async function submitImport(e) {
    e.preventDefault();
    setError('');
    setImportResult(null);
    if (!file) return setError('Chọn file .xlsx trước');
    const formData = new FormData();
    formData.append('file', file);
    setImporting(true);
    try {
      const result = await api.post(`/forecast-post-campaigns/${campaignId}/pricing/import`, formData, true);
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
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/forecast-post-campaigns/pricing/template', 'mau-gia-km-forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function exportRows() {
    setExporting(true);
    try {
      await api.downloadFile(`/forecast-post-campaigns/${campaignId}/pricing/export`, 'gia-km-forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  async function removeRow(row) {
    if (!window.confirm(`Xoá dòng "${row.maHang}" / "${row.tenSieuThi}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/forecast-post-campaigns/${campaignId}/pricing/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    const ids = [...selection.selectedIds];
    if (!ids.length) return;
    if (!confirm(`Xoá ${ids.length} dòng đã chọn?`)) return;
    setBulkDeleting(true);
    setError('');
    let succeeded = 0;
    let lastErrorMessage = '';
    for (const id of ids) {
      try {
        await api.del(`/forecast-post-campaigns/${campaignId}/pricing/${id}`);
        succeeded++;
      } catch (err) {
        lastErrorMessage = err.message;
      }
    }
    selection.clear();
    reload();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} dòng — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót rồi thử lại.`);
    }
    setBulkDeleting(false);
  }

  return (
    <div>
      <h3>2. Giá/Scheme KM (sheet "Chi tiết theo siêu thị")</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
        <button type="button" onClick={exportRows} disabled={exporting || !rows.length}>
          {exporting ? 'Đang xuất...' : 'Xuất file'}
        </button>
      </div>
      {isActive && (
        <form className="stacked-form" onSubmit={submitImport}>
          <input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
          <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : 'Nhập file Giá/Scheme KM'}</button>
        </form>
      )}
      {importResult && (
        <div className="import-result">
          <p>✅ Đã thêm mới {importResult.inserted}, cập nhật {importResult.updated} dòng.</p>
          {importResult.autoMapped?.length > 0 && (
            <>
              <p>ℹ️ Đã tự động nội suy {importResult.autoMapped.length} dòng gõ mã kho (STK_ID) sang đúng Mã Điểm:</p>
              <ul>{importResult.autoMapped.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
          {importResult.rowErrors?.length > 0 && (
            <>
              <p>⚠️ {importResult.rowErrors.length} dòng bị bỏ qua:</p>
              <ul>{importResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
        </div>
      )}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'tenSieuThi', label: 'Siêu thị' },
          { key: 'giaBan', label: 'Giá bán' },
          { key: 'giaKM', label: 'Giá KM' },
          { key: 'schemeKM', label: 'Scheme KM' },
          { key: 'maHangTangKem', label: 'Mã hàng tặng kèm', render: (r) => r.maHangTangKem || '—' },
          {
            key: 'actions', label: '', render: (r) => (
              isActive ? (
                <button type="button" onClick={() => removeRow(r)} disabled={deletingId === r.id}>
                  {deletingId === r.id ? 'Đang xoá...' : 'Xoá'}
                </button>
              ) : null
            )
          }
        ]}
        rows={rows}
        selection={isActive ? selection : null}
      />
      {isActive && selection.selectedIds.size > 0 && (
        <div className="inline-actions">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>
            {bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}
          </button>
        </div>
      )}
    </div>
  );
}
