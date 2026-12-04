/* deploy/VIEW DSMART16 (trung tâm)/Thiết lập VIEW Khách hàng theo ngành hàng (DSMART16 trung tâm).sql
   ============================================================================
   BẢN 12.12 — Nguồn cho cột "Ngành hàng mua nhiều nhất" của báo cáo "Báo
   cáo chân dung khách hàng" (bc-chan-dung-khach-hang) — xem
   "bc-chan-dung-khach-hang.md".

   KHÁC HẲN `vw_KhachHangGiaoDich` (domain `khach_hang_giao_dich`, GOM về
   1 DÒNG/BILL) — VIEW NÀY đọc `dbo.STRANS` Ở CẤP DÒNG HÀNG (có SKU_ID,
   giữ nguyên, KHÔNG group theo TRANS_NUM) rồi nối sang danh mục ngành
   hàng, ĐÚNG quy ước bắt buộc (xem CLAUDE.md "Tên hiển thị ... PHẢI lấy
   từ đúng bảng danh mục nguồn"): Ngành hàng -> dbo.DEPTLIST.DEPT_NAME_U
   (JOIN theo DEPT_ID, qua dbo.SKU_DEF.DEPT_ID vì STRANS không có sẵn
   DEPT_ID trực tiếp).

   QUY TẮC LỌC/CÔNG THỨC — Y HỆT `vw_KhachHangGiaoDich` (xem "Thiết lập
   VIEW Khách hàng giao dịch (DSMART16 trung tâm).sql" — ĐỐI CHIẾU file đó
   nếu sửa, không suy luận lại): TRANS_CODE IN ('221','222'), STATUS <>
   'D', CARD_ID khác rỗng, "Doanh số" = AMOUNT+SURPLUS+VAT_AMT (221 cộng,
   222 trừ).

   GROUP BY (CARD_ID, DEPT_ID, STK_ID, ngày) — CÓ STK_ID (khác
   vw_KhachHangGiaoDich gộp theo TRANS_NUM) để TẦNG BÁO CÁO lọc được đúng
   phạm vi siêu thị người xem được phép (__storeScope) khi tính "Ngành
   hàng mua nhiều nhất" — THIẾU cột này sẽ lặp lại ĐÚNG lớp lỗ hổng đã
   phát hiện/sửa 2 lần ở lib/customerProfileCore.js trong phiên làm việc
   trước (loadCardTenure/loadVoucherUsageByCustId) — xem
   lib/customerProfileCore.js:loadFavoriteDeptByCustId().

   KHOÁ DÒNG (KeyColumn ở job ETL) = CardDeptStoreKey (cột TÍNH SẴN, GHÉP
   CardId + DeptId + StkId — 1 khách hàng có thể mua NHIỀU ngành hàng ở
   NHIỀU siêu thị cùng ngày, mirror đúng tinh thần khoá ghép
   "<STK_ID>_<DEPT_ID>" đã dùng ở domain doanhthu_nganhhang/
   nhaphang_nganhhang, xem lib/dioNganhHangRunner.js, mở rộng thêm 1 phần
   CardId cho đúng cấp độ CHI TIẾT HƠN của domain MỚI này).

   AN TOÀN CHẠY LẠI NHIỀU LẦN — `CREATE OR ALTER VIEW`.
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.vw_KhachHangNganhHang AS
SELECT
    RTRIM(s.CARD_ID) + '_' + RTRIM(CAST(k.DEPT_ID AS VARCHAR(12))) + '_' + RTRIM(s.STK_ID) AS CardDeptStoreKey,
    RTRIM(s.CARD_ID)                 AS CardId,
    RTRIM(CAST(k.DEPT_ID AS VARCHAR(12))) AS DeptId,
    d.DEPT_NAME_U                    AS TenNganhHang,
    RTRIM(s.STK_ID)                  AS StkId,
    CAST(s.TRAN_DATE AS DATE)        AS TranDate,
    SUM(CASE
          WHEN s.TRANS_CODE = '221' THEN s.AMOUNT + s.SURPLUS + s.VAT_AMT
          WHEN s.TRANS_CODE = '222' THEN -(s.AMOUNT + s.SURPLUS + s.VAT_AMT)
          ELSE 0
        END)                        AS DoanhSo
FROM dbo.STRANS s
JOIN dbo.SKU_DEF k ON k.SKU_ID = s.SKU_ID
JOIN dbo.DEPTLIST d ON d.DEPT_ID = k.DEPT_ID
WHERE s.STATUS <> 'D'
  AND s.TRANS_CODE IN ('221', '222')
  AND s.CARD_ID IS NOT NULL AND RTRIM(s.CARD_ID) <> ''
GROUP BY s.CARD_ID, k.DEPT_ID, d.DEPT_NAME_U, s.STK_ID, CAST(s.TRAN_DATE AS DATE);
GO

-- Kiểm tra nhanh sau khi tạo:
SELECT TOP 20 * FROM dbo.vw_KhachHangNganhHang ORDER BY TranDate DESC;
-- Đối chiếu CardDeptStoreKey + ngày KHÔNG trùng dòng nào (khoá tự nhiên):
SELECT CardDeptStoreKey, TranDate, COUNT(*) AS SoLuong
FROM dbo.vw_KhachHangNganhHang GROUP BY CardDeptStoreKey, TranDate HAVING COUNT(*) > 1;
