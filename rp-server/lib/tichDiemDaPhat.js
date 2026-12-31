// lib/tichDiemDaPhat.js — Sheet "Tổng hợp voucher đã phát" của "Chương trình tặng voucher - tích điểm khách hàng" (bản 17.9, bc-tich-diem.md mục 1.14).
// Mỗi siêu thị 1 dòng: tổng đã phát, số voucher từng mệnh giá, số voucher từng ngày phát. Đếm từ sổ phát ở quầy, không cần chờ bill về.
const phat = require('./tichDiemPhatVoucher');
const { valueList } = require('./tichDiemVoucher');
const { loadStoreScope } = require('./storeScope');
const { loadClosedStkIds } = require('./closedStores');
const { storeInScope, addDays } = require('./voucherIssueRules');

const MAX_EVERY_DAY = 62; // dài hơn thì chỉ hiện những ngày có phát, tránh hàng trăm cột toàn số 0
const moneyLabel = (n) => Number(n).toLocaleString('en-US'); // viết như các số trong bảng: 20,000
const GROUP_TITLE_WIDTH = { excel: 26, pdf: 132 }; // đủ cho tiêu đề nhóm trên 1 dòng, khi nhóm chỉ có vài cột
const valueKey = (value) => `g${value}`;
const dayKey = (day) => `d${day.replaceAll('-', '')}`;

/**
 * Các ngày có cột. Người xem chọn ngày nào thì hiện ngày đó, tới hôm nay. Bỏ trống "Đến ngày" thì tới ngày chương trình đóng.
 * Ngày có phát luôn có cột, nên cộng các cột ngày luôn bằng tổng.
 */
function daysOf(program, range, toChosen, today, issueDays) {
  const last = [range.to, today, ...(toChosen ? [] : [program.denNgay])].sort()[0];
  const days = [];
  for (let d = range.from > program.tuNgay ? range.from : program.tuNgay; d <= last; d = addDays(d, 1)) days.push(d);
  const onlyIssued = days.length > MAX_EVERY_DAY;
  return { onlyIssued, daBatDau: days.length > 0, days: [...new Set([...(onlyIssued ? [] : days), ...issueDays])].sort() };
}

/** Siêu thị thuộc chương trình, trong quyền xem và ô lọc, trừ Kho và cửa hàng đã đóng: chưa phát tờ nào vẫn có dòng. */
async function programStores(program, mapping, filterValues, today) {
  const scope = await loadStoreScope(filterValues);
  const chosen = new Set((Array.isArray(filterValues.maDiem) ? filterValues.maDiem : []).filter(Boolean).map(String));
  const closed = await loadClosedStkIds(today);
  return [...mapping].filter(([maDiem, info]) => storeInScope(program, maDiem, info.loaiChuoi) && info.maStkMoi.some(stk => !closed.has(stk))
    && (!scope || scope.hasMaDiem(maDiem)) && (!chosen.size || chosen.has(maDiem))).map(([maDiem]) => maDiem);
}

/** Trả { columns, columnGroups, rows, total, warnings }. rows chưa có số thứ tự. */
async function buildIssuedSummary({ program, mapping, range, filterValues, today }) {
  const issues = (await phat.filterIssues(await phat.loadIssues(program, filterValues), range, filterValues)).filter(x => !x.thuLaiLuc);
  const dayOf = (x) => x.phatVn.slice(0, 10);
  const { days, onlyIssued, daBatDau } = daysOf(program, range, !!(filterValues.eventDate && filterValues.eventDate.to), today, issues.map(dayOf));
  const { values, gop } = valueList(program, issues.map(x => x.menhGia));
  const counted = ['soTo', ...values.map(valueKey), ...(gop ? ['gKhac'] : []), ...days.map(dayKey)];
  const zero = Object.fromEntries([...counted, 'tien'].map(k => [k, 0]));
  const known = new Set(values);
  const add = (row, x) => {
    row.soTo += 1; row.tien += x.menhGia;
    row[known.has(x.menhGia) ? valueKey(x.menhGia) : 'gKhac'] += 1;
    row[dayKey(dayOf(x))] += 1;
  };

  const nameOf = (maDiem) => (mapping.get(maDiem) || (mapping.locked && mapping.locked.get(maDiem)) || {}).tenSieuThi || `${maDiem} (chưa khai tên)`;
  const stores = String(filterValues.maThe || '').trim() ? [] : await programStores(program, mapping, filterValues, today);
  const byStore = new Map([...new Set([...stores, ...issues.map(x => x.maDiem)])].sort((a, b) => a.localeCompare(b)).map(maDiem => [maDiem, { maDiem, tenSieuThi: nameOf(maDiem), ...zero }]));
  const total = { tenSieuThi: 'Tổng cộng', ...zero };
  for (const x of issues) { add(byStore.get(x.maDiem), x); add(total, x); }

  const nhieuNam = days.length > 0 && days[0].slice(0, 4) !== days[days.length - 1].slice(0, 4);
  const dayLabel = (d) => `${d.slice(8)}/${d.slice(5, 7)}${nhieuNam ? `/${d.slice(2, 4)}` : ''}`;
  const totalColumns = [{ key: 'soTo', label: 'Số voucher', width: 0.9, excelMinWidth: 11 }, { key: 'tien', label: 'Thành tiền', width: 1.2, excelMinWidth: 14 }];
  const valueColumns = [...values.map(v => ({ key: valueKey(v), label: moneyLabel(v), width: 0.8 })), ...(gop ? [{ key: 'gKhac', label: 'Giá trị khác', width: 0.8 }] : [])];
  const dayColumns = days.map(d => ({ key: dayKey(d), label: dayLabel(d), width: 0.65 }));
  for (const list of [valueColumns, dayColumns]) for (const c of list) Object.assign(c, { excelMinWidth: Math.max(nhieuNam ? 11 : 9, Math.ceil(GROUP_TITLE_WIDTH.excel / list.length)), pdfMinWidth: Math.ceil(GROUP_TITLE_WIDTH.pdf / list.length) });
  const group = (label, color, columns) => ({ label, color, keys: columns.map(c => c.key) });
  const warnings = [];
  const vnDate = (d) => `${d.slice(8)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  if (!issues.length) {
    warnings.push(daBatDau ? 'Chưa phát voucher nào trong khoảng ngày và các ô lọc đang chọn.'
      : range.from <= today && range.from > program.denNgay ? `Chương trình đã đóng ngày ${vnDate(program.denNgay)}, từ ngày ${vnDate(range.from)} không phát voucher nào.`
      : 'Khoảng ngày này chưa tới hoặc chương trình chưa bắt đầu, nên chưa có voucher nào được phát.');
  }
  if (range.from < program.tuNgay) warnings.push(`Chương trình bắt đầu ${vnDate(program.tuNgay)}, nên bảng chỉ có từ ngày này.`);
  if (onlyIssued && issues.length) warnings.push(`Khoảng ngày dài hơn ${MAX_EVERY_DAY} ngày nên chỉ hiện cột của những ngày có phát voucher.`);
  return {
    columns: [{ key: 'stt', label: 'TT', width: 0.5 }, { key: 'maDiem', label: 'Mã điểm', width: 0.7 }, { key: 'tenSieuThi', label: 'Siêu thị', width: 1.8 }, ...totalColumns, ...valueColumns, ...dayColumns],
    columnGroups: [group('Tổng đã phát', 'green', totalColumns), group('Số voucher theo giá trị', 'gray', valueColumns), ...(days.length ? [group('Số voucher phát theo ngày', 'blue', dayColumns)] : [])],
    rows: [...byStore.values()], total, warnings
  };
}

module.exports = { buildIssuedSummary, daysOf, MAX_EVERY_DAY };
