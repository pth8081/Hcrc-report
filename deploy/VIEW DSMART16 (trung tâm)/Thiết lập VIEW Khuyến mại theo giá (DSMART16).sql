/* Thiết lập VIEW Khuyến mại theo giá (DSMART16) — bản 14.77, cho API "Giá bán".
   ============================================================================
   Bảng giá trung tâm RTPRICE chỉ được DSMART ghi giá khuyến mại cho vùng 000 và 002, không có khuyến mại của vùng 001, 200,
   201 và gần như không có khuyến mại riêng từng siêu thị (số liệu thật 23/12/2026: thiếu hơn 13.000 dòng). Nguồn đủ là bảng
   chương trình khuyến mại RDISCINF. Đã đối chiếu với giá bán thật ở quầy 22 và 23/12/2026 (12.038 dòng bán, khớp 96,5%):
     - OBJ_CODE = '05': khuyến mại theo 1 mã hàng, OBJ_VALUE = SKU_ID. STATUS = 1: đang bật.
     - CHG_TYPE = '03': CHG_VALUE là GIÁ BÁN MỚI (khớp 3.050/3.050 mã đang có giá khuyến mại ở vùng 002).
     - NODE_ID trống: cả vùng giá ZONE_CODE. NODE_ID có giá trị: chỉ 1 siêu thị, là MÃ ĐIỂM ('010'), không phải mã kho.
     - SOLD_QTY > 1: chỉ có giá này khi mua đủ số lượng. Mua lẻ vẫn thu giá thường, nên không lấy. Các điều kiện khác (số tiền
       mua, thẻ, giờ, thứ, ngày trong tháng) hiện không chương trình nào dùng, cũng loại sẵn để sau này không trả giá sai.
     - CHG_TYPE '05' (25 dòng): quầy vẫn thu giá thường. '01': 4 dòng, chưa có lượt bán để đối chiếu. Đều không lấy.
     - FR_DATE, TO_DATE: ngày bắt đầu và ngày cuối cùng còn áp dụng.
   Lấy cả chương trình sắp chạy để đúng 0 giờ API có giá mới ngay, và chương trình vừa hết 7 ngày để biết giá đổi lúc nào.
   AN TOÀN CHẠY LẠI NHIỀU LẦN, chỉ tạo VIEW, không sửa dữ liệu.
   ============================================================================ */
USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_KhuyenMaiTheoGia AS
SELECT
    RTRIM(r.DISC_CODE) + '_' + CAST(r.IDX AS VARCHAR(20)) + '_' + RTRIM(k.SKU_ID) + '_' + RTRIM(r.ZONE_CODE) + '_'
        + RTRIM(ISNULL(r.NODE_ID, '')) + '_' + CONVERT(CHAR(8), r.FR_DATE, 112) + '_' + CONVERT(CHAR(8), r.TO_DATE, 112) + '_'
        + CAST(CAST(r.CHG_VALUE AS DECIMAL(18, 2)) AS VARCHAR(20)) AS MaThucThe, -- gồm cả ngày và giá: 2 dòng trùng mã vẫn là 2 dòng
    RTRIM(r.ZONE_CODE) + '_' + RTRIM(k.SKU_ID)      AS MaGia,
    RTRIM(k.SKU_CODE)                               AS MaHangHienThi,
    RTRIM(r.ZONE_CODE)                              AS MaVungGia,
    RTRIM(ISNULL(r.NODE_ID, ''))                    AS MaDiem,
    RTRIM(r.DISC_CODE)                              AS MaChuongTrinh,
    CONVERT(CHAR(10), r.FR_DATE, 23)                AS TuNgay,
    CONVERT(CHAR(10), r.TO_DATE, 23)                AS DenNgay,
    CAST(r.CHG_VALUE AS DECIMAL(18, 2))             AS GiaKhuyenMai
FROM dbo.RDISCINF r
JOIN dbo.SKU_DEF k ON k.SKU_ID = r.OBJ_VALUE
WHERE r.OBJ_CODE = '05' AND r.STATUS = 1 AND r.CHG_TYPE = '03' AND r.CHG_VALUE > 0
  AND r.CUST_TYPE = '03' AND r.OBJ_NOT = 0 AND ISNULL(r.SOLD_QTY, 0) <= 1 AND ISNULL(r.SOLD_AMT, 0) = 0 AND ISNULL(r.BUY_AMT, 0) = 0
  AND ISNULL(r.BUY_MARK, 0) = 0 AND ISNULL(r.CARDRQ, 0) = 0 AND ISNULL(r.FR_TIME, 0) = 0 AND ISNULL(r.TO_TIME, 0) = 0
  AND RTRIM(ISNULL(r.DOMMAP, '')) = '' AND RTRIM(ISNULL(r.DOWMAP, '')) = '' AND RTRIM(ISNULL(r.WOMMAP, '')) = ''
  AND r.FR_DATE IS NOT NULL AND r.TO_DATE >= DATEADD(DAY, -7, CAST(GETDATE() AS DATE));
GO

-- Kiểm tra: phải có đủ cả 4 vùng 001, 002, 200, 201
SELECT MaVungGia, CASE WHEN MaDiem = '' THEN N'Cả vùng' ELSE N'Riêng siêu thị' END AS PhamVi, COUNT(*) AS SoDong
FROM dbo.vw_KhuyenMaiTheoGia GROUP BY MaVungGia, CASE WHEN MaDiem = '' THEN N'Cả vùng' ELSE N'Riêng siêu thị' END ORDER BY 1, 2;
