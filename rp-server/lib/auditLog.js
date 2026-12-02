// lib/auditLog.js — Ghi một dòng vào app.AuditLog (module "Log" trên giao
// diện quản trị). Lỗi khi ghi log KHÔNG được làm hỏng request gốc — luôn nuốt
// lỗi, chỉ log ra console để không biến một thao tác nghiệp vụ thành công
// thành lỗi 500 chỉ vì ghi nhật ký thất bại.
const { sql, getPool } = require('../db');

async function logAction(req, { module, actionType, targetObject = null, description, status = 'SUCCESS' }) {
  try {
    const pool = await getPool('RP');
    await pool.request()
      .input('userId', sql.Int, req.user?.sub || null)
      .input('username', sql.NVarChar(50), req.user?.username || 'unknown')
      // sql.NVarChar (bản 11.84, LỖI THẬT — "Đăng nhập" hiện thành
      // "??ng nh?p"): module hay là tiếng Việt có dấu (vd "Đăng nhập",
      // "Chiến dịch khuyến mãi") — VarChar cắt ký tự không ASCII thành
      // "?" ngay ở tầng SQL Server, không liên quan gì tới bản thân chuỗi
      // JS. Cột app.AuditLog.Module cũng đã đổi NVARCHAR (rp-db/schema.sql).
      .input('module', sql.NVarChar(50), module)
      .input('actionType', sql.VarChar(100), actionType)
      .input('targetObject', sql.NVarChar(200), targetObject)
      .input('description', sql.NVarChar(sql.MAX), description)
      .input('ipAddress', sql.VarChar(100), req.ip || null)
      .input('status', sql.VarChar(20), status)
      .query(`
        INSERT INTO app.AuditLog (UserId, Username, Module, ActionType, TargetObject, Description, IpAddress, Status)
        VALUES (@userId, @username, @module, @actionType, @targetObject, @description, @ipAddress, @status)
      `);
  } catch (err) {
    console.error('⚠️  Ghi audit log thất bại:', err.message);
  }
}

module.exports = { logAction };
