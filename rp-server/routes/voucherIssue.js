// routes/voucherIssue.js — Trang "Phát voucher" cho thu ngân (bản 17.0, bc-tich-diem.md mục 1.13). Quét voucher, nhập 6 hoặc 8 số cuối của bill (chưa thấy bill thì nhập đủ số bill), lưu.
// Số bill bắt buộc hay không là tuỳ từng chương trình, khai ở trang ETL (người dùng chốt 30/12/2026: mặc định không bắt buộc).
// Mọi điều kiện xét lại ở đây lúc lưu, không tin số liệu trình duyệt gửi lên. Không ghi gì vào DSMART, không thu hồi, không đổi trạng thái voucher (người dùng chốt 30/12/2026).
const express = require('express');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { loadPrograms } = require('../lib/tichDiemRunner');
const { conditionText } = require('../lib/tichDiemVoucher');
const { lookupVoucher, billExists } = require('../lib/voucherIssueDsmart');
const { logAction } = require('../lib/auditLog');
const { vn, dateVN, inRanges, normalizePhone, maskPhone, storeInScope, decideGift, programWithoutBill, inOtherRanges, unseenBillProblem } = require('../lib/voucherIssueRules');
const store = require('../lib/voucherIssueStore');
const { nearBills } = require('../lib/voucherIssuePending');

const MODULE = 'Phát voucher';
const { CACH_NHAP } = store;
const CODE_RE = /^[A-Za-z0-9]{4,30}$/;

const router = express.Router();
router.use(requireAuth, requireMenuAccess('phat-voucher'));

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { isInvalidInput: true, status }); };
const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res, req.body || {}); } catch (err) {
    if (err.isInvalidInput) return res.status(err.status || 400).json({ error: err.message });
    if (err.isServiceUnavailable) {
      console.error('⛔ [Phát voucher]', err.message);
      return res.status(503).json({ error: err.userMessage || 'Chưa tra được trên DSMART. Thử lại sau 1 phút, vẫn lỗi thì báo IT.' });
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
  if (issue) fail(`Voucher này đã phát ${issue.transNum ? `cho bill ${issue.transNum}` : issue.soBillNhap ? `cho bill ${issue.soBillNhap}` : '(không nhập số bill)'} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`, 409);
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

const toRow = (x) => ({ maVoucher: x.maVoucher, menhGia: x.menhGia, transNum: x.transNum, soBillNhap: x.soBillNhap, soDienThoai: maskPhone(x.soDienThoai), phatLuc: x.phatLuc, huy: !!x.thuLaiLuc, goTay: x.cachNhap === 'GO_TAY' });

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
  // Bill chưa về trung tâm: nhập đủ số bill thì vẫn phát được, đối soát sau (người dùng chốt 30/12/2026).
  if (!found.length && so.length < 18) return res.json({ bills: [], chuaThay: 'nhapDu' });
  if (!found.length) await assertUnseen(so, now.slice(0, 10));
  const bills = [];
  for (const x of found.length ? found : await nearBills({ so, maDiem: at.maDiem, programs, today: now.slice(0, 10), phatLuc: new Date() })) {
    const result = await evaluate(x, { ...at, programs, today: now.slice(0, 10) });
    const issue = await store.issueOfBill(x.bill.transNum, { bill: x.bill });
    bills.push({
      transNum: x.bill.transNum, ngay: x.bill.ngay, gio: x.bill.gio, giaTri: x.bill.giaTri, coThe: !!x.bill.cardId,
      phutTruoc: Math.max(0, Math.round((Date.parse(`${now.replace(' ', 'T')}:00Z`) - Date.parse(`${x.bill.ngay}T${x.bill.gio}:00Z`)) / 60000)),
      ...(issue ? { ok: false, message: alreadyGiven(issue) }
        : result.ok ? { ok: true, menhGia: result.menhGia, giaTriCon: result.giaTriCon, chuongTrinh: result.program.name } : { ok: false, message: result.message })
    });
  }
  res.json(found.length ? { bills } : { bills, chuaThay: 'phatDuoc' });
}));

const alreadyGiven = (issue) => `Bill này đã nhận voucher ${issue.maVoucher} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`;

/** Bill chưa về trung tâm thì được phát theo số đã nhập, trừ khi số đó sai, đã nhận voucher, hoặc bill có thật nhưng không thuộc diện xét. */
async function assertUnseen(so, today) {
  const problem = unseenBillProblem(so, today);
  if (problem) fail(problem);
  const issue = await store.issueOfBill(so);
  if (issue) fail(alreadyGiven(issue), 409);
  if (await billExists(so)) fail('Bill này không được tặng voucher: đã quá số ngày được nhận, mua trước khi có chương trình, hoặc là bill của siêu thị khác.');
}

/** Phát theo số bill: tra lại bill rồi xét điều kiện, mệnh giá, dải mã. */
async function giftOfBill(body, voucher, at, programs, today) {
  const transNum = readBillNumber(body.transNum);
  const found = (await store.findBills({ so: transNum, maDiem: at.maDiem, programs, today })).find(x => x.bill.transNum === transNum);
  if (!found) fail('Không tìm thấy bill này nữa. Nhập lại số bill.', 404);
  const issue = await store.issueOfBill(transNum, { bill: found.bill });
  if (issue) fail(alreadyGiven(issue), 409);
  const result = await evaluate(found, { ...at, programs, today });
  if (!result.ok) fail(result.message);
  const { program, menhGia, mucTang } = result;
  if (voucher.menhGia !== menhGia) fail(`Voucher này mệnh giá ${vn(voucher.menhGia)} đ, bill được tặng ${vn(menhGia)} đ. Lấy tờ ${vn(menhGia)} đ.`);
  if (program.daiVoucher.length && !inRanges(program.daiVoucher, voucher.maVoucher)) fail(`Voucher này không thuộc chương trình "${program.name}". Lấy tờ của chương trình.`);
  if (!program.daiVoucher.length && inOtherRanges(store.openPrograms(programs, today), program, voucher.maVoucher)) fail(`Voucher này thuộc chương trình khác, không phải "${program.name}". Lấy tờ khác.`);
  const { bill } = found;
  return { program, menhGia, mucTang, transNum, billNgay: bill.ngay, billGio: bill.gio, giaTriBill: bill.giaTri, cardId: bill.cardId, stkId: bill.stkId };
}

/** Bill chưa về trung tâm. Tìm lại 1 lần: vừa về thì phát như bill bình thường, chưa về thì ghi số bill thu ngân nhập để đối soát sau. */
async function giftOfUnseenBill(body, voucher, at, programs, today) {
  const so = readBillNumber(body.soBillNhap);
  if ((await store.findBills({ so, maDiem: at.maDiem, programs, today })).length) return giftOfBill({ transNum: so }, voucher, at, programs, today);
  await assertUnseen(so, today);
  // Giữ các chương trình đang phát ở siêu thị này và mức tặng lúc phát: MKT sửa trước khi bill về thì không tính là thu ngân phát sai (quy tắc A18).
  return { ...giftWithoutBill(voucher, at, programs, today, true), soBillNhap: so, mucTang: { lucPhat: runningAt(at, programs, today).map(p => ({ id: p.id, muc: p.dieuKien })) } };
}

const runningAt = (at, programs, today) => store.openPrograms(programs, today).filter(p => p.isActive && storeInScope(p, at.maDiem, at.loaiChuoi));

function giftWithoutBill(voucher, at, programs, today, choBill = false) {
  const result = programWithoutBill(runningAt(at, programs, today), voucher, choBill);
  if (!result.ok) fail(result.message);
  const { maStkMoi, maStkCu } = at.mapping.get(at.maDiem);
  return { program: result.program, menhGia: result.menhGia, transNum: null, billNgay: null, billGio: null, giaTriBill: null, cardId: '', stkId: maStkMoi[0] || maStkCu[0] || '' };
}

// Lưu 1 lần phát: tra lại voucher và bill, rồi mới ghi. Số bill được bỏ trống nếu chương trình không bắt buộc. Bill chưa về thì gửi soBillNhap thay cho transNum.
router.post('/', handle(async (req, res, body) => {
  const at = await readStore(req, body);
  const soDienThoai = normalizePhone(body.soDienThoai);
  // Trang bản cũ còn mở chưa tải lại thì không gửi: để trống, không ghi oan là gõ tay. Giá trị lạ thì coi là gõ tay.
  const cachNhap = body.cachNhap === undefined ? null : Object.hasOwn(CACH_NHAP, String(body.cachNhap)) ? body.cachNhap : 'GO_TAY';
  const voucher = await readVoucher(body.code, at.maDiem);
  const today = store.nowVn().slice(0, 10);
  const programs = await loadPrograms();
  const { program, ...gift } = String(body.transNum || '').trim() ? await giftOfBill(body, voucher, at, programs, today)
    : String(body.soBillNhap || '').trim() ? await giftOfUnseenBill(body, voucher, at, programs, today) : giftWithoutBill(voucher, at, programs, today);
  const saved = await store.insertIssue({
    ...gift, programId: program.id, maVoucher: voucher.maVoucher, maDiem: at.maDiem, soDienThoai, cachNhap, userId: req.userContext.userId, username: req.userContext.username, fullName: req.userContext.fullName
  });
  if (saved === 'voucher') fail('Voucher này vừa được phát ở quầy khác. Lấy tờ khác.', 409);
  if (saved === 'bill') fail('Bill này vừa nhận voucher ở quầy khác.', 409);
  await logAction(req, { module: MODULE, actionType: 'PHAT_VOUCHER', targetObject: voucher.maVoucher, description: `Phát voucher ${voucher.maVoucher} (${vn(gift.menhGia)} đ) ${gift.transNum ? `cho bill ${gift.transNum}` : gift.soBillNhap ? `cho bill ${gift.soBillNhap}, chờ bill về để đối soát` : 'không nhập số bill'}${cachNhap ? `, mã voucher nhập bằng ${CACH_NHAP[cachNhap].toLowerCase()}` : ''}, siêu thị ${at.maDiem}, chương trình "${program.name}"` });
  res.status(201).json({ maVoucher: voucher.maVoucher, menhGia: gift.menhGia, transNum: gift.transNum || '', soBillNhap: gift.soBillNhap || '', homNay: (await store.listMine(req.userContext.userId, today)).map(toRow) });
}));

module.exports = router;
