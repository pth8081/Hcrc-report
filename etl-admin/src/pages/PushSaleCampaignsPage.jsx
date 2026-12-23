// pages/PushSaleCampaignsPage.jsx — Trang "Chiến dịch Push Sale": admin
// tạo chiến dịch, upload file mã hàng + chỉ tiêu (Số lượng/Doanh số/Lợi
// nhuận dự kiến, Tổng đầu tư, Đầu tư NCC) — xem "bc-push-sale.md" +
// etl/routes/admin/pushSaleCampaigns.js. Ngành hàng/số liệu THỰC TẾ
// (M/M-1/N-1) KHÔNG upload ở đây — báo cáo tự đọc/suy ra từ dữ liệu bán
// hàng đã đồng bộ. Mirror ĐÚNG PromoCampaignsPage.jsx (giản lược — không có
// panel "Trọng số siêu thị", Push Sale không phân bổ theo siêu thị).
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import ImportFileForm, { ImportCounts, ImportNotes } from '../components/ImportFileForm';

// startDate/endDate (bản 12.48, theo yêu cầu người dùng — "tôi muốn bạn
// có thêm start date và enddate khi khai báo") — TUỲ CHỌN (KHÁC HẲN
// PromoCampaignsPage.jsx — BẮT BUỘC ở đó), chỉ cần khi admin muốn dùng
// chế độ "Theo chiến dịch" ở báo cáo (xem lib/pushSaleRunner.js:
// resolveCampaignAndRange()) — chiến dịch không khai vẫn xem báo cáo
// bình thường qua "Theo dải ngày" như trước.
const EMPTY_CAMPAIGN_FORM = { name: '', startDate: '', endDate: '' };

export default function PushSaleCampaignsPage() {
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState('');
  const [campaignForm, setCampaignForm] = useState(EMPTY_CAMPAIGN_FORM);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [deletingCampaignId, setDeletingCampaignId] = useState(null);
  const [togglingStatusId, setTogglingStatusId] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);

  function reloadCampaigns() {
    api.get('/push-sale-campaigns').then(setCampaigns).catch(err => setError(err.message));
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
    // startDate/endDate TUỲ CHỌN (bản 12.48) — nhưng KHÔNG cho khai NỬA
    // VỜI (có ngày này thiếu ngày kia), dễ gây hiểu nhầm là đã khai đủ.
    if ((campaignForm.startDate && !campaignForm.endDate) || (!campaignForm.startDate && campaignForm.endDate)) {
      return setError('Cần nhập ĐỦ cả Ngày bắt đầu và Ngày kết thúc, hoặc để trống cả 2 (không bắt buộc).');
    }
    setSavingCampaign(true);
    try {
      const payload = {
        name: campaignForm.name.trim(),
        startDate: campaignForm.startDate || null,
        endDate: campaignForm.endDate || null
      };
      if (editingCampaignId) {
        await api.put(`/push-sale-campaigns/${editingCampaignId}`, payload);
      } else {
        await api.post('/push-sale-campaigns', payload);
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
      await api.put(`/push-sale-campaigns/${c.id}/status`, { isActive: !c.isActive });
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingStatusId(null);
    }
  }

  async function removeCampaign(c) {
    if (!window.confirm(`Xoá chiến dịch "${c.name}"? Sẽ xoá kèm TOÀN BỘ mã hàng/chỉ tiêu đã upload.`)) return;
    setDeletingCampaignId(c.id);
    try {
      await api.del(`/push-sale-campaigns/${c.id}`);
      if (selectedCampaignId === c.id) setSelectedCampaignId(null);
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingCampaignId(null);
    }
  }

  const selectedCampaign = campaigns.find(c => c.id === selectedCampaignId) || null;

  return (
    <div className="page">
      <h1>Chiến dịch Push Sale</h1>
      <p>
        Mỗi chiến dịch Push Sale cần 1 file Excel (admin tự chuẩn bị) liệt kê các mã hàng tham gia
        + chỉ tiêu (SL/Doanh số/Lợi nhuận dự kiến, Tổng đầu tư, Đầu tư NCC) — CẢ CHUỖI (cột "Mã ST"
        = "All") hoặc theo TỪNG siêu thị (cột "Mã ST" = 1 Mã Điểm cụ thể, xem trang "Ánh xạ Điểm -
        STK_ID" — KHÔNG được trộn "All" và Mã Điểm cụ thể cho cùng 1 mã hàng, xem chi tiết ở "Hướng
        dẫn" trong file mẫu). Ngành hàng và số liệu THỰC TẾ (M/M-1/N-1) KHÔNG upload ở đây — báo cáo
        "Báo cáo Push Sale" (menu "Báo cáo Mua hàng") tự suy ra/tính từ dữ liệu bán hàng đã đồng bộ
        theo đúng khoảng ngày chọn lúc xem báo cáo (có thể lọc thêm theo siêu thị), HOẶC theo đúng
        "Ngày bắt đầu/kết thúc" khai ở đây nếu chọn chế độ "Theo chiến dịch" (tuỳ chọn, xem bên dưới).
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}

      <h2>Danh sách chiến dịch</h2>
      <DataTable
        columns={[
          { key: 'name', label: 'Tên chiến dịch' },
          { key: 'startDate', label: 'Bắt đầu', render: (r) => (r.startDate || '').slice(0, 10) || '—' },
          { key: 'endDate', label: 'Kết thúc', render: (r) => (r.endDate || '').slice(0, 10) || '—' },
          { key: 'skuCount', label: 'Số mã hàng' },
          { key: 'isActive', label: 'Trạng thái', render: (r) => (r.isActive ? 'Đang hoạt động' : 'Đã khoá') },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => setSelectedCampaignId(r.id)}>Quản lý mã hàng</button>{' '}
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
      />

      <h2>{editingCampaignId ? 'Sửa chiến dịch' : 'Thêm chiến dịch mới'}</h2>
      <form className="stacked-form" onSubmit={submitCampaign}>
        <input
          placeholder="Tên chiến dịch (vd Push Sale T11 26-30/11)"
          value={campaignForm.name}
          onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
          required
        />
        <label>
          Ngày bắt đầu (tuỳ chọn — chỉ cần nếu muốn dùng chế độ "Theo chiến dịch" khi xem báo cáo)
          <input type="date" value={campaignForm.startDate} onChange={(e) => setCampaignForm({ ...campaignForm, startDate: e.target.value })} />
        </label>
        <label>
          Ngày kết thúc (tuỳ chọn)
          <input type="date" value={campaignForm.endDate} onChange={(e) => setCampaignForm({ ...campaignForm, endDate: e.target.value })} />
        </label>
        <div className="inline-actions">
          <button type="submit" disabled={savingCampaign}>{savingCampaign ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={startAddCampaign}>Thêm chiến dịch mới (form trống)</button>
        </div>
      </form>

      {selectedCampaign && <CampaignDetail key={selectedCampaign.id} campaign={selectedCampaign} onClose={() => setSelectedCampaignId(null)} />}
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
      <SkuPanel campaignId={campaign.id} isActive={campaign.isActive} />
    </div>
  );
}

function SkuPanel({ campaignId, isActive }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/push-sale-campaigns/${campaignId}/skus`).then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, [campaignId]);


  async function downloadTemplate() {
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/push-sale-campaigns/skus/template', 'mau-sku-push-sale.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function exportSkus() {
    setExporting(true);
    try {
      await api.downloadFile(`/push-sale-campaigns/${campaignId}/skus/export`, 'sku-push-sale.xlsx');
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
      await api.del(`/push-sale-campaigns/${campaignId}/skus/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  // deleteSelected — xoá tiếp dù có dòng lỗi giữa chừng, mirror
  // PromoCampaignsPage.jsx:SkuPanel (bản 11.41, rút kinh nghiệm thật — xem
  // chú thích đầy đủ ở đó).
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
        await api.del(`/push-sale-campaigns/${campaignId}/skus/${id}`);
        succeeded++;
      } catch (err) {
        lastErrorMessage = err.message;
      }
    }
    selection.clear();
    reload();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} dòng — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót (xem bảng đã làm mới) rồi thử lại.`);
    }
    setBulkDeleting(false);
  }

  return (
    <div>
      <h3>Mã hàng (chỉ tiêu)</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
        <button type="button" onClick={exportSkus} disabled={exporting || !rows.length}>
          {exporting ? 'Đang xuất...' : 'Xuất file'}
        </button>
      </div>
      {isActive && (
        <ImportFileForm
          url={`/push-sale-campaigns/${campaignId}/skus/import`}
          buttonText="Nhập file mã hàng"
          onResult={(result) => { setImportResult(result); if (result) reload(); }}
        />
      )}
      {importResult && (
        <div className="import-result">
          <ImportCounts result={importResult} />
          {importResult.autoMapped?.length > 0 && (
            <>
              <p>ℹ️ Đã tự động nội suy {importResult.autoMapped.length} dòng gõ mã kho (STK_ID) sang đúng Mã Điểm:</p>
              <ul>{importResult.autoMapped.map((e, i) => <li key={i}>{e}</li>)}</ul>
            </>
          )}
          <ImportNotes title={`⚠️ ${importResult.rowErrors.length} dòng cần xem lại:`} items={importResult.rowErrors} />
          <ImportNotes
            title={importResult.isExcluding
              ? `⚠️ Đã loại trừ ${importResult.duplicateCount} dòng trùng, giữ dòng đầu:`
              : `⚠️ Đã nhập cả ${importResult.duplicateCount} dòng trùng mã hàng và siêu thị, báo cáo cộng chỉ tiêu của các dòng này:`}
            items={importResult.duplicates}
          />
          <ImportNotes title="⚠️ Dòng đang lưu bị loại cùng vì trùng các mã trên:" items={importResult.excludedOldRows} />
          <ImportNotes
            title={`⚠️ ${importResult.oldScopeRowCount} dòng đang lưu trùng mã hàng và siêu thị với file vẫn được giữ, báo cáo sẽ cộng thêm. Muốn bỏ thì xoá dòng đó ở bảng dưới:`}
            items={importResult.oldScopeRows}
          />
          <ImportNotes title="⚠️ File thiếu cột và các mã này có nhiều dòng, đã ghép theo thứ tự dòng, cần xem lại:" items={importResult.guessedRows} />
        </div>
      )}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'tenSieuThi', label: 'Siêu thị' },
          { key: 'skuName', label: 'Tên hàng (dự phòng)' },
          { key: 'soLuongKeHoach', label: 'SL dự kiến bán' },
          { key: 'doanhThuKeHoach', label: 'Doanh số dự kiến' },
          { key: 'loiNhuanKeHoach', label: 'Lợi nhuận dự kiến' },
          { key: 'tongDauTu', label: 'Tổng đầu tư' },
          { key: 'dauTuNcc', label: 'Đầu tư NCC' },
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
