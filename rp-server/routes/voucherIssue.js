// routes/voucherIssue.js — Trang "Phát voucher" cho thu ngân (bản 17.0, bc-tich-diem.md mục 1.13). Quét voucher, nhập 8 số cuối của bill, lưu. Chưa thấy bill vẫn phát được, hệ thống đối soát sau.
// Số bill bắt buộc hay không là tuỳ từng chương trình, khai ở trang ETL (người dùng chốt 30/12/2026: mặc định không bắt buộc).
// Mọi điều kiện xét lại ở đây lúc lưu, không tin số liệu trình duyệt gửi lên. Không ghi gì vào DSMART, không thu hồi, không đổi trạng thái voucher (người dùng chốt 30/12/2026).
const express = require('express');
const { requireAuth, requireMenuAccess } = require('../lib/auth');
const { loadDiemStkMapping } = require('../lib/diemStkMapping');
const { loadPrograms } = require('../lib/tichDiemRunner');
const { conditionText } = require('../lib/tichDiemVoucher');
const { lookupVoucher, billExists } = require('../lib/voucherIssueDsmart');
const { logAction } = require('../lib/auditLog');
const { TAIL, isFull, readTypedBill, addDays, vn, dateVN, inRanges, normalizePhone, maskPhone, storeInScope, decideGift, programWithoutBill, inOtherRanges, unseenBillProblem } = require('../lib/voucherIssueRules');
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

const readBillNumber = (value) => readTypedBill(value) || fail('Nhập đủ 8 số cuối của bill.');
const FRESH_MINUTES = 60; // bill mua trong 1 giờ qua mà đúng 8 số cuối thì chính là bill của khách
const minutesAgo = (bill) => Math.max(0, Math.round((Date.now() - Date.parse(`${bill.ngay}T${bill.gio}:00+07:00`)) / 60000));
const isFresh = (x) => minutesAgo(x.bill) <= FRESH_MINUTES;

/** Các bill của siêu thị này đúng 8 số cuối. Quét được đủ số bill thì chỉ lấy đúng bill đó nếu có. Không thấy bill nào còn hạn thì tìm từ đầu tháng, để nói rõ bill đã quá hạn. */
async function searchBills(so, at, programs, today) {
  const query = { so: so.slice(-TAIL), maDiem: at.maDiem, programs, today };
  let found = await store.findBills(query);
  if (!found.length) found = await store.findBills({ ...query, tuNgay: `${addDays(today, -1).slice(0, 8)}01` });
  const exact = isFull(so) && found.filter(x => x.bill.transNum === so);
  return exact && exact.length ? exact : found;
}
/** Bill tìm thấy chắc là bill của khách: đúng cả 18 ký tự đã quét, hoặc đúng 8 số cuối và vừa mua. */
const isCustomers = (so, x) => (isFull(so) ? x.bill.transNum === so : isFresh(x));
/** Bill của khách chưa về thì có được phát theo số vừa nhập không. Trả lý do không được, null = được. */
async function unseenProblem(so, at, today) {
  const issue = await store.issueOfTyped(so, at.maDiem);
  if (issue) return alreadyGiven(issue);
  const problem = unseenBillProblem(so, today);
  if (problem) return problem;
  return isFull(so) && (await billExists(so)) ? 'Bill này không được tặng voucher: đã quá số ngày được nhận, mua trước khi có chương trình, hoặc là bill của siêu thị khác.' : null;
}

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
  const today = store.nowVn().slice(0, 10);
  const programs = await loadPrograms();
  const found = await searchBills(so, at, programs, today);
  const arrived = found.some(x => isCustomers(so, x));
  const problem = arrived ? null : await unseenProblem(so, at, today);
  if (!found.length && problem) fail(problem);
  const bills = [];
  for (const x of found) {
    const result = await evaluate(x, { ...at, programs, today });
    const issue = await store.issueOfBill(x.bill, at.maDiem);
    bills.push({
      transNum: x.bill.transNum, ngay: x.bill.ngay, gio: x.bill.gio, giaTri: x.bill.giaTri, coThe: !!x.bill.cardId, phutTruoc: minutesAgo(x.bill),
      ...(issue ? { ok: false, message: alreadyGiven(issue) }
        : result.ok ? { ok: true, menhGia: result.menhGia, giaTriCon: result.giaTriCon, chuongTrinh: result.program.name } : { ok: false, message: result.message })
    });
  }
  const chuaVe = !arrived && !problem; // bill của khách có thể chưa về trung tâm, được phát theo số vừa nhập
  // 2 quầy trùng 8 số cuối: chỉ chọn sẵn khi chắc là bill của khách, còn lại thu ngân nhìn giờ mua và số tiền để chọn.
  const chon = bills.length === 1 && (arrived || (!chuaVe && !isFull(so) && !(await store.issueOfTyped(so, at.maDiem)))) ? bills[0].transNum : '';
  res.json({ bills, chuaVe, chon, ghiChu: problem && !chon ? problem : '' });
}));

const alreadyGiven = (issue) => `Bill này đã nhận voucher ${issue.maVoucher} lúc ${timeVn(issue.phatLuc)}, người phát: ${issue.nguoiPhat}.`;

/** Phát theo số bill: tra lại bill rồi xét điều kiện, mệnh giá, dải mã. */
async function giftOfBill(body, voucher, at, programs, today) {
  const transNum = String(body.transNum).trim().toUpperCase();
  const found = (await store.findBills({ so: transNum, maDiem: at.maDiem, programs, today })).find(x => x.bill.transNum === transNum);
  if (!found) fail('Không tìm thấy bill này nữa. Nhập lại số bill.', 404);
  const issue = await store.issueOfBill(found.bill, at.maDiem);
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

/** Bill của khách chưa về trung tâm. Tìm lại 1 lần: vừa về thì phát như bill bình thường, chưa về thì ghi số thu ngân nhập để đối soát sau. */
async function giftOfUnseenBill(body, voucher, at, programs, today) {
  const so = readBillNumber(body.soBillNhap);
  const found = await searchBills(so, at, programs, today);
  const arrived = found.filter(x => isCustomers(so, x));
  if (arrived.length === 1) return giftOfBill({ transNum: arrived[0].bill.transNum }, voucher, at, programs, today);
  // Chỉ bill thu ngân đã nhìn thấy mới được coi là "không phải bill này".
  const daXem = Array.isArray(body.daXem) ? body.daXem.map(String) : [];
  if (arrived.length || found.some(x => !daXem.includes(x.bill.transNum))) fail('Có bill vừa về máy chủ. Bấm "Tìm bill" rồi chọn đúng bill của khách.', 409);
  const problem = await unseenProblem(so, at, today);
  if (problem) fail(problem, 409);
  // Giữ các chương trình đang phát ở siêu thị này và mức tặng lúc phát: MKT sửa trước khi bill về thì không tính là thu ngân phát sai (quy tắc A18). khongPhai: bill trùng 8 số cuối mà thu ngân đã xem và nói là không phải.
  return { ...giftWithoutBill(voucher, at, programs, today, true), soBillNhap: so, mucTang: { lucPhat: runningAt(at, programs, today).map(p => ({ id: p.id, muc: p.dieuKien })), khongPhai: found.map(x => x.bill.transNum) } };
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
  await logAction(req, { module: MODULE, actionType: 'PHAT_VOUCHER', targetObject: voucher.maVoucher, description: `Phát voucher ${voucher.maVoucher} (${vn(gift.menhGia)} đ) ${gift.transNum ? `cho bill ${gift.transNum}` : gift.soBillNhap ? `cho bill ...${gift.soBillNhap.slice(-TAIL)}, chờ bill về để đối soát` : 'không nhập số bill'}${cachNhap ? `, mã voucher nhập bằng ${CACH_NHAP[cachNhap].toLowerCase()}` : ''}, siêu thị ${at.maDiem}, chương trình "${program.name}"` });
  res.status(201).json({ maVoucher: voucher.maVoucher, menhGia: gift.menhGia, transNum: gift.transNum || '', soBillNhap: gift.soBillNhap || '', homNay: (await store.listMine(req.userContext.userId, today)).map(toRow) });
}));

module.exports = router;
