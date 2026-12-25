// routes/aiReport.js — "Hỏi đáp AI": hỏi đáp tự do bằng AI trên Data
// Warehouse (khung ban đầu, bản mới — xem lib/aiReportAgent.js cho phần
// gọi Claude API/tool-calling). Phân quyền XEM trang qua MenuItem
// 'ai-report' (app.RoleMenuAccess, giống mọi trang khác) + phạm vi Domain
// được hỏi = ĐÚNG req.userContext.domains (app.RoleDomainAccess, TÁI DÙNG
// NGUYÊN quyền "Báo cáo tự do" đã có — KHÔNG thêm bảng phân quyền domain
// riêng cho tính năng này).
const express = require('express');
const { sql, getPool } = require('../db');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { askAi, MAX_HISTORY_TURNS } = require('../lib/aiReportAgent');
const { PII_EXCLUDED_DOMAINS } = require('../lib/aiReportKnowledge');
const { logWarn } = require('../lib/systemLog');

const router = express.Router();
router.use(requireAuth, requireMenuAccess('ai-report'));

// Đếm tối đa bấy nhiêu dòng mỗi domain (bản 15.7): chỉ cần biết nhiều hay ít, đếm hết thì phải đọc cả kho dữ liệu.
const MAX_COUNTED_ROWS = 100000;

// dwhListDomains() — mirror ĐÚNG GET /domains của routes/adhocReports.js
// (chỉ domain ĐƯỢC PHÉP + THẬT SỰ có dữ liệu), nhưng trả thêm RawRowCount
// để AI tự biết domain nào có dữ liệu nhiều/ít — truyền vào làm tool
// "liet_ke_domain" cho lib/aiReportAgent.js. CỐ Ý ĐẶT TÊN "Raw" (SỬA theo
// review độc lập) — đây là COUNT(*) THÔ trên dwh.ReportFacts, KHÔNG qua
// bước dedup DEDUP_PARTITION_KEY mà truy_van_tong_hop() (runAdhocQuery)
// áp dụng — domain KeepHistory=1 có thể có 2 SourceSystem chồng lấn nên số
// THÔ này có thể cao hơn số liệu THẬT truy_van_tong_hop() trả về; chỉ dùng
// để ước lượng "domain có dữ liệu hay rỗng", KHÔNG dùng làm số liệu báo
// cáo.
async function dwhListDomains(allowedDomains) {
  // Loại PII_EXCLUDED_DOMAINS NGAY TỪ DANH SÁCH (bản mới) — không chỉ chặn
  // ở assertDomainAllowed() của 2 tool kia (xem lib/aiReportAgent.js) —
  // tránh AI thấy domain này trong "liet_ke_domain" rồi vẫn thử gọi (ra
  // lỗi 403 lãng phí 1 lượt tool) — lọc sạch ngay từ đầu rõ ràng hơn.
  const queryableDomains = [...allowedDomains].filter(d => !PII_EXCLUDED_DOMAINS.has(d));
  if (!queryableDomains.length) return [];
  const dwhPool = await getPool('DWH');
  const request = dwhPool.request();
  const names = queryableDomains.map((d, i) => {
    request.input(`d${i}`, sql.VarChar(50), d);
    return `(@d${i})`;
  });
  const result = await request.query(`
    SELECT d.Domain, c.RawRowCount
    FROM (VALUES ${names.join(', ')}) d(Domain)
    CROSS APPLY (SELECT COUNT(*) AS RawRowCount FROM (SELECT TOP (${MAX_COUNTED_ROWS}) 1 AS x FROM dwh.ReportFacts f WHERE f.Domain = d.Domain) t) c
    WHERE c.RawRowCount > 0
    ORDER BY d.Domain
  `);
  return result.recordset.map(r => ({ domain: r.Domain, rawRowCount: r.RawRowCount }));
}

async function logQuery({ userId, question, toolCallLog, answer, errorMessage }) {
  try {
    const pool = await getPool('RP');
    await pool.request()
      .input('userId', sql.Int, userId)
      .input('question', sql.NVarChar(sql.MAX), question)
      .input('toolCallsJson', sql.NVarChar(sql.MAX), JSON.stringify(toolCallLog || []))
      .input('answerText', sql.NVarChar(sql.MAX), answer || null)
      .input('errorMessage', sql.NVarChar(1000), errorMessage ? String(errorMessage).slice(0, 1000) : null)
      .query(`
        INSERT INTO app.AiReportLog (UserId, Question, ToolCallsJson, AnswerText, ErrorMessage)
        VALUES (@userId, @question, @toolCallsJson, @answerText, @errorMessage)
      `);
  } catch (err) {
    // Lỗi ghi log KHÔNG được chặn câu trả lời người dùng đã nhận được —
    // chỉ cảnh báo ra system log để admin biết bảng log có vấn đề.
    logWarn(`⚠️ [aiReport] Không ghi được app.AiReportLog: ${err.message}`);
  }
}

// MAX_HISTORY_BYTES — SỬA theo review độc lập: `history` do CLIENT tự gửi
// lại nguyên văn (để giữ ngữ cảnh hội thoại nhiều lượt, xem
// AiReportPage.jsx:historyRef) — PHẢI validate đúng hình dạng Anthropic
// Messages API mong đợi (role/content, KHÔNG field lạ) trước khi ghép
// thẳng vào messages gửi Claude API, và CHẶN TỔNG DUNG LƯỢNG (không chỉ
// số lượt) — thiếu kiểm tra này, 1 request có thể nhồi history giả/quá
// khổ, vừa tốn phí API vô ích vừa có thể "đầu độc" ngữ cảnh hội thoại
// bằng 1 tool_result giả mạo (dù domain vẫn được re-check ở TẦNG THỰC THI
// tool, không phụ thuộc history client gửi — xem lib/aiReportAgent.js).
const MAX_HISTORY_BYTES = 200 * 1024; // 200KB — đủ cho vài chục lượt hỏi/đáp thật, chặn được nhồi rác

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const trimmed = raw.slice(-MAX_HISTORY_TURNS);
  const valid = trimmed.filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.content !== undefined);
  if (valid.length !== trimmed.length) {
    const err = new Error('Lịch sử hội thoại gửi lên không đúng định dạng — tải lại trang và hỏi lại.');
    err.status = 400;
    throw err;
  }
  if (Buffer.byteLength(JSON.stringify(valid), 'utf8') > MAX_HISTORY_BYTES) {
    const err = new Error('Lịch sử hội thoại quá dài — tải lại trang để bắt đầu hội thoại mới.');
    err.status = 400;
    throw err;
  }
  return valid;
}

router.post('/ask', async (req, res, next) => {
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
  if (!question) return res.status(400).json({ error: 'Thiếu câu hỏi' });

  let history;
  try {
    history = sanitizeHistory(req.body?.history);
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message });
  }

  const allowedDomains = req.userContext.domains;
  // SỬA theo review độc lập — kiểm tra "còn domain NÀO DÙNG ĐƯỢC" phải
  // loại PII_EXCLUDED_DOMAINS trước khi đếm, không chỉ đếm allowedDomains
  // thô — nếu không, 1 vai trò CHỈ được cấp quyền "Báo cáo tự do" đúng 1
  // domain PII (hiếm nhưng có thể, vd cấp cho mục đích khác) sẽ qua được
  // chặn này rồi mới nhận lỗi mơ hồ ở từng câu hỏi, thay vì thông báo rõ
  // ngay từ đầu.
  const hasUsableDomain = [...allowedDomains].some(d => !PII_EXCLUDED_DOMAINS.has(d));
  if (!hasUsableDomain) {
    return res.status(403).json({ error: 'Bạn chưa được cấp quyền truy vấn Domain nào — liên hệ admin ở trang Phân quyền (mục "Báo cáo tự do").' });
  }

  try {
    const result = await askAi({
      question,
      history,
      allowedDomains,
      storeScope: req.userContext.storeScope,
      dwhListDomains: () => dwhListDomains(allowedDomains)
    });
    await logQuery({ userId: req.user.sub, question, toolCallLog: result.toolCallLog, answer: result.answer });
    res.json({ answer: result.answer, toolCalls: result.toolCallLog, history: result.history });
  } catch (err) {
    await logQuery({ userId: req.user.sub, question, toolCallLog: [], answer: null, errorMessage: err.message });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

module.exports = router;
