// lib/dioNganhHangRunner.js — SourceType='dioNganhHang': báo cáo "DIO theo
// ngành hàng" (Days Inventory Outstanding — số ngày tồn kho hiện tại đủ
// dùng với tốc độ bán ra gần đây) — báo cáo ĐẦU TIÊN trong 4 báo cáo "Báo
// cáo vận hành" mới, theo yêu cầu người dùng ("Bạn triển khai theo thứ tự
// nhé, dựng lên khung các báo cáo" — xem phương án đã gửi
// "phuong-an-4-bao-cao-van-hanh.md" mục 3, ưu tiên 1: không cần khai báo
// tay, mọi nguồn đã có sẵn trong hệ thống).
//
// ⚠️ CÔNG THỨC DIO — GIẢ ĐỊNH, CHƯA CHỐT VỚI NGƯỜI DÙNG: không trích được
// công thức Ô THẬT từ file Excel mẫu "11_Cần nắm tháng 11.2026..." sheet
// "DIO MCH2" (chỉ đối chiếu vài dòng mẫu, khớp xấp xỉ) — dùng công thức
// CHUẨN ngành bán lẻ dưới đây, BÁO LẠI người dùng nếu số ra lệch nhiều so
// với file mẫu. Sửa công thức CHỈ cần sửa file này, KHÔNG đụng VIEW/ETL:
//
//   DIO (ngày) = Giá trị tồn hiện tại ÷ (Giá vốn bán ra TRUNG BÌNH 3 THÁNG
//                gần nhất ÷ 30)
//
// "3 tháng gần nhất" lấy xấp xỉ COGS_WINDOW_DAYS=90 ngày (KHÔNG chia đúng
// theo ranh giới tháng dương lịch — đơn giản hoá, sai lệch không đáng kể).
//
// NGUỒN DỮ LIỆU — ĐÃ CÓ SẴN, không cần khai báo tay:
//   - "Giá trị tồn" — domain MỚI `tonkho_gtri_nganhhang` (snapshot GHI ĐÈ,
//     KeepHistory=0 — xem etl/scripts/seedTonKhoGtriNganhHangSync.js + VIEW
//     "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Tồn kho Giá trị
//     theo Ngành hàng (DSMART16).sql").
//   - "Giá vốn bán ra" — domain ĐÃ CÓ `doanhthu_nganhhang" (xem "báo cáo
//     doanh thu-nhập hàng theo ngành hàng.md") — GiaVon/ngày = DoanhThu −
//     LaiGop (vì DoanhThu = AMOUNT+SURPLUS, LaiGop = SURPLUS, nên
//     DoanhThu−LaiGop = AMOUNT = đúng phần giá vốn — xem "giá vốn
//     dsmart.md" mục 8) — CỘNG DỒN COGS_WINDOW_DAYS ngày gần nhất, tái
//     dùng fetchAllReportRows()/aggregateDailyRowsByEntity() đã có ở
//     lib/compositeReportRunner.js, KHÔNG viết lại logic đọc/gộp
//     dwh.ReportFacts.
//
// Cả 2 domain cùng khoá entityCode "<STK_ID>_<DEPT_ID>" (đúng quy ước đã
// dùng ở domain doanhthu_nganhhang/nhaphang_nganhhang) — gộp theo mã ĐIỂM
// (không phải mã kho STK_ID thô, 1 Điểm có thể gồm nhiều kho) × ngành hàng,
// qua lib/diemStkMapping.js:buildStkIdLookup() — mirror đúng cách "báo cáo
// doanh thu-nhập hàng theo ngành hàng.md" mục 7 dùng hàm này cho báo cáo
// CHI TIẾT (khác remapRowsToDiem(), vì entityCode ở đây là GHÉP
// <STK_ID>_<DEPT_ID>, không phải STK_ID đơn).
//
// Báo cáo PHẲNG (không có dòng __isSectionHeader/__isSubtotal) — áp dụng
// được applyDisplayCap() (giới hạn hiển thị trên web, Excel vẫn xuất đủ —
// xem reportCellFormat.js).
const { getPool } = require('../db');
const { fetchAllReportRows, aggregateDailyRowsByEntity } = require('./compositeReportRunner');
const { loadDiemStkMapping, buildStkIdLookup, buildKhoStkIdSet } = require('./diemStkMapping');
const { assignSttIfPresent, applyDisplayCap, sumNumericField } = require('./reportCellFormat');
const { formatDateVN } = require('./reportTitleDate');
const { daysAgoUTC } = require('./reportFactsHelpers');
const { loadClosedStkIds } = require('./closedStores');
const { describeFreshness } = require('./dataFreshness');

const COGS_WINDOW_DAYS = 90;
const DAYS_PER_MONTH = 30;

const daysAgoISO = (n) => daysAgoUTC(n).toISOString().slice(0, 10);

// SỬA LỖI THẬT (bản 11.55, theo báo cáo người dùng — "DIO theo ngành
// hàng" luôn ra "Không có dữ liệu") — TRƯỚC ĐÂY tách STK_ID/DEPT_ID bằng
// splitEntityCode() (parse NGƯỢC từ entityCode = "<STK_ID>_<DEPT_ID>")
// thay vì đọc thẳng 2 cột Dimensions riêng (STK_ID/DEPT_ID) ĐÃ CÓ SẴN
// trong domain (xem dimensionColumns ở
// etl/scripts/seedTonKhoGtriNganhHangSync.js/seedNganhHangSync.js) — VIEW
// nguồn `V_HCRC_TONKHO_NGANHHANG`/`V_HCRC_DOANHTHU_NGANHHANG` build
// entityCode bằng `STK_ID + '_' + DEPT_ID` KHÔNG RTRIM STK_ID (STK_ID là
// cột CHAR cố định độ dài, tự đệm khoảng trắng cuối — ĐÚNG lớp lỗi đã gặp
// bản 10.89/9.58 ở domain khác) — splitEntityCode() lấy ra `stkId` CÒN
// NGUYÊN khoảng trắng đệm, KHÔNG BAO GIỜ khớp được khoá sạch của
// `stkLookup` (từ "Ánh xạ Điểm - STK_ID") → MỌI dòng bị `if (!info)
// continue` loại bỏ → báo cáo luôn rỗng. Đọc THẲNG `row.dimensions.STK_ID`
// (tự `.trim()`) đúng mẫu ĐÃ SỬA ở lib/doanhThuTongHopHcrcRunner.js (bản
// 10.89) thay vì parse lại từ entityCode.
function readStkId(dimensions) {
  const raw = dimensions && dimensions.STK_ID;
  return typeof raw === 'string' ? raw.trim() : raw;
}
function readDeptId(dimensions) {
  const raw = dimensions && dimensions.DEPT_ID;
  return typeof raw === 'string' ? raw.trim() : raw;
}

// Domain snapshot (KeepHistory=0) — luôn ĐÚNG 1 dòng/entityCode, không cần
// ROW_NUMBER/lọc theo ngày như domain giữ lịch sử (xem
// lib/reportFactsHelpers.js cho các domain CÓ lịch sử).
async function fetchTonKhoGiaTriRows(pool) {
  const result = await pool.request().query(`
    SELECT EntityCode, Dimensions, Measures
    FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE Domain = 'tonkho_gtri_nganhhang'
  `);
  return result.recordset.map(r => ({
    entityCode: typeof r.EntityCode === 'string' ? r.EntityCode.trim() : r.EntityCode,
    dimensions: JSON.parse(r.Dimensions || '{}'),
    measures: r.Measures ? JSON.parse(r.Measures) : {}
  }));
}

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maDiem', label: 'Mã điểm', width: 0.8 },
    { key: 'tenDiem', label: 'Tên điểm', width: 1.8 },
    { key: 'maNganhHang', label: 'Mã ngành', width: 0.8 },
    { key: 'tenNganhHang', label: 'Tên ngành', width: 1.6 },
    { key: 'giaTriTon', label: 'Giá trị tồn', width: 1.2 },
    { key: 'giaVonBinhQuanThang', label: 'Giá vốn BQ/tháng (3 tháng)', width: 1.4 },
    { key: 'dio', label: 'DIO (ngày)', width: 1 }
  ];
}

function toFilterSet(value) {
  if (!value) return null;
  const arr = Array.isArray(value) ? value : [value];
  return arr.length ? new Set(arr.map(String)) : null;
}

async function runDioNganhHangReport(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');

  const [tonKhoRows, diemMapping] = await Promise.all([
    fetchTonKhoGiaTriRows(pool),
    loadDiemStkMapping()
  ]);
  const stkLookup = buildStkIdLookup(diemMapping);
  // Kho (quy tắc A1) và cửa hàng đã đóng cửa không tính, cả tồn lẫn giá vốn hàng bán.
  const excludedStkIds = new Set([...buildKhoStkIdSet(diemMapping), ...await loadClosedStkIds(daysAgoISO(0))]);

  const to = daysAgoISO(0);
  const from = daysAgoISO(COGS_WINDOW_DAYS);
  const salesRowsRaw = await fetchAllReportRows(
    pool,
    { domain: 'doanhthu_nganhhang', filters: [{ field: 'eventDate', type: 'dateRange' }] },
    { eventDate: { from, to } }
  );
  // Giữ NGUYÊN cả `dimensions` (không chỉ `measures` như trước) — bản
  // 11.55 cần đọc row.dimensions.STK_ID/DEPT_ID trực tiếp (xem chú thích
  // readStkId()/readDeptId() ở trên), không parse lại từ entityCode nữa.
  const salesByEntity = new Map(
    aggregateDailyRowsByEntity(salesRowsRaw).map(r => [r.entityCode, r])
  );

  // Gộp theo (maDiem, DEPT_ID) — 1 mã Điểm có thể gồm nhiều mã kho STK_ID.
  const grouped = new Map();
  function upsert(maDiem, tenDiem, deptId, tenNganhHang) {
    const key = `${maDiem}|${deptId}`;
    let entry = grouped.get(key);
    if (!entry) {
      entry = { maDiem, tenDiem, deptId, tenNganhHang: null, giaTriTon: 0, giaVon90Ngay: 0 };
      grouped.set(key, entry);
    }
    if (tenDiem && !entry.tenDiem) entry.tenDiem = tenDiem;
    if (tenNganhHang && !entry.tenNganhHang) entry.tenNganhHang = tenNganhHang;
    return entry;
  }

  for (const row of tonKhoRows) {
    const stkId = readStkId(row.dimensions);
    if (!stkId) continue;
    const info = stkLookup.get(stkId);
    if (!info || excludedStkIds.has(stkId)) continue; // chưa khai "Ánh xạ Điểm - STK_ID" thì không đoán tên; Kho không tính
    const entry = upsert(info.maDiem, info.tenSieuThi, readDeptId(row.dimensions), row.dimensions.TenNganhHang);
    entry.giaTriTon += Number(row.measures.GiaTriTon) || 0;
  }
  for (const row of salesByEntity.values()) {
    const stkId = readStkId(row.dimensions);
    if (!stkId) continue;
    const info = stkLookup.get(stkId);
    if (!info || excludedStkIds.has(stkId)) continue;
    const doanhThu = Number(row.measures.DoanhThu) || 0;
    const laiGop = Number(row.measures.LaiGop) || 0;
    const entry = upsert(info.maDiem, info.tenSieuThi, readDeptId(row.dimensions), null);
    entry.giaVon90Ngay += (doanhThu - laiGop);
  }

  let rows = Array.from(grouped.values()).map(r => {
    const giaVonBinhQuanThang = (r.giaVon90Ngay / COGS_WINDOW_DAYS) * DAYS_PER_MONTH;
    const giaVonMoiNgay = giaVonBinhQuanThang / DAYS_PER_MONTH;
    const dio = giaVonMoiNgay > 0 ? r.giaTriTon / giaVonMoiNgay : null;
    return {
      maDiem: r.maDiem,
      tenDiem: r.tenDiem || `${r.maDiem} (chưa khai tên)`,
      maNganhHang: r.deptId,
      // SỬA (theo yêu cầu người dùng 17/12/2026, phát hiện lỗi thật "lọc/
      // xuất ra mã không ra tên") — TRƯỚC ĐÂY fallback thẳng về `r.deptId`
      // (mã ngành hàng thô, lặp lại Y HỆT cột "Mã ngành hàng" ngay trên,
      // dễ hiểu nhầm đã tra được tên thật) — đổi sang đúng câu người dùng
      // yêu cầu (KHÔNG lặp lại mã), đồng bộ với Forecast Post/Push Sale
      // (lib/forecastPostRunner.js, lib/pushSaleCore.js). Dòng `tenDiem`
      // ngay trên giữ NGUYÊN mẫu "(chưa khai tên)" — đó là quy ước riêng
      // cho TÊN SIÊU THỊ đã có từ trước (etl.DiemStkMapping), không thuộc
      // phạm vi sửa lỗi này.
      tenNganhHang: r.tenNganhHang || 'Không có tên ngành hàng trên hệ thống',
      giaTriTon: Math.round(r.giaTriTon),
      giaVonBinhQuanThang: Math.round(giaVonBinhQuanThang),
      dio: dio === null ? null : Math.round(dio * 10) / 10
    };
  });

  const maDiemFilter = toFilterSet(filterValues.maDiem);
  if (maDiemFilter) rows = rows.filter(r => maDiemFilter.has(r.maDiem));
  const maNganhHangFilter = toFilterSet(filterValues.maNganhHang);
  if (maNganhHangFilter) rows = rows.filter(r => maNganhHangFilter.has(r.maNganhHang));

  rows.sort((a, b) => (a.tenDiem || '').localeCompare(b.tenDiem || '') || (a.maNganhHang || '').localeCompare(b.maNganhHang || ''));
  const columns = describeColumns();
  // assignSttIfPresent() PHẢI chạy TRƯỚC applyDisplayCap() (SỬA LỖI THẬT
  // phát hiện qua review độc lập bản 12.11 — trước đó vô tình đổi thứ tự
  // khi thêm dòng "Tổng cộng", khiến STT đánh số LẠI TỪ 1 mỗi trang thay vì
  // đúng vị trí thật nếu sau này có `pagination.page > 1`) — đánh số trên
  // TOÀN BỘ `rows` trước, applyDisplayCap() chỉ cắt mảng, giữ nguyên STT đã
  // gán đúng theo từng dòng.
  assignSttIfPresent(rows, columns);

  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  // Dòng "Tổng cộng" (bản 12.11, theo yêu cầu người dùng — rà soát toàn bộ
  // báo cáo có giá trị tiền, thiếu dòng Tổng) — CHỈ cộng "Giá trị tồn",
  // KHÔNG cộng "DIO (ngày)"/"Giá vốn BQ/tháng" (đều là chỉ số BÌNH QUÂN/
  // tỷ lệ theo thời gian, cộng dồn qua nhiều mã Điểm×ngành hàng ra số vô
  // nghĩa — mirror đúng nguyên tắc loại `DonGia` ở
  // lib/purchaseOrderRunner.js:appendGrandTotal()). Cộng trên TOÀN BỘ
  // `rows` (trước khi applyDisplayCap() cắt hiển thị web).
  if (rows.length) {
    const tongGiaTriTon = sumNumericField(rows, 'giaTriTon');
    cappedRows.push({
      tenDiem: 'Tổng cộng',
      giaTriTon: tongGiaTriTon,
      __isSubtotal: true,
      __isGrandTotal: true
    });
  }
  // periodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo cáo
  // đều phải thể hiện khoảng thời gian") — báo cáo này KHÔNG có bộ lọc
  // ngày (chỉ maDiem/maNganhHang) — "Giá vốn BQ/tháng" LUÔN tính theo
  // COGS_WINDOW_DAYS ngày gần nhất TÍNH ĐẾN HÔM NAY (from/to ở trên), còn
  // "Giá trị tồn" là snapshot TẠI THỜI ĐIỂM HIỆN TẠI — nêu rõ cả 2 để
  // tránh hiểu nhầm DIO áp dụng cho 1 "kỳ" cố định như báo cáo khác.
  const freshness = await describeFreshness(pool, ['tonkho_gtri_nganhhang'], 'Giá trị tồn');
  const periodLabel = `Giá vốn BQ tính theo ${COGS_WINDOW_DAYS} ngày gần nhất (${formatDateVN(from, '/')} - ${formatDateVN(to, '/')}) · ${freshness.label}`;
  return { columns, rows: cappedRows, warnings: [...freshness.warnings, ...(warnings || [])], columnGroups: null, standaloneColumnColors: null, periodLabel };
}

module.exports = { runDioNganhHangReport, describeColumns };
