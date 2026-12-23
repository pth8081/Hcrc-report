// lib/unitName.js — Tên đơn vị tính cho API giá bán (bản 14.78). DSMART chỉ lưu tên đơn vị (SKU_DEF.UNIT_DESC) bằng phông chữ cũ TCVN3:
// "Hộp" lưu thành "Hép", "Túi" thành "Tói". Không có bảng nào lưu tên Unicode, nên đổi phông ở đây. Đã đối chiếu đủ 50 tên đang dùng
// ngày 23/12/2026: tất cả đều là TCVN3, không có tên nào đã ở dạng Unicode.
const TCVN3 = {
  'µ': 'à', '¶': 'ả', '·': 'ã', '¸': 'á', '¹': 'ạ', '¨': 'ă', '»': 'ằ', '¼': 'ẳ', '½': 'ẵ', '¾': 'ắ', 'Æ': 'ặ',
  '©': 'â', 'Ç': 'ầ', 'È': 'ẩ', 'É': 'ẫ', 'Ê': 'ấ', 'Ë': 'ậ', '®': 'đ', 'Ì': 'è', 'Î': 'ẻ', 'Ï': 'ẽ', 'Ð': 'é', 'Ñ': 'ẹ',
  'ª': 'ê', 'Ò': 'ề', 'Ó': 'ể', 'Ô': 'ễ', 'Õ': 'ế', 'Ö': 'ệ', '×': 'ì', 'Ø': 'ỉ', 'Ü': 'ĩ', 'Ý': 'í', 'Þ': 'ị',
  'ß': 'ò', 'á': 'ỏ', 'â': 'õ', 'ã': 'ó', 'ä': 'ọ', '«': 'ô', 'å': 'ồ', 'æ': 'ổ', 'ç': 'ỗ', 'è': 'ố', 'é': 'ộ',
  '¬': 'ơ', 'ê': 'ờ', 'ë': 'ở', 'ì': 'ỡ', 'í': 'ớ', 'î': 'ợ', 'ï': 'ù', 'ñ': 'ủ', 'ò': 'ũ', 'ó': 'ú', 'ô': 'ụ',
  '\u00AD': 'ư', 'õ': 'ừ', 'ö': 'ử', '÷': 'ữ', 'ø': 'ứ', 'ù': 'ự', 'ú': 'ỳ', 'û': 'ỷ', 'ü': 'ỹ', 'ý': 'ý', 'þ': 'ỵ',
  '¡': 'Ă', '¢': 'Â', '£': 'Ê', '¤': 'Ô', '¥': 'Ơ', '¦': 'Ư', '§': 'Đ'
};
// Tên Unicode chỉ gồm chữ có trong bảng mã 1 byte (ú, á, ó...) nên nhìn giống TCVN3. Hiện chưa có tên nào như vậy, khai sẵn để sau này
// DSMART nhập đơn vị bằng Unicode thì không bị đổi sai ("Túi" thành "Tỳi").
const UNICODE_NAMES = new Set(['túi', 'cái', 'gói', 'lít', 'thùng', 'bình', 'bó', 'cây', 'dây', 'lô', 'xô', 'tá', 'mét', 'vé', 'bì', 'cân']);
// Cùng 1 đơn vị nhưng DSMART khai nhiều cách, trả về 1 cách viết.
const SAME_UNIT = { Kilogam: 'Kg', Lit: 'Lít' };

// Trả tên đơn vị viết hoa chữ đầu ("Hộp"), null nếu chưa khai hoặc khai rác ("-", "3").
function toUnitName(raw) {
  const text = String(raw ?? '').trim();
  // Ký tự ngoài bảng mã 1 byte (ộ, ỉ, đ...) chỉ có ở chữ Unicode: tên đã đúng thì giữ nguyên, đổi nữa sẽ sai chữ.
  const isUnicode = /[^\u0000-\u00FF]/.test(text) || UNICODE_NAMES.has(text.toLowerCase());
  const name = isUnicode ? text.normalize('NFC') : [...text].map(ch => TCVN3[ch] || ch).join('');
  if (!/\p{L}/u.test(name)) return null;
  const tidy = name.charAt(0).toLocaleUpperCase('vi') + name.slice(1).toLocaleLowerCase('vi');
  return SAME_UNIT[tidy] || tidy;
}

module.exports = { toUnitName };
