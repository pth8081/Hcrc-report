// lib/tichDiemRunner.js — "Chương trình tặng voucher - tích điểm khách hàng" (bc-tich-diem, SourceType 'tichDiem', bản 15.0). Đọc dwh.LoyaltyPrograms và dwh.LoyaltyLedger do job
// etl/jobs/loyaltyPoints.js ghi; báo cáo không tự tính điểm. Công thức, ý nghĩa cột: bc-tich-diem.md.
const { sql, getPool } = require('../db');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { loadStoreScope, inClause } = require('./storeScope');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { applyDisplayCap, assignSttIfPresent, REPORT_ROW_SAFETY_CAP } = require('./reportCellFormat');
const { formatDateVN, dateTimeLabelVN, updatedText } = require('./reportTitleDate');
const { staleWarning, STALE_AFTER_HOURS } = require('./dataFreshness');
const { ASSUMED_DSMART_PERCENT, isEstimate, loadEstimate } = require('./tichDiemUocTinh');
const voucher = require('./tichDiemVoucher');
const phat = require('./tichDiemPhatVoucher');
const { isVoucher } = voucher;

const TICH_DIEM_SHEET_OPTIONS = [
  { value: 'chiTiet', label: 'Chi tiết theo bill' },
  { value: 'theoKhach', label: 'Theo khách hàng' },
  { value: 'theoSieuThi', label: 'Theo siêu thị' },
  { value: 'doiChieu', label: 'Đối chiếu phát voucher' },
  { value: 'theoNguoiPhat', label: 'Theo người phát' },
  { value: 'chuongTrinh', label: 'Chương trình' }
];
const TICH_DIEM_DEFAULT_SHEET = 'chiTiet';
const VOUCHER_ONLY_SHEETS = new Set(['doiChieu', 'theoNguoiPhat']); // chương trình tích điểm không có phần đối chiếu (người dùng chốt 30/12/2026)
const TRANG_THAI_OPTIONS = [
  { value: 'tich', label: 'Đã tích' },
  { value: 'tra1Phan', label: 'Trả lại 1 phần' },
  { value: 'huyCaBill', label: 'Đã huỷ cả bill' }
];
const TRANG_THAI_LABEL = new Map(TRANG_THAI_OPTIONS.map(o => [o.value, o.label]));
const RED_ROW = 'F8CBCB';
const LATE_DAYS = 2; // như etl/lib/loyaltyCalc.js: job còn đọc thêm 2 ngày sau hạn trả hàng
const PHAM_VI = { ALL: 'Tất cả Mart và Mini Mart', MART: 'Chỉ Mart', MINIMART: 'Chỉ Mini Mart' };
const UNKNOWN_CUSTOMER = '(Chưa xác định)';
const NO_CARD_CUSTOMER = 'Khách không có thẻ';
const TRIAL_NOTE = 'IT chưa bật ghi điểm vào DSMART, số liệu đang tính thử';

const vn = (n) => Number(n).toLocaleString('vi-VN');
const nowVn = () => new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
const trangThaiOf = (r) => (r.Loai === 'T' ? 'tich' : r.TraHet ? 'huyCaBill' : 'tra1Phan');

function toProgram(r) {
  const denNgay = r.KetThucLuc && r.KetThucLuc.slice(0, 10) < r.DenNgay ? r.KetThucLuc.slice(0, 10) : r.DenNgay;
  return {
    id: r.Id, name: r.Name, hinhThuc: r.HinhThuc, tuNgay: r.TuNgay, denNgayKhai: r.DenNgay, denNgay, ketThucLuc: r.KetThucLuc || null, phamVi: r.PhamVi, maDiemList: r.MaDiemList || '', theoDanhSach: !!r.TheoDanhSach,
    dieuKien: JSON.parse(r.DieuKienJson), phanTramDsmart: r.PhanTramDsmart === null ? null : Number(r.PhanTramDsmart), diemToiDa: r.DiemToiDa || null, emails: r.Emails, soNgayTra: r.SoNgayTra, soPhutNhan: r.SoPhutNhan, batBuocBill: !!r.BatBuocBill, doiSoatTu: r.DoiSoatTuNgay && r.DoiSoatTuNgay > r.TuNgay ? r.DoiSoatTuNgay : r.TuNgay, daiVoucher: r.DaiVoucherJson ? JSON.parse(r.DaiVoucherJson) : [], isActive: !!r.IsActive, daMo: !!r.DaMo,
    lastRunAt: r.LastRunAt, lastError: r.LastError, ghiDiem: !!r.GhiDiem, ghiDiemLyDo: r.GhiDiemLyDo, ghiThu: !!r.GhiThuJson, hoanDiem: !!r.HoanDiem
  };
}

async function loadPrograms() {
  const pool = await getPool('DWH');
  const result = await pool.request().query(`
    SELECT Id, Name, CONVERT(CHAR(10), StartDate, 120) AS TuNgay, CONVERT(CHAR(10), EndDate, 120) AS DenNgay, CONVERT(CHAR(16), KetThucLuc, 120) AS KetThucLuc, PhamVi, MaDiemList, TheoDanhSach, HinhThuc,
      DieuKienJson, PhanTramDsmart, DiemToiDa, Emails, SoNgayTra, SoPhutNhan, DaiVoucherJson, BatBuocBill, CONVERT(CHAR(10), DoiSoatTuNgay, 120) AS DoiSoatTuNgay, IsActive, DaMo, LastRunAt, LastError, GhiDiem, GhiDiemLyDo, GhiThuJson, HoanDiem FROM dwh.LoyaltyPrograms ORDER BY StartDate DESC, Id DESC`);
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
  if (!id) throw Object.assign(new Error('Chưa chọn "Chương trình"'), { userMessage: 'Chưa chọn "Chương trình"' });
  const program = (await loadPrograms()).find(p => p.id === id);
  if (!program) throw Object.assign(new Error('Chương trình này không còn tồn tại'), { userMessage: 'Chương trình này không còn tồn tại' });
  return program;
}

/** Bỏ trống ngày = cả chương trình, gồm cả những ngày sau khi đóng còn trừ điểm bill trả. Chương trình voucher thì tới hôm nay: khách tiêu voucher sau khi chương trình đóng. */
function resolveRange(program, eventDate) {
  const { from, to } = eventDate && typeof eventDate === 'object' ? eventDate : {};
  const today = nowVn().slice(0, 10);
  const end = new Date(`${program.denNgay}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + Math.max(program.soNgayTra, 1) + LATE_DAYS);
  const lastDay = end.toISOString().slice(0, 10);
  const defaultTo = today < program.tuNgay ? program.tuNgay : (today < lastDay || isVoucher(program) ? today : lastDay);
  const range = { from: from || program.tuNgay, to: to || defaultTo };
  if (range.from > range.to) range[from ? 'to' : 'from'] = from ? range.from : range.to;
  return range;
}

const TRANG_THAI_SQL = { tich: "Loai = 'T'", tra1Phan: "Loai <> 'T' AND TraHet = 0", huyCaBill: "Loai <> 'T' AND TraHet = 1" };

async function ledgerWhere(request, program, range, filterValues) {
  request.input('id', sql.Int, program.id).input('from', sql.Date, range.from).input('to', sql.Date, range.to);
  const where = ['ProgramId = @id', 'Ngay >= @from', 'Ngay <= @to'];
  const scope = await loadStoreScope(filterValues);
  if (scope) where.push(inClause(request, 'StkId', scope.stkIds, 'scopeStk'));
  const maDiem = Array.isArray(filterValues.maDiem) ? filterValues.maDiem.filter(Boolean) : [];
  if (maDiem.length) where.push(inClause(request, 'MaDiem', new Set(maDiem.map(String)), 'diem'));
  const maThe = String(filterValues.maThe || '').trim();
  if (maThe) {
    request.input('maThe', sql.VarChar(50), maThe.slice(0, 50));
    where.push('CardId = @maThe');
  }
  if (Object.hasOwn(TRANG_THAI_SQL, filterValues.trangThai || '')) where.push(TRANG_THAI_SQL[filterValues.trangThai]);
  return where.join(' AND ');
}

const numberOrNull = (v) => (v === null ? null : Number(v));

/**
 * BillThu: bill thứ mấy của thẻ đó trong ngày. Đếm trước khi lọc, nên lọc siêu thị hay trạng thái thì số thứ tự không đổi. Dòng trả, huỷ để trống.
 * DiemTruoc: số dư DSMART trước khi tích, không gồm điểm chương trình (etl/lib/loyaltyBalance.js) + phần chương trình cộng thêm của các bill trước cùng thẻ, đã ghi hay chưa, để các bill của 1 khách nối tiếp nhau.
 */
async function loadLedger(program, range, filterValues) {
  const request = (await getPool('DWH')).request();
  const where = await ledgerWhere(request, program, range, filterValues);
  const result = await request.query(`
    SELECT TOP (${REPORT_ROW_SAFETY_CAP + 1}) Loai, TransNum, BillGoc, CardId, StkId, MaDiem, CONVERT(CHAR(10), Ngay, 120) AS Ngay, Gio, GiaTri, DieuKien, PhanTram, DiemChuongTrinh,
      DiemDsmart, DiemCongThem, TraHet, l.TrangThaiGhi, g.TrangThai AS GhiTrangThai, g.GhiLuc, g.Loi AS GhiLoi, BillThu, DiemTieu, VoucherSau - VoucherTruoc AS MenhGia, SoDuTruoc + ISNULL(CongTruoc, 0) + ISNULL(CtKhac, 0) AS DiemTruoc
    FROM (
      SELECT *, CASE WHEN Loai = 'T' AND CardId <> '' THEN ROW_NUMBER() OVER (PARTITION BY CardId, Ngay, CASE WHEN Loai = 'T' THEN 1 ELSE 0 END ORDER BY Gio, TransNum) END AS BillThu,
        SUM(DiemCongThem) OVER (PARTITION BY CardId ORDER BY Ngay, Gio, TransNum, Loai DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS CongTruoc
      FROM dwh.LoyaltyLedger WHERE ProgramId = @id AND Ngay <= @to
    ) l OUTER APPLY (SELECT TrangThai, GhiLuc, Loi FROM dwh.LoyaltyPosts WHERE TransNum = l.TransNum AND Loai = l.Loai AND Lan = 1 AND l.HinhThuc = 'DIEM') g
    OUTER APPLY (SELECT SUM(Diem) AS CtKhac FROM dwh.LoyaltyPosts WHERE CardId = l.CardId AND l.CardId <> '' AND ProgramId <> @id AND TrangThai = 'DA_GHI' AND Ngay <= l.Ngay) k
    WHERE ${where} ORDER BY l.Ngay, Gio, TransNum, Loai DESC`);
  const rows = result.recordset.map(r => ({
    ...r, GiaTri: Number(r.GiaTri), DiemChuongTrinh: Number(r.DiemChuongTrinh), DiemDsmart: Number(r.DiemDsmart), DiemCongThem: Number(r.DiemCongThem), PhanTram: Number(r.PhanTram),
    BillThu: numberOrNull(r.BillThu), DiemTieu: numberOrNull(r.DiemTieu), DiemTruoc: numberOrNull(r.DiemTruoc), MenhGia: numberOrNull(r.MenhGia)
  }));
  const capHit = rows.length > REPORT_ROW_SAFETY_CAP;
  return { rows: capHit ? rows.slice(0, REPORT_ROW_SAFETY_CAP) : rows, capHit };
}

const storeNameOf = (mapping, r) => {
  if (!r.MaDiem) return `${r.StkId} (chưa khai ánh xạ)`;
  return (mapping.get(r.MaDiem) || {}).tenSieuThi || `${r.MaDiem} (chưa khai tên)`;
};

const TALL_PDF_HEADER = { standaloneColumnFontColors: {} }; // khai trường này thì exportPdf.js nới dòng tiêu đề theo số dòng chữ; để trống là giữ màu chữ mặc định

const CHI_TIET_COLUMNS = [
  { key: 'stt', label: 'TT', width: 0.5 },
  { key: 'ngay', label: 'Ngày', width: 0.9 },
  { key: 'gio', label: 'Giờ', width: 0.6 },
  { key: 'maDiem', label: 'Mã điểm', width: 0.7 },
  { key: 'tenSieuThi', label: 'Siêu thị', width: 1.6 },
  { key: 'soBill', label: 'Số bill', width: 1.4 },
  { key: 'maThe', label: 'Mã thẻ', width: 1.1 },
  { key: 'tenKhachHang', label: 'Khách hàng', width: 1.5 },
  { key: 'billThu', label: 'Bill thứ mấy trong ngày', width: 0.8 },
  { key: 'giaTri', label: 'Giá trị bill', width: 1.1 },
  { key: 'dieuKien', label: 'Điều kiện', width: 0.9 },
  { key: 'phanTram', label: '% khách được hưởng', width: 0.8, format: 'percent', decimals: 2 },
  { key: 'phanTramDs', label: '% DSMART đang tích', width: 0.8, format: 'percent', decimals: 2 },
  { key: 'phanTramCong', label: '% chương trình cộng', width: 0.8, format: 'percent', decimals: 2 },
  { key: 'diemTieu', label: 'Điểm khách tiêu', width: 1 },
  { key: 'diemTruoc', label: 'Điểm trước khi tích', width: 1.1 },
  { key: 'diemSau', label: 'Điểm sau khi tích', width: 1.1 },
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

/** Cột "Ghi vào DSMART" của từng bill (bản 17.9, quy tắc A15). */
function ghiLabel(r, p) {
  if (r.GhiTrangThai === 'DA_GHI') return `Đã ghi ${dateTimeLabelVN(r.GhiLuc)}`;
  if (r.GhiTrangThai === 'LOI') return `Ghi lỗi: ${r.GhiLoi || 'không rõ'}`;
  if (r.GhiTrangThai === 'CHO_DUYET') return 'Chờ IT duyệt (nhiều điểm)';
  if (!r.DiemCongThem) return 'Không phải ghi';
  if (!p.ghiDiem) return 'Chờ IT bật';
  if (r.GhiTrangThai) return 'Chờ ghi';
  return p.ghiThu ? 'Ngoài phạm vi chạy thử' : 'Chưa ghi';
}

/** Chương trình đang ghi điểm hay không, và vì sao tắt. */
function postingText(p) {
  if (!p.ghiDiem) return `Đang tắt, chờ IT bật${p.ghiDiemLyDo ? ` (${p.ghiDiemLyDo})` : ''}`;
  return p.hoanDiem ? 'Đang thu lại toàn bộ điểm đã ghi' : p.ghiThu ? 'Đang chạy thử trong phạm vi hẹp' : 'Đang bật';
}

/** Số dòng và điểm đã ghi, chờ, lỗi của chương trình. */
async function loadPosting(program) {
  const { recordset } = await (await getPool('DWH')).request().input('id', sql.Int, program.id).query('SELECT TrangThai, COUNT(*) AS n, SUM(Diem) AS diem FROM dwh.LoyaltyPosts WHERE ProgramId = @id GROUP BY TrangThai');
  const by = Object.fromEntries(recordset.map(r => [r.TrangThai, { dong: r.n, diem: Number(r.diem) }]));
  const part = (key, label) => (by[key] ? [`${label} ${vn(by[key].dong)} dòng, ${vn(by[key].diem)} điểm`] : []);
  return { loi: (by.LOI || {}).dong || 0, choDuyet: (by.CHO_DUYET || {}).dong || 0, text: [postingText(program), ...part('DA_GHI', 'đã ghi'), ...part('CHO', 'chờ ghi'), ...part('CHO_DUYET', 'chờ duyệt'), ...part('LOI', 'ghi lỗi')].join('; ') };
}

const round2 = (n) => Math.round(n * 100) / 100;
const dsmartPercentOf = (giaTri, diemDsmart) => (giaTri ? round2((diemDsmart / giaTri) * 100) : null); // % DSMART thật sự đã tích ở bill
/** Đã khai % DSMART: % khách được hưởng trừ số đã khai. Để trống: trừ % DSMART thật của đúng bill đó. */
const extraPercent = (p, phanTram, phanTramDs) => (p.phanTramDsmart === null && phanTramDs === null ? null : round2(Math.max(0, phanTram - (p.phanTramDsmart ?? phanTramDs))));
const conditionLabel = (dieuKien, tangVoucher) => (tangVoucher ? voucher.labelOf(dieuKien) : dieuKien ? `Điều kiện ${dieuKien}` : '% riêng của thẻ');

/** DSMART thật sự đã tích bao nhiêu % trên các bill của chương trình, để đối chiếu số đã khai. */
async function loadActualDsmart(program) {
  const pool = await getPool('DWH');
  const result = await pool.request().input('id', sql.Int, program.id)
    .query("SELECT SUM(CAST(DiemDsmart AS FLOAT)) AS diem, SUM(CAST(GiaTri AS FLOAT)) AS giaTri FROM dwh.LoyaltyLedger WHERE ProgramId = @id AND Loai = 'T'");
  const { diem, giaTri } = result.recordset[0];
  return giaTri ? Math.round((diem / giaTri) * 10000) / 100 : null;
}

function chiTietRows(ledger, mapping, program, handout) {
  return ledger.map(r => ({
    ngay: formatDateVN(r.Ngay, '/'), gio: r.Gio, maDiem: r.MaDiem || '', tenSieuThi: storeNameOf(mapping, r), soBill: r.TransNum, maThe: r.CardId, billThu: r.BillThu, giaTri: r.GiaTri, menhGia: r.MenhGia,
    dieuKien: conditionLabel(r.DieuKien, isVoucher(program)), phanTram: r.PhanTram, phanTramDs: dsmartPercentOf(r.GiaTri, r.DiemDsmart), phanTramCong: extraPercent(program, r.PhanTram, dsmartPercentOf(r.GiaTri, r.DiemDsmart)),
    diemTieu: r.DiemTieu, diemTruoc: r.DiemTruoc, diemSau: r.DiemTruoc === null ? null : r.DiemTruoc + r.DiemChuongTrinh, diemChuongTrinh: r.DiemChuongTrinh, diemDsmart: r.DiemDsmart, diemCongThem: r.DiemCongThem,
    trangThai: isVoucher(program) && r.Loai === 'T' ? 'Được tặng' : TRANG_THAI_LABEL.get(trangThaiOf(r)), billGoc: r.BillGoc || '', ghiDsmart: ghiLabel(r, program), ...(handout && r.Loai === 'T' ? phat.detailOf(handout.bills.get(r.TransNum)) : {}),
    ...(r.Loai === 'T' ? {} : { __rowFillColor: RED_ROW })
  }));
}

const SUMMARY_SQL = `
  SUM(CASE WHEN Loai = 'T' THEN 1 ELSE 0 END) AS soBillDat, SUM(CASE WHEN Loai <> 'T' THEN 1 ELSE 0 END) AS soBillTra,
  SUM(CASE WHEN Loai = 'T' THEN GiaTri ELSE 0 END) AS giaTriMua, SUM(CASE WHEN Loai <> 'T' THEN GiaTri ELSE 0 END) AS giaTriTra,
  SUM(CASE WHEN Loai = 'T' THEN DiemChuongTrinh ELSE 0 END) AS diemTich, SUM(CASE WHEN Loai <> 'T' THEN DiemChuongTrinh ELSE 0 END) AS diemTru,
  SUM(DiemChuongTrinh) AS diemConLai, SUM(DiemCongThem) AS congThem, SUM(DiemDsmart) AS diemDsmart, SUM(DiemTieu) AS diemTieu, ${voucher.VOUCHER_SQL}`;
const toNumbers = (r) => ({ ...r, ...Object.fromEntries([...SUMMARY_KEYS, ...voucher.VOUCHER_KEYS, 'diemDsmart', 'diemTieu'].map(k => [k, Number(r[k] || 0)])) });

/** Tổng cả khoảng ngày, cộng ngay trong SQL nên không phụ thuộc trần số dòng của sheet chi tiết. */
async function loadTotals(program, range, filterValues, values = []) {
  const request = (await getPool('DWH')).request();
  const where = await ledgerWhere(request, program, range, filterValues);
  return toNumbers((await request.query(`SELECT ${SUMMARY_SQL}${voucher.countSql(values)} FROM dwh.LoyaltyLedger WHERE ${where}`)).recordset[0]);
}

/** Cộng theo thẻ hoặc theo siêu thị. Dòng chưa có mã điểm thì để riêng từng mã kho. */
async function loadSummary(program, range, filterValues, byCard, values = []) {
  const request = (await getPool('DWH')).request();
  const where = await ledgerWhere(request, program, range, filterValues);
  const keys = byCard ? 'CardId' : 'MaDiem, CASE WHEN MaDiem IS NULL THEN StkId END';
  const result = await request.query(`SELECT ${byCard ? 'CardId' : 'MaDiem, CASE WHEN MaDiem IS NULL THEN StkId END AS StkId'}, ${SUMMARY_SQL}${voucher.countSql(values)} FROM dwh.LoyaltyLedger WHERE ${where} GROUP BY ${keys}`);
  return result.recordset.map(toNumbers);
}

/** Các mệnh giá có cột đếm riêng ở sheet tổng hợp. */
async function loadVoucherValues(program) {
  const { recordset } = await (await getPool('DWH')).request().input('id', sql.Int, program.id).query('SELECT DISTINCT VoucherSau AS v FROM dwh.LoyaltyLedger WHERE ProgramId = @id AND VoucherSau > 0');
  return voucher.valueList(program, recordset.map(r => Number(r.v)));
}

async function attachCustomerNames(rows) {
  const info = await loadCustomerInfoByCardIds(await getPool('DWH'), rows.map(r => r.maThe));
  for (const r of rows) r.tenKhachHang = r.maThe === '' ? NO_CARD_CUSTOMER : (info.get(r.maThe) || {}).tenKhachHang || UNKNOWN_CUSTOMER;
}

async function mailLine(programId) {
  try {
    const pool = await getPool('RP');
    const result = await pool.request().input('id', sql.Int, programId)
      .query('SELECT TOP 1 CONVERT(CHAR(10), NgaySoLieu, 120) AS Ngay, Status, LastError FROM app.LoyaltyMailLog WHERE ProgramId = @id AND Status <> \'SKIPPED\' ORDER BY NgaySoLieu DESC');
    const r = result.recordset[0];
    if (!r) return 'Chưa gửi email nào';
    return r.Status === 'SUCCESS' ? `Đã gửi số liệu ngày ${formatDateVN(r.Ngay, '/')}` : `Gửi lỗi số liệu ngày ${formatDateVN(r.Ngay, '/')}: ${r.LastError || ''}`;
  } catch { return 'Chưa đọc được'; }
}

/** Số thẻ đang áp dụng, hoặc null nếu chương trình áp dụng cho mọi thẻ. */
async function countCards(program) {
  if (!program.theoDanhSach) return null;
  const { recordset: [r] } = await (await getPool('DWH')).request().input('id', sql.Int, program.id)
    .query('SELECT COUNT(*) AS n, COUNT(PhanTram) AS rieng, COUNT(MenhGia) AS riengVoucher FROM dwh.LoyaltyProgramCards WHERE ProgramId = @id AND DenNgay IS NULL');
  return r;
}

async function programRows(p, mapping, mail, thucTe) {
  const the = await countCards(p);
  const tangVoucher = isVoucher(p);
  const rieng = the ? (tangVoucher ? the.riengVoucher : the.rieng) : 0;
  const conditions = p.dieuKien.map((c, i) => ({
    thongTin: `Điều kiện ${i + 1}`, noiDung: tangVoucher ? voucher.conditionText(c) : `${!c.tu && c.den === null ? 'Mọi giá trị bill' : `Bill từ ${vn(c.tu)} ${c.den === null ? 'trở lên' : `đến dưới ${vn(c.den)}`}`}: khách được hưởng ${vn(c.phanTram)}%${p.phanTramDsmart === null ? '' : ` = DSMART ${vn(p.phanTramDsmart)}% + chương trình cộng thêm ${vn(extraPercent(p, c.phanTram))}%`}`
  }));
  const stores = p.phamVi === 'STORES'
    ? p.maDiemList.split(',').filter(Boolean).map(m => `${m} ${(mapping.get(m) || {}).tenSieuThi || ''}`.trim()).join(', ')
    : PHAM_VI[p.phamVi];
  return [
    { thongTin: 'Tên chương trình', noiDung: p.name },
    { thongTin: 'Hình thức tặng', noiDung: tangVoucher ? 'Voucher theo mệnh giá' : 'Tích điểm theo %' },
    { thongTin: 'Thời gian áp dụng', noiDung: `05:00 ngày ${formatDateVN(p.tuNgay, '/')} đến 24:00 ngày ${formatDateVN(p.denNgayKhai, '/')}` },
    ...(p.ketThucLuc ? [{ thongTin: 'Kết thúc sớm lúc', noiDung: `${p.ketThucLuc.slice(11)} ngày ${formatDateVN(p.ketThucLuc.slice(0, 10), '/')}` }] : []),
    { thongTin: 'Trạng thái', noiDung: statusLabel(p) },
    { thongTin: 'Siêu thị áp dụng', noiDung: stores },
    { thongTin: 'Khách áp dụng', noiDung: the ? `Chỉ danh sách thẻ: ${vn(the.n)} thẻ đang áp dụng${rieng ? `, trong đó ${vn(rieng)} thẻ có ${tangVoucher ? 'mệnh giá' : '%'} riêng` : ''}` : tangVoucher ? 'Tất cả khách mua lẻ, kể cả khách không có thẻ' : 'Tất cả thẻ' },
    ...conditions,
    ...(tangVoucher ? [{ thongTin: 'Cách tính', noiDung: 'Mỗi bill đạt điều kiện được 1 voucher. Khách trả 1 phần thì xét lại theo số tiền còn lại, trả hết hoặc huỷ bill thì không còn được tặng' }] : [
      { thongTin: '% DSMART đang tự tích', noiDung: `${p.phanTramDsmart === null ? 'Lấy theo số DSMART đã tích ở từng bill' : `Khai ${vn(p.phanTramDsmart)}%`}${thucTe === null ? '' : `. Thực tế trên các bill đã tích: ${vn(thucTe)}%`}` },
      { thongTin: 'Cách tính', noiDung: '% khách được hưởng đã gồm phần DSMART tự tích. Khách trả hàng thì chương trình chỉ trừ phần đã cộng thêm, phần của DSMART do DSMART tự trừ. 1 điểm = 1 đồng' },
      { thongTin: 'Điểm tối đa 1 bill', noiDung: p.diemToiDa ? vn(p.diemToiDa) : 'Không giới hạn' }
    ]),
    { thongTin: tangVoucher ? 'Xét lại voucher khi khách trả hàng' : 'Trừ điểm bill trả hàng', noiDung: `Trả trong vòng ${p.soNgayTra} ngày sau khi mua` },
    ...(tangVoucher ? [
      { thongTin: 'Dải mã voucher', noiDung: p.daiVoucher.map(d => (d.tu === d.den ? d.tu : `${d.tu} đến ${d.den}`)).join('; ') || 'Chưa khai' },
      { thongTin: 'Khách được nhận voucher', noiDung: `Trong vòng ${vn(p.soPhutNhan)} phút sau khi mua, tại siêu thị đã mua` },
      { thongTin: 'Số bill khi phát voucher', noiDung: p.batBuocBill ? 'Thu ngân bắt buộc nhập' : 'Không bắt buộc nhập' },
      { thongTin: 'Đối soát phát voucher', noiDung: `Từ ngày ${formatDateVN(p.doiSoatTu, '/')}` }
    ] : []),
    { thongTin: 'Email người quản lý', noiDung: p.emails },
    { thongTin: 'Email gần nhất', noiDung: mail },
    { thongTin: tangVoucher ? 'Tính gần nhất' : 'Tính điểm gần nhất', noiDung: p.lastRunAt ? dateTimeLabelVN(p.lastRunAt) : 'Chưa chạy lần nào' },
    tangVoucher ? { thongTin: 'Đồng bộ sang DSMART', noiDung: 'Không đồng bộ. Chương trình tặng voucher luôn bị chặn' } : { thongTin: 'Ghi điểm vào DSMART', noiDung: (await loadPosting(p)).text }
  ];
}

// ---- Ước tính theo ngày quá khứ (bản 15.2, bc-tich-diem.md mục 1.8) ----
const ESTIMATE_POINTS = [
  { key: 'diem', label: 'Điểm khách được hưởng', width: 1.1 },
  { key: 'dsmart', label: 'Trong đó DSMART tự tích', width: 1.1 },
  { key: 'congThem', label: 'Chương trình cộng thêm', width: 1.1 }
];
const ESTIMATE_DETAIL_KEYS = ['stt', 'ngay', 'maDiem', 'tenSieuThi', 'soBill', 'maThe', 'tenKhachHang', 'giaTri', 'dieuKien', 'phanTram', 'phanTramDs', 'phanTramCong'];
const ESTIMATE_SUMMARY = [{ key: 'soBillDat', label: 'Số bill đạt', width: 0.8 }, { key: 'giaTri', label: 'Giá trị bill', width: 1.2 }, ...ESTIMATE_POINTS];
const ESTIMATE_KEYS = ['giaTri', 'diem', 'dsmart', 'congThem'];

function sumEstimate(rows, labels) {
  const out = { ...labels, soBillDat: rows.length, giaTri: 0, diem: 0, dsmart: 0, congThem: 0 };
  for (const r of rows) for (const k of ESTIMATE_KEYS) out[k] += r[k];
  return out;
}

function groupEstimate(rows, key, labelsOf, sum) {
  const groups = new Map();
  for (const r of rows) { if (!groups.has(r[key])) groups.set(r[key], []); groups.get(r[key]).push(r); }
  return [...groups].map(([value, list]) => sum(list, labelsOf(value)));
}

async function runEstimate({ program, sheet, range, rangeText, mapping, filterValues, pagination }) {
  const est = await loadEstimate(program, range, mapping, {
    scope: await loadStoreScope(filterValues),
    maDiems: Array.isArray(filterValues.maDiem) ? filterValues.maDiem.filter(Boolean).map(String) : [],
    maThe: String(filterValues.maThe || '').trim()
  });
  const tangVoucher = isVoucher(program);
  const list = tangVoucher ? voucher.valueList(program, est.rows.map(r => r.menhGia)) : { values: [], gop: false };
  const { values } = list;
  const sum = tangVoucher ? (rows, labels) => voucher.sumEstimate(rows, values, labels) : sumEstimate;
  const total = sum(est.rows, {});
  const donVi = tangVoucher ? 'đồng tiền voucher' : 'điểm';
  if (tangVoucher) total.congThem = total.menhGia; // phần chương trình phải trả, dùng cho dự phóng
  const truTraHang = Math.round(total.congThem * est.tyLeTra);
  const nameOf = (maDiem) => (mapping.get(maDiem) || {}).tenSieuThi || `${maDiem} (chưa khai tên)`;
  const percent = vn(Math.round(est.tyLeTra * 10000) / 100);
  const base = {
    displayTitle: `Chương trình tặng voucher - tích điểm khách hàng - ${program.name} - Ước tính`,
    periodLabel: `${rangeText} · Ước tính: áp điều kiện của chương trình vào bill cũ, chưa trừ bill trả hàng, không phải ${tangVoucher ? 'voucher đã tặng' : 'điểm đã tích'} cho khách`, dataRange: range,
    updatedLabel: updatedText(est.updated.label)
  };
  const warnings = [...est.updated.warnings, `Chương trình bắt đầu ${formatDateVN(program.tuNgay, '/')}, nên số dưới đây là ước tính: áp điều kiện của chương trình vào bill ${tangVoucher && !program.theoDanhSach ? 'bán lẻ' : 'quẹt thẻ'} của khoảng ngày đã chọn. Khách chưa được ${tangVoucher ? 'tặng các voucher' : 'cộng các điểm'} này.`];
  const today = nowVn().slice(0, 10);
  const ngayThieu = est.ngayThieu.filter(d => d <= today);
  if (ngayThieu.length) {
    warnings.push(`Kho dữ liệu không có bill của ${vn(ngayThieu.length)} ngày: ${ngayThieu.slice(0, 5).map(d => formatDateVN(d, '/')).join(', ')}${ngayThieu.length > 5 ? ', ...' : ''}.`);
  }
  if (range.to > today) warnings.push(`Các ngày sau hôm nay (${formatDateVN(today, '/')}) chưa có bill.`);
  if (est.soBillTra) warnings.push(`Có ${vn(est.soBillTra)} bill trả hàng, bằng ${percent}% giá trị mua. Ước tính chương trình ${tangVoucher ? 'giảm' : 'trừ lại'} ${vn(truTraHang)} ${donVi}, còn ${vn(total.congThem - truTraHang)} ${donVi}. Phần trừ này không nằm trong bảng.`);
  if (!tangVoucher && program.phanTramDsmart === null) warnings.push(`Kho dữ liệu không có điểm DSMART của từng bill, nên lấy ${ASSUMED_DSMART_PERCENT}%.`);
  if (filterValues.trangThai || filterValues.tinhTrangPhat) warnings.push('Ô "Trạng thái" và "Tình trạng phát" không áp dụng khi xem ước tính.');
  if (VOUCHER_ONLY_SHEETS.has(sheet.value)) return { ...base, columns: phat.PROBLEM_COLUMNS, rows: [], warnings: ['Sheet này chỉ có số khi chương trình đã chạy, không có ở phần ước tính ngày cũ.'] };

  if (sheet.value === 'chuongTrinh') {
    const columns = [{ key: 'thongTin', label: 'Thông tin', width: 1 }, { key: 'noiDung', label: 'Nội dung', width: 3 }];
    const rows = [
      { thongTin: 'Khoảng ngày ước tính', noiDung: `${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')}, ${vn(est.soNgay)} ngày có số liệu` },
      { thongTin: 'Bill đạt điều kiện', noiDung: `${vn(total.soBillDat)} bill, giá trị ${vn(total.giaTri)}` },
      { thongTin: tangVoucher ? 'Tiền voucher phải tặng' : 'Chương trình cộng thêm', noiDung: tangVoucher ? `${vn(total.menhGia)} đồng, ${vn(total.soVoucher)} voucher` : `${vn(total.congThem)} điểm` },
      { thongTin: tangVoucher ? 'Ước tính giảm khi trả hàng' : 'Ước tính trừ lại khi trả hàng', noiDung: `${vn(-truTraHang || 0)} ${donVi} (${percent}%)` },
      { thongTin: 'Còn lại', noiDung: `${vn(total.congThem - truTraHang)} ${donVi}, trung bình ${vn(est.soNgay ? Math.round((total.congThem - truTraHang) / est.soNgay) : 0)} ${donVi} 1 ngày` },
      ...await programRows(program, mapping, await mailLine(program.id), null)
    ];
    return { ...base, columns, rows, warnings };
  }

  const summary = tangVoucher ? voucher.estimateSummaryColumns(list) : ESTIMATE_SUMMARY;
  const sortKey = tangVoucher ? 'menhGia' : 'diem';
  let columns;
  let rows;
  let capHit = false;
  if (sheet.value === 'chiTiet') {
    columns = tangVoucher ? voucher.estimateDetailColumns(CHI_TIET_COLUMNS) : [...CHI_TIET_COLUMNS.filter(c => ESTIMATE_DETAIL_KEYS.includes(c.key)), ...ESTIMATE_POINTS];
    capHit = est.rows.length > REPORT_ROW_SAFETY_CAP;
    rows = est.rows.slice(0, REPORT_ROW_SAFETY_CAP).map(r => ({
      ngay: formatDateVN(r.ngay, '/'), maDiem: r.maDiem, tenSieuThi: nameOf(r.maDiem), soBill: r.transNum, maThe: r.cardId, giaTri: r.giaTri, dieuKien: conditionLabel(r.dieuKien, tangVoucher), menhGia: r.menhGia,
      phanTram: r.phanTram, phanTramDs: program.phanTramDsmart ?? ASSUMED_DSMART_PERCENT, phanTramCong: extraPercent(program, r.phanTram, ASSUMED_DSMART_PERCENT), diem: r.diem, dsmart: r.dsmart, congThem: r.congThem
    }));
  } else if (sheet.value === 'theoKhach') {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maThe', label: 'Mã thẻ', width: 1.1 }, { key: 'tenKhachHang', label: 'Khách hàng', width: 1.6 }, ...summary];
    rows = groupEstimate(est.rows, 'cardId', maThe => ({ maThe }), sum).sort((a, b) => b[sortKey] - a[sortKey] || a.maThe.localeCompare(b.maThe));
  } else {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maDiem', label: 'Mã điểm', width: 0.7 }, { key: 'tenSieuThi', label: 'Siêu thị', width: 1.8 }, ...summary];
    rows = groupEstimate(est.rows, 'maDiem', maDiem => ({ maDiem, tenSieuThi: nameOf(maDiem) }), sum).sort((a, b) => a.maDiem.localeCompare(b.maDiem));
  }
  const capped = applyDisplayCap(rows, pagination);
  const out = [...capped.rows];
  if (sheet.value !== 'theoSieuThi') await attachCustomerNames(out);
  if (out.length) out.push({ ...total, [sheet.value === 'theoKhach' ? 'maThe' : 'tenSieuThi']: 'Tổng cộng', __isSubtotal: true, __isGrandTotal: true });
  assignSttIfPresent(out, columns);
  return { ...base, columns, rows: out, ...TALL_PDF_HEADER, warnings: [...warnings, ...capped.warnings], rowLimit: capHit ? REPORT_ROW_SAFETY_CAP : null };
}

/** Giải thích khi khoảng ngày không nằm trọn trong chương trình, để không hiện bảng trống mà không rõ lý do. */
function rangeWarning(program, range) {
  const start = formatDateVN(program.tuNgay, '/');
  if (nowVn() < `${program.tuNgay} 05:00`) return `Chương trình chưa bắt đầu (5h sáng ngày ${start}). Muốn ước tính điểm thì chọn cả "Từ ngày" và "Đến ngày" trong quá khứ.`;
  if (range.from < program.tuNgay) return `Bảng chỉ có bill từ ${start}, ngày chương trình bắt đầu. Muốn ước tính các ngày trước đó thì chọn "Đến ngày" trước ${start}.`;
  return range.from > program.denNgay ? `Chương trình đã đóng ngày ${formatDateVN(program.denNgay, '/')}. Sau ngày này chỉ có bill trả hàng, bill huỷ.` : null;
}

/** Job chưa tính được lượt nào cho chương trình này: không có bill trong báo cáo không có nghĩa là không có bill đạt điều kiện. */
function notRunWarning(program) {
  const status = statusLabel(program);
  if (program.lastRunAt || status === 'Chờ tới ngày') return null;
  const chua = 'Chương trình chưa được tính lượt nào nên báo cáo chưa có bill, không phải là không có bill đạt điều kiện.';
  if (program.lastError) return `${chua} Lượt tính gần nhất bị lỗi, quản trị xem lỗi ở trang ETL "Chương trình tích điểm".`;
  if (status === 'Tạm dừng') return `${chua} Chương trình đang tạm dừng, bấm "Chạy tiếp" ở trang ETL "Chương trình tích điểm".`;
  if (status === 'Đã đóng') return `${chua} Chương trình đã đóng. Vừa đóng trong vài ngày thì xem "Job đồng bộ" ở trang ETL "Chương trình tích điểm" có đang bật không.`;
  return `${chua} Bình thường có bill sau 5 đến 10 phút kể từ lúc tạo hoặc từ 5h sáng ngày bắt đầu. Quá 15 phút vẫn chưa có thì xem "Job đồng bộ" ở trang ETL "Chương trình tích điểm" có đang bật không. Job này chỉ đọc bill, không ghi gì vào DSMART.`;
}

/** Sheet "Đối chiếu phát voucher" và "Theo người phát". */
async function runHandoutSheet({ program, base, sheet, handout, range, filterValues, pagination, warnings }) {
  if (filterValues.trangThai) warnings.push('Ô "Trạng thái" không áp dụng cho sheet này.');
  const { issues, items } = await phat.filterHandout(handout, range, filterValues);
  const problems = sheet.value === 'doiChieu';
  if (problems) warnings.push(...phat.usedWarnings(handout, items));
  if (problems && program.lastRunAt && !program.daiVoucher.length) warnings.push(phat.NO_RANGE_NOTE);
  const columns = problems ? phat.PROBLEM_COLUMNS : phat.PERSON_COLUMNS;
  const rows = problems ? phat.problemRows(items, handout.nameOf) : phat.sumByPerson(issues, handout.nameOf);
  const capped = applyDisplayCap(rows, pagination);
  const out = [...capped.rows];
  if (!problems && rows.length) out.push({ nguoiPhat: 'Tổng cộng', ...phat.personTotal(rows), __isSubtotal: true, __isGrandTotal: true });
  if (problems && !rows.length && program.lastRunAt) warnings.push(filterValues.tinhTrangPhat || filterValues.maThe || !handout.duSoVoucher || (filterValues.maDiem || []).length || await loadStoreScope(filterValues) ? 'Không có vấn đề nào trong khoảng ngày và các ô lọc đang chọn.' : 'Không có vấn đề nào trong khoảng ngày này: bill nào được tặng cũng đã phát, không có voucher bị tiêu mà chưa phát.');
  if (!problems && filterValues.tinhTrangPhat) warnings.push('Ô "Tình trạng phát voucher" không áp dụng cho sheet này.');
  assignSttIfPresent(out, columns);
  return { ...base, columns, rows: out, ...TALL_PDF_HEADER, warnings: [...warnings, ...capped.warnings], rowLimit: null };
}

/** Các sheet của lượt xuất gộp và email: chương trình tích điểm không có 2 sheet đối chiếu. */
async function sheetOptionsFor(filterValues = {}) {
  const program = (await loadPrograms()).find(p => p.id === Number(filterValues.programId));
  return program && isVoucher(program) ? TICH_DIEM_SHEET_OPTIONS : TICH_DIEM_SHEET_OPTIONS.filter(s => !VOUCHER_ONLY_SHEETS.has(s.value));
}

async function runTichDiemReport(definition, filterValues = {}, pagination) {
  const program = await loadSelectedProgram(filterValues);
  const sheet = TICH_DIEM_SHEET_OPTIONS.find(s => s.value === filterValues.sheet) || TICH_DIEM_SHEET_OPTIONS[0];
  const range = resolveRange(program, filterValues.eventDate);
  const mapping = await loadDiemStkMapping();
  const rangeText = range.from === range.to ? `Dữ liệu ngày ${formatDateVN(range.from, '/')}` : `Dữ liệu từ ${formatDateVN(range.from, '/')} đến ${formatDateVN(range.to, '/')}`;
  if (isEstimate(program, filterValues.eventDate, range)) return runEstimate({ program, sheet, range, rangeText, mapping, filterValues, pagination });
  const tangVoucher = isVoucher(program);
  const base = {
    displayTitle: `Chương trình tặng voucher - tích điểm khách hàng - ${program.name}`,
    periodLabel: [rangeText, tangVoucher ? voucher.NOTE : program.ghiDiem ? `Ghi điểm vào DSMART: ${postingText(program)}` : TRIAL_NOTE].join(' · '), dataRange: range,
    updatedLabel: program.lastRunAt ? `Số liệu cập nhật đến ${dateTimeLabelVN(program.lastRunAt)}` : 'Chương trình chưa tính lần nào'
  };
  const jobStopped = statusLabel(program) === 'Đang chạy' && program.lastRunAt && Date.now() - program.lastRunAt > STALE_AFTER_HOURS * 3600 * 1000;
  const warnings = [jobStopped && staleWarning('Điểm của chương trình', program.lastRunAt), notRunWarning(program), rangeWarning(program, range)].filter(Boolean);
  if (program.lastError && program.lastRunAt) warnings.push(`Lượt tính điểm gần nhất bị lỗi, số liệu có thể chưa mới. Quản trị xem lỗi ở trang ETL "Chương trình tích điểm".`);

  if (VOUCHER_ONLY_SHEETS.has(sheet.value) && !tangVoucher) {
    return { ...base, columns: phat.PROBLEM_COLUMNS, rows: [], warnings: [`Sheet "${sheet.label}" chỉ dùng cho chương trình tặng voucher. Chương trình này tích điểm trực tiếp trên thẻ.`] };
  }
  if (filterValues.tinhTrangPhat && !tangVoucher) warnings.push('Ô "Tình trạng phát" chỉ áp dụng cho chương trình tặng voucher.');
  const handout = tangVoucher && sheet.value !== 'chuongTrinh' && sheet.value !== 'theoKhach' ? await phat.loadHandout(program, mapping, filterValues) : null;
  if (handout) {
    warnings.push(...handout.warnings);
    const { items } = await phat.filterHandout(handout, range, { ...filterValues, tinhTrangPhat: '' });
    const n = items.filter(i => i.loai === 'khongBill').length;
    if (n) warnings.push(`Có ${vn(n)} voucher phát mà thu ngân không nhập số bill, nên trong các bill ghi "Chưa phát" có thể có bill đã nhận voucher rồi. Muốn đối chiếu đúng thì bật "Bắt buộc thu ngân nhập số bill" ở trang ETL "Chương trình tích điểm".`);
  }
  if (tangVoucher && filterValues.tinhTrangPhat && !['chiTiet', 'doiChieu', 'theoNguoiPhat'].includes(sheet.value)) warnings.push('Ô "Tình trạng phát voucher" không áp dụng cho sheet này.');
  if (VOUCHER_ONLY_SHEETS.has(sheet.value)) return runHandoutSheet({ program, base, sheet, handout, range, filterValues, pagination, warnings });

  const thucTe = tangVoucher ? null : await loadActualDsmart(program);
  if (program.phanTramDsmart !== null && thucTe !== null && Math.abs(thucTe - program.phanTramDsmart) >= 0.05) {
    warnings.push(`DSMART thực tế đang tích ${vn(thucTe)}% trên các bill của chương trình, khác ${vn(program.phanTramDsmart)}% đã khai. Kiểm tra lại ô "% DSMART đang tự tích".`);
  }

  if (sheet.value === 'chuongTrinh') {
    const columns = [{ key: 'thongTin', label: 'Thông tin', width: 1 }, { key: 'noiDung', label: 'Nội dung', width: 3 }];
    return { ...base, columns, rows: await programRows(program, mapping, await mailLine(program.id), thucTe), warnings };
  }

  const list = tangVoucher ? await loadVoucherValues(program) : { values: [], gop: false };
  const { values } = list;
  const totals = voucher.withOther(values, await loadTotals(program, range, filterValues, values));
  const summaryColumns = tangVoucher ? voucher.summaryColumns(list) : SUMMARY_COLUMNS;
  const loadRows = async (byCard) => (await loadSummary(program, range, filterValues, byCard, values)).map(r => voucher.withOther(values, r));
  const summaryTotal = (label) => ({ ...label, ...Object.fromEntries(summaryColumns.map(c => [c.key, totals[c.key]])), __isSubtotal: true, __isGrandTotal: true });
  let columns;
  let rows;
  let total;
  let capHit = false;
  if (sheet.value === 'chiTiet') {
    columns = tangVoucher ? voucher.detailColumns(CHI_TIET_COLUMNS) : CHI_TIET_COLUMNS;
    const ledger = await loadLedger(program, range, filterValues);
    capHit = ledger.capHit;
    if (tangVoucher && filterValues.tinhTrangPhat) ledger.rows = ledger.rows.filter(r => r.Loai === 'T' && phat.matchStatus(handout.bills.get(r.TransNum) || {}, filterValues.tinhTrangPhat));
    rows = chiTietRows(ledger.rows, mapping, program, handout);
    const thieuSoDu = tangVoucher ? 0 : rows.filter(r => r.diemTruoc === null).length;
    if (thieuSoDu) warnings.push(`${vn(thieuSoDu)} dòng chưa có số dư thẻ nên cột "Điểm trước khi tích", "Điểm sau khi tích" để trống. Job tính điểm sẽ đọc lại ở lượt sau, trừ bill tháng cũ vì DSMART không còn dữ liệu.`);
    total = {
      tenSieuThi: 'Tổng cộng', giaTri: totals.giaTriMua + totals.giaTriTra, diemTieu: totals.diemTieu, diemChuongTrinh: totals.diemConLai, diemDsmart: totals.diemDsmart, diemCongThem: totals.congThem, menhGia: totals.voucherCon,
      __isSubtotal: true, __isGrandTotal: true
    };
    if (tangVoucher && filterValues.tinhTrangPhat) for (const k of ['giaTri', 'menhGia']) total[k] = rows.reduce((n, r) => n + r[k], 0); // lọc theo sổ phát nên không cộng sẵn trong SQL được
  } else if (sheet.value === 'theoKhach') {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maThe', label: 'Mã thẻ', width: 1.1 }, { key: 'tenKhachHang', label: 'Khách hàng', width: 1.6 }, ...summaryColumns];
    rows = (await loadRows(true)).map(r => ({ ...r, maThe: r.CardId })).sort((a, b) => (tangVoucher ? b.voucherCon - a.voucherCon : b.diemConLai - a.diemConLai) || a.maThe.localeCompare(b.maThe));
    total = summaryTotal({ maThe: 'Tổng cộng' });
  } else {
    columns = [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maDiem', label: 'Mã điểm', width: 0.7 }, { key: 'tenSieuThi', label: 'Siêu thị', width: 1.8 }, ...summaryColumns];
    rows = (await loadRows(false)).map(r => ({ ...r, maDiem: r.MaDiem || '', tenSieuThi: storeNameOf(mapping, r) })).sort((a, b) => a.maDiem.localeCompare(b.maDiem));
    total = summaryTotal({ tenSieuThi: 'Tổng cộng' });
    if (tangVoucher) {
      const { bills, items } = await phat.filterHandout(handout, range, { ...filterValues, tinhTrangPhat: '' });
      const byStore = phat.sumByStore(bills, items);
      const zero = Object.fromEntries(summaryColumns.map(c => [c.key, 0]));
      for (const r of rows) Object.assign(r, { daPhat: 0, chuaPhat: 0, tienChuaPhat: 0, khongBill: 0, choBill: 0, nghiVan: 0, pctPhat: null }, byStore.get(r.MaDiem || `|${r.StkId}`));
      const shown = new Set(rows.map(r => r.MaDiem || `|${r.StkId}`));
      for (const [key, s] of byStore) if (!shown.has(key)) rows.push({ ...zero, ...s, maDiem: s.maDiem || '', tenSieuThi: handout.nameOf(s.maDiem, s.stkId) }); // siêu thị chỉ có nghi vấn, không có bill được tặng
      rows.sort((a, b) => a.maDiem.localeCompare(b.maDiem));
      columns.push(...phat.STORE_COLUMNS);
      Object.assign(total, phat.sumTotals(rows));
    }
  }
  const hasRows = rows.length > 0;
  const capped = applyDisplayCap(rows, pagination);
  const out = [...capped.rows];
  if (sheet.value !== 'theoSieuThi') await attachCustomerNames(out);
  if (hasRows) out.push(total);
  assignSttIfPresent(out, columns);
  return { ...base, columns, rows: out, ...TALL_PDF_HEADER, warnings: [...warnings, ...capped.warnings], rowLimit: capHit ? REPORT_ROW_SAFETY_CAP : null };
}

module.exports = {
  runTichDiemReport, listLoyaltyProgramsForFilter, loadPrograms, loadTotals, loadPosting, resolveRange, sheetOptionsFor, TICH_DIEM_SHEET_OPTIONS, TICH_DIEM_DEFAULT_SHEET, TRANG_THAI_OPTIONS
};
