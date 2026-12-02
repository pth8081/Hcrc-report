/* ============================================================================
   VIEW "PMH Giá nhập khuyến mãi" (bản 11.87, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — báo cáo "BC thay đổi GN KM" (giá nhập khuyến
   mãi), 1 trong 2 sheet CUỐI CÙNG còn thiếu của file mẫu thật "Mẫu Báo
   Cáo PMH.xlsx" (xem "bc-pmh-full-barcode.md" mục "6 sheet khác" — trước
   đây đánh dấu "THẬT SỰ CHƯA CÓ — cần hỏi DBA" vì tưởng cần bảng
   `HISIMPPR`, đã xác nhận RỖNG HOÀN TOÀN 2 lần).

   PHÁT HIỆN MỚI (02/12/2026, theo người dùng) — KHÔNG CẦN HISIMPPR:
   `dbo.STRANS` (CÙNG nguồn `TRANS_CODE IN ('133','333')` đã dùng cho 2
   báo cáo "Nhập hàng theo ngành hàng"/"...theo mã hàng") ĐÃ CÓ SẴN cột
   `MDISC_CODE`/`MDISC_AMT` ngay trên TỪNG DÒNG giao dịch nhập — xác nhận
   bằng dữ liệu thật: `MDISC_CODE` là mã đợt khuyến mãi (chuỗi số dài, vd
   "400726110112"), `MDISC_AMT` là SỐ TIỀN giảm giá THẬT (không phải %,
   `MDISC_RATE` luôn = 0 trong mẫu đã xem — giảm theo số tiền cố định),
   `MDISC_TYPE` luôn = "03" trong mẫu đã xem. KHÔNG có bảng "giá cũ→giá
   mới" sẵn như kiểu "Thay đổi giá bán" — thay vào đó TỰ TÍNH "giá trước
   KM"/"giá sau KM" từ CHÍNH 1 dòng giao dịch:
     - Giá nhập SAU khuyến mãi (giá THẬT đã trả) = AMOUNT / QTY.
     - Giá nhập TRƯỚC khuyến mãi (giá gốc, suy ra) = (AMOUNT + MDISC_AMT) / QTY.
     - Mức giảm/đơn vị = MDISC_AMT / QTY; % giảm = MDISC_AMT / (AMOUNT + MDISC_AMT).
   Đúng tinh thần "thay đổi giá" (giá gốc → giá đã áp dụng) như sheet mẫu,
   không cần bảng lịch sử nào khác.

   ⚠️ GIẢ ĐỊNH CHƯA CHỐT TUYỆT ĐỐI (giống hệt cảnh báo ở "BC thay đổi
   GBKM") — dựa trên ĐÚNG 1 mẫu dữ liệu thật đã xem (TOÀN BỘ dòng mẫu đều
   TRANS_CODE='133' — CHƯA xác nhận '333' có MDISC_CODE hay không, VIEW
   này vẫn để `TRANS_CODE IN ('133','333')` cho ĐỦ phạm vi như 2 báo cáo
   nhập hàng kia, nếu sau này phát hiện '333' không bao giờ có MDISC_CODE
   thì VIEW này tự nhiên không có dòng nào thuộc kênh đó, không sai gì).
   `MDISC_TYPE`/`MDISC_RATE` CHƯA được dùng tới (giữ lại CHỈ để tham khảo
   nếu sau này cần phân biệt kiểu giảm giá khác "theo số tiền cố định").

   NGUỒN TỪNG CỘT:
     - Nhập hàng (TRANS_CODE/QTY/AMOUNT) — `dbo.STRANS`, ĐÚNG phạm vi
       `TRANS_CODE IN ('133','333')`, `STATUS NOT IN ('D','E')` đã xác
       nhận ở "báo cáo doanh thu-nhập hàng theo ngành hàng.md" — CHỈ LỌC
       THÊM `MDISC_CODE` có giá trị thật (khuyến mãi).
     - Mã hàng/Tên hàng — `dbo.SKU_DEF` (SKU_CODE/FULL_NAME_U), ĐÚNG mẫu
       2 báo cáo nhập hàng trên.
     - Mã NCC/Tên NCC — `dbo.STRANS.SUPP_ID` TRỰC TIẾP trên CHÍNH dòng
       giao dịch (không cần OUTER APPLY "giao dịch gần nhất" như các VIEW
       PMH khác — mỗi dòng NHẬP đã tự mang đúng NCC của chính lần nhập
       đó) JOIN `dbo.SUPPLIER` lấy `SUPP_NAME_U` (Unicode).
     - Mã kho — `STRANS.STK_ID` TRẦN, KHÔNG dịch tên siêu thị (ĐÚNG mẫu
       đã chấp nhận ở "bc-nhap-hang-sku-nganhhang.md" — bộ lọc "Siêu thị"
       dịch tên qua "Ánh xạ Điểm - STK_ID", cột kết quả giữ mã trần).
     - MaThucThe (khoá chính) — `STK_ID + TRANS_NUM + IDX` (khoá tự nhiên
       CHI TIẾT TỪNG DÒNG giao dịch của STRANS — "1 hoá đơn = 1 TRANS_NUM,
       IDX = số thứ tự dòng trong hoá đơn đó", xác nhận qua các VIEW khác
       đã dùng khoá này, vd "Thiết lập VIEW Hoá đơn theo khoảng giá trị").

   ‼️ LƯU Ý DUNG LƯỢNG — VIEW này KHÔNG gộp dòng (1 dòng/giao dịch nhập
   CÓ khuyến mãi), nhưng phạm vi ĐÃ bị lọc hẹp hơn NHIỀU so với toàn bộ
   nhập hàng (chỉ giao dịch CÓ `MDISC_CODE`) — dự kiến nhỏ hơn hẳn domain
   `nhaphang_sku_nganhhang`.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_PMH_GiaNhapKhuyenMai AS
SELECT
    m.STK_ID + '_' + CAST(m.TRANS_NUM AS VARCHAR(50)) + '_' + CAST(m.IDX AS VARCHAR(10)) AS MaThucThe,
    m.STK_ID,
    m.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,
    d.FULL_NAME_U               AS TenHang,
    m.SUPP_ID                   AS MaNCC,
    s.SUPP_NAME_U                AS TenNCC,
    m.TRANS_CODE                AS LoaiGiaoDich,
    RTRIM(m.MDISC_CODE)         AS MaKhuyenMai,
    CAST(m.TRAN_DATE AS DATE)  AS WORK_DATE,
    m.QTY                       AS SoLuong,
    (m.AMOUNT + m.MDISC_AMT) / NULLIF(m.QTY, 0) AS GiaNhapTruocKM,
    m.MDISC_AMT / NULLIF(m.QTY, 0)              AS MucGiamDonVi,
    m.MDISC_AMT                                  AS TongTienGiam,
    m.AMOUNT / NULLIF(m.QTY, 0)                  AS GiaNhapSauKM,
    CASE WHEN (m.AMOUNT + m.MDISC_AMT) <> 0
         THEN m.MDISC_AMT * 100.0 / (m.AMOUNT + m.MDISC_AMT)
         ELSE 0 END                              AS PhanTramGiam
FROM dbo.STRANS m
JOIN dbo.SKU_DEF d ON d.SKU_ID = m.SKU_ID
LEFT JOIN dbo.SUPPLIER s ON s.SUPP_ID = m.SUPP_ID
WHERE m.TRANS_CODE IN ('133','333') AND m.STATUS NOT IN ('D','E')
  AND m.MDISC_CODE IS NOT NULL AND RTRIM(m.MDISC_CODE) <> '';
GO

-- Kiểm tra nhanh sau khi tạo — phải thấy đủ cột, Giá nhập trước/sau KM
-- có số hợp lý (trước >= sau), % giảm trong khoảng 0-100:
SELECT TOP 20 * FROM dbo.vw_PMH_GiaNhapKhuyenMai ORDER BY WORK_DATE DESC;
-- Đối chiếu TỔNG số tiền giảm với câu SELECT gốc trên STRANS (phải khớp
-- TUYỆT ĐỐI):
SELECT SUM(MDISC_AMT) AS TongTienGiamGoc FROM dbo.STRANS
WHERE TRANS_CODE IN ('133','333') AND STATUS NOT IN ('D','E') AND MDISC_CODE IS NOT NULL AND RTRIM(MDISC_CODE) <> '';
SELECT SUM(TongTienGiam) AS TongTienGiamView FROM dbo.vw_PMH_GiaNhapKhuyenMai;
-- Đếm số dòng theo kênh mua (133/333) — xem thực tế '333' có khuyến mãi
-- hay không (xem ghi chú "GIẢ ĐỊNH CHƯA CHỐT" ở trên):
SELECT LoaiGiaoDich, COUNT(*) AS SoDong FROM dbo.vw_PMH_GiaNhapKhuyenMai GROUP BY LoaiGiaoDich;
