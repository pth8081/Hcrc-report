// routes/admin/loyaltyPrograms.js — Trang "Chương trình tích điểm" (bản 15.0): khai chương trình cho "Báo cáo tích điểm" (bc-tich-diem.md).
// Pool DWH_PROMO_IMPORTER như các trang chiến dịch khác. Chỉ trả số tổng, không trả thông tin khách hàng.
const express = require('express');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const { logAction } = require('../../lib/auditLog');
const { getConnection } = require('../../lib/dataSourcePool');
const { rescheduleJob } = require('../../jobs/scheduler');
const { fetchBills, fetchSourceState } = require('../../jobs/loyaltyPoints');
const { nowVn, loadPrograms, loadProgram, loadStoreLookup, loadLoyaltyJob, switchLoyaltyJob } = require('../../lib/loyaltyStore');
const {
  DEFAULT_RETURN_DAYS, MAX_RETURN_DAYS, addDays, closeDay, earnRow, isIsoDate, lastMinute, needsJob, normalizeConditions, normalizeDsmartPercent, percentOf, statusOf, storeInScope
} = require('../../lib/loyaltyCalc');

const POOL = 'DWH_PROMO_IMPORTER';
const MODULE = 'Chương trình tích điểm';
const PREVIEW_DAYS = 7;
const SCOPES = new Set(['ALL', 'MART', 'MINIMART', 'STORES']);
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

const router = express.Router();
router.use(requireAdminAuth);
router.use(requireMenuEdit('loyalty-programs'));

const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) { if (err.isInvalidInput) res.status(400).json({ error: err.message }); else next(err); }
};
const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';

async function listStores() {
  const byDiem = new Map();
  for (const s of (await loadStoreLookup()).values()) {
    if (String(s.loaiChuoi || '').trim().toUpperCase() !== 'KHO') byDiem.set(s.maDiem, { maDiem: s.maDiem, tenSieuThi: s.tenSieuThi || `${s.maDiem} (chưa khai tên)`, loaiChuoi: s.loaiChuoi || '' });
  }
  return [...byDiem.values()].sort((a, b) => a.maDiem.localeCompare(b.maDiem));
}

/** Phần quyết định bill nào được bao nhiêu điểm. */
async function readRules(body, old) {
  const dieuKien = normalizeConditions(body.dieuKien);
  const phanTramDsmart = normalizeDsmartPercent(body.phanTramDsmart, dieuKien);
  const phamVi = String(body.phamVi || 'ALL').toUpperCase();
  if (!SCOPES.has(phamVi)) fail('Phạm vi siêu thị không hợp lệ.');
  let maDiems = [];
  if (phamVi === 'STORES') {
    maDiems = [...new Set((Array.isArray(body.maDiems) ? body.maDiems : []).map(v => String(v).trim()).filter(Boolean))].sort();
    if (!maDiems.length) fail('Chưa chọn siêu thị nào.');
    const known = new Set((await listStores()).map(s => s.maDiem));
    const unknown = maDiems.filter(m => !known.has(m) && !(old && old.maDiems.has(m))); // siêu thị đã chọn từ trước mà nay bị khoá thì vẫn lưu được
    if (unknown.length) fail(`Mã điểm không có ở trang "Ánh xạ Điểm - STK_ID" hoặc là Kho: ${unknown.join(', ')}.`);
  }
  let diemToiDa = null;
  if (!isBlank(body.diemToiDa)) {
    diemToiDa = Number(body.diemToiDa);
    if (!Number.isInteger(diemToiDa) || diemToiDa <= 0 || diemToiDa > 2000000000) fail('Điểm tối đa 1 bill phải là số tròn lớn hơn 0. Không giới hạn thì để trống.');
  }
  return { dieuKien, phanTramDsmart, phamVi, maDiems, diemToiDa };
}

async function readProgram(body, old) {
  const name = String(body.name || '').trim();
  if (!name) fail('Chưa nhập tên chương trình.');
  if (name.length > 200) fail('Tên chương trình tối đa 200 ký tự.');
  if (!isIsoDate(body.tuNgay) || !isIsoDate(body.denNgay)) fail('Chưa chọn đủ từ ngày và đến ngày.');
  if (body.tuNgay > body.denNgay) fail('Từ ngày phải trước hoặc bằng đến ngày.');
  const emails = String(body.emails || '').split(/[,;\s]+/).filter(Boolean);
  if (!emails.length) fail('Chưa nhập email người quản lý.');
  const wrong = emails.filter(e => !EMAIL_RE.test(e));
  if (wrong.length) fail(`Email không đúng: ${wrong.join(', ')}.`);
  if (emails.join(', ').length > 1000) fail('Danh sách email quá dài.');
  const soNgayTra = isBlank(body.soNgayTra) ? DEFAULT_RETURN_DAYS : Number(body.soNgayTra);
  if (!Number.isInteger(soNgayTra) || soNgayTra < 0 || soNgayTra > MAX_RETURN_DAYS) fail(`Số ngày cho trả hàng phải là số tròn từ 0 đến ${MAX_RETURN_DAYS}.`);
  return { name, tuNgay: body.tuNgay, denNgay: body.denNgay, emails: emails.join(', '), soNgayTra, ...(await readRules(body, old)) };
}

function bindProgram(request, p) {
  return request
    .input('name', sql.NVarChar(200), p.name).input('tuNgay', sql.Date, p.tuNgay).input('denNgay', sql.Date, p.denNgay)
    .input('phamVi', sql.VarChar(10), p.phamVi).input('maDiemList', sql.NVarChar(sql.MAX), p.phamVi === 'STORES' ? [...p.maDiems].join(',') : null)
    .input('dieuKien', sql.NVarChar(sql.MAX), JSON.stringify(p.dieuKien)).input('diemToiDa', sql.Int, p.diemToiDa)
    .input('phanTramDsmart', sql.Decimal(5, 2), p.phanTramDsmart)
    .input('emails', sql.NVarChar(1000), p.emails).input('soNgayTra', sql.Int, p.soNgayTra);
}
const INSERT_SQL = `INSERT INTO dwh.LoyaltyPrograms (Name, StartDate, EndDate, PhamVi, MaDiemList, DieuKienJson, PhanTramDsmart, DiemToiDa, Emails, SoNgayTra, IsActive, CreatedBy)
  OUTPUT INSERTED.Id VALUES (@name, @tuNgay, @denNgay, @phamVi, @maDiemList, @dieuKien, @phanTramDsmart, @diemToiDa, @emails, @soNgayTra, @isActive, @createdBy)`;

/** Bật hoặc tắt job ngay, không đợi tới phút sau. Lỗi thì lịch mỗi phút ở server.js tự làm lại. */
async function refreshJob() {
  try {
    if (await switchLoyaltyJob()) await rescheduleJob((await loadLoyaltyJob()).Id);
  } catch (err) { console.error('⛔ Lỗi bật/tắt job tích điểm:', err.message); }
}

const rulesText = (p) => `${p.dieuKien.map(c => `từ ${c.tu}${c.den === null ? ' trở lên' : ` đến dưới ${c.den}`}: ${c.phanTram}%`).join('; ')}, DSMART tự tích ${p.phanTramDsmart === null ? 'theo từng bill' : `${p.phanTramDsmart}%`}`;
const rulesKey = (p) => JSON.stringify([p.dieuKien, p.phamVi, p.phamVi === 'STORES' ? [...p.maDiems].sort() : [], p.diemToiDa || null, p.phanTramDsmart, p.tuNgay]);

router.get('/', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const now = nowVn();
  const [programs, stats, job] = await Promise.all([
    loadPrograms(pool),
    pool.request().query("SELECT ProgramId, SUM(CASE WHEN Loai = 'T' THEN 1 ELSE 0 END) AS SoBill, SUM(CASE WHEN Loai <> 'T' THEN 1 ELSE 0 END) AS SoTra, SUM(DiemChuongTrinh) AS Diem, SUM(DiemCongThem) AS CongThem FROM dwh.LoyaltyLedger GROUP BY ProgramId"),
    loadLoyaltyJob()
  ]);
  const byId = new Map(stats.recordset.map(r => [r.ProgramId, r]));
  res.json({
    job: job ? { name: job.Name, isActive: !!job.IsActive } : null,
    jobNeeded: programs.some(p => needsJob(p, now)),
    programs: programs.map((p) => {
      const s = byId.get(p.id) || {};
      const status = statusOf(p, now);
      return {
        id: p.id, name: p.name, tuNgay: p.tuNgay, denNgay: p.denNgay, phamVi: p.phamVi, maDiems: [...p.maDiems], dieuKien: p.dieuKien, phanTramDsmart: p.phanTramDsmart, diemToiDa: p.diemToiDa,
        emails: p.emails, soNgayTra: p.soNgayTra, daMo: p.daMo, status, ketThucSom: p.ketThucLuc,
        traDenNgay: status === 'DONG' ? addDays(closeDay(p), p.soNgayTra) : null, dangTheoDoiTra: status === 'DONG' && now.slice(0, 10) <= addDays(closeDay(p), p.soNgayTra),
        soBill: Number(s.SoBill || 0), soTra: Number(s.SoTra || 0), diem: Number(s.Diem || 0), congThem: Number(s.CongThem || 0),
        lastRunAt: p.lastRunAt, lastError: p.lastError
      };
    })
  });
}));

router.get('/stores', handle(async (req, res) => { res.json(await listStores()); }));

// Tính thử trên bill thật 7 ngày gần nhất, không lưu, không ghi DSMART.
router.post('/preview', handle(async (req, res) => {
  const rules = await readRules(req.body || {});
  const job = await loadLoyaltyJob();
  if (!job) fail('Chưa tạo job tích điểm. Chạy script seedLoyaltyPointsJob.js trên máy chủ ETL trước.');
  const { pool: srcPool } = await getConnection(job.DataSourceId);
  const state = await fetchSourceState(srcPool);
  if (!state.firstDay) fail('Sổ điểm trên DSMART đang trống, chưa tính thử được.');
  const today = state.now.slice(0, 10);
  const wanted = addDays(today, 1 - PREVIEW_DAYS);
  const from = wanted < state.firstDay ? state.firstDay : wanted;
  const program = { id: 0, tuNgay: addDays(from, -1), denNgay: addDays(today, 1), ketThucLuc: null, phamVi: rules.phamVi, maDiems: new Set(rules.maDiems), dieuKien: rules.dieuKien, phanTramDsmart: rules.phanTramDsmart, diemToiDa: rules.diemToiDa };
  const [bills, stores] = await Promise.all([fetchBills(srcPool, from), loadStoreLookup()]);
  const byCondition = rules.dieuKien.map((c, i) => ({ ...c, dieuKien: i + 1, soBill: 0, giaTri: 0, diem: 0, congThem: 0 }));
  let tongBill = 0;
  let chamTran = 0;
  const dsmart = { soBill: 0, giaTri: 0, diem: 0, lech: 0 }; // DSMART thật sự tích bao nhiêu %, để đối chiếu số đã khai
  for (const bill of bills.values()) {
    if (bill.loai !== 'T' || bill.daHuy) continue;
    tongBill += 1;
    const store = stores.get(bill.stkId);
    if (bill.giaTri > 0 && storeInScope(program, store)) {
      dsmart.soBill += 1; dsmart.giaTri += bill.giaTri; dsmart.diem += bill.diemDsmart;
      if (rules.phanTramDsmart !== null && Math.abs(bill.diemDsmart - percentOf(bill.giaTri, rules.phanTramDsmart)) > 1) dsmart.lech += 1;
    }
    const row = earnRow([program], bill, store);
    if (!row) continue;
    const c = byCondition[row.dieuKien - 1];
    c.soBill += 1; c.giaTri += row.giaTri; c.diem += row.diemChuongTrinh; c.congThem += row.diemCongThem;
    if (rules.diemToiDa && percentOf(row.giaTri, row.phanTram) > rules.diemToiDa) chamTran += 1;
  }
  res.json({
    from, to: today, tongBill, chamTran, byCondition,
    dsmart: { khai: rules.phanTramDsmart, thucTe: dsmart.giaTri ? Math.round((dsmart.diem / dsmart.giaTri) * 10000) / 100 : null, soBill: dsmart.soBill, billLech: dsmart.lech }
  });
}));

router.post('/', handle(async (req, res) => {
  const p = await readProgram(req.body || {});
  if (p.denNgay < nowVn().slice(0, 10)) fail('Đến ngày đã qua. Chương trình chỉ tích điểm từ nay trở đi.');
  if (p.tuNgay < nowVn().slice(0, 10)) fail('Từ ngày đã qua. Chọn từ hôm nay trở đi.');
  const pool = await getPool(POOL);
  const result = await bindProgram(pool.request(), p).input('isActive', sql.Bit, 1).input('createdBy', sql.NVarChar(50), req.admin.username).query(INSERT_SQL);
  const id = result.recordset[0].Id;
  await logAction(req, { module: MODULE, actionType: 'TAO_CT_TICH_DIEM', targetObject: p.name, description: `Tạo chương trình tích điểm "${p.name}" (Id ${id}), ${p.tuNgay} đến ${p.denNgay}, ${rulesText(p)}` });
  await refreshJob();
  res.status(201).json({ id });
}));

async function loadOr404(req, res, pool) {
  const program = await loadProgram(pool, Number(req.params.id) || 0);
  if (!program) res.status(404).json({ error: 'Không tìm thấy chương trình' });
  return program;
}

router.put('/:id', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const old = await loadOr404(req, res, pool);
  if (!old) return;
  const p = await readProgram(req.body || {}, old);
  const now = nowVn();
  const today = now.slice(0, 10);
  const changed = rulesKey(old) !== rulesKey(p);
  const closed = statusOf(old, now) === 'DONG';
  if (closed && (changed || old.denNgay !== p.denNgay || old.soNgayTra !== p.soNgayTra)) {
    fail('Chương trình đã đóng, chỉ sửa được tên và email. Muốn chạy tiếp thì bấm "Nhân bản" để tạo chương trình mới.');
  }
  if (!closed && p.denNgay < today) fail('Đến ngày đã qua. Muốn dừng ngay thì bấm "Kết thúc chương trình".');
  if (changed && old.daMo) {
    if (old.tuNgay !== p.tuNgay) fail('Chương trình đã bắt đầu, không đổi được từ ngày.');
    // DSMART16 chỉ giữ bill tháng này: sửa điều kiện giữa chừng thì bill tháng trước không tính lại được.
    if (old.tuNgay < `${today.slice(0, 7)}-01`) fail('Chương trình đã có bill từ tháng trước, không đổi được điều kiện, siêu thị, điểm tối đa vì không tính lại được bill cũ. Bấm "Kết thúc chương trình" rồi "Nhân bản" để chạy điều kiện mới.');
  }
  if (changed && !old.daMo && p.tuNgay < today) fail('Từ ngày đã qua. Chọn từ hôm nay trở đi.');
  await bindProgram(pool.request().input('id', sql.Int, old.id).input('bump', sql.Int, changed || old.denNgay !== p.denNgay || old.soNgayTra !== p.soNgayTra ? 1 : 0), p).query(`
    UPDATE dwh.LoyaltyPrograms SET Name = @name, StartDate = @tuNgay, EndDate = @denNgay, PhamVi = @phamVi, MaDiemList = @maDiemList, DieuKienJson = @dieuKien,
      PhanTramDsmart = @phanTramDsmart, DiemToiDa = @diemToiDa, Emails = @emails, SoNgayTra = @soNgayTra, PhienBan = PhienBan + @bump WHERE Id = @id`);
  await logAction(req, { module: MODULE, actionType: 'SUA_CT_TICH_DIEM', targetObject: p.name, description: `Sửa chương trình tích điểm "${p.name}" (Id ${old.id}), ${p.tuNgay} đến ${p.denNgay}, ${rulesText(p)}` });
  await refreshJob();
  res.json({ ok: true, recalculated: changed && old.daMo });
}));

// Tạm dừng và chạy tiếp. Chạy tiếp thì tính bù cả bill trong lúc tạm dừng.
router.put('/:id/active', handle(async (req, res) => {
  const { isActive } = req.body || {};
  if (typeof isActive !== 'boolean') fail('Thiếu isActive (true/false)');
  const pool = await getPool(POOL);
  const p = await loadOr404(req, res, pool);
  if (!p) return;
  if (statusOf(p, nowVn()) === 'DONG') fail('Chương trình đã đóng, không mở lại được. Bấm "Nhân bản" để tạo chương trình mới.');
  if (isActive && !p.daMo && p.tuNgay < nowVn().slice(0, 10)) fail('Từ ngày đã qua. Bấm "Sửa" để chọn lại ngày trước khi cho chạy.');
  await pool.request().input('id', sql.Int, p.id).input('on', sql.Bit, isActive ? 1 : 0).query('UPDATE dwh.LoyaltyPrograms SET IsActive = @on, PhienBan = PhienBan + 1 WHERE Id = @id AND IsActive <> @on');
  await logAction(req, { module: MODULE, actionType: isActive ? 'CHAY_TIEP_CT_TICH_DIEM' : 'TAM_DUNG_CT_TICH_DIEM', targetObject: p.name, description: `${isActive ? 'Chạy tiếp' : 'Tạm dừng'} chương trình tích điểm "${p.name}" (Id ${p.id})` });
  await refreshJob();
  res.json({ ok: true });
}));

// Kết thúc ngay: từ phút này không tích điểm nữa, không mở lại được. Bill trả vẫn được trừ điểm trong số ngày đã khai.
router.post('/:id/end', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadOr404(req, res, pool);
  if (!p) return;
  const now = nowVn();
  if (statusOf(p, now) === 'DONG') fail('Chương trình đã đóng rồi.');
  if (!p.daMo) fail('Chương trình chưa bắt đầu. Bấm "Xoá" nếu không dùng nữa.');
  await pool.request().input('id', sql.Int, p.id).input('luc', sql.VarChar(16), now)
    .query('UPDATE dwh.LoyaltyPrograms SET KetThucLuc = CONVERT(DATETIME2(0), @luc, 120), PhienBan = PhienBan + 1 WHERE Id = @id AND KetThucLuc IS NULL');
  await logAction(req, { module: MODULE, actionType: 'KET_THUC_CT_TICH_DIEM', targetObject: p.name, description: `Kết thúc sớm chương trình tích điểm "${p.name}" (Id ${p.id}) lúc ${now}` });
  await refreshJob();
  res.json({ ok: true, luc: lastMinute({ ...p, ketThucLuc: now }) });
}));

router.post('/:id/duplicate', handle(async (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) fail('Thiếu tên chương trình mới');
  const pool = await getPool(POOL);
  const p = await loadOr404(req, res, pool);
  if (!p) return;
  // Bản sao ở trạng thái tạm dừng, để sửa ngày và điều kiện trước khi cho chạy.
  const result = await bindProgram(pool.request(), { ...p, name: name.slice(0, 200) }).input('isActive', sql.Bit, 0).input('createdBy', sql.NVarChar(50), req.admin.username).query(INSERT_SQL);
  const id = result.recordset[0].Id;
  await logAction(req, { module: MODULE, actionType: 'NHAN_BAN_CT_TICH_DIEM', targetObject: name, description: `Nhân bản chương trình tích điểm "${name}" (Id ${id}) từ Id ${p.id}, đang tạm dừng` });
  res.status(201).json({ id });
}));

router.delete('/:id', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadOr404(req, res, pool);
  if (!p) return;
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const q = (text) => new sql.Request(tx).input('id', sql.Int, p.id).query(text);
    await q('SELECT Id FROM dwh.LoyaltyPrograms WITH (UPDLOCK, HOLDLOCK) WHERE Id = @id');
    const written = await q("SELECT COUNT(*) AS n FROM dwh.LoyaltyLedger WHERE ProgramId = @id AND TrangThaiGhi <> 'TINH_THU'");
    if (written.recordset[0].n) fail('Chương trình đã ghi điểm vào DSMART, không xoá được. Bấm "Kết thúc chương trình" nếu muốn dừng.');
    await q('DELETE FROM dwh.LoyaltyLedger WHERE ProgramId = @id');
    await q('DELETE FROM dwh.LoyaltyPrograms WHERE Id = @id');
    // Bill của chương trình vừa xoá có thể đạt điều kiện của chương trình khác chạy cùng lúc: cho tính lại từ đầu.
    await new sql.Request(tx).input('tu', sql.Date, p.tuNgay).input('den', sql.Date, closeDay(p))
      .query('UPDATE dwh.LoyaltyPrograms SET PhienBan = PhienBan + 1 WHERE DaMo = 1 AND DaChot = 0 AND StartDate <= @den AND EndDate >= @tu');
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
  await logAction(req, { module: MODULE, actionType: 'XOA_CT_TICH_DIEM', targetObject: p.name, description: `Xoá chương trình tích điểm "${p.name}" (Id ${p.id}) và sổ điểm tính thử của chương trình` });
  await refreshJob();
  res.json({ ok: true });
}));

module.exports = router;
