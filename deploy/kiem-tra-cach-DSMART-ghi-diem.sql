-- Xem cách DSMART ghi điểm vào thẻ, để làm phần ghi điểm chương trình. CHỈ ĐỌC, không sửa gì trong DSMART.
-- Chỉ ghi vào bảng tạm (tên bắt đầu bằng #gd_), tự mất khi đóng SSMS. Không lấy tên khách, không lấy mã thẻ.
-- Máy chủ 172.16.70.20, CSDL DSMART16. Bấm Execute, chạy khoảng 1 đến 2 phút, gửi lại toàn bộ cột KetQua.
USE DSMART16;
SET NOCOUNT ON;
SET TRANSACTION ISOLATION LEVEL READ UNCOMMITTED;
IF OBJECT_ID('tempdb..#gd_kq') IS NOT NULL DROP TABLE #gd_kq;
IF OBJECT_ID('tempdb..#gd_the') IS NOT NULL DROP TABLE #gd_the;
CREATE TABLE #gd_kq (Stt INT IDENTITY, KetQua NVARCHAR(MAX) COLLATE DATABASE_DEFAULT);
DECLARE @dauThang DATE = DATEADD(DAY, 1 - DAY(GETDATE()), CAST(GETDATE() AS DATE));

-- 1. Cấu trúc 2 bảng điểm: cột nào bắt buộc
INSERT #gd_kq SELECT '1. ' + t.name + ' cot: ' + STUFF((SELECT ', ' + c.name + ' ' + ty.name + CASE WHEN c.is_nullable = 0 THEN ' *' ELSE '' END + CASE WHEN c.is_identity = 1 THEN ' TU TANG' ELSE '' END
  FROM sys.columns c JOIN sys.types ty ON ty.user_type_id = c.user_type_id WHERE c.object_id = t.object_id ORDER BY c.column_id FOR XML PATH('')), 1, 2, '')
FROM sys.tables t WHERE t.name IN ('CRD_INFO', 'CRDTRANS');

-- 2. Khoá và chỉ mục
INSERT #gd_kq SELECT '2. ' + OBJECT_NAME(i.object_id) + ' | ' + i.name + CASE WHEN i.is_primary_key = 1 THEN ' | KHOA CHINH' WHEN i.is_unique = 1 THEN ' | KHONG TRUNG' ELSE '' END + ' | '
  + STUFF((SELECT ', ' + c.name FROM sys.index_columns k JOIN sys.columns c ON c.object_id = k.object_id AND c.column_id = k.column_id
    WHERE k.object_id = i.object_id AND k.index_id = i.index_id AND k.is_included_column = 0 ORDER BY k.key_ordinal FOR XML PATH('')), 1, 2, '')
FROM sys.indexes i WHERE i.object_id IN (OBJECT_ID('dbo.CRD_INFO'), OBJECT_ID('dbo.CRDTRANS')) AND i.name IS NOT NULL;

-- 3. Thủ tục, trigger nào của DSMART có đụng tới bảng số dư
INSERT #gd_kq SELECT '3. ' + o.type_desc + ' ' + o.name + ' | sua lan cuoi ' + CONVERT(CHAR(10), o.modify_date, 120)
  + CASE WHEN PATINDEX('%UPDATE%CRD_INFO%', m.definition) > 0 THEN ' | co UPDATE' ELSE '' END + CASE WHEN PATINDEX('%INSERT%CRD_INFO%', m.definition) > 0 THEN ' | co INSERT' ELSE '' END
FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id
WHERE m.definition LIKE '%CRD[_]INFO%' OR (o.type = 'TR' AND o.parent_object_id IN (OBJECT_ID('dbo.CRD_INFO'), OBJECT_ID('dbo.CRDTRANS')))
ORDER BY o.type_desc, o.name;

-- 4. Đoạn lệnh quanh chỗ sửa bảng số dư của tối đa 8 thủ tục
INSERT #gd_kq SELECT TOP 8 '4. ' + o.name + ' >> ' + REPLACE(REPLACE(REPLACE(SUBSTRING(m.definition, CASE WHEN p.vt > 700 THEN p.vt - 700 ELSE 1 END, 3000), CHAR(13), ''), CHAR(10), ' | '), CHAR(9), ' ')
FROM sys.sql_modules m JOIN sys.objects o ON o.object_id = m.object_id
CROSS APPLY (SELECT CASE WHEN PATINDEX('%UPDATE%CRD_INFO%', m.definition) > 0 THEN PATINDEX('%CRD[_]INFO%', m.definition) ELSE 0 END AS vt) p
WHERE p.vt > 0 AND m.definition LIKE '%RFN[_]AMT%' ORDER BY o.modify_date DESC;

-- 5. Tháng này sổ điểm có những loại giao dịch nào (có mã riêng cho cộng, trừ điểm tay không)
INSERT #gd_kq SELECT '5. Ma ' + RTRIM(ISNULL(TRANS_CODE, '')) + ' | TRANS_TYPE ' + RTRIM(ISNULL(TRANS_TYPE, '')) + ' | TYPE ' + RTRIM(ISNULL(TYPE, '')) + ' | so dong ' + CAST(COUNT(*) AS VARCHAR(20))
  + ' | diem tich ' + CAST(CAST(SUM(RFN_AMT) AS BIGINT) AS VARCHAR(20)) + ' | diem tieu ' + CAST(CAST(SUM(RBT_AMT) AS BIGINT) AS VARCHAR(20))
FROM dbo.CRDTRANS WHERE TRAN_DATE >= @dauThang GROUP BY TRANS_CODE, TRANS_TYPE, TYPE ORDER BY COUNT(*) DESC;

-- 6. Các thẻ mua hôm qua: số dư nằm ở 1 hay nhiều dòng, dòng nào đang mở
SELECT DISTINCT TOP 2000 CARD_ID INTO #gd_the FROM dbo.CRDTRANS WHERE TRAN_DATE >= DATEADD(DAY, -1, CAST(GETDATE() AS DATE)) AND TRANS_CODE = '221' AND LTRIM(CARD_ID) <> '';
INSERT #gd_kq SELECT '6. So dong cua 1 the: ' + CASE WHEN x.n >= 5 THEN '5 tro len' ELSE CAST(x.n AS VARCHAR(5)) END + ' | dong co diem khac 0: ' + CASE WHEN x.co >= 5 THEN '5 tro len' ELSE CAST(x.co AS VARCHAR(5)) END
  + ' | dong con han: ' + CASE WHEN x.han >= 5 THEN '5 tro len' ELSE CAST(x.han AS VARCHAR(5)) END + ' | so the ' + CAST(COUNT(*) AS VARCHAR(10))
FROM (SELECT i.CARD_ID, COUNT(*) AS n, SUM(CASE WHEN i.RFN_AMT <> 0 THEN 1 ELSE 0 END) AS co, SUM(CASE WHEN i.TO_DATE >= CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END) AS han
  FROM dbo.CRD_INFO i JOIN #gd_the t ON t.CARD_ID = i.CARD_ID GROUP BY i.CARD_ID) x
GROUP BY CASE WHEN x.n >= 5 THEN '5 tro len' ELSE CAST(x.n AS VARCHAR(5)) END, CASE WHEN x.co >= 5 THEN '5 tro len' ELSE CAST(x.co AS VARCHAR(5)) END, CASE WHEN x.han >= 5 THEN '5 tro len' ELSE CAST(x.han AS VARCHAR(5)) END
ORDER BY COUNT(*) DESC;

-- 7. 5 thẻ mẫu: từng dòng số dư gần nhất (thẻ ghi bằng số thứ tự, không có mã thẻ)
INSERT #gd_kq SELECT '7. The mau ' + CAST(z.stt AS VARCHAR(3)) + ' | ' + z.dong FROM (
  SELECT t.stt, i.FR_DATE, 'IDX ' + CAST(i.IDX AS VARCHAR(20)) + ' | TYPE ' + RTRIM(ISNULL(i.TYPE, '')) + ' | ACML ' + RTRIM(ISNULL(i.ACML_CODE, '')) + ' | tu ' + ISNULL(CONVERT(CHAR(10), i.FR_DATE, 120), '-') + ' den ' + ISNULL(CONVERT(CHAR(10), i.TO_DATE, 120), '-')
    + ' | ky ' + RTRIM(ISNULL(i.PERIOD, '')) + ' | diem con ' + CAST(CAST(i.RFN_AMT AS BIGINT) AS VARCHAR(20)) AS dong,
    ROW_NUMBER() OVER (PARTITION BY t.stt ORDER BY i.FR_DATE DESC, i.IDX DESC) AS rn
  FROM (SELECT TOP 5 CARD_ID, ROW_NUMBER() OVER (ORDER BY CARD_ID) AS stt FROM #gd_the ORDER BY CARD_ID) t JOIN dbo.CRD_INFO i ON i.CARD_ID = t.CARD_ID) z
WHERE z.rn <= 4 ORDER BY z.stt, z.rn;

SELECT KetQua FROM #gd_kq ORDER BY Stt;
