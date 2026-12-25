// lib/tichDiemRunner.js — "Báo cáo tích điểm" (bc-tich-diem, SourceType 'tichDiem', bản 15.0). Đọc dwh.LoyaltyPrograms và dwh.LoyaltyLedger do job
// etl/jobs/loyaltyPoints.js ghi; báo cáo không tự tính điểm. Công thức, ý nghĩa cột: bc-tich-diem.md.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { loadStoreScope, inClause } = require('./storeScope');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { applyDisplayCap, assignSttIfPresent, sumNumericField, REPORT_ROW_SAFETY_CAP } = require('./reportCellFormat');
const { formatDateVN, dateTimeLabelVN } = require('./reportTitleDate');

const TICH_DIEM_SHEET_OPTIONS = [
  { value: 'chiTiet', label: 'Chi tiết theo bill' },
  { value: 'theoKhach', label: 'Theo khách hàng' },
  { value: 'theoSieuThi', label: 'Theo siêu thị' },
  { value: 'chuongTrinh', label: 'Chương trình' }
];
const TICH_DIEM_DEFAULT_SHEET = 'chiTiet';
const TRANG_THAI_OPTIONS = [
  { value: 'tich', label: 'Đã tích' },
  { value: 'tra1Phan', label: 'Trả lại 1 phần' },
  { value: 'huyCaBill', label: 'Đã huỷ cả bill' }
];
const TRANG_THAI_LABEL = new Map(TRANG_THAI_OPTIONS.map(o => [o.value, o.label]));
const RED_ROW = 'F8CBCB';
const PHAM_VI = { ALL: 'Tất cả Mart và Mini Mart', MART: 'Chỉ Mart', MINIMART: 'Chỉ Mini Mart' };
const UNKNOWN_CUSTOMER = '(Chưa xác định)';
const TRIAL_NOTE = 'Đang tính thử, chưa ghi điểm vào DSMART';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const nowVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const trangThaiOf = (r) => (r.Loai === 'T' ? 'tich' : r.TraHet ? 'huyCaBill' : 'tra1Phan');

function toProgram(r) {
  const denNgay = r.KetThucLuc && r.KetThucLuc.slice(0, 10) < r.DenNgay ? r.KetThucLuc.slice(0, 10) : r.DenNgay;
  return {
    id: r.Id, name: r.Name, tuNgay: r.TuNgay, denNgayKhai: r.DenNgay, denNgay, ketThucLuc: r.KetThucLuc || null, phamVi: r.PhamVi, maDiemList: r.MaDiemList || '',
    dieuKien: JSON.parse(r.DieuKienJson), diemToiDa: r.DiemToiDa || null, emails: r.Emails, soNgayTra: r.SoNgayTra, isActive: !!r.IsActive, daMo: !!r.DaMo,
    lastRunAt: r.LastRunAt, lastError: r.LastError
  };
}

async function loadPrograms() {
  const pool = await getPool('DWH');
  const result = await pool.request().query(`
    SELECT Id, Name, CONVERT(CHAR(10), StartDate, 120) AS TuNgay, CONVERT(CHAR(10), EndDate, 120) AS DenNgay, CONVERT(CHAR(16), KetThucLuc, 120) AS KetThucLuc, PhamVi, MaDiemList,
      DieuKienJson, DiemToiDa, Emails, SoNgayTra, IsActive, DaMo, LastRunAt, LastError FROM dwh.LoyaltyPrograms ORDER BY StartDate DESC, Id DESC`);
  return result.recordset.map(toProgram);
}

/** Cùng cách hiểu với etl/lib/loyaltyCalc.js:statusOf. */
function statusLabel(p, now = nowVn()) {
  if (!p.daMo && !p.isActive) return 'Tạm dừng';
  if (p.ketThucLuc || now > `${p.denNgayKhai} 23:59`) return 'Đã đóng';
  if (!p.isActive) return 'Tạm dừng';
  return now < `${p.tuNgay} 05:00` ? 'Chờ tới ngày' : 'Đang chạy';
}

async function listLoyaltyProgramsForFilter() {
  return (await loadPrograms()).map(p => ({
    value: String(p.id), label: `${p.name} (${formatDateVN(p.tuNgay, '/')} - ${formatDateVN(p.denNgay, '/')})${statusLabel(p) === 'Đang chạy' ? '' : ` — ${statusLabel(p)}`}`
  }));
}

async function loadSelectedProgram(filterValues) {
  const id = Number(filterValues && filterValues.programId);
  if (!id) throw Object.assign(new Error('Chưa chọn "Chương trình tích điểm"'), { userMessage: 'Chưa chọn "Chương trình tích điểm"' });
  const program = (await loadPrograms()).find(p => p.id === id);
  if (!program) throw Object.assign(new Error('Chương trình tích điểm này không còn tồn tại'), { userMessage: 'Chương trình tích điểm này không còn tồn tại' });
  return program;
}

/** Bỏ trống ngày = cả chương trình, gồm cả những ngày sau khi đóng còn trừ điểm bill trả. */
function resolveRange(program, eventDate) {
  const { from, to } = eventDate && typeof eventDate === 'object' ? eventDate : {};
  const today = nowVn().slice(0, 10);
  const end = new Date(`${program.denNgay}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + program.soNgayTra);
  const lastDay = end.toISOString().slice(0, 10);
  const defaultTo = today < program.tuNgay ? program.tuNgay : (today < lastDay ? today : lastDay);
  const range = { from: from || program.tuNgay, to: to || defaultTo };
  if (range.from > range.to) range[from ? 'to' : 'from'] = from ? range.from : range.to;
  return range;
}

async function loadLedger(program, range, filterValues) {
  const pool = await getPool('DWH');
  const request = pool.request().input('id', sql.Int, program.id).input('from', sql.Date, range.from).input('to', sql.Date, range.to);
  const where = ['ProgramId = @id', 'Ngay >= @from', 'Ngay <= @to'];
  const scope = await loadStoreScope(filterValues);
  if (scope) where.push(inClause(request, 'StkId', scope.stkIds, 'scopeStk'));
  const maDiem = Array.isArray(filterValues.maDiem) ? filterValues.maDiem.filter(Boolean) : [];
  if (maDiem.length) where.push(inClause(request, 'MaDiem', new Set(maDiem.map(String)), 'diem'));
  const result = await request.query(`
    SELECT TOP (${REPORT_ROW_SAFETY_CAP + 1}) Loai, TransNum, BillGoc, CardId, StkId, MaDiem, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri, DieuKien, PhanTram, DiemChuongTrinh,
      DiemDsmart, DiemCongThem, TraHet, TrangThaiGhi, GhiLuc
    FROM dwh.LoyaltyLedger WHERE ${where.join(' AND ')} ORDER BY Ngay, Gio, Id`);
  const rows = result.recordset.map(r => ({
    ...r, GiaTri: Number(r.GiaTri), DiemChuongTrinh: Number(r.DiemChuongTrinh), DiemDsmart: Number(r.DiemDsmart), DiemCongThem: Number(r.DiemCongThem), PhanTram: Number(r.PhanTram)
  }));
  const capHit = rows.length > REPORT_ROW_SAFETY_CAP;
  return { rows: capHit ? rows.slice(0, REPORT_ROW_SAFETY_CAP) : rows, capHit };
}

const storeNameOf = (mapping, r) => {
  if (!r.MaDiem) return `${r.StkId} (chưa khai ánh xạ)`;
  return (mapping.get(r.MaDiem) || {}).tenSieuThi || `${r.MaDiem} (chưa khai tên)`;
};

const CHI_TIET_COLUMNS = [
  { key: 'stt', label: 'TT', width: 0.5 },
  { key: 'ngay', label: 'Ngày', width: 0.9 },
  { key: 'gio', label: 'Giờ', width: 0.6 },
  { key: 'maDiem', label: 'Mã điểm', width: 0.7 },
  { key: 'tenSieuThi', label: 'Siêu thị', width: 1.6 },
  { key: 'soBill', label: 'Số bill', width: 1.4 },
  { key: 'maThe', label: 'Mã thẻ', width: 1.1 },
  { key: 'tenKhachHang', label: 'Khách hàng', width: 1.5 },
  { key: 'giaTri', label: 'Giá trị bill', width: 1.1 },
  { key: 'dieuKien', label: 'Điều kiện', width: 0.9 },
  { key: 'phanTram', label: '% tích', width: 0.7, format: 'percent', decimals: 2 },
  { key: 'diemChuongTrinh', label: 'Điểm khách được hưởng', width: 1.1 },
  { key: 'diemDsmart', label: 'Trong đó DSMART tự tích', width: 1.1 },
  { key: 'diemCongThem', label: 'Chương trình cộng thêm', width: 1.1 },
  { key: 'trangThai', label: 'Trạng thái', width: 1.1 },
  { key: 'billGoc', label: 'Bill gốc', width: 1.4 },
  { key: 'ghiDsmart', label: 'Ghi vào DSMART', width: 1.2 }
];
const SUMMARY_COLUMNS = [
  { key: 'soBillDat', label: 'Số bill đạt', width: 0.8 },
  { key: 'soBillTra', label: 'Số bill trả, huỷ', width: 0.8 },
  { key: 'giaTriMua', label: 'Giá trị mua', width: 1.2 },
  { key: 'giaTriTra', label: 'Giá trị trả lại', width: 1.2 },
  { key: 'diemTich', label: 'Điểm tích', width: 1.1 },
  { key: 'diemTru', label: 'Điểm trừ', width: 1.1 },
  { key: 'diemConLai', label: 'Điểm còn lại', width: 1.1 },
  { key: 'congThem', label: 'Trong đó chương trình cộng thêm', width: 1.3 }
];
const SUMMARY_KEYS = SUMMARY_COLUMNS.map(c => c.key);

const totalRow = (labels, rows, keys) => ({ ...labels, ...Object.fromEntries(keys.map(k => [k, sumNumericField(rows, k)])), __isSubtotal: true, __isGrandTotal: true });

function ghiLabel(r) {
  if (r.TrangThaiGhi === 'TINH_THU') return 'Chưa ghi (tính thử)';
  if (r.TrangThaiGhi === 'LOI') return 'Ghi lỗi';
  return r.GhiLuc ? dateTimeLabelVN(r.GhiLuc) : 'Chờ ghi';
}

function chiTietRows(ledger, mapping) {
  return ledger.map(r => ({
    ngay: formatDateVN(r.Ngay, '/'), gio: r.Gio, maDiem: r.MaDiem || '', tenSieuThi: storeNameOf(mapping, r), soBill: r.TransNum, maThe: r.CardId, giaTri: r.GiaTri,
    dieuKien: `Điều kiện ${r.DieuKien}`, phanTram: r.PhanTram, diemChuongTrinh: r.DiemChuongTrinh, diemDsmart: r.DiemDsmart, diemCongThem: r.DiemCongThem,
    trangThai: TRANG_THAI_LABEL.get(trangThaiOf(r)), billGoc: r.BillGoc || '', ghiDsmart: ghiLabel(r), ...(r.Loai === 'T' ? {} : { __rowFillColor: RED_ROW })
  }));
}

function summarize(ledger, keyOf, labelsOf) {
  const groups = new Map();
  for (const r of ledger) {
    const key = keyOf(r);
    if (!groups.has(key)) groups.set(key, { ...labelsOf(r), ...Object.fromEntries(SUMMARY_KEYS.map(k => [k, 0])) });
    const g = groups.get(key);
    const earn = r.Loai === 'T';
    g[earn ? 'soBillDat' : 'soBillTra'] += 1;
    g[earn ? 'giaTriMua' : 'giaTriTra'] += r.GiaTri;
    g[earn ? 'diemTich' : 'diemTru'] += r.DiemChuongTrinh;
    g.diemConLai += r.DiemChuongTrinh;
    g.congThem += r.DiemCongThem;
  }
  return [...groups.values()];
}

async function attachCustomerNames(rows) {
  const info = await loadCustomerInfoByCardIds(await getPool('DWH'), rows.map(r => r.maThe));
  for (const r of rows) r.tenKhachHang = (info.get(r.maThe) || {}).tenKhachHang || UNKNOWN_CUSTOMER;
}

async function mailLine(programId) {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().input('id', sql.Int, programId)
      .query('SELECT TOP 1 CONVERT(CHAR(10), NgaySoLieu, 120) AS Ngay, Status, LastError FROM app.LoyaltyMailLog WHERE ProgramId = @id ORDER BY NgaySoLieu DESC');
    const r = result.recordset[0];
    if (!r) return 'Chưa gửi email nào';
    return r.Status === 'SUCCESS' ? `Đã gửi số liệu ngày ${formatDateVN(r.Ngay, '/')}` : `Gửi lỗi số liệu ngày ${formatDateVN(r.Ngay, '/')}: ${r.LastError || ''}`;
  } catch { return 'Chưa đọc được'; }
}

function programRows(p, mapping, mail) {
  const conditions = p.dieuKien.map((c, i) => ({
    thongTin: `Điều kiện ${i + 1}`, noiDung: `Bill từ ${vn(c.tu)} ${c.den === null ? 'trở lên' : `đến dưới ${vn(c.den)}`}: tích ${vn(c.phanTram)}%`
  }));
  const stores = p.phamVi === 'STORES'
    ? p.maDiemList.split(',').filter(Boolean).map(m => `${m} ${(mapping.get(m) || {}).tenSieuThi || ''}`.trim()).join(', ')
    : PHAM_VI[p.phamVi];
  return [
    { thongTin: 'Tên chương trình', noiDung: p.name },
    { thongTin: 'Thời gian áp dụng', noiDung: `05:00 ngày ${formatDateVN(p.tuNgay, '/')} đến 24:00 ngày ${formatDateVN(p.denNgayKhai, '/')}` },
    ...(p.ketThucLuc ? [{ thongTin: 'Kết thúc sớm lúc', noiDung: `${p.ketThucLuc.slice(11)} ngày ${formatDateVN(p.ketThucLuc.slice(0, 10), '/')}` }] : []),
    { thongTin: 'Trạng thái', noiDung: statusLabel(p) },
    { thongTin: 'Siêu thị áp dụng', noiDung: stores },
    ...conditions,
    { thongTin: 'Cách tính', noiDung: '% tích là tổng điểm khách được hưởng, đã gồm phần DSMART tự tích. 1 điểm = 1 đồng' },
    { thongTin: 'Điểm tối đa 1 bill', noiDung: p.diemToiDa ? vn(p.diemToiDa) : 'Không giới hạn' },
    { thongTin: 'Trừ điểm bill trả hàng', noiDung: `Trả trong vòng ${p.soNgayTra} ngày sau khi mua` },
    { thongTin: 'Email người quản lý', noiDung: p.emails },
    { thongTin: 'Email gần nhất', noiDung: mail },
    { thongTin: 'Tính điểm gần nhất', noiDung: p.lastRunAt ? dateTimeLabelVN(p.lastRunAt) : 'Chưa chạy lần nào' },
    { thongTin: 'Ghi điểm vào DSMART', noiDung: 'Chưa ghi, đang tính thử' }
  ];
}

async function runTichDiemReport(definition, filterValues = {}, pagination) {
  const program = await loadSelectedProgram(filterValues);
  const sheet = TICH_DIEM_SHEET_OPTIONS.find(s => s.value === filterValues.sheet) || TICH_DIEM_SHEET_OPTIONS[0];
  const range = resolveRange(program, filterValues.eventDate);
  const mapping = await loadDiemStkMapping();
  const rangeText = range.from === range.to ? `Dữ liệu ngày ${formatDateVN(range.from, '/')}` : `Dữ liệu từ ${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')}`;
  const updated = program.lastRunAt ? `cập nhật lúc ${dateTimeLabelVN(program.lastRunAt)}` : 'chưa tính lần nào';
  const base = {
    displayTitle: `Báo cáo tích điểm - ${program.name}`,
    periodLabel: [rangeText, updated, TRIAL_NOTE].join(' · '), dataRange: range
  };
  const warnings = [];
  if (program.lastError) warnings.push(`Lượt tính điểm gần nhất bị lỗi, số liệu có thể chưa mới: ${program.lastError}`);

  if (sheet.value === 'chuongTrinh') {
    const columns = [{ key: 'thongTin', label: 'Thông tin', width: 1 }, { key: 'noiDung', label: 'Nội dung', width: 3 }];
    return { ...base, columns, rows: programRows(program, mapping, await mailLine(program.id)), warnings };
  }

  const { rows: ledger, capHit } = await loadLedger(program, range, filterValues);
  const wanted = TRANG_THAI_LABEL.has(filterValues.trangThai) ? filterValues.trangThai : null;
  const picked = wanted ? ledger.filter(r => trangThaiOf(r) === wanted) : ledger;
  let columns;
  let rows;
  let total;
  if (sheet.value === 'chiTiet') {
    columns = CHI_TIET_COLUMNS;
    rows = chiTietRows(picked, mapping);
    total = totalRow({ tenSieuThi: 'Tổng cộng' }, rows, ['giaTri', 'diemChuongTrinh', 'diemDsmart', 'diemCongThem']);
  } else if (sheet.value === 'theoKhach') {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maThe', label: 'Mã thẻ', width: 1.1 }, { key: 'tenKhachHang', label: 'Khách hàng', width: 1.6 }, ...SUMMARY_COLUMNS];
    rows = summarize(picked, r => r.CardId, r => ({ maThe: r.CardId })).sort((a, b) => b.diemConLai - a.diemConLai || a.maThe.localeCompare(b.maThe));
    total = totalRow({ maThe: 'Tổng cộng' }, rows, SUMMARY_KEYS);
  } else {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maDiem', label: 'Mã điểm', width: 0.7 }, { key: 'tenSieuThi', label: 'Siêu thị', width: 1.8 }, ...SUMMARY_COLUMNS];
    rows = summarize(picked, r => r.MaDiem || r.StkId, r => ({ maDiem: r.MaDiem || '', tenSieuThi: storeNameOf(mapping, r) })).sort((a, b) => a.maDiem.localeCompare(b.maDiem));
    total = totalRow({ tenSieuThi: 'Tổng cộng' }, rows, SUMMARY_KEYS);
  }
  const hasRows = rows.length > 0;
  const capped = applyDisplayCap(rows, pagination);
  const out = [...capped.rows];
  if (sheet.value !== 'theoSieuThi') await attachCustomerNames(out);
  if (hasRows) out.push(total);
  assignSttIfPresent(out, columns);
  return { ...base, columns, rows: out, warnings: [...warnings, ...capped.warnings], rowLimit: capHit ? REPORT_ROW_SAFETY_CAP : null };
}

module.exports = {
  runTichDiemReport, listLoyaltyProgramsForFilter, loadPrograms, loadLedger, resolveRange, TICH_DIEM_SHEET_OPTIONS, TICH_DIEM_DEFAULT_SHEET, TRANG_THAI_OPTIONS
};
