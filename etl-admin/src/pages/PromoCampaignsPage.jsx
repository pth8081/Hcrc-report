// pages/PromoCampaignsPage.jsx — Trang "Chiến dịch khuyến mãi (BRG Weekly
// Post)": quản lý "dữ liệu gốc" của TỪNG chiến dịch khuyến mãi (Báo cáo 3
// MKT) — admin tạo chiến dịch, upload file SKU (chỉ tiêu cả chuỗi) + file
// trọng số siêu thị (chia chỉ tiêu về từng siêu thị) — xem
// "bc-brg-weekly-post.md" + etl/routes/admin/promoCampaigns.js. Số liệu
// THỰC TẾ (bán hàng/tồn kho) KHÔNG upload ở đây — báo cáo tự đọc từ domain
// đã có sẵn.
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import ImportFileForm, { ExcludedNotes, ImportCounts, ImportNotes } from '../components/ImportFileForm';

const EMPTY_CAMPAIGN_FORM = { name: '', startDate: '', endDate: '' };

export default function PromoCampaignsPage() {
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState('');
  const [campaignForm, setCampaignForm] = useState(EMPTY_CAMPAIGN_FORM);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [savingCampaign, setSavingCampaign] = useState(false);
  const [deletingCampaignId, setDeletingCampaignId] = useState(null);
  const [togglingStatusId, setTogglingStatusId] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);
  // focusToken (21/12/2026, sửa theo /code-review) — TĂNG mỗi lần bấm
  // "Quản lý SKU/Trọng số", KỂ CẢ bấm lại ĐÚNG chiến dịch đang mở (khác
  // `selectedCampaignId` — nếu chỉ dùng id, bấm lại CÙNG 1 dòng sau khi
  // đã cuộn lên xem bảng danh sách sẽ KHÔNG đổi state, React bỏ qua
  // re-render, useEffect cuộn trong CampaignDetail không chạy lại —
  // đúng lỗi "bấm lại không cuộn" tính năng này sinh ra để sửa).
  const [focusToken, setFocusToken] = useState(0);
  function openCampaignDetail(id) {
    setSelectedCampaignId(id);
    setFocusToken((t) => t + 1);
  }

  function reloadCampaigns() {
    api.get('/promo-campaigns').then(setCampaigns).catch(err => setError(err.message));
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
    if (!campaignForm.startDate || !campaignForm.endDate) return setError('Thiếu ngày bắt đầu/kết thúc');
    setSavingCampaign(true);
    try {
      const payload = {
        name: campaignForm.name.trim(),
        startDate: campaignForm.startDate,
        endDate: campaignForm.endDate
      };
      if (editingCampaignId) {
        await api.put(`/promo-campaigns/${editingCampaignId}`, payload);
      } else {
        await api.post('/promo-campaigns', payload);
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

  // toggleCampaignStatus (bản 11.40, theo yêu cầu người dùng — "đóng chiến
  // dịch thì có xem báo cáo được không?") — Đóng/Mở lại THẬT (route RIÊNG
  // PUT /:id/status, tách khỏi "Sửa" ở trên — xem chú thích backend). Đóng
  // KHÔNG ẩn báo cáo (vẫn chọn/xem/xuất được ở rp-user), CHỈ chặn sửa/nhập
  // thêm SKU/trọng số cho tới khi mở lại.
  async function toggleCampaignStatus(c) {
    const action = c.isActive ? 'Đóng' : 'Mở lại';
    if (!window.confirm(`${action} chiến dịch "${c.name}"?`)) return;
    setTogglingStatusId(c.id);
    try {
      await api.put(`/promo-campaigns/${c.id}/status`, { isActive: !c.isActive });
      reloadCampaigns();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingStatusId(null);
    }
  }

  async function removeCampaign(c) {
    if (!window.confirm(`Xoá chiến dịch "${c.name}"? Sẽ xoá kèm TOÀN BỘ SKU/trọng số siêu thị đã upload.`)) return;
    setDeletingCampaignId(c.id);
    try {
      await api.del(`/promo-campaigns/${c.id}`);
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
      <h1>Chiến dịch khuyến mãi (BRG Weekly Post)</h1>
      <p>
        Mỗi chiến dịch khuyến mãi cần 2 file Excel RIÊNG (admin tự chuẩn bị, KHÔNG phải file báo
        cáo MKT đã gửi — đó là báo cáo ĐẦU RA): <strong>SKU</strong> (giá/scope/chỉ tiêu Số lượng-
        Doanh thu CẢ CHUỖI cho từng mã hàng) và <strong>Trọng số siêu thị</strong> (1 số/siêu thị,
        dùng để CHIA chỉ tiêu cả chuỗi của mỗi SKU về từng siêu thị theo tỉ lệ trọng số đó so với
        tổng trọng số mọi siêu thị trong chiến dịch). Số liệu THỰC TẾ (bán hàng/tồn kho) KHÔNG
        upload ở đây — báo cáo tự đọc từ dữ liệu đã đồng bộ.
      </p>
      {error && <div className="form-error"><p>{error}</p></div>}

      <h2>Danh sách chiến dịch</h2>
      <DataTable
        columns={[
          { key: 'name', label: 'Tên chiến dịch' },
          { key: 'startDate', label: 'Bắt đầu', render: (r) => (r.startDate || '').slice(0, 10) },
          { key: 'endDate', label: 'Kết thúc', render: (r) => (r.endDate || '').slice(0, 10) },
          { key: 'skuCount', label: 'Số SKU' },
          { key: 'storeWeightCount', label: 'Số siêu thị (trọng số)' },
          { key: 'isActive', label: 'Trạng thái', render: (r) => (r.isActive ? 'Đang hoạt động' : 'Đã khoá') },
          {
            key: 'actions', label: '', render: (r) => (
              <>
                <button type="button" onClick={() => openCampaignDetail(r.id)}>Quản lý SKU/Trọng số</button>{' '}
                {/* "Sửa" chặn ở backend khi đã đóng (xem PUT /:id) — vô
                    hiệu hoá luôn ở đây để không bấm vào chỉ để nhận lỗi,
                    phải "Mở lại" trước. */}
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
          placeholder="Tên chiến dịch (vd Gia Đình Là Số 1 - T6 Kỳ 2)"
          value={campaignForm.name}
          onChange={(e) => setCampaignForm({ ...campaignForm, name: e.target.value })}
          required
        />
        <label>
          Ngày bắt đầu CTKM
          <input type="date" value={campaignForm.startDate} onChange={(e) => setCampaignForm({ ...campaignForm, startDate: e.target.value })} required />
        </label>
        <label>
          Ngày kết thúc CTKM
          <input type="date" value={campaignForm.endDate} onChange={(e) => setCampaignForm({ ...campaignForm, endDate: e.target.value })} required />
        </label>
        {/* "Cập nhật số liệu tới ngày" đã BỎ HẲN (bản 14.27, theo yêu cầu
            người dùng "báo cáo weekly post theo ngày bắt đầu và ngày kết
            thúc nhập theo chiến dịch giống push sale") — chính ô này gây
            ra sự cố thật (đặt sớm hơn Ngày bắt đầu khiến báo cáo luôn ra
            0) — báo cáo giờ LUÔN tính từ Ngày bắt đầu tới MIN(hôm nay,
            Ngày kết thúc), không còn ô nào khác để ghi đè. */}
        <div className="inline-actions">
          <button type="submit" disabled={savingCampaign}>{savingCampaign ? 'Đang lưu...' : 'Lưu'}</button>
          <button type="button" onClick={startAddCampaign}>Thêm chiến dịch mới (form trống)</button>
        </div>
      </form>

      {selectedCampaign && <CampaignDetail key={selectedCampaign.id} campaign={selectedCampaign} focusToken={focusToken} onClose={() => setSelectedCampaignId(null)} />}
    </div>
  );
}

function CampaignDetail({ campaign, focusToken, onClose }) {
  // refreshToken (bản 14.25) — tăng lên mỗi lần Nhập file GỘP thành công,
  // để CẢ SkuPanel LẪN StoreWeightPanel tự load lại bảng của mình (2 bảng
  // CSDL vẫn tách riêng — chỉ GỘP khâu upload file, không gộp dữ liệu).
  const [refreshToken, setRefreshToken] = useState(0);
  // skuCount/storeWeightCount (bản 14.25, sửa lỗi review — nút "Xuất file"
  // gộp trước đây KHÔNG tự tắt khi chiến dịch chưa có dòng nào, khác 2 nút
  // "Xuất file" riêng cũ đã có `disabled={... || !rows.length}`) — 2
  // panel tự báo SỐ DÒNG THẬT đang có lên đây qua `onRowsChange`, dùng để
  // bật/tắt đúng nút "Xuất file" ở CombinedImportPanel.
  const [skuCount, setSkuCount] = useState(0);
  const [storeWeightCount, setStoreWeightCount] = useState(0);
  // detailRef (21/12/2026, theo yêu cầu người dùng) — bấm "Quản lý
  // SKU/Trọng số" ở 1 dòng chiến dịch BẤT KỲ trong bảng danh sách (có thể
  // nằm rất xa phía trên) trước đây phải TỰ CUỘN TAY xuống mới thấy khung
  // chi tiết này (luôn render ở CUỐI trang, sau cả bảng danh sách lẫn form
  // thêm/sửa) — nay TỰ CUỘN xuống ngay khi mở.
  //
  // PHỤ THUỘC `focusToken` (SỬA theo /code-review, KHÔNG dùng
  // `campaign.id`) — `campaign.id` KHÔNG đổi khi admin bấm lại nút
  // "Quản lý SKU/Trọng số" của CHÍNH chiến dịch đang mở (vd cuộn lên xem
  // lại bảng danh sách rồi bấm lại đúng dòng đó) — `setSelectedCampaignId`
  // khi đó là NO-OP (giá trị cũ = giá trị mới), React bỏ qua re-render,
  // effect phụ thuộc `campaign.id` sẽ KHÔNG chạy lại, tái lập đúng lỗi
  // "bấm không cuộn" mà tính năng này sinh ra để sửa. `focusToken` (tăng ở
  // component cha MỖI lần bấm nút, kể cả bấm lại cùng 1 dòng) đảm bảo
  // effect LUÔN chạy lại, bất kể chiến dịch đổi hay giữ nguyên.
  const detailRef = useRef(null);
  useEffect(() => {
    if (typeof detailRef.current?.scrollIntoView === 'function') {
      detailRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusToken]);
  return (
    <div ref={detailRef} style={{ marginTop: 24, borderTop: '2px solid #ccc', paddingTop: 16 }}>
      <h2>Chi tiết chiến dịch: {campaign.name} <button type="button" onClick={onClose}>Đóng</button></h2>
      {/* isActive (bản 11.40) — chiến dịch ĐÃ ĐÓNG (khác nút "Đóng" ngay
          trên, chỉ để thu gọn khung chi tiết này) chặn nhập/xoá SKU/trọng
          số, xem SkuPanel/StoreWeightPanel. */}
      {!campaign.isActive && (
        <p className="form-hint">
          ⚠️ Chiến dịch này ĐÃ ĐÓNG — chỉ xem/xuất file, không nhập/xoá thêm được. Bấm "Mở lại" ở danh sách chiến dịch nếu cần sửa.
        </p>
      )}
      <CombinedImportPanel
        campaignId={campaign.id}
        isActive={campaign.isActive}
        hasAnyData={skuCount > 0 || storeWeightCount > 0}
        onImported={() => setRefreshToken((t) => t + 1)}
      />
      <SkuPanel campaignId={campaign.id} isActive={campaign.isActive} reloadKey={refreshToken} onRowsChange={setSkuCount} />
      <StoreWeightPanel campaignId={campaign.id} isActive={campaign.isActive} reloadKey={refreshToken} onRowsChange={setStoreWeightCount} />
    </div>
  );
}

// CombinedImportPanel (bản 14.25, theo yêu cầu người dùng — "nhập file của
// weekly post phải nhập 2 file, cho gộp vào nhập 1 file được không?") —
// GỘP "Tải file mẫu"/"Xuất file"/"Nhập file" của SKU + Trọng số siêu thị
// thành 1 bộ nút DUY NHẤT, đọc/ghi 1 file Excel 2 sheet ("Ma hang" + "Trong
// so sieu thi", tên sheet CỐ ĐỊNH — xem etl/lib/promoCampaignImport.js).
// THAY THẾ HOÀN TOÀN 6 nút/route cũ (3 của SkuPanel + 3 của
// StoreWeightPanel) — KHÔNG giữ song song, theo đúng yêu cầu người dùng.
// 2 bảng CSDL (dwh.PromoCampaignSkus/PromoCampaignStoreWeights) KHÔNG đổi
// — chỉ gộp khâu đóng gói file.
function CombinedImportPanel({ campaignId, isActive, hasAnyData, onImported }) {
  const [error, setError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);
  // autoDays — số ngày gần nhất dùng để TỰ ĐỘNG tính lại Trọng số siêu thị
  // NGAY sau khi nhập xong (kế thừa đúng hành vi bản 11.45 của
  // StoreWeightPanel cũ — xem chú thích backend
  // runStoreWeightAutoCalculate()). Tách biệt với "Tính lại trọng số" thủ
  // công bên dưới ở StoreWeightPanel (hành động riêng, có xác nhận).
  const [autoDays, setAutoDays] = useState(90);

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/promo-campaigns/sku-store-weights/template', 'mau-sku-trongso-chien-dich-km.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function exportCombined() {
    setExporting(true);
    try {
      await api.downloadFile(`/promo-campaigns/${campaignId}/sku-store-weights/export`, 'sku-trongso-chien-dich-km.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }


  return (
    <div style={{ marginTop: 24, marginBottom: 24, border: '1px solid #ccc', borderRadius: 6, padding: 16 }}>
      <h3>Nhập/xuất file (1 file Excel — 2 sheet "Ma hang" + "Trong so sieu thi")</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
        <button type="button" onClick={exportCombined} disabled={exporting || !hasAnyData}>
          {exporting ? 'Đang xuất...' : 'Xuất file'}
        </button>
      </div>
      {isActive && (
        <>
          <p className="form-hint">
            Số ngày gần nhất dùng để TỰ ĐỘNG tính Trọng số siêu thị{' '}
            <input
              type="number" min="1" max="366" value={autoDays}
              onChange={(e) => setAutoDays(e.target.value)}
              style={{ width: 70 }}
            />{' '}
            ngày (chọn trước khi nhập file — cột "Trọng số" trong sheet "Trong so sieu thi" chỉ
            cần có "Mã điểm", điền số gì cũng được, sẽ tự tính lại ngay sau khi nhập xong).
          </p>
          <ImportFileForm
            url={`/promo-campaigns/${campaignId}/sku-store-weights/import`}
            buttonText="Nhập file"
            extraFields={{ autoDays }}
            onResult={(result) => { setImportResult(result); if (result) onImported(); }}
          />
        </>
      )}
      {importResult && (
        <div className="import-result">
          {/* importResult.partial (bản 14.25, sửa lỗi review) — 1 bước
              nhập lỗi GIỮA CHỪNG sau khi bước trước đã commit thật, "sku"/
              "storeWeight" có thể là null (bước đó CHƯA kịp chạy) — hiện
              rõ bước nào đã lưu/bước nào chưa, không giả định cả 2 đều có
              dữ liệu như lúc nhập thành công bình thường. */}
          {importResult.partial && <p className="form-error">⚠️ {importResult.error}</p>}
          {importResult.sku ? (
            <>
              <ImportCounts result={importResult.sku} label={'Sheet "Ma hang"'} />
              {importResult.sku.rowErrors?.length > 0 && (
                <>
                  <p>⚠️ Sheet "Ma hang" — {importResult.sku.rowErrors.length} dòng bị bỏ qua:</p>
                  <ul>{importResult.sku.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </>
              )}
              {/* rowWarnings (bản 14.32) — KHÁC HẲN rowErrors ở trên: dòng
                  này KHÔNG bị loại trừ, VẪN được nhập/gộp bình thường,
                  chỉ cảnh báo để admin biết (vd 2 dòng Mart+MiniMart cùng
                  Mã 10 số đã được GỘP thành 1). Tiêu đề cố ý khác hẳn
                  "bị bỏ qua" ở trên để không gây hiểu nhầm là bị loại. */}
              <ExcludedNotes result={importResult.sku} />
              <ImportNotes
                title={`⚠️ Sheet "Ma hang": ${importResult.sku.sameStoreWarningCount} trường hợp cùng mã hàng, cùng siêu thị mà khai khác nhau. Hệ thống đã nhập đủ các dòng: chỉ tiêu cộng lại, hàng bán và tồn kho tính 1 lần, giá trị tồn theo giá thấp nhất. Bạn xem lại dòng nào sai:`}
                items={importResult.sku.sameStoreWarnings}
              />
              <ImportNotes
                title={`⚠️ Sheet "Ma hang": ${importResult.sku.oldScopeRowCount} dòng đang lưu của mã hàng có trong file vẫn được giữ và vẫn cộng vào chỉ tiêu, vì file không có dòng này. Muốn bỏ thì xoá dòng đó, hoặc nhập lại và chọn "Thay toàn bộ":`}
                items={importResult.sku.oldScopeRows}
              />
              {importResult.sku.rowWarnings?.length > 0 && (
                <>
                  <p>ℹ️ Sheet "Ma hang" — {importResult.sku.rowWarnings.length} cảnh báo (KHÔNG loại trừ dòng nào):</p>
                  <ul>{importResult.sku.rowWarnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                </>
              )}
            </>
          ) : (
            <p className="form-hint">(Sheet "Ma hang" CHƯA kịp xử lý do lỗi giữa chừng ở trên.)</p>
          )}
          {importResult.storeWeight ? (
            <>
              <ImportCounts result={importResult.storeWeight} label={'Sheet "Trong so sieu thi"'} />
              {importResult.storeWeight.rowErrors?.length > 0 && (
                <>
                  <p>⚠️ Sheet "Trong so sieu thi" — {importResult.storeWeight.rowErrors.length} dòng bị bỏ qua:</p>
                  <ul>{importResult.storeWeight.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
                </>
              )}
            </>
          ) : (
            <p className="form-hint">(Sheet "Trong so sieu thi" CHƯA kịp xử lý do lỗi giữa chừng ở trên.)</p>
          )}
          {!importResult.partial && (
            importResult.autoCalculate ? (
              <p>✅ Đã tự động tính lại trọng số cho {importResult.autoCalculate.updated} siêu thị theo doanh thu từ {importResult.autoCalculate.from} đến {importResult.autoCalculate.to}.</p>
            ) : (
              <p className="form-hint">(Chưa tự động tính trọng số — sheet "Trong so sieu thi" chưa có siêu thị nào.)</p>
            )
          )}
        </div>
      )}
    </div>
  );
}

function SkuPanel({ campaignId, isActive, reloadKey, onRowsChange }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/promo-campaigns/${campaignId}/skus`).then((data) => {
      setRows(data);
      onRowsChange?.(data.length);
    }).catch(err => setError(err.message));
  }
  // reloadKey (bản 14.25) — tăng ở CampaignDetail mỗi lần "Nhập file" gộp
  // (CombinedImportPanel) thành công, để bảng này tự load lại — "Tải file
  // mẫu"/"Xuất file"/"Nhập file" đã chuyển hết sang CombinedImportPanel.
  useEffect(reload, [campaignId, reloadKey]);

  async function removeRow(row) {
    if (!window.confirm(`Xoá SKU "${row.maHang}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/promo-campaigns/${campaignId}/skus/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  // deleteSelected (SỬA bản 11.41, theo báo cáo người dùng — "ấn xoá hàng
  // loạt không xoá được") — TRƯỚC ĐÂY 1 dòng lỗi giữa chừng (vd CSDL chậm/
  // timeout — DSMART16 Live và HCRC_DWH dùng CHUNG 1 SQL Server, server
  // bận lúc nào cũng có thể ảnh hưởng cả 2) làm DỪNG HẲN vòng lặp — các
  // dòng xoá thành công TRƯỚC đó không được dọn khỏi danh sách đã chọn
  // (không gọi `reload()`/`selection.clear()`), người dùng thấy như KHÔNG
  // xoá được dòng nào dù thực ra đã xoá được 1 phần. Giờ XOÁ TIẾP dù có
  // dòng lỗi, báo rõ xoá được bao nhiêu/lỗi bao nhiêu để biết còn sót gì
  // cần thử lại — không bỏ cuộc giữa chừng.
  async function deleteSelected() {
    const ids = [...selection.selectedIds];
    if (!ids.length) return;
    if (!confirm(`Xoá ${ids.length} SKU đã chọn?`)) return;
    setBulkDeleting(true);
    setError('');
    let succeeded = 0;
    let lastErrorMessage = '';
    for (const id of ids) {
      try {
        await api.del(`/promo-campaigns/${campaignId}/skus/${id}`);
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
      <h3>SKU (chỉ tiêu cả chuỗi)</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'skuCode', label: 'Mã hiển thị' },
          { key: 'skuName', label: 'Tên hàng' },
          { key: 'deptName', label: 'Ngành hàng' },
          { key: 'giaBanLe', label: 'Giá bán lẻ' },
          { key: 'giaKmMart', label: 'Giá KM Mart' },
          { key: 'giaKmMini', label: 'Giá KM Mini' },
          { key: 'applyScope', label: 'Áp dụng' },
          { key: 'soLuongKeHoachTotal', label: 'SL kế hoạch (cả chuỗi)' },
          { key: 'doanhThuKeHoachTotal', label: 'DT kế hoạch (cả chuỗi)' },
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

function StoreWeightPanel({ campaignId, isActive, reloadKey, onRowsChange }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [autoDays, setAutoDays] = useState(90);
  const [autoCalculating, setAutoCalculating] = useState(false);
  const [autoResult, setAutoResult] = useState(null);
  const [weightWarnings, setWeightWarnings] = useState([]);

  function reload() {
    api.get(`/promo-campaigns/${campaignId}/weight-check`).then(d => setWeightWarnings(d.warnings)).catch(err => setError(err.message));
    api.get(`/promo-campaigns/${campaignId}/store-weights`).then((data) => {
      setRows(data);
      onRowsChange?.(data.length);
    }).catch(err => setError(err.message));
  }
  // reloadKey — xem chú thích ở SkuPanel cùng file (bản 14.25): "Nhập
  // file" đã chuyển sang CombinedImportPanel, bảng này chỉ tự load lại
  // theo tín hiệu từ đó (hoặc sau khi tự bấm "Tính lại trọng số" bên dưới).
  useEffect(reload, [campaignId, reloadKey]);

  async function removeRow(row) {
    if (!window.confirm(`Xoá trọng số mã Điểm "${row.maDiem}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/promo-campaigns/${campaignId}/store-weights/${row.id}`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  // deleteSelected — xem chú thích đầy đủ ở SkuPanel cùng file (bản
  // 11.41, cùng lỗi: dừng hẳn giữa chừng nếu 1 dòng lỗi) — áp dụng y hệt
  // ở đây.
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
        await api.del(`/promo-campaigns/${campaignId}/store-weights/${id}`);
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

  // runAutoCalculate (bản 11.44/11.45) — gọi THẲNG API tính tự động. Từ
  // bản 14.25, lần "tự động ngay sau khi nhập file" đã chuyển hẳn vào
  // route backend (CombinedImportPanel gửi `autoDays` kèm file, backend tự
  // gọi runStoreWeightAutoCalculate() — xem etl/routes/admin/
  // promoCampaigns.js) — hàm này ở đây giờ CHỈ còn phục vụ nút "Tính lại
  // trọng số" bấm TAY bên dưới (luôn hỏi xác nhận, vì GHI ĐÈ Trọng số đã
  // có sẵn, có thể là số liệu thật đã tính lần trước).
  async function runAutoCalculate(days) {
    setError('');
    setAutoResult(null);
    try {
      const result = await api.post(`/promo-campaigns/${campaignId}/store-weights/auto-calculate`, { days: Number(days) });
      setAutoResult(result);
      reload();
    } catch (err) {
      setError(err.message);
    }
  }

  // autoCalculate (bản 11.44, theo yêu cầu người dùng — "nhập tay Trọng số
  // mất thời gian, hệ thống có sẵn doanh thu rồi, tự tính giúp được
  // không?") — nút bấm TAY để TÍNH LẠI (vd đổi số ngày khác với lần tự
  // động lúc nhập file) — luôn xác nhận trước vì GHI ĐÈ Trọng số hiện có.
  async function autoCalculate() {
    if (!rows.length) return setError('Chưa có siêu thị nào trong danh sách — nhập file "Mã điểm" trước (cột "Trọng số" điền tạm số bất kỳ, sẽ được tính tự động ngay khi nhập xong).');
    if (!window.confirm(`Tính lại Trọng số theo doanh thu thật ${autoDays} ngày gần nhất cho TẤT CẢ ${rows.length} siêu thị đang có trong danh sách? Trọng số hiện tại sẽ bị GHI ĐÈ.`)) return;
    setAutoCalculating(true);
    try {
      await runAutoCalculate(autoDays);
    } finally {
      setAutoCalculating(false);
    }
  }

  const totalWeight = rows.reduce((s, r) => s + (r.storeWeight || 0), 0);

  return (
    <div style={{ marginTop: 24 }}>
      <h3>Trọng số siêu thị</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      {weightWarnings.map((w, i) => <div key={i} className="form-warning"><p>⚠️ {w}</p></div>)}
      {autoResult && (
        <p className="form-hint">
          ✅ Đã tính lại trọng số cho {autoResult.updated} siêu thị theo doanh thu từ {autoResult.from} đến {autoResult.to}.
        </p>
      )}
      {isActive && (
        <div className="inline-actions" style={{ marginTop: 8 }}>
          <button type="button" onClick={autoCalculate} disabled={autoCalculating}>
            {autoCalculating ? 'Đang tính...' : `Tính lại trọng số (${autoDays} ngày gần nhất)`}
          </button>
          <span className="form-hint">dùng khi muốn tính lại sau này (vd đổi số ngày), không cần up lại file</span>
        </div>
      )}
      <p>Tổng trọng số hiện có: {totalWeight.toLocaleString('vi-VN')} ({rows.length} siêu thị)</p>
      <DataTable
        columns={[
          { key: 'maDiem', label: 'Mã điểm' },
          { key: 'storeWeight', label: 'Trọng số', render: (r) => r.storeWeight?.toLocaleString('vi-VN') },
          {
            key: 'shareOfTotal', label: 'Tỉ lệ / tổng',
            render: (r) => (totalWeight > 0 ? `${((r.storeWeight / totalWeight) * 100).toFixed(2)}%` : '—')
          },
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
