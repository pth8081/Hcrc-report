-- Kiểm tra cách DSMART cộng, trừ số dư điểm của thẻ (bản 15.3, bc-tich-diem.md mục 1.9). CHỈ ĐỌC, không sửa gì trong DSMART.
-- Chỉ ghi vào bảng tạm (tên bắt đầu bằng #sd_), tự mất khi đóng SSMS. Không lấy tên khách, không lấy mã thẻ.
-- Máy chủ 172.16.70.20 (BRSERVERDTT), CSDL DSMART16. Bấm Execute rồi ĐỢI KHOẢNG 10 PHÚT cho chạy xong, gửi lại toàn bộ cột KetQua. Chạy lúc siêu thị đang bán hàng.
USE DSMART16;
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
IF OBJECT_ID('tempdb..#sd_kq') IS NOT NULL DROP TABLE #sd_kq;
IF OBJECT_ID('tempdb..#sd_dau') IS NOT NULL DROP TABLE #sd_dau;
IF OBJECT_ID('tempdb..#sd_bill') IS NOT NULL DROP TABLE #sd_bill;
IF OBJECT_ID('tempdb..#sd_so') IS NOT NULL DROP TABLE #sd_so;
CREATE TABLE #sd_kq (Stt INT IDENTITY, KetQua NVARCHAR(MAX) COLLATE DATABASE_DEFAULT);

-- 1. Bảng số dư và sổ điểm có chỉ mục theo mã thẻ không (để biết job đọc có nhẹ không)
INSERT #sd_kq SELECT '1. Chi muc ' + OBJECT_NAME(i.object_id) + '.' + i.name + ' | '
  + STUFF((SELECT ', ' + COL_NAME(ic.object_id, ic.column_id) FROM sys.index_columns ic WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0 ORDER BY ic.key_ordinal FOR XML PATH('')), 1, 2, '')
FROM sys.indexes i WHERE i.object_id IN (OBJECT_ID('dbo.CRDTRANS'), OBJECT_ID('dbo.CRD_INFO')) AND i.index_id > 0;

-- 2. Điểm tiêu ở bill trả hàng (222) lưu số âm hay số dương
INSERT #sd_kq SELECT '2. Ma ' + TRANS_CODE + ' | so bill ' + CAST(COUNT(*) AS VARCHAR(20)) + ' | diem tieu duong ' + CAST(SUM(CASE WHEN RBT_AMT > 0 THEN 1 ELSE 0 END) AS VARCHAR(20))
  + ' | diem tieu am ' + CAST(SUM(CASE WHEN RBT_AMT < 0 THEN 1 ELSE 0 END) AS VARCHAR(20)) FROM dbo.CRDTRANS GROUP BY TRANS_CODE;

-- 3. Nội dung thủ tục cập nhật số dư (chỉ đọc chữ, không chạy)
WITH n AS (SELECT 0 AS i UNION ALL SELECT i + 1 FROM n WHERE i < 24)
INSERT #sd_kq SELECT '3. ' + o.name + ' phan ' + CAST(n.i + 1 AS VARCHAR(5)) + ': ' + REPLACE(REPLACE(SUBSTRING(m.definition, n.i * 3500 + 1, 3500), CHAR(13), ''), CHAR(10), N' ¶ ')
FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id JOIN n ON n.i * 3500 < LEN(m.definition)
WHERE o.name IN ('spP_CsCrdUPd', 'spP_DelCsCrd') ORDER BY o.name, n.i;

-- 4. Chụp số dư, đợi 10 phút, rồi so: số dư đổi bao nhiêu và các bill mới trong 10 phút đó cộng, trừ bao nhiêu
SELECT CARD_ID, SUM(RFN_AMT) AS SoDu INTO #sd_dau FROM dbo.CRD_INFO GROUP BY CARD_ID;
SELECT DISTINCT TRANS_NUM INTO #sd_bill FROM dbo.CRDTRANS WHERE TRAN_DATE >= CAST(DATEADD(DAY, -1, GETDATE()) AS DATE);
WAITFOR DELAY '00:10:00';
SELECT m.*, s.SoDu - d.SoDu AS DoiThat INTO #sd_so
FROM (SELECT CARD_ID, COUNT(*) AS SoBill,
        SUM(CASE WHEN TRANS_CODE = '222' THEN -ABS(ISNULL(RFN_AMT, 0)) ELSE ISNULL(RFN_AMT, 0) END) AS Tich,
        SUM(CASE WHEN TRANS_CODE = '222' THEN -ABS(ISNULL(RBT_AMT, 0)) ELSE ISNULL(RBT_AMT, 0) END) AS Tieu, MAX(TRANS_CODE) AS Ma FROM dbo.CRDTRANS c
      WHERE TRAN_DATE >= CAST(DATEADD(DAY, -1, GETDATE()) AS DATE) AND NOT EXISTS (SELECT 1 FROM #sd_bill b WHERE b.TRANS_NUM = c.TRANS_NUM) GROUP BY CARD_ID) m
JOIN #sd_dau d ON d.CARD_ID = m.CARD_ID
CROSS APPLY (SELECT SUM(RFN_AMT) AS SoDu FROM dbo.CRD_INFO WHERE CARD_ID = m.CARD_ID) s;
INSERT #sd_kq SELECT '4. So the co bill moi: ' + CAST(COUNT(*) AS VARCHAR(20)) + ' | doi dung bang tich - tieu: ' + CAST(ISNULL(SUM(CASE WHEN ABS(DoiThat - (Tich - Tieu)) < 1 THEN 1 ELSE 0 END), 0) AS VARCHAR(20))
  + ' | doi dung bang tich: ' + CAST(ISNULL(SUM(CASE WHEN ABS(DoiThat - Tich) < 1 THEN 1 ELSE 0 END), 0) AS VARCHAR(20)) + ' | chua doi gi: ' + CAST(ISNULL(SUM(CASE WHEN DoiThat = 0 THEN 1 ELSE 0 END), 0) AS VARCHAR(20)) FROM #sd_so;
INSERT #sd_kq SELECT TOP 20 '4. Vi du co tieu diem hoac tra hang | ma ' + Ma + ' | so bill ' + CAST(SoBill AS VARCHAR(10)) + ' | tich ' + CAST(Tich AS VARCHAR(30)) + ' | tieu ' + CAST(Tieu AS VARCHAR(30)) + ' | so du doi that ' + CAST(DoiThat AS VARCHAR(30))
FROM #sd_so WHERE Tieu <> 0 OR Ma = '222' ORDER BY ABS(Tieu) DESC;
INSERT #sd_kq SELECT TOP 20 '4. Vi du lech | ma ' + Ma + ' | so bill ' + CAST(SoBill AS VARCHAR(10)) + ' | tich ' + CAST(Tich AS VARCHAR(30)) + ' | tieu ' + CAST(Tieu AS VARCHAR(30)) + ' | so du doi that ' + CAST(DoiThat AS VARCHAR(30))
FROM #sd_so WHERE ABS(DoiThat - (Tich - Tieu)) >= 1 ORDER BY ABS(DoiThat - (Tich - Tieu)) DESC;
SELECT KetQua FROM #sd_kq ORDER BY Stt;
