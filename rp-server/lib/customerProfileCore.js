// lib/customerProfileCore.js — Lõi dùng CHUNG cho 3 loại sheet của "Báo cáo
// chân dung khách hàng" (bản 12.8, theo yêu cầu người dùng, menu "Báo cáo
// MKT") — đọc domain `khach_hang_giao_dich` (dwh.ReportFacts, xem "deploy/
// VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16
// trung tâm).sql"), gắn danh tính khách hàng qua lib/customerLookup.js
// (domain RIÊNG `the_khach_hang`, KHÔNG JOIN trực tiếp CRD_INFO/CUSTOMER
// lúc chạy báo cáo — xem chú thích đầy đủ ở customerLookup.js).
//
// "Ngành hàng ưu tiên" (favorite department, bản 12.12) — ĐÃ LÀM, xem
// loadDeptSalesByCardId()/favoriteDeptFromCards() bên dưới + domain MỚI `khach_hang_nganh_hang`
// (VIEW riêng "Khách hàng theo ngành hàng", khác hẳn domain
// `khach_hang_giao_dich` ở trên — bảng đó CHỈ có 1 dòng/bill, không có
// SKU_ID/ngành hàng).
//
const { sql, getPool } = require('../db');
const { loadCustomerInfoByCardIds } = require('./customerLookup');
const { loadDiemStkMapping, buildStkIdLookup, loadKhoStkIds, khoExclusionSql } = require('./diemStkMapping');
const { computePeriods, divOrNull, pctOrNull } = require('./pushSaleCore');

// Kho không tính (quy tắc A1): mọi truy vấn có siêu thị trong file này đều qua hàm này.
async function addKhoCondition(request, conditions) {
  const sqlText = khoExclusionSql(request, "JSON_VALUE(Dimensions, '$.StkId')", await loadKhoStkIds());
  if (sqlText) conditions.push(sqlText);
}

const TRANSACTION_DOMAIN = 'khach_hang_giao_dich';
const VOUCHER_DOMAIN = 'voucher_thu_hoi';
const DEPT_DOMAIN = 'khach_hang_nganh_hang';
// APP_USAGE_DOMAIN (bản 12.34, theo yêu cầu người dùng — sheet "So sánh
// Thẻ/App/Vãng lai") — đọc VIEW `vw_HCRC_TheSuDungApp` trên máy chủ
// `BRSERV-DBTG`, CSDL `Loyalty_SYNC` (bảng gốc `dbo.CRM_CSCARD`, nhật ký sự
// kiện thẻ — `ACTION IN ('new_card','confirm_card')` = đã đăng ký app, người dùng xác nhận
// trực tiếp kèm mẫu dữ liệu thật) — xem "deploy/VIEW BRSERV-DBTG
// (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql" +
// etl/scripts/seedTheSuDungAppSync.js. HỢP ĐỒNG cột (CỐ ĐỊNH trong code,
// VIEW nguồn đã alias đúng): KeyColumn = CardId (khớp đúng CardId của domain
// `khach_hang_giao_dich`), DimensionColumns = ['DaSuDungApp'] ('Có'/'Không').
// Domain CHƯA được đồng bộ lần nào (job chưa chạy xong lượt đầu) ->
// loadAppUsageFlagByCardIds() trả Map RỖNG, KHÔNG lỗi (mirror tinh thần "1
// nguồn phụ lỗi không chặn đứng cả báo cáo" ở lib/diemStkMapping.js) — nhóm
// "Dùng App" của báo cáo tạm hiện 0 cho tới khi job đồng bộ xong lượt đầu.
const APP_USAGE_DOMAIN = 'the_su_dung_app';
const { REPORT_ROW_SAFETY_CAP: SAFETY_CAP } = require('./reportCellFormat');
const IN_BATCH_SIZE = 400;

// appendSafetyCapWarning (bản 12.47, theo yêu cầu người dùng — SỬA LỖI
// THẬT: trước đây đạt SAFETY_CAP chỉ ghi console.warn() phía server, người
// xem báo cáo KHÔNG BIẾT dữ liệu các NGÀY CŨ NHẤT trong khoảng đã chọn bị
// cắt mất (ORDER BY EventDate DESC ở loadTransactionsInRange()) — nối
// CẢNH BÁO vào `periodLabel` (CÙNG CƠ CHẾ appendCustomComparisonNote() ở
// lib/customComparisonHelper.js) vì periodLabel đã có sẵn đường đi tới CẢ
// web (ReportsPage.jsx: <p className="report-period-label">) VÀ Excel/PDF
// (routes/reports.js: displayTitle = `${resolvedTitle} — ${periodLabel}`)
// — KHÁC warnings[] (lib/reportCellFormat.js:applyDisplayCap(), CHỈ hiện
// trên web) vì ở ĐÂY dữ liệu xuất ra Excel/PDF CŨNG thiếu như trên web
// (không như applyDisplayCap(), nơi Excel/PDF vẫn có ĐỦ dữ liệu, chỉ web
// bị cắt để hiện nhanh). KHÔNG đổi số liệu — chỉ hiện rõ rủi ro đã có SẴN
// từ trước, đúng "Hướng 1" trong 2 hướng đã trình bày với người dùng.
// Nội dung cảnh báo CỐ Ý nói chung "1 PHẦN dữ liệu" (KHÔNG nói cụ thể
// "các NGÀY CŨ NHẤT") — dùng CHUNG cho CẢ 2 hàm tải dữ liệu đang áp dụng
// trần này: loadTransactionsInRange() (sheet "Chi tiết"/"So sánh" — cắt
// đúng các NGÀY CŨ NHẤT, ORDER BY EventDate DESC) VÀ
// loadCardStoreAggregatesInRange() (sheet "Tổng hợp"/"Hạng-X", bản 12.47
// "Hướng 2" — cắt các CẶP khách hàng+siêu thị có hoạt động GẦN NHẤT CŨ
// HƠN, ORDER BY LastEventDate DESC — KHÁC kiểu cắt, không phải "theo
// ngày" đồng đều) — nói cụ thể theo 1 trong 2 kiểu sẽ SAI với hàm còn lại.
function appendSafetyCapWarning(periodLabel, capHit) {
  if (!capHit) return periodLabel;
  const warning = `⚠️ ĐẠT TRẦN AN TOÀN ${SAFETY_CAP.toLocaleString('vi-VN')} DÒNG — khoảng ngày đã chọn có thể THIẾU 1 PHẦN dữ liệu (số liệu Excel/PDF cũng bị ảnh hưởng, không riêng web). Thu hẹp lại "Khoảng ngày báo cáo" để đảm bảo đủ số liệu.`;
  return periodLabel ? `${periodLabel} · ${warning}` : warning;
}

// UNKNOWN_LABEL (bản 12.14, theo yêu cầu người dùng, sau sự cố thật —
// PMCRDCODE (bảng CŨ dùng tra danh tính) hoá ra KHÔNG liên quan thẻ thật,
// khiến 99,98% khách hàng không tra ra Tên/SĐT, hiện TRỐNG TRƠN trên báo
// cáo trông như lỗi hiển thị) — đã sửa VIEW nguồn (vw_TheKhachHang, đổi
// sang dbo.CRD_INFO), nhưng VẪN giữ nhãn rõ ràng này cho các trường hợp
// KHÔNG tra được danh tính CÒN SÓT LẠI (thẻ thật sự mới chưa kịp đồng bộ
// snapshot tuần, hoặc khách hàng không có tên/SĐT trong CUSTOMER) — tránh
// lặp lại cảm giác "trống trơn = lỗi" một lần nữa. Dùng ĐÚNG khuôn
// "(Chưa xác định)" (có ngoặc) đã có sẵn ở lib/pushSaleCore.js (CHÍNH file
// này đã require() ngay bên trên) — không bịa thêm 1 biến thể chữ khác
// (review phát hiện: bản đầu dùng "Chưa xác định" không ngoặc, lệch tiền
// lệ ngay trong CÙNG 1 file).
const UNKNOWN_LABEL = '(Chưa xác định)';

// KENH_VANG_LAI/KENH_APP/KENH_THE (bản 12.35, theo yêu cầu người dùng —
// thêm cột "Kênh" vào sheet "Chi tiết" để biết TỪNG BILL thuộc nhóm nào,
// KHÁC sheet "So sánh Thẻ/App/Vãng lai" (bản 12.34) vốn chỉ có số TỔNG HỢP
// theo tuần, không xem được chi tiết từng bill) — export CHUNG 3 nhãn này
// để KHÔNG lặp lại chuỗi literal rải rác nhiều nơi (customerProfileRunner.js
// dùng cho CẢ chiTietColumns() lẫn soSanhColumns(), tránh gõ sai chính tả
// lệch nhau giữa 2 sheet).
const KENH_VANG_LAI = 'Khách vãng lai';
const KENH_APP = 'Dùng App';
const KENH_THE = 'Dùng thẻ';

// classifyKenh(cardId, appFlagMap) — PHÂN LOẠI 1 bill vào ĐÚNG 1 trong 3
// kênh trên, LOẠI TRỪ LẪN NHAU — cardId rỗng = vãng lai (không thẻ); có
// cardId + đánh dấu "Có" ở domain `the_su_dung_app` (appFlagMap, xem
// loadAppUsageFlagByCardIds() bên dưới) = Dùng App; có cardId còn lại =
// Dùng thẻ (có thẻ, chưa ghi nhận dùng app).
function classifyKenh(cardId, appFlagMap) {
  if (!cardId) return KENH_VANG_LAI;
  return appFlagMap.get(cardId) ? KENH_APP : KENH_THE;
}

// resolveCustomerIdentity(info, cardId) — DÙNG CHUNG cho CẢ 2 sheet "Chi
// tiết" (customerProfileRunner.js) VÀ "Tổng hợp" (aggregateByCustomer()
// ngay dưới đây) — review phát hiện: trước đó 2 nơi tự lặp lại Y HỆT 3
// dòng fallback, đúng lớp lỗi "sửa 1 nơi quên nơi kia" đã từng gây ra sự
// khác biệt Chi tiết/Tổng hợp mà bản sửa này đang vá — gom về 1 hàm DUY
// NHẤT để không lặp lại lần nữa.
function resolveCustomerIdentity(info, cardId) {
  return {
    custId: (info && info.custId) || cardId,
    tenKhachHang: (info && info.tenKhachHang) || UNKNOWN_LABEL,
    soDienThoai: (info && info.soDienThoai) || UNKNOWN_LABEL
  };
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function formatDateOnly(value) {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return value;
  return value.toISOString().slice(0, 10);
}

function parseTransactionRow(dbRow) {
  const dims = dbRow.Dimensions ? JSON.parse(dbRow.Dimensions) : {};
  const measures = dbRow.Measures ? JSON.parse(dbRow.Measures) : {};
  return {
    transNum: dbRow.EntityCode,
    eventDate: dbRow.EventDate,
    cardId: dims.CardId || null,
    stkId: dims.StkId || null,
    doanhSo: measures.DoanhSo || 0,
    loiNhuan: measures.LoiNhuan || 0 // bản 12.12
  };
}

// loadTransactionsInRange — tải TOÀN BỘ bill khớp [from,to], lọc theo
// storeScopeStkIds (QUYỀN XEM theo siêu thị, __storeScope — BẮT BUỘC
// enforce, mirror ĐÚNG lib/voucherThuHoiRunner.js — lỗ hổng CÙNG LỚP đã
// phát hiện/sửa ở báo cáo Voucher trong phiên này, KHÔNG lặp lại) +
// stkFilter (bộ lọc "Siêu thị" người dùng tự chọn, TUỲ CHỌN).
//
// requireCardId (mặc định true — GIỮ NGUYÊN hành vi CŨ cho MỌI nơi gọi có
// sẵn, bản 12.8-12.33: sheet "Chi tiết"/"Tổng hợp"/"Hạng-X" đều cần có
// CardId để gắn danh tính khách hàng) — true = loại bỏ dòng CardId rỗng ở
// tầng ứng dụng (TRƯỚC bản 12.34 đây là lớp phòng thủ thứ 2, VIEW nguồn tự
// lọc sẵn CARD_ID IS NOT NULL; TỪ bản 12.34, VIEW đã BỎ lọc này — xem
// "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch
// (DSMART16 trung tâm).sql" — nên cờ này GIỜ LÀ nơi DUY NHẤT còn lọc CardId
// rỗng, vẫn giữ default=true để 2 sheet cũ không đổi gì). Truyền false (sheet
// "So sánh Thẻ/App/Vãng lai", bản 12.34) để GIỮ LẠI dòng CardId rỗng (giao
// dịch khách vãng lai, không gắn thẻ) — xem runCustomerProfileSoSanh().
async function loadTransactionsInRange(dwhPool, from, to, storeScopeStkIds, stkFilter, requireCardId = true) {
  const request = dwhPool.request().input('domain', sql.VarChar(50), TRANSACTION_DOMAIN);
  const conditions = ['Domain = @domain'];
  if (from) { request.input('fromDate', sql.Date, from); conditions.push('EventDate >= @fromDate'); }
  if (to) { request.input('toDate', sql.Date, to); conditions.push('EventDate <= @toDate'); }
  // requireCardId=true -> lọc CardId NGAY TRONG SQL (cột CardId là COMPUTED
  // COLUMN, KHÔNG PERSISTED — mirror ĐÚNG mẫu MaNCC/MaHang, xem chú thích
  // dwh/schema.sql — chỉ có INDEX riêng, xem dwh/schema.sql:IX_ReportFacts_CardId)
  // — SỬA LỖI THẬT
  // phát hiện qua review độc lập (bản 12.34): TRƯỚC ĐÂY (VIEW nguồn còn tự lọc
  // CARD_ID IS NOT NULL) cột `TOP (${SAFETY_CAP})` CHỈ đếm bill CÓ thẻ, đủ
  // trần cho hầu hết khoảng ngày thực tế. Từ khi VIEW bỏ lọc (bản 12.34, mục
  // 2.5), NẾU chỉ lọc CardId rỗng Ở TẦNG ỨNG DỤNG (SAU khi đã SELECT) thì
  // TOP(SAFETY_CAP) tính CHUNG cả bill vãng lai — 3 sheet cũ (Chi tiết/Tổng
  // hợp/Hạng-X, vốn chỉ cần bill CÓ thẻ) dễ ĐẠT TRẦN SỚM HƠN HẲN ngay trên
  // CÙNG khoảng ngày trước đây vẫn đủ, bị cắt mất ĐÚNG những NGÀY CŨ NHẤT
  // trong khoảng (ORDER BY EventDate DESC) — kể cả bill CÓ thẻ, ÂM THẦM
  // thiếu dữ liệu không có cảnh báo gì cho người xem. Lọc NGAY TRONG SQL giữ
  // ĐÚNG sức chứa cũ cho 3 sheet đó (chỉ còn đúng bill thẻ cạnh tranh trần),
  // CHỈ sheet MỚI "So sánh Thẻ/App/Vãng lai" (requireCardId=false) mới chịu
  // rủi ro trần chung cả 2 loại bill — PHẠM VI rủi ro thu hẹp lại đúng 1
  // sheet mới, không ảnh hưởng 3 sheet đã có từ trước.
  // CardId <> '' NGOÀI IS NOT NULL (SỬA theo review độc lập, vòng 2) — mirror
  // ĐÚNG quy ước "IS NOT NULL AND RTRIM(...) <> ''" dùng xuyên suốt dự án cho
  // CARD_ID (vw_TheKhachHang/vw_KhachHangNganhHang/vw_VoucherThuHoi...) —
  // CardId rỗng-nhưng-KHÔNG-NULL (RTRIM(CARD_ID) ra '' ở VIEW nguồn, không
  // phải NULL thật) vẫn lọt qua "IS NOT NULL" nếu thiếu điều kiện này, tiếp
  // tục cạnh tranh trần SAFETY_CAP với bill có thẻ thật — ĐÚNG rủi ro bản sửa
  // vòng 1 (thêm "IS NOT NULL") định đóng nhưng chưa đóng hết.
  if (requireCardId) conditions.push("CardId IS NOT NULL AND CardId <> ''");
  await addKhoCondition(request, conditions); // trong SQL, để Kho không chiếm chỗ của TOP (SAFETY_CAP)

  const result = await request.query(`
    SELECT TOP (${SAFETY_CAP}) EntityCode, EventDate, Dimensions, Measures
    FROM dwh.ReportFacts
    WHERE ${conditions.join(' AND ')}
    ORDER BY EventDate DESC, Id DESC;
  `);
  const safetyCapHit = result.recordset.length >= SAFETY_CAP;
  if (safetyCapHit) {
    console.warn(`⚠️  [customerProfile] Đạt trần an toàn ${SAFETY_CAP} dòng — thu hẹp "Khoảng ngày báo cáo" nếu thiếu dữ liệu.`);
  }

  const stkFilterSet = Array.isArray(stkFilter) && stkFilter.length ? new Set(stkFilter) : null;
  const rows = [];
  for (const dbRow of result.recordset) {
    const r = parseTransactionRow(dbRow);
    if (requireCardId && !r.cardId) continue;
    if (storeScopeStkIds && !storeScopeStkIds.has(r.stkId)) continue;
    if (stkFilterSet && !stkFilterSet.has(r.stkId)) continue;
    rows.push(r);
  }
  // __safetyCapHit — cờ ĐÍNH KÈM trên mảng trả về (KHÔNG đổi shape mảng,
  // mọi nơi gọi .map()/.filter() vẫn hoạt động như cũ) để nơi gọi hiện
  // cảnh báo thật, xem appendSafetyCapWarning() ở trên. PHẢI đọc cờ này
  // TRƯỚC KHI gọi .map()/.filter() trên mảng trả về (các hàm đó tạo mảng
  // MỚI, không mang theo cờ).
  rows.__safetyCapHit = safetyCapHit;
  return rows;
}

// loadCardStoreAggregatesInRange (bản 12.47, "Hướng 2" — SỬA TẬN GỐC rủi
// ro SAFETY_CAP, theo yêu cầu người dùng sau khi hỏi "có bị giới hạn
// 100.000 dòng không" — xem VERSION.md bản 12.47) — DÙNG CHO sheet "Tổng
// hợp"/"Hạng-X" (qua loadCustomerSummary() bên dưới) THAY cho
// loadTransactionsInRange() — KHÁC HẲN hàm đó ở ĐIỂM MẤU CHỐT: cộng dồn
// SẴN theo (CardId, StkId) NGAY TRONG SQL (COUNT/SUM/MAX ở SQL Server)
// trước khi trả về Node.js, KHÔNG kéo về từng dòng BILL thô rồi mới cộng
// trong code. Số dòng trả về = số cặp (khách hàng, siêu thị) THỰC SỰ xuất
// hiện trong kỳ — RẤT NHỎ so với số bill (1 khách mua hàng ngày ở 1 siêu
// thị cả tháng => 30 bill co lại thành ĐÚNG 1 dòng) — TOP(SAFETY_CAP) ở
// đây gần như không bao giờ chạm tới, dù khoảng ngày chọn rất rộng.
//
// KHÔNG áp dụng được cho sheet "Chi tiết" (cần liệt kê TỪNG BILL, không
// thể gộp) hay "So sánh Thẻ/App/Vãng lai" (gộp theo TUẦN tính ở Node.js,
// cần thiết kế riêng, CHƯA làm ở bản này) — 2 sheet đó VẪN dùng
// loadTransactionsInRange() như cũ, VẪN có cảnh báo SAFETY_CAP của
// "Hướng 1" làm lớp phòng thủ cuối.
//
// Vẫn GIỮ TOP(SAFETY_CAP) + cờ __safetyCapHit (CÙNG cơ chế
// loadTransactionsInRange()) làm lớp phòng thủ cuối — Hướng 2 làm GIẢM
// RẤT NHIỀU khả năng chạm trần, KHÔNG loại bỏ tuyệt đối (vd 1 chuỗi siêu
// thị RẤT nhiều khách lẻ chỉ mua 1 lần/siêu thị khác nhau mỗi lần, về lý
// thuyết số cặp (CardId,StkId) vẫn có thể lớn) — cảnh báo "Hướng 1" vẫn
// đúng vai trò nếu rơi vào trường hợp hiếm này.
//
// CardId đọc từ CỘT COMPUTED đã có SẴN trên bảng (dwh/schema.sql, KHÔNG
// PERSISTED nhưng có INDEX riêng — xem chú thích loadTransactionsInRange()
// ở trên), KHÔNG phải viết lại JSON_VALUE từ đầu; StkId/
// DoanhSo/LoiNhuan vẫn phải JSON_VALUE (không có cột riêng persisted).
async function loadCardStoreAggregatesInRange(dwhPool, from, to, storeScopeStkIds, stkFilter) {
  const request = dwhPool.request().input('domain', sql.VarChar(50), TRANSACTION_DOMAIN);
  const conditions = ['Domain = @domain', "CardId IS NOT NULL AND CardId <> ''"];
  if (from) { request.input('fromDate', sql.Date, from); conditions.push('EventDate >= @fromDate'); }
  if (to) { request.input('toDate', sql.Date, to); conditions.push('EventDate <= @toDate'); }
  await addKhoCondition(request, conditions);

  // TRY_CAST + ISNULL (SỬA theo review độc lập) — KHÔNG dùng CAST() trần
  // như bản đầu: 1 dòng Measures.DoanhSo/LoiNhuan lỗi dữ liệu (chuỗi
  // không phải số, vd rỗng) sẽ làm CAST() LỖI, ĐỔ cả câu truy vấn — khác
  // hẳn hành vi CŨ ở loadTransactionsInRange()/parseTransactionRow() (đọc
  // qua JS, `measures.DoanhSo || 0` tự coi giá trị lỗi là 0, KHÔNG báo
  // lỗi). TRY_CAST trả NULL khi không ép được (thay vì lỗi), ISNULL(...,0)
  // giữ ĐÚNG tinh thần "giá trị lỗi coi như 0" của JS cũ. DECIMAL(18,4)
  // (KHÔNG phải 18,2) — mirror ĐÚNG quy ước đã dùng ở lib/reportEngine.js
  // (TRY_CAST(...AS DECIMAL(18,4))) — SỬA theo review độc lập: round về
  // 18,2 TRƯỚC KHI SUM (ở SQL) có thể lệch RẤT NHỎ so với cộng số JS gốc
  // (không tròn giữa chừng) nếu Measures.DoanhSo/LoiNhuan có quá 2 số lẻ
  // — giữ scale 4 số lẻ giảm rủi ro này, dù VND thường không có số lẻ.
  // Giá trị cuối cùng vẫn hiện tròn 0 số lẻ (xem format tiền tệ ở tầng
  // hiển thị), KHÔNG đổi cách hiện số cho người dùng.
  // JSON_VALUE(Dimensions,'$.StkId') tính 1 LẦN trong subquery con (SỬA
  // theo review độc lập — bản đầu tính 2 LẦN/dòng: 1 lần ở SELECT, 1 lần
  // ở GROUP BY).
  //
  // CHÚ THÍCH NÀY ĐÃ CŨ, SỬA LẠI cho đúng (bản TRƯỚC đặt TOP ở truy vấn
  // NGOÀI, nhưng để thêm ROW_NUMBER()/LastId — xem chú thích dưới — bản
  // SAU chuyển TOP vào truy vấn TRONG, xem đúng vị trí ở câu SQL dưới):
  // TOP(SAFETY_CAP) ở TRUY VẤN TRONG giới hạn SỐ BILL THÔ đưa vào
  // ROW_NUMBER()/GROUP BY (CÙNG tinh thần "cắt dữ liệu CŨ trước" như
  // loadTransactionsInRange()) — PHẢI kèm `ORDER BY EventDate DESC, Id
  // DESC` NGAY TRÊN chính TOP đó (SỬA LỖI THẬT phát hiện qua review độc
  // lập — thiếu ORDER BY riêng cho TOP thì SQL Server chọn bill nào vào
  // TOP là KHÔNG XÁC ĐỊNH, có thể dùng index `IX_ReportFacts_CardId`
  // (theo CardId) thay vì theo ngày, cắt mất 1 tập bill BẤT KỲ chứ không
  // chắc là bill CŨ NHẤT — khác hẳn ý định "cắt ngày cũ trước" đã ghi
  // trong cảnh báo gửi người dùng). ORDER BY của TOP (toàn cục, chọn bill
  // nào VÀO kết quả) và ORDER BY trong ROW_NUMBER() OVER(...) (chỉ xếp
  // hạng TRONG từng nhóm CardId+StkId đã lọt vào) là 2 CƠ CHẾ ĐỘC LẬP,
  // cùng tồn tại trong 1 câu SELECT không xung đột.
  //
  // ROW_NUMBER() OVER (PARTITION BY CardId,StkId ORDER BY EventDate DESC,
  // Id DESC) + LastId (SỬA LỖI THẬT phát hiện qua mô phỏng độc lập ngẫu
  // nhiên, 13.600 bill giả lập, 5 lượt chạy) — bản ĐẦU chỉ lấy
  // MAX(EventDate) làm LastEventDate, KHÔNG đủ để chọn ĐÚNG "Mã thẻ" khi
  // 2 THẺ KHÁC NHAU của CÙNG 1 khách hàng có bill TRÙNG NGÀY GẦN NHẤT —
  // hành vi CŨ (loadTransactionsInRange() trả bill THEO THỨ TỰ "EventDate
  // DESC, Id DESC") chọn thẻ của bill có Id LỚN NHẤT trong số các bill
  // trùng ngày đó (so sánh CHÉO qua MỌI thẻ của khách hàng, KHÔNG riêng
  // từng thẻ) — bản ĐẦU của Hướng 2 chỉ còn MAX(EventDate)/nhóm, mất hẳn
  // thông tin Id, ORDER BY LastEventDate DESC không có tiêu chí phụ nên
  // thứ tự giữa các nhóm TRÙNG ngày là KHÔNG XÁC ĐỊNH (tuỳ SQL Server) —
  // có thể chọn SAI thẻ hiển thị so với trước. SỬA: `rn=1` đánh dấu ĐÚNG
  // 1 dòng/nhóm (CardId,StkId) ứng với bill (EventDate,Id) LỚN NHẤT THEO
  // ĐÚNG TIÊU CHÍ CŨ NGAY TRONG nhóm đó — LastId lấy từ ĐÚNG dòng `rn=1`
  // (qua MAX(CASE WHEN rn=1 THEN Id END), chỉ 1 dòng thoả nên MAX an
  // toàn). aggregateByCustomer() bên dưới so sánh CHÉO (LastEventDate,
  // LastId) giữa các nhóm — tính kết hợp của "max theo thứ tự từ điển"
  // đảm bảo kết quả CUỐI CÙNG giống TUYỆT ĐỐI cách chọn cũ (xem chú thích
  // ở aggregateByCustomer()).
  // 3 lớp subquery (SỬA theo review độc lập, vòng 5 — JSON_VALUE(Dimensions,
  // '$.StkId') TRƯỚC ĐÓ vẫn tính 2 LẦN/dòng: 1 lần ở SELECT của lớp `y`,
  // 1 lần NỮA trong `PARTITION BY` của ROW_NUMBER() — T-SQL KHÔNG CHO
  // window function trong 1 SELECT tham chiếu lại alias TỰ KHAI trong
  // CHÍNH SELECT đó, dù cùng biểu thức). Tách THÊM 1 lớp `y` (chỉ chiếu
  // cột, tính JSON_VALUE 1 LẦN DUY NHẤT) RỒI MỚI tính ROW_NUMBER() ở lớp
  // `x` NGAY BÊN NGOÀI — lúc này ROW_NUMBER() tham chiếu CỘT THẬT đã có
  // sẵn của `y` (`y.StkId`), không phải alias cùng cấp — hợp lệ, chỉ tính
  // JSON_VALUE 1 lần/dòng.
  const result = await request.query(`
    SELECT CardId, StkId,
      COUNT(*) AS SoBill,
      SUM(ISNULL(TRY_CAST(DoanhSoText AS DECIMAL(18,4)), 0)) AS DoanhSo,
      SUM(ISNULL(TRY_CAST(LoiNhuanText AS DECIMAL(18,4)), 0)) AS LoiNhuan,
      MAX(CASE WHEN rn = 1 THEN EventDate END) AS LastEventDate,
      MAX(CASE WHEN rn = 1 THEN Id END) AS LastId
    FROM (
      SELECT Id, CardId, EventDate, StkId, DoanhSoText, LoiNhuanText,
        ROW_NUMBER() OVER (
          PARTITION BY CardId, StkId
          ORDER BY EventDate DESC, Id DESC
        ) AS rn
      FROM (
        SELECT TOP (${SAFETY_CAP}) Id, CardId, EventDate,
          JSON_VALUE(Dimensions, '$.StkId') AS StkId,
          JSON_VALUE(Measures, '$.DoanhSo') AS DoanhSoText,
          JSON_VALUE(Measures, '$.LoiNhuan') AS LoiNhuanText
        FROM dwh.ReportFacts
        WHERE ${conditions.join(' AND ')}
        ORDER BY EventDate DESC, Id DESC
      ) y
    ) x
    GROUP BY CardId, StkId
    ORDER BY LastEventDate DESC;
  `);
  // safetyCapHit — ĐẾM qua TotalRawRows thay vì result.recordset.length
  // (bản ĐẦU dùng length nhưng khi đó TOP đặt ở truy vấn NGOÀI — bản SỬA
  // này không còn TOP ở ngoài nữa, length giờ LUÔN = số nhóm (CardId,
  // StkId), KHÔNG phản ánh đúng có bị cắt bill thô hay không). TOP
  // (${SAFETY_CAP}) nay đặt lại ở TRUY VẤN TRONG (giới hạn bill thô đưa
  // vào ROW_NUMBER()/GROUP BY, ORDER BY EventDate DESC — CÙNG tinh thần
  // "cắt dữ liệu CŨ trước" như loadTransactionsInRange()) — so sánh số
  // dòng THÔ đã quét (tổng SoBill cộng dồn lại) với SAFETY_CAP để biết
  // có bị cắt không.
  const totalBillsReturned = result.recordset.reduce((sum, r) => sum + (r.SoBill || 0), 0);
  const safetyCapHit = totalBillsReturned >= SAFETY_CAP;
  if (safetyCapHit) {
    console.warn(`⚠️  [customerProfile] loadCardStoreAggregatesInRange đạt trần an toàn ${SAFETY_CAP} dòng (hiếm — xem chú thích hàm) — thu hẹp "Khoảng ngày báo cáo" nếu thiếu dữ liệu.`);
  }

  const stkFilterSet = Array.isArray(stkFilter) && stkFilter.length ? new Set(stkFilter) : null;
  const groups = [];
  for (const dbRow of result.recordset) {
    const stkId = dbRow.StkId || null;
    if (storeScopeStkIds && !storeScopeStkIds.has(stkId)) continue;
    if (stkFilterSet && !stkFilterSet.has(stkId)) continue;
    groups.push({
      cardId: dbRow.CardId,
      stkId,
      soBill: dbRow.SoBill || 0,
      doanhSo: dbRow.DoanhSo || 0,
      loiNhuan: dbRow.LoiNhuan || 0,
      lastEventDate: dbRow.LastEventDate,
      lastId: dbRow.LastId
    });
  }
  groups.__safetyCapHit = safetyCapHit;
  return groups;
}

// loadCardTenure(dwhPool, cardIds, storeScopeStkIds) -> Map<CardId,
// {firstDate, lastDate}> — ALL-TIME (KHÔNG giới hạn theo kỳ báo cáo đang
// xem, và KHÔNG áp dụng bộ lọc "Siêu thị" người dùng tự chọn — stkFilter —
// vì đây là chỉ số TOÀN CỤC của khách hàng, "từ bao giờ tới giờ", không
// phải số liệu riêng theo sheet đang lọc). VẪN BẮT BUỘC lọc theo
// storeScopeStkIds (QUYỀN XEM theo siêu thị, __storeScope) — THIẾU sẽ lộ
// ngày giao dịch đầu/cuối TÍNH TRÊN GIAO DỊCH Ở SIÊU THỊ NGOÀI PHẠM VI
// quyền xem (CÙNG lớp lỗ hổng đã phát hiện/sửa ở loadVoucherUsageByCustId
// phía dưới — StkId KHÔNG persisted thành cột riêng như CardId, lọc qua
// JSON_VALUE ngay trong câu SQL, danh sách STK_ID trong phạm vi luôn nhỏ
// nên KHÔNG ảnh hưởng hiệu năng seek theo cột CardId persisted+index, xem
// dwh/schema.sql). Seek qua cột CardId persisted+index — CHỈ đúng tập
// CardId thuộc các khách hàng đã lọc ra trong kỳ, KHÔNG quét nguyên domain.
async function loadCardTenure(dwhPool, cardIds, storeScopeStkIds) {
  const map = new Map();
  const uniqueIds = [...new Set(cardIds.filter(Boolean))];
  if (!uniqueIds.length) return map;

  for (const batch of chunk(uniqueIds, IN_BATCH_SIZE)) {
    const request = dwhPool.request().input('domain', sql.VarChar(50), TRANSACTION_DOMAIN);
    const placeholders = batch.map((id, i) => { request.input(`card${i}`, sql.NVarChar(100), id); return `@card${i}`; });
    const conditions = ['Domain = @domain', `CardId IN (${placeholders.join(',')})`];
    await addKhoCondition(request, conditions);
    if (storeScopeStkIds) {
      const stkPlaceholders = [...storeScopeStkIds].map((stkId, i) => {
        request.input(`stk${i}`, sql.NVarChar(50), stkId);
        return `@stk${i}`;
      });
      // Set rỗng (storeScopeStkIds.size === 0) -> IN () không hợp lệ, nhưng
      // nơi gọi (customerProfileRunner.js) đã trả rỗng SỚM trước khi tới
      // đây nếu scopeStkIds rỗng — xem resolveStoreScopeStkIds().
      conditions.push(`JSON_VALUE(Dimensions, '$.StkId') IN (${stkPlaceholders.join(',')})`);
    }
    const result = await request.query(`
      SELECT CardId, MIN(EventDate) AS FirstDate, MAX(EventDate) AS LastDate
      FROM dwh.ReportFacts
      WHERE ${conditions.join(' AND ')}
      GROUP BY CardId
    `);
    for (const row of result.recordset) {
      map.set(row.CardId, { firstDate: row.FirstDate, lastDate: row.LastDate });
    }
  }
  return map;
}

// loadVoucherUsageByCustId(dwhPool, from, to, storeScopeStkIds, stkFilter) ->
// Map<CustId, soLan> — đếm số lần dùng voucher TRONG KỲ, tái dùng domain
// `voucher_thu_hoi` ĐÃ CÓ SẴN CustId/StkId trong Dimensions (xem
// lib/voucherThuHoiRunner.js:maKhachHang/stkId). PHẢI lọc storeScopeStkIds +
// stkFilter GIỐNG loadTransactionsInRange() ở trên — THIẾU sẽ lộ số lần
// dùng voucher Ở SIÊU THỊ NGOÀI PHẠM VI quyền xem (CÙNG lớp lỗ hổng đã
// phát hiện/sửa ở báo cáo Voucher, xem chú thích loadTransactionsInRange()).
async function loadVoucherUsageByCustId(dwhPool, from, to, storeScopeStkIds, stkFilter) {
  const map = new Map();
  const request = dwhPool.request().input('domain', sql.VarChar(50), VOUCHER_DOMAIN);
  const conditions = ['Domain = @domain'];
  if (from) { request.input('fromDate', sql.Date, from); conditions.push('EventDate >= @fromDate'); }
  if (to) { request.input('toDate', sql.Date, to); conditions.push('EventDate <= @toDate'); }
  await addKhoCondition(request, conditions);
  const result = await request.query(`
    SELECT Dimensions FROM dwh.ReportFacts WHERE ${conditions.join(' AND ')};
  `);
  const stkFilterSet = Array.isArray(stkFilter) && stkFilter.length ? new Set(stkFilter) : null;
  for (const row of result.recordset) {
    const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
    const custId = dims.CustId;
    if (!custId) continue;
    const stkId = dims.StkId || null;
    if (storeScopeStkIds && !storeScopeStkIds.has(stkId)) continue;
    if (stkFilterSet && !stkFilterSet.has(stkId)) continue;
    map.set(custId, (map.get(custId) || 0) + 1);
  }
  return map;
}

// APP_USAGE_TRUTHY — giá trị thô nào COI LÀ "Có dùng app" (bản 12.34) —
// KHOAN DUNG với nhiều kiểu dữ liệu nguồn khác nhau (người dùng tự đồng bộ,
// không kiểm soát được nguồn ghi "Có"/1/"Y"/true kiểu nào) — ngoài danh
// sách này (vd "Không"/0/"N"/rỗng/null) coi là CHƯA dùng app, KHÔNG báo lỗi.
const APP_USAGE_TRUTHY = new Set(['có', '1', 'true', 'y', 'yes', 'da', 'đã sử dụng']);

// loadAppUsageFlagByCardIds(dwhPool, cardIds) -> Map<CardId, boolean> — xem
// chú thích APP_USAGE_DOMAIN ở trên cho HỢP ĐỒNG cột nguồn. Seek qua CardId
// (EntityCode, UNIQUE theo (SourceSystem,Domain,EntityCode,EventDate) —
// domain này mirror kiểu SNAPSHOT như `the_khach_hang`, 1 dòng/thẻ) — CHỈ
// tra ĐÚNG tập CardId đang cần (mirror lib/customerLookup.js), KHÔNG tải
// nguyên domain.
async function loadAppUsageFlagByCardIds(dwhPool, cardIds) {
  const map = new Map();
  const uniqueIds = [...new Set(cardIds.filter(Boolean))];
  if (!uniqueIds.length) return map;

  for (const batch of chunk(uniqueIds, IN_BATCH_SIZE)) {
    const request = dwhPool.request().input('domain', sql.VarChar(50), APP_USAGE_DOMAIN);
    const placeholders = batch.map((id, i) => { request.input(`card${i}`, sql.NVarChar(100), id); return `@card${i}`; });
    const result = await request.query(`
      SELECT EntityCode, Dimensions
      FROM dwh.ReportFacts
      WHERE Domain = @domain AND EntityCode IN (${placeholders.join(',')})
    `);
    for (const row of result.recordset) {
      const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
      const raw = dims.DaSuDungApp;
      const usesApp = raw != null && APP_USAGE_TRUTHY.has(String(raw).trim().toLowerCase());
      map.set(row.EntityCode, usesApp);
    }
  }
  return map;
}

// loadDeptSalesByCardId(dwhPool, cardIds, from, to, storeScopeStkIds) ->
// Map<CardId, Map<TenNganhHang, doanhSo>> — TRONG KỲ [from,to] (bản
// 12.12, nguồn "Ngành hàng mua nhiều nhất" — domain `khach_hang_nganh_hang`,
// xem "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng theo
// ngành hàng (DSMART16 trung tâm).sql"). Lọc theo CardId IN (...) (cột
// persisted+index, xem dwh/schema.sql) thay vì quét cả domain như
// loadVoucherUsageByCustId() — domain này LỚN HƠN voucher_thu_hoi nhiều
// (1 dòng/thẻ×ngành hàng×siêu thị×ngày, không phải 1 dòng/giao dịch).
//
// BẮT BUỘC lọc storeScopeStkIds (QUYỀN XEM theo siêu thị, __storeScope) —
// domain NÀY CÓ StkId RIÊNG trong Dimensions (khác domain
// `khach_hang_giao_dich` không có cột persisted cho StkId) nên lọc TRỰC
// TIẾP ở JS sau khi đọc Dimensions, CÙNG nguyên tắc "không được lộ dữ
// liệu ngoài phạm vi quyền xem" đã áp dụng cho loadCardTenure()/
// loadVoucherUsageByCustId() ở trên (2 lỗ hổng CÙNG LỚP đã phát hiện/sửa
// qua review độc lập trong phiên làm việc trước). KHÔNG áp dụng
// `stkFilter` (bộ lọc "Siêu thị" người dùng TỰ CHỌN) — "Ngành hàng mua
// nhiều nhất" là đặc điểm chung của khách hàng TRONG KỲ đang xem, không
// phải số liệu CHỈ TÍNH riêng ở đúng siêu thị đang lọc (mirror lý do
// loadCardTenure() cũng không áp stkFilter — CHỈ khác ở việc hàm NÀY vẫn
// giới hạn đúng [from,to] thay vì ALL-TIME, vì đây là số liệu THEO KỲ).
async function loadDeptSalesByCardId(dwhPool, cardIds, from, to, storeScopeStkIds) {
  const map = new Map();
  const uniqueIds = [...new Set(cardIds.filter(Boolean))];
  if (!uniqueIds.length) return map;

  for (const batch of chunk(uniqueIds, IN_BATCH_SIZE)) {
    const request = dwhPool.request().input('domain', sql.VarChar(50), DEPT_DOMAIN);
    const placeholders = batch.map((id, i) => { request.input(`card${i}`, sql.NVarChar(100), id); return `@card${i}`; });
    const conditions = ['Domain = @domain', `CardId IN (${placeholders.join(',')})`];
    if (from) { request.input('fromDate', sql.Date, from); conditions.push('EventDate >= @fromDate'); }
    if (to) { request.input('toDate', sql.Date, to); conditions.push('EventDate <= @toDate'); }
    await addKhoCondition(request, conditions);
    const result = await request.query(`
      SELECT CardId, Dimensions, Measures
      FROM dwh.ReportFacts
      WHERE ${conditions.join(' AND ')}
    `);
    for (const row of result.recordset) {
      const dims = row.Dimensions ? JSON.parse(row.Dimensions) : {};
      const stkId = dims.StkId || null;
      if (storeScopeStkIds && !storeScopeStkIds.has(stkId)) continue;
      const deptName = dims.TenNganhHang;
      if (!deptName) continue;
      const measures = row.Measures ? JSON.parse(row.Measures) : {};
      const doanhSo = measures.DoanhSo || 0;
      let deptMap = map.get(row.CardId);
      if (!deptMap) { deptMap = new Map(); map.set(row.CardId, deptMap); }
      deptMap.set(deptName, (deptMap.get(deptName) || 0) + doanhSo);
    }
  }
  return map;
}

// favoriteDeptFromCards — gộp Map dept->doanhSo của NHIỀU thẻ (1 khách
// hàng) rồi chọn ngành hàng DOANH SỐ CAO NHẤT. Hoà ngang nhau -> chọn tên
// ngành hàng xếp trước theo thứ tự chữ cái (lựa chọn đơn giản nhất, không
// có tiêu chí "đúng hơn" nào khác để phân biệt).
function favoriteDeptFromCards(cardIds, deptSalesMap) {
  const totals = new Map();
  for (const cardId of cardIds) {
    const deptMap = deptSalesMap.get(cardId);
    if (!deptMap) continue;
    for (const [dept, amt] of deptMap) totals.set(dept, (totals.get(dept) || 0) + amt);
  }
  let best = null, bestAmt = -Infinity;
  for (const [dept, amt] of [...totals.entries()].sort((a, b) => a[0].localeCompare(b[0], 'vi'))) {
    if (amt > bestAmt) { bestAmt = amt; best = dept; }
  }
  return best;
}

// aggregateByCustomer — gộp bill (đã lọc theo kỳ) VỀ TỪNG KHÁCH HÀNG
// (CustId — 1 khách hàng có thể có NHIỀU CardId, CỘNG DỒN tất cả). Trả
// Map<CustId, {soBill, doanhSo, cardIds:Set, byStore:Map<StkId,doanhSo>, lastCardId, lastCardDate}>.
// CardId KHÔNG tra được danh tính (customerInfoMap thiếu, vd thẻ mới chưa
// kịp đồng bộ snapshot tuần) -> GOM TẠM theo CHÍNH CardId đó (coi như
// CustId = CardId, TenKhachHang/SoDienThoai = null) — KHÔNG bỏ sót dòng.
// appFlagMap (TUỲ CHỌN, bản 12.35, theo yêu cầu người dùng — thêm cột
// "Kênh" vào sheet "Tổng hợp"/"Hạng - X" + điều kiện lọc "Kênh" cho Hạng)
// — KHÔNG khai -> hành vi CŨ giữ nguyên y hệt (acc.coDungApp luôn false —
// xem loadCustomerSummary() CHỈ truyền tham số này cho "kỳ" (cardGroups),
// KHÔNG cho "kỳ trước" (prevCardGroups, chỉ cần doanhSoKyTruoc, không cần
// phân loại Kênh của kỳ trước)). 1 khách hàng CÓ ÍT NHẤT 1 bill (trong CÓ
// THỂ NHIỀU thẻ) được đánh dấu "Có dùng app" trong kỳ -> coi là "Dùng App"
// (xem classifyKenh() — mirror ĐÚNG quy tắc đã dùng cho sheet "So sánh
// Thẻ/App/Vãng lai", người dùng xác nhận qua AskUserQuestion: "Có ít nhất
// 1 bill qua App trong kỳ -> Dùng App").
//
// cardGroups (bản 12.47, "Hướng 2") — MẢNG GỘP SẴN theo (CardId, StkId) từ
// loadCardStoreAggregatesInRange() (xem chú thích hàm đó) — KHÔNG CÒN
// nhận trực tiếp transactions THÔ theo bill như trước bản 12.47. Mọi phép
// CỘNG (soBill/doanhSo/loiNhuan/byStore) vẫn ĐÚNG tuyệt đối vì tổng của
// tổng từng nhóm = tổng của mọi bill (tính kết hợp của phép cộng); so
// sánh "lastEventDate" của từng nhóm để chọn "Mã thẻ" hiển thị cũng ĐÚNG
// tuyệt đối vì max của hợp các nhóm = max của hợp mọi bill trong các nhóm
// đó — KHÔNG đổi KẾT QUẢ cuối cùng, chỉ đổi SỐ LƯỢNG ứng viên cần so sánh
// (ít hơn rất nhiều, xem loadCardStoreAggregatesInRange()).
function aggregateByCustomer(cardGroups, customerInfoMap, appFlagMap) {
  const byCustId = new Map();
  for (const g of cardGroups) {
    const info = customerInfoMap.get(g.cardId);
    const { custId, tenKhachHang, soDienThoai } = resolveCustomerIdentity(info, g.cardId);
    let acc = byCustId.get(custId);
    if (!acc) {
      acc = {
        custId, cardIds: new Set(), soBill: 0, doanhSo: 0, loiNhuan: 0,
        byStore: new Map(), lastCardId: null, lastCardDate: null, lastId: null,
        tenKhachHang, soDienThoai, coDungApp: false
      };
      byCustId.set(custId, acc);
    }
    acc.cardIds.add(g.cardId);
    acc.soBill += g.soBill;
    acc.doanhSo += g.doanhSo;
    acc.loiNhuan += g.loiNhuan;
    acc.byStore.set(g.stkId, (acc.byStore.get(g.stkId) || 0) + g.doanhSo);
    if (appFlagMap && appFlagMap.get(g.cardId)) acc.coDungApp = true;
    // "Mã thẻ" hiển thị — thẻ có giao dịch GẦN NHẤT trong kỳ (lựa chọn đơn
    // giản nhất khi 1 khách hàng dùng nhiều thẻ, xem chú thích đầu file).
    // SO SÁNH (lastEventDate, lastId) theo thứ tự TỪ ĐIỂN — KHÔNG CHỈ so
    // sánh lastEventDate (SỬA LỖI THẬT phát hiện qua mô phỏng độc lập
    // ngẫu nhiên, 13.600 bill giả lập — xem chú thích LastId ở
    // loadCardStoreAggregatesInRange()): khi 2 THẺ KHÁC NHAU của CÙNG 1
    // khách hàng có bill TRÙNG NGÀY GẦN NHẤT, hành vi CŨ (lặp qua bill
    // thô theo thứ tự "EventDate DESC, Id DESC") chọn thẻ của bill có Id
    // LỚN NHẤT trong số các bill trùng ngày đó — so sánh thêm `lastId`
    // khi `lastEventDate` bằng nhau giữ ĐÚNG kết quả này (tính kết hợp
    // của "max theo thứ tự từ điển": max của hợp các nhóm = max của hợp
    // mọi bill trong các nhóm đó, y hệt lý do sum/max đơn giản ở các
    // field khác phía trên).
    const isNewer = !acc.lastCardDate
      || g.lastEventDate > acc.lastCardDate
      || (g.lastEventDate.getTime() === acc.lastCardDate.getTime() && g.lastId > acc.lastId);
    if (isNewer) {
      acc.lastCardDate = g.lastEventDate;
      acc.lastCardId = g.cardId;
      acc.lastId = g.lastId;
    }
  }
  return byCustId;
}

// loadCustomerSummary — dùng CHUNG cho sheet "Tổng hợp" VÀ mọi sheet
// "Hạng - X" (lọc THÊM theo ngưỡng SAU khi đã có đủ số liệu, xem
// lib/customerProfileRunner.js) — trả mảng 1 dòng/khách hàng.
// customRange (THAM SỐ TUỲ CHỌN, bản 12.46, "So sánh tuỳ chỉnh" — xem
// lib/customComparisonHelper.js) — {from,to} hoặc null/undefined. Khi có
// giá trị, THÊM 1 khối fetch/gộp giao dịch NỮA (độ dài kỳ TỰ DO, không ép
// bằng periods.m1 như "Doanh số kỳ trước" cố định) và trả thêm 2 field
// `doanhSoSoSanh`/`tySoSoSanh` trên mỗi dòng — `null` khi KHÔNG truyền
// customRange (hành vi CŨ giữ nguyên tuyệt đối).
//
// loadCardStoreAggregatesInRange() (bản 12.47, "Hướng 2" — THAY
// loadTransactionsInRange() ở ĐÚNG hàm này, xem chú thích đầy đủ ở hàm
// đó) — CẢ 3 khối fetch (kỳ chính/kỳ trước/kỳ so sánh) đều đã gộp SẴN
// theo (CardId, StkId) ngay trong SQL, không còn kéo về từng bill thô.
async function loadCustomerSummary(from, to, storeScopeStkIds, stkFilter, customRange) {
  const dwhPool = await getPool('DWH');
  const periods = computePeriods(from, to);

  const [cardGroups, prevCardGroups, customCardGroups, diemMapping] = await Promise.all([
    loadCardStoreAggregatesInRange(dwhPool, periods.m.from, periods.m.to, storeScopeStkIds, stkFilter),
    loadCardStoreAggregatesInRange(dwhPool, periods.m1.from, periods.m1.to, storeScopeStkIds, stkFilter),
    customRange ? loadCardStoreAggregatesInRange(dwhPool, customRange.from, customRange.to, storeScopeStkIds, stkFilter) : Promise.resolve([]),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);

  const allCardIds = [...new Set([...cardGroups, ...prevCardGroups, ...customCardGroups].map(g => g.cardId))];
  // appFlagMap (bản 12.35) — CHỈ cần cardIds của KỲ ĐANG XEM (cardGroups),
  // không cần cardIds của kỳ trước (prevCardGroups chỉ dùng tính
  // doanhSoKyTruoc, không có cột "Kênh" riêng) — xem chú thích
  // aggregateByCustomer() ở trên.
  const [customerInfoMap, appFlagMap] = await Promise.all([
    loadCustomerInfoByCardIds(dwhPool, allCardIds),
    loadAppUsageFlagByCardIds(dwhPool, cardGroups.map(g => g.cardId))
  ]);

  const summaryByCust = aggregateByCustomer(cardGroups, customerInfoMap, appFlagMap);
  const prevByCust = aggregateByCustomer(prevCardGroups, customerInfoMap);
  const customByCust = customRange ? aggregateByCustomer(customCardGroups, customerInfoMap) : null;

  const allCustCardIds = [];
  for (const acc of summaryByCust.values()) for (const c of acc.cardIds) allCustCardIds.push(c);
  const [tenureMap, voucherMap, deptSalesMap] = await Promise.all([
    loadCardTenure(dwhPool, allCustCardIds, storeScopeStkIds),
    loadVoucherUsageByCustId(dwhPool, periods.m.from, periods.m.to, storeScopeStkIds, stkFilter),
    loadDeptSalesByCardId(dwhPool, allCustCardIds, periods.m.from, periods.m.to, storeScopeStkIds)
  ]);

  const rows = [];
  for (const acc of summaryByCust.values()) {
    let firstDate = null, lastDate = null;
    for (const cardId of acc.cardIds) {
      const t = tenureMap.get(cardId);
      if (!t) continue;
      if (!firstDate || t.firstDate < firstDate) firstDate = t.firstDate;
      if (!lastDate || t.lastDate > lastDate) lastDate = t.lastDate;
    }
    let mainStoreStkId = null, mainStoreDoanhSo = -Infinity;
    for (const [stkId, doanhSo] of acc.byStore) {
      if (doanhSo > mainStoreDoanhSo) { mainStoreDoanhSo = doanhSo; mainStoreStkId = stkId; }
    }
    const mainStoreInfo = mainStoreStkId ? stkIdLookup.get(mainStoreStkId) : null;
    const prevAcc = prevByCust.get(acc.custId);
    const doanhSoKyTruoc = prevAcc ? prevAcc.doanhSo : 0;
    const customAcc = customByCust ? customByCust.get(acc.custId) : null;
    const doanhSoSoSanh = customByCust ? (customAcc ? customAcc.doanhSo : 0) : null;
    const nganhHangMuaNhieuNhat = favoriteDeptFromCards(acc.cardIds, deptSalesMap);

    rows.push({
      maKhachHang: acc.custId,
      maThe: acc.lastCardId,
      tenKhachHang: acc.tenKhachHang,
      soDienThoai: acc.soDienThoai,
      sieuThiChinh: mainStoreStkId
        ? (mainStoreInfo ? mainStoreInfo.tenSieuThi || `${mainStoreStkId} (chưa khai tên)` : `${mainStoreStkId} (chưa khai tên)`)
        : null,
      soSieuThiDaMua: acc.byStore.size,
      nganhHangMuaNhieuNhat,
      ngayGiaoDichDauTien: formatDateOnly(firstDate),
      ngayGiaoDichGanNhat: formatDateOnly(lastDate),
      soBill: acc.soBill,
      doanhSo: acc.doanhSo,
      loiNhuanTrongKy: acc.loiNhuan,
      tyLeLoiNhuan: pctOrNull(acc.loiNhuan, acc.doanhSo),
      giaTriBillTrungBinh: divOrNull(acc.doanhSo, acc.soBill),
      doanhSoKyTruoc,
      phanTramTangGiam: pctOrNull(acc.doanhSo - doanhSoKyTruoc, doanhSoKyTruoc),
      doanhSoSoSanh,
      tySoSoSanh: customByCust ? pctOrNull(acc.doanhSo - doanhSoSoSanh, doanhSoSoSanh) : null,
      soLanDungVoucher: voucherMap.get(acc.custId) || 0,
      // kenh (bản 12.35) — KHÔNG dùng classifyKenh() thẳng (hàm đó cần
      // 1 CardId cụ thể + có thể trả KENH_VANG_LAI) — ở đây đã CHẮC CHẮN
      // có thẻ (sheet "Tổng hợp"/"Hạng-X" loại bỏ khách vãng lai từ khi tải
      // dữ liệu, requireCardId mặc định true), chỉ còn phân biệt App/Thẻ
      // theo acc.coDungApp đã gộp SẴN qua MỌI cardId của khách hàng này.
      kenh: acc.coDungApp ? KENH_APP : KENH_THE
    });
  }
  // __safetyCapHit — CỘNG DỒN từ CẢ 3 khối fetch (kỳ chính/kỳ trước/kỳ so
  // sánh), vì bất kỳ khối nào chạm trần đều khiến `rows` (tổng hợp theo
  // khách hàng) thiếu dữ liệu đúng nghĩa — xem loadCardStoreAggregatesInRange()
  // (bản 12.47, "Hướng 2" — trần vẫn giữ làm lớp phòng thủ cuối, dù số
  // dòng (CardId,StkId) đã nhỏ hơn rất nhiều so với số bill thô trước đây).
  rows.__safetyCapHit = Boolean(cardGroups.__safetyCapHit || prevCardGroups.__safetyCapHit || customCardGroups.__safetyCapHit);
  return rows;
}

module.exports = {
  TRANSACTION_DOMAIN, VOUCHER_DOMAIN, resolveCustomerIdentity,
  loadTransactionsInRange, loadCardTenure, loadVoucherUsageByCustId,
  loadAppUsageFlagByCardIds, aggregateByCustomer, loadCustomerSummary,
  KENH_VANG_LAI, KENH_APP, KENH_THE, classifyKenh, appendSafetyCapWarning
};
