/* deploy/Thiết lập VIEW Doanh thu-Nhập hàng theo Ngành hàng Lịch sử (DSMART16_EOM).sql
   ============================================================================
   BẢN 9.41+ — "Cùng kỳ năm trước" cho 2 báo cáo "Doanh thu/Nhập hàng theo
   ngành hàng" (xem rp-server/scripts/seedNganhHangReports.js). CÙNG LÝ DO/
   KỸ THUẬT đã áp dụng cho "báo cáo doanh thu cuối ngày.md" Script B + VIEW
   Đơn đặt hàng Lịch sử: domain Live (VIEW V_HCRC_DOANHTHU_NGANHHANG/
   V_HCRC_NHAPHANG_NGANHHANG trên CSDL `DSMART16`) chỉ đọc bảng `STRANS`
   (giao dịch gần đây) — dữ liệu quá khứ nằm ở CSDL RIÊNG `DSMART16_EOM`
   (~93 bảng `STRANS_YYYYMM` + `STRANS_EOM`). FILE NÀY tạo 2 VIEW CÙNG TÊN
   trên `DSMART16_EOM`, UNION ALL toàn bộ các bảng đó (sinh SQL tự động từ
   sys.tables, không gõ tay ~93 tên bảng — mirror kỹ thuật Script B).

   ĐÃ XÁC NHẬN (chạy `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
   WHERE TABLE_NAME IN ('SKU_DEF','DEPTLIST')` trên `DSMART16_EOM` — kết
   quả RỖNG): 2 bảng `SKU_DEF`/`DEPTLIST` (tra ngành hàng) CHỈ có ở CSDL
   `DSMART16`, giống hệt `STOCK`/`SUPPLIER` đã gặp ở Script B/VIEW Đơn đặt
   hàng Lịch sử — VIEW dưới đây JOIN CHÉO `DSMART16.dbo.SKU_DEF`/
   `DSMART16.dbo.DEPTLIST` (CÙNG 1 SQL Server instance, đã có tiền lệ hoạt
   động thật — nếu báo lỗi "Invalid object name", 2 CSDL nằm KHÁC server,
   báo lại để đổi hướng).

   BẢN 9.68 (theo yêu cầu người dùng — Bán lẻ/Bán buôn + hàng hỏng hủy):
   thêm 5 cột `DoanhThuBanLe`/`DoanhThuBanBuon`/`LaiGopBanLe`/`LaiGopBanBuon`/
   `GiaTriHongHuy` vào VIEW `V_HCRC_DOANHTHU_NGANHHANG` — mirror ĐÚNG công
   thức VIEW Live (xem "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục
   2): TRANS_CODE `211`=Bán buôn, `212`=Trả bán buôn, `221`=Bán lẻ,
   `222`=Trả bán lẻ (đã có từ trước, gộp vào "DoanhThu"/"LaiGop" chung —
   giờ THÊM tách riêng theo 2 kênh), `318`=Hàng hỏng hủy (MỚI, giờ mới gộp
   vào WHERE/TRANS_CODE IN). KHÔNG đổi VIEW `V_HCRC_NHAPHANG_NGANHHANG`
   (không có khái niệm Lãi gộp/Bán lẻ-Bán buôn cho nhập hàng).

   ‼️ SỬA bản 11.74 (01/12/2026, theo yêu cầu người dùng — "nghiệp vụ báo
   bị lệch số") ‼️ — VIEW `V_HCRC_NHAPHANG_NGANHHANG` (CẢ 2 chỗ trong file
   này — khối @sqlNhapHangView đầu tiên VÀ bên trong
   `sp_HCRC_RebuildNganhHangView`) MỞ RỘNG `TRANS_CODE = '333'` thành
   `TRANS_CODE IN ('133','333')` (trước đó thiếu hẳn `133` — mua riêng,
   xác nhận bằng dữ liệu thật ~12% giá trị/tháng), THÊM 4 measure tách
   riêng `SoLuongNhap133`/`GiaTriNhap133`/`SoLuongNhap333`/`GiaTriNhap333`
   (GIỮ NGUYÊN GROUP BY — không thêm TRANS_CODE, xem chú thích đầy đủ tại
   khối SQL tương ứng). SAU KHI chạy lại file này, PHẢI chạy lại
   `node etl/scripts/seedNganhHangSync.js --with-history` (thêm measure
   mới vào cấu hình job) RỒI resync lại domain `nhaphang_nganhhang` (CẢ
   Live lẫn Lịch sử) để dữ liệu cũ cũng được tính đủ `133`.

   Sau khi chạy xong file này, chạy:
     node etl/scripts/seedNganhHangSync.js --with-history
   để tạo 2 job đồng bộ "Lịch sử (DSMART16_EOM)" (cùng TargetDomain
   doanhthu_nganhhang/nhaphang_nganhhang với job Live — phân biệt bằng
   SourceSystem khác nhau theo DataSourceId, không đè lên nhau) — rp-server/
   scripts/seedNganhHangReports.js (khối "lastYear") hiện đọc domain Live —
   SAU KHI có job Lịch sử, sửa khối "lastYear" của 2 báo cáo thêm
   `historicalDomain` trỏ đúng domain đó (xem
   lib/compositeReportRunner.js:fetchSplitDomainRows()) để "Cùng kỳ năm
   trước" có số liệu.

   ‼️ SỬA bản 11.88 (02/12/2026, theo yêu cầu người dùng) ‼️ — VIEW
   `V_HCRC_NHAPHANG_NGANHHANG` (CẢ 2 chỗ trong file này — khối
   `@sqlNhapHangSrc`/`@sqlNhapHangView` đầu tiên VÀ bên trong
   `sp_HCRC_RebuildNganhHangView`) MỞ RỘNG TRANS_CODE thêm 4 mã trả lại
   ('114'/'115'=trả lại mua riêng, '314'/'315'=trả lại mua chung), TRỪ
   TRỰC TIẾP vào `SoLuongNhap`/`GiaTriNhap` + THÊM 4 measure breakdown
   trả lại — xem chú thích đầy đủ tại file
   "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Doanh thu-Nhập hàng
   theo Ngành hàng (DSMART16 trung tâm).sql" (CÙNG công thức, chỉ khác kỹ
   thuật UNION ALL nhiều bảng). KHÔNG đổi `V_HCRC_DOANHTHU_NGANHHANG`.
   SAU KHI chạy lại file này, PHẢI chạy lại
   `node etl/scripts/seedNganhHangSync.js --with-history` (thêm 4 measure
   mới vào cấu hình job) RỒI resync lại domain `nhaphang_nganhhang` (CẢ
   Live lẫn Lịch sử — xem hướng dẫn triển khai bản 11.88).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`/`PROCEDURE`.
   ============================================================================ */

USE DSMART16_EOM;
GO

/* ===================== VIEW 1: Doanh thu theo ngành hàng ===================== */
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

/* ===================== VIEW 2: Nhập hàng theo ngành hàng ===================== */
USE DSMART16_EOM;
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

-- Kiểm tra nhanh sau khi chạy — phải thấy số dòng + tổng tiền hợp lý của
-- NĂM TRƯỚC (VIEW Live không có dữ liệu xa vậy), tên ngành hàng KHÔNG lỗi
-- font (đã dùng DEPT_NAME_U), có cả cột DoanhThuBanLe/DoanhThuBanBuon/
-- LaiGopBanLe/LaiGopBanBuon/GiaTriHongHuy (bản 9.68):
SELECT TOP 20 * FROM dbo.V_HCRC_DOANHTHU_NGANHHANG ORDER BY WORK_DATE DESC;
SELECT TOP 20 * FROM dbo.V_HCRC_NHAPHANG_NGANHHANG ORDER BY WORK_DATE DESC;
GO

/* ===================== Tự động chạy lại hàng tháng ===================== */
-- Mỗi khi DSMART16_EOM tự tạo thêm bảng STRANS_YYYYMM mới, 2 VIEW ở trên
-- KHÔNG tự nhận bảng mới (CREATE VIEW chỉ chụp danh sách bảng tại thời
-- điểm chạy) — gói lại thành 1 stored procedure chạy lại cả 2 VIEW, giống
-- hệt sp_HCRC_RebuildDoanhThuView/sp_HCRC_RebuildDonDatHangView đã có.
USE DSMART16_EOM;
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

-- Chạy thử ngay: EXEC dbo.sp_HCRC_RebuildNganhHangView; -- không lỗi là xong.

/* ===================== Job SQL Server Agent (tuỳ chọn, khuyên dùng) =====================
   Giống hệt job đã tạo cho sp_HCRC_RebuildDoanhThuView/
   sp_HCRC_RebuildDonDatHangView — nếu đã có 1 trong 2 job đó, CÓ THỂ chỉ
   cần thêm 1 step gọi thêm dbo.sp_HCRC_RebuildNganhHangView vào CÙNG job,
   thay vì tạo job mới. Dưới đây tạo job RIÊNG cho rõ ràng, độc lập. */
USE msdb;
GO
EXEC dbo.sp_add_job
    @job_name = N'HCRC - Cap nhat lai VIEW theo Nganh hang';
GO
EXEC dbo.sp_add_jobstep
    @job_name = N'HCRC - Cap nhat lai VIEW theo Nganh hang',
    @step_name = N'Goi stored procedure sinh lai 2 VIEW',
    @database_name = N'DSMART16_EOM',
    @subsystem = N'TSQL',
    @command = N'EXEC dbo.sp_HCRC_RebuildNganhHangView;';
GO
EXEC dbo.sp_add_schedule
    @schedule_name = N'Hang thang - ngay 2 (Nganh hang)',
    @freq_type = 16,              -- Hàng tháng
    @freq_interval = 2,           -- Ngày 2
    @freq_recurrence_factor = 1,  -- BẮT BUỘC khi @freq_type=16
    @active_start_time = 32000; -- 03:20:00 (lệch giờ so với 2 job rebuild VIEW khác, tránh chạy trùng)
GO
EXEC dbo.sp_attach_schedule
    @job_name = N'HCRC - Cap nhat lai VIEW theo Nganh hang',
    @schedule_name = N'Hang thang - ngay 2 (Nganh hang)';
GO
EXEC dbo.sp_add_jobserver
    @job_name = N'HCRC - Cap nhat lai VIEW theo Nganh hang';
GO

/* Không có SQL Server Agent (bản Express)/không có quyền tạo Job — bỏ qua
   phần Job, chỉ cần có stored procedure ở trên, đặt lịch nhắc DBA tự chạy
   tay EXEC dbo.sp_HCRC_RebuildNganhHangView; mỗi đầu tháng. */
