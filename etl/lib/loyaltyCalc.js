// lib/loyaltyCalc.js — Cách tính điểm của "Chương trình tích điểm" (bản 15.0). Chỉ tính, không đọc ghi CSDL. Quy tắc: bc-tich-diem.md mục 1.
const DEFAULT_RETURN_DAYS = 7;
const MAX_RETURN_DAYS = 60;
const OPEN_TIME = '05:00'; // ngày bắt đầu mở lúc 5h sáng, ngày kết thúc đóng lúc 24h
const CLOSING_MINUTES = 5; // đóng xong đợi chừng này phút rồi đọc lượt cuối, để không sót bill sát giờ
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
    if (!(phanTram > 0 && phanTram <= 100) || Math.abs(phanTram * 100 - Math.round(phanTram * 100)) > 1e-6) fail(`${name}: % tích phải lớn hơn 0, không quá 100, tối đa 2 số lẻ.`);
    return { tu, den, phanTram };
  }).sort((a, b) => a.tu - b.tu);
  for (let i = 1; i < list.length; i += 1) {
    if (list[i - 1].den === null || list[i - 1].den > list[i].tu) {
      fail(`2 điều kiện chồng khoảng tiền: "từ ${vnNumber(list[i - 1].tu)}${list[i - 1].den === null ? ' trở lên' : ` đến dưới ${vnNumber(list[i - 1].den)}`}" và "từ ${vnNumber(list[i].tu)}". Mỗi bill chỉ được hưởng 1 điều kiện.`);
    }
  }
  return list;
}

/** Điểm khách được hưởng cho 1 bill, ĐÃ GỒM phần DSMART tự tích. null = không đạt điều kiện nào. */
function pointsOf(program, amount) {
  const index = program.dieuKien.findIndex(c => amount >= c.tu && (c.den === null || amount < c.den));
  if (index < 0) return null;
  const { phanTram } = program.dieuKien[index];
  const full = Math.floor((amount * Math.round(phanTram * 100)) / 10000);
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

function addMinutes(minute, n) {
  return new Date(Date.parse(`${minute.replace(' ', 'T')}:00Z`) + n * 60000).toISOString().slice(0, 16).replace('T', ' ');
}

/** CHO: chờ tới giờ mở; CHAY: đang chạy; DUNG: tạm dừng; DONG: đã đóng, không tích điểm nữa. */
function statusOf(program, now) {
  if (!program.daMo && !program.isActive) return 'DUNG'; // bản nhân bản chưa chạy lần nào, còn sửa được ngày
  if (program.ketThucLuc || now > lastMinute(program)) return 'DONG';
  if (!program.isActive) return 'DUNG';
  return now < openAt(program) ? 'CHO' : 'CHAY';
}

/** Còn cần job không: đang mở, chưa đọc xong lượt cuối, hoặc còn trong số ngày cho trả hàng. */
function needsJob(program, now) {
  if (!program.daMo) return false;
  const today = now.slice(0, 10);
  return today <= addDays(closeDay(program), program.daChot ? program.soNgayTra : program.soNgayTra + 1);
}

/** Đủ điều kiện chốt: đã đóng quá CLOSING_MINUTES phút. */
const canFinalize = (program, now) => now >= addMinutes(lastMinute(program), CLOSING_MINUTES + 1);

/** Chọn chương trình cho 1 bill bán: nhiều chương trình cùng nhận thì lấy chương trình nhiều điểm hơn, bằng nhau thì chương trình tạo trước. */
function chooseProgram(programs, bill, store) {
  let best = null;
  for (const program of programs) {
    const luc = `${bill.ngay} ${bill.gio}`;
    if (luc < openAt(program) || luc > lastMinute(program) || !storeInScope(program, store)) continue;
    const result = pointsOf(program, bill.giaTri);
    if (!result || result.diem <= 0) continue;
    if (!best || result.diem > best.diem || (result.diem === best.diem && program.id < best.program.id)) best = { program, ...result };
  }
  return best;
}

/** Dòng "tích" của 1 bill bán, hoặc null. DSMART đã tích phần nào thì chương trình chỉ cộng thêm phần còn thiếu. */
function earnRow(programs, bill, store) {
  if (!(bill.giaTri > 0)) return null;
  const chosen = chooseProgram(programs, bill, store);
  if (!chosen) return null;
  return {
    programId: chosen.program.id, loai: 'T', transNum: bill.transNum, billGoc: null,
    cardId: bill.cardId, custId: bill.custId, stkId: bill.stkId, maDiem: store.maDiem, ngay: bill.ngay, gio: bill.gio, giaTri: bill.giaTri,
    dieuKien: chosen.dieuKien, phanTram: chosen.phanTram,
    diemChuongTrinh: chosen.diem, diemDsmart: bill.diemDsmart, diemCongThem: Math.max(0, chosen.diem - bill.diemDsmart), traHet: false
  };
}

/**
 * Các dòng trừ điểm của 1 bill gốc, theo thứ tự thời gian. returns: bill trả hàng (giaTri âm) trỏ về bill gốc.
 * Bill trả chỉ tính trong vòng soNgayTra ngày kể từ ngày mua; bill huỷ thì luôn trừ (quy tắc A11). cancelled: { ngay, gio } khi bill gốc đã bị huỷ. Trừ theo tỷ lệ tiền trả lại trên bill gốc, nên trả hết thì trừ hết, đúng tới từng điểm.
 */
function reversalRows(earn, returns, cancelled, storeOf, soNgayTra) {
  const hanTra = addDays(earn.ngay, soNgayTra);
  const rows = [];
  let conTien = earn.giaTri;
  let conDiem = earn.diemChuongTrinh;
  let conDsmart = earn.diemDsmart;
  let conCong = earn.diemCongThem;
  const base = { programId: earn.programId, billGoc: earn.transNum, dieuKien: earn.dieuKien, phanTram: earn.phanTram };
  const sorted = returns.filter(r => r.ngay <= hanTra).sort((a, b) => `${a.ngay} ${a.gio} ${a.transNum}`.localeCompare(`${b.ngay} ${b.gio} ${b.transNum}`));
  for (const r of sorted) {
    const sauTra = Math.max(0, conTien - Math.abs(r.giaTri));
    const diemSau = Math.round((earn.diemChuongTrinh * sauTra) / earn.giaTri);
    const diem = diemSau - conDiem;
    const congSau = sauTra === 0 ? 0 : Math.min(conCong, Math.max(0, conCong + (diem - r.diemDsmart)));
    rows.push({
      ...base, loai: 'R', transNum: r.transNum, cardId: r.cardId || earn.cardId, custId: r.custId || earn.custId, stkId: r.stkId,
      maDiem: (storeOf(r.stkId) || {}).maDiem || null, ngay: r.ngay, gio: r.gio, giaTri: -Math.abs(r.giaTri),
      diemChuongTrinh: diem, diemDsmart: r.diemDsmart, diemCongThem: congSau - conCong, traHet: sauTra === 0
    });
    conTien = sauTra; conDiem = diemSau; conDsmart += r.diemDsmart; conCong = congSau;
  }
  if (cancelled && conTien > 0) {
    rows.push({
      ...base, loai: 'H', transNum: earn.transNum, cardId: earn.cardId, custId: earn.custId, stkId: earn.stkId, maDiem: earn.maDiem,
      ngay: cancelled.ngay, gio: cancelled.gio, giaTri: -conTien,
      diemChuongTrinh: -conDiem, diemDsmart: -Math.max(0, conDsmart), diemCongThem: -conCong, traHet: true
    });
  }
  return rows.map(r => ({ ...r, diemChuongTrinh: r.diemChuongTrinh || 0, diemDsmart: r.diemDsmart || 0, diemCongThem: r.diemCongThem || 0 }));
}

module.exports = {
  DEFAULT_RETURN_DAYS, MAX_RETURN_DAYS, OPEN_TIME, openAt, lastMinute, closeDay, statusOf, needsJob, canFinalize, addDays, isIsoDate, normalizeConditions, pointsOf, storeInScope, chooseProgram, earnRow, reversalRows
};
