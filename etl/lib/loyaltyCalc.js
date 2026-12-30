// lib/loyaltyCalc.js — Cách tính điểm của "Chương trình tích điểm" (bản 15.0). Chỉ tính, không đọc ghi CSDL. Đổi công thức thì sửa cả loyaltyPreview.js và rp-server/lib/tichDiemUocTinh.js. Quy tắc: bc-tich-diem.md mục 1.
const DEFAULT_RETURN_DAYS = 7;
const MAX_RETURN_DAYS = 60;
const OPEN_TIME = '05:00'; // ngày bắt đầu mở lúc 5h sáng, ngày kết thúc đóng lúc 24h
const LATE_DAYS = 2; // bill có khi về máy chủ trung tâm chậm: đọc thêm chừng này ngày sau khi đóng và sau hạn trả hàng rồi mới thôi
const MAX_CONDITIONS = 10;
const MAX_VOUCHER = 100000000;
const isVoucher = (program) => program.hinhThuc === 'VOUCHER'; // còn lại là 'DIEM': tích điểm theo %

const vnNumber = (n) => Number(n).toLocaleString('vi-VN');

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

/** Điều kiện [{ tu, den|null, phanTram }], chương trình voucher thì menhGia thay cho phanTram: từ `tu` (gồm cả mốc) đến DƯỚI `den`; den = null là trở lên. Ném lỗi tiếng Việt khi khai sai. */
function normalizeConditions(input, hinhThuc = 'DIEM') {
  const voucher = isVoucher({ hinhThuc });
  const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
  if (!Array.isArray(input) || !input.length) fail(voucher ? 'Chưa khai điều kiện tặng voucher nào.' : 'Chưa khai điều kiện tích điểm nào.');
  if (input.length > MAX_CONDITIONS) fail(`Tối đa ${MAX_CONDITIONS} điều kiện cho 1 chương trình.`);
  const blank = (v) => v === null || v === undefined || String(v).trim() === '';
  const list = input.map((c, i) => {
    const name = `Điều kiện ${i + 1}`;
    if (blank(c && c.tu)) fail(`${name}: chưa nhập giá trị bill từ.`);
    if (!voucher && blank(c.phanTram)) fail(`${name}: chưa nhập % tích.`);
    const tu = Number(c.tu);
    const den = blank(c.den) ? null : Number(c.den);
    if (!Number.isInteger(tu) || tu < 0) fail(`${name}: giá trị bill từ phải là số tiền tròn, không âm.`);
    if (den !== null && (!Number.isInteger(den) || den <= tu)) fail(`${name}: "đến dưới" phải là số tiền tròn, lớn hơn "từ".`);
    if (voucher) return { tu, den, menhGia: normalizeVoucher(c.menhGia, name) };
    const phanTram = Number(c.phanTram);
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

/** Mệnh giá voucher: số tiền tròn, lớn hơn 0. */
function normalizeVoucher(input, name) {
  const value = Number(input);
  if (!Number.isInteger(value) || value <= 0 || value > MAX_VOUCHER) throw Object.assign(new Error(`${name}: mệnh giá voucher phải là số tiền tròn, lớn hơn 0, không quá ${vnNumber(MAX_VOUCHER)}.`), { isInvalidInput: true });
  return value;
}

const DEFAULT_PICKUP_MINUTES = 60; // khách được nhận voucher trong chừng này phút sau giờ mua (người dùng chốt 30/12/2026, bản 17.7)
const MAX_PICKUP_MINUTES = 10080; // 7 ngày
const MAX_VOUCHER_RANGES = 50;

/** Mã voucher như DSMART lưu: máy quét đọc thừa 1 chữ C ở đầu (CE34000089252 -> E34000089252), như api-server/lib/voucherRedeemService.js. */
const normalizeVoucherCode = (code) => String(code ?? '').trim().toUpperCase().replace(/^C/, '');

/** Các dải mã voucher của chương trình. Không khai thì trả []. */
function normalizeVoucherRanges(input) {
  const fail = (message) => { throw Object.assign(new Error(message), { isInvalidInput: true }); };
  const rows = (Array.isArray(input) ? input : []).filter(r => String((r || {}).tu ?? '').trim() || String((r || {}).den ?? '').trim());
  if (rows.length > MAX_VOUCHER_RANGES) fail(`Tối đa ${MAX_VOUCHER_RANGES} dải mã voucher.`);
  const list = rows.map((r, i) => {
    const name = `Dải mã voucher ${i + 1}`;
    const tu = normalizeVoucherCode(r.tu || r.den);
    const den = normalizeVoucherCode(r.den || r.tu);
    for (const ma of [tu, den]) if (!/^[A-Z0-9]{4,20}$/.test(ma)) fail(`${name}: mã voucher chỉ gồm chữ và số, từ 4 đến 20 ký tự.`);
    if (tu.length !== den.length || tu.replace(/\d+$/, '') !== den.replace(/\d+$/, '')) fail(`${name}: mã đầu "${tu}" và mã cuối "${den}" phải cùng độ dài và cùng phần chữ.`);
    if (tu > den) fail(`${name}: mã đầu phải nhỏ hơn hoặc bằng mã cuối.`);
    return { tu, den };
  }).sort((a, b) => (a.tu.length - b.tu.length) || (a.tu < b.tu ? -1 : a.tu > b.tu ? 1 : 0));
  for (let i = 1; i < list.length; i += 1) {
    if (list[i - 1].tu.length === list[i].tu.length && list[i - 1].den >= list[i].tu) fail(`2 dải mã voucher chồng nhau: "${list[i - 1].tu} đến ${list[i - 1].den}" và "${list[i].tu} đến ${list[i].den}".`);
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
 * Chương trình theo danh sách thẻ: thẻ có được áp dụng vào ngày này không. null = không; phanTram (hoặc menhGia) null = theo điều kiện chung của chương trình.
 * program.cards do loyaltyCards.js:attachCards() gắn. Thiếu thì báo lỗi, không được coi là danh sách trống vì điểm đã tích sẽ bị xoá.
 */
function cardRule(program, cardId, ngay) {
  if (!program.theoDanhSach) return { phanTram: null };
  if (!program.cards) throw new Error(`Chưa đọc danh sách thẻ của chương trình "${program.name}"`);
  return (program.cards.get(normalizeCardId(cardId)) || []).find(r => (r.tu === null || r.tu <= ngay) && (r.den === null || ngay <= r.den)) || null;
}

const conditionIndex = (program, amount) => program.dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den));

/** Voucher cho 1 bill: 1 voucher theo mức bill, hoặc mệnh giá riêng của thẻ (dieuKien = 0). null = không đạt điều kiện nào. */
function voucherOf(program, amount, cardVoucher = null) {
  if (cardVoucher !== null) return { dieuKien: 0, phanTram: 0, diem: cardVoucher };
  const index = conditionIndex(program, amount);
  return index < 0 ? null : { dieuKien: index + 1, phanTram: 0, diem: program.dieuKien[index].menhGia };
}

/** Mức điểm đã khai cho 1 bill, đã gồm phần DSMART tự tích. null = không đạt điều kiện nào. Thẻ có % riêng (cardPercent) thì mọi giá trị bill đều đạt, dieuKien = 0. */
function pointsOf(program, amount, cardPercent = null) {
  const index = cardPercent === null ? conditionIndex(program, amount) : -1;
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

/** Chọn chương trình cho 1 bill bán. programs phải CÙNG hình thức tặng. Nhiều chương trình cùng nhận thì lấy chương trình nhiều điểm hơn (voucher lớn hơn), bằng nhau thì chương trình tạo trước. */
function chooseProgram(programs, bill, store) {
  let best = null;
  for (const program of programs) {
    const luc = `${bill.ngay} ${bill.gio}`;
    if (luc < openAt(program) || luc > lastMinute(program) || !storeInScope(program, store)) continue;
    const rule = cardRule(program, bill.cardId, bill.ngay);
    if (!rule) continue;
    const result = isVoucher(program) ? voucherOf(program, bill.giaTri, rule.menhGia ?? null) : pointsOf(program, bill.giaTri, rule.phanTram);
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
  const voucher = isVoucher(chosen.program); // dòng voucher luôn để 0 điểm, tiền voucher nằm ở cột riêng
  const diemDsmart = voucher ? 0 : bill.diemDsmart;
  const diemCongThem = voucher ? 0 : programPoints(chosen.program, bill.giaTri, chosen, bill.diemDsmart);
  return {
    hinhThuc: voucher ? 'VOUCHER' : 'DIEM', programId: chosen.program.id, loai: 'T', transNum: bill.transNum, billGoc: null,
    cardId: bill.cardId, custId: bill.custId, stkId: bill.stkId, maDiem: store.maDiem, ngay: bill.ngay, gio: bill.gio, giaTri: bill.giaTri,
    dieuKien: chosen.dieuKien, phanTram: chosen.phanTram,
    diemChuongTrinh: diemDsmart + diemCongThem, diemDsmart, diemCongThem, voucherTruoc: voucher ? 0 : null, voucherSau: voucher ? chosen.diem : null,
    mucVoucher: voucher ? JSON.stringify(chosen.program.dieuKien) : null, traHet: false
  };
}

/**
 * Các dòng trừ điểm của 1 bill gốc, theo thứ tự thời gian. returns: bill trả hàng (giaTri âm) trỏ về bill gốc.
 * Bill trả chỉ tính trong vòng soNgayTra ngày kể từ ngày mua; bill huỷ thì luôn trừ (quy tắc A11). cancelled: { ngay, gio } khi bill gốc đã bị huỷ. Chương trình chỉ trừ phần chính nó đã cộng, theo tỷ lệ tiền trả lại trên bill gốc,
 * nên trả hết thì trừ hết, đúng tới từng điểm. Phần của DSMART do DSMART tự trừ.
 */
function reversalRows(earn, returns, cancelled, storeOf, soNgayTra) {
  const voucher = earn.hinhThuc === 'VOUCHER';
  const hanTra = addDays(earn.ngay, soNgayTra);
  const rows = [];
  let conTien = earn.giaTri;
  let conDsmart = earn.diemDsmart;
  let conCong = earn.diemCongThem;
  // Voucher: xét lại theo số tiền còn lại của bill và các mức LÚC TẶNG (điều kiện có thể đã sửa sau đó), không bao giờ tăng. Thẻ có mệnh giá riêng thì mọi giá trị bill đều đạt, nên chỉ mất khi trả hết.
  const luat = voucher ? { dieuKien: JSON.parse(earn.mucVoucher) } : null;
  let conVoucher = earn.voucherSau;
  const takeVoucher = (tien) => {
    const truoc = conVoucher;
    if (!voucher) return { voucherTruoc: null, voucherSau: null, mucVoucher: null };
    if (tien <= 0) conVoucher = 0;
    else if (earn.dieuKien !== 0) conVoucher = Math.min(truoc, (voucherOf(luat, tien) || { diem: 0 }).diem);
    return { voucherTruoc: truoc, voucherSau: conVoucher, mucVoucher: null };
  };
  const base = { hinhThuc: earn.hinhThuc, programId: earn.programId, billGoc: earn.transNum, dieuKien: earn.dieuKien, phanTram: earn.phanTram };
  const sorted = returns.filter(r => r.ngay <= hanTra).sort((a, b) => `${a.ngay} ${a.gio} ${a.transNum}`.localeCompare(`${b.ngay} ${b.gio} ${b.transNum}`));
  for (const r of sorted) {
    const sauTra = Math.max(0, conTien - Math.abs(r.giaTri));
    const dsmart = voucher ? 0 : r.diemDsmart;
    const congSau = Math.round((earn.diemCongThem * sauTra) / earn.giaTri);
    rows.push({
      ...base, loai: 'R', transNum: r.transNum, cardId: r.cardId || earn.cardId, custId: r.custId || earn.custId, stkId: r.stkId,
      maDiem: (storeOf(r.stkId) || {}).maDiem || r.maDiem || (r.stkId === earn.stkId ? earn.maDiem : null), ngay: r.ngay, gio: r.gio, giaTri: -Math.abs(r.giaTri),
      diemChuongTrinh: dsmart + congSau - conCong, diemDsmart: dsmart, diemCongThem: congSau - conCong, ...takeVoucher(sauTra), traHet: sauTra === 0
    });
    conTien = sauTra; conDsmart += dsmart; conCong = congSau;
  }
  if (cancelled && conTien > 0) {
    const dsmart = -Math.max(0, conDsmart);
    rows.push({
      ...base, loai: 'H', transNum: earn.transNum, cardId: earn.cardId, custId: earn.custId, stkId: earn.stkId, maDiem: earn.maDiem,
      ngay: cancelled.ngay, gio: cancelled.gio, giaTri: -conTien,
      diemChuongTrinh: dsmart - conCong, diemDsmart: dsmart, diemCongThem: -conCong, ...takeVoucher(0), traHet: true
    });
  }
  return rows.map(r => ({ ...r, diemChuongTrinh: r.diemChuongTrinh || 0, diemDsmart: r.diemDsmart || 0, diemCongThem: r.diemCongThem || 0 }));
}

module.exports = {
  isVoucher, normalizeVoucher, normalizeVoucherCode, normalizeVoucherRanges, DEFAULT_PICKUP_MINUTES, MAX_PICKUP_MINUTES, DEFAULT_RETURN_DAYS, MAX_RETURN_DAYS, LATE_DAYS, OPEN_TIME, openAt, lastMinute, closeDay, statusOf, needsJob, canFinalize, addDays, isIsoDate, normalizeConditions, normalizeDsmartPercent, percentOf, pointsOf, cardRule, normalizeCardId, storeInScope, chooseProgram, earnRow, reversalRows
};
