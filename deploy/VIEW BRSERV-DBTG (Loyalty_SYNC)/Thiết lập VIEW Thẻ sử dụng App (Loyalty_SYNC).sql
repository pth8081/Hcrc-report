/* deploy/VIEW BRSERV-DBTG (Loyalty_SYNC)/Thiết lập VIEW Thẻ sử dụng App (Loyalty_SYNC).sql
   ============================================================================
   BẢN 12.34 — Nguồn "khách hàng dùng App" cho sheet MỚI "So sánh
   Thẻ/App/Vãng lai" của "Báo cáo chân dung khách hàng"
   (bc-chan-dung-khach-hang) — xem bc-chan-dung-khach-hang.md mục "Nguồn
   'App'".

   NGUỒN THẬT (người dùng xác nhận trực tiếp, kèm mẫu dữ liệu, 12/2026):
   máy chủ `BRSERV-DBTG`, CSDL `Loyalty_SYNC`, bảng `dbo.CRM_CSCARD` — bảng
   NHẬT KÝ sự kiện thẻ (1 CARD_ID có thể có NHIỀU dòng theo thời gian, cột
   `ACTION` ghi loại sự kiện: `new_card` (đăng ký thẻ/app lần đầu),
   `confirm_card`, `update_customer`, `change_phone`...). Người dùng xác
   nhận: `ACTION IN ('new_card', 'confirm_card')` nghĩa là khách hàng ĐÃ
   ĐĂNG KÝ APP (bản ĐẦU chỉ nhận `new_card` — người dùng xác nhận THÊM
   `confirm_card` cũng tính, SỬA lại ngay cùng phiên làm việc, trước khi
   deploy) — KHÔNG gộp thêm `update_customer`/`change_phone` (rõ ràng
   không liên quan đăng ký app) — nếu hiểu sai, sửa lại điều kiện WHERE
   bên dưới, KHÔNG đoán thêm điều kiện khác khi chưa xác nhận lại.

   VIEW NÀY GOM VỀ ĐÚNG 1 DÒNG/CARD_ID (GROUP BY) — BẮT BUỘC, mirror ĐÚNG
   bài học ROW_NUMBER() đã rút ra ở "Thiết lập VIEW Thẻ khách hàng (DSMART16
   trung tâm).sql" (bản 12.14): job ETL ("table", SNAPSHOT KeepHistory=0,
   xem etl/scripts/seedTheSuDungAppSync.js) cần KeyColumn (CardId) là KHOÁ
   DUY NHẤT trên VIEW — CARD_ID có nhiều dòng (nhiều ACTION) nếu KHÔNG gộp
   sẽ khiến job chọn NGẪU NHIÊN 1 dòng khi ghi dwh.ReportFacts (đụng UNIQUE
   constraint SourceSystem+Domain+EntityCode+EventDate).

   CẦN alias ĐÚNG tên cột `CardId`/`DaSuDungApp` — HỢP ĐỒNG cột ĐÃ CỐ ĐỊNH
   trong code (xem rp-server/lib/customerProfileCore.js:APP_USAGE_DOMAIN/
   loadAppUsageFlagByCardIds()) — đổi tên cột ở VIEW mà KHÔNG sửa code sẽ
   khiến job đồng bộ chạy được nhưng báo cáo đọc ra "Không dùng app" cho
   TẤT CẢ (field JSON không khớp tên, mặc định coi là chưa dùng — KHÔNG có
   lỗi/cảnh báo gì để phát hiện, xem APP_USAGE_TRUTHY ở file code trên).

   CARD_ID ở bảng này ĐÃ ĐÚNG ĐỊNH DẠNG thật khớp STRANS.CARD_ID/
   CRD_INFO.CARD_ID của DSMART16 (vd "E14000207465") — KHÁC bảng voucher
   PMCRDINF (nơi mã quét ra LUÔN thừa 1 ký tự 'C' đầu, xem
   api-server/lib/voucherRedeemService.js:normalizeCardId()) — KHÔNG cần
   xử lý cắt ký tự gì thêm ở đây.

   SNAPSHOT (EventDate = GETDATE() cho MỌI dòng, mirror domain
   `the_khach_hang`/`pmh_trangthai_makho`) — KHÔNG có khái niệm "lịch sử"
   (trạng thái "đã đăng ký app" không có "hôm qua khác hôm nay" cần giữ
   lại), KeepHistory=0, 1 nguồn DUY NHẤT đã đủ.

   NGUỒN NÀY LÀ MÁY CHỦ KHÁC HẲN DSMART16 — khi cấu hình "Nguồn dữ liệu"
   trên etl-admin, tạo MỚI 1 Nguồn dữ liệu riêng trỏ `BRSERV-DBTG`/
   `Loyalty_SYNC` (KHÔNG dùng lại Nguồn dữ liệu "DSMART16 - Live" đã có) —
   xem bước đầy đủ ở bc-chan-dung-khach-hang.md.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE Loyalty_SYNC;
GO

CREATE OR ALTER VIEW dbo.vw_HCRC_TheSuDungApp AS
SELECT
    RTRIM(c.CARD_ID)                                                          AS CardId,
    CASE WHEN MAX(CASE WHEN UPPER(LTRIM(RTRIM(c.ACTION))) IN ('NEW_CARD', 'CONFIRM_CARD') THEN 1 ELSE 0 END) = 1
         THEN 'Có' ELSE 'Không' END                                          AS DaSuDungApp,
    CAST(GETDATE() AS DATE)                                                   AS EventDate
FROM dbo.CRM_CSCARD c
WHERE c.CARD_ID IS NOT NULL AND RTRIM(c.CARD_ID) <> ''
GROUP BY RTRIM(c.CARD_ID);
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_HCRC_TheSuDungApp ORDER BY CardId;
-- Đối chiếu CardId KHÔNG trùng dòng nào (khoá tự nhiên — LUÔN ra 0 dòng,
-- GROUP BY ở trên đã đảm bảo):
SELECT CardId, COUNT(*) AS SoLuong FROM dbo.vw_HCRC_TheSuDungApp GROUP BY CardId HAVING COUNT(*) > 1;
-- Đếm thử số thẻ "Có dùng app" (đối chiếu cảm quan với số liệu thật bên
-- app trước khi đồng bộ vào báo cáo):
SELECT DaSuDungApp, COUNT(*) AS SoThe FROM dbo.vw_HCRC_TheSuDungApp GROUP BY DaSuDungApp;
