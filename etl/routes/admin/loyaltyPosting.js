// routes/admin/loyaltyPosting.js — IT bật, tắt ghi điểm chương trình sang DSMART (bản 17.9, quy tắc A15). Quyền riêng 'loyalty-dsmart-post', tách khỏi quyền sửa chương trình của MKT.
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const { logAction } = require('../../lib/auditLog');
const { getConnection } = require('../../lib/dataSourcePool');
const { rescheduleJob } = require('../../jobs/scheduler');
const { isIsoDate } = require('../../lib/loyaltyCalc');
const { nowVn, loadProgram, loadLoyaltyJob, setJobActive } = require('../../lib/loyaltyStore');
const { DONE, PROCEDURE, enableProblem, procedureReady } = require('../../lib/loyaltyPost');

const POOL = 'DWH_PROMO_IMPORTER';
const MODULE = 'Ghi điểm sang DSMART';
const MAX_ROWS = 500;

const router = express.Router();
router.use(requireAdminAuth, requireMenuEdit('loyalty-dsmart-post'));

const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) {
    if (err.isInvalidInput) return res.status(400).json({ error: err.message });
    next(err);
  }
};
async function loadOne(req) {
  const pool = await getPool(POOL);
  const program = await loadProgram(pool, Number(req.params.id) || 0);
  if (!program) fail('Không tìm thấy chương trình');
  return { pool, program };
}

/** Phạm vi chạy thử: 1 thẻ, 1 siêu thị, 1 ngày. Bỏ trống hết = mọi bill của chương trình. */
function readTrial(body) {
  const cardId = String(body.cardId || '').trim().toUpperCase();
  const maDiem = String(body.maDiem || '').trim();
  const ngay = String(body.ngay || '').trim();
  if (cardId && !/^[A-Z0-9]{4,20}$/.test(cardId)) fail('Mã thẻ chạy thử không đúng.');
  if (ngay && !isIsoDate(ngay)) fail('Ngày chạy thử không đúng.');
  const thu = { ...(cardId && { cardId }), ...(maDiem && { maDiem: maDiem.slice(0, 20) }), ...(ngay && { ngay }) };
  return Object.keys(thu).length ? thu : null;
}
const trialText = (t) => (t ? `chạy thử ${[t.cardId && `thẻ ${t.cardId}`, t.maDiem && `siêu thị ${t.maDiem}`, t.ngay && `ngày ${t.ngay}`].filter(Boolean).join(', ')}` : 'mọi bill của chương trình');

router.get('/:id', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  const [total, rows] = await Promise.all([
    pool.request().input('id', sql.Int, program.id).query('SELECT TrangThai, COUNT(*) AS n, SUM(Diem) AS diem FROM dwh.LoyaltyPosts WHERE ProgramId = @id GROUP BY TrangThai'),
    pool.request().input('id', sql.Int, program.id).query(`SELECT TOP ${MAX_ROWS} Id, Loai, TransNum, BillGoc, CardId, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, Diem, TrangThai, SoLan, Loi FROM dwh.LoyaltyPosts
      WHERE ProgramId = @id AND (TrangThai IN ('CHO_DUYET', 'LOI') OR Loi IS NOT NULL) ORDER BY Ngay, Gio, Id`)
  ]);
  res.json({
    ghiDiem: program.ghiDiem, luc: program.ghiDiemLuc, boi: program.ghiDiemBoi, lyDo: program.ghiDiemLyDo, thu: program.ghiThu, nguongDuyet: program.nguongDuyet, hoanDiem: program.hoanDiem,
    khongBatDuoc: enableProblem(program, nowVn()),
    tong: Object.fromEntries(total.recordset.map(r => [r.TrangThai, { dong: r.n, diem: Number(r.diem) }])),
    dong: rows.recordset.map(r => ({ id: Number(r.Id), loai: r.Loai.trim(), soBill: r.TransNum, billGoc: r.BillGoc, maThe: r.CardId, ngay: r.Ngay, gio: r.Gio, diem: Number(r.Diem), trangThai: r.TrangThai, soLan: r.SoLan, loi: r.Loi }))
  });
}));

router.post('/:id/on', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  const problem = enableProblem(program, nowVn());
  if (problem) fail(problem);
  const thu = readTrial(req.body || {});
  const nguong = Number((req.body || {}).nguongDuyet ?? program.nguongDuyet);
  if (!Number.isInteger(nguong) || nguong < 0 || nguong > 1000000000) fail('Số điểm phải chờ duyệt phải là số tròn, không âm.');
  const job = await loadLoyaltyJob();
  if (!job) fail('Chưa tạo job tích điểm ở trang "Đồng bộ".');
  const { pool: srcPool } = await getConnection(job.DataSourceId);
  if (!await procedureReady(srcPool)) fail(`Chưa bật được: trên DSMART chưa có thủ tục ${PROCEDURE}, hoặc tài khoản đồng bộ chưa được cấp quyền chạy. Nhờ DBA chạy file SQL của bản này trước.`);
  // PhienBan: MKT vừa sửa trong lúc IT đang bấm thì không bật, để IT xem lại nội dung mới.
  const done = await pool.request().input('id', sql.Int, program.id).input('v', sql.Int, program.phienBan).input('boi', sql.NVarChar(50), req.admin.username).input('luc', sql.VarChar(16), nowVn())
    .input('thu', sql.NVarChar(300), thu ? JSON.stringify(thu) : null).input('nguong', sql.BigInt, nguong)
    .query("UPDATE dwh.LoyaltyPrograms SET GhiDiem = 1, GhiDiemLuc = CONVERT(DATETIME2(0), @luc, 120), GhiDiemBoi = @boi, GhiDiemLyDo = NULL, GhiThuJson = @thu, NguongDuyet = @nguong WHERE Id = @id AND PhienBan = @v AND HinhThuc = 'DIEM'");
  if (!done.rowsAffected[0]) fail('Chương trình vừa được sửa. Tải lại trang, xem nội dung mới rồi bật lại.');
  if (!job.IsActive && program.daMo) { await setJobActive(job, true); await rescheduleJob(job.Id); }
  await logAction(req, { module: MODULE, actionType: 'BAT_GHI_DIEM', targetObject: program.name, description: `Bật ghi điểm sang DSMART cho chương trình "${program.name}" (Id ${program.id}): ${trialText(thu)}, bill trên ${nguong} điểm phải duyệt` });
  res.json({ ok: true });
}));

router.post('/:id/off', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  await pool.request().input('id', sql.Int, program.id).input('ly', sql.NVarChar(300), `IT tắt (${req.admin.username})`).query('UPDATE dwh.LoyaltyPrograms SET GhiDiem = 0, GhiDiemLyDo = @ly WHERE Id = @id');
  await logAction(req, { module: MODULE, actionType: 'TAT_GHI_DIEM', targetObject: program.name, description: `Tắt ghi điểm sang DSMART cho chương trình "${program.name}" (Id ${program.id})` });
  res.json({ ok: true });
}));

// Duyệt bill nhiều điểm, đúng số điểm IT đang nhìn thấy: bill đổi điểm sau đó mà cao hơn thì phải duyệt lại.
router.post('/:id/approve', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  const { postId, diem } = req.body || {};
  const r = await pool.request().input('id', sql.BigInt, Number(postId) || 0).input('pid', sql.Int, program.id).input('diem', sql.BigInt, Number(diem) || 0).input('boi', sql.NVarChar(50), req.admin.username)
    .query("UPDATE dwh.LoyaltyPosts SET DuyetDiem = Diem, DuyetBoi = @boi, TrangThai = 'CHO' OUTPUT INSERTED.TransNum WHERE Id = @id AND ProgramId = @pid AND Diem = @diem AND TrangThai = 'CHO_DUYET'");
  if (!r.recordset.length) fail('Dòng này vừa thay đổi. Tải lại rồi duyệt lại.');
  await logAction(req, { module: MODULE, actionType: 'DUYET_GHI_DIEM', targetObject: program.name, description: `Duyệt ghi ${diem} điểm cho bill ${r.recordset[0].TransNum}, chương trình "${program.name}"` });
  res.json({ ok: true });
}));

// Cho ghi lại các dòng lỗi. An toàn: DSMART nhận ra mã ghi cũ nên không cộng lần 2.
router.post('/:id/retry', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  const r = await pool.request().input('id', sql.Int, program.id).query(`UPDATE dwh.LoyaltyPosts SET SoLan = 1, TrangThai = 'CHO' WHERE ProgramId = @id AND TrangThai = 'LOI' AND TrangThai <> '${DONE}'`);
  await logAction(req, { module: MODULE, actionType: 'GHI_LAI_DIEM', targetObject: program.name, description: `Cho ghi lại ${r.rowsAffected[0]} dòng lỗi của chương trình "${program.name}"` });
  res.json({ ok: true, count: r.rowsAffected[0] });
}));

// Thu lại toàn bộ điểm đã ghi. Phải gõ đúng tên chương trình.
router.post('/:id/reverse', handle(async (req, res) => {
  const { pool, program } = await loadOne(req);
  if (String((req.body || {}).xacNhan || '').trim() !== program.name) fail('Gõ đúng tên chương trình để xác nhận.');
  if (!program.ghiDiem) fail('Bật ghi điểm trước, vì thu lại cũng phải ghi vào DSMART.');
  await pool.request().input('id', sql.Int, program.id).query('UPDATE dwh.LoyaltyPrograms SET HoanDiem = 1 WHERE Id = @id AND GhiDiem = 1');
  await logAction(req, { module: MODULE, actionType: 'THU_LAI_DIEM', targetObject: program.name, description: `Thu lại toàn bộ điểm đã ghi vào DSMART của chương trình "${program.name}" (Id ${program.id})` });
  res.json({ ok: true });
}));

module.exports = router;
