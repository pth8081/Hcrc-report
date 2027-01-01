// lib/voucherIssueRules.js — Bill này được phát voucher bao nhiêu (bản 17.0, bc-tich-diem.md mục 1.13). Không đọc ghi CSDL.
// Quầy phát NGAY lúc khách mua, trong khi job tích điểm 5 phút mới tính 1 lần, nên phải tự xét ở đây. Kết quả phải GIỐNG etl/lib/loyaltyCalc.js
// (storeInScope, cardRule, voucherOf, chooseProgram, reversalRows): sửa thì sửa cả 2, nếu không báo cáo sẽ ghi "phát sai mệnh giá".
const OPEN_TIME = '05:00';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const dateVN = (iso) => iso.split('-').reverse().join('/');
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const minuteOf = (text) => Date.parse(`${text.replace(' ', 'T')}:00Z`) / 60000; // 'YYYY-MM-DD HH:MM'
const addMinutes = (text, n) => new Date((minuteOf(text) + n) * 60000).toISOString().slice(0, 16).replace('T', ' ');
const isOverdue = (bill, now, phut) => minuteOf(now) - minuteOf(`${bill.ngay} ${bill.gio}`) > phut;
const overdueText = (bill, phut) => `Khách mua lúc ${bill.gio} ngày ${dateVN(bill.ngay)}, đã quá ${vn(phut)} phút được nhận voucher.`;
/** Khách còn được đến nhận vào ngày nào sau ngày mua: 60 phút thì bill 23h30 nhận được tới 0h30 hôm sau. */
const pickupDays = (program) => Math.ceil(program.soPhutNhan / 1440);
const isVoucher = (program) => program.hinhThuc === 'VOUCHER';

/** Mã voucher như DSMART lưu: máy quét đọc thừa 1 chữ C ở đầu. */
const normalizeVoucherCode = (code) => String(code ?? '').trim().toUpperCase().replace(/^C/, '');
const inRanges = (ranges, ma) => ranges.some(r => ma.length === r.tu.length && ma >= r.tu && ma <= r.den);

/** Số điện thoại Việt Nam, không bắt buộc. Trống = null. */
function normalizePhone(input) {
  const raw = String(input ?? '').replace(/[\s.-]/g, '');
  if (!raw) return null;
  const phone = raw.replace(/^\+?84/, '0');
  if (!/^0\d{8,10}$/.test(phone)) throw Object.assign(new Error('Số điện thoại chưa đúng. Kiểm tra lại, hoặc để trống ô này.'), { isInvalidInput: true });
  return phone;
}
const maskPhone = (phone) => (phone ? `${'*'.repeat(phone.length - 3)}${phone.slice(-3)}` : '');

const lastMinute = (p) => {
  const endOfDay = `${p.denNgayKhai} 23:59`;
  return p.ketThucLuc && p.ketThucLuc < endOfDay ? p.ketThucLuc : endOfDay;
};
const inTime = (p, luc) => luc >= `${p.tuNgay} ${OPEN_TIME}` && luc <= lastMinute(p);

function storeInScope(p, maDiem, loaiChuoi) {
  const chuoi = String(loaiChuoi || '').trim().toUpperCase();
  if (chuoi === 'KHO') return false;
  if (p.phamVi === 'STORES') return p.maDiemList.split(',').map(s => s.trim()).includes(maDiem);
  return p.phamVi === 'ALL' || p.phamVi === chuoi;
}

const levelOf = (dieuKien, amount) => dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den));

/** Chương trình còn bill được nhận voucher ở thời điểm này. */
const canPickUp = (p, now) => `${p.tuNgay} ${OPEN_TIME}` <= now && now <= addMinutes(lastMinute(p), p.soPhutNhan);

/** cardRules: { programId: { menhGia } } của các chương trình theo danh sách thẻ mà thẻ này được áp dụng vào ngày mua. */
function giftOf(p, bill, cardRules) {
  const rule = p.theoDanhSach ? cardRules[p.id] : { menhGia: null };
  if (!rule) return null;
  if (rule.menhGia !== null) return { dieuKien: 0, menhGia: rule.menhGia };
  const index = levelOf(p.dieuKien, bill.giaTri);
  return index < 0 ? null : { dieuKien: index + 1, menhGia: p.dieuKien[index].menhGia };
}

/** Voucher còn được giữ sau các lần trả hàng, xét theo các mức LÚC TẶNG, không bao giờ tăng. */
function afterReturns(gift, levels, bill, soNgayTra) {
  const hanTra = addDays(bill.ngay, soNgayTra);
  const returns = bill.traHang.filter(r => r.ngay <= hanTra).sort((a, b) => `${a.ngay} ${a.gio} ${a.transNum}`.localeCompare(`${b.ngay} ${b.gio} ${b.transNum}`));
  let conTien = bill.giaTri;
  let menhGia = gift.menhGia;
  for (const r of returns) {
    conTien = Math.max(0, conTien - r.giaTri);
    if (conTien <= 0) menhGia = 0;
    else if (gift.dieuKien !== 0) {
      const index = levelOf(levels, conTien);
      menhGia = Math.min(menhGia, index < 0 ? 0 : levels[index].menhGia);
    }
  }
  return { conTien, menhGia };
}

function whyNot(programs, bill, maDiem, loaiChuoi, cardRules) {
  const luc = `${bill.ngay} ${bill.gio}`;
  const byTime = programs.filter(p => inTime(p, luc));
  if (!byTime.length) return `Bill mua lúc ${bill.gio} ngày ${dateVN(bill.ngay)}, ngoài thời gian của chương trình.`;
  const byStore = byTime.filter(p => storeInScope(p, maDiem, loaiChuoi));
  if (!byStore.length) return 'Siêu thị này không nằm trong chương trình.';
  const byCard = byStore.filter(p => !p.theoDanhSach || cardRules[p.id]);
  if (!byCard.length) return 'Chương trình chỉ tặng cho thẻ trong danh sách, bill này không dùng thẻ đó.';
  const min = Math.min(...byCard.flatMap(p => p.dieuKien.map(c => c.tu)));
  return bill.giaTri < min ? `Bill ${vn(bill.giaTri)} đ, chương trình yêu cầu từ ${vn(min)} đ.` : `Bill ${vn(bill.giaTri)} đ không nằm trong mức được tặng nào của chương trình.`;
}

/**
 * programs: mọi chương trình (tichDiemRunner.js:loadPrograms). owned: dòng "được tặng" job đã tính cho bill này, hoặc null: { programId, dieuKien, menhGia, levels }.
 * now: giờ Việt Nam 'YYYY-MM-DD HH:MM', null = không xét số phút được nhận (bill về sau khi đã phát). Trả { ok: true, program, menhGia, giaTriCon } hoặc { ok: false, message }.
 */
function decideGift({ programs, bill, owned, maDiem, loaiChuoi, cardRules, now }) {
  const no = (message) => ({ ok: false, message });
  if (bill.daHuy) return no('Bill đã huỷ, không được tặng voucher.');
  const vouchers = programs.filter(isVoucher);
  let program = null;
  let gift = null;
  let levels = null;
  if (owned) {
    program = vouchers.find(p => p.id === owned.programId);
    if (!program) return no('Chương trình của bill này không còn nữa.');
    gift = { dieuKien: owned.dieuKien, menhGia: owned.menhGia };
    levels = owned.levels;
  } else {
    const running = vouchers.filter(p => p.isActive);
    const luc = `${bill.ngay} ${bill.gio}`;
    for (const p of running) {
      if (!inTime(p, luc) || !storeInScope(p, maDiem, loaiChuoi) || !(bill.giaTri > 0)) continue;
      const g = giftOf(p, bill, cardRules);
      if (g && (!gift || g.menhGia > gift.menhGia || (g.menhGia === gift.menhGia && p.id < program.id))) { program = p; gift = g; }
    }
    if (!program) return no(running.length ? whyNot(running, bill, maDiem, loaiChuoi, cardRules) : 'Hiện không có chương trình tặng voucher nào đang chạy.');
    levels = program.dieuKien;
  }
  const { conTien, menhGia } = afterReturns(gift, levels, bill, program.soNgayTra);
  if (menhGia <= 0) return no(`Khách đã trả hàng, bill còn ${vn(conTien)} đ nên không còn được tặng voucher.`);
  if (now && isOverdue(bill, now, program.soPhutNhan)) return no(overdueText(bill, program.soPhutNhan));
  return { ok: true, program, menhGia, giaTriCon: conTien, mucTang: { ...(gift.dieuKien === 0 ? { the: gift.menhGia } : { muc: levels }), phut: program.soPhutNhan } };
}

/** Mệnh giá còn được giữ theo mức LÚC PHÁT (decideGift trả ở mucTang). amounts: tiền bill lúc mua và sau từng lần trả hàng; không bao giờ tăng lại, như afterReturns(). */
const giftAtIssue = (mucTang, amounts) => Math.min(...amounts.map(a => giftForAmount(mucTang, a)));

function giftForAmount(mucTang, amount) {
  if (!(amount > 0)) return 0;
  if (mucTang.the !== undefined) return mucTang.the;
  const index = levelOf(mucTang.muc, amount);
  return index < 0 ? 0 : mucTang.muc[index].menhGia;
}

/** Theo điều kiện ĐANG khai thì bill này có được tặng không. cardRule: { menhGia } của thẻ ở chương trình theo danh sách, null = thẻ không được áp dụng. */
const qualifiesNow = (p, bill, maDiem, loaiChuoi, cardRule) => inTime(p, `${bill.ngay} ${bill.gio}`) && storeInScope(p, maDiem, loaiChuoi) && !!giftOf(p, bill, { [p.id]: cardRule });

/** Tờ này nằm trong dải mã của 1 chương trình KHÁC đang phát. */
const inOtherRanges = (open, program, ma) => open.some(p => p.id !== program.id && inRanges(p.daiVoucher, ma));

/** Số giờ từ lúc mua bill này tới lúc phát voucher. */
const hoursFromBill = (bill, phatLuc) => (phatLuc.getTime() - Date.parse(`${bill.ngay}T${bill.gio}:00+07:00`)) / 3600000;
/** Số phút từ lúc mua tới lúc phát, bỏ phần giây như lúc xét ở quầy: mua 10:00, phát 11:00:40 là 60 phút. */
const minutesFromBill = (bill, phatLuc) => Math.floor(hoursFromBill(bill, phatLuc) * 60);
/** Bill mua SAU lúc phát thì không thể là bill thu ngân đã nhập (gõ nhầm quầy, quầy kia sau này mới ra số đó). Cho đồng hồ quầy lệch 12 phút. */
const boughtAfterIssue = (bill, phatLuc) => hoursFromBill(bill, phatLuc) < -0.2;

/** Thu ngân nhập 6 số cuối (số thứ tự), hoặc quét mã vạch trên bill ra đủ 18 ký tự: 248TG2212612011725 = siêu thị, quầy, 221 bán lẻ, năm tháng, số thứ tự (bản 18.1).
 *  Mỗi quầy đếm số riêng và số lặp lại hằng tháng, nên 6 số chỉ có nghĩa khi kèm siêu thị và số phút được nhận. */
const TAIL = 6;
const isFull = (so) => so.length === 18;
/** Chuẩn hoá số thu ngân nhập: 6 số cuối hoặc đủ 18 ký tự; null = nhập chưa đúng. */
function readTypedBill(value) {
  const so = String(value || '').replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z0-9]*\d{6}$/.test(so) || so.length > 18) return null;
  return isFull(so) ? so : so.slice(-TAIL);
}
/** Số này có thể là của 1 bill vừa mua mà chưa về trung tâm không. Trả lý do không nhận, null = được. */
function unseenBillProblem(so, today) {
  if (/^0+$/.test(so.slice(-TAIL))) return 'Không có bill số này. Kiểm tra lại số trên bill của khách.';
  if (!isFull(so)) return null;
  if (so.slice(5, 8) !== '221') return 'Số này không phải bill bán lẻ. Nhập 6 số cuối in trên bill của khách.';
  return [today, addDays(today, -1)].some(d => so.slice(8, 12) === d.slice(2, 4) + d.slice(5, 7)) ? null : 'Không có bill này, hoặc bill mua từ tháng trước. Kiểm tra lại số trên bill của khách.';
}

/**
 * Phát không nhập số bill (chương trình không bắt buộc), hoặc bill chưa về trung tâm (choBill = true): tìm chương trình theo dải mã của voucher, rồi theo mệnh giá. open: các chương trình đang phát ở siêu thị này.
 * Không biết bill nào nên không xét được điều kiện giá trị bill.
 */
function programWithoutBill(open, voucher, choBill = false) {
  const no = (message) => ({ ok: false, message });
  if (!open.length) return no('Siêu thị này hiện không có chương trình tặng voucher nào.');
  const owner = open.filter(p => inRanges(p.daiVoucher, voucher.maVoucher));
  const candidates = owner.length ? owner : open.filter(p => !p.daiVoucher.length);
  if (!candidates.length) return no('Voucher này không thuộc chương trình nào đang chạy. Lấy tờ của chương trình.');
  const fit = candidates.filter(p => p.theoDanhSach || p.dieuKien.some(c => c.menhGia === voucher.menhGia));
  if (!fit.length) return no(`Chương trình không tặng voucher mệnh giá ${vn(voucher.menhGia)} đ. Lấy tờ khác.`);
  if (choBill) return { ok: true, program: fit.reduce((a, b) => (a.id < b.id ? a : b)), menhGia: voucher.menhGia }; // nhiều chương trình trùng mệnh giá thì bill về sẽ sửa lại cho đúng
  if (fit.length > 1) return no('Đang có nhiều chương trình tặng mệnh giá này. Nhập số bill để hệ thống biết bill thuộc chương trình nào.');
  if (fit[0].batBuocBill) return no(`Chương trình "${fit[0].name}" bắt buộc nhập số bill.`);
  return { ok: true, program: fit[0], menhGia: voucher.menhGia };
}

module.exports = { vn, dateVN, addDays, minuteOf, pickupDays, canPickUp, isVoucher, normalizeVoucherCode, inRanges, normalizePhone, maskPhone, storeInScope, decideGift, programWithoutBill, giftAtIssue, qualifiesNow, inOtherRanges, TAIL, isFull, readTypedBill, unseenBillProblem, isOverdue, overdueText, hoursFromBill, minutesFromBill, boughtAfterIssue };
