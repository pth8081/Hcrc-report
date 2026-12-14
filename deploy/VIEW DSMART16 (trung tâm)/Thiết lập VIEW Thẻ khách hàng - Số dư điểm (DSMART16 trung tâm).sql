/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Thẻ khách hàng - Số dư điểm (DSMART16 trung tâm).sql
   ============================================================================
   Nguồn dữ liệu cho "Báo cáo thẻ khách hàng" (bc-the-khach-hang, menu
   "Báo cáo MKT") — xem "bc-the-khach-hang.md".

   KHÁC HẲN `vw_TheKhachHang` đã có (JOIN DSMART16 (trung tâm)/Thiết lập
   VIEW Thẻ khách hàng (DSMART16 trung tâm).sql — domain `the_khach_hang`,
   dùng cho "Chân dung khách hàng") — VIEW đó CHỈ tra Tên/SĐT (không đổi
   theo thời gian, lấy ĐẠI 1 dòng/thẻ qua ROW_NUMBER() là đủ đúng). VIEW
   NÀY thêm 3 trường THAY ĐỔI THEO TỪNG DÒNG/KỲ tích điểm của `CRD_INFO`
   (Ngày tích điểm gần nhất, Số dư điểm) — KHÔNG được lấy đại 1 dòng như
   VIEW kia, PHẢI gộp đúng qua TOÀN BỘ các dòng/kỳ của thẻ đó bằng
   GROUP BY. Vì lý do này, tạo VIEW/domain MỚI riêng — KHÔNG sửa
   `vw_TheKhachHang`/domain `the_khach_hang` hiện có (đang được "Chân dung
   khách hàng" dùng, đổi cách gộp ở đó sẽ làm CHẬM HẲN 1 báo cáo đang chạy
   tốt, không cần thiết).

   ĐIỀU TRA THẬT (13-14/12/2026, phối hợp người dùng chạy SQL trên DSMART16):
   - "Ngày đăng ký thẻ": BAN ĐẦU nghĩ là `CRD_INFO.OPEN_DATE` — SAI, kiểm
     tra thật cho thấy cột này đổi gần như MỖI DÒNG/KỲ (vd 1 thẻ có 87
     dòng thì có tới 80 giá trị OPEN_DATE KHÁC NHAU, trải từ 2018 đến
     2025) — rõ ràng gắn với TỪNG KỲ tích điểm, không phải ngày mở thẻ 1
     lần. ĐÃ XÁC NHẬN ĐÚNG: `dbo.CSCARD.ISS_DATE` — bảng GỐC THẺ, 1
     DÒNG/THẺ (không chia kỳ như CRD_INFO), cột `ISS_DATE` ("Issue Date")
     khớp đúng khái niệm "ngày phát hành/đăng ký thẻ" (mẫu thẻ
     X10000004704: ISS_DATE=EF_DATE=2016-11-13, ổn định, không đổi theo
     kỳ).
   - "Số dư điểm"/"Ngày tích điểm gần nhất": dùng ĐÚNG công thức đã CHỐT ở
     "Đồng bộ Điểm khách hàng - Push (Loyalty_SYNC)" (xem "deploy/VIEW
     BRSERV-DBTG (Loyalty_SYNC)/Thiết lập đồng bộ Điểm khách hàng - Push
     (Loyalty_SYNC).md") — `SUM(RFN_AMT)`/`MAX(LAST_DATE)` GROUP BY
     CARD_ID trên TOÀN BỘ lịch sử `CRD_INFO` của thẻ đó.

   KHÔNG JOIN CUSTOMER lấy Tên/SĐT ở VIEW NÀY (tránh 2 nguồn sự thật lệch
   nhau với domain `the_khach_hang` đã có) — báo cáo tự JOIN 2 domain lại
   với nhau qua `rp-server/lib/customerLookup.js` đã có sẵn, xem
   `rp-server/lib/theKhachHangRunner.js`.

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_TheKhachHangSoDuDiem AS
SELECT CardId, CustId, NgayDangKy, NgayHetHan, SoDuDiem, NgayTichDiemGanNhat, EventDate
FROM (
    SELECT
        RTRIM(c.CARD_ID)   AS CardId,
        RTRIM(c.CUST_ID)   AS CustId,
        c.ISS_DATE         AS NgayDangKy,
        c.DUE_DATE         AS NgayHetHan,
        ISNULL(p.SoDuDiem, 0)          AS SoDuDiem,
        p.NgayTichDiemGanNhat          AS NgayTichDiemGanNhat,
        CAST(GETDATE() AS DATE)        AS EventDate,
        ROW_NUMBER() OVER (PARTITION BY RTRIM(c.CARD_ID) ORDER BY c.CUST_ID) AS Rn
    FROM dbo.CSCARD c
    LEFT JOIN (
        SELECT CARD_ID, SUM(RFN_AMT) AS SoDuDiem, MAX(LAST_DATE) AS NgayTichDiemGanNhat
        FROM dbo.CRD_INFO
        GROUP BY CARD_ID
    ) p ON p.CARD_ID = c.CARD_ID
    WHERE c.CARD_ID IS NOT NULL AND RTRIM(c.CARD_ID) <> ''
) x
WHERE Rn = 1;
GO

-- Kiểm tra nhanh sau khi tạo (kỳ vọng chạy dưới vài giây):
SELECT TOP 20 * FROM dbo.vw_TheKhachHangSoDuDiem;

-- Đối chiếu KHÔNG trùng CardId (kỳ vọng 0 dòng):
SELECT CardId, COUNT(*) AS SoLuong FROM dbo.vw_TheKhachHangSoDuDiem GROUP BY CardId HAVING COUNT(*) > 1;

-- Đối chiếu đúng mẫu thẻ đã kiểm tra thật trước đó (kỳ vọng NgayDangKy =
-- 2016-11-13, số khớp với CSCARD):
SELECT * FROM dbo.vw_TheKhachHangSoDuDiem WHERE CardId = 'X10000004704';
GO
