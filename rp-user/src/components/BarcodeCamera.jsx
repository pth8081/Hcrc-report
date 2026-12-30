// components/BarcodeCamera.jsx — Quét mã vạch bằng camera (bản 17.2). Thư viện đóng gói trong phần mềm và chỉ tải khi mở camera; không tải từ trang ngoài vì CSP chặn.
import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';

const ERRORS = {
  NotAllowedError: 'Trình duyệt chưa cho dùng camera. Bấm biểu tượng ổ khoá cạnh địa chỉ trang, cho phép camera rồi mở lại.',
  NotFoundError: 'Máy này không có camera. Dùng máy quét hoặc gõ mã.',
  NotReadableError: 'Camera đang được phần mềm khác dùng. Đóng phần mềm đó rồi mở lại.'
};

async function startReader(video, onRead) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NotFoundError' });
  const [{ BrowserMultiFormatReader }, { BarcodeFormat: F, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [F.CODE_128, F.CODE_39, F.CODABAR, F.ITF, F.EAN_13, F.QR_CODE]], [DecodeHintType.TRY_HARDER, true]]);
  const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120, delayBetweenScanSuccess: 120 });
  let previous = '';
  return reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } }, video, (result) => {
    const text = result?.getText().trim();
    if (!text) return;
    if (text === previous) onRead(text); // đọc 2 lần giống nhau mới nhận, tránh đọc sai khi hình rung
    previous = text;
  });
}

export default function BarcodeCamera({ title, onRead, onClose }) {
  const videoRef = useRef(null);
  const readRef = useRef(onRead);
  readRef.current = onRead;
  const [state, setState] = useState('opening');
  const [error, setError] = useState('');

  useEffect(() => {
    let closed = false;
    let controls = null;
    startReader(videoRef.current, (text) => { if (!closed) { closed = true; controls?.stop(); readRef.current(text); } })
      .then((c) => { controls = c; if (closed) c.stop(); else setState('ready'); })
      .catch((err) => { if (!closed) setError(ERRORS[err.name] || 'Không mở được camera. Dùng máy quét hoặc gõ mã.'); });
    return () => { closed = true; controls?.stop(); };
  }, []);

  return (
    <Modal>
      <div className="modal-body">
        <h3>{title}</h3>
        {error ? <p className="form-error">{error}</p> : <p className="hint">{state === 'ready' ? 'Đưa mã vạch vào giữa khung, cách camera khoảng 15 cm. Đọc được thì khung tự đóng.' : 'Đang mở camera...'}</p>}
        <video ref={videoRef} muted playsInline style={{ width: '100%', maxHeight: '50vh', borderRadius: 10, background: '#101820', display: error ? 'none' : 'block' }} />
        <div className="inline-actions" style={{ marginTop: 12 }}>
          <button type="button" onClick={onClose}>Đóng</button>
        </div>
      </div>
    </Modal>
  );
}
