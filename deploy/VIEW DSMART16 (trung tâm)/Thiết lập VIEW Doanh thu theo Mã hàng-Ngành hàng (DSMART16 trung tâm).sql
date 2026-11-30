/* ============================================================================
   VIEW "Doanh thu theo Mã hàng-Ngành hàng" (bản 10.40, DSMART16 trung tâm)

   THEO YÊU CẦU NGƯỜI DÙNG — "Báo cáo nhập hàng theo ngành hàng" đã có bộ
   lọc "Mã hàng" (ảnh chụp thật) nhưng "Doanh thu theo ngành hàng" (HCRC/
   LDTD) THÌ CHƯA, vì VIEW nguồn `V_HCRC_DOANHTHU_NGANHHANG` đã CỘNG GỘP
   SẴN theo (STK_ID, DEPT_ID, ngày) — KHÔNG còn giữ lại mã hàng từng dòng.

   Người dùng đồng ý KHÔNG đụng vào VIEW/2 báo cáo hiện có (để tránh rủi
   ro tăng tải/ảnh hưởng dữ liệu đang chạy) — thay vào đó tạo VIEW + domain
   + báo cáo MỚI HOÀN TOÀN, CÙNG CÔNG THỨC Doanh thu/Lãi gộp đã chốt (xem
   "báo cáo doanh thu-nhập hàng theo ngành hàng.md" mục 2 — nguyên bản
   STRANS/TRANS_CODE/SURPLUS), CHỈ KHÁC: KHÔNG gộp SKU_ID vào GROUP BY —
   giữ lại TỪNG MÃ HÀNG làm 1 dòng riêng, để lọc được theo Mã hàng.

   ⚠️ LƯU Ý QUAN TRỌNG VỀ DUNG LƯỢNG: VIEW gốc cho ra ~1 dòng/(siêu thị,
   ngành hàng, ngày). VIEW này cho ra ~1 dòng/(siêu thị, MÃ HÀNG, ngày) —
   có thể nhiều hơn HÀNG TRĂM/HÀNG NGHÌN LẦN số dòng đồng bộ mỗi ngày (tuỳ
   số mã hàng đang hoạt động) — đã được người dùng xác nhận chấp nhận đánh
   đổi này.

   Chỉ làm "Phase 1 — hệ gốc/trung tâm" (domain mới `doanhthu_sku_nganhhang`,
   đọc DSMART16 trung tâm) — CHƯA làm bản "Lịch sử (DSMART16_EOM)"/"(Thành
   viên)" ở bản này (có thể thêm sau nếu người dùng cần, theo đúng mẫu
   seedNganhHangSync.js/seedThanhVienHistorySync.js đã có).

   Nếu CSDL không đặt tên "DSMART16", sửa lại dòng "USE DSMART16;" cho khớp
   tên thật trước khi chạy.

   SỬA bản 11.65 (theo yêu cầu người dùng — "các mẫu báo cáo của
   marketing loại trừ bán buôn đi, chỉ để bán lẻ thôi") — THÊM cột
   `SoLuongBanLe` (SỐ LƯỢNG bán lẻ riêng, mirror ĐÚNG cách tách
   `DoanhThuBanLe` đã có — chỉ tính `TRANS_CODE = '221'` bán trừ `'222'`
   trả hàng, KHÔNG gồm `'211'/'212'` bán buôn hay `'232'` bán buôn đại
   lý). TRƯỚC bản này, VIEW CHỈ tách được DOANH THU riêng bán lẻ
   (`DoanhThuBanLe`), KHÔNG tách được SỐ LƯỢNG — "BRG Weekly Post" (báo
   cáo DUY NHẤT dùng domain này cần cả Số lượng LẪN Doanh thu thực tế)
   phải dùng tạm số GỘP CHUNG bán lẻ+bán buôn cho CẢ 2 cột để nhất quán
   đơn vị — nay dùng được `SoLuongBanLe`/`DoanhThuBanLe` cho CẢ 2, xem
   `rp-server/lib/brgWeeklyPostCore.js:fetchActualSales()`. KHÔNG đổi 2
   báo cáo đã có `bc-doanh-thu-sku-nganhhang`/`-ldtd` (chỉ THÊM 1 cột
   mới, không đổi/xoá cột cũ nào).

   ⚠️ CẦN RESYNC SAU KHI SỬA VIEW NÀY — domain `doanhthu_sku_nganhhang`
   `KeepHistory=1`, dữ liệu LỊCH SỬ đã đồng bộ trước bản 11.65 KHÔNG có
   sẵn `SoLuongBanLe` (đọc ra sẽ là `undefined`/thiếu, không phải 0 thật)
   — PHẢI chạy `node etl/scripts/resyncDoanhThuSkuNganhHangWatermark.js
   --confirm` sau khi tạo lại VIEW, để job tự quét lại TOÀN BỘ nguồn và
   backfill cột mới cho dữ liệu cũ (đúng quy ước bắt buộc CLAUDE.md bản
   10.37 — sửa VIEW không tự cập nhật lại dữ liệu CŨ đã nằm trong
   `dwh.ReportFacts`).
   ============================================================================ */

USE DSMART16;
GO

CREATE OR ALTER VIEW dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG AS
SELECT
    s.STK_ID + '_' + s.SKU_ID AS MaThucThe,
    s.STK_ID,
    s.SKU_ID                   AS MaHang,
    d.SKU_CODE                 AS MaHangHienThi,     -- mã hàng hiển thị (khớp quy ước domain banhang_sku/tonkho_sku)
    d.FULL_NAME_U               AS TenHang,           -- tên thật, Unicode (xem "giá vốn dsmart.md" mục 5, bản 8.9)
    d.DEPT_ID                   AS MaNganhHang,
    dl.DEPT_NAME_U               AS TenNganhHang,     -- Unicode, KHÔNG dùng DEPT_NAME (lỗi font)
    CAST(s.TRAN_DATE AS DATE)  AS WORK_DATE,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.QTY ELSE 0 END) AS SoLuongBan,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.QTY ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.QTY ELSE 0 END) AS SoLuongBanLe,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThu,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.AMOUNT + s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS DoanhThuBanBuon,
    SUM(CASE WHEN s.TRANS_CODE IN ('211','221','232') THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE IN ('212','222') THEN s.SURPLUS ELSE 0 END) AS LaiGop,
    SUM(CASE WHEN s.TRANS_CODE = '221' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '222' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanLe,
    SUM(CASE WHEN s.TRANS_CODE = '211' THEN s.SURPLUS ELSE 0 END)
      - SUM(CASE WHEN s.TRANS_CODE = '212' THEN s.SURPLUS ELSE 0 END) AS LaiGopBanBuon,
    SUM(CASE WHEN s.TRANS_CODE = '318' THEN s.AMOUNT + s.SURPLUS ELSE 0 END) AS GiaTriHongHuy
FROM dbo.STRANS s
JOIN dbo.SKU_DEF d ON d.SKU_ID = s.SKU_ID
LEFT JOIN dbo.DEPTLIST dl ON dl.DEPT_ID = d.DEPT_ID
WHERE s.STATUS <> 'D' AND s.TRANS_CODE IN ('211','221','232','212','222','318')
GROUP BY s.STK_ID, s.SKU_ID, d.SKU_CODE, d.FULL_NAME_U, d.DEPT_ID, dl.DEPT_NAME_U, CAST(s.TRAN_DATE AS DATE);
GO

-- Bản 11.65 — kiểm tra cột SoLuongBanLe mới: phải <= SoLuongBan (bán lẻ
-- là tập con của gộp chung), và với SKU có cả bán buôn lẫn bán lẻ thì
-- SoLuongBanLe PHẢI NHỎ HƠN HẲN SoLuongBan (nếu bằng nhau ở MỌI dòng —
-- nghĩa là chưa có giao dịch bán buôn nào trong dữ liệu đang xem, không
-- phải lỗi):
SELECT TOP 20 MaHangHienThi, TenHang, SoLuongBan, SoLuongBanLe, DoanhThu, DoanhThuBanLe
FROM dbo.V_HCRC_DOANHTHU_SKU_NGANHHANG
WHERE SoLuongBan <> SoLuongBanLe
ORDER BY WORK_DATE DESC;
