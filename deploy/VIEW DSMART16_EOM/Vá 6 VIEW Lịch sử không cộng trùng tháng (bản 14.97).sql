-- Vá 6 VIEW Lịch sử để không cộng trùng tháng (bản 14.97)
-- ============================================================================
-- Máy chủ 172.16.70.20, CSDL DSMART16_EOM. Mở trong SSMS, bấm Execute, chạy lại nhiều lần được.
-- 6 VIEW: V_HCRC_DOANHTHU_NGANHHANG, V_HCRC_NHAPHANG_NGANHHANG, V_HCRC_DOANHTHU_SKU_NGANHHANG, V_HCRC_DOANHTHU_THE_CHINHANH, vw_KhachHangGiaoDich,
-- vw_KhachHangNganhHang; và 5 thủ tục dựng lại chúng hàng tháng.
-- KHÔNG đụng V_HCRC_DOANHTHU_CHINHANH, V_HCRC_GIAODICH_CHINHANH của 4 báo cáo "Doanh thu cuối ngày".
-- Vì sao: DSMART từng chốt tháng 11/2026 sang STRANS_202611 mà không xoá trong STRANS_EOM, 6 VIEW này cộng cả 2 nơi.
-- V_HCRC_NHAPHANG_NGANHHANG thêm mã 317 (nhập khuyến mại giá 0 đồng), giống VIEW cùng tên trên DSMART16 từ bản 14.11: trước đó số lượng nhập của tháng đã đóng thiếu phần này.
-- Chỉ là bản ghép các đoạn dành cho DSMART16_EOM từ 5 file VIEW gốc, sửa công thức thì sửa ở file gốc:
--   "VIEW DSMART16_EOM/": Doanh thu-Nhập hàng theo Ngành hàng, Khách hàng giao dịch, Khách hàng theo ngành hàng
--   "VIEW DSMART16 (trung tâm)/": Doanh thu theo Mã hàng-Ngành hàng (Script B), Doanh thu theo Thẻ chi nhánh (Script B)
-- ============================================================================
USE DSMART16_EOM;
GO

DECLARE @sqlDoanhThuSrc NVARCHAR(MAX);

-- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC (xem Script B) — thiếu ép kiểu này
-- STRING_AGG suy luận nhầm kiểu ngắn, lỗi "aggregation result exceeded the
-- limit of 8000 bytes" khi ghép đủ ~93 bảng. Lọc TRANS_CODE/STATUS NGAY
-- TRONG từng bảng con — khớp ĐÚNG công thức VIEW Live
-- (V_HCRC_DOANHTHU_NGANHHANG trên DSMART16): STATUS<>'D', 5 mã bán/trả hàng
-- + '318' (hàng hỏng hủy, bản 9.68).
-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sqlDoanhThuSrc = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlDoanhThuView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_NGANHHANG AS
SELECT
    d.STK_ID + ''_'' + sd.DEPT_ID AS MaThucThe,
    d.STK_ID,
    sd.DEPT_ID,
    dl.DEPT_NAME_U AS TenNganhHang,
    CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM (' + @sqlDoanhThuSrc + N') d
JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = d.SKU_ID
LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
GROUP BY d.STK_ID, sd.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlDoanhThuView;
GO

DECLARE @sqlNhapHangSrc NVARCHAR(MAX);

-- SỬA bản 11.74 (theo yêu cầu người dùng, 01/12/2026 — "nghiệp vụ báo bị
-- lệch số") — TRANS_CODE IN ('133','333') (TRƯỚC ĐÂY chỉ '333') — khớp
-- ĐÚNG VIEW Live (V_HCRC_NHAPHANG_NGANHHANG trên DSMART16, sửa đồng thời
-- bản 11.74) + bc-don-dat-hang.md (nguồn nhập hàng xác nhận là STRANS,
-- không phải RV_ORDER). THÊM TRANS_CODE vào SELECT inner (để SUM(CASE...)
-- tách 133/333 ở outer) — GIỮ NGUYÊN GROUP BY outer (không thêm
-- TRANS_CODE — cùng lý do đã ghi ở VIEW Live, tránh phá EntityCode).
-- Bản 11.88 — MỞ RỘNG thêm 4 mã trả lại ('114'/'115'/'314'/'315').
-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sqlNhapHangSrc = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE TRANS_CODE IN (''133'',''333'',''114'',''115'',''314'',''315'',''317'') AND STATUS NOT IN (''D'',''E'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

-- Bản 11.88 — TRỪ TRỰC TIẾP 4 mã trả lại vào SoLuongNhap/GiaTriNhap +
-- THÊM 4 measure breakdown trả lại (xem chú thích đầy đủ ở VIEW Live).
DECLARE @sqlNhapHangView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_NGANHHANG AS
SELECT
    m.STK_ID + ''_'' + sd.DEPT_ID AS MaThucThe,
    m.STK_ID,
    sd.DEPT_ID,
    dl.DEPT_NAME_U AS TenNganhHang,
    CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
    SUM(CASE WHEN m.TRANS_CODE IN (''133'',''333'',''317'') THEN m.QTY ELSE -m.QTY END) AS SoLuongNhap,
    SUM(CASE WHEN m.TRANS_CODE IN (''133'',''333'',''317'') THEN m.AMOUNT ELSE -m.AMOUNT END) AS GiaTriNhap,
    SUM(CASE WHEN m.TRANS_CODE = ''133'' THEN m.QTY ELSE 0 END) AS SoLuongNhap133,
    SUM(CASE WHEN m.TRANS_CODE = ''133'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap133,
    SUM(CASE WHEN m.TRANS_CODE = ''333'' THEN m.QTY ELSE 0 END) AS SoLuongNhap333,
    SUM(CASE WHEN m.TRANS_CODE = ''333'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap333,
    SUM(CASE WHEN m.TRANS_CODE = ''317'' THEN m.QTY ELSE 0 END) AS SoLuongNhap317,
    SUM(CASE WHEN m.TRANS_CODE = ''317'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap317,
    SUM(CASE WHEN m.TRANS_CODE IN (''114'',''115'') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN (''114'',''115'') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaRieng,
    SUM(CASE WHEN m.TRANS_CODE IN (''314'',''315'') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaChung,
    SUM(CASE WHEN m.TRANS_CODE IN (''314'',''315'') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaChung
FROM (' + @sqlNhapHangSrc + N') m
JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = m.SKU_ID
LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
GROUP BY m.STK_ID, sd.DEPT_ID, dl.DEPT_NAME_U, CAST(m.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlNhapHangView;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildNganhHangView AS
BEGIN
    DECLARE @sqlDoanhThuSrc NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sqlDoanhThuSrc = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlDoanhThuView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_NGANHHANG AS
    SELECT
        d.STK_ID + ''_'' + sd.DEPT_ID AS MaThucThe,
        d.STK_ID,
        sd.DEPT_ID,
        dl.DEPT_NAME_U AS TenNganhHang,
        CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
        SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
    FROM (' + @sqlDoanhThuSrc + N') d
    JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = d.SKU_ID
    LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
    GROUP BY d.STK_ID, sd.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';
    EXEC sp_executesql @sqlDoanhThuView;

    DECLARE @sqlNhapHangSrc NVARCHAR(MAX);
    -- SỬA bản 11.74 — TRANS_CODE IN ('133','333'); bản 11.88 — THÊM
    -- '114'/'115'/'314'/'315' (trả lại), xem chú thích đầy đủ ở khối
    -- DECLARE @sqlNhapHangSrc đầu tiên trong file này.
    SELECT @sqlNhapHangSrc = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE TRANS_CODE IN (''133'',''333'',''114'',''115'',''314'',''315'',''317'') AND STATUS NOT IN (''D'',''E'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlNhapHangView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW dbo.V_HCRC_NHAPHANG_NGANHHANG AS
    SELECT
        m.STK_ID + ''_'' + sd.DEPT_ID AS MaThucThe,
        m.STK_ID,
        sd.DEPT_ID,
        dl.DEPT_NAME_U AS TenNganhHang,
        CAST(m.TRAN_DATE AS DATE) AS WORK_DATE,
        SUM(CASE WHEN m.TRANS_CODE IN (''133'',''333'',''317'') THEN m.QTY ELSE -m.QTY END) AS SoLuongNhap,
        SUM(CASE WHEN m.TRANS_CODE IN (''133'',''333'',''317'') THEN m.AMOUNT ELSE -m.AMOUNT END) AS GiaTriNhap,
        SUM(CASE WHEN m.TRANS_CODE = ''133'' THEN m.QTY ELSE 0 END) AS SoLuongNhap133,
        SUM(CASE WHEN m.TRANS_CODE = ''133'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap133,
        SUM(CASE WHEN m.TRANS_CODE = ''333'' THEN m.QTY ELSE 0 END) AS SoLuongNhap333,
        SUM(CASE WHEN m.TRANS_CODE = ''333'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap333,
        SUM(CASE WHEN m.TRANS_CODE = ''317'' THEN m.QTY ELSE 0 END) AS SoLuongNhap317,
        SUM(CASE WHEN m.TRANS_CODE = ''317'' THEN m.AMOUNT ELSE 0 END) AS GiaTriNhap317,
        SUM(CASE WHEN m.TRANS_CODE IN (''114'',''115'') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaRieng,
        SUM(CASE WHEN m.TRANS_CODE IN (''114'',''115'') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaRieng,
        SUM(CASE WHEN m.TRANS_CODE IN (''314'',''315'') THEN m.QTY ELSE 0 END) AS SoLuongTraMuaChung,
        SUM(CASE WHEN m.TRANS_CODE IN (''314'',''315'') THEN m.AMOUNT ELSE 0 END) AS GiaTriTraMuaChung
    FROM (' + @sqlNhapHangSrc + N') m
    JOIN DSMART16.dbo.SKU_DEF sd ON sd.SKU_ID = m.SKU_ID
    LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sd.DEPT_ID
    GROUP BY m.STK_ID, sd.DEPT_ID, dl.DEPT_NAME_U, CAST(m.TRAN_DATE AS DATE);';
    EXEC sp_executesql @sqlNhapHangView;
END
GO

DECLARE @sql NVARCHAR(MAX);

-- CAST(... AS NVARCHAR(MAX)) BẮT BUỘC — thiếu ép kiểu này STRING_AGG suy
-- luận nhầm kiểu ngắn, lỗi "aggregation result exceeded the limit of 8000
-- bytes" khi ghép đủ ~93 bảng.
-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG AS
SELECT
    d.STK_ID + ''_'' + d.SKU_ID AS MaThucThe,
    d.STK_ID,
    d.SKU_ID                   AS MaHang,
    sk.SKU_CODE                AS MaHangHienThi,
    sk.FULL_NAME_U              AS TenHang,
    sk.DEPT_ID                  AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,
    CAST(d.TRAN_DATE AS DATE)  AS WORK_DATE,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.QTY ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.QTY ELSE 0 END) AS SoLuongBanLe,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM (' + @sql + N') d
JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlView;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildDoanhThuSkuNganhHangView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, SKU_ID, TRAN_DATE, TRANS_CODE, QTY, AMOUNT, SURPLUS FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_DOANHTHU_SKU_NGANHHANG AS
    SELECT
        d.STK_ID + ''_'' + d.SKU_ID AS MaThucThe,
        d.STK_ID,
        d.SKU_ID                   AS MaHang,
        sk.SKU_CODE                AS MaHangHienThi,
        sk.FULL_NAME_U              AS TenHang,
        sk.DEPT_ID                  AS MaNganhHang,
        dl.DEPT_NAME_U               AS TenNganhHang,
        CAST(d.TRAN_DATE AS DATE)  AS WORK_DATE,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.QTY ELSE 0 END) AS SoLuongBan,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.QTY ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.QTY ELSE 0 END) AS SoLuongBanLe,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThu,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
        SUM(CASE WHEN d.TRANS_CODE IN (''211'',''221'',''232'') THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE IN (''212'',''222'') THEN d.SURPLUS ELSE 0 END) AS LaiGop,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanLe,
        SUM(CASE WHEN d.TRANS_CODE = ''211'' THEN d.SURPLUS ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''212'' THEN d.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
        SUM(CASE WHEN d.TRANS_CODE = ''318'' THEN d.AMOUNT + d.SURPLUS ELSE 0 END) AS GiaTriHongHuy
    FROM (' + @sql + N') d
    JOIN DSMART16.dbo.SKU_DEF sk ON sk.SKU_ID = d.SKU_ID
    LEFT JOIN DSMART16.dbo.DEPTLIST dl ON dl.DEPT_ID = sk.DEPT_ID
    GROUP BY d.STK_ID, d.SKU_ID, sk.SKU_CODE, sk.FULL_NAME_U, sk.DEPT_ID, dl.DEPT_NAME_U, CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlView;
END
GO

DECLARE @sql NVARCHAR(MAX);

-- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
-- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
DECLARE @archivedMonths NVARCHAR(MAX);
SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
SELECT @sql = STRING_AGG(
    CAST('SELECT STK_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT, CARD_ID FROM '
    + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
    + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
    ' UNION ALL '
)
FROM sys.tables
WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

DECLARE @sqlView NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_THE_CHINHANH AS
SELECT
    d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
    COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' THEN d.TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' THEN d.TRANS_NUM ELSE NULL END) AS SoBillTotal,
    COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.TRANS_NUM ELSE NULL END)
      - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.TRANS_NUM ELSE NULL END) AS SoBillThe,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END) AS DoanhSoTotal,
    SUM(CASE WHEN d.TRANS_CODE = ''221'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END)
      - SUM(CASE WHEN d.TRANS_CODE = ''222'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END) AS DoanhSoThe
FROM (' + @sql + N') d
GROUP BY d.STK_ID, CAST(d.TRAN_DATE AS DATE);';

EXEC sp_executesql @sqlView;
GO

CREATE OR ALTER PROCEDURE dbo.sp_HCRC_RebuildDoanhThuTheView AS
BEGIN
    DECLARE @sql NVARCHAR(MAX);
    -- Tháng đã có bảng STRANS_YYYYMM riêng thì không lấy trong STRANS_EOM nữa: DSMART từng quên dọn bảng tạm sau khi chốt tháng (11/2026), số bị cộng 2 lần
    -- (bản 14.97, cùng cách với VIEW của "Doanh thu cuối ngày" bản 12.36).
    DECLARE @archivedMonths NVARCHAR(MAX);
    SELECT @archivedMonths = STRING_AGG(CAST(QUOTENAME(SUBSTRING(name, 8, 6), '''') AS NVARCHAR(MAX)), ',')
    FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]';
    SET @archivedMonths = COALESCE(@archivedMonths, '''000000''');
    SELECT @sql = STRING_AGG(
        CAST('SELECT STK_ID, TRAN_DATE, TRANS_NUM, TRANS_CODE, AMOUNT, SURPLUS, VAT_AMT, CARD_ID FROM '
        + QUOTENAME(name) + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE IN (''221'',''222'')'
        + CASE WHEN name = 'STRANS_EOM' THEN ' AND CONVERT(CHAR(6), TRAN_DATE, 112) NOT IN (' + @archivedMonths + ')' ELSE '' END AS NVARCHAR(MAX)),
        ' UNION ALL '
    )
    FROM sys.tables
    WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]' OR name = 'STRANS_EOM';

    DECLARE @sqlView NVARCHAR(MAX) = N'
    CREATE OR ALTER VIEW V_HCRC_DOANHTHU_THE_CHINHANH AS
    SELECT
        d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE,
        COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' THEN d.TRANS_NUM ELSE NULL END)
          - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' THEN d.TRANS_NUM ELSE NULL END) AS SoBillTotal,
        COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''221'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.TRANS_NUM ELSE NULL END)
          - COUNT(DISTINCT CASE WHEN d.TRANS_CODE = ''222'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.TRANS_NUM ELSE NULL END) AS SoBillThe,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END) AS DoanhSoTotal,
        SUM(CASE WHEN d.TRANS_CODE = ''221'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END)
          - SUM(CASE WHEN d.TRANS_CODE = ''222'' AND RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN d.AMOUNT + d.SURPLUS + d.VAT_AMT ELSE 0 END) AS DoanhSoThe
    FROM (' + @sql + N') d
    GROUP BY d.STK_ID, CAST(d.TRAN_DATE AS DATE);';

    EXEC sp_executesql @sqlView;
END
GO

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

-- Kiểm tra: tháng nào hiện ở đây là DSMART chưa dọn, VIEW giờ chỉ lấy ở bảng tháng riêng.
SELECT CONVERT(CHAR(6), e.TRAN_DATE, 112) AS ThangConTrongBangTam, COUNT(*) AS SoDong
FROM dbo.STRANS_EOM e
WHERE EXISTS (SELECT 1 FROM sys.tables t WHERE t.name = 'STRANS_' + CONVERT(CHAR(6), e.TRAN_DATE, 112))
GROUP BY CONVERT(CHAR(6), e.TRAN_DATE, 112);
