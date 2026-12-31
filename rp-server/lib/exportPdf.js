// lib/exportPdf.js — Xuất PDF. definition.columnGroups có khai (xem chú
// thích đầu lib/compositeReportRunner.js) thì vẽ ĐÚNG khuôn báo cáo cũ:
// trang ngang (nhiều cột), tiêu đề gộp 2 dòng theo màu từng nhóm, kẻ khung
// từng ô, tô nền dòng "Tổng cộng" — lặp lại đúng header ở mỗi trang mới.
// Không khai columnGroups thì rơi về bảng phẳng trang dọc như trước (không
// đổi hành vi báo cáo cũ).
//
// definition.compactSinglePage === true (bản 8.18 — MỚI, CHỈ 4 báo cáo
// doanh thu LDTD/HCRC gốc + Thành viên khai cờ này, xem
// rp-server/scripts/seedLdtdHcrcReports.js) — khác HẲN 2 nhánh trên: khổ
// trang DỌC A4 CỐ ĐỊNH (không mở rộng theo nội dung như nhánh mặc định),
// TỰ ĐỘNG dò cỡ chữ nhỏ dần (8pt xuống tới sàn 4pt) cho tới khi TOÀN BỘ
// bảng (mọi cột + mọi dòng) vừa đúng 1 trang — đúng yêu cầu người dùng
// "xoay dọc và chữ nhỏ để đúng 1 trang" theo file mẫu tham khảo (PDF thật
// khổ A4 dọc, MediaBox 596x842, đã đối chiếu). Số chi nhánh/dòng có thể
// tăng theo thời gian (vd thêm cửa hàng Thành viên) — không có cỡ chữ cố
// định nào đúng mãi, nên DÒ ĐỘNG mỗi lần xuất thay vì hằng số cứng. Nếu dò
// tới sàn 4pt vẫn không đủ (quá nhiều dòng để nhồi 1 trang thật sự), CHẤP
// NHẬN tràn sang trang 2 (an toàn hơn chữ nhỏ tới mức không đọc được) —
// cơ chế tự ngắt trang overflow-guard vẫn hoạt động bình thường.
//
// Font: StandardFonts (Helvetica) của pdf-lib chỉ mã hoá được bảng WinAnsi —
// KHÔNG có dấu tiếng Việt (ị/ẩ/ệ/ư/ơ...). Toàn bộ dữ liệu thật (tiêu đề báo
// cáo, tên siêu thị, ngành hàng...) đều có dấu, nên trước đây drawText() với
// StandardFonts NÉM LỖI NGAY ("WinAnsi cannot encode...") — xuất PDF gần như
// LUÔN lỗi 500, và lịch gửi email ExportFormat='pdf' (jobs/reportEmailScheduler.js)
// thất bại vĩnh viễn mỗi lần chạy. Nhúng font Unicode đầy đủ (qua
// @pdf-lib/fontkit) thay cho font chuẩn.
//
// Bản 9.69 (theo yêu cầu người dùng — "phông này hơi xấu... tham khảo
// phông chữ báo cáo quốc tế chuyên nghiệp hơn", demo 4 lựa chọn qua
// Artifact, người dùng chọn Inter) — ĐỔI từ Noto Sans Vietnamese sang
// Inter (gói `@openfonts/inter_vietnamese`, CÙNG CÁCH tự lưu trữ với gói
// Noto Sans cũ — chỉ đổi tên gói/file, không đổi cơ chế nạp/nhúng) — ĐỒNG
// BỘ với web (rp-user/src/main.jsx) và Excel (lib/exportExcel.js). Đã kiểm
// tra font này mã hoá đủ CẢ chữ ASCII thường LẪN dấu thanh tiếng Việt
// (không chỉ riêng ký tự có dấu) trước khi đổi.
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');
const fs = require('fs');
const path = require('path');
const {
  resolveGroupColor, resolveRowFillColor, resolveStandaloneColumnColor, resolveStandaloneColumnFontColor, computeZebraFlags, computeSttValues, formatCellText,
  ZEBRA_COLOR, GROUP_COLORS_CORPORATE, SUBTOTAL_COLOR_CORPORATE, GRAND_TOTAL_COLOR_CORPORATE, ZEBRA_COLOR_CORPORATE,
  computeSummaryCards, SUMMARY_CARD_COLORS
} = require('./reportCellFormat');

const FONT_DIR = path.join(__dirname, '..', 'node_modules', '@openfonts', 'inter_vietnamese', 'files');

// Nạp LAZY (trong hàm, không phải ở scope module) + cache lại sau lần đầu —
// trước đây fs.readFileSync() chạy ngay lúc require() (module này được
// require ở top-level bởi routes/reports.js VÀ jobs/reportEmailScheduler.js,
// cả 2 đều nạp lúc server.js khởi động, không lazy). Thiếu file font (deploy
// sai/thiếu nested node_modules) trước đây làm SẬP CẢ TIẾN TRÌNH ngay lúc
// khởi động — không đăng nhập được, không route nào chạy được, dù lỗi chỉ
// thật sự liên quan tới đúng 1 tính năng (xuất PDF). Giờ lỗi chỉ nổ ra ĐÚNG
// lúc gọi exportPdf() thật, kèm thông báo rõ ràng, các tính năng khác không
// bị ảnh hưởng.
let fontBytesCache = null;
function loadFontBytes() {
  if (fontBytesCache) return fontBytesCache;
  try {
    fontBytesCache = {
      regular: fs.readFileSync(path.join(FONT_DIR, 'inter-vietnamese-400.woff')),
      // medium (500) — bản 10.22, theo yêu cầu người dùng ("làm chữ nét
      // hơn lên") cho PDF 2 báo cáo "(Thành viên)" (bảng màu cũ, xem
      // `legacyPdfColors` ở scripts/seedLdtdHcrcReports.js) — chữ dữ liệu
      // thường (không phải dòng Tổng cộng, vốn đã in đậm) đổi từ regular
      // sang medium, đậm nhẹ hơn chút cho rõ, KHÔNG đậm bằng bold (giữ
      // phân biệt rõ dòng Tổng cộng với dòng thường) — cùng tinh thần bản
      // 8.96 đã làm cho bảng web (`.data-table--grouped td { font-weight:
      // 500 }`).
      medium: fs.readFileSync(path.join(FONT_DIR, 'inter-vietnamese-500.woff')),
      bold: fs.readFileSync(path.join(FONT_DIR, 'inter-vietnamese-700.woff'))
    };
  } catch (err) {
    throw new Error(`Không nạp được font tiếng Việt cho xuất PDF (thiếu gói @openfonts/inter_vietnamese — kiểm tra lại "npm install" đã chạy đủ chưa): ${err.message}`);
  }
  return fontBytesCache;
}

const DEFAULT_MARGIN = 30;
const DEFAULT_ROW_HEIGHT = 16;
const DEFAULT_HEADER_ROW_HEIGHT = 24;
const COMPACT_PAGE_SIZE = [595.28, 841.89]; // A4 dọc CỐ ĐỊNH — đối chiếu đúng MediaBox file mẫu người dùng gửi
const COMPACT_MARGIN = 20;
const COMPACT_TITLE_SIZE = 11;
const COMPACT_MIN_FONT_SIZE = 4; // sàn — dưới mức này coi như không đọc được nữa, chấp nhận tràn trang
const COMPACT_MIN_COL_WIDTH_PT = 14;

// Khối "thẻ tổng doanh thu" (bản 10.21) — xem chú thích đầy đủ ở
// lib/reportCellFormat.js:computeSummaryCards(). CHỈ vẽ khi
// definition.summaryCards?.pdf === true (2 báo cáo GỐC — HCRC/LDTD, xem
// scripts/seedLdtdHcrcReports.js; 2 báo cáo "(Thành viên)" giữ PDF cũ,
// không vẽ khối này). Chiều cao CỐ ĐỊNH (không co theo cỡ chữ bảng dò được
// bên dưới — khối thẻ cần đủ to để đọc được dù bảng chi tiết phải co rất
// nhỏ) — TRỪ THẲNG vào usableHeight trước khi dò cỡ chữ bảng compactSinglePage
// (xem nhánh `if (compact)` trong exportPdf()), đảm bảo vẫn vừa 1 trang.
const CARDS_LABEL_SIZE = 7;
const CARDS_VALUE_SIZE = 15;
const CARDS_META_SIZE = 7;
const CARDS_LAIGOP_SIZE = 7;
// 4 offset CỐ ĐỊNH (đo từ MÉP TRÊN mỗi thẻ xuống baseline từng dòng chữ) —
// khoảng cách đã tính đủ dư để KHÔNG chồng chữ giữa các dòng (đã verify
// bằng render thật + nhìn ảnh, không phải ước lượng — xem
// /tmp/.../test-10.21). CARDS_LAIGOP_BASELINE_OFFSET (bản 10.45, "thêm tỷ
// lệ lãi gộp và lãi gộp") — dòng MỚI, cách đều dòng Chỉ tiêu đúng 14pt
// (giống khoảng cách giữa các dòng trước đó).
const CARDS_LABEL_BASELINE_OFFSET = 14;
const CARDS_VALUE_BASELINE_OFFSET = 32;
const CARDS_META_BASELINE_OFFSET = 48;
// CARDS_META2_BASELINE_OFFSET (bản 10.69, SỬA LỖI THẬT — người dùng báo
// "PDF 4 báo cáo doanh thu bị mất chữ") — TÁCH phần "cùng kỳ" ra DÒNG
// RIÊNG thay vì nhồi chung 1 dòng với "Chi tiêu: ... · X% chỉ tiêu" như
// trước. 2 nguyên nhân ĐỘC LẬP gộp lại gây đúng hiện tượng người dùng thấy
// (đối chiếu bằng cách nhúng thật font Inter Vietnamese qua fontkit rồi
// render thử — xem /tmp/test-arrow.pdf lúc điều tra):
//   1. Ký tự "▲"/"▼" KHÔNG có trong bộ glyph của font Inter Vietnamese
//      (`font.glyphForCodePoint()` trả glyphId=0 — .notdef) — PDF vẽ ra 1
//      khối gạch sọc ("tổu"/tofu glyph) thay vì mũi tên, ĐÚNG hình người
//      dùng chụp gửi. Đổi hẳn sang CHỮ "Tăng"/"Giảm" (font đã xác nhận mã
//      hoá đủ bảng chữ Việt thường, xem chú thích đầu file) — bỏ hẳn ký tự
//      mũi tên, không chỉ riêng ở PDF (đồng nhất với DashboardPage.jsx đã
//      đổi "Lên"/"Xuống" thay ▲▼ vì "rõ nghĩa hơn").
//   2. Dòng gộp "Chi tiêu: 2.119.492.874 đ · 93% chỉ tiêu · ▲ 5% cùng kỳ"
//      QUÁ DÀI so với bề rộng thẻ MART/MINIMART (hẹp hơn thẻ Tổng) —
//      fitText() tự cắt bớt kèm "…" ở BẤT KỲ ĐÂU vừa đủ, cắt ngay giữa từ
//      ("cùn…") — không phải lỗi hiển thị, chỉ là KHÔNG ĐỦ CHỖ 1 dòng. Tách
//      "cùng kỳ" ra dòng riêng (đã đo bằng font thật — cả 2 dòng đều THỪA
//      chỗ dù số liệu lớn tới hàng tỷ, xem chú thích ở drawSummaryCards()).
const CARDS_META2_BASELINE_OFFSET = 59;
const CARDS_LAIGOP_BASELINE_OFFSET = 73; // lùi xuống 11pt (62->73) nhường chỗ dòng "cùng kỳ" mới
const CARDS_CONTENT_HEIGHT = 82; // chiều cao Ô thẻ — ĐỦ chứa dòng Lãi gộp (offset 73) + đệm đáy
const CARDS_BLOCK_HEIGHT = CARDS_CONTENT_HEIGHT + 10; // + khoảng cách dưới trước tiêu đề bảng
const CARDS_GAP = 8; // khoảng cách ngang giữa các thẻ

function hexToRgb01(hex6) {
  return rgb(
    parseInt(hex6.slice(0, 2), 16) / 255,
    parseInt(hex6.slice(2, 4), 16) / 255,
    parseInt(hex6.slice(4, 6), 16) / 255
  );
}
// Viền — bản 8.58 dùng viền nhạt "mỏng, chuyên nghiệp hơn" cho MỌI báo
// cáo (kể cả không có columnGroups). Bản 8.98 (theo yêu cầu người dùng —
// "đóng khung màu đen như bản mẫu") ĐỔI viền ĐEN nhưng CHỈ cho báo cáo CÓ
// columnGroups — exportPdf() bên dưới chọn lại biến BORDER_RGB cục bộ
// (che biến module này) theo `hasGroups`, báo cáo phẳng khác GIỮ NGUYÊN
// viền nhạt cũ, không đổi.
const BORDER_RGB_LIGHT = rgb(0xD9 / 255, 0xDE / 255, 0xE2 / 255);
const BORDER_RGB_BLACK = rgb(0, 0, 0);

// definition.columns = [{key, label, format?, width?}] — xem
// lib/reportEngine.js:describeColumns(). definition.columnGroups (TUỲ
// CHỌN) — xem chú thích đầu file lib/compositeReportRunner.js.
// Bảng màu PDF (bản 9.42, theo yêu cầu người dùng — "chuyển hết báo cáo
// mua hàng/vận hành/báo cáo tự do/báo cáo kinh doanh sang màu bản 9.40,
// CHỈ 4 báo cáo doanh thu cuối ngày LDTD/HCRC (gốc + Thành viên) giữ PDF
// cũ tới khi xác nhận đổi"): MẶC ĐỊNH dùng bảng CORPORATE (khớp Excel/web
// đã đổi từ bản 9.40) — `definition.legacyPdfColors === true` (CHỈ khai ở
// buildDefinition() của 4 báo cáo trên, xem
// rp-server/scripts/seedLdtdHcrcReports.js) mới rơi về bảng GỐC. Excel/web
// KHÔNG đọc cờ này (đã chuyển hẳn từ bản 9.40, không có khái niệm "giữ
// cũ" ở 2 kênh đó nữa).
// Dàn chữ (font.layout) chiếm gần hết thời gian xuất PDF, mà 1 ô cần dàn 3-4 lần
// (đo độ rộng, căn lề, vẽ) và nhiều ô trùng chữ -> nhớ lại kết quả theo chuỗi.
const LAYOUT_CACHE_MAX = 50000;
function memoizeLayout(pdfFont) {
  const fontkitFont = pdfFont.embedder.font;
  const layout = fontkitFont.layout.bind(fontkitFont);
  const cache = new Map();
  fontkitFont.layout = (text, ...rest) => {
    let run = cache.get(text);
    if (!run) {
      run = layout(text, ...rest);
      if (cache.size >= LAYOUT_CACHE_MAX) cache.clear();
      cache.set(text, run);
    }
    return run;
  };
}

async function exportPdf(definition, rows) {
  const useLegacyColors = definition.legacyPdfColors === true;
  const pdfGroupColorPalette = useLegacyColors ? undefined : GROUP_COLORS_CORPORATE;
  const pdfSubtotalColor = useLegacyColors ? undefined : SUBTOTAL_COLOR_CORPORATE;
  const pdfGrandTotalColor = useLegacyColors ? undefined : GRAND_TOTAL_COLOR_CORPORATE;
  const pdfZebraColor = useLegacyColors ? ZEBRA_COLOR : ZEBRA_COLOR_CORPORATE;
  // Nền header báo cáo PHẲNG (không columnGroups) — xem chú thích đầy đủ ở
  // drawHeader() bên dưới. LUÔN dùng bảng CORPORATE (không qua
  // useLegacyColors) — nhánh phẳng không áp dụng cho 4 báo cáo LDTD/HCRC.
  const flatHeaderFill = resolveGroupColor('green', GROUP_COLORS_CORPORATE);
  const { regular: regularBytes, medium: mediumBytes, bold: boldBytes } = loadFontBytes();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  const font = await pdfDoc.embedFont(regularBytes, { subset: true });
  const mediumFont = await pdfDoc.embedFont(mediumBytes, { subset: true });
  const boldFont = await pdfDoc.embedFont(boldBytes, { subset: true });
  [font, mediumFont, boldFont].forEach(memoizeLayout);

  const columns = definition.columns;
  const groups = definition.columnGroups || [];
  const hasGroups = groups.length > 0;
  const compact = !!definition.compactSinglePage;
  // summaryCardsData (bản 10.21) — CHỈ tính khi definition.summaryCards?.pdf
  // === true (xem chú thích CARDS_BLOCK_HEIGHT ở trên) — null ở 2 báo cáo
  // "(Thành viên)" (chưa khai cờ `pdf`) VÀ mọi báo cáo khác không khai
  // summaryCards -> cardsBlockHeight = 0, KHÔNG đổi hành vi/bố cục cũ.
  const summaryCardsData = (compact && definition.summaryCards?.pdf === true) ? computeSummaryCards(definition, rows) : null;
  const cardsBlockHeight = summaryCardsData ? CARDS_BLOCK_HEIGHT : 0;
  // columnSuperGroups (bản 9.73) CHƯA được nhánh `compact` phía dưới tính
  // vào headerBlockHeight (giả định CỐ ĐỊNH 2 dòng tiêu đề) — báo cáo nào
  // bật CẢ 2 cờ cùng lúc sẽ lệch chiều cao header (chữ dữ liệu có thể đè
  // lên header). Chưa báo cáo nào thật sự cần kết hợp cả 2 (ngành hàng
  // dùng columnSuperGroups KHÔNG bật compactSinglePage) — chặn SỚM, rõ
  // ràng thay vì để vỡ layout âm thầm nếu sau này ai đó lỡ bật cả 2.
  if (compact && (definition.columnSuperGroups || []).length) {
    throw new Error('exportPdf: compactSinglePage + columnSuperGroups chưa hỗ trợ đồng thời — bỏ bớt 1 trong 2 cờ, hoặc sửa neededHeaderRowHeight()/headerBlockHeight trong nhánh compact để tính đủ 3 dòng tiêu đề trước khi dùng chung.');
  }
  // Che BORDER_RGB_LIGHT ở scope module (xem chú thích 2 hằng số đó phía
  // trên) — mọi hàm lồng bên trong exportPdf() (drawGridRect...) tham
  // chiếu đúng biến cục bộ này theo closure.
  const BORDER_RGB = hasGroups ? BORDER_RGB_BLACK : BORDER_RGB_LIGHT;

  const sttValues = computeSttValues(rows);
  const sttColIdx = columns.findIndex(c => c.key === 'stt');

  // Bọc dòng theo từ (word-wrap) — ĐỊNH NGHĨA SỚM (trước đây nằm cuối file,
  // chỉ dùng lúc VẼ) vì nhánh compact bên dưới cần MÔ PHỎNG số dòng thật sự
  // của tiêu đề (vd "Cùng kỳ năm 2025" bọc mấy dòng ở cỡ chữ/bề rộng cột rất
  // nhỏ) để tính ĐÚNG chiều cao hàng tiêu đề cần thiết — không đoán bằng
  // công thức cố định (từng gây chồng chữ lên dòng dữ liệu bên dưới khi cỡ
  // chữ quá nhỏ mà công thức cũ đoán thiếu).
  function wrapLines(text, f, size, maxWidth) {
    const words = String(text ?? '').split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const attempt = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(attempt, size) <= maxWidth || !cur) {
        cur = attempt;
      } else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // Đo bề rộng CẦN THIẾT của 1 cột ở 1 cỡ chữ + 1 TỔNG đệm (2 bên CỘNG lại)
  // cho trước — đo bằng boldFont (dòng Tổng cộng in đậm) để không đo THIẾU,
  // chữ đậm luôn rộng hơn hoặc bằng chữ thường cùng size. `totalPad` PHẢI
  // KHỚP ĐÚNG (hoặc lớn hơn 1 chút để an toàn) tổng đệm bị TRỪ lúc VẼ THẬT
  // (drawCellText: `cw - padding*2`) — trước đây 2 nơi tính đệm khác công
  // thức nhau, đo THỪA lúc đo nhưng lúc vẽ lại trừ đệm NHIỀU HƠN, khiến chữ
  // vừa đủ theo phép đo vẫn bị cắt "…" khi vẽ thật (đã phát hiện qua render
  // thử — HẦU HẾT ô số bị cắt dù cột đã "đủ rộng" theo tính toán).
  function measureCellWidthAtSize(col, i, cellFontSize, totalPad, minColWidth) {
    let maxTextWidth = 0;
    for (let r = 0; r < rows.length; r++) {
      const raw = i === sttColIdx ? sttValues[r] : rows[r][col.key];
      const text = String(formatCellText(raw, col) ?? '');
      const w = boldFont.widthOfTextAtSize(text.slice(0, 60), cellFontSize);
      if (w > maxTextWidth) maxTextWidth = w;
    }
    // Sàn theo TỪ dài nhất trong nhãn cột — header tự xuống dòng (wrapLines)
    // nên không cần vừa NGUYÊN nhãn trên 1 dòng, nhưng vẫn cần đủ rộng để
    // không cắt ngang GIỮA 1 từ.
    const headerFontSize = Math.max(4, cellFontSize - 1);
    const headerWords = String(col.label || '').split(' ');
    const headerWordWidth = Math.max(0, ...headerWords.map(w => boldFont.widthOfTextAtSize(w, headerFontSize)));
    return Math.max(minColWidth, maxTextWidth + totalPad, headerWordWidth + 6);
  }

  let PAGE_SIZE, MARGIN, ROW_HEIGHT, HEADER_ROW_HEIGHT, CELL_FONT_SIZE, TITLE_SIZE, colWidths, CELL_SIDE_PAD;
  let HEADER_GROUP_FONT_SIZE, HEADER_SUBCOL_FONT_SIZE, HEADER_FLAT_FONT_SIZE;

  if (compact) {
    // DÒ cỡ chữ giảm dần (8pt -> sàn COMPACT_MIN_FONT_SIZE, bước 0.25) cho
    // tới khi TOÀN BỘ bảng (bề rộng mọi cột CỘNG lại, VÀ chiều cao tiêu đề +
    // header + mọi dòng dữ liệu — chiều cao header MÔ PHỎNG wrap THẬT, xem
    // neededHeaderHeight()) vừa đúng khổ A4 dọc CỐ ĐỊNH — khác nhánh mặc
    // định bên dưới (nội dung rộng hơn khổ mặc định thì MỞ RỘNG khổ trang),
    // ở đây khổ trang KHÔNG BAO GIỜ đổi, chỉ cỡ chữ tự co lại.
    PAGE_SIZE = COMPACT_PAGE_SIZE;
    MARGIN = COMPACT_MARGIN;
    TITLE_SIZE = COMPACT_TITLE_SIZE;
    const usableWidth = PAGE_SIZE[0] - MARGIN * 2;
    const usableHeight = PAGE_SIZE[1] - MARGIN * 2;
    const titleBlockHeight = TITLE_SIZE * 1.6;

    // Chiều cao 1 hàng tiêu đề CẦN THIẾT — lấy MAX số dòng thật (mô phỏng
    // wrapLines, khớp đúng width mỗi cột/nhóm sẽ dùng lúc vẽ) trong TỪNG
    // nhãn, nhân lineGap (PHẢI khớp đúng lineGap trong drawWrappedCenteredText
    // — nhánh `compact` này CHỈ chạy cho báo cáo CÓ columnGroups, nên luôn
    // đúng số cộng thêm +4 của nhánh hasGroups ở đó, bản 8.98 — "chữ ở giữa
    // hai dòng cách ra chút nữa cho rõ").
    function neededHeaderRowHeight(labelWidthPairs, fontSize) {
      let maxLines = 1;
      for (const [label, w] of labelWidthPairs) {
        const lines = wrapLines(label, boldFont, fontSize, Math.max(4, w - 4)).length;
        if (lines > maxLines) maxLines = lines;
      }
      return maxLines * (fontSize + 4) + 4;
    }

    let found = null;
    for (let size = 8; size >= COMPACT_MIN_FONT_SIZE; size -= 0.25) {
      const sidePad = Math.max(1.5, size * 0.3);
      const widths = columns.map((col, i) => measureCellWidthAtSize(col, i, size, sidePad * 2 + 0.5, COMPACT_MIN_COL_WIDTH_PT));
      const totalWidth = widths.reduce((a, b) => a + b, 0);
      if (totalWidth > usableWidth) continue;

      const groupFontSize = Math.max(4.5, size + 1.5);
      const subColFontSize = Math.max(4, size);
      const flatFontSize = Math.max(4, size);

      let headerBlockHeight;
      if (hasGroups) {
        const colIndexByKey = new Map(columns.map((c, i) => [c.key, i]));
        const groupPairs = groups.map(g => {
          const idxs = (g.keys || []).map(k => colIndexByKey.get(k)).filter(v => v !== undefined);
          const spanW = idxs.reduce((sum, i) => sum + widths[i], 0);
          return [g.label, spanW || 40];
        });
        const subColPairs = columns.map((col, i) => [col.label, widths[i]]);
        const row1H = neededHeaderRowHeight(groupPairs, groupFontSize);
        const row2H = neededHeaderRowHeight(subColPairs, subColFontSize);
        headerBlockHeight = Math.max(row1H, row2H) * 2; // drawHeader() dùng CHUNG 1 chiều cao cho cả 2 hàng
      } else {
        const flatPairs = columns.map((col, i) => [col.label, widths[i]]);
        headerBlockHeight = neededHeaderRowHeight(flatPairs, flatFontSize);
      }

      // SỬA bản 8.99 (theo yêu cầu người dùng — "dãn dòng như vậy chưa ổn,
      // dãn dòng nhiều lên") — tăng từ size+4 lên size+12 (thử nhiều mức,
      // đo thật bằng script — xem /tmp/.../test-8.99/gen-real.js — với
      // đúng dữ liệu thật 36 dòng/17 cột người dùng gửi, mức +12 là NGƯỠNG
      // CAO NHẤT vẫn giữ nguyên cỡ chữ 7pt đã dò được ở +6 cũ — tức khoảng
      // cách dòng tăng gấp đôi HOÀN TOÀN MIỄN PHÍ, không đánh đổi cỡ chữ;
      // vượt quá mức này (vd +14) mới bắt đầu phải thu nhỏ chữ đáng kể để
      // còn vừa 1 trang. Báo cáo khác (ít/nhiều dòng hơn) ngưỡng này có thể
      // khác — đây là kết quả đo THỰC TẾ cho đúng báo cáo 36 dòng, không
      // phải ước lượng.
      // SỬA bản 9.01 (theo yêu cầu người dùng xem demo +12 — "dãn hơi
      // nhiều, co vào xíu thôi") — lùi về +10, vẫn trong ngưỡng đo được ở
      // trên (chữ vẫn giữ nguyên 7pt từ +6 tới +12), chỉ bớt khoảng cách dư
      // so với +12.
      const rowH = Math.max(6, size + 10);
      const neededHeight = titleBlockHeight + cardsBlockHeight + headerBlockHeight + rowH * rows.length;
      if (neededHeight > usableHeight) continue;

      found = { size, widths, sidePad, rowH, headerRowH: headerBlockHeight / (hasGroups ? 2 : 1), groupFontSize, subColFontSize, flatFontSize };
      break;
    }
    if (!found) {
      // Quá nhiều dòng để nhồi 1 trang thật sự dù đã ở sàn cỡ chữ — dùng
      // sàn, chấp nhận tràn trang (overflow-guard trong vòng lặp vẽ dòng
      // bên dưới vẫn hoạt động bình thường, tự ngắt trang mới khi cần).
      const size = COMPACT_MIN_FONT_SIZE;
      const sidePad = Math.max(1.5, size * 0.3);
      const widths = columns.map((col, i) => measureCellWidthAtSize(col, i, size, sidePad * 2 + 0.5, COMPACT_MIN_COL_WIDTH_PT));
      found = {
        size, widths, sidePad,
        rowH: Math.max(6, size + 12),
        headerRowH: Math.max(10, size + 6),
        groupFontSize: Math.max(4.5, size + 1.5), subColFontSize: Math.max(4, size), flatFontSize: Math.max(4, size)
      };
    }
    CELL_FONT_SIZE = found.size;
    colWidths = found.widths;
    CELL_SIDE_PAD = found.sidePad;
    ROW_HEIGHT = found.rowH;
    HEADER_ROW_HEIGHT = found.headerRowH;
    HEADER_GROUP_FONT_SIZE = found.groupFontSize;
    HEADER_SUBCOL_FONT_SIZE = found.subColFontSize;
    HEADER_FLAT_FONT_SIZE = found.flatFontSize;
  } else {
    // ===== Nhánh MẶC ĐỊNH — HÀNH VI GIỮ NGUYÊN NHƯ TRƯỚC BẢN 8.18 =====
    MARGIN = DEFAULT_MARGIN;
    ROW_HEIGHT = DEFAULT_ROW_HEIGHT;
    HEADER_ROW_HEIGHT = DEFAULT_HEADER_ROW_HEIGHT;
    TITLE_SIZE = 13;
    CELL_FONT_SIZE = 8;
    HEADER_GROUP_FONT_SIZE = 9;
    HEADER_SUBCOL_FONT_SIZE = 6.5;
    HEADER_FLAT_FONT_SIZE = 7;

    // Auto-fit THẬT theo nội dung (giống lib/exportExcel.js:estimateDisplayLength)
    // — TRƯỚC ĐÂY bề rộng cột chia theo trọng số CỐ ĐỊNH (definition.columns[].width)
    // trên khổ trang A4 ngang CỐ ĐỊNH, chữ/số DÀI hơn phần chia bị CẮT kèm "…"
    // (fitText bên dưới) thay vì tự giãn cột — phát hiện qua báo cáo thật có
    // "Thực đạt" nhiều chữ số bị cắt (vd "11,647,64…"). Giờ đo ĐÚNG bề rộng cần
    // thiết của header + TOÀN BỘ dữ liệu từng cột bằng chính font sẽ vẽ (đo
    // trước, vẽ sau) — cột nào cần rộng hơn tự động rộng hơn, không phụ thuộc
    // definition.columns[].width nữa (field này hết tác dụng ở PDF, giữ lại
    // trong DefinitionJson chỉ để không phải sửa mọi báo cáo cũ).
    const CELL_PADDING = 8; // khớp "cw - 6" trong fitText() bên dưới + đệm an toàn
    const MIN_COL_WIDTH_PT = 26;
    const requiredWidths = columns.map((col, i) => measureCellWidthAtSize(col, i, CELL_FONT_SIZE, CELL_PADDING, Math.max(MIN_COL_WIDTH_PT, col.pdfMinWidth || 0))); // pdfMinWidth: nhóm chỉ có vài cột mà tiêu đề nhóm dài
    const totalRequiredWidth = requiredWidths.reduce((a, b) => a + b, 0);

    // Nhiều cột (báo cáo có columnGroups, HOẶC báo cáo phẳng nhưng khai nhiều
    // cột tuỳ chọn — vd 'coreZeroStock' đủ domain tuỳ chọn ra tới 14 cột) thì
    // dùng trang NGANG cho đủ chỗ — báo cáo ít cột giữ trang dọc như trước.
    const BASE_PAGE_SIZE = (hasGroups || columns.length > 6) ? [841.89, 595.28] : [595.28, 841.89];
    const baseUsableWidth = BASE_PAGE_SIZE[0] - MARGIN * 2;

    // Nội dung vừa khổ trang mặc định -> GIÃN ĐỀU cho lấp đầy trang (giữ đúng
    // hình thức cũ, không để khoảng trắng thừa bên phải). Nội dung RỘNG HƠN
    // khổ mặc định -> GIỮ NGUYÊN bề rộng cần thiết và MỞ RỘNG khổ trang theo
    // đúng tổng đó, thà trang rộng hơn A4 còn hơn mất/cắt dữ liệu.
    if (totalRequiredWidth <= baseUsableWidth) {
      const scale = baseUsableWidth / totalRequiredWidth;
      colWidths = requiredWidths.map(w => w * scale);
      PAGE_SIZE = BASE_PAGE_SIZE;
    } else {
      colWidths = requiredWidths;
      PAGE_SIZE = [totalRequiredWidth + MARGIN * 2, BASE_PAGE_SIZE[1]];
    }
  }

  const colX = [];
  let x = MARGIN;
  for (const w of colWidths) { colX.push(x); x += w; }

  let page = pdfDoc.addPage(PAGE_SIZE);
  let y = PAGE_SIZE[1] - MARGIN;

  // Cắt bớt (kèm "…") nếu chữ RỘNG HƠN cột — dữ liệu thật (tên chi nhánh/tên
  // hàng dài) không tự xuống dòng như tiêu đề, trước đây vẽ NGUYÊN chữ bất
  // kể độ rộng cột, tràn đè lên cột kế bên khi báo cáo nhiều cột hẹp (phát
  // hiện lúc demo báo cáo "Core stock = 0", 13-14 cột).
  function fitText(str, f, size, maxWidth) {
    if (f.widthOfTextAtSize(str, size) <= maxWidth) return str;
    const ELLIPSIS = '…';
    let lo = 0, hi = str.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const candidate = str.slice(0, mid) + ELLIPSIS;
      if (f.widthOfTextAtSize(candidate, size) <= maxWidth) lo = mid; else hi = mid - 1;
    }
    return lo > 0 ? str.slice(0, lo) + ELLIPSIS : ELLIPSIS;
  }

  function drawCellText(text, cx, cw, cy, opts = {}) {
    const { bold = false, medium = false, size = CELL_FONT_SIZE, align = 'left', color = rgb(0.1, 0.1, 0.1) } = opts;
    const f = bold ? boldFont : (medium ? mediumFont : font);
    // padding PHẢI khớp đúng totalPad/2 dùng lúc ĐO cột (đo qua CELL_SIDE_PAD
    // ở nhánh compact) — xem chú thích measureCellWidthAtSize() ở trên.
    const padding = compact ? CELL_SIDE_PAD : 3;
    const str = fitText(String(text ?? '').slice(0, 60), f, size, cw - padding * 2);
    const textWidth = f.widthOfTextAtSize(str, size);
    let tx = cx + padding;
    if (align === 'right') tx = cx + cw - textWidth - padding;
    else if (align === 'center') tx = cx + (cw - textWidth) / 2;
    page.drawText(str, { x: tx, y: cy, size, font: f, color });
  }

  // wrapLines() định nghĩa sớm hơn ở đầu hàm (nhánh compact cần dùng để mô
  // phỏng số dòng thật sự lúc dò cỡ chữ) — dùng lại đúng hàm đó ở đây.

  // Vẽ nhãn CÓ THỂ xuống nhiều dòng, canh giữa cả ngang lẫn dọc trong 1 vùng
  // (cx, cw) x (vùng cao availableHeight, đỉnh tại topY).
  function drawWrappedCenteredText(text, cx, cw, topY, availableHeight, opts = {}) {
    const { bold = false, size = 7, color = rgb(0.1, 0.1, 0.1) } = opts;
    const f = bold ? boldFont : font;
    const lines = wrapLines(text, f, size, cw - 4);
    // Bản 8.98 (theo yêu cầu người dùng — "chữ ở giữa hai dòng cách ra
    // chút nữa cho rõ") — dãn thêm khoảng cách giữa các dòng nhãn tiêu đề
    // bị wrap (vd "Tỷ lệ"/"đạt"), CHỈ cho báo cáo CÓ columnGroups (đúng 4
    // báo cáo doanh thu — compactSinglePage CHỈ các báo cáo này bật, xem
    // neededHeaderRowHeight() PHẢI khớp đúng số cộng thêm ở đây).
    const lineGap = size + (hasGroups ? 4 : 2);
    const blockHeight = lines.length * lineGap;
    let ly = topY - (availableHeight - blockHeight) / 2 - size;
    for (const line of lines) {
      const w = f.widthOfTextAtSize(line, size);
      page.drawText(line, { x: cx + (cw - w) / 2, y: ly, size, font: f, color });
      ly -= lineGap;
    }
  }

  function drawGridRect(cx, cy, cw, ch, fillHex) {
    page.drawRectangle({
      x: cx, y: cy, width: cw, height: ch,
      color: fillHex ? hexToRgb01(fillHex) : undefined,
      borderColor: BORDER_RGB, borderWidth: 0.5
    });
  }

  function drawTitle() {
    // Co cỡ chữ nếu quá dài (bản 11.35) — từ bản này, nhiều báo cáo nối
    // thêm periodLabel vào SAU title gốc (vd "... — Tuần này (W): ... ·
    // Tuần trước (W-1): ...", xem routes/reports.js), có thể dài hơn hẳn
    // title cũ — không co thì chữ tràn ra ngoài lề trang PDF.
    const usableWidth = PAGE_SIZE[0] - MARGIN * 2;
    let size = TITLE_SIZE;
    let textWidth = boldFont.widthOfTextAtSize(definition.title, size);
    const MIN_TITLE_SIZE = 7;
    while (textWidth > usableWidth && size > MIN_TITLE_SIZE) {
      size -= 0.5;
      textWidth = boldFont.widthOfTextAtSize(definition.title, size);
    }
    // Đã thu nhỏ hết cỡ mà vẫn rộng hơn trang -> xuống dòng, không để cắt 2 đầu.
    const lines = textWidth > usableWidth ? wrapLines(definition.title, boldFont, size, usableWidth) : [definition.title];
    lines.forEach((line, i) => {
      if (i) y -= size + 2;
      page.drawText(line, { x: (PAGE_SIZE[0] - boldFont.widthOfTextAtSize(line, size)) / 2, y, size, font: boldFont });
    });
    y -= (compact ? size * 1.4 : ROW_HEIGHT * 1.6);
  }

  // drawSummaryCards() (bản 10.21) — vẽ khối 3 thẻ (Tổng/Mart/Minimart...)
  // ngay dưới tiêu đề báo cáo, TRƯỚC bảng chi tiết — xem chú thích đầy đủ
  // ở CARDS_BLOCK_HEIGHT/lib/reportCellFormat.js:computeSummaryCards(). Chỉ
  // vẽ ở TRANG ĐẦU (newPage() không gọi lại hàm này) — khối tổng chỉ có ý
  // nghĩa 1 lần, không lặp lại mỗi khi bảng tràn sang trang mới.
  function drawSummaryCards(cards) {
    const entries = [
      { card: cards.grand, label: 'TỔNG DOANH THU TOÀN HỆ THỐNG', hero: true },
      ...cards.groups.map(g => ({ card: g, label: `DOANH THU KHỐI ${(g.label || '').replace('Tổng cộng ', '').toUpperCase()}`, hero: false }))
    ];
    const totalW = PAGE_SIZE[0] - MARGIN * 2;
    const weights = entries.map((_, i) => (i === 0 ? 1.15 : 1));
    const totalWeight = weights.reduce((a, b) => a + b, 0);
    const usable = totalW - CARDS_GAP * (entries.length - 1);
    const cardH = CARDS_CONTENT_HEIGHT;
    const top = y;
    let cx = MARGIN;
    entries.forEach((e, i) => {
      const w = usable * weights[i] / totalWeight;
      const padX = 10;
      page.drawRectangle({
        x: cx, y: top - cardH, width: w, height: cardH,
        color: e.hero ? hexToRgb01(SUMMARY_CARD_COLORS.heroBg) : rgb(1, 1, 1),
        borderColor: e.hero ? undefined : hexToRgb01(SUMMARY_CARD_COLORS.lightBorder),
        borderWidth: e.hero ? 0 : 0.75
      });
      const labelColor = e.hero ? hexToRgb01(SUMMARY_CARD_COLORS.heroLabel) : hexToRgb01(SUMMARY_CARD_COLORS.inkSoft);
      const labelStr = fitText(e.label, boldFont, CARDS_LABEL_SIZE, w - padX * 2);
      page.drawText(labelStr, { x: cx + padX, y: top - CARDS_LABEL_BASELINE_OFFSET, size: CARDS_LABEL_SIZE, font: boldFont, color: labelColor });

      const valueColor = e.hero ? rgb(1, 1, 1) : hexToRgb01(SUMMARY_CARD_COLORS.navyInk);
      const valueStr = fitText(`${formatCellText(e.card.thucDat, {})} đ`, boldFont, CARDS_VALUE_SIZE, w - padX * 2);
      page.drawText(valueStr, { x: cx + padX, y: top - CARDS_VALUE_BASELINE_OFFSET, size: CARDS_VALUE_SIZE, font: boldFont, color: valueColor });

      const metaColor = e.hero ? hexToRgb01(SUMMARY_CARD_COLORS.heroTarget) : hexToRgb01(SUMMARY_CARD_COLORS.inkSoft);
      if (e.card.chiTieu !== null) {
        let meta = `Chỉ tiêu: ${formatCellText(e.card.chiTieu, {})} đ`;
        if (e.card.tyLeDat !== null) meta += ` · ${Math.round(e.card.tyLeDat)}% chỉ tiêu`;
        const metaStr = fitText(meta, font, CARDS_META_SIZE, w - padX * 2);
        page.drawText(metaStr, { x: cx + padX, y: top - CARDS_META_BASELINE_OFFSET, size: CARDS_META_SIZE, font, color: metaColor });
      }
      // Dòng "cùng kỳ" (bản 10.69) — TÁCH RIÊNG khỏi dòng Chỉ tiêu ở trên
      // (xem chú thích CARDS_META2_BASELINE_OFFSET) — chữ "Tăng"/"Giảm"
      // thay ký tự "▲"/"▼" (font Inter Vietnamese không có glyph 2 ký tự
      // đó, vẽ ra ô gạch sọc thay vì mũi tên).
      if (e.card.lfl !== null) {
        const delta = Math.round(e.card.lfl) - 100;
        const meta2 = `${delta >= 0 ? 'Tăng' : 'Giảm'} ${Math.abs(delta)}% so với cùng kỳ`;
        const meta2Str = fitText(meta2, font, CARDS_META_SIZE, w - padX * 2);
        page.drawText(meta2Str, { x: cx + padX, y: top - CARDS_META2_BASELINE_OFFSET, size: CARDS_META_SIZE, font, color: metaColor });
      }

      // Dòng Lãi gộp (bản 10.45) — CHỈ vẽ khi báo cáo có khai (tuỳ chọn,
      // xem reportCellFormat.js:computeSummaryCards()).
      if (e.card.laiGop !== null) {
        let laiGopLine = `Lãi gộp: ${formatCellText(e.card.laiGop, {})} đ`;
        if (e.card.tyLeLaiGop !== null) laiGopLine += ` (${Math.round(e.card.tyLeLaiGop)}%)`;
        const laiGopColor = e.hero ? hexToRgb01(SUMMARY_CARD_COLORS.heroTarget) : hexToRgb01(SUMMARY_CARD_COLORS.inkSoft);
        const laiGopStr = fitText(laiGopLine, font, CARDS_LAIGOP_SIZE, w - padX * 2);
        page.drawText(laiGopStr, { x: cx + padX, y: top - CARDS_LAIGOP_BASELINE_OFFSET, size: CARDS_LAIGOP_SIZE, font, color: laiGopColor });
      }
      cx += w + CARDS_GAP;
    });
    y -= CARDS_BLOCK_HEIGHT;
  }

  function drawHeader() {
    if (!hasGroups) {
      // Bọc dòng (giống nhánh columnGroups bên dưới) thay vì vẽ 1 dòng cố
      // định — báo cáo càng nhiều cột (vd 'topZeroStock' có tới 9 cột, nhãn
      // dài như "Đã nhập hôm nay (Điều chuyển)") thì mỗi cột càng hẹp, nhãn
      // 1 dòng tràn đè lên cột kế bên (phát hiện được lúc demo báo cáo tồn
      // kho=0, xem VERSION.md).
      // Nền header (bản 9.42, theo yêu cầu người dùng — "chuyển tất cả báo
      // cáo Mua hàng/Vận hành/Báo cáo tự do/Báo cáo kinh doanh sang màu
      // bản 9.40") — ÁP DỤNG ĐỒNG LOẠT, không qua `useLegacyColors`: nhánh
      // !hasGroups này CHỈ chạy cho báo cáo KHÔNG khai columnGroups — 4 báo
      // cáo LDTD/HCRC (duy nhất khai `legacyPdfColors`) luôn có columnGroups
      // nên luôn đi qua nhánh `hasGroups` ở dưới, không bao giờ chạm đây.
      const rowTop = y;
      // Chữ màu sáng (vd trắng) tràn khỏi ô sẽ MẤT HẲN trên nền trang trắng,
      // nên báo cáo khai màu chữ riêng phải nới chiều cao đủ số dòng nhãn;
      // khoảng cách dòng khớp lineGap của drawWrappedCenteredText().
      const flatHeaderHeight = definition.standaloneColumnFontColors
        ? Math.max(HEADER_ROW_HEIGHT, ...columns.map((col, i) =>
          wrapLines(col.label, boldFont, HEADER_FLAT_FONT_SIZE, colWidths[i] - 4).length * (HEADER_FLAT_FONT_SIZE + 2) + 6))
        : HEADER_ROW_HEIGHT;
      // standaloneColumnColors/standaloneColumnFontColors (bản 22/12/2026,
      // theo yêu cầu người dùng — báo cáo ASM Recap 2) — mirror ĐÚNG lib/
      // exportExcel.js (xem chú thích đầy đủ ở đó) — TRƯỚC bản này nhánh
      // PHẲNG (!hasGroups) luôn tô 1 màu `flatHeaderFill` đồng loạt, bỏ qua
      // 2 cơ chế này dù definition có khai.
      columns.forEach((col, i) => {
        const standaloneColor = resolveStandaloneColumnColor(col, definition.standaloneColumnColors, GROUP_COLORS_CORPORATE);
        const standaloneFontColor = resolveStandaloneColumnFontColor(col, definition.standaloneColumnFontColors, GROUP_COLORS_CORPORATE);
        drawGridRect(colX[i], rowTop - flatHeaderHeight, colWidths[i], flatHeaderHeight, standaloneColor || flatHeaderFill);
        drawWrappedCenteredText(col.label, colX[i], colWidths[i], rowTop, flatHeaderHeight, {
          bold: true, size: HEADER_FLAT_FONT_SIZE,
          ...(standaloneFontColor ? { color: hexToRgb01(standaloneFontColor) } : {})
        });
      });
      y -= flatHeaderHeight;
      return;
    }
    // columnSuperGroups (TUỲ CHỌN, bản 9.73) — xem chú thích đầy đủ ở
    // lib/exportExcel.js:addReportSheet() (cùng thiết kế, mirror Y HỆT ở
    // đây để Excel/PDF khớp nhau). KHÔNG khai -> hasSuper=false -> ĐÚNG
    // hành vi 2 dòng tiêu đề cũ, không đổi gì (mọi báo cáo columnGroups
    // khác đều rơi vào nhánh này).
    const superGroups = definition.columnSuperGroups || [];
    const hasSuper = superGroups.length > 0;
    const row0Top = hasSuper ? y : null;
    const row1Top = hasSuper ? y - HEADER_ROW_HEIGHT : y;
    const row2Top = row1Top - HEADER_ROW_HEIGHT;
    const colIndexByKey = new Map(columns.map((c, i) => [c.key, i]));
    const covered = new Set();
    const groupColIdxsForSuper = new Map(); // g.label -> [col idx,...] — dùng dựng dòng super-group bên dưới
    // soloSuperGroupByLabel — mirror ĐÚNG lib/exportExcel.js (xem chú thích
    // đầy đủ ở đó, bản 9.75) — super-group CHỈ CÓ ĐÚNG 1 nhóm con (vd "Giá
    // trị hàng hỏng hủy" tự nó 1 super-group riêng) vẽ GỘP row0+row1 thành 1
    // dải banner cao gấp đôi (màu/chữ trắng của chính super-group đó) thay
    // vì vẽ 2 dải chồng nhau CÙNG 1 chữ lặp lại — dòng row2 (Total/Bán lẻ/
    // Bán buôn) GIỮ NGUYÊN màu NHẠT của chính group (không đổi theo solo).
    const soloSuperGroupByLabel = new Map();
    if (hasSuper) {
      for (const sg of superGroups) {
        if ((sg.groupLabels || []).length === 1) soloSuperGroupByLabel.set(sg.groupLabels[0], sg);
      }
    }
    for (const g of groups) {
      const idxs = (g.keys || []).map(k => colIndexByKey.get(k)).filter(v => v !== undefined);
      groupColIdxsForSuper.set(g.label, idxs);
      if (!idxs.length) continue;
      const start = Math.min(...idxs), end = Math.max(...idxs);
      const solo = soloSuperGroupByLabel.get(g.label);
      const leafArgb = resolveGroupColor(g.color, pdfGroupColorPalette);
      const startX = colX[start];
      const spanW = colX[end] + colWidths[end] - startX;
      if (solo) {
        const topArgb = resolveGroupColor(solo.color, pdfGroupColorPalette);
        drawGridRect(startX, row1Top - HEADER_ROW_HEIGHT, spanW, HEADER_ROW_HEIGHT * 2, topArgb);
        drawWrappedCenteredText(solo.label, startX, spanW, row0Top, HEADER_ROW_HEIGHT * 2, { bold: true, size: HEADER_GROUP_FONT_SIZE, color: rgb(1, 1, 1) });
      } else {
        drawGridRect(startX, row1Top - HEADER_ROW_HEIGHT, spanW, HEADER_ROW_HEIGHT, leafArgb);
        drawWrappedCenteredText(g.label, startX, spanW, row1Top, HEADER_ROW_HEIGHT, { bold: true, size: HEADER_GROUP_FONT_SIZE });
      }
      for (let i = start; i <= end; i++) {
        covered.add(i);
        drawGridRect(colX[i], row2Top - HEADER_ROW_HEIGHT, colWidths[i], HEADER_ROW_HEIGHT, leafArgb);
        drawWrappedCenteredText(columns[i].label, colX[i], colWidths[i], row2Top, HEADER_ROW_HEIGHT, { bold: true, size: HEADER_SUBCOL_FONT_SIZE });
      }
    }
    columns.forEach((col, i) => {
      if (covered.has(i)) return;
      // standaloneColumnColors (bản 8.58) — tô HEADER riêng 1 cột đơn lẻ
      // không thuộc columnGroups nào (vd "Trung bình GD"), KHÔNG vẽ thêm
      // dòng tiêu đề nhóm phía trên như columnGroups thật.
      const standaloneColor = resolveStandaloneColumnColor(col, definition.standaloneColumnColors, pdfGroupColorPalette);
      const standaloneFontColor = resolveStandaloneColumnFontColor(col, definition.standaloneColumnFontColors, pdfGroupColorPalette);
      drawGridRect(colX[i], row2Top - HEADER_ROW_HEIGHT, colWidths[i], HEADER_ROW_HEIGHT * 2, standaloneColor);
      drawWrappedCenteredText(col.label, colX[i], colWidths[i], row1Top, HEADER_ROW_HEIGHT * 2, {
        bold: true, size: HEADER_FLAT_FONT_SIZE,
        ...(standaloneFontColor ? { color: hexToRgb01(standaloneFontColor) } : {})
      });
    });
    // Dòng banner cấp CAO HƠN (row0) — gộp ngang nhiều columnGroups liên
    // tiếp (vd "Doanh thu" gộp 4 nhóm con). Nhóm/cột KHÔNG thuộc super-group
    // nào (vd "Giá trị hàng hỏng hủy", hoặc "TT"/"Ngành hàng") — vẽ THÊM 1 Ô
    // TRỐNG (không chữ) cùng màu header của cột đó ngay phía trên, tạo cảm
    // giác merge dọc xuống (PDF không có merge cell thật như Excel).
    if (hasSuper) {
      const coveredSuper = new Set();
      for (const sg of superGroups) {
        // Super-group `solo` (CHỈ 1 nhóm con) đã vẽ ĐỦ cả row0+row1 gộp làm
        // 1 ở vòng `groups` phía trên (xem soloSuperGroupByLabel) — vẽ lại ở
        // đây sẽ chồng đè/vẽ trùng. VẪN PHẢI thêm vào `coveredSuper` (chỉ bỏ
        // qua việc VẼ, không bỏ qua việc ĐÁNH DẤU) — thiếu bước này, vòng
        // "tô nốt row0 cho cột chưa phủ" bên dưới sẽ tô ĐÈ màu NHẠT lên đúng
        // banner đậm/chữ trắng vừa vẽ, xoá mất chữ.
        if ((sg.groupLabels || []).length === 1) {
          for (const gl of sg.groupLabels) for (const i of groupColIdxsForSuper.get(gl) || []) coveredSuper.add(i);
          continue;
        }
        const idxs = (sg.groupLabels || []).flatMap(gl => groupColIdxsForSuper.get(gl) || []);
        if (!idxs.length) continue;
        const start = Math.min(...idxs), end = Math.max(...idxs);
        const argb = resolveGroupColor(sg.color, pdfGroupColorPalette);
        const startX = colX[start];
        const spanW = colX[end] + colWidths[end] - startX;
        drawGridRect(startX, row0Top - HEADER_ROW_HEIGHT, spanW, HEADER_ROW_HEIGHT, argb);
        drawWrappedCenteredText(sg.label, startX, spanW, row0Top, HEADER_ROW_HEIGHT, { bold: true, size: HEADER_GROUP_FONT_SIZE, color: rgb(1, 1, 1) });
        for (let i = start; i <= end; i++) coveredSuper.add(i);
      }
      columns.forEach((col, i) => {
        if (coveredSuper.has(i)) return;
        const fillColor = covered.has(i)
          ? resolveGroupColor(groups.find(g => (g.keys || []).includes(col.key))?.color, pdfGroupColorPalette)
          : resolveStandaloneColumnColor(col, definition.standaloneColumnColors, pdfGroupColorPalette);
        drawGridRect(colX[i], row0Top - HEADER_ROW_HEIGHT, colWidths[i], HEADER_ROW_HEIGHT, fillColor);
      });
    }
    y -= HEADER_ROW_HEIGHT * (hasSuper ? 3 : 2);
  }

  function newPage() {
    page = pdfDoc.addPage(PAGE_SIZE);
    y = PAGE_SIZE[1] - MARGIN;
    drawHeader();
  }

  drawTitle();
  if (summaryCardsData) drawSummaryCards(summaryCardsData);
  drawHeader();

  // zebraFlags (bản 8.58) — xen kẽ màu dòng dữ liệu THƯỜNG, DÙNG CHUNG đúng
  // 1 hàm với web/Excel (xem computeZebraFlags() ở lib/reportCellFormat.js)
  // để không lệch pha giữa 3 nơi xuất. CHỈ áp dụng báo cáo có columnGroups.
  const zebraFlags = hasGroups ? computeZebraFlags(rows) : rows.map(() => false);

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    if (y - ROW_HEIGHT < MARGIN) newPage();
    const row = rows[rIdx];
    const rowTop = y;
    // __isSectionHeader (bản 9.68, xem rp-server/lib/nganhHangBrgRunner.js)
    // — dòng tiêu đề ngang MERGE hết cột (vd "Toàn hệ thống BRG"/"LFL"/
    // "NSO") — vẽ 1 hình chữ nhật trải hết bề rộng bảng + chữ trắng đậm,
    // BỎ QUA vẽ theo từng cột bên dưới.
    if (row.__isSectionHeader) {
      const totalWidth = colWidths.reduce((a, b) => a + b, 0);
      page.drawRectangle({ x: MARGIN, y: rowTop - ROW_HEIGHT, width: totalWidth, height: ROW_HEIGHT, color: hexToRgb01(row.__sectionColor || '2B2F38') });
      page.drawText(String(row.__sectionLabel ?? ''), { x: MARGIN + 6, y: rowTop - ROW_HEIGHT + (compact ? ROW_HEIGHT * 0.28 : 4), size: CELL_FONT_SIZE, font: boldFont, color: rgb(1, 1, 1) });
      y -= ROW_HEIGHT;
      continue;
    }
    columns.forEach((col, i) => {
      const raw = i === sttColIdx ? sttValues[rIdx] : row[col.key];
      // highlightNonPositive (TUỲ CHỌN trên MỖI cột, bản 12.80 — báo cáo
      // "Top 200 sale" tô đỏ ô tồn kho từng siêu thị khi <= 0) — ƯU TIÊN
      // CAO NHẤT, đè cả màu dòng Tổng cộng/zebra. Giá trị null/undefined
      // (không có dữ liệu, KHÁC "có dữ liệu = 0") KHÔNG tô — xem đúng tên
      // cờ này ở rp-user/src/components/DataTable.jsx (web)/
      // lib/exportExcel.js (Excel) để 3 nơi luôn khớp màu nhau.
      const isHighlighted = col.highlightNonPositive && typeof raw === 'number' && raw <= (col.highlightThreshold ?? 0);
      // row.__rowFillColor (TUỲ CHỌN — xem chú thích đầy đủ ở
      // lib/exportExcel.js) — ưu tiên THẤP HƠN isHighlighted (per-cột) nhưng
      // CAO HƠN subtotal/zebra bên dưới.
      // Dòng Tổng cộng/Tổng cộng nhóm tô màu THEO TỪNG CỘT (bản 8.58, xem
      // resolveRowFillColor); dòng thường xen kẽ zebra nếu tới lượt.
      const rowFill = isHighlighted ? 'FF0000' : (row.__rowFillColor || resolveRowFillColor(row, col, groups, pdfGroupColorPalette, pdfSubtotalColor, pdfGrandTotalColor) || (zebraFlags[rIdx] ? pdfZebraColor : undefined));
      drawGridRect(colX[i], rowTop - ROW_HEIGHT, colWidths[i], ROW_HEIGHT, rowFill);
      const text = formatCellText(raw, col);
      // SỬA bản 8.99 (theo yêu cầu người dùng — "cột STT bạn chưa căn
      // giữa") — TRƯỚC ĐÂY cột "TT" (số thứ tự) bị coi như MỌI cột số khác,
      // canh phải (align:'right') — đổi riêng cột này sang canh GIỮA, khớp
      // đúng cách trình bày cột TT trong file mẫu BRGMART gốc.
      const align = i === sttColIdx ? 'center' : (typeof raw === 'number' ? 'right' : 'left');
      // medium (bản 10.22, "chữ nét hơn") — CHỈ dòng dữ liệu THƯỜNG (không
      // phải Tổng cộng, vốn đã in đậm riêng). TRƯỚC ĐÂY chỉ bật cho báo cáo
      // bảng màu CŨ (useLegacyColors, 2 báo cáo "(Thành viên)") — 2 báo cáo
      // GỐC (bảng màu CORPORATE) cố ý giữ regular, "khớp mọi báo cáo
      // CORPORATE khác". Bản 10.44 (theo báo cáo người dùng — PDF "doanh
      // thu cuối ngày" vẫn "hơi mảnh", xem ảnh chụp thật) ĐỔI điều kiện
      // sang `compact` (= definition.compactSinglePage, CHỈ đúng 4 báo cáo
      // doanh thu cuối ngày LDTD/HCRC gốc + Thành viên khai cờ này — xem
      // scripts/seedLdtdHcrcReports.js) thay vì `useLegacyColors` — bao
      // trọn CẢ 4 báo cáo (useLegacyColors vốn chỉ là tập con của compact),
      // KHÔNG ảnh hưởng PDF của bất kỳ báo cáo nào khác trong hệ thống
      // (mua hàng/vận hành/kinh doanh/báo cáo tự do... vẫn giữ nguyên
      // regular như trước).
      drawCellText(text, colX[i], colWidths[i], rowTop - ROW_HEIGHT + (compact ? ROW_HEIGHT * 0.28 : 4), {
        bold: !!row.__isSubtotal || isHighlighted, medium: compact && !row.__isSubtotal, align, size: CELL_FONT_SIZE,
        color: isHighlighted ? rgb(1, 1, 1) : undefined
      });
    });
    y -= ROW_HEIGHT;
  }

  return Buffer.from(await pdfDoc.save());
}

// mergePdfBuffers() — GHÉP nhiều PDF (mỗi cái đã xuất riêng qua exportPdf()
// ở trên, KHÔNG đụng vào logic vẽ bảng phức tạp phía trên) thành 1 file duy
// nhất — dùng cho "Xuất PDF" ở Dashboard (bản 8.21, xem
// routes/dashboards.js:POST /:id/export): mỗi Ô dashboard đã là 1 báo cáo
// "doanhDb"/"composite" riêng, xuất qua đúng exportPdf() như xuất lẻ 1 báo
// cáo rồi NỐI TRANG lại — thay vì viết lại 1 bộ máy vẽ nhiều-bảng-1-trang
// riêng (rủi ro cao, xem các chú thích "đo/vẽ phải khớp nhau tuyệt đối" ở
// trên — bản 8.18 từng mất công sửa 2 lỗi tinh vi đúng ở chỗ này).
async function mergePdfBuffers(buffers) {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const doc = await PDFDocument.load(buf);
    const pages = await merged.copyPages(doc, doc.getPageIndices());
    pages.forEach(p => merged.addPage(p));
  }
  return Buffer.from(await merged.save());
}

module.exports = { exportPdf, mergePdfBuffers };
