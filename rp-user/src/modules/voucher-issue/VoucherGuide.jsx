// modules/voucher-issue/VoucherGuide.jsx — Hướng dẫn có ảnh ngay trên trang "Phát voucher" (bản 18.3). Chữ ở guide/noi-dung.json, ảnh ở guide/*.png.
// Ảnh tên "x-pc" và "x-dt": máy tính thấy bản -pc, điện thoại thấy bản -dt. Đổi trang phát voucher thì sửa cả 2 (bc-tich-diem.md mục 1.13).
import { Fragment } from 'react';
import Modal from '../../components/Modal';
import sections from './guide/noi-dung.json';

const files = import.meta.glob('./guide/*.png', { eager: true, import: 'default', query: '?url' });
const url = (name) => files[`./guide/${name}.png`];

/** **chữ đậm** trong nội dung. */
const rich = (text) => text.split(/(\*\*.+?\*\*)/).filter(Boolean).map((x, i) => (x.startsWith('**') ? <b key={i}>{x.slice(2, -2)}</b> : <Fragment key={i}>{x}</Fragment>));

function Block({ b }) {
  if (b.de) return <h4>{b.de}</h4>;
  if (b.chu) return <p>{rich(b.chu)}</p>;
  if (b.y) return <ul>{b.y.map(x => <li key={x}>{rich(x)}</li>)}</ul>;
  if (b.nho) return <ol className="voucher-guide__must">{b.nho.map(x => <li key={x}>{rich(x)}</li>)}</ol>;
  if (b.anh) return <picture><source media="(max-width: 768px)" srcSet={url(`${b.anh}-dt`)} /><img src={url(`${b.anh}-pc`)} alt="Ảnh màn hình minh hoạ" loading="lazy" /></picture>;
  if (b.hang) return <div className="voucher-guide__phones">{b.hang.map(x => <img key={x} src={url(x)} alt="Ảnh màn hình điện thoại" loading="lazy" />)}</div>;
  if (b.viSao) return <div className="voucher-guide__case"><p><b>Vì sao:</b> {rich(b.viSao)}</p><p><b>Xử lý:</b> {rich(b.xuLy)}</p></div>;
  const [head, ...rows] = b.bang;
  return <div>{rows.map(r => <div key={r[0]} className="voucher-guide__row"><b>{rich(r[0])}</b>{r.slice(1).map((c, i) => <span key={head[i + 1]}>{r.length > 2 && `${head[i + 1]}: `}{rich(c)}</span>)}</div>)}</div>;
}

function Section({ s }) {
  return (
    <details open={s.mo}>
      <summary>{s.tieuDe}</summary>
      {s.khoi?.map((b, i) => <Block key={i} b={b} />)}
      {s.con?.map(x => <Section key={x.tieuDe} s={x} />)}
    </details>
  );
}

export default function VoucherGuide({ onClose }) {
  return (
    <Modal>
      <div className="modal-body voucher-guide" role="dialog" aria-label="Hướng dẫn phát voucher">
        <div className="voucher-guide__head">
          <h3>Hướng dẫn phát voucher</h3>
          <button type="button" onClick={onClose}>Đóng</button>
        </div>
        <p className="hint">Bấm vào từng mục để xem. Số liệu trong ảnh là giả. Mức tặng và số phút được nhận theo chương trình đang chạy.</p>
        {sections.map(s => <Section key={s.tieuDe} s={s} />)}
      </div>
    </Modal>
  );
}
