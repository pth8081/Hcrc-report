// lib/shortDates.js — Ngày dạng số bị thiếu số 0 ở file chỉ tiêu theo ngày (bản 17.8): 2027101 thay vì 20270101.
// Người dùng yêu cầu 30/12/2026: hệ thống tự hiểu, nhưng LUÔN hỏi người nhập trước khi ghi, vì 2027101 cũng có thể là 01/10/2027.

const SHORT_DATE_RE = /^(20\d{2})(\d{2,3})$/;

const toISO = (year, month, day) => {
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
};
const monthOf = (iso) => iso.slice(0, 7);
const dateVN = (iso) => iso.split('-').reverse().join('/');

/** Các ngày có thể hiểu được từ 1 số thiếu số 0. 7 chữ số: thiếu ở tháng (đứng đầu danh sách) hoặc ở ngày. 6 chữ số: thiếu cả hai. */
function readingsOf(text) {
  const m = SHORT_DATE_RE.exec(text);
  if (!m) return [];
  const [, year, rest] = m;
  const splits = rest.length === 2 ? [[rest[0], rest[1]]] : [[rest[0], rest.slice(1)], [rest.slice(0, 2), rest[2]]];
  return splits.map(([month, day]) => toISO(year, Number(month), Number(day))).filter(Boolean);
}

/**
 * texts: mọi giá trị ở cột ngày của file (dạng chữ). readFull(text): ngày YYYY-MM-DD nếu ghi đủ, null nếu không.
 * Trả Map text -> { iso, other }. other: ngày khác cũng hiểu được khi cả file không có gì để phân biệt.
 * Chọn theo tháng của các dòng chắc chắn trong cùng file. Không đủ căn cứ thì không có trong Map, dòng đó vẫn báo lỗi.
 */
function resolveShortDates(texts, readFull) {
  const sureMonths = new Set();
  const shorts = new Map();
  for (const text of new Set(texts)) {
    const full = readFull(text);
    if (full) { sureMonths.add(monthOf(full)); continue; }
    const readings = readingsOf(text);
    if (!readings.length) continue;
    shorts.set(text, readings);
    // 6 chữ số (202711) còn có thể là tháng 11/2027, nên không dùng làm căn cứ.
    if (readings.length === 1 && text.length === 7) sureMonths.add(monthOf(readings[0]));
  }
  const resolved = new Map();
  for (const [text, readings] of shorts) {
    const fits = readings.filter(iso => sureMonths.has(monthOf(iso)));
    if (fits.length === 1) resolved.set(text, { iso: fits[0], other: null });
    else if (!fits.length && text.length === 7) resolved.set(text, { iso: readings[0], other: readings[1] || null });
  }
  return resolved;
}

/** found: { used: Map text -> { iso, other, rows }, fullRows } do dateColumnReader() trả. Trả nội dung hộp hỏi, hoặc null khi không có gì phải hỏi hay đã đồng ý. */
const MAX_UNSURE = 10;
function shortDateQuestion(body, found) {
  const used = found?.used;
  if (!used?.size || (body && body.acceptShortDates === 'true')) return null;
  const months = new Map();
  for (const [text, { iso, rows }] of [...used].sort((a, b) => (a[1].iso < b[1].iso ? -1 : 1))) {
    const key = monthOf(iso);
    if (!months.has(key)) months.set(key, { month: key.split('-').reverse().join('/'), rows: 0, from: { text, date: dateVN(iso) } });
    const m = months.get(key);
    m.rows += rows;
    m.to = { text, date: dateVN(iso) };
  }
  const unsure = [...used].filter(([, x]) => x.other).map(([text, x]) => `${text}: hiểu là ${dateVN(x.iso)}, cũng có thể là ${dateVN(x.other)}`);
  return {
    needsConfirm: 'shortDates',
    isWholeFile: !found.fullRows,
    count: [...used.values()].reduce((n, x) => n + x.rows, 0),
    months: [...months.values()],
    unsure: unsure.length > MAX_UNSURE ? [...unsure.slice(0, MAX_UNSURE), `... và ${unsure.length - MAX_UNSURE} số khác`] : unsure
  };
}

module.exports = { readingsOf, resolveShortDates, shortDateQuestion, dateVN };
