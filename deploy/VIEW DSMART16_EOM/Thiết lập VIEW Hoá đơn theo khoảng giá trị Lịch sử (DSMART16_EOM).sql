-- Thiết lập VIEW Hoá đơn theo khoảng giá trị - Lịch sử (bản 14.98)
-- ============================================================================
-- Máy chủ 172.16.70.20, CSDL DSMART16_EOM, VIEW dbo.V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU.
-- Mở trong SSMS, bấm Execute cả file. Chạy lại nhiều lần được. Chỉ tạo VIEW mới, không đụng VIEW nào đang có.
--
-- Dùng cho 2 nhóm cột "Giá trị hoá đơn" của "Báo cáo khách hàng theo tuần" khi xem các tháng đã đóng. Công thức giống hệt VIEW
-- V_HCRC_HOADON_KHOANGGIA_CHINHANH trên DSMART16, đổi công thức hay khoảng tiền thì sửa cả 2 file.
--
-- Tạo VIEW xong chạy 1 lần: cd /opt/Hcrc-report/etl && node scripts/backfillHoaDonKhoangGiaHistory.js --confirm
-- Lệnh đó luôn lọc theo THANG, nên SQL Server chỉ mở đúng 1 bảng STRANS_YYYYMM mỗi lần. Đừng SELECT cả VIEW mà không lọc THANG: sẽ đọc mọi tháng.
-- Không lấy STRANS_EOM (bảng tạm lúc chốt sổ): chỉ lấy tháng đã có bảng riêng, nên không có chuyện cộng trùng.
-- Các tháng mới: job Live giữ số của tháng sau khi đóng, không cần chạy lại file này. Chỉ chạy lại khi phải lấy bù tháng đóng sau ngày tạo VIEW.
-- ============================================================================
USE DSMART16_EOM;
GO

DECLARE @nguon NVARCHAR(MAX);
-- CAST(... AS NVARCHAR(MAX)): thiếu thì STRING_AGG báo quá 8000 byte khi ghép hàng chục bảng.
SELECT @nguon = STRING_AGG(CAST(
    'SELECT ''' + t.Thang + ''' AS THANG, STK_ID, TRAN_DATE, TRANS_NUM, CARD_ID, AMOUNT, SURPLUS, VAT_AMT FROM dbo.' + QUOTENAME(t.name)
    + ' WITH (NOLOCK) WHERE STATUS <> ''D'' AND TRANS_CODE = ''221'' AND TRAN_DATE >= ''' + t.Thang + '01'' AND TRAN_DATE < DATEADD(MONTH, 1, ''' + t.Thang + '01'')'
    AS NVARCHAR(MAX)), ' UNION ALL ')
FROM (SELECT name, SUBSTRING(name, 8, 6) AS Thang FROM sys.tables WHERE name LIKE 'STRANS[_][0-9][0-9][0-9][0-9][0-9][0-9]') t;

DECLARE @view NVARCHAR(MAX) = N'
CREATE OR ALTER VIEW dbo.V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU AS
WITH BillTotals AS (
    SELECT
        d.THANG, d.STK_ID, CAST(d.TRAN_DATE AS DATE) AS WORK_DATE, d.TRANS_NUM,
        MAX(CASE WHEN RTRIM(ISNULL(d.CARD_ID,'''')) <> '''' THEN 1 ELSE 0 END) AS CoThe,
        SUM(d.AMOUNT + d.SURPLUS + d.VAT_AMT) AS GiaTriHoaDon
    FROM (' + @nguon + N') d
    GROUP BY d.THANG, d.STK_ID, CAST(d.TRAN_DATE AS DATE), d.TRANS_NUM
)
SELECT
    THANG, STK_ID, WORK_DATE,
    SUM(CASE WHEN GiaTriHoaDon < 50000 THEN 1 ELSE 0 END) AS B50KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon < 50000 THEN GiaTriHoaDon ELSE 0 END) AS B50KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 50000 AND GiaTriHoaDon < 100000 THEN 1 ELSE 0 END) AS B100KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 50000 AND GiaTriHoaDon < 100000 THEN GiaTriHoaDon ELSE 0 END) AS B100KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 100000 AND GiaTriHoaDon < 150000 THEN 1 ELSE 0 END) AS B150KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 100000 AND GiaTriHoaDon < 150000 THEN GiaTriHoaDon ELSE 0 END) AS B150KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 150000 AND GiaTriHoaDon < 200000 THEN 1 ELSE 0 END) AS B200KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 150000 AND GiaTriHoaDon < 200000 THEN GiaTriHoaDon ELSE 0 END) AS B200KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 200000 AND GiaTriHoaDon < 250000 THEN 1 ELSE 0 END) AS B250KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 200000 AND GiaTriHoaDon < 250000 THEN GiaTriHoaDon ELSE 0 END) AS B250KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 250000 AND GiaTriHoaDon < 300000 THEN 1 ELSE 0 END) AS B300KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 250000 AND GiaTriHoaDon < 300000 THEN GiaTriHoaDon ELSE 0 END) AS B300KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 300000 AND GiaTriHoaDon < 350000 THEN 1 ELSE 0 END) AS B350KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 300000 AND GiaTriHoaDon < 350000 THEN GiaTriHoaDon ELSE 0 END) AS B350KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 350000 AND GiaTriHoaDon < 400000 THEN 1 ELSE 0 END) AS B400KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 350000 AND GiaTriHoaDon < 400000 THEN GiaTriHoaDon ELSE 0 END) AS B400KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 400000 AND GiaTriHoaDon < 500000 THEN 1 ELSE 0 END) AS B500KTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 400000 AND GiaTriHoaDon < 500000 THEN GiaTriHoaDon ELSE 0 END) AS B500KTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 500000 AND GiaTriHoaDon < 1000000 THEN 1 ELSE 0 END) AS B1TrTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 500000 AND GiaTriHoaDon < 1000000 THEN GiaTriHoaDon ELSE 0 END) AS B1TrTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 1000000 AND GiaTriHoaDon < 1500000 THEN 1 ELSE 0 END) AS B1Tr5TotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 1000000 AND GiaTriHoaDon < 1500000 THEN GiaTriHoaDon ELSE 0 END) AS B1Tr5TotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 1500000 AND GiaTriHoaDon < 2000000 THEN 1 ELSE 0 END) AS B2TrTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 1500000 AND GiaTriHoaDon < 2000000 THEN GiaTriHoaDon ELSE 0 END) AS B2TrTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 2000000 AND GiaTriHoaDon < 3000000 THEN 1 ELSE 0 END) AS B3TrTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 2000000 AND GiaTriHoaDon < 3000000 THEN GiaTriHoaDon ELSE 0 END) AS B3TrTotalGT,
    SUM(CASE WHEN GiaTriHoaDon >= 3000000 THEN 1 ELSE 0 END) AS BTren3TrTotalSL,
    SUM(CASE WHEN GiaTriHoaDon >= 3000000 THEN GiaTriHoaDon ELSE 0 END) AS BTren3TrTotalGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon < 50000 THEN 1 ELSE 0 END) AS B50KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon < 50000 THEN GiaTriHoaDon ELSE 0 END) AS B50KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 50000 AND GiaTriHoaDon < 100000 THEN 1 ELSE 0 END) AS B100KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 50000 AND GiaTriHoaDon < 100000 THEN GiaTriHoaDon ELSE 0 END) AS B100KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 100000 AND GiaTriHoaDon < 150000 THEN 1 ELSE 0 END) AS B150KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 100000 AND GiaTriHoaDon < 150000 THEN GiaTriHoaDon ELSE 0 END) AS B150KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 150000 AND GiaTriHoaDon < 200000 THEN 1 ELSE 0 END) AS B200KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 150000 AND GiaTriHoaDon < 200000 THEN GiaTriHoaDon ELSE 0 END) AS B200KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 200000 AND GiaTriHoaDon < 250000 THEN 1 ELSE 0 END) AS B250KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 200000 AND GiaTriHoaDon < 250000 THEN GiaTriHoaDon ELSE 0 END) AS B250KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 250000 AND GiaTriHoaDon < 300000 THEN 1 ELSE 0 END) AS B300KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 250000 AND GiaTriHoaDon < 300000 THEN GiaTriHoaDon ELSE 0 END) AS B300KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 300000 AND GiaTriHoaDon < 350000 THEN 1 ELSE 0 END) AS B350KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 300000 AND GiaTriHoaDon < 350000 THEN GiaTriHoaDon ELSE 0 END) AS B350KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 350000 AND GiaTriHoaDon < 400000 THEN 1 ELSE 0 END) AS B400KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 350000 AND GiaTriHoaDon < 400000 THEN GiaTriHoaDon ELSE 0 END) AS B400KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 400000 AND GiaTriHoaDon < 500000 THEN 1 ELSE 0 END) AS B500KTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 400000 AND GiaTriHoaDon < 500000 THEN GiaTriHoaDon ELSE 0 END) AS B500KTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 500000 AND GiaTriHoaDon < 1000000 THEN 1 ELSE 0 END) AS B1TrTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 500000 AND GiaTriHoaDon < 1000000 THEN GiaTriHoaDon ELSE 0 END) AS B1TrTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 1000000 AND GiaTriHoaDon < 1500000 THEN 1 ELSE 0 END) AS B1Tr5TheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 1000000 AND GiaTriHoaDon < 1500000 THEN GiaTriHoaDon ELSE 0 END) AS B1Tr5TheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 1500000 AND GiaTriHoaDon < 2000000 THEN 1 ELSE 0 END) AS B2TrTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 1500000 AND GiaTriHoaDon < 2000000 THEN GiaTriHoaDon ELSE 0 END) AS B2TrTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 2000000 AND GiaTriHoaDon < 3000000 THEN 1 ELSE 0 END) AS B3TrTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 2000000 AND GiaTriHoaDon < 3000000 THEN GiaTriHoaDon ELSE 0 END) AS B3TrTheGT,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 3000000 THEN 1 ELSE 0 END) AS BTren3TrTheSL,
    SUM(CASE WHEN CoThe = 1 AND GiaTriHoaDon >= 3000000 THEN GiaTriHoaDon ELSE 0 END) AS BTren3TrTheGT
FROM BillTotals
GROUP BY THANG, STK_ID, WORK_DATE;';

EXEC sp_executesql @view;
GO

-- Kiểm tra: tháng 01/2026 phải ra số ngày = 31 và số hoá đơn lớn hơn 0.
SELECT COUNT(DISTINCT WORK_DATE) AS SoNgay, COUNT(DISTINCT STK_ID) AS SoKho,
       SUM(B50KTotalSL + B100KTotalSL + B150KTotalSL + B200KTotalSL + B250KTotalSL + B300KTotalSL + B350KTotalSL + B400KTotalSL
         + B500KTotalSL + B1TrTotalSL + B1Tr5TotalSL + B2TrTotalSL + B3TrTotalSL + BTren3TrTotalSL) AS SoHoaDon
FROM dbo.V_HCRC_HOADON_KHOANGGIA_CHINHANH_LICHSU WHERE THANG = '202601';
