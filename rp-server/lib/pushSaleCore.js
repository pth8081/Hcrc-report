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
const { loadDiemStkMapping, buildKhoStkIdSet, buildKhoMaDiemSet } = require('./diemStkMapping');
const { loadRevenueStores } = require('./closedStores');
const { NOTHING } = require('./storeScope');
const { dedupeRowsByEntityDate } = require('./reportFactsHelpers');
const { lastYearOf } = require('./comparePeriods');

const SALES_DOMAIN = 'doanhthu_sku_nganhhang';
const ALL_STORES_SENTINEL = 'ALL';

// PROMO_DOMAIN (SỬA LỖI THẬT, 11/12/2026 — xem chú thích đầy đủ ở "deploy/
// VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khuyến mại SKU theo điểm
// (DSMART16).sql") — domain CŨ `thaydoigia_bankhuyenmai` (bản 11.67, lọc
// `RTPRPRG.DESCRIPT LIKE '%KM%'`) đã KHÔNG còn khớp dữ liệu thật từ
// 2024-03-29 (quy ước mô tả đổi gì ở nguồn, xác nhận qua điều tra SQL
// trực tiếp trên DSMART16 — ĐÚNG giả định "chưa chốt tuyệt đối" đã cảnh
// báo sẵn trong VIEW đó) — khiến cột "Bán khuyến mại" LUÔN ra 0% cho MỌI
// mã hàng/kỳ. Thay bằng domain MỚI `khuyenmai_sku_diem`, nguồn
// `dbo.RDISCINF` (bảng chương trình khuyến mãi THẬT, khác hẳn RTPRPRG) —
// VIEW mới ĐÃ DÃN SẴN theo từng SIÊU THỊ (cột `MaDiem` = STK_ID) nên
// fetchPromoDayCounts() bên dưới GIỜ LỌC ĐƯỢC theo đúng phạm vi siêu thị
// của chiến dịch (tham số `stkIds` — mirror đúng cách fetchActuals() lọc
// `StkId` — theo yêu cầu người dùng: "chỉ tính KM ở ĐÚNG siêu thị thuộc
// phạm vi chiến dịch"), KHÁC HẲN domain cũ (không có khái niệm siêu thị,
// áp dụng chung cả vùng giá). Domain CŨ `thaydoigia_bankhuyenmai` ĐỂ
// NGUYÊN (không xoá/không đụng) — dự phòng đối chiếu/rollback.
const PROMO_DOMAIN = 'khuyenmai_sku_diem';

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
    FROM dwh.PushSaleCampaignSkus WHERE CampaignId = @campaignId ORDER BY MaHang, MaDiem, Id
  `);
  const khoMaDiem = buildKhoMaDiemSet(await loadDiemStkMapping()); // chỉ tiêu khai cho Kho cũng không tính
  return result.recordset.filter(r => !khoMaDiem.has(r.MaDiem)).map(r => ({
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
async function fetchActuals(dwhPool, maHangList, from, to, stkIds, excludeStkIds) {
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
  // excludeStkIds (bản mới, 21/12/2026) — DANH SÁCH LOẠI TRỪ (Kho), KHÁC
  // HẲN `stkIds` ở trên (danh sách CHO PHÉP) — review độc lập bắt lỗi
  // THẬT: dùng `stkIds` (whitelist) để "loại Kho" bằng cách liệt kê MỌI
  // mã Điểm KHÔNG phải Kho sẽ VÔ TÌNH loại LUÔN mã Điểm MỚI MỞ chưa kịp
  // khai "Ánh xạ Điểm - STK_ID" (khác hẳn 2 fix song song
  // nganhHangBrgRunner.js/voucherThuHoiRunner.js — CHỈ loại đúng Kho,
  // không đụng tới mã CHƯA khai). PHẢI dùng blacklist (`NOT IN`) riêng,
  // CHỈ liệt kê đúng Kho — mã Điểm nào chưa khai ánh xạ vẫn được giữ
  // nguyên như hành vi cũ, đúng tinh thần 2 fix kia.
  const excludeStkIdArray = excludeStkIds && excludeStkIds.size ? [...excludeStkIds] : null;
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
      let excludeClause = '';
      if (excludeStkIdArray) {
        const exPlaceholders = excludeStkIdArray.map((stk, i) => { request.input(`exstk${i}`, sql.NVarChar(50), stk); return `@exstk${i}`; });
        // (StkId NOT IN (...) OR StkId IS NULL) — review độc lập bắt lỗi THẬT:
        // SQL Server, NULL NOT IN (list) = UNKNOWN (không phải TRUE), nên
        // KHÔNG có "OR StkId IS NULL" sẽ ÂM THẦM loại bỏ LUÔN mọi dòng có
        // StkId NULL (vd Dimensions JSON thiếu/parse lỗi) ngay khi danh sách
        // loại trừ Kho không rỗng — khác hẳn hành vi CŨ (không có excludeClause
        // nên dòng StkId NULL vẫn được tính).
        excludeClause = ` AND (StkId NOT IN (${exPlaceholders.join(',')}) OR StkId IS NULL)`;
      }
      const result = await request.query(`
        SELECT Id, MaHang, MaHangHienThi, EntityCode, EventDate, SyncedAt, Dimensions, Measures
        FROM dwh.ReportFacts WITH (FORCESEEK)
        WHERE Domain = @domain AND EventDate BETWEEN @from AND @to
          AND ${column} IN (${inClause})${stkClause}${excludeClause}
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

// fetchPromoDayCounts (bản mới, theo yêu cầu người dùng — tách cột M-1/Y-1
// theo "Bán khuyến mại"/"Bán thường", và tính "So với M-1/Y-1 (quy đổi
// theo số ngày áp dụng bán KM TB)") — trả Map<maHang (canonical), số ngày
// CÓ ÍT NHẤT 1 đợt đổi giá KM với "Ngày áp dụng" (NgayApDung, dimension —
// KHÁC EventDate = ngày CẢI GIÁ/MODI_DATE, xem chú thích đầy đủ ở
// PROMO_DOMAIN, bản mới — xem chú thích đầy đủ ở hằng số PROMO_DOMAIN phía
// trên) có khoảng NGÀY HIỆU LỰC THẬT (NgayBatDau/NgayKetThuc — KHÁC domain
// cũ chỉ có 1 "ngày ghi nhận" duy nhất) VÀ đã dãn sẵn theo từng SIÊU THỊ
// (MaDiem). Đếm "Áp dụng" = số ngày trong [from,to] có ÍT NHẤT 1 siêu thị
// trong `stkIds` đang trong 1 chương trình khuyến mãi của mã hàng đó — vì
// 1 mã hàng có thể có NHIỀU chương trình/NHIỀU siêu thị chồng lấn ngày
// nhau, PHẢI HỢP (union) các khoảng ngày lại trước khi đếm (KHÔNG cộng dồn
// độ dài từng khoảng riêng — sẽ đếm TRÙNG ngày chồng lấn), xem
// mergeIntervalDayCount() bên dưới. Mã hàng KHÔNG xuất hiện trong Map = 0
// ngày — gọi nơi dùng tự `|| 0` khi tra cứu.
// stkIds — CÙNG tập STK_ID đã resolveStoreScopeStkIds() cho Thực đạt của
// ĐÚNG nhóm đó (xem loadPushSaleData() — gọi hàm này TRONG vòng lặp theo
// group, không còn gọi 1 LẦN DUY NHẤT cho allMaHang như bản cũ) — `null` =
// không giới hạn siêu thị (áp dụng CẢ CHUỖI, storeFilter rỗng/không chọn).
// Set RỖNG (storeFilter có chọn nhưng không khớp mã kho nào) -> trả rỗng
// NGAY, mirror ĐÚNG quy ước đã dùng ở fetchActuals().
async function fetchPromoDayCounts(dwhPool, maHangList, from, to, stkIds, excludeStkIds) {
  const byMaHang = new Map();
  if (!maHangList.length) return byMaHang;
  if (stkIds && stkIds.size === 0) return byMaHang;
  const stkIdArray = stkIds ? [...stkIds] : null;
  // excludeStkIds — mirror ĐÚNG fetchActuals() (xem chú thích đầy đủ ở đó)
  // — CÙNG tập giá trị truyền vào cột "MaDiem" ở đây, như `stkIds` đã làm.
  const excludeStkIdArray = excludeStkIds && excludeStkIds.size ? [...excludeStkIds] : null;

  const intervalsByMaHang = new Map();
  for (const batch of chunk(maHangList, SKU_BATCH_SIZE)) {
    const request = dwhPool.request();
    request.input('domain', sql.VarChar(50), PROMO_DOMAIN);
    request.input('from', sql.Date, from);
    request.input('to', sql.Date, to);
    const placeholders = batch.map((code, i) => { request.input(`sku${i}`, sql.NVarChar(50), code); return `@sku${i}`; });
    let stkClause = '';
    if (stkIdArray) {
      const stkPlaceholders = stkIdArray.map((stk, i) => { request.input(`stk${i}`, sql.NVarChar(50), stk); return `@stk${i}`; });
      stkClause = ` AND MaDiem IN (${stkPlaceholders.join(',')})`;
    }
    let excludeClause = '';
    if (excludeStkIdArray) {
      const exPlaceholders = excludeStkIdArray.map((stk, i) => { request.input(`exstk${i}`, sql.NVarChar(50), stk); return `@exstk${i}`; });
      // (MaDiem NOT IN (...) OR MaDiem IS NULL) — mirror ĐÚNG fetchActuals()
      // ở trên (xem chú thích đầy đủ ở đó) — tránh NULL NOT IN (...) =
      // UNKNOWN âm thầm loại bỏ dòng có MaDiem NULL.
      excludeClause = ` AND (MaDiem NOT IN (${exPlaceholders.join(',')}) OR MaDiem IS NULL)`;
    }
    // Lọc GIAO (overlap) khoảng [NgayBatDau,NgayKetThuc] với [@from,@to] —
    // KHÔNG cần CAST(... AS DATE) qua JSON_VALUE như bản cũ vì VIEW nguồn
    // đã expose sẵn 2 cột computed `NgayBatDau`/`NgayKetThuc` kiểu DATE
    // thật (xem dwh/schema.sql — mirror đúng cách StkId đã làm, THÊM 2 cột
    // computed mới nếu CHƯA có — xem phần cập nhật dwh/schema.sql cùng bản).
    // TrangThai = '1' (SỬA theo review độc lập, phát hiện lỗi THẬT) — VIEW
    // nguồn KHÔNG còn lọc STATUS=1 nữa (xem chú thích đầy đủ ở VIEW nguồn:
    // lọc ở VIEW khiến 1 chương trình bị HUỶ để lại dòng cũ SAI mãi mãi
    // trong dwh.ReportFacts vì upsertReportFacts() không bao giờ xoá dòng)
    // — LỌC LẠI ĐÚNG ở đây, lúc đọc, để 1 chương trình vừa bị huỷ (dòng đã
    // được quét lại + cập nhật TrangThai='0') không còn bị tính là đang áp
    // dụng nữa.
    const result = await request.query(`
      SELECT MaHangHienThi, NgayBatDau, NgayKetThuc
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND MaHangHienThi IN (${placeholders.join(',')})${stkClause}${excludeClause}
        AND TrangThai = '1' AND NgayBatDau <= @to AND NgayKetThuc >= @from
    `);
    for (const row of result.recordset) {
      if (!intervalsByMaHang.has(row.MaHangHienThi)) intervalsByMaHang.set(row.MaHangHienThi, []);
      intervalsByMaHang.get(row.MaHangHienThi).push([toISODate(row.NgayBatDau), toISODate(row.NgayKetThuc)]);
    }
  }
  for (const [maHang, intervals] of intervalsByMaHang) {
    byMaHang.set(maHang, mergeIntervalDayCount(intervals, from, to));
  }
  return byMaHang;
}

// toISODate — driver mssql trả JS Date cho cột kiểu DATE; chuẩn hoá về
// chuỗi ISO 'YYYY-MM-DD' (UTC) để so sánh/`addDaysISO` bằng PHÉP SO SÁNH
// CHUỖI thuần (ĐÚNG thứ tự ngày tháng vì định dạng ISO) — mirror đúng quy
// ước addDaysISO()/addYearsISO() đã dùng xuyên suốt file này.
function toISODate(value) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

// mergeIntervalDayCount — HỢP (union) các khoảng ngày [start,end] (chuỗi
// ISO, CÓ THỂ chồng lấn — nhiều siêu thị/nhiều chương trình cho CÙNG 1 mã
// hàng), CẮT từng khoảng về đúng [from,to] trước, rồi đếm TỔNG SỐ NGÀY
// riêng biệt bị phủ (không đếm trùng ngày 2 khoảng chồng nhau). An toàn
// với khoảng "không giới hạn" (vd NgayKetThuc năm 2217 — xem chú thích ở
// VIEW nguồn) vì luôn CẮT về `to` trước khi tính.
function mergeIntervalDayCount(intervals, from, to) {
  const clipped = [];
  for (const [s, e] of intervals) {
    const start = s < from ? from : s;
    const end = e > to ? to : e;
    if (start <= end) clipped.push([start, end]);
  }
  if (!clipped.length) return 0;
  clipped.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  let total = 0;
  let [curStart, curEnd] = clipped[0];
  for (let i = 1; i < clipped.length; i++) {
    const [s, e] = clipped[i];
    // s <= curEnd+1 ngày -> chồng lấn HOẶC liền kề -> gộp làm 1 khoảng.
    if (s <= addDaysISO(curEnd, 1)) {
      if (e > curEnd) curEnd = e;
    } else {
      total += periodDayCount(curStart, curEnd);
      curStart = s; curEnd = e;
    }
  }
  total += periodDayCount(curStart, curEnd);
  return total;
}

function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
// computePeriods — M = [from,to] (đúng bộ lọc "Khoảng ngày áp dụng" người
// dùng chọn — có thể là 1 tháng hoặc bất kỳ khoảng ngày nào, KHÔNG cần tách
// riêng 2 "chế độ" vì chọn cả 1 tháng CŨNG CHÍNH LÀ chọn 1 khoảng ngày).
// M-1 = khoảng NGAY TRƯỚC [from,to], CÙNG số ngày, kết thúc đúng 1 ngày
// trước `from`. N-1 = ĐÚNG khoảng ngày này của năm trước (from/to trừ 1
// năm) — mirror cách tính ngày UTC thuần của
// brgWeeklyPostCore.js:loadCampaignData (totalCampaignDays).
// periodDayCount — tách riêng khỏi computePeriods() vì CŨNG dùng lại ở
// mergeIntervalDayCount() (đếm tổng số ngày riêng biệt 1 chương trình KM
// áp dụng, cho fetchPromoDayCounts() bên dưới — quyết định "Áp dụng"/
// m1Applied/n1Applied ở loadPushSaleData()), ngoài việc tính dayCount cho
// M-1/Y-1 ngay trong hàm này.
function periodDayCount(from, to) {
  const msPerDay = 86400000;
  const fromUTC = new Date(`${from}T00:00:00Z`);
  const toUTC = new Date(`${to}T00:00:00Z`);
  return Math.max(1, Math.round((toUTC - fromUTC) / msPerDay) + 1);
}

function computePeriods(from, to) {
  const dayCount = periodDayCount(from, to);
  const prevTo = addDaysISO(from, -1);
  const prevFrom = addDaysISO(prevTo, -(dayCount - 1));
  return {
    m: { from, to },
    m1: { from: prevFrom, to: prevTo },
    n1: lastYearOf({ from, to })
  };
}

// planMaHangRows — quyết định, với MỖI Mã hàng, (a) có bị LOẠI khỏi kết quả
// không, (b) những dòng Kế hoạch nào được CỘNG DỒN (null = không chia nhỏ
// được, hiện trống — chỉ xảy ra với mã hàng kiểu 'ALL' khi CÓ storeFilter),
// (c) tập Mã Điểm dùng để lọc Thực đạt (null = cả chuỗi, chỉ khi mã hàng khai 'ALL') — xem chú thích
// đầy đủ ở đầu file.
function planMaHangRows(rowsByMaHang, storeFilter) {
  const storeFilterSet = storeFilter && storeFilter.length ? new Set(storeFilter) : null;
  const plans = [];
  for (const [maHang, rows] of rowsByMaHang) {
    const allRow = rows.find(r => r.maDiem === ALL_STORES_SENTINEL);
    if (!storeFilterSet) {
      // Chỉ tiêu khai cho siêu thị nào thì hàng bán chỉ tính siêu thị đó (quy tắc A2, bản 14.97). Trước đây không chọn siêu thị thì lấy hàng bán cả chuỗi.
      plans.push({ maHang, rows, planRows: rows, actualMaDiem: allRow ? null : [...new Set(rows.map(r => r.maDiem))], excluded: false });
      continue;
    }
    if (allRow) {
      plans.push({ maHang, rows, planRows: null, actualMaDiem: [...storeFilterSet], excluded: false });
      continue;
    }
    const matched = rows.filter(r => storeFilterSet.has(r.maDiem));
    if (!matched.length) { plans.push({ maHang, rows, excluded: true }); continue; }
    plans.push({ maHang, rows, planRows: matched, actualMaDiem: [...new Set(matched.map(r => r.maDiem))], excluded: false });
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
// needsPromoSplit (SỬA theo review độc lập, phát hiện ĐỘC LẬP bởi 2 agent
// khác nhau — bản mới, tách cột M-1/Y-1 theo Bán khuyến mại/Bán thường):
// `false` (mặc định, sheet "Recap" đang dùng — KHÔNG đổi lời gọi ở
// runPushSaleRecap()) -> BỎ QUA HẲN fetchPromoDayCounts() (2 câu truy vấn
// domain PROMO_DOMAIN — CHỈ còn kỳ M-1/Y-1, xem comment promoDaysM1/N1 ở
// dưới), vì sheet "Recap" KHÔNG đọc m1Applied/n1Applied ở skuRows nào cả
// — gọi mà không dùng tốn round-trip DWH vô ích mỗi lần xem/xuất Recap,
// nhất là chiến dịch nhiều mã hàng (nhiều batch SKU_BATCH_SIZE). `true`
// (CHỈ runPushSaleByItem() truyền) -> chạy như cũ.
async function loadPushSaleData(campaignId, from, to, storeFilter, customRange = null, preloadedCampaign = null, needsPromoSplit = false, filterValues = {}) {
  const dwhPool = await getPool('DWH');
  const campaign = preloadedCampaign || await loadCampaign(dwhPool, campaignId);
  if (!campaign) throw new Error(`Không tìm thấy chiến dịch Push Sale Id=${campaignId}`);

  // Cửa hàng đã đóng (bản 14.97, quy tắc A8): mặc định không tính cả chỉ tiêu lẫn hàng bán; chọn "Gồm cửa hàng đã đóng cửa" thì tính. Xét theo ngày cuối của kỳ đang xem,
  // chiến dịch chưa kết thúc thì xét theo hôm nay (cửa hàng sắp đóng tới ngày đóng vẫn tính).
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const asOf = to < today ? to : today;
  const stores = await loadRevenueStores(filterValues, asOf);
  const allSkuRows = await loadSkuMaster(dwhPool, campaignId);
  const skuMasterRaw = allSkuRows.filter(r => r.maDiem === ALL_STORES_SENTINEL || stores.entityOn(r.maDiem, asOf) !== null);
  const periods = computePeriods(from, to);

  const rowsByMaHang = new Map();
  const spelling = new Map(); // "ab1" và "AB1" là cùng 1 mã
  for (const r of skuMasterRaw) {
    const code = r.maHang.toUpperCase();
    if (!spelling.has(code)) { spelling.set(code, r.maHang); rowsByMaHang.set(r.maHang, []); }
    rowsByMaHang.get(spelling.get(code)).push(r);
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
  // khoStkIdsPromise (bản mới, 21/12/2026, theo yêu cầu người dùng — SỬA
  // LỖI THẬT, đúng lớp lỗi vừa sửa ở lib/doanhThuMtdKeHoachRunner.js bản
  // 14.49) — mã hàng khai "Áp dụng"=ALL (actualMaDiem=null) TRƯỚC ĐÂY
  // khiến resolveStkIds() trả thẳng `null` -> fetchActuals()/
  // fetchPromoDayCounts() KHÔNG thêm điều kiện StkId nào vào SQL, đọc MỌI
  // STK_ID có doanh số mã hàng đó, KỂ CẢ mã Điểm khai LoaiChuoi='KHO' nếu
  // Kho lỡ có giao dịch bán lẻ ghi nhận ở domain `doanhthu_sku_nganhhang`.
  // Push Sale KHÔNG thuộc 2 ngoại lệ Kho.
  //
  // DÙNG DANH SÁCH LOẠI TRỪ (blacklist "NOT IN"), KHÔNG dùng danh sách
  // cho phép (whitelist "IN" liệt kê mọi mã Điểm KHÔNG phải Kho) — review
  // độc lập bắt lỗi THẬT: cách làm WHITELIST (bản sửa đầu tiên) sẽ VÔ
  // TÌNH loại LUÔN mã Điểm MỚI MỞ CHƯA KỊP khai "Ánh xạ Điểm - STK_ID"
  // (y hệt "Kho" ở tầng SQL — không nằm trong whitelist), khác HẲN ý
  // nghĩa "chỉ loại đúng Kho" của 2 fix song song ở
  // nganhHangBrgRunner.js/voucherThuHoiRunner.js. Blacklist tự nhiên AN
  // TOÀN hơn: mã Điểm nào CHƯA khai ánh xạ sẽ KHÔNG nằm trong danh sách
  // loại trừ (chỉ gồm đúng mã khai `LoaiChuoi='KHO'`) nên vẫn được GIỮ
  // NGUYÊN như hành vi cũ — chỉ đúng Kho bị loại.
  //
  // Gộp CẢ `maStkMoi` LẪN `maStkCu` của mã Điểm Kho (không chỉ
  // `maStkMoi`) — DÙNG CHUNG 1 danh sách loại trừ cho CẢ 3 kỳ M/M-1/Y-1,
  // nếu chỉ lấy `maStkMoi` sẽ KHÔNG loại được mã kho CŨ của Kho (nếu Kho
  // từng đổi STK) ở kỳ Y-1 — dù hiếm, vẫn áp dụng cho chắc.
  //
  // diemMapping RỖNG (lỗi kết nối CSDL ETL_DIEM_STK riêng — xem chú
  // thích loadDiemStkMapping()) -> vòng lặp dưới không tìm thấy mã nào
  // -> Set loại trừ RỖNG -> KHÔNG thêm "NOT IN" nào -> rơi về ĐÚNG hành
  // vi CŨ trước khi có cơ chế loại Kho (không lọc gì) — tự nhiên AN TOÀN,
  // không cần xử lý rẽ nhánh riêng cho trường hợp lỗi kết nối.
  // buildKhoStkIdSet() (lib/diemStkMapping.js, bản mới) — DÙNG CHUNG với
  // nganhHangBrgRunner.js/voucherThuHoiRunner.js (3 fix cùng đợt rà soát
  // Kho) thay vì tự dựng lại logic gộp maStkMoi+maStkCu ở đây, tránh lặp —
  // xem chú thích đầy đủ ở hàm đó.
  let khoStkIdsPromise = null;
  async function resolveKhoStkIds() {
    if (!khoStkIdsPromise) khoStkIdsPromise = loadDiemStkMapping().then(m => new Set([...buildKhoStkIdSet(m), ...stores.excludedStkIds]));
    return khoStkIdsPromise;
  }
  // resolveStkIds() trả { stkIds (siêu thị đã chọn, null = tất cả), excludeStkIds (Kho, luôn loại, bản 14.67) }.
  const stkIdsOf = (maDiemList) => {
    const wanted = new Set(maDiemList);
    return new Set([...stores.mapping].filter(([key]) => wanted.has(stores.maDiemOf(key))).flatMap(([, info]) => info.maStkMoi));
  };
  async function resolveStkIds(actualMaDiem) {
    if (!actualMaDiem) return { stkIds: null, excludeStkIds: await resolveKhoStkIds() };
    const key = [...actualMaDiem].sort().join('\u0000');
    if (!stkIdCache.has(key)) stkIdCache.set(key, stkIdsOf(actualMaDiem));
    return { stkIds: stkIdCache.get(key), excludeStkIds: await resolveKhoStkIds() };
  }

  const actualM = new Map(), actualM1 = new Map(), actualN1 = new Map(), actualCustom = new Map();
  // promoDaysM1/N1 (bản mới, theo yêu cầu người dùng — "chỉ tính KM ở
  // ĐÚNG siêu thị thuộc phạm vi chiến dịch") — tính TRONG CÙNG vòng lặp
  // theo group, dùng CHUNG `stkIds` đã resolveStkIds() cho Thực đạt của
  // ĐÚNG nhóm đó (KHÁC bản cũ — gọi 1 LẦN DUY NHẤT cho allMaHang, không
  // lọc siêu thị gì cả). `needsPromoSplit=false` (sheet "Recap") -> bỏ
  // qua hẳn 2 câu fetchPromoDayCounts()/nhóm (giữ nguyên tối ưu cũ).
  // CHỈ còn fetch cho kỳ M-1/Y-1 (SỬA theo review độc lập — kỳ M không
  // còn dùng quy đổi theo ngày nữa, bản mới dùng mẫu người dùng gửi, "So
  // với M-1/Y-1" đổi sang TỶ LỆ ĐƠN GIẢN TH÷M-1-Thường — xem
  // byItemColumnGroups()/runPushSaleByItem() ở lib/pushSaleRunner.js —
  // fetch thêm kỳ M là tốn 1 round-trip DWH vô ích vì không còn ai đọc
  // mPromoDays/mPlainDays).
  const promoDaysM1 = new Map(), promoDaysN1 = new Map();
  for (const group of groups.values()) {
    const { stkIds, excludeStkIds } = await resolveStkIds(group.actualMaDiem);
    const [m, m1, n1, custom, pM1, pN1] = await Promise.all([
      fetchActuals(dwhPool, group.maHangs, periods.m.from, periods.m.to, stkIds, excludeStkIds),
      fetchActuals(dwhPool, group.maHangs, periods.m1.from, periods.m1.to, stkIds, excludeStkIds),
      fetchActuals(dwhPool, group.maHangs, periods.n1.from, periods.n1.to, stkIds, excludeStkIds),
      customRange ? fetchActuals(dwhPool, group.maHangs, customRange.from, customRange.to, stkIds, excludeStkIds) : Promise.resolve(new Map()),
      needsPromoSplit ? fetchPromoDayCounts(dwhPool, group.maHangs, periods.m1.from, periods.m1.to, stkIds, excludeStkIds) : Promise.resolve(new Map()),
      needsPromoSplit ? fetchPromoDayCounts(dwhPool, group.maHangs, periods.n1.from, periods.n1.to, stkIds, excludeStkIds) : Promise.resolve(new Map())
    ]);
    for (const [k, v] of m) actualM.set(k, v);
    for (const [k, v] of m1) actualM1.set(k, v);
    for (const [k, v] of n1) actualN1.set(k, v);
    for (const [k, v] of custom) actualCustom.set(k, v);
    for (const [k, v] of pM1) promoDaysM1.set(k, v);
    for (const [k, v] of pN1) promoDaysN1.set(k, v);
  }

  // Tên hàng, ngành hàng lấy từ dòng bán. Mã chưa bán lần nào ở siêu thị đã khai thì lấy từ dòng bán của siêu thị khác, chỉ lấy tên, không lấy số.
  const nameOf = (maHang) => [actualM, actualM1, actualN1].map(m => m.get(maHang)).filter(Boolean);
  const nameless = plans.filter(p => p.actualMaDiem && !(nameOf(p.maHang).some(a => a.tenHang) && nameOf(p.maHang).some(a => a.tenNganhHang))).map(p => p.maHang);
  const chainNames = nameless.length
    ? await Promise.all([periods.m, periods.m1, periods.n1].map(r => fetchActuals(dwhPool, nameless, r.from, r.to, null, null)))
    : [];

  const skuRows = plans.map(p => {
    const named = chainNames.map(m => m.get(p.maHang)).filter(Boolean);
    const chainName = (field) => (named.find(a => a[field]) || {})[field];
    const skuName = [...new Set(p.rows.map(r => r.skuName).filter(Boolean))].join(' / ') || null;
    const m = actualM.get(p.maHang) || emptyActual();
    const m1 = actualM1.get(p.maHang) || emptyActual();
    const n1 = actualN1.get(p.maHang) || emptyActual();
    // doanhThuSoSanh (bản 12.46, "So sánh tuỳ chỉnh") — CHỈ Doanh số (không
    // nhân bản Số lượng/Lợi nhuận — theo đúng phạm vi đã chốt, 1 cặp chỉ số
    // chính/sheet) — `null` khi KHÔNG chọn customRange (khác 0 — tránh hiểu
    // nhầm "kỳ so sánh ra đúng 0đ" khi thực ra chưa bật tính năng).
    const custom = customRange ? (actualCustom.get(p.maHang) || emptyActual()) : null;
    // m1Applied/n1Applied (bản mới, theo yêu cầu người dùng) — "Áp dụng"/
    // "Bán khuyến mại" = CÓ ít nhất 1 ngày đổi giá KM rơi trong kỳ đó
    // (promoDays > 0, xem fetchPromoDayCounts()) — CHỈ còn dùng flag này
    // để tách cột M-1/Y-1 "Bán khuyến mại"/"Bán thường" (split3() ở
    // lib/pushSaleRunner.js); số ngày thô không còn ai đọc (xem comment
    // promoDaysM1/N1 ở trên), KHÔNG lộ ra object trả về nữa.
    const m1Applied = (promoDaysM1.get(p.maHang) || 0) > 0;
    const n1Applied = (promoDaysN1.get(p.maHang) || 0) > 0;
    return {
      maHang: p.maHang, skuName,
      soLuongKeHoach: sumPlanField(p.planRows, 'soLuongKeHoach'),
      doanhThuKeHoach: sumPlanField(p.planRows, 'doanhThuKeHoach'),
      loiNhuanKeHoach: sumPlanField(p.planRows, 'loiNhuanKeHoach'),
      tongDauTu: sumPlanField(p.planRows, 'tongDauTu'),
      dauTuNcc: sumPlanField(p.planRows, 'dauTuNcc'),
      // SỬA (theo yêu cầu người dùng 17/12/2026, phát hiện lỗi thật "lọc/
      // xuất ra mã không ra tên") — fallback CUỐI TRƯỚC ĐÂY là `p.maHang`
      // (mã hàng thô) — hiện Y HỆT 1 Tên hàng thật, dễ hiểu nhầm đã tra
      // được tên trong khi thực ra CHƯA mã nào ở trên tra được — ĐỔI sang
      // đúng câu người dùng yêu cầu (KHÔNG lặp lại mã hàng — cột "Mã hàng"
      // ngay bên cạnh đã hiện mã rồi), đồng bộ với sheet "Chi tiết theo
      // siêu thị" của Forecast Post (lib/forecastPostRunner.js).
      tenHang: m.tenHang || m1.tenHang || n1.tenHang || chainName('tenHang') || skuName || 'Không có tên hàng trên hệ thống',
      tenNganhHang: m.tenNganhHang || m1.tenNganhHang || n1.tenNganhHang || chainName('tenNganhHang') || '(Chưa xác định)',
      soLuongM: m.qty, doanhThuM: m.revenue, loiNhuanM: m.profit,
      soLuongM1: m1.qty, doanhThuM1: m1.revenue, loiNhuanM1: m1.profit,
      soLuongN1: n1.qty, doanhThuN1: n1.revenue, loiNhuanN1: n1.profit,
      doanhThuSoSanh: custom ? custom.revenue : null,
      m1Applied, n1Applied
    };
  });

  // Mã Điểm khai trong chiến dịch mà không tìm được mã kho nào: hàng bán của nó bằng 0, phải nói rõ thay vì để người xem tưởng không bán được.
  const usedMaDiem = [...new Set(plans.flatMap(p => p.actualMaDiem || []))];
  const isHiddenClosed = (maDiem) => stores.entityOn(maDiem, asOf) === null; // cửa hàng đã đóng: có câu nhắc riêng
  const unknown = usedMaDiem.filter(maDiem => maDiem !== NOTHING && !isHiddenClosed(maDiem) && !stkIdsOf([maDiem]).size);
  const warnings = unknown.length
    ? [`${unknown.length} mã siêu thị trong chiến dịch chưa có mã kho ở etl-admin, trang "Ánh xạ Điểm - STK_ID" (hoặc đang khoá), nên chưa có hàng bán: ${unknown.slice(0, 10).join(', ')}${unknown.length > 10 ? '...' : ''}.`]
    : [];
  // Chỉ nhắc cửa hàng đã đóng khi chiến dịch có liên quan: khai cả chuỗi, hoặc khai đúng cửa hàng đó.
  const closedMatters = plans.some(p => !p.actualMaDiem) || skuMasterRaw.length < allSkuRows.length
    || usedMaDiem.some(maDiem => maDiem !== NOTHING && (isHiddenClosed(maDiem) || stores.isClosed(stores.entityOn(maDiem, asOf))));
  return { campaign, skuRows, periods, stores, warnings, closedMatters };
}

module.exports = {
  SALES_DOMAIN, ALL_STORES_SENTINEL, PROMO_DOMAIN, loadCampaign, listCampaigns, loadSkuMaster, fetchActuals,
  fetchPromoDayCounts, periodDayCount, computePeriods, loadPushSaleData, divOrNull, pctOrNull
};
