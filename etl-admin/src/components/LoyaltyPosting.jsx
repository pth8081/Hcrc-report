// components/LoyaltyPosting.jsx — Khung "Ghi điểm sang DSMART" của 1 chương trình (bản 17.9, quy tắc A15). Chỉ người có quyền 'loyalty-dsmart-post' (IT) mở được.
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import DataTable from './DataTable';
import DateInput from './DateInput';
import Modal from './Modal';

const vn = (n) => Number(n || 0).toLocaleString('vi-VN');
const dateVN = (iso) => (iso || '').slice(0, 10).split('-').reverse().join('/');
const FIELD = { display: 'grid', gap: 6 }; // chữ nằm trên ô nhập
const LOAI = { T: 'Tích', R: 'Trả hàng', H: 'Huỷ bill', D: 'Điều chỉnh' };

export default function LoyaltyPosting({ program, stores, onClose, onChanged }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [thu, setThu] = useState({ cardId: '', maDiem: '', ngay: '' });
  const [nguong, setNguong] = useState('');
  const [phamVi, setPhamVi] = useState('THU');
  const [busy, setBusy] = useState(''); // tên nút đang xử lý
  const [approvingId, setApprovingId] = useState(null);
  const [xacNhan, setXacNhan] = useState('');
  const base = `/loyalty-posting/${program.id}`;

  function load() {
    return api.get(base).then((d) => {
      setInfo(d);
      setThu({ cardId: d.thu?.cardId || '', maDiem: d.thu?.maDiem || '', ngay: d.thu?.ngay || '' });
      if (d.ghiDiem && !d.thu) setPhamVi('ALL');
      setNguong(String(d.nguongDuyet));
    }).catch(err => setError(err.message));
  }
  useEffect(() => { load(); }, [program.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(name, path, body, done) {
    setBusy(name);
    setError('');
    setMessage('');
    try {
      await api.post(`${base}/${path}`, body);
      setMessage(done);
      await load();
      onChanged();
    } catch (err) { setError(err.message); } finally { setBusy(''); }
  }

  function turnOn() {
    if (phamVi === 'THU' && !thu.cardId.trim() && !thu.maDiem && !thu.ngay) { setError('Chọn ít nhất 1 thẻ, 1 siêu thị hoặc 1 ngày để chạy thử.'); return; }
    const all = phamVi === 'ALL';
    if (!window.confirm(all ? `Ghi điểm THẬT vào DSMART cho MỌI bill của "${program.name}", kể cả các bill từ đầu chương trình?` : `Ghi điểm THẬT vào DSMART cho các bill trong phạm vi chạy thử của "${program.name}"?`)) return;
    run('on', 'on', { ...(all ? {} : thu), nguongDuyet: Number(nguong || 0) }, '✅ Đã bật. Điểm được ghi ở lượt chạy tới, khoảng 5 phút.');
  }

  async function approve(r) {
    if (!window.confirm(`Duyệt ghi ${vn(r.diem)} điểm cho bill ${r.soBill}, thẻ ${r.maThe}?`)) return;
    setApprovingId(r.id);
    setError('');
    try { await api.post(`${base}/approve`, { postId: r.id, diem: r.diem }); await load(); onChanged(); } catch (err) { setError(err.message); } finally { setApprovingId(null); }
  }

  const so = (k) => info?.tong[k] || { dong: 0, diem: 0 };
  return (
    <Modal>
      <div className="modal-body" style={{ maxWidth: 980, width: '95vw' }}>
        <h3>Ghi điểm sang DSMART: {program.name}</h3>
        {!info && !error && <p>Đang tải...</p>}
        {error && <div className="form-error"><p>{error}</p></div>}
        {message && <p>{message}</p>}
        {info && (
          <>
            <p>
              Trạng thái: {info.ghiDiem
                ? <><b style={{ color: '#1b7a3d' }}>{info.hoanDiem ? 'Đang thu lại điểm' : info.thu ? 'Đang chạy thử' : 'Đang bật'}</b> từ {(info.luc || '').slice(11)} {dateVN(info.luc)}, người bật: {info.boi}</>
                : <><b style={{ color: '#8a6d00' }}>Đang tắt</b>{info.lyDo ? `: ${info.lyDo}` : ''}</>}
            </p>
            <DataTable
              rows={[{ Id: 1, daGhi: so('DA_GHI'), cho: so('CHO'), duyet: so('CHO_DUYET'), loi: so('LOI') }]}
              columns={['daGhi', 'cho', 'duyet', 'loi'].map((k, i) => ({ key: k, label: ['Đã ghi', 'Chờ ghi', 'Chờ duyệt', 'Ghi lỗi'][i], render: r => <><b>{vn(r[k].dong)}</b> dòng<br /><small>{vn(r[k].diem)} điểm</small></> }))}
            />
            {info.khongBatDuoc && <div className="form-error"><p>{info.khongBatDuoc}</p></div>}
            {!info.khongBatDuoc && !info.hoanDiem && (
              <div className="stacked-form" style={{ maxWidth: 'none', marginTop: 14 }}>
                <label style={FIELD}>Ghi cho những bill nào
                  <select value={phamVi} onChange={e => setPhamVi(e.target.value)}>
                    <option value="THU">Chạy thử: 1 thẻ, 1 siêu thị hoặc 1 ngày</option>
                    <option value="ALL">Mọi bill của chương trình, kể cả bill từ đầu chương trình</option>
                  </select>
                </label>
                {phamVi === 'THU' && (
                  <div className="inline-actions">
                    <label style={FIELD}>Mã thẻ<input value={thu.cardId} maxLength={20} onChange={e => setThu({ ...thu, cardId: e.target.value })} placeholder="Thẻ nhân viên" /></label>
                    <label style={FIELD}>Siêu thị
                      <select value={thu.maDiem} onChange={e => setThu({ ...thu, maDiem: e.target.value })}>
                        <option value="">Mọi siêu thị</option>
                        {stores.map(s => <option key={s.maDiem} value={s.maDiem}>{s.maDiem} {s.tenSieuThi}</option>)}
                      </select>
                    </label>
                    <label style={FIELD}>Ngày mua<DateInput value={thu.ngay} onChange={e => setThu({ ...thu, ngay: e.target.value })} /></label>
                  </div>
                )}
                <label style={FIELD}>Bill được cộng trên bao nhiêu điểm thì phải chờ duyệt
                  <input inputMode="numeric" value={nguong === '' ? '' : vn(nguong)} onChange={e => setNguong(e.target.value.replace(/\D/g, ''))} style={{ maxWidth: 220 }} />
                </label>
              </div>
            )}
            <div className="inline-actions">
              {!info.khongBatDuoc && !info.hoanDiem && <button type="button" onClick={turnOn} disabled={!!busy}>{busy === 'on' ? 'Đang bật...' : info.ghiDiem ? 'Lưu phạm vi mới' : 'Bật ghi điểm'}</button>}
              {info.ghiDiem && <button type="button" onClick={() => run('off', 'off', {}, '✅ Đã tắt, không ghi thêm dòng nào.')} disabled={!!busy}>{busy === 'off' ? 'Đang tắt...' : 'Tắt ghi điểm'}</button>}
              {so('LOI').dong > 0 && <button type="button" onClick={() => run('retry', 'retry', {}, '✅ Các dòng lỗi sẽ được ghi lại ở lượt chạy tới.')} disabled={!!busy}>{busy === 'retry' ? 'Đang ghi lại...' : `Ghi lại ${vn(so('LOI').dong)} dòng lỗi`}</button>}
              <button type="button" onClick={onClose}>Đóng</button>
            </div>
            {info.dong.length > 0 && (
              <>
                <h4>Cần xem</h4>
                <DataTable
                  rows={info.dong.map(r => ({ ...r, Id: r.id }))}
                  columns={[
                    { key: 'ngay', label: 'Ngày', render: r => `${r.gio} ${dateVN(r.ngay)}` }, { key: 'loai', label: 'Loại', render: r => LOAI[r.loai] },
                    { key: 'soBill', label: 'Số bill' }, { key: 'maThe', label: 'Mã thẻ' }, { key: 'diem', label: 'Điểm', render: r => vn(r.diem) },
                    { key: 'loi', label: 'Vì sao', render: r => (r.trangThai === 'CHO_DUYET' ? 'Nhiều điểm, chờ duyệt' : <span className="form-error">{r.loi} (đã thử {r.soLan} lần)</span>) },
                    { key: 'actions', label: '', render: r => (r.trangThai === 'CHO_DUYET' ? <button type="button" onClick={() => approve(r)} disabled={approvingId === r.id}>{approvingId === r.id ? 'Đang duyệt...' : 'Duyệt'}</button> : null) }
                  ]}
                />
              </>
            )}
            {info.ghiDiem && !info.hoanDiem && so('DA_GHI').dong > 0 && (
              <details style={{ marginTop: 14 }}>
                <summary>Thu lại toàn bộ điểm đã ghi của chương trình</summary>
                <p className="form-hint">Trừ lại {vn(so('DA_GHI').diem)} điểm trên thẻ khách và không ghi thêm điểm nào của chương trình này. Không hoàn tác được. Gõ đúng tên chương trình để xác nhận.</p>
                <div className="inline-actions">
                  <input value={xacNhan} onChange={e => setXacNhan(e.target.value)} placeholder={program.name} />
                  <button type="button" onClick={() => run('reverse', 'reverse', { xacNhan }, '✅ Điểm sẽ được thu lại ở lượt chạy tới.')} disabled={!!busy || xacNhan.trim() !== program.name}>{busy === 'reverse' ? 'Đang thu lại...' : 'Thu lại điểm'}</button>
                </div>
              </details>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
