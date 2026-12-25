// lib/loyaltyCalc.js — Cách tính điểm của "Chương trình tích điểm" (bản 15.0). Chỉ tính, không đọc ghi CSDL. Đổi công thức thì sửa cả loyaltyPreview.js và rp-server/lib/tichDiemUocTinh.js. Quy tắc: bc-tich-diem.md mục 1.
const DEFAULT_RETURN_DAYS = 7;
const MAX_RETURN_DAYS = 60;
const OPEN_TIME = '05:00'; // ngày bắt đầu mở lúc 5h sáng, ngày kết thúc đóng lúc 24h
const LATE_DAYS = 2; // bill có khi về máy chủ trung tâm chậm: đọc thêm chừng này ngày sau khi đóng và sau hạn trả hàng rồi mới thôi
const MAX_CONDITIONS = 10;

const vnNumber = (n) => Number(n).toLocaleString('vi-VN');

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

/** Điều kiện [{ tu, den|null, phanTram }]: từ `tu` (gồm cả mốc) đến DƯỚI `den`; den = null là trở lên. Ném lỗi tiếng Việt khi khai sai. */
function normalizeConditions(input) {
  const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
  if (!Array.isArray(input) || !input.length) fail('Chưa khai điều kiện tích điểm nào.');
  if (input.length > MAX_CONDITIONS) fail(`Tối đa ${MAX_CONDITIONS} điều kiện cho 1 chương trình.`);
  const blank = (v) => v === null || v === undefined || String(v).trim() === '';
  const list = input.map((c, i) => {
    const name = `Điều kiện ${i + 1}`;
    if (blank(c && c.tu)) fail(`${name}: chưa nhập giá trị bill từ.`);
    if (blank(c.phanTram)) fail(`${name}: chưa nhập % tích.`);
    const tu = Number(c.tu);
    const den = blank(c.den) ? null : Number(c.den);
    const phanTram = Number(c.phanTram);
    if (!Number.isInteger(tu) || tu < 0) fail(`${name}: giá trị bill từ phải là số tiền tròn, không âm.`);
    if (den !== null && (!Number.isInteger(den) || den <= tu)) fail(`${name}: "đến dưới" phải là số tiền tròn, lớn hơn "từ".`);
    if (!(phanTram > 0 && phanTram <= 100) || !twoDecimals(phanTram)) fail(`${name}: % tích phải lớn hơn 0, không quá 100, tối đa 2 số lẻ.`);
    return { tu, den, phanTram };
  }).sort((a, b) => a.tu - b.tu);
  for (let i = 1; i < list.length; i += 1) {
    if (list[i - 1].den === null || list[i - 1].den > list[i].tu) {
      fail(`2 điều kiện chồng khoảng tiền: "từ ${vnNumber(list[i - 1].tu)}${list[i - 1].den === null ? ' trở lên' : ` đến dưới ${vnNumber(list[i - 1].den)}`}" và "từ ${vnNumber(list[i].tu)}". Mỗi bill chỉ được hưởng 1 điều kiện.`);
    }
  }
  return list;
}

const twoDecimals = (n) => Math.abs(n * 100 - Math.round(n * 100)) <= 1e-6;

/** % DSMART đang tự tích. Trống = null: lấy đúng số điểm DSMART đã tích ở từng bill. */
function normalizeDsmartPercent(input, dieuKien) {
  const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
  if (input === null || input === undefined || String(input).trim() === '') return null;
  const value = Number(input);
  if (!(value >= 0 && value < 100) || !twoDecimals(value)) fail('% DSMART đang tự tích phải từ 0 đến dưới 100, tối đa 2 số lẻ.');
  dieuKien.forEach((c, i) => {
    if (c.phanTram <= value) fail(`Điều kiện ${i + 1}: % khách được hưởng (${vnNumber(c.phanTram)}%) phải lớn hơn % DSMART đang tự tích (${vnNumber(value)}%), nếu không chương trình không cộng thêm điểm nào.`);
  });
  return value;
}

const percentOf = (amount, percent) => Math.floor((amount * Math.round(percent * 100)) / 10000);

/** Phần chương trình cộng thêm cho 1 bill. Đã khai % DSMART: cộng đúng (% khách được hưởng - % DSMART). Không khai: cộng cho đủ, theo số DSMART đã tích ở bill đó. */
function programPoints(program, amount, chosen, diemDsmart) {
  if (program.phanTramDsmart === null || program.phanTramDsmart === undefined) return Math.max(0, chosen.diem - diemDsmart);
  const extra = percentOf(amount, chosen.phanTram - program.phanTramDsmart);
  return Math.max(0, program.diemToiDa ? Math.min(extra, program.diemToiDa - percentOf(amount, program.phanTramDsmart)) : extra);
}

const normalizeCardId = (cardId) => String(cardId ?? '').trim().toUpperCase();

/**
 * Chương trình theo danh sách thẻ: thẻ có được áp dụng vào ngày này không. null = không; phanTram null = theo % chung của chương trình.
 * program.cards do loyaltyCards.js:attachCards() gắn. Thiếu thì báo lỗi, không được coi là danh sách trống vì điểm đã tích sẽ bị xoá.
 */
function cardRule(program, cardId, ngay) {
  if (!program.theoDanhSach) return { phanTram: null };
  if (!program.cards) throw new Error(`Chưa đọc danh sách thẻ của chương trình "${program.name}"`);
  return (program.cards.get(normalizeCardId(cardId)) || []).find(r => (r.tu === null || r.tu <= ngay) && (r.den === null || ngay <= r.den)) || null;
}

/** Mức điểm đã khai cho 1 bill, đã gồm phần DSMART tự tích. null = không đạt điều kiện nào. Thẻ có % riêng (cardPercent) thì mọi giá trị bill đều đạt, dieuKien = 0. */
function pointsOf(program, amount, cardPercent = null) {
  const index = cardPercent === null ? program.dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den)) : -1;
  if (index < 0 && cardPercent === null) return null;
  const phanTram = cardPercent ?? program.dieuKien[index].phanTram;
  const full = percentOf(amount, phanTram);
  const diem = program.diemToiDa ? Math.min(full, program.diemToiDa) : full;
  return { dieuKien: index + 1, phanTram, diem };
}

/** store: { maDiem, loaiChuoi } của mã kho; Kho và mã kho chưa khai ở trang Ánh xạ thì không tính. */
function storeInScope(program, store) {
  if (!store) return false;
  const chuoi = String(store.loaiChuoi || '').trim().toUpperCase();
  if (chuoi === 'KHO') return false;
  if (program.phamVi === 'STORES') return program.maDiems.has(store.maDiem);
  if (program.phamVi === 'MART' || program.phamVi === 'MINIMART') return chuoi === program.phamVi;
  return true;
}

// Mọi mốc giờ là chuỗi giờ Việt Nam 'YYYY-MM-DD HH:mm', so sánh trực tiếp được.
const openAt = (program) => `${program.tuNgay} ${OPEN_TIME}`;
const lastMinute = (program) => {
  const endOfDay = `${program.denNgay} 23:59`;
  return program.ketThucLuc && program.ketThucLuc < endOfDay ? program.ketThucLuc : endOfDay;
};
const closeDay = (program) => lastMinute(program).slice(0, 10);

/** CHO: chờ tới giờ mở; CHAY: đang chạy; DUNG: tạm dừng; DONG: đã đóng, không tích điểm nữa. */
function statusOf(program, now) {
  if (!program.daMo && !program.isActive) return 'DUNG'; // bản nhân bản chưa chạy lần nào, còn sửa được ngày
  if (program.ketThucLuc || now > lastMinute(program)) return 'DONG';
  if (!program.isActive) return 'DUNG';
  return now < openAt(program) ? 'CHO' : 'CHAY';
}

/** Còn cần job không: đang mở, hoặc còn trong số ngày cho trả hàng, cộng LATE_DAYS ngày đợi bill về chậm. */
function needsJob(program, now) {
  if (!program.daMo) return false;
  return now.slice(0, 10) <= addDays(closeDay(program), Math.max(program.soNgayTra, 1) + LATE_DAYS); // ít nhất tới ngày chốt
}

/** Chốt = thôi nhận bill về chậm. Bill mua sau giờ đóng thì đã bị lastMinute() chặn từ trước, không đợi tới lúc chốt. */
const canFinalize = (program, now) => now.slice(0, 10) > addDays(closeDay(program), LATE_DAYS);

/** Chọn chương trình cho 1 bill bán: nhiều chương trình cùng nhận thì lấy chương trình nhiều điểm hơn, bằng nhau thì chương trình tạo trước. */
function chooseProgram(programs, bill, store) {
  let best = null;
  for (const program of programs) {
    const luc = `${bill.ngay} ${bill.gio}`;
    if (luc < openAt(program) || luc > lastMinute(program) || !storeInScope(program, store)) continue;
    const rule = cardRule(program, bill.cardId, bill.ngay);
    if (!rule) continue;
    const result = pointsOf(program, bill.giaTri, rule.phanTram);
    if (!result || result.diem <= 0) continue;
    if (!best || result.diem > best.diem || (result.diem === best.diem && program.id < best.program.id)) best = { program, ...result };
  }
  return best;
}

/** Dòng "tích" của 1 bill bán, hoặc null. Điểm khách được hưởng = DSMART tự tích (số thật của bill) + chương trình cộng thêm. */
function earnRow(programs, bill, store) {
  if (!(bill.giaTri > 0)) return null;
  const chosen = chooseProgram(programs, bill, store);
  if (!chosen) return null;
  const diemCongThem = programPoints(chosen.program, bill.giaTri, chosen, bill.diemDsmart);
  return {
    programId: chosen.program.id, loai: 'T', transNum: bill.transNum, billGoc: null,
    cardId: bill.cardId, custId: bill.custId, stkId: bill.stkId, maDiem: store.maDiem, ngay: bill.ngay, gio: bill.gio, giaTri: bill.giaTri,
    dieuKien: chosen.dieuKien, phanTram: chosen.phanTram,
    diemChuongTrinh: bill.diemDsmart + diemCongThem, diemDsmart: bill.diemDsmart, diemCongThem, traHet: false
  };
}

/**
 * Các dòng trừ điểm của 1 bill gốc, theo thứ tự thời gian. returns: bill trả hàng (giaTri âm) trỏ về bill gốc.
 * Bill trả chỉ tính trong vòng soNgayTra ngày kể từ ngày mua; bill huỷ thì luôn trừ (quy tắc A11). cancelled: { ngay, gio } khi bill gốc đã bị huỷ. Chương trình chỉ trừ phần chính nó đã cộng, theo tỷ lệ tiền trả lại trên bill gốc,
 * nên trả hết thì trừ hết, đúng tới từng điểm. Phần của DSMART do DSMART tự trừ.
 */
function reversalRows(earn, returns, cancelled, storeOf, soNgayTra) {
  const hanTra = addDays(earn.ngay, soNgayTra);
  const rows = [];
  let conTien = earn.giaTri;
  let conDsmart = earn.diemDsmart;
  let conCong = earn.diemCongThem;
  const base = { programId: earn.programId, billGoc: earn.transNum, dieuKien: earn.dieuKien, phanTram: earn.phanTram };
  const sorted = returns.filter(r => r.ngay <= hanTra).sort((a, b) => `${a.ngay} ${a.gio} ${a.transNum}`.localeCompare(`${b.ngay} ${b.gio} ${b.transNum}`));
  for (const r of sorted) {
    const sauTra = Math.max(0, conTien - Math.abs(r.giaTri));
    const congSau = Math.round((earn.diemCongThem * sauTra) / earn.giaTri);
    rows.push({
      ...base, loai: 'R', transNum: r.transNum, cardId: r.cardId || earn.cardId, custId: r.custId || earn.custId, stkId: r.stkId,
      maDiem: (storeOf(r.stkId) || {}).maDiem || r.maDiem || (r.stkId === earn.stkId ? earn.maDiem : null), ngay: r.ngay, gio: r.gio, giaTri: -Math.abs(r.giaTri),
      diemChuongTrinh: r.diemDsmart + congSau - conCong, diemDsmart: r.diemDsmart, diemCongThem: congSau - conCong, traHet: sauTra === 0
    });
    conTien = sauTra; conDsmart += r.diemDsmart; conCong = congSau;
  }
  if (cancelled && conTien > 0) {
    const dsmart = -Math.max(0, conDsmart);
    rows.push({
      ...base, loai: 'H', transNum: earn.transNum, cardId: earn.cardId, custId: earn.custId, stkId: earn.stkId, maDiem: earn.maDiem,
      ngay: cancelled.ngay, gio: cancelled.gio, giaTri: -conTien,
      diemChuongTrinh: dsmart - conCong, diemDsmart: dsmart, diemCongThem: -conCong, traHet: true
    });
  }
  return rows.map(r => ({ ...r, diemChuongTrinh: r.diemChuongTrinh || 0, diemDsmart: r.diemDsmart || 0, diemCongThem: r.diemCongThem || 0 }));
}

module.exports = {
  DEFAULT_RETURN_DAYS, MAX_RETURN_DAYS, LATE_DAYS, OPEN_TIME, openAt, lastMinute, closeDay, statusOf, needsJob, canFinalize, addDays, isIsoDate, normalizeConditions, normalizeDsmartPercent, percentOf, pointsOf, cardRule, normalizeCardId, storeInScope, chooseProgram, earnRow, reversalRows
};
