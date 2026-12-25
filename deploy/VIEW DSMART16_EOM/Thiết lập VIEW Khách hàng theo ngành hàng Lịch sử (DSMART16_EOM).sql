/* deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng theo ngành hàng Lịch sử (DSMART16_EOM).sql
   ============================================================================
   BẢN 12.12 — Bản "Lịch sử" của "deploy/VIEW DSMART16 (trung tâm)/Thiết
   lập VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql" — ĐỌC file
   đó trước (cùng quy tắc lọc/công thức, không lặp lại giải thích ở đây).

   KỸ THUẬT UNION ALL ~93 bảng STRANS_YYYYMM + STRANS_EOM — MIRROR ĐÚNG
   "Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql" (ĐỐI
   CHIẾU file đó nếu sửa) — khác ở chỗ: (1) UNION thêm cột SKU_ID (cần để
   nối sang SKU_DEF), (2) GROUP BY thêm STK_ID (không gộp theo TRANS_NUM
   vì đây là domain CHI TIẾT theo ngành hàng × siêu thị, không phải theo
   bill).

   SKU_DEF/DEPTLIST CHỈ có ở CSDL `DSMART16`, KHÔNG có ở `DSMART16_EOM` —
   ĐÃ XÁC NHẬN bằng tiền lệ thật cùng dự án (xem "Thiết lập VIEW Doanh
   thu-Nhập hàng theo Ngành hàng Lịch sử (DSMART16_EOM).sql" — JOIN CHÉO
   `DSMART16.dbo.SKU_DEF`/`DSMART16.dbo.DEPTLIST`, CÙNG 1 SQL Server
   instance, đã hoạt động thật) — VIEW dưới đây mirror ĐÚNG cách JOIN CHÉO
   đó, không tạo bảng mới/không giả định lại.

   CHẠY NGUYÊN KHỐI (không chèn GO giữa các dòng).
   ============================================================================ */


-- ============================================================================
-- SCRIPT — chạy trên CSDL `DSMART16_EOM` (Lịch sử)
-- ============================================================================
USE DSMART16_EOM;
GO
DECLARE @sql NVARCHAR(MAX);

-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sql = STRING_AGG(
    CAST('SELECT CARD_ID, SKU_ID, STK_ID, TRAN_DATE, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
    + ' AND CARD_ID IS NOT NULL AND RTRIM(CARD_ID) <> '''''
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

-- RTRIM(CARD_ID/STK_ID) — BẮT BUỘC khớp ĐÚNG VIEW "Live" (xem chú thích
-- đầy đủ ở "Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql",
-- cùng lớp lỗi đã rút kinh nghiệm — lệch khoảng trắng CHAR cố định độ dài
-- làm lib/customerLookup.js/storeScope so khớp sai).
DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.vw_KhachHangNganhHang AS
SELECT
    RTRIM(d.CARD_ID) + ''_'' + RTRIM(CAST(sd.DEPT_ID AS VARCHAR(12))) + ''_'' + RTRIM(d.STK_ID) AS CardDeptStoreKey,
    RTRIM(d.CARD_ID) AS CardId,
    RTRIM(CAST(sd.DEPT_ID AS VARCHAR(12))) AS DeptId,
    dl.DEPT_NAME_U AS TenNganhHang,
    RTRIM(d.STK_ID) AS StkId,
    CAST(d.TRAN_DATE AS DATE) AS TranDate,
    SUM(CASE
          WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT
          WHEN d.TRANS_CODE = ''222'' THEN -(d.AMOUNT + d.SURPLUS + d.VAT_AMT)
          ELSE 0
        END) AS DoanhSo
FROM (' + @sql + N') d
JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = d.SKU_ID
JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
GROUP BY RTRIM(d.CARD_ID), sd.DEPT_ID, dl.DEPT_NAME_U, RTRIM(d.STK_ID), CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlView;
GO

-- Kiểm tra: mở rộng DSMART16_EOM → Views → thấy vw_KhachHangNganhHang.
-- SELECT TOP 20 * FROM dbo.vw_KhachHangNganhHang ORDER BY TranDate DESC;


-- ============================================================================
-- BẢO TRÌ LÂU DÀI (DSMART16_EOM) — QUAN TRỌNG, KHÔNG BỎ QUA
-- ============================================================================
-- Giống hệt lý do ở "Thiết lập VIEW Khách hàng giao dịch Lịch sử
-- (DSMART16_EOM).sql" — chạy lại mỗi khi DSMART16 tự tạo thêm bảng
-- STRANS_YYYYMM mới. Gọi THÊM 1 step vào CHÍNH job "HCRC - Cap nhat lai
-- VIEW V_HCRC_DOANHTHU_CHINHANH" đã có sẵn thay vì tạo job mới.
USE DSMART16_EOM;
GO
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildKhachHangNganhHangView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sql = STRING_AGG(
        CAST('SELECT CARD_ID, SKU_ID, STK_ID, TRAN_DATE, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
        + ' AND CARD_ID IS NOT NULL AND RTRIM(CARD_ID) <> '''''
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW dbo.vw_KhachHangNganhHang AS
    SELECT
        RTRIM(d.CARD_ID) + ''_'' + RTRIM(CAST(sd.DEPT_ID AS VARCHAR(12))) + ''_'' + RTRIM(d.STK_ID) AS CardDeptStoreKey,
        RTRIM(d.CARD_ID) AS CardId,
        RTRIM(CAST(sd.DEPT_ID AS VARCHAR(12))) AS DeptId,
        dl.DEPT_NAME_U AS TenNganhHang,
        RTRIM(d.STK_ID) AS StkId,
        CAST(d.TRAN_DATE AS DATE) AS TranDate,
        SUM(CASE
              WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT
              WHEN d.TRANS_CODE = ''222'' THEN -(d.AMOUNT + d.SURPLUS + d.VAT_AMT)
              ELSE 0
            END) AS DoanhSo
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = d.SKU_ID
    JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
    GROUP BY RTRIM(d.CARD_ID), sd.DEPT_ID, dl.DEPT_NAME_U, RTRIM(d.STK_ID), CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlView;
END
GO

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildKhachHangNganhHangView; — không lỗi là xong.

-- Thêm 1 step gọi procedure trên vào job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (SQL Server Agent → Jobs → đúng tên
-- job → Steps → New Step):
--   Step name: Goi stored procedure sinh lai VIEW Khach hang nganh hang
--   Database:  DSMART16_EOM
--   Command:   EXEC dbo.sp_HCRC_RebuildKhachHangNganhHangView;
-- Chưa có job đó (môi trường mới) — tạo job riêng, xem mẫu đầy đủ
-- "sp_add_job"/"sp_add_jobstep" ở "Thiết lập VIEW Doanh thu theo Thẻ chi
-- nhánh (Script A+B...).sql".
