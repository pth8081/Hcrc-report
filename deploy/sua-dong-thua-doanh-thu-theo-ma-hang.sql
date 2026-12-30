/* BO DONG THUA cua nguon "Doanh thu theo ma hang" (domain doanhthu_sku_nganhhang), thang 11/2026: ma hang da huy het tren DSMART ma kho du lieu con so cu.
   May chu 172.16.70.20, CSDL HCRC_DWH.

   LAN 1: de @ThucHien = 0, chay ca file. CHI XEM TRUOC, chua sua gi.
   LAN 2: ket qua lan 1 ghi "DAT" thi doi @ThucHien = 1, chay lai ca file de sua that.

   Dua so cua dong thua ve 0, khong xoa dong. KHONG dung nguon cua 4 bao cao "Doanh thu cuoi ngay", KHONG sua gi tren DSMART.
   Truoc khi sua tu luu so cu vao bang dwh.SaoLuu_DongThuaTheoMaHang. So khong khop thi tu dung, khong sua gi. */
USE HCRC_DWH;
GO
DECLARE @ThucHien BIT = 0;          -- 0 = chi xem truoc, 1 = sua that
DECLARE @Thang CHAR(6) = '202611';  -- thang can sua

SET NOCOUNT ON; SET XACT_ABORT ON; SET LOCK_TIMEOUT 60000;
SET ANSI_NULLS, ANSI_PADDING, ANSI_WARNINGS, ARITHABORT, CONCAT_NULL_YIELDS_NULL, QUOTED_IDENTIFIER ON; SET NUMERIC_ROUNDABORT OFF;
DECLARE @Tu DATE = CAST(@Thang + '01' AS DATE), @Den DATE, @Bang NVARCHAR(200) = N'DSMART16_EOM.dbo.STRANS_' + @Thang, @Loi NVARCHAR(500) = NULL, @SoDong INT = 0, @DaSua INT, @DaXong BIT = 0, @Sql NVARCHAR(MAX);
SET @Den = DATEADD(MONTH, 1, @Tu);
IF OBJECT_ID('tempdb..#kq') IS NOT NULL DROP TABLE #kq;
IF OBJECT_ID('tempdb..#mh') IS NOT NULL DROP TABLE #mh;
IF OBJECT_ID('tempdb..#kho') IS NOT NULL DROP TABLE #kho;
IF OBJECT_ID('tempdb..#ds') IS NOT NULL DROP TABLE #ds;
IF OBJECT_ID('tempdb..#sua') IS NOT NULL DROP TABLE #sua;
CREATE TABLE #kq (Id INT IDENTITY(1,1), KetQua NVARCHAR(1000));
CREATE TABLE #mh (Id BIGINT, Ngay DATE, Kho VARCHAR(30), Sku VARCHAR(60), DT FLOAT, SoNguon INT, Moi INT);
CREATE TABLE #kho (Ngay DATE, Kho VARCHAR(30), Chuan FLOAT, Cu FLOAT);
CREATE TABLE #ds (Ngay DATE, Kho VARCHAR(30), Sku VARCHAR(60));

BEGIN TRY
  IF OBJECT_ID(@Bang) IS NULL SET @Loi = N'khong co bang ' + @Bang + N' (thang chua chot so).';
  IF @Loi IS NULL
  BEGIN
    INSERT #mh SELECT Id, EventDate, RTRIM(LEFT(EntityCode, CHARINDEX('_', EntityCode + '_') - 1)), RTRIM(SUBSTRING(EntityCode, CHARINDEX('_', EntityCode + '_') + 1, 60)), ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.DoanhThu') AS FLOAT), 0),
      COUNT(*) OVER (PARTITION BY EventDate, EntityCode), ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode ORDER BY SyncedAt DESC)
    FROM dwh.ReportFacts WHERE Domain = 'doanhthu_sku_nganhhang' AND EventDate >= @Tu AND EventDate < @Den;
    INSERT #kho SELECT ISNULL(a.Ngay, b.Ngay), ISNULL(a.Kho, b.Kho), ISNULL(a.DT, 0), ISNULL(b.DT, 0)
    FROM (SELECT EventDate AS Ngay, RTRIM(EntityCode) AS Kho, SUM(DT) AS DT FROM (
        SELECT EventDate, EntityCode, ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.doanhThu') AS FLOAT), 0) DT, ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode ORDER BY SyncedAt DESC) Moi
        FROM dwh.ReportFacts WHERE Domain = 'doanhthu_chinhanh' AND EventDate >= @Tu AND EventDate < @Den) x WHERE Moi = 1 GROUP BY EventDate, RTRIM(EntityCode)) a
    FULL JOIN (SELECT Ngay, Kho, SUM(DT) AS DT FROM #mh WHERE Moi = 1 GROUP BY Ngay, Kho) b ON b.Ngay = a.Ngay AND b.Kho COLLATE DATABASE_DEFAULT = a.Kho COLLATE DATABASE_DEFAULT;

    -- Ma con giao dich that tren DSMART o cac kho, cac ngay bi lech (gom ca 318 hong huy)
    SET @Sql = N'INSERT #ds SELECT DISTINCT CAST(TRAN_DATE AS DATE), RTRIM(STK_ID), RTRIM(SKU_ID) FROM ' + @Bang + N' s WITH (NOLOCK)
      WHERE STATUS <> ''D'' AND TRANS_CODE IN (''211'',''221'',''232'',''212'',''222'',''318'') AND TRAN_DATE >= @a AND TRAN_DATE < @b
        AND EXISTS (SELECT 1 FROM #kho k WHERE ABS(k.Cu - k.Chuan) >= 1000 AND k.Ngay = CAST(s.TRAN_DATE AS DATE) AND k.Kho COLLATE DATABASE_DEFAULT = RTRIM(s.STK_ID) COLLATE DATABASE_DEFAULT)';
    EXEC sp_executesql @Sql, N'@a DATE, @b DATE', @a = @Tu, @b = @Den;
  END;

  SELECT m.Id, m.Ngay, m.Kho, m.Sku, m.DT, m.SoNguon, f.Measures AS Cu INTO #sua
  FROM #mh m JOIN #kho k ON k.Ngay = m.Ngay AND k.Kho = m.Kho AND ABS(k.Cu - k.Chuan) >= 1000 JOIN dwh.ReportFacts f ON f.Id = m.Id
  WHERE m.DT <> 0 AND NOT EXISTS (SELECT 1 FROM #ds d WHERE d.Ngay = m.Ngay AND d.Kho = m.Kho AND d.Sku = m.Sku);
  SELECT @SoDong = COUNT(*) FROM #sua;

  INSERT #kq SELECT N'1. Thang ' + @Thang + N' | theo ma hang dang tinh = ' + FORMAT(ISNULL(SUM(Cu), 0), 'N0') + N' | sau khi sua = ' + FORMAT(ISNULL(SUM(Cu), 0) - (SELECT ISNULL(SUM(DT), 0) FROM #sua), 'N0') + N' | doanh thu cuoi ngay = ' + FORMAT(ISNULL(SUM(Chuan), 0), 'N0') FROM #kho;
  INSERT #kq SELECT N'2. Kho ' + k.Kho + N' ngay ' + CONVERT(CHAR(10), k.Ngay, 120) + N' | dang tinh = ' + FORMAT(k.Cu, 'N0') + N' | bo ' + CAST(ISNULL(s.n, 0) AS NVARCHAR) + N' dong thua = ' + FORMAT(ISNULL(s.DT, 0), 'N0') + N' | con lai = ' + FORMAT(k.Cu - ISNULL(s.DT, 0), 'N0') + N' | cuoi ngay = ' + FORMAT(k.Chuan, 'N0')
  FROM #kho k LEFT JOIN (SELECT Ngay, Kho, COUNT(*) n, SUM(DT) DT FROM #sua GROUP BY Ngay, Kho) s ON s.Ngay = k.Ngay AND s.Kho = k.Kho WHERE ABS(k.Cu - k.Chuan) >= 1000 ORDER BY k.Kho, k.Ngay;

  -- Dieu kien duoc sua: sai 1 dieu la dung
  IF @Loi IS NULL AND NOT EXISTS (SELECT 1 FROM #kho WHERE ABS(Cu - Chuan) >= 1000) SET @Loi = N'khong kho nao lech, khong can sua (hoac da sua roi).';
  ELSE IF @Loi IS NULL AND @SoDong > 500 SET @Loi = N'qua nhieu dong thua (' + CAST(@SoDong AS NVARCHAR) + N'), gui lai ket qua de kiem tra.';
  ELSE IF @Loi IS NULL AND EXISTS (SELECT 1 FROM #sua WHERE SoNguon > 1) SET @Loi = N'co ma nam o 2 nguon dong bo.';
  ELSE IF @Loi IS NULL AND EXISTS (SELECT 1 FROM #kho k LEFT JOIN (SELECT Ngay, Kho, SUM(DT) DT FROM #sua GROUP BY Ngay, Kho) s ON s.Ngay = k.Ngay AND s.Kho = k.Kho WHERE ABS(k.Cu - ISNULL(s.DT, 0) - k.Chuan) >= 1000) SET @Loi = N'co kho, ngay sau khi sua van khac doanh thu cuoi ngay (xem muc 2).';

  IF @Loi IS NOT NULL INSERT #kq VALUES (N'3. DUNG LAI, KHONG SUA GI: ' + @Loi);
  ELSE IF @ThucHien = 0 INSERT #kq VALUES (N'3. DAT. Se dua ' + CAST(@SoDong AS NVARCHAR) + N' dong thua ve 0. Chua sua gi. Doi @ThucHien = 1 roi chay lai ca file de sua that.');
  ELSE
  BEGIN
    BEGIN TRAN;
      IF OBJECT_ID('dwh.SaoLuu_DongThuaTheoMaHang') IS NULL
        CREATE TABLE dwh.SaoLuu_DongThuaTheoMaHang (Thang CHAR(6) NOT NULL, Id BIGINT NOT NULL, EntityCode NVARCHAR(100), EventDate DATE, Measures NVARCHAR(MAX), SyncedAt DATETIME2(3), LuuLuc DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME());
      INSERT dwh.SaoLuu_DongThuaTheoMaHang (Thang, Id, EntityCode, EventDate, Measures, SyncedAt) SELECT @Thang, f.Id, f.EntityCode, f.EventDate, f.Measures, f.SyncedAt FROM dwh.ReportFacts f JOIN #sua s ON s.Id = f.Id;
      UPDATE f SET Measures = N'{"SoLuongBan":0,"SoLuongBanLe":0,"DoanhThu":0,"DoanhThuBanLe":0,"DoanhThuBanBuon":0,"LaiGop":0,"LaiGopBanLe":0,"LaiGopBanBuon":0,"GiaTriHongHuy":0}', SyncedAt = SYSUTCDATETIME()
      FROM dwh.ReportFacts f JOIN #sua s ON s.Id = f.Id WHERE f.Domain = 'doanhthu_sku_nganhhang' AND f.EventDate >= @Tu AND f.EventDate < @Den AND f.Measures = s.Cu;
      SET @DaSua = @@ROWCOUNT;
      IF @DaSua <> @SoDong THROW 50001, N'So dong sua duoc khac so dong da kiem tra (dang co job dong bo ghi vao). Da huy, chua sua gi. Chay lai.', 1;
    COMMIT;
    SET @DaXong = 1;
    INSERT #kq VALUES (N'3. DA SUA XONG ' + CAST(@DaSua AS NVARCHAR) + N' dong. So cu luu o bang dwh.SaoLuu_DongThuaTheoMaHang.');
    INSERT #kq SELECT N'4. Doc lai sau khi sua | theo ma hang = ' + FORMAT(SUM(DT), 'N0') FROM (SELECT ISNULL(TRY_CAST(JSON_VALUE(Measures, '$.DoanhThu') AS FLOAT), 0) DT, ROW_NUMBER() OVER (PARTITION BY EventDate, EntityCode ORDER BY SyncedAt DESC) Moi
      FROM dwh.ReportFacts WHERE Domain = 'doanhthu_sku_nganhhang' AND EventDate >= @Tu AND EventDate < @Den) x WHERE Moi = 1;
  END
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK;
  INSERT #kq VALUES (CASE WHEN @DaXong = 1 THEN N'4. DA SUA XONG, chi loi luc doc lai: ' ELSE N'3. LOI, DA HUY, KHONG SUA GI: ' END + LEFT(ERROR_MESSAGE(), 500));
END CATCH;
SELECT KetQua FROM #kq ORDER BY Id;
GO
/* Muon tra lai so cu (chi khi can), chay rieng doan nay:
USE HCRC_DWH;
SET XACT_ABORT ON;
BEGIN TRAN;
UPDATE f SET Measures = b.Measures, SyncedAt = SYSUTCDATETIME() FROM dwh.ReportFacts f JOIN dwh.SaoLuu_DongThuaTheoMaHang b
  ON b.Id = f.Id AND b.EntityCode = f.EntityCode AND b.EventDate = f.EventDate WHERE f.Domain = 'doanhthu_sku_nganhhang' AND b.Thang = '202611';
DELETE dwh.SaoLuu_DongThuaTheoMaHang WHERE Thang = '202611';
COMMIT; */
