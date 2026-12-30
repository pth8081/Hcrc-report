// modules/voucher-issue/VoucherIssuePage.jsx — Trang "Phát voucher" cho thu ngân (bản 17.0, bc-tich-diem.md mục 1.13).
// Quét voucher bằng máy quét (đang ở ô nào cũng nhận) hoặc camera, gõ tay vẫn được nhưng ghi lại là gõ tay. Trang chỉ phát và ghi nhận, không thu hồi (người dùng chốt 30/12/2026).
// Chưa tìm thấy bill thì nhập đủ 18 ký tự số bill là vẫn phát được, máy chủ ghép với bill khi bill về (bản 17.4).
// Mọi điều kiện do máy chủ kiểm tra, trang chỉ hiện kết quả.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import BarcodeCamera from '../../components/BarcodeCamera';
import { useBarcodeScanner } from '../../lib/useBarcodeScanner';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const dateVN = (iso) => (iso || '').slice(0, 10).split('-').reverse().join('/');
const timeVN = (value) => new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const agoText = (minutes) => (minutes < 60 ? `${minutes} phút trước` : minutes < 1440 ? `${Math.floor(minutes / 60)} giờ trước` : `${Math.floor(minutes / 1440)} ngày trước`);
const tail = (x) => (x.transNum ? `...${x.transNum.slice(-6)}` : x.soBillNhap ? `...${x.soBillNhap.slice(-6)}, chờ bill về` : 'không nhập');
const FULL_LENGTH = 18;
const NHU_DA_NHAP = '__nhu_da_nhap__'; // chọn phát theo số bill đã nhập, bill chưa về

const BILL_CODE = /^\d{3}[A-Z0-9]{15}$/i; // số bill đầy đủ: quét mã vạch in trên bill thì vào ô số bill
const EMPTY = { code: '', cachNhap: 'GO_TAY', voucher: null, voucherError: '', so: '', bills: null, chuaThay: '', chosen: '', billError: '', phone: '' };
const CACH_NHAP = { MAY_QUET: 'máy quét', CAMERA: 'camera', GO_TAY: 'gõ tay' };

const BIG_INPUT = { fontSize: 20, padding: '10px 12px', width: '100%', minWidth: 0, flex: 1 };
const INPUT_ROW = { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 };
const CARD = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 12, padding: '16px 18px', flex: '1 1 340px', minWidth: 0 };
const UNIKEY = 'Bộ gõ tiếng Việt làm sai mã. Tắt Unikey (chuyển sang chữ E) rồi quét lại.';
const TAG = { fontSize: 11, whiteSpace: 'nowrap', fontWeight: 600, borderRadius: 5, padding: '2px 7px', marginLeft: 6 };
const REQUIRED = { ...TAG, background: '#fdecea', color: '#b3261e' };
const OPTIONAL = { ...TAG, background: '#eef2f5', color: '#5a6672' };

export default function VoucherIssuePage() {
  const [info, setInfo] = useState(null);
  const [maDiem, setMaDiem] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [cachNhap, setCachNhap] = useState('GO_TAY');
  const [camera, setCamera] = useState(false);
  const [voucher, setVoucher] = useState(null);
  const [voucherError, setVoucherError] = useState('');
  const [checking, setChecking] = useState(false);
  const [so, setSo] = useState('');
  const [bills, setBills] = useState(null);
  const [chuaThay, setChuaThay] = useState(''); // '' = có bill; 'nhapDu' = chưa thấy, phải nhập đủ số; 'phatDuoc' = chưa thấy nhưng đã nhập đủ số
  const [chosen, setChosen] = useState('');
  const [billError, setBillError] = useState('');
  const [finding, setFinding] = useState(false);
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [done, setDone] = useState('');
  const lookup = useRef({ code: 0, bill: 0 }); // đổi số đang gõ thì trả lời của lần tra trước bị bỏ, không gán nhầm sang tờ hoặc bill mới
  const codeRef = useRef(null);
  const billRef = useRef(null);
  const phoneRef = useRef(null);
  const billOk = useRef(false); // bill đang chọn, đọc được cả sau khi chờ máy chủ trả lời
  const before = useRef(null); // nội dung các ô ngay trước khi quét, để trả lại phần máy quét gõ nhầm vào

  useEffect(() => {
    api.get('/voucher-issue').then((data) => {
      setInfo(data);
      if (data.stores.length === 1) setMaDiem(data.stores[0].maDiem);
    }).catch(err => setError(err.message));
  }, []);
  useEffect(() => { if (maDiem) codeRef.current?.focus(); }, [maDiem]);

  const programs = info ? info.programs.filter(p => p.maDiems.includes(maDiem)) : [];
  const billRequired = programs.length > 0 && programs.every(p => p.batBuocBill);
  const bill = bills?.find(b => b.transNum === chosen) || null;
  const unseen = chuaThay === 'phatDuoc' && chosen === NHU_DA_NHAP;
  billOk.current = !!bill?.ok || unseen;
  const wrongValue = bill?.ok && voucher && voucher.menhGia !== bill.menhGia;
  const ready = !!voucher && (so.trim() ? unseen || (!!bill?.ok && !wrongValue) : !billRequired);

  function resetVoucher() { lookup.current.code += 1; setChecking(false); setVoucher(null); setVoucherError(''); }
  function resetBills() { lookup.current.bill += 1; setFinding(false); setBills(null); setChuaThay(''); setChosen(''); setBillError(''); }

  function clearForm() {
    setCode(''); setCachNhap('GO_TAY'); resetVoucher();
    setSo(''); resetBills();
    setPhone(''); setSaveError('');
    codeRef.current?.focus();
  }

  async function checkVoucher(value = code) {
    const ma = value.trim();
    if (!ma) return;
    resetVoucher();
    setDone(''); setSaveError('');
    if (/[^ -~]/.test(ma)) { setVoucherError(UNIKEY); return; }
    const turn = lookup.current.code;
    setChecking(true);
    try {
      const data = await api.post('/voucher-issue/voucher', { code: ma, maDiem });
      if (turn !== lookup.current.code) return;
      setVoucher(data);
      (billOk.current ? phoneRef : billRef).current?.focus();
    } catch (err) {
      if (turn !== lookup.current.code) return;
      setVoucherError(err.message);
      codeRef.current?.select();
    } finally {
      if (turn === lookup.current.code) setChecking(false);
    }
  }

  function readVoucherCode(text, cach) {
    setCamera(false);
    setCode(text);
    setCachNhap(cach);
    checkVoucher(text);
  }

  function onScan(text, { broken }) {
    if (saving) return; // đang lưu tờ trước, chưa nhận tờ mới
    const old = before.current.saving && done ? EMPTY : before.current; // vừa lưu xong giữa lúc quét thì các ô đã trống
    setPhone(old.phone);
    if (BILL_CODE.test(text) && !broken) {
      if (old.code !== code) { // máy quét vừa gõ số bill vào ô voucher: trả lại voucher, đang kiểm tra dở thì kiểm tra lại
        resetVoucher();
        setCode(old.code); setCachNhap(old.cachNhap); setVoucher(old.voucher); setVoucherError(old.voucherError);
        if (old.checking) checkVoucher(old.code);
      }
      setSo(text);
      findBill(text);
      return;
    }
    if (old.so !== so) { // máy quét vừa gõ vào ô số bill: trả lại bill đang chọn, đang tìm dở thì tìm lại
      resetBills();
      setSo(old.so); setBills(old.bills); setChuaThay(old.chuaThay); setChosen(old.chosen); setBillError(old.billError);
      if (old.finding) findBill(old.so);
    }
    if (broken) { setCode(''); resetVoucher(); setVoucherError(UNIKEY); codeRef.current?.focus(); return; }
    readVoucherCode(text, 'MAY_QUET');
  }
  useBarcodeScanner({ enabled: !!maDiem, onStart: () => { before.current = { code, cachNhap, voucher, voucherError, checking, so, bills, chuaThay, chosen, billError, finding, phone, saving }; }, onScan });

  async function findBill(value = so) {
    if (!value.trim()) return;
    resetBills();
    const turn = lookup.current.bill;
    setFinding(true);
    setSaveError('');
    try {
      const data = await api.post('/voucher-issue/bills', { so: value, maDiem });
      if (turn !== lookup.current.bill) return;
      setBills(data.bills);
      setChuaThay(data.chuaThay || '');
      if (data.chuaThay === 'nhapDu') billRef.current?.focus();
      else if (data.chuaThay) { if (!data.bills.length) { setChosen(NHU_DA_NHAP); phoneRef.current?.focus(); } }
      else if (data.bills.length === 1) { setChosen(data.bills[0].transNum); phoneRef.current?.focus(); }
    } catch (err) {
      if (turn !== lookup.current.bill) return;
      setBillError(err.message);
      billRef.current?.select();
    } finally {
      if (turn === lookup.current.bill) setFinding(false);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (saving || !ready) return;
    setSaving(true);
    setSaveError('');
    try {
      const data = await api.post('/voucher-issue', { code, cachNhap, transNum: so.trim() && !unseen ? chosen : '', ...(unseen ? { soBillNhap: so } : {}), soDienThoai: phone, maDiem });
      setInfo(old => ({ ...old, homNay: data.homNay }));
      clearForm();
      setDone(`Đã phát voucher ${data.maVoucher}, ${vn(data.menhGia)} đ, ${data.transNum ? `cho bill ${data.transNum}` : data.soBillNhap ? `cho bill ${data.soBillNhap}, bill về sẽ tự đối soát` : 'không nhập số bill'}. Đưa voucher cho khách.`);
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!info) return <div className="page"><h1>Phát voucher</h1>{error ? <p className="form-error">{error}</p> : <p className="muted">Đang tải...</p>}</div>;
  const mine = info.homNay;
  const given = mine.filter(x => !x.huy);

  return (
    <div className="page">
      <h1>Phát voucher</h1>
      <div style={{ ...CARD, display: 'flex', gap: '8px 24px', flexWrap: 'wrap', alignItems: 'center', padding: '10px 16px', marginBottom: 14, fontSize: 14 }}>
        <span>Người phát: <b>{info.nguoiPhat}</b></span>
        {info.stores.length === 1 ? <span>Siêu thị: <b>{info.stores[0].maDiem} {info.stores[0].tenSieuThi}</b></span> : (
          <label>Siêu thị{' '}
            <select value={maDiem} onChange={e => { setMaDiem(e.target.value); clearForm(); setDone(''); }} disabled={!info.stores.length}>
              <option value="">Chọn siêu thị</option>
              {info.stores.map(s => <option key={s.maDiem} value={s.maDiem}>{s.maDiem} {s.tenSieuThi}</option>)}
            </select>
          </label>
        )}
        {programs.map(p => (
          <span key={p.id}>Chương trình: <b>{p.name}</b> <span className="muted">({dateVN(p.tuNgay)} đến {dateVN(p.denNgay)})</span></span>
        ))}
      </div>

      {!info.stores.length && <p className="form-error">Tài khoản của bạn chưa được gán siêu thị nào. Báo quản lý hoặc IT kiểm tra siêu thị trong HCRC Workspace.</p>}
      {maDiem && !programs.length && <p className="form-warning">Siêu thị này hiện không có chương trình tặng voucher nào.</p>}
      {done && <p className="form-success" style={{ fontSize: 15, background: '#e8f5ee', border: '1px solid #9fd3b6', borderRadius: 8, padding: '10px 14px' }}>✅ {done}</p>}

      {maDiem && (
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          <div style={CARD}>
            <form onSubmit={e => { e.preventDefault(); if (!checking) checkVoucher(); }}>
              <h3 style={{ marginTop: 0 }}>1. Quét mã vạch voucher <span style={REQUIRED}>bắt buộc</span></h3>
              <div style={INPUT_ROW}>
                <input
                  ref={codeRef} value={code} readOnly={saving} maxLength={30} autoComplete="off" aria-label="Mã voucher" placeholder="Quét hoặc gõ mã" style={BIG_INPUT}
                  onChange={e => { setCode(e.target.value); setCachNhap('GO_TAY'); resetVoucher(); }} onBlur={() => { if (code.trim() && !voucher && !voucherError && !checking) checkVoucher(); }}
                />
                <button type="submit" disabled={checking || !code.trim()}>{checking ? 'Đang kiểm tra...' : 'Kiểm tra'}</button>
              </div>
              <button type="button" style={{ marginBottom: 12 }} onClick={() => setCamera(true)}>Quét bằng camera</button>
            </form>
            {voucher && <p className="form-success" style={{ fontSize: 14 }}>Voucher <b>{voucher.maVoucher}</b>: <b>{vn(voucher.menhGia)} đ</b>, {voucher.hanDung ? `còn hạn đến ${dateVN(voucher.hanDung)}` : 'không có hạn dùng'}, chưa phát, chưa tiêu. Nhập bằng {CACH_NHAP[cachNhap]}.</p>}
            {voucherError && <p className="form-error" style={{ fontSize: 14 }}>{voucherError}</p>}

            <form onSubmit={e => { e.preventDefault(); if (!finding) findBill(); }}>
              <h3>2. Nhập 6 hoặc 8 số cuối của bill <span style={billRequired ? REQUIRED : OPTIONAL}>{billRequired ? 'bắt buộc' : 'không bắt buộc'}</span></h3>
              <div style={INPUT_ROW}>
                <input
                  ref={billRef} value={so} readOnly={saving} maxLength={20} autoComplete="off" aria-label="Số cuối của bill" placeholder="Vd 000002" style={BIG_INPUT}
                  onChange={e => { setSo(e.target.value); resetBills(); }}
                />
                <button type="submit" disabled={finding || !so.trim()}>{finding ? 'Đang tìm...' : 'Tìm bill'}</button>
              </div>
            </form>
            {billError && <p className="form-error" style={{ fontSize: 14 }}>{billError}</p>}
            {!billRequired && !so.trim() && voucher && <p className="hint" style={{ marginTop: 6 }}>Bỏ trống thì vẫn phát được, nhưng hệ thống không biết voucher này thuộc bill nào. Nên nhập nếu khách còn giữ bill.</p>}

            <form id="phat-voucher" onSubmit={save}>
              <h3>3. Số điện thoại khách <span style={OPTIONAL}>không bắt buộc</span></h3>
              <input ref={phoneRef} value={phone} readOnly={saving} maxLength={15} inputMode="tel" autoComplete="off" aria-label="Số điện thoại khách" style={BIG_INPUT} onChange={e => setPhone(e.target.value)} />
            </form>
          </div>

          <div style={CARD}>
            <h3 style={{ marginTop: 0 }}>{chuaThay ? 'Chưa tìm thấy bill' : bills && bills.length > 1 ? 'Trùng số cuối: chọn đúng bill' : 'Bill tìm được'}</h3>
            {!bills && <p className="muted">Chưa tìm bill.</p>}
            {chuaThay === 'nhapDu' && (
              <p className="form-warning" style={{ fontSize: 14 }}>Bill có thể chưa về máy chủ. Nhập <b>đủ số bill, {FULL_LENGTH} ký tự</b>, đúng như in trên bill của khách rồi bấm "Tìm bill". Đang có {so.trim().length} ký tự.</p>
            )}
            {chuaThay === 'phatDuoc' && !bills.length && (
              <p className="form-warning" style={{ fontSize: 14 }}>Bill <b>{so.trim().toUpperCase()}</b> chưa về máy chủ. <b>Vẫn phát được.</b> So lại số bill và xem trên bill in khách được tặng voucher bao nhiêu tiền. Bill về hệ thống tự đối soát.</p>
            )}
            {bills && (bills.length > 1 || (chuaThay && bills.length > 0)) && (
              <>
                <p className="hint">{chuaThay ? 'Có bill gần giống số đã nhập. Đúng giờ mua và số tiền trên bill của khách thì chọn bill đó.' : 'Nhìn giờ mua và số tiền trên bill của khách để chọn.'}</p>
                {bills.map(b => (
                  <label key={b.transNum} style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: '8px 10px', marginBottom: 6, borderRadius: 8, cursor: 'pointer', border: chosen === b.transNum ? '2px solid var(--accent)' : '1px solid var(--line)' }}>
                    <input type="radio" name="bill" style={{ width: 'auto', marginTop: 4 }} checked={chosen === b.transNum} onChange={() => { setChosen(b.transNum); setSaveError(''); }} />
                    <span><b>{b.gio} {dateVN(b.ngay)}</b>, {vn(b.giaTri)} đ<br /><small>{b.transNum} · {b.ok ? `được tặng ${vn(b.menhGia)} đ` : b.message}</small></span>
                  </label>
                ))}
                {chuaThay && (
                  <label style={{ display: 'flex', flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: '8px 10px', marginBottom: 6, borderRadius: 8, cursor: 'pointer', border: unseen ? '2px solid var(--accent)' : '1px solid var(--line)' }}>
                    <input type="radio" name="bill" style={{ width: 'auto', marginTop: 4 }} checked={unseen} onChange={() => { setChosen(NHU_DA_NHAP); setSaveError(''); }} />
                    <span><b>Không phải các bill trên</b><br /><small>Phát theo số đã nhập {so.trim().toUpperCase()}, bill về hệ thống tự đối soát</small></span>
                  </label>
                )}
              </>
            )}
            {bills && bills.length > 0 && !chuaThay && so.trim().length < FULL_LENGTH && <p className="hint">Không đúng bill của khách thì nhập đủ {FULL_LENGTH} ký tự số bill rồi bấm "Tìm bill".</p>}
            {bill && (
              <div style={{ background: bill.ok ? '#e8f5ee' : '#fdecea', borderRadius: 10, padding: '12px 14px', fontSize: 14 }}>
                <b style={{ fontSize: 17, color: bill.ok ? '#1b7a3d' : '#b3261e' }}>{bill.ok ? `Bill được tặng voucher ${vn(bill.menhGia)} đ` : 'Không phát được cho bill này'}</b>
                {!bill.ok && <p style={{ margin: '6px 0' }}>{bill.message}</p>}
                <div style={{ display: 'grid', gridTemplateColumns: '110px 1fr', gap: '6px 10px', marginTop: 8 }}>
                  <span>Số bill</span><b style={{ overflowWrap: 'anywhere' }}>{bill.transNum}</b>
                  <span>Giờ mua</span><b>{bill.gio} {dateVN(bill.ngay)} ({agoText(bill.phutTruoc)})</b>
                  <span>Giá trị bill</span><b>{vn(bill.giaTri)} đ{bill.ok && bill.giaTriCon !== bill.giaTri ? `, sau trả hàng còn ${vn(bill.giaTriCon)} đ` : ''}</b>
                  <span>Thẻ khách</span><b>{bill.coThe ? 'Có thẻ' : 'Không có thẻ'}</b>
                  {bill.ok && <><span>Chương trình</span><b>{bill.chuongTrinh}</b></>}
                </div>
              </div>
            )}
            {wrongValue && <p className="form-error" style={{ fontSize: 14 }}>Tờ đang quét mệnh giá {vn(voucher.menhGia)} đ, bill được tặng {vn(bill.menhGia)} đ. Quét lại tờ {vn(bill.menhGia)} đ.</p>}
            {saveError && <p className="form-error" style={{ fontSize: 14 }}>{saveError}</p>}
            <div className="inline-actions" style={{ marginTop: 14 }}>
              <button type="submit" form="phat-voucher" disabled={saving || !ready} style={{ fontSize: 16, padding: '10px 18px' }}>{saving ? 'Đang lưu...' : 'Xác nhận đã phát voucher'}</button>
              <button type="button" onClick={() => { clearForm(); setDone(''); }} disabled={saving}>Làm lại</button>
            </div>
          </div>
        </div>
      )}

      {maDiem && (
        <div style={{ ...CARD, marginTop: 14 }}>
          <h3 style={{ margin: 0 }}>Voucher tôi đã phát hôm nay: {given.length} tờ, {vn(given.reduce((n, x) => n + x.menhGia, 0))} đ</h3>
          {mine.length > 0 && (
            <div className="table-scroll" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr>{['Giờ phát', 'Voucher', 'Bill', 'Mệnh giá', 'Số điện thoại', 'Ghi chú'].map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {mine.map(x => (
                    <tr key={`${x.maVoucher}${x.phatLuc}`} style={x.huy ? { color: '#8a94a0' } : undefined}>
                      <td>{timeVN(x.phatLuc)}</td><td>{x.maVoucher}</td><td>{tail(x)}</td><td>{vn(x.menhGia)}</td><td>{x.soDienThoai}</td>
                      <td>{x.huy ? 'Đã huỷ' : x.goTay ? 'Gõ tay mã voucher' : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {camera && <BarcodeCamera title="Quét mã vạch voucher" onRead={text => readVoucherCode(text, 'CAMERA')} onClose={() => { setCamera(false); codeRef.current?.focus(); }} />}
    </div>
  );
}
