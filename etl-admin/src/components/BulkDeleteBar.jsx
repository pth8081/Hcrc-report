import { useState } from 'react';
import { api } from '../lib/api';

const BATCH = 2000; // tối đa 5.000 mỗi yêu cầu, xem etl/lib/bulkDelete.js
const fmt = (n) => Number(n).toLocaleString('vi-VN');

// Nút "Xoá N dòng đã chọn", đặt NGAY TRÊN bảng (bản 16.9): bảng có thể dài hàng nghìn dòng, để dưới cuối thì không kéo tới được.
// Gửi POST `${url}/bulk-delete` theo từng loạt và hiện đã xoá tới đâu. what: tên loại dòng, vd "mã hàng".
export default function BulkDeleteBar({ selection, url, what = 'dòng', onDone, onError }) {
  const [progress, setProgress] = useState(null); // { done, total } khi đang xoá
  const total = selection.selectedIds.size;
  if (!total && !progress) return null;

  async function run() {
    const ids = [...selection.selectedIds];
    if (!window.confirm(`Xoá ${fmt(ids.length)} ${what} đã chọn?`)) return;
    onError('');
    let deleted = 0;
    setProgress({ done: 0, total: ids.length });
    try {
      for (let i = 0; i < ids.length; i += BATCH) {
        const result = await api.post(`${url}/bulk-delete`, { ids: ids.slice(i, i + BATCH) });
        deleted += result.deleted;
        setProgress({ done: Math.min(i + BATCH, ids.length), total: ids.length });
      }
      if (deleted < ids.length) onError(`Đã xoá ${fmt(deleted)}/${fmt(ids.length)} ${what}. Các dòng còn lại không còn trong danh sách hoặc ngoài phạm vi được giao của bạn.`);
    } catch (err) {
      onError(`Mới xoá được ${fmt(deleted)}/${fmt(ids.length)} ${what}: ${err.message}. Chọn lại các dòng còn sót rồi xoá tiếp.`);
    } finally {
      selection.clear();
      setProgress(null);
      onDone();
    }
  }

  return (
    <div className="inline-actions bulk-bar">
      <button type="button" onClick={run} disabled={!!progress}>
        {progress ? `Đang xoá... ${fmt(progress.done)}/${fmt(progress.total)}` : `Xoá ${fmt(total)} ${what} đã chọn`}
      </button>
    </div>
  );
}
