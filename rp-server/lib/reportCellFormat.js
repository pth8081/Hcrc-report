// lib/reportCellFormat.js — Tiện ích DÙNG CHUNG cho lib/exportExcel.js và
// lib/exportPdf.js (cả 2 xuất từ CÙNG 1 definition/rows nên phải khớp nhau
// tuyệt đối, không rẽ 2 đường tính riêng): đánh số cột "TT" theo từng nhóm,
// định dạng số/phần trăm hiển thị, và bảng màu nhóm cột
// (definition.columnGroups — xem chú thích DefinitionJson ở đầu
// lib/compositeReportRunner.js mục "Tiêu đề nhóm cột + màu (Excel/PDF)").
// Bảng màu — bản 8.58 (theo yêu cầu người dùng lúc đó — "làm màu báo cáo
// doanh thu cuối ngày giống y hệt kiểu màu sắc" 1 file mẫu BRGMART người
// dùng gửi, nhưng "sắc, mỏng, chuyên nghiệp hơn") đã GIẢM độ bão hoà
// ~15-20% so với file mẫu gốc. Bản 8.98 (theo yêu cầu người dùng — gửi
// LẠI đúng file mẫu BRGMART gốc, "màu nền dòng và màu đậm ở chỗ khác thử
// làm giống hệt form báo cáo này xem như nào") — ĐỔI LẠI đúng mã màu GỐC
// lấy mẫu pixel trực tiếp từ file mẫu thật (không giảm bão hoà nữa): xanh
// lá #9BCC1E "Doanh thu", cam đất #FACD9C "Lãi gộp", vàng gold #F9CE27
// "Giao dịch", tím #9D98FD "Trung bình GD"/"Doanh thu/m2" + nền dòng Tổng
// cộng nhóm (xem /root/.../scratchpad/color-sample-8.98 — đã lấy mẫu pixel
// lại từ chính file PDF mẫu người dùng gửi bản 8.98, khớp đúng giá trị đã
// ghi từ bản 8.58). 'yellow' mang mã màu GOLD/VÀNG (không phải mã 'orange'
// cũ) vì bản 8.58 đổi "Giao dịch" dùng tên 'yellow' (xem
// scripts/seedLdtdHcrcReports.js) — tương tự 'orange' là mã CAM ĐẤT dùng
// cho "Lãi gộp". GROUP_COLORS KHÔNG dùng ở báo cáo nào khác ngoài 4 báo
// cáo "cuối ngày LDTD/HCRC" (đã rà soát `grep columnGroups` toàn repo lúc
// đổi) nên đổi mã màu ở đây AN TOÀN, không ảnh hưởng báo cáo khác.
const GROUP_COLORS = {
  green: '9BCC1E', yellow: 'F9CE27', orange: 'FACD9C',
  blue: 'BDD7EE', red: 'F2A9A9', gray: 'D9D9D9', purple: '9D98FD'
};
// Màu nền Ô "Tổng cộng"/"Tổng cộng <nhóm>" cho các CỘT KHÔNG thuộc
// columnGroups nào (TT/Siêu thị/Diện tích/Trung bình GD/Doanh thu/m2) —
// ĐÚNG mã màu 'purple' ở trên (file mẫu dùng CHUNG 1 màu tím cho cả 2 việc
// này) — xem resolveRowFillColor() bên dưới.
const SUBTOTAL_COLOR = GROUP_COLORS.purple;
// Màu nền dòng "Tổng cộng" TOÀN BÁO CÁO (row.__isGrandTotal — xem
// lib/compositeReportRunner.js) — ĐỒNG NHẤT 1 màu xanh dương cho MỌI cột,
// không phân biệt theo nhóm (đúng dòng cuối cùng trong file mẫu) — trùng
// mã 'blue' ở trên.
const GRAND_TOTAL_COLOR = GROUP_COLORS.blue;
// Màu xen kẽ (zebra) cho các dòng dữ liệu THƯỜNG (không phải Tổng cộng) —
// bản 8.58 giảm từ màu cyan chói của file mẫu (#D1FEFF) xuống tông
// xám-xanh nhạt. Bản 8.98 (theo yêu cầu người dùng, cùng đợt đổi màu
// GROUP_COLORS ở trên) — ĐỔI LẠI đúng màu cyan gốc #D1FEFF. CHỈ áp dụng
// cho báo cáo CÓ columnGroups (xem nơi gọi) — không đổi giao diện các
// bảng khác (danh sách người dùng, vai trò...) dùng chung
// DataTable.jsx/exportExcel.js/exportPdf.js.
const ZEBRA_COLOR = 'D1FEFF';

// Bảng màu MỚI "kiểu báo cáo tài chính quốc tế" (theo yêu cầu người dùng —
// xem demo PDF đã gửi trước khi áp dụng) — CHỈ áp dụng cho Excel + web lúc
// này; PDF/email GIỮ NGUYÊN bảng màu gốc ở trên cho tới khi người dùng xác
// nhận chuyển luôn (người dùng nói rõ "mình cần review trước khi mình
// chuyển sau, lúc nào mình chuyển thì mình bảo bạn") — xem
// resolveGroupColor()/resolveRowFillColor()/resolveStandaloneColumnColor()
// bên dưới nhận tham số `palette` tuỳ chọn, mặc định dùng bảng GỐC (PDF/
// email không đổi gì), lib/exportExcel.js truyền rõ bảng CORPORATE này.
// rp-user/src/lib/reportGroupColors.js (web) mirror TRỰC TIẾP các giá trị
// hex dưới đây (không cần cơ chế palette vì file đó chỉ phục vụ web).
const GROUP_COLORS_CORPORATE = {
  green: 'C9D6E0', yellow: 'D7DCE3', orange: 'E3D5B8',
  blue: '9FB3C8', red: 'E3B8B5', gray: 'E0E0E0', purple: 'C3CEDC'
};
const SUBTOTAL_COLOR_CORPORATE = GROUP_COLORS_CORPORATE.purple;
const GRAND_TOTAL_COLOR_CORPORATE = GROUP_COLORS_CORPORATE.blue;
const ZEBRA_COLOR_CORPORATE = 'F3F5F7';

// Tên màu có sẵn (khớp đúng bảng trên), hoặc mã HEX 6 ký tự tự chọn (vd
// "FFAA00") — không khớp cái nào thì rơi về "gray" (an toàn, không throw).
// `palette` TUỲ CHỌN — mặc định GROUP_COLORS (gốc, PDF/email đang dùng),
// truyền GROUP_COLORS_CORPORATE để lấy bảng màu mới (Excel/web).
function resolveGroupColor(color, palette = GROUP_COLORS) {
  if (color && /^[0-9a-fA-F]{6}$/.test(color)) return color.toUpperCase();
  return palette[color] || palette.gray;
}

// Màu nền 1 Ô trong dòng "Tổng cộng"/"Tổng cộng <nhóm>" (row.__isSubtotal —
// xem lib/compositeReportRunner.js), ĐÚNG khuôn file mẫu BRGMART: cột
// THUỘC 1 columnGroups nào đó GIỮ NGUYÊN màu của nhóm đó (không có màu
// "đậm hơn" riêng cho dòng tổng — file mẫu dùng lại chính xác màu header);
// cột KHÔNG thuộc nhóm nào (TT/Siêu thị/Diện tích/cột đơn lẻ như "Trung
// bình GD") dùng chung subtotalColor (tím); dòng TỔNG TOÀN BÁO CÁO
// (__isGrandTotal) ĐỒNG NHẤT 1 màu grandTotalColor cho MỌI cột, không
// phân biệt nhóm. Trả về null nếu row không phải dòng tổng (không tô gì —
// nơi gọi tự quyết định có tô zebar hay để trắng). 3 tham số cuối TUỲ
// CHỌN, mặc định bảng gốc — truyền bộ *_CORPORATE để dùng bảng mới.
function resolveRowFillColor(row, col, groups, palette = GROUP_COLORS, subtotalColor = SUBTOTAL_COLOR, grandTotalColor = GRAND_TOTAL_COLOR) {
  if (!row || !row.__isSubtotal) return null;
  if (row.__isGrandTotal) return grandTotalColor;
  const group = (groups || []).find(g => (g.keys || []).includes(col.key));
  return group ? resolveGroupColor(group.color, palette) : subtotalColor;
}

// Màu nền HEADER cho 1 CỘT ĐƠN LẺ không thuộc columnGroups nào (rowSpan 2,
// vd "Trung bình GD"/"Doanh thu/m2" trong file mẫu — tô tím NHƯNG KHÔNG có
// dòng tiêu đề nhóm riêng phía trên như "Doanh thu"/"Giao dịch", khác hẳn
// cơ chế columnGroups vốn LUÔN vẽ 2 dòng tiêu đề). Khai ở
// definition.standaloneColumnColors = {colKey: 'tên màu'} (TUỲ CHỌN — không
// khai thì cột đó giữ nền trắng như trước bản 8.58). `palette` TUỲ CHỌN,
// mặc định bảng gốc.
function resolveStandaloneColumnColor(col, standaloneColumnColors, palette = GROUP_COLORS) {
  const name = (standaloneColumnColors || {})[col.key];
  return name ? resolveGroupColor(name, palette) : null;
}

// resolveStandaloneColumnFontColor() — bản mới, 22/12/2026, theo yêu cầu
// người dùng (báo cáo ASM Recap 2, mẫu file gửi kèm) — mirror ĐÚNG cơ chế
// standaloneColumnColors ở trên nhưng cho MÀU CHỮ thay vì màu nền, dùng khi
// 1 cột tô nền ĐẬM (vd xanh lá 00B050) cần chữ TRẮNG mới đọc được, khác hẳn
// chữ đen mặc định của mọi header khác. Khai ở
// definition.standaloneColumnFontColors = {colKey: 'tên màu'|'HEX'} (TUỲ
// CHỌN — không khai thì giữ chữ đen mặc định như trước). `palette` TUỲ
// CHỌN, mặc định bảng gốc.
function resolveStandaloneColumnFontColor(col, standaloneColumnFontColors, palette = GROUP_COLORS) {
  const name = (standaloneColumnFontColors || {})[col.key];
  return name ? resolveGroupColor(name, palette) : null;
}

// Cờ xen kẽ (zebra) cho TỪNG DÒNG trong rows — DÙNG CHUNG cho cả 3 nơi xuất
// (web/Excel/PDF, xem rp-user/src/lib/reportGroupColors.js bản mirror) để
// đảm bảo xen kẽ ĐÚNG Y HỆT nhau, không lệch pha nếu mỗi nơi tự đếm riêng.
// Dòng Tổng cộng/Tổng cộng nhóm (__isSubtotal) đã có màu riêng (xem
// resolveRowFillColor ở trên) nên KHÔNG tính vào số đếm — index xen kẽ CHỈ
// đếm dòng dữ liệu THƯỜNG, giữ nguyên "pha" xen kẽ trước/sau 1 dòng Tổng
// cộng thay vì lệch đi 1 nhịp.
function computeZebraFlags(rows) {
  let n = 0;
  return rows.map(row => {
    if (row.__isSubtotal || row.__isSectionHeader) return false;
    n += 1;
    return n % 2 === 0;
  });
}

// Cột đặc biệt key === 'stt' — đánh số LẠI TỪ 1 ngay sau mỗi dòng
// __isSubtotal (khớp đúng cột "TT" đếm riêng theo từng nhóm MART/MINIMART
// trong mẫu báo cáo cũ), để TRỐNG ở chính dòng subtotal/tổng (không phải
// số 0 hay tiếp tục đếm).
function computeSttValues(rows) {
  const values = [];
  let n = 0;
  for (const row of rows) {
    if (row.__isSubtotal) { values.push(''); n = 0; continue; }
    // __isSectionHeader (bản 9.68) — dòng tiêu đề ngang merge hết cột (vd
    // "Toàn hệ thống BRG"/"LFL"/"NSO" ở lib/nganhHangBrgRunner.js), KHÔNG
    // phải dòng dữ liệu — để trống TT, KHÔNG reset n (n đã về 0 từ dòng
    // __isSubtotal TRƯỚC NÓ, dòng này luôn đứng NGAY TRƯỚC nhóm dữ liệu
    // mới nên không cần tự reset lại).
    if (row.__isSectionHeader || row.__noStt) { values.push(''); continue; } // __noStt: dòng số liệu không phải 1 đối tượng để đếm
    n += 1;
    values.push(n);
  }
  return values;
}

// Gán giá trị cột 'stt' (nếu definition.columns có khai) NGAY TRÊN rows,
// dùng computeSttValues() ở trên — bản 9.44 (theo yêu cầu người dùng,
// "Báo cáo trong nhóm mua hàng và các báo cáo khác phải thêm cột STT") RÚT
// RA từ 1 bản copy cục bộ y hệt trong lib/compositeReportRunner.js (đã có
// từ trước, chỉ dùng cho SourceType 'composite') thành hàm CHUNG, để
// lib/reportRunner.js (nhánh directDb) và lib/purchaseOrderRunner.js cũng
// dùng được — không viết lại logic đánh số lần thứ 2.
function assignSttIfPresent(rows, columns) {
  if (!columns.some(c => c.key === 'stt')) return rows;
  const sttValues = computeSttValues(rows);
  rows.forEach((r, i) => { r.stt = sttValues[i]; });
  return rows;
}

// Định dạng hiển thị DẠNG VĂN BẢN (dùng cho PDF, vẽ text trực tiếp — Excel
// tự có numFmt riêng, xem lib/exportExcel.js, KHÔNG dùng hàm này để giữ
// đúng kiểu số/sắp xếp được trong Excel).
// col.format === 'percent': công thức báo cáo đã tự nhân 100 sẵn (vd
// "ROUND(x/y*100,1)" -> 87.3), CHỈ thêm dấu "%" khi hiển thị, KHÔNG nhân
// lại 100 lần nữa (khác numFmt phần trăm chuẩn của Excel).
// col.format === 'truncate' (bản mới, 19/12/2026, theo yêu cầu người dùng
// — "cứ dưới 1 [đơn vị], ví dụ 19,9 19,99 cũng bằng 19... làm tròn xuống"
// — CHỈ áp dụng cho 6 cột SL bán/Doanh số/Lợi nhuận của "TB 15 ngày"/"Tổng
// 15 ngày cao nhất" ở báo cáo Forecast Post (xem lib/forecastPostRunner.js,
// bc-forecast-post.md) — KHÔNG đổi quy tắc Math.round mặc định của mọi cột
// số khác trong TOÀN HỆ THỐNG. ĐẶT TÊN 'truncate' (không phải 'floor') vì
// luôn CẮT BỎ phần thập phân VỀ PHÍA 0 (Math.trunc) — với số dương (SL
// bán/doanh số, luôn ≥0) kết quả giống hệt floor; với Lợi nhuận ÂM (lỗ,
// trường hợp hiếm nhưng có thể xảy ra), -19,9 -> -19 (CẮT phần thập phân,
// KHÔNG lùi xuống -20 như floor thật) — chọn vậy để tránh "làm tròn xuống"
// vô tình phóng đại khoản lỗ.
// col.decimals: số chữ số thập phân của cột %, không khai thì làm tròn số nguyên như cũ (bản 14.71).
// `+ 0` để -0,00 không hiện dấu trừ. Mirror ở rp-user/src/lib/formatCell.js.
function roundPercent(value, col) {
  if (!col.decimals) return Math.round(value);
  const scale = 10 ** col.decimals;
  return (Math.round(value * scale) / scale + 0).toFixed(col.decimals);
}

// Ô ngày (bản 16.4): giá trị ngày đọc từ CSDL (0 giờ UTC) hiện dd/mm/yyyy ở web, Excel và PDF. Trả về Date, hoặc null nếu không phải ngày.
// Mirror ở rp-user/src/lib/formatCell.js.
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/;
function asDateOnly(value) {
  if (value instanceof Date) return !Number.isNaN(value.getTime()) && value.getTime() % 86400000 === 0 ? value : null;
  return typeof value === 'string' && DATE_ONLY_RE.test(value) ? new Date(value) : null;
}

function formatCellText(value, col) {
  if (value === null || value === undefined || value === '') return '';
  const day = asDateOnly(value);
  if (day) return day.toISOString().slice(0, 10).split('-').reverse().join('/');
  if (typeof value !== 'number') return String(value);
  if (col?.format === 'percent') return `${roundPercent(value, col)}%`;
  const round = col?.format === 'truncate' ? Math.trunc : Math.round;
  const rounded = round(value);
  // SỬA LỖI THẬT phát hiện qua review độc lập — PHẢI lấy sign từ `rounded`
  // (giá trị ĐÃ làm tròn/cắt), KHÔNG lấy từ `value` GỐC — nếu lấy từ
  // `value` gốc, 1 giá trị âm NHỎ bị cắt về đúng 0 (vd -0,4 -> Math.trunc =
  // -0) vẫn giữ sign "-" từ `value` ban đầu, in ra "-0" xấu. `rounded < 0`
  // tự ra `false` khi `rounded` = -0 (trong JS, `-0 < 0` là `false`, so
  // với đúng số 0 chứ không phân biệt -0/+0) nên luôn in "0" sạch.
  const sign = rounded < 0 ? '-' : '';
  return sign + Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// Lọc columns theo keepKeys (mảng key được NGƯỜI DÙNG chọn hiển thị — bản
// 8.97, dùng chung cho cả 3 nơi xuất VÀ web: ẩn/chọn cột khi xem báo cáo
// doanh thu trên web hoặc xuất Excel/PDF, xem routes/reports.js:POST
// /:reportId/export + rp-user/src/lib/reportGroupColors.js (mirror hàm này
// cho phía web, filter result.columns/columnGroups TRƯỚC khi vẽ bảng —
// KHÔNG cần gọi lại server, rows đã có sẵn mọi field). GIỮ NGUYÊN thứ tự
// cột gốc (không theo thứ tự người dùng tick) — các cột CÙNG 1 nhóm màu
// (columnGroups) phải LIỀN KỀ nhau trong definition.columns để colSpan tính
// đúng (xem buildGroupedHeader ở DataTable.jsx/addReportSheet ở
// exportExcel.js) — lọc rồi vẫn giữ thứ tự gốc thì các cột còn lại của 1
// nhóm vẫn liền kề. keepKeys rỗng/không khai (null/undefined/[]) -> trả
// NGUYÊN columns, không lọc gì (tương thích ngược — không chọn gì nghĩa là
// lấy hết, giống hệt quy ước bodyColumnKeys ở lib/emailBodyRenderer.js).
function filterColumns(columns, keepKeys) {
  if (!Array.isArray(keepKeys) || !keepKeys.length) return columns;
  const keep = new Set(keepKeys);
  return columns.filter(col => keep.has(col.key));
}

// Tính lại columnGroups theo columns ĐÃ LỌC (dùng SAU filterColumns ở trên)
// — bỏ key không còn cột tương ứng trong mỗi nhóm, XOÁ HẲN nhóm nếu rỗng
// hết (vd người dùng bỏ chọn toàn bộ cột "Lãi gộp" -> nhãn nhóm "Lãi gộp"
// tự biến mất khỏi tiêu đề, không còn ô colSpan=0 trống vô nghĩa).
function filterGroups(groups, columns) {
  return (groups || []).map(g => ({
    ...g, keys: (g.keys || []).filter(k => columns.some(c => c.key === k))
  })).filter(g => g.keys.length);
}

// ===== Khối "thẻ tổng doanh thu" (bản 10.21, theo yêu cầu người dùng —
// "nó thể hiện được cái doanh thu của tổng, doanh thu của Minimart và
// doanh thu của Mart nó rõ ràng hơn, không phải nhìn vào một cái dòng...
// màu sắc hiện đại, giống các cái đơn vị tổ chức quốc tế tài chính") —
// khối 3 ô "Tổng doanh thu toàn hệ thống"/"Doanh thu khối MART"/"Doanh thu
// khối MINIMART" vẽ phía TRÊN bảng chi tiết (không thay bảng chi tiết,
// bảng vẫn giữ nguyên như cũ) — xem demo đã gửi người dùng qua Artifact.
//
// definition.summaryCards (TUỲ CHỌN) = { keys: {chiTieu, thucDat, tyLeDat,
// lfl}, pdf: true/false } — CHỈ 4 báo cáo "Doanh thu cuối ngày" LDTD/HCRC
// (gốc + Thành viên) khai cờ này (xem scripts/seedLdtdHcrcReports.js).
// `keys` trỏ ĐÚNG 4 cột đã có sẵn trong definition.columns của báo cáo đó
// (không hardcode tên cột "dt_..." ở ĐÂY để hàm này DÙNG LẠI được cho báo
// cáo khác có groupBy tương tự nếu sau này cần, dù hiện tại chỉ 4 báo cáo
// trên dùng). `pdf` quyết định có vẽ khối này trên PDF hay không (Excel/
// web/email LUÔN vẽ khi summaryCards có khai, không qua cờ `pdf` — theo
// đúng yêu cầu người dùng: "web/Excel/email cả 4 báo cáo; PDF chỉ 2 báo
// cáo gốc, 2 báo cáo Thành viên để sau").
//
// Không tính lại tổng ở đây — CHỈ ĐỌC LẠI đúng các dòng __isSubtotal/
// __isGrandTotal đã có sẵn trong `rows` (do lib/compositeReportRunner.js
// tính theo definition.groupBy, xem chú thích đầu file đó) — tránh 2 nơi
// tính tổng ra 2 kết quả lệch nhau nếu công thức đổi sau này.
function computeSummaryCards(definition, rows) {
  const cfg = definition.summaryCards;
  const groupBy = definition.groupBy;
  if (!cfg || !cfg.keys || !groupBy) return null;
  // laiGop/tyLeLaiGop (bản 10.45, "thêm tỷ lệ lãi gộp và lãi gộp" vào khối
  // thẻ) — TUỲ CHỌN, `cfg.keys` không khai 2 trường này (báo cáo cũ hơn
  // chưa cập nhật) thì `laiGop`/`tyLeLaiGop` đọc undefined, `row[undefined]`
  // luôn ra undefined -> `?? null` -> giữ nguyên hành vi cũ (không hiện
  // dòng Lãi gộp), không lỗi.
  const { chiTieu, thucDat, tyLeDat, lfl, laiGop, tyLeLaiGop } = cfg.keys;
  const labelCol = groupBy.labelColumn;
  function pick(row, fallbackLabel) {
    if (!row) return null;
    return {
      label: row[labelCol] ?? fallbackLabel,
      chiTieu: row[chiTieu] ?? null,
      thucDat: row[thucDat] ?? null,
      tyLeDat: row[tyLeDat] ?? null,
      lfl: row[lfl] ?? null,
      laiGop: row[laiGop] ?? null,
      tyLeLaiGop: row[tyLeLaiGop] ?? null
    };
  }
  const grand = pick((rows || []).find(r => r.__isGrandTotal), groupBy.grandTotalLabel);
  if (!grand) return null; // chưa có dữ liệu (vd lọc ra 0 dòng) — không vẽ khối thẻ, tránh hiện thẻ rỗng/gạch ngang vô nghĩa
  const groups = (groupBy.groups || [])
    .map(g => pick((rows || []).find(r => r.__isSubtotal && !r.__isGrandTotal && r[labelCol] === g.label), g.label))
    .filter(Boolean);
  // Nhóm cửa hàng đã đóng cửa chỉ có thẻ riêng khi có doanh thu trong kỳ.
  const closed = pick((rows || []).find(r => r.__isClosedGroup));
  return { grand, groups: closed && closed.thucDat ? [...groups, { ...closed, label: 'Tổng cộng ĐÃ ĐÓNG CỬA' }] : groups };
}

// REPORT_WEB_DISPLAY_CAP (bản mới, 19/12/2026, theo yêu cầu người dùng sau
// khi phát hiện báo cáo ASM hiện tới 300+ dòng trên web không bị cắt —
// nguyên văn: "Quy tắc tất cả báo cáo mà lớn hơn 200 dòng thì chỉ hiện 200
// dòng thôi... cái gì là quy tắc thì không đổi, sao phải tham chiếu theo
// cái đấy mà xử lý") — TRƯỚC ĐÂY con số "200" chỉ là GIÁ TRỊ MẶC ĐỊNH do
// FRONTEND tự gửi lên (`pageSize: 200` lặp lại y hệt ở 4 nơi:
// ReportsPage.jsx/DashboardTile.jsx/RealtimeReportTile.jsx/
// Top5ChartTile.jsx) + `routes/reports.js` tự fallback 200 nếu thiếu — về
// mặt kỹ thuật KHÔNG CÓ GÌ chặn 1 nơi gọi khác tự gửi `pageSize` khác đi
// (lên tới 1000), và applyDisplayCap() bên dưới vẫn TIN tưởng nguyên giá
// trị đó. Từ bản này: applyDisplayCap() LUÔN cắt đúng
// REPORT_WEB_DISPLAY_CAP dòng, HOÀN TOÀN BỎ QUA `pagination.pageSize` của
// nơi gọi — "quy tắc 200 dòng" giờ là 1 HẰNG SỐ DUY NHẤT ở ĐÚNG 1 NƠI,
// không ai cần "tham chiếu đúng" số này nữa (chỉ cần truyền đúng
// `pagination.capForDisplay = true`, số dòng cắt do CHÍNH applyDisplayCap()
// quyết định, không phải nơi gọi). `pagination.pageSize` ở routes/reports.js
// VẪN giữ nguyên (dùng cho SourceType 'apiReport' phân trang THẬT kiểu
// khác, xem lib/reportEngine.js/lib/apiReportClient.js — KHÔNG liên quan
// cơ chế cắt hiển thị này).
const REPORT_WEB_DISPLAY_CAP = 200;
// Trần an toàn DUY NHẤT cho số dòng 1 báo cáo tải/xuất (tránh tràn bộ nhớ server).
// Runner bị cắt ở trần này PHẢI trả `rowLimit` để tiêu đề file/email ghi rõ
// (xem lib/reportTitleDate.js:resolveReportHeading()).
// Bản 16.4 nâng từ 200.000 lên 500.000 theo yêu cầu người dùng (báo cáo nhiều dòng phải lấy đủ). Báo cáo đọc thẳng CSDL không dùng trần này khi xuất Excel,
// xem lib/largeExport.js.
const REPORT_ROW_SAFETY_CAP = 500000;

// Câu nhắc khi web chỉ hiện một phần (bản 16.4). Mọi nơi cắt dòng PHẢI dùng hàm này: lib/webRows.js nhận ra câu này để đưa lên đầu bảng.
const vnNumber = (n) => Number(n).toLocaleString('vi-VN');
const ROW_CAP_PREFIX = 'Đang hiện ';
const isRowCapWarning = (text) => typeof text === 'string' && text.startsWith(ROW_CAP_PREFIX);
function rowCapWarning(shown, total, label = 'dòng', note = '') {
  const tong = total === null ? 'báo cáo có thể còn nhiều dòng chưa hiện' : `báo cáo có tổng ${vnNumber(total)} ${label}${note}`;
  return `${ROW_CAP_PREFIX}${vnNumber(shown)} ${label} đầu, ${tong}. Bấm "Xuất Excel" để lấy đủ.`;
}

// applyDisplayCap (bản 11.30, theo yêu cầu người dùng — audit hiệu năng báo
// cáo: "những cái báo cáo mà dài ấy, thì hiển thị tối đa trên trang chỉ 100
// đến 200 dòng... còn khi xuất ra Excel thì sẽ xuất trọn gọn") — DÙNG CHUNG
// cho MỌI runner PHẲNG (không có dòng `__isSectionHeader`/`__isSubtotal`,
// xem ghi chú "AN TOÀN để cắt đơn giản" ở audit-hieu-nang-bao-cao.md) muốn
// áp dụng đúng mẫu đã chứng minh đúng ở lib/purchaseOrderRunner.js (tính đủ
// & đúng TRƯỚC, chỉ cắt mảng CUỐI CÙNG, CHỈ khi `pagination.capForDisplay`
// = true — cờ này CHỈ `/run` gắn, xem routes/reports.js — /export/
// jobs/reportEmailScheduler.js/lib/anomalyAlertRunner.js/routes/dashboards.js
// đều KHÔNG gắn nên luôn nhận đủ dữ liệu, không đổi hành vi).
//
// KHÔNG dùng hàm này cho báo cáo CÓ NHÓM/dòng Tổng (`__isSectionHeader`/
// `__isSubtotal`/`__isGrandTotal`) — cắt kiểu `slice()` đơn giản sẽ cắt đứt
// giữa nhóm, mất dòng Tổng cộng (xem mục A.3 "phuong-an-xu-ly-hieu-nang-bao-cao.md")
// — báo cáo có nhóm cần thiết kế riêng, chưa làm ở bản này.
//
// BẮT BUỘC (bản mới, 19/12/2026) — MỌI báo cáo "PHẲNG" (không có dòng
// `__isSectionHeader`/`__isSubtotal`) tạo MỚI từ nay về sau PHẢI gọi hàm
// này (hoặc đúng cơ chế cắt tương đương cho báo cáo CÓ NHÓM) ở bước cuối
// cùng trước khi trả `rows` về cho route `/run` — xem CLAUDE.md mục "Mọi
// báo cáo PHẲNG PHẢI giới hạn hiển thị 200 dòng trên web".
function applyDisplayCap(rows, pagination, { entityLabel = 'dòng' } = {}) {
  const warnings = [];
  if (!pagination || !pagination.capForDisplay || rows.length <= REPORT_WEB_DISPLAY_CAP) {
    return { rows, warnings };
  }
  const page = Math.max(1, pagination.page || 1);
  const start = (page - 1) * REPORT_WEB_DISPLAY_CAP;
  const capped = rows.slice(start, start + REPORT_WEB_DISPLAY_CAP);
  warnings.push(rowCapWarning(capped.length, rows.length, entityLabel));
  return { rows: capped, warnings };
}

// sumNumericField (bản 12.11, rút ra từ 3 bản copy y hệt lặp lại ở
// lib/brgPostDetailRunner.js/lib/phuHangCoreRunner.js lúc thêm dòng "Tổng
// cộng" cho các báo cáo runner riêng — DÙNG CHUNG thay vì định nghĩa lại
// `const sumKey = (key) => rows.reduce(...)` mỗi nơi). Bỏ qua giá trị
// không phải số (null/undefined/chuỗi) — coi như 0, KHÔNG làm NaN lan ra
// cả dòng Tổng cộng.
function sumNumericField(rows, key) {
  return (rows || []).reduce((sum, r) => sum + (typeof r[key] === 'number' ? r[key] : 0), 0);
}

// Bảng màu khối thẻ tổng — DÙNG CHUNG cho PDF/Excel/email (web mirror lại
// đúng các mã HEX này trong rp-user/src/lib/reportGroupColors.js, giống
// cách GROUP_COLORS_CORPORATE đã mirror — xem chú thích ở đó). Tông navy/
// vàng đồng "kiểu báo cáo tài chính quốc tế", tách biệt hẳn bảng màu
// GROUP_COLORS (xanh lá/cam đất/vàng gold/tím) của BẢNG CHI TIẾT bên dưới
// — cố ý KHÁC nhau để khối thẻ "nổi" lên trên, không lẫn vào bảng.
const SUMMARY_CARD_COLORS = {
  heroBg: '0B1F3A', heroLabel: 'C9D6E0', heroTarget: 'AEBDD1',
  lightBorder: 'E3E7EE', navyInk: '0B1F3A', inkSoft: '5B6472',
  up: '1B7A4A', upBg: 'E5F5EC', down: 'B3261E', downBg: 'FDECEA',
  warnBg: 'FDF3E2', warnInk: '8A5A06'
};

// Tên cột khai cứng "Cùng kỳ năm 2025" trong định nghĩa báo cáo: đổi sang năm của số đang xem (bản 14.97). Nơi chưa biết ngày xem thì truyền 'trước'.
const labelWithLastYear = (label, year) => (typeof label === 'string' ? label.replace(/Cùng kỳ năm \d{4}$/, `Cùng kỳ năm ${year}`) : label);

module.exports = {
  labelWithLastYear,
  GROUP_COLORS, SUBTOTAL_COLOR, GRAND_TOTAL_COLOR, ZEBRA_COLOR,
  GROUP_COLORS_CORPORATE, SUBTOTAL_COLOR_CORPORATE, GRAND_TOTAL_COLOR_CORPORATE, ZEBRA_COLOR_CORPORATE,
  resolveGroupColor, resolveRowFillColor, resolveStandaloneColumnColor, resolveStandaloneColumnFontColor, computeZebraFlags,
  computeSttValues, assignSttIfPresent, formatCellText, filterColumns, filterGroups,
  computeSummaryCards, SUMMARY_CARD_COLORS, applyDisplayCap, sumNumericField, REPORT_WEB_DISPLAY_CAP, REPORT_ROW_SAFETY_CAP,
  rowCapWarning, isRowCapWarning, vnNumber, asDateOnly
};
