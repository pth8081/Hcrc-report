// lib/doanhThuTongHopHcrcRunner.js — SourceType='doanhThuTongHopHcrc' (bản
// 10.82, theo yêu cầu người dùng — "Báo cáo tổng hợp doanh thu siêu thị
// hàng ngày", dựa trên file mẫu thật đội vận hành đang tự tổng hợp tay).
//
// MỖI DÒNG = 1 mã Điểm, với 3 KHỐI SỐ LIỆU tính SONG SONG cho CÙNG 1 ngày
// được chọn: Ngày (đúng ngày đó), Tháng (từ đầu tháng tới ngày đó), Năm
// (từ đầu năm tới ngày đó) — KHÁC các báo cáo composite khác (chỉ 1 khối
// "khoảng ngày" người dùng tự chọn) — đây là lý do viết RUNNER RIÊNG thay
// vì dùng lib/compositeReportRunner.js (definition không có khái niệm "3
// khối cùng lúc, mỗi khối 1 khoảng ngày khác nhau tính từ 1 ngày neo").
//
// BẢN 10.86 — BỎ VIEW MỚI `vw_DoanhThuTongHopHCRC`/domain
// `doanhthu_tonghop_hcrc` (bản 10.82), TÁI DÙNG domain `doanhthu_nganhhang`
// ĐÃ CÓ SẴN + ĐANG CHẠY THẬT (theo đề xuất người dùng — domain đó ĐÃ tách
// sẵn Bán buôn/Bán lẻ cho báo cáo "Doanh thu theo ngành hàng" đang hiển thị
// đúng số) thay vì chờ tạo VIEW/job đồng bộ MỚI. `doanhthu_nganhhang` gộp
// theo (STK_ID, DEPT_ID, ngày) — mỗi siêu thị có NHIỀU dòng (1 dòng/ngành
// hàng) — CỘNG DỒN thêm 1 bước theo STK_ID (bỏ DEPT_ID) ở
// `sumNganhHangByStk()` dưới đây để ra đúng 1 dòng/siêu thị.
// LƯU Ý: cột "Địa điểm" (STOCK.PLACE) KHÔNG có trong bất kỳ domain đã có
// nào — TẠM ĐỂ TRỐNG (null) ở bản này, chưa lấy ra được — xem
// "bc-doanh-thu-tong-hop-hcrc.md" mục ghi chú bản 10.86.
//
// TÁI DÙNG tối đa hạ tầng đã có (không viết lại):
//   - aggregateDailyRowsByEntity (compositeReportRunner.js) — cộng dồn nhiều ngày về 1 dòng.
//   - remapRowsToDiem (lib/diemStkMapping.js) — dịch STK_ID -> mã Điểm,
//     CỘNG DỒN đúng theo danh sách MaStkMoi của từng mã Điểm.
//   - loadRevenueStores/sumTransactionsByStore (lib/closedStores.js) — danh sách siêu thị đã xử lý cửa hàng đóng
//     cửa, và dịch BU_ID -> siêu thị cho domain `giaodich_chinhanh`.
//   - fetchTargetRows/aggregateTargetRowsByEntity (lib/salesTargetsReader.js) — Chỉ tiêu,
//     DÙNG CHUNG domain `sales-targets-hcrc` đã có cho "Doanh thu cuối
//     ngày" (theo yêu cầu người dùng, KHÔNG tạo Chỉ tiêu riêng).
//
// Số nhân sự: đếm SỐ TÀI KHOẢN được gán quyền xem đúng mã Điểm đó
// (app.UserStoreAccess, CSDL RP — theo yêu cầu người dùng "lấy từ phân
// quyền đã có nhân viên thuộc siêu thị nào là chuẩn nhất") — KHÔNG phải dữ
// liệu DSMART16, đọc THẲNG bằng SQL riêng (không qua domain/dwh.ReportFacts).
//
// "Kế hoạch DT"/"Kế hoạch Bill" hiện trong khối NGÀY thực ra là kế hoạch
// CỦA CẢ THÁNG (đã xác nhận với người dùng, khớp đúng số liệu mẫu — kế
// hoạch ngày không có ý nghĩa tách rời theo từng ngày trong hệ Chỉ tiêu
// hiện có) — dùng CHUNG đúng số đã tính cho khối Tháng, không tính lại.
//
// "Dự kiến hoàn thành kế hoạch" (bản dự báo, theo yêu cầu người dùng) =
// (Doanh thu luỹ kế tháng / số ngày đã qua trong tháng) × tổng số ngày
// trong tháng, so với Kế hoạch DT (cả tháng).
const { sql, getPool } = require('../db');
const { aggregateDailyRowsByEntity } = require('./compositeReportRunner');
const { fetchTargetRows, aggregateTargetRowsByEntity } = require('./salesTargetsReader');
const { remapRowsToDiem } = require('./diemStkMapping');
const {
  loadRevenueStores, revenueDaysOf, loadClosedStoreBills, sumTransactionsByStore, addClosedStoresNote, CLOSED_GROUP_LABEL, CLOSED_TOTAL_LABEL,
  CLOSED_SECTION_COLOR, GRAND_TOTAL_WITH_CLOSED, undeclaredStoresWarning
} = require('./closedStores');
const { describeColumns } = require('./reportEngine');
const { assignSttIfPresent } = require('./reportCellFormat');
const { resolveMaDiemListForDepartment } = require('./departmentStoreMapping');
const { formatDateVN } = require('./reportTitleDate');

// buildPeriodLabel (bản 12.21, theo yêu cầu người dùng — "tiêu đề các báo
// cáo đều phải thể hiện khoảng thời gian") — báo cáo này so sánh ĐỒNG THỜI
// 3 khối Ngày/Tháng/Năm từ CÙNG 1 ngày mốc (`today`, xem đầu
// runDoanhThuTongHopHcrcReport()) — nêu rõ cả 3 khoảng, không chỉ "ngày".
// BỎ QUA khi `exportTitle` đã dùng token "{ngayBaoCao}" (CẢ 2 báo cáo dùng
// runner này, xem scripts/seedDoanhThuTongHopHcrcReport.js, ĐỀU khai token
// này) — tránh lặp lại ngày.
function buildPeriodLabel(definition, { dayFrom, monthFrom, monthTo, yearFrom, yearTo }) {
  const titleWithToken = definition.exportTitle || definition.title;
  if (titleWithToken?.includes('{ngayBaoCao}')) return null;
  return `Ngày: ${formatDateVN(dayFrom, '/')} · Tháng: ${formatDateVN(monthFrom, '/')} - ${formatDateVN(monthTo, '/')} · Năm: ${formatDateVN(yearFrom, '/')} - ${formatDateVN(yearTo, '/')}`;
}

// Bản 10.86 — 2 domain ĐÃ CÓ SẴN, KHÔNG dùng domain mới doanhthu_tonghop_hcrc.
const AREA_DOMAIN = 'doanhthu_chinhanh'; // chỉ lấy dienTich/chain (dimensions, camelCase)
const NGANHHANG_DOMAIN = 'doanhthu_nganhhang'; // DoanhThu/DoanhThuBanLe/DoanhThuBanBuon/LaiGop (PascalCase), gộp theo (STK_ID, DEPT_ID, ngày)
const TRANSACTION_DOMAIN = 'giaodich_chinhanh';
const TARGET_DOMAIN = 'sales-targets-hcrc';
const NGANHHANG_MEASURE_KEYS = ['DoanhThu', 'DoanhThuBanLe', 'DoanhThuBanBuon', 'LaiGop'];

// vietnamTodayISO/firstOfMonth — COPY nguyên từ compositeReportRunner.js
// (hàm đó KHÔNG export, xem chú thích bản 8.26 ở file gốc giải thích lý do
// PHẢI cố định múi giờ Việt Nam, không phụ thuộc múi giờ máy chủ).
function vietnamTodayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
}
function firstOfMonth(dateStr) { return `${dateStr.slice(0, 7)}-01`; }
function firstOfYear(dateStr) { return `${dateStr.slice(0, 4)}-01-01`; }
function daysInMonth(dateStr) {
  const [y, m] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function dayOfMonth(dateStr) { return Number(dateStr.slice(8, 10)); }
// Bản 11.20 (theo yêu cầu người dùng — "Kế hoạch tháng" phải cộng ĐỦ CẢ
// THÁNG đúng file target đã upload theo tháng, KHÁC "Thực hiện" chỉ cộng
// dồn tới hôm nay) — dùng cho fetchTargetsByMaDiem(toPeriod), xem chú
// thích bản 11.20 ở chỗ gọi.
function lastOfMonth(dateStr) {
  return `${dateStr.slice(0, 7)}-${String(daysInMonth(dateStr)).padStart(2, '0')}`;
}

function divOrNull(numerator, denominator) {
  if (!denominator) return null;
  return numerator / denominator;
}
function pctOrNull(numerator, denominator) {
  const v = divOrNull(numerator, denominator);
  return v === null ? null : v * 100;
}

// Bản 11.8 — SỬA LỖI THẬT (người dùng chỉ ra "Cột Lãi gộp theo từng ngày
// đang chưa chính xác"): Lãi gộp TRƯỚC ĐÂY lấy từ domain
// `doanhthu_nganhhang` (measure `LaiGop`, PascalCase, gộp theo STK_ID,
// DEPT_ID — đồng bộ qua job RIÊNG, xem etl/scripts/seedNganhHangSync.js)
// — NHƯNG "Báo cáo doanh thu cuối ngày" (LUÔN ĐÚNG, người dùng xác nhận)
// lấy Lãi gộp từ domain KHÁC: `doanhthu_chinhanh` (measure `laiGop`,
// camelCase — xem `scripts/seedLdtdHcrcReports.js`:
// `current.measures.laiGop`). 2 domain này đồng bộ bằng 2 JOB RIÊNG,
// KHÁC THỜI ĐIỂM — đã có SẴN ghi chú thật ở
// `etl/scripts/seedLdtdHcrcSync.js` (bản 10.34, lý do rút cron
// `doanhthu_chinhanh` xuống 2 phút): *"Lãi gộp gốc/Thành viên ĐÃ lệch
// nhau NGAY LÚC 22:30 CÙNG NGÀY... vì SURPLUS biến động LIÊN TỤC trong
// ngày"* — tức SURPLUS (gốc tính Lãi gộp) trong DSMART16 có thể đổi giá
// trị NHIỀU LẦN trong ngày (giá vốn tính lại), nên 2 pipeline "chụp" dữ
// liệu ở 2 thời điểm khác nhau SẼ ra 2 con số Lãi gộp khác nhau, dù CÙNG
// công thức gốc — CÀNG RÕ ở khối Ngày (1 ngày, ít dữ liệu, chênh lệch
// thời điểm chụp ảnh hưởng tỉ lệ % lớn) hơn khối Tháng/Năm (nhiều ngày,
// chênh lệch trung bình hoá bớt).
//
// SỬA: đổi HẲN sang đọc Lãi gộp từ `doanhthu_chinhanh` (ĐÚNG domain "Doanh
// thu cuối ngày" dùng) — khớp tuyệt đối giữa 2 báo cáo, không còn lệch do
// khác pipeline đồng bộ. KHÔNG đổi DT bán buôn/bán lẻ (domain
// `doanhthu_nganhhang` là nguồn DUY NHẤT có tách buôn/lẻ — `doanhthu_chinhanh`
// chỉ có `doanhThu` gộp chung, không tách được) — người dùng cũng KHÔNG
// báo DT bán buôn/bán lẻ sai, chỉ Lãi gộp.
function sumLaiGopByStk(rows) {
  const byStk = new Map();
  for (const row of rows) {
    const stkId = row.entityCode; // domain doanhthu_chinhanh khoá STK_ID TRỰC TIẾP (keyColumn='STK_ID'), KHÔNG qua dimensions như doanhthu_nganhhang.
    if (!stkId) continue;
    byStk.set(stkId, (byStk.get(stkId) || 0) + ((row.measures && row.measures.laiGop) || 0));
  }
  return byStk;
}
function remapLaiGopToMaDiem(byStk, diemMapping) {
  const rowsForRemap = [...byStk.entries()].map(([stkId, laiGop]) => ({ entityCode: stkId, dimensions: {}, measures: { laiGop } }));
  const diemRows = remapRowsToDiem(rowsForRemap, diemMapping, false);
  const out = new Map();
  for (const r of diemRows) out.set(r.entityCode, (r.measures && r.measures.laiGop) || 0);
  return out;
}

// Bản 11.4 — SỬA LỖI HIỆU NĂNG THẬT (người dùng báo "chạy rất chậm", báo
// cáo nhiều phút mới ra, "Xuất Excel theo tháng" timeout "Failed to
// fetch"): TRƯỚC ĐÂY fetch domain `doanhthu_nganhhang`/`giaodich_chinhanh`
// RIÊNG 3 LẦN (khối Ngày/Tháng/Năm — mỗi lần 1 lượt gọi DWH + vòng lặp
// phân trang `fetchAllReportRows` RIÊNG), dù khối Năm (rộng nhất) ĐÃ CHỨA
// SẴN toàn bộ dữ liệu của khối Ngày/Tháng (2 khối đó là TẬP CON của khối
// Năm, cùng neo "hôm nay") — dư thừa 2/3 số lượt gọi DWH một cách không
// cần thiết. SỬA theo ĐÚNG mẫu đã dùng (và đã chạy ổn định thật) ở
// lib/doanhThuTongHopHcrcMonthlyExport.js (bản 10.87) — fetch RAW ROWS
// domain đó CHỈ 1 LẦN (khoảng rộng nhất: đầu năm -> hôm nay), GOM NHÓM
// THEO NGÀY trong bộ nhớ (bucketByDay), rồi CẮT LẠI (rowsInRange, không
// gọi DWH nữa) cho từng khối Ngày/Tháng/Năm — cộng dồn đúng y hệt công
// thức cũ, chỉ đổi CÁCH LẤY DỮ LIỆU. Các hàm dưới đây TRƯỚC ĐÂY định nghĩa
// RIÊNG trong doanhThuTongHopHcrcMonthlyExport.js — gộp về ĐÂY (nguồn sự
// thật duy nhất) để dùng CHUNG cho CẢ báo cáo xem trên web/Xuất Excel/Xuất
// PDF (file này) LẪN "Xuất Excel theo tháng" (monthlyExport.js import lại
// từ đây), tránh lệch logic nếu sửa 1 nơi quên sửa nơi kia.
function toISODate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}
// Bản 11.7 — SỬA LỖI HIỆU NĂNG THẬT (người dùng báo VẪN CHẬM sau bản
// 11.4 dù đã bỏ gọi lặp lại 3 lần): `fetchAllReportRows()`
// (lib/compositeReportRunner.js) phân trang bằng OFFSET/FETCH — MỖI
// TRANG LÀ 1 TRUY VẤN HOÀN TOÀN RIÊNG, không giữ "con trỏ" giữa các lượt
// gọi, nên SQL Server phải QUÉT LẠI TỪ ĐẦU rồi SKIP đúng offset đó ở MỖI
// LƯỢT. Domain `doanhthu_nganhhang` gộp theo (STK_ID, DEPT_ID, ngày) —
// khoảng CẢ NĂM (~40 siêu thị × hơn chục ngành hàng × ~320 ngày) có thể
// ra hàng trăm nghìn dòng, cần hàng chục lượt gọi 5000 dòng/lượt — lượt
// CUỐI phải quét qua gần hết số dòng đó trước khi tới đúng offset, tổng
// khối lượng quét lặp lại gấp NHIỀU LẦN số dòng thật — đây mới là nguyên
// nhân CHÍNH gây chậm (bản 11.4 chỉ bỏ được 2/3 SỐ LẦN gọi domain kiểu
// này — Ngày/Tháng — khối NĂM vẫn quét kiểu OFFSET/FETCH y hệt, dù giờ
// chỉ còn gọi 1 lần thay vì 3).
//
// SỬA: đọc THẲNG 1 TRUY VẤN DUY NHẤT, KHÔNG OFFSET/FETCH, KHÔNG ORDER BY
// (không cần sắp xếp gì — `bucketByDay()` tự gom lại theo ngày ngay sau)
// — SQL Server chỉ cần quét ĐÚNG 1 LƯỢT thay vì lặp lại hàng chục lần —
// mirror đúng cách `lib/reportFactsHelpers.js` đã né OFFSET/FETCH ở bản
// 9.83/9.87 cho domain tồn kho lớn (xem chú thích ở `dwh/schema.sql` —
// CÙNG LOẠI sự cố thật đã gặp trước đây, khác domain). Dòng trả về giữ
// ĐÚNG shape {entityCode, eventDate, dimensions, measures, syncedAt} như
// `fetchAllReportRows()` cũ (qua `reportEngine.js:parseRow()`) — không
// đổi gì ở `bucketByDay()`/`sumNganhHangByStk()`/`sumTransactionsByStore()`
// phía sau.
async function fetchRawRows(pool, domain, from, to) {
  const result = await pool.request()
    .input('domain', sql.VarChar(50), domain)
    .input('from', sql.Date, from)
    .input('to', sql.Date, to)
    .query(`
      SELECT EntityCode, EventDate, Dimensions, Measures, SyncedAt
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
    `);
  return result.recordset.map(r => ({
    entityCode: r.EntityCode,
    eventDate: r.EventDate,
    dimensions: JSON.parse(r.Dimensions || '{}'),
    measures: r.Measures ? JSON.parse(r.Measures) : {},
    syncedAt: r.SyncedAt
  }));
}
// Bản 11.6 — SỬA LỖI THẬT (người dùng chỉ ra "Số bill và số giao dịch
// bạn đang lấy sai" — so với "Báo cáo doanh thu cuối ngày" LUÔN ĐÚNG,
// đọc CÙNG domain `giaodich_chinhanh`/`doanhthu_nganhhang` qua
// `lib/compositeReportRunner.js:aggregateDailyRowsByEntity()`): hàm đó
// DEDUPE theo ĐÚNG (entityCode, eventDate) — GIỮ dòng `syncedAt` MỚI
// NHẤT, BỎ dòng cũ hơn — TRƯỚC KHI cộng dồn, vì job "Live" (đồng bộ liên
// tục, rescan vài ngày/40 ngày gần nhất) VÀ job "Lịch sử" (3h sáng, đọc
// DSMART16_EOM) CÙNG ghi vào domain này, nên 1 (entityCode, ngày) có thể
// có 2 DÒNG THẬT từ 2 `SourceSystem` khác nhau trong `dwh.ReportFacts`
// (ràng buộc UNIQUE chỉ chặn trùng CÙNG SourceSystem, không chặn trùng
// GIỮA 2 SourceSystem) ở những ngày cả 2 job cùng chạm tới (vùng rescan
// chồng lấn). Bản 11.4 (gộp hàm fetch-once-gom-theo-ngày về đây) BỎ QUÊN
// bước dedupe này — `sumNganhHangByStk()`/`sumTransactionsByStore()` cộng
// THẲNG mọi dòng `rowsInRange()` trả về, nên NHỮNG NGÀY bị trùng 2 dòng
// sẽ bị CỘNG GẤP ĐÔI (Số Bill, Số giao dịch, DT bán buôn/bán lẻ/Lãi gộp
// — mọi đo lường của domain `doanhthu_nganhhang`/`giaodich_chinhanh` đều
// bị ảnh hưởng, không riêng Số Bill) — đúng lỗi "Xuất Excel theo tháng"
// (doanhThuTongHopHcrcMonthlyExport.js, bản 10.87) đã có SẴN từ trước,
// chỉ chưa ai phát hiện vì chưa so sánh chéo với "Doanh thu cuối ngày".
// SỬA: dedupe NGAY KHI gom theo ngày (áp dụng CHUNG cho mọi lượt gọi
// `rowsInRange()` sau đó, không cần sửa 2 nơi) — mirror ĐÚNG logic giữ
// `syncedAt` mới nhất của `aggregateDailyRowsByEntity()`.
function bucketByDay(rawRows) {
  const byDay = new Map(); // ngày -> Map(entityCode -> dòng syncedAt mới nhất)
  for (const row of rawRows) {
    if (!row.entityCode) continue;
    const d = toISODate(row.eventDate);
    if (!byDay.has(d)) byDay.set(d, new Map());
    const dayMap = byDay.get(d);
    const existing = dayMap.get(row.entityCode);
    if (!existing || (row.syncedAt && (!existing.syncedAt || row.syncedAt > existing.syncedAt))) {
      dayMap.set(row.entityCode, row);
    }
  }
  const out = new Map();
  for (const [d, dayMap] of byDay) out.set(d, [...dayMap.values()]);
  return out;
}
function rowsInRange(byDay, from, to) {
  const out = [];
  for (const [d, dayRows] of byDay) {
    if (d >= from && d <= to) out.push(...dayRows);
  }
  return out;
}

// Doanh thu Bán buôn/Bán lẻ/Lãi gộp — domain `doanhthu_nganhhang` khoá
// MaThucThe (1 dòng/siêu thị/NGÀNH HÀNG/ngày, KHÔNG phải 1 dòng/siêu thị)
// — cộng dồn theo STK_ID (bỏ DEPT_ID) ở đây mới ra đúng 1 dòng/siêu thị.
const stkIdOf = (row) => row.dimensions && row.dimensions.STK_ID && row.dimensions.STK_ID.trim(); // xem bản 10.89 bên dưới

function sumNganhHangByStk(rows) {
  const byStk = new Map();
  for (const row of rows) {
    // Bản 10.89 — SỬA LỖI THẬT: cột STK_ID trong `Dimensions` của VIEW
    // nguồn `V_HCRC_DOANHTHU_NGANHHANG` KHÔNG RTRIM (lưu nguyên dạng
    // CHAR có đệm khoảng trắng, vd "12171       ") — khác hẳn STK_ID dùng
    // làm entityCode của domain `doanhthu_chinhanh` (đã gọn sẵn qua ETL).
    // KHÔNG trim ở đây khiến remapRowsToDiem() không khớp được BẤT KỲ mã
    // kho nào với danh sách ở "Ánh xạ Điểm - STK_ID" (đã gọn), khiến toàn
    // bộ DT bán buôn/bán lẻ/Lãi gộp ra 0 dù VIEW nguồn có đủ dữ liệu thật.
    const stkId = stkIdOf(row);
    if (!stkId) continue;
    let acc = byStk.get(stkId);
    if (!acc) { acc = {}; byStk.set(stkId, acc); }
    const m = row.measures || {};
    for (const key of NGANHHANG_MEASURE_KEYS) acc[key] = (acc[key] || 0) + (m[key] || 0);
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

// Bản 10.93 — SỬA LỖI THẬT (người dùng chỉ ra, ảnh chụp cột "Số lượng
// nhân sự" luôn = 0 ở MỌI siêu thị): TRƯỚC ĐÂY đếm theo `app.UserStoreAccess`
// — bảng này CHỈ có dòng khi Admin CHỦ ĐỘNG giới hạn phạm vi xem dữ liệu
// của 1 người (xem rp-db/schema.sql) — MẶC ĐỊNH mọi tài khoản "xem được
// toàn bộ" (KHÔNG có dòng nào trong bảng này), nên bảng gần như luôn
// RỖNG trong thực tế, không phản ánh đúng "nhân viên nào thuộc siêu thị
// nào" như người dùng cần. Đổi sang dùng ĐÚNG nguồn người dùng gợi ý —
// `app.Users.Department` (đồng bộ TỰ ĐỘNG từ VPDT/HCRC Workspace, LUÔN có
// dữ liệu, không phụ thuộc Admin có giới hạn quyền hay chưa) + suy ra Mã
// Điểm qua `resolveMaDiemForDepartment()` (lib/departmentStoreMapping.js
// — ĐÃ DÙNG SẴN cho gợi ý phạm vi ở trang "Người dùng", rp-server/routes/users.js).
// Bản 10.95 — SỬA LỖI THẬT (người dùng xác nhận trực tiếp): TRƯỚC ĐÂY lọc
// `IsActive = 1` — SAI Ý NGHĨA. `IsActive` chỉ là "có được CẤP QUYỀN ĐĂNG
// NHẬP xem báo cáo hay không" (admin bấm "Mở khoá" tay — xem
// routes/users.js:POST /sync) — HOÀN TOÀN KHÁC "có đang làm việc hay
// không". Theo xác nhận của người dùng: "ai tôi cho xem báo cáo tôi mới
// active, mặc định tài khoản CHƯA active" — nghĩa là TUYỆT ĐẠI ĐA SỐ nhân
// viên siêu thị (không cần đăng nhập xem báo cáo) sẽ MÃI MÃI
// `IsActive = 0` dù vẫn đang làm việc bình thường — lọc theo cờ này sẽ
// luôn đếm ra GẦN NHƯ 0.
//
// SỬA: đổi sang lọc theo "còn xuất hiện trong danh bạ HWS ở LẦN ĐỒNG BỘ
// GẦN NHẤT" — `LastSyncedAt` được ghi lại đúng SYSUTCDATETIME() cho MỌI
// tài khoản còn thấy trong danh bạ ở MỖI lần đồng bộ (xem routes/users.js
// :POST /sync, vòng lặp `activeItems` — chạy trước mọi kiểm tra IsActive,
// không phân biệt đã mở khoá hay chưa). Tài khoản đã nghỉ việc (không còn
// trong danh bạ ở lần đồng bộ gần nhất) sẽ KHÔNG được cập nhật
// LastSyncedAt nữa -> tự động loại khỏi phép đếm này mà không cần đụng gì
// tới IsActive. So sánh với MAX(LastSyncedAt) thay vì hardcode "trong N
// ngày gần đây" — đồng bộ ở trang "Người dùng" là BẤM TAY, không chạy
// định kỳ cố định (xem lib/hcrcWorkspaceClient.js), nên không có chu kỳ
// thời gian cố định nào để giả định.
async function fetchStaffCountByMaDiem() {
  const rpPool = await getPool('RP');
  const result = await rpPool.request().query(`
    SELECT Id, Department FROM app.Users
    WHERE AuthSource = 'hcrcWorkspace'
      AND LastSyncedAt >= DATEADD(MINUTE, -5, (SELECT MAX(LastSyncedAt) FROM app.Users WHERE AuthSource = 'hcrcWorkspace'))
  `);
  const byMaDiem = new Map();
  for (const r of result.recordset) {
    // resolveMaDiemListForDepartment() (bản 12.25, lib/departmentStoreMapping.js)
    // tự tách sẵn 1 Department gộp NHIỀU Mã Điểm theo dấu phẩy (bản 10.97,
    // theo yêu cầu người dùng — vd 1 bộ phận phụ trách CHUNG 2 siêu thị
    // liền kề, KHÔNG tách riêng theo từng điểm) — DÙNG CHUNG 1 hàm với
    // lib/permissions.js/routes/users.js, KHÔNG tự tách riêng ở đây nữa.
    // CỘNG ĐỦ số người đó vào MỖI mã trong danh sách (không chia đều), vì
    // cùng 1 người vẫn tính là nhân sự phục vụ CẢ 2 điểm, không phải 1 nửa
    // người mỗi điểm.
    for (const code of await resolveMaDiemListForDepartment(r.Department)) {
      byMaDiem.set(code, (byMaDiem.get(code) || 0) + 1);
    }
  }
  return byMaDiem;
}

function buildColumns(labels) {
  return [
    { key: 'stt', label: 'TT' },
    { key: 'maQLKV', label: 'Mã QLKV' },
    { key: 'maDiem', label: 'Mã điểm' },
    { key: 'stkId', label: 'Mã ST/CH' },
    { key: 'tenSieuThi', label: 'Tên siêu thị/cửa hàng' },
    { key: 'chain', label: 'Nhóm chuỗi' },
    { key: 'dienTich', label: 'Diện tích (m2)' },
    { key: 'diaDiem', label: 'Địa điểm' },
    { key: 'nhanSu', label: 'Số lượng nhân sự' },

    { key: 'soBillDay', label: 'Số Bill' },
    { key: 'dtBanBuonDay', label: 'DT bán buôn' },
    { key: 'dtBanLeDay', label: 'DT bán lẻ' },
    { key: 'tongCongDay', label: 'Tổng cộng' },
    { key: 'laiGopDay', label: 'Lãi gộp' },
    { key: 'tyLeLaiGopDay', label: 'Tỉ lệ lãi gộp/DT', format: 'percent', decimals: 2 },
    { key: 'dtBqBillDay', label: 'DT bán lẻ BQ/Bill' },
    { key: 'dtBqM2Day', label: 'DT bán lẻ BQ/m2' },
    { key: 'khDoanhThuThang', label: 'Kế hoạch DT (tháng)' },
    { key: 'khBillThang', label: 'Kế hoạch Bill (tháng)' },
    { key: 'khTbGioHangThang', label: 'Kế hoạch TB giỏ hàng (tháng)' },
    { key: 'hoanThanhDTLuyKeThang', label: 'Hoàn thành DT luỹ kế (tháng)', format: 'percent', decimals: 2 },
    { key: 'duKienHoanThanh', label: 'Dự kiến hoàn thành kế hoạch (tháng)', format: 'percent', decimals: 2 },

    { key: 'soBillMonth', label: 'Số Bill' },
    { key: 'dtBanBuonMonth', label: 'DT bán buôn' },
    { key: 'dtBanLeMonth', label: 'DT bán lẻ' },
    { key: 'tongCongMonth', label: 'Tổng cộng' },
    { key: 'laiGopMonth', label: 'Lãi gộp' },
    { key: 'tyLeLaiGopMonth', label: 'Tỉ lệ lãi gộp/DT', format: 'percent', decimals: 2 },
    { key: 'dtBqBillMonth', label: 'DT bán lẻ BQ/Bill' },
    { key: 'dtBqM2Month', label: 'DT bán lẻ BQ/m2' },

    { key: 'soBillYear', label: 'Số Bill' },
    { key: 'dtBanBuonYear', label: 'DT bán buôn' },
    { key: 'dtBanLeYear', label: 'DT bán lẻ' },
    { key: 'tongCongYear', label: 'Tổng cộng' },
    { key: 'dtBqBillYear', label: 'DT bán lẻ BQ/Bill' },
    { key: 'dtBqM2Year', label: 'DT bán lẻ BQ/m2' },

    { key: 'khDoanhThuNam', label: 'KH doanh thu' },
    { key: 'tyLeHoanThanhNam', label: '% hoàn thành', format: 'percent', decimals: 2 }
  ];
}

function buildColumnGroups(labels) {
  return [
    {
      label: `Ngày ${labels.day}`, color: 'green',
      keys: ['soBillDay', 'dtBanBuonDay', 'dtBanLeDay', 'tongCongDay', 'laiGopDay', 'tyLeLaiGopDay', 'dtBqBillDay', 'dtBqM2Day']
    },
    // 5 cột 'khDoanhThuThang'/'khBillThang'/'khTbGioHangThang'/
    // 'hoanThanhDTLuyKeThang'/'duKienHoanThanh' (bản mới, 21/12/2026, theo
    // yêu cầu người dùng) — CHUYỂN từ nhóm "Ngày" sang nhóm "Tháng" (ĐÚNG
    // tên cột đã ghi rõ "(tháng)" — trước đây đặt lộn vào nhóm "Ngày",
    // khác màu/khác kỳ với đúng ý nghĩa của chính cột đó). CHỈ đổi `keys`
    // ở ĐÂY, KHÔNG đổi thứ tự vật lý ở buildColumns() — 5 cột này đứng
    // NGAY TRƯỚC 8 cột "...Month" trong mảng `columns` (không có cột nào
    // khác chen giữa) nên min/max index vẫn ra 1 dải LIỀN MẠCH, vẽ đúng 1
    // banner "Tháng" duy nhất ở cả web (lib/DataTable.jsx:buildGroupedHeader,
    // gộp theo CÙNG tham chiếu group liền kề)/Excel/PDF (lib/exportExcel.js,
    // lib/exportPdf.js, gộp theo Math.min/Math.max index) — không cần sửa
    // gì thêm ở 3 nơi đó.
    {
      label: `Tháng ${labels.month}`, color: 'blue',
      keys: ['khDoanhThuThang', 'khBillThang', 'khTbGioHangThang', 'hoanThanhDTLuyKeThang', 'duKienHoanThanh',
        'soBillMonth', 'dtBanBuonMonth', 'dtBanLeMonth', 'tongCongMonth', 'laiGopMonth', 'tyLeLaiGopMonth', 'dtBqBillMonth', 'dtBqM2Month']
    },
    {
      label: `Năm ${labels.year}`, color: 'orange',
      keys: ['soBillYear', 'dtBanBuonYear', 'dtBanLeYear', 'tongCongYear', 'dtBqBillYear', 'dtBqM2Year']
    },
    { label: 'KH luỹ kế năm', color: 'red', keys: ['khDoanhThuNam', 'tyLeHoanThanhNam'] }
  ];
}

// Nhóm "I. CHUỖI MART"/"II. CHUỖI MINIMART"/"III. CHUỖI KHO" (thứ tự CỐ
// ĐỊNH — bản 10.87/10.99, trước đây CHỈ dùng cho "Xuất Excel theo tháng",
// bản 11.4 ÁP DỤNG THÊM cho báo cáo xem trên web/Xuất Excel/Xuất PDF
// thường — theo yêu cầu người dùng "cả 3 nơi luôn — web, Excel, PDF") —
// siêu thị/kho có `chain` khác/rỗng dồn vào 1 nhóm cuối "CHƯA PHÂN NHÓM"
// (hiếm, chỉ khi admin chưa khai LoaiChuoi VÀ domain nguồn cũng không có
// — xem lib/diemStkMapping.js).
const GROUP_ORDER = ['MART', 'MINIMART', 'KHO'];
const SECTION_COLORS = { MART: '174A7C', MINIMART: '2E7D32', KHO: '8A5A00' };
const OTHER_SECTION_COLOR = '6B5B95';
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

function describeGroup(key) {
  if (key === '__closed') return { label: CLOSED_GROUP_LABEL, totalLabel: CLOSED_TOTAL_LABEL, color: CLOSED_SECTION_COLOR };
  if (key === '__other') return { label: 'CHƯA PHÂN NHÓM', totalLabel: 'TỔNG KHÁC', color: OTHER_SECTION_COLOR };
  return { label: `CHUỖI ${key}`, totalLabel: `TỔNG ${key}`, color: SECTION_COLORS[key] };
}

function groupRowsByChain(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.__dongCua ? '__closed' : (GROUP_ORDER.includes(row.chain) ? row.chain : '__other');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const orderedKeys = [...GROUP_ORDER, '__other', '__closed'].filter(k => groups.has(k));
  return orderedKeys.map(key => ({ key, rows: groups.get(key), ...describeGroup(key) }));
}

function sumField(rows, key) { return rows.reduce((s, r) => s + (r[key] || 0), 0); }

// Dòng "TỔNG MART"/"TỔNG MINIMART"/"TỔNG <tên báo cáo>" — CỘNG DỒN đúng
// các đo lường thô của nhóm rồi TÍNH LẠI các tỉ lệ/bình quân từ đúng tổng
// đó (KHÔNG cộng trung bình cộng các tỉ lệ từng dòng — sai số học).
function buildSubtotalRow(groupRows, label, isGrandTotal, elapsedDays, totalDaysInMonth) {
  const keys = [
    'soBillDay', 'dtBanBuonDay', 'dtBanLeDay', 'tongCongDay', 'laiGopDay',
    'khDoanhThuThang', 'khBillThang',
    'soBillMonth', 'dtBanBuonMonth', 'dtBanLeMonth', 'tongCongMonth', 'laiGopMonth',
    'soBillYear', 'dtBanBuonYear', 'dtBanLeYear', 'tongCongYear',
    'khDoanhThuNam', 'dienTich',
    '__soBillLeDay', '__soBillLeMonth', '__soBillLeYear'
  ];
  const s = {};
  for (const k of keys) s[k] = sumField(groupRows, k);
  // Cửa hàng đã đóng cửa cộng vào doanh thu nhưng không làm sai 2 chỉ số: doanh thu/m2 chỉ tính trên cửa hàng đang
  // mở, dự kiến cuối tháng thì cửa hàng đã đóng giữ đúng số đã bán.
  const openRows = groupRows.filter(r => !r.__dongCua);
  const areaRows = openRows.length ? openRows : groupRows;
  s.dienTich = sumField(areaRows, 'dienTich');
  const soldPerM2 = (key) => divOrNull(sumField(areaRows, key), s.dienTich);
  const openMonth = sumField(openRows, 'tongCongMonth');
  const projectedMonthRevenue = elapsedDays > 0
    ? (openMonth / elapsedDays) * totalDaysInMonth + (s.tongCongMonth - openMonth) : null;

  return {
    tenSieuThi: label,
    dienTich: s.dienTich,
    soBillDay: s.soBillDay, dtBanBuonDay: s.dtBanBuonDay, dtBanLeDay: s.dtBanLeDay,
    tongCongDay: s.tongCongDay, laiGopDay: s.laiGopDay,
    tyLeLaiGopDay: pctOrNull(s.laiGopDay, s.tongCongDay),
    dtBqBillDay: divOrNull(s.dtBanLeDay, s.__soBillLeDay),
    dtBqM2Day: soldPerM2('dtBanLeDay'),
    khDoanhThuThang: s.khDoanhThuThang, khBillThang: s.khBillThang,
    khTbGioHangThang: divOrNull(s.khDoanhThuThang, s.khBillThang),
    hoanThanhDTLuyKeThang: pctOrNull(s.tongCongMonth, s.khDoanhThuThang),
    duKienHoanThanh: projectedMonthRevenue === null ? null : pctOrNull(projectedMonthRevenue, s.khDoanhThuThang),
    soBillMonth: s.soBillMonth, dtBanBuonMonth: s.dtBanBuonMonth, dtBanLeMonth: s.dtBanLeMonth,
    tongCongMonth: s.tongCongMonth, laiGopMonth: s.laiGopMonth,
    tyLeLaiGopMonth: pctOrNull(s.laiGopMonth, s.tongCongMonth),
    dtBqBillMonth: divOrNull(s.dtBanLeMonth, s.__soBillLeMonth),
    dtBqM2Month: soldPerM2('dtBanLeMonth'),
    soBillYear: s.soBillYear, dtBanBuonYear: s.dtBanBuonYear, dtBanLeYear: s.dtBanLeYear,
    tongCongYear: s.tongCongYear,
    dtBqBillYear: divOrNull(s.dtBanLeYear, s.__soBillLeYear),
    dtBqM2Year: soldPerM2('dtBanLeYear'),
    khDoanhThuNam: s.khDoanhThuNam,
    tyLeHoanThanhNam: pctOrNull(s.tongCongYear, s.khDoanhThuNam),
    __isSubtotal: true, __isGrandTotal: !!isGrandTotal
  };
}

// CỐT LÕI (KHÔNG kèm khối "TỔNG HỢP THEO LOẠI HÌNH" cuối sheet — đó là
// phần RIÊNG của "Xuất Excel theo tháng", xem
// doanhThuTongHopHcrcMonthlyExport.js:buildGroupedSheetRows() bọc thêm ở
// ngoài) — section header + dòng dữ liệu + dòng "TỔNG <nhóm>" cho từng
// nhóm, rồi dòng tổng toàn báo cáo (`grandTotalLabel`) ở cuối.
function buildGroupedRows(storeRows, elapsedDays, totalDaysInMonth, grandTotalLabel) {
  const out = [];
  groupRowsByChain(storeRows).forEach((g, idx) => {
    out.push({ __isSectionHeader: true, __sectionLabel: `${ROMAN[idx] || String(idx + 1)}. ${g.label}`, __sectionColor: g.color });
    out.push(...g.rows, buildGroupTotal(g, elapsedDays, totalDaysInMonth));
  });
  const hasClosed = storeRows.some(r => r.__dongCua);
  out.push(buildSubtotalRow(storeRows, hasClosed ? GRAND_TOTAL_WITH_CLOSED : (grandTotalLabel || 'Tổng cộng'), true, elapsedDays, totalDaysInMonth));
  return out;
}

function buildGroupTotal(group, elapsedDays, totalDaysInMonth) {
  const total = buildSubtotalRow(group.rows, group.totalLabel, false, elapsedDays, totalDaysInMonth);
  if (group.key !== '__closed') return total;
  // Cột nào mọi cửa hàng đã đóng đều để trống (ngày, tháng sau khi đóng) thì dòng tổng nhóm cũng để trống.
  for (const k of Object.keys(total)) {
    if (k in group.rows[0] && !k.startsWith('__') && k !== 'tenSieuThi' && group.rows.every(r => r[k] === null)) total[k] = null;
  }
  return total;
}

/**
 * Đọc 1 lần mọi số liệu cần cho các dòng siêu thị, từ đầu năm tới `to` (xem chú thích bản 11.4 ở đầu file). Dùng chung
 * cho báo cáo xem trên web và "Xuất Excel theo tháng".
 *
 * Lãi gộp, diện tích lấy từ domain `doanhthu_chinhanh` (xem chú thích bản 11.8 ở sumLaiGopByStk()).
 *
 * Chỉ tiêu lưu THEO TỪNG NGÀY (1 dòng/ngày/siêu thị). Kế hoạch tháng cộng ĐỦ CẢ THÁNG kể cả ngày chưa tới (bản
 * 11.20, theo yêu cầu người dùng); kế hoạch năm cộng dồn từ đầu năm tới `to`. "Kế hoạch DT/Bill" ở khối Ngày cũng là
 * kế hoạch cả tháng (đã xác nhận với người dùng).
 */
async function loadStoreRowSources(pool, to, targetDomain = TARGET_DOMAIN) {
  const yearFrom = firstOfYear(to);
  const [nganhHangRaw, transactionRaw, chinhanhRaw, monthTargetRows, yearTargetRows, staffCount, closedBills] = await Promise.all([
    fetchRawRows(pool, NGANHHANG_DOMAIN, yearFrom, to),
    fetchRawRows(pool, TRANSACTION_DOMAIN, yearFrom, to),
    fetchRawRows(pool, AREA_DOMAIN, yearFrom, to),
    fetchTargetRows(pool, targetDomain, firstOfMonth(to), lastOfMonth(to)),
    fetchTargetRows(pool, targetDomain, yearFrom, to),
    fetchStaffCountByMaDiem(),
    loadClosedStoreBills(pool, yearFrom, to)
  ]);
  const nganhHangByDay = bucketByDay(nganhHangRaw);
  return {
    nganhHangByDay,
    // Mỗi (mã kho, ngày) có doanh thu đúng 1 dòng, tính 1 lần: file xuất cả tháng dùng lại cho mọi sheet ngày.
    revenueStkDays: [...nganhHangByDay].flatMap(([day, rows]) => [...new Set(rows.map(stkIdOf))].map(stk => ({ entityCode: stk, eventDate: day }))),
    transactionByDay: bucketByDay(transactionRaw),
    closedBills,
    chinhanhByDay: bucketByDay(chinhanhRaw),
    areaRows: aggregateDailyRowsByEntity(chinhanhRaw, to), // diện tích, nhóm chuỗi: thông tin tĩnh, gộp cả khoảng
    monthTargetRows, yearTargetRows, staffCount
  };
}

const BLOCK_FIELDS = (p) => [`soBill${p}`, `dtBanBuon${p}`, `dtBanLe${p}`, `tongCong${p}`, `laiGop${p}`, `tyLeLaiGop${p}`, `dtBqBill${p}`, `dtBqM2${p}`, `__soBillLe${p}`];
const MONTH_PLAN_FIELDS = ['khDoanhThuThang', 'khBillThang', 'khTbGioHangThang', 'hoanThanhDTLuyKeThang', 'duKienHoanThanh'];

// Số bill bán lẻ (SoGiaoDichBanLe = bill 221 trừ bill trả 222) chỉ có ở dòng đồng bộ từ bản 11.68. Khoảng nào còn dòng cũ thiếu số này thì cả khoảng vẫn chia cho mọi bill
// như trước và báo cáo ghi câu nhắc, không trộn 2 cách tính.
function retailBillsReady(sources, from, to) {
  return rowsInRange(sources.transactionByDay, from, to).every(r => !(r.measures && r.measures.SoGiaoDich) || typeof r.measures.SoGiaoDichBanLe === 'number');
}

// Số liệu của từng siêu thị trong khoảng [from, to]: trả hàm (khoá siêu thị) -> { banLe, banBuon, tongCong, laiGop, soBill }.
// Tổng cộng (bản 10.90, theo ảnh mẫu người dùng gửi, "5=3+4") = DT bán buôn + DT bán lẻ, KHÔNG lấy measures.DoanhThu.
function amountsInRange(stores, sources, revenueDays, from, to) {
  const { mapping } = stores;
  const revenue = remapStkMeasuresToMaDiem(sumNganhHangByStk(rowsInRange(sources.nganhHangByDay, from, to)), mapping);
  const bills = sumTransactionsByStore(rowsInRange(sources.transactionByDay, from, to), stores, revenueDays,
    sources.closedBills.filter(r => r.eventDate >= from && r.eventDate <= to));
  const laiGop = remapLaiGopToMaDiem(sumLaiGopByStk(rowsInRange(sources.chinhanhByDay, from, to)), mapping);
  // "DT bán lẻ BQ/Bill" chỉ chia cho bill bán lẻ, xem retailBillsReady().
  const retailBills = retailBillsReady(sources, from, to)
    ? sumTransactionsByStore(rowsInRange(sources.transactionByDay, from, to), stores, revenueDays,
      sources.closedBills.filter(r => r.eventDate >= from && r.eventDate <= to), 'SoGiaoDichBanLe')
    : bills;
  return (key) => {
    const m = revenue.get(key) || {};
    const banLe = m.DoanhThuBanLe || 0, banBuon = m.DoanhThuBanBuon || 0;
    return { banLe, banBuon, tongCong: banBuon + banLe, laiGop: laiGop.get(key) || 0, soBill: bills.get(key) || 0, soBillLe: retailBills.get(key) || 0 };
  };
}

// Số liệu từng ngày trong `dates`, cùng phạm vi siêu thị `stores`: cộng các ngày luôn bằng luỹ kế của buildStoreRows() với cùng `stores`.
function dailyAmounts(stores, sources, dates) {
  const revenueDays = revenueDaysOf(sources.revenueStkDays, stores);
  return dates.map(date => amountsInRange(stores, sources, revenueDays, date, date));
}

// Dòng số liệu của từng siêu thị cho ngày `date` (3 khối Ngày, Tháng, Năm). `stores` từ lib/closedStores.js.
function buildStoreRows(stores, sources, date) {
  const { mapping } = stores;
  const revenueDays = revenueDaysOf(sources.revenueStkDays, stores);
  const monthFrom = firstOfMonth(date);
  const elapsedDays = dayOfMonth(date);
  const totalDaysInMonth = daysInMonth(date);
  const [day, month, year] = [date, monthFrom, firstOfYear(date)].map(from => amountsInRange(stores, sources, revenueDays, from, date));
  const area = new Map(remapRowsToDiem(sources.areaRows, mapping, false).map(r => [r.entityCode, r.dimensions]));
  const targetsOf = (rows) => new Map(aggregateTargetRowsByEntity(rows, stores.targetOn).map(r => [r.entityCode, r]));
  const monthTarget = targetsOf(sources.monthTargetRows), yearTarget = targetsOf(sources.yearTargetRows.filter(r => toISODate(r.periodMonth) <= date));
  // Lọc tới `date` (bản 14.97): "Xuất Excel theo tháng" đọc chỉ tiêu 1 lần tới ngày cuối cho mọi sheet, không lọc thì sheet 05/12 cộng cả chỉ tiêu tới 20/12.
  const numberOrNull = (v) => (typeof v === 'number' ? v : null);

  const rows = [];
  for (const [key, info] of mapping) {
    if (!stores.isInScope(key)) continue;
    const maDiem = stores.maDiemOf(key);
    const dims = area.get(key) || {};
    const dienTich = dims.dienTich || null;
    const d = day(key), m = month(key), y = year(key);
    const mTarget = monthTarget.get(key) || {};
    const khDoanhThuThang = numberOrNull(mTarget.ChiTieuDoanhThu);
    const khBillThang = numberOrNull(mTarget.ChiTieuGiaoDich);
    const khDoanhThuNam = numberOrNull((yearTarget.get(key) || {}).ChiTieuDoanhThu);
    if (info.dongCua && !y.tongCong && !y.soBill && !khDoanhThuNam) continue; // đóng từ các năm trước
    const projectedMonthRevenue = info.dongCua ? m.tongCong : (m.tongCong / elapsedDays) * totalDaysInMonth;

    const row = {
      __storeKey: key,
      maQLKV: info.maQLKV || null,
      maDiem,
      stkId: (info.maStkMoi || []).join(', ') || null,
      tenSieuThi: info.tenSieuThi || null,
      chain: info.loaiChuoi || dims.chain || null,
      dienTich,
      diaDiem: null, // chưa có domain nào cung cấp (bản 10.86)
      nhanSu: info.ngayDong ? null : (sources.staffCount.get(maDiem) || 0),

      soBillDay: d.soBill, dtBanBuonDay: d.banBuon, dtBanLeDay: d.banLe, tongCongDay: d.tongCong, laiGopDay: d.laiGop,
      tyLeLaiGopDay: pctOrNull(d.laiGop, d.tongCong),
      dtBqBillDay: divOrNull(d.banLe, d.soBillLe), __soBillLeDay: d.soBillLe,
      dtBqM2Day: divOrNull(d.banLe, dienTich),
      khDoanhThuThang, khBillThang,
      khTbGioHangThang: divOrNull(khDoanhThuThang, khBillThang),
      hoanThanhDTLuyKeThang: pctOrNull(m.tongCong, khDoanhThuThang),
      duKienHoanThanh: pctOrNull(projectedMonthRevenue, khDoanhThuThang),

      soBillMonth: m.soBill, dtBanBuonMonth: m.banBuon, dtBanLeMonth: m.banLe, tongCongMonth: m.tongCong, laiGopMonth: m.laiGop,
      tyLeLaiGopMonth: pctOrNull(m.laiGop, m.tongCong),
      dtBqBillMonth: divOrNull(m.banLe, m.soBillLe), __soBillLeMonth: m.soBillLe,
      dtBqM2Month: divOrNull(m.banLe, dienTich),

      soBillYear: y.soBill, dtBanBuonYear: y.banBuon, dtBanLeYear: y.banLe, tongCongYear: y.tongCong,
      dtBqBillYear: divOrNull(y.banLe, y.soBillLe), __soBillLeYear: y.soBillLe,
      dtBqM2Year: divOrNull(y.banLe, dienTich),

      khDoanhThuNam,
      tyLeHoanThanhNam: pctOrNull(y.tongCong, khDoanhThuNam)
    };
    const blank = (fields) => { for (const f of fields) row[f] = null; };
    // Có doanh thu mà không có bill nào: kho dữ liệu chưa có bill của mã kho này, để trống thay vì ghi 0.
    if (info.khongCoSoBill || (info.demBillTheoKho && !y.soBill)) blank(['Day', 'Month', 'Year'].flatMap(p => [`soBill${p}`, `dtBqBill${p}`, `__soBillLe${p}`]));
    if (info.dongCua) {
      row.__dongCua = true;
      if (!d.tongCong && !d.soBill) blank(BLOCK_FIELDS('Day'));
      if (!m.tongCong && !m.soBill) blank(BLOCK_FIELDS('Month'));
      if (info.ngayDong < monthFrom) blank(MONTH_PLAN_FIELDS);
    }
    rows.push(row);
  }
  return rows;
}

// Doanh thu trong năm của các cửa hàng đã đóng đang bị loại, để nhắc người xem.
function sumHiddenClosedRevenue(stores, sources, date) {
  if (!stores.excludedStkIds.size) return 0;
  const inScope = new Set(stores.closedInPeriod('0000-00-00').flatMap(c => c.stkIds));
  const byStk = sumNganhHangByStk(rowsInRange(sources.nganhHangByDay, firstOfYear(date), date));
  let total = 0;
  for (const [stk, m] of byStk) if (inScope.has(stk)) total += (m.DoanhThuBanLe || 0) + (m.DoanhThuBanBuon || 0);
  return total;
}

async function runDoanhThuTongHopHcrcReport(definition, filterValues) {
  const today = (filterValues && filterValues.eventDate) || vietnamTodayISO();
  const yearFrom = firstOfYear(today);

  // targetDomain (bản 10.90): bc-doanh-thu-tong-hop-ldtd khai 'sales-targets-ldtd' (chỉ tiêu của Lãnh đạo Tập đoàn),
  // không khai thì dùng chỉ tiêu HCRC.
  const [stores, sources] = await Promise.all([
    loadRevenueStores(filterValues, today, { withKho: true }),
    loadStoreRowSources(await getPool('DWH'), today, definition.targetDomain)
  ]);
  const rows = buildStoreRows(stores, sources, today);

  const labels = { day: today, month: today.slice(0, 7), year: today.slice(0, 4) };
  const columns = describeColumns(buildColumns(labels));

  // Bản 11.4 (theo yêu cầu người dùng — "Cả 3 nơi luôn — web, Excel, PDF")
  // — ÁP DỤNG nhóm "I. CHUỖI MART"/"II. CHUỖI MINIMART"/"III. CHUỖI KHO" +
  // dòng "TỔNG <nhóm>"/"Tổng cộng" cho CẢ báo cáo xem trên web lẫn Xuất
  // Excel/Xuất PDF (routes/reports.js:/run và /export CÙNG gọi hàm này) —
  // trước đây CHỈ "Xuất Excel theo tháng" (doanhThuTongHopHcrcMonthlyExport.js)
  // có nhóm này. assignSttIfPresent() PHẢI chạy SAU buildGroupedRows (trên
  // kết quả đã nhóm) — computeSttValues() đã sẵn xử lý đúng
  // __isSubtotal/__isSectionHeader (bỏ trống TT, reset/không reset đúng
  // quy tắc, xem lib/reportCellFormat.js).
  const groupedRows = buildGroupedRows(rows, dayOfMonth(today), daysInMonth(today));
  assignSttIfPresent(groupedRows, columns);

  const revenueByStk = new Map([...sumNganhHangByStk(rowsInRange(sources.nganhHangByDay, yearFrom, today))].map(([stk, m]) => [stk, (m.DoanhThuBanLe || 0) + (m.DoanhThuBanBuon || 0)]));
  const oldBillBlocks = [['Ngày', today], ['Tháng', firstOfMonth(today)], ['Năm', yearFrom]].filter(([, from]) => !retailBillsReady(sources, from, today)).map(([label]) => label);
  const warnings = [
    undeclaredStoresWarning(stores, revenueByStk, { from: yearFrom, to: today }),
    oldBillBlocks.length ? `Khối ${oldBillBlocks.join(', ')}: có ngày chưa tách được bill bán lẻ nên "DT bán lẻ BQ/Bill" đang chia cho mọi bill, gồm cả bán buôn.` : null
  ].filter(Boolean);

  return addClosedStoresNote({
    columns,
    rows: groupedRows,
    warnings,
    columnGroups: buildColumnGroups(labels),
    columnSuperGroups: null,
    periodLabel: buildPeriodLabel(definition, { dayFrom: today, monthFrom: firstOfMonth(today), monthTo: today, yearFrom, yearTo: today })
  }, stores, yearFrom, { shown: rows.filter(r => r.__dongCua).length, revenue: sumHiddenClosedRevenue(stores, sources, today), revenueLabel: `năm ${today.slice(0, 4)}` });
}

// Dùng chung với lib/doanhThuTongHopHcrcMonthlyExport.js (1 sheet/ngày cho cả tháng), kinhDoanhTuanRunner.js,
// khachHangTuanRunner.js, brgWeeklyPostCore.js... để không chép lại công thức.
module.exports = {
  runDoanhThuTongHopHcrcReport,
  vietnamTodayISO, firstOfMonth, firstOfYear, daysInMonth, dayOfMonth, lastOfMonth, divOrNull, pctOrNull,
  buildColumns, buildColumnGroups,
  loadStoreRowSources, buildStoreRows, dailyAmounts, sumHiddenClosedRevenue,
  toISODate, fetchRawRows, bucketByDay, rowsInRange,
  sumNganhHangByStk, remapStkMeasuresToMaDiem,
  ROMAN, groupRowsByChain, buildSubtotalRow, buildGroupTotal, buildGroupedRows
};
