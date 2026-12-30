// pages/LoyaltyProgramsPage.jsx — Trang "Chương trình tích điểm" (bản 15.0), dùng cho "Chương trình tặng voucher - tích điểm khách hàng" (bc-tich-diem.md).
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import DataTable from '../components/DataTable';
import DateInput from '../components/DateInput';
import Modal from '../components/Modal';
import LoyaltyCardList from '../components/LoyaltyCardList';
import LoyaltyPosting from '../components/LoyaltyPosting';
import { useAuth } from '../lib/AuthContext';
import { useRowSelection } from '../lib/useRowSelection';
import { MAX_PREVIEW_DAYS, addDays, countDays, mergePreview, splitByMonth, todayVn } from '../lib/loyaltyPreview';

const EMPTY_CONDITION = { tu: '', den: '', phanTram: '', menhGia: '' };
const ANY_AMOUNT = { tu: '0', den: '', phanTram: '', menhGia: '' };
const EMPTY_FORM = { name: '', hinhThuc: 'DIEM', tuNgay: '', denNgay: '', phamVi: 'ALL', maDiems: [], theoDanhSach: false, emails: '', soNgayTra: '7', soPhutNhan: '60', batBuocBill: false, doiSoatTuNgay: '', daiVoucher: [], diemToiDa: '', phanTramDsmart: '', dieuKien: [EMPTY_CONDITION] };
const STATUS = {
  CHO: { label: 'Chờ tới ngày', color: '#8a6d00' }, CHAY: { label: 'Đang chạy', color: '#1b7a3d' },
  DUNG: { label: 'Tạm dừng', color: '#8a6d00' }, DONG: { label: 'Đã đóng', color: '#5a6672' }
};
const SCOPES = [['ALL', 'Tất cả Mart và Mini Mart'], ['MART', 'Chỉ Mart'], ['MINIMART', 'Chỉ Mini Mart'], ['STORES', 'Chọn từng siêu thị']];

const vn = (n) => Number(n).toLocaleString('vi-VN');
const dateVN = (iso) => (iso || '').slice(0, 10).split('-').reverse().join('/');
const isAnyAmount = (c) => !Number(c.tu) && String(c.tu) !== '' && (c.den === null || c.den === '');
const rewardText = (c) => (c.menhGia ? `voucher ${vn(c.menhGia)} đ` : `${vn(c.phanTram)}%`);
const conditionText = (c) => (c.dieuKien === 0 ? '% riêng của từng thẻ' : isAnyAmount(c) ? `Mọi giá trị bill: ${rewardText(c)}` : `Từ ${vn(c.tu)} ${c.den === null ? 'trở lên' : `đến dưới ${vn(c.den)}`}: ${rewardText(c)}`);
const digits = (s) => String(s).replace(/\D/g, '');

// Ô tiền: hiện dấu chấm phân cách, lưu số trần.
function MoneyInput({ value, onChange, ...rest }) {
  return <input inputMode="numeric" value={value === '' || value === null ? '' : vn(value)} onChange={(e) => onChange(digits(e.target.value))} {...rest} />;
}

function toForm(p) {
  return {
    name: p.name, hinhThuc: p.hinhThuc, tuNgay: p.tuNgay, denNgay: p.denNgay, phamVi: p.phamVi, maDiems: p.maDiems, theoDanhSach: p.theoDanhSach, emails: p.emails, soNgayTra: String(p.soNgayTra), soPhutNhan: String(p.soPhutNhan), batBuocBill: p.batBuocBill, doiSoatTuNgay: p.doiSoatTuNgay, daiVoucher: p.daiVoucher,
    diemToiDa: p.diemToiDa ? String(p.diemToiDa) : '',
    phanTramDsmart: p.phanTramDsmart === null ? '' : String(p.phanTramDsmart).replace('.', ','),
    dieuKien: p.dieuKien.map(c => ({ tu: String(c.tu), den: c.den === null ? '' : String(c.den), phanTram: String(c.phanTram ?? '').replace('.', ','), menhGia: String(c.menhGia ?? '') }))
  };
}

// Gõ % kiểu Việt Nam "2,5" hay "2.5" đều được.
const percentText = (v) => String(v).trim().replace(',', '.');
const toPayload = (f) => ({ ...f, phanTramDsmart: percentText(f.phanTramDsmart), dieuKien: f.dieuKien.map(c => ({ ...c, phanTram: percentText(c.phanTram) })) });

/** "= DSMART 1% + chương trình cộng 4%", hiện ngay khi đang gõ. */
function extraText(form, condition) {
  const total = percentText(condition.phanTram);
  const dsmart = percentText(form.phanTramDsmart);
  if (total && !dsmart && Number(total) > 0) return `= DSMART tự tích + chương trình cộng cho đủ ${vn(total)}%`;
  if (!total || !dsmart || !(Number(total) > 0) || !(Number(dsmart) >= 0)) return '';
  const extra = Math.round((Number(total) - Number(dsmart)) * 100) / 100;
  return extra > 0 ? `= DSMART ${vn(dsmart)}% + chương trình cộng ${vn(extra)}%` : `Phải lớn hơn ${vn(dsmart)}% của DSMART`;
}

const rangeText = (r) => (r.from === r.to ? dateVN(r.from) : `${dateVN(r.from)} đến ${dateVN(r.to)}`);

/** Cột "Ghi vào DSMART" ở danh sách chương trình. */
function PostingCell({ p }) {
  if (p.hinhThuc === 'VOUCHER') return <small>Không bao giờ ghi</small>;
  const so = (k) => p.ghiSo[k]?.dong || 0;
  const [label, color] = p.ghiDiem ? [p.hoanDiem ? 'Đang thu lại điểm' : p.ghiThu ? 'Đang chạy thử' : 'Đang ghi', '#1b7a3d'] : p.status === 'DONG' ? ['Đang tắt', '#5a6672'] : ['Chờ IT bật', '#8a6d00'];
  return (
    <>
      <b style={{ color }}>{label}</b>
      {!p.ghiDiem && p.ghiDiemLyDo && <><br /><small>{p.ghiDiemLyDo}</small></>}
      {so('DA_GHI') > 0 && <><br /><small>Đã ghi {vn(p.ghiSo.DA_GHI.diem)} điểm</small></>}
      {so('CHO_DUYET') > 0 && <><br /><small style={{ color: '#a8480b' }}>{vn(so('CHO_DUYET'))} bill chờ duyệt</small></>}
      {so('LOI') > 0 && <><br /><small className="form-error">{vn(so('LOI'))} dòng ghi lỗi</small></>}
    </>
  );
}

function PreviewResult({ result: r, dsmartKhai, voucher }) {
  const lech = !voucher && dsmartKhai !== '' && r.dsmart && Math.abs(Number(dsmartKhai) - r.dsmart.phanTram) >= 0.05;
  const plan = [
    { Id: 1, ten: `${voucher ? 'Tổng mệnh giá' : 'Chương trình cộng thêm'} trên ${vn(r.soNgay)} ngày có số liệu`, diem: vn(r.congThem) },
    { Id: 2, ten: `${voucher ? 'Giảm' : 'Trừ lại'} khi khách trả hàng, ước tính ${vn(Math.round(r.tyLeTra * 10000) / 100)}%`, diem: vn(-r.truTraHang || 0) },
    { Id: 3, ten: 'Còn lại', diem: vn(r.conLai) },
    { Id: 4, ten: 'Trung bình 1 ngày', diem: vn(r.moiNgay) },
    ...(r.duPhong === null ? [] : [{ Id: 5, ten: `Dự phóng cho chương trình đang khai, ${vn(r.planDays)} ngày`, diem: vn(r.duPhong), dam: true }])
  ];
  return (
    <div style={{ marginBottom: 20 }}>
      <h3>Tính thử trên bill thật từ {rangeText(r)}</h3>
      {r.ngayThieu.length > 0 && (
        <div className="form-error"><p>Không có số liệu bill của {vn(r.ngayThieu.reduce((n, x) => n + countDays(x.from, x.to), 0))} ngày: {r.ngayThieu.slice(0, 5).map(rangeText).join('; ')}{r.ngayThieu.length > 5 ? '; ...' : ''}. Các ngày này không nằm trong số tính bên dưới.</p></div>
      )}
      <DataTable
        columns={[
          { key: 'ten', label: 'Điều kiện' },
          { key: 'soBill', label: 'Số bill đạt', render: x => vn(x.soBill) },
          { key: 'giaTri', label: 'Giá trị bill', render: x => vn(x.giaTri) },
          ...(voucher ? [
            { key: 'soVoucher', label: 'Số voucher', render: x => vn(x.soBill) },
            { key: 'tien', label: 'Tổng mệnh giá (đồng)', render: x => vn(x.congThem) }
          ] : [
            { key: 'diem', label: 'Điểm khách được hưởng', render: x => vn(x.diem) },
            { key: 'congThem', label: 'Chương trình cộng thêm', render: x => vn(x.congThem) }
          ])
        ]}
        rows={[
          ...r.byCondition.map(c => ({ ...c, Id: c.dieuKien, ten: c.dieuKien === 0 && voucher ? 'Mệnh giá riêng của từng thẻ' : conditionText(c) })),
          { Id: 'tong', ten: 'Tổng cộng', soBill: r.soBillDat, giaTri: r.giaTriDat, diem: r.diem, congThem: r.congThem }
        ]}
      />
      <p className="form-hint">
        Có {vn(r.soBill)} bill {voucher && !r.byCondition.some(c => c.dieuKien === 0) ? 'bán lẻ, cả có thẻ và không có thẻ, ' : 'quẹt thẻ '}{r.byCondition.some(c => c.dieuKien === 0) ? 'của các thẻ trong danh sách, ' : ''}ở các siêu thị áp dụng.
        {r.dsmart && <> DSMART thực tế đang tích <b>{vn(r.dsmart.phanTram)}%</b> (bill tháng này).</>}
        {r.giaDinhDsmart !== null && ` Tháng cũ không còn số điểm DSMART của từng bill, nên lấy ${vn(r.giaDinhDsmart)}%.`}
        {r.chamTran ? ` ${vn(r.chamTran)} bill bị giới hạn bởi điểm tối đa.` : ''} {voucher ? 'Chưa lưu gì.' : 'Chưa lưu gì, chưa ghi gì vào DSMART.'}
      </p>
      {lech && (
        <div className="form-error"><p>DSMART thực tế đang tích {vn(r.dsmart.phanTram)}%, khác {vn(dsmartKhai)}% bạn khai ({vn(r.dsmart.billLech)} bill lệch). Kiểm tra lại ô &quot;% DSMART đang tự tích&quot; trước khi lưu.</p></div>
      )}
      <h3>{voucher ? 'Dự phóng tiền voucher phải tặng' : 'Dự phóng điểm chương trình phải trả'}</h3>
      <DataTable columns={[['ten', 'Nội dung'], ['diem', voucher ? 'Tiền voucher (đồng)' : 'Điểm (1 điểm = 1 đồng)']].map(([key, label]) => ({ key, label, render: x => (x.dam ? <b>{x[key]}</b> : x[key]) }))} rows={plan} />
      <p className="form-hint">
        Dự phóng = trung bình 1 ngày x số ngày chương trình. {voucher ? 'Chưa' : 'Chưa gồm phần DSMART tự tích, và chưa'} tính việc khách mua nhiều hơn vì có chương trình.
        {r.duPhong === null && ' Nhập "Từ ngày", "Đến ngày" của chương trình ở trên để có số dự phóng.'}
        {r.to === todayVn() && ' Hôm nay chưa hết ngày nên số trung bình có thể thấp hơn thực tế.'}
      </p>
    </div>
  );
}

export default function LoyaltyProgramsPage() {
  const { canEdit } = useAuth();
  const canPost = canEdit('loyalty-dsmart-post');
  const [postingOf, setPostingOf] = useState(null);
  const [data, setData] = useState({ programs: [], job: null, jobNeeded: false });
  const [stores, setStores] = useState([]);
  const [error, setError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [formError, setFormError] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewStep, setPreviewStep] = useState('');
  const [range, setRange] = useState(() => ({ from: addDays(todayVn(), -7), to: addDays(todayVn(), -1) }));
  const previewRun = useRef(0); // sửa form trong lúc đang tính thì bỏ kết quả cũ
  const [togglingId, setTogglingId] = useState(null);
  const [endingId, setEndingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [duplicating, setDuplicating] = useState(null); // { source, newName }
  const [savingDuplicate, setSavingDuplicate] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const selection = useRowSelection(row => row.id);
  const formRef = useRef(null);

  function reload() {
    api.get('/loyalty-programs').then(setData).catch(err => setError(err.message));
  }
  useEffect(() => {
    reload();
    api.get('/loyalty-programs/stores').then(setStores).catch(err => setError(err.message));
  }, []);

  const clearPreview = () => { previewRun.current += 1; setPreview(null); };
  const set = (patch) => {
    setForm(f => ({ ...f, ...patch }));
    if (Object.keys(patch).some(k => !['name', 'emails', 'soNgayTra', 'soPhutNhan', 'batBuocBill', 'doiSoatTuNgay', 'daiVoucher'].includes(k))) clearPreview(); // các ô này không đổi kết quả tính thử
  };
  const setRangePart = (patch) => { setRange(r => ({ ...r, ...patch })); clearPreview(); };
  const setCondition = (i, patch) => set({ dieuKien: form.dieuKien.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setRangeRow = (i, patch) => set({ daiVoucher: form.daiVoucher.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  const closed = editing?.status === 'DONG';
  const voucher = form.hinhThuc === 'VOUCHER';
  const cardProgram = editing?.theoDanhSach ? (data.programs.find(p => p.id === editing.id) || editing) : null;

  function openForm(p) {
    setEditing(p || null);
    setForm(p ? toForm(p) : EMPTY_FORM);
    setFormError('');
    setMessage('');
    clearPreview();
    if (p) formRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  /** Chương trình theo danh sách thì mở lại ngay sau khi lưu, để hiện khung thêm thẻ. Lỗi ở bước này không được báo là chưa lưu. */
  async function reopenListProgram(id) {
    if (!form.theoDanhSach) return null;
    try {
      return (await api.get('/loyalty-programs')).programs.find(p => p.id === id) || null;
    } catch { return null; }
  }

  async function save(e) {
    e.preventDefault();
    setFormError('');
    setMessage('');
    setSaving(true);
    try {
      if (editing) {
        const result = await api.put(`/loyalty-programs/${editing.id}`, toPayload(form));
        openForm(await reopenListProgram(editing.id));
        setMessage(`✅ Đã lưu.${result.recalculated ? ' Các bill từ đầu chương trình sẽ được tính lại trong khoảng 5 phút.' : ''}`);
      } else {
        const { id } = await api.post('/loyalty-programs', toPayload(form));
        const created = await reopenListProgram(id);
        openForm(created);
        setMessage(`✅ Đã tạo chương trình. Hệ thống tự mở lúc 5h sáng ngày bắt đầu.${created ? ' Thêm thẻ khách hàng vào danh sách bên dưới.' : ''}`);
      }
      reload();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function runPreview() {
    setFormError('');
    setMessage('');
    clearPreview();
    const { from, to } = range;
    if (!from || !to || from > to || to > todayVn()) { setFormError('Dải ngày tính thử chưa đúng: từ ngày phải trước hoặc bằng đến ngày, và không quá hôm nay.'); return; }
    if (countDays(from, to) > MAX_PREVIEW_DAYS) { setFormError(`Dải ngày tính thử tối đa ${MAX_PREVIEW_DAYS} ngày.`); return; }
    const run = previewRun.current;
    const payload = toPayload(form);
    const planDays = form.tuNgay && form.denNgay && form.tuNgay <= form.denNgay ? countDays(form.tuNgay, form.denNgay) : null;
    let month = '';
    setPreviewing(true);
    try {
      const months = splitByMonth(from, to);
      const parts = [];
      for (const [i, m] of months.entries()) {
        month = `${m.from.slice(5, 7)}/${m.from.slice(0, 4)}`;
        setPreviewStep(months.length > 1 ? ` tháng ${month} (${i + 1}/${months.length})` : '');
        parts.push(await api.post('/loyalty-programs/preview', { ...payload, ...m, id: editing?.id }));
        if (previewRun.current !== run) { setMessage(old => old || 'Bạn vừa đổi điều kiện hoặc dải ngày trong lúc đang tính. Bấm "Tính thử" lại.'); return; }
      }
      setPreview({ ...mergePreview(parts, range, planDays), dsmartKhai: payload.phanTramDsmart });
    } catch (err) {
      if (previewRun.current === run) setFormError(`Tính thử tháng ${month}: ${err.message}`);
    } finally {
      setPreviewing(false);
      setPreviewStep('');
    }
  }

  async function toggle(p) {
    const isActive = p.status === 'DUNG';
    if (!window.confirm(isActive
      ? `Chạy tiếp "${p.name}"? Các bill trong lúc tạm dừng cũng được tính bù.`
      : `Tạm dừng "${p.name}"? Bill mới sẽ chưa được ${p.hinhThuc === 'VOUCHER' ? 'tặng voucher' : 'tính điểm'} cho tới khi bấm "Chạy tiếp".`)) return;
    setTogglingId(p.id);
    setError('');
    try {
      await api.put(`/loyalty-programs/${p.id}/active`, { isActive });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setTogglingId(null);
    }
  }

  async function endNow(p) {
    if (!window.confirm(`Kết thúc "${p.name}" ngay bây giờ? Từ phút này không ${p.hinhThuc === 'VOUCHER' ? 'tặng voucher' : 'tích điểm'} nữa và KHÔNG mở lại được. Bill trả hàng trong vòng ${p.soNgayTra} ngày sau khi mua vẫn được ${p.hinhThuc === 'VOUCHER' ? 'xét lại số tiền voucher tặng' : 'trừ điểm'}.`)) return;
    setEndingId(p.id);
    setError('');
    try {
      await api.post(`/loyalty-programs/${p.id}/end`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setEndingId(null);
    }
  }

  async function remove(p) {
    if (!window.confirm(`Xoá "${p.name}"? Xoá kèm toàn bộ số liệu tính thử của chương trình trong báo cáo.`)) return;
    setDeletingId(p.id);
    setError('');
    try {
      await api.del(`/loyalty-programs/${p.id}`);
      if (editing?.id === p.id) openForm(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  async function deleteSelected() {
    if (!selection.selectedIds.size || !window.confirm(`Xoá ${selection.selectedIds.size} chương trình đã chọn, kèm số liệu tính thử?`)) return;
    setBulkDeleting(true);
    const failed = [];
    try {
      for (const id of selection.selectedIds) {
        try {
          await api.del(`/loyalty-programs/${id}`);
        } catch (err) {
          failed.push(`${data.programs.find(p => p.id === id)?.name || id}: ${err.message}`);
        }
      }
      setError(failed.length ? `Không xoá được ${failed.length} chương trình: ${failed.join('; ')}` : '');
      selection.clear();
      openForm(null);
      reload();
    } finally {
      setBulkDeleting(false);
    }
  }

  async function saveDuplicate(e) {
    e.preventDefault();
    setSavingDuplicate(true);
    try {
      await api.post(`/loyalty-programs/${duplicating.source.id}/duplicate`, { name: duplicating.newName });
      setDuplicating(null);
      reload();
    } catch (err) {
      setError(err.message);
      setDuplicating(null);
    } finally {
      setSavingDuplicate(false);
    }
  }

  const { job, jobNeeded, programs } = data;

  return (
    <div className="page">
      <h1>Chương trình tích điểm</h1>
      <p>
        Dùng cho <b>&quot;Chương trình tặng voucher - tích điểm khách hàng&quot;</b> (menu Báo cáo MKT). Mỗi chương trình khai thời gian, siêu thị và phần khách được tặng theo giá trị bill: tích điểm % hoặc voucher. <b>Chỉ tính bill bán lẻ</b>, không tính bill bán buôn. Tích điểm thì bill phải có quẹt thẻ, tặng voucher thì tính cả khách không có thẻ.
        Chương trình <b>tự mở lúc 5h sáng</b> ngày bắt đầu và <b>tự đóng lúc 24h</b> ngày kết thúc.
      </p>
      <div className="form-hint" style={{ background: '#fff4d6', borderLeft: '4px solid #e0a100', padding: '8px 12px', color: '#5a4200' }}>
        Chương trình tích điểm chạy thì mới <b>tính và lên báo cáo</b>. Điểm chỉ được <b>ghi vào DSMART khi IT bật</b> bằng nút &quot;Ghi điểm DSMART&quot; của từng chương trình.
        Tạm dừng hoặc sửa khai báo thì ghi điểm tự tắt, phải báo IT bật lại.
      </div>
      {error && <div className="form-error"><p>{error}</p></div>}

      <h2>Danh sách chương trình</h2>
      <p className="form-hint">
        Job đồng bộ: {job ? <b style={{ color: job.isActive ? '#1b7a3d' : '#5a6672' }}>{job.isActive ? 'Đang bật' : 'Đang tắt'}</b> : <b>Chưa tạo</b>}.
        {' '}Job tự bật khi có chương trình mở, tự tắt khi mọi chương trình đã đóng, hết ngày cho trả hàng và thêm 2 ngày đợi bill về chậm. Muốn tắt tay thì vào trang &quot;Đồng bộ&quot;, job {job ? `"${job.name}"` : 'tích điểm'}.
      </p>
      {job && !job.isActive && jobNeeded && (
        <div className="form-error"><p>Job đồng bộ đang bị tắt trong khi có chương trình đang cần chạy, nên bill mới chưa được tính điểm. Bật lại ở trang &quot;Đồng bộ&quot;, các bill bị lỡ sẽ được tính bù.</p></div>
      )}
      {selection.selectedIds.size > 0 && (
        <div className="inline-actions bulk-bar">
          <button type="button" onClick={deleteSelected} disabled={bulkDeleting}>{bulkDeleting ? 'Đang xoá...' : `Xoá ${selection.selectedIds.size} mục đã chọn`}</button>
        </div>
      )}
      <DataTable
        selection={selection}
        rows={programs}
        columns={[
          { key: 'name', label: 'Tên chương trình', render: p => <div style={{ minWidth: 150 }}>{p.name}</div> },
          { key: 'thoiGian', label: 'Thời gian', render: p => (
            <>{dateVN(p.tuNgay)} đến {dateVN(p.denNgay)}{p.ketThucSom && <><br /><small>Kết thúc sớm {p.ketThucSom.slice(11)} {dateVN(p.ketThucSom)}</small></>}</>
          ) },
          { key: 'status', label: 'Trạng thái', render: p => (
            <><b style={{ color: STATUS[p.status].color }}>{STATUS[p.status].label}</b>{p.dangTheoDoiTra && <><br /><small>{p.hinhThuc === 'VOUCHER' ? 'Xét lại voucher' : 'Trừ điểm'} bill trả tới {dateVN(p.traDenNgay)}</small></>}</>
          ) },
          { key: 'ghi', label: 'Ghi vào DSMART', render: p => <div style={{ minWidth: 120 }}><PostingCell p={p} /></div> },
          { key: 'hinhThuc', label: 'Hình thức tặng', render: p => (p.hinhThuc === 'VOUCHER' ? <><b style={{ color: '#a8480b' }}>Voucher</b><br /><small>Không đồng bộ DSMART</small></> : <b style={{ color: '#1f5fa8' }}>Tích điểm %</b>) },
          { key: 'dieuKien', label: 'Điều kiện', render: p => <>{p.dieuKien.map(c => <div key={c.tu} style={{ whiteSpace: 'nowrap' }}>{conditionText(c)}</div>)}<small>{p.hinhThuc === 'VOUCHER' ? 'Mỗi bill đạt được 1 voucher' : p.phanTramDsmart === null ? 'Đã gồm phần DSMART tự tích' : `Đã gồm DSMART ${vn(p.phanTramDsmart)}%`}</small></> },
          { key: 'khach', label: 'Khách áp dụng', render: p => (p.theoDanhSach ? (p.soThe ? `${vn(p.soThe)} thẻ` : <span className="form-error">Chưa có thẻ nào</span>) : p.hinhThuc === 'VOUCHER' ? 'Tất cả khách' : 'Tất cả thẻ') },
          { key: 'diemToiDa', label: 'Điểm tối đa 1 bill', render: p => (p.hinhThuc === 'VOUCHER' ? '—' : p.diemToiDa ? vn(p.diemToiDa) : 'Không giới hạn') },
          { key: 'soBill', label: 'Bill đạt', render: p => vn(p.soBill) },
          { key: 'soTra', label: 'Bill trả, huỷ', render: p => vn(p.soTra) },
          { key: 'diem', label: 'Điểm / voucher còn lại', render: p => (p.hinhThuc === 'VOUCHER' ? <>{vn(p.tienVoucher)} đ<br /><small>{vn(p.soVoucher)} voucher</small></> : `${vn(p.diem)} điểm`) },
          { key: 'lastRunAt', label: 'Tính gần nhất', render: p => (
            <>{p.lastRunAt ? new Date(p.lastRunAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—'}{p.lastError && <><br /><small className="form-error">{p.lastError}</small></>}</>
          ) },
          { key: 'actions', label: '', render: p => (
            <>
              <button type="button" onClick={() => openForm(p)}>Sửa</button>{' '}
              <button type="button" onClick={() => setDuplicating({ source: p, newName: `${p.name} (bản sao)` })}>Nhân bản</button>{' '}
              {p.status !== 'DONG' && (
                <button type="button" onClick={() => toggle(p)} disabled={togglingId === p.id}>
                  {togglingId === p.id ? 'Đang xử lý...' : p.status === 'DUNG' ? 'Chạy tiếp' : 'Tạm dừng'}
                </button>
              )}{' '}
              {p.status !== 'DONG' && p.daMo && (
                <button type="button" onClick={() => endNow(p)} disabled={endingId === p.id}>{endingId === p.id ? 'Đang kết thúc...' : 'Kết thúc chương trình'}</button>
              )}{' '}
              {canPost && p.hinhThuc !== 'VOUCHER' && <><button type="button" onClick={() => setPostingOf(p)}>Ghi điểm DSMART</button>{' '}</>}
              <button type="button" onClick={() => remove(p)} disabled={deletingId === p.id}>{deletingId === p.id ? 'Đang xoá...' : 'Xoá'}</button>
            </>
          ) }
        ]}
      />
      <h2 ref={formRef}>{editing ? `Sửa chương trình: ${editing.name}` : 'Tạo chương trình'}</h2>
      {closed && <p className="form-hint">Chương trình đã đóng, chỉ sửa được tên, email{voucher && ' và phần "Phát voucher ở quầy thu ngân"'}. Muốn chạy tiếp thì bấm &quot;Nhân bản&quot;.</p>}
      <form className="stacked-form" style={{ maxWidth: 880 }} onSubmit={save}>
        <label>Tên chương trình
          <input value={form.name} maxLength={200} onChange={e => set({ name: e.target.value })} placeholder="Vd: Tích điểm Tết 2027" required />
        </label>
        <div className="inline-actions">
          <label>Từ ngày (mở lúc 5h sáng)
            <DateInput value={form.tuNgay} onChange={e => set({ tuNgay: e.target.value })} disabled={closed} />
          </label>
          <label>Đến ngày (đóng lúc 24h)
            <DateInput value={form.denNgay} onChange={e => set({ denNgay: e.target.value })} disabled={closed} />
          </label>
        </div>
        <label>Siêu thị áp dụng
          <select value={form.phamVi} onChange={e => set({ phamVi: e.target.value })} disabled={closed}>
            {SCOPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {form.phamVi === 'STORES' && (
          <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #c5ccd3', borderRadius: 6, padding: 10 }}>
            {stores.map(s => (
              <label key={s.maDiem} className="checkbox-row" style={{ display: 'flex' }}>
                <input
                  type="checkbox" checked={form.maDiems.includes(s.maDiem)} disabled={closed}
                  onChange={e => set({ maDiems: e.target.checked ? [...form.maDiems, s.maDiem] : form.maDiems.filter(m => m !== s.maDiem) })}
                />
                {s.maDiem} {s.tenSieuThi}
              </label>
            ))}
          </div>
        )}

        <label>Khách áp dụng
          <select
            value={form.theoDanhSach ? 'LIST' : 'ALL'} disabled={closed || !!editing?.daMo}
            onChange={e => {
              const theoDanhSach = e.target.value === 'LIST';
              const blank = form.dieuKien.length === 1 && !form.dieuKien[0].tu && !form.dieuKien[0].den;
              set({ theoDanhSach, ...(theoDanhSach && blank ? { dieuKien: [{ ...form.dieuKien[0], tu: ANY_AMOUNT.tu, den: ANY_AMOUNT.den }] } : {}) });
            }}
          >
            <option value="ALL">{voucher ? 'Tất cả khách, kể cả khách không có thẻ' : 'Tất cả khách có thẻ'}</option>
            <option value="LIST">Chỉ các thẻ trong danh sách</option>
          </select>
        </label>
        {editing?.daMo && !closed && <p className="form-hint">Chương trình đã bắt đầu nên không đổi được ô này. Muốn đổi thì bấm &quot;Kết thúc chương trình&quot; rồi &quot;Nhân bản&quot;.</p>}
        {form.theoDanhSach && !editing?.theoDanhSach && (
          <p className="form-hint">Bấm &quot;Lưu chương trình&quot; trước, ô thêm thẻ và nhập file Excel sẽ hiện ngay bên dưới. Thẻ không có trong danh sách thì không được tích và không có trong báo cáo.</p>
        )}

        <b>Hình thức tặng</b>
        <div className="inline-actions" role="radiogroup" aria-label="Hình thức tặng">
          {[['DIEM', 'Tích điểm theo %', 'Khai % khách được hưởng trên giá trị bill'], ['VOUCHER', 'Tặng voucher theo mệnh giá', 'Khai số tiền của voucher cho từng mức bill']].map(([value, label, hint]) => (
            <label key={value} style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'flex-start', flex: '1 1 300px', padding: '10px 14px', borderRadius: 8, cursor: 'pointer', border: voucher === (value === 'VOUCHER') ? '2px solid #1f5fa8' : '1px solid #c5ccd3', background: voucher === (value === 'VOUCHER') ? '#eef5fc' : '#fff' }}>
              <input type="radio" name="hinhThuc" style={{ width: 'auto', marginTop: 3 }} checked={voucher === (value === 'VOUCHER')} disabled={closed || !!editing?.daMo} onChange={() => set({ hinhThuc: value })} />
              <span><b>{label}</b><br /><small>{hint}</small></span>
            </label>
          ))}
        </div>
        {voucher && (
          <div className="form-hint" style={{ background: '#fdeee4', borderLeft: '4px solid #d9651c', padding: '8px 12px', color: '#6b2f08' }}>
            Chương trình tặng voucher <b>không đồng bộ gì sang DSMART</b>, hệ thống luôn chặn. Voucher chỉ lên báo cáo. DSMART vẫn tự tích điểm cho khách như ngày thường.
          </div>
        )}

        {!voucher && <><label>% DSMART đang tự tích cho khách
          <input inputMode="decimal" value={form.phanTramDsmart} onChange={e => set({ phanTramDsmart: e.target.value })} placeholder="Để trống = tự lấy theo từng bill" style={{ maxWidth: 280 }} disabled={closed} />
        </label>
        <p className="form-hint">
          <b>Nên để trống:</b> hệ thống tự nhận DSMART đã tích bao nhiêu % ở từng bill rồi cộng cho đủ. Khai khách được hưởng 5% thì thẻ DSMART tích 1% được cộng thêm 4%,
          thẻ DSMART tích 2% được cộng thêm 3%, cả hai đều đúng 5%. Khách trả hàng thì chương trình chỉ trừ lại phần nó đã cộng, phần của DSMART do DSMART tự trừ.
          Nhập số vào đây thì mọi thẻ được cộng thêm như nhau: nhập 1 thì cộng 4% cho cả thẻ 1% lẫn thẻ 2%.
        </p></>}

        <b>{voucher ? 'Điều kiện tặng voucher trên 1 bill' : 'Điều kiện tích điểm trên 1 bill'}</b>
        {form.dieuKien.map((c, i) => (
          <div key={i} className="inline-actions" style={{ alignItems: 'flex-end' }}>
            <label>{`Điều kiện ${i + 1}: bill từ`}
              <MoneyInput value={c.tu} onChange={v => setCondition(i, { tu: v })} placeholder="500.000" style={{ width: 140 }} disabled={closed} required />
            </label>
            <label>đến dưới (trống = trở lên)
              <MoneyInput value={c.den} onChange={v => setCondition(i, { den: v })} placeholder="trở lên" style={{ width: 160 }} disabled={closed} />
            </label>
            {voucher ? (
              <label>tặng voucher mệnh giá (đồng)
                <MoneyInput value={c.menhGia} onChange={v => setCondition(i, { menhGia: v })} placeholder="50.000" style={{ width: 190 }} disabled={closed} required />
              </label>
            ) : <label>khách được hưởng %
              <input inputMode="decimal" value={c.phanTram} onChange={e => setCondition(i, { phanTram: e.target.value })} placeholder="3" style={{ width: 80 }} disabled={closed} required />
            </label>}
            {!voucher && extraText(form, c) && <span className="form-hint" style={{ paddingBottom: 8 }}>{extraText(form, c)}</span>}
            {form.dieuKien.length > 1 && !closed && <button type="button" onClick={() => set({ dieuKien: form.dieuKien.filter((_, j) => j !== i) })}>Bỏ</button>}
          </div>
        ))}
        {!closed && form.dieuKien.length < 10 && (
          <div className="inline-actions">
            <button type="button" onClick={() => set({ dieuKien: [...form.dieuKien, EMPTY_CONDITION] })}>+ Thêm điều kiện</button>
            {!(form.dieuKien.length === 1 && isAnyAmount(form.dieuKien[0])) && (
              <button type="button" onClick={() => set({ dieuKien: [{ ...ANY_AMOUNT, phanTram: form.dieuKien[0].phanTram, menhGia: form.dieuKien[0].menhGia }] })}>{voucher ? 'Dùng 1 mệnh giá cho mọi giá trị bill' : 'Dùng 1 % cho mọi giá trị bill'}</button>
            )}
          </div>
        )}
        <p className="form-hint">
          {voucher ? 'Mỗi bill chỉ hưởng 1 điều kiện và được 1 voucher, dù giá trị bill lớn tới đâu.' : <>Mỗi bill chỉ hưởng 1 điều kiện. % là <b>tổng điểm khách được hưởng, đã gồm phần DSMART tự tích</b>. 1 điểm = 1 đồng.</>}
        </p>

        <div className="inline-actions">
          {!voucher && <label>Điểm tối đa 1 bill (trống = không giới hạn)
            <MoneyInput value={form.diemToiDa} onChange={v => set({ diemToiDa: v })} placeholder="Không giới hạn" disabled={closed} />
          </label>}
          <label>Cho trả hàng trong bao nhiêu ngày
            <input inputMode="numeric" value={form.soNgayTra} onChange={e => set({ soNgayTra: digits(e.target.value) })} placeholder="7" disabled={closed} />
          </label>
        </div>
        <p className="form-hint">Bill trả hàng trong số ngày này, tính từ ngày mua, {voucher ? 'thì báo cáo xét lại số tiền voucher tặng' : 'thì tự trừ điểm đã tích'}, kể cả khi chương trình đã đóng. Để trống là 7 ngày.</p>
        {voucher && (
          <>
            <b>Phát voucher ở quầy thu ngân</b>
            <p className="form-hint">
              Thu ngân quét voucher và nhập số bill ở trang <b>&quot;Phát voucher&quot;</b> của hệ thống báo cáo. Dải mã voucher không bắt buộc: khai thì hệ thống biết thêm tờ nào đã bị tiêu mà chưa phát cho bill nào.
              Quét hoặc gõ mã in trên voucher, có chữ C ở đầu hay không đều được. Chưa khai thì thu ngân vẫn phát được, nhưng báo cáo không tìm ra voucher bị lấy ra ngoài.
            </p>
            {form.daiVoucher.map((d, i) => (
              <div key={i} className="inline-actions" style={{ alignItems: 'flex-end' }}>
                <label>{`Dải ${i + 1}: từ mã`}
                  <input value={d.tu} maxLength={24} onChange={e => setRangeRow(i, { tu: e.target.value })} placeholder="E00000000001" style={{ width: 200 }} required />
                </label>
                <label>đến mã (trống = 1 tờ)
                  <input value={d.den} maxLength={24} onChange={e => setRangeRow(i, { den: e.target.value })} placeholder="E00000000500" style={{ width: 200 }} />
                </label>
                <button type="button" onClick={() => set({ daiVoucher: form.daiVoucher.filter((_, j) => j !== i) })}>Bỏ</button>
              </div>
            ))}
            <div className="inline-actions">
              <button type="button" onClick={() => set({ daiVoucher: [...form.daiVoucher, { tu: '', den: '' }] })}>+ Thêm dải mã voucher</button>
            </div>
            <div className="inline-actions">
              <label>Khách được nhận voucher trong bao nhiêu phút sau khi mua
                <input inputMode="numeric" value={form.soPhutNhan} onChange={e => set({ soPhutNhan: digits(e.target.value) })} placeholder="60" style={{ width: 120 }} />
              </label>
            </div>
            <p className="form-hint">Tính từ giờ in trên bill. Tìm thấy bill mua quá số phút này thì trang &quot;Phát voucher&quot; không cho phát. Chưa tìm thấy bill thì vẫn phát theo 8 số cuối, bill về mà đã quá giờ thì báo cáo ghi rõ. Để trống là 60 phút, 1 ngày là 1440.</p>
            <div className="inline-actions">
              <label>Đối soát phát voucher từ ngày (không bắt buộc)
                <DateInput value={form.doiSoatTuNgay} onChange={e => set({ doiSoatTuNgay: e.target.value })} />
              </label>
            </div>
            <p className="form-hint">Để trống là từ ngày bắt đầu chương trình. Chọn ngày thu ngân bắt đầu dùng trang &quot;Phát voucher&quot; nếu trước đó đã phát mà chưa nhập, để báo cáo không ghi nhầm các bill cũ là chưa phát. Khi đó chỉ khai dải mã của các tờ chưa phát tính tới ngày này.</p>
            <label className="checkbox-row" style={{ display: 'flex' }}>
              <input type="checkbox" checked={form.batBuocBill} onChange={e => set({ batBuocBill: e.target.checked })} />
              Bắt buộc thu ngân nhập số bill khi phát voucher
            </label>
            <p className="form-hint">Không chọn thì thu ngân được bỏ trống số bill. Khi đó hệ thống không biết voucher thuộc bill nào: không kiểm tra được bill có đủ điều kiện, và báo cáo vẫn ghi bill đó là &quot;Chưa phát&quot;. Báo cáo có cột đếm số voucher phát không có số bill của từng người.</p>
          </>
        )}
        <label>Email người quản lý (nhiều email cách nhau bằng dấu phẩy)
          <input value={form.emails} onChange={e => set({ emails: e.target.value })} placeholder="ten@congty.vn" required />
        </label>
        <p className="form-hint">Email này nhận báo cáo{voucher && ' và kết quả đối soát phát voucher'} ngày hôm trước vào 7h30 sáng, và thông báo khi chương trình đóng. File có mã thẻ và tên khách hàng.</p>

        {formError && <div className="form-error"><p>{formError}</p></div>}
        {message && <p>{message}</p>}
        <div className="inline-actions">
          <button type="submit" disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu chương trình'}</button>
          {editing && <button type="button" onClick={() => openForm(null)}>Bỏ sửa</button>}
        </div>

        {!closed && (
          <>
            <b>{voucher ? 'Tính thử, dự phóng tiền voucher phải tặng' : 'Tính thử, dự phóng điểm phải trả'}</b>
            <div className="inline-actions" style={{ alignItems: 'flex-end' }} onKeyDown={e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); /* Enter ở đây không được lưu chương trình */ }}>
              <label>Lấy bill từ ngày
                <DateInput value={range.from} max={todayVn()} onChange={e => setRangePart({ from: e.target.value })} />
              </label>
              <label>đến ngày
                <DateInput value={range.to} max={todayVn()} onChange={e => setRangePart({ to: e.target.value })} />
              </label>
              <button type="button" onClick={runPreview} disabled={previewing}>{previewing ? `Đang tính${previewStep}...` : 'Tính thử'}</button>
            </div>
            <p className="form-hint">
              Áp điều kiện ở trên vào bill thật của dải ngày này để biết sẽ {voucher ? 'tặng bao nhiêu voucher' : 'trả bao nhiêu điểm'}. Chọn được các tháng cũ, ví dụ cùng đợt này năm trước. Không cần lưu chương trình.
            </p>
          </>
        )}
      </form>
      {cardProgram && form.theoDanhSach && <LoyaltyCardList key={cardProgram.id} program={cardProgram} onChanged={() => { clearPreview(); reload(); }} />}
      {preview && <PreviewResult result={preview} dsmartKhai={preview.dsmartKhai} voucher={voucher} />}

      {postingOf && <LoyaltyPosting program={postingOf} stores={stores} onClose={() => setPostingOf(null)} onChanged={reload} />}
      {duplicating && (
        <Modal>
          <div className="modal-body">
            <h3>Nhân bản &quot;{duplicating.source.name}&quot;</h3>
            <p className="form-hint">Bản sao ở trạng thái tạm dừng. Sửa lại ngày và điều kiện rồi bấm &quot;Chạy tiếp&quot;.</p>
            <form className="stacked-form" onSubmit={saveDuplicate}>
              <input value={duplicating.newName} maxLength={200} onChange={e => setDuplicating({ ...duplicating, newName: e.target.value })} required autoFocus />
              <div className="inline-actions">
                <button type="submit" disabled={savingDuplicate}>{savingDuplicate ? 'Đang nhân bản...' : 'Tạo bản sao'}</button>
                <button type="button" onClick={() => setDuplicating(null)}>Huỷ</button>
              </div>
            </form>
          </div>
        </Modal>
      )}
    </div>
  );
}
