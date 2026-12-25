/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Bán hàng theo SKU (DSMART16 trung tâm).sql
   ============================================================================
   Số bán theo siêu thị, mã hàng, ngày (domain `banhang_sku`), dùng cho nhóm báo cáo tồn kho: hết hàng,
   tồn theo ngưỡng, cảnh báo tồn, phủ hàng Core. Xem "bc-ton-kho-0.md".

   BẢN 14.94 — bỏ dòng đã huỷ (STATUS = 'D'). Phần còn lại giữ nguyên VIEW đang chạy trên DSMART16, lấy về
   ngày 25/12/2026: bán (211, 221, 232) trừ trả hàng (212, 222).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_BanHangTheoSKU AS
SELECT
    s.STK_ID + '_' + CAST(s.SKU_ID AS VARCHAR(50)) AS MaThucThe,
    s.STK_ID       AS MaChiNhanh,
    st.STK_NAME_U  AS TenChiNhanh,
    k.SKU_CODE     AS MaHangHienThi,
    k.FULL_NAME_U  AS TenHang,
    CAST(s.TRAN_DATE AS DATE) AS EventDate,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.QTY ELSE -s.QTY END) AS SoLuongBan,
    MAX(s.TRAN_DATE) AS UpdatedAt
FROM dbo.STRANS s
JOIN dbo.SKU_DEF k ON k.SKU_ID = s.SKU_ID
JOIN dbo.STOCK st ON st.STK_ID = s.STK_ID
WHERE s.STATUS <> 'D' AND s.TRANS_CODE IN ('211','221','232','212','222')
GROUP BY s.STK_ID, st.STK_NAME_U, s.SKU_ID, k.SKU_CODE, k.FULL_NAME_U, CAST(s.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh, phải ra dòng của hôm nay:
SELECT TOP 5 * FROM dbo.vw_BanHangTheoSKU WHERE EventDate = CAST(GETDATE() AS DATE);
