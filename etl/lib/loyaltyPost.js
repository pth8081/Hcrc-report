// lib/loyaltyPost.js — Ghi điểm chương trình sang DSMART (bản 17.9, quy tắc A15, bc-tich-diem.md mục 1.11). Mọi lệnh cộng, trừ đi qua ĐÚNG 1 thủ tục trên DSMART16 (PROCEDURE).
// Mỗi lần ghi có mã riêng (MaGhi): gọi lại cùng mã thì thủ tục không cộng lần 2, chỉ trả số điểm đã ghi. Chương trình tặng voucher không bao giờ vào đây (quy tắc A16).
const { sql } = require('../db');
const { addDays, closeDay, isVoucher, needsJob, statusOf } = require('./loyaltyCalc');

const PROCEDURE = 'dbo.HCRC_GhiDiemChuongTrinh';
const MAX_TRIES = 10; // tự thử lại chừng này lượt rồi mới báo "Ghi lỗi"
const LATE_ENABLE_DAYS = 30; // chương trình đã đóng: IT còn bật ghi được trong chừng này ngày
const DEFAULT_APPROVE_OVER = 1000000; // bill được cộng quá số này phải chờ IT duyệt
const RUN_LIMIT_MS = 3 * 60 * 1000; // 1 lượt ghi tối đa chừng này, còn lại để lượt sau
const DONE = 'DA_GHI';

const lastWriteDay = (p) => addDays(closeDay(p), Math.max(LATE_ENABLE_DAYS, p.soNgayTra + 2));

/** Chương trình này đang được phép ghi sang DSMART không. */
function canPost(p, now) {
  return !isVoucher(p) && p.ghiDiem && p.isActive && p.daMo && ['CHAY', 'DONG'].includes(statusOf(p, now)) && now.slice(0, 10) <= lastWriteDay(p);
}

/** Vì sao IT chưa bật ghi được, hoặc null. */
function enableProblem(p, now) {
  if (isVoucher(p)) return 'Chương trình tặng voucher không bao giờ ghi sang DSMART.';
  const status = statusOf(p, now);
  if (status === 'DUNG') return 'Chương trình đang tạm dừng. MKT bấm "Chạy tiếp" trước, rồi IT mới bật ghi điểm được.';
  if (status === 'DONG' && now.slice(0, 10) > lastWriteDay(p)) return `Chương trình đã đóng quá ${LATE_ENABLE_DAYS} ngày, không ghi điểm được nữa.`;
  return null;
}

/** Hết việc để ghi: đã đóng, qua hạn trả hàng và không còn dòng nào chờ. */
const isFinished = (p, now, waiting) => now.slice(0, 10) > lastWriteDay(p) || (statusOf(p, now) === 'DONG' && !needsJob(p, now) && !waiting);

const inTrial = (thu, earn) => !thu || ((!thu.cardId || thu.cardId === earn.cardId) && (!thu.maDiem || thu.maDiem === earn.maDiem) && (!thu.ngay || thu.ngay === earn.ngay));
const maGhi = (post) => `${post.loai}${post.lan}-${post.transNum}`;

/**
 * Các dòng cần ghi của 1 chương trình. Không đọc ghi CSDL. rows: sổ điểm đã tính; posts: các dòng ghi đã có.
 * Trả về TOÀN BỘ dòng chưa ghi xong; dòng đã ghi không bao giờ đổi, lệch thì thêm dòng điều chỉnh (loai 'D').
 */
function planPosts(program, rows, posts) {
  const billOf = (r) => (r.loai === 'T' ? r.transNum : r.billGoc);
  const groups = new Map();
  const groupOf = (bill) => { if (!groups.has(bill)) groups.set(bill, { rows: [], posts: [] }); return groups.get(bill); };
  for (const r of rows) if (r.hinhThuc !== 'VOUCHER') groupOf(billOf(r)).rows.push(r);
  for (const p of posts) groupOf(p.billGoc).posts.push(p);

  const plan = [];
  for (const [bill, g] of groups) {
    const done = g.posts.filter(p => p.trangThai === DONE);
    const waiting = new Map(g.posts.filter(p => p.trangThai !== DONE).map(p => [maGhi(p), p]));
    const earn = g.rows.find(r => r.loai === 'T');
    const wanted = program.hoanDiem || !earn ? 0 : g.rows.reduce((sum, r) => sum + r.diemCongThem, 0);
    const started = done.some(p => p.loai === 'T') || (waiting.get(`T1-${bill}`) || {}).soLan > 0; // đã gọi DSMART: có thể đã cộng dù chưa nhận được trả lời
    if (!started && (wanted <= 0 || !inTrial(program.ghiThu, earn))) continue; // huỷ, trả hết trước khi ghi thì không ghi gì

    let written = done.reduce((sum, p) => sum + p.diem, 0);
    const add = (post) => {
      const old = waiting.get(maGhi(post)) || {};
      const canDuyet = post.diem > program.nguongDuyet && !(old.duyetDiem >= post.diem);
      const trangThai = canDuyet ? 'CHO_DUYET' : (old.soLan || 0) >= MAX_TRIES ? 'LOI' : 'CHO';
      plan.push({ ...post, programId: program.id, billGoc: bill, soLan: old.soLan || 0, loi: old.loi || null, duyetDiem: old.duyetDiem ?? null, trangThai });
      written += post.diem;
    };
    const has = (loai, transNum) => done.some(p => p.loai === loai && p.transNum === transNum);
    if (!program.hoanDiem || started) {
      const order = [...g.rows].sort((a, b) => (a.loai === 'T' ? -1 : b.loai === 'T' ? 1 : `${a.ngay}${a.gio}${a.transNum}`.localeCompare(`${b.ngay}${b.gio}${b.transNum}`)));
      for (const r of order) {
        if (!r.diemCongThem || has(r.loai, r.transNum) || (program.hoanDiem && r.loai !== 'T')) continue;
        add({ loai: r.loai, lan: 1, transNum: r.transNum, cardId: r.cardId, stkId: r.stkId, ngay: r.ngay, gio: r.gio, diem: r.diemCongThem });
      }
    }
    if (written !== wanted) {
      const base = earn || done.find(p => p.loai === 'T') || g.posts[0];
      const lan = 1 + Math.max(0, ...done.filter(p => p.loai === 'D').map(p => p.lan));
      add({ loai: 'D', lan, transNum: bill, cardId: base.cardId, stkId: base.stkId, ngay: base.ngay, gio: base.gio, diem: wanted - written });
    }
  }
  return plan;
}

const POST_COLUMNS = 'Id, ProgramId, Loai, Lan, TransNum, BillGoc, CardId, StkId, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, Diem, TrangThai, SoLan, Loi, DuyetDiem';
async function loadPosts(pool, programId) {
  const { recordset } = await pool.request().input('id', sql.Int, programId).query(`SELECT ${POST_COLUMNS} FROM dwh.LoyaltyPosts WHERE ProgramId = @id`);
  return recordset.map(r => ({
    id: Number(r.Id), programId: r.ProgramId, loai: r.Loai.trim(), lan: r.Lan, transNum: r.TransNum, billGoc: r.BillGoc, cardId: r.CardId, stkId: r.StkId, ngay: r.Ngay, gio: r.Gio,
    diem: Number(r.Diem), trangThai: r.TrangThai, soLan: r.SoLan, loi: r.Loi, duyetDiem: r.DuyetDiem === null ? null : Number(r.DuyetDiem)
  }));
}

/** Lưu các dòng chờ ghi. Dòng đã ghi không bị đụng tới; dòng chờ không còn cần thì xoá, trừ dòng đã từng gọi DSMART. */
async function savePlan(pool, plan, posts) {
  const old = new Map(posts.filter(p => p.trangThai !== DONE).map(p => [maGhi(p), p]));
  for (const p of plan) {
    const before = old.get(maGhi(p));
    old.delete(maGhi(p));
    if (before && before.diem === p.diem && before.trangThai === p.trangThai && before.cardId === p.cardId) continue;
    await pool.request().input('pid', sql.Int, p.programId).input('loai', sql.Char(1), p.loai).input('lan', sql.Int, p.lan).input('bill', sql.VarChar(20), p.transNum).input('goc', sql.VarChar(20), p.billGoc)
      .input('the', sql.VarChar(20), p.cardId).input('stk', sql.VarChar(20), p.stkId).input('ngay', sql.Date, p.ngay).input('gio', sql.VarChar(5), p.gio).input('diem', sql.BigInt, p.diem).input('tt', sql.VarChar(10), p.trangThai).query(`
        UPDATE dwh.LoyaltyPosts SET Diem = @diem, TrangThai = @tt, CardId = @the, StkId = @stk WHERE TransNum = @bill AND Loai = @loai AND Lan = @lan AND ProgramId = @pid AND TrangThai <> '${DONE}';
        IF @@ROWCOUNT = 0 AND NOT EXISTS (SELECT 1 FROM dwh.LoyaltyPosts WHERE TransNum = @bill AND Loai = @loai AND Lan = @lan)
          INSERT INTO dwh.LoyaltyPosts (ProgramId, Loai, Lan, TransNum, BillGoc, CardId, StkId, Ngay, Gio, Diem, TrangThai) VALUES (@pid, @loai, @lan, @bill, @goc, @the, @stk, @ngay, @gio, @diem, @tt)`);
  }
  for (const p of old.values()) if (!p.soLan) await pool.request().input('id', sql.BigInt, p.id).query(`DELETE FROM dwh.LoyaltyPosts WHERE Id = @id AND SoLan = 0 AND TrangThai <> '${DONE}'`);
}

/** Thẻ -> tổng điểm chương trình đã ghi vào DSMART. */
async function postedByCard(pool, cardIds) {
  if (!cardIds.length) return new Map();
  const request = pool.request();
  const names = cardIds.map((c, i) => { request.input(`c${i}`, sql.VarChar(20), c); return `@c${i}`; });
  const { recordset } = await request.query(`SELECT CardId, SUM(Diem) AS Diem FROM dwh.LoyaltyPosts WHERE TrangThai = '${DONE}' AND CardId IN (${names.join(', ')}) GROUP BY CardId`);
  return new Map(recordset.map(r => [r.CardId, Number(r.Diem)]));
}

async function procedureReady(srcPool) {
  const { recordset: [r] } = await srcPool.request().input('ten', sql.NVarChar(200), PROCEDURE).query("SELECT CASE WHEN OBJECT_ID(@ten, 'P') IS NULL THEN 0 ELSE ISNULL(HAS_PERMS_BY_NAME(@ten, 'OBJECT', 'EXECUTE'), 0) END AS ok");
  return r.ok === 1;
}

/** Gọi DSMART ghi 1 dòng. Trả số điểm DSMART đã ghi cho mã này (có thể từ lần gọi trước). */
async function callDsmart(srcPool, p) {
  const { recordset } = await srcPool.request().input('MaGhi', sql.VarChar(40), maGhi(p)).input('CardId', sql.VarChar(20), p.cardId).input('Diem', sql.Decimal(18, 0), p.diem)
    .input('TransNum', sql.VarChar(20), p.transNum).input('BillGoc', sql.VarChar(20), p.billGoc).input('StkId', sql.VarChar(20), p.stkId).input('Ngay', sql.Date, p.ngay).input('Gio', sql.VarChar(5), p.gio)
    .execute(PROCEDURE);
  const row = recordset && recordset[0];
  if (!row || row.DiemDaGhi === null || row.DiemDaGhi === undefined) throw new Error('Thủ tục trên DSMART không trả số điểm đã ghi.');
  return Number(row.DiemDaGhi);
}

/**
 * Ghi các dòng đang chờ của 1 chương trình, dòng tích trước, dòng trừ sau. Trước mỗi lần ghi hỏi lại chương trình còn được ghi không, nên bấm Tạm dừng là dừng ngay.
 * Trả { ghi, loi, dung }.
 */
async function writePosts(pool, srcPool, programId, deadline) {
  const RANK = { T: 0, R: 1, H: 2, D: 3 };
  const list = (await loadPosts(pool, programId)).filter(p => p.trangThai === 'CHO' && p.soLan < MAX_TRIES)
    .sort((a, b) => `${a.ngay}${a.gio}${a.billGoc}`.localeCompare(`${b.ngay}${b.gio}${b.billGoc}`) || RANK[a.loai] - RANK[b.loai]);
  const result = { ghi: 0, loi: 0, dung: false };
  const blocked = new Set((await pool.request().input('id', sql.Int, programId).query(`SELECT BillGoc FROM dwh.LoyaltyPosts WHERE ProgramId = @id AND Loai = 'T' AND (TrangThai IN ('CHO_DUYET', 'LOI') OR SoLan >= ${MAX_TRIES} AND TrangThai <> '${DONE}')`)).recordset.map(r => r.BillGoc));
  for (const p of list) {
    if (Date.now() > deadline) break;
    if (blocked.has(p.billGoc)) continue; // điểm tích chưa ghi được thì chưa trừ
    const claim = await pool.request().input('id', sql.BigInt, p.id).input('pid', sql.Int, programId).query(`
      UPDATE dwh.LoyaltyPosts SET SoLan = SoLan + 1, ThuLuc = SYSUTCDATETIME() WHERE Id = @id AND TrangThai = 'CHO'
        AND EXISTS (SELECT 1 FROM dwh.LoyaltyPrograms WHERE Id = @pid AND GhiDiem = 1 AND IsActive = 1 AND HinhThuc = 'DIEM')`);
    if (!claim.rowsAffected[0]) { result.dung = true; break; }
    try {
      const diem = await callDsmart(srcPool, p);
      await pool.request().input('id', sql.BigInt, p.id).input('diem', sql.BigInt, diem).query(`UPDATE dwh.LoyaltyPosts SET TrangThai = '${DONE}', Diem = @diem, GhiLuc = SYSUTCDATETIME(), Loi = NULL WHERE Id = @id`);
      result.ghi += 1;
    } catch (err) {
      blocked.add(p.billGoc);
      result.loi += 1;
      await pool.request().input('id', sql.BigInt, p.id).input('e', sql.NVarChar(500), String(err.message || err).slice(0, 500))
        .query(`UPDATE dwh.LoyaltyPosts SET Loi = @e, TrangThai = CASE WHEN SoLan >= ${MAX_TRIES} THEN 'LOI' ELSE 'CHO' END WHERE Id = @id AND TrangThai <> '${DONE}'`);
    }
  }
  return result;
}

module.exports = { PROCEDURE, MAX_TRIES, LATE_ENABLE_DAYS, DEFAULT_APPROVE_OVER, RUN_LIMIT_MS, DONE, lastWriteDay, canPost, enableProblem, isFinished, maGhi, planPosts, loadPosts, savePlan, postedByCard, procedureReady, writePosts };
