// lib/donDatHangTonKhoHelper.js — Bản 9.95, theo yêu cầu người dùng: tái
// dùng domain `don_dat_hang` (đã đồng bộ sẵn cho 6 báo cáo "Đơn đặt hàng"/
// "Đơn nhập hàng"/"So sánh đặt–nhận", xem bc-don-dat-hang.md) để TÍNH 2 cột
// "Chờ nhập (NCC)"/"Đã nhập hôm nay (NCC)" cho báo cáo "Top bán chạy đang
// tồn kho = 0" (bc-ton-kho-0.md) — KHÔNG cần DBA xây VIEW/job riêng mới cho
// 2 cột này (trước đó dự kiến domain riêng `chonhap_ncc`/`danhap_ncc` CHƯA
// từng được xây thật).
//
// CÔNG THỨC — ĐÚNG công thức ĐÃ XÁC NHẬN, đang chạy thật ở báo cáo "So sánh
// đặt–nhận" (`lib/purchaseOrderRunner.js:aggregateByOrder()`), KHÔNG phải
// công thức mới: với MỖI đơn (nhóm theo BU_ID + SoDon + MaHangHienThi),
// SoLuongTheoDon = tổng SL các dòng ĐẶT (LoaiGiaoDich 130/330),
// SoLuongThucNhan = tổng SL các dòng NHẬN (133/333) CÙNG đơn đó (xử lý đúng
// trường hợp 1 đơn nhận NHIỀU LẦN). "Chờ nhập" của 1 đơn = phần dương của
// (SoLuongTheoDon - SoLuongThucNhan) — CLAMP VỀ 0 THEO TỪNG ĐƠN TRƯỚC KHI
// cộng dồn nhiều đơn lại (đơn khác bị nhận THỪA do nhập sai KHÔNG được phép
// "bù" cho đơn đang thiếu hàng của SKU khác, đó là 2 vấn đề độc lập) — rồi
// CỘNG DỒN qua mọi đơn ĐẶT trong `pendingWindowDays` ngày gần nhất (mặc
// định 90 — đơn đặt quá 90 ngày vẫn chưa nhận coi như không còn ý nghĩa
// "đang chờ nhập" thực tế nữa, theo thống nhất với người dùng bản 9.95).
// "Đã nhập hôm nay" = tổng SL mọi dòng `133`/`333` có EventDate = đúng hôm nay,
// KHÔNG cần nhóm theo đơn (chỉ cần tổng đã về trong ngày).
//
// SỬA bản 14.97: trước đây coi nhầm `133` là ĐẶT (nó là NHẬP hàng mua riêng, người dùng xác nhận bản 10.12) và chỉ tìm đơn theo `133`. Hậu quả:
// đơn mua riêng đã nhận đủ 40 vẫn ghi "chờ nhập 80", đơn mua chung chưa giao thì để trống. Cả 2 câu còn bỏ dòng trùng do job Live và job Lịch sử
// cùng lưu 1 phiếu (cùng cách với reportFactsHelpers.js:dedupeReportRows()).
//
// GIỚI HẠN QUAN TRỌNG (đã báo cho người dùng, bản 9.95) — domain
// `don_dat_hang` CHỈ có dữ liệu từ NHÀ CUNG CẤP (NCC), KHÔNG có "Điều
// chuyển" (chuyển hàng nội bộ giữa chi nhánh) — 2 cột "Chờ nhập (Điều
// chuyển)"/"Đã nhập hôm nay (Điều chuyển)" ở bc-ton-kho-0.md VẪN CẦN domain
// riêng do DBA xây (chưa có), KHÔNG xử lý được bằng helper này.
//
// KHOÁ NỐI (JOIN KEY) — SỬA LẠI bản 11.70 (theo yêu cầu người dùng, nguyên
// văn: "Doanh thu, nhập hàng đều về kho nên sẽ tính theo mã kho, còn BU_ID
// và mã điểm dùng để hiển thị..." — xem chú thích đầy đủ ở
// lib/purchaseOrderRunner.js VÀ VIEW `dbo.vw_DonDatHangChiNhanh`). VIEW
// nay CÓ SẴN cột `MaKho` (STK_ID thô) — domain `don_dat_hang` gắn TRỰC TIẾP
// theo MaKho + MaHangHienThi, ĐÚNG format entityCode "<STK_ID>_<SkuCode>"
// domain `banhang_sku`/`tonkho_sku` dùng — KHÔNG CÒN CẦN dịch BU_ID → mã
// Điểm → (các) STK_ID (MaStkMoi) qua "Ánh xạ Điểm - STK_ID" nữa cho đường
// chính. `diemMapping` CHỈ còn dùng làm DỰ PHÒNG (buIdToMaDiem) cho dòng
// CŨ đồng bộ TRƯỚC bản 11.70 (VIEW lúc đó chưa có cột MaKho, Dimensions
// không có khoá này) — resync đầy đủ sau khi lên bản 11.70 sẽ dần loại bỏ
// hẳn nhu cầu dự phòng này.
//
// KHÔNG CÒN BỎ QUA dòng nào chỉ vì BU_ID chưa khai "BuId" tường minh (khác
// HẲN hành vi trước bản 11.70) — chỉ dòng nào vừa thiếu MaKho vừa không dự
// phòng được qua BU_ID mới bị bỏ qua (cực hiếm, dữ liệu rác).
const { sql } = require('../db');
const { loadDiemStkMapping } = require('./diemStkMapping');
const { todayUTC } = require('./reportFactsHelpers');

const DON_DAT_HANG_DOMAIN = 'don_dat_hang';
const DEFAULT_PENDING_WINDOW_DAYS = 90;

function dayOnly(d) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// "Chờ nhập (NCC)" — xem công thức đầy đủ ở đầu file. CTE RecentOrders chỉ
// lọc NGÀY ĐẶT (130/330) trong cửa sổ — KHÔNG lọc EventDate của dòng NHẬN (133/333)
// nữa (đã rút kinh nghiệm lỗi bản 9.17 ở purchaseOrderRunner.js: lọc trước
// khi gộp theo đơn làm rụng mất dòng cần ghép cặp) — PerOrder JOIN lại toàn
// bộ dòng đặt VÀ nhận của ĐÚNG những đơn đó, bất kể dòng nhận rơi ngày nào.
// SỬA LỖI HIỆU NĂNG THẬT (bản 11.51, xem dwh/schema.sql cột LoaiGiaoDich/
// SoDon/MaDiem) — TRƯỚC ĐÂY lọc/JOIN/GROUP BY hoàn toàn qua JSON_VALUE()
// tính trực tiếp trong câu lệnh, KHÔNG qua index nào (RecentOrders quét
// HẾT domain đúng cửa sổ ngày để tính JSON_VALUE() từng dòng; PerOrder còn
// JOIN lại `dwh.ReportFacts` theo JSON_VALUE()=JSON_VALUE(), bắt buộc quét
// TOÀN BỘ domain — domain `don_dat_hang` giữ lịch sử nhiều năm, có thể rất
// lớn) — giờ lọc/JOIN/GROUP BY thẳng theo cột persisted-như-không-PERSISTED
// (SoDon/MaDiem/LoaiGiaoDich/MaHangHienThi), SQL Server seek được qua index
// thay vì quét hết. CHỈ đổi CÁCH TRUY VẤN — công thức/kết quả giữ NGUYÊN.
async function queryChoNhapNcc(pool, pendingFrom, today) {
  const req = pool.request();
  req.input('domain', sql.VarChar(50), DON_DAT_HANG_DOMAIN);
  req.input('pendingFrom', sql.Date, pendingFrom);
  req.input('today', sql.Date, today);
  const result = await req.query(`
    SET NOCOUNT ON;
    -- Bảng tạm (bản 15.6): đơn đặt gần đây là vài nghìn đơn, tìm dòng của từng đơn theo chỉ mục SoDon. Viết gộp 1 câu thì SQL Server có lúc dò lại cả nguồn cho từng đơn, chạy gần 1 phút.
    SELECT DISTINCT SoDon, MaDiem AS BuId INTO #RecentOrders
    FROM dwh.ReportFacts WITH (FORCESEEK)
    WHERE Domain = @domain
      AND LoaiGiaoDich IN ('130','330')
      AND EventDate >= @pendingFrom AND EventDate <= @today;
    SELECT * INTO #OrderLines FROM (
      SELECT ro.BuId, ro.SoDon, f.MaHangHienThi, f.MaKho, f.LoaiGiaoDich, f.Measures,
        ROW_NUMBER() OVER (PARTITION BY f.EntityCode, f.EventDate ORDER BY f.SyncedAt DESC, f.Id DESC) AS rn
      FROM #RecentOrders ro
      INNER LOOP JOIN dwh.ReportFacts f WITH (FORCESEEK)
        ON f.SoDon = ro.SoDon
        AND f.MaDiem + N'' = ro.BuId -- cộng chuỗi rỗng để chỉ được dò theo SoDon, không dò theo MaDiem (30 siêu thị, mỗi lần hàng trăm nghìn dòng)
      WHERE f.Domain = @domain
    ) lines WHERE rn = 1;
    WITH PerOrder AS (
      SELECT f.BuId, f.SoDon, f.MaHangHienThi AS SkuCode,
        -- MaKho (bản 11.70) — MAX() thay vì đưa vào RecentOrders/JOIN key,
        -- TRÁNH fan-out nếu 1 đơn (hiếm) có dòng lệch MaKho — xem chú thích
        -- đầu file. 1 đơn thực tế chỉ về đúng 1 kho nên MAX() luôn đúng.
        MAX(f.MaKho) AS MaKho,
        SUM(CASE WHEN f.LoaiGiaoDich IN ('130','330')
                 THEN CAST(JSON_VALUE(f.Measures, '$.SoLuong') AS DECIMAL(18,4)) ELSE 0 END) AS SoLuongTheoDon,
        SUM(CASE WHEN f.LoaiGiaoDich IN ('133','333')
                 THEN CAST(JSON_VALUE(f.Measures, '$.SoLuong') AS DECIMAL(18,4)) ELSE 0 END) AS SoLuongThucNhan
      FROM #OrderLines f
      GROUP BY f.BuId, f.SoDon, f.MaHangHienThi
    )
    SELECT BuId, MaKho, SkuCode,
      SUM(CASE WHEN SoLuongTheoDon - SoLuongThucNhan > 0 THEN SoLuongTheoDon - SoLuongThucNhan ELSE 0 END) AS ChoNhap
    FROM PerOrder
    WHERE SkuCode IS NOT NULL
    GROUP BY BuId, MaKho, SkuCode
  `);
  return result.recordset;
}

// "Đã nhập hôm nay (NCC)" — tổng SL dòng 133/333 đúng hôm nay, không cần nhóm
// theo đơn (chỉ cần tổng đã về trong ngày, không quan tâm đơn nào).
async function queryDaNhapHomNayNcc(pool, today) {
  const req = pool.request();
  req.input('domain', sql.VarChar(50), DON_DAT_HANG_DOMAIN);
  req.input('today', sql.Date, today);
  const result = await req.query(`
    SELECT MaDiem AS BuId, MaKho, MaHangHienThi AS SkuCode,
      SUM(CAST(JSON_VALUE(Measures, '$.SoLuong') AS DECIMAL(18,4))) AS DaNhap
    FROM (
      SELECT MaDiem, MaKho, MaHangHienThi, Measures,
        ROW_NUMBER() OVER (PARTITION BY EntityCode, EventDate ORDER BY SyncedAt DESC, Id DESC) AS rn
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain AND EventDate = @today
        AND LoaiGiaoDich IN ('133','333')
        AND MaHangHienThi IS NOT NULL
    ) lines
    WHERE rn = 1
    GROUP BY MaDiem, MaKho, MaHangHienThi
  `);
  return result.recordset;
}

// loadLatestReceivedDateByEntity (bản 10.3, theo yêu cầu người dùng —
// "Core stock = 0" thêm NGÀY NHẬP CUỐI tự động) — lấy NGÀY của lần NHẬP
// (`LoaiGiaoDich='333'`) GẦN NHẤT TRONG SỐ ĐÃ CÓ cho đúng mã hàng đó —
// KHÔNG giới hạn trong khung ngày gần đây (mặt hàng Core có thể tồn tại
// lâu, lâu chưa nhập lại — người dùng xác nhận bản 10.3 "không phải NCC
// nhập gần nhất [trong 1 khung ngày hẹp] vì có thể mã hàng tồn tại lâu
// rồi và lâu chưa nhập", CÙNG LÝ DO áp dụng cho ngày nhập cuối).
//
// SỬA bản 11.61 (theo yêu cầu người dùng, kèm file Excel export thật —
// "Ngày nhập cuối" trong báo cáo "Core stock = 0" luôn RỖNG vì
// `lastReceivedDomain: 'core_ngay_nhap_cuoi'` KHAI SẴN tên domain nhưng
// CHƯA TỪNG có job/VIEW thật nào đồng bộ domain đó — "Bỏ cột mã ncc, nhà
// cung cấp và luồng giao hàng") — HÀM NÀY đổi mục đích từ "tra Mã NCC/Tên
// NCC" (KHÔNG còn dùng, đã bỏ 3 cột đó khỏi báo cáo — xem
// lib/coreZeroStockRunner.js) sang TRẢ VỀ NGÀY NHẬP CUỐI, dùng CHUNG ĐÚNG
// nguồn dữ liệu `don_dat_hang` đã có sẵn (không cần DBA xây VIEW/job mới).
//
// ‼️ LƯU Ý HIỆU NĂNG ‼️ domain `don_dat_hang` có "Giữ lịch sử theo ngày"
// (KeepHistory=1), có thể tích luỹ RẤT NHIỀU dòng qua nhiều năm — quét
// KHÔNG giới hạn ngày (đúng yêu cầu nghiệp vụ, không bounded được) có thể
// CHẬM trên domain lớn. Lọc/PARTITION BY dùng cột persisted-như-không-
// PERSISTED LoaiGiaoDich/MaDiem/MaHangHienThi (xem dwh/schema.sql), SQL
// Server seek thẳng theo `LoaiGiaoDich='333'` (tập con NHỎ HƠN NHIỀU so
// với TOÀN domain gồm cả dòng đặt 130/133/330) thay vì quét hết + tính
// JSON_VALUE() từng dòng — vẫn KHÔNG giới hạn ngày (đúng yêu cầu nghiệp
// vụ), chỉ đổi CÁCH LỌC/PARTITION cho nhanh hơn, không đổi kết quả.
//
// SỬA LỖI HIỆU NĂNG THẬT (bản 11.64, người dùng báo "Core stock = 0
// (Mart/Minimart)"/"Top 50 mặt hàng tồn kho trong ngày <=0 (Top 50 SL bán trên chuỗi)" chậm/timeout trên
// production sau khi bản 11.61 thêm HÀM NÀY) — lúc bản 11.61 thêm hàm,
// CHƯA thêm index composite đúng mẫu lọc/PARTITION BY của nó (3 index đơn
// cột LoaiGiaoDich/MaDiem/MaHangHienThi hiện có không đủ, buộc SQL Server
// key-lookup lại cho mỗi dòng khớp LoaiGiaoDich='333') — xem
// `IX_ReportFacts_LoaiGiaoDich_MaDiem_MaHangHienThi` mới thêm ở
// dwh/schema.sql, ĐÚNG lớp lỗi/cách sửa như bản 9.87 (không phải 11.51 —
// đó là lớp lỗi khác, JSON_VALUE() không SARGable, đã sửa trước đó).
//
// SỬA LỖI THẬT (bản 11.69, theo yêu cầu người dùng, kèm file Excel export
// thật — "Ngày nhập cuối" vẫn THIẾU/sai sau bản 11.61/11.64, người dùng
// xác nhận: "Ngày nhập cuối theo mã hàng là ở STRANS, loại GD là 133 và
// 333") — bản 11.61 CHỈ lọc `LoaiGiaoDich = '333'` (nhập hàng mua CHUNG
// qua Fuji), BỎ SÓT `'133'` (nhập hàng mua RIÊNG — xem bc-don-dat-hang.md:
// `130`=Đặt hàng mua riêng, `133`=NHẬP HÀNG mua riêng, `330`=Đặt hàng mua
// chung, `333`=NHẬP HÀNG mua chung) — ĐÚNG 2 mã `133`/`333` mới là "nhập
// hàng" thật, `130`/`330` chỉ là "đặt hàng" (chưa chắc đã nhận hàng) —
// mirror ĐÚNG `transCode: ['133','333']` đã dùng cho báo cáo "Đơn nhập
// hàng" (`bc-don-nhap-hang`, xem `lib/purchaseOrderRunner.js`/
// "bc-don-dat-hang.md"). Đổi `LoaiGiaoDich = '333'` thành
// `LoaiGiaoDich IN ('133','333')` — index composite bản 11.64 VẪN dùng
// được (SQL Server seek 2 lần, 1 lần/giá trị IN, rồi gộp), KHÔNG cần đổi
// index.
async function loadLatestReceivedDateByEntity(pool) {
  const req = pool.request();
  req.input('domain', sql.VarChar(50), DON_DAT_HANG_DOMAIN);
  const result = await req.query(`
    WITH NhapHang AS (
      SELECT
        MaDiem AS BuId,
        MaKho,
        MaHangHienThi AS SkuCode,
        EventDate,
        -- MaKho vào PARTITION BY (bản 11.70) — tách riêng "lần nhập gần
        -- nhất" theo TỪNG KHO thay vì theo mã Điểm gộp chung (1 mã Điểm có
        -- thể có nhiều kho/STK_ID) — khớp đúng quy tắc "nhập hàng tính
        -- theo mã kho". Dòng cũ (đồng bộ TRƯỚC bản 11.70, MaKho NULL) tự
        -- rơi vào 1 nhóm PARTITION riêng (SQL Server coi NULL=NULL khi so
        -- khớp PARTITION BY) — vẫn tính đúng "gần nhất" trong nhóm đó, xử
        -- lý dự phòng ở tầng JS (loadLatestReceivedDateMapByEntity()).
        ROW_NUMBER() OVER (
          PARTITION BY MaKho, MaDiem, MaHangHienThi
          ORDER BY EventDate DESC
        ) AS rn
      FROM dwh.ReportFacts WITH (FORCESEEK)
      WHERE Domain = @domain
        AND LoaiGiaoDich IN ('133','333')
        AND MaHangHienThi IS NOT NULL
    )
    SELECT BuId, MaKho, SkuCode, EventDate FROM NhapHang WHERE rn = 1
  `);
  return result.recordset;
}

// Dịch (BU_ID, SkuCode) -> EntityCode "<STK_ID>_<SkuCode>", trả Map thẳng
// EventDate (ngày nhập cuối) — dùng CHUNG diemMapping ĐÃ NẠP SẴN từ nơi
// gọi (coreZeroStockRunner.js đã tự nạp cho mục đích khác, tránh nạp lại
// 2 lần/lượt chạy).
async function loadLatestReceivedDateMapByEntity(pool, diemMapping) {
  const rows = await loadLatestReceivedDateByEntity(pool);
  const buIdToMaDiem = new Map();
  for (const [maDiem, info] of diemMapping) {
    if (info.buId) buIdToMaDiem.set(info.buId, maDiem);
  }
  const map = new Map();
  for (const row of rows) {
    if (!row.SkuCode) continue;
    // bản 11.70 — ƯU TIÊN MaKho (STK_ID) làm entityCode TRỰC TIẾP, KHÔNG
    // cần dịch qua mã Điểm/MaStkMoi nữa (xem chú thích "KHOÁ NỐI" đầu
    // file). DỰ PHÒNG qua BU_ID CHỈ cho dòng CŨ (đồng bộ trước bản 11.70,
    // VIEW lúc đó chưa có cột MaKho) — sẽ tự hết dần sau khi resync đầy đủ.
    // .trim() (bản 11.71) — m.STK_ID trong VIEW nguồn là CHAR cố định độ dài
    // (DSMART16), có thể đệm khoảng trắng cuối chuỗi giống lỗi đã gặp ở
    // loadLatestDimensionsForDomain() (bản 9.58) — khoá nối PHẢI khớp CHÍNH
    // XÁC ký tự với c.MaChiNhanh bên lib/coreZeroStockRunner.js (đã tự trim
    // qua loadLatestDimensionsForDomain()), không trim ở đây sẽ lệch khoá.
    if (row.MaKho) {
      const maKho = String(row.MaKho).trim();
      map.set(`${maKho}_${row.SkuCode}`, row.EventDate);
      continue;
    }
    const maDiem = buIdToMaDiem.get(row.BuId);
    if (!maDiem) continue; // Không dịch được qua cả MaKho lẫn BU_ID — bỏ qua, không đoán bừa
    const info = diemMapping.get(maDiem);
    if (!info || !info.maStkMoi.length) continue;
    for (const stk of info.maStkMoi) {
      if (!map.has(`${stk}_${row.SkuCode}`)) map.set(`${stk}_${row.SkuCode}`, row.EventDate);
    }
  }
  return map;
}

// Dịch (BU_ID, SkuCode) -> (các) EntityCode "<STK_ID>_<SkuCode>" — xem chú
// thích "KHOÁ NỐI" ở đầu file cho lý do 1 BU_ID có thể giãn ra nhiều
// entityCode. Dùng gán (=), KHÔNG cộng dồn (+=) — mỗi entityCode "nhân bản"
// đại diện ĐÚNG 1 giá trị gốc của mã Điểm đó, không phải nhiều giá trị
// khác nhau cần gộp.
function expandToEntityMap(rows, qtyField, buIdToMaDiem, diemMapping) {
  const map = new Map();
  for (const row of rows) {
    if (!row.SkuCode) continue;
    const qty = Number(row[qtyField]) || 0;
    // bản 11.70 — ưu tiên MaKho, dự phòng BU_ID — xem chú thích đầy đủ ở
    // loadLatestReceivedDateMapByEntity(). .trim() (bản 11.71) — cùng lý do
    // trim ở loadLatestReceivedDateMapByEntity() (khớp khoá với
    // lib/topSellingZeroStockRunner.js:row.BranchCode).
    if (row.MaKho) {
      const maKho = String(row.MaKho).trim();
      map.set(`${maKho}_${row.SkuCode}`, qty);
      continue;
    }
    const maDiem = buIdToMaDiem.get(row.BuId);
    if (!maDiem) continue; // Không dịch được qua cả MaKho lẫn BU_ID — bỏ qua, không đoán bừa
    const info = diemMapping.get(maDiem);
    if (!info || !info.maStkMoi.length) continue;
    for (const stk of info.maStkMoi) {
      map.set(`${stk}_${row.SkuCode}`, qty);
    }
  }
  return map;
}

// pool PHẢI là pool DWH (đọc dwh.ReportFacts) — KHÁC pool ETL_DIEM_STK mà
// loadDiemStkMapping() tự mở riêng, không cần truyền vào đây.
async function loadDonDatHangPendingReceivedByEntity(pool, { today, pendingWindowDays } = {}) {
  const todayDay = dayOnly(today || todayUTC());
  const windowDays = Number.isFinite(Number(pendingWindowDays)) && Number(pendingWindowDays) > 0
    ? Number(pendingWindowDays) : DEFAULT_PENDING_WINDOW_DAYS;
  const pendingFrom = new Date(todayDay);
  pendingFrom.setUTCDate(pendingFrom.getUTCDate() - windowDays);

  const [choNhapRows, daNhapRows, diemMapping] = await Promise.all([
    queryChoNhapNcc(pool, pendingFrom, todayDay),
    queryDaNhapHomNayNcc(pool, todayDay),
    loadDiemStkMapping()
  ]);

  const buIdToMaDiem = new Map();
  for (const [maDiem, info] of diemMapping) {
    if (info.buId) buIdToMaDiem.set(info.buId, maDiem);
  }

  return {
    choNhapNccByEntity: expandToEntityMap(choNhapRows, 'ChoNhap', buIdToMaDiem, diemMapping),
    daNhapNccByEntity: expandToEntityMap(daNhapRows, 'DaNhap', buIdToMaDiem, diemMapping)
  };
}

module.exports = { loadDonDatHangPendingReceivedByEntity, DEFAULT_PENDING_WINDOW_DAYS, loadLatestReceivedDateMapByEntity };
