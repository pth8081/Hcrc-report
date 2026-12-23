import { useState } from 'react';
import { api } from '../lib/api';
import Modal from './Modal';

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

function ReplaceQuestion({ data, onAnswer }) {
  return (
    <>
      <h3>Thay toàn bộ danh sách?</h3>
      {data.parts.map((p) => (
        <div key={p.label}>
          <p>
            <strong>{p.label}</strong>: danh sách cũ có <strong>{fmt(p.existingCount)} dòng</strong>, file mới có{' '}
            <strong>{fmt(p.fileCount)} dòng</strong>.
          </p>
          {p.deleteCount > 0 ? (
            <p className="form-error">
              {fmt(p.deleteCount)} dòng không có trong file sẽ bị <strong>xoá</strong>: {p.sample.join('; ')}
              {p.deleteCount > p.sample.length && ` và ${fmt(p.deleteCount - p.sample.length)} dòng khác`}
            </p>
          ) : <p>Không có dòng nào bị xoá.</p>}
        </div>
      ))}
      <div className="modal-actions">
        <button type="button" className="danger" onClick={() => onAnswer({ confirmToken: data.confirmToken })}>Đồng ý thay toàn bộ</button>
        <button type="button" onClick={() => onAnswer(null)}>Huỷ</button>
      </div>
    </>
  );
}

function CoreQuestion({ data, onAnswer }) {
  return (
    <>
      <h3>Tự điền mã Core?</h3>
      <p>Có <strong>{fmt(data.blankCount)} mã</strong> chưa nhập cột LaMaCore.</p>
      <p>
        Tra "Danh sách hàng Core" của siêu thị {data.stores.join(', ')}: <strong>{fmt(data.coreCount)} mã là Core</strong>,{' '}
        {fmt(data.blankCount - data.coreCount)} mã không phải.
      </p>
      <p>Bạn có muốn cập nhật theo danh sách này không?</p>
      <div className="modal-actions">
        <button type="button" onClick={() => onAnswer({ fillCore: 'true' })}>Đồng ý cập nhật</button>
        <button type="button" onClick={() => onAnswer({ fillCore: 'false' })}>Không, để nguyên</button>
      </div>
    </>
  );
}

// Có mã khai nhiều dòng cho cùng siêu thị mà khác nội dung: người dùng quyết định loại trừ hay nhập hết.
function DuplicateQuestion({ data, onAnswer }) {
  return (
    <>
      <h3>Loại trừ dòng trùng?</h3>
      <p>Có <strong>{fmt(data.count)} dòng</strong> trùng mã hàng và siêu thị với dòng trước đó nhưng khác nội dung:</p>
      <ul>{data.items.map((e, i) => <li key={i}>{e}</li>)}</ul>
      <p><strong>Đồng ý loại trừ</strong>: giữ dòng đầu, bỏ các dòng sau.</p>
      <p><strong>Không, nhập hết</strong>: lưu tất cả, báo cáo cộng chỉ tiêu của các dòng.</p>
      <div className="modal-actions">
        <button type="button" onClick={() => onAnswer({ excludeDuplicates: 'true' })}>Đồng ý loại trừ</button>
        <button type="button" onClick={() => onAnswer({ excludeDuplicates: 'false' })}>Không, nhập hết</button>
        <button type="button" onClick={() => onAnswer(null)}>Huỷ</button>
      </div>
    </>
  );
}

// Danh sách ghi chú/lỗi kèm tiêu đề, dùng chung cho mọi trang nhập file.
export function ImportNotes({ title, items }) {
  if (!items?.length) return null;
  return (
    <>
      <p>{title}</p>
      <ul>{items.map((e, i) => <li key={i}>{e}</li>)}</ul>
    </>
  );
}

// Dòng tóm tắt kết quả nhập (xem etl/lib/importPlan.js:planSummary).
export function ImportCounts({ result, label }) {
  return (
    <>
      <p>
        ✅ {label && <strong>{label}: </strong>}
        {fmt(result.updated)} dòng cập nhật, {fmt(result.inserted)} dòng thêm mới, {fmt(result.unchanged)} dòng không đổi
        {result.replaceAll && `, ${fmt(result.deleted)} dòng cũ bị xoá`}.
      </p>
      {result.missingColumns?.length > 0 && (
        <p>File không có cột {result.missingColumns.map(c => `"${c}"`).join(', ')}: dòng đã có giữ nguyên giá trị cũ của cột này.</p>
      )}
    </>
  );
}

const QUESTIONS = { core: CoreQuestion, duplicates: DuplicateQuestion };

// Khung nhập file dùng chung cho MỌI trang nhập file (bản 14.62): chọn file, tuỳ chọn "Thay toàn bộ",
// hỏi lại trước khi xoá dòng cũ, hiện lỗi. Máy chủ quyết định khi nào phải hỏi (needsConfirm).
// onResult(null) lúc bắt đầu, onResult(kết quả) khi nhập xong.
export default function ImportFileForm({ url, buttonText, extraFields, onResult }) {
  const [file, setFile] = useState(null);
  const [inputKey, setInputKey] = useState(0);
  const [replaceAll, setReplaceAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const [question, setQuestion] = useState(null); // { data, resolve } khi đang chờ người dùng trả lời
  const [error, setError] = useState(null);

  function ask(data) {
    return new Promise((resolve) => {
      setQuestion({ data, resolve: (answer) => { setQuestion(null); resolve(answer); } });
    });
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    onResult(null);
    setImporting(true);
    try {
      const fields = { ...extraFields, replaceAll: String(replaceAll) };
      for (;;) {
        const formData = new FormData();
        formData.append('file', file);
        Object.entries(fields).forEach(([k, v]) => formData.append(k, v));
        const result = await api.post(url, formData, true);
        if (!result.needsConfirm) {
          onResult(result);
          setFile(null);
          setInputKey(k => k + 1);
          setReplaceAll(false);
          return;
        }
        const answer = await ask(result);
        if (!answer) return;
        Object.assign(fields, answer);
      }
    } catch (err) {
      setError(err);
    } finally {
      setImporting(false);
    }
  }

  const Question = QUESTIONS[question?.data.needsConfirm] || ReplaceQuestion;
  return (
    <>
      <form className="stacked-form" onSubmit={submit}>
        <input key={inputKey} type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} required />
        <label className="import-option">
          <input type="checkbox" checked={replaceAll} onChange={(e) => setReplaceAll(e.target.checked)} />
          <span>
            Thay toàn bộ danh sách cũ bằng file này
            <small>Không chọn (mặc định): chỉ cập nhật dòng trùng và thêm dòng mới, dòng không có trong file giữ nguyên.</small>
          </span>
        </label>
        <button type="submit" disabled={importing}>{importing ? 'Đang nhập...' : buttonText}</button>
      </form>
      {error && (
        <div className="form-error import-error">
          <p>{error.message}</p>
          <ImportNotes title="Chi tiết:" items={[...(error.data?.conflicts || []), ...(error.data?.rowErrors || [])]} />
        </div>
      )}
      {question && (
        <Modal>
          <div className="modal-body" role="dialog">
            <Question data={question.data} onAnswer={question.resolve} />
          </div>
        </Modal>
      )}
    </>
  );
}
