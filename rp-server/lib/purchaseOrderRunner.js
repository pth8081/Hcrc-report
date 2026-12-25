// lib/purchaseOrderRunner.js — SourceType='purchaseOrder' — 3 báo cáo
// "Đơn đặt hàng"/"Đơn nhập hàng"/"So sánh đặt–nhận" dùng CHUNG 1 domain
// `don_dat_hang` (xem bc-don-dat-hang.md — tài liệu đầy đủ nguồn dữ liệu/
// thiết kế), khác nhau ở `definition.transCode`/`definition.aggregateByOrder`
// (xem bên dưới) chứ không phải 3 runner riêng.
//
// SỬA bản 8.92 (theo yêu cầu người dùng, đối chiếu lại DBA) — bản 8.75/8.91
// giả định SAI nguồn dữ liệu (ST_ORDER, SL đặt+SL nhận TRÊN CÙNG 1 DÒNG).
// DBA xác nhận nguồn THẬT là `STRANS` (bảng ĐÃ dùng cho báo cáo doanh thu),
// lọc `TRANS_CODE IN ('133','333')` — `133`=đặt hàng, `333`=nhập hàng, MỖI
// LOẠI 1 DÒNG RIÊNG (KHÔNG chung 1 dòng) — và 1 đơn có thể được NHẬN NHIỀU
// LẦN (nhiều dòng `333` khác nhau). Cột `REF` ("mã đơn hàng gốc", đã xác
// nhận) là khoá nhóm các lần nhận hàng lại với đúng đơn đặt ban đầu — xem
// mục "KẾT LUẬN THIẾT KẾ" trong bc-don-dat-hang.md.
//
// MỞ RỘNG bản 9.27 (theo yêu cầu người dùng, đã xác nhận lại từng mã) —
// thêm 2 mã `130`/`330` (trước đây VIEW nguồn chỉ lọc `133`/`333`, LOẠI BỎ
// hẳn giao dịch mang 2 mã này — xem 2 file .sql ở deploy/, DBA cần chạy lại
// để VIEW nhận đủ `TRANS_CODE IN ('133','333','130','330')`).
//
// SỬA LẠI bản 10.12 (theo yêu cầu người dùng, 26/10/2026 — bản 9.27 Ở TRÊN
// GÁN SAI Ý NGHĨA `133`) — người dùng xác nhận lại rõ ràng:
//   130 = Đặt hàng, kênh "mua riêng"     133 = Nhập hàng, kênh "mua riêng"
//   330 = Đặt hàng, kênh "mua chung"     333 = Nhập hàng, kênh "mua chung" (qua Fuji)
// (bản 9.27 từng gán NHẦM `133` cũng là "Đặt hàng mua riêng" — trùng vai
// trò với `130`, khiến "mua riêng" KHÔNG CÓ mã nhập hàng nào cả — ĐÚNG
// TRIỆU CHỨNG người dùng báo: báo cáo "Đơn nhập hàng" trước bản này CHỈ ra
// dữ liệu mua chung, không bao giờ có mua riêng). Giờ `130`/`330` LUÔN là
// mã ĐẶT (2 kênh), `133`/`333` LUÔN là mã NHẬP (2 kênh) — đối xứng đúng
// nghĩa. Xem TRANS_CODE_DAT/TRANS_CODE_NHAP/KENH_MUA_CODES bên dưới.
//
// `definition.transCode` (MẢNG mã, vd `['130','330']` cho ĐẶT hoặc
// `['133','333']` cho NHẬP, TUỲ CHỌN) — lọc giao dịch thuộc ĐÚNG tập mã
// đó, dùng cho 2 báo cáo đơn lẻ "Đơn đặt hàng"/"Đơn nhập hàng" (mỗi dòng =
// 1 lần đặt/1 lần nhận thật, hiện NGUYÊN, không gộp). `filterValues.kenhMua`
// (TUỲ CHỌN, người dùng chủ động chọn trên form — xem KENH_MUA_FILTER) lọc
// THÊM (AND) trong tập đó theo kênh mua riêng/mua chung.
//
// `definition.aggregateByOrder` (`true`, TUỲ CHỌN) — dùng cho "So sánh
// đặt–nhận": gộp CẢ mã ĐẶT (`130`/`330`) + mã NHẬP (`133`/`333`) theo
// (MaDiem + SoDon + MaHang), SUM riêng `SoLuong` của từng loại thành
// `measures.SoLuongTheoDon` (tổng các dòng ĐẶT, thường chỉ 1 dòng) /
// `measures.SoLuongThucNhan` (tổng các dòng NHẬP, CÓ THỂ nhiều dòng nếu
// nhận nhiều lần) — ĐÚNG công thức đã chốt với người dùng. `DonGia`/các cột
// mô tả khác lấy từ dòng ĐẶT (đơn đặt gốc) trong nhóm, KHÔNG lấy từ dòng
// NHẬP.
//
// `definition.aggregateOrderTotal` (`true`, TUỲ CHỌN, dùng CÙNG với
// `definition.transCode` — bản 9.08, theo yêu cầu người dùng) — gộp các
// dòng/mặt hàng CÙNG 1 đơn (MaDiem+SoDon) thành 1 dòng duy nhất, CỘNG DỒN
// `ThanhTien`/`SoLuong` của TOÀN đơn thành `measures.TongGiaTri`/
// `measures.TongSoLuong`. Dùng cho "Giá trị đặt hàng theo đơn"/"Giá trị
// nhập hàng theo đơn" (xem mục KẾT LUẬN THIẾT KẾ bổ sung trong
// bc-don-dat-hang.md) — KHÁC `aggregateByOrder` ở trên (gộp theo
// MaDiem+SoDon+MaHang, tách riêng SL đặt/SL nhận, dùng cho "So sánh
// đặt–nhận"): ở đây CHỈ 1 loại giao dịch (đã lọc sẵn qua `transCode`), gộp
// tới cấp ĐƠN (bỏ qua MaHang), không cần tách SL theo loại.
//
// `definition.aggregateBySupplier` (`true`, TUỲ CHỌN, KHÔNG dùng cùng
// `transCode`/`aggregateByOrder`/`aggregateOrderTotal` — bản 9.08, theo yêu
// cầu người dùng) — gộp CẢ mã ĐẶT (`130`/`330`) + mã NHẬP (`133`/`333`),
// TOÀN BỘ chi nhánh/đơn hàng trong khoảng ngày đã chọn, CHỈ theo `MaNCC`
// (đúng nghĩa "theo nhà cung cấp", KHÔNG tách siêu thị) — ra
// `measures.GiaTriDat`/`measures.GiaTriNhap`. Dùng cho "So sánh giá trị
// đặt–nhập theo NCC".
//
// `definition.aggregateLatestPriceBySupplier` (`true`, bản 11.62, theo yêu
// cầu người dùng — báo cáo "Giá mua theo NCC", PMH) — CHỈ xét mã NHẬP
// (`133`/`333`), gộp theo (MaNCC, MaHang) — KHÁC `aggregateBySupplier`
// (đó gộp CẢ hệ thống về 1 dòng/NCC, bỏ qua mã hàng) — mỗi (NCC, mã hàng)
// giữ ĐÚNG 1 dòng: lần nhập GẦN NHẤT, ra Đơn giá + Ngày thay đổi gần nhất.
//
// KHÁC `directDb` (lib/reportEngine.js) thường ở ĐÚNG 1 điểm: Dimensions.MaKho
// đồng bộ từ DSMART16 là mã STK_ID THÔ (CSDL trung tâm, không phải mã Điểm
// chuẩn) — runner này tự tra "Ánh xạ Điểm - STK_ID" (lib/diemStkMapping.js)
// để GHI ĐÈ MaDiem/TenDiem bằng mã Điểm + tên siêu thị CHUẨN của HCRC
// TRƯỚC khi chiếu cột, dùng buildStkIdLookup() — mirror ĐÚNG cách domain
// `doanhthu_chinhanh` (khoá STK_ID) dịch tên, KHÁC domain `giaodich_chinhanh`
// (khoá BU_ID). Mọi thứ khác (filters dateRange/multiSelect, cột công
// thức) TÁI DÙNG NGUYÊN lib/reportEngine.js, không viết lại.
//
// SỬA LẠI bản 11.70 (theo yêu cầu người dùng, nguyên văn: "Doanh thu, nhập
// hàng đều về kho nên sẽ tính theo mã kho, còn BU_ID và mã điểm dùng để
// hiển thị cho chính xác siêu thị hiện tại vì hệ thống dùng lại mã siêu
// thị nhưng tên có thể thay đổi và mã kho mới sẽ áp dụng cho siêu thị tái
// sử dụng" — quy tắc này đã ghi ở "quy tắc mã BU_ID và STK_ID.md" cho
// domain doanh thu/giao dịch, NHƯNG runner này TRƯỚC bản 11.70 vẫn dịch
// qua BU_ID (buildBuIdLookup(), LOẠI HẲN dòng nào BU_ID chưa khai `BuId`
// tường minh) — SAI với quy tắc trên cho dữ liệu NHẬP HÀNG, gây mất dữ
// liệu THẬT (vd "Ngày nhập cuối" ở "Core stock = 0" trống dù đã nhập thật,
// dù mã kho đó có dữ liệu rõ ràng trong STRANS).
//
// GIỜ dịch ƯU TIÊN theo `MaKho` (STK_ID, qua buildStkIdLookup() — ĐÃ CÓ
// SẴN trong lib/diemStkMapping.js từ trước, chú thích hàm đó ghi đúng "dùng
// cho lib/purchaseOrderRunner.js" nhưng CHƯA từng được nối vào, nay nối
// đúng như đã ghi), DỰ PHÒNG BU_ID (buildBuIdLookup(), cho dữ liệu đồng bộ
// TRƯỚC bản 11.70 mà VIEW cũ chưa có MaKho) nếu MaKho không dịch được —
// KHÔNG CÒN LOẠI DÒNG nào chỉ vì chưa khai ánh xạ: mã kho/BU_ID thô vẫn
// giữ làm "mã Điểm" tạm, hiện nhãn "<mã> (chưa khai tên)", mirror ĐÚNG mẫu
// đã dùng ở "Core stock = 0"/"Nhập hàng theo ngành hàng". CHỈ loại dòng nào
// HOÀN TOÀN không có cả MaKho lẫn BU_ID (dữ liệu rác, cực hiếm).
//
// __storeScope (bản 8.51) so khớp TRỰC TIẾP theo mã Điểm CHUẨN SAU khi đã
// dịch BU_ID -> mã Điểm (filterValues.__storeScope vốn LÀ mảng mã Điểm,
// không phải STK_ID — KHÔNG dùng resolveStoreScopeStkIds() ở đây, hàm đó
// dành cho domain doanh thu dùng STK_ID) — mirror ĐÚNG cách
// lib/compositeReportRunner.js áp storeScope SAU mapBuIdToMaDiem.
const { sql, getPool } = require('../db');
const { runReport, buildFilterConditions, parseRow, projectColumns, describeColumns } = require('./reportEngine');
const { loadDiemStkMapping, buildBuIdLookup, buildStkIdLookup } = require('./diemStkMapping');
const { dedupeReportRows } = require('./reportFactsHelpers');
const { assignSttIfPresent, REPORT_WEB_DISPLAY_CAP } = require('./reportCellFormat');
// buildDateRangeFilterPeriodLabel (bản 12.22, dùng chung — xem
// lib/reportTitleDate.js) — báo cáo này dùng CHUNG lib/reportEngine.js:
// runReport() để chạy filter dateRange (xem fetchAllReportRows() dưới
// đây), ĐÚNG cùng ý nghĩa "bỏ trống = không lọc theo ngày, hiện mọi dữ
// liệu" mà hàm dùng chung này áp dụng — trước đây (bản 12.21) tự chép lại
// NGUYÊN VĂN logic này, review độc lập phát hiện trùng lặp với
// lib/reportRunner.js:buildDirectDbPeriodLabel() nên gộp về 1 nơi.
const { buildDateRangeFilterPeriodLabel } = require('./reportTitleDate');

const DOMAIN = 'don_dat_hang';
// TRANS_CODE (bản 9.27, MỞ RỘNG theo yêu cầu người dùng — trước đây CHỈ có
// 133/333, giờ thêm 130/330 cho đúng 2 KÊNH MUA khác nhau).
//
// SỬA LẠI bản 10.12 (theo yêu cầu người dùng, 26/10/2026 — GÁN SAI Ở BẢN
// 9.27, đã xác nhận lại đúng từng mã):
//   130 = Đặt hàng (kênh "mua riêng")      133 = Nhập hàng (kênh "mua riêng")
//   330 = Đặt hàng (kênh "mua chung")      333 = Nhập hàng (kênh "mua chung", qua Fuji)
// Tức CẢ 2 kênh đều có ĐỦ cặp đặt/nhập (130/133 cho mua riêng, 330/333 cho
// mua chung) — bản 9.27 từng gán nhầm 133 cũng là mã ĐẶT (trùng vai trò với
// 130), khiến "mua riêng" không có mã nhập nào, đúng triệu chứng người
// dùng báo (báo cáo "Đơn nhập hàng" trước bản 10.12 chỉ ra được mua chung).
// Mảng THAY cho 1 chuỗi cố định trước bản 9.27 — MỌI so sánh `===
// TRANS_CODE_DAT` cũ đổi thành `.includes(...)`.
const TRANS_CODE_DAT = ['130', '330'];
const TRANS_CODE_NHAP = ['133', '333'];
// KENH_MUA_CODES — map "kênh mua" (lựa chọn người dùng chọn ở bộ lọc, xem
// KENH_MUA_FILTER trong seedPurchaseOrderReports.js) sang đúng tập mã
// TRANS_CODE của kênh đó — dùng để LỌC THÊM (AND) bên trong tập transCode
// báo cáo đã xác định theo đặt/nhập ở trên, xem filterValues.kenhMua bên
// dưới.
const KENH_MUA_CODES = { rieng: ['130', '133'], chung: ['330', '333'] };

// Phân trang lấy ĐỦ dữ liệu (bản 9.17, theo báo cáo người dùng — chọn
// khoảng ngày rộng/cả năm ra thiếu dữ liệu) — TRƯỚC ĐÂY chỉ gọi runReport()
// ĐÚNG 1 LƯỢT (mặc định tối đa 500 dòng/lượt, ORDER BY EventDate DESC —
// xem reportEngine.js), nên khoảng ngày rộng (cả năm, nhiều chi nhánh) dễ
// vượt quá 500 dòng thô — phần NGÀY XA HƠN trong khoảng bị ÂM THẦM BỎ QUA,
// không có cảnh báo gì (khác báo cáo trống rõ ràng — rất dễ hiểu nhầm là
// đúng). CÙNG lỗi/CÙNG cách sửa đã áp dụng cho 4 báo cáo doanh thu cuối
// ngày ở bản 8.99 (xem lib/compositeReportRunner.js:fetchAllReportRows).
const REPORT_FETCH_BATCH_SIZE = 5000;
async function fetchAllReportRows(pool, blockDefinition, blockFilterValues) {
  const allRows = [];
  let page = 1;
  for (;;) {
    const pageRows = await runReport(pool, blockDefinition, blockFilterValues, { page, pageSize: REPORT_FETCH_BATCH_SIZE });
    allRows.push(...pageRows);
    if (pageRows.length < REPORT_FETCH_BATCH_SIZE) break;
    page += 1;
  }
  return allRows;
}

const cleanText = (v) => (typeof v === 'string' ? v.trim() : v);
const isoDate = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));
const isInRange = (day, range) => (!range.from || day >= range.from) && (!range.to || day <= range.to);
const sqlCodes = (codes) => codes.map(c => `'${c}'`).join(', ');

// Dữ liệu cho 2 báo cáo so sánh đặt và nhận (bản 14.97, người dùng chốt 25/12/2026): lọc theo NGÀY ĐẶT, rồi lấy MỌI lần nhận của các đơn đó, kể cả
// nhận sau khoảng ngày đang xem. Trước đó lọc cả 2 phía theo cùng khoảng ngày nên đơn đặt cuối tháng này, nhận đầu tháng sau bị cắt đôi: xem tháng
// này hoàn thành 0%, xem tháng sau thì nhận mà không có đặt.
//   - Ngày đặt của 1 đơn = ngày sớm nhất trong các dòng đặt của đơn đó, không phụ thuộc bộ lọc NCC, mã hàng.
//   - Phiếu nhận trong khoảng ngày mà không tìm thấy đơn đặt (đặt trước khi hệ thống có dữ liệu, hoặc nhận không theo đơn): vẫn hiện, lọc theo
//     ngày nhận, "Ngày đặt" để trống, SL đặt 0, và có câu nhắc (missingOrder = true).
async function fetchOrdersWithReceipts(pool, filters, filterValues) {
  const inRange = await fetchAllReportRows(pool, { domain: DOMAIN, filters }, filterValues);
  const range = (filterValues || {}).eventDate || {};
  const hasRange = !!(range.from || range.to);

  const request = pool.request();
  const otherConditions = buildFilterConditions(request, { domain: DOMAIN, filters: filters.filter(f => f.field !== 'eventDate') }, filterValues);
  const rangeConditions = [];
  if (range.from) { request.input('orderFrom', sql.Date, range.from); rangeConditions.push('EventDate >= @orderFrom'); }
  if (range.to) { request.input('orderTo', sql.Date, range.to); rangeConditions.push('EventDate <= @orderTo'); }
  const orderCodes = sqlCodes(TRANS_CODE_DAT);
  const result = await request.query(hasRange ? `
    SELECT DISTINCT SoDon AS SoDonXem, CASE WHEN LoaiGiaoDich IN (${orderCodes}) THEN 1 ELSE 0 END AS LaDat INTO #DonXem
    FROM dwh.ReportFacts
    WHERE Domain = @domain AND ${rangeConditions.join(' AND ')} AND SoDon <> '';

    SELECT f.SoDon, f.MaKho, f.MaDiem, MIN(f.EventDate) AS NgayDat
    FROM (SELECT DISTINCT SoDonXem FROM #DonXem) x
    INNER JOIN dwh.ReportFacts f ON f.SoDon = x.SoDonXem
    WHERE f.Domain = @domain AND f.LoaiGiaoDich IN (${orderCodes})
    GROUP BY f.SoDon, f.MaKho, f.MaDiem;

    SELECT Id, SourceSystem, EntityCode, EventDate, Dimensions, Measures, SyncedAt
    FROM #DonXem INNER JOIN dwh.ReportFacts ON SoDon = SoDonXem
    WHERE LaDat = 1 AND NOT (${rangeConditions.join(' AND ')}) AND ${otherConditions.join(' AND ')};
  ` : `
    SELECT SoDon, MaKho, MaDiem, MIN(EventDate) AS NgayDat
    FROM dwh.ReportFacts
    WHERE Domain = @domain AND LoaiGiaoDich IN (${orderCodes}) AND SoDon <> ''
    GROUP BY SoDon, MaKho, MaDiem;
  `);
  const [orders, outOfRange = []] = result.recordsets;

  const orderDates = new Map(); // số đơn -> ngày đặt
  for (const o of orders) {
    const soDon = cleanText(o.SoDon), day = isoDate(o.NgayDat);
    if (!orderDates.has(soDon) || day < orderDates.get(soDon)) orderDates.set(soDon, day);
  }
  const rows = [];
  for (const row of dedupeReportRows([...inRange, ...outOfRange.map(parseRow)])) {
    const isOrder = TRANS_CODE_DAT.includes(row.dimensions.LoaiGiaoDich);
    const orderDate = orderDates.get(cleanText(row.dimensions.SoDon)) || (isOrder ? isoDate(row.eventDate) : null);
    if (!isInRange(orderDate || isoDate(row.eventDate), range)) continue;
    rows.push({ ...row, orderDate: orderDate && new Date(`${orderDate}T00:00:00Z`), missingOrder: !orderDate });
  }
  return rows;
}

function describeMissingOrders(rows) {
  const missing = rows.filter(r => r.missingOrder);
  if (!missing.length) return { label: null, warnings: [] };
  // Mã thực thể = "số phiếu|dòng" (VIEW vw_DonDatHangChiNhanh). Không đếm theo số đơn vì phiếu nhận không theo đơn có thể trống số đơn.
  const count = new Set(missing.map(r => String(r.entityCode).split('|')[0])).size.toLocaleString('vi-VN');
  const amount = Math.round(missing.reduce((sum, r) => sum + (r.measures.ThanhTien || 0), 0)).toLocaleString('vi-VN');
  return {
    label: `Có ${count} phiếu nhận không tìm thấy đơn đặt, giá trị ${amount} đồng`,
    warnings: [`Có ${count} phiếu nhận trong khoảng ngày đang xem không tìm thấy đơn đặt (đặt trước khi hệ thống có dữ liệu, hoặc nhận không theo đơn), giá trị ${amount} đồng. Các phiếu này vẫn được tính vào phần nhận, phần đặt bằng 0.`]
  };
}

// Gộp nhiều dòng (mã ĐẶT 130/330 + mã NHẬP 133/333*) của CÙNG 1
// (MaDiem+SoDon+MaHang) thành 1 dòng duy nhất cho báo cáo "So sánh
// đặt–nhận" — SUM riêng SoLuong theo đúng loại giao dịch, các cột mô tả
// khác (TenNCC/NguoiDat/NgayGiao...) ưu tiên lấy từ dòng ĐẶT (đơn đặt
// gốc), dự phòng dòng đầu tiên gặp nếu nhóm đó THIẾU hẳn dòng ĐẶT (dữ liệu
// bất thường, hiếm — vẫn hiện ra thay vì loại bỏ, để admin tự nhận ra qua
// số liệu lệch). "Ngày đặt" = ngày đặt của đơn (xem fetchOrdersWithReceipts()), không
// phải ngày của lần nhận; không tìm thấy đơn đặt thì để trống.
function aggregateByOrder(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.dimensions.MaDiem}|${cleanText(row.dimensions.SoDon)}|${row.dimensions.MaHang}`;
    let group = groups.get(key);
    if (!group) {
      group = { ...row, eventDate: row.orderDate, dimensions: { ...row.dimensions }, measures: { SoLuongTheoDon: 0, SoLuongThucNhan: 0, DonGia: row.measures.DonGia } };
      groups.set(key, group);
    }
    const qty = row.measures.SoLuong || 0;
    if (TRANS_CODE_DAT.includes(row.dimensions.LoaiGiaoDich)) {
      group.measures.SoLuongTheoDon += qty;
      group.measures.DonGia = row.measures.DonGia; // ưu tiên đơn giá của dòng đặt gốc
      group.dimensions = { ...group.dimensions, ...row.dimensions }; // mô tả (NCC/ngày giao...) ưu tiên từ dòng đặt gốc
    } else if (TRANS_CODE_NHAP.includes(row.dimensions.LoaiGiaoDich)) {
      group.measures.SoLuongThucNhan += qty;
    }
  }
  // ChenhLechGiaTri (bản 12.11, theo yêu cầu người dùng — thêm dòng "Tổng
  // cộng" cho báo cáo "So sánh đặt–nhận") — TÍNH SẴN thành 1 measure THẬT
  // (KHÔNG để nguyên công thức "(SoLuongTheoDon - SoLuongThucNhan) *
  // DonGia" tính lúc hiển thị như trước) — LÝ DO: appendGrandTotal() bên
  // dưới chỉ CỘNG ĐƯỢC đúng các measure THẬT trong `r.measures`, không biết
  // tính lại công thức/cột — nếu để nguyên công thức, dòng "Tổng cộng" sẽ
  // tính SAI thành (ΣSoLuongTheoDon − ΣSoLuongThucNhan) × DonGia (nhân với
  // 1 đơn giá DUY NHẤT của dòng cuối cùng, SAI hoàn toàn so với tổng đúng
  // Σ((SoLuongTheoDon_i − SoLuongThucNhan_i) × DonGia_i) — phép nhân KHÔNG
  // phân phối được qua tổng như phép trừ ở "Chênh lệch SL"). Tính NGAY ở
  // đây (đúng 1 lần/nhóm, dùng ĐÚNG DonGia của CHÍNH nhóm đó) để vừa hiển
  // thị đúng từng dòng, vừa cộng đúng được ở dòng Tổng cộng.
  for (const group of groups.values()) {
    group.measures.ChenhLechGiaTri = (group.measures.SoLuongTheoDon - group.measures.SoLuongThucNhan) * (group.measures.DonGia || 0);
  }
  return Array.from(groups.values()).sort((a, b) => (b.eventDate || 0) - (a.eventDate || 0));
}

// Gộp các dòng CÙNG 1 đơn (MaDiem+SoDon) thành 1 dòng — dùng SAU KHI đã lọc
// `transCode` (CHỈ 1 loại giao dịch trong `rows`), nên không cần tách SL/giá
// trị theo loại như aggregateByOrder(). Dimensions (NCC/ngày giao/trạng
// thái...) lấy từ dòng ĐẦU TIÊN gặp trong nhóm — 1 đơn có thể có vài mặt
// hàng trạng thái khác nhau (vd đơn nhập 1 phần), chấp nhận đơn giản hoá lấy
// đại diện 1 dòng, KHÔNG cố gộp nhiều trạng thái thành 1 nhãn.
function aggregateOrderTotal(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.dimensions.MaDiem}|${row.dimensions.SoDon}`;
    let group = groups.get(key);
    if (!group) {
      group = { ...row, dimensions: { ...row.dimensions }, measures: { TongSoLuong: 0, TongGiaTri: 0 } };
      groups.set(key, group);
    }
    group.measures.TongSoLuong += row.measures.SoLuong || 0;
    group.measures.TongGiaTri += row.measures.ThanhTien || 0;
  }
  return Array.from(groups.values());
}

// Gộp CẢ 2 loại giao dịch, CHỈ theo MaNCC (bỏ qua MaDiem/SoDon/MaHang) —
// đúng nghĩa "theo nhà cung cấp", cộng dồn TOÀN BỘ chi nhánh trong khoảng
// ngày đã chọn vào 1 dòng/1 NCC. TenNCC lấy từ dòng đầu tiên gặp (cùng 1
// MaNCC luôn cùng 1 TenNCC, không có nhập nhằng như aggregateByOrder()).
function aggregateBySupplier(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.dimensions.MaNCC;
    let group = groups.get(key);
    if (!group) {
      group = { ...row, dimensions: { ...row.dimensions }, measures: { GiaTriDat: 0, GiaTriNhap: 0 } };
      groups.set(key, group);
    }
    const amount = row.measures.ThanhTien || 0;
    if (TRANS_CODE_DAT.includes(row.dimensions.LoaiGiaoDich)) group.measures.GiaTriDat += amount;
    else if (TRANS_CODE_NHAP.includes(row.dimensions.LoaiGiaoDich)) group.measures.GiaTriNhap += amount;
  }
  return Array.from(groups.values());
}

// aggregateLatestPriceBySupplier (bản 11.62, theo yêu cầu người dùng —
// báo cáo MỚI "Giá mua theo NCC", sheet còn thiếu của file mẫu PMH, xem
// "bc-pmh-full-barcode.md" mục "Giá mua theo NCC") — CHỈ xét dòng NHẬP
// (133/333 — giá mua THẬT đã trả, KHÁC giá ĐẶT có thể chưa đúng giá cuối
// cùng), gộp theo (MaNCC, MaHang) — 1 mã hàng có thể có NHIỀU dòng nếu
// từng mua từ NHIỀU NCC khác nhau (đúng mục đích sheet, KHÁC
// aggregateBySupplier() ở trên — đó gộp CẢ hệ thống về 1 dòng/NCC, mất
// hẳn chi tiết theo mã hàng). MỖI cặp (NCC, mã hàng) giữ ĐÚNG 1 dòng: lần
// NHẬP GẦN NHẤT (so `eventDate`), ra Đơn giá + chính `eventDate` đó làm
// "Ngày thay đổi gần nhất".
function aggregateLatestPriceBySupplier(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!TRANS_CODE_NHAP.includes(row.dimensions.LoaiGiaoDich)) continue;
    const key = `${row.dimensions.MaNCC}|${row.dimensions.MaHang}`;
    const existing = groups.get(key);
    if (!existing || new Date(row.eventDate) > new Date(existing.eventDate)) {
      groups.set(key, row);
    }
  }
  return Array.from(groups.values());
}

// Dòng "Tổng cộng" cuối báo cáo (bản 9.15, theo yêu cầu người dùng — "phải
// có tổng cộng giá trị để phần so sánh giá nhập và đặt chính xác hơn") —
// cộng dồn MỌI measures số đang có thành 1 dòng cuối, nhãn "Tổng cộng" ở
// cột TenNCC (cột chung cả 6 báo cáo). Dùng ĐÚNG quy ước __isSubtotal/
// __isGrandTotal đã có sẵn (lib/compositeReportRunner.js) — DataTable.jsx
// (web)/exportExcel.js/exportPdf.js đã TỰ nhận diện 2 cờ này để tô màu
// xanh/in đậm, KHÔNG cần đổi gì thêm ở tầng hiển thị dù báo cáo này không
// có columnGroups (xem rp-user/src/lib/reportGroupColors.js:
// resolveRowFillColor — nhánh __isGrandTotal không phụ thuộc columnGroups).
//
// CHỈ gọi hàm này cho báo cáo có TOÀN BỘ measures là số CỘNG DỒN ĐƯỢC
// (giá trị tiền/số lượng) — mặc định (3 báo cáo "giá trị" TongGiaTri/
// GiaTriDat/GiaTriNhap) không có cột Đơn giá nên cộng tất cả đều hợp lý.
// Không có dòng dữ liệu nào thì KHÔNG thêm dòng Tổng cộng (tránh hiện toàn
// số 0 gây hiểu nhầm là có dữ liệu).
//
// `excludeMeasureKeys` (MỚI, bản 11.90, theo yêu cầu người dùng — "cho
// mình giá trị tổng... giống báo cáo nhập hàng theo ngành hàng... có giá
// trị" — áp dụng cho "Đơn đặt hàng"/"Đơn nhập hàng") — TRƯỚC ĐÂY 2 báo
// cáo này KHÔNG bật `showGrandTotal` CHÚT NÀO vì measures có cả `DonGia`
// (đơn giá/1 đơn vị — cộng dồn đơn giá của NHIỀU mặt hàng khác nhau ra số
// vô nghĩa, xem lịch sử bản 9.15) — giờ CHỈ loại RIÊNG `DonGia` khỏi phép
// cộng (cột "Đơn giá" ở dòng Tổng cộng hiện trống/"—", KHÔNG phải 0),
// VẪN cộng đúng `SoLuong`/`ThanhTien` (có ý nghĩa thật) — xem
// `definition.showGrandTotalExcludeMeasures` ở seedPurchaseOrderReports.js.
//
// `displayRows`/`allRows` TÁCH RIÊNG (bản 9.23) — khi web xem bị cắt bớt
// (xem capForDisplay ở runPurchaseOrderReport bên dưới), tổng cộng vẫn PHẢI
// cộng đúng TOÀN BỘ dữ liệu đã lọc (allRows), không phải chỉ phần đang hiện
// ra (displayRows) — nếu không "Tổng cộng" sẽ hiện SAI (chỉ cộng vài trăm
// dòng đầu), còn gây hiểu lầm nặng hơn cả việc thiếu dòng chi tiết.
function appendGrandTotal(displayRows, allRows, excludeMeasureKeys = []) {
  if (!allRows.length) return displayRows;
  const excluded = new Set(excludeMeasureKeys);
  const measureKeys = new Set();
  for (const r of allRows) for (const k of Object.keys(r.measures || {})) { if (!excluded.has(k)) measureKeys.add(k); }
  const totalMeasures = {};
  for (const k of measureKeys) {
    totalMeasures[k] = allRows.reduce((sum, r) => sum + (typeof r.measures[k] === 'number' ? r.measures[k] : 0), 0);
  }
  return [...displayRows, {
    entityCode: null,
    sourceSystem: allRows[0].sourceSystem,
    eventDate: allRows[0].eventDate,
    dimensions: { TenNCC: 'Tổng cộng' },
    measures: totalMeasures,
    __isSubtotal: true,
    __isGrandTotal: true
  }];
}

async function runPurchaseOrderReport(definition, filterValues = {}, pagination = {}) {
  const pool = await getPool('DWH');
  const diemMapping = await loadDiemStkMapping();
  // bản 11.70 — stkIdLookup là đường dịch CHÍNH (STK_ID/MaKho), buIdLookup
  // GIỮ LẠI làm dự phòng cho dữ liệu đồng bộ TRƯỚC bản 11.70 — xem chú
  // thích đầy đủ ở đầu file.
  const stkIdLookup = buildStkIdLookup(diemMapping);
  const buIdLookup = buildBuIdLookup(diemMapping);
  const storeScope = Array.isArray(filterValues.__storeScope) ? new Set(filterValues.__storeScope) : null;
  // Bộ lọc "Siêu thị" NGƯỜI DÙNG chủ động chọn trên form (bản 9.13, theo
  // yêu cầu người dùng — báo cáo "So sánh giá trị đặt–nhập theo NCC":
  // không chọn gì = gộp TOÀN BỘ siêu thị như cũ, chọn 1/nhiều siêu thị =
  // CHỈ gộp đúng (các) siêu thị đó) — KHÁC storeScope ở trên (giới hạn
  // QUYỀN admin gán cho người dùng, không phải lựa chọn chủ động). Chỉ áp
  // dụng khi definition có khai filter field 'maDiem' (xem optionsSource.
  // storeCatalog ở routes/reports.js) — báo cáo không khai filter này thì
  // filterValues.maDiem luôn rỗng, dòng dưới không có tác dụng gì.
  const userStoreFilter = Array.isArray(filterValues.maDiem) && filterValues.maDiem.length ? new Set(filterValues.maDiem) : null;
  // Bộ lọc "Trạng thái" (bản 9.17, SỬA LỖI phát hiện qua báo cáo người
  // dùng) — TRƯỚC ĐÂY xuống SQL, áp vào TỪNG DÒNG THÔ (đặt/nhận riêng)
  // TRƯỚC KHI gộp cặp — "So sánh đặt–nhận"/"...theo đơn" gộp CẢ dòng 133
  // VÀ 333 của cùng 1 đơn; nếu 2 dòng đó có TrangThai KHÁC NHAU (bình
  // thường — vd đơn "Đã nhập 1 phần": dòng 133 gốc giữ nguyên trạng thái
  // CUỐI, dòng 333 lần nhận cụ thể có thể ghi trạng thái khác), lọc trạng
  // thái Ở SQL trước khi gộp có thể làm rụng mất ĐÚNG dòng cần ghép cặp,
  // ra kết quả thiếu/rỗng dù có dữ liệu thật. Giờ lọc SAU khi đã gộp xong
  // (dùng TrangThai của dòng ĐẠI DIỆN đã chọn trong aggregateByOrder()/
  // aggregateOrderTotal()), không ảnh hưởng gì bước gộp.
  const trangThaiFilter = Array.isArray(filterValues.trangThai) && filterValues.trangThai.length ? new Set(filterValues.trangThai) : null;
  // Bộ lọc "Kênh mua" (bản 9.27, theo yêu cầu người dùng; ý nghĩa mã SỬA
  // LẠI bản 10.12) — "Mua riêng" (mã 130/133) / "Mua chung qua Fuji" (mã
  // 330/333), xem KENH_MUA_CODES ở đầu file + KENH_MUA_FILTER trong
  // seedPurchaseOrderReports.js. Không
  // chọn gì = không lọc thêm (giữ nguyên tập mã đã xác định theo
  // đặt/nhập ở `definition.transCode`). Áp dụng Ở SQL-FILTER-LEVEL (JS,
  // cùng chỗ với `definition.transCode`) — TRƯỚC khi gộp, vì phân loại
  // kênh dựa thẳng vào TRANS_CODE của TỪNG DÒNG THÔ, không bị ảnh hưởng
  // bởi vấn đề "gộp cặp 2 dòng khác Trạng thái" như trangThaiFilter.
  const kenhMuaFilter = Array.isArray(filterValues.kenhMua) && filterValues.kenhMua.length
    ? new Set(filterValues.kenhMua.flatMap((k) => KENH_MUA_CODES[k] || []))
    : null;

  // Chỉ chuyển filter dateRange/NCC xuống SQL (lib/reportEngine.js) —
  // "Siêu thị" PHẢI áp dụng SAU khi ghi đè mã Điểm bên dưới (Dimensions.
  // MaDiem lưu trong dwh.ReportFacts vẫn là BU_ID thô), "Trạng thái" PHẢI
  // áp dụng SAU khi gộp (xem chú thích trangThaiFilter ở trên), "Kênh mua"
  // áp dụng Ở JS cùng transCode (xem trên) — cả 3 loại khỏi sqlFilters.
  const sqlFilters = (definition.filters || []).filter((f) => f.field !== 'maDiem' && f.field !== 'trangThai' && f.field !== 'kenhMua');
  const comparesOrders = !!(definition.aggregateByOrder || definition.aggregateBySupplier);
  const rawRows = comparesOrders
    ? await fetchOrdersWithReceipts(pool, sqlFilters, filterValues)
    : dedupeReportRows(await fetchAllReportRows(pool, { domain: DOMAIN, filters: sqlFilters }, filterValues));

  let mappedRows = rawRows
    .map((row) => {
      const stkId = row.dimensions.MaKho;
      const buId = row.dimensions.MaDiem;
      // bản 11.70 — ưu tiên dịch qua MaKho (STK_ID, "nhập hàng về kho"),
      // dự phòng BU_ID nếu MaKho rỗng (dòng đồng bộ TRƯỚC bản 11.70, VIEW
      // cũ chưa có cột MaKho) — KHÔNG loại dòng nếu không dịch được cả 2,
      // giữ nguyên mã thô làm "mã Điểm" tạm (xem chú thích đầu file).
      const stkInfo = stkId ? stkIdLookup.get(stkId) : null;
      const buMaDiem = !stkInfo && buId ? buIdLookup.get(buId) : null;
      // DSMART lưu mã kho có dấu cách ở cuối. Chỉ cắt khi chưa tra được theo cách trên, để dòng đang tra được qua BU_ID giữ nguyên siêu thị.
      const paddedStkInfo = !stkInfo && !buMaDiem && stkId ? stkIdLookup.get(cleanText(stkId)) : null;
      const maDiem = (stkInfo && stkInfo.maDiem) || buMaDiem || (paddedStkInfo && paddedStkInfo.maDiem) || cleanText(stkId) || buId || null;
      const tenSieuThi = (stkInfo && stkInfo.tenSieuThi) || (paddedStkInfo && paddedStkInfo.tenSieuThi)
        || (buMaDiem ? diemMapping.get(buMaDiem)?.tenSieuThi : null);
      const tenDiem = tenSieuThi || row.dimensions.TenDiem || (maDiem ? `${maDiem} (chưa khai tên)` : null);
      return {
        ...row,
        dimensions: { ...row.dimensions, MaDiem: maDiem, TenDiem: tenDiem }
      };
    })
    .filter((row) => row.dimensions.MaDiem) // chỉ loại dòng HOÀN TOÀN không có cả MaKho lẫn BU_ID (dữ liệu rác, cực hiếm)
    .filter((row) => !storeScope || storeScope.has(row.dimensions.MaDiem))
    .filter((row) => !userStoreFilter || userStoreFilter.has(row.dimensions.MaDiem));

  // definition.transCode giờ LUÔN là MẢNG (vd ['133','130','330'] cho báo
  // cáo "Đơn đặt hàng" — xem seedPurchaseOrderReports.js) — `.includes()`
  // thay cho so sánh `===` 1 mã cố định trước đây.
  if (definition.transCode) {
    mappedRows = mappedRows.filter((row) => definition.transCode.includes(row.dimensions.LoaiGiaoDich));
  }
  if (kenhMuaFilter) {
    mappedRows = mappedRows.filter((row) => kenhMuaFilter.has(row.dimensions.LoaiGiaoDich));
  }
  const missingOrders = comparesOrders ? describeMissingOrders(mappedRows) : null;
  if (definition.aggregateByOrder) {
    mappedRows = aggregateByOrder(mappedRows);
  } else if (definition.aggregateOrderTotal) {
    mappedRows = aggregateOrderTotal(mappedRows);
  } else if (definition.aggregateBySupplier) {
    mappedRows = aggregateBySupplier(mappedRows);
  } else if (definition.aggregateLatestPriceBySupplier) {
    mappedRows = aggregateLatestPriceBySupplier(mappedRows);
  }

  // Lọc Trạng thái SAU KHI gộp (xem chú thích trangThaiFilter ở trên) —
  // đặt TRƯỚC showGrandTotal để dòng "Tổng cộng" chỉ cộng đúng các dòng đã
  // lọc, không cộng cả phần đã bị loại.
  if (trangThaiFilter) {
    mappedRows = mappedRows.filter((row) => trangThaiFilter.has(row.dimensions.TrangThai));
  }

  // Cắt bớt dòng TRẢ VỀ cho xem trên web (bản 9.23, SỬA LỖI TREO TRÌNH
  // DUYỆT — báo cáo người dùng: chọn "Đơn đặt hàng" 1 tháng, có đủ dữ liệu
  // lịch sử rồi nhưng web TREO cứng lúc tải). NGUYÊN NHÂN: hàm này (từ bản
  // 9.17, sửa lỗi "khoảng ngày rộng làm mất dữ liệu") CỐ Ý lấy ĐỦ mọi dòng
  // thô từ SQL — ĐÚNG cho /export (phải xuất đủ, không được cắt), nhưng từ
  // đó tới giờ KHÔNG còn tôn trọng `pagination` nữa, nên /run (xem trên
  // web, luôn gọi page:1/pageSize:200 — xem routes/reports.js +
  // rp-user/.../ReportsPage.jsx) cũng nhận NGUYÊN hàng chục nghìn dòng (giờ
  // có thêm lịch sử nhiều năm) đổ thẳng vào DataTable KHÔNG ảo hoá
  // (components/DataTable.jsx dựng <tr> cho MỌI dòng cùng lúc) — trình
  // duyệt phải dựng hàng chục nghìn dòng DOM 1 lượt, treo cứng (nặng nhất
  // trên điện thoại).
  //
  // CHỈ cắt khi gọi từ /run — routes/reports.js gắn rõ ràng
  // `pagination.capForDisplay = true` CHỈ ở đúng chỗ đó; /export,
  // jobs/reportEmailScheduler.js, lib/anomalyAlertRunner.js,
  // routes/dashboards.js đều KHÔNG gắn cờ này nên vẫn nhận ĐỦ dữ liệu như
  // trước, không tái lập lỗi bản 9.17. Cắt SAU KHI đã lọc/gộp/Trạng thái
  // xong (mappedRows lúc này đã là kết quả CUỐI CÙNG đúng) — dòng "Tổng
  // cộng" (nếu có) vẫn cộng dựa trên TOÀN BỘ mappedRows trước khi cắt (xem
  // appendGrandTotal(displayRows, allRows) ở trên), không phải chỉ phần
  // hiện ra, rồi mới gắn vào SAU phần đã cắt.
  const fullMappedRows = mappedRows;
  const warnings = missingOrders ? [...missingOrders.warnings] : [];
  // REPORT_WEB_DISPLAY_CAP (bản mới, 19/12/2026 — xem chú thích đầy đủ ở
  // lib/reportCellFormat.js) — THAY `pagination.pageSize` (nơi gọi có thể
  // vô tình truyền số khác 200) bằng ĐÚNG hằng số cố định dùng chung cho
  // TOÀN HỆ THỐNG, không còn "tham chiếu" riêng ở file này nữa.
  if (pagination?.capForDisplay && mappedRows.length > REPORT_WEB_DISPLAY_CAP) {
    const page = Math.max(1, pagination.page || 1);
    const start = (page - 1) * REPORT_WEB_DISPLAY_CAP;
    mappedRows = mappedRows.slice(start, start + REPORT_WEB_DISPLAY_CAP);
    warnings.push(`Chỉ hiện ${mappedRows.length} dòng đầu trên tổng ${fullMappedRows.length} dòng — bộ lọc quá rộng để hiện hết trên web. Bấm "Xuất Excel"/"Xuất PDF" để xem đầy đủ.`);
  }

  if (definition.showGrandTotal) {
    mappedRows = appendGrandTotal(mappedRows, fullMappedRows, definition.showGrandTotalExcludeMeasures || []);
  }

  // Cột 'stt' (bản 9.44) — không phải field/measures nào thật, lọc RA trước
  // projectColumns rồi gán SAU bằng assignSttIfPresent (xem lib/reportRunner.js
  // directDb — cùng cách làm, dùng chung 1 hàm ở lib/reportCellFormat.js).
  const columns = describeColumns(definition.columns);
  const projectableColumns = definition.columns.filter((c) => (typeof c === 'string' ? c : c.key) !== 'stt');
  const projectedRows = mappedRows.map((r) => projectColumns(r, projectableColumns));
  assignSttIfPresent(projectedRows, columns);
  return {
    columns,
    rows: projectedRows,
    warnings,
    periodLabel: missingOrders
      ? [buildDateRangeFilterPeriodLabel(definition, filterValues), 'Tính theo ngày đặt, gồm mọi lần nhận của đơn đó', missingOrders.label].filter(Boolean).join(' · ')
      : buildDateRangeFilterPeriodLabel(definition, filterValues)
  };
}

module.exports = { runPurchaseOrderReport };
