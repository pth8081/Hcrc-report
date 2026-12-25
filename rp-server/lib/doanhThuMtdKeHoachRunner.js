// lib/doanhThuMtdKeHoachRunner.js — SourceType='doanhThuMtdKeHoach': báo
// cáo "Theo dõi doanh thu MTD theo kế hoạch" — GỘP 3 ReportId cũ (Toàn
// chuỗi/LFL/NSO) THÀNH 1 (bản 11.52, theo yêu cầu người dùng — đối chiếu
// file mẫu thật "0_Thực đạt MTD..." đơn vị gửi) — xem
// bc-doanhthu-mtd-ke-hoach.md. 3 dòng tổng hợp (Tổng toàn chuỗi/NSO/LFL)
// LUÔN hiện CÙNG 1 báo cáo (KHÔNG còn cần chọn riêng từng ReportId theo
// loaiSieuThi như trước — 2 ReportId cũ `bc-doanhthu-mtd-lfl`/
// `bc-doanhthu-mtd-nso` đã chuyển IsActive=0, xem
// scripts/seedDoanhThuMtdKeHoachReports.js) — ĐẶT Ở CUỐI bảng (bản 11.52
// ban đầu đặt ĐẦU bảng theo đúng bố cục file mẫu gốc; bản 12.16 đổi xuống
// CUỐI theo yêu cầu người dùng — xem chú thích chi tiết tại nơi ráp
// `cappedRows` bên dưới).
//
// NGUỒN DỮ LIỆU — PHẦN TỰ ĐỘNG (không cần nhập tay gì thêm):
//   - "Thực đạt" TỔNG — domain ĐÃ CÓ `doanhthu_chinhanh` (dùng CHUNG 4 báo
//     cáo "Doanh thu cuối ngày" LDTD/HCRC) — xem CHÚ THÍCH CŨ bên dưới cho
//     lý do CỘNG DỒN/remap qua lib/diemStkMapping.js.
//   - "Thực đạt" TÁCH Bán lẻ/B2B — domain ĐÃ CÓ `doanhthu_nganhhang`
//     (1 dòng/siêu thị/NGÀNH HÀNG/ngày, có sẵn 2 measure DoanhThuBanLe/
//     DoanhThuBanBuon — xem VIEW "Doanh thu tổng hợp theo siêu thị HCRC") —
//     CỘNG DỒN theo STK_ID (bỏ DEPT_ID) rồi remap về mã Điểm, ĐÚNG mẫu
//     lib/doanhThuTongHopHcrcRunner.js:sumNganhHangByStk()/
//     remapStkMeasuresToMaDiem() (viết lại ở đây thay vì import — mỗi
//     runner tự chứa logic riêng, ĐÚNG quy ước đang dùng khắp
//     rp-server/lib/*.js, xem brgWeeklyPostCore.js/khachHangTuanRunner.js).
//     ⚠️ LƯU Ý: "Thực đạt TỔNG" (cột I) LUÔN lấy từ `doanhthu_chinhanh`
//     (nguồn ĐÃ qua kiểm chứng từ 4 báo cáo Doanh thu cuối ngày) làm SỐ
//     GỐC — "Bán lẻ"/"B2B" (cột J/K) lấy từ `doanhthu_nganhhang` CHỈ để
//     HIỂN THỊ chi tiết, có thể lệch vài đồng so với J+K=I do 2 VIEW nguồn
//     khác nhau (làm tròn/thời điểm đồng bộ) — KHÔNG coi J+K phải khớp
//     tuyệt đối I.
//   - "Bill" (số giao dịch) — domain ĐÃ CÓ `giaodich_chinhanh` (khoá BU_ID
//     = mã Điểm gốc, dịch qua closedStores.js:sumTransactionsByStore(),
//     KHÔNG qua remapRowsToDiem()).
//   - So tháng trước (M-1)/So cùng kỳ năm trước (N-1) — CÙNG domain
//     `doanhthu_chinhanh`, dịch khoảng ngày lùi 1 tháng/1 năm. Bán lẻ/Bán
//     buôn của 2 kỳ này: domain `doanhthu_nganhhang` (bản 14.88).
//   - LFL/NSO — `etl.NsoStores` (lib/nsoStores.js:loadNsoMaDiemSet(), ĐÃ CÓ
//     SẴN, dùng CHUNG với 2 báo cáo "Doanh thu theo ngành hàng").
//   - CTTV/Horeca/Khách buôn (bản mới — xem mục 2j của bc-*.md, KHÔNG còn
//     nhập tay như trước) — domain ĐÃ CÓ `banbuon_chitiet` (phục vụ báo
//     cáo "Bán buôn chi tiết theo khách hàng", bản 10.81), group theo
//     `CapKhach` (= `dbo.DEALER.CS_LEVEL`: 1=Horeca, 2=CTTV, 3=Khách
//     buôn) — xem BANBUON_DOMAIN/fetchBanBuonByMaDiem() bên dưới.
//
// NGUỒN DỮ LIỆU — PHẦN NHẬP TAY (bản 11.52, theo xác nhận người dùng — up
// file Excel mỗi kỳ, KHÔNG có ở DSMART16): TÁI DÙNG NGUYÊN domain/cơ chế
// `sales-targets-doanhthu-mtd` đã có (dwh.SalesTargets, định dạng "generic"
// — xem etl/lib/salesTargetsImport.js:parseGenericShape(), 2 cột bắt buộc
// "MaSieuThi"+"Thang", CÁC CỘT SAU TUỲ Ý — KHÔNG cần sửa code import, chỉ
// cần thêm cột vào file Excel upload) — các cột MỚI (TUỲ CHỌN, để trống
// vẫn chạy được, hiện "—"):
//   - ChiTieuBanLe/ChiTieuB2B — tách Chỉ tiêu Bán lẻ/B2B (ChiTieuDoanhThu
//     cũ vẫn là Chỉ tiêu TỔNG, giữ nguyên bắt buộc như trước).
//   - CTTV/Horeca/KhachBuon — 3 cột vẫn upload được (hạ tầng import KHÔNG
//     đổi) nhưng KHÔNG CÒN ĐƯỢC ĐỌC (bản mới, xem mục ngay trên — 3 chỉ
//     số này nay TÍNH TỰ ĐỘNG từ domain `banbuon_chitiet`, không phải
//     Excel nữa) — GIỮ LẠI trong hạ tầng nhập chỉ để không phá vỡ file
//     Excel cũ người dùng đã lưu, không có tác dụng gì với báo cáo.
//   - UocThucHienBanLe/UocThucHienBanBuon — "Ước thực hiện cuối tháng" do
//     QLKV tự ước tính mỗi kỳ (KHÔNG tính tự động được — số liệu NHẬN ĐỊNH
//     kinh doanh, không phải số liệu phát sinh trên DSMART16).
//
// ⚠️ CHƯA LÀM (phạm vi v1, theo đúng những gì đã xác nhận có nguồn/ cơ chế
// nhập — xem VERSION.md bản 11.52 cho lý do): "Ước thực hiện theo trend"
// (khác "Ước thực hiện cuối tháng" ở trên — trend tính theo trung bình
// ngày thực hiện x30, cần thêm "Buôn trong lẻ" + số ngày thực hiện thực
// tế), "Buôn trong lẻ", "Sữa 3A đợt 1" (theo dõi RIÊNG 1 đợt khuyến mãi cụ
// thể, không phải khái niệm chung của báo cáo MTD) — báo lại nếu cần làm
// thêm.
const { getPool } = require('../db');
const { fetchAllReportRows, aggregateDailyRowsByEntity, resolveRequestedRange } = require('./compositeReportRunner');
const { eventDateKey, dedupeReportRows } = require('./reportFactsHelpers');
const { fetchTargetRows, aggregateTargetRowsByEntity } = require('./salesTargetsReader');
const { remapRowsToDiem, buildStkIdLookup } = require('./diemStkMapping');
const { loadStoreScope } = require('./storeScope');
const { loadRevenueStores, revenueDaysOf, loadClosedStoreBills, sumTransactionsByStore, addClosedStoresNote, earliestFrom, CLOSED_GROUP_LABEL } = require('./closedStores');
const { bucketByDay } = require('./doanhThuTongHopHcrcRunner');
const { loadNsoMaDiemSet } = require('./nsoStores');
const { assignSttIfPresent, applyDisplayCap } = require('./reportCellFormat');
const { loadB2BTrongLeSkus, matchesScope, getLastLoadError: getB2BTrongLeLoadError } = require('./b2bTrongLeSkus');
const {
  getCustomComparisonRange, buildCustomComparisonColumns,
  buildCustomComparisonGroup, appendCustomComparisonNote,
} = require('./customComparisonHelper');

const ACTUAL_DOMAIN = 'doanhthu_chinhanh';
const NGANHHANG_DOMAIN = 'doanhthu_nganhhang';
const TRANSACTION_DOMAIN = 'giaodich_chinhanh';
const TARGET_DOMAIN = 'sales-targets-doanhthu-mtd';
// B2B_DOMAIN (bản mới, theo yêu cầu người dùng — tách doanh thu "B2B trong
// lẻ" khỏi "Bán lẻ") — xem rp-server/lib/b2bTrongLeSkus.js +
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
// cao (Script A+B, DSMART16 + DSMART16_EOM).sql".
const B2B_DOMAIN = 'donhang_sku_caogiatri';
const NGANHHANG_MEASURE_KEYS = ['DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon'];
// BANBUON_DOMAIN (bản mới, theo yêu cầu người dùng — khôi phục CTTV/Horeca/
// Khách buôn TỰ ĐỘNG, thay cho nhập tay đã TẮT ở bản trước vì không đáng
// tin) — TÁI DÙNG NGUYÊN domain `banbuon_chitiet` ĐÃ CÓ SẴN, đồng bộ mỗi 15
// phút (phục vụ báo cáo "Bán buôn chi tiết theo khách hàng", bản 10.81 —
// xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Bán buôn chi tiết
// theo khách hàng (DSMART16 trung tâm).sql") — KHÔNG cần VIEW/job đồng bộ
// mới. VIEW đó đã JOIN SẴN `dbo.DEALER.CS_LEVEL` (cột `CapKhach`) — ánh xạ
// ĐÚNG xác nhận người dùng: 1=Horeca, 2=CTTV, 3=Khách buôn.
const BANBUON_DOMAIN = 'banbuon_chitiet';
const CAP_KHACH_HORECA = 1;
const CAP_KHACH_CTTV = 2;
const CAP_KHACH_KHACH_BUON = 3;

function firstOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-01`;
}

// Giờ Việt Nam (UTC+7) — mirror compositeReportRunner.js:vietnamTodayISO()
// (hàm đó KHÔNG được export, viết lại y hệt — đủ đơn giản để không cần sửa
// file dùng chung chỉ để lộ thêm 1 hàm ngày tháng).
function vietnamTodayISO() {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function shiftYearISO(dateStr, years) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

// addDaysISO/periodDayCount (bản mới, theo yêu cầu người dùng — "M-1 và
// Y-1 phải so sánh với dải ngày đã chọn, không phải cả năm hoặc cả tháng,
// quy tắc như các báo cáo khác") — THAY `shiftMonthISO()` cũ (SỬA LỖI
// THẬT, phát hiện qua báo cáo người dùng: chọn dải ngày 01/12-31/12/2026
// (31 ngày) ra tiêu đề "So tháng trước: 01/11/2026 – 01/12/2026" — SAI,
// lấn 1 ngày sang tháng 12 vì `shiftMonthISO()` lùi THÁNG theo lịch
// (Date.UTC(y, m-1-1, 31)) chứ không lùi ĐÚNG SỐ NGÀY đã chọn — tháng 11
// chỉ có 30 ngày nên "31/11" tự đẩy thành "01/12", khiến M-1 THỪA 1 ngày
// và LẤN vào đúng ngày đầu của M, gây trùng/lệch số khi so sánh) — ĐÚNG
// mẫu `computePeriods()` đã dùng ở `lib/pushSaleCore.js` (bản 12.17): M-1
// LUÔN cùng SỐ NGÀY với M, lùi liền kề ngay trước `range.from` — không còn
// phụ thuộc độ dài tháng dương lịch. Y-1 (shiftYearISO(), giữ nguyên
// KHÔNG đổi) không gặp lỗi này vì cùng tháng/ngày 2 năm hầu như luôn cùng
// số ngày (trừ 29/2 năm nhuận — rủi ro biên đã CHẤP NHẬN từ trước).
function addDaysISO(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function periodDayCount(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  return Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
}

// formatDateVN (bản 11.35, theo yêu cầu người dùng — rà soát hiển thị
// khoảng ngày đang xem) — cơ chế token "{ngayBaoCao}" (lib/reportTitleDate.js)
// KHÔNG áp dụng đúng được ở đây vì mặc định khi KHÔNG chọn bộ lọc là MTD
// (đầu tháng → hôm nay, xem resolveMtdRange()), KHÁC mặc định "hôm nay" 1
// ngày của resolveRequestedRange() dùng cho token đó.
function formatDateVN(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function resolveMtdRange(filterValues) {
  if (filterValues.eventDate && (filterValues.eventDate.from || filterValues.eventDate.to)) {
    return resolveRequestedRange(filterValues);
  }
  const today = vietnamTodayISO();
  return { from: firstOfMonth(today), to: today };
}

function pctOrNull(numerator, denominator) {
  if (!denominator) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// isKhoMaDiem (bản mới, 21/12/2026, theo yêu cầu người dùng — SỬA LỖI
// THẬT: báo cáo này trước đây duyệt TOÀN BỘ etl.DiemStkMapping (qua
// remapRowsToDiem()/buildStkIdLookup(), xem lib/diemStkMapping.js) KHÔNG
// hề lọc LoaiChuoi='KHO' — khiến "Thực đạt (MTD) — Tổng" của dòng "Tổng
// toàn chuỗi" LỚN HƠN đúng (Doanh thu khối Mart + Doanh thu khối
// Minimart) của "Báo cáo doanh thu cuối ngày" CÙNG kỳ (báo cáo đó ĐÃ lọc
// Kho đúng qua `excludeValues: ['KHO']` ở lib/compositeReportRunner.js
// từ bản 11.3) — người dùng đối chiếu 2 báo cáo cùng kỳ phát hiện lệch
// ~116,883,000đ, đúng bằng doanh thu Kho bị lẫn vào. Theo ĐÚNG quy tắc
// CLAUDE.md "Mọi báo cáo (TRỪ 'Báo cáo tổng hợp doanh thu siêu thị'
// HCRC/LĐTĐ) PHẢI LOẠI TRỪ Kho" — báo cáo này KHÔNG nằm trong 2 ngoại lệ
// đó nên PHẢI loại trừ Kho ở MỌI tổng (Tổng toàn chuỗi/NSO/LFL + từng
// dòng siêu thị), dùng CHUNG đúng 1 hàm này ở MỌI nơi gộp theo mã Điểm
// trong file — xem các điểm gọi bên dưới (fetchActualTotalMap/
// fetchBanBuonByMaDiem/fetchB2BTrongLeByMaDiem/fetchB2BTrongLeChiTiet).
function isKhoMaDiem(diemMapping, maDiem) {
  const info = diemMapping.get(maDiem);
  // So khớp CHÍNH XÁC (KHÔNG .toUpperCase()) — ĐÚNG mẫu
  // `groupBy.excludeValues: ['KHO']` ở lib/compositeReportRunner.js
  // (dùng cho "Báo cáo doanh thu cuối ngày", so khớp CHÍNH XÁC chuỗi
  // `LoaiChuoi` thô, không chuẩn hoá) — review độc lập phát hiện: nếu
  // 2 nơi dùng 2 cách so khớp KHÁC NHAU (1 nơi chuẩn hoá hoa/thường, 1
  // nơi không), admin lỡ khai "Kho" (không viết hoa) sẽ bị 2 báo cáo xử
  // lý KHÁC NHAU — lại tạo ra ĐÚNG lớp lệch số mà bản sửa này muốn dẹp.
  return !!info && info.loaiChuoi === 'KHO';
}

// sumNganhHangByStk/remapStkMeasuresToMaDiem (bản 11.52) — ĐÚNG mẫu
// lib/doanhThuTongHopHcrcRunner.js (viết lại ở đây, không import — xem chú
// thích đầu file). domain `doanhthu_nganhhang` khoá (STK_ID, DEPT_ID, ngày)
// — PHẢI cộng dồn bỏ DEPT_ID mới ra đúng 1 dòng/siêu thị.
function sumNganhHangByStk(rows) {
  const byStk = new Map();
  for (const row of rows) {
    const stkId = row.dimensions && row.dimensions.STK_ID && row.dimensions.STK_ID.trim();
    if (!stkId) continue;
    let acc = byStk.get(stkId);
    if (!acc) { acc = {}; byStk.set(stkId, acc); }
    const m = row.measures || {};
    for (const key of NGANHHANG_MEASURE_KEYS) acc[key] = (acc[key] || 0) + (m[key] || 0);
    if (num(m.DoanhThu) && num(m.DoanhThuBanLe) === null) acc.dongChuaTach = (acc.dongChuaTach || 0) + 1;
  }
  return byStk;
}
function remapStkMeasuresToMaDiem(byStk, diemMapping) {
  const rowsForRemap = [...byStk.entries()].map(([stkId, measures]) => ({ entityCode: stkId, dimensions: {}, measures }));
  const diemRows = remapRowsToDiem(rowsForRemap, diemMapping, false);
  const out = new Map();
  for (const r of diemRows) out.set(r.entityCode, r.measures || {});
  return out;
}

// Bán lẻ/Bán buôn của kỳ so sánh (M-1, Y-1), cùng cách tính với kỳ hiện tại. Dòng lịch sử đồng bộ trước khi có 2 số đo này
// thì chưa tách được: trả null cho siêu thị đó thay vì coi là 0.
async function fetchBanLeBanBuonMap(pool, range, diemMapping) {
  const raw = await fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  const byMaDiem = remapStkMeasuresToMaDiem(sumNganhHangByStk([...bucketByDay(raw).values()].flat()), diemMapping);
  return new Map([...byMaDiem].map(([maDiem, m]) => [maDiem, m.dongChuaTach
    ? { banLe: null, banBuon: null }
    : { banLe: num(m.DoanhThuBanLe), banBuon: num(m.DoanhThuBanBuon), tong: num(m.DoanhThu) }]));
}

// Cảnh báo cho 1 kỳ so sánh. soLieu: [{ ten, tong: cột "Thực hiện", leBuon: số bán lẻ, bán buôn của kỳ đó }], 1 phần tử/siêu thị. So với tổng
// của chính domain ngành hàng (gồm cả mã 232, không thuộc bán lẻ hay bán buôn) nên chỉ báo khi thật sự thiếu ngày đồng bộ.
function pastSplitWarnings(ky, soLieu) {
  const keTen = (list) => list.slice(0, 5).map(x => x.ten).join(', ') + (list.length > 5 ? ` và ${list.length - 5} siêu thị khác` : '');
  const chuaTach = soLieu.filter(x => x.tong && (!x.leBuon || x.leBuon.banLe === null));
  const lech = soLieu.filter(x => x.tong && !chuaTach.includes(x) && Math.abs(x.tong - x.leBuon.tong) > Math.abs(x.tong) * 0.005);
  const out = [];
  if (chuaTach.length) out.push(`Kỳ ${ky}: chưa có số tách bán lẻ, bán buôn của ${keTen(chuaTach)}. Ô của siêu thị này và dòng tổng ở các cột bán lẻ, bán buôn, "Thực đạt bán lẻ khi trừ B2B trong lẻ" để trống.`);
  if (lech.length) out.push(`Kỳ ${ky}: doanh thu theo ngành hàng lệch hơn 0,5% so với cột "Thực hiện" ở ${keTen(lech)}. Số bán lẻ, bán buôn của kỳ này có thể chưa đủ ngày.`);
  return out;
}

// Trả { map: Doanh thu theo siêu thị, days: những ngày siêu thị có doanh thu được tính, để đếm bill đúng cùng phạm vi (bản 14.86) }.
async function fetchActualTotalMap(pool, stores, range) {
  const diemMapping = stores.mapping;
  const raw = await fetchAllReportRows(pool, { domain: ACTUAL_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  // .filter(...) loại Kho (xem isKhoMaDiem() — SỬA LỖI THẬT, bản mới) —
  // vòng lặp CHÍNH xây `rows` ở runDoanhThuMtdKeHoach() chỉ duyệt
  // actualByDiem.values() (xem GIỚI HẠN ĐÃ BIẾT ở đó), nên lọc Kho NGAY
  // TỪ ĐÂY loại Kho khỏi MỌI thứ dùng actualByDiem/lastYearMap/
  // lastMonthMap/customMap (dòng dữ liệu + 3 dòng tổng hợp Tổng toàn
  // chuỗi/NSO/LFL), không cần lọc lại ở nơi khác.
  const map = new Map(remapRowsToDiem(aggregateDailyRowsByEntity(raw), diemMapping, false)
    .filter(r => !isKhoMaDiem(diemMapping, r.entityCode))
    .map(r => [r.entityCode, r]));
  return { map, days: revenueDaysOf(raw, stores) };
}

// fetchB2BTrongLeByMaDiem (SỬA bản 12.37, theo yêu cầu người dùng — ngưỡng
// kinh doanh "5 triệu"/"6 triệu" không còn cố định trong VIEW nữa, chuyển
// hẳn sang cột GiaTriDieuKien RIÊNG từng mã hàng trong etl.B2BTrongLeSkus,
// đổi được qua etl-admin KHÔNG cần sửa/chạy lại VIEW — xem chú thích đầu
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Đơn hàng SKU giá trị
// cao...sql"). domain `donhang_sku_caogiatri` giờ khoá "STK_ID_MaHang_
// NGÀY_TRANS_NUM" (CẢ NGÀY — thiếu ngày sẽ bị cộng gộp SAI 2 đơn hàng
// khác ngày trùng TRANS_NUM, xem chú thích đầy đủ ở VIEW nguồn) — MỖI ĐƠN
// HÀNG 1 dòng riêng (KHÔNG gộp theo ngày như trước) để so ĐÚNG giá trị
// TỪNG đơn với GiaTriDieuKien của ĐÚNG mã hàng đó — VIEW
// nguồn chỉ còn lọc 1 "sàn kỹ thuật" 1.000.000đ cố định (thấp hơn MỌI
// ngưỡng kinh doanh hợp lệ), KHÔNG phải ngưỡng thật. Dịch STK_ID -> mã
// Điểm qua buildStkIdLookup() (ĐÚNG mẫu dùng cho dữ liệu "vận hành" không
// có khái niệm cùng kỳ năm trước riêng — xem chú thích hàm đó ở
// diemStkMapping.js; báo cáo NÀY cũng dùng `useCu=false` thống nhất cho CẢ
// 3 kỳ hiện tại/M-1/Y-1, giống actualByDiem/lastYearMap/lastMonthMap ở
// trên, KHÔNG áp dụng kiểm tra "đổi mã kho" riêng cho Y-1).
// b2bSkuMap = kết quả loadB2BTrongLeSkus() (Map<maHang, {maDiemApDung,
// maDiemLoaiTru, nguongGiaTri}>) — mã hàng KHÔNG nằm trong danh sách này,
// không áp dụng đúng mã Điểm, HOẶC giá trị đơn hàng KHÔNG vượt
// nguongGiaTri của đúng mã hàng đó, bị loại khỏi tổng (CHƯA phải B2B
// trong lẻ, vẫn tính nguyên vào Bán lẻ như cũ).
async function fetchB2BTrongLeByMaDiem(pool, range, stkIdLookup, b2bSkuMap, stores) {
  const raw = await fetchAllReportRows(pool, { domain: B2B_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  const aggregated = aggregateDailyRowsByEntity(raw);
  const byMaDiem = new Map();
  for (const row of aggregated) {
    const stkId = row.dimensions && row.dimensions.STK_ID;
    // maHang/maHangHienThi (SỬA LỖI THẬT bản mới, phát hiện qua người dùng
    // báo cáo nghiệp vụ thấy nhiều B2B trong lẻ mỗi tháng nhưng báo cáo ra
    // 0, xác nhận bằng SQL thật đối chiếu SKU_DEF) — VIEW nguồn xuất CẢ 2:
    // `MaHang` = SKU_ID (mã nội bộ DSMART, vd "292163670000"), `MaHangHienThi`
    // = SKU_CODE (ĐÃ RTRIM, vd "2002216367" — mirror đúng tên cột đã dùng ở
    // domain `doanhthu_sku_nganhhang`). etl.B2BTrongLeSkus.MaHang (66 mã
    // người dùng khai) LUÔN là SKU_CODE — khớp qua CẢ 2 cột, ưu tiên
    // MaHangHienThi trước (đúng ý nghĩa thật), rơi về MaHang nếu thiếu
    // (dòng dữ liệu CŨ đồng bộ TRƯỚC khi sửa lỗi này, chưa resync lại).
    const maHang = (row.dimensions && row.dimensions.MaHangHienThi) || (row.dimensions && row.dimensions.MaHang);
    const stkInfo = stkId ? stkIdLookup.get(stkId) : null;
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    if (!maDiem || !maHang) continue;
    // isKhoMaDiem() (bản mới, 21/12/2026) — Kho KHÔNG tính B2B trong lẻ,
    // phòng vệ CHẮC CHẮN (ĐÚNG tinh thần chung của báo cáo: Kho loại trừ
    // hẳn khỏi MỌI tổng theo mã Điểm) dù trên thực tế giá trị đọc ra ở
    // đây CHỈ được dùng trong vòng lặp CHÍNH (đã lọc Kho từ
    // fetchActualTotalMap()) — xem isKhoMaDiem().
    if (isKhoMaDiem(stores.mapping, maDiem)) continue;
    const skuInfo = b2bSkuMap.get(maHang);
    if (!skuInfo || !matchesScope(skuInfo, stores.maDiemOf(maDiem))) continue;
    // So ngưỡng với AmountSoNguong (= AMOUNT CHƯA gồm SURPLUS, ĐÚNG đơn vị
    // người dùng xác nhận) — KHÁC value cộng dồn vào tổng (= GiaTriDonHang
    // = AMOUNT+SURPLUS, ĐÚNG công thức "doanhThu" để cộng/trừ thẳng với cột
    // "Thực đạt — Bán lẻ"/"Thực đạt — B2B"). 1 dòng/1 đơn hàng (xem VIEW
    // nguồn) — so ĐÚNG giá trị đơn này với ngưỡng RIÊNG của mã hàng.
    const amountSoSanh = (row.measures && row.measures.AmountSoNguong) || 0;
    if (amountSoSanh <= skuInfo.nguongGiaTri) continue;
    const value = (row.measures && row.measures.GiaTriDonHang) || 0;
    byMaDiem.set(maDiem, (byMaDiem.get(maDiem) || 0) + value);
  }
  return byMaDiem;
}

// fetchBanBuonByMaDiem (bản mới) — CTTV/Horeca/Khách buôn, xem chú thích
// BANBUON_DOMAIN ở trên. entityCode của domain này là
// "STK_ID_OSTK_ID_SKU_ID" (1 dòng/siêu thị/khách buôn/mã hàng/ngày, xem
// VIEW nguồn) — `aggregateDailyRowsByEntity()` cộng dồn ĐÚNG theo entity đó
// qua cả khoảng ngày, dimensions STK_ID/CapKhach giữ nguyên ổn định trong 1
// entity (không đổi theo ngày) nên lấy lại được sau khi cộng dồn. Đây là
// THÔNG TIN THAM KHẢO RIÊNG theo loại khách hàng bán buôn (TRANS_CODE
// 211/212, đo bằng `DoanhThu` = CHƯA gồm VAT, ĐÚNG đơn vị "Thực đạt" dùng
// xuyên suốt báo cáo này). 3 số này cộng lại phải bằng "Thực đạt (MTD) —
// B2B" (cùng 211 trừ 212, bản 14.91), trừ phần chưa phân hạng ở dưới.
// Trả thêm `unclassifiedTotal` (SỬA theo review độc lập — bản đầu ÂM
// THẦM bỏ qua doanh thu của khách có `CapKhach` KHÁC 1/2/3, kể cả NULL
// (chưa phân hạng trên `dbo.DEALER`) — im lặng làm 3 cột CTTV/Horeca/Khách
// buôn hụt mất 1 phần tiền thật mà không ai biết, đúng lớp lỗi "số liệu
// không đáng tin" đã khiến tính năng này bị tắt trước đây) — CỘNG DỒN
// riêng, báo ra 1 cảnh báo DUY NHẤT (xem nơi gọi) thay vì thêm hẳn 1 cột
// "Khác" vào báo cáo (3 cột hiện có đã đủ theo đúng file mẫu gốc).
async function fetchBanBuonByMaDiem(pool, range, stkIdLookup, stores, scope) {
  const raw = await fetchAllReportRows(pool, { domain: BANBUON_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range });
  // KHÔNG dùng `aggregateDailyRowsByEntity()` ở đây (SỬA theo review độc
  // lập, lỗi THẬT) — hàm đó gộp CẢ KỲ thành 1 dòng/entity rồi chỉ GIỮ 1
  // GIÁ TRỊ dimension bất kỳ cho cả kỳ (xem chú thích "tìm giá trị khác
  // null đầu tiên" trong hàm đó, đúng cho dimension ỔN ĐỊNH như STK_ID —
  // SAI cho `CapKhach`, VẪN CÓ THỂ ĐỔI GIỮA KỲ nếu admin sửa lại
  // `dbo.DEALER.CS_LEVEL` của khách hàng đó — xem bc-doanhthu-mtd-ke-hoach.md
  // mục 2j). Nếu dùng hàm đó, TOÀN BỘ doanh thu cả tháng của khách hàng
  // này có thể bị gán NHẦM hết vào 1 CapKhach (thứ tự dòng trả về từ SQL
  // không đảm bảo theo ngày) dù chỉ ĐÚNG 1 phần số ngày trong tháng mang
  // CapKhach đó — "số liệu không đáng tin" ĐÚNG lớp lỗi đã khiến tính
  // năng này từng bị tắt, chỉ khác nguyên nhân. Tự khử trùng (entity,
  // ngày) giữ `syncedAt` mới nhất (ĐÚNG bước 1 của `aggregateDailyRowsByEntity()`,
  // viết lại tay vì hàm đó không tách riêng được bước này) RỒI cộng dồn
  // TRỰC TIẾP theo ĐÚNG `CapKhach` của TỪNG NGÀY — không gộp dimension
  // trước khi cộng tiền.
  const byEntityDate = new Map();
  for (const row of raw) {
    if (!row.entityCode) continue;
    const key = `${row.entityCode}|${eventDateKey(row.eventDate)}`;
    const existing = byEntityDate.get(key);
    if (!existing || (row.syncedAt && (!existing.syncedAt || row.syncedAt > existing.syncedAt))) {
      byEntityDate.set(key, row);
    }
  }
  const byMaDiem = new Map();
  let unclassifiedTotal = 0;
  for (const row of byEntityDate.values()) {
    const stkId = row.dimensions && row.dimensions.STK_ID;
    if (scope && !scope.hasStk(stkId)) continue;
    if (stkId && stores.excludedStkIds.has(String(stkId).trim())) continue; // cửa hàng đã đóng cửa, không phải lỗi phân hạng
    const stkInfo = stkId ? stkIdLookup.get(stkId) : null;
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    const doanhThu = (row.measures && row.measures.DoanhThu) || 0;
    // STK_ID chưa có trong etl.DiemStkMapping (vd siêu thị mới mở, chưa
    // khai ánh xạ) — CŨNG cộng vào unclassifiedTotal (SỬA theo review độc
    // lập) — tránh lặp lại ĐÚNG lớp lỗi "mất tiền lặng lẽ" ở trường hợp
    // KHÁC (STK_ID không map được, thay vì CapKhach sai) dù cùng hệ quả.
    if (!maDiem) { unclassifiedTotal += doanhThu; continue; }
    // isKhoMaDiem() (bản mới, 21/12/2026) — Kho LOẠI TRỪ HẲN, KHÔNG cộng
    // vào unclassifiedTotal (đó là cảnh báo "chưa phân hạng được"/"thiếu
    // ánh xạ", KHÁC HẲN "cố ý không tính" — gộp chung sẽ hiện cảnh báo SAI
    // cho admin tưởng CTTV/Horeca/Khách buôn đang thiếu dữ liệu ánh xạ, dù
    // thực ra chỉ là doanh thu Kho đúng cần loại).
    if (isKhoMaDiem(stores.mapping, maDiem)) continue;
    const capKhach = Number(row.dimensions && row.dimensions.CapKhach);
    let acc = byMaDiem.get(maDiem);
    if (!acc) { acc = { cttv: 0, horeca: 0, khachBuon: 0 }; byMaDiem.set(maDiem, acc); }
    if (capKhach === CAP_KHACH_HORECA) acc.horeca += doanhThu;
    else if (capKhach === CAP_KHACH_CTTV) acc.cttv += doanhThu;
    else if (capKhach === CAP_KHACH_KHACH_BUON) acc.khachBuon += doanhThu;
    else unclassifiedTotal += doanhThu;
  }
  return { byMaDiem, unclassifiedTotal };
}

function describeColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maDiem', label: 'Mã điểm', width: 0.8 },
    { key: 'tenDiem', label: 'Tên điểm', width: 1.8 },
    { key: 'chiTieuTong', label: 'Chỉ tiêu — Tổng', width: 1.1 },
    { key: 'chiTieuBanLe', label: 'Chỉ tiêu — Bán lẻ', width: 1.1 },
    { key: 'chiTieuB2B', label: 'Chỉ tiêu — B2B', width: 1.1 },
    { key: 'thucDatTong', label: 'Thực đạt (MTD) — Tổng', width: 1.1 },
    // Bán lẻ/B2B (SỬA bản mới, 17/12/2026, theo yêu cầu người dùng) — 2
    // cột này LẤY THẲNG số của domain `doanhthu_nganhhang`
    // (DoanhThuBanLe/DoanhThuBanBuon), KHÔNG còn trừ/cộng "B2B trong lẻ"
    // như TRƯỚC bản này — xem khối "Doanh số B2B trong lẻ" + khối "Thực
    // đạt bán lẻ khi trừ B2B trong lẻ" (2 khối MÀU RIÊNG ở cuối bảng) nếu
    // muốn xem số ĐÃ loại B2B trong lẻ.
    { key: 'thucDatBanLe', label: 'Thực đạt (MTD) — Bán lẻ', width: 1.1 },
    { key: 'thucDatB2B', label: 'Thực đạt (MTD) — B2B', width: 1.1 },
    // CTTV/Horeca/Khách buôn (bản mới) — từng bị tắt (luôn `null`) vì số
    // nhập tay trước đây không đáng tin (1 mã Điểm B2B tính được 610tr
    // nhưng CTTV+Horeca nhập tay tới 5,5 tỷ) — nay TÍNH TỰ ĐỘNG từ domain
    // `banbuon_chitiet` đã có sẵn (xem BANBUON_DOMAIN/fetchBanBuonByMaDiem()
    // ở trên) — KHÔNG còn nhập tay.
    { key: 'cttv', label: 'Thực đạt (MTD) — CTTV', width: 1.1 },
    { key: 'horeca', label: 'Thực đạt (MTD) — Horeca', width: 1.1 },
    { key: 'khachBuon', label: 'Thực đạt (MTD) — Khách buôn', width: 1.1 },
    { key: 'bill', label: 'Bill', width: 0.8 },
    { key: 'tyLeDat', label: '% hoàn thành', width: 1, format: 'percent' },
    { key: 'gap80', label: 'GAP 80% (Thực đạt − Chỉ tiêu×80%)', width: 1.2 },
    { key: 'uocThucHienBanLe', label: 'Ước thực hiện cuối tháng — Bán lẻ', width: 1.2 },
    { key: 'uocThucHienBanBuon', label: 'Ước thực hiện cuối tháng — Bán buôn', width: 1.2 },
    { key: 'uocThucHienTong', label: 'Ước thực hiện cuối tháng — Tổng', width: 1.2 },
    { key: 'gapVsUth', label: 'GAP vs Ước thực hiện', width: 1.1 },
    // (M-1)/(Y-1) — M = Month, Y = Year (bản 12.18, theo yêu cầu người
    // dùng — ĐÚNG chuẩn tiếng Anh, trước đó dùng "N" (viết tắt tiếng Việt
    // "Năm") không nhất quán với "M" (Month) đã dùng ngay cột trước).
    { key: 'thucDatThangTruoc', label: '(M-1) Thực hiện', width: 1.1 },
    { key: 'banLeThangTruoc', label: '(M-1) Thực hiện bán lẻ', width: 1.1 },
    { key: 'banBuonThangTruoc', label: '(M-1) Thực hiện bán buôn', width: 1.1 },
    { key: 'tySoThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    // "Thực hiện - bill" M-1/Y-1 (bản mới, theo yêu cầu người dùng — "thêm
    // cột thực hiện bill") — ĐẾM GIAO DỊCH (không phải doanh thu), CÙNG
    // nguồn/cách tính với cột "Bill" hiện tại (billByMaDiem, domain
    // `giaodich_chinhanh`) chỉ khác khoảng ngày — xem billByMaDiemThangTruoc/
    // billByMaDiemNamTruoc nơi gọi báo cáo.
    { key: 'billThangTruoc', label: '(M-1) Thực hiện - bill', width: 1.1 },
    { key: 'tySoBillThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'thucDatCungKyNamTruoc', label: '(Y-1) Thực hiện cùng kỳ', width: 1.1 },
    { key: 'banLeCungKyNamTruoc', label: '(Y-1) Thực hiện cùng kỳ bán lẻ', width: 1.1 },
    { key: 'banBuonCungKyNamTruoc', label: '(Y-1) Thực hiện cùng kỳ bán buôn', width: 1.1 },
    { key: 'tySoCungKyNamTruoc', label: '% +/- (Y-1) cùng kỳ', width: 1, format: 'percent' },
    { key: 'billCungKyNamTruoc', label: '(Y-1) Thực hiện - bill', width: 1.1 },
    { key: 'tySoBillCungKyNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' },
    // Khối "So sánh sau khi lọc B2B trong lẻ" — THEO DÕI RIÊNG độ lớn/xu
    // hướng của phần doanh thu B2B ẩn trong Bán lẻ qua các kỳ (xem
    // B2B_DOMAIN_GROUP bên dưới) — ĐỘC LẬP hoàn toàn với 2 cột "Thực đạt
    // (MTD) — Bán lẻ"/"— B2B" ở đầu bảng (từ bản 17/12/2026, 2 cột đó
    // KHÔNG còn trừ/cộng phần này nữa — xem chú thích ở nơi khai 2 cột đó
    // và ở vòng lặp chính).
    { key: 'b2bTrongLeHienTai', label: 'Thực đạt M', width: 1.1 },
    { key: 'b2bTrongLeThangTruoc', label: 'Thực đạt M-1', width: 1.1 },
    { key: 'b2bTrongLeNamTruoc', label: 'Thực đạt Y-1', width: 1.1 },
    { key: 'tySoB2BTrongLeThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'tySoB2BTrongLeNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' },
    // Khối "Thực đạt bán lẻ khi trừ B2B trong lẻ" (xem BAN_LE_TRU_B2B_GROUP
    // bên dưới) — cột M (= `banLeTruB2BHienTai`, tính RIÊNG ở vòng lặp
    // chính = Bán lẻ gốc TRỪ B2B trong lẻ) là chỗ DUY NHẤT trong cả sheet
    // còn thực hiện phép trừ này (SỬA bản 17/12/2026 — TRƯỚC ĐÂY cột này
    // chỉ đặt LẠI y nguyên giá trị `thucDatBanLe` ở đầu bảng, vì lúc đó
    // `thucDatBanLe` ĐÃ trừ sẵn; nay `thucDatBanLe` không trừ nữa nên
    // `banLeTruB2BHienTai` phải tự tính riêng, KHÔNG còn bằng
    // `thucDatBanLe` nữa). M-1/Y-1 (bản 14.88) cũng tính từ Bán lẻ của
    // đúng kỳ đó trừ B2B trong lẻ; trước đó lấy Tổng nên lẫn cả bán buôn.
    { key: 'banLeTruB2BHienTai', label: 'Thực đạt M', width: 1.1 },
    { key: 'banLeTruB2BThangTruoc', label: 'Thực đạt M-1', width: 1.1 },
    { key: 'banLeTruB2BNamTruoc', label: 'Thực đạt Y-1', width: 1.1 },
    { key: 'tySoBanLeTruB2BThangTruoc', label: '% +/- (M-1)', width: 1, format: 'percent' },
    { key: 'tySoBanLeTruB2BNamTruoc', label: '% +/- (Y-1)', width: 1, format: 'percent' }
  ];
}

// B2B_DOMAIN_GROUP — columnGroups CHỈ gắn 5 cột mới ở trên vào 1 banner
// riêng "So sánh sau khi lọc B2B trong lẻ" (ĐÚNG mẫu DataTable.jsx: cột
// KHÔNG thuộc nhóm nào tự gộp dọc, không cần khai MỌI cột — xem
// rp-user/src/components/DataTable.jsx:buildGroupedHeader()) — mọi cột cũ
// (TT/Mã điểm/Chỉ tiêu.../(M-1)/(Y-1)) GIỮ NGUYÊN hiển thị phẳng như
// trước, không đổi gì.
const B2B_DOMAIN_GROUP = {
  // color: tên có sẵn trong GROUP_COLORS (lib/reportCellFormat.js:resolveGroupColor())
  // — 'green'/'yellow'/'orange'/'blue'/'red'/'gray'/'purple' — KHÔNG truyền
  // mã HEX có dấu "#" (regex ở đó chỉ nhận ĐÚNG 6 ký tự hex KHÔNG dấu "#",
  // có "#" sẽ rơi về "gray" lặng lẽ, không lỗi nhưng sai màu mong muốn).
  label: 'Doanh số B2B trong lẻ', color: 'green',
  keys: ['b2bTrongLeHienTai', 'b2bTrongLeThangTruoc', 'b2bTrongLeNamTruoc', 'tySoB2BTrongLeThangTruoc', 'tySoB2BTrongLeNamTruoc']
};

// BAN_LE_TRU_B2B_GROUP — 5 cột "Thực đạt bán lẻ khi trừ B2B trong lẻ" (xem
// chú thích đầy đủ ở describeColumns()) — màu RIÊNG ('red', khác 'green'
// của B2B_DOMAIN_GROUP) để người xem phân biệt ngay 2 khối cạnh nhau.
const BAN_LE_TRU_B2B_GROUP = {
  label: 'Thực đạt bán lẻ khi trừ B2B trong lẻ', color: 'red',
  keys: ['banLeTruB2BHienTai', 'banLeTruB2BThangTruoc', 'banLeTruB2BNamTruoc', 'tySoBanLeTruB2BThangTruoc', 'tySoBanLeTruB2BNamTruoc']
};

// Cột của kỳ đang xem (kể cả % so với kỳ khác) không tự trống khi siêu thị chưa có Thực đạt lẫn Chỉ tiêu.
const CURRENT_PERIOD_FIELDS = [
  'chiTieuBanLe', 'chiTieuB2B', 'thucDatBanLe', 'thucDatB2B', 'cttv', 'horeca', 'khachBuon', 'bill',
  'uocThucHienBanLe', 'uocThucHienBanBuon', 'uocThucHienTong', 'tySoBillThangTruoc', 'tySoBillCungKyNamTruoc',
  'b2bTrongLeHienTai', 'tySoB2BTrongLeThangTruoc', 'tySoB2BTrongLeNamTruoc',
  'banLeTruB2BHienTai', 'tySoBanLeTruB2BThangTruoc', 'tySoBanLeTruB2BNamTruoc'
];

// buildGroupRow (bản 11.52) — gộp NHIỀU dòng siêu thị thành 1 dòng tổng
// hợp (Tổng toàn chuỗi/NSO/LFL, xem file mẫu "0_Thực đạt MTD..." sheet
// "Tháng 11.2026" dòng "Grand Total"/"Phố Nối..."/"LFL") — CỘNG DỒN từng
// field số (null coi như 0, ĐÚNG tinh thần Excel SUM() bỏ qua ô trống),
// % TÍNH LẠI từ tử/mẫu đã cộng dồn (KHÔNG lấy trung bình cộng % từng dòng
// — sai về mặt toán học khi các siêu thị có quy mô khác nhau).
function buildGroupRow(label, rows) {
  const sum = (key) => rows.reduce((acc, r) => acc + (num(r[key]) || 0), 0);
  const anyNonNull = (key) => rows.some(r => r[key] !== null && r[key] !== undefined);
  const chiTieuTong = anyNonNull('chiTieuTong') ? sum('chiTieuTong') : null;
  const thucDatTong = anyNonNull('thucDatTong') ? sum('thucDatTong') : null;
  const uocThucHienTong = anyNonNull('uocThucHienTong') ? sum('uocThucHienTong') : null;
  const thucDatThangTruoc = anyNonNull('thucDatThangTruoc') ? sum('thucDatThangTruoc') : null;
  const thucDatCungKyNamTruoc = anyNonNull('thucDatCungKyNamTruoc') ? sum('thucDatCungKyNamTruoc') : null;
  // Có siêu thị thiếu số tách bán lẻ, bán buôn của kỳ đó thì dòng tổng cũng để trống, tránh cộng thiếu mà vẫn ra %.
  const sumPast = (key, leKey, tongKey) => (anyNonNull(key) && !rows.some(r => r[tongKey] && num(r[leKey]) === null) ? sum(key) : null);
  const bill = anyNonNull('bill') ? sum('bill') : null;
  const billThangTruoc = anyNonNull('billThangTruoc') ? sum('billThangTruoc') : null;
  const billCungKyNamTruoc = anyNonNull('billCungKyNamTruoc') ? sum('billCungKyNamTruoc') : null;
  const thucDatSoSanh = anyNonNull('thucDatSoSanh') ? sum('thucDatSoSanh') : null;
  const b2bTrongLeHienTai = anyNonNull('b2bTrongLeHienTai') ? sum('b2bTrongLeHienTai') : null;
  const b2bTrongLeThangTruoc = anyNonNull('b2bTrongLeThangTruoc') ? sum('b2bTrongLeThangTruoc') : null;
  const b2bTrongLeNamTruoc = anyNonNull('b2bTrongLeNamTruoc') ? sum('b2bTrongLeNamTruoc') : null;
  const banLeTruB2BHienTai = anyNonNull('banLeTruB2BHienTai') ? sum('banLeTruB2BHienTai') : null;
  const banLeTruB2BThangTruoc = sumPast('banLeTruB2BThangTruoc', 'banLeThangTruoc', 'thucDatThangTruoc');
  const banLeTruB2BNamTruoc = sumPast('banLeTruB2BNamTruoc', 'banLeCungKyNamTruoc', 'thucDatCungKyNamTruoc');
  return {
    maDiem: '',
    tenDiem: label,
    chiTieuTong,
    chiTieuBanLe: anyNonNull('chiTieuBanLe') ? sum('chiTieuBanLe') : null,
    chiTieuB2B: anyNonNull('chiTieuB2B') ? sum('chiTieuB2B') : null,
    thucDatTong,
    thucDatBanLe: anyNonNull('thucDatBanLe') ? sum('thucDatBanLe') : null,
    thucDatB2B: anyNonNull('thucDatB2B') ? sum('thucDatB2B') : null,
    // cttv/horeca/khachBuon — mỗi dòng LUÔN là số (0 mặc định, xem chú
    // thích ở chỗ gán giá trị trong vòng lặp chính) nên công thức cộng dồn
    // CHUNG này tự ra đúng tổng, không cần sửa riêng.
    cttv: anyNonNull('cttv') ? sum('cttv') : null,
    horeca: anyNonNull('horeca') ? sum('horeca') : null,
    khachBuon: anyNonNull('khachBuon') ? sum('khachBuon') : null,
    bill,
    tyLeDat: (thucDatTong !== null && chiTieuTong) ? pctOrNull(thucDatTong, chiTieuTong) : null,
    gap80: (thucDatTong !== null && chiTieuTong !== null) ? thucDatTong - chiTieuTong * 0.8 : null,
    uocThucHienBanLe: anyNonNull('uocThucHienBanLe') ? sum('uocThucHienBanLe') : null,
    uocThucHienBanBuon: anyNonNull('uocThucHienBanBuon') ? sum('uocThucHienBanBuon') : null,
    uocThucHienTong,
    gapVsUth: (thucDatTong !== null && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
    thucDatThangTruoc,
    banLeThangTruoc: sumPast('banLeThangTruoc', 'banLeThangTruoc', 'thucDatThangTruoc'),
    banBuonThangTruoc: sumPast('banBuonThangTruoc', 'banLeThangTruoc', 'thucDatThangTruoc'),
    tySoThangTruoc: (thucDatTong !== null && thucDatThangTruoc) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
    billThangTruoc,
    tySoBillThangTruoc: (bill !== null && billThangTruoc) ? pctOrNull(bill - billThangTruoc, billThangTruoc) : null,
    thucDatCungKyNamTruoc,
    banLeCungKyNamTruoc: sumPast('banLeCungKyNamTruoc', 'banLeCungKyNamTruoc', 'thucDatCungKyNamTruoc'),
    banBuonCungKyNamTruoc: sumPast('banBuonCungKyNamTruoc', 'banLeCungKyNamTruoc', 'thucDatCungKyNamTruoc'),
    tySoCungKyNamTruoc: (thucDatTong !== null && thucDatCungKyNamTruoc) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
    billCungKyNamTruoc,
    tySoBillCungKyNamTruoc: (bill !== null && billCungKyNamTruoc) ? pctOrNull(bill - billCungKyNamTruoc, billCungKyNamTruoc) : null,
    thucDatSoSanh,
    tySoSoSanh: (thucDatTong !== null && thucDatSoSanh) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null,
    b2bTrongLeHienTai,
    b2bTrongLeThangTruoc,
    b2bTrongLeNamTruoc,
    tySoB2BTrongLeThangTruoc: (b2bTrongLeHienTai !== null && b2bTrongLeThangTruoc) ? pctOrNull(b2bTrongLeHienTai - b2bTrongLeThangTruoc, b2bTrongLeThangTruoc) : null,
    tySoB2BTrongLeNamTruoc: (b2bTrongLeHienTai !== null && b2bTrongLeNamTruoc) ? pctOrNull(b2bTrongLeHienTai - b2bTrongLeNamTruoc, b2bTrongLeNamTruoc) : null,
    banLeTruB2BHienTai,
    banLeTruB2BThangTruoc,
    banLeTruB2BNamTruoc,
    tySoBanLeTruB2BThangTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BThangTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BThangTruoc, banLeTruB2BThangTruoc) : null,
    tySoBanLeTruB2BNamTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BNamTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BNamTruoc, banLeTruB2BNamTruoc) : null
  };
}

// runDoanhThuMtdKeHoachTongHop (bản 14.6, ĐỔI TÊN từ
// runDoanhThuMtdKeHoachReport — thêm sheet "Mã hàng B2B trong bán lẻ" mới,
// xem runDoanhThuMtdKeHoachB2BChiTiet() bên dưới — chuyển báo cáo này từ
// 1 sheet sang 2 sheet, chọn qua bộ lọc nội bộ `sheet`, ĐÚNG mẫu đã dùng
// ở forecastPost/top200Sale/pushSale — xem DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS
// + runDoanhThuMtdKeHoachReport() (dispatcher mới) ở cuối file) — THÂN HÀM
// GIỮ NGUYÊN, chỉ đổi tên.
async function runDoanhThuMtdKeHoachTongHop(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');
  const range = resolveMtdRange(filterValues);
  const fromPeriod = firstOfMonth(range.from);
  const toPeriod = firstOfMonth(range.to);
  const lastYearRange = { from: shiftYearISO(range.from, -1), to: shiftYearISO(range.to, -1) };
  const mtdDayCount = periodDayCount(range.from, range.to);
  const lastMonthEnd = addDaysISO(range.from, -1);
  const lastMonthRange = { from: addDaysISO(lastMonthEnd, -(mtdDayCount - 1)), to: lastMonthEnd };
  // customRange (bản 12.46, theo yêu cầu người dùng — "So sánh tuỳ chỉnh",
  // xem lib/customComparisonHelper.js) — null nếu người xem KHÔNG chọn bộ
  // lọc, báo cáo chạy ĐÚNG như trước, không thêm cột/truy vấn gì.
  const customRange = getCustomComparisonRange(filterValues);

  const [stores, nsoSet, nganhHangRaw, giaoDichRaw, giaoDichRawThangTruoc, giaoDichRawNamTruoc, targetRows, b2bSkuMap, ...closedBills] = await Promise.all([
    loadRevenueStores(filterValues, range.to, { onlyInScope: true }),
    loadNsoMaDiemSet(),
    fetchAllReportRows(pool, { domain: NGANHHANG_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }),
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }),
    // giaoDichRawThangTruoc/giaoDichRawNamTruoc (bản mới) — "Bill" M-1/Y-1,
    // CÙNG domain TRANSACTION_DOMAIN, chỉ khác khoảng ngày — ĐÚNG mẫu đã
    // dùng cho ACTUAL_DOMAIN (actualByDiem/lastYearMap/lastMonthMap bên
    // dưới), viết riêng thay vì tái dùng hàm đó vì khác domain/cách remap
    // (theo BU_ID và ngày, không qua remapRowsToDiem) — xem chú thích đầu file.
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastMonthRange }),
    fetchAllReportRows(pool, { domain: TRANSACTION_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: lastYearRange }),
    fetchTargetRows(pool, TARGET_DOMAIN, fromPeriod, toPeriod),
    loadB2BTrongLeSkus(),
    ...[range, lastMonthRange, lastYearRange].map(r => loadClosedStoreBills(pool, r.from, r.to))
  ]);
  const diemMapping = stores.mapping;
  const stkIdLookup = buildStkIdLookup(diemMapping);
  // b2bSkuMap rỗng có thể là THẬT (chưa upload danh sách B2B trong lẻ,
  // bình thường) HOẶC do đọc lỗi (pool ETL_DIEM_STK tạm mất kết nối) —
  // getB2BTrongLeLoadError() phân biệt rõ 2 trường hợp (cùng mẫu đã dùng ở
  // lib/coreItemList.js/coreZeroStockRunner.js), tránh báo cáo "lặng lẽ" về
  // lại số liệu CHƯA tách B2B trong lẻ mà không ai biết đang thiếu dữ liệu.
  const b2bLoadErr = b2bSkuMap.size === 0 ? getB2BTrongLeLoadError() : null;

  // diemMapping PHẢI có trước mới remap đúng — 3 khối "Thực đạt" (hiện tại/
  // M-1/N-1) cùng gọi domain `doanhthu_chinhanh`, chỉ khác khoảng ngày. 3
  // khối "B2B trong lẻ" (bản mới) tương tự — cùng domain `donhang_sku_caogiatri`,
  // chỉ khác khoảng ngày, dùng CHUNG stkIdLookup/b2bSkuMap vừa tải.
  const [actual, lastYearActual, lastMonthActual, customActual, b2bByMaDiem, b2bByMaDiemThangTruoc, b2bByMaDiemNamTruoc, banBuonResult, leBuonThangTruoc, leBuonNamTruoc] = await Promise.all([
    fetchActualTotalMap(pool, stores, range),
    fetchActualTotalMap(pool, stores, lastYearRange),
    fetchActualTotalMap(pool, stores, lastMonthRange),
    customRange ? fetchActualTotalMap(pool, stores, customRange) : Promise.resolve({ map: new Map() }),
    fetchB2BTrongLeByMaDiem(pool, range, stkIdLookup, b2bSkuMap, stores),
    fetchB2BTrongLeByMaDiem(pool, lastMonthRange, stkIdLookup, b2bSkuMap, stores),
    fetchB2BTrongLeByMaDiem(pool, lastYearRange, stkIdLookup, b2bSkuMap, stores),
    // banBuonByMaDiem (bản mới) — CTTV/Horeca/Khách buôn, CHỈ kỳ HIỆN TẠI
    // (describeColumns() không khai M-1/Y-1 cho 3 cột này) — xem
    // BANBUON_DOMAIN/fetchBanBuonByMaDiem() ở trên.
    fetchBanBuonByMaDiem(pool, range, stkIdLookup, stores, await loadStoreScope(filterValues)),
    fetchBanLeBanBuonMap(pool, lastMonthRange, diemMapping),
    fetchBanLeBanBuonMap(pool, lastYearRange, diemMapping)
  ]);
  const actualByDiem = actual.map, lastYearMap = lastYearActual.map, lastMonthMap = lastMonthActual.map, customMap = customActual.map;
  const { byMaDiem: banBuonByMaDiem, unclassifiedTotal: banBuonUnclassified } = banBuonResult;

  // aggregateDailyRowsByEntity() trước (bản 11.52, SỬA ĐÚNG mẫu đã dùng
  // cho ACTUAL_DOMAIN ở fetchActualTotalMap()) — khử trùng (entity, ngày)
  // theo syncedAt mới nhất RỒI MỚI cộng dồn cả khoảng ngày; THIẾU bước này
  // sẽ đếm TRÙNG nếu 1 ngày đồng bộ lại nhiều lần (xem
  // lib/compositeReportRunner.js:aggregateDailyRowsByEntity()). entityCode
  // của `doanhthu_nganhhang` là "STK_ID_DEPT_ID" (gộp theo NGÀY xong vẫn
  // còn tách theo NGÀNH HÀNG) — sumNganhHangByStk() cộng dồn TIẾP bỏ
  // DEPT_ID mới ra đúng 1 dòng/siêu thị.
  // Giao dịch giữ nguyên từng ngày (bucketByDay() cũng khử trùng như trên) vì mã điểm dùng lại phải tách theo ngày.
  const dailyRows = (raw) => [...bucketByDay(raw).values()].flat();
  const nganhHangByMaDiem = remapStkMeasuresToMaDiem(sumNganhHangByStk(aggregateDailyRowsByEntity(nganhHangRaw)), diemMapping);
  const billByMaDiem = sumTransactionsByStore(dailyRows(giaoDichRaw), stores, actual.days, closedBills[0]);
  const billByMaDiemThangTruoc = sumTransactionsByStore(dailyRows(giaoDichRawThangTruoc), stores, lastMonthActual.days, closedBills[1]);
  const billByMaDiemNamTruoc = sumTransactionsByStore(dailyRows(giaoDichRawNamTruoc), stores, lastYearActual.days, closedBills[2]);
  const targetMap = new Map(aggregateTargetRowsByEntity(targetRows, stores.monthTargetOn).map(r => [r.entityCode, r]));

  // actualByDiem (bản 11.52): fetchActualTotalMap() trả về Map (để
  // lastYearMap/lastMonthMap tra cứu .get(maDiem) được) — SỬA LỖI THẬT:
  // duyệt .values() để lấy ĐÚNG object dòng, KHÔNG duyệt thẳng Map (sẽ cho
  // ra cặp [entityCode, row] thay vì row, gây "Cannot convert undefined or
  // null to object" ở actualRow.measures ngay dòng dưới — lỗi "Lỗi máy
  // chủ" người dùng báo cáo thật trên báo cáo này).
  //
  // GIỚI HẠN ĐÃ BIẾT (bản mới, review phát hiện) — vòng lặp CHỈ duyệt mã
  // Điểm có mặt trong actualByDiem (domain `doanhthu_chinhanh`) — mã Điểm
  // CHƯA CÓ dữ liệu domain đó (VÀ chưa có Chỉ tiêu) trong kỳ KHÔNG ra dòng
  // nào, hoặc ra dòng để trống cột kỳ này nếu có số kỳ so sánh (xem
  // `hasKyNay` dưới — không phải do B2B trong lẻ), DÙ mã Điểm đó CÓ đơn hàng
  // B2B trong lẻ đủ điều kiện (domain `donhang_sku_caogiatri`, đồng bộ
  // ĐỘC LẬP) — hiếm (cần mã Điểm hoàn toàn chưa có Thực đạt/Chỉ tiêu
  // NHƯNG đã có đơn B2B trong lẻ), tự hết khi domain `doanhthu_chinhanh`
  // đồng bộ xong cho mã Điểm đó. KHÔNG sửa bằng cách đổi vòng lặp chính
  // sang mã Điểm trong CẢ 4 domain — thay đổi cấu trúc dòng CHÍNH của báo
  // cáo đã ổn định nhiều bản, rủi ro cao hơn lợi ích cho 1 trường hợp
  // hiếm/tự hết. CÙNG giới hạn áp dụng cho CTTV/Horeca/Khách buôn (bản
  // mới, domain `banbuon_chitiet`) — mã Điểm rơi vào trường hợp này cũng
  // mất luôn đóng góp CTTV/Horeca/Khách buôn khỏi dòng Tổng toàn chuỗi/
  // NSO/LFL, cùng lý do/mức độ hiếm như trên.
  const rows = [];
  const soLieuThangTruoc = [], soLieuNamTruoc = []; // cho pastSplitWarnings()
  for (const actualRow of actualByDiem.values()) {
    const maDiem = actualRow.entityCode;

    const target = targetMap.get(maDiem);
    const lastYear = lastYearMap.get(maDiem);
    const lastMonth = lastMonthMap.get(maDiem);
    const nganhHang = nganhHangByMaDiem.get(maDiem);

    // SỬA LỖI THẬT (bản 12.22, phát hiện qua báo cáo người dùng — "Thực
    // đạt (MTD) — Tổng"/"(M-1)"/"(Y-1)" trống hoàn toàn dù domain
    // `doanhthu_chinhanh` ĐÃ CÓ dữ liệu, xác nhận qua đối chiếu trực tiếp
    // với 4 báo cáo "Doanh thu cuối ngày" — CÙNG domain, CÙNG ngày, vẫn ra
    // số bình thường) — measure thật của domain `doanhthu_chinhanh` tên
    // `doanhThu` (chữ thường, xem etl/scripts/seedLdtdHcrcSync.js:
    // measureColumns), KHÔNG PHẢI `DoanhThu` (chữ hoa, đúng quy ước của
    // domain KHÁC `doanhthu_nganhhang` — xem NGANHHANG_MEASURE_KEYS/
    // nganhHang.DoanhThuBanLe bên dưới, ĐÚNG, không đổi) — 2 domain dùng 2
    // quy ước viết hoa measure KHÁC NHAU, dễ nhầm lẫn. `hasOwnProperty`
    // kiểm tra SAI TÊN KHOÁ nên LUÔN trả `false`, khiến 3 cột này trống ở
    // MỌI báo cáo/MỌI kỳ, không phải lỗi dữ liệu/ETL.
    const hasThucDat = Object.prototype.hasOwnProperty.call(actualRow.measures, 'doanhThu');
    const thucDatTong = hasThucDat ? actualRow.measures.doanhThu : null;
    const dangDong = !!target && target.TrangThai === 'DaDong';
    const hasChiTieu = !!target && !dangDong && target.ChiTieuDoanhThu !== undefined;
    const chiTieuTong = hasChiTieu ? target.ChiTieuDoanhThu : null;
    const hasLastYear = !!lastYear && Object.prototype.hasOwnProperty.call(lastYear.measures, 'doanhThu');
    const thucDatCungKyNamTruoc = hasLastYear ? lastYear.measures.doanhThu : null;
    const hasLastMonth = !!lastMonth && Object.prototype.hasOwnProperty.call(lastMonth.measures, 'doanhThu');
    const thucDatThangTruoc = hasLastMonth ? lastMonth.measures.doanhThu : null;
    // thucDatSoSanh/tySoSoSanh (bản 12.46, "So sánh tuỳ chỉnh") — CÙNG
    // measure/domain với thucDatTong, chỉ khác khoảng ngày (customRange) —
    // giữ `null` nguyên như mọi trường hợp "chưa chọn bộ lọc" khi
    // customRange không có, KHÔNG rẽ nhánh riêng trong vòng lặp này (chỉ
    // columns/columnGroups bên dưới quyết định có HIỆN cột hay không).
    const customRow = customRange ? customMap.get(maDiem) : null;
    const hasCustom = !!customRow && Object.prototype.hasOwnProperty.call(customRow.measures, 'doanhThu');
    const thucDatSoSanh = hasCustom ? customRow.measures.doanhThu : null;

    // Siêu thị không có số kỳ này nhưng có số kỳ so sánh vẫn hiện, để tổng tháng trước/năm trước cộng đủ (bản 14.74).
    const hasKyNay = hasThucDat || hasChiTieu;
    if (!hasKyNay && !thucDatCungKyNamTruoc && !thucDatThangTruoc && !thucDatSoSanh) continue;

    const chiTieuBanLe = target ? num(target.ChiTieuBanLe) : null;
    const chiTieuB2B = target ? num(target.ChiTieuB2B) : null;
    // B2B trong lẻ (SỬA bản mới, 17/12/2026, theo yêu cầu người dùng) —
    // "Thực đạt (MTD) — Bán lẻ"/"— B2B" (2 cột GỐC đầu bảng) từ nay LẤY
    // THẲNG số của domain `doanhthu_nganhhang` (banLeGoc/b2bGoc), KHÔNG
    // còn trừ/cộng B2B trong lẻ nữa — nguyên văn người dùng: "Chỉ cần bán
    // lẻ không trừ B2B trong bán lẻ và Bán buôn B2B không cộng thêm B2B
    // trong bán lẻ là được vì đã tách bán lẻ B2B để nhận biết" (đã có RIÊNG
    // khối "Doanh số B2B trong lẻ" + khối "Thực đạt bán lẻ khi trừ B2B
    // trong lẻ" ngay bên dưới để người xem TỰ đối chiếu, không cần trộn
    // sẵn vào 2 cột GỐC này nữa — công thức CŨ (trước bản 17/12/2026) xem
    // lại qua `git log -p` đúng dòng này nếu cần đối chiếu).
    // b2bTrongLeHienTai mặc định 0 (KHÔNG null) khi mã Điểm này không có
    // đơn hàng nào đủ điều kiện trong kỳ, vì đây là sự kiện HIẾM/bình
    // thường (không phải tín hiệu "thiếu dữ liệu nguồn" như các trường
    // hợp null khác trong file này).
    const banLeGoc = nganhHang ? num(nganhHang.DoanhThuBanLe) : null;
    const b2bGoc = nganhHang ? num(nganhHang.DoanhThuBanBuon) : null;
    const b2bTrongLeHienTai = b2bByMaDiem.get(maDiem) || 0;
    const b2bTrongLeThangTruoc = b2bByMaDiemThangTruoc.get(maDiem) || 0;
    const b2bTrongLeNamTruoc = b2bByMaDiemNamTruoc.get(maDiem) || 0;
    const thucDatBanLe = banLeGoc;
    const thucDatB2B = b2bGoc;
    // banLeTruB2B(M)/(M-1)/(Y-1) (khối "Thực đạt bán lẻ khi trừ B2B trong
    // lẻ" — xem chú thích đầy đủ ở describeColumns()) — ĐÂY mới là chỗ
    // DUY NHẤT còn thực hiện phép trừ B2B trong lẻ, TÁCH BIỆT hoàn toàn
    // khỏi thucDatBanLe/thucDatB2B ở trên (từ bản này không còn dùng lại
    // thucDatBanLe nữa, tính ĐỘC LẬP từ banLeGoc).
    // banLeGoc === null nghĩa là domain `doanhthu_nganhhang` CHƯA CÓ dữ
    // liệu cho mã Điểm/kỳ này (đúng ý nghĩa "—") — PHẢI giữ null, KHÔNG
    // suy ra số (dù có/không có b2bTrongLeHienTai) — SỬA LỖI do review
    // phát hiện (lịch sử, trước bản 17/12/2026): bản cũ lỡ trả 0 (qua
    // Math.max(0,...) kẹp số âm) khi banLeGoc null mà b2bTrongLeHienTai >
    // 0, hiện NHẦM thành "Bán lẻ = 0đ" (coi như ĐÃ CÓ dữ liệu, bằng 0)
    // thay vì "chưa có dữ liệu". 2 domain đồng bộ ĐỘC LẬP (doanhthu_nganhhang
    // vs donhang_sku_caogiatri), có thể lệch nhịp trong chốc lát (domain
    // B2B mới hơn domain Bán lẻ gốc) khiến phép trừ ra ÂM dù về nghiệp vụ
    // B2B trong lẻ luôn là 1 PHẦN của Bán lẻ gốc — kẹp về 0 để KHÔNG hiện
    // số âm gây hiểu nhầm cho người xem (Lãnh đạo Tập đoàn), tự hết lệch ở
    // lần đồng bộ kế tiếp — CHỈ kẹp khi banLeGoc (gốc, TRƯỚC khi trừ) KHÔNG
    // âm — domain `doanhthu_nganhhang` VỐN CÓ THỂ ra số âm THẬT (ngày hoàn
    // trả nhiều hơn bán, xem rp-server/lib/doanhThuNganhHangMtdKeHoachRunner.js
    // dòng trả thẳng `actual.DoanhThuBanLe` KHÔNG kẹp) — kẹp VÔ ĐIỀU KIỆN
    // sẽ ẩn mất số âm THẬT đó, hiện SAI thành 0đ dù KHÔNG liên quan gì tới
    // lệch nhịp B2B trong lẻ.
    const banLeTruB2BHienTaiRaw = banLeGoc !== null ? banLeGoc - b2bTrongLeHienTai : null;
    const banLeTruB2BHienTai = banLeTruB2BHienTaiRaw !== null && banLeGoc >= 0 ? Math.max(0, banLeTruB2BHienTaiRaw) : banLeTruB2BHienTaiRaw;
    // banLeTruB2B(M-1)/(Y-1) — KHÔNG kẹp âm như banLeTruB2BHienTai ở trên
    // (kẹp đó chỉ để che lệch nhịp đồng bộ TẠM THỜI của kỳ HIỆN TẠI đang
    // chạy — M-1/Y-1 là kỳ ĐÃ ĐÓNG SỔ, 2 domain đã ổn định, số âm (nếu có)
    // là THẬT, không kẹp để không che mất).
    const ten = actualRow.dimensions.tenSieuThi || `${maDiem} (chưa khai tên)`;
    soLieuThangTruoc.push({ ten, tong: thucDatThangTruoc, leBuon: leBuonThangTruoc.get(maDiem) });
    soLieuNamTruoc.push({ ten, tong: thucDatCungKyNamTruoc, leBuon: leBuonNamTruoc.get(maDiem) });
    const { banLe: banLeThangTruoc = null, banBuon: banBuonThangTruoc = null } = (hasLastMonth && leBuonThangTruoc.get(maDiem)) || {};
    const { banLe: banLeCungKyNamTruoc = null, banBuon: banBuonCungKyNamTruoc = null } = (hasLastYear && leBuonNamTruoc.get(maDiem)) || {};
    const banLeTruB2BThangTruoc = banLeThangTruoc !== null ? banLeThangTruoc - b2bTrongLeThangTruoc : null;
    const banLeTruB2BNamTruoc = banLeCungKyNamTruoc !== null ? banLeCungKyNamTruoc - b2bTrongLeNamTruoc : null;
    // cttv/horeca/khachBuon (bản mới) — TÍNH TỰ ĐỘNG từ `banBuonByMaDiem`
    // (domain `banbuon_chitiet`, xem fetchBanBuonByMaDiem() ở trên), KHÔNG
    // còn đọc `target.CTTV`/`.Horeca`/`.KhachBuon` (nhập tay qua Excel,
    // domain `sales-targets-doanhthu-mtd` — hạ tầng nhập/lưu KHÔNG đổi, vẫn
    // còn nguyên trong `target` nếu sau này cần quay lại). Mặc định 0
    // (KHÔNG `null`) khi mã Điểm này không có giao dịch bán buôn nào trong
    // kỳ — bình thường (vd siêu thị thuần bán lẻ), không phải tín hiệu
    // "thiếu dữ liệu nguồn", ĐÚNG tinh thần `b2bTrongLeHienTai` ở trên.
    const banBuon = banBuonByMaDiem.get(maDiem);
    const cttv = banBuon ? banBuon.cttv : 0;
    const horeca = banBuon ? banBuon.horeca : 0;
    const khachBuon = banBuon ? banBuon.khachBuon : 0;
    const bill = billByMaDiem.has(maDiem) ? billByMaDiem.get(maDiem) : null;
    const billThangTruoc = billByMaDiemThangTruoc.has(maDiem) ? billByMaDiemThangTruoc.get(maDiem) : null;
    const billCungKyNamTruoc = billByMaDiemNamTruoc.has(maDiem) ? billByMaDiemNamTruoc.get(maDiem) : null;
    const uocThucHienBanLe = target ? num(target.UocThucHienBanLe) : null;
    const uocThucHienBanBuon = target ? num(target.UocThucHienBanBuon) : null;
    const uocThucHienTong = (uocThucHienBanLe !== null || uocThucHienBanBuon !== null)
      ? (uocThucHienBanLe || 0) + (uocThucHienBanBuon || 0) : null;

    rows.push({
      maDiem: stores.maDiemOf(maDiem),
      storeKey: maDiem,
      dongCua: stores.isClosed(maDiem),
      isNso: nsoSet.has(maDiem),
      tenDiem: actualRow.dimensions.tenSieuThi || `${maDiem} (chưa khai tên)`,
      chiTieuTong,
      chiTieuBanLe,
      chiTieuB2B,
      thucDatTong,
      thucDatBanLe,
      thucDatB2B,
      cttv,
      horeca,
      khachBuon,
      bill,
      tyLeDat: (hasThucDat && hasChiTieu) ? pctOrNull(thucDatTong, chiTieuTong) : null,
      gap80: (hasThucDat && hasChiTieu) ? thucDatTong - chiTieuTong * 0.8 : null,
      uocThucHienBanLe,
      uocThucHienBanBuon,
      uocThucHienTong,
      gapVsUth: (hasThucDat && uocThucHienTong !== null) ? thucDatTong - uocThucHienTong : null,
      thucDatThangTruoc,
      banLeThangTruoc,
      banBuonThangTruoc,
      tySoThangTruoc: (hasThucDat && hasLastMonth) ? pctOrNull(thucDatTong - thucDatThangTruoc, thucDatThangTruoc) : null,
      billThangTruoc,
      tySoBillThangTruoc: (bill !== null && billThangTruoc) ? pctOrNull(bill - billThangTruoc, billThangTruoc) : null,
      thucDatCungKyNamTruoc,
      banLeCungKyNamTruoc,
      banBuonCungKyNamTruoc,
      tySoCungKyNamTruoc: (hasThucDat && hasLastYear) ? pctOrNull(thucDatTong - thucDatCungKyNamTruoc, thucDatCungKyNamTruoc) : null,
      billCungKyNamTruoc,
      tySoBillCungKyNamTruoc: (bill !== null && billCungKyNamTruoc) ? pctOrNull(bill - billCungKyNamTruoc, billCungKyNamTruoc) : null,
      thucDatSoSanh,
      tySoSoSanh: (hasThucDat && hasCustom) ? pctOrNull(thucDatTong - thucDatSoSanh, thucDatSoSanh) : null,
      b2bTrongLeHienTai,
      b2bTrongLeThangTruoc,
      b2bTrongLeNamTruoc,
      tySoB2BTrongLeThangTruoc: pctOrNull(b2bTrongLeHienTai - b2bTrongLeThangTruoc, b2bTrongLeThangTruoc),
      tySoB2BTrongLeNamTruoc: pctOrNull(b2bTrongLeHienTai - b2bTrongLeNamTruoc, b2bTrongLeNamTruoc),
      banLeTruB2BHienTai,
      banLeTruB2BThangTruoc,
      banLeTruB2BNamTruoc,
      tySoBanLeTruB2BThangTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BThangTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BThangTruoc, banLeTruB2BThangTruoc) : null,
      tySoBanLeTruB2BNamTruoc: (banLeTruB2BHienTai !== null && banLeTruB2BNamTruoc) ? pctOrNull(banLeTruB2BHienTai - banLeTruB2BNamTruoc, banLeTruB2BNamTruoc) : null
    });
    // Dòng chỉ có số kỳ so sánh: để trống mọi cột kỳ này, để tổng kỳ này không đổi vì dòng đó.
    if (!hasKyNay) {
      const row = rows[rows.length - 1];
      row.chiCoKySoSanh = true;
      for (const key of CURRENT_PERIOD_FIELDS) row[key] = null;
    }
  }

  rows.sort((a, b) => Number(a.dongCua) - Number(b.dongCua) || (a.tenDiem || '').localeCompare(b.tenDiem || '', 'vi'));

  // banBuonOrphanTotal (SỬA theo review độc lập) — mã Điểm có doanh thu
  // bán buôn (domain `banbuon_chitiet`) NHƯNG KHÔNG lọt vào `rows` (vì
  // thiếu CẢ Thực đạt lẫn Chỉ tiêu ở domain `doanhthu_chinhanh`, xem
  // `hasKyNay` ở trên — "GIỚI HẠN ĐÃ
  // BIẾT") — CTTV/Horeca/Khách buôn của mã Điểm đó bị loại khỏi MỌI dòng
  // tổng hợp mà KHÔNG CÓ cảnh báo nào (`banBuonUnclassified` chỉ bắt lỗi
  // phân hạng/ánh xạ, KHÔNG bắt trường hợp mã Điểm bị loại hẳn) — rủi ro
  // THẬT với 1 mã Điểm MART/MINIMART CHUYÊN bán buôn, không có doanh thu
  // bán lẻ nào (Kho KHÔNG rơi vào trường hợp này nữa — đã loại hẳn ngay
  // từ fetchBanBuonByMaDiem(), xem isKhoMaDiem(), bản mới 21/12/2026),
  // KHÔNG chỉ "hiếm/tự hết" như lý do
  // chấp nhận ban đầu cho `b2bTrongLeHienTai` — gộp CHUNG vào đúng cảnh
  // báo ở trên, không tách cảnh báo riêng (người xem chỉ cần biết TỔNG số
  // tiền CTTV/Horeca/Khách buôn đang bị thiếu, không cần phân biệt lý do).
  const maDiemInRows = new Set(rows.filter(r => !r.chiCoKySoSanh).map(r => r.storeKey));
  let banBuonOrphanTotal = 0;
  for (const [maDiem, acc] of banBuonByMaDiem) {
    if (maDiemInRows.has(maDiem)) continue;
    banBuonOrphanTotal += acc.cttv + acc.horeca + acc.khachBuon;
  }

  // 3 dòng tổng hợp "Tổng toàn chuỗi"/"NSO"/"LFL" (bản 11.52 — ban đầu đặt
  // ĐẦU BẢNG theo ĐÚNG bố cục file mẫu gốc, bản 12.16 đổi xuống CUỐI BẢNG
  // theo yêu cầu người dùng, xem chú thích ở chỗ ráp `cappedRows` bên
  // dưới). Luôn hiện cả 3, KHÔNG phụ thuộc bộ lọc nào — đây CHÍNH LÀ lý do
  // gộp 3 ReportId cũ (loaiSieuThi='ALL'/'LFL'/'NSO') thành 1: người xem
  // thấy CẢ 3 góc nhìn cùng lúc thay vì phải đổi báo cáo.
  // Cửa hàng đã đóng cửa (khi người xem chọn gồm) là nhóm riêng, không thuộc NSO hay LFL.
  const closedRows = rows.filter(r => r.dongCua);
  const nsoRows = rows.filter(r => r.isNso && !r.dongCua);
  const lflRows = rows.filter(r => !r.isNso && !r.dongCua);
  // __isSubtotal/__isGrandTotal — ĐÚNG field name quy ước chung đã dùng ở
  // lib/compositeReportRunner.js (xem lib/reportCellFormat.js:
  // resolveRowFillColor/computeSttValues) để Xuất Excel/PDF tô màu dòng
  // Tổng + để trống cột TT đúng dòng này, dù báo cáo này KHÔNG qua
  // compositeReportRunner.js (tự xây 3 dòng tổng hợp riêng) — vẫn gắn ĐÚNG
  // 2 field đó để hưởng chung hạ tầng tô màu/đánh STT, không viết lại.
  const summaryRows = [
    { ...buildGroupRow('Tổng toàn chuỗi', rows), __isSubtotal: true, __isGrandTotal: true },
    { ...buildGroupRow('NSO', nsoRows), __isSubtotal: true },
    { ...buildGroupRow('LFL', lflRows), __isSubtotal: true },
    ...(closedRows.length ? [{ ...buildGroupRow(CLOSED_GROUP_LABEL, closedRows), __isSubtotal: true }] : [])
  ];
  // field nội bộ, không thuộc describeColumns()
  for (const r of rows) { delete r.isNso; delete r.dongCua; delete r.storeKey; delete r.chiCoKySoSanh; }

  // customColumns/customGroup (bản 12.46) — CHỈ thêm vào columns/columnGroups
  // khi customRange có giá trị; KHÔNG chọn bộ lọc thì columns giữ NGUYÊN
  // describeColumns(), các field thucDatSoSanh/tySoSoSanh vẫn nằm sẵn trên
  // row (luôn null) nhưng KHÔNG hiện cột nào cho chúng — vô hại.
  const customColumns = customRange
    ? buildCustomComparisonColumns({ valueKey: 'thucDatSoSanh', percentKey: 'tySoSoSanh', valueLabel: 'Thực đạt (MTD)' })
    : [];
  const columns = [...describeColumns(), ...customColumns];
  // SỬA bản 12.16 (theo yêu cầu người dùng — "nên cho xuống cuối chứ") —
  // 3 dòng tổng hợp ĐỔI sang CUỐI bảng thay vì ĐẦU (bản 11.52 đặt ở đầu
  // theo ĐÚNG bố cục file mẫu gốc, nhưng người dùng xem trên web dễ tưởng
  // "báo cáo không có Tổng" khi cuộn qua mất 3 dòng đầu — xem
  // VERSION.md bản 12.16). Đánh STT trên ĐÚNG thứ tự cuối cùng (data rồi
  // mới tới 3 dòng tổng hợp) TRƯỚC KHI cắt trang — giữ ĐÚNG STT liên tục
  // qua nhiều trang như trước (bản 11.55), chỉ đổi VỊ TRÍ hiển thị. Sau đó
  // applyDisplayCap() CHỈ cắt `rows` (dữ liệu từng siêu thị, đã có .stt
  // sẵn) rồi MỚI nối 3 dòng tổng hợp (cũng đã có .stt sẵn) vào SAU — đảm
  // bảo 3 dòng này LUÔN hiện đủ trên web dù bộ lọc quá rộng bị cắt trang
  // (giữ ĐÚNG ý đảm bảo hiển thị của bản 11.55, chỉ đổi ĐẦU → CUỐI).
  assignSttIfPresent([...rows, ...summaryRows], columns);
  const { rows: cappedDataRows, warnings: capWarnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  const cappedRows = [...cappedDataRows, ...summaryRows];
  const warnings = [...capWarnings];
  if (b2bLoadErr) {
    warnings.push(`KHÔNG đọc được danh sách B2B trong lẻ (lỗi kết nối CSDL riêng cho báo cáo này — "${b2bLoadErr.message}") — các cột "Doanh số B2B trong lẻ"/"Thực đạt bán lẻ khi trừ B2B trong lẻ" và việc trừ/cộng B2B trong lẻ vào Bán lẻ/B2B tạm thời KHÔNG áp dụng, số liệu đang hiện như CHƯA tách B2B trong lẻ. Kiểm tra cấu hình ETL_DIEM_STK_* trong .env của rp-server.`);
  }
  // Gộp CẢ 2 nguyên nhân khiến doanh thu bán buôn KHÔNG rơi vào cột CTTV/
  // Horeca/Khách buôn nào: (1) `banBuonUnclassified` — khách có
  // `DEALER.CS_LEVEL` KHÁC 1/2/3 (hoặc NULL), HOẶC STK_ID chưa có trong
  // etl.DiemStkMapping; (2) `banBuonOrphanTotal` — mã Điểm có doanh thu
  // bán buôn nhưng bị LOẠI HẲN khỏi báo cáo (thiếu cả Thực đạt lẫn Chỉ
  // tiêu ở domain `doanhthu_chinhanh`, xem "GIỚI HẠN ĐÃ BIẾT" ở vòng lặp
  // chính). KIỂM TRA + LÀM TRÒN TỪNG BÊN RIÊNG (SỬA theo review độc lập,
  // KHÔNG cộng 2 bên rồi mới so `!== 0`) — 1 bên dương bù 1 bên âm có thể
  // triệt tiêu lẫn nhau (vd +8tr chưa phân hạng và -8tr ở mã Điểm bị
  // loại), ra tổng 0 dù CẢ 2 vấn đề đều CÓ THẬT — mất cảnh báo đúng lúc
  // cần nhất. So sánh `!== 0` (KHÔNG dùng `> 0`) — trả hàng (TRANS_CODE
  // 212) nhiều hơn bán có thể làm 1 bên ÂM, vẫn là doanh thu thật bị bỏ
  // sót, phải báo. Làm tròn TRƯỚC khi so sánh — cộng dồn qua rất nhiều
  // dòng float, phần dư dưới 1đ (không có ý nghĩa tiền tệ) có thể làm
  // `!== 0` đúng dù hiện ra "0đ" vô nghĩa.
  warnings.push(...pastSplitWarnings('(M-1)', soLieuThangTruoc), ...pastSplitWarnings('(Y-1)', soLieuNamTruoc));
  const banBuonUnclassifiedRounded = Math.round(banBuonUnclassified);
  const banBuonOrphanRounded = Math.round(banBuonOrphanTotal);
  if (banBuonUnclassifiedRounded !== 0 || banBuonOrphanRounded !== 0) {
    const moTaPhan = (soTien, lyDo) => {
      const chieu = soTien > 0 ? '' : ' (dạng trả hàng ròng, nhiều hơn bán)';
      return `${Math.abs(soTien).toLocaleString('vi-VN')}đ ${lyDo}${chieu}`;
    };
    const phanList = [];
    if (banBuonUnclassifiedRounded !== 0) {
      phanList.push(moTaPhan(banBuonUnclassifiedRounded, 'thuộc khách hàng CHƯA phân hạng đúng (dbo.DEALER.CS_LEVEL khác 1/2/3, hoặc để trống — hoặc STK_ID chưa khai trong "Ánh xạ Điểm - STK_ID")'));
    }
    if (banBuonOrphanRounded !== 0) {
      phanList.push(moTaPhan(banBuonOrphanRounded, 'thuộc mã Điểm CHƯA có Thực đạt/Chỉ tiêu nào trong kỳ nên không được tính vào các cột này'));
    }
    warnings.push(`Có doanh thu bán buôn trong kỳ KHÔNG rơi vào cột CTTV/Horeca/Khách buôn nào: ${phanList.join('; ')}. Kiểm tra CS_LEVEL/Ánh xạ Điểm trên DSMART16, hoặc đợi mã Điểm đó có đủ dữ liệu Thực đạt/Chỉ tiêu.`);
  }

  const periodLabel = appendCustomComparisonNote(
    `MTD: ${formatDateVN(range.from)} – ${formatDateVN(range.to)}`
      + ` · So tháng trước: ${formatDateVN(lastMonthRange.from)} – ${formatDateVN(lastMonthRange.to)}`
      + ` · So cùng kỳ năm trước: ${formatDateVN(lastYearRange.from)} – ${formatDateVN(lastYearRange.to)}`,
    customRange,
  );
  const columnGroups = customRange
    ? [B2B_DOMAIN_GROUP, BAN_LE_TRU_B2B_GROUP, buildCustomComparisonGroup({ keys: ['thucDatSoSanh', 'tySoSoSanh'], baseColor: 'blue' })]
    : [B2B_DOMAIN_GROUP, BAN_LE_TRU_B2B_GROUP];
  return addClosedStoresNote(
    { columns, rows: cappedRows, warnings, columnGroups, standaloneColumnColors: null, periodLabel, dataRange: range },
    stores, earliestFrom(range, lastMonthRange, lastYearRange, customRange), { shown: closedRows.length }
  );
}

// ---- Sheet "Mã hàng B2B trong bán lẻ" (bản 14.6, theo yêu cầu người
// dùng) — liệt kê CHI TIẾT từng đơn hàng ĐÃ ĐỦ điều kiện "B2B trong lẻ"
// (ĐÚNG logic lọc scope/ngưỡng của fetchB2BTrongLeByMaDiem() ở trên,
// nhưng KHÔNG cộng dồn theo mã Điểm — giữ nguyên 1 dòng/1 đơn hàng, đúng
// nhu cầu "xem được từng đơn cụ thể" thay vì chỉ xem tổng số đã trừ ở
// sheet "Theo dõi doanh thu..."). CẢ 3 KỲ (hiện tại/M-1/Y-1, theo xác
// nhận người dùng) — cột "Kỳ" phân biệt dòng nào thuộc kỳ nào.
function formatDateOnlyMtd(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

function resolveSieuThiLabelMtd(stkId, stkIdLookup) {
  if (!stkId) return null;
  const stkInfo = stkIdLookup.get(stkId);
  return (stkInfo && stkInfo.tenSieuThi) || `${stkId} (chưa khai tên)`;
}

const KY_LABEL_HIEN_TAI = 'Hiện tại (M)';
const KY_LABEL_THANG_TRUOC = 'Kỳ trước (M-1)';
const KY_LABEL_NAM_TRUOC = 'Cùng kỳ năm trước (Y-1)';

// fetchB2BTrongLeChiTiet — mirror ĐÚNG phần lọc scope/ngưỡng của
// fetchB2BTrongLeByMaDiem() ở trên (CÙNG domain/stkIdLookup/b2bSkuMap),
// chỉ khác: trả về TỪNG DÒNG đơn hàng (KHÔNG cộng dồn theo maDiem) kèm
// `ky` để gắn nhãn kỳ.
async function fetchB2BTrongLeChiTiet(pool, range, stkIdLookup, b2bSkuMap, kyLabel, stores) {
  const raw = dedupeReportRows(await fetchAllReportRows(pool, { domain: B2B_DOMAIN, filters: [{ field: 'eventDate', type: 'dateRange' }] }, { eventDate: range }));
  const rows = [];
  for (const row of raw) {
    const stkId = row.dimensions && row.dimensions.STK_ID;
    const maHang = (row.dimensions && row.dimensions.MaHangHienThi) || (row.dimensions && row.dimensions.MaHang);
    const stkInfo = stkId ? stkIdLookup.get(stkId) : null;
    const maDiem = stkInfo ? stkInfo.maDiem : null;
    if (!maDiem || !maHang) continue;
    // isKhoMaDiem() (bản mới, 21/12/2026) — SHEET NÀY liệt kê TỪNG đơn
    // hàng, KHÔNG đi qua vòng lặp chính (đã lọc Kho từ
    // fetchActualTotalMap()) — PHẢI tự lọc Kho ở ĐÚNG đây, khác hẳn
    // fetchB2BTrongLeByMaDiem() ở trên (chỉ cần phòng vệ vì giá trị đã
    // được lọc gián tiếp qua vòng lặp chính).
    if (isKhoMaDiem(stores.mapping, maDiem)) continue;
    const skuInfo = b2bSkuMap.get(maHang);
    if (!skuInfo || !matchesScope(skuInfo, stores.maDiemOf(maDiem))) continue;
    const amountSoSanh = (row.measures && row.measures.AmountSoNguong) || 0;
    if (amountSoSanh <= skuInfo.nguongGiaTri) continue;
    rows.push({
      maHang,
      tenHang: (row.dimensions && row.dimensions.TenHang) || '',
      soLuong: (row.measures && row.measures.SoLuong) || 0,
      giaTri: (row.measures && row.measures.GiaTriDonHang) || 0,
      soBill: (row.dimensions && row.dimensions.SoBill) || '',
      ngayGiaoDich: formatDateOnlyMtd(row.eventDate),
      tenSieuThi: resolveSieuThiLabelMtd(stkId, stkIdLookup),
      maDiem: stores.maDiemOf(maDiem),
      ky: kyLabel
    });
  }
  return rows;
}

function describeB2BChiTietColumns() {
  return [
    { key: 'stt', label: 'TT', width: 0.5 },
    { key: 'maHang', label: 'Mã hàng', width: 1.1 },
    { key: 'tenHang', label: 'Tên mặt hàng', width: 2.4 },
    { key: 'soLuong', label: 'Số lượng', width: 0.9 },
    { key: 'giaTri', label: 'Giá trị', width: 1.3 },
    { key: 'soBill', label: 'Số bill', width: 1 },
    { key: 'ngayGiaoDich', label: 'Ngày giao dịch', width: 1 },
    { key: 'tenSieuThi', label: 'Siêu thị giao dịch', width: 1.8 },
    { key: 'maDiem', label: 'Mã siêu thị', width: 0.9 },
    { key: 'ky', label: 'Kỳ', width: 1.4 }
  ];
}

async function runDoanhThuMtdKeHoachB2BChiTiet(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');
  const range = resolveMtdRange(filterValues);
  const mtdDayCount = periodDayCount(range.from, range.to);
  const lastMonthEnd = addDaysISO(range.from, -1);
  const lastMonthRange = { from: addDaysISO(lastMonthEnd, -(mtdDayCount - 1)), to: lastMonthEnd };
  const lastYearRange = { from: shiftYearISO(range.from, -1), to: shiftYearISO(range.to, -1) };

  const [stores, b2bSkuMap] = await Promise.all([loadRevenueStores(filterValues, range.to, { onlyInScope: true }), loadB2BTrongLeSkus()]);
  const stkIdLookup = buildStkIdLookup(stores.mapping);
  const b2bLoadErr = b2bSkuMap.size === 0 ? getB2BTrongLeLoadError() : null;

  const [hienTai, thangTruoc, namTruoc] = await Promise.all([
    fetchB2BTrongLeChiTiet(pool, range, stkIdLookup, b2bSkuMap, KY_LABEL_HIEN_TAI, stores),
    fetchB2BTrongLeChiTiet(pool, lastMonthRange, stkIdLookup, b2bSkuMap, KY_LABEL_THANG_TRUOC, stores),
    fetchB2BTrongLeChiTiet(pool, lastYearRange, stkIdLookup, b2bSkuMap, KY_LABEL_NAM_TRUOC, stores)
  ]);
  // Sắp xếp theo Mã hàng rồi Ngày giao dịch (review độc lập phát hiện —
  // thiếu sort, 3 mảng nối thẳng ra theo đúng thứ tự SQL trả về, khó dò
  // khi có nhiều dòng) — KHÔNG đổi số liệu, chỉ đổi thứ tự hiển thị.
  const rows = [...hienTai, ...thangTruoc, ...namTruoc].sort((a, b) =>
    String(a.maHang).localeCompare(String(b.maHang)) || String(a.ngayGiaoDich).localeCompare(String(b.ngayGiaoDich)));

  const columns = describeB2BChiTietColumns();
  assignSttIfPresent(rows, columns);
  const { rows: cappedRows, warnings } = applyDisplayCap(rows, pagination, { entityLabel: 'dòng' });
  if (b2bLoadErr) {
    warnings.push(`KHÔNG đọc được danh sách B2B trong lẻ (lỗi kết nối CSDL riêng cho báo cáo này — "${b2bLoadErr.message}") — sheet này tạm thời KHÔNG CÓ dữ liệu. Kiểm tra cấu hình ETL_DIEM_STK_* trong .env của rp-server.`);
  }

  // Dòng "Tổng cộng" RIÊNG cho từng kỳ (bản mới, theo yêu cầu người dùng
  // — "tính tổng của từng mục M, M-1 và Y-1") — tính TRƯỚC khi
  // applyDisplayCap() cắt trang (dùng ĐÚNG mảng gốc hienTai/thangTruoc/
  // namTruoc, chưa gộp/sort), ĐÚNG tinh thần "dòng Tổng LUÔN hiện đủ dù bộ
  // lọc rộng bị cắt trang" ở runPushSaleByItem() — rồi nối vào SAU
  // cappedRows (không tính vào rows trước khi cắt, tránh vừa chiếm 1 suất
  // phân trang vừa cộng sai nếu rows bị cắt bớt).
  // Mỗi kỳ là 1 dòng Tổng RIÊNG (không gộp 3 kỳ thành 1 dòng) vì đây là 3
  // khoảng thời gian khác nhau, cộng chung lại thành 1 số không có ý
  // nghĩa — dùng ĐÚNG cột `ky` để phân biệt, nhất quán với dòng chi tiết.
  // LUÔN tạo đủ 3 dòng Tổng dù 1 kỳ có 0 dòng chi tiết (review độc lập
  // phát hiện — trước đây ẩn hẳn dòng Tổng của kỳ rỗng, dễ khiến người
  // xem hiểu NHẦM là thiếu dữ liệu/lỗi thay vì đúng là 0 thật) — hiện rõ
  // "Tổng cộng: 0" cho đúng kỳ đó.
  const buildKyTotalRow = (kyRows, kyLabel) => ({
    maHang: '', tenHang: 'Tổng cộng', soBill: '', ngayGiaoDich: '', tenSieuThi: '', maDiem: '',
    soLuong: kyRows.reduce((t, r) => t + (r.soLuong || 0), 0),
    giaTri: kyRows.reduce((t, r) => t + (r.giaTri || 0), 0),
    ky: kyLabel,
    __isSubtotal: true
  });
  const totalRows = [
    buildKyTotalRow(hienTai, KY_LABEL_HIEN_TAI),
    buildKyTotalRow(thangTruoc, KY_LABEL_THANG_TRUOC),
    buildKyTotalRow(namTruoc, KY_LABEL_NAM_TRUOC)
  ];

  const periodLabel = `MTD: ${formatDateVN(range.from)} – ${formatDateVN(range.to)}`
    + ` · So tháng trước: ${formatDateVN(lastMonthRange.from)} – ${formatDateVN(lastMonthRange.to)}`
    + ` · So cùng kỳ năm trước: ${formatDateVN(lastYearRange.from)} – ${formatDateVN(lastYearRange.to)}`;
  return addClosedStoresNote({
    columns,
    rows: [...cappedRows, ...totalRows],
    warnings,
    displayTitle: 'Theo dõi doanh thu MTD theo kế hoạch — Mã hàng B2B trong bán lẻ',
    periodLabel,
    dataRange: range
  }, stores, lastYearRange.from, { shown: stores.closedInPeriod(lastYearRange.from).length });
}

const DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS = [
  { value: 'tongHop', label: 'Theo dõi doanh thu', runFn: runDoanhThuMtdKeHoachTongHop },
  { value: 'b2bChiTiet', label: 'Mã hàng B2B trong bán lẻ', runFn: runDoanhThuMtdKeHoachB2BChiTiet }
];
const DOANHTHU_MTD_KEHOACH_SHEET_RUNNERS = Object.fromEntries(DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS.map(s => [s.value, s.runFn]));
const DOANHTHU_MTD_KEHOACH_DEFAULT_SHEET = DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS[0].value;

// runDoanhThuMtdKeHoachReport (bản 14.6, THAY HẲN — nay là dispatcher 2
// sheet, mirror ĐÚNG mẫu runForecastPostReport()/runTop200SaleReport()) —
// GIỮ NGUYÊN TÊN HÀM export (SourceType='doanhThuMtdKeHoach' vẫn gọi đúng
// tên này ở lib/reportRunner.js, KHÔNG cần sửa file đó).
async function runDoanhThuMtdKeHoachReport(definition, filterValues, pagination) {
  const sheet = (filterValues && filterValues.sheet) || DOANHTHU_MTD_KEHOACH_DEFAULT_SHEET;
  const runFn = DOANHTHU_MTD_KEHOACH_SHEET_RUNNERS[sheet] || DOANHTHU_MTD_KEHOACH_SHEET_RUNNERS[DOANHTHU_MTD_KEHOACH_DEFAULT_SHEET];
  return runFn(definition, filterValues, pagination);
}

module.exports = {
  runDoanhThuMtdKeHoachReport, describeColumns,
  DOANHTHU_MTD_KEHOACH_SHEET_OPTIONS, DOANHTHU_MTD_KEHOACH_DEFAULT_SHEET
};
