// routes/voucherIssue.js — Trang "Phát voucher" cho thu ngân (bản 17.0, bc-tich-diem.md mục 1.13). Quét voucher, nhập 6 số cuối của bill, lưu. Chưa thấy bill vẫn phát được, hệ thống đối soát sau.
// Trong số phút khai ở ETL thì phát được, quá số phút thì chỉ hiện bill và chặn (người dùng chốt 01/01/2027, bản 18.1).
// Số bill bắt buộc hay không là tuỳ từng chương trình, khai ở trang ETL (người dùng chốt 30/12/2026: mặc định không bắt buộc).
// Mọi điều kiện xét lại ở đây lúc lưu, không tin số liệu trình duyệt gửi lên. Không ghi gì vào DSMART, không thu hồi, không đổi trạng thái voucher (người dùng chốt 30/12/2026).
const express = require('express');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { loadPrograms } = require('../lib/tichDiemRunner');
const { conditionText } = require('../lib/tichDiemVoucher');
const { lookupVoucher, billExists } = require('../lib/voucherIssueDsmart');
const { logAction } = require('../lib/auditLog');
const { TAIL, isFull, readTypedBill, addDays, vn, dateVN, inRanges, normalizePhone, maskPhone, storeInScope, decideGift, programWithoutBill, inOtherRanges, unseenBillProblem, isOverdue, overdueText } = require('../lib/voucherIssueRules');
const store = require('../lib/voucherIssueStore');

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
  if (issue) fail(`Voucher này đã phát ${issue.transNum ? `cho bill ${issue.transNum}` : issue.soBillNhap ? `cho bill ...${issue.soBillNhap.slice(-TAIL)}` : '(không nhập số bill)'} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`, 409);
  if (v.chan) fail(BLOCKED[v.chan] || BLOCKED.NOT_ACTIVE);
  return v;
}

const readBillNumber = (value) => readTypedBill(value) || fail('Nhập đủ 6 số cuối của bill.');
const FRESH_MINUTES = 60; // bill mua trong 1 giờ qua mà đúng 6 số cuối thì chính là bill của khách
const minutesAgo = (bill) => Math.max(0, Math.round((Date.now() - Date.parse(`${bill.ngay}T${bill.gio}:00+07:00`)) / 60000));
const isFresh = (x) => minutesAgo(x.bill) <= FRESH_MINUTES;

const runningAt = (at, programs, now) => store.openPrograms(programs, now).filter(p => p.isActive && storeInScope(p, at.maDiem, at.loaiChuoi));
const longest = (list) => Math.max(0, ...list.map(p => p.soPhutNhan));
const openAt = (at, programs, now) => store.openPrograms(programs, now).filter(p => storeInScope(p, at.maDiem, at.loaiChuoi));
/** Số phút khách được nhận voucher ở siêu thị này, lớn nhất trong các chương trình đang phát. Mọi chương trình đang tạm dừng thì lấy của các chương trình đó. */
const limitAt = (at, programs, now) => longest(runningAt(at, programs, now)) || longest(openAt(at, programs, now)) || FRESH_MINUTES;
/** Số phút của riêng bill này: bill đã nằm trong sổ của 1 chương trình thì theo chương trình đó, kể cả khi chương trình đang tạm dừng. */
const limitOf = (x, programs, phut) => ((x.owned && programs.find(p => p.id === x.owned.programId)) || { soPhutNhan: phut }).soPhutNhan;

/** Bill tìm thấy chắc là bill của khách: đúng cả 18 ký tự đã quét, hoặc đúng 6 số cuối và vừa mua. */
const isCustomers = (so, x) => (isFull(so) ? x.bill.transNum === so : isFresh(x));

/**
 * Tìm bill theo số vừa nhập. Bill mua trong số phút được nhận thì phát được; chỉ có bill quá giờ thì hiện ra và chặn; không có bill nào thì phát theo số đã nhập.
 * Chỉ nhìn lại 1 ngày (hoặc số phút được nhận nếu dài hơn): 6 số lặp lại hằng tháng ở từng quầy, tìm xa hơn thì luôn gặp bill của quầy khác và khách vừa mua cũng bị chặn.
 * found: bill cần hiện. arrived: chắc là bill của khách. unseen: được phát theo số vừa nhập nếu unseenProblem() không có gì. tooLate: found toàn bill quá giờ.
 */
async function lookUp(so, at, programs, now) {
  const phut = limitAt(at, programs, now);
  const today = now.slice(0, 10);
  const rong = Math.max(1440, phut, longest(store.openPrograms(programs, now))); // tìm đủ xa cho mọi chương trình
  const tuNgay = addDays(today, -Math.ceil(rong / 1440));
  const old = (x) => isOverdue(x.bill, now, limitOf(x, programs, phut));
  const query = { maDiem: at.maDiem, programs, now };
  if (isFull(so)) { // tìm đúng số từ đầu tháng, để nói rõ bill đã quá giờ được nhận
    const exact = await store.findBills({ ...query, so, tuNgay: [`${addDays(today, -1).slice(0, 8)}01`, tuNgay].sort()[0] });
    if (exact.length) return { found: exact, arrived: exact, others: [], unseen: false, tooLate: old(exact[0]) };
  }
  const near = (await store.findBills({ ...query, so: so.slice(-TAIL), tuNgay })).filter(x => !isOverdue(x.bill, now, Math.max(1440, limitOf(x, programs, phut))));
  const open = near.filter(x => !old(x));
  const late = near.filter(old);
  // Quét đủ 18 ký tự mà chưa thấy đúng số đó: bill quá giờ trùng 6 số cuối là của quầy khác, không hiện. Bill chưa quá giờ thì vẫn hiện, phòng khi nhập sai ký tự đầu.
  if (isFull(so)) return { found: open, arrived: [], others: late, unseen: true, tooLate: false };
  if (!open.length) return { found: late, arrived: [], others: [], unseen: !late.length, tooLate: late.length > 0 };
  const arrived = open.filter(x => isCustomers(so, x));
  if (arrived.length) return { found: open, arrived, others: [], unseen: false, tooLate: false };
  // Bill còn được tặng mà mua đã quá 1 giờ (chương trình cho nhận lâu hơn): chưa chắc là bill của khách.
  const results = [];
  for (const x of open) results.push(await evaluate(x, { ...at, programs, now }));
  return { found: open, arrived, others: [], unseen: results.some(r => r.ok), tooLate: false };
}
/** Bill của khách chưa về thì có được phát theo số vừa nhập không. Trả lý do không được, null = được. */
async function unseenProblem(so, at, programs, now) {
  const issue = await store.issueOfTyped(so, at.maDiem, limitAt(at, programs, now));
  if (issue) return alreadyGiven(issue);
  const problem = unseenBillProblem(so, now.slice(0, 10));
  if (problem) return problem;
  return isFull(so) && (await billExists(so)) ? 'Bill này không được tặng voucher: đã quá giờ được nhận, mua trước khi có chương trình, hoặc là bill của siêu thị khác.' : null;
}

async function evaluate({ bill, owned }, { programs, maDiem, loaiChuoi, now }) {
  return decideGift({ programs, bill, owned, maDiem, loaiChuoi, now, cardRules: owned ? {} : await store.loadCardRules(programs, bill) });
}

const toRow = (x) => ({ maVoucher: x.maVoucher, menhGia: x.menhGia, transNum: x.transNum, soBillNhap: x.soBillNhap, soDienThoai: maskPhone(x.soDienThoai), phatLuc: x.phatLuc, huy: !!x.thuLaiLuc, goTay: x.cachNhap === 'GO_TAY' });

router.get('/', handle(async (req, res) => {
  const { mapping, codes } = await allowedStores(req.userContext);
  const now = store.nowVn();
  const open = store.openPrograms(await loadPrograms(), now);
  res.json({
    nguoiPhat: req.userContext.fullName || req.userContext.username,
    stores: codes.map(maDiem => ({ maDiem, tenSieuThi: storeName(mapping, maDiem) })),
    programs: open.map(p => ({
      id: p.id, name: p.name, tuNgay: p.tuNgay, denNgay: p.denNgay, soPhutNhan: p.soPhutNhan, batBuocBill: p.batBuocBill, dieuKien: p.dieuKien.map(conditionText), theoDanhSach: p.theoDanhSach,
      maDiems: codes.filter(m => storeInScope(p, m, mapping.get(m).loaiChuoi))
    })).filter(p => p.maDiems.length),
    homNay: (await store.listMine(req.userContext.userId, now.slice(0, 10))).map(toRow)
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
  const phut = limitAt(at, programs, now);
  const { found, arrived, unseen } = await lookUp(so, at, programs, now);
  const problem = unseen ? await unseenProblem(so, at, programs, now) : null;
  if (problem && (isFull(so) || !found.length)) fail(problem); // số đủ 18 ký tự là bill đó, không hiện bill khác trùng số cuối
  const bills = [];
  for (const x of found) {
    const gioiHan = limitOf(x, programs, phut);
    const quaGio = isOverdue(x.bill, now, gioiHan);
    const result = quaGio ? { ok: false, message: overdueText(x.bill, gioiHan) } : await evaluate(x, { ...at, programs, now });
    const issue = await store.issueOfBill(x.bill, at.maDiem, programs);
    bills.push({
      transNum: x.bill.transNum, ngay: x.bill.ngay, gio: x.bill.gio, giaTri: x.bill.giaTri, coThe: !!x.bill.cardId, phutTruoc: minutesAgo(x.bill), quaGio,
      ...(issue ? { ok: false, message: alreadyGiven(issue) }
        : result.ok ? { ok: true, menhGia: result.menhGia, giaTriCon: result.giaTriCon, chuongTrinh: result.program.name } : { ok: false, message: result.message })
    });
  }
  const chuaVe = unseen && !problem; // bill của khách có thể chưa về trung tâm, được phát theo số vừa nhập
  // Số này đã phát mà bill chưa về, trong khi quầy khác có bill trùng 6 số cuối: báo rõ, không chọn sẵn bill kia.
  const given = arrived.length ? null : await store.issueOfTyped(so, at.maDiem, phut);
  const chon = bills.length === 1 && (arrived.length || (!chuaVe && !isFull(so) && !given)) ? bills[0].transNum : '';
  res.json({ bills, chuaVe, chon, ghiChu: chon ? '' : given ? alreadyGiven(given) : problem || '' });
}));

const alreadyGiven = (issue) => `Bill này đã nhận voucher ${issue.maVoucher} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`;

/** Phát theo số bill: tra lại bill rồi xét điều kiện, mệnh giá, dải mã. */
async function giftOfBill(body, voucher, at, programs, now) {
  const transNum = String(body.transNum).trim().toUpperCase();
  const found = (await store.findBills({ so: transNum, maDiem: at.maDiem, programs, now })).find(x => x.bill.transNum === transNum);
  if (!found) fail('Không tìm thấy bill này nữa. Nhập lại số bill.', 404);
  const issue = await store.issueOfBill(found.bill, at.maDiem, programs);
  if (issue) fail(alreadyGiven(issue), 409);
  const result = await evaluate(found, { ...at, programs, now });
  if (!result.ok) fail(result.message);
  const { program, menhGia, mucTang } = result;
  if (voucher.menhGia !== menhGia) fail(`Voucher này mệnh giá ${vn(voucher.menhGia)} đ, bill được tặng ${vn(menhGia)} đ. Lấy tờ ${vn(menhGia)} đ.`);
  if (program.daiVoucher.length && !inRanges(program.daiVoucher, voucher.maVoucher)) fail(`Voucher này không thuộc chương trình "${program.name}". Lấy tờ của chương trình.`);
  if (!program.daiVoucher.length && inOtherRanges(store.openPrograms(programs, now), program, voucher.maVoucher)) fail(`Voucher này thuộc chương trình khác, không phải "${program.name}". Lấy tờ khác.`);
  const { bill } = found;
  return { program, menhGia, mucTang, transNum, billNgay: bill.ngay, billGio: bill.gio, giaTriBill: bill.giaTri, cardId: bill.cardId, stkId: bill.stkId };
}

/** Bill của khách chưa về trung tâm. Tìm lại 1 lần: vừa về thì phát như bill bình thường, chưa về thì ghi số thu ngân nhập để đối soát sau. */
async function giftOfUnseenBill(body, voucher, at, programs, now) {
  const so = readBillNumber(body.soBillNhap);
  const { found, others, arrived, unseen, tooLate } = await lookUp(so, at, programs, now);
  if (arrived.length === 1) return giftOfBill({ transNum: arrived[0].bill.transNum }, voucher, at, programs, now);
  if (tooLate) fail(overdueText(found[0].bill, limitOf(found[0], programs, limitAt(at, programs, now))), 409);
  // Chỉ bill thu ngân đã nhìn thấy mới được coi là "không phải bill này".
  const daXem = Array.isArray(body.daXem) ? body.daXem.map(String) : [];
  if (arrived.length || found.some(x => !daXem.includes(x.bill.transNum))) fail('Có bill vừa về máy chủ. Bấm "Tìm bill" rồi chọn đúng bill của khách.', 409);
  const problem = unseen ? await unseenProblem(so, at, programs, now) : 'Bill tìm thấy không được tặng voucher.';
  if (problem) fail(problem, 409);
  // Giữ các chương trình đang phát ở siêu thị này và mức tặng lúc phát: MKT sửa trước khi bill về thì không tính là thu ngân phát sai (quy tắc A18). khongPhai: bill trùng 6 số cuối mà thu ngân đã xem và nói là không phải, hoặc số quét đủ cho thấy là của quầy khác.
  return { ...giftWithoutBill(voucher, at, programs, now, true), soBillNhap: so, mucTang: { lucPhat: runningAt(at, programs, now).map(p => ({ id: p.id, muc: p.dieuKien, phut: p.soPhutNhan })), khongPhai: [...found, ...others].map(x => x.bill.transNum) } };
}

function giftWithoutBill(voucher, at, programs, now, choBill = false) {
  const result = programWithoutBill(runningAt(at, programs, now), voucher, choBill);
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
  const now = store.nowVn();
  const programs = await loadPrograms();
  const { program, ...gift } = String(body.transNum || '').trim() ? await giftOfBill(body, voucher, at, programs, now)
    : String(body.soBillNhap || '').trim() ? await giftOfUnseenBill(body, voucher, at, programs, now) : giftWithoutBill(voucher, at, programs, now);
  const saved = await store.insertIssue({
    ...gift, phutNhan: limitAt(at, programs, now), programId: program.id, maVoucher: voucher.maVoucher, maDiem: at.maDiem, soDienThoai, cachNhap, userId: req.userContext.userId, username: req.userContext.username, fullName: req.userContext.fullName
  });
  if (saved === 'voucher') fail('Voucher này vừa được phát ở quầy khác. Lấy tờ khác.', 409);
  if (saved === 'bill') fail('Bill này vừa nhận voucher ở quầy khác.', 409);
  await logAction(req, { module: MODULE, actionType: 'PHAT_VOUCHER', targetObject: voucher.maVoucher, description: `Phát voucher ${voucher.maVoucher} (${vn(gift.menhGia)} đ) ${gift.transNum ? `cho bill ${gift.transNum}` : gift.soBillNhap ? `cho bill ...${gift.soBillNhap.slice(-TAIL)}, chờ bill về để đối soát` : 'không nhập số bill'}${cachNhap ? `, mã voucher nhập bằng ${CACH_NHAP[cachNhap].toLowerCase()}` : ''}, siêu thị ${at.maDiem}, chương trình "${program.name}"` });
  res.status(201).json({ maVoucher: voucher.maVoucher, menhGia: gift.menhGia, transNum: gift.transNum || '', soBillNhap: gift.soBillNhap || '', homNay: (await store.listMine(req.userContext.userId, now.slice(0, 10))).map(toRow) });
}));

module.exports = router;
