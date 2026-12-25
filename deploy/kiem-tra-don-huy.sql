-- Kiem tra don da huy con sot trong bao cao (quy tac A11). CHI DOC. Chay tren SQL Server 172.16.70.20 (co ca DSMART16 va HCRC_DWH).
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
DECLARE @tu DATE = DATEFROMPARTS(YEAR(GETDATE()), MONTH(GETDATE()), 1), @q NVARCHAR(MAX);
CREATE TABLE #kq93 (n INT, s NVARCHAR(200), KetQua NVARCHAR(1000));

-- 1. VIEW dang chay tren DSMART16 co doc phieu ma khong co dieu kien STATUS
INSERT #kq93
SELECT 1, v.name, N'1. VIEW ' + v.name + CASE WHEN m.definition IS NULL THEN N': khong co quyen xem' WHEN m.definition NOT LIKE N'%STATUS%' THEN N': CHUA BO DON HUY' ELSE N': co dieu kien STATUS' END
FROM DSMART16.sys.views v LEFT JOIN DSMART16.sys.sql_modules m ON m.object_id = v.object_id
WHERE (v.name LIKE 'vw[_]%' OR v.name LIKE 'V[_]HCRC[_]%') AND v.name <> 'vw_TheKhachHang' -- danh muc the khach hang, khong doc phieu
  AND (m.definition IS NULL OR m.definition LIKE N'%STRANS%' OR m.definition LIKE N'%[_]ORDER%' OR m.definition LIKE N'%PMCRDRCV%')
  AND (m.definition IS NULL OR m.definition NOT LIKE N'%STATUS%' OR v.name IN ('vw_BanHangTheoSKU', 'vw_CheckLechThueRVOrder'));

-- 2. Chung tu tra NCC (RV_ORDER 315) theo trang thai
IF COL_LENGTH('DSMART16.dbo.RV_ORDER', 'STATUS') IS NOT NULL
BEGIN
  SET @q = N'INSERT #kq93 SELECT 2, ISNULL(CAST(STATUS AS NVARCHAR(10)), N''trong''), N''2. RV_ORDER 315, trang thai ['' + ISNULL(CAST(STATUS AS NVARCHAR(10)), N''trong'') + N'']: '' + CAST(COUNT(*) AS NVARCHAR(20)) + N'' dong'' FROM DSMART16.dbo.RV_ORDER WHERE TRANS_CODE = ''315'' GROUP BY STATUS';
  EXEC sp_executesql @q;
END
ELSE INSERT #kq93 VALUES (2, N'', N'2. RV_ORDER khong co cot STATUS');

-- 3. Bill thang nay da huy het tren DSMART16 nhung con so trong kho du lieu
SELECT RTRIM(TRANS_NUM) COLLATE DATABASE_DEFAULT AS Bill, CAST(TRAN_DATE AS DATE) AS Ngay, TRANS_CODE AS MaGD
INTO #huy93
FROM DSMART16.dbo.STRANS s
WHERE TRAN_DATE >= @tu AND TRANS_CODE IN ('221', '222', '133', '333')
GROUP BY TRANS_NUM, CAST(TRAN_DATE AS DATE), TRANS_CODE
HAVING MIN(CASE WHEN STATUS = 'D' OR (STATUS = 'E' AND TRANS_CODE IN ('133', '333')) THEN 1 ELSE 0 END) = 1;
INSERT #kq93 SELECT 3, N'0', N'3. Bill da huy tren DSMART16 tu ' + CONVERT(CHAR(10), @tu, 120) + N': ban le ' + CAST(ISNULL(SUM(CASE WHEN MaGD IN ('221', '222') THEN 1 ELSE 0 END), 0) AS NVARCHAR(20))
  + N', nhap hang ' + CAST(ISNULL(SUM(CASE WHEN MaGD IN ('133', '333') THEN 1 ELSE 0 END), 0) AS NVARCHAR(20)) FROM #huy93;
INSERT #kq93 SELECT 3, N'1', N'3. Chan dung khach hang con giu bill da huy: ' + CAST(COUNT(*) AS NVARCHAR(20)) + N' bill, ' + ISNULL(FORMAT(SUM(CAST(JSON_VALUE(f.Measures, '$.DoanhSo') AS FLOAT)), 'N0'), N'0')
FROM HCRC_DWH.dwh.ReportFacts f JOIN #huy93 h ON h.Ngay = f.EventDate AND h.Bill = RTRIM(f.EntityCode) COLLATE DATABASE_DEFAULT AND h.MaGD IN ('221', '222')
WHERE f.Domain = 'khach_hang_giao_dich' AND f.EventDate >= @tu;
INSERT #kq93 SELECT 3, N'2', N'3. B2B trong le (MTD) con giu bill da huy: ' + CAST(COUNT(*) AS NVARCHAR(20)) + N' dong, ' + ISNULL(FORMAT(SUM(CAST(JSON_VALUE(f.Measures, '$.GiaTriDonHang') AS FLOAT)), 'N0'), N'0')
FROM HCRC_DWH.dwh.ReportFacts f JOIN #huy93 h ON h.Ngay = f.EventDate AND h.MaGD = '221' AND h.Bill = RTRIM(JSON_VALUE(f.Dimensions, '$.SoBill')) COLLATE DATABASE_DEFAULT
WHERE f.Domain = 'donhang_sku_caogiatri' AND f.EventDate >= @tu;
INSERT #kq93 SELECT 3, N'3', N'3. Gia nhap PMH con giu phieu da huy: ' + CAST(COUNT(*) AS NVARCHAR(20)) + N' dong'
FROM HCRC_DWH.dwh.ReportFacts f JOIN #huy93 h ON h.Ngay = f.EventDate AND h.MaGD IN ('133', '333') AND CHARINDEX('_' + h.Bill + '_', REPLACE(f.EntityCode, ' ', '') COLLATE DATABASE_DEFAULT) > 0
WHERE f.Domain IN ('pmh_gianhap_thuong', 'pmh_gianhap_km') AND f.EventDate >= @tu;

SELECT KetQua FROM #kq93 ORDER BY n, s;
DROP TABLE #kq93; DROP TABLE #huy93;
