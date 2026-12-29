/* Bản 16.3 — VIEW dbo.vw_NhomHangTheoSKU, máy chủ 172.16.70.20, CSDL DSMART16.
   Danh mục mã hàng -> nhóm hàng (MCH5, 10 số), MCH3 (6 số), ngành hàng (4 số), kèm tên Unicode.
   Dùng cho job "Nhóm hàng theo SKU - Live (DSMART16)" (etl/scripts/seedNhomHangSync.js), báo cáo "Theo dõi doanh thu MTD theo siêu thị".

   - Mã nhóm lấy ở SKU_DEF.GRP_ID. Tên nhóm và tên MCH3 lấy ở GOODSGRP.GRP_NAME_U (người dùng kiểm tra trên DSMART16 ngày 29/12/2026).
     Không dùng SKU_DEF.GRP_NAME: cột đó lỗi font.
   - Ngành hàng là 4 số đầu của mã nhóm, đúng file mẫu của người dùng. Có 24 mã mà 4 số đầu khác SKU_DEF.DEPT_ID.
   - SKU_DEF không có cột ngày sửa dùng được nên job đọc lại cả danh mục (khoảng 128.500 mã), EventDate là ngày hôm nay.

   Chỉ tạo VIEW, không sửa dữ liệu. Chạy lại nhiều lần không sao. */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_NhomHangTheoSKU AS
SELECT
    RTRIM(k.SKU_ID)                                    AS MaThucThe,
    RTRIM(k.SKU_CODE)                                  AS MaHangHienThi,
    k.FULL_NAME_U                                      AS TenHang,
    NULLIF(RTRIM(k.GRP_ID), '')                        AS MaNhom,
    n5.GRP_NAME_U                                      AS TenNhom,
    NULLIF(LEFT(RTRIM(k.GRP_ID), 6), '')               AS MaMCH3,
    n3.GRP_NAME_U                                      AS TenMCH3,
    COALESCE(NULLIF(LEFT(RTRIM(k.GRP_ID), 4), ''), RTRIM(k.DEPT_ID)) AS MaNganh,
    dl.DEPT_NAME_U                                     AS TenNganh,
    CAST(GETDATE() AS DATE)                            AS EventDate
FROM dbo.SKU_DEF k
OUTER APPLY (SELECT TOP 1 g.GRP_NAME_U FROM dbo.GOODSGRP g WHERE g.GRP_ID = k.GRP_ID ORDER BY g.GRP_NAME_U DESC) n5
OUTER APPLY (SELECT TOP 1 g.GRP_NAME_U FROM dbo.GOODSGRP g WHERE g.GRP_ID = LEFT(RTRIM(k.GRP_ID), 6) ORDER BY g.GRP_NAME_U DESC) n3
OUTER APPLY (SELECT TOP 1 d.DEPT_NAME_U FROM dbo.DEPTLIST d
             WHERE d.DEPT_ID = COALESCE(NULLIF(LEFT(RTRIM(k.GRP_ID), 4), ''), RTRIM(k.DEPT_ID))) dl;
GO

-- Kiểm tra: "thieu_ten" các cột phải bằng 0 hoặc rất nhỏ; 5 dòng mẫu phải ra tiếng Việt đọc được.
SELECT COUNT(*) AS so_ma,
       SUM(CASE WHEN TenNhom IS NULL THEN 1 ELSE 0 END)  AS thieu_ten_nhom,
       SUM(CASE WHEN TenMCH3 IS NULL THEN 1 ELSE 0 END)  AS thieu_ten_MCH3,
       SUM(CASE WHEN TenNganh IS NULL THEN 1 ELSE 0 END) AS thieu_ten_nganh
FROM dbo.vw_NhomHangTheoSKU;
SELECT TOP 5 * FROM dbo.vw_NhomHangTheoSKU ORDER BY MaHangHienThi;
