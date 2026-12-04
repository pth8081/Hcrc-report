/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 12.8 — Nguồn dữ liệu NỀN TẢNG cho báo cáo "Báo cáo chân dung khách
   hàng" (bc-chan-dung-khach-hang, Phòng MKT) — xem "bc-chan-dung-khach-hang.md".

   ⚠️ SỬA LẠI BẢN 12.14 (04/12/2026) — ĐỔI NGUỒN TỪ `dbo.PMCRDCODE` SANG
   `dbo.CRD_INFO` — SỰ CỐ THẬT PHÁT HIỆN TRÊN PRODUCTION, ĐỌC KỸ TRƯỚC KHI
   SỬA LẠI VIEW NÀY LẦN NỮA:

   Bản 12.8 điều tra qua INFORMATION_SCHEMA.COLUMNS xác nhận `PMCRDCODE`
   "đúng cấu trúc" (CARD_ID -> CUST_ID) và TEST VIEW chạy nhanh (~1 giây) —
   nhưng CHƯA BAO GIỜ kiểm tra PMCRDCODE có thực sự JOIN RA ĐƯỢC với mã thẻ
   THẬT đang dùng ở quầy thu ngân (`dbo.STRANS.CARD_ID`) hay không. Sau khi
   báo cáo chạy thật trên production, người dùng phát hiện 5.077/5.078
   khách hàng (99,98%) KHÔNG RA được Tên/SĐT — kể cả khách hàng có giao dịch
   từ 01/03/2020 (không phải lỗi đồng bộ/thẻ mới, mà SAI TỪ GỐC).

   Điều tra thật (04/12/2026, phối hợp trực tiếp với người dùng chạy SQL
   trên DSMART16 thật, KHÔNG đoán):
     - PMCRDCODE (1.053.372 dòng): 0% JOIN được với CARD_ID thật trong
       STRANS ở MỌI khoảng ngày thử (cả giao dịch mới 01-04/12/2026 LẪN giao
       dịch có từ 2020) — kể cả thẻ MỚI MỞ gần nhất trong PMCRDCODE (tới
       01/12/2026) vẫn dùng tiền tố "C3"/"C4" hoàn toàn khác tiền tố "E1..."
       (chiếm 95,6% giao dịch thật). PMCRDCODE rõ ràng là 1 bảng/module
       KHÁC (có thể 1 chương trình thẻ cũ/không còn dùng), KHÔNG liên quan
       tới thẻ thành viên THẬT của hệ thống POS bán lẻ.
     - Đã thử + loại trừ: PMCRDINF (bảng voucher/thẻ giảm giá — có CARD_ID
       riêng nhưng cũng không khớp "E1..."); PASSCODE (cột khác trong
       PMCRDCODE — giá trị LUÔN trùng CARD_ID, không phải mã khác).
     - QUÉT TỰ ĐỘNG toàn bộ CSDL (mọi cột char(12)/nchar(12) ở mọi bảng) với
       đúng 1 mã thẻ thật 'E14000203730' (có giao dịch thật 04/12/2026) ->
       tìm ra khớp ở NHIỀU bảng cùng lúc, tất cả cùng trỏ về 1 CUST_ID:
       `dbo.CUSTOMER.CARD_ID` (cột RIÊNG, khác PMCRDCODE), `dbo.CRD_INFO`,
       `dbo.CRD_INFO_CLS`, `dbo.CBARCODE`, `dbo.CSCARD` — xác nhận đây mới
       là "họ" bảng thẻ THẬT, PMCRDCODE/PMCRDINF hoàn toàn không liên quan.
     - XÁC NHẬN QUY MÔ LỚN (không chỉ đúng 1 mã mẫu): thay PMCRDCODE bằng
       `dbo.CRD_INFO` trong câu JOIN y hệt VIEW này -> **100% bill join được**
       (6.853/6.853 bill bán lẻ thật trong khoảng ngày thử 01-04/12/2026),
       khác hẳn 0% của PMCRDCODE.
     - CHỌN `CRD_INFO` (537.273 dòng) THAY VÌ `CRD_INFO_CLS` (537.026
       dòng, ít hơn 247 dòng) — 247 dòng chênh lệch đều là thẻ CÓ CUST_ID
       hợp lệ nhưng THIẾU CUST_TYPE (CRD_INFO_CLS lọc theo phân loại khách
       hàng, không liên quan tới việc có tra được danh tính hay không) —
       dùng CRD_INFO_CLS sẽ BỎ SÓT 247 thẻ hợp lệ không cần thiết.

   BÀI HỌC rút ra (ghi lại để KHÔNG lặp lại): kiểm tra "VIEW chạy được,
   đúng cấu trúc cột, TOP 20 ra dữ liệu" là CHƯA ĐỦ cho 1 bảng dùng để JOIN
   theo khoá (CARD_ID) — PHẢI kiểm tra THÊM tỷ lệ JOIN THỰC TẾ với bảng giao
   dịch thật (STRANS) trước khi coi là nguồn đáng tin cậy, đặc biệt khi hệ
   thống nguồn (DSMART16) có NHIỀU bảng tên gần giống nhau cùng tồn tại
   song song (PMCRDCODE/PMCRDINF/CRD_INFO/CRD_INFO_CLS/CBARCODE/CSCARD...).

   ĐIỀU TRA GỐC (giữ lại, vẫn đúng cho phần CUSTOMER — chỉ phần nguồn
   CARD_ID->CUST_ID đổi từ PMCRDCODE sang CRD_INFO):
     - `dbo.CRD_INFO` (CARD_ID char12, ~537.273 dòng) — ánh xạ Mã thẻ ->
       Mã khách hàng (CUST_ID). 1 KHÁCH HÀNG CÓ THỂ CÓ NHIỀU THẺ.
     - `dbo.CUSTOMER` (CUST_ID char12, ~358.562 dòng) — Tên/SĐT khách hàng
       thật. CUST_NAME_U (Unicode, KHÔNG dùng CUST_NAME lỗi font) = Tên.
       MOBI ưu tiên, rơi về PHONE nếu MOBI trống.

   ⚠️ KHÔNG JOIN TRỰC TIẾP LÚC CHẠY BÁO CÁO — CRD_INFO.CARD_ID (như
   PMCRDCODE trước đây) KHÔNG CÓ INDEX đảm bảo tốc độ khi lọc theo CARD_ID
   cụ thể join với STRANS — VIEW NÀY join KHÔNG lọc gì (1 lượt quét trọn 2
   bảng, nhanh) — đồng bộ ĐỊNH KỲ (xem etl/scripts/seedTheKhachHangSync.js)
   về dwh.ReportFacts CỦA HỆ THỐNG MÌNH (tự đánh index được, không cần DBA)
   — báo cáo tra cứu CardId -> CustId/Tên/SĐT qua ĐÓ, không đụng
   CRD_INFO/CUSTOMER nữa lúc chạy báo cáo.

   SNAPSHOT (EventDate = GETDATE() cho MỌI dòng, mirror domain
   `pmh_trangthai_makho`) — KHÔNG có khái niệm "lịch sử" (Mã thẻ/Mã khách
   hàng không có "hôm qua khác hôm nay" cần giữ lại) — KHÔNG cần VIEW
   Lịch sử (DSMART16_EOM) riêng cho bảng này: CRD_INFO/CUSTOMER là bảng
   DANH MỤC/THAM CHIẾU (master data), KHÔNG lưu trữ theo tháng như STRANS —
   1 nguồn DUY NHẤT (Live) đã đủ, không có "phần cũ hơn" nằm ở CSDL khác.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

-- ⚠️ ROW_NUMBER() khử trùng CARD_ID (bản 12.14, phát hiện qua review độc
-- lập) — CRD_INFO có cột IDX (như STRANS có IDX cho "nhiều dòng/1
-- TRANS_NUM") GỢI Ý CÓ THỂ có nhiều dòng/1 CARD_ID, nhưng CHƯA kiểm chứng
-- được chắc chắn trên dữ liệu thật quy mô đầy đủ (chỉ xác nhận ĐÚNG 1
-- CUST_ID cho đúng 1 mã thẻ mẫu lúc điều tra, không phải TOÀN BỘ 537.273
-- dòng). Nếu KHÔNG khử trùng ở đây mà CRD_INFO thật sự có >1 dòng cho 1
-- CARD_ID, VIEW sẽ nhân đôi dòng ra NGOÀI, và job ETL (ForceSinglePassExtract,
-- KeepHistory=0 — xem etl/scripts/seedTheKhachHangSync.js) sẽ chọn NGẪU
-- NHIÊN 1 trong các dòng trùng đó khi ghi vào dwh.ReportFacts (do đụng
-- UNIQUE constraint SourceSystem+Domain+EntityCode+EventDate — xem
-- etl/lib/upsert.js:dedupeByBusinessKey(), thắng/thua theo THỨ TỰ ĐỌC,
-- KHÔNG có ORDER BY ở VIEW này nên không đoán trước được) — ÂM THẦM gán
-- SAI khách hàng cho 1 mã thẻ, không có lỗi/cảnh báo gì để phát hiện. Khử
-- trùng NGAY TẠI VIEW (ROW_NUMBER, chọn CUST_ID nhỏ nhất — tiêu chí tuỳ ý
-- nhưng ỔN ĐỊNH/lặp lại được) để AN TOÀN bất kể CRD_INFO có trùng thật hay
-- không — không cần biết trước câu trả lời vẫn đúng.
CREATE OR ALTER VIEW dbo.vw_TheKhachHang AS
SELECT CardId, CustId, TenKhachHang, SoDienThoai, EventDate
FROM (
    SELECT
        RTRIM(pc.CARD_ID)                AS CardId,
        RTRIM(pc.CUST_ID)                AS CustId,
        cu.CUST_NAME_U                    AS TenKhachHang,
        COALESCE(NULLIF(RTRIM(cu.MOBI), ''), NULLIF(RTRIM(cu.PHONE), '')) AS SoDienThoai,
        CAST(GETDATE() AS DATE)          AS EventDate,
        ROW_NUMBER() OVER (PARTITION BY RTRIM(pc.CARD_ID) ORDER BY pc.CUST_ID) AS Rn
    FROM dbo.CRD_INFO pc
    JOIN dbo.CUSTOMER cu ON cu.CUST_ID = pc.CUST_ID
    WHERE pc.CARD_ID IS NOT NULL AND RTRIM(pc.CARD_ID) <> ''
) x
WHERE Rn = 1;
GO

-- Kiểm tra nhanh sau khi tạo (kỳ vọng chạy DƯỚI VÀI GIÂY — nếu chậm, báo
-- lại ngay, đừng chạy job ETL thật trước khi xác nhận):
SELECT TOP 20 * FROM dbo.vw_TheKhachHang;
-- Đối chiếu CardId của VIEW không trùng dòng nào (LUÔN ra 0 dòng — ROW_NUMBER()
-- ở trên ĐÃ đảm bảo điều này theo đúng CẤU TRÚC câu lệnh, câu này KHÔNG dùng
-- để "kiểm tra lại logic ROW_NUMBER() có đúng không" — muốn biết CRD_INFO
-- THẬT SỰ có trùng CARD_ID hay không, nhìn câu dưới chạy trực tiếp trên
-- CRD_INFO, chứ không phải câu này):
SELECT CardId, COUNT(*) AS SoLuong FROM dbo.vw_TheKhachHang GROUP BY CardId HAVING COUNT(*) > 1;
-- Đối chiếu tỷ lệ JOIN THẬT với giao dịch gần đây (PHẢI gần 100%, KHÔNG
-- chỉ kiểm tra VIEW chạy được — xem bài học ở trên):
SELECT
    COUNT(DISTINCT s.TRANS_NUM) AS TongSoBill,
    COUNT(DISTINCT CASE WHEN v.CardId IS NOT NULL THEN s.TRANS_NUM END) AS SoBill_JoinDuoc
FROM dbo.STRANS s
LEFT JOIN dbo.vw_TheKhachHang v ON v.CardId = RTRIM(s.CARD_ID)
WHERE s.TRAN_DATE >= DATEADD(DAY, -7, CAST(GETDATE() AS DATE))
  AND s.STATUS <> 'D' AND s.TRANS_CODE IN ('221','222')
  AND s.CARD_ID IS NOT NULL AND RTRIM(s.CARD_ID) <> '';
-- ⚠️ CÂU KIỂM TRA THẬT SỰ hữu ích cho nghi ngờ ở đầu file — chạy TRỰC TIẾP
-- trên dbo.CRD_INFO (KHÔNG qua VIEW, vì VIEW đã khử trùng nên lúc nào cũng
-- "sạch") — nếu ra > 0 dòng, xác nhận đúng nghi ngờ CRD_INFO có thật nhiều
-- dòng/1 CARD_ID (vẫn AN TOÀN cho báo cáo nhờ ROW_NUMBER() ở trên, câu này
-- chỉ để BIẾT và xem lại tiêu chí chọn "CUST_ID nhỏ nhất" có hợp lý không
-- với đúng các dòng trùng thật đó):
SELECT CARD_ID, COUNT(*) AS SoLuong FROM dbo.CRD_INFO GROUP BY CARD_ID HAVING COUNT(*) > 1;
