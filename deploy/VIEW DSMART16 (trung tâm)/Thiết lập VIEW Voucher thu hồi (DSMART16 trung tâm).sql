/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Voucher thu hồi (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 11.96 — Nguồn dữ liệu cho báo cáo "Báo cáo thu hồi Voucher"
   (bc-voucher-thu-hoi, Phòng MKT, theo yêu cầu người dùng — "Dữ liệu lấy
   từ bảng strans và bản voucher") — xem "bc-voucher-thu-hoi.md".

   ĐIỀU TRA THẬT (03/12/2026, qua INFORMATION_SCHEMA.COLUMNS + dữ liệu thật
   trên DSMART16, KHÔNG đoán) — xác nhận: KHÔNG cần join STRANS. Bảng
   `dbo.PMCRDRCV` (giao dịch NHẬN/ĐỔI — tức THU HỒI — voucher) đã có SẴN
   toàn bộ cột cần thiết trong 1 bảng duy nhất:
     - TRANS_NUM   -> "Số giao dịch"
     - TRANS_CODE  -> "Mã giao dịch" (LUÔN = '221' trong dữ liệu thật đã
       kiểm tra — lọc cứng ở WHERE bên dưới để loại trừ mã khác nếu phát
       sinh sau này)
     - TRAN_DATE   -> "Ngày giao dịch" (= EventDate/watermark ETL)
     - STATUS      -> "Trạng thái" (char, KHÔNG phải bit — 2 giá trị 'N'/
       '1' quan sát được trong dữ liệu thật, NGƯỜI DÙNG XÁC NHẬN cả 2 giá
       trị NÀY đều có nghĩa "ĐÃ thu hồi" — KHÔNG dịch/lọc gì thêm, giữ
       nguyên giá trị thô để không đoán sai nếu phát sinh giá trị khác)
     - BU_ID/STK_ID -> "BU_ID"/"STK_ID" ("Siêu thị" suy ra ở TẦNG BÁO CÁO
       qua "Ánh xạ Điểm - STK_ID" — etl.DiemStkMapping, xem
       rp-server/lib/voucherThuHoiRunner.js — KHÔNG join/đọc tên thẳng ở
       VIEW này, đúng quy ước chung của dự án)
     - CUST_ID     -> "Mã khách hàng" (thường để trống)
     - CARD_ID     -> "Mã thẻ" (mã voucher — CŨNG LÀ CARD_ID của
       `dbo.PMCRDINF`, nhưng KHÔNG cần join bảng đó vì PMCRDRCV đã có sẵn
       VALUE_AMT của chính giao dịch thu hồi này)
     - VALUE_AMT   -> "Giá trị" (ĐÃ xác nhận khớp đúng cột "Giá trị" của
       file mẫu người dùng gửi — KHÔNG dùng REF_AMT, cột đó luôn = 0 trong
       dữ liệu thật đã kiểm tra)

   KHOÁ DÒNG (KeyColumn ở job ETL) = CARD_ID — mỗi voucher chỉ thu hồi
   ĐÚNG 1 LẦN trong vòng đời (quyết định đã chốt trước đây ở mục 13
   `hướng_dẫn_báo_cáo.md`: "voucher dùng 1 lần là thu luôn"), nên CARD_ID
   là khoá DUY NHẤT tự nhiên, không cần ghép thêm TRANS_NUM.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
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
FROM dbo.PMCRDRCV r
WHERE r.TRANS_CODE = '221'
  AND r.CARD_ID IS NOT NULL AND RTRIM(r.CARD_ID) <> ''
  -- STATUS IN ('N','1') — bản 12.0, LỖI THẬT phát hiện qua dữ liệu lưu
  -- trữ thật (DSMART16_EOM.dbo.PMCRDRCV_ARC) — ngoài 'N'/'1' (đã xác
  -- nhận = ĐÃ thu hồi thật) còn có 'D' (giao dịch BỊ HUỶ — quan sát
  -- thật: nguyên 1 TRANS_NUM, NHIỀU CARD_ID cùng bị đánh dấu 'D' đồng
  -- loạt), 'R' (giao dịch ĐÃ HOÀN LẠI) và trống/NULL (dữ liệu thiếu
  -- trạng thái) — người dùng xác nhận CẢ 3 loại này KHÔNG tính là "đã
  -- thu hồi thật", loại hẳn khỏi báo cáo. VIEW "Live" (file này) chưa
  -- từng thấy 3 giá trị này trong dữ liệu thật (chỉ '1'), nhưng filter
  -- cho AN TOÀN, nhất quán với VIEW "Lịch sử" (DSMART16_EOM).
  AND r.STATUS IN ('N', '1');
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_VoucherThuHoi ORDER BY TranDate DESC;
-- Đối chiếu CardId KHÔNG trùng dòng nào (khoá tự nhiên đã chốt ở trên):
SELECT CardId, COUNT(*) AS SoLuong FROM dbo.vw_VoucherThuHoi GROUP BY CardId HAVING COUNT(*) > 1;
-- Đối chiếu giá trị Status thật — phải CHỈ thấy 'N'/'1' (hoặc báo lại nếu
-- thấy giá trị khác để xác nhận lại ý nghĩa với người dùng):
SELECT Status, COUNT(*) AS SoLuong FROM dbo.vw_VoucherThuHoi GROUP BY Status;
