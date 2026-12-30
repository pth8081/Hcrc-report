// lib/bulkDelete.js — Xoá nhiều dòng đã chọn trong 1 yêu cầu (bản 16.9), dùng cho nút "Xoá N mục đã chọn" ở các trang nhập file.
// Gọi API xoá 1 dòng lặp lại thì danh sách vài nghìn dòng vượt giới hạn 300 yêu cầu/phút (server.js), chỉ xoá được khoảng 300 dòng.
const { sql, getPool } = require('../db');
const { logAction } = require('./auditLog');

const MAX_IDS = 5000; // mỗi yêu cầu; trang tự chia nhỏ (BulkDeleteBar.jsx)
const MAX_LOGGED = 200;

/**
 * table, label là hằng số trong code (label: biểu thức SQL trên DELETED để ghi nhật ký, vd 'DELETED.MaHang').
 * scope(req, res, pool): giới hạn dòng được xoá, trả { where, inputs: [[tên, kiểu, giá trị]], note } hoặc null nếu đã tự trả lỗi.
 */
function bulkDeleteRoute({ pool: poolName, table, label, module, actionType, what, scope = async () => ({}) }) {
  return async (req, res, next) => {
    try {
      const ids = [...new Set(Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : [])];
      if (!ids.length || ids.length > MAX_IDS || ids.some(id => !Number.isInteger(id) || id <= 0)) {
        return res.status(400).json({ error: `Danh sách dòng cần xoá không hợp lệ (từ 1 đến ${MAX_IDS} dòng mỗi lần)` });
      }
      const pool = await getPool(poolName);
      const limit = await scope(req, res, pool);
      if (!limit) return;
      const deleted = [];
      const tx = new sql.Transaction(pool); // cả loạt xoá hết hoặc không xoá dòng nào, để số báo về luôn đúng
      await tx.begin();
      try {
        for (let i = 0; i < ids.length; i += 1000) {
          const request = new sql.Request(tx);
          for (const [name, type, value] of limit.inputs || []) request.input(name, type, value);
          const result = await request.query(`DELETE FROM ${table} OUTPUT CONCAT(${label}, '') AS label WHERE Id IN (${ids.slice(i, i + 1000).join(',')})${limit.where ? ` AND ${limit.where}` : ''}`);
          deleted.push(...result.recordset.map(r => r.label));
        }
        await tx.commit();
      } catch (err) {
        await tx.rollback().catch(() => {});
        throw err;
      }
      if (deleted.length) {
        const more = deleted.length > MAX_LOGGED ? ` và ${deleted.length - MAX_LOGGED} dòng khác` : '';
        await logAction(req, { module, actionType, targetObject: `${deleted.length} dòng`, description: `Xoá hàng loạt ${deleted.length} ${what}${limit.note || ''}: ${deleted.slice(0, MAX_LOGGED).join(', ')}${more}` });
      }
      res.json({ deleted: deleted.length });
    } catch (err) { next(err); }
  };
}

// Người chỉ được giao một số siêu thị thì chỉ xoá được dòng của siêu thị đó (bảng có cột MaDiem).
async function storeScopeLimit(req) {
  const { storeScope } = req.adminContext;
  if (!storeScope) return {};
  if (!storeScope.length) return { where: '1 = 0' };
  return {
    where: `MaDiem IN (${storeScope.map((_, i) => `@diem${i}`).join(', ')})`,
    inputs: storeScope.map((maDiem, i) => [`diem${i}`, sql.NVarChar(50), maDiem])
  };
}

// Dòng thuộc 1 chiến dịch: chiến dịch đã khoá thì không cho xoá, giống xoá 1 dòng.
const campaignLimit = (loadActiveStatus, closedMessage) => async (req, res, pool) => {
  const id = Number(req.params.id);
  const isActive = Number.isInteger(id) ? await loadActiveStatus(pool, id) : null;
  if (isActive === null) { res.status(404).json({ error: 'Không tìm thấy chiến dịch' }); return null; }
  if (!isActive) { res.status(400).json({ error: closedMessage }); return null; }
  return { where: 'CampaignId = @campaignId', inputs: [['campaignId', sql.Int, id]], note: ` (chiến dịch ${id})` };
};

module.exports = { bulkDeleteRoute, storeScopeLimit, campaignLimit, MAX_IDS };
