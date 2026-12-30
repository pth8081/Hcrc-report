// lib/salesTargetsImport.js — Đọc file Excel chỉ tiêu (target/KPI) admin tải
// lên và ghi vào dwh.SalesTargets (bảng RIÊNG khỏi dwh.ReportFacts — xem
// dwh/schema.sql + dwh/grants.sql). Dùng RIÊNG pool "DWH_TARGET_IMPORTER"
// (KHÔNG dùng pool "DWH"/etl_writer) — xem routes/admin/salesTargets.js.
//
// TỰ NHẬN DIỆN 1 trong 3 định dạng file theo tên cột ở dòng tiêu đề (dò tối
// đa 3 dòng đầu — mẫu "Lãnh đạo Tập đoàn" có 1 dòng ghi chú trước dòng tiêu
// đề thật) — xem detectHeaderRow():
//
//   (1) "generic" — dòng 1 header, 2 cột CỐ ĐỊNH "MaSieuThi" + "Thang"
//       (dạng YYYY-MM) — hành vi CŨ, chỉ tiêu THEO THÁNG, các cột sau tuỳ ý
//       trở thành tên chỉ tiêu. Dành cho báo cáo khác ngoài LDTD/HCRC nếu
//       sau này cần chỉ tiêu tháng đơn giản.
//   (2) "ldtd-daily" — đúng mẫu file thật đội Lãnh đạo Tập đoàn gửi
//       ("Ngày/tháng", "Ngày", "Điểm", "Nhóm điểm", "Doanh thu", "Bill") —
//       chỉ tiêu THEO NGÀY, 1 dòng/(ngày, siêu thị).
//   (3) "hcrc-daily" — đúng mẫu file thật đội HCRC gửi ("Kỳ",
//       "Mã đối tượng chứa", "Mã loại chỉ tiêu", "Giá trị chỉ tiêu"...) —
//       cũng chỉ tiêu THEO NGÀY nhưng dạng bảng "dài": mỗi dòng chỉ mang 1
//       loại chỉ tiêu, phải GHÉP nhiều dòng cùng (Kỳ, Mã đối tượng chứa)
//       thành 1 dòng chỉ tiêu.
//
// (2) và (3) đều ghi ra ĐÚNG tên field "ChiTieuDoanhThu"/"ChiTieuGiaoDich"
// — khớp sẵn công thức trong DefinitionJson 2 báo cáo LDTD/HCRC (xem
// rp-server/scripts/seedLdtdHcrcReports.js, "báo cáo doanh thu cuối
// ngày.md" Bước 4) — không cần sửa gì báo cáo khi đổi định dạng file nhập.
//
// "Chỉ tiêu THEO NGÀY" nghĩa là PeriodMonth (tên cột DB giữ nguyên, xem
// dwh/schema.sql) lưu ĐÚNG 1 NGÀY CỤ THỂ thay vì luôn là ngày 1 đầu tháng —
// cột vẫn chỉ là kiểu DATE thường, không cần đổi schema. Khối "target"
// trong báo cáo composite phải khai thêm "targetGranularity": "day" để tra
// đúng theo ngày thay vì đầu tháng (xem rp-server/lib/compositeReportRunner.js).
//
// Cột "TrangThai"/"MaNganhHang" (xem chú thích cũ bên dưới) CHỈ áp dụng cho
// định dạng (1) "generic" — 2 mẫu thật (2)/(3) của LDTD/HCRC KHÔNG có cột
// này (không có trong file mẫu thật gửi) — siêu thị đóng cửa giữa tháng ở 2
// mẫu này xử lý bằng cách ĐƠN GIẢN LÀ KHÔNG gửi dòng của những ngày sau khi
// đóng cửa, không có cơ chế đánh dấu tường minh như (1).
//
// Cột "TrangThai" (TUỲ CHỌN, không bắt buộc có) — "HoatDong" (mặc định nếu
// để trống/không có cột) hoặc "DaDong". Report composite (xem
// rp-server/lib/compositeReportRunner.js) LOẠI HẲN siêu thị khỏi báo cáo
// khi thấy ĐÚNG "DaDong" — CỐ Ý không suy luận từ việc THIẾU dòng chỉ tiêu
// (siêu thị chưa kịp nhập chỉ tiêu tháng đó vẫn phải hiện ra, chỉ trống cột
// Chỉ tiêu, không được âm thầm biến mất chỉ vì ai đó quên 1 dòng).
//
// Cột "MaNganhHang" (TUỲ CHỌN) — chỉ tiêu THEO NGÀNH HÀNG thay vì theo cả
// siêu thị: có cột này VÀ có giá trị ở 1 dòng thì EntityCode dòng đó thành
// "<MaSieuThi>_<MaNganhHang>" (không phải chỉ MaSieuThi) — PHẢI khớp ĐÚNG
// quy ước EntityCode của domain THỰC ĐẠT tương ứng bên ETL (job "Theo bảng"
// đọc từ 1 VIEW nguồn có sẵn cột ghép "<MãSiêuThị>_<MãNgànhHàng>" làm "Cột
// khoá" — xem hướng_dẫn_báo_cáo.md mục 5) để composite report ghép đúng
// dòng thực đạt với dòng chỉ tiêu (ghép theo entityCode, xem
// rp-server/lib/compositeReportRunner.js). MaSieuThi/MaNganhHang GỐC vẫn
// được ghi thêm vào TargetsJson (không chỉ nằm trong EntityCode ghép) để
// công thức báo cáo đọc thẳng "target.MaSieuThi"/"target.MaNganhHang" mà
// không cần tách chuỗi EntityCode. Dòng KHÔNG có MaNganhHang (để trống/file
// không có cột) giữ nguyên hành vi cũ 100% — EntityCode = MaSieuThi, không
// thêm field nào vào TargetsJson.
const ExcelJS = require('exceljs');
const { numberRow, readNumber } = require('./numberCell');
const { sql } = require('../db');
const { guardZipBombSize } = require('./fileSignature');
const { identicalRowNote } = require('./importPlan');
const { readingsOf, resolveShortDates, dateVN } = require('./shortDates');

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PERIOD_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TRANG_THAI_VALUES = ['HoatDong', 'DaDong'];

// Ô CÔNG THỨC trong Excel: ExcelJS trả .value = {formula, result} (hoặc
// {error} nếu công thức lỗi vd "#DIV/0!") thay vì giá trị đã tính — trước
// đây code không nhận dạng dạng này, Number({formula,result}) = NaN nên rơi
// vào nhánh "giữ nguyên chuỗi gốc", ghi NGUYÊN OBJECT {formula,result} vào
// TargetsJson thay vì con số, hỏng âm thầm dữ liệu chỉ tiêu (công thức báo
// cáo đọc target.<Cột> kỳ vọng number lại gặp object). Lấy đúng .result đã
// tính sẵn (Excel đã tính khi lưu file); ô lỗi công thức coi như trống.
function extractCellValue(raw) {
  if (raw && typeof raw === 'object' && !(raw instanceof Date)) {
    if (Object.prototype.hasOwnProperty.call(raw, 'result')) return raw.result;
    if (Object.prototype.hasOwnProperty.call(raw, 'error')) return null;
    if (Object.prototype.hasOwnProperty.call(raw, 'richText')) return raw.richText.map(t => t.text).join('');
  }
  return raw;
}

// Cột chỉ tiêu phải là số: đọc theo lib/numberCell.js, không đọc được thì báo lỗi theo dòng. Cột tên khác (người nhập tự thêm, vd tên siêu thị, ghi chú) có thể là chữ
// thật nên chỉ đổi thành số khi chắc chắn là số.
const NUMERIC_TARGET = /^(ChiTieu|UocThucHien|KeHoach)/i;

// Ngày "31" của tháng chỉ có 30 ngày (vd 20260931) là NGÀY KHÔNG TỒN TẠI —
// gặp thật trong file mẫu (dòng cuối bảng lịch, rõ ràng do công thức Excel
// tự sinh đủ 31 dòng/tháng không phân biệt tháng ngắn/dài). Không chặn ở
// đây thì chuỗi "2026-09-31" vẫn lọt qua như hợp lệ, tới lúc tạo `new
// Date(...)` mới thành Invalid Date — lỗi chỉ lộ ra tận khi ghi CSDL
// (kiểu sql.Date nhận Invalid Date), khó truy ngược lại đúng dòng nguồn.
function isValidCalendarDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

// Đọc "ngày" LINH HOẠT — 2 mẫu file thật LDTD/HCRC đều ghi ngày dưới dạng
// SỐ YYYYMMDD (vd 20260901) chứ không phải ô định dạng Ngày chuẩn Excel, và
// KHÔNG NHẤT QUÁN kiểu dữ liệu giữa các dòng (dòng đầu Excel lưu thành
// chuỗi text, các dòng sau lưu thành số) — chấp nhận cả Date (ô có định
// dạng ngày thật), số/chuỗi 8 chữ số YYYYMMDD, và chuỗi ISO "YYYY-MM-DD" có
// sẵn. Trả về "YYYY-MM-DD" hoặc null nếu không đọc được.
function parseFlexibleDate(raw) {
  const v = extractCellValue(raw);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (v === null || v === undefined || v === '') return null;
  const str = String(v).trim();
  if (PERIOD_DATE_RE.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    return isValidCalendarDate(y, m, d) ? str : null;
  }
  const digits = str.replace(/\.0+$/, '');
  if (/^\d{8}$/.test(digits)) {
    const month = digits.slice(4, 6);
    const day = digits.slice(6, 8);
    if (month < '01' || month > '12' || day < '01' || day > '31') return null;
    if (!isValidCalendarDate(Number(digits.slice(0, 4)), Number(month), Number(day))) return null;
    return `${digits.slice(0, 4)}-${month}-${day}`;
  }
  return null;
}

const cellText = (raw) => { const v = extractCellValue(raw); return v === null || v === undefined || v instanceof Date ? '' : String(v).trim().replace(/\.0+$/, ''); };

/**
 * Đọc cột ngày của cả file: như parseFlexibleDate(), thêm số thiếu số 0 (2027101) thì hiểu theo các dòng còn lại (lib/shortDates.js).
 * found: { used: các số thiếu số 0 đã đọc được, fullRows: số dòng ghi đủ ngày }. Có used thì route phải hỏi người nhập trước khi ghi.
 */
function dateColumnReader(sheet, headerRow, col, storeCol) {
  const hasStore = (row) => { const v = extractCellValue(row.getCell(storeCol).value); return v !== null && v !== undefined && String(v).trim() !== ''; };
  const values = []; // chỉ lấy dòng có mã siêu thị: dòng ghi chú, dòng tổng không dùng để đoán tháng
  sheet.eachRow((row, rowNumber) => { if (rowNumber > headerRow && hasStore(row)) values.push(row.getCell(col).value); });
  const resolved = resolveShortDates(values.map(v => cellText(v) || parseFlexibleDate(v) || ''), parseFlexibleDate);
  const found = { used: new Map(), fullRows: 0 };
  const read = (row) => {
    const raw = row.getCell(col).value;
    const full = parseFlexibleDate(raw);
    if (full) { found.fullRows++; return full; }
    const text = cellText(raw);
    const short = hasStore(row) ? resolved.get(text) : null;
    if (!short) return null;
    if (!found.used.has(text)) found.used.set(text, { ...short, rows: 0 });
    found.used.get(text).rows++;
    return short.iso;
  };
  return { read, found };
}

/** Lý do không đọc được ngày, nêu đúng giá trị trong file. */
function dateErrorText(raw) {
  const v = extractCellValue(raw);
  const text = v === null || v === undefined ? '' : String(v).trim();
  if (!text) return 'để trống';
  const maybe = readingsOf(cellText(raw)).map(dateVN);
  if (/^20\d{4,5}$/.test(text)) return `đang là "${text}", chỉ có ${text.length} chữ số${maybe.length ? `, không chắc là ngày ${maybe.join(' hay ')}` : ''}. Phải đủ 8 chữ số NămThángNgày, tháng và ngày luôn 2 chữ số. Ví dụ ngày 01/01/2027 ghi là 20270101`;
  return `đang là "${text.slice(0, 30)}", không đọc được. Cần ô dạng ngày hoặc số YYYYMMDD, ngày phải có thật (31/09 là không có)`;
}

// Chặn sớm file .xlsx có QUÁ NHIỀU dòng — xem chú thích cùng tên trong
// lib/dataSourcesImport.js.
const MAX_IMPORT_ROWS = 5000;

// Giới hạn dung lượng SAU GIẢI NÉN, kiểm tra TRƯỚC workbook.xlsx.load() —
// xem chú thích cùng tên trong lib/dataSourcesImport.js.
const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024;

function matchShape(set) {
  if (set.has('MaSieuThi') && set.has('Thang')) return 'generic';
  // "generic" KHÔNG CÓ MaSieuThi (bản 9.73, theo yêu cầu người dùng — file
  // mẫu "Chỉ tiêu Doanh thu theo ngành hàng"/"(LDTD)" BỎ HẲN cột MaSieuThi,
  // vì domain này LUÔN là "theo toàn công ty", không bao giờ tách chi nhánh
  // — xem parseGenericShape() bên dưới, nhánh "MaSieuThi để TRỐNG + có
  // MaNganhHang" đã có sẵn từ trước, chỉ thiếu đúng chỗ NHẬN DIỆN shape khi
  // cột đó HOÀN TOÀN VẮNG MẶT trong file, không chỉ để trống TỪNG DÒNG) —
  // "Thang"+"MaNganhHang" đủ đặc trưng, không trùng 2 shape "...-daily" bên
  // dưới (không chung bất kỳ tên cột nào).
  if (set.has('Thang') && set.has('MaNganhHang')) return 'generic';
  if (set.has('Điểm') && set.has('Doanh thu') && set.has('Bill')) return 'ldtd-daily';
  if (set.has('Kỳ') && set.has('Mã đối tượng chứa') && set.has('Mã loại chỉ tiêu') && set.has('Giá trị chỉ tiêu')) {
    return 'hcrc-daily';
  }
  return null;
}

// Dò dòng tiêu đề trong tối đa 3 dòng đầu (mẫu LDTD có 1 dòng ghi chú ở
// trên dòng tiêu đề thật) — nhận diện theo TẬP HỢP tên cột đặc trưng của
// từng định dạng, không cần khớp CHÍNH XÁC toàn bộ danh sách cột (mẫu HCRC
// thật có 1-2 tên cột hơi khác chuẩn chính tả — dò theo vài cột ổn định
// nhất, ít rủi ro đổi tên hơn).
//
// GẶP THẬT (bản cập nhật "Mẫu Target TĐ T9.xlsx"): tiêu đề trải trên 2 DÒNG
// LIỀN KỀ thay vì gọn 1 dòng — dòng trên ghi "Ngày"/"Doanh thu"/"Bill", dòng
// dưới ghi "Điểm"/"Nhóm điểm" (cùng vài ô "rác" khác như "TONG"/"vV" không
// thuộc mẫu nào) — dò riêng từng dòng như cũ không bao giờ thấy ĐỦ bộ cột
// cần thiết trong CÙNG 1 dòng. Thử ĐÚNG dòng hiện tại trước (không đổi hành
// vi cho mọi file tiêu đề gọn 1 dòng như trước giờ); chỉ khi dòng đó KHÔNG
// đủ mới thử GHÉP với dòng NGAY TRÊN — dòng TRÊN ưu tiên (giữ nguyên nếu đã
// có), dòng HIỆN TẠI chỉ bù vào ô dòng trên còn để trống. Thứ tự ưu tiên
// này QUAN TRỌNG: nếu đảo ngược, ô "rác" ở dòng dưới (vd "vV") có thể đè mất
// tên cột đúng đã có ở dòng trên (vd "Ngày").
function detectHeaderRow(sheet) {
  const maxScan = Math.min(3, sheet.rowCount);
  function rowHeaders(rowNumber) {
    const h = [];
    sheet.getRow(rowNumber).eachCell({ includeEmpty: false }, (cell, colNumber) => {
      h[colNumber] = String(extractCellValue(cell.value) ?? '').trim();
    });
    return h;
  }
  let prevHeaders = [];
  for (let rowNumber = 1; rowNumber <= maxScan; rowNumber++) {
    const own = rowHeaders(rowNumber);
    let shape = matchShape(new Set(own.filter(Boolean)));
    let headers = own;
    if (!shape) {
      headers = prevHeaders.slice();
      own.forEach((v, i) => { if (v && !headers[i]) headers[i] = v; });
      shape = matchShape(new Set(headers.filter(Boolean)));
    }
    if (shape) return { rowNumber, headers, shape };
    prevHeaders = own;
  }
  return null;
}

// ---- (1) Định dạng "generic" — hành vi CŨ, chỉ tiêu THEO THÁNG ----------
function parseGenericShape(sheet, detected) {
  const { rowNumber: headerRow, headers } = detected;
  // "Thang" LUÔN bắt buộc. "MaSieuThi" chỉ bắt buộc khi file KHÔNG có
  // "MaNganhHang" (bản 9.73) — file "theo toàn công ty" (2 domain Chỉ tiêu
  // Doanh thu theo ngành hàng) không còn cột MaSieuThi nữa (xem matchShape()
  // ở trên), nhánh dưới (maSieuThiCol === -1) đã xử lý đúng "để trống" này.
  if (!headers.includes('Thang')) throw new Error('File thiếu cột bắt buộc "Thang"');
  if (!headers.includes('MaSieuThi') && !headers.includes('MaNganhHang')) {
    throw new Error('File thiếu cột bắt buộc "MaSieuThi" (hoặc "MaNganhHang" nếu là chỉ tiêu theo toàn công ty, không tách chi nhánh)');
  }
  const maSieuThiCol = headers.indexOf('MaSieuThi'); // -1 nếu file không có cột này (hợp lệ, chỉ tiêu theo toàn công ty — bản 9.73)
  const thangCol = headers.indexOf('Thang');
  const trangThaiCol = headers.indexOf('TrangThai'); // -1 nếu file không có cột này (hợp lệ, tuỳ chọn)
  const maNganhHangCol = headers.indexOf('MaNganhHang'); // -1 nếu file không có cột này (hợp lệ, tuỳ chọn)
  const targetCols = [];
  headers.forEach((name, colNumber) => {
    if (name && !['MaSieuThi', 'Thang', 'TrangThai', 'MaNganhHang'].includes(name)) targetCols.push({ name, colNumber });
  });
  // Chấp nhận file CHỈ có cột TrangThai (không cột chỉ tiêu số nào) — vd
  // chỉ để đánh dấu đóng cửa hàng loạt tháng này, không cần kèm số liệu.
  if (!targetCols.length && trangThaiCol === -1) {
    throw new Error('File không có cột chỉ tiêu nào ngoài MaSieuThi/Thang, và cũng không có cột TrangThai');
  }

  const rows = [];
  const rowErrors = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const entityCodeRaw = maSieuThiCol !== -1 ? row.getCell(maSieuThiCol).value : null;
    const maSieuThi = entityCodeRaw != null ? String(entityCodeRaw).trim() : '';
    const thangRaw = row.getCell(thangCol).value;
    const thang = thangRaw != null ? String(thangRaw).trim() : '';
    const maNganhHangRaw = maNganhHangCol !== -1 ? row.getCell(maNganhHangCol).value : null;
    const maNganhHang = maNganhHangRaw != null ? String(maNganhHangRaw).trim() : '';
    if (!maSieuThi && !maNganhHang && !thang) return; // dòng trống bỏ qua, không tính là lỗi

    // MaSieuThi để TRỐNG + có MaNganhHang -> chỉ tiêu THEO TOÀN CÔNG TY cho
    // đúng ngành hàng đó (KHÔNG tách chi nhánh) — EntityCode = ĐÚNG mã ngành
    // hàng, không ghép thêm gì (khớp entityCode "DEPT_ID" sau khi
    // rp-server/lib/compositeReportRunner.js:remapEntityCode() gộp khối
    // Thực đạt về cùng mức này, xem báo cáo "theo ngành hàng"). Có MaSieuThi
    // VÀ MaNganhHang vẫn giữ nguyên hành vi GHÉP cũ (chỉ tiêu theo
    // từng chi nhánh+ngành hàng, xem chú thích đầu file).
    if (!maSieuThi && !maNganhHang) { rowErrors.push(`Dòng ${rowNumber}: thiếu MaSieuThi (hoặc MaNganhHang nếu là chỉ tiêu theo toàn công ty)`); return; }
    if (!PERIOD_RE.test(thang)) {
      rowErrors.push(`Dòng ${rowNumber}: "Thang" phải dạng YYYY-MM (đang là "${thang}")`);
      return;
    }
    const entityCode = maNganhHang ? (maSieuThi ? `${maSieuThi}_${maNganhHang}` : maNganhHang) : maSieuThi;

    let trangThai = null;
    if (trangThaiCol !== -1) {
      const raw = row.getCell(trangThaiCol).value;
      const value = raw != null ? String(raw).trim() : '';
      if (value) {
        if (!TRANG_THAI_VALUES.includes(value)) {
          rowErrors.push(`Dòng ${rowNumber}: "TrangThai" phải là "HoatDong" hoặc "DaDong" (đang là "${value}")`);
          return;
        }
        trangThai = value;
      }
    }

    const targets = {};
    const num = numberRow();
    for (const { name, colNumber } of targetCols) {
      const raw = row.getCell(colNumber).value;
      if (NUMERIC_TARGET.test(name)) {
        const value = num(name, raw);
        if (value !== null) targets[name] = value;
        continue;
      }
      const v = extractCellValue(raw);
      if (v === null || v === undefined || v === '' || (typeof v === 'object' && v.error)) continue;
      const { value, error } = readNumber(v);
      targets[name] = error || value === null ? v : value;
    }
    if (num.errors.length) { rowErrors.push(`Dòng ${rowNumber} ("${entityCode}" tháng ${thang}): ${num.errorText()}`); return; }
    if (trangThai) targets.TrangThai = trangThai;
    // Ghi thêm MaSieuThi/MaNganhHang GỐC vào TargetsJson (ngoài việc đã ghép
    // vào EntityCode) — công thức báo cáo đọc thẳng "target.MaSieuThi"/
    // "target.MaNganhHang" mà không cần tự tách chuỗi EntityCode.
    if (maNganhHang) { if (maSieuThi) targets.MaSieuThi = maSieuThi; targets.MaNganhHang = maNganhHang; }
    if (!Object.keys(targets).length) {
      rowErrors.push(`Dòng ${rowNumber}: không có giá trị chỉ tiêu nào (và không đánh dấu TrangThai)`);
      return;
    }

    rows.push({
      rowNumber,
      entityCode,
      periodMonth: new Date(`${thang}-01T00:00:00Z`),
      targets
    });
  });

  // Khoá mà file này có cột tương ứng (dùng ở keepMissingTargets()).
  const fileKeys = new Set([...targetCols.map(c => c.name), 'MaSieuThi', 'MaNganhHang']);
  return { rows, rowErrors, hasColumn: (key) => fileKeys.has(key) };
}

// ---- (2) Định dạng "ldtd-daily" — mẫu file thật đội Lãnh đạo Tập đoàn ---
// Cột cố định: "Ngày/tháng" (ngày áp dụng), "Điểm" (mã siêu thị), "Nhóm
// điểm" (TUỲ CHỌN, ghi thêm vào TargetsJson.NhomDiem để tham khảo — báo cáo
// hiện tại KHÔNG dùng field này), "Doanh thu" + "Bill". File mẫu thật ghi
// rõ ở dòng ghi chú "Chỉ lấy số nguyên, không lấy phần lẻ" và "cập nhật đủ
// cả 2 cột Doanh Thu và Bill, không cập nhật riêng lẻ" — Math.trunc() cắt
// phần thập phân (KHÔNG làm tròn), và 1 dòng chỉ có ĐÚNG 1 trong 2 cột bị
// coi là lỗi thay vì âm thầm chấp nhận nửa vời.
function parseLdtdDailyShape(sheet, detected) {
  const { rowNumber: headerRow, headers } = detected;
  const col = (name) => headers.indexOf(name);
  // "Ngày/tháng" (tên cũ) hoặc "Ngày" (bản cập nhật "Mẫu Target TĐ T9.xlsx")
  // — chấp nhận cả 2, cùng ý nghĩa (ngày áp dụng chỉ tiêu).
  const dateColRaw = col('Ngày/tháng');
  const dateCol = dateColRaw !== -1 ? dateColRaw : col('Ngày');
  const diemCol = col('Điểm');
  const nhomDiemCol = col('Nhóm điểm');
  const doanhThuCol = col('Doanh thu');
  const billCol = col('Bill');
  if (dateCol === -1 || diemCol === -1) {
    throw new Error('File thiếu cột bắt buộc "Ngày/tháng" (hoặc "Ngày") hoặc "Điểm"');
  }

  const rows = [];
  const rowErrors = [];
  const dates = dateColumnReader(sheet, headerRow, dateCol, diemCol);
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const entityCodeRaw = row.getCell(diemCol).value;
    const entityCode = entityCodeRaw != null ? String(extractCellValue(entityCodeRaw)).trim() : '';
    const dateISO = dates.read(row);
    if (!entityCode && !dateISO) return; // dòng trống bỏ qua, không tính là lỗi

    if (!entityCode) { rowErrors.push(`Dòng ${rowNumber}: thiếu "Điểm" (mã siêu thị)`); return; }
    if (!dateISO) { rowErrors.push(`Dòng ${rowNumber}: cột ngày ${dateErrorText(row.getCell(dateCol).value)}`); return; }

    const doanhThuRaw = doanhThuCol !== -1 ? extractCellValue(row.getCell(doanhThuCol).value) : null;
    const billRaw = billCol !== -1 ? extractCellValue(row.getCell(billCol).value) : null;
    const hasDoanhThu = doanhThuRaw !== null && doanhThuRaw !== undefined && doanhThuRaw !== '';
    const hasBill = billRaw !== null && billRaw !== undefined && billRaw !== '';
    if (hasDoanhThu !== hasBill) {
      rowErrors.push(`Dòng ${rowNumber}: file mẫu yêu cầu cập nhật đủ cả 2 cột "Doanh thu" và "Bill" cùng lúc, không cập nhật riêng lẻ`);
      return;
    }
    if (!hasDoanhThu && !hasBill) { rowErrors.push(`Dòng ${rowNumber}: thiếu cả "Doanh thu" và "Bill"`); return; }

    const num = numberRow();
    const doanhThu = num('Doanh thu', doanhThuRaw), bill = num('Bill', billRaw);
    if (num.errors.length) { rowErrors.push(`Dòng ${rowNumber}: ${num.errorText()}`); return; }

    const targets = { ChiTieuDoanhThu: Math.trunc(doanhThu), ChiTieuGiaoDich: Math.trunc(bill) };
    if (nhomDiemCol !== -1) {
      const nhomDiem = extractCellValue(row.getCell(nhomDiemCol).value);
      if (nhomDiem !== null && nhomDiem !== undefined && String(nhomDiem).trim()) targets.NhomDiem = String(nhomDiem).trim();
    }

    rows.push({ rowNumber, entityCode, periodMonth: new Date(`${dateISO}T00:00:00Z`), targets });
  });

  return { rows, rowErrors, shortDates: dates.found, hasColumn: (key) => ['ChiTieuDoanhThu', 'ChiTieuGiaoDich'].includes(key) || (key === 'NhomDiem' && nhomDiemCol !== -1) };
}

// ---- (3) Định dạng "hcrc-daily" — mẫu file thật đội HCRC gửi ------------
// Dạng bảng "dài": mỗi dòng chỉ mang 1 (Kỳ, Mã đối tượng chứa, Mã loại chỉ
// tiêu, Giá trị chỉ tiêu) — phải GHÉP nhiều dòng cùng (Kỳ, Mã đối tượng
// chứa) thành 1 dòng chỉ tiêu duy nhất.
//
// "Mã loại chỉ tiêu" KHÔNG có bảng chú giải trong file mẫu thật (cột "Tên
// loại chỉ tiêu" luôn để trống) — HCRC_TARGET_TYPE_MAP dưới đây SUY RA từ
// ĐỘ LỚN giá trị mẫu thực tế nhận được (mã "01": hàng chục/trăm triệu đồng
// -> doanh thu; mã "03": vài trăm -> số hoá đơn) — CẦN XÁC NHẬN LẠI với đội
// kế hoạch HCRC bằng dữ liệu thật trước khi coi là chính thức; sửa bảng này
// nếu sai hoặc phát sinh mã mới. Mã lạ (không có trong bảng) bị TỪ CHỐI rõ
// ràng (rowErrors) thay vì âm thầm bỏ qua/đoán bừa — đây là dữ liệu chỉ
// tiêu tài chính, sai lệch ở bước nhập liệu khó phát hiện lại sau này.
const HCRC_TARGET_TYPE_MAP = {
  '01': 'ChiTieuDoanhThu',
  '03': 'ChiTieuGiaoDich'
};

function parseHcrcDailyShape(sheet, detected, duplicates) {
  const { rowNumber: headerRow, headers } = detected;
  const col = (name) => headers.indexOf(name);
  const kyCol = col('Kỳ');
  const maDoiTuongCol = col('Mã đối tượng chứa');
  const loaiDoiTuongCol = col('Loại đối tượng chứa');
  const maLoaiChiTieuCol = col('Mã loại chỉ tiêu');
  const giaTriCol = col('Giá trị chỉ tiêu');
  if (kyCol === -1 || maDoiTuongCol === -1 || maLoaiChiTieuCol === -1 || giaTriCol === -1) {
    throw new Error('File thiếu 1 trong các cột bắt buộc: "Kỳ", "Mã đối tượng chứa", "Mã loại chỉ tiêu", "Giá trị chỉ tiêu"');
  }

  const groups = new Map(); // "dateISO|entityCode" -> { entityCode, periodMonth, targets }
  const order = [];
  const rowErrors = [];
  const dates = dateColumnReader(sheet, headerRow, kyCol, maDoiTuongCol);
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber <= headerRow) return;
    const entityCodeRaw = row.getCell(maDoiTuongCol).value;
    const entityCode = entityCodeRaw != null ? String(extractCellValue(entityCodeRaw)).trim() : '';
    const dateISO = dates.read(row);
    if (!entityCode && !dateISO) return; // dòng trống bỏ qua, không tính là lỗi

    if (!entityCode) { rowErrors.push(`Dòng ${rowNumber}: thiếu "Mã đối tượng chứa"`); return; }
    if (!dateISO) { rowErrors.push(`Dòng ${rowNumber}: "Kỳ" ${dateErrorText(row.getCell(kyCol).value)}`); return; }

    const maLoaiRaw = row.getCell(maLoaiChiTieuCol).value;
    const maLoai = maLoaiRaw != null ? String(extractCellValue(maLoaiRaw)).trim() : '';
    const fieldName = HCRC_TARGET_TYPE_MAP[maLoai];
    if (!fieldName) {
      rowErrors.push(`Dòng ${rowNumber}: "Mã loại chỉ tiêu" = "${maLoai}" chưa được cấu hình ánh xạ (xem HCRC_TARGET_TYPE_MAP trong etl/lib/salesTargetsImport.js)`);
      return;
    }

    const { value: giaTriDoc, error: giaTriError } = readNumber(row.getCell(giaTriCol).value);
    if (giaTriError) { rowErrors.push(`Dòng ${rowNumber}: "Giá trị chỉ tiêu" ${giaTriError}`); return; }
    const giaTri = giaTriDoc || 0; // ô trống tính là 0 như trước

    const key = `${dateISO}|${entityCode}`;
    if (!groups.has(key)) {
      groups.set(key, { entityCode, periodMonth: new Date(`${dateISO}T00:00:00Z`), targets: {} });
      order.push(key);
    }
    const group = groups.get(key);
    if (group.targets[fieldName] !== undefined) {
      const what = `Dòng ${rowNumber}: "${entityCode}" ngày ${dateISO}, Mã loại chỉ tiêu "${maLoai}"`;
      if (group.targets[fieldName] === giaTri) rowErrors.push(identicalRowNote(`${what} giống hệt dòng trước`));
      else duplicates.report(`${what} có 2 giá trị khác nhau: ${group.targets[fieldName].toLocaleString('vi-VN')} và ${giaTri.toLocaleString('vi-VN')}`, rowErrors); // hỏi người nhập (quy tắc C4)
      return;
    }
    group.targets[fieldName] = giaTri;

    if (loaiDoiTuongCol !== -1) {
      const loaiDoiTuong = extractCellValue(row.getCell(loaiDoiTuongCol).value);
      if (loaiDoiTuong !== null && loaiDoiTuong !== undefined && String(loaiDoiTuong).trim()) {
        group.targets.LoaiDoiTuongChua = String(loaiDoiTuong).trim();
      }
    }
  });

  const rows = order.map(key => groups.get(key)).filter(g => Object.keys(g.targets).length > 0);
  // Mẫu "dài": file không có dòng của loại chỉ tiêu nào thì giữ giá trị cũ của loại đó.
  return { rows, rowErrors, shortDates: dates.found, hasColumn: (key) => key === 'LoaiDoiTuongChua' && loaiDoiTuongCol !== -1 };
}

// { rows: [{entityCode, periodMonth: Date, targets: {...}}], rowErrors: string[], hasColumn(key), shortDates (2 mẫu theo ngày) }
async function parseSalesTargetsFile(buffer, duplicates) {
  guardZipBombSize(buffer, MAX_UNCOMPRESSED_BYTES);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  if (!workbook.worksheets.length) throw new Error('File không có sheet nào');

  // Thử nhận diện tiêu đề trên TỪNG SHEET theo đúng thứ tự trong file — GẶP
  // THẬT ở bản cập nhật "Mẫu Target TĐ T9.xlsx": file có 3 sheet, sheet dữ
  // liệu THẬT cần nhập ("File update Report_center") nằm ở VỊ TRÍ THỨ 3,
  // trước đó là 2 sheet tổng hợp/pivot tham khảo ("CT ngay", "BRG") không
  // khớp mẫu cột nào — trước đây LUÔN đọc CỨNG sheet ĐẦU TIÊN
  // (workbook.worksheets[0]), báo "Không nhận diện được định dạng file" dù
  // sheet đúng vẫn nằm phía sau, hoàn toàn hợp lệ.
  let sheet = null;
  let detected = null;
  for (const candidate of workbook.worksheets) {
    const found = detectHeaderRow(candidate);
    if (found) { sheet = candidate; detected = found; break; }
  }
  if (!detected) {
    throw new Error(
      'Không nhận diện được định dạng file (đã thử mọi sheet trong file) — cần đúng 1 trong 3 mẫu cột: ' +
      '(1) "MaSieuThi"+"Thang"; ' +
      '(2) "Điểm"+"Doanh thu"+"Bill" (mẫu Lãnh đạo Tập đoàn); ' +
      '(3) "Kỳ"+"Mã đối tượng chứa"+"Mã loại chỉ tiêu"+"Giá trị chỉ tiêu" (mẫu HCRC)'
    );
  }
  if (sheet.rowCount > MAX_IMPORT_ROWS) {
    throw new Error(`File có ${sheet.rowCount} dòng, vượt giới hạn ${MAX_IMPORT_ROWS} dòng/lượt nhập — chia nhỏ file rồi nhập nhiều lượt`);
  }

  if (detected.shape === 'generic') return parseGenericShape(sheet, detected);
  if (detected.shape === 'ldtd-daily') return parseLdtdDailyShape(sheet, detected);
  return parseHcrcDailyShape(sheet, detected, duplicates);
}

// File thiếu cột nào (hoặc mẫu HCRC không có dòng của loại chỉ tiêu nào) thì giữ giá trị cũ của
// chỉ tiêu đó. TrangThai để trống cũng giữ giá trị cũ, như MERGE bên dưới. Sửa `rows` tại chỗ, trả
// tên các chỉ tiêu đã giữ lại để báo cho người nhập.
function keepMissingTargets(rows, oldTargetsOf, hasColumn) {
  const kept = new Set();
  for (const row of rows) {
    for (const [key, value] of Object.entries(oldTargetsOf(row) || {})) {
      if (key in row.targets || hasColumn(key)) continue;
      row.targets[key] = value;
      if (key !== 'TrangThai') kept.add(key);
    }
  }
  return [...kept];
}

// Staging + MERGE — cùng mẫu với lib/upsert.js (bản 6.68/6.69), khoá theo
// (Domain, EntityCode, PeriodMonth) thay vì (SourceSystem, Domain, EntityCode).
//
// LƯU Ý QUAN TRỌNG — TẠI SAO KHÔNG DÙNG request.bulk()/sql.Table: trước đây
// dùng bulk() để nạp #StagingTargets (né .input() trên câu MERGE — xem lịch
// sử bên dưới), nhưng đã gặp THẬT lỗi "Invalid object name '#StagingTargets'."
// NGAY TẠI CHÍNH request.bulk() đó — cùng nguyên nhân gốc đã tìm ra và sửa
// cho lib/upsert.js/dwh.ReportFacts (bulk() trên Request gắn Transaction có
// lúc không thấy được bảng tạm vừa tạo). Sửa GIỐNG HỆT cách đã chứng minh ổn
// định: gộp CREATE TABLE + INSERT (literal, escape thủ công — KHÔNG dùng
// .input()) + MERGE vào CÙNG 1 chuỗi SQL, gửi qua ĐÚNG 1 lượt .query(); chia
// theo ROWS_PER_TRANSACTION (dù file chỉ tiêu hiếm khi vượt quá — MAX_IMPORT_ROWS
// = 5000 — vẫn áp dụng đồng nhất, phòng file lớn trong tương lai).
//
// preserveTrangThaiIfUnspecified — CHỈ bật cho POST /import (nhập file):
// file re-upload có thể không đụng gì tới cột TrangThai (không có cột đó,
// hoặc để trống ở dòng này), khi đó GIỮ NGUYÊN TrangThai đang có thay vì để
// mất (xem chú thích ở MERGE bên dưới). PUT /one (sửa 1 dòng) KHÔNG bật cờ
// này — route đó có tài liệu rõ "GHI ĐÈ nguyên TargetsJson" vì giao diện đã
// tự tải dữ liệu hiện có lên form, để trống trangThai trong form nghĩa là
// admin CHỦ Ý xoá, không phải "không biết/không đụng tới".
const TARGETS_ROWS_PER_TRANSACTION = 2000;
const TARGETS_INSERT_BATCH_SIZE = 500; // giới hạn 1000 dòng/câu VALUES của SQL Server

function sqlNStr(value) {
  return `N'${String(value).replace(/'/g, "''")}'`;
}
function sqlDateLiteral(value) {
  const d = value instanceof Date ? value : new Date(value);
  return `'${d.toISOString().slice(0, 10)}'`;
}

const CREATE_STAGING_TARGETS_SQL = `
IF OBJECT_ID('tempdb..#StagingTargets') IS NOT NULL DROP TABLE #StagingTargets;
CREATE TABLE #StagingTargets (
  Domain            VARCHAR(50)   NOT NULL,
  EntityCode        NVARCHAR(100) NOT NULL,
  PeriodMonth       DATE          NOT NULL,
  TargetsJson       NVARCHAR(MAX) NOT NULL,
  ImportedBy        NVARCHAR(50)  NULL,
  PreserveTrangThai BIT           NOT NULL
);`;

// TargetsJson = src.TargetsJson (ghi đè NGUYÊN VẸN) TRỪ TrangThai khi
// preserveTrangThaiIfUnspecified=1: lượt nhập KHÔNG đề cập TrangThai (file
// không có cột đó, hoặc ô trống ở dòng này — parseSalesTargetsFile() không
// đưa key TrangThai vào targets trong 2 trường hợp đó), mà dòng CŨ đang có
// TrangThai — GIỮ NGUYÊN giá trị cũ thay vì để mất theo TargetsJson mới.
// Không có nhánh này, 1 lượt re-upload chỉ để sửa SỐ LIỆU (không đụng gì
// tới TrangThai) sẽ ÂM THẦM MỞ LẠI 1 siêu thị đã đánh dấu "DaDong" ở lượt
// nhập trước — đúng kịch bản "quên 1 cột" gây sai lệch composite report
// (xem chú thích đầu file). Upload MỚI có ghi rõ TrangThai (kể cả
// 'HoatDong' để chủ động mở lại) vẫn LUÔN thắng — chỉ giữ giá trị cũ khi
// upload không nói gì tới trường này.
const MERGE_TARGETS_SQL = `
MERGE dwh.SalesTargets AS target
USING #StagingTargets AS src
  ON  target.Domain = src.Domain
  AND target.EntityCode = src.EntityCode
  AND target.PeriodMonth = src.PeriodMonth
WHEN MATCHED THEN
  UPDATE SET
    TargetsJson = CASE
      WHEN src.PreserveTrangThai = 1
           AND JSON_VALUE(src.TargetsJson, '$.TrangThai') IS NULL
           AND JSON_VALUE(target.TargetsJson, '$.TrangThai') IS NOT NULL
      THEN JSON_MODIFY(src.TargetsJson, '$.TrangThai', JSON_VALUE(target.TargetsJson, '$.TrangThai'))
      ELSE src.TargetsJson
    END,
    ImportedAt = SYSUTCDATETIME(),
    ImportedBy = src.ImportedBy
WHEN NOT MATCHED THEN
  INSERT (Domain, EntityCode, PeriodMonth, TargetsJson, ImportedAt, ImportedBy)
  VALUES (src.Domain, src.EntityCode, src.PeriodMonth, src.TargetsJson, SYSUTCDATETIME(), src.ImportedBy)
OUTPUT $action AS Action;`;

function buildTargetsInsertBatches(rows, domain, importedBy, preserveTrangThaiValue) {
  const batches = [];
  for (let i = 0; i < rows.length; i += TARGETS_INSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + TARGETS_INSERT_BATCH_SIZE);
    const values = chunk.map(r => `(${sqlNStr(domain)}, ${sqlNStr(r.entityCode)}, ${sqlDateLiteral(r.periodMonth)}, ${sqlNStr(JSON.stringify(r.targets))}, ${importedBy ? sqlNStr(importedBy) : 'NULL'}, ${preserveTrangThaiValue ? 1 : 0})`).join(',\n');
    batches.push(`INSERT INTO #StagingTargets (Domain, EntityCode, PeriodMonth, TargetsJson, ImportedBy, PreserveTrangThai) VALUES\n${values};`);
  }
  return batches;
}

async function upsertSalesTargets(pool, domain, rows, importedBy, { preserveTrangThaiIfUnspecified = false } = {}) {
  if (!rows.length) return { inserted: 0, updated: 0 };

  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < rows.length; i += TARGETS_ROWS_PER_TRANSACTION) {
    const chunk = rows.slice(i, i + TARGETS_ROWS_PER_TRANSACTION);
    const result = await upsertSalesTargetsChunk(pool, domain, chunk, importedBy, { preserveTrangThaiIfUnspecified });
    inserted += result.inserted;
    updated += result.updated;
  }
  return { inserted, updated };
}

async function upsertSalesTargetsChunk(pool, domain, rows, importedBy, { preserveTrangThaiIfUnspecified = false } = {}) {
  const preserveTrangThaiValue = !!preserveTrangThaiIfUnspecified;
  const setupSql = [CREATE_STAGING_TARGETS_SQL, ...buildTargetsInsertBatches(rows, domain, importedBy, preserveTrangThaiValue)].join('\n');

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    // 1 round-trip DUY NHẤT: tạo bảng tạm + nạp dữ liệu + MERGE, tất cả
    // trong CÙNG 1 batch/1 lượt .query() — xem giải thích ở đầu hàm.
    const mergeResult = await new sql.Request(tx).query([setupSql, MERGE_TARGETS_SQL].join('\n'));

    await tx.commit();
    const actions = mergeResult.recordset.map(r => r.Action);
    return {
      inserted: actions.filter(a => a === 'INSERT').length,
      updated: actions.filter(a => a === 'UPDATE').length
    };
  } catch (err) {
    await tx.rollback().catch(() => {});
    throw err;
  }
}

// Đối chiếu EntityCode trong file chỉ tiêu vừa nhập với danh sách EntityCode
// ĐANG CÓ THẬT trong dwh.ReportFacts của domain thực đạt tương ứng — CẢNH
// BÁO (không chặn) mã nào không khớp bất kỳ chi nhánh nào đang có dữ liệu,
// bắt lỗi gõ nhầm/sai chính tả mã siêu thị — trước đây nhập vẫn THÀNH CÔNG
// bình thường nhưng dòng đó NGẦM không bao giờ ghép được vào báo cáo
// (composite ghép đúng theo entityCode, không báo lỗi gì khi 1 dòng chỉ
// tiêu "mồ côi" không entityCode nào khớp — xem
// rp-server/lib/compositeReportRunner.js).
//
// CHỈ chạy khi actualDataDomain được truyền (routes/admin/salesTargets.js
// chỉ truyền cho 2 trang LDTD/HCRC, nơi biết chắc domain thực đạt dùng
// chung — xem etl/server.js) — và CHỈ khi đã có ít nhất 1 EntityCode thực
// đạt trong domain đó (ETL đã đồng bộ ít nhất 1 lần); nếu CHƯA có dữ liệu
// thực đạt nào, KHÔNG thể đối chiếu (mọi mã sẽ "không khớp" một cách vô
// nghĩa vì chưa có gì để so sánh) — trả về mảng rỗng thay vì cảnh báo sai.
//
// Đọc dwh.ReportFacts qua CÙNG pool hẹp quyền "DWH_TARGET_IMPORTER" — CHỈ
// SELECT (không INSERT/UPDATE/DELETE), xem GRANT bổ sung trong
// dwh/grants.sql — không phá vỡ mục tiêu cô lập GHI của pool này (route này
// vẫn không thể GHI được dwh.ReportFacts), chỉ mở thêm quyền ĐỌC để đối
// chiếu.
async function findUnknownEntityCodes(pool, actualDataDomain, entityCodes) {
  if (!actualDataDomain || !entityCodes.length) return [];
  const result = await pool.request()
    .input('domain', sql.VarChar(50), actualDataDomain)
    .query('SELECT DISTINCT EntityCode FROM dwh.ReportFacts WHERE Domain = @domain');
  if (!result.recordset.length) return [];
  const known = new Set(result.recordset.map(r => r.EntityCode));
  return [...new Set(entityCodes)].filter(code => !known.has(code)).sort();
}

// ---- Xuất file mẫu (template) + xuất dữ liệu hiện có (export) — theo yêu
// cầu người dùng ("làm cho tôi file mẫu, nhập và xuất file excel cho hai
// mẫu chỉ tiêu"). Dùng ĐÚNG khuôn cột của 2 mẫu thật LDTD/HCRC ở trên
// (parseLdtdDailyShape/parseHcrcDailyShape) — tải "file mẫu" về, điền số
// liệu rồi NHẬP LẠI được luôn qua chính POST /import, không cần đổi tên
// cột. "Xuất dữ liệu hiện có" đọc lại TargetsJson đã lưu, dựng NGƯỢC về
// đúng hình dạng file gốc (đặc biệt mẫu HCRC — bảng "dài", 1 dòng/loại chỉ
// tiêu) để mở lại/sửa tiếp đúng như file đã nhập lần trước, không phải tự
// suy ra khuôn cột.
async function buildWorkbook(sheetName, headers, dataRows, noteLine) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  if (noteLine) sheet.addRow([noteLine]);
  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true };
  for (const row of dataRows) sheet.addRow(row);
  sheet.columns.forEach((col) => { col.width = 22; });
  return workbook.xlsx.writeBuffer();
}

// Mã "VIDU" (không khớp bất kỳ siêu thị thật nào) — XOÁ trước khi nhập,
// ghi rõ trong noteLine để tránh nhập nhầm dòng ví dụ thành chỉ tiêu thật.
async function buildLdtdDailyTemplate() {
  return buildWorkbook(
    'Chi tieu',
    ['Ngày', 'Điểm', 'Nhóm điểm', 'Doanh thu', 'Bill'],
    [[new Date('2026-01-01'), 'VIDU', 'MART', 1500000000, 1200]],
    'XOÁ dòng ví dụ (mã "VIDU") trước khi nhập — "Ngày" là ngày áp dụng chỉ tiêu, "Điểm" là mã siêu thị (phải khớp mã dùng ở domain doanh thu), "Nhóm điểm" tuỳ chọn, "Doanh thu"/"Bill" phải cập nhật cùng lúc.'
  );
}

async function buildHcrcDailyTemplate() {
  return buildWorkbook(
    'Chi tieu',
    ['Kỳ', 'Mã đối tượng chứa', 'Loại đối tượng chứa', 'Mã loại chỉ tiêu', 'Tên loại chỉ tiêu', 'Giá trị chỉ tiêu'],
    [
      [new Date('2026-01-01'), 'VIDU', '', '01', 'Doanh thu', 1500000000],
      [new Date('2026-01-01'), 'VIDU', '', '03', 'Giao dịch', 1200]
    ],
    'XOÁ 2 dòng ví dụ (mã "VIDU") trước khi nhập — mỗi (Kỳ, Mã đối tượng chứa) cần 2 dòng: "Mã loại chỉ tiêu"="01" là Doanh thu, ="03" là Giao dịch (Bill), xem HCRC_TARGET_TYPE_MAP trong lib/salesTargetsImport.js.'
  );
}

function buildLdtdDailyExport(rows) {
  const dataRows = rows.map(r => [
    r.periodMonth, r.entityCode, r.targets.NhomDiem || '',
    r.targets.ChiTieuDoanhThu ?? '', r.targets.ChiTieuGiaoDich ?? ''
  ]);
  return buildWorkbook('Chi tieu', ['Ngày', 'Điểm', 'Nhóm điểm', 'Doanh thu', 'Bill'], dataRows);
}

function buildHcrcDailyExport(rows) {
  const dataRows = [];
  for (const r of rows) {
    if (r.targets.ChiTieuDoanhThu !== undefined) {
      dataRows.push([r.periodMonth, r.entityCode, r.targets.LoaiDoiTuongChua || '', '01', 'Doanh thu', r.targets.ChiTieuDoanhThu]);
    }
    if (r.targets.ChiTieuGiaoDich !== undefined) {
      dataRows.push([r.periodMonth, r.entityCode, r.targets.LoaiDoiTuongChua || '', '03', 'Giao dịch', r.targets.ChiTieuGiaoDich]);
    }
  }
  return buildWorkbook('Chi tieu', ['Kỳ', 'Mã đối tượng chứa', 'Loại đối tượng chứa', 'Mã loại chỉ tiêu', 'Tên loại chỉ tiêu', 'Giá trị chỉ tiêu'], dataRows);
}

// Mẫu "generic" (MaSieuThi+Thang[+MaNganhHang][+TrangThai], cột chỉ tiêu
// tuỳ ý — xem parseGenericShape() ở trên) — dùng cho domain "theo ngành
// hàng" (Chỉ tiêu theo toàn công ty, xem báo cáo doanh thu/nhập hàng theo
// ngành hàng.md): để TRỐNG "MaSieuThi" + điền "MaNganhHang" = chỉ tiêu
// THEO TOÀN CÔNG TY cho đúng ngành hàng đó (không tách chi nhánh, đúng lựa
// chọn người dùng — EntityCode ghi thẳng = MaNganhHang). Điền CẢ 2 cột vẫn
// hợp lệ (chỉ tiêu riêng 1 chi nhánh + 1 ngành hàng, hành vi ghép cũ) nếu
// sau này cần tới, báo cáo hiện tại không dùng trường hợp này.
// noStoreCode (TUỲ CHỌN, bản 9.73 — theo yêu cầu người dùng: "không cần mã
// siêu thị đâu nhé") — BỎ HẲN cột "MaSieuThi" khỏi file mẫu/file xuất, dùng
// cho domain CHẮC CHẮN LUÔN "theo toàn công ty" (các domain Chỉ tiêu Doanh
// thu/Nhập hàng theo ngành hàng gốc/LDTD — xem server.js).
//
// includeNganhHang (TUỲ CHỌN, bản 11.94, SỬA LỖI THẬT — phát hiện qua
// người dùng tải 2 file mẫu thật rồi báo "đảo ngược"/"không có ngành
// hàng" dù tên domain ngược lại) — TRƯỚC ĐÂY khi `noStoreCode=false`,
// hàm này LUÔN thêm cột "MaNganhHang" + dùng CHUNG đúng 1 câu note "để
// TRỐNG MaSieuThi... THEO TOÀN CÔNG TY", bất kể domain gọi tới có thật
// sự cần ngành hàng hay không — gây ra ĐÚNG 2 lỗi ngược nhau cùng lúc:
//   - `sales-targets-doanhthu-mtd` (chỉ tiêu THEO TỪNG SIÊU THỊ, KHÔNG hề
//     có khái niệm ngành hàng) vẫn bị thêm THỪA cột "MaNganhHang" vào file
//     mẫu, note còn bảo "để trống MaSieuThi" — SAI, domain này bắt buộc
//     phải điền MaSieuThi.
//   - `sales-targets-doanhthu-nganhhang-mtd` (chỉ tiêu BẮT BUỘC theo CẢ
//     siêu thị LẪN ngành hàng) lại dùng ĐÚNG note "để trống MaSieuThi...
//     theo toàn công ty" — cũng SAI, domain này không được để trống
//     MaSieuThi.
// Giờ `!noStoreCode` tách riêng theo `includeNganhHang` (mặc định true,
// giữ hành vi cũ cho domain nào không truyền) — và LUÔN hiểu
// `!noStoreCode` là "MaSieuThi BẮT BUỘC điền" (đúng thực tế 2 domain đang
// dùng nhánh này, KHÔNG còn domain nào cần "MaSieuThi tuỳ chọn, thường để
// trống" như lịch sử cũ của `sales-targets-nganhhang-nh` — domain đó đã
// chuyển hẳn sang `noStoreCode=true` từ bản 10.13).
function buildGenericTemplate(targetColumns, sampleTargetValues, opts = {}) {
  const noStoreCode = !!opts.noStoreCode;
  const includeNganhHang = opts.includeNganhHang !== false;
  if (noStoreCode) {
    const headers = ['Thang', 'MaNganhHang', ...targetColumns];
    const sampleRow = ['2026-01', 'VIDU_NGANHHANG', ...sampleTargetValues];
    const note = 'XOÁ dòng ví dụ (mã "VIDU_NGANHHANG") trước khi nhập — điền đúng "MaNganhHang" (chỉ tiêu THEO TOÀN CÔNG TY, không tách chi nhánh — domain này không có khái niệm theo siêu thị). "Thang" dạng YYYY-MM.';
    return buildWorkbook('Chi tieu', headers, [sampleRow], note);
  }
  if (!includeNganhHang) {
    const headers = ['MaSieuThi', 'Thang', ...targetColumns];
    const sampleRow = ['VIDU', '2026-01', ...sampleTargetValues];
    const note = 'XOÁ dòng ví dụ (mã "VIDU") trước khi nhập — điền "MaSieuThi" (mã Điểm) = chỉ tiêu THEO TỪNG SIÊU THỊ (domain này không có khái niệm theo ngành hàng). "Thang" dạng YYYY-MM.';
    return buildWorkbook('Chi tieu', headers, [sampleRow], note);
  }
  const headers = ['MaSieuThi', 'Thang', 'MaNganhHang', ...targetColumns];
  const sampleRow = ['VIDU', '2026-01', 'VIDU_NGANHHANG', ...sampleTargetValues];
  const note = 'XOÁ dòng ví dụ (mã "VIDU"/"VIDU_NGANHHANG") trước khi nhập — điền ĐỦ CẢ "MaSieuThi" (mã Điểm) VÀ "MaNganhHang" = chỉ tiêu THEO TỪNG SIÊU THỊ + NGÀNH HÀNG (KHÔNG được để trống "MaSieuThi"). "Thang" dạng YYYY-MM.';
  return buildWorkbook('Chi tieu', headers, [sampleRow], note);
}

// "Thang" ("generic" shape) đọc lại bằng PERIOD_RE (chuỗi "YYYY-MM" THUẦN
// TEXT, xem parseGenericShape() ở trên) — KHÔNG đọc linh hoạt kiểu Date như
// cột "Ngày"/"Kỳ" của 2 mẫu LDTD/HCRC (parseFlexibleDate()). Phải ghi lại
// ĐÚNG dạng chuỗi này khi xuất, không ghi thẳng Date (PeriodMonth đọc từ
// CSDL là kiểu Date) — String(Date) không khớp PERIOD_RE, xuất ra rồi nhập
// lại sẽ bị lỗi "Thang phải dạng YYYY-MM" cho MỌI dòng.
function periodDateToYYYYMM(periodMonth) {
  const d = periodMonth instanceof Date ? periodMonth : new Date(periodMonth);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// includeNganhHang (bản 11.94 — xem chú thích đầy đủ ở buildGenericTemplate())
// — domain KHÔNG có khái niệm ngành hàng (vd `sales-targets-doanhthu-mtd`)
// TRƯỚC ĐÂY vẫn bị thêm THỪA cột "MaNganhHang" (luôn rỗng) vào file xuất.
function buildGenericExport(rows, targetColumns, opts = {}) {
  const noStoreCode = !!opts.noStoreCode; // xem chú thích buildGenericTemplate() ở trên
  const includeNganhHang = opts.includeNganhHang !== false;
  const dataRows = rows.map(r => {
    let prefix;
    if (noStoreCode) {
      prefix = [periodDateToYYYYMM(r.periodMonth), r.targets.MaNganhHang || ''];
    } else if (!includeNganhHang) {
      prefix = [r.entityCode, periodDateToYYYYMM(r.periodMonth)];
    } else {
      // targets.MaSieuThi/MaNganhHang CHỈ được ghi lúc nhập khi dòng gốc CÓ
      // MaNganhHang (xem parseGenericShape() ở trên, giữ nguyên hành vi cũ) —
      // dòng "thuần theo siêu thị" (không ngành hàng) không có field này
      // trong TargetsJson, EntityCode CHÍNH LÀ MaSieuThi -> dùng thẳng
      // r.entityCode làm MaSieuThi cho đúng trường hợp đó.
      prefix = [
        r.targets.MaNganhHang ? (r.targets.MaSieuThi || '') : r.entityCode,
        periodDateToYYYYMM(r.periodMonth),
        r.targets.MaNganhHang || ''
      ];
    }
    return [...prefix, ...targetColumns.map(c => r.targets[c] ?? '')];
  });
  const headers = noStoreCode
    ? ['Thang', 'MaNganhHang', ...targetColumns]
    : (includeNganhHang ? ['MaSieuThi', 'Thang', 'MaNganhHang', ...targetColumns] : ['MaSieuThi', 'Thang', ...targetColumns]);
  return buildWorkbook('Chi tieu', headers, dataRows);
}

module.exports = {
  parseSalesTargetsFile, keepMissingTargets, upsertSalesTargets, findUnknownEntityCodes,
  buildLdtdDailyTemplate, buildHcrcDailyTemplate, buildLdtdDailyExport, buildHcrcDailyExport,
  buildGenericTemplate, buildGenericExport,
  PERIOD_RE, PERIOD_DATE_RE, TRANG_THAI_VALUES, HCRC_TARGET_TYPE_MAP
};
