// jobs/loyaltyPoints.js — Job "Tích điểm theo chương trình" (etl.SyncJobs.Type = 'loyalty', bản 15.0). Đọc sổ điểm từng bill của DSMART
// (CRDTRANS, TRANSHDR), chương trình tặng voucher thì đọc thêm bill không quẹt thẻ (lib/loyaltyRetailBills.js), tính điểm theo chương trình rồi ghi vào dwh.LoyaltyLedger. Tính xong mới ghi điểm sang DSMART cho chương trình IT đã bật (lib/loyaltyPost.js).
// Nghiệp vụ: bc-tich-diem.md mục 1. Cách tính: lib/loyaltyCalc.js.
const { sql, getPool } = require('../db');
const { getConnection } = require('../lib/dataSourcePool');
const { nowVn, loadPrograms, loadStoreLookup } = require('../lib/loyaltyStore');
const { LATE_DAYS, addDays, closeDay, lastMinute, statusOf, needsJob, canFinalize, earnRow, reversalRows, openAt } = require('../lib/loyaltyCalc');
const { attachCards } = require('../lib/loyaltyCards');
const { attachBalances, keepBalances } = require('../lib/loyaltyBalance');
const { READ_TIMEOUT_MS, fetchRetailBills, fetchCancelledRetail, mergeBills } = require('../lib/loyaltyRetailBills');
const posting = require('../lib/loyaltyPost');
const { logWarn } = require('../lib/systemLog');

const RECHECK_DAYS = LATE_DAYS; // đọc lại bill của chừng này ngày gần nhất, phòng bill sửa sau khi in hoặc về chậm
const ID_BATCH = 1000;
const INSERT_BATCH = 90; // 22 tham số 1 dòng, SQL Server nhận tối đa 2.100
// Nhiều bill cùng lúc biến khỏi sổ điểm là DSMART dọn dữ liệu chứ không phải khách huỷ.
const MISSING_MIN = 20;
const MISSING_RATE = 0.05;

const chunk = (arr, size) => Array.from({ length: Math.ceil(arr.length / size) }, (_, i) => arr.slice(i * size, (i + 1) * size));
const text = (v) => String(v ?? '').trim();
const vnMinute = (date) => new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

/** Bill bán (221) và trả hàng (222) có quẹt thẻ, kể cả bill đã huỷ (daHuy). NOLOCK: không giữ khoá làm chậm quầy thu ngân. */
async function fetchBills(srcPool, fromDay) {
  const result = await srcPool.request().input('from', sql.Date, fromDay).query(`
    SELECT RTRIM(c.TRANS_NUM) AS TransNum, c.TRANS_CODE AS Ma, RTRIM(c.CARD_ID) AS CardId, RTRIM(c.CUST_ID) AS CustId, RTRIM(c.STK_ID) AS StkId,
      CONVERT(CHAR(10), c.TRAN_DATE, 120) AS Ngay, LEFT(LTRIM(c.TRAN_TIME), 5) AS Gio, c.AMOUNT AS GiaTri, c.RFN_AMT AS Diem, h.STATUS AS TrangThai, h.REF AS Ref
    FROM dbo.CRDTRANS c WITH (NOLOCK)
    OUTER APPLY (SELECT TOP 1 STATUS, REF FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRANS_NUM = c.TRANS_NUM ORDER BY IDX) h
    WHERE c.TRAN_DATE >= @from AND c.TRANS_CODE IN ('221', '222') AND RTRIM(ISNULL(c.CARD_ID, '')) <> ''
    ORDER BY c.TRANS_NUM, c.IDX`);
  const bills = new Map();
  for (const r of result.recordset) {
    const laTra = text(r.Ma) === '222';
    // Bill trả luôn là số âm. Bill bán chỉ lấy phần điểm được tích: điểm khách tiêu nằm ở cột khác (RBT_AMT), không liên quan.
    const giaTri = laTra ? -Math.abs(Math.round(Number(r.GiaTri) || 0)) : Math.round(Number(r.GiaTri) || 0);
    const diemDsmart = laTra ? -Math.abs(Math.round(Number(r.Diem) || 0)) : Math.max(0, Math.round(Number(r.Diem) || 0));
    // 1 bill có 2 dòng trong sổ điểm: lấy dòng giá trị lớn nhất, cộng điểm DSMART đã tích của các dòng, để không bao giờ cộng thừa cho khách.
    const seen = bills.get(r.TransNum);
    if (seen) {
      seen.diemDsmart += diemDsmart;
      if (Math.abs(giaTri) > Math.abs(seen.giaTri)) seen.giaTri = giaTri;
      continue;
    }
    bills.set(r.TransNum, {
      transNum: r.TransNum, loai: laTra ? 'R' : 'T', cardId: r.CardId, custId: r.CustId || null, stkId: text(r.StkId),
      ngay: r.Ngay, gio: text(r.Gio).padEnd(5, '0').slice(0, 5), giaTri, diemDsmart,
      daHuy: text(r.TrangThai) === 'D',
      billGoc: text(r.Ref).replace(/^\d+-/, '') || null // REF của bill trả: "3098-002AK2212612005015"
    });
  }
  return bills;
}

async function fetchSourceState(srcPool) {
  const { recordset: [r] } = await srcPool.request().query(`
    SELECT CONVERT(CHAR(16), GETDATE(), 120) AS Luc, (SELECT CONVERT(CHAR(10), MIN(TRAN_DATE), 120) FROM dbo.CRDTRANS WITH (NOLOCK) WHERE TRANS_CODE = '221') AS TuNgay`);
  return { now: r.Luc, firstDay: r.TuNgay };
}

/** Bill bán đã huỷ (STATUS = 'D') còn trong tháng trên DSMART. */
async function fetchCancelled(srcPool, fromDay) {
  const result = await srcPool.request().input('from', sql.Date, fromDay)
    .query("SELECT RTRIM(TRANS_NUM) AS TransNum FROM dbo.TRANSHDR WITH (NOLOCK) WHERE TRAN_DATE >= @from AND TRANS_CODE = '221' AND STATUS = 'D' AND RTRIM(ISNULL(CARD_ID, '')) <> ''");
  return new Set(result.recordset.map(r => r.TransNum));
}

const LEDGER_COLUMNS = `Id, ProgramId, Loai, TransNum, BillGoc, CardId, CustId, StkId, MaDiem, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri, DieuKien, PhanTram,
  DiemChuongTrinh, DiemDsmart, DiemCongThem, TraHet, TrangThaiGhi, SoDuTruoc, DiemTieu, HinhThuc, VoucherTruoc, VoucherSau, MucVoucherJson`;

const numberOrNull = (v) => (v === null ? null : Number(v));
const fromLedger = (r) => ({
  hinhThuc: r.HinhThuc, voucherTruoc: numberOrNull(r.VoucherTruoc), voucherSau: numberOrNull(r.VoucherSau), mucVoucher: r.MucVoucherJson,
  id: Number(r.Id), programId: r.ProgramId, loai: r.Loai, transNum: r.TransNum, billGoc: r.BillGoc, cardId: r.CardId, custId: r.CustId, stkId: r.StkId, maDiem: r.MaDiem,
  ngay: r.Ngay, gio: r.Gio, giaTri: Number(r.GiaTri), dieuKien: r.DieuKien, phanTram: Number(r.PhanTram),
  diemChuongTrinh: Number(r.DiemChuongTrinh), diemDsmart: Number(r.DiemDsmart), diemCongThem: Number(r.DiemCongThem), traHet: !!r.TraHet, trangThaiGhi: r.TrangThaiGhi,
  soDuTruoc: numberOrNull(r.SoDuTruoc), diemTieu: numberOrNull(r.DiemTieu)
});

/** Sổ điểm của các chương trình đang xử lý. */
async function loadLedger(pool, programIds) {
  const rows = [];
  for (const id of programIds) {
    const result = await pool.request().input('id', sql.Int, id).query(`SELECT ${LEDGER_COLUMNS} FROM dwh.LoyaltyLedger WHERE ProgramId = @id`);
    rows.push(...result.recordset.map(fromLedger));
  }
  return rows;
}

/** Bill đã thuộc về chương trình khác cùng hình thức tặng, không nằm trong lượt này (đã đóng, tạm dừng): giữ nguyên, không chuyển sang chương trình mới. */
async function loadOwnedElsewhere(pool, programIds, fromDay, hinhThuc) {
  const skip = programIds.length ? `AND ProgramId NOT IN (${programIds.map(Number).join(', ')})` : '';
  const result = await pool.request().input('from', sql.Date, fromDay).input('ht', sql.VarChar(10), hinhThuc).query(`SELECT TransNum FROM dwh.LoyaltyLedger WHERE Loai = 'T' AND HinhThuc = @ht AND Ngay >= @from ${skip}`);
  return new Set(result.recordset.map(r => r.TransNum));
}

const FIELDS = ['programId', 'billGoc', 'cardId', 'custId', 'stkId', 'maDiem', 'ngay', 'gio', 'giaTri', 'dieuKien', 'phanTram', 'diemChuongTrinh', 'diemDsmart', 'diemCongThem', 'traHet', 'soDuTruoc', 'diemTieu', 'voucherTruoc', 'voucherSau', 'mucVoucher'];
const keyOf = (r) => `${r.hinhThuc}|${r.loai}|${r.transNum}`;
const sameRow = (a, b) => FIELDS.every(f => (a[f] ?? null) === (b[f] ?? null));

/**
 * Tính lại sổ điểm từ các bill vừa đọc, mỗi lần gọi cho các chương trình CÙNG hình thức tặng. Không đọc ghi CSDL. Trả { rows, warnings }: rows là TOÀN BỘ sổ điểm mới của các chương trình trong lượt này.
 * written: số bill đã ghi điểm vào DSMART. source: { now, firstDay, fromDay, bills, cancelled }; fromDay = đã đọc đủ bill từ ngày này.
 */
function computeLedger({ programs, ledger, ownedElsewhere, storeOf, source, written = new Set() }) {
  const { now, fromDay, firstDay, bills, cancelled } = source;
  const warnings = [];
  const byId = new Map(programs.map(p => [p.id, p]));
  const today = now.slice(0, 10);
  // DSMART16 chỉ giữ bill tháng này và không báo đã dọn tháng trước tới đâu: bill tháng trước không đọc thấy thì KHÔNG phải là bị huỷ.
  const monthStart = `${today.slice(0, 7)}-01`;
  const earning = programs.filter(p => !p.daChot && p.isActive && now >= openAt(p));

  const oldHuy = new Map(ledger.filter(r => r.loai === 'H').map(r => [r.transNum, r]));
  // Giữ mọi dòng cũ, bill nào lượt này đọc thấy thì tính lại ở vòng dưới. Bill DSMART16 không còn thì giữ cách tính cũ.
  const earns = new Map(ledger.filter(r => r.loai === 'T').map(r => [r.transNum, r]));

  for (const bill of bills.values()) {
    if (bill.loai !== 'T' || ownedElsewhere.has(bill.transNum)) continue;
    const current = earns.get(bill.transNum);
    if (current && written.has(bill.transNum)) continue; // điểm đã ghi vào DSMART: giữ nguyên dù chương trình hay bill sửa lại (quy tắc A15)
    if (current && !earning.some(p => p.id === current.programId)) continue; // chương trình đã chốt hoặc tạm dừng: giữ nguyên
    if (current && !storeOf(bill.stkId)) continue; // siêu thị vừa bị khoá hoặc bỏ khỏi trang Ánh xạ: điểm đã tích vẫn giữ
    const row = earnRow(earning, bill, storeOf(bill.stkId));
    if (row) earns.set(bill.transNum, row);
    else if (current) earns.delete(bill.transNum); // bill sửa lại, nay không đạt nữa
  }

  const huy = new Map(); // số bill -> { ngay, gio }
  const markCancelled = (r) => {
    const old = oldHuy.get(r.transNum);
    huy.set(r.transNum, old ? { ngay: old.ngay, gio: old.gio } : { ngay: today, gio: now.slice(11) });
  };
  const readable = (r) => r.ngay >= fromDay && r.ngay >= monthStart; // khoảng ngày mà lượt này chắc chắn đọc đủ
  const missing = [];
  let inWindow = 0;
  for (const r of earns.values()) {
    if (cancelled.has(r.transNum) || (bills.get(r.transNum) || {}).daHuy) { markCancelled(r); continue; }
    if (!readable(r) && !bills.has(r.transNum)) { if (oldHuy.has(r.transNum)) markCancelled(r); continue; } // ngoài khoảng đọc: giữ kết luận trước đó
    inWindow += 1;
    if (!bills.has(r.transNum)) missing.push(r);
  }
  const oldReturns = ledger.filter(r => r.loai === 'R');
  const missingReturns = oldReturns.filter(r => readable(r) && !bills.has(r.transNum));
  const newlyMissing = missing.filter(r => !oldHuy.has(r.transNum)).length + missingReturns.length;
  const massMissing = newlyMissing > Math.max(MISSING_MIN, (inWindow + oldReturns.filter(readable).length) * MISSING_RATE);
  if (massMissing) {
    warnings.push(`${newlyMissing} bill đã ghi điểm không còn trong sổ điểm DSMART từ ngày ${fromDay} (DSMART còn dữ liệu từ ${firstDay}). Nhiều bất thường nên giữ nguyên điểm các bill này.`);
    for (const r of missing) if (oldHuy.has(r.transNum)) markCancelled(r);
  } else {
    missing.forEach(markCancelled);
  }

  // Bill trả: gồm cả bill trả đã ghi từ trước mà lượt này không đọc tới được.
  const returnsOf = new Map();
  const addReturn = (goc, r) => { if (!returnsOf.has(goc)) returnsOf.set(goc, new Map()); returnsOf.get(goc).set(r.transNum, r); };
  for (const r of oldReturns) if (!bills.has(r.transNum) && (!readable(r) || massMissing)) addReturn(r.billGoc, r);
  const oldReturnOf = new Map(oldReturns.map(r => [r.transNum, r]));
  for (const b of bills.values()) {
    if (b.loai !== 'R' || b.daHuy || !(b.giaTri < 0)) continue;
    // Siêu thị vừa bị khoá, hoặc DSMART không còn dòng TRANSHDR của bill trả: dùng mã điểm, số bill gốc đã ghi lần trước.
    const old = oldReturnOf.get(b.transNum) || {};
    const goc = b.billGoc || old.billGoc;
    if (goc) addReturn(goc, { ...b, billGoc: goc, maDiem: old.maDiem });
  }

  const rows = [];
  for (const earn of earns.values()) {
    rows.push(earn);
    const returns = [...(returnsOf.get(earn.transNum) || new Map()).values()];
    const cancel = huy.get(earn.transNum);
    if (returns.length || cancel) rows.push(...reversalRows(earn, returns, cancel, storeOf, byId.get(earn.programId).soNgayTra));
  }
  return { rows, warnings };
}

function insertBatch(tx, rows) {
  const request = new sql.Request(tx);
  const values = rows.map((r, i) => {
    const p = (name, type, value) => { request.input(`${name}${i}`, type, value ?? null); return `@${name}${i}`; };
    return `(${[
      p('a', sql.Int, r.programId), p('b', sql.Char(1), r.loai), p('c', sql.VarChar(20), r.transNum), p('d', sql.VarChar(20), r.billGoc), p('e', sql.VarChar(20), r.cardId),
      p('f', sql.VarChar(20), r.custId), p('g', sql.VarChar(20), r.stkId), p('h', sql.NVarChar(20), r.maDiem), p('i', sql.Date, r.ngay), p('j', sql.VarChar(5), r.gio),
      p('k', sql.BigInt, r.giaTri), p('l', sql.Int, r.dieuKien), p('m', sql.Decimal(5, 2), r.phanTram), p('n', sql.BigInt, r.diemChuongTrinh),
      p('o', sql.BigInt, r.diemDsmart), p('q', sql.BigInt, r.diemCongThem), p('r', sql.Bit, r.traHet ? 1 : 0),
      p('s', sql.BigInt, r.soDuTruoc), p('t', sql.BigInt, r.diemTieu), p('u', sql.BigInt, r.voucherTruoc), p('v', sql.BigInt, r.voucherSau), p('w', sql.VarChar(2000), r.mucVoucher),
      ...(r.hinhThuc === 'VOUCHER' ? ["'VOUCHER'", "'KHONG_GHI'"] : ["'DIEM'", "'TINH_THU'"]) // voucher không bao giờ ghi sang DSMART (quy tắc A16)
    ].join(', ')})`;
  });
  return request.query(`INSERT INTO dwh.LoyaltyLedger (ProgramId, Loai, TransNum, BillGoc, CardId, CustId, StkId, MaDiem, Ngay, Gio, GiaTri, DieuKien, PhanTram,
    DiemChuongTrinh, DiemDsmart, DiemCongThem, TraHet, SoDuTruoc, DiemTieu, VoucherTruoc, VoucherSau, MucVoucherJson, HinhThuc, TrangThaiGhi) VALUES ${values.join(', ')}`);
}

/** Ghi phần thay đổi. Trả số dòng đã thêm, sửa, xoá. */
async function saveLedger(pool, oldRows, newRows, programs, finalized, startedAt) {
  const oldByKey = new Map(oldRows.map(r => [keyOf(r), r]));
  const newKeys = new Set(newRows.map(keyOf));
  const changed = newRows.filter(r => { const o = oldByKey.get(keyOf(r)); return !o || !sameRow(o, r); });
  const deleteIds = [...oldRows.filter(r => !newKeys.has(keyOf(r))), ...changed.map(r => oldByKey.get(keyOf(r))).filter(Boolean)].map(r => r.id);
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    // Chương trình vừa bị sửa hoặc xoá trong lúc job đang tính: bỏ lượt này, lượt sau tính theo nội dung mới.
    for (const p of programs) {
      const { recordset } = await new sql.Request(tx).input('id', sql.Int, p.id).input('v', sql.Int, p.phienBan)
        .query('SELECT Id FROM dwh.LoyaltyPrograms WITH (UPDLOCK, HOLDLOCK) WHERE Id = @id AND PhienBan = @v');
      if (!recordset.length) { await tx.rollback(); return null; }
    }
    for (const ids of chunk(deleteIds, ID_BATCH)) await new sql.Request(tx).query(`DELETE FROM dwh.LoyaltyLedger WHERE Id IN (${ids.map(Number).join(', ')})`);
    for (const rows of chunk(changed, INSERT_BATCH)) await insertBatch(tx, rows);
    for (const p of programs) {
      await new sql.Request(tx).input('id', sql.Int, p.id).input('v', sql.Int, p.phienBan).input('chot', sql.Bit, finalized.has(p.id) ? 1 : 0).input('docLuc', sql.DateTime2, startedAt).query(`
        UPDATE dwh.LoyaltyPrograms SET LastRunAt = @docLuc, LastError = NULL, DaDocMoiBill = CASE WHEN IsActive = 1 AND HinhThuc = 'VOUCHER' THEN 1 ELSE DaDocMoiBill END, PhienBanDaTinh = CASE WHEN IsActive = 1 THEN @v ELSE PhienBanDaTinh END, DaChot = CASE WHEN @chot = 1 THEN 1 ELSE DaChot END WHERE Id = @id`);
    }
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
  return changed.length + deleteIds.length - changed.filter(r => oldByKey.has(keyOf(r))).length;
}

/** Đọc bill từ ngày nào: đủ để không sót bill từ lượt chạy trước, và từ đầu chương trình nếu phải tính lại. fromStart: chương trình luôn phải đọc từ ngày bắt đầu. */
function readFrom(programs, source, fromStart = []) {
  const today = source.now.slice(0, 10);
  let from = addDays(today, -RECHECK_DAYS);
  for (const p of programs) {
    if ((p.isActive && p.phienBan !== p.phienBanDaTinh) || !p.lastRunAt || fromStart.includes(p)) { if (p.tuNgay < from) from = p.tuNgay; continue; }
    const last = addDays(vnMinute(p.lastRunAt).slice(0, 10), -1);
    if (last < from) from = last;
  }
  return source.firstDay && from < source.firstDay ? source.firstDay : from;
}

async function saveError(pool, ids, err) {
  await pool.request().input('e', sql.NVarChar(1000), String(err.message || err).slice(0, 1000)).query(`UPDATE dwh.LoyaltyPrograms SET LastError = @e WHERE Id IN (${ids.map(Number).join(', ')})`).catch(() => {});
}

/** Số bill mà điểm tích đã ghi, hoặc đã gọi DSMART ghi. */
async function loadWrittenBills(pool, programIds) {
  if (!programIds.length) return new Set();
  const { recordset } = await pool.request().query(`SELECT TransNum FROM dwh.LoyaltyPosts WHERE Loai = 'T' AND (TrangThai = '${posting.DONE}' OR SoLan > 0) AND ProgramId IN (${programIds.map(Number).join(', ')})`);
  return new Set(recordset.map(r => r.TransNum));
}

/** Ghi điểm sang DSMART cho các chương trình IT đã bật. Lỗi ở đây không làm hỏng phần tính điểm. Trả câu tóm tắt. */
async function postPoints(job, pool) {
  const now = nowVn();
  const programs = (await loadPrograms(pool)).filter(p => p.ghiDiem);
  if (!programs.length) return '';
  const deadline = Date.now() + posting.RUN_LIMIT_MS;
  const parts = [];
  for (const p of programs) {
    try {
      const posts = await posting.loadPosts(pool, p.id);
      if (posting.canPost(p, now)) {
        const { pool: srcPool } = await getConnection(job.DataSourceId);
        if (!await posting.procedureReady(srcPool)) throw new Error(`DSMART chưa có thủ tục ${posting.PROCEDURE}, hoặc tài khoản đồng bộ chưa được cấp quyền chạy.`);
        await posting.savePlan(pool, posting.planPosts(p, await loadLedger(pool, [p.id]), posts), posts);
        const r = await posting.writePosts(pool, srcPool, p.id, deadline);
        parts.push(`${p.name}: ghi ${r.ghi} dòng vào DSMART${r.loi ? `, ${r.loi} dòng lỗi` : ''}${r.dung ? ', dừng giữa chừng vì vừa bị tắt' : ''}`);
      }
      const waiting = (await posting.loadPosts(pool, p.id)).some(x => x.trangThai !== posting.DONE);
      if (posting.isFinished(p, now, waiting)) {
        await pool.request().input('id', sql.Int, p.id).query("UPDATE dwh.LoyaltyPrograms SET GhiDiem = 0, GhiDiemLyDo = N'Chương trình đã đóng và đã ghi xong' WHERE Id = @id AND GhiDiem = 1");
      }
    } catch (err) {
      parts.push(`${p.name}: chưa ghi được, ${err.message}`);
      logWarn(`⚠️  [${job.Name}] Ghi điểm chương trình "${p.name}" sang DSMART lỗi: ${err.message}`);
    }
  }
  return parts.join('; ');
}

async function runLoyaltyJob(job) {
  const result = await calculatePoints(job);
  const ghi = await postPoints(job, await getPool('DWH'));
  return ghi ? { ...result, message: `${result.message} ${ghi}.` } : result;
}

async function calculatePoints(job) {
  const startedAt = new Date(); // LastRunAt là giờ BẮT ĐẦU đọc bill, báo cáo ghi "Số liệu cập nhật đến" giờ này
  const pool = await getPool('DWH');
  const now0 = nowVn();
  let programs = (await loadPrograms(pool)).filter(p => needsJob(p, now0));
  if (!programs.length) return { rowCount: 0, message: 'Không có chương trình tích điểm nào đang mở hoặc đang chờ bill trả.' };
  let ids = programs.map(p => p.id);
  try {
    await attachCards(pool, programs);
    const { pool: srcPool } = await getConnection(job.DataSourceId);
    const state = await fetchSourceState(srcPool);
    if (!state.firstDay) throw new Error('Sổ điểm CRDTRANS trên DSMART đang trống, chưa tính được.');
    let ledger = await loadLedger(pool, ids);
    const coVoucher = programs.some(p => p.hinhThuc === 'VOUCHER');
    const fromDay = readFrom(programs, state, programs.filter(p => p.hinhThuc === 'VOUCHER' && p.isActive && !p.daChot && !p.daDocMoiBill));
    const [bills, cancelled, storeLookup] = await Promise.all([fetchBills(srcPool, fromDay), fetchCancelled(srcPool, state.firstDay), loadStoreLookup()]);
    let retail = bills;
    let cancelledRetail = cancelled;
    try {
      if (coVoucher) {
        const { pool: slowPool } = await getConnection(job.DataSourceId, { requestTimeout: READ_TIMEOUT_MS });
        cancelledRetail = await fetchCancelledRetail(slowPool, state.firstDay);
        retail = mergeBills(bills, await fetchRetailBills(slowPool, fromDay, state.now.slice(0, 10)));
      }
    } catch (err) { // không đọc được bill không quẹt thẻ thì chỉ chương trình voucher dừng lượt này, tích điểm vẫn tính tiếp
      const others = programs.filter(p => p.hinhThuc !== 'VOUCHER');
      if (!others.length) throw err;
      await saveError(pool, programs.filter(p => p.hinhThuc === 'VOUCHER').map(p => p.id), err);
      logWarn(`⚠️  [${job.Name}] Chưa đọc được bill bán lẻ trên DSMART (bảng STRANS, TRANSHDR), chương trình tặng voucher chưa tính ở lượt này: ${err.message}`);
      programs = others;
      ids = programs.map(p => p.id);
      ledger = ledger.filter(r => ids.includes(r.programId));
    }
    if (!storeLookup.size) throw new Error('Trang "Ánh xạ Điểm - STK_ID" chưa có siêu thị nào, chưa tính được.');
    const warnings = [];
    // Tích điểm và voucher tính riêng, không giành bill của nhau: 1 bill được hưởng cả 2 (người dùng chốt 28/12/2026).
    const written = await loadWrittenBills(pool, ids);
    const compute = async (hinhThuc) => {
      const own = programs.filter(p => p.hinhThuc === hinhThuc);
      if (!own.length) return [];
      const result = computeLedger({
        programs: own, ledger: ledger.filter(r => r.hinhThuc === hinhThuc), ownedElsewhere: await loadOwnedElsewhere(pool, ids, fromDay, hinhThuc),
        storeOf: (stk) => storeLookup.get(stk), written: hinhThuc === 'DIEM' ? written : new Set(), source: { ...state, fromDay, ...(hinhThuc === 'VOUCHER' ? { bills: retail, cancelled: cancelledRetail } : { bills, cancelled }) }
      });
      warnings.push(...result.warnings);
      return result.rows;
    };
    const computed = await compute('DIEM');
    const vouchers = await compute('VOUCHER');
    let rows = keepBalances(computed, ledger);
    try {
      rows = await attachBalances(srcPool, computed, ledger, state.firstDay, state.now.slice(0, 10), (cards) => posting.postedByCard(pool, cards));
    } catch (err) { // chỉ thiếu 3 cột số dư trên báo cáo, điểm vẫn phải tính tiếp
      warnings.push(`Chưa đọc được số dư thẻ trên DSMART (bảng CRD_INFO, CRDTRANS), lượt sau đọc lại: ${err.message}`);
    }
    warnings.forEach(w => logWarn(`⚠️  [${job.Name}] ${w}`));
    const finalized = new Set(programs.filter(p => !p.daChot && statusOf(p, state.now) === 'DONG' && canFinalize(p, state.now)).map(p => p.id));
    const late = programs.filter(p => finalized.has(p.id) && closeDay(p) < state.firstDay && (!p.lastRunAt || vnMinute(p.lastRunAt) < lastMinute(p)));
    if (late.length) logWarn(`⚠️  [${job.Name}] ${late.map(p => p.name).join(', ')}: DSMART chỉ còn bill từ ${state.firstDay}, bill cuối cùng của chương trình có thể thiếu.`);
    const saved = await saveLedger(pool, ledger, [...rows, ...vouchers], programs, finalized, startedAt);
    if (saved === null) return { rowCount: 0, message: 'Có chương trình vừa được sửa trong lúc tính, lượt sau tính lại.' };
    return { rowCount: saved, message: `${programs.length} chương trình, đọc ${retail.size} bill từ ${fromDay}, ghi ${saved} dòng sổ điểm.` };
  } catch (err) {
    await saveError(pool, ids, err);
    throw err;
  }
}

module.exports = { runLoyaltyJob, computeLedger, fetchBills, fetchSourceState, readFrom };
