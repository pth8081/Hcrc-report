// lib/customerProfileCore.js — Lõi dùng CHUNG cho 3 loại sheet của "Báo cáo
// chân dung khách hàng" (bản 12.8, theo yêu cầu người dùng, menu "Báo cáo
// MKT") — đọc domain `khach_hang_giao_dich` (dwh.ReportFacts, xem "deploy/
// VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16
// trung tâm).sql"), gắn danh tính khách hàng qua lib/customerLookup.js
// (domain RIÊNG `the_khach_hang`, KHÔNG JOIN trực tiếp CRD_INFO/CUSTOMER
// lúc chạy báo cáo — xem chú thích đầy đủ ở customerLookup.js).
//
// "Ngành hàng ưu tiên" (favorite department, bản 12.12) — ĐÃ LÀM, xem
// loadDeptSales()/favoriteDeptFromCards() bên dưới + domain MỚI `khach_hang_nganh_hang`
// (VIEW riêng "Khách hàng theo ngành hàng", khác hẳn domain
// `khach_hang_giao_dich` ở trên — bảng đó CHỈ có 1 dòng/bill, không có
// SKU_ID/ngành hàng).
//
const { sql, getPool } = require('../db');
const { toCustomerInfoMap } = require('./customerLookup');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');
const { loadDiemStkMapping, buildStkIdLookup, loadKhoStkIds, khoExclusionSql } = require('./diemStkMapping');
const { computePeriods, pctOrNull } = require('./pushSaleCore');

// Kho không tính (quy tắc A1): mọi truy vấn có siêu thị trong file này đều qua hàm này.
async function addKhoCondition(request, conditions) {
  const sqlText = khoExclusionSql(request, "JSON_VALUE(Dimensions, '$.StkId')", await loadKhoStkIds());
  if (sqlText) conditions.push(sqlText);
}

const TRANSACTION_DOMAIN = 'khach_hang_giao_dich';
const VOUCHER_DOMAIN = 'voucher_thu_hoi';
const DEPT_DOMAIN = 'khach_hang_nganh_hang';
const CUSTOMER_DOMAIN = 'the_khach_hang';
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

// ---- Tải bill (viết lại ở bản 14.95) ----
// 1 tháng có hơn 250.000 bill. Cách cũ kéo từng bill về Node, cắt ở 200.000 dòng, rồi tra tên khách theo từng nhóm 400 thẻ, hàng trăm câu lệnh
// lần lượt, nên vừa thiếu số vừa quá giờ ("Failed to fetch"). Cách mới: lọc, cộng, ghép tên ngay trong SQL, mỗi sheet 1 tới 2 lượt gọi.
// Không dùng OPENJSON: HCRC_DWH production ở mức tương thích cũ.
const HEAVY_POOL = { requestTimeoutMs: 9 * 60 * 1000, poolMax: 4 }; // thấp hơn 10 phút của route, để báo lỗi rõ thay vì đứt kết nối
const heavyPool = () => getPool('DWH', HEAVY_POOL);
// Số bill = bill bán trừ bill trả hàng (bản 14.97, người dùng chốt 25/12/2026), giống báo cáo kinh doanh, khách hàng theo tuần. Mỗi dòng nguồn là 1 bill; bill trả hàng
// (mã 222) có doanh số âm.
const BILL_COUNT = 'SUM(CASE WHEN DoanhSo < 0 THEN -1 ELSE 1 END)';
// Excel tối đa 1.048.576 dòng 1 sheet.
const BILL_EXPORT_CAP = 1000000;
const STK_ID = "JSON_VALUE(Dimensions, '$.StkId')";
const money = (field) => `ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.${field}') AS DECIMAL(18,4)), 0)`;
const HAS_CARD = "CardId IS NOT NULL AND CardId <> ''";

// scope = { from, to, storeScopeStkIds, stkFilter }. storeScopeStkIds là quyền xem theo siêu thị, BẮT BUỘC áp dụng ở mọi truy vấn. Trả chuỗi điều kiện SQL.
// Bill của tháng đã đóng có 2 dòng (job Live và job Lịch sử) mà hàm này không bỏ bớt: chỉ dùng thẳng cho truy vấn không cộng, không đếm (danh sách thẻ, ngày
// mua đầu và cuối), còn lại đi qua factsInto().
function periodConditions(request, domain, { from, to }, prefix) {
  const conditions = [`Domain = @${prefix}domain`];
  request.input(`${prefix}domain`, sql.VarChar(50), domain);
  if (from) { request.input(`${prefix}from`, sql.Date, from); conditions.push(`EventDate >= @${prefix}from`); }
  if (to) { request.input(`${prefix}to`, sql.Date, to); conditions.push(`EventDate <= @${prefix}to`); }
  return conditions;
}
async function storeConditions(request, { storeScopeStkIds, stkFilter }, prefix) {
  const conditions = [];
  const kho = khoExclusionSql(request, STK_ID, await loadKhoStkIds(), `${prefix}kho`);
  if (kho) conditions.push(kho);
  const chosen = Array.isArray(stkFilter) && stkFilter.length ? stkFilter : null;
  const stores = storeScopeStkIds ? [...storeScopeStkIds].filter(s => !chosen || chosen.includes(s)) : chosen;
  if (stores && !stores.length) conditions.push('1 = 0');
  else if (stores) {
    conditions.push(`${STK_ID} IN (${stores.map((stk, i) => {
      request.input(`${prefix}stk${i}`, sql.NVarChar(50), stk);
      return `@${prefix}stk${i}`;
    }).join(',')})`);
  }
  return conditions;
}
async function factConditions(request, domain, scope, prefix = '') {
  return [...periodConditions(request, domain, scope, prefix), ...await storeConditions(request, scope, prefix)].join(' AND ');
}

// factsInto — câu lệnh chép các bill trong phạm vi scope vào bảng tạm `table`, chỉ các cột cần (`columns`), mỗi bill 1 dòng là dòng đồng bộ sau cùng. Mọi phép
// cộng, đếm làm trên bảng tạm: kho dữ liệu chỉ đọc 1 lần và SQL Server biết đúng số dòng (bản 15.5). Trước đó dùng NOT EXISTS và cộng thẳng trên kho dữ liệu:
// thống kê của bảng chưa kịp cập nhật (bill mới dồn về cuối tháng) thì SQL Server tưởng chỉ có vài dòng, dò lại cả tháng cho từng bill, chạy hàng phút.
// Chọn dòng TRƯỚC khi lọc siêu thị, thẻ, tiền (`where`): dòng cũ không được hiện lại chỉ vì dòng mới không thoả bộ lọc. FORCESEEK để không quét cả bảng.
// RECOMPILE: lượt trước xem 1 ngày thì không dùng lại cách chạy đó cho lượt xem cả tháng.
async function factsInto(request, table, domain, scope, columns, { where = [], prefix = '' } = {}) {
  const conditions = ['Rn = 1', ...await storeConditions(request, scope, prefix), ...where];
  return `SELECT ${columns} INTO ${table} FROM (
      SELECT Id, EntityCode, EventDate, CardId, Dimensions, Measures, ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS Rn
      FROM dwh.ReportFacts WITH (FORCESEEK) WHERE ${periodConditions(request, domain, scope, prefix).join(' AND ')}
    ) newest WHERE ${conditions.join(' AND ')} OPTION (RECOMPILE);`;
}

const customerInfoSql = (cards) => `
  SELECT f.EntityCode, f.Dimensions FROM ${cards} c JOIN dwh.ReportFacts f ON f.Domain = '${CUSTOMER_DOMAIN}' AND f.EntityCode = c.CardId;`;
const appUsageSql = (cards) => `
  SELECT f.EntityCode, f.Dimensions FROM ${cards} c JOIN dwh.ReportFacts f ON f.Domain = '${APP_USAGE_DOMAIN}' AND f.EntityCode = c.CardId;`;

// loadBills — từng bill, mới nhất trước, kèm danh tính khách và cờ dùng App. page = { offset, limit } khi xem trên web: chỉ lấy đúng các dòng đang hiện,
// `total` là tổng số bill. Không truyền page (xuất file) thì lấy đủ, tới BILL_EXPORT_CAP. walkInOnly: chỉ bill khách vãng lai, lọc thêm theo doanh số.
async function loadBills(scope, { page, walkInOnly = false, doanhSoMin = null, doanhSoMax = null } = {}) {
  const request = (await heavyPool()).request();
  const where = [];
  if (walkInOnly) where.push("(CardId IS NULL OR CardId = '')");
  if (doanhSoMin !== null) { request.input('min', sql.Decimal(18, 4), doanhSoMin); where.push(`${money('DoanhSo')} >= @min`); }
  if (doanhSoMax !== null) { request.input('max', sql.Decimal(18, 4), doanhSoMax); where.push(`${money('DoanhSo')} <= @max`); }
  request.input('offset', sql.Int, page ? page.offset : 0).input('limit', sql.Int, page ? page.limit : BILL_EXPORT_CAP);
  // #a giữ mọi bill đúng bộ lọc: vừa đếm tổng vừa lấy trang từ đây.
  const result = await request.query(`
    SET NOCOUNT ON;
    ${await factsInto(request, '#a', TRANSACTION_DOMAIN, scope, 'Id, EventDate', { where })}
    SELECT Id, EventDate INTO #id FROM #a ORDER BY EventDate DESC, Id DESC OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY;
    SELECT f.Id, f.EntityCode, f.EventDate, f.CardId, JSON_VALUE(f.Dimensions, '$.StkId') AS StkId,
           JSON_VALUE(f.Measures, '$.DoanhSo') AS DoanhSo, JSON_VALUE(f.Measures, '$.LoiNhuan') AS LoiNhuan
    INTO #b FROM #id i JOIN dwh.ReportFacts f ON f.Id = i.Id;
    SELECT COUNT(*) AS Total FROM #a;
    SELECT EntityCode, EventDate, CardId, StkId, DoanhSo, LoiNhuan FROM #b ORDER BY EventDate DESC, Id DESC;
    SELECT DISTINCT CardId INTO #c FROM #b WHERE ${HAS_CARD};
    ${customerInfoSql('#c')}
    ${appUsageSql('#c')}
  `);
  const [count, rows, infoRows, appRows] = result.recordsets;
  return {
    total: count[0].Total,
    bills: rows.map(r => ({
      transNum: r.EntityCode, eventDate: r.EventDate, cardId: r.CardId || null, stkId: r.StkId || null,
      doanhSo: Number(r.DoanhSo) || 0, loiNhuan: Number(r.LoiNhuan) || 0
    })),
    customerInfoMap: toCustomerInfoMap(infoRows),
    appFlagMap: toAppFlagMap(appRows)
  };
}

// loadWeeklyCardTotals — sheet "So sánh Thẻ/App/Vãng lai": cộng sẵn theo (tuần, thẻ), khách vãng lai gộp 1 dòng mỗi tuần (cardId = null).
async function loadWeeklyCardTotals(scope) {
  const request = (await heavyPool()).request();
  // 01/01/1900 là thứ 2.
  const { recordsets: [rows, appRows] } = await request.query(`
    SET NOCOUNT ON;
    ${await factsInto(request, '#f', TRANSACTION_DOMAIN, scope, `DATEDIFF(DAY, '19000101', EventDate) / 7 AS Tuan, NULLIF(CardId, '') AS CardId, ${money('DoanhSo')} AS DoanhSo`)}
    SELECT Tuan, CardId, ${BILL_COUNT} AS SoBill, SUM(DoanhSo) AS DoanhSo INTO #w FROM #f GROUP BY Tuan, CardId;
    SELECT DATEADD(DAY, Tuan * 7, CAST('19000101' AS DATE)) AS Monday, CardId, SoBill, DoanhSo FROM #w;
    SELECT DISTINCT CardId INTO #c FROM #w WHERE CardId IS NOT NULL;
    ${appUsageSql('#c')}
  `);
  return {
    rows: rows.map(r => ({ monday: r.Monday, cardId: r.CardId, soBill: r.SoBill, doanhSo: r.DoanhSo })),
    appFlagMap: toAppFlagMap(appRows)
  };
}

// loadVoucherUsageByCustId(dwhPool, from, to, storeScopeStkIds, stkFilter) ->
// Map<CustId, soLan> — đếm số lần dùng voucher TRONG KỲ, tái dùng domain
// `voucher_thu_hoi` ĐÃ CÓ SẴN CustId/StkId trong Dimensions (xem
// lib/voucherThuHoiRunner.js:maKhachHang/stkId). PHẢI lọc storeScopeStkIds +
// stkFilter GIỐNG factConditions() ở trên — THIẾU sẽ lộ số lần
// dùng voucher Ở SIÊU THỊ NGOÀI PHẠM VI quyền xem (CÙNG lớp lỗ hổng đã
// phát hiện/sửa ở báo cáo Voucher).
async function loadVoucherUsageByCustId(dwhPool, from, to, storeScopeStkIds, stkFilter) {
  const map = new Map();
  const request = dwhPool.request().input('domain', sql.VarChar(50), VOUCHER_DOMAIN);
  const conditions = ['Domain = @domain'];
  if (from) { request.input('fromDate', sql.Date, from); conditions.push('EventDate >= @fromDate'); }
  if (to) { request.input('toDate', sql.Date, to); conditions.push('EventDate <= @toDate'); }
  await addKhoCondition(request, conditions);
  const result = await request.query(`
    SELECT EntityCode, EventDate, SyncedAt, Dimensions FROM dwh.ReportFacts WHERE ${conditions.join(' AND ')};
  `);
  const stkFilterSet = Array.isArray(stkFilter) && stkFilter.length ? new Set(stkFilter) : null;
  for (const row of dedupeRowsByEntityDate(result.recordset)) {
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

function toAppFlagMap(rows, map = new Map()) {
  for (const row of rows) {
    const raw = row.Dimensions ? JSON.parse(row.Dimensions).DaSuDungApp : null;
    map.set(row.EntityCode, raw != null && APP_USAGE_TRUTHY.has(String(raw).trim().toLowerCase()));
  }
  return map;
}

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
    toAppFlagMap(result.recordset, map);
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

// aggregateByCustomer — gộp các dòng (thẻ, siêu thị) về TỪNG KHÁCH HÀNG (1 khách có thể có nhiều thẻ, cộng dồn tất cả). Thẻ không tra được danh tính
// (thẻ mới chưa kịp đồng bộ) thì coi chính mã thẻ là mã khách, không bỏ sót. Khách có ít nhất 1 thẻ dùng app thì là "Dùng App" (người dùng chốt, bản 12.35).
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
    // "Mã thẻ" hiển thị là thẻ có bill gần nhất trong kỳ; trùng ngày thì lấy bill có Id lớn hơn.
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

// loadCustomerBase — sheet "Tổng hợp" và mọi sheet "Hạng - X": 1 phần tử/khách có mua trong kỳ, đủ doanh số, số bill, kênh để lọc theo hạng, xếp theo
// bill gần nhất. customRange (tuỳ chọn, bản 12.46) = { from, to } kỳ so sánh tự chọn. Phần còn lại của dòng (ngày đầu tiên, ngành hàng, voucher) tốn nhiều
// truy vấn nên tách sang buildCustomerRows(), chỉ gọi cho các khách thật sự hiện ra.
async function loadCustomerBase({ from, to, storeScopeStkIds, stkFilter, customRange }) {
  const request = (await heavyPool()).request();
  const range = (period) => ({ ...period, storeScopeStkIds, stkFilter });
  const cardFacts = (table, period, columns, prefix) => factsInto(request, table, TRANSACTION_DOMAIN, range(period), columns, { where: [HAS_CARD], prefix });
  // Kỳ không có (không chọn kỳ so sánh): bảng tạm rỗng.
  const totalsByCard = async (period, table, prefix) => (period ? `
    ${await cardFacts(`${table}f`, period, `CardId, ${money('DoanhSo')} AS DoanhSo`, prefix)}
    SELECT CardId, SUM(DoanhSo) AS DoanhSo INTO ${table} FROM ${table}f GROUP BY CardId;`
    : `SELECT CardId, CAST(0 AS DECIMAL(38, 4)) AS DoanhSo INTO ${table} FROM dwh.ReportFacts WHERE 1 = 0;`);
  const { recordsets: [groups, prevTotals, customTotals, infoRows, appRows] } = await request.query(`
    SET NOCOUNT ON;
    ${await cardFacts('#f', { from, to }, `Id, CardId, EventDate, ${STK_ID} AS StkId, ${money('DoanhSo')} AS DoanhSo, ${money('LoiNhuan')} AS LoiNhuan`)}
    SELECT CardId, StkId, ${BILL_COUNT} AS SoBill, SUM(DoanhSo) AS DoanhSo, SUM(LoiNhuan) AS LoiNhuan,
           MAX(CASE WHEN rn = 1 THEN EventDate END) AS LastEventDate, MAX(CASE WHEN rn = 1 THEN Id END) AS LastId
    INTO #g
    FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY CardId, StkId ORDER BY EventDate DESC, Id DESC) AS rn FROM #f) x
    GROUP BY CardId, StkId;
    ${await totalsByCard(computePeriods(from, to).m1, '#p', 'p_')}
    ${await totalsByCard(customRange, '#q', 'q_')}
    SELECT DISTINCT CardId INTO #m FROM #g;
    SELECT CardId INTO #c FROM (SELECT CardId FROM #m UNION SELECT CardId FROM #p UNION SELECT CardId FROM #q) x;
    SELECT * FROM #g ORDER BY LastEventDate DESC, LastId DESC;
    SELECT * FROM #p;
    SELECT * FROM #q;
    ${customerInfoSql('#c')}
    ${appUsageSql('#m')}
  `);
  const infoMap = toCustomerInfoMap(infoRows);
  const sumByCustomer = (rows) => {
    const map = new Map();
    for (const r of rows) {
      const { custId } = resolveCustomerIdentity(infoMap.get(r.CardId), r.CardId);
      map.set(custId, (map.get(custId) || 0) + r.DoanhSo);
    }
    return map;
  };
  const prevByCust = sumByCustomer(prevTotals), customByCust = customRange ? sumByCustomer(customTotals) : null;
  const customers = [...aggregateByCustomer(groups.map(g => ({
    cardId: g.CardId, stkId: g.StkId || null, soBill: g.SoBill, doanhSo: g.DoanhSo, loiNhuan: g.LoiNhuan, lastEventDate: g.LastEventDate, lastId: Number(g.LastId)
  })), infoMap, toAppFlagMap(appRows)).values()];
  for (const c of customers) {
    c.kenh = c.coDungApp ? KENH_APP : KENH_THE; // sheet này không có khách vãng lai
    c.doanhSoKyTruoc = prevByCust.get(c.custId) || 0;
    c.doanhSoSoSanh = customByCust ? customByCust.get(c.custId) || 0 : null;
  }
  return customers;
}

// Bảng tạm #c gồm các thẻ cần tính. Ít thẻ (xem trên web) thì đưa thẳng danh sách, nhiều thẻ (xuất file) thì lấy mọi thẻ có mua trong kỳ. Phải qua bảng tạm:
// viết CardId IN (400 tham số) thì SQL Server có lúc quét cả domain.
const MAX_LISTED_CARDS = 1000; // SQL Server nhận tối đa 1000 dòng 1 lần VALUES
async function cardTableSql(request, scope, cardIds) {
  if (!cardIds) return `SELECT DISTINCT CardId INTO #c FROM dwh.ReportFacts WHERE ${await factConditions(request, TRANSACTION_DOMAIN, scope)} AND ${HAS_CARD};`;
  const values = cardIds.map((id, i) => { request.input(`card${i}`, sql.NVarChar(100), id); return `(@card${i})`; });
  return `SELECT DISTINCT CardId INTO #c FROM (VALUES ${values.join(',')}) v(CardId);`;
}

// Ngày giao dịch đầu tiên, gần nhất của từng thẻ: mọi thời gian, không theo bộ lọc siêu thị, nhưng vẫn theo quyền xem. Mã siêu thị nằm trong JSON nên đọc cho
// từng bill từ trước tới nay rất lâu: tìm bill đầu và bill cuối bằng index trước, chỉ thẻ nào 2 bill đó ở Kho hoặc ngoài quyền xem mới phải dò hết.
async function loadCardTenure(scope, cardIds) {
  const request = (await heavyPool()).request();
  const cardTable = await cardTableSql(request, scope, cardIds);
  const allowed = await factConditions(request, TRANSACTION_DOMAIN, { storeScopeStkIds: scope.storeScopeStkIds }, 't_');
  const result = await request.query(`
    SET NOCOUNT ON;
    ${cardTable}
    SELECT CardId, Id INTO #t FROM (
      SELECT f.CardId, f.Id, ROW_NUMBER() OVER (PARTITION BY f.CardId ORDER BY f.EventDate, f.Id) AS a,
             ROW_NUMBER() OVER (PARTITION BY f.CardId ORDER BY f.EventDate DESC, f.Id DESC) AS d
      FROM dwh.ReportFacts f JOIN #c c ON c.CardId = f.CardId WHERE f.Domain = @t_domain
    ) x WHERE a = 1 OR d = 1;
    SELECT t.CardId, MIN(f.EventDate) AS FirstDate, MAX(f.EventDate) AS LastDate, MIN(CASE WHEN ${allowed} THEN 1 ELSE 0 END) AS Ok
    INTO #r FROM #t t JOIN dwh.ReportFacts f ON f.Id = t.Id GROUP BY t.CardId;
    SELECT CardId, FirstDate, LastDate FROM #r WHERE Ok = 1
    UNION ALL
    SELECT f.CardId, MIN(f.EventDate), MAX(f.EventDate)
    FROM dwh.ReportFacts f JOIN #r r ON r.CardId = f.CardId AND r.Ok = 0 WHERE ${allowed} GROUP BY f.CardId;
  `);
  return new Map(result.recordset.map(r => [r.CardId, { firstDate: r.FirstDate, lastDate: r.LastDate }]));
}

// Doanh số theo (thẻ, ngành hàng) trong kỳ, nguồn của cột "Ngành hàng mua nhiều nhất". Theo quyền xem, không theo bộ lọc siêu thị: đây là đặc điểm chung của
// khách trong kỳ.
async function loadDeptSales(scope, cardIds) {
  const request = (await heavyPool()).request();
  const cardTable = await cardTableSql(request, scope, cardIds);
  const result = await request.query(`
    SET NOCOUNT ON;
    ${cardTable}
    ${await factsInto(request, '#d', DEPT_DOMAIN, { ...scope, stkFilter: null }, `CardId, JSON_VALUE(Dimensions, '$.TenNganhHang') AS TenNganhHang, ${money('DoanhSo')} AS DoanhSo`, { where: [HAS_CARD], prefix: 'd_' })}
    SELECT d.CardId, d.TenNganhHang, SUM(d.DoanhSo) AS DoanhSo
    FROM #d d JOIN #c c ON c.CardId = d.CardId WHERE d.TenNganhHang <> '' GROUP BY d.CardId, d.TenNganhHang;
  `);
  const map = new Map();
  for (const r of result.recordset) {
    if (!map.has(r.CardId)) map.set(r.CardId, new Map());
    map.get(r.CardId).set(r.TenNganhHang, r.DoanhSo);
  }
  return map;
}

// buildCustomerRows — dòng báo cáo của các khách trong `customers` (kết quả loadCustomerBase(), đã lọc và cắt). cached(key, loader): dùng chung kết quả giữa
// các sheet khi xuất gộp.
async function buildCustomerRows(customers, { from, to, storeScopeStkIds, stkFilter }, cached = (key, loader) => loader()) {
  if (!customers.length) return [];
  const dwhPool = await getPool('DWH');
  const scope = { from, to, storeScopeStkIds, stkFilter };
  const cardIds = customers.flatMap(c => [...c.cardIds]);
  const listed = cardIds.length <= MAX_LISTED_CARDS;
  const [tenureMap, deptSalesMap, voucherMap, diemMapping] = await Promise.all([
    listed ? loadCardTenure(scope, cardIds) : cached('tenure', () => loadCardTenure(scope)),
    listed ? loadDeptSales(scope, cardIds) : cached('dept', () => loadDeptSales(scope)),
    cached('voucher', () => loadVoucherUsageByCustId(dwhPool, from, to, storeScopeStkIds, stkFilter)),
    loadDiemStkMapping()
  ]);
  const stkIdLookup = buildStkIdLookup(diemMapping);

  return customers.map(acc => {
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
    return {
      maKhachHang: acc.custId,
      maThe: acc.lastCardId,
      tenKhachHang: acc.tenKhachHang,
      soDienThoai: acc.soDienThoai,
      sieuThiChinh: mainStoreStkId ? (mainStoreInfo && mainStoreInfo.tenSieuThi) || `${mainStoreStkId} (chưa khai tên)` : null,
      soSieuThiDaMua: acc.byStore.size,
      nganhHangMuaNhieuNhat: favoriteDeptFromCards(acc.cardIds, deptSalesMap),
      ngayGiaoDichDauTien: formatDateOnly(firstDate),
      ngayGiaoDichGanNhat: formatDateOnly(lastDate),
      soBill: acc.soBill,
      doanhSo: acc.doanhSo,
      loiNhuanTrongKy: acc.loiNhuan,
      tyLeLoiNhuan: pctOrNull(acc.loiNhuan, acc.doanhSo),
      giaTriBillTrungBinh: acc.soBill > 0 ? acc.doanhSo / acc.soBill : null, // trả hàng nhiều bằng hoặc hơn mua thì không có bill trung bình
      doanhSoKyTruoc: acc.doanhSoKyTruoc,
      phanTramTangGiam: pctOrNull(acc.doanhSo - acc.doanhSoKyTruoc, acc.doanhSoKyTruoc),
      doanhSoSoSanh: acc.doanhSoSoSanh,
      tySoSoSanh: acc.doanhSoSoSanh === null ? null : pctOrNull(acc.doanhSo - acc.doanhSoSoSanh, acc.doanhSoSoSanh),
      soLanDungVoucher: voucherMap.get(acc.custId) || 0,
      kenh: acc.kenh
    };
  });
}

module.exports = {
  TRANSACTION_DOMAIN, resolveCustomerIdentity, BILL_EXPORT_CAP, loadBills, loadWeeklyCardTotals, loadCustomerBase, buildCustomerRows,
  loadAppUsageFlagByCardIds, KENH_VANG_LAI, KENH_APP, KENH_THE, classifyKenh
};
