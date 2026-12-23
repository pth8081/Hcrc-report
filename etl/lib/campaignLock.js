// lib/campaignLock.js — Dùng trong transaction ghi dữ liệu nhập file của 1 chiến dịch (Forecast Post, Weekly Post): mỗi lúc chỉ 1
// lượt nhập, và dữ liệu lúc ghi phải đúng như lúc đã ghép với file.
const { sql } = require('../db');

async function lockCampaign(tx, resource) {
  const result = await new sql.Request(tx)
    .input('resource', sql.NVarChar(100), resource)
    .query("DECLARE @r INT; EXEC @r = sp_getapplock @Resource = @resource, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 30000; SELECT @r AS ReturnCode;");
  const code = result.recordset?.length ? result.recordset[0].ReturnCode : -999;
  if (code < 0) throw new Error(`Không lấy được khoá nhập liệu (${resource}, mã ${code}): có thể đang có 1 lượt nhập khác cho chiến dịch này, thử lại sau.`);
}

// table là hằng số trong code. stored: các dòng đang lưu (id, importedAt) đọc trước khi lấy khoá.
async function assertUnchanged(tx, table, campaignId, stored) {
  const { recordset: [now] } = await new sql.Request(tx).input('campaignId', sql.Int, campaignId)
    .query(`SELECT COUNT(*) AS n, MAX(Id) AS maxId, MAX(ImportedAt) AS lastAt FROM ${table} WHERE CampaignId = @campaignId`);
  const max = (list) => list.reduce((a, b) => Math.max(a, b), 0);
  if (now.n === stored.length && Number(now.maxId || 0) === max(stored.map(r => Number(r.id)))
    && Number(now.lastAt || 0) === max(stored.map(r => Number(r.importedAt)))) return;
  throw Object.assign(new Error('Chưa nhập gì: dữ liệu của chiến dịch này vừa được người khác thay đổi. Bấm nhập lại file.'), { isImportConflict: true });
}

module.exports = { lockCampaign, assertUnchanged };
