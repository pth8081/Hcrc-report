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
const { loadDiemStkMapping, buildStkIdLookup } = require('./diemStkMapping');
const { computePeriods, divOrNull, pctOrNull } = require('./pushSaleCore');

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
// SAFETY_CAP (mirror lib/voucherThuHoiRunner.js) — trần an toàn tuyệt đối,
// không phải mức "bình thường" mong đợi.
const SAFETY_CAP = 100000;
const IN_BATCH_SIZE = 400;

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
  // requireCardId=true -> lọc CardId NGAY TRONG SQL (cột CardId đã PERSISTED +
  // có INDEX riêng, xem dwh/schema.sql:IX_ReportFacts_CardId) — SỬA LỖI THẬT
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

  const result = await request.query(`
    SELECT TOP (${SAFETY_CAP}) EntityCode, EventDate, Dimensions, Measures
    FROM dwh.ReportFacts
    WHERE ${conditions.join(' AND ')}
    ORDER BY EventDate DESC, Id DESC;
  `);
  if (result.recordset.length >= SAFETY_CAP) {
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
  return rows;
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
// xem loadCustomerSummary() CHỈ truyền tham số này cho "kỳ" (transactions),
// KHÔNG cho "kỳ trước" (prevTransactions, chỉ cần doanhSoKyTruoc, không cần
// phân loại Kênh của kỳ trước)). 1 khách hàng CÓ ÍT NHẤT 1 bill (trong CÓ
// THỂ NHIỀU thẻ) được đánh dấu "Có dùng app" trong kỳ -> coi là "Dùng App"
// (xem classifyKenh() — mirror ĐÚNG quy tắc đã dùng cho sheet "So sánh
// Thẻ/App/Vãng lai", người dùng xác nhận qua AskUserQuestion: "Có ít nhất
// 1 bill qua App trong kỳ -> Dùng App").
function aggregateByCustomer(transactions, customerInfoMap, appFlagMap) {
  const byCustId = new Map();
  for (const t of transactions) {
    const info = customerInfoMap.get(t.cardId);
    const { custId, tenKhachHang, soDienThoai } = resolveCustomerIdentity(info, t.cardId);
    let acc = byCustId.get(custId);
    if (!acc) {
      acc = {
        custId, cardIds: new Set(), soBill: 0, doanhSo: 0, loiNhuan: 0,
        byStore: new Map(), lastCardId: null, lastCardDate: null,
        tenKhachHang, soDienThoai, coDungApp: false
      };
      byCustId.set(custId, acc);
    }
    acc.cardIds.add(t.cardId);
    acc.soBill += 1;
    acc.doanhSo += t.doanhSo;
    acc.loiNhuan += t.loiNhuan;
    acc.byStore.set(t.stkId, (acc.byStore.get(t.stkId) || 0) + t.doanhSo);
    if (appFlagMap && appFlagMap.get(t.cardId)) acc.coDungApp = true;
    // "Mã thẻ" hiển thị — thẻ có giao dịch GẦN NHẤT trong kỳ (lựa chọn đơn
    // giản nhất khi 1 khách hàng dùng nhiều thẻ, xem chú thích đầu file).
    if (!acc.lastCardDate || t.eventDate > acc.lastCardDate) {
      acc.lastCardDate = t.eventDate;
      acc.lastCardId = t.cardId;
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
async function loadCustomerSummary(from, to, storeScopeStkIds, stkFilter, customRange) {
  const dwhPool = await getPool('DWH');
  const periods = computePeriods(from, to);

  const [transactions, prevTransactions, customTransactions, diemMapping] = await Promise.all([
    loadTransactionsInRange(dwhPool, periods.m.from, periods.m.to, storeScopeStkIds, stkFilter),
    loadTransactionsInRange(dwhPool, periods.m1.from, periods.m1.to, storeScopeStkIds, stkFilter),
    customRange ? loadTransactionsInRange(dwhPool, customRange.from, customRange.to, storeScopeStkIds, stkFilter) : Promise.resolve([]),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);

  const allCardIds = [...new Set([...transactions, ...prevTransactions, ...customTransactions].map(t => t.cardId))];
  // appFlagMap (bản 12.35) — CHỈ cần cardIds của KỲ ĐANG XEM (transactions),
  // không cần cardIds của kỳ trước (prevTransactions chỉ dùng tính
  // doanhSoKyTruoc, không có cột "Kênh" riêng) — xem chú thích
  // aggregateByCustomer() ở trên.
  const [customerInfoMap, appFlagMap] = await Promise.all([
    loadCustomerInfoByCardIds(dwhPool, allCardIds),
    loadAppUsageFlagByCardIds(dwhPool, transactions.map(t => t.cardId).filter(Boolean))
  ]);

  const summaryByCust = aggregateByCustomer(transactions, customerInfoMap, appFlagMap);
  const prevByCust = aggregateByCustomer(prevTransactions, customerInfoMap);
  const customByCust = customRange ? aggregateByCustomer(customTransactions, customerInfoMap) : null;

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
  return rows;
}

module.exports = {
  TRANSACTION_DOMAIN, VOUCHER_DOMAIN, resolveCustomerIdentity,
  loadTransactionsInRange, loadCardTenure, loadVoucherUsageByCustId,
  loadAppUsageFlagByCardIds, aggregateByCustomer, loadCustomerSummary,
  KENH_VANG_LAI, KENH_APP, KENH_THE, classifyKenh
};
