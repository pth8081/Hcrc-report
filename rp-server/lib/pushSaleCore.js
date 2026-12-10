// lib/pushSaleCore.js — Lõi dùng CHUNG cho 2 sheet của "Báo cáo Push Sale"
// (bản 12.4, theo yêu cầu người dùng, menu "Báo cáo Mua hàng") — ghép "chỉ
// tiêu" của 1 chiến dịch Push Sale (dwh.PushSaleCampaigns/PushSaleCampaignSkus
// — admin tự upload, xem etl/lib/pushSaleImport.js) VỚI số liệu THỰC TẾ đọc
// từ domain ĐÃ CÓ SẴN `doanhthu_sku_nganhhang` (xem "bc-doanh-thu-sku-nganhhang.md").
//
// KHÁC lib/brgWeeklyPostCore.js ở 2 điểm:
//   1. CHAIN-WIDE là chế độ MẶC ĐỊNH (không lọc siêu thị) — nhưng từ bản
//      12.23 (theo yêu cầu nghiệp vụ mua hàng) hỗ trợ TUỲ CHỌN lọc theo 1/
//      nhiều siêu thị cụ thể, xem storeFilter ở loadPushSaleData() bên
//      dưới — KHÁC HẲN BRG Weekly Post (phân bổ CHIA NHỎ theo trọng số
//      siêu thị), ở đây là LỌC CHỌN (không chia nhỏ).
//   2. Khoảng ngày KHÔNG cố định ở campaign (không có StartDate/EndDate) —
//      nhận TRỰC TIẾP [from, to] của kỳ "M" từ bộ lọc báo cáo, rồi TỰ TÍNH
//      M-1 (kỳ liền trước, CÙNG số ngày) và N-1 (đúng khoảng ngày này của
//      NĂM TRƯỚC) — xem computePeriods().
//
// "Ngành hàng" KHÔNG nhập tay (khác dwh.PromoCampaignSkus.DeptName) — suy ra
// từ dimension TenNganhHang của domain `doanhthu_sku_nganhhang` (theo yêu
// cầu người dùng: "nhập theo từng mã hàng, hệ thống tự cộng dồn lên Ngành
// hàng") — xem fetchActuals() bên dưới.
//
// storeFilter (bản 12.23) — mảng Mã Điểm người dùng chọn ở bộ lọc "Siêu
// thị" (rỗng/undefined = không lọc = cả chuỗi, hành vi cũ KHÔNG đổi). Mỗi
// dòng dwh.PushSaleCampaignSkus có 1 cột MaDiem = 1 Mã Điểm cụ thể HOẶC
// sentinel 'ALL' (= chỉ tiêu CẢ CHUỖI cho mã hàng đó — xem etl/lib/
// pushSaleImport.js). Khi CÓ storeFilter:
//   - Mã hàng kiểu 'ALL' (chỉ tiêu cả chuỗi, KHÔNG chia nhỏ được theo siêu
//     thị cụ thể nào — xác nhận với người dùng qua AskUserQuestion, bản
//     12.23): Kế hoạch/Tổng đầu tư/Đầu tư NCC (và mọi %/GAP suy từ đó) ->
//     NULL (hiện trống trên web/Excel/PDF, KHÔNG phải 0 — xem
//     lib/reportCellFormat.js:formatCellText()/rp-user/src/lib/formatCell.js,
//     cả 2 coi null = "không có dữ liệu", 0 = giá trị thật). Thực đạt M/
//     M-1/Y-1 VẪN hiện số THẬT của (các) siêu thị đã chọn (STK_ID đã có
//     sẵn trong Dimensions của domain, lọc qua cột computed StkId —
//     dwh/schema.sql).
//   - Mã hàng kiểu siêu thị cụ thể: CHỈ gồm (và cộng dồn Kế hoạch của) các
//     dòng có MaDiem nằm TRONG storeFilter — mã hàng nào KHÔNG CÓ dòng nào
//     khớp storeFilter bị LOẠI HẲN khỏi kết quả (không áp dụng cho các
//     siêu thị đang xem). Thực đạt lọc theo ĐÚNG giao của storeFilter với
//     các Mã Điểm mã hàng đó thật sự áp dụng (không lấy rộng hơn storeFilter
//     nếu mã hàng chỉ áp dụng cho 1 phần các siêu thị đang xem).
const { sql, getPool } = require('../db');
const { resolveStoreScopeStkIds } = require('./diemStkMapping');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const ALL_STORES_SENTINEL = 'ALL';

// SKU_BATCH_SIZE (mirror lib/brgWeeklyPostCore.js — SỬA LỖI HIỆU NĂNG THẬT
// bản 11.38, xem chú thích đầy đủ ở đó: tránh hàng nghìn tham số/câu lệnh
// khiến SQL Server biên dịch chậm).
const SKU_BATCH_SIZE = 400;

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function divOrNull(numerator, denominator) {
  if (!denominator) return null;
  return numerator / denominator;
}

// pctOrNull (bản 12.12, SỬA LỖI THẬT phát hiện qua review độc lập — cột
// `format: 'percent'` trên TOÀN HỆ THỐNG (xem lib/reportCellFormat.js:
// formatCellText()) BẮT BUỘC giá trị đã tự nhân 100 sẵn (vd 87.3 cho
// "87.3%") — web/PDF CHỈ thêm dấu "%" khi hiển thị, numFmt Excel cũng
// CHỈ ghép literal "%" (KHÔNG tự nhân 100 như numFmt phần trăm chuẩn của
// Excel). divOrNull() ở trên trả về TỶ LỆ THÔ (vd 0.371 cho 37.1%) — mọi
// cột `format: 'percent'` TỪNG dùng divOrNull() trực tiếp (pushSaleRunner.js
// bản 12.4, customerProfileRunner.js bản 12.8/12.12) ĐÃ hiện SAI trên
// production (vd 37.1% hiện thành "0%" do Math.round(0.371) = 0) — xem
// mirror đúng pctOrNull() đã có sẵn ở lib/nganhHangBrgRunner.js (tiền lệ
// ĐÚNG, chỉ không export dùng chung được). CHỈ dùng hàm NÀY cho cột khai
// `format: 'percent'` — cột tỷ lệ KHÔNG phải % (vd AOV = Doanh số/Số bill,
// đơn vị tiền) VẪN dùng divOrNull() thô như cũ, KHÔNG đổi.
function pctOrNull(numerator, denominator) {
  const ratio = divOrNull(numerator, denominator);
  return ratio === null ? null : ratio * 100;
}

// startDate/endDate (bản 12.48, theo yêu cầu người dùng — chế độ "Theo
// chiến dịch") — Date object hoặc `null` (chiến dịch cũ/chưa khai) — xem
// chú thích đầy đủ ở CREATE TABLE dwh.PushSaleCampaigns (dwh/schema.sql).
async function loadCampaign(pool, campaignId) {
  const result = await pool.request().input('id', sql.Int, campaignId).query(`
    SELECT Id, Name, IsActive, StartDate, EndDate FROM dwh.PushSaleCampaigns WHERE Id = @id
  `);
  if (!result.recordset.length) return null;
  const r = result.recordset[0];
  return { id: r.Id, name: r.Name, isActive: !!r.IsActive, startDate: r.StartDate, endDate: r.EndDate };
}

// listCampaigns — liệt kê ĐỦ CẢ chiến dịch đã đóng (mirror
// brgWeeklyPostCore.js:listCampaigns — đóng chiến dịch KHÔNG ẩn báo cáo,
// chỉ chặn sửa/nhập thêm dữ liệu ở etl-admin).
async function listCampaigns(pool) {
  const result = await pool.request().query(`
    SELECT Id, Name, IsActive, StartDate, EndDate FROM dwh.PushSaleCampaigns ORDER BY CreatedAt DESC
  `);
  return result.recordset.map(r => ({
    id: r.Id, name: r.Name, isActive: !!r.IsActive, startDate: r.StartDate, endDate: r.EndDate
  }));
}

// loadSkuMaster — trả về THÔ, 1 dòng/(MaHang, MaDiem) — mirror ĐÚNG cấu
// trúc đã lưu ở dwh.PushSaleCampaignSkus (bản 12.23: 1 Mã hàng có thể có
// NHIỀU dòng, mỗi dòng 1 siêu thị, HOẶC đúng 1 dòng 'ALL' — xem chú thích
// đầu file). Gộp theo Mã hàng (tuỳ theo storeFilter) làm ở loadPushSaleData()
// bên dưới, KHÔNG làm ở đây.
async function loadSkuMaster(pool, campaignId) {
  const result = await pool.request().input('campaignId', sql.Int, campaignId).query(`
    SELECT MaHang, MaDiem, SkuName, SoLuongKeHoach, DoanhThuKeHoach, LoiNhuanKeHoach, TongDauTu, DauTuNcc
    FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem
  `);
  return result.recordset.map(r => ({
    maHang: r.MaHang, maDiem: r.MaDiem, skuName: r.SkuName,
    soLuongKeHoach: r.SoLuongKeHoach || 0, doanhThuKeHoach: r.DoanhThuKeHoach || 0,
    loiNhuanKeHoach: r.LoiNhuanKeHoach || 0, tongDauTu: r.TongDauTu || 0, dauTuNcc: r.DauTuNcc || 0
  }));
}

function emptyActual() {
  return { qty: 0, revenue: 0, profit: 0, tenHang: null, tenNganhHang: null };
}

// fetchActuals — số lượng/doanh số/lợi nhuận BÁN LẺ thực tế trong [from, to],
// CỘNG LUÔN tên hàng/ngành hàng suy ra từ chính dòng dữ liệu khớp được.
// Mirror ĐÚNG kỹ thuật "khớp CẢ 2 ứng viên cột MaHang/MaHangHienThi" của
// lib/brgWeeklyPostCore.js:fetchActualSales (bản 11.49/11.50, LỖI THẬT đã
// sửa: "Mã hàng" admin nhập THỰC RA là SKU_CODE, không phải SKU_ID đầy đủ —
// domain lọc được qua CẢ 2 cột, tách thành 2 câu SEEK riêng theo đúng 1
// index/câu, tránh OR non-SARGable).
// `stkIds` (bản 12.23, Set<string> mã kho THẬT hoặc null) — null = KHÔNG
// lọc siêu thị (cả chuỗi, hành vi cũ). Có giá trị -> lọc THÊM theo cột
// computed `StkId` (dwh/schema.sql, trích từ Dimensions.$.STK_ID — ĐÃ có
// sẵn trong domain `doanhthu_sku_nganhhang`, KHÔNG qua JSON_VALUE() không
// SARGable trong WHERE — xem chú thích ở dwh/schema.sql). `stkIds` là mã
// KHO (STK_ID) đã dịch từ Mã Điểm người dùng chọn qua
// lib/diemStkMapping.js:resolveStoreScopeStkIds() — gọi TRƯỚC khi vào hàm
// này (loadPushSaleData), KHÔNG dịch lại ở đây.
// Trả Map<maHang (canonical, = giá trị admin nhập), {qty, revenue, profit, tenHang, tenNganhHang}>.
async function fetchActuals(dwhPool, maHangList, from, to, stkIds) {
  const byMaHang = new Map();
  if (!maHangList.length) return byMaHang;
  // Set rỗng (storeFilter có chọn nhưng KHÔNG khớp mã kho thật nào) -> theo
  // ĐÚNG quy ước resolveStoreScopeStkIds()/lib/diemStkMapping.js, nghĩa là
  // "có giới hạn nhưng chưa khớp gì" -> trả rỗng NGAY, không truy vấn.
  if (stkIds && stkIds.size === 0) return byMaHang;

  const candidateToMaHang = new Map();
  for (const m of maHangList) candidateToMaHang.set(m, m);
  const candidates = [...candidateToMaHang.keys()];

  // seenIds — khử trùng 1 dòng khớp CẢ 2 cột MaHang/MaHangHienThi (2 câu
  // SEEK riêng ở dưới), KHÔNG xử lý trùng do 2 SourceSystem (xem
  // dedupeRowsByEntityDate() sau khi gom đủ dòng — bản 12.27).
  const seenIds = new Set();
  const rawRows = [];
  function collectRow(row) {
    if (seenIds.has(row.Id)) return;
    seenIds.add(row.Id);
    rawRows.push(row);
  }

  const stkIdArray = stkIds ? [...stkIds] : null;
  for (const batch of chunk(candidates, SKU_BATCH_SIZE)) {
    for (const column of ['MaHang', 'MaHangHienThi']) {
      const request = dwhPool.request();
      request.input('domain', sql.VarChar(50), SALES_DOMAIN);
      request.input('from', sql.Date, from);
      request.input('to', sql.Date, to);
      const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
      const inClause = placeholders.join(',');
      let stkClause = '';
      if (stkIdArray) {
        const stkPlaceholders = stkIdArray.map((stk, i) => { request.input(`stk${i}`, sql.NVarChar(50), stk); return `@stk${i}`; });
        stkClause = ` AND StkId IN (${stkPlaceholders.join(',')})`;
      }
      const result = await request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND ${column} IN (${inClause})${stkClause}
      `);
      for (const row of result.recordset) collectRow(row);
    }
  }

  // Khử trùng (EntityCode, EventDate) TRƯỚC khi cộng dồn — domain này
  // `KeepHistory=1`, từ bản 12.27 có THÊM job "Lịch sử (DSMART16_EOM)"
  // chồng lấn vài tháng gần đây với job Live — 1 ngày thật có thể trả về 2
  // dòng (khác SourceSystem), cộng thẳng sẽ TÍNH GẤP ĐÔI (xem chú thích đầy
  // đủ ở lib/reportEngine.js:DEDUP_PARTITION_KEY).
  for (const row of dedupeRowsByEntityDate(rawRows)) {
    const maHang = candidateToMaHang.get(row.MaHang) || candidateToMaHang.get(row.MaHangHienThi);
    if (!maHang) continue; // an toàn — không nên xảy ra vì WHERE đã lọc đúng ứng viên
    const dims = JSON.parse(row.Dimensions || '{}');
    const measures = row.Measures ? JSON.parse(row.Measures) : {};
    if (!byMaHang.has(maHang)) byMaHang.set(maHang, emptyActual());
    const acc = byMaHang.get(maHang);
    acc.qty += measures.SoLuongBanLe || 0;
    acc.revenue += measures.DoanhThuBanLe || 0;
    acc.profit += measures.LaiGopBanLe || 0;
    if (!acc.tenHang && dims.TenHang) acc.tenHang = dims.TenHang;
    if (!acc.tenNganhHang && dims.TenNganhHang) acc.tenNganhHang = dims.TenNganhHang;
  }
  return byMaHang;
}

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function addYearsISO(iso, years) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

// computePeriods — M = [from,to] (đúng bộ lọc "Khoảng ngày áp dụng" người
// dùng chọn — có thể là 1 tháng hoặc bất kỳ khoảng ngày nào, KHÔNG cần tách
// riêng 2 "chế độ" vì chọn cả 1 tháng CŨNG CHÍNH LÀ chọn 1 khoảng ngày).
// M-1 = khoảng NGAY TRƯỚC [from,to], CÙNG số ngày, kết thúc đúng 1 ngày
// trước `from`. N-1 = ĐÚNG khoảng ngày này của năm trước (from/to trừ 1
// năm) — mirror cách tính ngày UTC thuần của
// brgWeeklyPostCore.js:loadCampaignData (totalCampaignDays).
function computePeriods(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  const dayCount = Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
  const prevTo = addDaysISO(from, -1);
  const prevFrom = addDaysISO(prevTo, -(dayCount - 1));
  return {
    m: { from, to },
    m1: { from: prevFrom, to: prevTo },
    n1: { from: addYearsISO(from, -1), to: addYearsISO(to, -1) }
  };
}

// planMaHangRows — quyết định, với MỖI Mã hàng, (a) có bị LOẠI khỏi kết quả
// không, (b) những dòng Kế hoạch nào được CỘNG DỒN (null = không chia nhỏ
// được, hiện trống — chỉ xảy ra với mã hàng kiểu 'ALL' khi CÓ storeFilter),
// (c) tập Mã Điểm dùng để lọc Thực đạt (null = cả chuỗi) — xem chú thích
// đầy đủ ở đầu file.
function planMaHangRows(rowsByMaHang, storeFilter) {
  const storeFilterSet = storeFilter && storeFilter.length ? new Set(storeFilter) : null;
  const plans = [];
  for (const [maHang, rows] of rowsByMaHang) {
    const allRow = rows.find(r => r.maDiem === ALL_STORES_SENTINEL);
    if (!storeFilterSet) {
      plans.push({ maHang, rows, planRows: rows, actualMaDiem: null, excluded: false });
      continue;
    }
    if (allRow) {
      plans.push({ maHang, rows, planRows: null, actualMaDiem: [...storeFilterSet], excluded: false });
      continue;
    }
    const matched = rows.filter(r => storeFilterSet.has(r.maDiem));
    if (!matched.length) { plans.push({ maHang, rows, excluded: true }); continue; }
    plans.push({ maHang, rows, planRows: matched, actualMaDiem: matched.map(r => r.maDiem), excluded: false });
  }
  return plans;
}

function sumPlanField(planRows, field) {
  return planRows ? planRows.reduce((s, r) => s + (r[field] || 0), 0) : null;
}

// loadPushSaleData — gọi CHUNG cho cả 2 sheet (Recap/Theo mã hàng), mỗi lần
// gọi báo cáo CHỈ xem 1 sheet nên KHÔNG tốn kém trùng lặp (mirror đúng tinh
// thần mỗi lib/brgPost*Runner.js tự gọi loadCampaignData() riêng).
// storeFilter (bản 12.23) — mảng Mã Điểm (rỗng/undefined = cả chuỗi, KHÔNG
// đổi hành vi cũ) — xem chú thích đầy đủ ở đầu file.
// customRange (bản 12.46, "So sánh tuỳ chỉnh" — xem
// lib/customComparisonHelper.js) — {from,to} TUỲ CHỌN, null nếu người xem
// KHÔNG chọn bộ lọc. CÓ giá trị -> fetch THÊM 1 kỳ "Doanh số thực đạt" ở
// ĐÚNG khoảng ngày này (cùng domain/cách lọc store với M/M-1/Y-1), KHÔNG
// fetch gì thêm nếu null (tránh tốn query khi không dùng).
// preloadedCampaign (bản 12.48, SỬA theo review độc lập — tránh gọi
// loadCampaign() 2 LẦN/lượt chạy khi periodMode='campaign': 1 lần ở
// resolveCampaignAndRange() [lib/pushSaleRunner.js] ĐỂ LẤY StartDate/
// EndDate làm "M", 1 lần NỮA ở ngay đây — TRUYỀN THẲNG object đã tải SẴN
// qua tham số TUỲ CHỌN này thay vì tải lại) — `null`/thiếu (mặc định,
// periodMode='custom' hoặc nơi gọi khác chưa có sẵn) -> hành vi CŨ,
// tự tải như trước.
async function loadPushSaleData(campaignId, from, to, storeFilter, customRange = null, preloadedCampaign = null) {
  const dwhPool = await getPool('DWH');
  const campaign = preloadedCampaign || await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Push Sale Id=${campaignId}`);

  const skuMasterRaw = await loadSkuMaster(dwhPool, campaignId);
  const periods = computePeriods(from, to);

  const rowsByMaHang = new Map();
  for (const r of skuMasterRaw) {
    if (!rowsByMaHang.has(r.maHang)) rowsByMaHang.set(r.maHang, []);
    rowsByMaHang.get(r.maHang).push(r);
  }
  const plans = planMaHangRows(rowsByMaHang, storeFilter).filter(p => !p.excluded);

  // Gộp theo CÙNG 1 tập Mã Điểm lọc Thực đạt (null = cả chuỗi) để chỉ gọi
  // fetchActuals() 1 lần/nhóm (tránh N câu truy vấn riêng nếu nhiều mã hàng
  // CÙNG dùng 1 tập siêu thị — vd storeFilter 1 siêu thị thì MỌI mã hàng
  // kiểu 'ALL' rơi vào ĐÚNG 1 nhóm).
  const groups = new Map(); // key -> { actualMaDiem: [...] | null, maHangs: [...] }
  for (const p of plans) {
    const key = p.actualMaDiem ? [...p.actualMaDiem].sort().join('\u0000') : '';
    if (!groups.has(key)) groups.set(key, { actualMaDiem: p.actualMaDiem, maHangs: [] });
    groups.get(key).maHangs.push(p.maHang);
  }

  const stkIdCache = new Map();
  async function resolveStkIds(actualMaDiem) {
    if (!actualMaDiem) return null;
    const key = [...actualMaDiem].sort().join('\u0000');
    if (!stkIdCache.has(key)) stkIdCache.set(key, await resolveStoreScopeStkIds(actualMaDiem));
    return stkIdCache.get(key);
  }

  const actualM = new Map(), actualM1 = new Map(), actualN1 = new Map(), actualCustom = new Map();
  for (const group of groups.values()) {
    const stkIds = await resolveStkIds(group.actualMaDiem);
    const [m, m1, n1, custom] = await Promise.all([
      fetchActuals(dwhPool, group.maHangs, periods.m.from, periods.m.to, stkIds),
      fetchActuals(dwhPool, group.maHangs, periods.m1.from, periods.m1.to, stkIds),
      fetchActuals(dwhPool, group.maHangs, periods.n1.from, periods.n1.to, stkIds),
      customRange ? fetchActuals(dwhPool, group.maHangs, customRange.from, customRange.to, stkIds) : Promise.resolve(new Map())
    ]);
    for (const [k, v] of m) actualM.set(k, v);
    for (const [k, v] of m1) actualM1.set(k, v);
    for (const [k, v] of n1) actualN1.set(k, v);
    for (const [k, v] of custom) actualCustom.set(k, v);
  }

  const skuRows = plans.map(p => {
    const sku = p.rows[0];
    const m = actualM.get(p.maHang) || emptyActual();
    const m1 = actualM1.get(p.maHang) || emptyActual();
    const n1 = actualN1.get(p.maHang) || emptyActual();
    // doanhThuSoSanh (bản 12.46, "So sánh tuỳ chỉnh") — CHỈ Doanh số (không
    // nhân bản Số lượng/Lợi nhuận — theo đúng phạm vi đã chốt, 1 cặp chỉ số
    // chính/sheet) — `null` khi KHÔNG chọn customRange (khác 0 — tránh hiểu
    // nhầm "kỳ so sánh ra đúng 0đ" khi thực ra chưa bật tính năng).
    const custom = customRange ? (actualCustom.get(p.maHang) || emptyActual()) : null;
    return {
      maHang: p.maHang, skuName: sku.skuName,
      soLuongKeHoach: sumPlanField(p.planRows, 'soLuongKeHoach'),
      doanhThuKeHoach: sumPlanField(p.planRows, 'doanhThuKeHoach'),
      loiNhuanKeHoach: sumPlanField(p.planRows, 'loiNhuanKeHoach'),
      tongDauTu: sumPlanField(p.planRows, 'tongDauTu'),
      dauTuNcc: sumPlanField(p.planRows, 'dauTuNcc'),
      tenHang: m.tenHang || m1.tenHang || n1.tenHang || sku.skuName || p.maHang,
      tenNganhHang: m.tenNganhHang || m1.tenNganhHang || n1.tenNganhHang || '(Chưa xác định)',
      soLuongM: m.qty, doanhThuM: m.revenue, loiNhuanM: m.profit,
      soLuongM1: m1.qty, doanhThuM1: m1.revenue, loiNhuanM1: m1.profit,
      soLuongN1: n1.qty, doanhThuN1: n1.revenue, loiNhuanN1: n1.profit,
      doanhThuSoSanh: custom ? custom.revenue : null
    };
  });

  return { campaign, skuRows, periods };
}

module.exports = {
  SALES_DOMAIN, ALL_STORES_SENTINEL, loadCampaign, listCampaigns, loadSkuMaster, fetchActuals,
  computePeriods, loadPushSaleData, divOrNull, pctOrNull
};
