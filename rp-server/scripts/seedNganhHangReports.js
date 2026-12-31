// scripts/seedNganhHangReports.js — Tạo/CẬP NHẬT idempotent các báo cáo
// "Doanh thu theo ngành hàng"/"Nhập hàng theo ngành hàng"/"Doanh thu theo
// ngành hàng (LDTD)" trong app.ReportCatalog. Chạy LẠI file này an toàn —
// khớp theo ReportId để UPDATE DefinitionJson thay vì tạo trùng.
//
// Bản 9.67 (theo yêu cầu người dùng — "đừng tách bc nhé, tôi đã có hai báo
// cáo này... cần bạn cập nhật hai báo cáo này thôi"): SỬA LẠI bản 9.63 ban
// đầu lỡ tạo 1 báo cáo thứ 3 RIÊNG `bc-doanh-thu-nganhhang-brgmart`. ĐÚNG
// ý người dùng là cập nhật TRỰC TIẾP 2 báo cáo DOANH THU đã có (gốc +
// LDTD) sang định dạng mới (SourceType='nganhHangBrg', xem
// lib/nganhHangBrgRunner.js — 3 khối "Toàn hệ thống BRG"/"LFL"/"NSO" + cụm
// Lãi gộp + "Giá trị hàng hỏng hủy"/"Doanh thu cuối"), MỖI báo cáo GIỮ
// NGUYÊN domain Chỉ tiêu RIÊNG đã có từ trước (`sales-targets-nganhhang-dt`/
// `sales-targets-nganhhang-dt-ldtd` — KHÔNG gộp chung, KHÔNG tạo domain Chỉ
// tiêu "BRGMART" riêng nào khác). Trường `ChiTieuLaiGop` tự nhận được ở CẢ
// 2 trang etl-admin Chỉ tiêu đã có, nhờ cơ chế field-động
// `etl/lib/salesTargetsImport.js:parseGenericShape()` — admin chỉ cần thêm
// cột `ChiTieuLaiGop` vào file Excel nhập Chỉ tiêu hiện tại, KHÔNG cần đổi
// code/trang nào. "Siêu thị NSO" (etl.NsoStores) vẫn DÙNG CHUNG cho cả 2
// báo cáo (1 danh sách duy nhất, không tách riêng theo báo cáo).
//
// Báo cáo "Nhập hàng theo ngành hàng" (`bc-nhap-hang-nganhhang`) KHÔNG đổi
// — giữ nguyên SourceType='composite' cũ (không có khái niệm Lãi gộp/hàng
// hỏng hủy cho nhập hàng, người dùng không yêu cầu đổi báo cáo này).
//
// Cách dùng:
//   node scripts/seedNganhHangReports.js [menuCode]
require('dotenv').config();
const { sql, getPool } = require('../db');
const { CUSTOM_COMPARISON_FILTER_DEF } = require('../lib/customComparisonHelper');
const { NGANH_HANG_SHEET_OPTIONS } = require('../lib/nganhHangBrgRunner');

const EXPORT_TITLE_DOANH_THU = 'Hệ thống siêu thị BRGMART - Báo cáo doanh thu theo ngành hàng ngày {ngayBaoCao}';
const EXPORT_TITLE_NHAP_HANG = 'Hệ thống siêu thị BRGMART - Báo cáo nhập hàng theo ngành hàng ngày {ngayBaoCao}';

// Định dạng MỚI (bản 9.63/9.67) — SourceType='nganhHangBrg'. DefinitionJson
// CHỈ cần đủ field tối thiểu để tìm đúng runner + hiện đúng tiêu đề xuất
// file — cột/khối/công thức KHÔNG khai ở đây, runner tự khai trong code
// (xem lib/nganhHangBrgRunner.js), không đọc từ DefinitionJson.
//
// 4 filter MỚI (bản 9.90, theo yêu cầu người dùng — "3 filter theo Total/
// LFL/NSO: chọn siêu thị" + "Bỏ hàng hỏng hủy: không đưa hàng hỏng hủy vào
// và lãi theo doanh thu không trừ hàng hỏng hủy"):
// - branchesBrg/branchesLfl/branchesNso (multiSelect, optionsSource.
//   nganhHangBranches='brg'/'lfl'/'nso' — mỗi ô CHỈ liệt kê đúng siêu thị
//   thuộc khối đó, xem lib/nganhHangBrgRunner.js:resolveNganhHangBranchOptions()).
//   Không chọn = giữ nguyên mặc định (BRG = mọi siêu thị, LFL/NSO = đúng 2
//   tập đã phân loại tự động theo etl.NsoStores), chọn = thu hẹp lại đúng
//   khối đó, KHÔNG ảnh hưởng 2 khối còn lại.
// - excludeHongHuy (select tĩnh 'Có trừ'/'Không trừ') — xem
//   lib/nganhHangBrgRunner.js:computeRowFields() để biết chính xác công
//   thức đổi thế nào khi bật.
function buildNganhHangBrgDefinition({ title, exportFileCode, exportTitle, domain, targetDomain }) {
  return {
    title,
    exportTitle,
    exportFileCode,
    domain,
    targetDomain,
    filters: [
      { field: 'sheet', type: 'select', label: 'Chọn sheet', default: NGANH_HANG_SHEET_OPTIONS[0].value, options: NGANH_HANG_SHEET_OPTIONS }, // bản 18.0
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      {
        field: 'branchesBrg', type: 'multiSelect', label: 'Siêu thị — khối Toàn hệ thống BRG (không chọn = tất cả)',
        optionsSource: { nganhHangBranches: 'brg' }
      },
      {
        field: 'branchesLfl', type: 'multiSelect', label: 'Siêu thị — khối LFL (không chọn = tất cả siêu thị LFL)',
        optionsSource: { nganhHangBranches: 'lfl' }
      },
      {
        field: 'branchesNso', type: 'multiSelect', label: 'Siêu thị — khối NSO (không chọn = tất cả siêu thị NSO)',
        optionsSource: { nganhHangBranches: 'nso' }
      },
      {
        field: 'excludeHongHuy', type: 'select', label: 'Lãi gộp có trừ Giá trị hàng hỏng hủy?',
        options: [
          { value: '', label: 'Có trừ (mặc định)' },
          { value: '1', label: 'Không trừ (bỏ hàng hỏng hủy khỏi Lãi gộp)' }
        ]
      },
      // CUSTOM_COMPARISON_FILTER_DEF (bản 12.46, "So sánh tuỳ chỉnh" — xem
      // lib/customComparisonHelper.js) — KHÔNG chọn thì báo cáo chạy như
      // cũ, chọn thì runner tự thêm cột "Doanh thu — Thực đạt (Total) kỳ
      // so sánh"/"% so kỳ so sánh".
      CUSTOM_COMPARISON_FILTER_DEF
    ]
  };
}

// Định dạng CŨ (bản 9.41+) — SourceType='composite', dùng cho "Nhập hàng
// theo ngành hàng" (giữ nguyên, không đổi).
function buildCompositeDefinition({ title, domain, targetDomain, exportFileCode, exportTitle, thucDatField, chiTieuField, thucDatLabel, note }) {
  return {
    title,
    exportTitle,
    exportFileCode,
    domain,
    note,
    filters: [
      { field: 'eventDate', type: 'dateRange', label: 'Khoảng ngày báo cáo' },
      {
        // Bản 10.39 (theo báo cáo người dùng — dropdown hiện thẳng STK_ID
        // trần, vd "12441", thay vì tên siêu thị): thêm
        // `translateStkViaDiemStkMapping: true` — dịch nhãn qua "Ánh xạ
        // Điểm - STK_ID" (xem routes/reports.js), GIỮ NGUYÊN `value` vẫn
        // là STK_ID thô (khớp đúng `remapEntityCode.filterField: 'STK_ID'`
        // ở block bên dưới, KHÔNG đổi sang Mã Điểm).
        field: 'branches', type: 'multiSelect', label: 'Chi nhánh (không chọn = toàn hệ thống)',
        optionsSource: { domain, valueField: 'STK_ID', translateStkViaDiemStkMapping: true }
      }
    ],
    blocks: [
      {
        key: 'current', sourceType: 'directDb', domain,
        remapEntityCode: { field: 'DEPT_ID', filterField: 'STK_ID', filterValuesField: 'branches' }
      },
      {
        key: 'lastYear', sourceType: 'directDb', domain, dateOffsetYears: -1,
        remapEntityCode: { field: 'DEPT_ID', filterField: 'STK_ID', filterValuesField: 'branches' }
      },
      { key: 'target', isTarget: true, targetDomain }
    ],
    requireTargetMatch: false,
    // groupBy (bản 11.73, theo yêu cầu người dùng — "thêm dòng Tổng ở
    // cuối, cộng Chỉ tiêu + Thực nhập + Cùng kỳ năm trước (Tỷ lệ đạt/% LFL
    // tính lại từ tổng, không cộng %)") — groups:[] = KHÔNG nhóm gì (mọi
    // dòng đều "không khớp nhóm nào", vẫn hiện bình thường), CHỈ dùng
    // groupBy để có dòng "Tổng cộng toàn báo cáo" (__isGrandTotal) MIỄN PHÍ
    // từ lib/compositeReportRunner.js — cột formula (tyLeDat/lfl) tự được
    // TÍNH LẠI từ tử/mẫu ĐÃ CỘNG DỒN ở dòng Tổng (xem sumMergedRows()/
    // projectCompositeRow()), KHÔNG cộng % trực tiếp. `field` ở đây không
    // có tác dụng lọc thật (groups rỗng) nhưng BẮT BUỘC phải khai 1 path
    // hợp lệ. sortBy CHUYỂN VÀO ĐÂY (thay top-level `sortBy` cũ, nhánh
    // groupBy KHÔNG đọc `definition.sortBy` nữa — xem compositeReportRunner.js)
    // — GIỮ NGUYÊN thứ tự entityCode tăng dần như trước (groupBy.sortBy mặc
    // định DESC, phải khai rõ 'asc').
    groupBy: {
      field: 'current.dimensions.TenNganhHang',
      groups: [],
      grandTotalLabel: 'Tổng',
      labelColumn: 'tenNganhHang',
      sortBy: { field: 'entityCode', direction: 'asc' }
    },
    columns: [
      { key: 'stt', label: 'TT' },
      { key: 'entityCode' },
      { key: 'tenNganhHang', label: 'Ngành hàng', formula: 'current.dimensions.TenNganhHang || lastYear.dimensions.TenNganhHang || entityCode', width: 2 },
      { key: 'chiTieu', label: 'Chỉ tiêu', formula: `target.${chiTieuField}`, width: 1.2 },
      // thucDat133/thucDat333 (bản 11.74, theo yêu cầu người dùng —
      // "nghiệp vụ báo bị lệch số"/"có cột thể hiện giao dịch 133 và 333")
      // — CHỈ áp dụng khi domain THẬT SỰ có 2 measure này (báo cáo
      // `bc-nhap-hang-nganhhang`, domain `nhaphang_nganhhang` — xem VIEW
      // nguồn "báo cáo doanh thu-nhập hàng theo ngành hàng.md"). KHÔNG
      // tham số hoá tên measure qua `thucDatField` như 2 cột trên — hàm
      // `buildCompositeDefinition()` này HIỆN CHỈ có 1 nơi gọi
      // (`bc-nhap-hang-nganhhang`), nếu sau này dùng lại cho domain KHÁC
      // không có 2 measure này thì 2 cột này tự hiện trống (không lỗi,
      // formula trả null khi measure không tồn tại), không cần sửa code.
      { key: 'thucDat133', label: 'Thực nhập — Mua riêng (133)', formula: 'current.measures.GiaTriNhap133', width: 1.3 },
      { key: 'thucDat333', label: 'Thực nhập — Mua chung (333)', formula: 'current.measures.GiaTriNhap333', width: 1.3 },
      // thucDat317 (bản 14.11, theo yêu cầu người dùng — "cho thêm giao
      // dịch 317 là lấy các mã hàng có giá khuyến mại 0 đồng") — mirror
      // ĐÚNG mẫu 2 cột 133/333 phía trên, GiaTriNhap317 THƯỜNG = 0 thật
      // (đúng bản chất hàng khuyến mại giá 0đ), không phải lỗi.
      { key: 'thucDat317', label: 'Thực nhập — KM giá 0đ (317)', formula: 'current.measures.GiaTriNhap317', width: 1.3 },
      // traMuaRieng/traMuaChung (bản 11.88, theo yêu cầu người dùng —
      // "tổng giá trị bạn lấy hai giao dịch (133+333) - (114,115,314,315)")
      // — hiện breakdown trả lại để đối chiếu/giải thích vì sao "Thực nhập
      // — Tổng" (dưới đây) đã TRỪ 2 giá trị này, không chỉ cộng 133+333 nữa.
      { key: 'traMuaRieng', label: 'Trả lại — Mua riêng (114/115)', formula: 'current.measures.GiaTriTraMuaRieng', width: 1.3 },
      { key: 'traMuaChung', label: 'Trả lại — Mua chung (314/315)', formula: 'current.measures.GiaTriTraMuaChung', width: 1.3 },
      { key: 'thucDat', label: `${thucDatLabel} — Tổng`, formula: `current.measures.${thucDatField}`, width: 1.2 },
      { key: 'tyLeDat', label: 'Tỷ lệ đạt', formula: `ROUND(current.measures.${thucDatField} / target.${chiTieuField} * 100, 1)`, format: 'percent', width: 0.9 },
      { key: 'cungKy', label: 'Cùng kỳ năm trước', formula: `lastYear.measures.${thucDatField}`, width: 1.2 },
      { key: 'lfl', label: 'Tỷ lệ % LFL', formula: `ROUND(current.measures.${thucDatField} / lastYear.measures.${thucDatField} * 100, 1)`, format: 'percent', width: 0.9 }
    ]
  };
}

// note (bản 11.74) — ĐÚNG mẫu rp-server/scripts/seedNhapHangSkuNganhHangReport.js
// (xem chú thích đầy đủ ở đó) — CHỈ gắn cho báo cáo nhập hàng (xem REPORTS
// bên dưới, truyền qua spec.note).
const NOTE_133_333 = 'Lưu ý: Từ bản 11.74 (01/12/2026) báo cáo tính CẢ nhập hàng Mua riêng (mã giao dịch 133) và Mua chung qua Fuji (mã giao dịch 333) — trước đó chỉ tính Mua chung (333). Từ bản 11.88 (02/12/2026) "Thực nhập — Tổng" ĐÃ TRỪ giá trị trả lại (mã 114/115 = trả lại mua riêng, 314/315 = trả lại mua chung) — xem 2 cột "Trả lại — Mua riêng"/"Trả lại — Mua chung" để đối chiếu. Từ bản 14.11 (17/12/2026) báo cáo thêm tính giao dịch Nhập khuyến mại giá 0 đồng (mã 317, cộng dương như 133/333, không có mã trả lại riêng) — xem cột "Thực nhập — KM giá 0đ (317)"; mã hàng khuyến mại giá 0đ sẽ hiện 0, đúng bản chất, không phải lỗi.';

const REPORTS = [
  {
    reportId: 'bc-doanh-thu-nganhhang', title: 'Báo cáo doanh thu theo ngành hàng',
    sourceType: 'nganhHangBrg',
    exportFileCode: 'BCDTNGANHHANG', domain: 'doanhthu_nganhhang', targetDomain: 'sales-targets-nganhhang-dt',
    exportTitle: EXPORT_TITLE_DOANH_THU
  },
  {
    reportId: 'bc-nhap-hang-nganhhang', title: 'Báo cáo nhập hàng theo ngành hàng',
    sourceType: 'composite',
    exportFileCode: 'BCNHAPHANGNGANHHANG', domain: 'nhaphang_nganhhang', targetDomain: 'sales-targets-nganhhang-nh',
    exportTitle: EXPORT_TITLE_NHAP_HANG, thucDatField: 'GiaTriNhap', chiTieuField: 'ChiTieuGiaTriNhap', thucDatLabel: 'Thực nhập',
    note: NOTE_133_333
  },
  // Bản 9.43 — báo cáo "(LDTD)" RIÊNG của đội Lãnh đạo Tập đoàn, DÙNG
  // CHUNG domain thực đạt `doanhthu_nganhhang` (cùng 1 nguồn dữ liệu Thực
  // đạt với báo cáo gốc, không đồng bộ lặp lại) nhưng targetDomain RIÊNG
  // (`sales-targets-nganhhang-dt-ldtd`) để đội LDTD tự nhập Chỉ tiêu độc
  // lập — bản 9.67 chuyển sang SourceType='nganhHangBrg' CÙNG lúc với báo
  // cáo gốc (2 báo cáo CÙNG định dạng mới, chỉ khác domain Chỉ tiêu).
  {
    reportId: 'bc-doanh-thu-nganhhang-ldtd', title: 'Báo cáo doanh thu theo ngành hàng (LDTD)',
    sourceType: 'nganhHangBrg',
    exportFileCode: 'BCDTNGANHHANGLDTD', domain: 'doanhthu_nganhhang', targetDomain: 'sales-targets-nganhhang-dt-ldtd',
    exportTitle: EXPORT_TITLE_DOANH_THU
  }
];

async function upsertReport(pool, menuItemId, report) {
  const { reportId, title, domain, sourceType } = report;
  const definition = sourceType === 'nganhHangBrg' ? buildNganhHangBrgDefinition(report) : buildCompositeDefinition(report);
  const definitionJson = JSON.stringify(definition);
  const existing = await pool.request().input('reportId', sql.VarChar(80), reportId)
    .query('SELECT ReportId FROM app.ReportCatalog WHERE ReportId = @reportId');
  if (existing.recordset.length) {
    await pool.request()
      .input('reportId', sql.VarChar(80), reportId)
      .input('title', sql.NVarChar(200), title)
      .input('domain', sql.VarChar(50), domain)
      .input('sourceType', sql.VarChar(30), sourceType)
      .input('menuItemId', sql.Int, menuItemId)
      .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
      .query(`
        UPDATE app.ReportCatalog SET
          Title = @title, Domain = @domain, MenuItemId = @menuItemId, DataSourceId = NULL,
          SourceType = @sourceType, ApiConnectionId = NULL, ApiTarget = NULL, ExternalConnectionId = NULL,
          DefinitionJson = @definitionJson, IsActive = 1
        WHERE ReportId = @reportId
      `);
    console.log(`↻ Đã cập nhật báo cáo "${title}" (${reportId}), SourceType='${sourceType}'.`);
    return;
  }
  await pool.request()
    .input('reportId', sql.VarChar(80), reportId)
    .input('title', sql.NVarChar(200), title)
    .input('domain', sql.VarChar(50), domain)
    .input('sourceType', sql.VarChar(30), sourceType)
    .input('menuItemId', sql.Int, menuItemId)
    .input('definitionJson', sql.NVarChar(sql.MAX), definitionJson)
    .query(`
      INSERT INTO app.ReportCatalog (ReportId, Title, Domain, MenuItemId, SourceType, DefinitionJson)
      VALUES (@reportId, @title, @domain, @menuItemId, @sourceType, @definitionJson)
    `);
  console.log(`✅ Đã tạo báo cáo "${title}" (${reportId}), SourceType='${sourceType}'.`);
}

async function main() {
  // Bản 9.43 (theo yêu cầu người dùng) — chuyển mặc định từ
  // 'reports-kinh-doanh' sang 'reports-mua-hang' ("Báo cáo Mua hàng") —
  // chạy lại script này sẽ UPDATE MenuItemId của 3 báo cáo đã có (khớp
  // ReportId), tự chuyển nhóm mà không cần xoá/tạo lại.
  const menuCode = process.argv[2] || 'reports-mua-hang';
  const pool = await getPool('RP');

  const menuRow = await pool.request().input('code', sql.VarChar(50), menuCode)
    .query('SELECT Id FROM app.MenuItems WHERE Code = @code');
  if (!menuRow.recordset.length) {
    console.error(`⛔ Không tìm thấy menu "${menuCode}" trong app.MenuItems — kiểm tra lại Code hoặc chạy rp-db/schema.sql trước.`);
    process.exit(1);
  }
  const menuItemId = menuRow.recordset[0].Id;

  for (const report of REPORTS) {
    await upsertReport(pool, menuItemId, report);
  }

  console.log('');
  console.log('✅ Xong — cả 3 báo cáo đã sẵn sàng. NHỚ:');
  console.log('   1. Đã chạy node etl/scripts/seedNganhHangSync.js (domain Live có dữ liệu —');
  console.log('      bản 9.68 đã gộp "Giá trị hàng hỏng hủy" + Bán lẻ/Bán buôn vào CHÍNH domain');
  console.log('      doanhthu_nganhhang, không cần job/domain riêng nữa).');
  console.log('   2. Đã nhập Chỉ tiêu qua etl-admin → "Chỉ tiêu Doanh thu theo ngành hàng"/');
  console.log('      "Chỉ tiêu Doanh thu theo ngành hàng (LDTD)"/"Chỉ tiêu Nhập hàng theo ngành');
  console.log('      hàng" — thêm cột ChiTieuLaiGop vào file Excel nhập Chỉ tiêu 2 trang Doanh thu');
  console.log('      nếu muốn có cột "% so chỉ tiêu" của Lãi gộp (để trống MaSieuThi, điền MaNganhHang).');
  console.log('   3. (Nếu cần phân biệt LFL/NSO) Vào etl-admin → "Siêu thị NSO" khai Mã Điểm.');
  console.log('   4. Vào Hệ thống → Phân quyền gán quyền xem cho đúng vai trò — script này KHÔNG');
  console.log('      tự gán quyền.');
  process.exit(0);
}

main().catch((err) => {
  console.error('⛔ Lỗi:', err.message);
  process.exit(1);
});
