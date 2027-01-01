// lib/voucherIssuePending.js — Voucher đã phát mà lúc đó DSMART trung tâm chưa có bill, thu ngân nhập 6 số cuối (bản 18.1) hoặc quét đủ 18 ký tự (bản 17.4, quy tắc A18, bc-tich-diem.md mục 1.13).
// Bill về thì ghép vào, dòng phát thành như phát bình thường. 6 số cuối: lấy bill đúng mức tặng, mua trong số phút được nhận trước lúc phát, gần lúc phát nhất; bill ngoài số phút đó không ghép (người dùng chốt 01/01/2027).
// Số đủ 18 ký tự mà sai vài ký tự đầu thì ghép khi khớp ít nhất 8 số cuối. Quá LATE_HOURS vẫn không có thì báo cáo ghi "Không tìm thấy bill".
const cron = require('node-cron');
const { isSchedulerLeader } = require('./clusterLeader');
const { TAIL, isFull, addDays, decideGift, minutesFromBill, boughtAfterIssue } = require('./voucherIssueRules');
const store = require('./voucherIssueStore');

const LATE_HOURS = 6; // siêu thị đóng cửa 22h, email đối soát đi lúc 7h30: đủ để không nhắc oan bill về muộn
const GIVE_UP_DAYS = 10;
const RETRY_HOURLY_AFTER_HOURS = 2; // dòng chờ lâu thì chỉ tìm lại mỗi giờ 1 lần, đỡ quét DSMART
const MAX_ROWS = 200;
const MAX_WRONG = 4; // số đủ 18 ký tự mà sai vài ký tự đầu (người dùng chốt 30/12/2026)
const FULL_TAIL = 8; // và phải khớp ít nhất 8 số cuối (người dùng chốt 30/12/2026)
const CLOSE_MINUTES = 15; // bill mua sát lúc phát thì ghép ngay
const CLOSER_WAIT_HOURS = 1; // bill mua lâu hơn, hoặc mua sau lúc phát, thì chờ thêm, phòng khi bill gần hơn còn đang về

const hoursSince = (date) => (Date.now() - date.getTime()) / 3600000;
const isLate = (issue) => hoursSince(issue.phatLuc) > LATE_HOURS;
const MISSING_HOURS = LATE_HOURS + 0.25; // vừa quá 6 giờ thì có 3 lượt ghép rồi báo cáo mới kết luận
const isMissing = (issue) => hoursSince(issue.phatLuc) > MISSING_HOURS;
const dueNow = (issue, now) => { const h = hoursSince(issue.phatLuc); return h < RETRY_HOURLY_AFTER_HOURS || (h > LATE_HOURS && h <= MISSING_HOURS) || now.getMinutes() < 5; };
const vnTime = (date) => new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');

/** Số ký tự khác nhau giữa số đủ 18 ký tự đã nhập và số bill thật; không cùng 8 số cuối thì Infinity. */
function wrongChars(typed, transNum) {
  if (typed.length !== transNum.length || typed.slice(-FULL_TAIL) !== transNum.slice(-FULL_TAIL)) return Infinity;
  return [...typed].filter((c, i) => c !== transNum[i]).length;
}
/** Bill này có thể là bill mà người phát định nhập: đúng số, hoặc số đủ 18 ký tự sai vài ký tự đầu; mua trong `minutes` phút trước lúc phát. */
function isNear(issue, bill, minutes) {
  const typed = issue.soBillNhap;
  return store.mayBelong(isFull(typed) && wrongChars(typed, bill.transNum) <= MAX_WRONG ? { ...issue, soBillNhap: bill.transNum } : issue, bill, minutes);
}

/** Ghép 1 lần phát, trả true nếu ghép được. Bill không đủ điều kiện vẫn ghép để báo cáo nêu rõ. */
async function resolveOne(issue, programs) {
  const now = vnTime(issue.phatLuc);
  // Xét theo các chương trình đang phát ở siêu thị này LÚC PHÁT, đúng mức tặng lúc đó. Không được mới xét theo chương trình hiện nay.
  const levels = new Map(((issue.mucTang || {}).lucPhat || []).map(x => [x.id, x]));
  const atIssue = programs.filter(p => levels.has(p.id)).map(p => ({ ...p, isActive: true, dieuKien: levels.get(p.id).muc, soPhutNhan: levels.get(p.id).phut || p.soPhutNhan, phamVi: 'STORES', maDiemList: issue.maDiem }));
  const giftFor = async ({ bill, owned }) => {
    const cardRules = await store.loadCardRules(programs, bill);
    // now: null = không xét giờ ở đây, inTime() xét sau. Số đủ 18 ký tự quá giờ vẫn ghép, báo cáo ghi "Phát quá ... phút".
    const decide = (list, own) => { const r = decideGift({ programs: list, bill, owned: own, maDiem: issue.maDiem, loaiChuoi: issue.loaiChuoi, now: null, cardRules }); return r.ok ? r : null; };
    const then = decide(atIssue, null);
    return then && then.menhGia === issue.menhGia ? then : decide(programs, owned) || then;
  };
  // Số phút được nhận lấy theo lúc phát. Lần phát trước bản 17.7 không có số này thì để trống, không xét theo số đang khai.
  const limitOf = (gift) => (levels.get(gift.program.id) || {}).phut;
  const withLimit = (gift) => { if (!gift) return null; const { phut, ...mucTang } = gift.mucTang; const lucPhat = limitOf(gift); return { ...gift, mucTang: lucPhat ? { ...mucTang, phut: lucPhat } : mucTang }; };
  const before = (x) => minutesFromBill(x.bill, issue.phatLuc);
  const inTime = (x) => before(x) <= ((x.gift && limitOf(x.gift)) || store.limitMinutes(issue));
  const attach = (x, gift) => store.attachBill(issue.id, x.bill, withLimit(gift), gift && gift.menhGia === issue.menhGia ? gift.program.id : issue.programId);

  // 6 số cuối chỉ tìm trong số phút được nhận. Đủ 18 ký tự thì biết chắc là bill nào nên tìm tới 1 ngày, bill quá giờ báo cáo ghi "Phát quá ... phút".
  const range = isFull(issue.soBillNhap) ? store.wideMinutes(issue) : store.limitMinutes(issue);
  const found = await store.findBills({ maDiem: issue.maDiem, programs, now, tuNgay: addDays(now.slice(0, 10), -Math.ceil(range / 1440)), so: issue.soBillNhap.slice(-TAIL) });
  const free = [];
  for (const x of found.filter(y => isNear(issue, y.bill, range))) if (!(await store.issueOfTransNum(x.bill.transNum))) free.push({ ...x, gift: await giftFor(x), wrong: wrongChars(issue.soBillNhap, x.bill.transNum) });
  // Gần lúc phát nhất trước. Bill mua SAU lúc phát (đồng hồ quầy lệch) chỉ xét khi không còn bill nào khác.
  const rank = (x) => (before(x) >= 0 ? before(x) : 1e6 - before(x));
  free.sort((a, b) => rank(a) - rank(b));
  const fits = free.filter(x => x.gift && x.gift.menhGia === issue.menhGia);

  if (!isFull(issue.soBillNhap)) {
    // Không có bill nào vừa trong số phút được nhận vừa đúng mức thì chờ hết LATE_HOURS mới ghép bill trong số phút mà sai mức.
    const right = fits.find(inTime);
    if (right) return (before(right) >= 0 && before(right) <= CLOSE_MINUTES) || hoursSince(issue.phatLuc) >= CLOSER_WAIT_HOURS ? attach(right, right.gift) : false;
    const best = isLate(issue) ? free.find(inTime) : null;
    return best ? attach(best, best.gift) : false;
  }
  const exact = found.find(x => x.bill.transNum === issue.soBillNhap && !boughtAfterIssue(x.bill, issue.phatLuc));
  if (exact) return (await store.issueOfTransNum(exact.bill.transNum)) ? false : attach(exact, await giftFor(exact));
  if (!isLate(issue)) return false; // chưa chắc nhập sai, có thể bill chưa về
  fits.sort((a, b) => a.wrong - b.wrong);
  if (!fits.length || (fits.length > 1 && fits[1].wrong === fits[0].wrong)) return false; // 2 bill giống ngang nhau thì không đoán
  return attach(fits[0], fits[0].gift);
}

let running = false;
async function runDue(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const due = (await store.listPending(GIVE_UP_DAYS)).filter(x => dueNow(x, now)).slice(0, MAX_ROWS);
    if (!due.length) return;
    const programs = await require('./tichDiemRunner').loadPrograms();
    const mapping = await require('./diemStkMapping').loadDiemStkMapping();
    let done = 0;
    for (const issue of due) {
      try {
        if (await resolveOne({ ...issue, loaiChuoi: (mapping.get(issue.maDiem) || {}).loaiChuoi }, programs)) done += 1;
      } catch (err) {
        if (err.isServiceUnavailable) throw err; // không tra được DSMART thì các dòng sau cũng vậy
        console.error(`⛔ [Phát voucher] Lỗi ghép voucher ${issue.maVoucher}:`, err.message);
      }
    }
    if (done) console.log(`[Phát voucher] Đã ghép ${done} lần phát với bill vừa về, còn chờ ${due.length - done}`);
  } finally {
    running = false;
  }
}

function start() {
  if (!isSchedulerLeader()) return;
  cron.schedule('*/5 * * * *', () => { runDue().catch(err => console.error('⛔ [Phát voucher] Lỗi ghép bill chờ đối soát:', err.message)); });
}

module.exports = { start, runDue, isNear, isMissing, LATE_HOURS };
