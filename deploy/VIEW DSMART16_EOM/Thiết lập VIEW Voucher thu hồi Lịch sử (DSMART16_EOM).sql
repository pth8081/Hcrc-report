/* deploy/VIEW DSMART16_EOM/Thiết lập VIEW Voucher thu hồi Lịch sử (DSMART16_EOM).sql
   ============================================================================
   BẢN 11.99 — BỔ SUNG, theo báo cáo người dùng: "Báo cáo thu hồi Voucher"
   (bản 11.96) chỉ thấy dữ liệu GẦN ĐÂY, KHÔNG thấy dữ liệu tháng trước
   (vd trạng thái `N` của tháng 11/2026 không còn thấy khi tra trực tiếp
   `DSMART16` Live) — NGUYÊN NHÂN GIỐNG HỆT lỗi đã gặp + đã sửa ở báo cáo
   doanh thu/đơn đặt hàng (xem "báo cáo doanh thu cuối ngày.md" Script B,
   "Thiết lập VIEW Đơn đặt hàng Lịch sử (DSMART16_EOM).sql"): VIEW "Live"
   (`vw_VoucherThuHoi` trên `DSMART16`) chỉ đọc `dbo.PMCRDRCV` — bảng này
   CHỈ giữ giao dịch gần đây, dữ liệu CŨ HƠN đã được DSMART tự chuyển sang
   CSDL RIÊNG `DSMART16_EOM`.

   ĐÃ XÁC NHẬN THẬT (03/12/2026, qua INFORMATION_SCHEMA.TABLES/COLUMNS +
   dữ liệu thật trên CSDL `DSMART16_EOM`, KHÔNG đoán) — KHÁC domain "Đơn
   đặt hàng" (phải UNION ALL ~93 bảng `STRANS_YYYYMM`): bảng lưu trữ ở
   đây là **1 BẢNG DUY NHẤT** `dbo.PMCRDRCV_ARC` (hậu tố "_ARC" = Archive),
   CÙNG KHUÔN CỘT chính xác với `dbo.PMCRDRCV` (TRANS_NUM/TRANS_CODE/
   TRAN_DATE/TRAN_TIME/BU_ID/REMARK/STATUS/STK_ID/CUST_ID/CARD_ID/TYPE/
   VALUE_AMT/CDISC_CODE/REF_AMT/RCV_NUM/RCV_DATE/BUY_MARK/MARK_MUL/
   DISC_RATE/DISC_AMT) — KHÔNG cần UNION/dynamic SQL/stored procedure
   chạy lại hàng tháng như domain "Đơn đặt hàng" (1 bảng cố định, không
   tách theo tháng).

   VIEW này dùng CÙNG TÊN (`vw_VoucherThuHoi`) với VIEW "Live" (xem
   "deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher thu hồi
   (DSMART16 trung tâm).sql") — ĐÚNG mẫu "Đơn đặt hàng Lịch sử" đã có —
   vì nằm ở CSDL KHÁC (`DSMART16_EOM`), rp-server/ETL không cần biết dữ
   liệu tới từ VIEW nào, chỉ cần ĐÚNG khuôn cột/alias.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16_EOM;
GO

CREATE OR ALTER VIEW dbo.vw_VoucherThuHoi AS
SELECT
    RTRIM(r.CARD_ID)                 AS CardId,
    RTRIM(r.TRANS_NUM)               AS TransNum,
    r.TRANS_CODE                     AS TransCode,
    CAST(r.TRAN_DATE AS DATE)        AS TranDate,
    r.STATUS                         AS Status,
    RTRIM(r.BU_ID)                   AS BuId,
    RTRIM(r.STK_ID)                  AS StkId,
    NULLIF(RTRIM(r.CUST_ID), '')     AS CustId,
    r.VALUE_AMT                      AS ValueAmt
FROM dbo.PMCRDRCV_ARC r
WHERE r.TRANS_CODE = '221'
  AND r.CARD_ID IS NOT NULL AND RTRIM(r.CARD_ID) <> ''
  -- STATUS IN ('N','1') — bản 12.0, LỖI THẬT phát hiện qua dữ liệu thật
  -- (người dùng chạy GROUP BY Status trên bảng này) — ngoài 'N'/'1' (đã
  -- xác nhận = ĐÃ thu hồi thật, 605627+1480 dòng) còn có 'D' (10 dòng,
  -- giao dịch BỊ HUỶ — quan sát thật: nguyên 1 TRANS_NUM, 5 CARD_ID cùng
  -- bị đánh dấu 'D' đồng loạt), 'R' (3 dòng, giao dịch ĐÃ HOÀN LẠI) và
  -- trống/NULL (728 dòng, dữ liệu thiếu trạng thái) — người dùng xác
  -- nhận CẢ 3 loại này KHÔNG tính là "đã thu hồi thật", loại hẳn khỏi
  -- báo cáo.
  AND r.STATUS IN ('N', '1');
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_VoucherThuHoi ORDER BY TranDate DESC;
-- Đối chiếu đủ giá trị Status (phải thấy CẢ 'N' lẫn '1' nếu dữ liệu lưu
-- trữ còn đủ như file mẫu người dùng gửi ban đầu):
SELECT Status, COUNT(*) AS SoLuong FROM dbo.vw_VoucherThuHoi GROUP BY Status;
-- Đối chiếu CardId KHÔNG trùng dòng nào (khoá tự nhiên đã chốt, xem VIEW Live):
SELECT CardId, COUNT(*) AS SoLuong FROM dbo.vw_VoucherThuHoi GROUP BY CardId HAVING COUNT(*) > 1;
