// routes/voucherIssue.js — Trang "Phát voucher" cho thu ngân (bản 17.0, bc-tich-diem.md mục 1.13). Quét voucher, nhập 6 hoặc 8 số cuối của bill, lưu.
// Số bill bắt buộc hay không là tuỳ từng chương trình, khai ở trang ETL (người dùng chốt 30/12/2026: mặc định không bắt buộc).
// Mọi điều kiện xét lại ở đây lúc lưu, không tin số liệu trình duyệt gửi lên. Không ghi gì vào DSMART.
const express = require('express');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { loadPrograms } = require('../lib/tichDiemRunner');
const { conditionText } = require('../lib/tichDiemVoucher');
const { lookupVoucher } = require('../lib/internalApiClient');
const { logAction } = require('../lib/auditLog');
const { vn, dateVN, normalizeVoucherCode, inRanges, normalizePhone, maskPhone, storeInScope, decideGift, programWithoutBill, rulesHash, inOtherRanges } = require('../lib/voucherIssueRules');
const store = require('../lib/voucherIssueStore');

const MODULE = 'Phát voucher';
const LY_DO = { TRA_HANG: 'Khách trả hàng', PHAT_NHAM: 'Phát nhầm tờ' };
const CODE_RE = /^[A-Za-z0-9]{4,30}$/;

const router = express.Router();
router.use(requireAuth, requireMenuAccess('phat-voucher'));

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { isInvalidInput: true, status }); };
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res, req.body || {}); } catch (err) {
    if (err.isInvalidInput) return res.status(err.status || 400).json({ error: err.message });
    if (err.isServiceUnavailable) {
      console.error('⛔ [Phát voucher]', err.message);
      return res.status(503).json({ error: 'Chưa tra được trên DSMART. Thử lại sau 1 phút, vẫn lỗi thì báo IT.' });
    }
    next(err);
  }
};

const storeName = (mapping, maDiem) => (mapping.get(maDiem) || {}).tenSieuThi || `${maDiem} (chưa khai tên)`;
const isKho = (info) => String((info || {}).loaiChuoi || '').trim().toUpperCase() === 'KHO';

/** Siêu thị của người đăng nhập, lấy theo HCRC Workspace hoặc theo phân quyền. Không có Kho. */
async function allowedStores(context) {
  const mapping = await loadDiemStkMapping();
  if (!mapping.size) fail('Chưa đọc được danh sách siêu thị. Thử lại sau 1 phút.', 503);
  const codes = (context.storeScope || [...mapping.keys()]).filter(m => mapping.has(m) && !isKho(mapping.get(m)));
  return { mapping, codes };
}

async function readStore(req, body) {
  const { mapping, codes } = await allowedStores(req.userContext);
  const maDiem = String(body.maDiem || (codes.length === 1 ? codes[0] : '')).trim();
  if (!maDiem) fail('Chưa chọn siêu thị.');
  if (!codes.includes(maDiem)) fail('Tài khoản của bạn không được phát voucher cho siêu thị này.', 403);
  return { maDiem, loaiChuoi: mapping.get(maDiem).loaiChuoi, mapping };
}

const timeVn = (date) => { const s = new Date(date.getTime() + 7 * 3600 * 1000).toISOString(); return `${s.slice(11, 16)} ngày ${dateVN(s.slice(0, 10))}`; };

const BLOCKED = { USED: 'Voucher này đã tiêu rồi. Lấy tờ khác, báo quản lý về tờ này.', EXPIRED: 'Voucher này đã hết hạn. Lấy tờ khác.', NOT_ACTIVE: 'Voucher này chưa được dùng (DSMART đang khoá). Lấy tờ khác, báo quản lý về tờ này.' };

/** Voucher phát được thì trả { maVoucher, menhGia, hanDung }, không thì báo lý do. */
async function readVoucher(code, maDiem) {
  const ma = String(code || '').trim();
  if (!CODE_RE.test(ma)) fail('Mã voucher chưa đúng. Quét lại mã vạch trên voucher.');
  const v = await lookupVoucher(ma);
  if (!v.found) fail('DSMART không có voucher này. Quét lại mã vạch trên voucher.');
  const issue = await store.issueOfVoucher(v.maVoucher);
  if (issue && issue.maDiem !== maDiem) fail('Voucher này đã phát ở siêu thị khác. Lấy tờ khác, báo quản lý về tờ này.', 409);
  if (issue) fail(`Voucher này đã phát ${issue.transNum ? `cho bill ${issue.transNum}` : '(không nhập số bill)'} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`, 409);
  if (v.chan) fail(BLOCKED[v.chan] || BLOCKED.NOT_ACTIVE);
  return v;
}

const readBillNumber = (so) => {
  const value = String(so || '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z0-9]{6,20}$/.test(value)) fail('Nhập ít nhất 6 số cuối của bill.');
  return value;
};

async function evaluate({ bill, owned }, { programs, maDiem, loaiChuoi, today }) {
  return decideGift({ programs, bill, owned, maDiem, loaiChuoi, today, cardRules: owned ? {} : await store.loadCardRules(programs, bill) });
}

const toRow = (x) => ({ maVoucher: x.maVoucher, menhGia: x.menhGia, transNum: x.transNum, soDienThoai: maskPhone(x.soDienThoai), phatLuc: x.phatLuc, thuLaiLuc: x.thuLaiLuc, lyDoThuLai: x.lyDoThuLai });

router.get('/', handle(async (req, res) => {
  const { mapping, codes } = await allowedStores(req.userContext);
  const today = store.nowVn().slice(0, 10);
  const open = store.openPrograms(await loadPrograms(), today);
  res.json({
    nguoiPhat: req.userContext.fullName || req.userContext.username,
    stores: codes.map(maDiem => ({ maDiem, tenSieuThi: storeName(mapping, maDiem) })),
    programs: open.map(p => ({
      id: p.id, name: p.name, tuNgay: p.tuNgay, denNgay: p.denNgay, soNgayNhan: p.soNgayNhan, batBuocBill: p.batBuocBill, dieuKien: p.dieuKien.map(conditionText), theoDanhSach: p.theoDanhSach,
      maDiems: codes.filter(m => storeInScope(p, m, mapping.get(m).loaiChuoi))
    })).filter(p => p.maDiems.length),
    homNay: (await store.listMine(req.userContext.userId, today)).map(toRow)
  });
}));

router.post('/voucher', handle(async (req, res, body) => {
  const { maDiem } = await readStore(req, body);
  const { maVoucher, menhGia, hanDung } = await readVoucher(body.code, maDiem);
  res.json({ maVoucher, menhGia, hanDung });
}));

router.post('/bills', handle(async (req, res, body) => {
  const at = await readStore(req, body);
  const so = readBillNumber(body.so);
  const now = store.nowVn();
  const programs = await loadPrograms();
  const found = await store.findBills({ so, maDiem: at.maDiem, programs, today: now.slice(0, 10) });
  if (!found.length) fail(`Không tìm thấy bill bán lẻ nào của siêu thị này có số cuối ${so}. Kiểm tra lại số. Bill vừa in thì thử lại sau ít phút.`, 404);
  const bills = [];
  for (const x of found) {
    const result = await evaluate(x, { ...at, programs, today: now.slice(0, 10) });
    const issue = await store.issueOfBill(x.bill.transNum);
    bills.push({
      transNum: x.bill.transNum, ngay: x.bill.ngay, gio: x.bill.gio, giaTri: x.bill.giaTri, coThe: !!x.bill.cardId,
      phutTruoc: Math.max(0, Math.round((Date.parse(`${now.replace(' ', 'T')}:00Z`) - Date.parse(`${x.bill.ngay}T${x.bill.gio}:00Z`)) / 60000)),
      ...(issue ? { ok: false, message: `Bill này đã nhận voucher ${issue.maVoucher} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.` }
        : result.ok ? { ok: true, menhGia: result.menhGia, giaTriCon: result.giaTriCon, chuongTrinh: result.program.name } : { ok: false, message: result.message })
    });
  }
  res.json({ bills });
}));

/** Phát theo số bill: tra lại bill rồi xét điều kiện, mệnh giá, dải mã. */
async function giftOfBill(body, voucher, at, programs, today) {
  const transNum = readBillNumber(body.transNum);
  const found = (await store.findBills({ so: transNum, maDiem: at.maDiem, programs, today })).find(x => x.bill.transNum === transNum);
  if (!found) fail('Không tìm thấy bill này nữa. Nhập lại số bill.', 404);
  const result = await evaluate(found, { ...at, programs, today });
  if (!result.ok) fail(result.message);
  const { program, menhGia } = result;
  if (voucher.menhGia !== menhGia) fail(`Voucher này mệnh giá ${vn(voucher.menhGia)} đ, bill được tặng ${vn(menhGia)} đ. Lấy tờ ${vn(menhGia)} đ.`);
  if (program.daiVoucher.length && !inRanges(program.daiVoucher, voucher.maVoucher)) fail(`Voucher này không thuộc chương trình "${program.name}". Lấy tờ của chương trình.`);
  if (!program.daiVoucher.length && inOtherRanges(store.openPrograms(programs, today), program, voucher.maVoucher)) fail(`Voucher này thuộc chương trình khác, không phải "${program.name}". Lấy tờ khác.`);
  const { bill } = found;
  return { program, menhGia, transNum, billNgay: bill.ngay, billGio: bill.gio, giaTriBill: bill.giaTri, cardId: bill.cardId, stkId: bill.stkId };
}

function giftWithoutBill(voucher, at, programs, today) {
  const open = store.openPrograms(programs, today).filter(p => p.isActive && storeInScope(p, at.maDiem, at.loaiChuoi));
  const result = programWithoutBill(open, voucher);
  if (!result.ok) fail(result.message);
  const { maStkMoi, maStkCu } = at.mapping.get(at.maDiem);
  return { program: result.program, menhGia: result.menhGia, transNum: null, billNgay: null, billGio: null, giaTriBill: null, cardId: '', stkId: maStkMoi[0] || maStkCu[0] || '' };
}

// Lưu 1 lần phát: tra lại voucher và bill, rồi mới ghi. Số bill được bỏ trống nếu chương trình không bắt buộc.
router.post('/', handle(async (req, res, body) => {
  const at = await readStore(req, body);
  const soDienThoai = normalizePhone(body.soDienThoai);
  const voucher = await readVoucher(body.code, at.maDiem);
  const today = store.nowVn().slice(0, 10);
  const programs = await loadPrograms();
  const { program, ...gift } = String(body.transNum || '').trim() ? await giftOfBill(body, voucher, at, programs, today) : giftWithoutBill(voucher, at, programs, today);
  const saved = await store.insertIssue({
    ...gift, programId: program.id, quyTac: rulesHash(program), maVoucher: voucher.maVoucher, maDiem: at.maDiem, soDienThoai, userId: req.userContext.userId, username: req.userContext.username, fullName: req.userContext.fullName
  });
  if (saved === 'voucher') fail('Voucher này vừa được phát ở quầy khác. Lấy tờ khác.', 409);
  if (saved === 'bill') fail('Bill này vừa nhận voucher ở quầy khác.', 409);
  await logAction(req, { module: MODULE, actionType: 'PHAT_VOUCHER', targetObject: voucher.maVoucher, description: `Phát voucher ${voucher.maVoucher} (${vn(gift.menhGia)} đ) ${gift.transNum ? `cho bill ${gift.transNum}` : 'không nhập số bill'}, siêu thị ${at.maDiem}, chương trình "${program.name}"` });
  res.status(201).json({ maVoucher: voucher.maVoucher, menhGia: gift.menhGia, transNum: gift.transNum || '', homNay: (await store.listMine(req.userContext.userId, today)).map(toRow) });
}));

// Khách trả hàng nên trả lại tờ voucher, hoặc thu ngân đưa nhầm tờ. Dòng phát cũ giữ nguyên, chỉ ghi thêm đã thu lại.
router.post('/recover', handle(async (req, res, body) => {
  const at = await readStore(req, body);
  const lyDo = Object.hasOwn(LY_DO, body.lyDo || '') ? LY_DO[body.lyDo] : fail('Chưa chọn lý do thu lại.');
  if (!CODE_RE.test(String(body.code || '').trim())) fail('Mã voucher chưa đúng. Quét lại mã vạch trên voucher.');
  const issue = await store.issueOfVoucher(normalizeVoucherCode(body.code));
  if (!issue) fail('Voucher này chưa phát cho bill nào, không cần thu lại.', 404);
  if (issue.maDiem !== at.maDiem) fail('Voucher này do siêu thị khác phát. Khách mang về đúng siêu thị đã phát.', 403);
  const v = await lookupVoucher(issue.maVoucher, { exact: true });
  if (v.found && v.chan === 'USED') fail('Khách đã tiêu voucher này rồi, không thu lại được. Báo quản lý.');
  if (!(await store.markRecovered(issue.id, req.userContext.username, lyDo))) fail('Voucher này vừa được thu lại rồi.', 409);
  await logAction(req, { module: MODULE, actionType: 'THU_LAI_VOUCHER', targetObject: issue.maVoucher, description: `Thu lại voucher ${issue.maVoucher} (${vn(issue.menhGia)} đ) đã phát ${issue.transNum ? `cho bill ${issue.transNum}` : 'không nhập số bill'}. Lý do: ${lyDo}` });
  res.json({ maVoucher: issue.maVoucher, transNum: issue.transNum, homNay: (await store.listMine(req.userContext.userId, store.nowVn().slice(0, 10))).map(toRow) });
}));

module.exports = router;
