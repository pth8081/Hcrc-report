// routes/admin/history.js — "Lịch sử": api.RequestLog, chỉ đọc, lọc theo
// đối tác/endpoint/khoảng thời gian, có phân trang.
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess } = require('../../lib/adminPermissions');
const { parseVnDayStart, parseVnDayEnd } = require('../../lib/vnDateRange');

const router = express.Router();
router.use(requireAdminAuth, requireMenuAccess('history'));

router.get('/', async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const request = pool.request();
    const conditions = [];

    if (req.query.consumerId) {
      request.input('consumerId', sql.Int, req.query.consumerId);
      conditions.push('l.ConsumerId = @consumerId');
    }
    if (req.query.endpoint) {
      request.input('endpoint', sql.VarChar(200), `%${req.query.endpoint}%`);
      conditions.push('l.Endpoint LIKE @endpoint');
    }
    // Quy đổi theo ngày lịch Việt Nam (bản 11.82, sửa lỗi thật — xem
    // lib/vnDateRange.js).
    if (req.query.from) {
      const from = parseVnDayStart(req.query.from);
      if (!from) return res.status(400).json({ error: '"from" không phải ngày hợp lệ' });
      request.input('from', sql.DateTime2, from);
      conditions.push('l.RequestedAt >= @from');
    }
    if (req.query.to) {
      const to = parseVnDayEnd(req.query.to);
      if (!to) return res.status(400).json({ error: '"to" không phải ngày hợp lệ' });
      request.input('to', sql.DateTime2, to);
      conditions.push('l.RequestedAt <= @to');
    }
    // Tìm kiếm tự do (bản 11.83, theo yêu cầu người dùng — "cho lọc thêm
    // các trường thông tin để tìm kiếm cho nhanh") — LIKE trên Endpoint/
    // Method/tên đối tác, tham số hoá tránh chèn SQL.
    if (req.query.q) {
      request.input('q', sql.NVarChar(200), `%${req.query.q}%`);
      conditions.push('(l.Endpoint LIKE @q OR l.Method LIKE @q OR c.Name LIKE @q)');
    }

    // Math.max(1, ...) chặn page/pageSize âm/0/NaN (query param không hợp
    // lệ) tạo ra OFFSET âm hoặc NaN — trước đây rơi thẳng vào SQL, trả 500
    // thô thay vì tự về giá trị mặc định hợp lệ.
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(Math.max(1, parseInt(req.query.pageSize, 10) || 50), 500);
    request.input('offset', sql.Int, (page - 1) * pageSize);
    request.input('pageSize', sql.Int, pageSize);

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await request.query(`
      SELECT l.Id, l.Endpoint, l.Method, l.StatusCode, l.DurationMs, l.IpAddress, l.RequestedAt,
             c.Name AS ConsumerName
      FROM api.RequestLog l LEFT JOIN api.ApiConsumers c ON l.ConsumerId = c.Id
      ${where}
      ORDER BY l.RequestedAt DESC, l.Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `);
    res.json({ page, pageSize, rows: result.recordset });
  } catch (err) { next(err); }
});

module.exports = router;
