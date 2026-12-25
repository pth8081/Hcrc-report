/* deploy/VIEW DSMART16_EOM/Thiết lập VIEW Khách hàng giao dịch Lịch sử (DSMART16_EOM).sql
   ============================================================================
   BẢN 12.8 — Bản "Lịch sử" của "deploy/VIEW DSMART16 (trung tâm)/Thiết lập
   VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql" — ĐỌC file đó trước
   (cùng quy tắc lọc/công thức, không lặp lại giải thích ở đây).

   KỸ THUẬT UNION ALL ~93 bảng STRANS_YYYYMM + STRANS_EOM — MIRROR ĐÚNG
   "Script B" của "Thiết lập VIEW Doanh thu theo Thẻ chi nhánh (Script A+B,
   DSMART16 + DSMART16_EOM).sql" (ĐỐI CHIẾU file đó nếu sửa, không viết
   lại kỹ thuật từ đầu) — chỉ khác GROUP BY TRANS_NUM thay vì (STK_ID,
   ngày), vì VIEW này giữ CHI TIẾT từng bill, không gộp theo (chi nhánh,
   ngày).

   CHẠY NGUYÊN KHỐI (không chèn GO giữa các dòng Script B).

   ⚠️ SỬA BẢN 12.34 — BỎ điều kiện lọc `CARD_ID IS NOT NULL` (cả khối SCRIPT
   lẫn stored procedure bảo trì bên dưới) — xem chú thích đầy đủ ở bản
   "Live" (DSMART16 trung tâm), file cùng tên không có "Lịch sử". Chạy xong
   PHẢI resync lại (`node scripts/resyncKhachHangGiaoDichWatermark.js
   --confirm`) — xem hướng dẫn triển khai bản 12.34.
   ============================================================================ */


-- ============================================================================
-- SCRIPT — chạy trên CSDL `DSMART16_EOM` (Lịch sử)
-- ============================================================================
DECLARE @sql NVARCHAR(MAX);

-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sql = STRING_AGG(
    CAST('SELECT TRANS_NUM, CARD_ID, STK_ID, TRAN_DATE, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

-- LoiNhuan = SURPLUS (bản 12.12) — xem chú thích đầy đủ ở VIEW "Live"
-- (DSMART16 trung tâm), cùng công thức/lý do, chỉ khác nguồn UNION ALL.
-- RTRIM(TRANS_NUM/CARD_ID/STK_ID) — BẮT BUỘC khớp ĐÚNG VIEW "Live" (DSMART16
-- trung tâm), vốn RTRIM cả 3 cột (CARD_ID/STK_ID char cố định độ dài, có
-- khoảng trắng đệm) — THIẾU sẽ làm CardId/StkId lịch sử LỆCH khoảng trắng so
-- với Live: lib/customerLookup.js (tra Mã thẻ -> Khách hàng) + storeScope
-- (quyền xem theo siêu thị) đều so khớp CHÍNH XÁC chuỗi, không RTRIM lại ở
-- tầng ứng dụng — LỖI THẬT đã rút kinh nghiệm từ lớp bug GROUP BY/so khớp
-- chuỗi không trim trên dữ liệu char cố định độ dài của DSMART16.
DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.vw_KhachHangGiaoDich AS
SELECT
    RTRIM(d.TRANS_NUM) AS TransNum,
    RTRIM(d.CARD_ID) AS CardId,
    RTRIM(d.STK_ID) AS StkId,
    CAST(d.TRAN_DATE AS DATE) AS TranDate,
    SUM(CASE
          WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT
          WHEN d.TRANS_CODE = ''222'' THEN -(d.AMOUNT + d.SURPLUS + d.VAT_AMT)
          ELSE 0
        END) AS DoanhSo,
    SUM(CASE
          WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS
          WHEN d.TRANS_CODE = ''222'' THEN -d.SURPLUS
          ELSE 0
        END) AS LoiNhuan
FROM (' + @sql + N') d
GROUP BY RTRIM(d.TRANS_NUM), RTRIM(d.CARD_ID), RTRIM(d.STK_ID), CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlView;
GO

-- Kiểm tra: mở rộng DSMART16_EOM → Views → thấy vw_KhachHangGiaoDich.
-- SELECT TOP 20 * FROM dbo.vw_KhachHangGiaoDich ORDER BY TranDate DESC;


-- ============================================================================
-- BẢO TRÌ LÂU DÀI (DSMART16_EOM) — QUAN TRỌNG, KHÔNG BỎ QUA
-- ============================================================================
-- Giống hệt lý do ở "Thiết lập VIEW Doanh thu theo Thẻ chi nhánh..." — chạy
-- lại mỗi khi DSMART16 tự tạo thêm bảng STRANS_YYYYMM mới. Đóng gói thành
-- stored procedure, gọi THÊM 1 step vào CHÍNH job "HCRC - Cap nhat lai
-- VIEW V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (nếu đã tạo) thay vì tạo job mới.
CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildKhachHangGiaoDichView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sql = STRING_AGG(
        CAST('SELECT TRANS_NUM, CARD_ID, STK_ID, TRAN_DATE, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    -- RTRIM — xem chú thích đầy đủ ở khối SCRIPT phía trên (khớp ĐÚNG VIEW
    -- "Live", tránh lệch khoảng trắng CardId/StkId lịch sử vs Live).
    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW dbo.vw_KhachHangGiaoDich AS
    SELECT
        RTRIM(d.TRANS_NUM) AS TransNum,
        RTRIM(d.CARD_ID) AS CardId,
        RTRIM(d.STK_ID) AS StkId,
        CAST(d.TRAN_DATE AS DATE) AS TranDate,
        SUM(CASE
              WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT
              WHEN d.TRANS_CODE = ''222'' THEN -(d.AMOUNT + d.SURPLUS + d.VAT_AMT)
              ELSE 0
            END) AS DoanhSo,
        SUM(CASE
              WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS
              WHEN d.TRANS_CODE = ''222'' THEN -d.SURPLUS
              ELSE 0
            END) AS LoiNhuan
    FROM (' + @sql + N') d
    GROUP BY RTRIM(d.TRANS_NUM), RTRIM(d.CARD_ID), RTRIM(d.STK_ID), CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlView;
END
GO

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildKhachHangGiaoDichView; — không lỗi là xong.

-- Thêm 1 step gọi procedure trên vào job "HCRC - Cap nhat lai VIEW
-- V_HCRC_DOANHTHU_CHINHANH" đã có sẵn (SQL Server Agent → Jobs → đúng tên
-- job → Steps → New Step):
--   Step name: Goi stored procedure sinh lai VIEW Khach hang giao dich
--   Database:  DSMART16_EOM
--   Command:   EXEC dbo.sp_HCRC_RebuildKhachHangGiaoDichView;
-- Chưa có job đó (môi trường mới) — tạo job riêng, xem mẫu đầy đủ
-- "sp_add_job"/"sp_add_jobstep" ở "Thiết lập VIEW Doanh thu theo Thẻ chi
-- nhánh (Script A+B...).sql".
