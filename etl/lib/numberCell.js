// lib/numberCell.js — Đọc 1 ô SỐ trong file Excel nhập vào (bản 14.97). Dùng chung cho mọi trang nhập có cột số.
// rp-server/lib/numberCell.js là bản giống hệt, sửa thì sửa cả 2.
//
// Ô số thật của Excel: giữ nguyên. Ô chữ (gõ trong ô định dạng Text, dán từ nơi khác): đọc theo kiểu Việt Nam, vì Number() của JS hiểu "1.500" là 1,5 còn "29,900" thì
// không đọc được:
//   - Dấu chấm hoặc dấu phẩy đứng trước ĐÚNG 3 chữ số là dấu ngăn nghìn: "1.500" = 1500, "40.000" = 40000, "29,900" = 29900, "1.234.567" = 1234567.
//   - Có cả 2 dấu thì dấu đứng sau cùng là dấu thập phân: "1.234.567,5", "1,234,567.5".
//   - Còn lại là dấu thập phân: "12,5" = "12.5" = 12,5; "0.125" = "0,125" = 0,125 (số bắt đầu bằng 0 không thể là hàng nghìn).
//   - "10%" chỉ nhận ở cột tỷ lệ (percent: true), thành 0,1. Cột tiền, số lượng thì báo lỗi.
// Không chắc chắn hoặc không đọc được thì trả error để báo theo dòng, không đoán, không coi là trống.
const HINT = 'viết 29900 hoặc 29.900, số lẻ viết 12,5';
const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.replace(/\u00a0/g, ' ').trim() === '');

// Trả số, hoặc null nếu không đọc được.
function parseNumberText(text) {
  if (/^-?\d+(\.\d+)?[eE][+-]?\d+$/.test(text)) return Number(text); // Excel ghi số rất lớn, rất nhỏ
  const m = /^([-+]?)(\d[\d.,]*)$/.exec(text.replace(/^([-+]?)(?=[.,]\d)/, '$10').replace(/(\d) (?=\d{3}(\D|$))/g, '$1'));
  if (!m) return null;
  const body = m[2];
  const last = Math.max(body.lastIndexOf('.'), body.lastIndexOf(','));
  let whole = body, fraction = '';
  if (last !== -1) {
    const mark = body[last], other = mark === '.' ? ',' : '.';
    const before = body.slice(0, last), after = body.slice(last + 1);
    const isDecimalMark = before.includes(other) ? !before.includes(mark)
      : !before.includes(mark) && (after.length !== 3 || before.length > 3 || before === '0');
    if (!after) return null;
    if (isDecimalMark) { whole = before; fraction = after; }
  }
  if (/[.,]/.test(whole)) {
    const mark = whole.includes('.') ? '.' : ',';
    if (!new RegExp(`^[1-9]\\d{0,2}(\\${mark}\\d{3})+$`).test(whole)) return null; // "1.23.456", "01.500"
    whole = whole.split(mark).join('');
  }
  const n = Number(`${m[1] === '-' ? '-' : ''}${whole}${fraction && `.${fraction}`}`);
  return Number.isFinite(n) ? n : null;
}

// raw = cell.value của ExcelJS. Trả { value, error }: ô trống thì cả 2 là null.
function readNumber(raw, { percent = false } = {}) {
  let v = raw;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('formula' in v || 'sharedFormula' in v || 'result' in v) {
      if (v.result === undefined) return { value: null, error: 'là công thức chưa có kết quả, mở file bằng Excel rồi lưu lại' };
      v = v.result;
    } else if (Array.isArray(v.richText)) v = v.richText.map(t => t.text).join('');
    else if ('text' in v) v = v.text;
  }
  if (v && typeof v === 'object' && v.error) return { value: null, error: `đang bị lỗi công thức ${v.error}` };
  if (isBlank(v)) return { value: null, error: null };
  if (typeof v === 'number') return Number.isFinite(v) ? { value: v, error: null } : { value: null, error: 'không phải số' };
  if (v instanceof Date) return { value: null, error: 'đang là ô ngày tháng, không phải số. Đổi định dạng ô sang Number rồi gõ lại' };
  if (typeof v !== 'string') return { value: null, error: `"${v}" không phải số` };

  const text = v.replace(/\u00a0/g, ' ').trim();
  if (/^[-–—]$/.test(text)) return { value: null, error: null }; // gạch ngang thay cho ô trống
  if (/%$/.test(text)) {
    const n = percent ? parseNumberText(text.slice(0, -1).trim()) : null;
    return n === null ? { value: null, error: `"${text}" không đọc được: ${percent ? 'viết 10% hoặc 0,1' : `cột này không nhận %, ${HINT}`}` } : { value: Number((n / 100).toPrecision(15)), error: null };
  }
  const n = parseNumberText(text.replace(/\s*(đồng|đ|₫|vnđ|vnd)$/i, ''));
  return n === null ? { value: null, error: `"${text}" không đọc được là số: ${HINT}` } : { value: n, error: null };
}

// Đọc nhiều ô số của 1 dòng, gom lỗi lại: const num = numberRow(); num('Giá bán', raw) ...; if (num.errors.length) rowErrors.push(`Dòng N: ${num.errorText()}`).
function numberRow() {
  const read = (label, raw, options) => {
    const { value, error } = readNumber(raw, options);
    if (error) read.errors.push(`"${label}" ${error}`);
    return value;
  };
  read.errors = [];
  read.errorText = () => read.errors.join('; ');
  return read;
}

module.exports = { readNumber, numberRow };
