// lib/auditLog.js — Ghi một dòng vào admin.AuditLog (module "Nhật ký thao
// tác" trên etl-admin/) — khác etl.SyncLog (log CHẠY JOB tự động, xem
// jobs/runSync.js). Lỗi khi ghi log KHÔNG được làm hỏng request gốc — luôn
// nuốt lỗi, chỉ log ra console để không biến một thao tác nghiệp vụ thành
// công thành lỗi 500 chỉ vì ghi nhật ký thất bại. Cùng khuôn với
// rp-server/lib/auditLog.js, chỉ khác đọc req.admin (JWT payload etl-admin —
// xem lib/adminAuth.js) thay vì req.user.
const { sql, getPool } = require('../db');

async function logAction(req, { module, actionType, targetObject = null, description, status = 'SUCCESS' }) {
  try {
    const pool = await getPool('ADMIN');
    await pool.request()
      .input('userId', sql.Int, req.admin?.sub || null)
      .input('username', sql.NVarChar(50), req.admin?.username || 'unknown')
      // sql.NVarChar (bản 11.84, LỖI THẬT — module tiếng Việt có dấu, vd
      // "Chiến dịch khuyến mãi"/"Phân quyền", bị cắt thành "?" ở tầng SQL
      // Server khi dùng VarChar) — cột admin.AuditLog.Module cũng đã đổi
      // NVARCHAR (etl-db/schema.sql).
      .input('module', sql.NVarChar(50), module)
      .input('actionType', sql.VarChar(100), actionType)
      .input('targetObject', sql.NVarChar(200), targetObject)
      .input('description', sql.NVarChar(sql.MAX), description)
      .input('ipAddress', sql.VarChar(100), req.ip || null)
      .input('status', sql.VarChar(20), status)
      .query(`
        INSERT INTO admin.AuditLog (UserId, Username, Module, ActionType, TargetObject, Description, IpAddress, Status)
        VALUES (@userId, @username, @module, @actionType, @targetObject, @description, @ipAddress, @status)
      `);
  } catch (err) {
    console.error('⚠️  Ghi audit log thất bại:', err.message);
  }
}

module.exports = { logAction };
