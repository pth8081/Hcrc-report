/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 12.8 — Nguồn dữ liệu NỀN TẢNG cho báo cáo "Báo cáo chân dung khách
   hàng" (bc-chan-dung-khach-hang, Phòng MKT) — xem "bc-chan-dung-khach-hang.md".

   ĐIỀU TRA THẬT (04/12/2026, qua INFORMATION_SCHEMA.COLUMNS + dữ liệu thật
   trên DSMART16, đã TEST VIEW này chạy ~1 giây — KHÔNG đoán):
     - `dbo.PMCRDCODE` (CARD_ID char12, ~1.053.372 dòng) — ánh xạ Mã thẻ ->
       Mã khách hàng (CUST_ID). 1 KHÁCH HÀNG CÓ THỂ CÓ NHIỀU THẺ (xác nhận
       thật: 5 CARD_ID liên tiếp cùng 1 CUST_ID trong dữ liệu mẫu).
     - `dbo.CUSTOMER` (CUST_ID char12, ~358.562 dòng) — Tên/SĐT khách hàng
       thật. CUST_NAME_U (Unicode, KHÔNG dùng CUST_NAME lỗi font) = Tên.
       MOBI ưu tiên, rơi về PHONE nếu MOBI trống.

   ⚠️ KHÔNG JOIN TRỰC TIẾP LÚC CHẠY BÁO CÁO — PMCRDCODE.CARD_ID KHÔNG CÓ
   INDEX (chỉ có khoá chính CLUSTERED trên PASSCODE, đã xác nhận qua
   sys.indexes thật) — 1 câu JOIN lọc theo CARD_ID cụ thể (vd nối với
   STRANS) sẽ quét TOÀN BỘ 1 triệu+ dòng, treo hàng phút (đã tái hiện thật
   lúc điều tra). VIEW NÀY join KHÔNG lọc gì (1 lượt quét trọn 2 bảng,
   nhanh) — đồng bộ ĐỊNH KỲ (xem etl/scripts/seedTheKhachHangSync.js) về
   dwh.ReportFacts CỦA HỆ THỐNG MÌNH (tự đánh index được, không cần DBA) —
   báo cáo tra cứu CardId -> CustId/Tên/SĐT qua ĐÓ, không đụng PMCRDCODE/
   CUSTOMER nữa lúc chạy báo cáo.

   SNAPSHOT (EventDate = GETDATE() cho MỌI dòng, mirror domain
   `pmh_trangthai_makho`) — KHÔNG có khái niệm "lịch sử" (Mã thẻ/Mã khách
   hàng không có "hôm qua khác hôm nay" cần giữ lại) — KHÔNG cần VIEW
   Lịch sử (DSMART16_EOM) riêng cho bảng này: PMCRDCODE/CUSTOMER là bảng
   DANH MỤC/THAM CHIẾU (master data), KHÔNG lưu trữ theo tháng như STRANS —
   1 nguồn DUY NHẤT (Live) đã đủ, không có "phần cũ hơn" nằm ở CSDL khác.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_TheKhachHang AS
SELECT
    RTRIM(pc.CARD_ID)                AS CardId,
    RTRIM(pc.CUST_ID)                AS CustId,
    cu.CUST_NAME_U                   AS TenKhachHang,
    COALESCE(NULLIF(RTRIM(cu.MOBI), ''), NULLIF(RTRIM(cu.PHONE), '')) AS SoDienThoai,
    CAST(GETDATE() AS DATE)          AS EventDate
FROM dbo.PMCRDCODE pc
JOIN dbo.CUSTOMER cu ON cu.CUST_ID = pc.CUST_ID
WHERE pc.CARD_ID IS NOT NULL AND RTRIM(pc.CARD_ID) <> '';
GO

-- Kiểm tra nhanh sau khi tạo (kỳ vọng chạy DƯỚI VÀI GIÂY — nếu chậm, báo
-- lại ngay, đừng chạy job ETL thật trước khi xác nhận):
SELECT TOP 20 * FROM dbo.vw_TheKhachHang;
