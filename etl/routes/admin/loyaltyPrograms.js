// routes/admin/loyaltyPrograms.js — Trang "Chương trình tích điểm" (bản 15.0): khai chương trình cho "Chương trình tặng voucher - tích điểm khách hàng" (bc-tich-diem.md).
// Pool DWH_PROMO_IMPORTER như các trang chiến dịch khác. Danh sách chương trình chỉ có số tổng; tên khách chỉ hiện ở danh sách thẻ của từng chương trình.
const express = require('express');
const multer = require('multer');
const { sql, getPool } = require('../../db');
const { requireAdminAuth } = require('../../lib/adminAuth');
const { requireMenuEdit } = require('../../lib/adminPermissions');
const { logAction } = require('../../lib/auditLog');
const { rescheduleJob } = require('../../jobs/scheduler');
const { previewMonth } = require('../../lib/loyaltyPreview');
const { nowVn, loadPrograms, loadProgram, loadStoreLookup, loadLoyaltyJob, switchLoyaltyJob } = require('../../lib/loyaltyStore');
const cardList = require('../../lib/loyaltyCards');
const { planImport, duplicateChecker, askReplaceConfirm, wantsReplaceAll, replaceBlockedByErrors, planSummary, planText, makeKey } = require('../../lib/importPlan');
const { hasZipSignature } = require('../../lib/fileSignature');
const { sendXlsx } = require('../../lib/xlsxResponse');
const { getConnection } = require('../../lib/dataSourcePool');
const { logWarn } = require('../../lib/systemLog');
const {
  DEFAULT_RETURN_DAYS, MAX_RETURN_DAYS, DEFAULT_PICKUP_MINUTES, MAX_PICKUP_MINUTES, normalizeVoucherRanges, addDays, closeDay, isIsoDate, isVoucher, lastMinute, needsJob, normalizeConditions, normalizeDsmartPercent, statusOf
} = require('../../lib/loyaltyCalc');

const POOL = 'DWH_PROMO_IMPORTER';
const MODULE = 'Chương trình tích điểm';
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
  const hinhThuc = body.hinhThuc || 'DIEM';
  if (!['DIEM', 'VOUCHER'].includes(hinhThuc)) fail('Hình thức tặng không hợp lệ.');
  const voucher = isVoucher({ hinhThuc }); // chương trình voucher không dùng % DSMART và điểm tối đa
  const dieuKien = normalizeConditions(body.dieuKien, hinhThuc);
  const phanTramDsmart = voucher ? null : normalizeDsmartPercent(body.phanTramDsmart, dieuKien);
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
  if (!voucher && !isBlank(body.diemToiDa)) {
    diemToiDa = Number(body.diemToiDa);
    if (!Number.isInteger(diemToiDa) || diemToiDa <= 0 || diemToiDa > 2000000000) fail('Điểm tối đa 1 bill phải là số tròn lớn hơn 0. Không giới hạn thì để trống.');
  }
  return { hinhThuc, dieuKien, phanTramDsmart, phamVi, maDiems, diemToiDa, theoDanhSach: body.theoDanhSach === true };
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
  const rules = await readRules(body, old);
  const soPhutNhan = !isVoucher(rules) || isBlank(body.soPhutNhan) ? DEFAULT_PICKUP_MINUTES : Number(body.soPhutNhan);
  if (!Number.isInteger(soPhutNhan) || soPhutNhan < 1 || soPhutNhan > MAX_PICKUP_MINUTES) fail(`Số phút khách được nhận voucher phải là số tròn từ 1 đến ${MAX_PICKUP_MINUTES.toLocaleString('vi-VN')} (7 ngày).`);
  const daiVoucher = isVoucher(rules) ? normalizeVoucherRanges(body.daiVoucher) : [];
  const doiSoatTuNgay = isVoucher(rules) && !isBlank(body.doiSoatTuNgay) ? body.doiSoatTuNgay : null;
  if (doiSoatTuNgay !== null && !isIsoDate(doiSoatTuNgay)) fail('Ngày bắt đầu đối soát không hợp lệ.');
  if (doiSoatTuNgay !== null && doiSoatTuNgay > body.denNgay && doiSoatTuNgay > nowVn().slice(0, 10)) fail('Ngày bắt đầu đối soát phải nằm trong thời gian chương trình.');
  return { name, tuNgay: body.tuNgay, denNgay: body.denNgay, emails: emails.join(', '), soNgayTra, soPhutNhan, daiVoucher, batBuocBill: isVoucher(rules) && body.batBuocBill === true, doiSoatTuNgay, ...rules };
}

function bindProgram(request, p) {
  return request
    .input('name', sql.NVarChar(200), p.name).input('tuNgay', sql.Date, p.tuNgay).input('denNgay', sql.Date, p.denNgay)
    .input('phamVi', sql.VarChar(10), p.phamVi).input('maDiemList', sql.NVarChar(sql.MAX), p.phamVi === 'STORES' ? [...p.maDiems].join(',') : null)
    .input('dieuKien', sql.NVarChar(sql.MAX), JSON.stringify(p.dieuKien)).input('diemToiDa', sql.Int, p.diemToiDa)
    .input('phanTramDsmart', sql.Decimal(5, 2), p.phanTramDsmart).input('theoDanhSach', sql.Bit, p.theoDanhSach ? 1 : 0)
    .input('hinhThuc', sql.VarChar(10), p.hinhThuc).input('emails', sql.NVarChar(1000), p.emails).input('soNgayTra', sql.Int, p.soNgayTra)
    .input('soPhutNhan', sql.Int, p.soPhutNhan).input('batBuocBill', sql.Bit, p.batBuocBill ? 1 : 0).input('daiVoucher', sql.NVarChar(sql.MAX), p.daiVoucher.length ? JSON.stringify(p.daiVoucher) : null).input('doiSoatTu', sql.Date, p.doiSoatTuNgay);
}
const INSERT_SQL = `INSERT INTO dwh.LoyaltyPrograms (Name, StartDate, EndDate, PhamVi, MaDiemList, DieuKienJson, PhanTramDsmart, DiemToiDa, Emails, SoNgayTra, SoPhutNhan, BatBuocBill, DaiVoucherJson, DoiSoatTuNgay, TheoDanhSach, HinhThuc, IsActive, CreatedBy)
  OUTPUT INSERTED.Id VALUES (@name, @tuNgay, @denNgay, @phamVi, @maDiemList, @dieuKien, @phanTramDsmart, @diemToiDa, @emails, @soNgayTra, @soPhutNhan, @batBuocBill, @daiVoucher, @doiSoatTu, @theoDanhSach, @hinhThuc, @isActive, @createdBy)`;

/** Bật hoặc tắt job ngay, không đợi tới phút sau. Lỗi thì lịch mỗi phút ở server.js tự làm lại. */
async function refreshJob() {
  try {
    if (await switchLoyaltyJob()) await rescheduleJob((await loadLoyaltyJob()).Id);
  } catch (err) { console.error('⛔ Lỗi bật/tắt job tích điểm:', err.message); }
}

const rulesText = (p) => `${p.dieuKien.map(c => `từ ${c.tu}${c.den === null ? ' trở lên' : ` đến dưới ${c.den}`}: ${isVoucher(p) ? `voucher ${c.menhGia} đồng` : `${c.phanTram}%`}`).join('; ')}${isVoucher(p) ? `, tặng voucher, không đồng bộ DSMART, dải mã: ${p.daiVoucher.map(d => `${d.tu} - ${d.den}`).join('; ') || 'chưa khai'}` : `, DSMART tự tích ${p.phanTramDsmart === null ? 'theo từng bill' : `${p.phanTramDsmart}%`}`}${p.theoDanhSach ? ', chỉ áp dụng danh sách thẻ' : ''}`;
const rulesKey = (p) => JSON.stringify([p.dieuKien, p.phamVi, p.phamVi === 'STORES' ? [...p.maDiems].sort() : [], p.diemToiDa || null, p.phanTramDsmart, p.tuNgay, p.theoDanhSach, p.hinhThuc]);

router.get('/', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const now = nowVn();
  const [programs, stats, job, cards, posts] = await Promise.all([
    loadPrograms(pool),
    pool.request().query("SELECT ProgramId, SUM(CASE WHEN Loai = 'T' THEN 1 ELSE 0 END) AS SoBill, SUM(CASE WHEN Loai <> 'T' THEN 1 ELSE 0 END) AS SoTra, SUM(DiemChuongTrinh) AS Diem, SUM(DiemCongThem) AS CongThem, SUM(VoucherSau - VoucherTruoc) AS TienVoucher, SUM(CASE WHEN VoucherSau > 0 THEN 1 ELSE 0 END - CASE WHEN VoucherTruoc > 0 THEN 1 ELSE 0 END) AS SoVoucher FROM dwh.LoyaltyLedger GROUP BY ProgramId"),
    loadLoyaltyJob(),
    pool.request().query('SELECT ProgramId, COUNT(*) AS n FROM dwh.LoyaltyProgramCards WHERE DenNgay IS NULL GROUP BY ProgramId'),
    pool.request().query('SELECT ProgramId, TrangThai, COUNT(*) AS n, SUM(Diem) AS diem FROM dwh.LoyaltyPosts GROUP BY ProgramId, TrangThai')
  ]);
  const posted = new Map();
  for (const r of posts.recordset) posted.set(r.ProgramId, { ...posted.get(r.ProgramId), [r.TrangThai]: { dong: r.n, diem: Number(r.diem) } });
  const cardCount = new Map(cards.recordset.map(r => [r.ProgramId, r.n]));
  const byId = new Map(stats.recordset.map(r => [r.ProgramId, r]));
  res.json({
    job: job ? { name: job.Name, isActive: !!job.IsActive } : null,
    jobNeeded: programs.some(p => needsJob(p, now)),
    programs: programs.map((p) => {
      const s = byId.get(p.id) || {};
      const status = statusOf(p, now);
      return {
        id: p.id, name: p.name, hinhThuc: p.hinhThuc, tuNgay: p.tuNgay, denNgay: p.denNgay, phamVi: p.phamVi, maDiems: [...p.maDiems], dieuKien: p.dieuKien, phanTramDsmart: p.phanTramDsmart, diemToiDa: p.diemToiDa,
        theoDanhSach: p.theoDanhSach, soThe: cardCount.get(p.id) || 0,
        emails: p.emails, soNgayTra: p.soNgayTra, soPhutNhan: p.soPhutNhan, batBuocBill: p.batBuocBill, daiVoucher: p.daiVoucher, doiSoatTuNgay: p.doiSoatTuNgay || '', daMo: p.daMo, status, ketThucSom: p.ketThucLuc,
        traDenNgay: status === 'DONG' ? addDays(closeDay(p), p.soNgayTra) : null, dangTheoDoiTra: status === 'DONG' && now.slice(0, 10) <= addDays(closeDay(p), p.soNgayTra),
        soBill: Number(s.SoBill || 0), soTra: Number(s.SoTra || 0), diem: Number(s.Diem || 0), congThem: Number(s.CongThem || 0), tienVoucher: Number(s.TienVoucher || 0), soVoucher: Number(s.SoVoucher || 0),
        lastRunAt: p.lastRunAt, lastError: p.lastError,
        ghiDiem: p.ghiDiem, ghiDiemLuc: p.ghiDiemLuc, ghiDiemBoi: p.ghiDiemBoi, ghiDiemLyDo: p.ghiDiemLyDo, ghiThu: p.ghiThu, hoanDiem: p.hoanDiem, ghiSo: posted.get(p.id) || {}
      };
    })
  });
}));

router.get('/stores', handle(async (req, res) => { res.json(await listStores()); }));

// Tính thử trên bill thật trong 1 tháng của dải ngày người dùng chọn. Không lưu, không ghi DSMART.
router.post('/preview', handle(async (req, res) => {
  const body = req.body || {};
  const rules = await readRules(body);
  if (rules.theoDanhSach) {
    const saved = body.id ? await loadProgram(await getPool(POOL), Number(body.id) || 0) : null;
    if (!saved || !saved.theoDanhSach) fail('Lưu chương trình và thêm thẻ vào danh sách trước, rồi mới tính thử được.');
    rules.programId = saved.id;
  }
  res.json(await previewMonth({ rules, body, now: nowVn(), job: await loadLoyaltyJob(), poolName: POOL }));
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

/** Phần khai phát voucher ở quầy đã đổi, ghi vào nhật ký: đổi các ô này làm đổi số nghi vấn trên báo cáo. */
function counterText(old, p) {
  const text = (x) => `dải mã ${x.daiVoucher.map(r => `${r.tu}-${r.den}`).join('; ') || 'chưa khai'}, nhận trong ${x.soPhutNhan} phút, đối soát từ ${x.doiSoatTuNgay || 'đầu chương trình'}, ${x.batBuocBill ? 'bắt buộc' : 'không bắt buộc'} số bill`;
  return isVoucher(p) && text(old) !== text(p) ? `. Phát voucher: ${text(old)} -> ${text(p)}` : '';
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
    fail(`Chương trình đã đóng, chỉ sửa được tên, email${isVoucher(old) ? ' và phần "Phát voucher ở quầy thu ngân"' : ''}. Muốn chạy tiếp thì bấm "Nhân bản" để tạo chương trình mới.`);
  }
  if (!closed && p.denNgay < today) fail('Đến ngày đã qua. Muốn dừng ngay thì bấm "Kết thúc chương trình".');
  if (changed && old.daMo) {
    if (old.theoDanhSach !== p.theoDanhSach) fail('Chương trình đã bắt đầu, không đổi được "Khách áp dụng" vì sẽ mất điểm đã tính của các ngày trước. Bấm "Kết thúc chương trình" rồi "Nhân bản" để tạo chương trình mới.');
    if (old.hinhThuc !== p.hinhThuc) fail('Chương trình đã bắt đầu, không đổi được "Hình thức tặng". Bấm "Kết thúc chương trình" rồi "Nhân bản" để tạo chương trình mới.');
    if (old.tuNgay !== p.tuNgay) fail('Chương trình đã bắt đầu, không đổi được từ ngày.');
    // DSMART16 chỉ giữ bill tháng này: sửa điều kiện giữa chừng thì bill tháng trước không tính lại được.
    if (old.tuNgay < `${today.slice(0, 7)}-01`) fail('Chương trình đã có bill từ tháng trước, không đổi được điều kiện, siêu thị, điểm tối đa vì không tính lại được bill cũ. Bấm "Kết thúc chương trình" rồi "Nhân bản" để chạy điều kiện mới.');
  }
  if (changed && !old.daMo && p.tuNgay < today) fail('Từ ngày đã qua. Chọn từ hôm nay trở đi.');
  if (p.theoDanhSach && p.phanTramDsmart !== null && p.phanTramDsmart !== old.phanTramDsmart) {
    const low = (await cardList.listCards(pool, old.id)).find(c => c.phanTram !== null && c.phanTram <= p.phanTramDsmart);
    if (low) fail(`Thẻ ${low.maThe} trong danh sách có % riêng ${low.phanTram}%, phải lớn hơn % DSMART đang tự tích (${p.phanTramDsmart}%).`);
  }
  await bindProgram(pool.request().input('id', sql.Int, old.id).input('bump', sql.Int, changed || old.denNgay !== p.denNgay || old.soNgayTra !== p.soNgayTra ? 1 : 0), p).query(`
    UPDATE dwh.LoyaltyPrograms SET Name = @name, StartDate = @tuNgay, EndDate = @denNgay, PhamVi = @phamVi, MaDiemList = @maDiemList, DieuKienJson = @dieuKien,
      PhanTramDsmart = @phanTramDsmart, DiemToiDa = @diemToiDa, Emails = @emails, SoNgayTra = @soNgayTra, SoPhutNhan = @soPhutNhan, BatBuocBill = @batBuocBill, DaiVoucherJson = @daiVoucher, DoiSoatTuNgay = @doiSoatTu, TheoDanhSach = @theoDanhSach, HinhThuc = @hinhThuc, PhienBan = PhienBan + @bump, GhiDiem = CASE WHEN @bump = 1 THEN 0 ELSE GhiDiem END, GhiDiemLyDo = CASE WHEN @bump = 1 AND GhiDiem = 1 THEN N'MKT sửa khai báo chương trình' ELSE GhiDiemLyDo END WHERE Id = @id`);
  await logAction(req, { module: MODULE, actionType: 'SUA_CT_TICH_DIEM', targetObject: p.name, description: `Sửa chương trình tích điểm "${p.name}" (Id ${old.id}), ${p.tuNgay} đến ${p.denNgay}, ${rulesText(p)}${counterText(old, p)}` });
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
  await pool.request().input('id', sql.Int, p.id).input('on', sql.Bit, isActive ? 1 : 0).query("UPDATE dwh.LoyaltyPrograms SET IsActive = @on, PhienBan = PhienBan + 1, GhiDiem = 0, GhiDiemLyDo = CASE WHEN GhiDiem = 1 THEN N'MKT tạm dừng chương trình' ELSE GhiDiemLyDo END WHERE Id = @id AND IsActive <> @on");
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
  const tx = new sql.Transaction(pool);
  await tx.begin();
  let id;
  try {
    const result = await bindProgram(new sql.Request(tx), { ...p, name: name.slice(0, 200), doiSoatTuNgay: null }).input('isActive', sql.Bit, 0).input('createdBy', sql.NVarChar(50), req.admin.username).query(INSERT_SQL);
    id = result.recordset[0].Id;
    await new sql.Request(tx).input('id', sql.Int, id).input('src', sql.Int, p.id)
      .query('INSERT INTO dwh.LoyaltyProgramCards (ProgramId, CardId, PhanTram, MenhGia) SELECT @id, CardId, PhanTram, MenhGia FROM dwh.LoyaltyProgramCards WHERE ProgramId = @src AND DenNgay IS NULL');
    await tx.commit();
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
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
    const written = await q("SELECT COUNT(*) AS n FROM dwh.LoyaltyPosts WHERE ProgramId = @id AND (TrangThai = 'DA_GHI' OR SoLan > 0)");
    if (written.recordset[0].n) fail('Chương trình đã ghi điểm vào DSMART, không xoá được. Bấm "Kết thúc chương trình" nếu muốn dừng.');
    await q('DELETE FROM dwh.LoyaltyPosts WHERE ProgramId = @id');
    await q('DELETE FROM dwh.LoyaltyLedger WHERE ProgramId = @id');
    await q('DELETE FROM dwh.LoyaltyProgramCards WHERE ProgramId = @id');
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

// ---- Danh sách thẻ của chương trình (bản 15.4) ----
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => { const ok = /\.xlsx$/i.test(file.originalname); cb(ok ? null : new Error('Chỉ nhận file .xlsx'), ok); }
});
const MAX_SHOWN_CARDS = 200;

async function loadListProgram(req, res, pool, { editing = true } = {}) {
  const p = await loadOr404(req, res, pool);
  if (!p) return null;
  if (!p.theoDanhSach) fail('Chương trình này áp dụng cho tất cả thẻ. Ở ô "Khách áp dụng" chọn "Chỉ các thẻ trong danh sách" rồi lưu chương trình trước.');
  if (editing && statusOf(p, nowVn()) === 'DONG') fail('Chương trình đã đóng, không sửa danh sách thẻ được. Bấm "Nhân bản" để tạo chương trình mới, danh sách thẻ được chép theo.');
  return p;
}

/** Thay đổi có hiệu lực từ ngày nào; null = từ đầu chương trình. DSMART chỉ giữ bill tháng này nên không lùi quá ngày 1. */
function effectiveDay(p, tinhTu) {
  if (!p.daMo) return null;
  const today = nowVn().slice(0, 10);
  if (tinhTu !== 'start') return today;
  const monthStart = `${today.slice(0, 7)}-01`;
  return p.tuNgay >= monthStart ? null : monthStart;
}

const CONFLICT = 'Chương trình vừa được sửa ở nơi khác. Tải lại trang rồi làm lại.';
const dayText = (from) => (from ? `từ ngày ${from.split('-').reverse().join('/')}` : 'từ đầu chương trình');

/** Bỏ các mã thẻ không có trên DSMART. Không đọc được DSMART thì vẫn nhận, chỉ ghi chú. */
async function checkOnDsmart(rows, rowErrors, notes) {
  try {
    const job = await loadLoyaltyJob();
    if (!job) throw new Error('chưa tạo job tích điểm');
    const { pool } = await getConnection(job.DataSourceId);
    const unknown = new Set(await cardList.findUnknownCards(pool, rows.map(r => r.maThe)));
    rows.filter(r => unknown.has(r.maThe)).forEach(r => rowErrors.push(`${r.rowNumber ? `Dòng ${r.rowNumber}: ` : ''}thẻ ${r.maThe} không có trên DSMART`));
    return rows.filter(r => !unknown.has(r.maThe));
  } catch (err) {
    logWarn(`⚠️  [Tích điểm] Chưa kiểm tra được mã thẻ trên DSMART (bảng CSCARD): ${err.message}`);
    notes.push('Chưa kiểm tra được mã thẻ trên DSMART, nên thẻ gõ sai (nếu có) vẫn nằm trong danh sách. Quản trị xem lỗi ở trang "Log".');
    return rows;
  }
}

router.get('/cards/template', handle(async (req, res) => { sendXlsx(res, await cardList.buildCardsTemplate({ hinhThuc: req.query.hinhThuc }), 'mau-danh-sach-the.xlsx'); }));

router.get('/:id/cards', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool, { editing: false });
  if (!p) return;
  const all = await cardList.listCards(pool, p.id);
  const keyword = String(req.query.q || '').trim().toUpperCase();
  const found = keyword ? all.filter(c => c.maThe.toUpperCase().includes(keyword)) : all;
  const rows = found.slice(0, MAX_SHOWN_CARDS);
  const names = new Map();
  if (rows.length) {
    const request = pool.request();
    const list = rows.map((r, i) => { request.input(`c${i}`, sql.VarChar(100), r.maThe); return `@c${i}`; });
    const { recordset } = await request.query(`SELECT EntityCode, JSON_VALUE(Dimensions, '$.TenKhachHang') AS Ten FROM dwh.ReportFacts WHERE Domain = 'the_khach_hang' AND EntityCode IN (${list.join(', ')}) ORDER BY SyncedAt`);
    recordset.forEach(r => names.set(String(r.EntityCode).trim().toUpperCase(), r.Ten));
  }
  res.json({ total: all.length, found: found.length, rows: rows.map(r => ({ ...r, tenKhachHang: names.get(r.maThe.toUpperCase()) || '' })) });
}));

router.get('/:id/cards/export', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool, { editing: false });
  if (p) sendXlsx(res, await cardList.buildCardsExport(await cardList.listCards(pool, p.id), p), 'danh-sach-the.xlsx');
}));

router.post('/:id/cards/import', upload.single('file'), handle(async (req, res) => {
  if (!req.file) fail('Thiếu file (.xlsx)');
  if (!hasZipSignature(req.file.buffer)) fail('File không đúng định dạng .xlsx (sai chữ ký file)');
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool);
  if (!p) return;
  const duplicates = duplicateChecker(req.body);
  let parsed;
  try { parsed = await cardList.parseCardsFile(req.file.buffer, p); } catch (err) { fail(err.message); }
  const { rowErrors, missing } = parsed;
  const notes = [];
  let rows = duplicates.drop(parsed.rows, r => makeKey(r.maThe), r => `Thẻ ${r.maThe}`, rowErrors);
  rows = await checkOnDsmart(rows, rowErrors, notes);
  if (!rows.length) return res.status(400).json({ error: 'Không có thẻ hợp lệ nào trong file', rowErrors });
  const blocked = replaceBlockedByErrors(req.body, rowErrors);
  if (blocked) return res.status(400).json(blocked);
  const question = duplicates.question();
  if (question) return res.json(question);

  const from = effectiveDay(p, req.body.tinhTu);
  const own = cardList.ownOf(p).field;
  const existing = await cardList.listCards(pool, p.id);
  // Chọn "từ đầu chương trình" thì thẻ đang tính từ giữa chương trình cũng được lùi lại.
  if (req.body.tinhTu === 'start') rows.forEach((r) => { r.tuNgay = from; });
  const fields = req.body.tinhTu === 'start' ? [own, 'tuNgay'] : [own];
  const plan = planImport({ rows, existing, missing, keyOf: r => makeKey(r.maThe), fields, replaceAll: wantsReplaceAll(req.body) });
  const confirm = askReplaceConfirm(req.body, [{ label: 'Danh sách thẻ', plan, describe: r => r.maThe }]);
  if (confirm) return res.json(confirm);

  const old = new Map(existing.map(r => [makeKey(r.maThe), r]));
  const upserts = rows.filter((r) => { const o = old.get(makeKey(r.maThe)); return !o || fields.some(f => (o[f] ?? null) !== (r[f] ?? null)); });
  if (upserts.length || plan.toDelete.length) {
    if (!await cardList.saveCards(pool, p, { upserts, removes: plan.toDelete.map(r => r.maThe), from, removeFrom: effectiveDay(p, 'today') })) fail(CONFLICT);
    await logAction(req, { module: MODULE, actionType: 'NHAP_THE_CT_TICH_DIEM', targetObject: p.name, description: `Nhập danh sách thẻ của "${p.name}" (Id ${p.id}), có hiệu lực ${dayText(from)}: ${planText(plan)}` });
    if (plan.toDelete.length && p.daMo) notes.unshift('Thẻ bị bỏ thôi tính từ hôm nay, điểm các ngày trước giữ nguyên.');
    if (upserts.length) notes.unshift(`Thẻ thêm mới, đổi ${isVoucher(p) ? 'mệnh giá' : '%'} được tính ${dayText(from)}.`);
  }
  res.json({ ...planSummary(plan), rowErrors, notes });
}));

router.post('/:id/cards', handle(async (req, res) => {
  const body = req.body || {};
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool);
  if (!p) return;
  const codes = [...new Set(String(body.maThes || '').split(/[,;\s]+/).filter(Boolean).map(s => s.toUpperCase()))];
  if (!codes.length) fail('Chưa nhập mã thẻ nào.');
  if (codes.length > 1000) fail('Mỗi lần thêm tối đa 1.000 thẻ. Nhiều hơn thì nhập bằng file Excel.');
  const cards = codes.map(maThe => cardList.buildCard({ maThe, phanTram: body.phanTram, menhGia: body.menhGia }, p));
  const wrong = cards.find(c => c.error);
  if (wrong) fail(wrong.error[0].toUpperCase() + wrong.error.slice(1));
  const rowErrors = [];
  const notes = [];
  const rows = await checkOnDsmart(cards, rowErrors, notes);
  if (!rows.length) return res.status(400).json({ error: `Không thêm được thẻ nào: ${rowErrors.slice(0, 10).join('; ')}` });
  const from = effectiveDay(p, body.tinhTu);
  const own = cardList.ownOf(p).field;
  const old = new Map((await cardList.listCards(pool, p.id)).map(c => [makeKey(c.maThe), c]));
  const isOld = (r) => old.has(makeKey(r.maThe));
  if (isBlank(body[own])) rows.filter(isOld).forEach((r) => { r[own] = old.get(makeKey(r.maThe))[own]; }); // để trống không được xoá % riêng, mệnh giá riêng đang có
  const upserts = rows.filter((r) => { const o = old.get(makeKey(r.maThe)); return !o || o[own] !== r[own] || (body.tinhTu === 'start' && o.tuNgay !== from); });
  if (upserts.length && !await cardList.saveCards(pool, p, { upserts, from })) fail(CONFLICT);
  if (upserts.length) await logAction(req, { module: MODULE, actionType: 'THEM_THE_CT_TICH_DIEM', targetObject: p.name, description: `Thêm hoặc đổi ${upserts.length} thẻ của "${p.name}" (Id ${p.id}), có hiệu lực ${dayText(from)}: ${upserts.slice(0, 20).map(r => r.maThe).join(', ')}` });
  const added = upserts.filter(r => !isOld(r)).length;
  res.json({ added, updated: upserts.length - added, unchanged: rows.length - upserts.length, rowErrors, notes: [...(upserts.length ? [`Được tính ${dayText(from)}.`] : []), ...notes] });
}));

router.post('/:id/cards/bulk-delete', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool);
  if (!p) return;
  const wanted = new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(m => String(m).trim().toUpperCase()));
  if (!wanted.size) fail('Chưa chọn thẻ nào');
  const removes = (await cardList.listCards(pool, p.id)).map(c => c.maThe.toUpperCase()).filter(m => wanted.has(m));
  const from = effectiveDay(p, 'today');
  if (removes.length) {
    if (!await cardList.saveCards(pool, p, { removes, removeFrom: from })) fail(CONFLICT);
    await logAction(req, { module: MODULE, actionType: 'BO_THE_CT_TICH_DIEM', targetObject: p.name, description: `Bỏ ${removes.length} thẻ khỏi "${p.name}" (Id ${p.id}), có hiệu lực ${dayText(from)}` });
  }
  res.json({ deleted: removes.length });
}));

router.delete('/:id/cards/:maThe', handle(async (req, res) => {
  const pool = await getPool(POOL);
  const p = await loadListProgram(req, res, pool);
  if (!p) return;
  const maThe = String(req.params.maThe).trim().toUpperCase();
  if (!(await cardList.listCards(pool, p.id)).some(c => c.maThe.toUpperCase() === maThe)) return res.status(404).json({ error: 'Thẻ này không có trong danh sách' });
  const from = effectiveDay(p, 'today');
  if (!await cardList.saveCards(pool, p, { removes: [maThe], removeFrom: from })) fail(CONFLICT);
  await logAction(req, { module: MODULE, actionType: 'BO_THE_CT_TICH_DIEM', targetObject: p.name, description: `Bỏ thẻ ${maThe} khỏi "${p.name}" (Id ${p.id}), có hiệu lực ${dayText(from)}` });
  res.json({ ok: true });
}));

module.exports = router;
