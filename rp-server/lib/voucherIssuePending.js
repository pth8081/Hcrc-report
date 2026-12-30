// lib/voucherIssuePending.js — Voucher đã phát với số bill đầy đủ mà lúc đó DSMART trung tâm chưa có bill (bản 17.4, quy tắc A18, bc-tich-diem.md mục 1.13).
// Bill về thì ghép vào, dòng phát thành như phát bình thường. Thu ngân gõ sai vài ký tự đầu thì ghép khi khớp ít nhất 8 số cuối. Quá LATE_HOURS vẫn không có thì báo cáo ghi "Không tìm thấy bill".
const cron = require('node-cron');
const { isSchedulerLeader } = require('./clusterLeader');
const { decideGift, hoursFromBill, boughtAfterIssue } = require('./voucherIssueRules');
const store = require('./voucherIssueStore');

const LATE_HOURS = 6; // siêu thị đóng cửa 22h, email đối soát đi lúc 7h30: đủ để không nhắc oan bill về muộn
const GIVE_UP_DAYS = 10;
const RETRY_HOURLY_AFTER_HOURS = 2; // dòng chờ lâu thì chỉ tìm lại mỗi giờ 1 lần, đỡ quét DSMART
const MAX_ROWS = 200;
const TAIL = 8; // khớp ít nhất 8 số cuối mới ghép (người dùng chốt 30/12/2026)
const MAX_WRONG = 4; // "sai vài số đầu" (người dùng chốt 30/12/2026)
const NEAR_HOURS = 24; // bill chưa về trung tâm thì phải là bill vừa mua

const hoursSince = (date) => (Date.now() - date.getTime()) / 3600000;
const isLate = (issue) => hoursSince(issue.phatLuc) > LATE_HOURS;
const MISSING_HOURS = LATE_HOURS + 0.25; // vừa quá 6 giờ thì có 3 lượt ghép theo 8 số cuối rồi báo cáo mới kết luận
const isMissing = (issue) => hoursSince(issue.phatLuc) > MISSING_HOURS;
const dueNow = (issue, now) => { const h = hoursSince(issue.phatLuc); return h < RETRY_HOURLY_AFTER_HOURS || (h > LATE_HOURS && h <= MISSING_HOURS) || now.getMinutes() < 5; };
const vnDay = (date) => new Date(date.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);

/** Số ký tự khác nhau giữa số bill đã gõ và số bill thật; không cùng 8 số cuối thì Infinity. */
function wrongChars(typed, transNum) {
  if (typed.length !== transNum.length || typed.slice(-TAIL) !== transNum.slice(-TAIL)) return Infinity;
  return [...typed].filter((c, i) => c !== transNum[i]).length;
}
/** Bill này có thể là bill mà người phát định gõ: chỉ sai vài ký tự đầu và mua trong 1 ngày trước lúc phát. */
function isNear(typed, bill, phatLuc) {
  return wrongChars(typed, bill.transNum) <= MAX_WRONG && !boughtAfterIssue(bill, phatLuc) && hoursFromBill(bill, phatLuc) <= NEAR_HOURS;
}

/** Các bill gần giống số đã gõ, giống nhất trước. */
async function nearBills({ so, maDiem, programs, today, phatLuc }) {
  const found = await store.findBills({ so: so.slice(-TAIL), maDiem, programs, today });
  return found.filter(x => isNear(so, x.bill, phatLuc)).sort((a, b) => wrongChars(so, a.bill.transNum) - wrongChars(so, b.bill.transNum));
}

/** Ghép 1 lần phát, trả true nếu ghép được. Đúng số bill thì ghép ngay, kể cả khi bill không đủ điều kiện (báo cáo sẽ nêu). */
async function resolveOne(issue, programs) {
  const today = vnDay(issue.phatLuc);
  const at = { maDiem: issue.maDiem, programs, today };
  // Xét theo các chương trình đang phát ở siêu thị này LÚC PHÁT, đúng mức tặng lúc đó. Không được mới xét theo chương trình hiện nay.
  const levels = new Map(((issue.mucTang || {}).lucPhat || []).map(x => [x.id, x.muc]));
  const atIssue = programs.filter(p => levels.has(p.id)).map(p => ({ ...p, isActive: true, dieuKien: levels.get(p.id), phamVi: 'STORES', maDiemList: issue.maDiem }));
  const giftFor = async ({ bill, owned }) => {
    const cardRules = await store.loadCardRules(programs, bill);
    const decide = (list, own) => { const r = decideGift({ programs: list, bill, owned: own, maDiem: issue.maDiem, loaiChuoi: issue.loaiChuoi, today, cardRules }); return r.ok ? r : null; };
    const then = decide(atIssue, null);
    return then && then.menhGia === issue.menhGia ? then : decide(programs, owned) || then;
  };
  const attach = (x, gift) => store.attachBill(issue.id, x.bill, gift, gift && gift.menhGia === issue.menhGia ? gift.program.id : issue.programId);

  const [exact] = await store.findBills({ ...at, so: issue.soBillNhap });
  if (exact && !boughtAfterIssue(exact.bill, issue.phatLuc)) return (await store.issueOfBill(exact.bill.transNum, { exceptId: issue.id })) ? false : attach(exact, await giftFor(exact));
  if (!isLate(issue)) return false; // chưa chắc gõ sai, có thể bill chưa về

  const fits = [];
  for (const x of await nearBills({ ...at, so: issue.soBillNhap, phatLuc: issue.phatLuc })) {
    if (await store.issueOfBill(x.bill.transNum, { bill: x.bill, exceptId: issue.id })) continue;
    const gift = await giftFor(x);
    if (gift && gift.menhGia === issue.menhGia) fits.push({ x, gift, wrong: wrongChars(issue.soBillNhap, x.bill.transNum) });
  }
  if (!fits.length || (fits.length > 1 && fits[1].wrong === fits[0].wrong)) return false; // 2 bill giống ngang nhau thì không đoán
  return attach(fits[0].x, fits[0].gift);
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

module.exports = { start, runDue, nearBills, isNear, isMissing, LATE_HOURS };
