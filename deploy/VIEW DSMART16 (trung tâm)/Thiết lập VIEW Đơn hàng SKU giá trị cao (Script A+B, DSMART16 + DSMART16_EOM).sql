/* ============================================================================
   VIEW "Đơn hàng SKU giá trị cao" (bản 12.37, DSMART16 trung tâm — SỬA LẠI
   NGAY TRONG bản 12.37, trước khi merge, theo yêu cầu người dùng)

   ⚠️ THÊM 3 CỘT MỚI (bản 14.6, theo yêu cầu người dùng 16/12/2026) — sheet
   MỚI "Mã hàng B2B trong bán lẻ" (báo cáo "Doanh thu MTD theo kế hoạch")
   cần liệt kê CHI TIẾT từng đơn hàng đủ điều kiện B2B trong lẻ, không chỉ
   số tổng theo Mã Điểm như trước — cần thêm:
   - `TenHang` = `sk.FULL_NAME_U` — `SKU_DEF` ĐÃ JOIN SẴN (lấy SKU_CODE),
     CHỈ CẦN CHỌN THÊM cột này, KHÔNG JOIN lại (đúng quy tắc CLAUDE.md mục
     "Tên hiển thị... kiểm tra xem bảng danh mục đã JOIN SẴN chưa").
   - `SoBill` = `TRANS_NUM` (ép NVARCHAR) — ĐÃ CÓ SẴN trong `MaThucThe`/
     GROUP BY nhưng CHƯA xuất ra làm 1 CỘT riêng — nay thêm để hiển thị.
   - `SoLuong` = `SUM(QTY)` — THÊM MỚI HOÀN TOÀN vào GROUP BY con (trước đây
     chỉ SUM(AMOUNT)/SUM(SURPLUS), không có SL).
   ⚠️ BẮT BUỘC RESYNC lại domain `donhang_sku_caogiatri` sau khi chạy lại
   VIEW này (xem `etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js`) —
   dữ liệu ĐÃ đồng bộ trước bản này KHÔNG có 3 cột mới (đúng quy tắc CLAUDE.md
   "sửa VIEW không tự cập nhật lại dữ liệu CŨ").

   ⚠️ SỬA LỖI bản 12.43 — phát hiện qua người dùng báo cáo "cột B2B trong
   lẻ luôn = 0 dù dữ liệu đã đồng bộ đủ": VIEW gốc xuất `STK_ID`/`SKU_ID AS
   MaHang` TRỰC TIẾP từ STRANS (cột CHAR cố định độ dài, luôn kèm khoảng
   trắng thừa cuối chuỗi, vd "12801       ") — thiếu RTRIM khiến 2 cột này
   KHÔNG BAO GIỜ khớp được với bảng ánh xạ Điểm (etl.DiemStkMapping)/danh
   sách B2B trong lẻ (etl.B2BTrongLeSkus, cả 2 đều lưu giá trị ĐÃ TRIM) ở
   tầng rp-server (lib/doanhThuMtdKeHoachRunner.js/lib/b2bTrongLeSkus.js)
   — MỌI dòng bị loại khỏi tổng. Đã thêm RTRIM() quanh 2 cột này ở CẢ 3 nơi
   VIEW được định nghĩa trong file (Script A, Script B, stored procedure
   bảo trì) — MỌI VIEW khác trong dự án đã RTRIM đúng 2 cột này từ đầu (vd
   "Thiết lập VIEW Bán buôn chi tiết theo khách hàng...sql"), chỉ riêng
   VIEW này bị bỏ sót khi viết mới ở bản 12.37. KHÔNG đổi cách tính
   `MaThucThe` (vẫn ghép STK_ID/SKU_ID CHƯA trim như cũ) — giữ NGUYÊN khoá
   đồng bộ, tránh phải resync lại toàn bộ domain; job "Live" (đã có
   RescanLookbackDays=7 từ bản 12.42) tự quét lại ĐÚNG giá trị đã trim cho
   ~7 ngày gần nhất mà KHÔNG cần resync tay.

   ⚠️ LƯU Ý QUAN TRỌNG — nếu job "Lịch sử (DSMART16_EOM)" của domain
   `donhang_sku_caogiatri` ĐÃ được tạo (chạy kèm `--with-history`), job đó
   CHỈ tự quét lại 40 ngày gần nhất (RescanLookbackDays=40) — dữ liệu CŨ
   HƠN 40 ngày (phục vụ cột "(M-1)"/"(Y-1)" của khối B2B trong lẻ) sẽ VẪN
   giữ STK_ID/MaHang CHƯA trim VĨNH VIỄN qua lần sửa này (không tự lành
   theo thời gian) — cần 1 lần resync tay riêng cho domain này (xoá dòng +
   reset watermark, ĐÚNG mẫu scripts/resyncDoanhThuNganhHangLive.js) nếu
   muốn sửa dứt điểm cả (M-1)/(Y-1), hiện CHƯA có script này — viết thêm
   nếu người dùng xác nhận cần.

   ⚠️ SỬA LỖI THẬT (bản mới, 10/12/2026, phát hiện qua người dùng báo cáo
   "nghiệp vụ báo có nhiều mã B2B trong lẻ mỗi tháng nhưng báo cáo M/M-1
   đều ra 0", xác nhận bằng SQL thật đối chiếu `SKU_DEF`) — cột `MaHang`
   ở VIEW này xuất `SKU_ID` (mã nội bộ DSMART, vd "292163670000"), TRONG
   KHI `etl.B2BTrongLeSkus.MaHang` (66 mã người dùng khai, vd
   "2002216367") là `SKU_CODE` — 2 ID KHÁC HẲN NHAU, KHÔNG BAO GIỜ khớp
   được (dù dữ liệu KM thật rất nhiều mỗi ngày, xác nhận qua
   `dwh.ReportFacts`/VIEW gốc) — ĐÚNG lớp lỗi "SKU_ID vs SKU_CODE" đã gặp
   nhiều lần ở domain khác (vd `doanhthu_sku_nganhhang`), nhưng VIEW này
   khi viết mới ở bản 12.37 lại KHÔNG JOIN `SKU_DEF` để lấy `SKU_CODE`
   như các VIEW khác đã làm. Đã thêm JOIN `SKU_DEF` + cột MỚI
   `MaHangHienThi` (= `SKU_CODE`, ĐÃ RTRIM) ở CẢ 3 nơi VIEW định nghĩa
   trong file này (Script A, Script B, stored procedure bảo trì) — GIỮ
   NGUYÊN cột `MaHang` (= SKU_ID, không đổi) để KHÔNG phá vỡ `MaThucThe`/
   dữ liệu đã đồng bộ trước đó. `lib/doanhThuMtdKeHoachRunner.js`
   (`fetchB2BTrongLeByMaDiem()`, tầng rp-server) SỬA ĐỒNG THỜI để khớp
   qua CẢ 2 cột `MaHang`/`MaHangHienThi` (mirror đúng kỹ thuật
   `fetchActuals()` ở `lib/pushSaleCore.js`).

   ⚠️ BẮT BUỘC RESYNC LẠI TOÀN BỘ domain `donhang_sku_caogiatri` SAU KHI
   chạy lại VIEW này — dữ liệu ĐÃ đồng bộ trước đó (từ khi job chạy lần
   đầu tới giờ) KHÔNG có cột `MaHangHienThi` (ETL job đồng bộ CHỈ ghi lại
   dimensionColumns đã khai LÚC đồng bộ, không tự thêm cột mới cho dòng
   CŨ) — không resync thì (M)/(M-1)/(Y-1) sẽ VẪN ra 0 dù VIEW đã sửa
   đúng. Xem `etl/scripts/resyncDonHangSkuCaoGiaTriWatermark.js` (viết
   kèm bản sửa này, mirror `resyncDoanhThuSkuNganhHangWatermark.js` —
   CHỈ reset watermark, KHÔNG xoá dữ liệu, MERGE upsert tự backfill cột
   mới) — chạy SAU khi đã chạy lại VIEW + restart `hcrc-etl`.

   MỤC ĐÍCH — theo yêu cầu người dùng: báo cáo "Doanh thu MTD theo kế
   hoạch" cần tách riêng ra khỏi "Bán lẻ" phần doanh thu THỰC RA là mua sỉ
   (khách mua số lượng lớn 1 mã hàng cụ thể qua quầy bán lẻ, KHÔNG qua kênh
   B2B chính thức) — gọi là "B2B trong lẻ". Điều kiện xác định: trong 1
   ĐƠN HÀNG (TRANS_NUM), có 1 mã hàng với giá trị (AMOUNT, CHƯA gồm SURPLUS
   — đã xác nhận với người dùng) vượt 1 NGƯỠNG — ngưỡng này KHÔNG cố định
   (ban đầu 5.000.000đ, người dùng xác nhận có thể đổi, vd 6.000.000đ, bất
   kỳ lúc nào).

   ⚠️ SỬA SO VỚI BẢN ĐẦU (vẫn trong 12.37) — người dùng yêu cầu: "nhỡ sau
   này muốn đổi ngưỡng thì chỉ cần điền vào file upload, không cần đụng tới
   VIEW/code nữa". VIEW này do đó KHÔNG so ngưỡng kinh doanh (5tr/6tr...)
   nữa — ngưỡng kinh doanh chuyển hẳn sang cột `GiaTriDieuKien` (RIÊNG từng
   mã hàng) của bảng `etl.B2BTrongLeSkus`, so sánh HOÀN TOÀN ở tầng
   rp-server (xem lib/b2bTrongLeSkus.js + lib/doanhThuMtdKeHoachRunner.js).

   VIEW này CHỈ còn áp 1 "SÀN KỸ THUẬT" cố định — 1.000.000đ (@sanKyThuat
   dưới đây) — để domain KHÔNG phình to (đồng bộ MỌI đơn hàng/mã hàng có
   giá trị vượt sàn này, dù mã đó CÓ nằm trong danh sách B2B trong lẻ hay
   không — việc đối chiếu danh sách + ngưỡng RIÊNG từng mã + phạm vi áp
   dụng/loại trừ theo siêu thị làm Ở TẦNG ỨNG DỤNG, SAU KHI đã lọc theo sàn
   kỹ thuật này). SÀN NÀY PHẢI LUÔN ≤ ngưỡng kinh doanh THẤP NHẤT đang khai
   trong etl.B2BTrongLeSkus.GiaTriDieuKien — etl/lib/b2bTrongLeSkusImport.js
   CHẶN không cho nhập ngưỡng kinh doanh THẤP HƠN sàn này (xem chú thích ở
   đó). Muốn đặt ngưỡng kinh doanh THẤP HƠN 1.000.000đ (hiếm) mới cần hạ
   sàn này — sửa lại VIEW (cả Script A, Script B, stored procedure bảo trì
   dưới) rồi chạy lại, GIỐNG CÁCH CŨ.

   KHÁC bản đầu Ở CHỖ KHÔNG gộp (SUM) nhiều đơn hàng trong CÙNG 1 ngày của
   CÙNG 1 mã hàng/siêu thị thành 1 dòng nữa — mỗi ĐƠN HÀNG (TRANS_NUM) ra
   1 dòng riêng (MaThucThe ghép thêm NGÀY + TRANS_NUM — ⚠️ BẮT BUỘC ghép
   CẢ NGÀY, KHÔNG CHỈ TRANS_NUM: xem "Thiết lập VIEW Hoá đơn theo khoảng
   giá trị...sql" — TRANS_NUM CHỈ duy nhất khi đi CÙNG mã kho+NGÀY, tự lặp
   lại qua các ngày khác nhau cùng 1 mã kho; thiếu NGÀY trong MaThucThe sẽ
   khiến 2 đơn hàng THẬT KHÁC NHAU ở 2 ngày khác nhau trùng entityCode, bị
   `aggregateDailyRowsByEntity()` (tầng rp-server) CỘNG GỘP lại thành 1 —
   sai cả giá trị so ngưỡng LẪN giá trị cộng dồn hiển thị) — BẮT BUỘC phải
   giữ riêng mỗi đơn như vậy để tầng ứng dụng so ĐÚNG giá trị TỪNG đơn với
   ngưỡng kinh doanh (so sau khi đã gộp nhiều đơn lại thì không tách lại
   được đơn nào đạt, đơn nào không). Đổi tên measure GiaTriB2BTrongLe ->
   GiaTriDonHang (chưa quyết định B2B hay không ở VIEW này nữa — CHỈ là
   "giá trị đơn hàng ứng với mã hàng đó, đã vượt sàn kỹ thuật", quyết định
   THẬT nằm ở rp-server).

   CÔNG THỨC: gộp theo (mã kho, mã hàng, ngày, SỐ ĐƠN HÀNG) để biết ĐÚNG
   giá trị 1 mã hàng trong 1 đơn (1 đơn có thể có NHIỀU dòng cùng 1 mã hàng
   — vd nhiều mức giá/khuyến mãi khác nhau trong cùng 1 lần mua — PHẢI cộng
   dồn các dòng đó lại TRƯỚC khi so ngưỡng, không so từng dòng riêng lẻ).
   Ngưỡng (GiaTriDieuKien, tầng rp-server) ÁP DỤNG cho AMOUNT (chưa gồm
   SURPLUS, theo đúng yêu cầu người dùng) — VIEW vì vậy xuất RIÊNG 2 cột đo
   lường: `AmountSoNguong` = AMOUNT (CHỈ dùng để SO với GiaTriDieuKien ở
   rp-server, KHÔNG dùng để cộng dồn hiển thị) và `GiaTriDonHang` =
   AMOUNT+SURPLUS (ĐÚNG công thức "doanhThu" đang dùng ở MỌI VIEW khác
   trong dự án — CHỈ cộng dồn vào tổng SAU KHI đã so AmountSoNguong qua
   ngưỡng, để cộng/trừ thẳng được với cột "Thực đạt — Bán lẻ"/"Thực đạt —
   B2B" hiện có của báo cáo mà không lệch đơn vị). CHỈ tính TRANS_CODE='221'
   (bán lẻ) — đúng ý nghĩa "trong lẻ" (hiện đang bị TÍNH NHẦM vào Bán lẻ,
   cần tách ra), KHÔNG tính '211'/'232' (vốn đã là bán buôn/B2B từ nguồn,
   không cần tách thêm) hay '212'/'222' (trả hàng).

   MaThucThe = STK_ID + '_' + SKU_ID + '_' + NGÀY (CONVERT yyyyMMdd) + '_' +
   TRANS_NUM — KHÁC domain `doanhthu_sku_nganhhang` (chỉ STK_ID+'_'+SKU_ID,
   vì domain đó gộp theo NGÀY) — ở đây PHẢI thêm CẢ NGÀY LẪN TRANS_NUM để
   mỗi đơn hàng ra 1 dòng riêng, TOÀN CỤC DUY NHẤT (xem giải thích "KHÁC
   bản đầu" ở trên — ⚠️ chỉ thêm TRANS_NUM mà THIẾU NGÀY là SAI, vì
   TRANS_NUM tự lặp lại qua các ngày khác nhau cùng 1 mã kho, xem "Thiết
   lập VIEW Hoá đơn theo khoảng giá trị...sql"). aggregateDailyRowsByEntity()
   (tầng rp-server) dedupe theo (entityCode, ngày) RỒI CỘNG DỒN measures
   của MỌI ngày CHIA SẺ entityCode — entityCode phải TOÀN CỤC DUY NHẤT
   (không chỉ duy nhất trong 1 ngày) để không bị cộng gộp nhầm 2 đơn hàng
   THẬT KHÁC NHAU ở 2 ngày khác nhau.
   ============================================================================ */

-- ============================================================================
-- SCRIPT A — chạy trên CSDL `DSMART16` (Live)
-- ============================================================================
USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_DONHANG_SKU_CAOGIATRI AS
SELECT
    x.STK_ID + '_' + x.SKU_ID + '_' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + '_' + CAST(x.TRANS_NUM AS NVARCHAR(50)) AS MaThucThe,
    -- RTRIM (SỬA LỖI THẬT bản 12.43, phát hiện qua người dùng báo cáo —
    -- xem chú thích đầu file mục "SỬA LỖI bản 12.43") — STK_ID/SKU_ID gốc
    -- là CHAR cố định độ dài, luôn kèm khoảng trắng thừa cuối chuỗi. THIẾU
    -- RTRIM khiến 2 cột này KHÔNG BAO GIỜ khớp được với bảng ánh xạ Điểm
    -- (etl.DiemStkMapping)/danh sách B2B trong lẻ (etl.B2BTrongLeSkus, đã
    -- trim sẵn) ở tầng rp-server — MỌI dòng bị loại, "Thực đạt — B2B trong
    -- lẻ" luôn = 0 bất kể dữ liệu thật. MỌI VIEW khác trong dự án đã RTRIM
    -- đúng 2 cột này (xem "Thiết lập VIEW Bán buôn chi tiết theo khách
    -- hàng...sql") — VIEW này bị bỏ sót khi viết mới ở bản 12.37.
    -- KHÔNG trim trong MaThucThe ở trên (giữ NGUYÊN key cũ, tránh phải
    -- resync lại toàn bộ domain — job Live tự RescanLookbackDays=7 sẽ tự
    -- ghi đè đúng giá trị STK_ID/MaHang đã trim cho ~7 ngày gần nhất).
    RTRIM(x.STK_ID) AS STK_ID,
    RTRIM(x.SKU_ID) AS MaHang,
    -- MaHangHienThi (SỬA LỖI THẬT bản mới — xem chú thích đầu file) =
    -- SKU_CODE (ĐÃ RTRIM), KHÁC HẲN MaHang (=SKU_ID) ở trên — admin khai
    -- 66 mã B2B trong lẻ (etl.B2BTrongLeSkus) bằng SKU_CODE, PHẢI khớp
    -- qua cột NÀY, không phải MaHang.
    RTRIM(x.SKU_CODE) AS MaHangHienThi,
    x.FULL_NAME_U AS TenHang,
    CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
    x.WORK_DATE,
    x.QTY AS SoLuong,
    x.AMOUNT + x.SURPLUS AS GiaTriDonHang,
    x.AMOUNT AS AmountSoNguong,
    x.SURPLUS AS LaiGop -- bản 18.0: lãi gộp của đơn, cho cột "Lãi gộp B2B trong bán lẻ"
FROM (
    SELECT s.STK_ID, s.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(s.TRAN_DATE AS DATE) AS WORK_DATE, s.TRANS_NUM,
        SUM(s.AMOUNT) AS AMOUNT, SUM(s.SURPLUS) AS SURPLUS, SUM(s.QTY) AS QTY
    FROM STRANS s
    -- INNER JOIN (mirror đúng quy ước 2 VIEW khác đã JOIN SKU_DEF —
    -- "Doanh thu theo Mã hàng-Ngành hàng"/"Nhập hàng theo Mã hàng-Ngành
    -- hàng") — đơn hàng với SKU_ID KHÔNG còn tồn tại trong SKU_DEF (mã
    -- hàng đã xoá khỏi danh mục) sẽ bị LOẠI KHỎI VIEW hoàn toàn (khác
    -- hành vi bản cũ, không JOIN gì) — chấp nhận được vì "B2B trong lẻ"
    -- CẦN SKU_CODE để đối chiếu danh sách, mã hàng không còn trong danh
    -- mục thì cũng không khớp được với etl.B2BTrongLeSkus.
    JOIN dbo.SKU_DEF sk ON sk.SKU_ID = s.SKU_ID
    WHERE s.STATUS <> 'D' AND s.TRANS_CODE = '221'
    GROUP BY s.STK_ID, s.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(s.TRAN_DATE AS DATE), s.TRANS_NUM
) x
WHERE x.AMOUNT > 1000000; -- SÀN KỸ THUẬT cố định, KHÔNG phải ngưỡng kinh doanh (xem chú thích đầu file)
GO

-- Kiểm tra: mở rộng DSMART16 → Views → thấy V_HCRC_DONHANG_SKU_CAOGIATRI.
-- SELECT TOP 20 * FROM dbo.V_HCRC_DONHANG_SKU_CAOGIATRI ORDER BY WORK_DATE DESC;


-- ============================================================================
-- SCRIPT B — chạy trên CSDL `DSMART16_EOM` (Lịch sử) — CHẠY TAY 1 LẦN
-- ============================================================================
-- Mirror ĐÚNG kỹ thuật UNION ALL tự động ~93 bảng STRANS_YYYYMM + STRANS_EOM
-- đã dùng ở "Thiết lập VIEW Doanh thu-Giao dịch chi nhánh (Script A+B...).sql"
-- — XEM FILE ĐÓ để biết đầy đủ lý do kỹ thuật, KỂ CẢ cơ chế archivedMonths
-- (bản 12.36, PHÒNG lỗi DSMART archival 1 tháng sang bảng STRANS_YYYYMM
-- riêng nhưng quên xoá khỏi STRANS_EOM, gây cộng trùng dữ liệu — ĐÃ ÁP
-- DỤNG NGAY TỪ ĐẦU ở VIEW MỚI này, không đợi gặp lại sự cố tương tự mới
-- sửa).
--
-- Chạy NGUYÊN KHỐI (không chèn GO giữa các dòng) — biến @sql dùng chung.
DECLARE @sql NVARCHAR(MAX);

-- archivedMonths — xem chú thích đầy đủ ở "Thiết lập VIEW Doanh thu-Giao
-- dịch chi nhánh (Script A+B...).sql" — tự loại khỏi STRANS_EOM mọi THÁNG
-- ĐÃ CÓ SẴN bảng STRANS_YYYYMM riêng (đã archival xong), phòng DSMART quên
-- dọn bảng đệm.
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000'''); -- chưa có bảng tháng nào -> giá trị giả, không loại trừ gì

-- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC — thiếu ép kiểu này STRING_AGG suy
-- luận nhầm kiểu ngắn, lỗi "aggregation result exceeded the limit of 8000
-- bytes" khi ghép đủ ~93 bảng.
SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_NUM, AMOUNT, SURPLUS, QTY FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE = ''221'''
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_DONHANG_SKU_CAOGIATRI AS
SELECT
    x.STK_ID + ''_'' + x.SKU_ID + ''_'' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + ''_'' + CAST(x.TRANS_NUM AS NVARCHAR(50)) AS MaThucThe,
    RTRIM(x.STK_ID) AS STK_ID,
    RTRIM(x.SKU_ID) AS MaHang,
    RTRIM(x.SKU_CODE) AS MaHangHienThi,
    x.FULL_NAME_U AS TenHang,
    CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
    x.WORK_DATE,
    x.QTY AS SoLuong,
    x.AMOUNT + x.SURPLUS AS GiaTriDonHang,
    x.AMOUNT AS AmountSoNguong,
    x.SURPLUS AS LaiGop
FROM (
    SELECT d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE, d.TRANS_NUM,
        SUM(d.AMOUNT) AS AMOUNT, SUM(d.SURPLUS) AS SURPLUS, SUM(d.QTY) AS QTY
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
    GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(d.TRAN_DATE AS DATE), d.TRANS_NUM
) x
WHERE x.AMOUNT > 1000000;'; -- SÀN KỸ THUẬT, giống Script A

EXEC sp_executesql @sqlView;
GO

-- Kiểm tra: mở rộng DSMART16_EOM → Views → thấy V_HCRC_DONHANG_SKU_CAOGIATRI.
-- SELECT TOP 20 * FROM dbo.V_HCRC_DONHANG_SKU_CAOGIATRI ORDER BY WORK_DATE DESC;


-- ============================================================================
-- BẢO TRÌ LÂU DÀI (DSMART16_EOM) — QUAN TRỌNG, KHÔNG BỎ QUA
-- ============================================================================
-- Giống hệt lý do ở "Thiết lập VIEW Doanh thu-Giao dịch chi nhánh..."/
-- "...Doanh thu theo Mã hàng-Ngành hàng..." — Script B phải chạy lại mỗi
-- khi DSMART16 tự tạo thêm bảng STRANS_YYYYMM mới. Đóng gói thành stored
-- procedure RIÊNG, gọi THÊM 1 step vào CHÍNH job "HCRC - Cap nhat lai
-- VIEW V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (KHÔNG tạo job mới).
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildDonHangSkuCaoGiaTriView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);

    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');

    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_NUM, AMOUNT, SURPLUS, QTY FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE = ''221'''
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_DONHANG_SKU_CAOGIATRI AS
    SELECT
        x.STK_ID + ''_'' + x.SKU_ID + ''_'' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + ''_'' + CAST(x.TRANS_NUM AS NVARCHAR(50)) AS MaThucThe,
        RTRIM(x.STK_ID) AS STK_ID,
        RTRIM(x.SKU_ID) AS MaHang,
        RTRIM(x.SKU_CODE) AS MaHangHienThi,
        x.FULL_NAME_U AS TenHang,
        CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
        x.WORK_DATE,
        x.QTY AS SoLuong,
        x.AMOUNT + x.SURPLUS AS GiaTriDonHang,
        x.AMOUNT AS AmountSoNguong,
        x.SURPLUS AS LaiGop
    FROM (
        SELECT d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE, d.TRANS_NUM,
            SUM(d.AMOUNT) AS AMOUNT, SUM(d.SURPLUS) AS SURPLUS, SUM(d.QTY) AS QTY
        FROM (' + @sql + N') d
        JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
        GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, CAST(d.TRAN_DATE AS DATE), d.TRANS_NUM
    ) x
    WHERE x.AMOUNT > 1000000;';

    EXEC sp_executesql @sqlView;
END
GO

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildDonHangSkuCaoGiaTriView; — không lỗi là xong.

-- Thêm 1 step gọi procedure trên vào job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (SQL Server Agent → Jobs → đúng tên
-- job → Steps → New Step):
--   Step name: Goi stored procedure sinh lai VIEW Don hang SKU gia tri cao
--   Database:  DSMART16_EOM
--   Command:   EXEC dbo.sp_HCRC_RebuildDonHangSkuCaoGiaTriView;
