// lib/tichDiemPhatVoucher.js — Đối chiếu phát voucher: so sổ phát ở quầy (app.VoucherIssues) với bill được tặng (dwh.LoyaltyLedger) và voucher đã bị tiêu
// (bản 17.0, bc-tich-diem.md mục 1.13, quy tắc A18). Chỉ dùng cho chương trình TẶNG VOUCHER, chương trình tích điểm không có phần này.
const { sql, getPool } = require('../db');
const { loadStoreScope } = require('./storeScope');
const { withRequestCache } = require('./reportHeavyDataCache');
const { listAppRedeemed } = require('./internalApiClient');
const { listIssues, listHandedCodes, nowVn } = require('./voucherIssueStore');
const { vn, dateVN, addDays, maskPhone, rulesHash } = require('./voucherIssueRules');

const USED_DOMAIN = 'voucher_thu_hoi'; // 1 dòng = 1 voucher đã dùng để trả tiền ở quầy (PMCRDRCV), job chạy 15 phút 1 lần
const LATE_MINUTES = 15; // phát sau giờ mua quá chừng này phút thì ghi là phát trễ
const JOB_LAG_MS = 15 * 60 * 1000; // bill vừa phát có thể chưa vào sổ của job, chưa vội kết luận

const RED = 'F8CBCB';
const YELLOW = 'FFF2CC';
const ORANGE = 'FCE4D6';
const GREY = 'EDEDED';
/** Các loại vấn đề, xếp theo mức nặng. nghi = nghi vấn, cần người xem lại. */
const VAN_DE = {
  tieuChuaPhat: { label: 'Đã tiêu, chưa phát cho bill nào', mau: RED, nghi: true },
  phatSai: { label: 'Phát không đúng chương trình', mau: RED, nghi: true, daPhat: true },
  chuaThuLai: { label: 'Khách trả hàng, chưa thu lại voucher', mau: RED, nghi: true, daPhat: true },
  phatTre: { label: 'Phát trễ', mau: YELLOW, nghi: true, daPhat: true },
  chuaPhat: { label: 'Bill được tặng, chưa phát', mau: ORANGE, nghi: false },
  doiDieuKien: { label: 'Điều kiện chương trình đổi sau khi phát', mau: GREY, nghi: false, daPhat: true },
  khongBill: { label: 'Đã phát, không có số bill', mau: GREY, nghi: false, daPhat: true }
};
const THU_TU = Object.keys(VAN_DE);
const TINH_TRANG_OPTIONS = [
  { value: 'daPhat', label: 'Đã phát' },
  { value: 'chuaPhat', label: 'Chưa phát' },
  { value: 'nghiVan', label: 'Nghi vấn' }
];

const vnText = (date) => new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const minuteOf = (text) => Date.parse(`${text.replace(' ', 'T')}:00Z`) / 60000;
const gioNgay = (text) => `${text.slice(11, 16)} ${dateVN(text.slice(0, 10))}`;

function durationText(minutes) {
  const ngay = Math.floor(minutes / 1440);
  const gio = Math.floor((minutes % 1440) / 60);
  const phut = minutes % 60;
  return [ngay && `${ngay} ngày`, gio && `${gio} giờ`, !ngay && phut && `${phut} phút`].filter(Boolean).join(' ');
}

/** Mọi bill được tặng của chương trình, đã xét bill trả và huỷ: số bill -> { menhGia lúc tặng, con: voucher khách còn được giữ, ngayTra... }. */
async function loadGiftedBills(program) {
  const { recordset } = await (await getPool('DWH')).request().input('id', sql.Int, program.id).query(`
    SELECT Loai, TransNum, BillGoc, CardId, StkId, MaDiem, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri, VoucherSau FROM dwh.LoyaltyLedger
    WHERE ProgramId = @id AND HinhThuc = 'VOUCHER' ORDER BY Ngay, Gio, TransNum, Loai DESC`);
  const bills = new Map();
  for (const r of recordset.filter(x => x.Loai === 'T')) {
    bills.set(r.TransNum, { transNum: r.TransNum, cardId: r.CardId, stkId: r.StkId, maDiem: r.MaDiem, ngay: r.Ngay, gio: r.Gio, giaTri: Number(r.GiaTri), giaTriCon: Number(r.GiaTri), menhGia: Number(r.VoucherSau), con: Number(r.VoucherSau), traLuc: null });
  }
  for (const r of recordset) {
    const bill = r.Loai === 'T' ? null : bills.get(r.BillGoc);
    if (!bill) continue;
    bill.con = Number(r.VoucherSau);
    bill.giaTriCon += Number(r.GiaTri);
    bill.traLuc = `${r.Ngay} ${r.Gio}`;
  }
  return bills;
}

/** Voucher trong các dải mã của chương trình đã bị tiêu từ ngày bắt đầu: mã -> { ngay, stkId, menhGia, quaApp }. */
async function loadUsedVouchers(program) {
  const used = new Map();
  const ranges = program.daiVoucher;
  if (!ranges.length) return { used, duSo: false, warnings: ['Chương trình chưa khai "Dải mã voucher" ở trang ETL "Chương trình tích điểm", nên báo cáo chưa tìm được voucher đã tiêu mà chưa phát cho bill nào.'] };
  const request = (await getPool('DWH')).request().input('domain', sql.VarChar(50), USED_DOMAIN).input('from', sql.Date, program.doiSoatTu);
  const where = ranges.map((r, i) => {
    request.input(`tu${i}`, sql.VarChar(24), r.tu).input(`den${i}`, sql.VarChar(24), r.den);
    return `(LEN(EntityCode) = ${r.tu.length} AND EntityCode >= @tu${i} AND EntityCode <= @den${i})`;
  });
  const { recordset } = await request.query(`
    SELECT EntityCode, CONVERT(CHAR(10), EventDate, 120) AS Ngay, JSON_VALUE(Dimensions, '$.StkId') AS StkId, TRY_CAST(JSON_VALUE(Measures, '$.ValueAmt') AS FLOAT) AS MenhGia
    FROM dwh.ReportFacts WITH (FORCESEEK) WHERE Domain = @domain AND EventDate >= @from AND (${where.join(' OR ')}) ORDER BY EventDate, Id`);
  for (const r of recordset) {
    const ma = String(r.EntityCode).trim().toUpperCase();
    if (!used.has(ma)) used.set(ma, { ngay: r.Ngay, stkId: String(r.StkId || '').trim(), menhGia: Math.round(Number(r.MenhGia) || 0), quaApp: false });
  }
  const warnings = [];
  let duSo = true;
  try {
    for (const v of await listAppRedeemed({ ranges, from: program.doiSoatTu })) {
      if (!used.has(v.maVoucher)) used.set(v.maVoucher, { ngay: vnText(new Date(v.luc)).slice(0, 10), stkId: '', menhGia: v.menhGia, quaApp: true });
    }
  } catch (err) {
    console.warn(`⚠️  [Phát voucher] Không đọc được voucher tiêu qua app: ${err.message}`);
    warnings.push('Chưa đọc được voucher tiêu qua app của đối tác, danh sách "Đã tiêu, chưa phát cho bill nào" có thể thiếu.');
    duSo = false;
  }
  return { used, duSo, warnings };
}

/** Ghép 3 nguồn. Trả { bills, issues, items, warnings }; item = 1 vấn đề. */
async function buildHandout(program, mapping) {
  const [bills, issues, { used, duSo, warnings }, handed] = await Promise.all([loadGiftedBills(program), listIssues(program.id), loadUsedVouchers(program), listHandedCodes(program.daiVoucher)]);
  const maDiemOfStk = new Map();
  for (const field of ['maStkMoi', 'maStkCu']) for (const [maDiem, info] of mapping) for (const stk of info[field]) if (!maDiemOfStk.has(stk)) maDiemOfStk.set(stk, maDiem);
  const nameOf = (maDiem, stkId) => (mapping.get(maDiem) || {}).tenSieuThi || (maDiem ? `${maDiem} (chưa khai tên)` : stkId ? `${stkId} (chưa khai ánh xạ)` : 'Tiêu qua app');
  const today = nowVn().slice(0, 10);
  const quyTac = rulesHash(program);
  const items = [];
  const add = (loai, x) => items.push({ loai, ...VAN_DE[loai], transNum: '', maVoucher: '', nguoiPhat: '', cardId: '', ...x });

  for (const [maVoucher, v] of used) {
    if (handed.has(maVoucher)) continue;
    const maDiem = maDiemOfStk.get(v.stkId) || null;
    add('tieuChuaPhat', { ngay: v.ngay, maDiem, stkId: v.stkId, maVoucher, menhGia: v.menhGia, chiTiet: `Tiêu ngày ${dateVN(v.ngay)} ${v.quaApp ? 'qua app của đối tác' : `tại ${nameOf(maDiem, v.stkId)}`}` });
  }

  for (const x of issues) {
    x.phatVn = vnText(x.phatLuc);
    x.tre = x.transNum ? minuteOf(x.phatVn) - minuteOf(`${x.billNgay} ${x.billGio}`) : 0;
    x.phatTre = x.tre > LATE_MINUTES;
    if (x.thuLaiLuc) continue;
    if (!x.transNum) {
      add('khongBill', { ngay: x.phatVn.slice(0, 10), maDiem: x.maDiem, stkId: x.stkId, maVoucher: x.maVoucher, menhGia: x.menhGia, nguoiPhat: x.nguoiPhat, issue: x, chiTiet: `Phát ${gioNgay(x.phatVn)}, thu ngân không nhập số bill nên không đối chiếu được` });
      continue;
    }
    const bill = bills.get(x.transNum);
    if (bill) bill.issue = x;
    const base = { maDiem: x.maDiem, stkId: x.stkId, transNum: x.transNum, maVoucher: x.maVoucher, menhGia: x.menhGia, nguoiPhat: x.nguoiPhat, cardId: x.cardId, issue: x };
    const tieu = used.has(x.maVoucher) ? `, voucher đã tiêu ngày ${dateVN(used.get(x.maVoucher).ngay)}` : '';
    // MKT sửa điều kiện hoặc danh sách thẻ sau khi phát: không phải thu ngân phát sai, vì lúc lưu trang quầy đã xét đủ điều kiện.
    const daDoi = !!x.quyTac && x.quyTac !== quyTac;
    const coTheDoi = daDoi || program.theoDanhSach;
    const doi = (ngay, tinh) => add('doiDieuKien', { ...base, ngay, chiTiet: `Đã phát ${vn(x.menhGia)} đ đúng điều kiện lúc đó, ${tinh}${tieu}` });
    if (!bill) {
      if (!program.lastRunAt || x.phatLuc >= new Date(program.lastRunAt - JOB_LAG_MS)) { /* chưa vội kết luận */ } else if (coTheDoi) doi(x.phatVn.slice(0, 10), 'nay bill không còn trong danh sách được tặng');
      else add('phatSai', { ...base, ngay: x.phatVn.slice(0, 10), chiTiet: `Bill không có trong danh sách được tặng của chương trình${tieu}` });
    } else if (bill.traLuc && bill.con < x.menhGia && !(daDoi && bill.giaTriCon > 0)) {
      x.chuaThuLai = true;
      add('chuaThuLai', { ...base, ngay: bill.traLuc.slice(0, 10), chiTiet: `${bill.giaTriCon > 0 ? `Bill chỉ còn ${vn(bill.giaTriCon)} đ` : 'Bill đã trả hết hoặc đã huỷ'}, ${bill.con ? `chỉ được voucher ${vn(bill.con)} đ` : 'không còn được tặng'}${tieu}` });
    } else if (bill.con !== x.menhGia && (daDoi || (coTheDoi && bill.giaTri === x.giaTriBill))) {
      doi(x.phatVn.slice(0, 10), `nay chương trình tính ${vn(bill.con)} đ`);
    } else if (bill.con !== x.menhGia) {
      add('phatSai', { ...base, ngay: x.phatVn.slice(0, 10), chiTiet: `Đã phát ${vn(x.menhGia)} đ, chương trình tính ${vn(bill.con)} đ` });
    }
    if (x.phatTre) add('phatTre', { ...base, ngay: x.phatVn.slice(0, 10), chiTiet: `Mua ${gioNgay(`${x.billNgay} ${x.billGio}`)}, phát ${gioNgay(x.phatVn)}, sau ${durationText(x.tre)}` });
  }

  for (const b of bills.values()) {
    b.tinhTrang = b.issue ? (b.issue.chuaThuLai ? 'Chưa thu lại voucher' : 'Đã phát') : b.con <= 0 ? 'Không còn được tặng' : 'Chưa phát';
    b.chuaPhat = !b.issue && b.con > 0 && b.ngay >= program.doiSoatTu;
    if (!b.issue && b.con > 0 && !b.chuaPhat) b.tinhTrang = 'Trước ngày đối soát';
    if (!b.chuaPhat) continue;
    const quaHan = today > addDays(b.ngay, program.soNgayNhan);
    if (quaHan) b.tinhTrang = 'Chưa phát, quá hạn nhận';
    add('chuaPhat', { ngay: b.ngay, maDiem: b.maDiem, stkId: b.stkId, transNum: b.transNum, menhGia: b.con, cardId: b.cardId, chiTiet: `Bill ${vn(b.giaTriCon)} đ lúc ${b.gio}${quaHan ? `, đã quá ${program.soNgayNhan} ngày được nhận` : ''}` });
  }
  const nghi = new Set(items.filter(i => i.nghi && i.transNum).map(i => i.transNum));
  for (const b of bills.values()) b.nghiVan = nghi.has(b.transNum);
  items.sort((a, b) => THU_TU.indexOf(a.loai) - THU_TU.indexOf(b.loai) || a.ngay.localeCompare(b.ngay) || String(a.maDiem || '').localeCompare(String(b.maDiem || '')) || a.transNum.localeCompare(b.transNum) || a.maVoucher.localeCompare(b.maVoucher));
  return { bills, issues, items, warnings, nameOf, duSoVoucher: duSo };
}

/** Nhiều sheet trong 1 lượt xuất gộp thì chỉ đọc 1 lần. */
const loadHandout = (program, mapping, filterValues) => withRequestCache(filterValues.__heavyDataCache, `phatVoucher:${program.id}`, () => buildHandout(program, mapping));

/** Điều kiện lọc siêu thị (gồm quyền xem) và mã thẻ, dùng chung cho mọi dòng của phần đối chiếu. */
async function makeStoreFilter(filterValues) {
  const scope = await loadStoreScope(filterValues);
  const chosen = new Set((Array.isArray(filterValues.maDiem) ? filterValues.maDiem : []).filter(Boolean).map(String));
  const maThe = String(filterValues.maThe || '').trim();
  return (x) => (!scope || scope.hasStk(x.stkId) || (!x.stkId && scope.hasMaDiem(x.maDiem))) && (!chosen.size || chosen.has(String(x.maDiem || ''))) && (!maThe || x.cardId === maThe);
}

const inRange = (ngay, range) => ngay >= range.from && ngay <= range.to;
const matchStatus = (x, status) => !status || (status === 'nghiVan' ? !!(x.nghi || x.nghiVan) : status === 'daPhat' ? !!(x.daPhat || x.issue) : x.loai ? x.loai === 'chuaPhat' : x.chuaPhat);

const DETAIL_COLUMNS = [
  { key: 'tinhTrangPhat', label: 'Tình trạng phát', width: 1.2 },
  { key: 'maVoucher', label: 'Số voucher', width: 1.3 },
  { key: 'nguoiPhat', label: 'Người phát', width: 1.3 },
  { key: 'gioPhat', label: 'Giờ phát', width: 1.2 },
  { key: 'soDienThoai', label: 'Số điện thoại', width: 1 }
];
function detailOf(bill) {
  if (!bill) return {};
  const x = bill.issue;
  return { tinhTrangPhat: bill.tinhTrang, ...(x ? { maVoucher: x.maVoucher, nguoiPhat: x.nguoiPhat, gioPhat: gioNgay(x.phatVn), soDienThoai: maskPhone(x.soDienThoai) } : {}) };
}

const PROBLEM_COLUMNS = [
  { key: 'stt', label: 'TT', width: 0.5 },
  { key: 'vanDe', label: 'Vấn đề', width: 1.8 },
  { key: 'ngay', label: 'Ngày', width: 0.9 },
  { key: 'tenSieuThi', label: 'Siêu thị', width: 1.6 },
  { key: 'soBill', label: 'Số bill', width: 1.4 },
  { key: 'maVoucher', label: 'Số voucher', width: 1.3 },
  { key: 'menhGia', label: 'Mệnh giá', width: 0.9 },
  { key: 'nguoiPhat', label: 'Người phát', width: 1.3 },
  { key: 'chiTiet', label: 'Chi tiết', width: 2.6 }
];
/** Số nghi vấn, không tính bill chưa phát và voucher phát không có số bill (2 loại này là chuyện bình thường). */
const countSuspects = (items) => items.filter(i => i.nghi).length;

const problemRows = (items, nameOf) => items.map(i => ({
  vanDe: i.label, ngay: dateVN(i.ngay), tenSieuThi: nameOf(i.maDiem, i.stkId), soBill: i.transNum, maVoucher: i.maVoucher, menhGia: i.menhGia, nguoiPhat: i.nguoiPhat, chiTiet: i.chiTiet, __rowFillColor: i.mau
}));

const STORE_COLUMNS = [
  { key: 'daPhat', label: 'Số bill đã phát', width: 0.9 },
  { key: 'chuaPhat', label: 'Số bill chưa phát', width: 0.9 },
  { key: 'pctPhat', label: '% đã phát', width: 0.8, format: 'percent', decimals: 1 },
  { key: 'tienChuaPhat', label: 'Tiền voucher chưa phát', width: 1.1 },
  { key: 'khongBill', label: 'Số voucher phát không có số bill', width: 1 },
  { key: 'nghiVan', label: 'Số nghi vấn', width: 0.8 }
];
const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

/** Cộng theo siêu thị: bill theo ngày mua, nghi vấn theo ngày xảy ra. Trả Map khoá -> số liệu; khoá = mã điểm, hoặc "|mã kho" khi chưa khai ánh xạ. */
function sumByStore(bills, items) {
  const out = new Map();
  const of = (x) => {
    const key = x.maDiem || `|${x.stkId || ''}`;
    if (!out.has(key)) out.set(key, { maDiem: x.maDiem || null, stkId: x.stkId || '', daPhat: 0, chuaPhat: 0, tienChuaPhat: 0, khongBill: 0, nghiVan: 0 });
    return out.get(key);
  };
  for (const b of bills) {
    if (b.issue) of(b).daPhat += 1;
    else if (b.chuaPhat) { const s = of(b); s.chuaPhat += 1; s.tienChuaPhat += b.con; }
  }
  for (const i of items) {
    if (i.nghi) of(i).nghiVan += 1;
    if (i.loai === 'khongBill') of(i).khongBill += 1;
  }
  for (const s of out.values()) s.pctPhat = percent(s.daPhat, s.daPhat + s.chuaPhat);
  return out;
}
function sumTotals(rows) {
  const t = { daPhat: 0, chuaPhat: 0, tienChuaPhat: 0, khongBill: 0, nghiVan: 0 };
  for (const r of rows) for (const k of Object.keys(t)) t[k] += r[k] || 0;
  return { ...t, pctPhat: percent(t.daPhat, t.daPhat + t.chuaPhat) };
}

const PERSON_COLUMNS = [
  { key: 'stt', label: 'TT', width: 0.5 },
  { key: 'nguoiPhat', label: 'Người phát', width: 1.6 },
  { key: 'tenSieuThi', label: 'Siêu thị', width: 1.8 },
  { key: 'soTo', label: 'Số voucher đã phát', width: 0.9 },
  { key: 'tien', label: 'Tiền voucher đã phát', width: 1.2 },
  { key: 'khongBill', label: 'Không nhập số bill', width: 0.9 },
  { key: 'pctKhongBill', label: '% không nhập số bill', width: 0.9, format: 'percent', decimals: 1 },
  { key: 'tre', label: `Phát trễ quá ${LATE_MINUTES} phút`, width: 0.9 },
  { key: 'pctTre', label: '% phát trễ', width: 0.8, format: 'percent', decimals: 1 },
  { key: 'coSdt', label: 'Có số điện thoại', width: 0.9 },
  { key: 'pctSdt', label: '% có số điện thoại', width: 0.9, format: 'percent', decimals: 1 },
  { key: 'chuaThuLai', label: 'Khách trả hàng, chưa thu lại', width: 1.1 },
  { key: 'daThuLai', label: 'Số voucher đã thu lại', width: 0.9 }
];
const PERSON_KEYS = ['soTo', 'tien', 'khongBill', 'tre', 'coSdt', 'chuaThuLai', 'daThuLai'];
const withPercents = (r) => ({ ...r, pctKhongBill: percent(r.khongBill, r.soTo), pctTre: percent(r.tre, r.soTo), pctSdt: percent(r.coSdt, r.soTo) });

/** Theo người phát và siêu thị, tính theo ngày phát. Tờ đã thu lại không tính là đã phát, chỉ đếm ở cột cuối. */
function sumByPerson(issues, nameOf) {
  const out = new Map();
  for (const x of issues) {
    const key = `${x.userId}|${x.maDiem}`;
    if (!out.has(key)) out.set(key, { nguoiPhat: x.nguoiPhat, tenSieuThi: nameOf(x.maDiem, x.stkId), maDiem: x.maDiem, soTo: 0, tien: 0, khongBill: 0, tre: 0, coSdt: 0, chuaThuLai: 0, daThuLai: 0 });
    const r = out.get(key);
    if (x.thuLaiLuc) { r.daThuLai += 1; continue; }
    r.soTo += 1; r.tien += x.menhGia; r.khongBill += x.transNum ? 0 : 1; r.tre += x.phatTre ? 1 : 0; r.coSdt += x.soDienThoai ? 1 : 0; r.chuaThuLai += x.chuaThuLai ? 1 : 0;
  }
  return [...out.values()].map(withPercents).sort((a, b) => a.maDiem.localeCompare(b.maDiem) || a.nguoiPhat.localeCompare(b.nguoiPhat));
}
function personTotal(rows) {
  const t = Object.fromEntries(PERSON_KEYS.map(k => [k, rows.reduce((n, r) => n + r[k], 0)]));
  return withPercents(t);
}

/** Lọc theo khoảng ngày, siêu thị, mã thẻ, tình trạng phát. */
async function filterHandout(handout, range, filterValues) {
  const keep = await makeStoreFilter(filterValues);
  const status = filterValues.tinhTrangPhat || '';
  return {
    bills: [...handout.bills.values()].filter(b => inRange(b.ngay, range) && keep(b)),
    issues: handout.issues.filter(x => inRange(x.phatVn.slice(0, 10), range) && keep(x)),
    items: handout.items.filter(i => inRange(i.ngay, range) && keep(i) && matchStatus(i, status))
  };
}

module.exports = {
  LATE_MINUTES, VAN_DE, TINH_TRANG_OPTIONS, loadHandout, filterHandout, matchStatus, DETAIL_COLUMNS, detailOf, PROBLEM_COLUMNS, countSuspects, problemRows, STORE_COLUMNS, sumByStore, sumTotals, PERSON_COLUMNS, sumByPerson, personTotal
};
