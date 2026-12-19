// routes/admin/log.js — Trang "Log": etl.SystemLog (nhật ký vận hành
// chung — bắt đầu/thành công/thất bại từng lượt đồng bộ ghi qua
// logInfo/logWarn/logError trong jobs/runSync.js, kết nối CSDL/nguồn dữ
// liệu thành công/thất bại, cảnh báo cấu hình — xem lib/systemLog.js), phân
// trang, lọc theo mức độ.
//
// TRƯỚC ĐÂY có thêm route GET '/' đọc riêng etl.SyncLog (lượt chạy job) để
// vẽ 1 bảng RIÊNG trên cùng trang — bỏ hẳn (không phải chỉ ẩn) vì gây rối
// khi dùng (2 bảng + 2 bộ tab lọc chồng nhau, dễ nhầm đang lọc bảng nào —
// phản hồi thực tế từ người dùng). Mọi thông tin quan trọng của etl.SyncLog
// (bắt đầu/kết quả/lỗi từng job) giờ CŨNG được ghi vào etl.SystemLog qua
// logInfo/logWarn/logError, nên gộp về 1 bảng duy nhất không mất thông tin.
// etl.SyncLog + bảng của nó vẫn giữ nguyên (Dashboard "Đồng bộ gần đây" đọc
// trực tiếp, xem routes/admin/dashboard.js) — chỉ bỏ route/giao diện xem nó
// RIÊNG trên trang Log.
const express = require('express');
const ExcelJS = require('exceljs');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuAccess } = require('../../lib/adminPermissions');
const { parseVnDayStart, parseVnDayEnd } = require('../../lib/vnDateRange');

const router = express.Router();
router.use(requireAdminAuth);

// applyLogFilters — DÙNG CHUNG cho route xem (phân trang) VÀ route xuất Excel
// bên dưới (bản mới, 19/12/2026, theo yêu cầu người dùng — "log của ETL...
// làm cho nó cái chức năng xuất ra Excel đi, để có gì mình xuất ra Excel gửi
// cho bạn") — TÁCH RA thay vì chép lại y hệt khối if/input ở 2 route, tránh
// 2 nơi lọc dần LỆCH NHAU nếu sau này thêm bộ lọc mới mà chỉ sửa 1 route.
function applyLogFilters(req, request) {
  const conditions = [];
  if (req.query.level) {
    request.input('level', sql.VarChar(10), req.query.level);
    conditions.push('Level = @level');
  }
  // Quy đổi theo ngày lịch Việt Nam (bản 11.82, sửa lỗi thật — xem
  // lib/vnDateRange.js) — cùng cách làm với routes/admin/auditLog.js.
  if (req.query.from) {
    const from = parseVnDayStart(req.query.from);
    if (!from) return { error: '"from" không phải ngày hợp lệ' };
    request.input('from', sql.DateTime2, from);
    conditions.push('CreatedAt >= @from');
  }
  if (req.query.to) {
    const to = parseVnDayEnd(req.query.to);
    if (!to) return { error: '"to" không phải ngày hợp lệ' };
    request.input('to', sql.DateTime2, to);
    conditions.push('CreatedAt <= @to');
  }
  // Tìm kiếm tự do trong nội dung (bản 11.80, theo yêu cầu người dùng —
  // "cho lọc thêm các trường thông tin để tìm kiếm cho nhanh" — trước đó
  // chỉ lọc được mức độ + khoảng ngày, phải lướt tay từng trang để tìm
  // đúng tên job/từ khoá) — LIKE trên Message, tham số hoá tránh chèn SQL.
  if (req.query.q) {
    request.input('q', sql.NVarChar(200), `%${req.query.q}%`);
    conditions.push('Message LIKE @q');
  }
  return { where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '' };
}

// GET /admin/log/system — etl.SystemLog, lọc theo mức độ, phân trang.
router.get('/system', requireMenuAccess('log'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const request = pool.request();
    const filter = applyLogFilters(req, request);
    if (filter.error) return res.status(400).json({ error: filter.error });

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const pageSize = Math.min(Math.max(1, parseInt(req.query.pageSize, 10) || 50), 500);
    request.input('offset', sql.Int, (page - 1) * pageSize);
    request.input('pageSize', sql.Int, pageSize);

    const result = await request.query(`
      SELECT Id, Level, Message, CreatedAt
      FROM etl.SystemLog
      ${filter.where}
      ORDER BY CreatedAt DESC, Id DESC
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `);
    res.json({ page, pageSize, rows: result.recordset });
  } catch (err) { next(err); }
});

// GET /admin/log/system/export — xuất ĐÚNG kết quả đang lọc (level/khoảng
// ngày/từ khoá — y hệt bộ lọc trên màn hình lúc bấm "Xuất Excel") ra 1 file
// .xlsx, KHÔNG phân trang (lấy tới EXPORT_ROW_LIMIT dòng mới nhất khớp bộ
// lọc) — để người dùng gửi nguyên file log cho người hỗ trợ kỹ thuật thay vì
// chụp màn hình từng trang (bản mới, 19/12/2026, theo yêu cầu người dùng).
// LƯU Ý: hằng số này KHAI RIÊNG giống hệt ở 2 nơi khác (3 service Node.js
// độc lập, không có lib dùng chung) — rp-server/routes/systemLog.js và
// api-server/routes/admin/systemLog.js. Đổi số này ở đây thì PHẢI đổi
// CẢ 2 nơi kia theo, không tự động đồng bộ.
const EXPORT_ROW_LIMIT = 5000;
router.get('/system/export', requireMenuAccess('log'), async (req, res, next) => {
  try {
    const pool = await getPool('ADMIN');
    const request = pool.request();
    const filter = applyLogFilters(req, request);
    if (filter.error) return res.status(400).json({ error: filter.error });

    // Lấy THỪA 1 dòng (EXPORT_ROW_LIMIT + 1) để biết có bị cắt bớt hay không
    // (bản mới, 19/12/2026, theo review độc lập — TRƯỚC ĐÂY cắt ÂM THẦM,
    // không có gì trong file báo cho người dùng biết file KHÔNG đầy đủ nếu
    // bộ lọc khớp nhiều hơn EXPORT_ROW_LIMIT dòng).
    const result = await request.query(`
      SELECT TOP ${EXPORT_ROW_LIMIT + 1} Id, Level, Message, CreatedAt
      FROM etl.SystemLog
      ${filter.where}
      ORDER BY CreatedAt DESC, Id DESC
    `);
    const truncated = result.recordset.length > EXPORT_ROW_LIMIT;
    const rows = truncated ? result.recordset.slice(0, EXPORT_ROW_LIMIT) : result.recordset;

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Log ETL');
    sheet.columns = [
      { header: 'Thời điểm', key: 'CreatedAt', width: 20 },
      { header: 'Mức độ', key: 'Level', width: 12 },
      { header: 'Nội dung', key: 'Message', width: 120 }
    ];
    sheet.getRow(1).font = { bold: true };
    if (truncated) {
      const warnRow = sheet.addRow({
        CreatedAt: '',
        Level: '⚠',
        Message: `Bộ lọc khớp hơn ${EXPORT_ROW_LIMIT} dòng — file này CHỈ chứa ${EXPORT_ROW_LIMIT} dòng MỚI NHẤT, còn các dòng CŨ HƠN chưa được xuất. Thu hẹp khoảng ngày để xem đủ.`
      });
      warnRow.font = { bold: true, color: { argb: 'FFCC0000' } };
    }
    for (const row of rows) {
      sheet.addRow({
        CreatedAt: new Date(row.CreatedAt).toLocaleString('vi-VN'),
        Level: row.Level,
        Message: row.Message
      });
    }
    sheet.getColumn('Message').alignment = { wrapText: true, vertical: 'top' };

    const buffer = await workbook.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="log-etl-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(Buffer.from(buffer));
  } catch (err) { next(err); }
});

module.exports = router;
