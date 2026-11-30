/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW PMH Trạng thái mã hàng theo kho (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 11.59 — Nguồn dữ liệu cho báo cáo "Trạng thái mã hàng theo kho"
   (bc-pmh-trangthai-makho, Phòng Mua Hàng, theo yêu cầu người dùng — "Bạn
   xử lý báo cáo mã hàng luôn nhé", dựa trên sheet "Báo cáo trạng thái mã
   hàng (theo điểm)" của file mẫu thật "Mẫu Báo Cáo PMH.xlsx") — xem
   "bc-pmh-trangthai-makho.md".

   MỤC ĐÍCH: liệt kê từng cặp (kho, mã hàng) ĐANG CÓ HỒ SƠ TỒN KHO tại kho
   đó (qua STK_INFO — đã có tồn/đã từng nhập, không phải TOÀN BỘ danh mục
   mã hàng cấp công ty như "Full Barcode"), kèm trạng thái kinh doanh của
   mã hàng (hoạt động/khoá mua/khoá bán...) — theo TỪNG KHO VẬT LÝ THẬT
   (`dbo.STOCK`, giữ nguyên tên/mã kho gốc DSMART16 — người dùng đã xác
   nhận KHÔNG qua "Ánh xạ Điểm - STK_ID", khác các báo cáo vận hành khác).

   NGUỒN TỪNG CỘT:
     - Mã kho/Tên kho hàng — `dbo.STOCK` (STK_ID/STK_NAME_U), ĐÚNG mẫu đã
       dùng ở `dbo.vw_TonKhoChiTietTheoSKU` ("Thiết lập VIEW Tồn kho Chi
       tiết theo SKU (DSMART16).sql").
     - Mã hàng/Tên hàng/Mã nhóm/Ngày mở mã — `dbo.SKU_DEF`
       (SKU_CODE/FULL_NAME_U/GRP_ID/OPEN_DATE). KHÔNG có cột "Tên nhóm" —
       xem ghi chú bản 11.63 bên dưới (GRP_NAME không Unicode,
       GRP_NAME_U không tồn tại — DBA xác nhận bằng lỗi SQL thật).
     - Trạng Thái — `dbo.SKU_DEF.STATUS` (char(2); '01'=Hoạt động,
       '02'=Khoá cả mua và bán, '03'=Khoá mua vẫn bán được, '04'=Khoá bán
       vẫn mua được — người dùng xác nhận bằng dữ liệu thật 29-30/11/2026,
       dump đủ 96 cột SKU_DEF). CỘT NÀY LÀ THUỘC TÍNH CHUNG CHO CẢ CHUỖI
       (SKU_DEF không có cột STK_ID) — mọi dòng CÙNG mã hàng (dù khác kho)
       LUÔN có CÙNG 1 Trạng Thái — đây là ĐÚNG Ý NGHĨA "theo kho" của báo
       cáo (xem mã hàng nào ĐANG TỒN TẠI ở kho nào, không phải "trạng thái
       khác nhau theo từng kho").
     - Mã NCC/Tên NCC/ĐVT/Giá nhập theo NCC — ĐÚNG mẫu
       `dbo.vw_TonKhoChiTietTheoSKU` — OUTER APPLY giao dịch mua gần nhất
       (TRANS_CODE IN ('130','133','330','333')) — KHÁC "Full Barcode" ở
       chỗ CÓ lọc theo `STK_ID` (báo cáo này theo TỪNG KHO, lấy đúng giao
       dịch TẠI KHO ĐÓ, CHÍNH XÁC HƠN "Full Barcode" không lọc được theo
       kho).
     - Giá bán lẻ — `dbo.RTPRICE`, join theo ĐÚNG `ZONE_CODE` của kho đó
       (`dbo.STOCK.ZONE_CODE`, ĐÚNG mẫu `dbo.vw_GiaBanTheoSKU`, "Thiết lập
       VIEW Giá bán theo SKU (DSMART16).sql") — CHÍNH XÁC HƠN "Full
       Barcode" (không cần giả định "vùng giá nhỏ nhất" vì đã biết đúng
       kho/vùng giá tương ứng).
     - Giá Vốn chỉ định — `dbo.STK_INFO.AVERIMPPR` TRỰC TIẾP theo ĐÚNG
       (STK_ID, SKU_ID) của dòng đó (CHÍNH XÁC HƠN "Full Barcode", không
       cần lấy trung bình nhiều chi nhánh).

   SỬA bản 11.60 (theo yêu cầu người dùng — "Bảng spprice có thuế nhập
   nhé bạn"/"Tax_code đây nhé") — THÊM cột Thuế Nhập — `dbo.SPPRICE.TAX_CODE`
   (lấy nguyên mã, KHÔNG dịch % — xem "Thiết lập VIEW PMH Full Barcode
   (DSMART16 trung tâm).sql" cùng chú thích chi tiết). KHÁC "Full Barcode"
   ở chỗ VIEW này CÓ sẵn đúng `STK_ID` (kho đang xem) nên ưu tiên dòng
   SPPRICE CÓ KHAI ĐÚNG kho đó trước (nếu DBA xác nhận SPPRICE có giá theo
   từng kho), rồi mới tới dòng cấp công ty (`STK_ID` rỗng), rồi mới tới
   dòng MỚI SỬA GẦN NHẤT ở kho khác — xem OUTER APPLY `tax` bên dưới
   (⚠️ GIẢ ĐỊNH CHƯA CHỐT về SPPRICE có/không theo từng kho — như VIEW kia).

   SỬA bản 11.63 (BUG THẬT phát hiện trên production 30/11/2026 — người
   dùng báo cột "Tên nhóm" hiện sai font, vd "B¸nh biscuit, cracker" thay
   vì "Bánh biscuit, cracker") — BỎ HẲN cột `TenNhom` (`k.GRP_NAME`), ĐÚNG
   lý do/cách sửa như "Thiết lập VIEW PMH Full Barcode (DSMART16 trung
   tâm).sql" cùng bản — xem chú thích chi tiết ở file đó. Giữ nguyên
   `MaNhom` (`GRP_ID`).

   ‼️ LƯU Ý HIỆU NĂNG ‼️ — OUTER APPLY chạy 1 lần/dòng `dbo.STK_INFO` (mỗi
   kho × mỗi mã hàng ĐANG CÓ tồn kho) — ĐÚNG mẫu `vw_TonKhoChiTietTheoSKU`
   đã chạy ổn định trong sản xuất, không phải mẫu "Full Barcode" (toàn
   bảng BARCODE không lọc STK_ID) — dự kiến tốc độ TƯƠNG ĐƯƠNG báo cáo
   "Tồn kho" hiện có. Vẫn nên chạy thử `SELECT TOP 20 * FROM
   dbo.vw_PMH_TrangThaiMaHangTheoKho` trước khi tạo job đồng bộ.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_PMH_TrangThaiMaHangTheoKho AS
SELECT
    d.STK_ID + '_' + CAST(d.SKU_ID AS VARCHAR(50)) AS MaThucThe,
    RTRIM(d.STK_ID)                  AS MaKho,
    st.STK_NAME_U                     AS TenKhoHang,
    k.SKU_CODE                       AS MaHangHienThi,
    k.FULL_NAME_U                     AS TenHang,
    k.GRP_ID                         AS MaNhom,
    latest.SUPP_ID                    AS MaNCC,
    s.SUPP_NAME_U                     AS TenNCC,
    RTRIM(latest.UNIT_SYMB)           AS DonVi,
    latest.DonGia                     AS GiaNhapTheoNCC,
    price.RTPRICE                     AS GiaBanLe,
    d.AVERIMPPR                      AS GiaVonChiDinh,
    k.STATUS                         AS TrangThai,
    CASE k.STATUS
        WHEN '01' THEN N'Hoạt động'
        WHEN '02' THEN N'Khoá cả mua và bán'
        WHEN '03' THEN N'Khoá mua, vẫn bán được'
        WHEN '04' THEN N'Khoá bán, vẫn mua được'
        ELSE k.STATUS
    END                               AS TrangThaiLabel,
    CAST(k.OPEN_DATE AS DATE)        AS NgayMoMa,
    tax.TAX_CODE                     AS ThueNhap,
    CAST(GETDATE() AS DATE)          AS EventDate
FROM dbo.STK_INFO d
JOIN dbo.SKU_DEF k ON k.SKU_ID = d.SKU_ID
JOIN dbo.STOCK st ON st.STK_ID = d.STK_ID
OUTER APPLY (
    SELECT TOP 1 x.SUPP_ID, x.UNIT_SYMB, x.AMOUNT / NULLIF(x.QTY, 0) AS DonGia
    FROM dbo.STRANS x
    WHERE x.STK_ID = d.STK_ID AND x.SKU_ID = d.SKU_ID
      AND x.TRANS_CODE IN ('130','133','330','333')
      AND x.STATUS NOT IN ('D','E')
    ORDER BY x.TRAN_DATE DESC
) latest
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = latest.SUPP_ID
LEFT JOIN dbo.RTPRICE price ON price.SKU_ID = d.SKU_ID AND RTRIM(price.ZONE_CODE) = RTRIM(st.ZONE_CODE)
OUTER APPLY (
    SELECT TOP 1 RTRIM(sp.TAX_CODE) AS TAX_CODE
    FROM dbo.SPPRICE sp
    WHERE sp.SUPP_ID = latest.SUPP_ID AND sp.SKU_ID = d.SKU_ID
    ORDER BY
        CASE WHEN RTRIM(sp.STK_ID) = RTRIM(d.STK_ID) THEN 0
             WHEN RTRIM(sp.STK_ID) = '' THEN 1
             ELSE 2 END,
        sp.MODI_DATE DESC
) tax;
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, Mã kho/Tên kho hàng khớp
-- đúng kho vật lý thật (không phải "Ánh xạ Điểm - STK_ID"):
SELECT TOP 20 * FROM dbo.vw_PMH_TrangThaiMaHangTheoKho;
-- Kiểm tra cột TrangThai/TrangThaiLabel — phải thấy đủ 4 giá trị, KHÔNG
-- mã lạ nào rơi vào nhánh ELSE:
SELECT TrangThai, TrangThaiLabel, COUNT(*) AS SoLuong FROM dbo.vw_PMH_TrangThaiMaHangTheoKho GROUP BY TrangThai, TrangThaiLabel;
-- Đối chiếu 1 mã hàng CÙNG lúc xuất hiện ở NHIỀU kho — Trạng Thái PHẢI
-- GIỐNG NHAU ở mọi dòng (thuộc tính chung, xem chú thích đầu file):
SELECT * FROM dbo.vw_PMH_TrangThaiMaHangTheoKho WHERE MaHangHienThi = (
  SELECT TOP 1 MaHangHienThi FROM dbo.vw_PMH_TrangThaiMaHangTheoKho GROUP BY MaHangHienThi HAVING COUNT(*) > 1
);
-- Bản 11.60 — kiểm tra cột ThueNhap mới:
SELECT TOP 20 MaKho, MaHangHienThi, TenHang, MaNCC, ThueNhap FROM dbo.vw_PMH_TrangThaiMaHangTheoKho WHERE ThueNhap IS NOT NULL;
