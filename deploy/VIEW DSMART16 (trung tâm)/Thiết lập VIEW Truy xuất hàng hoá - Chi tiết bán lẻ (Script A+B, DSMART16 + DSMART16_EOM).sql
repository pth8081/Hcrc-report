/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Truy xuất hàng hoá - Chi
   tiết bán lẻ (Script A+B, DSMART16 + DSMART16_EOM).sql
   ============================================================================
   BẢN MỚI, theo yêu cầu người dùng (17/12/2026) — nguồn cho báo cáo MỚI
   "Báo cáo truy xuất hàng hoá" (phòng MKT, xem "bc-truy-xuat-hang-hoa.md").

   MỤC ĐÍCH: với 1 danh sách MÃ HÀNG MKT tự khai (xem
   `etl.TruyXuatHangHoaTargets`, quản lý qua etl-admin), truy ngược lại
   TỪNG BILL đã bán lẻ đúng mã hàng đó — mua ở đâu (siêu thị), giá trị bill,
   khách hàng nào (nếu có Thẻ/App). VIEW này KHÔNG LỌC theo mã hàng (SQL
   VIEW tĩnh, không nhận tham số) — việc lọc đúng danh sách mã hàng admin
   đang theo dõi xảy ra ở TẦNG ETL (`etl/sources/truyXuatHangHoa.js`, câu
   `WHERE SKU_ID IN (...)` động đọc từ `etl.TruyXuatHangHoaTargets` mỗi lượt
   chạy) — xem chú thích đầy đủ tại file đó về lý do KHÔNG đồng bộ liên tục
   cho TOÀN BỘ danh mục.

   KHÁC "Thiết lập VIEW Đơn hàng SKU giá trị cao...sql" (dùng cho "B2B
   trong lẻ") ở 3 điểm:
   1. CHỈ lấy TRANS_CODE 221/222 (bán lẻ + trả hàng bán lẻ) — theo xác nhận
      người dùng "chỉ bán lẻ", KHÔNG lấy bán buôn (211/212).
   2. KHÔNG CÓ sàn giá trị (VIEW kia có `WHERE AMOUNT > 1000000`) — theo
      đúng yêu cầu người dùng "ko cần tiêu chí gì và SL, cứ có phát sinh
      giao dịch là lấy" — AN TOÀN vì phạm vi bù lại bằng danh sách mã hàng
      hẹp ở tầng ETL, không phải vì VIEW này tự giới hạn.
   3. THÊM `CARD_ID` vào GROUP BY (để nhận diện khách hàng qua domain
      `the_khach_hang`/`the_su_dung_app` ở tầng rp-server, xem
      lib/customerLookup.js + lib/customerProfileCore.js) + THÊM
      `DEPT_ID`/`DEPT_NAME_U` (Ngành hàng, JOIN `DEPTLIST` — mirror ĐÚNG
      "Thiết lập VIEW Doanh thu theo Mã hàng-Ngành hàng...sql") + SỐ
      LƯỢNG/GIÁ TRỊ có DẤU ÂM cho dòng trả hàng (222) — "Đơn hàng SKU giá
      trị cao" KHÔNG cần 2 điều này (chỉ phục vụ phát hiện B2B trong lẻ
      theo mã 221, không cần truy khách hàng/trả hàng).

   CÔNG THỨC:
   - "Giá trị" = AMOUNT + SURPLUS (CHƯA gồm VAT, ĐÚNG quy ước "GiaTriDonHang"
     đã dùng ở VIEW "Đơn hàng SKU giá trị cao" — KHÔNG phải quy ước
     "DoanhSo" GỒM VAT của `vw_KhachHangGiaoDich`, 2 khái niệm KHÁC NHAU,
     chọn quy ước ĐƠN GIẢN HƠN vì đây là báo cáo truy xuất/đối chiếu bill,
     không phải báo cáo tài chính) — ÂM cho dòng trả hàng (222).
   - "Số lượng" = QTY, ÂM cho dòng trả hàng (222).
   - KHOÁ 1 DÒNG = (STK_ID, SKU_ID, TRAN_DATE, TRANS_NUM, CARD_ID) — 1
     dòng/bill/mã hàng/siêu thị (1 bill có thể có NHIỀU mã hàng theo dõi
     khác nhau -> ra NHIỀU dòng, đúng tinh thần "1 dòng = 1 (bill, mã
     hàng)" của báo cáo truy xuất).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.

   LƯU Ý — `MaThucThe` (EntityCode) PHẢI RTRIM() cả STK_ID lẫn SKU_ID (và
   CARD_ID) TRƯỚC KHI nối chuỗi — STRANS lưu STK_ID/SKU_ID/CARD_ID dạng
   CHAR cố định độ dài (đệm khoảng trắng bên phải); nối chuỗi RAW (không
   trim) sẽ giữ nguyên khoảng trắng đệm trong MaThucThe, CÙNG LỚP lỗi đã
   gặp thật ở Top 200 Sale (bản 12.96, xem lib/top200SaleRunner.js —
   EntityCode dạng "10011       _292163670000" khiến so khớp EntityCode
   giữa 2 domain bị lệch câm lặng, không báo lỗi gì). Các cột hiển thị
   (STK_ID/MaHang/MaHangHienThi/CardId) ĐÃ RTRIM đúng — chỉ riêng dòng ghép
   MaThucThe là chỗ DUY NHẤT còn sót, đã sửa ngay khi viết VIEW này (chưa
   từng lên production với lỗi này).
   ============================================================================ */

-- ============================================================================
-- SCRIPT A — chạy trên CSDL `DSMART16` (Live)
-- ============================================================================
USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_TRUYXUAT_HANGHOA AS
SELECT
    RTRIM(x.STK_ID) + '_' + RTRIM(x.SKU_ID) + '_' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + '_' + CAST(x.TRANS_NUM AS NVARCHAR(50)) + '_' + ISNULL(RTRIM(x.CARD_ID), 'KHONGTHE') AS MaThucThe,
    RTRIM(x.STK_ID)       AS STK_ID,
    RTRIM(x.SKU_ID)       AS MaHang,
    RTRIM(x.SKU_CODE)     AS MaHangHienThi,
    x.FULL_NAME_U         AS TenHang,
    x.DEPT_ID             AS MaNganhHang,
    x.DEPT_NAME_U         AS TenNganhHang,
    CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
    x.WORK_DATE,
    x.TRANS_CODE          AS TransCode,
    RTRIM(x.CARD_ID)      AS CardId,
    CASE WHEN x.TRANS_CODE = '222' THEN -x.QTY ELSE x.QTY END AS SoLuong,
    CASE WHEN x.TRANS_CODE = '222' THEN -(x.AMOUNT + x.SURPLUS) ELSE x.AMOUNT + x.SURPLUS END AS GiaTri
FROM (
    SELECT s.STK_ID, s.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
        CAST(s.TRAN_DATE AS DATE) AS WORK_DATE, s.TRANS_NUM, s.TRANS_CODE, s.CARD_ID,
        SUM(s.AMOUNT) AS AMOUNT, SUM(s.SURPLUS) AS SURPLUS, SUM(s.QTY) AS QTY
    FROM STRANS s
    JOIN dbo.SKU_DEF sk ON sk.SKU_ID = s.SKU_ID
    LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
    WHERE s.STATUS <> 'D' AND s.TRANS_CODE IN ('221', '222')
    GROUP BY s.STK_ID, s.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
        CAST(s.TRAN_DATE AS DATE), s.TRANS_NUM, s.TRANS_CODE, s.CARD_ID
) x;
GO

-- Kiểm tra: mở rộng DSMART16 → Views → thấy V_HCRC_TRUYXUAT_HANGHOA.
-- SELECT TOP 20 * FROM dbo.V_HCRC_TRUYXUAT_HANGHOA ORDER BY WORK_DATE DESC;


-- ============================================================================
-- SCRIPT B — chạy trên CSDL `DSMART16_EOM` (Lịch sử) — CHẠY TAY 1 LẦN
-- ============================================================================
-- Mirror ĐÚNG kỹ thuật UNION ALL tự động ~93 bảng STRANS_YYYYMM + STRANS_EOM
-- đã dùng ở "Thiết lập VIEW Đơn hàng SKU giá trị cao...sql" — XEM FILE ĐÓ
-- để biết đầy đủ lý do kỹ thuật (cơ chế archivedMonths).
--
-- Chạy NGUYÊN KHỐI (không chèn GO giữa các dòng) — biến @sql dùng chung.
DECLARE @sql NVARCHAR(MAX);

DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000'''); -- chưa có bảng tháng nào -> giá trị giả, không loại trừ gì

SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, CARD_ID, AMOUNT, SURPLUS, QTY FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_TRUYXUAT_HANGHOA AS
SELECT
    RTRIM(x.STK_ID) + ''_'' + RTRIM(x.SKU_ID) + ''_'' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + ''_'' + CAST(x.TRANS_NUM AS NVARCHAR(50)) + ''_'' + ISNULL(RTRIM(x.CARD_ID), ''KHONGTHE'') AS MaThucThe,
    RTRIM(x.STK_ID)       AS STK_ID,
    RTRIM(x.SKU_ID)       AS MaHang,
    RTRIM(x.SKU_CODE)     AS MaHangHienThi,
    x.FULL_NAME_U         AS TenHang,
    x.DEPT_ID             AS MaNganhHang,
    x.DEPT_NAME_U         AS TenNganhHang,
    CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
    x.WORK_DATE,
    x.TRANS_CODE          AS TransCode,
    RTRIM(x.CARD_ID)      AS CardId,
    CASE WHEN x.TRANS_CODE = ''222'' THEN -x.QTY ELSE x.QTY END AS SoLuong,
    CASE WHEN x.TRANS_CODE = ''222'' THEN -(x.AMOUNT + x.SURPLUS) ELSE x.AMOUNT + x.SURPLUS END AS GiaTri
FROM (
    SELECT d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
        CAST(d.TRAN_DATE AS DATE) AS WORK_DATE, d.TRANS_NUM, d.TRANS_CODE, d.CARD_ID,
        SUM(d.AMOUNT) AS AMOUNT, SUM(d.SURPLUS) AS SURPLUS, SUM(d.QTY) AS QTY
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
    LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
    GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
        CAST(d.TRAN_DATE AS DATE), d.TRANS_NUM, d.TRANS_CODE, d.CARD_ID
) x;';

EXEC sp_executesql @sqlView;
GO

-- Kiểm tra: mở rộng DSMART16_EOM → Views → thấy V_HCRC_TRUYXUAT_HANGHOA.
-- SELECT TOP 20 * FROM dbo.V_HCRC_TRUYXUAT_HANGHOA ORDER BY WORK_DATE DESC;


-- ============================================================================
-- BẢO TRÌ LÂU DÀI (DSMART16_EOM) — QUAN TRỌNG, KHÔNG BỎ QUA
-- ============================================================================
-- Giống hệt lý do ở "Thiết lập VIEW Đơn hàng SKU giá trị cao...sql" — Script
-- B phải chạy lại mỗi khi DSMART16 tự tạo thêm bảng STRANS_YYYYMM mới.
-- Đóng gói thành stored procedure RIÊNG, gọi THÊM 1 step vào CHÍNH job
-- "HCRC - Cap nhat lai VIEW V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (KHÔNG tạo
-- job mới).
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildTruyXuatHangHoaView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);

    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');

    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, CARD_ID, AMOUNT, SURPLUS, QTY FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_TRUYXUAT_HANGHOA AS
    SELECT
        RTRIM(x.STK_ID) + ''_'' + RTRIM(x.SKU_ID) + ''_'' + CONVERT(VARCHAR(8), x.WORK_DATE, 112) + ''_'' + CAST(x.TRANS_NUM AS NVARCHAR(50)) + ''_'' + ISNULL(RTRIM(x.CARD_ID), ''KHONGTHE'') AS MaThucThe,
        RTRIM(x.STK_ID)       AS STK_ID,
        RTRIM(x.SKU_ID)       AS MaHang,
        RTRIM(x.SKU_CODE)     AS MaHangHienThi,
        x.FULL_NAME_U         AS TenHang,
        x.DEPT_ID             AS MaNganhHang,
        x.DEPT_NAME_U         AS TenNganhHang,
        CAST(x.TRANS_NUM AS NVARCHAR(50)) AS SoBill,
        x.WORK_DATE,
        x.TRANS_CODE          AS TransCode,
        RTRIM(x.CARD_ID)      AS CardId,
        CASE WHEN x.TRANS_CODE = ''222'' THEN -x.QTY ELSE x.QTY END AS SoLuong,
        CASE WHEN x.TRANS_CODE = ''222'' THEN -(x.AMOUNT + x.SURPLUS) ELSE x.AMOUNT + x.SURPLUS END AS GiaTri
    FROM (
        SELECT d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
            CAST(d.TRAN_DATE AS DATE) AS WORK_DATE, d.TRANS_NUM, d.TRANS_CODE, d.CARD_ID,
            SUM(d.AMOUNT) AS AMOUNT, SUM(d.SURPLUS) AS SURPLUS, SUM(d.QTY) AS QTY
        FROM (' + @sql + N') d
        JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
        LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
        GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U,
            CAST(d.TRAN_DATE AS DATE), d.TRANS_NUM, d.TRANS_CODE, d.CARD_ID
    ) x;';

    EXEC sp_executesql @sqlView;
END
GO

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildTruyXuatHangHoaView; — không lỗi là xong.

-- Thêm 1 step gọi procedure trên vào job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (SQL Server Agent → Jobs → đúng tên
-- job → Steps → New Step):
--   Step name: Goi stored procedure sinh lai VIEW Truy xuat hang hoa
--   Database:  DSMART16_EOM
--   Command:   EXEC dbo.sp_HCRC_RebuildTruyXuatHangHoaView;
