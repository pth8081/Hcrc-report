// pages/ForecastPostCampaignsPage.jsx — Trang "Chiến dịch Forecast Post":
// admin tạo chiến dịch (1 kỳ, Ngày bắt đầu/kết thúc BẮT BUỘC — khác Push
// Sale, vì Forecast Post luôn cần biết đúng độ dài kỳ để tính "Kỳ trước
// liền kề"/"Kỳ trước nữa"), nhập 1 FILE GỘP (theo yêu cầu người dùng — "gộp
// 2 file mẫu thành 1 file cho tiện, điểm chung là mã hàng với các điểm
// siêu thị áp dụng") có 2 sheet:
//   1. "Ma hang" — Chỉ tiêu Mã hàng, dùng cho BÁO CÁO FORECAST POST sheet
//      "Ma hang" — Giá bán/Giá KM/Scheme KM/Mã hàng tặng kèm/HOT/Đơn vị
//      sản phẩm CẤP CẢ CHIẾN DỊCH (không theo từng siêu thị, KHÁC hẳn
//      sheet "Chi tiet sieu thi" bên dưới — bản 12.85, THAY HẲN 3 cột
//      SL/Doanh số/Lợi nhuận DỰ KIẾN cũ, nay đã có TB 15 ngày/TB 15 ngày
//      cao nhất tự tính từ bản 12.77), theo phạm vi siêu thị áp dụng/loại
//      trừ — báo cáo TỰ đối chiếu với số liệu THỰC TẾ lấy từ dữ liệu bán
//      hàng đã đồng bộ (domain `doanhthu_sku_nganhhang`).
//   2. "Chi tiet sieu thi" — Giá/Scheme KM, dùng cho BÁO CÁO FORECAST POST
//      sheet "Chi tiết theo siêu thị" (Giá bán/Giá KM/Scheme KM/Mã hàng
//      tặng kèm theo từng Mã ST — nhập tay TRƯỚC khi IT cài khuyến mãi
//      thật lên DSMART16 — ĐỘC LẬP với bộ Giá/Scheme ở sheet "Ma hang",
//      không tự đồng bộ 2 chiều). "Mã ST" = "All" có thể kèm "Mã ST loại
//      trừ" (bản mới, danh sách Mã Điểm cách nhau dấu phẩy) = áp dụng
//      TOÀN CHUỖI TRỪ những điểm đó — khỏi phải gõ hết từng điểm còn lại.
// VẪN 2 BẢNG ĐÍCH RIÊNG (dwh.ForecastPostTargets/Pricing, xem
// etl/lib/forecastPostImport.js) — chỉ gộp FILE NHẬP/TEMPLATE/XUẤT, KHÔNG
// gộp dữ liệu/bảng xem (2 DataTable riêng bên dưới vẫn tách biệt, mỗi cái
// tự xoá từng dòng/chọn nhiều đúng bảng của nó).
// Xem "bc-forecast-post.md" + etl/routes/admin/forecastPostCampaigns.js.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import { useRowSelection } from '../lib/useRowSelection';
import ImportFileForm, { ExcludedNotes, ImportCounts, ImportNotes } from '../components/ImportFileForm';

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
        Dùng cho <strong>báo cáo "Forecast Post"</strong> (menu "Báo cáo MKT") — mỗi chiến dịch
        ứng với 1 kỳ bán hàng (vd "HOT KỲ 2", 15-31/12). Nhập <strong>1 FILE GỘP</strong>, 2 sheet:
      </p>
      <ol>
        <li><strong>Sheet "Ma hang"</strong> — Chỉ tiêu Mã hàng: Giá bán/Giá KM/Scheme KM/Mã hàng
          tặng kèm/HOT/Đơn vị sản phẩm theo phạm vi siêu thị áp dụng/loại trừ (thường 1 dòng/mã hàng,
          nhưng CHO PHÉP nhiều dòng CÙNG mã hàng khi khác siêu thị, khác tên hàng, khác đơn vị hoặc khác giá;
          chỉ dòng giống hệt nhau mới bị bỏ bớt) — báo cáo tự đối chiếu với TB 15 ngày/Tổng 15 ngày cao nhất tính từ
          số liệu bán hàng thật.</li>
        <li><strong>Sheet "Chi tiet sieu thi"</strong> — Giá/Scheme KM: Giá bán/Giá KM/Scheme KM nhập
          tay TRƯỚC khi IT cài khuyến mãi thật lên DSMART16 (giai đoạn lập kế hoạch, KHÔNG đọc ngược
          từ DSMART16) — THEO TỪNG SIÊU THỊ, ĐỘC LẬP với bộ Giá/Scheme ở sheet "Ma hang" bên trên
          (2 bộ giá trị riêng, không tự đồng bộ 2 chiều).</li>
      </ol>
      <p className="form-hint">
        Chỉ cần sửa/điền 1 trong 2 sheet mỗi lượt vẫn nhập được bình thường — sheet còn lại để
        trống (chỉ giữ hàng tiêu đề) sẽ KHÔNG đổi dữ liệu đã có của loại Chỉ tiêu đó. XOÁ 1 dòng
        khỏi sheet rồi nhập lại KHÔNG xoá dòng đó khỏi hệ thống — muốn xoá hẳn thì chọn
        "Thay toàn bộ" lúc nhập, hoặc bấm nút "Xoá" ngay tại đúng dòng đó ở bảng bên dưới.
      </p>
      <p className="form-hint">
        <strong>"Áp dụng Mart"/"Áp dụng Minimart"</strong> (cả 2 sheet, bản mới) — LỚP LỌC THÊM theo
        LOẠI CHUỖI (Mart/Minimart, xem "Ánh xạ Điểm - STK_ID"), GIAO (AND) với "Mã điểm/ST áp
        dụng/loại trừ" ở cột bên cạnh — để trống CẢ 2 ô = KHÔNG lọc thêm gì (mặc định cũ). Gõ "All"
        vào 1 ô = CHỈ áp dụng đúng loại chuỗi đó (vd gõ "All" ở "Áp dụng Mart", để trống "Áp dụng
        Minimart" = CHỈ tính các điểm MART, bỏ hẳn Minimart lẫn Kho). "Mã điểm/ST loại trừ
        Mart"/"Minimart" chỉ có tác dụng khi "Áp dụng Mart"/"Minimart" tương ứng đang = "All". <strong>
        Mã điểm ở đây luôn là mã 3 số (STK kỳ MỚI — MaStkMoi) — KHÔNG gõ mã kho.</strong>
      </p>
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

      {selectedCampaign && <CampaignDetail key={selectedCampaign.id} campaign={selectedCampaign} onClose={() => setSelectedCampaignId(null)} onDataImported={reloadCampaigns} />}
    </div>
  );
}

function CampaignDetail({ campaign, onClose, onDataImported }) {
  // reloadKey (bản mới) — tăng lên sau khi ImportPanel nhập file GỘP thành
  // công, truyền xuống CẢ 2 bảng bên dưới để chúng tự tải lại đúng dữ liệu
  // mới (2 bảng KHÔNG còn tự gọi API nhập — xem ImportPanel).
  const [reloadKey, setReloadKey] = useState(0);
  const hasAnyRows = (campaign.targetCount || 0) + (campaign.pricingCount || 0) > 0;
  function handleImported() {
    setReloadKey((k) => k + 1);
    onDataImported(); // tải lại targetCount/pricingCount ở bảng Danh sách chiến dịch (dùng để disable nút "Xuất Excel" khi chưa có dòng nào)
  }
  return (
    <div style={{ marginTop: 24, borderTop: '2px solid #ccc', paddingTop: 16 }}>
      <h2>Chi tiết chiến dịch: {campaign.name} <button type="button" onClick={onClose}>Đóng</button></h2>
      {!campaign.isActive && (
        <p className="form-hint">
          ⚠️ Chiến dịch này ĐÃ ĐÓNG — chỉ xem/xuất file, không nhập/xoá thêm được. Bấm "Mở lại" ở danh sách chiến dịch nếu cần sửa.
        </p>
      )}
      <ImportPanel campaignId={campaign.id} isActive={campaign.isActive} hasAnyRows={hasAnyRows} onImported={handleImported} />
      {/* 2 bảng Chỉ tiêu (Mã hàng + Giá/Scheme KM) gói trong <details> thu
          gọn mặc định (theo yêu cầu người dùng — "nếu cần 2 chỉ tiêu ấy thì
          làm chỉ tiêu gần nhau giống cái MTD doanh thu kế hoạch ấy, và cũng
          làm cái nút thu gọn như vậy nhé") — mirror ĐÚNG mẫu
          MtdKeHoachChiTieuPage.jsx/SalesTargetsPage.jsx (asSection): bấm
          đúng 1 lần vào tiêu đề <h3> là ẩn/hiện toàn bộ bảng + nút Xoá hàng
          loạt của đúng phần đó — giảm hẳn độ dài trang khi danh sách mã
          hàng/dòng giá nhiều, 2 bảng vẫn đứng NGAY CẠNH NHAU (không phải
          chuyển trang/menu khác như trước bản 12.67 gộp B2B/MTD). */}
      <div style={{ marginTop: 24, borderTop: '1px solid #ddd', paddingTop: 16 }}>
        <details>
          <summary><TargetsPanelTitle /></summary>
          <TargetsPanel campaignId={campaign.id} isActive={campaign.isActive} reloadKey={reloadKey} onDataChanged={onDataImported} />
        </details>
      </div>
      <div style={{ marginTop: 24, borderTop: '1px solid #ddd', paddingTop: 16 }}>
        <details>
          <summary><PricingPanelTitle /></summary>
          <PricingPanel campaignId={campaign.id} isActive={campaign.isActive} reloadKey={reloadKey} onDataChanged={onDataImported} />
        </details>
      </div>
    </div>
  );
}

// TargetsPanelTitle/PricingPanelTitle — tách riêng <h3> khỏi
// TargetsPanel()/PricingPanel() (dưới đây) để đặt ĐÚNG bên trong
// <summary> — <summary> không được chứa <div>/block phức tạp, chỉ nên
// bọc inline/heading; nội dung bảng + nút Xoá hàng loạt vẫn nằm NGUYÊN
// trong TargetsPanel()/PricingPanel() như cũ, chỉ bỏ <h3> ra ngoài.
function TargetsPanelTitle() {
  return <h3 style={{ display: 'inline' }}>1. Chỉ tiêu Mã hàng (sheet "Ma hang")</h3>;
}
function PricingPanelTitle() {
  return <h3 style={{ display: 'inline' }}>2. Giá/Scheme KM (sheet "Chi tiet sieu thi")</h3>;
}

// ImportPanel (bản mới, theo yêu cầu người dùng — "gộp 2 file mẫu thành 1
// file cho tiện") — 1 khu nhập/tải mẫu/xuất DUY NHẤT cho CẢ 2 loại Chỉ
// tiêu (1 file .xlsx, 2 sheet "Ma hang"/"Chi tiet sieu thi") — thay cho 2
// khu riêng trước đây ở TargetsPanel/PricingPanel. Kết quả nhập trả về
// RIÊNG theo từng sheet ({ targets: {...}, pricing: {...} }) nên vẫn hiện
// đủ chi tiết lỗi/tự nội suy của TỪNG loại Chỉ tiêu.
function ImportPanel({ campaignId, isActive, hasAnyRows, onImported }) {
  const [error, setError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [exporting, setExporting] = useState(false);


  async function downloadTemplate() {
    setDownloadingTemplate(true);
    try {
      await api.downloadFile('/forecast-post-campaigns/template', 'mau-forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloadingTemplate(false);
    }
  }

  async function exportData() {
    setExporting(true);
    try {
      await api.downloadFile(`/forecast-post-campaigns/${campaignId}/export`, 'forecast-post.xlsx');
    } catch (err) {
      setError(err.message);
    } finally {
      setExporting(false);
    }
  }

  function renderResultBlock(label, sheetResult) {
    if (!sheetResult) return null;
    // 0 thêm mới/0 cập nhật/0 dòng lỗi — KHÔNG hiện "✅ thành công" (dễ hiểu
    // nhầm là ĐÃ xử lý xong trong khi thật ra sheet này không có gì để đọc,
    // có thể do để trống CÓ CHỦ Ý hoặc gõ sai tên tab — xem findSheetByName()).
    const nothingHappened = !sheetResult.inserted && !sheetResult.updated && !sheetResult.unchanged && !sheetResult.rowErrors?.length && !sheetResult.autoMapped?.length;
    return (
      <div style={{ marginTop: 8 }}>
        {nothingHappened ? (
          <p>— <strong>{label}</strong>: không có dòng dữ liệu nào để nhập (sheet để trống, hoặc tên tab không đúng).</p>
        ) : (
          <ImportCounts result={sheetResult} label={label} />
        )}
        {sheetResult.inserted > 0 && sheetResult.missingColumns?.length > 0 && (
          <p>⚠️ {sheetResult.inserted} dòng thêm mới đang để trống các cột file không có ở trên.</p>
        )}
        {sheetResult.rowErrors?.length > 0 && (
          <>
            <p>⚠️ {sheetResult.rowErrors.length} dòng bị bỏ qua:</p>
            <ul>{sheetResult.rowErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>
          </>
        )}
        <ExcludedNotes result={sheetResult} />
        <ImportNotes
          title={`⚠️ ${sheetResult.sameStoreWarningCount} trường hợp cùng mặt hàng, cùng siêu thị mà khai khác nhau. Hệ thống đã nhập đủ các dòng, bạn xem lại dòng nào sai:`}
          items={sheetResult.sameStoreWarnings}
        />
        <ImportNotes
          title={`⚠️ ${sheetResult.guessedRowCount} mã có nhiều dòng cùng siêu thị mà file thiếu cột, không rõ sửa dòng nào. Hệ thống đã nhập và ghép theo thứ tự dòng, bạn xem lại các mã này. Để chắc chắn, bấm "Xuất Excel" lấy file đủ cột rồi sửa trên đó:`}
          items={sheetResult.guessedRows}
        />
        <ImportNotes
          title={`⚠️ ${sheetResult.oldScopeRowCount} dòng cũ của mã hàng có trong file vẫn còn trong hệ thống và vẫn hiện trên báo cáo, vì file không có dòng này. Muốn bỏ thì xoá dòng đó, hoặc nhập lại và chọn "Thay toàn bộ":`}
          items={sheetResult.oldScopeRows}
        />
        {sheetResult.autoMapped?.length > 0 && (
          <>
            <p>ℹ️ Đã tự động nội suy {sheetResult.autoMapped.length} dòng gõ mã kho (STK_ID) sang đúng Mã Điểm:</p>
            <ul>{sheetResult.autoMapped.map((e, i) => <li key={i}>{e}</li>)}</ul>
          </>
        )}
      </div>
    );
  }

  return (
    <div>
      <h3>Nhập dữ liệu Forecast Post (1 file, 2 sheet "Ma hang" + "Chi tiet sieu thi")</h3>
      {error && <div className="form-error"><p>{error}</p></div>}
      <div className="inline-actions">
        <button type="button" onClick={downloadTemplate} disabled={downloadingTemplate}>
          {downloadingTemplate ? 'Đang tải...' : 'Tải file mẫu'}
        </button>
        <button type="button" onClick={exportData} disabled={exporting || !hasAnyRows}>
          {exporting ? 'Đang xuất...' : 'Xuất Excel (dữ liệu hiện có)'}
        </button>
      </div>
      {isActive && (
        <ImportFileForm
          url={`/forecast-post-campaigns/${campaignId}/import`}
          buttonText="Nhập dữ liệu"
          onResult={(result) => { setImportResult(result); if (result) onImported(); }}
        />
      )}
      {importResult && (
        <div className="import-result">
          {renderResultBlock('Sheet "Ma hang" (Chỉ tiêu Mã hàng)', importResult.targets)}
          {renderResultBlock('Sheet "Chi tiet sieu thi" (Giá/Scheme KM)', importResult.pricing)}
          <ImportNotes title="⚠️ 2 sheet đang giữ 2 giá khác nhau sau khi loại trừ, sửa lại cho khớp:" items={importResult.priceMismatches} />
        </div>
      )}
    </div>
  );
}

function TargetsPanel({ campaignId, isActive, reloadKey, onDataChanged }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/forecast-post-campaigns/${campaignId}/targets`).then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, [campaignId, reloadKey]);

  async function removeRow(row) {
    if (!window.confirm(`Xoá mã hàng "${row.maHang}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/forecast-post-campaigns/${campaignId}/targets/${row.id}`);
      reload();
      onDataChanged(); // cập nhật lại targetCount ở bảng Danh sách chiến dịch (dùng để disable nút "Xuất Excel" ở ImportPanel khi hết dòng)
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
    onDataChanged();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} dòng — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót rồi thử lại.`);
    }
    setBulkDeleting(false);
  }

  return (
    <div>
      {error && <div className="form-error"><p>{error}</p></div>}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'skuName', label: 'Tên hàng' },
          { key: 'maDiemApDung', label: 'Mã điểm áp dụng' },
          { key: 'maDiemLoaiTru', label: 'Mã điểm loại trừ', render: (r) => r.maDiemLoaiTru || '—' },
          { key: 'apDungMart', label: 'Áp dụng Mart', render: (r) => r.apDungMart || '—' },
          { key: 'maDiemLoaiTruMart', label: 'Mã điểm loại trừ Mart', render: (r) => r.maDiemLoaiTruMart || '—' },
          { key: 'apDungMinimart', label: 'Áp dụng Minimart', render: (r) => r.apDungMinimart || '—' },
          { key: 'maDiemLoaiTruMinimart', label: 'Mã điểm loại trừ Minimart', render: (r) => r.maDiemLoaiTruMinimart || '—' },
          { key: 'giaBan', label: 'Giá bán' },
          { key: 'giaKM', label: 'Giá KM' },
          { key: 'schemeKM', label: 'Scheme KM' },
          { key: 'maHangTangKem', label: 'Mã hàng tặng kèm', render: (r) => r.maHangTangKem || '—' },
          { key: 'hot', label: 'HOT', render: (r) => (r.hot || '—') },
          { key: 'donViSanPham', label: 'Đơn vị sản phẩm', render: (r) => r.donViSanPham || '—' },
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

function PricingPanel({ campaignId, isActive, reloadKey, onDataChanged }) {
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const selection = useRowSelection(row => row.id);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  function reload() {
    api.get(`/forecast-post-campaigns/${campaignId}/pricing`).then(setRows).catch(err => setError(err.message));
  }
  useEffect(reload, [campaignId, reloadKey]);

  async function removeRow(row) {
    if (!window.confirm(`Xoá dòng "${row.maHang}" / "${row.tenSieuThi}"?`)) return;
    setDeletingId(row.id);
    try {
      await api.del(`/forecast-post-campaigns/${campaignId}/pricing/${row.id}`);
      reload();
      onDataChanged(); // cập nhật lại pricingCount ở bảng Danh sách chiến dịch (dùng để disable nút "Xuất Excel" ở ImportPanel khi hết dòng)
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
    onDataChanged();
    if (succeeded < ids.length) {
      setError(`Đã xoá ${succeeded}/${ids.length} dòng — còn ${ids.length - succeeded} dòng lỗi (vd: "${lastErrorMessage}"). Chọn lại các dòng còn sót rồi thử lại.`);
    }
    setBulkDeleting(false);
  }

  return (
    <div>
      {error && <div className="form-error"><p>{error}</p></div>}
      <DataTable
        columns={[
          { key: 'maHang', label: 'Mã hàng' },
          { key: 'tenSieuThi', label: 'Siêu thị' },
          { key: 'apDungMart', label: 'Áp dụng Mart', render: (r) => r.apDungMart || '—' },
          { key: 'maDiemLoaiTruMart', label: 'Mã ST loại trừ Mart', render: (r) => r.maDiemLoaiTruMart || '—' },
          { key: 'apDungMinimart', label: 'Áp dụng Minimart', render: (r) => r.apDungMinimart || '—' },
          { key: 'maDiemLoaiTruMinimart', label: 'Mã ST loại trừ Minimart', render: (r) => r.maDiemLoaiTruMinimart || '—' },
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
