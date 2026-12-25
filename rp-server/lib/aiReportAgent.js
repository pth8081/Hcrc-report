// lib/aiReportAgent.js — "Hỏi đáp AI": khung ban đầu cho tính năng hỏi đáp
// tự do bằng AI trên Data Warehouse (theo yêu cầu người dùng — "xây dựng
// bộ khung này và học dần", 11/12/2026). KHÔNG để AI tự viết SQL — AI CHỈ
// được gọi 3 "tool" dùng lại NGUYÊN logic đã kiểm chứng của
// lib/adhocReportEngine.js ("Báo cáo tự do" — đã whitelist field/domain,
// dedup đúng, giới hạn số dòng kết quả) — đảm bảo số AI trả lời LUÔN khớp
// với số báo cáo khác, không có 2 nguồn sự thật khác nhau.
//
// PHÂN QUYỀN — tái dùng NGUYÊN `req.userContext.domains` (app.RoleDomainAccess,
// xem routes/adhocReports.js) — AI chỉ được truy vấn ĐÚNG domain người hỏi
// đã được admin cấp quyền "Báo cáo tự do", KHÔNG có bảng phân quyền domain
// riêng cho "Hỏi đáp AI". `allowedDomains` (tham số bắt buộc của askAi())
// PHẢI là 1 Set do route tự tính (KHÔNG tin client gửi lên) — mọi lệnh gọi
// tool đều re-check domain nằm trong Set này TRƯỚC khi chạm tới
// adhocReportEngine.js (phòng thủ chiều sâu — adhocReportEngine.js tự nó
// KHÔNG biết gì về quyền người dùng, chỉ validate field/domain CÓ TỒN TẠI).
//
// PII — (SỬA theo review độc lập, bỏ chú thích cũ nhắc "MASK_FIELDS" không
// còn đúng — bản này KHÔNG che/mask, mà CHẶN HẲN) domain có dữ liệu khách
// hàng cá nhân (tên/SĐT/mã thẻ/mã khách hàng cụ thể) bị CHẶN VĨNH VIỄN ở
// assertDomainAllowed() qua `PII_EXCLUDED_DOMAINS`
// (lib/aiReportKnowledge.js) — DÙ admin đã cấp quyền "Báo cáo tự do" cho
// domain đó vì mục đích KHÁC. Domain mới có dữ liệu loại này PHẢI thêm vào
// đúng Set đó NGAY khi tạo — xem CLAUDE.md.
//
// MÔ HÌNH — đọc từ biến môi trường ANTHROPIC_MODEL, mặc định Claude Sonnet
// (rẻ/nhanh, đủ cho tác vụ tổng hợp số liệu + diễn giải — không cần model
// mạnh nhất). Cần ANTHROPIC_API_KEY trong .env của rp-server (xem
// .env.example) — THIẾU sẽ báo lỗi rõ ràng, không fallback âm thầm.
const { discoverDomainFields, runAdhocQuery, AGGS } = require('./adhocReportEngine');
const { PII_EXCLUDED_DOMAINS, loadDomainKnowledge, loadBusinessRules } = require('./aiReportKnowledge');

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
// DEFAULT_MODEL — SỬA theo review độc lập: chỉ dùng ID model đã XÁC NHẬN
// THẬT tồn tại ("claude-sonnet-5", không phải "claude-sonnet-5-5" — ID
// không chắc chắn có thật, API Anthropic sẽ từ chối NGAY lập tức, khiến
// MỌI câu hỏi đều lỗi). Đổi qua ANTHROPIC_MODEL (.env) nếu cần dùng model
// khác, không sửa trực tiếp hằng số này.
const DEFAULT_MODEL = 'claude-sonnet-5';
const MAX_TOKENS = 2048;
// REQUEST_TIMEOUT_MS — SỬA theo review độc lập: mọi lời gọi HTTP ra ngoài
// khác trong dự án đều có AbortSignal.timeout (xem lib/urlSafety.js,
// lib/apiConnectionPool.js) — thiếu timeout ở đây khiến 1 request treo
// (API chậm/mạng nghẽn) giữ luôn request Express + bất kỳ connection pool
// nào đang mở, không có cách nào tự phục hồi ngoài tải lại trang.
const REQUEST_TIMEOUT_MS = 60000;
// MAX_TOOL_TURNS — chặn vòng lặp vô hạn nếu AI cứ gọi tool mãi không ra
// câu trả lời cuối (lỗi logic phía model, hiếm nhưng cần chặn cứng tránh
// tốn phí API vô hạn).
const MAX_TOOL_TURNS = 6;
// MAX_HISTORY_TURNS — giới hạn ngữ cảnh hội thoại gửi kèm mỗi câu hỏi mới
// (route đã cắt history trước khi gọi vào đây, hằng số này chỉ để tài
// liệu hoá cùng chỗ, xem routes/aiReport.js).
const MAX_HISTORY_TURNS = 20;

const SYSTEM_PROMPT = `Bạn là trợ lý phân tích dữ liệu nội bộ của hệ thống báo cáo HCRC. Người dùng hỏi bằng tiếng Việt về số liệu kinh doanh (doanh thu, giao dịch, tồn kho, khuyến mãi, nhập hàng...) đã có sẵn trong Data Warehouse.

QUY TẮC BẮT BUỘC:
1. CHỈ trả lời dựa trên dữ liệu lấy được qua tool "truy_van_tong_hop" — KHÔNG được tự bịa số liệu, KHÔNG suy đoán khi không chắc chắn.
2. Trước khi gọi "truy_van_tong_hop", nếu chưa biết tên trường (field) đúng của domain đó, gọi "xem_truong_du_lieu" trước để biết tên field thật — field/measure phải dùng ĐÚNG tên hệ thống trả về, không tự đặt tên.
3. Nếu người dùng không nói rõ domain nào, gọi "liet_ke_domain" để xem các domain đang có quyền truy vấn, rồi tự chọn domain phù hợp nhất với câu hỏi — nếu không domain nào rõ ràng phù hợp, hỏi lại người dùng thay vì đoán.
4. MỌI câu trả lời cuối cùng PHẢI ghi rõ: domain đã dùng + khoảng ngày đã lọc, dạng "Nguồn: domain <tên> · <từ ngày>–<đến ngày>".
5. Nếu người dùng dán một danh sách nhiều mã (mã hàng/mã siêu thị), dùng tham số "entityCodes" của tool để lọc đúng danh sách đó trong 1 lượt gọi, không gọi tool lặp lại cho từng mã.
6. Nếu 1 domain không có trong danh sách được phép, hoặc không có field phù hợp với câu hỏi, nói rõ với người dùng là KHÔNG trả lời được thay vì đoán mò.
7. Số liệu luôn ghi rõ đơn vị (đồng/tỷ đồng/số lượng...) nếu domain cho biết.`;

const TOOLS = [
  {
    name: 'liet_ke_domain',
    description: 'Liệt kê các domain (nguồn dữ liệu) người dùng hiện tại được phép truy vấn trong Data Warehouse, kèm số dòng dữ liệu mỗi domain đang có, đếm tối đa tới 100.000 (100.000 nghĩa là từ 100.000 dòng trở lên; chỉ để biết domain có dữ liệu thật không, không dùng làm số liệu trả lời).',
    input_schema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'xem_truong_du_lieu',
    description: 'Xem danh sách các trường (field) có thể nhóm theo (dimensionFields) và các số liệu có thể tổng hợp (measureFields) của 1 domain cụ thể — GỌI TRƯỚC khi dùng truy_van_tong_hop nếu chưa chắc tên field đúng.',
    input_schema: {
      type: 'object',
      properties: { domain: { type: 'string', description: 'Tên domain, lấy từ kết quả liet_ke_domain' } },
      required: ['domain'],
      additionalProperties: false
    }
  },
  {
    name: 'truy_van_tong_hop',
    description: 'Truy vấn tổng hợp (GROUP BY) dữ liệu 1 domain trong 1 khoảng ngày — nhóm theo 0 hoặc nhiều dimensionFields, tổng hợp 0 hoặc nhiều measures (mỗi measure 1 hàm: sum/avg/count/min/max). Có thể lọc theo danh sách entityCodes (mã hàng/mã điểm cụ thể) nếu người dùng dán 1 danh sách.',
    input_schema: {
      type: 'object',
      properties: {
        domain: { type: 'string' },
        dimensionFields: { type: 'array', items: { type: 'string' }, description: 'Các trường muốn nhóm theo, lấy đúng tên từ xem_truong_du_lieu (có thể để trống nếu chỉ cần 1 dòng tổng)' },
        measures: {
          type: 'array',
          items: {
            type: 'object',
            properties: { field: { type: 'string' }, agg: { type: 'string', enum: AGGS } },
            required: ['field', 'agg'],
            additionalProperties: false
          }
        },
        dateFrom: { type: 'string', description: 'yyyy-mm-dd' },
        dateTo: { type: 'string', description: 'yyyy-mm-dd' },
        entityCodes: { type: 'array', items: { type: 'string' }, description: 'Danh sách mã cụ thể cần lọc (mã hàng/mã điểm) — để trống nếu không lọc theo danh sách' }
      },
      required: ['domain', 'dateFrom', 'dateTo'],
      additionalProperties: false
    }
  }
];

// assertDomainAllowed — SỬA (bản mới, theo yêu cầu người dùng "training
// cho AI") — thêm chặn PII_EXCLUDED_DOMAINS TRƯỚC CẢ allowedDomains, phòng
// thủ chiều sâu: domain có dữ liệu khách hàng cá nhân (tên/SĐT/mã thẻ)
// KHÔNG BAO GIỜ cho Hỏi đáp AI truy vấn DÙ admin đã lỡ cấp quyền "Báo cáo
// tự do" cho domain đó vì mục đích KHÁC (không liên quan tính năng này) —
// xem chú thích đầy đủ ở lib/aiReportKnowledge.js:PII_EXCLUDED_DOMAINS.
function assertDomainAllowed(domain, allowedDomains) {
  if (PII_EXCLUDED_DOMAINS.has(domain)) {
    // SỬA theo review độc lập — KHÔNG gợi ý cố định "Chân dung khách hàng"
    // (domain `banbuon_chitiet` không liên quan báo cáo đó) — chỉ nói
    // chung dùng báo cáo THƯỜNG tương ứng, tránh chỉ sai hướng.
    const err = new Error(`Domain "${domain}" có dữ liệu khách hàng cá nhân — Hỏi đáp AI không được phép truy vấn domain này (gửi dữ liệu ra ngoài qua Claude API), bất kể quyền "Báo cáo tự do" đã gán. Dùng đúng báo cáo thường tương ứng (xem menu "Báo cáo") cho nhu cầu này.`);
    err.status = 403;
    throw err;
  }
  if (!allowedDomains.has(domain)) {
    const err = new Error(`Domain "${domain}" không nằm trong quyền truy vấn của bạn (xem Hệ thống → Phân quyền → Báo cáo tự do).`);
    err.status = 403;
    throw err;
  }
}

async function executeTool(name, input, { allowedDomains, dwhListDomains, storeScope }) {
  if (name === 'liet_ke_domain') {
    return dwhListDomains();
  }
  if (name === 'xem_truong_du_lieu') {
    assertDomainAllowed(input.domain, allowedDomains);
    const fields = await discoverDomainFields(input.domain);
    // nghiepVu (bản mới) — nội dung tài liệu bc-*.md ánh xạ cho domain này
    // (xem lib/aiReportKnowledge.js) — giúp AI hiểu Ý NGHĨA NGHIỆP VỤ của
    // field/domain, không chỉ tên kỹ thuật (vd biết "DoanhThuBanBuon" dựa
    // trên TRANS_CODE nào, "GiaTriDieuKien" là ngưỡng B2B trong lẻ...).
    return { ...fields, nghiepVu: await loadDomainKnowledge(input.domain) };
  }
  if (name === 'truy_van_tong_hop') {
    assertDomainAllowed(input.domain, allowedDomains);
    return runAdhocQuery({
      domain: input.domain,
      dimensionFields: Array.isArray(input.dimensionFields) ? input.dimensionFields : [],
      measures: Array.isArray(input.measures) ? input.measures : [],
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      entityCodes: Array.isArray(input.entityCodes) ? input.entityCodes : [],
      storeScope
    });
  }
  throw Object.assign(new Error(`Tool không tồn tại: "${name}"`), { status: 400 });
}

function extractText(content) {
  return (content || []).filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
}

const WEEKDAYS = ['Chủ nhật', 'thứ Hai', 'thứ Ba', 'thứ Tư', 'thứ Năm', 'thứ Sáu', 'thứ Bảy'];

// Ngày hiện tại theo giờ Việt Nam: thiếu câu này AI phải tự đoán "hôm nay", "tháng này" là ngày nào.
function describeToday(now = new Date()) {
  const vn = new Date(now.getTime() + 7 * 3600 * 1000).toISOString();
  return `Bây giờ là ${vn.slice(11, 16)} ${WEEKDAYS[new Date(`${vn.slice(0, 10)}T00:00:00Z`).getUTCDay()]}, ngày ${vn.slice(0, 10)} (giờ Việt Nam). `
    + '"Hôm nay", "hôm qua", "tuần này", "tháng này", "năm nay" tính theo ngày này. Số của hôm nay chưa đủ ngày, phải nói rõ khi trả lời.';
}

async function buildSystemPrompt() {
  return [SYSTEM_PROMPT, describeToday(), await loadBusinessRules()].filter(Boolean).join('\n\n');
}

async function callClaude(messages) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('Thiếu ANTHROPIC_API_KEY trong .env của rp-server — xem hướng dẫn triển khai "Hỏi đáp AI".');
  }
  let res;
  try {
    res = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || DEFAULT_MODEL,
        max_tokens: MAX_TOKENS,
        system: await buildSystemPrompt(),
        messages,
        tools: TOOLS
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new Error(`Claude API không phản hồi sau ${REQUEST_TIMEOUT_MS / 1000}s — thử lại sau.`);
    }
    throw err;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Claude API lỗi (HTTP ${res.status}): ${text.slice(0, 300)}`);
  }
  return res.json();
}

// askAi({ question, history, allowedDomains, dwhListDomains }) — hàm CHÍNH,
// chạy vòng lặp tool-calling tới khi Claude trả câu trả lời cuối (không
// còn tool_use) hoặc vượt MAX_TOOL_TURNS. `history` = mảng message
// {role, content} của lượt hỏi TRƯỚC (Anthropic Messages API format) — rỗng
// nếu là câu hỏi đầu tiên trong phiên.
async function askAi({ question, history = [], allowedDomains, dwhListDomains, storeScope = null }) {
  let messages = [...history, { role: 'user', content: question }];
  const toolCallLog = [];

  for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
    const response = await callClaude(messages);
    messages = [...messages, { role: 'assistant', content: response.content }];

    const toolUseBlocks = (response.content || []).filter(b => b.type === 'tool_use');
    if (!toolUseBlocks.length) {
      return { answer: extractText(response.content), toolCallLog, history: messages };
    }

    const toolResults = [];
    for (const block of toolUseBlocks) {
      let resultPayload, isError = false;
      try {
        resultPayload = await executeTool(block.name, block.input || {}, { allowedDomains, dwhListDomains, storeScope });
      } catch (err) {
        resultPayload = { error: err.message };
        isError = true;
      }
      toolCallLog.push({ tool: block.name, input: block.input, error: isError ? resultPayload.error : null });
      toolResults.push({
        type: 'tool_result',
        tool_use_id: block.id,
        content: JSON.stringify(resultPayload),
        is_error: isError || undefined
      });
    }
    messages = [...messages, { role: 'user', content: toolResults }];
  }

  const err = new Error('AI gọi quá nhiều bước tra cứu mà chưa ra câu trả lời cuối — thử hỏi lại câu hỏi cụ thể/ngắn gọn hơn.');
  err.status = 502;
  throw err;
}

module.exports = { askAi, buildSystemPrompt, MAX_HISTORY_TURNS };
