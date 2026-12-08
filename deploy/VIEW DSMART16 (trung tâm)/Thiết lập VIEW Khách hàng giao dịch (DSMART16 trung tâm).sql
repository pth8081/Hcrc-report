/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 12.8 — Nguồn GIAO DỊCH cho báo cáo "Báo cáo chân dung khách hàng"
   (bc-chan-dung-khach-hang, Phòng MKT) — xem "bc-chan-dung-khach-hang.md".

   NGUỒN: `dbo.STRANS` — bảng CHI TIẾT TỪNG DÒNG HÀNG (có cột IDX, nhiều
   dòng/1 TRANS_NUM) — VIEW này GOM về ĐÚNG 1 DÒNG/BILL (GROUP BY TRANS_NUM).

   QUY TẮC LỌC/CÔNG THỨC — MIRROR ĐÚNG domain `doanhthu_the_chinhanh` đã
   CÓ SẴN VÀ ĐÃ XÁC NHẬN với đội MKT (xem "deploy/VIEW DSMART16 (trung
   tâm)/Thiết lập VIEW Doanh thu theo Thẻ chi nhánh (Script A+B, DSMART16 +
   DSMART16_EOM).sql" — ĐỐI CHIẾU file đó nếu sửa công thức ở đây, KHÔNG
   suy luận lại từ đầu):
     - TRANS_CODE IN ('221','222') — 221 = bán lẻ, 222 = trả hàng bán lẻ.
       LOẠI HẲN bán buôn (211/212/232) — "Chân dung khách hàng" là báo cáo
       MKT, CHỈ đo khách hàng cá nhân mua lẻ, ĐÚNG quy ước "mẫu báo cáo
       MKT loại trừ bán buôn" đã chốt (xem lib/brgWeeklyPostCore.js).
     - STATUS <> 'D' — loại giao dịch huỷ (CÙNG quy ước `doanhthu_the_chinhanh`).
     - "Doanh số" = AMOUNT + SURPLUS + VAT_AMT (GỒM VAT — quy ước MKT đã
       chốt ở `doanhthu_the_chinhanh`, KHÁC "Doanh thu" CHƯA gồm VAT của
       domain `doanhthu_chinhanh` KHÔNG LIÊN QUAN) — 222 (trả hàng) trừ đi.
     - "Lợi nhuận" = SURPLUS (CHỈ phần lãi gộp, KHÔNG gồm AMOUNT/VAT_AMT —
       ĐÚNG quy ước "Lãi gộp" = SURPLUS đã dùng xuyên suốt dự án, vd
       measure LaiGop của domain `doanhthu_sku_nganhhang` — xem
       lib/pushSaleCore.js/lib/brgWeeklyPostCore.js) — bản 12.12, theo yêu
       cầu người dùng, thêm cột "Lợi nhuận trong kỳ"/"%Tỷ lệ lợi nhuận".

   KHOÁ DÒNG (KeyColumn ở job ETL) = TransNum, EventDate = TranDate — đây
   là NHẬT KÝ GIAO DỊCH THẬT (1 bill không lặp lại), KeepHistory=1 (KHÁC
   `vw_TheKhachHang` — bảng đó là snapshot danh mục).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.

   ⚠️ SỬA BẢN 12.34 (theo yêu cầu người dùng — thêm sheet "So sánh
   Thẻ/App/Vãng lai" cho "Báo cáo chân dung khách hàng") — BỎ điều kiện lọc
   `CARD_ID IS NOT NULL` (trước đây loại HẲN giao dịch không gắn thẻ) — VIEW
   giờ trả CẢ giao dịch "khách vãng lai" (CardId = NULL), CẦN để tính doanh
   số không dùng thẻ. AN TOÀN cho 2 sheet cũ "Chi tiết"/"Tổng hợp"
   (lib/customerProfileCore.js:loadTransactionsInRange() mặc định VẪN tự
   lọc bỏ dòng CardId rỗng ở tầng ứng dụng — xem tham số requireCardId —
   không đổi hành vi 2 sheet đó). SAU KHI deploy VIEW này (CẢ bản Live lẫn
   Lịch sử dưới đây), BẮT BUỘC chạy lại
   `node scripts/resyncKhachHangGiaoDichWatermark.js --confirm` (script ĐÃ
   CÓ SẴN, không đổi gì) để quét lại lịch sử lấy bù dữ liệu khách vãng lai
   — xem hướng dẫn triển khai bản 12.34.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_KhachHangGiaoDich AS
SELECT
    RTRIM(s.TRANS_NUM)               AS TransNum,
    RTRIM(s.CARD_ID)                 AS CardId,
    RTRIM(s.STK_ID)                  AS StkId,
    CAST(s.TRAN_DATE AS DATE)        AS TranDate,
    SUM(CASE
          WHEN s.TRANS_CODE = '221' THEN s.AMOUNT + s.SURPLUS + s.VAT_AMT
          WHEN s.TRANS_CODE = '222' THEN -(s.AMOUNT + s.SURPLUS + s.VAT_AMT)
          ELSE 0
        END)                        AS DoanhSo,
    SUM(CASE
          WHEN s.TRANS_CODE = '221' THEN s.SURPLUS
          WHEN s.TRANS_CODE = '222' THEN -s.SURPLUS
          ELSE 0
        END)                        AS LoiNhuan
FROM dbo.STRANS s
WHERE s.STATUS <> 'D'
  AND s.TRANS_CODE IN ('221', '222')
GROUP BY s.TRANS_NUM, s.CARD_ID, s.STK_ID, CAST(s.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_KhachHangGiaoDich ORDER BY TranDate DESC;
-- Đối chiếu TransNum KHÔNG trùng dòng nào (khoá tự nhiên):
SELECT TransNum, COUNT(*) AS SoLuong FROM dbo.vw_KhachHangGiaoDich GROUP BY TransNum HAVING COUNT(*) > 1;
