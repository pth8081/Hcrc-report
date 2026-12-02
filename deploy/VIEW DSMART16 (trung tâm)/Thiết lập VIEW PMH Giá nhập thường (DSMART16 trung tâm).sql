/* ============================================================================
   VIEW "PMH Giá nhập thường" (bản 11.87, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — báo cáo "BC thay đổi GN thường" (giá nhập
   KHÔNG khuyến mãi), sheet CUỐI CÙNG còn thiếu của file mẫu thật "Mẫu
   Báo Cáo PMH.xlsx" — mirror ĐÚNG VIEW "PMH Giá nhập khuyến mãi" (xem
   "Thiết lập VIEW PMH Giá nhập khuyến mãi (DSMART16 trung tâm).sql" cho
   bối cảnh/giả định đầy đủ, KHÔNG lặp lại ở đây) — CHỈ ĐỔI điều kiện lọc
   `MDISC_CODE` từ "CÓ giá trị" sang "KHÔNG có giá trị" (giao dịch nhập
   KHÔNG áp khuyến mãi) — KHÔNG có khái niệm "giá trước/sau" (không giảm
   giá gì để so sánh), chỉ hiện ĐÚNG 1 cột "Giá nhập" = AMOUNT/QTY.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_PMH_GiaNhapThuong AS
SELECT
    m.STK_ID + '_' + CAST(m.TRANS_NUM AS VARCHAR(50)) + '_' + CAST(m.IDX AS VARCHAR(10)) AS MaThucThe,
    m.STK_ID,
    m.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,
    d.FULL_NAME_U               AS TenHang,
    m.SUPP_ID                   AS MaNCC,
    s.SUPP_NAME_U                AS TenNCC,
    m.TRANS_CODE                AS LoaiGiaoDich,
    CAST(m.TRAN_DATE AS DATE)  AS WORK_DATE,
    m.QTY                       AS SoLuong,
    m.AMOUNT / NULLIF(m.QTY, 0) AS GiaNhap
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID
WHERE m.TRANS_CODE IN ('133','333') AND m.STATUS NOT IN ('D','E')
  AND (m.MDISC_CODE IS NULL OR RTRIM(m.MDISC_CODE) = '');
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_PMH_GiaNhapThuong ORDER BY WORK_DATE DESC;
-- Đối chiếu: tổng số dòng VIEW này + tổng số dòng VIEW "PMH Giá nhập
-- khuyến mãi" PHẢI KHỚP TUYỆT ĐỐI với tổng số dòng STRANS gốc (mọi dòng
-- CHỈ thuộc ĐÚNG 1 trong 2 VIEW, không trùng/không thiếu):
SELECT COUNT(*) AS TongDongGoc FROM dbo.STRANS WHERE TRANS_CODE IN ('133','333') AND STATUS NOT IN ('D','E');
SELECT
  (SELECT COUNT(*) FROM dbo.vw_PMH_GiaNhapThuong) +
  (SELECT COUNT(*) FROM dbo.vw_PMH_GiaNhapKhuyenMai) AS TongDong2View;
