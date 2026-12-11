// modules/ai-report/AiReportPage.jsx — "Hỏi đáp AI" (khung ban đầu, bản
// mới — theo yêu cầu người dùng "xây dựng bộ khung này và học dần",
// 11/12/2026). Hỏi đáp tự do bằng AI (Claude API) trên Data Warehouse —
// xem rp-server/routes/aiReport.js + lib/aiReportAgent.js. Phạm vi domain
// AI được hỏi = ĐÚNG quyền "Báo cáo tự do" của người dùng (không có cấu
// hình riêng ở trang này).
import { useRef, useState } from 'react';
import { api } from '../../lib/api';

export default function AiReportPage() {
  const [turns, setTurns] = useState([]); // [{ question, answer, toolCalls, error }]
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const historyRef = useRef([]); // mảng message Anthropic Messages API — gửi kèm mỗi câu hỏi để giữ ngữ cảnh hội thoại

  async function handleAsk(e) {
    e.preventDefault();
    const question = input.trim();
    if (!question || asking) return;
    setInput('');
    setAsking(true);
    const turnIndex = turns.length;
    setTurns(prev => [...prev, { question, answer: null, toolCalls: [], error: null }]);
    try {
      const res = await api.post('/ai-report/ask', { question, history: historyRef.current });
      historyRef.current = res.history || [];
      setTurns(prev => prev.map((t, i) => i === turnIndex ? { ...t, answer: res.answer, toolCalls: res.toolCalls || [] } : t));
    } catch (err) {
      setTurns(prev => prev.map((t, i) => i === turnIndex ? { ...t, error: err.message } : t));
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>🤖 Hỏi đáp AI</h1>
          <p>
            Hỏi đáp tự do bằng số liệu đã có trong Data Warehouse — chỉ trả lời trong đúng phạm vi Domain bạn
            đã được cấp quyền ở mục "Báo cáo tự do" (Hệ thống → Phân quyền). Đang ở giai đoạn khung ban đầu —
            một số câu hỏi phức tạp có thể chưa trả lời đúng, phản hồi lại cho admin để cải thiện dần.
          </p>
        </div>
      </div>

      <div className="ai-chat">
        <div className="ai-chat__history">
          {turns.length === 0 && (
            <div className="ai-chat__empty">
              Ví dụ: "Doanh thu ngành hàng Thực phẩm tươi sống từ đầu tháng tới nay là bao nhiêu?"
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="ai-chat__turn">
              <div className="ai-chat__bubble ai-chat__bubble--user">{t.question}</div>
              <div className="ai-chat__bubble ai-chat__bubble--ai">
                {t.error ? (
                  <div className="ai-chat__error">⛔ {t.error}</div>
                ) : t.answer == null ? (
                  <div className="ai-chat__thinking">Đang tra cứu...</div>
                ) : (
                  <>
                    <div className="ai-chat__answer">{t.answer}</div>
                    {t.toolCalls && t.toolCalls.length > 0 && (
                      <details className="ai-chat__tools">
                        <summary>Đã tra cứu {t.toolCalls.length} lượt dữ liệu</summary>
                        <ul>
                          {t.toolCalls.map((tc, j) => (
                            <li key={j}>
                              <code>{tc.tool}</code>
                              {tc.input && Object.keys(tc.input).length > 0 ? ` — ${JSON.stringify(tc.input)}` : ''}
                              {tc.error ? <span className="ai-chat__tool-error"> (lỗi: {tc.error})</span> : null}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>

        <form className="ai-chat__composer" onSubmit={handleAsk}>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Hỏi về doanh thu, tồn kho, khuyến mãi, đơn hàng..."
            disabled={asking}
            autoComplete="off"
          />
          <button type="submit" disabled={asking || !input.trim()}>{asking ? 'Đang hỏi...' : 'Gửi'}</button>
        </form>
      </div>
    </div>
  );
}
